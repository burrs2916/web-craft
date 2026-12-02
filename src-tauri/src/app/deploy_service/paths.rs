use super::*;

/// 部署 dist 探测顺序（第二十三轮）：活动模板标记优先，其余模板兜底。
///
/// 四个模板产物按 {workDir}/{framework}/ 隔离共存，历史实现按固定顺序取首个
/// 含 index.html 的目录——最近生成的是 angular 时，若 static-html 目录也有产物
/// 就会被误认。这里把标记目录提到最前；标记缺失/非法时退回固定顺序（纯函数，便于锁测试）。
fn ordered_framework_probe(marked: Option<&str>) -> Vec<&'static str> {
    let mut probe: Vec<&'static str> = vec!["static-html", "vue", "react", "angular", "svelte"];
    if let Some(fw) = marked {
        let fw = fw.trim().to_string();
        if let Some(pos) = probe.iter().position(|n| *n == fw) {
            let hit: &'static str = probe.remove(pos);
            probe.insert(0, hit);
        }
    }
    probe
}

/// 已知模板目录名（legacy 布局 {workDir}/{framework}/）。子目录扫描兜底时跳过
/// 这些名字 —— 它们已在模板探测里查过，且新布局（2026-11-23 目录=英文工程名）
/// 下不会出现模板名目录。
const KNOWN_FRAMEWORK_DIRS: [&str; 5] = ["static-html", "vue", "react", "angular", "svelte"];

impl DeployService {
    /// 解析站点本地 dist/ 目录路径。
    /// 优先使用 deploy_config_json 中的 dist_dir 覆盖；否则取 local_workdir/dist。
    /// local_workdir 为空时返回错误（需先绑定网站）。
    /// 路径不存在则返回错误。
    pub fn resolve_static_dist(data_dir: &Path, site: &Site) -> Result<PathBuf> {
        let deploy_config: serde_json::Value =
            serde_json::from_str(&site.deploy_config_json).unwrap_or(serde_json::json!({}));

        let dist_dir = if let Some(override_dir) = deploy_config.get("dist_dir").and_then(|v| v.as_str()) {
            // 绝对路径直接用，相对路径基于 data_dir
            let p = PathBuf::from(override_dir);
            if p.is_absolute() {
                p
            } else {
                data_dir.join(p)
            }
        } else if site.local_workdir.trim().is_empty() {
            // local_workdir 未设置：站点尚未绑定网站
            return Err(Error::Cms(
                "站点尚未绑定网站，本地工作目录为空（请先在站点详情页绑定已发布网站）".into(),
            ));
        } else {
            // 产物目录解析（2026-11-23 起产物目录 = {workdir}/{英文工程名}/，目录名
            // 不再含模板名；模板名目录只是历史布局）。按证据链逐级探测：
            let workdir = site.local_workdir.trim();
            let build_cfg: serde_json::Value =
                serde_json::from_str(&site.build_config_json).unwrap_or(serde_json::json!({}));
            let mut found: Option<PathBuf> = None;

            // 1) 站点显式声明的模板（legacy 布局）→ 锁定该模板的 dist
            if let Some(fw) = deploy_config
                .get("framework")
                .and_then(|v| v.as_str())
                .or_else(|| build_cfg.get("framework").and_then(|v| v.as_str()))
                .filter(|s| !s.is_empty())
            {
                let p = PathBuf::from(workdir).join(fw);
                if p.join("dist").join("index.html").is_file() {
                    found = Some(p.join("dist"));
                }
            }

            // 2) legacy 模板目录探测：优先活动模板标记（第二十三轮），再固定顺序兜底
            if found.is_none() {
                let marked = crate::interface::commands::active_framework::read_active_framework_from(workdir)
                    .map(|m| m.active_framework);
                for name in ordered_framework_probe(marked.as_deref()) {
                    let p = PathBuf::from(workdir).join(name);
                    if p.join("dist").join("index.html").is_file() {
                        found = Some(p.join("dist"));
                        break;
                    }
                }
            }

            // 3) 英文工程名目录（新布局）：扫描一级子目录取首个含 dist/index.html 的
            //    产物目录（排除点开头目录与已知模板名目录，按目录名排序保证确定性）。
            //    workdir 是单场景绑定的产物根，正常只有一个产物目录，首个命中即目标。
            if found.is_none() {
                if let Ok(entries) = std::fs::read_dir(workdir) {
                    let mut subdirs: Vec<PathBuf> = entries
                        .flatten()
                        .map(|e| e.path())
                        .filter(|p| {
                            p.is_dir()
                                && p.file_name()
                                    .and_then(|n| n.to_str())
                                    .map(|n| !n.starts_with('.') && !KNOWN_FRAMEWORK_DIRS.contains(&n))
                                    .unwrap_or(false)
                        })
                        .collect();
                    subdirs.sort();
                    for p in subdirs {
                        if p.join("dist").join("index.html").is_file() {
                            found = Some(p.join("dist"));
                            break;
                        }
                    }
                }
            }

            // 4) 回退：兼容置于 {workdir}/dist 的旧布局
            found.unwrap_or_else(|| PathBuf::from(workdir).join("dist"))
        };

        if !dist_dir.is_dir() {
            return Err(Error::Cms(format!(
                "本地构建产物不存在: {}（先完成站点构建再部署）",
                dist_dir.display()
            )));
        }
        Ok(dist_dir)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_defaults_to_fixed_order_without_marker() {
        assert_eq!(
            ordered_framework_probe(None),
            vec!["static-html", "vue", "react", "angular", "svelte"]
        );
    }

    #[test]
    fn probe_puts_marked_framework_first() {
        assert_eq!(
            ordered_framework_probe(Some("angular")),
            vec!["angular", "static-html", "vue", "react", "svelte"]
        );
        assert_eq!(
            ordered_framework_probe(Some("react")),
            vec!["react", "static-html", "vue", "angular", "svelte"]
        );
    }

    #[test]
    fn probe_ignores_unknown_marker() {
        // 标记非法（老 workdir / 生成过又被手改）→ 回退固定顺序，不误认
        assert_eq!(
            ordered_framework_probe(Some("not-a-fw")),
            vec!["static-html", "vue", "react", "angular", "svelte"]
        );
        assert_eq!(
            ordered_framework_probe(Some("")),
            vec!["static-html", "vue", "react", "angular", "svelte"]
        );
    }
}
