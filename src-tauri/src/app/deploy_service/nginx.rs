use super::*;

impl DeployService {
    /// 配置 Nginx 反向代理
    /// 策略：优先尝试系统级 Nginx（需 sudo），失败则降级到用户目录配置
    pub(crate) fn setup_nginx_proxy(
        ssh: &SshConnectionInfo,
        remote_path: &str,
        conf_name: &str,
        domains: &[String],
        log: &mut Vec<String>,
    ) -> Result<()> {
        let user_conf = format!("{}/nginx.conf.d/{}", remote_path, conf_name);

        // root 用户直接执行，非 root 才需要 sudo（用 -S 从 stdin 读密码避免交互卡住）
        let is_root = ssh.username == "root";
        let sudo_prefix = if is_root {
            String::new()
        } else {
            match &ssh.password {
                Some(pwd) if !pwd.is_empty() => {
                    // 转义单引号：' → '\''
                    let escaped = pwd.replace('\'', "'\\''");
                    format!("echo '{}' | sudo -S ", escaped)
                }
                _ => "sudo ".to_string(),
            }
        };
        let sc = |cmd: &str| format!("{}{}", sudo_prefix, cmd);

        // 策略 1：尝试系统级 Nginx（sites-available → sites-enabled）
        let sys_available = run_ssh_command_with_timeout(
            ssh,
            "test -d /etc/nginx/sites-available && test -d /etc/nginx/sites-enabled && echo yes || echo no",
            10,
        ).map(|s| s.trim() == "yes").unwrap_or(false);

        if sys_available {
            // 2026-11-23：按内容扫描抢占本域名的站点配置（不只按文件名），
            // 逐个备份移走，避免任意命名的旧 server 块在 80/443 上抢答。
            for domain in domains {
                if domain.is_empty() {
                    continue;
                }
                for dir in ["sites-available", "sites-enabled"] {
                    let scan_site = format!(
                        "for f in /etc/nginx/{dir}/*; do \
                         [ -f \"$f\" ] || continue; \
                         grep -qi 'server_name[ \\t].*{domain}' \"$f\" 2>/dev/null \
                         && mv -f \"$f\" \"${{f}}.webcraft-conflict.bak\"; \
                         done; true",
                        dir = dir,
                        domain = domain,
                    );
                    let _ = run_ssh_command_with_timeout(ssh, &sc(&scan_site), 10);
                }
            }

            let dest_conf = format!("/etc/nginx/sites-available/{}", conf_name);
            let enabled_link = format!("/etc/nginx/sites-enabled/{}", conf_name);

            // 复制配置到系统目录
            let copy_result = run_ssh_command_with_timeout(
                ssh,
                &sc(&format!("cp '{}' '{}'", user_conf, dest_conf)),
                10,
            );

            if copy_result.is_ok() {
                // 启用站点（软链）
                let _ = run_ssh_command_with_timeout(
                    ssh,
                    &sc(&format!("ln -sfn '{}' '{}'", dest_conf, enabled_link)),
                    10,
                );

                // 测试配置
                let test_result = run_ssh_command_with_timeout(ssh, &sc("nginx -t 2>&1"), 15);
                match test_result {
                    Ok(out) if out.contains("test is successful") || out.contains("syntax is ok") => {
                        // reload
                        let reload_result = run_ssh_command_with_timeout(
                            ssh,
                            &sc("nginx -s reload 2>&1 || systemctl reload nginx 2>&1"),
                            15,
                        );
                        match reload_result {
                            Ok(_) => {
                                log.push("Nginx: 系统级配置已生效".to_string());
                                return Ok(());
                            }
                            Err(e) => {
                                log.push(format!("Nginx: reload 失败，回滚配置: {}", e));
                                let _ = run_ssh_command_with_timeout(
                                    ssh,
                                    &sc(&format!("rm -f '{}' '{}' && nginx -s reload 2>/dev/null", dest_conf, enabled_link)),
                                    10,
                                );
                            }
                        }
                    }
                    Ok(out) => {
                        log.push(format!("Nginx: 配置语法错误，回滚: {}", out.lines().last().unwrap_or("")));
                        let _ = run_ssh_command_with_timeout(
                            ssh,
                            &sc(&format!("rm -f '{}' '{}'", dest_conf, enabled_link)),
                            10,
                        );
                    }
                    Err(e) => {
                        log.push(format!("Nginx: 配置测试失败: {}", e));
                        let _ = run_ssh_command_with_timeout(
                            ssh,
                            &sc(&format!("rm -f '{}' '{}'", dest_conf, enabled_link)),
                            10,
                        );
                    }
                }
            } else {
                log.push("Nginx: 无权限写入系统目录，跳过系统级配置".to_string());
            }
        }

        // 策略 2：系统无 sites-available（如 CentOS/RHEL 的 nginx/1.20.1），
        // 写入标准 conf.d 目录（/etc/nginx/conf.d 默认被主配置 include）。
        // 否则动态生成的配置只会落到 {remote}/nginx.conf.d 而不会被加载，
        // 导致旧的 /etc/nginx/conf.d 中写死 root 的配置继续生效（403 Forbidden）。
        let confd_available = run_ssh_command_with_timeout(
            ssh,
            "test -d /etc/nginx/conf.d && echo yes || echo no",
            10,
        )
        .map(|s| s.trim() == "yes")
        .unwrap_or(false);

        if confd_available {
            // 清理旧的手工配置：example 模板里写死 `root /opt/webcraft/data/dist` 的
            // 残留 conf 会与本次生成的 proxy_pass 配置冲突并继续返回 403，部署前先备份移走。
            let _ = run_ssh_command_with_timeout(
                ssh,
                &sc("for f in /etc/nginx/conf.d/*.conf; do grep -q 'root /opt/webcraft' \"$f\" 2>/dev/null && mv -f \"$f\" \"${f}.deprecated.bak\"; done; true"),
                10,
            );

            // 2026-11-23 P0：按内容扫描所有抢占本域名的 conf（certbot 的
            // burrs.cloud.le-ssl.conf / 任意命名的手工 server 块都可能写着
            // `server_name burrs.cloud`），逐个备份移走。旧实现只按文件名删
            // `{domain}.conf`，漏掉的全部仍在 443 上抢答 → 线上 403/旧站。
            for domain in domains {
                if domain.is_empty() {
                    continue;
                }
                // conf.d 下含该 server_name 的 .conf（跳过 .bak 与本工具配置）
                let scan = format!(
                    "for f in /etc/nginx/conf.d/*.conf; do \
                     [ \"$(basename \"$f\")\" = '{conf}' ] && continue; \
                     grep -qi 'server_name[ \\t].*{domain}' \"$f\" 2>/dev/null \
                     && mv -f \"$f\" \"${{f}}.webcraft-conflict.bak\"; \
                     done; true",
                    conf = conf_name,
                    domain = domain,
                );
                let _ = run_ssh_command_with_timeout(ssh, &sc(&scan), 10);

                // sites-available / sites-enabled 同理（Ubuntu 布局）
                for dir in ["sites-available", "sites-enabled"] {
                    let scan_site = format!(
                        "for f in /etc/nginx/{dir}/*; do \
                         [ -f \"$f\" ] || continue; \
                         grep -qi 'server_name[ \\t].*{domain}' \"$f\" 2>/dev/null \
                         && mv -f \"$f\" \"${{f}}.webcraft-conflict.bak\"; \
                         done; true",
                        dir = dir,
                        domain = domain,
                    );
                    let _ = run_ssh_command_with_timeout(ssh, &sc(&scan_site), 10);
                }
            }

            let dest_conf = format!("/etc/nginx/conf.d/{}", conf_name);
            let copy_result = run_ssh_command_with_timeout(
                ssh,
                &sc(&format!("cp '{}' '{}'", user_conf, dest_conf)),
                10,
            );
            if copy_result.is_ok() {
                let test_result = run_ssh_command_with_timeout(ssh, &sc("nginx -t 2>&1"), 15);
                match test_result {
                    Ok(out) if out.contains("test is successful") || out.contains("syntax is ok") => {
                        let reload_result = run_ssh_command_with_timeout(
                            ssh,
                            &sc("nginx -s reload 2>&1 || systemctl reload nginx 2>&1"),
                            15,
                        );
                        match reload_result {
                            Ok(_) => {
                                log.push("Nginx: conf.d 配置已生效（CentOS/RHEL 路径）".to_string());
                                return Ok(());
                            }
                            Err(e) => {
                                log.push(format!("Nginx: reload 失败，回滚: {}", e));
                                let _ = run_ssh_command_with_timeout(
                                    ssh,
                                    &sc(&format!("rm -f '{}'", dest_conf)),
                                    10,
                                );
                            }
                        }
                    }
                    Ok(out) => {
                        log.push(format!(
                            "Nginx: 配置语法错误，回滚: {}",
                            out.lines().last().unwrap_or("")
                        ));
                        let _ = run_ssh_command_with_timeout(
                            ssh,
                            &sc(&format!("rm -f '{}'", dest_conf)),
                            10,
                        );
                    }
                    Err(e) => {
                        log.push(format!("Nginx: 配置测试失败: {}", e));
                        let _ = run_ssh_command_with_timeout(
                            ssh,
                            &sc(&format!("rm -f '{}'", dest_conf)),
                            10,
                        );
                    }
                }
            } else {
                log.push("Nginx: 无权限写入 /etc/nginx/conf.d，跳过系统级配置".to_string());
            }
        }

        // 策略 3：都没有可写目录时，仅提示用户手动配置
        if !domains.is_empty() {
            log.push(format!(
                "💡 Nginx 配置文件已保存到 {}/nginx.conf.d/{}，如需手动配置可参考该文件",
                remote_path, conf_name
            ));
        }

        Ok(())
    }

