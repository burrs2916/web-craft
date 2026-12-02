//! adopted 写回保护（账本 §6.1 / §6.2 · M5-B 残片引擎半）。
//!
//! 背景：P0 已把「清理」做成 manifest 门禁（非本工具拥有的目录拒绝清空），
//! 但**覆盖写**仍有一条静默破坏面：输出目录里存在**与产物同名、却不是本工具
//! 写过的文件**（用户手放的、或接管项目里原有的）时，`std::fs::write` 会直接
//! 覆盖用户内容。账本定的契约是「写前 diff 并请求确认；冲突保留源文件为 `.orig`」。
//!
//! 本模块只提供**纯决策 + diff + 备份**三件内核，不碰 Tauri：
//! - [`decide_write`]：给定归属事实，输出 Write / RejectConflict / BackupAndWrite；
//! - [`build_conflict`]：把新旧内容做成可序列化的冲突报告（行级 diff，截断保护）；
//! - [`backup_file_to_orig`]：把现有文件保留为 `<rel>.orig`，**首次备份优先**
//!   （重复冲突不覆盖 `.orig`，保证用户原始源码永远在）。
//!
//! 接线在 `interface/commands/codegen.rs` 的 write_preview_file / write_publish_file /
//! check_write_conflicts：默认拒绝并回 `WC_WRITE_CONFLICT:{json}`，前端确认后才带
//! `allow_overwrite=true` 重试（引擎半本轮落地；确认交互属 M4-B 向导批）。

use std::path::Path;

use serde::Serialize;

/// 冲突错误的机器可读前缀（前端 parseWriteConflict 与此对齐）
pub const WRITE_CONFLICT_PREFIX: &str = "WC_WRITE_CONFLICT:";
/// 冲突备份后缀：`index.html` → `index.html.orig`
pub const ORIG_SUFFIX: &str = ".orig";

/// 一次冲突覆盖写所需的最小事实（camelCase wire，与 TS WriteConflictDto 对齐）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteConflict {
    /// 输出目录内的相对路径（已 normalize）
    pub rel: String,
    pub old_bytes: usize,
    pub new_bytes: usize,
    pub old_lines: usize,
    pub new_lines: usize,
    /// diff 统计（非逐行模式时为两侧中段行数差，见 diff_truncated）
    pub added: usize,
    pub removed: usize,
    /// unified 风格预览（'-' 旧 / '+' 新 / ' ' 上下文）；过大时为摘要文字
    pub diff_preview: String,
    /// true = 逐行 diff 被截断或未生成（文件过大 / 预览行数封顶）
    pub diff_truncated: bool,
    /// 确认后将保留为的位置（可能已存在更早的 `.orig`，见 backup_file_to_orig）
    pub backup_rel: String,
    /// "owner-change" = 输出目录归属锁冲突；其余/缺省 = 同名他人文件冲突。
    /// 前端 formatWriteConflictMessage 据此决定用归属说明还是行级 diff 话术。
    #[serde(skip_serializing_if = "String::is_empty")]
    pub kind: String,
}

// ── 输出目录归属锁（三条链路共用同一出口，防互相覆盖）──────────────────
//
// manifest 原先只有 tool/version/framework/files/updatedAt，于是「别的链路
// 刚生成的产物」也被 decide_write 当成「本工具文件」放行。这里补上归属事实：
// 谁（sceneId + framework + chain）、第几代、以及一份防手改的指纹。
// 放行判据只锁 sceneId（2026-11-23 起）：产物目录 = {workDir}/{英文工程名}/，
// 一个场景只有一个产物目录，框架是清单溯源字段而非归属键——同场景换模板
// 重新预览/发布是正常再生，不该弹确认；跨场景、指纹不符才拦。

/// 归属冲突的机器可读 kind（与 TS formatWriteConflictMessage 对齐）
pub const OWNER_CONFLICT_KIND: &str = "owner-change";

/// 本次写入者的事实
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutputOwner {
    pub scene_id: String,
    pub framework: String,
    pub chain: String,
}

