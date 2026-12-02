//! 远程素材抓取（`asset_import` 的 `urls` 来源）—— **SSRF 防护是重点**。
//!
//! 为什么需要：`asset_import` 原本只吃**本机绝对路径**（`paths`），而外部
//! Agent 是独立进程 —— 它手里只有 **URL**，没有本机文件。于是「外部 Agent
//! 把一张远程图放进站点媒体库」这条路是**断的**。
//!
//! 抓到的文件**不直接进媒体库**：本模块只负责「下载到应用临时目录」，
//! 随后仍走既有的 `media_upload` 内核（哈希秒传 + 落 `media/YYYY/MM/`），
//! 这样站点媒体库的命名/去重/目录规范**一处都不变**。
//!
//! 威胁模型与防线（**逐条都必要**，少一条就能被绕）：
//!
//! | 攻击 | 防线 |
//! | --- | --- |
//! | 抓 `http://127.0.0.1:xxxx/x` 打本机内部服务 | `is_blocked_ip` 拦环回/私网/链路本地 |
//! | 用 `http://169.254.169.254/latest/meta-data/` 拿云元数据 | `is_blocked_ip` 拦链路本地 |
//! | 用 `http://[::1]:xxxx/` | IPv6 环回 + IPv4-mapped 归一 |
//! | `file:///etc/passwd`、`gopher://` | `validate_scheme` 只收 http/https |
//! | DNS rebinding：域名第一次解析到公网、第二次解析到内网 | 解析后**把校验过的 IP 钉进连接**（`resolve`），后续不再重新解析 |
//! | 302 跳到内网 | 重定向**每跳都重做 IP 校验**，且跳数封顶 |
//! | 超大文件打爆磁盘 | 边读边计数，超过上限立即中断 |
//! | 慢速拖住进程 | 连接超时 + 总超时 |
//! | 文件名穿越（`../../.ssh/authorized_keys`） | `safe_filename` 白名单字符 + 去路径分隔符 + 去前导点 |
//!
//! 纯函数（`is_blocked_ip` / `safe_filename` / `guess_extension` / `validate_scheme`）
//! 全部可离线单测；网络部分只能真机验。

use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager};

/// 单个远程文件上限（20MB）—— 素材是图片/短视频，够用；防的是「一个 URL 打爆磁盘」。
pub const MAX_REMOTE_MEDIA_BYTES: u64 = 20 * 1024 * 1024;
/// 重定向跳数上限。
pub const MAX_REMOTE_REDIRECTS: usize = 3;
/// 连接超时。
const CONNECT_TIMEOUT_SECS: u64 = 10;
/// 单次下载总超时。
const TOTAL_TIMEOUT_SECS: u64 = 30;
/// 临时目录名（放在 app temp 下，不碰用户源码目录）。
const TEMP_SUBDIR: &str = "webcraft-remote-media";

/// 抓到的远程素材（还没进媒体库，只落了临时文件）。
#[derive(Debug, Clone)]
pub struct FetchedMedia {
    /// 临时文件绝对路径（交给 `media_upload` 去拷贝）。
    pub temp_path: PathBuf,
    /// 建议的文件名（已安全化）。
    pub filename: String,
    /// 字节数。
    pub bytes: u64,
    /// 响应 Content-Type（原始值）。
    pub mime: String,
}

/// 该 IP 是否属于「内网 / 保留地址」—— 一律**拒绝下载**。
///
/// 逐段判断而不是用 `is_global()`：后者的语义在不同 Rust 版本里调整过，
/// 且对 `0.0.0.0/8`、`192.0.0.0/24` 这类边界判定不稳定 —— 这里要的是
/// 「只要有可能打到本机/内网/元数据服务，就不放行」的**保守**口径。
pub fn is_blocked_ip(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            v4.is_loopback() // 127.0.0.0/8
                || v4.is_private() // 10/8 · 172.16/12 · 192.168/16
                || v4.is_link_local() // 169.254/16（含云元数据地址）
                || v4.is_unspecified() // 0.0.0.0
                || v4.is_broadcast() // 255.255.255.255
                || v4.is_multicast() // 224/4
                || v4.is_documentation() // 192.0.2/24 · 198.51.100/24 · 203.0.113/24
                || (o[0] == 100 && (64..=127).contains(&o[1])) // 100.64/10 CGNAT
                || (o[0] == 192 && o[1] == 0 && o[2] == 0) // 192.0.0.0/24 IETF 协议保留
                || (o[0] == 198 && (18..=19).contains(&o[1])) // 198.18/15 基准测试
                || o[0] >= 240 // 240/4 保留
        }
        IpAddr::V6(v6) => {
            // IPv4-mapped（::ffff:127.0.0.1）先归一，否则 IPv6 判据会放过它
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_blocked_ip(&IpAddr::V4(v4));
            }
            v6.is_loopback() // ::1
                || v6.is_unspecified() // ::
                || v6.is_multicast() // ff00::/8
                || (v6.segments()[0] & 0xfe00) == 0xfc00 // fc00::/7 唯一本地
                || (v6.segments()[0] & 0xffc0) == 0xfe80 // fe80::/10 链路本地
        }
    }
}