    /// 经 Nginx 代理层验证：通过 Nginx（80 端口）访问根路径，
    /// 验证「浏览器 → Nginx → 静态文件」完整链路。
    /// 直连验证（verify_frontend_reachable）只证明后端自身能返回 HTML，
    /// 但 Nginx 配置错误（proxy_pass 指错端口、server_name 不匹配）会导致
    /// 用户通过域名访问时被网关挡掉，直连发现不了。
    /// 有域名时带 Host header 精确命中对应 server block；无域名时
    /// server_name = "_"（default server），直接 localhost 即可。
    pub(crate) fn verify_nginx_proxy(
        ssh: &SshConnectionInfo,
        domains: &[String],
        expected_index_bytes: Option<u64>,
        use_https: bool,
        static_root: &str,
        conf_name: &str,
        log: &mut Vec<String>,
        // 本地 dist 里的一个 assets 相对路径（如 "assets/index-xxx.js"）。
        // index.html 200 不代表 assets 可达 —— 2026-11-26 线上事故：
        // 首页正常、JS/CSS 全 404（cp 嵌套复制 / 旧缓存引用被清理的 hash），
        // 没有这步探测，坏产物照样报"部署成功"。
        asset_rel: Option<&str>,
    ) -> (bool, String) {
        // 使用主域名（第一个）进行验证，无域名时走 default server。
        // 2026-11-23：生成配置带 SSL 时 HTTP server 只回 301 跳转，必须直接
        // 探 HTTPS（本机自签证书 -k），否则永远拿到 301 而误判失败。
        let primary_domain = domains.iter().find(|d| !d.is_empty()).map(|d| d.as_str()).unwrap_or("");
        let probe_cmd = nginx_probe_command(primary_domain, use_https);
        let out = match run_ssh_command_with_timeout(ssh, &probe_cmd, 15) {
            Ok(o) => o,
            Err(e) => {
                log.push(format!("  Nginx 代理层验证执行失败: {}", e));
                return (false, "error".to_string());
            }
        };

        let status_line = out
            .lines()
            .find(|l| l.trim_start().to_lowercase().starts_with("http/"))
            .unwrap_or("");
        let code = status_line
            .split_whitespace()
            .nth(1)
            .unwrap_or("000")
            .to_string();
        let content_type = out
            .lines()
            .find(|l| l.to_lowercase().starts_with("content-type:"))
            .unwrap_or("")
            .to_lowercase();
        let is_html = content_type.contains("text/html");
        let mut ok = code == "200" && is_html;

        // 2026-11-23：只查 HTTP 200 会把"nginx 仍在服务旧站"误报成部署成功
        // （实测返回 2.7MB 旧页面，本次上传只有 40KB → 用户线上 404）。
        // 有本地 index.html 大小时顺带核对 Content-Length：nginx 静态直出
        // 必带准确长度，不一致说明 server_name 被别的配置抢走或 root 指错。
        if ok {
            if let (Some(expected), Some(actual)) = (
                expected_index_bytes,
                header_u64(&out, "content-length:"),
            ) {
                if expected != actual {
                    log.push(format!(
                        "  ⚠️ 返回页面不是本次上传的产物：Content-Length={}（本次 index.html={}）—— 其他 Nginx server 块抢走了 {}，请检查 /etc/nginx/nginx.conf 与 conf.d 中同 server_name 的旧配置",
                        actual, expected,
                        if primary_domain.is_empty() { "_" } else { primary_domain }
                    ));
                    ok = false;
                }
            }
        }

        if ok {
            // assets 真实可达性探测（带 hash 的 JS/CSS 是页面能否渲染的关键资源）
            if let Some(rel) = asset_rel {
                let (scheme, insecure) = if use_https { ("https", " -k") } else { ("http", "") };
                let url = if primary_domain.is_empty() {
                    format!("{scheme}://localhost/{rel}")
                } else {
                    let port = if use_https { "443" } else { "80" };
                    format!(
                        "{scheme}://{primary_domain}/{rel}",
                    )
                };
                let resolve_flag = if primary_domain.is_empty() {
                    String::new()
                } else {
                    format!(" --resolve '{primary_domain}:{}:127.0.0.1'", if use_https { "443" } else { "80" })
                };
                let asset_cmd = format!(
                    "curl -sS -o /dev/null -D -{insecure}{resolve_flag} --connect-timeout 5 '{url}' 2>&1 | head -10"
                );
                let asset_out = run_ssh_command_with_timeout(ssh, &asset_cmd, 15);
                let asset_ok = match &asset_out {
                    Ok(o) => {
                        let asset_code = o
                            .lines()
                            .find(|l| l.trim_start().to_lowercase().starts_with("http/"))
                            .and_then(|l| l.split_whitespace().nth(1))
                            .unwrap_or("000")
                            .to_string();
                        if asset_code == "200" {
                            log.push(format!("  assets 验证通过: /{rel} → HTTP 200 ✓"));
                            true
                        } else {
                            log.push(format!(
                                "  ⚠️ assets 验证失败: /{rel} → HTTP {asset_code}（index.html 引用的资源不可达，页面将白屏/无样式）"
                            ));
                            false
                        }
                    }
                    Err(e) => {
                        log.push(format!("  ⚠️ assets 验证执行失败: {e}"));
                        false
                    }
                };
                if !asset_ok {
                    ok = false;
                }
            }
        }

        if ok {
            log.push(format!("  Nginx 代理层验证通过: HTTP {} (Content-Type: {}) ✓", code, content_type.trim()));
        } else {
            log.push(format!(
                "  ⚠️ Nginx 代理层验证失败: HTTP {} (Content-Type: '{}') —— 采集服务器诊断证据：",
                code, content_type.trim()
            ));
            // 2026-11-23：403/200-内容不符的原因必须可诊断，不再靠猜。
            // 全部只读命令，失败也不影响回滚流程。
            diagnose_nginx_failure(ssh, domains, static_root, conf_name, log);
        }
        (ok, code)
    }
}