/// 从 manifest 读出的上一次归属事实（由 commands/codegen.rs 组装）
#[derive(Debug, Clone, Default)]
pub struct OwnerFacts {
    pub has_manifest: bool,
    pub scene_id: String,
    pub framework: String,
    pub chain: String,
    pub generation: u64,
    pub base_hash: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OwnerDecision {
    Allow,
    NeedsConfirm,
}

/// FNV-1a 64：稳定、零依赖的归属指纹。生成代数一并入串，改任一字段都会失配。
pub fn owner_hash(scene_id: &str, framework: &str, chain: &str, generation: u64) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in format!("{}|{}|{}|{}", scene_id, framework, chain, generation).bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{:016x}", h)
}

pub fn owner_integrity_ok(f: &OwnerFacts) -> bool {
    !f.base_hash.is_empty()
        && f.base_hash == owner_hash(&f.scene_id, &f.framework, &f.chain, f.generation)
}

/// 归属裁决（纯函数）：
/// - 已显式确认 → 放行；
/// - 无清单 / v1 老清单（sceneId 为空）→ 放行，升级不破坏既有工作目录；
/// - 指纹不符 → 要确认；
/// - 同场景 + 同框架 → 放行（chain / generation 只作出处与代数记录）；
/// - 其余（跨场景、跨框架）→ 要确认。
pub fn decide_owner_write(
    facts: &OwnerFacts,
    next: &OutputOwner,
    allow_owner_change: bool,
) -> OwnerDecision {
    if allow_owner_change {
        return OwnerDecision::Allow;
    }
    if !facts.has_manifest || facts.scene_id.is_empty() {
        return OwnerDecision::Allow;
    }
    if !owner_integrity_ok(facts) {
        return OwnerDecision::NeedsConfirm;
    }
    if facts.scene_id == next.scene_id {
        // 2026-11-23 目录=英文工程名：框架差异不再拦截（框架只是溯源字段，
        // 一个场景一个产物目录，换模板重生成是同一归属下的正常再生）。
        OwnerDecision::Allow
    } else {
        OwnerDecision::NeedsConfirm
    }
}

fn chain_label(chain: &str) -> &str {
    match chain {
        "editor" => "发布预览",
        "studio" => "AI 复刻工作台",
        "agent" => "外部 Agent API",
        "" => "未标注链路",
        other => other,
    }
}

/// 归属冲突报告：复用 WC_WRITE_CONFLICT wire 形状，让既有 diff 确认弹窗
/// 无需改动就能展示；说明文字放在 diffPreview，前端直接原样呈现。
pub fn build_owner_conflict(facts: &OwnerFacts, next: &OutputOwner) -> WriteConflict {
    let reason = if !facts.scene_id.is_empty() && !owner_integrity_ok(facts) {
        "清单归属指纹校验失败（manifest 可能被手工改动）"
    } else {
        "输出目录上次属于另一个场景"
    };
    let message = format!(
        "输出目录归属已变化，本次没有清理、也没有写入任何文件。原因：{}。\n上次：场景 {} · {} 框架 · 由{}生成（第 {} 代）。\n本次：场景 {} · {} 框架 · 由{}写入。\n只有「同一场景」才会自动续写（框架是溯源字段，不参与归属裁决）；跨场景或清单被改动都必须显式确认，避免一条链路覆盖另一条链路的产物。",
        reason,
        if facts.scene_id.is_empty() { "(旧版清单未记录)" } else { &facts.scene_id },
        if facts.framework.is_empty() { "(未知)" } else { &facts.framework },
        chain_label(&facts.chain),
        facts.generation,
        next.scene_id,
        next.framework,
        chain_label(&next.chain),
    );
    WriteConflict {
        rel: ".webcraft-manifest.json".to_string(),
        old_bytes: 0,
        new_bytes: 0,
        old_lines: 1,
        new_lines: 1,
        added: 0,
        removed: 0,
        diff_preview: message,
        diff_truncated: false,
        backup_rel: ".webcraft-manifest.json.orig".to_string(),
        kind: OWNER_CONFLICT_KIND.to_string(),
    }
}