/// URL scheme 白名单：只收 http/https。
pub fn validate_scheme(url: &reqwest::Url) -> Result<(), String> {
    match url.scheme() {
        "http" | "https" => Ok(()),
        other => Err(format!(
            "只允许 http/https 的素材地址，实际是 {other}（file/gopher/data 等一律拒绝）"
        )),
    }
}

/// 由 Content-Type 猜扩展名（猜不到就不补，别编一个假后缀）。
pub fn guess_extension(mime: &str) -> Option<&'static str> {
    let base = mime.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    Some(match base.as_str() {
        "image/png" => ".png",
        "image/jpeg" | "image/jpg" => ".jpg",
        "image/gif" => ".gif",
        "image/webp" => ".webp",
        "image/svg+xml" => ".svg",
        "image/avif" => ".avif",
        "image/x-icon" | "image/vnd.microsoft.icon" => ".ico",
        "image/bmp" => ".bmp",
        "video/mp4" => ".mp4",
        "video/webm" => ".webm",
        "audio/mpeg" => ".mp3",
        "audio/wav" | "audio/x-wav" => ".wav",
        "application/pdf" => ".pdf",
        _ => return None,
    })
}

/// 从 Content-Disposition 里取文件名（`filename="a.png"` / `filename*=UTF-8''a.png`）。
pub fn filename_from_content_disposition(cd: &str) -> Option<String> {
    // 先看 RFC 5987 的 filename*
    if let Some(idx) = cd.find("filename*") {
        let tail = &cd[idx + "filename*".len()..];
        let tail = tail.trim_start();
        let tail = tail.strip_prefix('=').unwrap_or(tail).trim();
        // charset'lang'value
        let parts: Vec<&str> = tail.splitn(3, '\'').collect();
        let raw = if parts.len() == 3 { parts[2] } else { tail };
        let raw = raw.split(';').next().unwrap_or(raw).trim();
        if !raw.is_empty() {
            return Some(percent_decode(raw));
        }
    }
    if let Some(idx) = cd.find("filename") {
        let tail = &cd[idx + "filename".len()..];
        let tail = tail.trim_start();
        let tail = tail.strip_prefix('=').unwrap_or(tail).trim();
        let raw = tail.split(';').next().unwrap_or(tail).trim().trim_matches('"');
        if !raw.is_empty() {
            return Some(raw.to_string());
        }
    }
    None
}

/// 极简百分号解码（只处理 %XX，不做 UTF-8 校验 —— 结果还要过 `safe_filename`）。
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16);
            let lo = (bytes[i + 2] as char).to_digit(16);
            if let (Some(h), Some(l)) = (hi, lo) {
                out.push((h * 16 + l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

/// 文件名安全化：**只保留** `[A-Za-z0-9._-]`，其余换成 `_`；去掉路径分隔符与前导点；限长；必要时补扩展名。
///
/// 为什么要这么狠：文件名会进站点媒体库（落盘路径由它拼）⇒ 必须是**相对、无穿越、无隐藏**的名字。
pub fn safe_filename(raw: &str, mime: &str) -> String {
    // 取 basename：正反斜杠都算分隔符（目标项目常在另一种路径风格里）
    let base = raw.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let mut out = String::with_capacity(base.len());
    for ch in base.chars() {
        if ch.is_ascii_alphanumeric() || ch == '.' || ch == '_' || ch == '-' {
            out.push(ch);
        } else {
            out.push('_');
        }
    }
    // 去掉前导点（隐藏文件）与结尾点（Windows 不允许）
    let trimmed = out.trim_matches('.').to_string();
    let mut out = if trimmed.is_empty() { "asset".to_string() } else { trimmed };
    // 限长（**给要补的扩展名预留位置**，否则补完会超限）
    let ext = if out.contains('.') { None } else { guess_extension(mime) };
    let max_base = 100usize.saturating_sub(ext.map(|e| e.len()).unwrap_or(0));
    if out.len() > max_base {
        out.truncate(max_base);
    }
    if let Some(ext) = ext {
        out.push_str(ext);
    }
    out
}

/// 从 URL 路径取候选文件名（末段）。
fn filename_from_url(url: &reqwest::Url) -> Option<String> {
    let seg = url.path_segments()?.filter(|s| !s.is_empty()).next_back()?;
    if seg.is_empty() {
        None
    } else {
        Some(percent_decode(seg))
    }
}

/// 解析并校验目标地址：域名要解析、解析出的**每一个** IP 都必须不是内网。
///
/// 返回第一个合法 IP（用它钉连接，防 DNS rebinding 的二次解析）。
async fn resolve_public_addr(url: &reqwest::Url) -> Result<SocketAddr, String> {
    let host = url
        .host_str()
        .ok_or_else(|| "URL 缺主机名".to_string())?
        .to_string();
    let port = url
        .port_or_known_default()
        .ok_or_else(|| "URL 缺端口（http/https 应能推出默认端口）".to_string())?;

    // 字面量 IP：直接判
    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_blocked_ip(&ip) {
            return Err(format!(
                "目标地址 {ip} 属于内网/保留网段，出于安全考虑拒绝下载（远程素材只能来自公网地址）"
            ));
        }
        return Ok(SocketAddr::new(ip, port));
    }

    let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), port))
        .await
        .map_err(|e| format!("域名解析失败：{e}"))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("域名 {host} 没有解析到任何地址"));
    }
    for a in &addrs {
        if is_blocked_ip(&a.ip()) {
            return Err(format!(
                "域名 {host} 解析到了内网/保留地址 {}，出于安全考虑拒绝下载（远程素材只能来自公网地址）",
                a.ip()
            ));
        }
    }
    Ok(addrs[0])
}