/// 验证失败时的只读诊断采集（2026-11-23）。
/// 把"到底哪个 server 块在 443 上应答 / root 指哪 / 文件权限 / nginx 错误日志"
/// 一次性写进部署日志，避免靠猜反复试错。每条命令失败都跳过，绝不阻断回滚。
fn diagnose_nginx_failure(
    ssh: &SshConnectionInfo,
    domains: &[String],
    static_root: &str,
    conf_name: &str,
    log: &mut Vec<String>,
) {
    let domain = domains.iter().find(|d| !d.is_empty()).map(|s| s.as_str()).unwrap_or("");
    let mut probes: Vec<(&str, String)> = Vec::new();

    // 1. 本工具生成的配置全文（确认 server_name / root / ssl_certificate 实际值）
    probes.push((
        "webcraft 配置全文",
        format!("cat '/etc/nginx/conf.d/{conf}' 2>&1 | head -80", conf = conf_name),
    ));
    // 2. 443 上所有在跑的 server_name + root（找出真正抢答的块）
    probes.push((
        "443 server_name/root 全览",
        "grep -rHiE 'listen[[:space:]]+443|server_name|root[[:space:]]' /etc/nginx/conf.d/*.conf /etc/nginx/nginx.conf 2>/dev/null | head -60".to_string(),
    ));
    // 3. 产物目录权限链 + 文件可读性
    probes.push((
        "产物目录权限链",
        format!(
            "namei -l '{root}/index.html' 2>&1; echo '--- files ---'; ls -la '{root}' 2>&1 | head -20; echo '--- worker ---'; ps -eo user,comm | grep -i nginx | head -5",
            root = static_root
        ),
    ));
    // 4. nginx 错误日志尾部（403 的直接原因通常在这里）
    probes.push((
        "nginx 错误日志尾部",
        "for f in /var/log/nginx/error.log /var/log/nginx/*error*.log; do [ -f \"$f\" ] && { echo \"== $f ==\"; tail -20 \"$f\"; }; done 2>&1 | head -60".to_string(),
    ));
    // 5. 用 www-data 实际读一次 index.html（root 能读不代表 worker 能读）
    probes.push((
        "www-data 直读测试",
        format!(
            "u=$(ps -eo user,comm | awk '$2 ~ /^nginx/ && $1 != \"root\" {{print $1; exit}}'); u=${{u:-www-data}}; echo \"worker=$u\"; su -s /bin/sh -c \"head -c 40 '{root}/index.html'\" \"$u\" 2>&1 | head -5",
            root = static_root
        ),
    ));
    if !domain.is_empty() {
        probes.push((
            "冲突配置残留",
            format!(
                "ls -la /etc/nginx/conf.d/ 2>&1 | grep -i '{domain}' | head -20; echo '--- bak ---'; ls /etc/nginx/conf.d/*.bak /etc/nginx/sites-enabled/*.bak 2>/dev/null | head -20",
                domain = domain
            ),
        ));
    }

    for (label, cmd) in probes {
        match run_ssh_command_with_timeout(ssh, &cmd, 12) {
            Ok(raw) => {
                let cleaned = clean_ssh_output(&raw);
                log.push(format!("  [诊断:{label}] {}", if cleaned.is_empty() { "(空)" } else { &cleaned }));
            }
            Err(e) => log.push(format!("  [诊断:{label}] 采集失败: {}", e)),
        }
    }
}