/// 覆盖写决策（纯函数，便于单测）
#[derive(Debug, PartialEq, Eq)]
pub enum WriteDecision {
    /// 新文件 / 本工具登记过 / 独占沙箱目录：直接写
    Write,
    /// 他人文件且未确认：拒绝，返回冲突报告
    RejectConflict,
    /// 他人文件但用户已确认：先 `.orig` 保留原件，再写
    BackupAndWrite,
}

/// 归属判定核心：只有「文件已存在 && 不在清单 && 不在独占沙箱」才构成冲突。
/// `allow_overwrite` 是用户对冲突的显式确认（对应 UI「保留原件并覆盖」）。
pub fn decide_write(
    file_exists: bool,
    in_manifest: bool,
    inside_app_data: bool,
    allow_overwrite: bool,
) -> WriteDecision {
    if !file_exists || in_manifest || inside_app_data {
        WriteDecision::Write
    } else if allow_overwrite {
        WriteDecision::BackupAndWrite
    } else {
        WriteDecision::RejectConflict
    }
}

/// `.orig` 备份路径：追加后缀，不改动目录层级
pub fn orig_rel(rel: &str) -> String {
    format!("{}{}", rel, ORIG_SUFFIX)
}

/// LCS 逐行 diff 的单侧中段行数上限（801×801 单元 ≈ 2.5MB，够覆盖常见产物文件）
const DIFF_MAX_SIDE_LINES: usize = 800;
/// diff 预览输出行数上限（超出截断，标记 diff_truncated）
const DIFF_MAX_PREVIEW_LINES: usize = 240;

fn split_lines(s: &str) -> Vec<&str> {
    s.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect()
}

/// 行级 diff：返回 (unified 预览, added, removed, truncated)。
/// 策略：掐公共前后缀 → 中段 LCS；中段过大时退化为摘要（计数仍给，标记截断）。
pub fn line_diff(old: &str, new: &str) -> (String, usize, usize, bool) {
    let a = split_lines(old);
    let b = split_lines(new);

    let mut p = 0usize;
    while p < a.len() && p < b.len() && a[p] == b[p] {
        p += 1;
    }
    let mut s = 0usize;
    while s < a.len() - p && s < b.len() - p && a[a.len() - 1 - s] == b[b.len() - 1 - s] {
        s += 1;
    }
    let am = &a[p..a.len() - s];
    let bm = &b[p..b.len() - s];

    if am.is_empty() && bm.is_empty() {
        return (String::new(), 0, 0, false);
    }
    if am.len() > DIFF_MAX_SIDE_LINES || bm.len() > DIFF_MAX_SIDE_LINES {
        return (
            format!(
                "（差异过大：旧 {} 行 / 新 {} 行，未生成逐行预览）",
                a.len(),
                b.len()
            ),
            bm.len(),
            am.len(),
            true,
        );
    }

    // LCS（动态规划，行号序列）
    let (n, m) = (am.len(), bm.len());
    let mut dp = vec![vec![0u32; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            dp[i][j] = if am[i] == bm[j] {
                dp[i + 1][j + 1] + 1
            } else {
                dp[i + 1][j].max(dp[i][j + 1])
            };
        }
    }
    let mut ops: Vec<(char, &str)> = Vec::new();
    // 上下文行：变化区前后各带最多 3 行（不计入增删数），diff 弹窗里看得懂改在哪
    const CONTEXT_LINES: usize = 3;
    for k in p.saturating_sub(CONTEXT_LINES)..p {
        ops.push((' ', a[k]));
    }
    let (mut i, mut j) = (0usize, 0usize);
    while i < n && j < m {
        if am[i] == bm[j] {
            ops.push((' ', am[i]));
            i += 1;
            j += 1;
        } else if dp[i + 1][j] >= dp[i][j + 1] {
            ops.push(('-', am[i]));
            i += 1;
        } else {
            ops.push(('+', bm[j]));
            j += 1;
        }
    }
    while i < n {
        ops.push(('-', am[i]));
        i += 1;
    }
    while j < m {
        ops.push(('+', bm[j]));
        j += 1;
    }
    let tail_from = a.len() - s;
    for k in tail_from..(tail_from + CONTEXT_LINES).min(a.len()) {
        ops.push((' ', a[k]));
    }
    let added = ops.iter().filter(|(c, _)| *c == '+').count();
    let removed = ops.iter().filter(|(c, _)| *c == '-').count();

    let mut out = String::new();
    let mut lines = 0usize;
    let mut truncated = false;
    for (c, l) in &ops {
        if lines >= DIFF_MAX_PREVIEW_LINES {
            truncated = true;
            break;
        }
        out.push(*c);
        out.push_str(l);
        out.push('\n');
        lines += 1;
    }
    if truncated {
        out.push_str(&format!(
            "… 多行未展示，完整差异请在确认弹窗外对照文件）\n"
        ));
    }
    (out, added, removed, truncated)
}

