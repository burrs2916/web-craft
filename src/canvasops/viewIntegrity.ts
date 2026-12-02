/**
 * 视图完整性审计（安全阀 · 只读）—— 防「多页被压扁成一页」。
 *
 * 用户踩过的坑：反推/装配阶段，Agent 不 view_add 逐页建视图，而是把多个源页面的
 * 内容堆进一个视图、甚至用一个组件冒充多个页面 —— scene_reset 只清残留拦不住它
 *（视图是"新的"，内容是"堆的"），parity_audit 对账编辑器 vs 发布端也拦不住
 *（两边可能一起错）。
 *
 * 破案钥匙是反推管线自带的指纹：每个反推组件的
 * `metadata.provenance.blockId = "<viewSlug>#<blockId>"`、`sourcePageUrl`。
 * 组件出现在哪个视图，它的指纹就该指向哪个视图 —— 不一致就是压扁/错位的直接证据。
 *
 * 两类发现：
 *  - collapsed-pages ：一个视图里混着 ≥2 个源页面的组件（压扁的直接签名）；
 *  - cross-view-provenance：单个组件的指纹与所在视图不匹配（错位 / 同组件冒充多页）。
 *
 * 纯函数、只读：输入 buildInspection 的产物，输出报告，绝不改场景。
 */

interface ProvComponent {
  id: string;
  name?: string;
  type?: string;
  metadata?: Record<string, unknown>;
}

/** 带指纹判定的组件（错位清单里的条目形态） */
interface FlaggedComponent {
  id: string;
  name: string;
  type: string;
  provenanceViewSlug: string;
}

interface ProvView {
  id: string;
  name?: string;
  path?: string;
  components: ProvComponent[];
}

export interface ViewIntegrityFinding {
  kind: "collapsed-pages" | "cross-view-provenance";
  viewId: string;
  viewName: string;
  /** 该视图里实际混入的源页面 slug 集合（collapsed）或被错置组件的来源 slug（cross） */
  sourceSlugs: string[];
  components: Array<{ id: string; name: string; type: string; provenanceViewSlug: string }>;
}

export interface ViewIntegrityReport {
  /** 是否具备审计条件（视图里存在带 provenance 指纹的组件才查得出东西） */
  checked: boolean;
  /** 带指纹组件总数 */
  reverseComponentCount: number;
  /** 指纹与所在视图不匹配的组件数 */
  foreignCount: number;
  findings: ViewIntegrityFinding[];
  /** 干净 = null；有问题 = 修正指引 */
  guidance: string | null;
}

/** 从 blockId 前缀取源页 slug："<viewSlug>#<blockId>" → "<viewSlug>" */
function slugFromBlockId(blockId: unknown): string | null {
  if (typeof blockId !== "string" || !blockId.includes("#")) return null;
  const prefix = blockId.slice(0, blockId.indexOf("#")).trim();
  return prefix || null;
}

/** 从 sourcePageUrl 取规范化 pathname（与 view.path 同一把尺比较） */
function pathFromSourceUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null;
  try {
    const u = new URL(url, "https://probe.invalid");
    const p = u.pathname.replace(/\/+$/, "");
    return p || "/";
  } catch {
    return null;
  }
}