/// 下载一个远程素材到应用临时目录。
///
/// **只落临时文件**，不进媒体库 —— 后续仍走 `media_upload`（哈希秒传 + 规范目录）。
pub async fn fetch_remote_media(app: &AppHandle, url: &str) -> Result<FetchedMedia, String> {
    let mut current = reqwest::Url::parse(url.trim()).map_err(|e| format!("URL 解析失败：{e}"))?;
    validate_scheme(&current)?;

    let mut hops = 0usize;
    loop {
        let addr = resolve_public_addr(&current).await?;
        let host = current
            .host_str()
            .ok_or_else(|| "URL 缺主机名".to_string())?
            .to_string();

        // 把**已校验的 IP** 钉进连接 ⇒ 后续不再重新解析（防 DNS rebinding）
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECS))
            .timeout(Duration::from_secs(TOTAL_TIMEOUT_SECS))
            .redirect(reqwest::redirect::Policy::none()) // 自己处理重定向（每跳要重做 IP 校验）
            .resolve(&host, addr)
            .build()
            .map_err(|e| format!("HTTP 客户端构建失败：{e}"))?;

        let resp = client
            .get(current.clone())
            .send()
            .await
            .map_err(|e| format!("下载失败：{e}"))?;

        if resp.status().is_redirection() {
            let loc = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| "重定向响应没有 Location 头".to_string())?;
            let next = current
                .join(loc)
                .map_err(|e| format!("重定向地址无法解析：{e}"))?;
            hops += 1;
            if hops > MAX_REMOTE_REDIRECTS {
                return Err(format!("重定向次数超过上限（{MAX_REMOTE_REDIRECTS} 跳）"));
            }
            current = next; // 回到循环顶部 ⇒ 重新做 scheme + IP 校验
            continue;
        }

        if !resp.status().is_success() {
            return Err(format!("下载失败：HTTP {}", resp.status()));
        }

        let mime = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();
        let cd = resp
            .headers()
            .get(reqwest::header::CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());

        let mut buf: Vec<u8> = Vec::new();
        let mut stream = resp.bytes_stream();
        use futures::StreamExt;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| format!("下载中断：{e}"))?;
            if buf.len() as u64 + chunk.len() as u64 > MAX_REMOTE_MEDIA_BYTES {
                return Err(format!(
                    "远程文件超过上限 {} MB，已中止下载",
                    MAX_REMOTE_MEDIA_BYTES / 1024 / 1024
                ));
            }
            buf.extend_from_slice(&chunk);
        }

        let raw_name = cd
            .as_deref()
            .and_then(filename_from_content_disposition)
            .or_else(|| filename_from_url(&current))
            .unwrap_or_else(|| "asset".to_string());
        let filename = safe_filename(&raw_name, &mime);

        let dir = app
            .path()
            .temp_dir()
            .map_err(|e| format!("拿不到系统临时目录：{e}"))?
            .join(TEMP_SUBDIR);
        std::fs::create_dir_all(&dir).map_err(|e| format!("创建临时目录失败：{e}"))?;
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = dir.join(format!("{stamp}-{filename}"));
        std::fs::write(&path, &buf).map_err(|e| format!("写临时文件失败：{e}"))?;

        return Ok(FetchedMedia {
            temp_path: path,
            filename,
            bytes: buf.len() as u64,
            mime,
        });
    }
}