/// 组装冲突报告（含行级 diff）。old 由调用方以 lossy 方式读出（二进制也安全）。
pub fn build_conflict(rel: &str, old: &str, new: &str) -> WriteConflict {
    let (diff_preview, added, removed, diff_truncated) = line_diff(old, new);
    WriteConflict {
        rel: rel.to_string(),
        old_bytes: old.len(),
        new_bytes: new.len(),
        old_lines: old.split('\n').count(),
        new_lines: new.split('\n').count(),
        added,
        removed,
        diff_preview,
        diff_truncated,
        backup_rel: orig_rel(rel),
        kind: String::new(),
    }
}

/// 把现有文件保留为 `<rel>.orig`。**首次备份优先**：`.orig` 已存在则原样保留
/// （里面是用户最初的源码），本次只汇报位置。返回 (orig 相对路径, 本次是否新写)。
pub fn backup_file_to_orig(dir: &Path, rel: &str) -> Result<(String, bool), String> {
    let src = dir.join(rel);
    let orig_rel_path = orig_rel(rel);
    let orig = dir.join(&orig_rel_path);
    if orig.exists() {
        return Ok((orig_rel_path, false));
    }
    if let Some(parent) = orig.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("create backup dir failed: {} ({})", e, parent.display()))?;
    }
    std::fs::copy(&src, &orig)
        .map_err(|e| format!("backup to {} failed: {}", orig_rel_path, e))?;
    Ok((orig_rel_path, true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decide_write_matrix() {
        // 新文件：直接写
        assert_eq!(decide_write(false, false, false, false), WriteDecision::Write);
        // 清单登记过：自家产物，直接覆盖
        assert_eq!(decide_write(true, true, false, false), WriteDecision::Write);
        // app_data 独占沙箱：直接覆盖
        assert_eq!(decide_write(true, false, true, false), WriteDecision::Write);
        // 他人文件未确认：拒绝
        assert_eq!(decide_write(true, false, false, false), WriteDecision::RejectConflict);
        // 他人文件已确认：备份后写
        assert_eq!(decide_write(true, false, false, true), WriteDecision::BackupAndWrite);
    }

    #[test]
    fn line_diff_counts_and_preview() {
        let old = "a\nb\nc\n";
        let new = "a\nB\nc\n";
        let (preview, added, removed, truncated) = line_diff(old, new);
        assert_eq!((added, removed, truncated), (1, 1, false));
        assert!(preview.contains("-b"));
        assert!(preview.contains("+B"));
        assert!(preview.contains(" a\n"));
    }

    #[test]
    fn line_diff_identical_is_empty() {
        let (preview, added, removed, truncated) = line_diff("x\ny\n", "x\ny\n");
        assert!(preview.is_empty());
        assert_eq!((added, removed, truncated), (0, 0, false));
    }

    #[test]
    fn line_diff_trims_common_context() {
        // 大文件只有中段一行不同：预览应很小，且计数精确
        let mut_old: Vec<String> = (0..500).map(|i| format!("line {}", i)).collect();
        let mut new: Vec<String> = mut_old.clone();
        new[300] = "changed".to_string();
        let (preview, added, removed, truncated) =
            line_diff(&mut_old.join("\n"), &new.join("\n"));
        assert_eq!((added, removed, truncated), (1, 1, false));
        assert!(preview.lines().count() < 10);
        assert!(preview.contains("+changed"));
    }

    #[test]
    fn line_diff_oversize_degrades_to_summary() {
        let big_old: String = (0..900).map(|i| format!("o{}", i)).collect::<Vec<_>>().join("\n");
        let big_new: String = (0..900).map(|i| format!("n{}", i)).collect::<Vec<_>>().join("\n");
        let (preview, added, removed, truncated) = line_diff(&big_old, &big_new);
        assert!(truncated);
        assert!(preview.contains("差异过大"));
        assert!(added > 0 && removed > 0);
    }

    #[test]
    fn orig_rel_naming_keeps_dirs() {
        assert_eq!(orig_rel("index.html"), "index.html.orig");
        assert_eq!(orig_rel("src/pages/Home.tsx"), "src/pages/Home.tsx.orig");
    }

    #[test]
    fn build_conflict_wire_shape_is_camel_case() {
        let c = build_conflict("index.html", "<p>old</p>\n", "<p>new</p>\n");
        let v = serde_json_value(&c);
        assert_eq!(v["rel"].as_str().unwrap(), "index.html");
        assert!(v.get("oldBytes").is_some());
        assert!(v.get("newBytes").is_some());
        assert!(v.get("diffPreview").is_some());
        assert!(v.get("diffTruncated").is_some());
        assert_eq!(v["backupRel"].as_str().unwrap(), "index.html.orig");
    }

    fn serde_json_value(c: &WriteConflict) -> serde_json::Value {
        serde_json::to_value(c).unwrap()
    }

    #[test]
    fn backup_preserves_first_orig_only() {
        let tmp = std::env::temp_dir().join(format!("wc_orig_test_{}", now_tag()));
        std::fs::create_dir_all(&tmp).unwrap();
        // 用户原始文件
        std::fs::write(tmp.join("a.html"), b"user original").unwrap();

        let (p1, created1) = backup_file_to_orig(&tmp, "a.html").unwrap();
        assert_eq!(p1, "a.html.orig");
        assert!(created1);
        assert_eq!(std::fs::read(tmp.join("a.html.orig")).unwrap(), b"user original");

        // 覆盖后再次冲突：.orig 必须仍是用户原件
        std::fs::write(tmp.join("a.html"), b"tool generated").unwrap();
        let (p2, created2) = backup_file_to_orig(&tmp, "a.html").unwrap();
        assert_eq!(p2, "a.html.orig");
        assert!(!created2);
        assert_eq!(std::fs::read(tmp.join("a.html.orig")).unwrap(), b"user original");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn backup_creates_nested_parent() {
        let tmp = std::env::temp_dir().join(format!("wc_orig_nested_{}", now_tag()));
        std::fs::create_dir_all(tmp.join("src/pages")).unwrap();
        std::fs::write(tmp.join("src/pages/Home.tsx"), b"vue source").unwrap();
        let (p, created) = backup_file_to_orig(&tmp, "src/pages/Home.tsx").unwrap();
        assert_eq!(p, "src/pages/Home.tsx.orig");
        assert!(created);
        assert!(tmp.join("src/pages/Home.tsx.orig").exists());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    fn now_tag() -> u128 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.subsec_nanos() as u128 + d.as_secs() as u128 * 1000)
            .unwrap_or(0)
    }

    fn owner(scene: &str, fw: &str, chain: &str) -> OutputOwner {
        OutputOwner {
            scene_id: scene.to_string(),
            framework: fw.to_string(),
            chain: chain.to_string(),
        }
    }

    fn owned_facts(scene: &str, fw: &str, chain: &str, gen: u64) -> OwnerFacts {
        OwnerFacts {
            has_manifest: true,
            scene_id: scene.to_string(),
            framework: fw.to_string(),
            chain: chain.to_string(),
            generation: gen,
            base_hash: owner_hash(scene, fw, chain, gen),
        }
    }

    #[test]
    fn owner_hash_is_stable_and_field_sensitive() {
        assert_eq!(owner_hash("s1", "vue", "editor", 1), owner_hash("s1", "vue", "editor", 1));
        assert_ne!(owner_hash("s1", "vue", "editor", 1), owner_hash("s1", "vue", "editor", 2));
        assert_ne!(owner_hash("s1", "vue", "editor", 1), owner_hash("s2", "vue", "editor", 1));
        assert_ne!(owner_hash("s1", "vue", "editor", 1), owner_hash("s1", "react", "editor", 1));
        assert_ne!(owner_hash("s1", "vue", "editor", 1), owner_hash("s1", "vue", "agent", 1));
    }

    #[test]
    fn owner_decision_matrix() {
        let next = owner("s1", "vue", "editor");
        // v1 legacy manifest (no owner) must not break existing workdirs
        assert_eq!(
            decide_owner_write(&OwnerFacts::default(), &next, false),
            OwnerDecision::Allow
        );
        let legacy = OwnerFacts { has_manifest: true, ..OwnerFacts::default() };
        assert_eq!(decide_owner_write(&legacy, &next, false), OwnerDecision::Allow);
        // same scene, different chain & framework = same owner, normal regeneration
        // (2026-11-23: framework is provenance only, dir name = English project name)
        let same = owned_facts("s1", "vue", "agent", 4);
        assert_eq!(decide_owner_write(&same, &next, false), OwnerDecision::Allow);
        let same_scene_other_fw = owned_facts("s1", "react", "editor", 1);
        assert_eq!(
            decide_owner_write(&same_scene_other_fw, &next, false),
            OwnerDecision::Allow
        );
        // different scene must ask (regardless of framework match)
        assert_eq!(
            decide_owner_write(&owned_facts("s2", "vue", "editor", 1), &next, false),
            OwnerDecision::NeedsConfirm
        );
        assert_eq!(
            decide_owner_write(&owned_facts("s2", "react", "agent", 1), &next, false),
            OwnerDecision::NeedsConfirm
        );
        // tampered manifest must ask
        let mut tampered = owned_facts("s1", "vue", "editor", 1);
        tampered.base_hash = "deadbeef".to_string();
        assert_eq!(decide_owner_write(&tampered, &next, false), OwnerDecision::NeedsConfirm);
        // explicit confirm unblocks every mismatch
        assert_eq!(decide_owner_write(&tampered, &next, true), OwnerDecision::Allow);
        assert_eq!(
            decide_owner_write(&owned_facts("s2", "vue", "editor", 1), &next, true),
            OwnerDecision::Allow
        );
    }

    #[test]
    fn owner_conflict_report_has_wire_kind_and_human_message() {
        let facts = owned_facts("s1", "vue", "studio", 3);
        let c = build_owner_conflict(&facts, &owner("s1", "react", "editor"));
        let v = serde_json_value(&c);
        assert_eq!(v["kind"].as_str().unwrap(), OWNER_CONFLICT_KIND);
        assert_eq!(v["rel"].as_str().unwrap(), ".webcraft-manifest.json");
        let msg = v["diffPreview"].as_str().unwrap();
        assert!(msg.contains("AI 复刻工作台"));
        assert!(msg.contains("react"));
        assert!(msg.contains("没有清理"));
        // ordinary foreign-file conflicts keep kind absent (backwards compatible)
        let plain = serde_json_value(&build_conflict("a.html", "x", "y"));
        assert!(plain.get("kind").is_none());
    }
}