/// 去掉 SSH 密码提示行等噪声，与 ssh_exec 的 Cleaned output 同口径。
fn clean_ssh_output(raw: &str) -> String {
    raw.lines()
        .filter(|l| !l.contains("'s password:") && !l.trim().is_empty())
        .collect::<Vec<_>>()
        .join(" | ")
}

/// 从 curl -D 头块里取指定头的数值；缺失/非法返回 None（不误判部署失败）。
fn header_u64(out: &str, prefix: &str) -> Option<u64> {
    out.lines()
        .find(|l| l.to_lowercase().starts_with(prefix))
        .and_then(|l| l.split_once(':'))
        .and_then(|(_, v)| v.trim().parse::<u64>().ok())
}

/// 构造 Nginx 验证探测命令（纯函数，便于锁住 SNI/Host 正确命中）。
/// HTTPS 必须用 --resolve 让 SNI=域名，否则 nginx 按 SNI 选到 default server。
fn nginx_probe_command(domain: &str, use_https: bool) -> String {
    let (scheme, insecure) = if use_https { ("https", " -k") } else { ("http", "") };
    if domain.is_empty() {
        format!(
            "curl -sS -o /tmp/webcraft_nginx_check.html -D -{insecure} --connect-timeout 5 {scheme}://localhost/ 2>&1 | head -20"
        )
    } else {
        let port = if use_https { "443" } else { "80" };
        format!(
            "curl -sS -o /tmp/webcraft_nginx_check.html -D -{insecure} --connect-timeout 5 --resolve '{domain}:{port}:127.0.0.1' {scheme}://{domain}/ 2>&1 | head -20",
            domain = domain,
            port = port,
        )
    }
}