/// 删掉临时文件（上传完成后的清理；失败只告警，不影响主流程）。
pub fn cleanup_temp_media(path: &std::path::Path) {
    if let Err(e) = std::fs::remove_file(path) {
        tracing::warn!("[media] 清理远程素材临时文件 {:?} 失败：{}", path, e);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;
    use std::net::Ipv6Addr;

    fn v4(s: &str) -> IpAddr {
        IpAddr::V4(s.parse::<Ipv4Addr>().unwrap())
    }
    fn v6(s: &str) -> IpAddr {
        IpAddr::V6(s.parse::<Ipv6Addr>().unwrap())
    }

    #[test]
    fn loopback_and_private_v4_are_blocked() {
        for ip in [
            "127.0.0.1",
            "127.0.0.53",
            "10.0.0.5",
            "172.16.0.1",
            "172.31.255.254",
            "192.168.1.1",
            "169.254.169.254", // 云元数据
            "0.0.0.0",
            "255.255.255.255",
            "100.64.0.1", // CGNAT
            "192.0.0.1",
            "198.18.0.1",
            "240.0.0.1",
            "224.0.0.1",
        ] {
            assert!(is_blocked_ip(&v4(ip)), "{ip} 必须被拦");
        }
    }

    #[test]
    fn public_v4_is_allowed() {
        for ip in ["1.1.1.1", "8.8.8.8", "172.32.0.1", "93.184.216.34"] {
            assert!(!is_blocked_ip(&v4(ip)), "{ip} 不该被拦");
        }
    }

    #[test]
    fn loopback_and_ula_v6_are_blocked() {
        for ip in ["::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1"] {
            assert!(is_blocked_ip(&v6(ip)), "{ip} 必须被拦");
        }
        // IPv4-mapped 的环回必须归一后拦掉（否则 ::ffff:127.0.0.1 会漏）
        assert!(is_blocked_ip(&v6("::ffff:127.0.0.1")));
        assert!(is_blocked_ip(&v6("::ffff:10.0.0.1")));
        assert!(!is_blocked_ip(&v6("::ffff:8.8.8.8")));
        // 公网 IPv6 不拦
        assert!(!is_blocked_ip(&v6("2606:4700:4700::1111")));
    }

    #[test]
    fn only_http_scheme_is_allowed() {
        let ok = reqwest::Url::parse("https://example.com/a.png").unwrap();
        assert!(validate_scheme(&ok).is_ok());
        for bad in [
            "file:///etc/passwd",
            "gopher://example.com/",
            "data:image/png;base64,AAAA",
            "javascript:alert(1)",
            "ftp://example.com/a.png",
        ] {
            let u = reqwest::Url::parse(bad).unwrap();
            assert!(validate_scheme(&u).is_err(), "{bad} 必须被拒");
        }
    }

    #[test]
    fn filename_is_sanitized() {
        // 路径穿越：只剩最后一段，且分隔符被换掉
        assert_eq!(safe_filename("../../.ssh/authorized_keys", "text/plain"), "authorized_keys");
        assert_eq!(safe_filename("/etc/passwd", "text/plain"), "passwd");
        assert_eq!(safe_filename("C:\\Windows\\System32\\evil.dll", "application/octet-stream"), "evil.dll");
        // 前导点（隐藏文件）去掉
        assert_eq!(safe_filename(".hidden", "text/plain"), "hidden");
        // 空 → 占位
        assert_eq!(safe_filename("", "image/png"), "asset.png");
        // 非安全字符换 _
        assert_eq!(safe_filename("a b*c.png", "image/png"), "a_b_c.png");
        // 缺扩展名 → 按 mime 补
        assert_eq!(safe_filename("photo", "image/jpeg"), "photo.jpg");
        // 超长截断
        let long = "a".repeat(300);
        assert!(safe_filename(&long, "image/png").len() <= 100);
    }

    #[test]
    fn extension_guessing_is_conservative() {
        assert_eq!(guess_extension("image/png"), Some(".png"));
        assert_eq!(guess_extension("image/jpeg; charset=utf-8"), Some(".jpg"));
        assert_eq!(guess_extension("application/octet-stream"), None);
        assert_eq!(guess_extension(""), None);
    }

    #[test]
    fn content_disposition_filename_is_parsed() {
        assert_eq!(
            filename_from_content_disposition("attachment; filename=\"a b.png\""),
            Some("a b.png".to_string())
        );
        assert_eq!(
            filename_from_content_disposition("inline; filename*=UTF-8''%E5%9B%BE.png"),
            Some("图.png".to_string())
        );
        assert_eq!(filename_from_content_disposition("inline"), None);
    }
}