export function auditViewIntegrity(views: ProvView[]): ViewIntegrityReport {
  // 静态导入会反向依赖 editor/utils（编辑区层），这里本地复刻两把 slug 尺的**比较键**
  // 生成（与 shared/viewFile.ts 同口径的窄版）：有 path 用 pathname；无 path 用 name 的
  // legacy 归一。比较用键集合，不做任何派生文件名。
  const hostKeysOf = (v: ProvView): Set<string> => {
    const keys = new Set<string>();
    const name = String(v.name ?? "");
    const path = typeof v.path === "string" ? v.path.trim() : "";
    if (path) {
      try {
        const p = new URL(path, "https://probe.invalid").pathname.replace(/\/+$/, "") || "/";
        keys.add(p);
        keys.add(p.replace(/^\//, "").toLowerCase());
        // 根路径视图 = 源站首页：反推管线的入口页 slug 惯用 "index"，纳入别名
        if (p === "/") keys.add("index");
      } catch { /* 非 URL 形态的 path：跳过 pathname 键 */ }
      const asciiSlug = path.replace(/^\//, "").replace(/\/+$/, "").toLowerCase();
      if (asciiSlug) keys.add(asciiSlug);
      if (path === "/") keys.add("index");
    }
    if (name) {
      keys.add(name.toLowerCase().trim().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-").replace(/^-+|-+$/g, ""));
    }
    return keys;
  };

  let reverseCount = 0;
  const hostKeySets = views.map((v) => ({ view: v, keys: hostKeysOf(v) }));

  // 按宿主视图聚合错位组件：指纹（源页 slug / 源页路径）与所在视图不匹配才算
  const foreignByHost = new Map<string, { viewId: string; viewName: string; slugs: Set<string>; comps: FlaggedComponent[] }>();

  for (const v of views) {
    for (const c of v.components ?? []) {
      const prov = (c.metadata?.provenance ?? null) as Record<string, unknown> | null;
      if (!prov) continue;
      const slug = slugFromBlockId(prov.blockId);
      const srcPath = pathFromSourceUrl(prov.sourcePageUrl);
      if (!slug && !srcPath) continue;
      reverseCount++;

      // 该组件的"源页键"集合
      const srcKeys = new Set<string>();
      if (slug) srcKeys.add(slug.toLowerCase());
      if (srcPath) {
        srcKeys.add(srcPath);
        srcKeys.add(srcPath.replace(/^\//, "").toLowerCase());
      }

      // 与宿主视图匹配？命中任一键即视为归属正确
      const host = hostKeySets.find((hk) => hk.view.id === v.id)!;
      const hostMatch = [...srcKeys].some((k) => host.keys.has(k) || host.keys.has(k.replace(/^\//, "")));
      if (hostMatch) continue;

      const b = foreignByHost.get(v.id) ?? { viewId: v.id, viewName: String(v.name ?? v.id), slugs: new Set<string>(), comps: [] };
      if (!b.comps.some((x) => x.id === c.id)) {
        b.slugs.add((slug ?? srcPath ?? "").toLowerCase());
        b.comps.push({
          id: c.id,
          name: String(c.name ?? ""),
          type: String(c.type ?? ""),
          provenanceViewSlug: slug ?? (srcPath ?? ""),
        } satisfies FlaggedComponent);
      }
      foreignByHost.set(v.id, b);
    }
  }

  const findings: ViewIntegrityFinding[] = [];
  const foreignIds = new Set<string>();

  for (const [, b] of foreignByHost) {
    b.comps.forEach((c) => foreignIds.add(c.id));
    if (b.slugs.size >= 2) {
      // 压扁签名：一个视图混着 ≥2 个源页面的组件（多页被堆进一页）
      findings.push({
        kind: "collapsed-pages",
        viewId: b.viewId,
        viewName: b.viewName,
        sourceSlugs: [...b.slugs],
        components: b.comps,
      });
    } else {
      findings.push({
        kind: "cross-view-provenance",
        viewId: b.viewId,
        viewName: b.viewName,
        sourceSlugs: [...b.slugs],
        components: b.comps,
      });
    }
  }

  const foreignCount = foreignIds.size;
  const guidance = findings.length === 0
    ? null
    : "发现视图内容错位（反推指纹与所在视图不符）。修正路径：① 缺页先 view_add 建对应视图（视图名/路径按 sourceSlugs 对应源页）；② 错位组件用 component_reparent 迁到正确视图，或 component_remove 后按 provenance 指针 reverse_remap 回源重放；③ 若同一组件实例被用于表示多个页面，按各页真实内容分别重新装配。修正后再次运行 scene_inspect 确认 viewIntegrity 干净。";

  return {
    checked: reverseCount > 0,
    reverseComponentCount: reverseCount,
    foreignCount,
    findings,
    guidance,
  };
}