/// - `ssl_cert_dir` 为 `Some(path)` 时（Let's Encrypt 证书目录存在），
///   生成 HTTP→HTTPS 301 + 443 静态服务双 server block。
/// - 为 `None` 时只生成 80 端口静态服务。
pub(crate) fn nginx_site_config(
    domains: &[String],
    site_name: &str,
    static_root: &str,
    ssl_cert_dir: Option<&str>,
) -> String {
    let server_name = if domains.is_empty() {
        "_".to_string()
    } else {
        domains.join(" ")
    };

    // 静态文件 location 块
    let static_block = format!(
        "    # 客户端最大上传大小\n\
         client_max_body_size 50M;\n\n\
         # 静态文件根目录（蓝绿部署 current 符号链接指向）\n\
         root {root};\n\n\
         # SPA 路由：先找文件，找不到回退到 index.html\n\
         location / {{\n\
         \x20   try_files $uri $uri/ /index.html;\n\
         }}\n\n\
         # 静态资源缓存\n\
         location ~* \\.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {{\n\
         \x20   expires 30d;\n\
         \x20   add_header Cache-Control \"public, immutable\";\n\
         }}\n\n\
         # HTML 不缓存（确保用户总能拿到最新版本）\n\
         location ~* \\.html$ {{\n\
         \x20   add_header Cache-Control \"no-cache, no-store, must-revalidate\";\n\
         }}\n",
        root = static_root,
    );

    match ssl_cert_dir {
        Some(cert_dir) => {
            let fullchain = format!("{}/fullchain.pem", cert_dir);
            let privkey = format!("{}/privkey.pem", cert_dir);
            format!(
                "# Generated by WebCraft deploy — site: {site} (HTTPS, static)\n\
                 # Static file serving via Nginx with SSL\n\n\
                 # HTTP -> HTTPS 重定向\n\
                 server {{\n\
                 \x20   listen 80;\n\
                 \x20   server_name {sname};\n\
                 \x20   return 301 https://$host$request_uri;\n\
                 }}\n\n\
                 # HTTPS 静态服务\n\
                 server {{\n\
                 \x20   listen 443 ssl;\n\
                 \x20   server_name {sname};\n\n\
                 \x20   # SSL 证书\n\
                 \x20   ssl_certificate {fullchain};\n\
                 \x20   ssl_certificate_key {privkey};\n\
                 \x20   ssl_protocols TLSv1.2 TLSv1.3;\n\
                 \x20   ssl_ciphers HIGH:!aNULL:!MD5;\n\n\
                 {static}\n\
                 }}\n",
                site = site_name,
                sname = server_name,
                fullchain = fullchain,
                privkey = privkey,
                static = static_block,
            )
        }
        None => format!(
            "# Generated by WebCraft deploy — site: {site} (HTTP, static)\n\
             # Static file serving via Nginx\n\n\
             server {{\n\
             \x20   listen 80;\n\
             \x20   server_name {sname};\n\n\
             {static}\n\
             }}\n",
            site = site_name,
            sname = server_name,
            static = static_block,
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::{clean_ssh_output, header_u64, nginx_probe_command};

    #[test]
    fn https_probe_uses_resolve_so_sni_matches_server_name() {
        // Regression 2026-11-23: `https://localhost -H Host: domain` makes
        // TLS SNI=localhost, nginx selects the default server (403) and a
        // correct deploy was wrongly rolled back.
        let cmd = nginx_probe_command("burrs.cloud", true);
        assert!(cmd.contains("--resolve 'burrs.cloud:443:127.0.0.1'"));
        assert!(cmd.contains("https://burrs.cloud/"));
        assert!(!cmd.contains("https://localhost/"));
        assert!(cmd.contains(" -k "));
    }

    #[test]
    fn http_probe_uses_resolve_on_port_80() {
        let cmd = nginx_probe_command("burrs.cloud", false);
        assert!(cmd.contains("--resolve 'burrs.cloud:80:127.0.0.1'"));
        assert!(cmd.contains("http://burrs.cloud/"));
        assert!(!cmd.contains(" -k "));
    }

    #[test]
    fn clean_ssh_output_strips_password_prompt() {
        let raw = "root@host's password: \nHTTP/1.1 403 Forbidden\n\nContent-Length: 153\n";
        let cleaned = clean_ssh_output(raw);
        assert!(!cleaned.contains("password"));
        assert!(cleaned.contains("403 Forbidden"));
        assert!(cleaned.contains("Content-Length: 153"));
    }

    #[test]
    fn header_u64_reads_content_length_case_insensitively() {
        let out = "HTTP/1.1 200 OK\r\nServer: nginx\r\nContent-Type: text/html\r\nContent-Length: 40398\r\n";
        assert_eq!(header_u64(out, "content-length:"), Some(40398));
    }

    #[test]
    fn header_u64_ignores_missing_or_malformed_values() {
        assert_eq!(header_u64("HTTP/1.1 200 OK\r\n", "content-length:"), None);
        assert_eq!(
            header_u64("HTTP/1.1 200 OK\r\nContent-Length: chunked\r\n", "content-length:"),
            None
        );
    }
}
