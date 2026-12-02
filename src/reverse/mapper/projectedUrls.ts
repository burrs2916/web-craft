/**
 * 反推「本地投影地址」清洗 —— Stage 3 提案 → 闸门之间的唯一真源。
 *
 * ## 为什么需要这一层
 * 本地目录反推会用 loopback 静态服务（`http://127.0.0.1:<port>`）投影参考站，
 * 采集器读到的 `href` / `src` 是浏览器解析后的**绝对地址**。Stage 2 的
 * `buildSiteIr.normalizeAssetUrl` 已经把同源绝对地址折回 `pathname + search`，
 * 所以规则版提案里只有 `/en`、`/logo.svg` 这类可存活的站内相对地址。
 *
 * 但 `blocks.map.json` 是 **LLM / 外部 Agent 的作者文件**：`mergeLlmOntoRules`
 * 会用盘上提案整块覆盖规则版提案，而 `validateBlocksMap` 只裁决
 * 「type ∈ 注册表、config 键 ∈ configSchema」，**不校验 URL 值**。于是模型写下的
 * `http://127.0.0.1:58823/en` 会原样进 `scene.draft.json` → 本地服务一停，
 * 导航与图片全是死链，反推效果看起来「坏了」。
 *
 * 实证（agent-e2e-20261109）：当前管线吃真实作业产物，草稿里 40 处 loopback，
 * navbar 三个菜单项全是 `linkType:"url"` + 绝对投影地址。
 *
 * ## 边界（宁缺勿假）
 * - 只折回 **origin 属于本次采集服务** 的绝对 URL；`github.com` 等外链、
 *   `data:` / `#` / 相对路径 / `view_<slug>` 一律原样不动；
 * - 只清洗 `proposals[].config`，不碰 `reason` / `unresolved` / 溯源元数据；
 * - 只清洗**内存合并结果**，绝不回写盘上 `blocks.map.json`（作者文件纪律）；
 * - 没有改动时返回原对象引用与原字符串，保证确定性重放逐字节一致；
 * - `menuItems` 这类「JSON 字符串里嵌 href」要递归进去洗，但只有内部真发生
 *   改动才重新 stringify，避免无谓的键序/空格漂移。
 */
import type { BlocksMap, SiteIR } from "../siteIr";
import { normPath, pathnameOfUrl } from "./roleRules";

const MAX_JSON_DEPTH = 8;

function originOf(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

/** 本次采集服务的 origin 集合：已采页 + siteMap 页 + 来源入口，三者任一命中即视为投影地址。 */
export function captureOriginsOf(ir: SiteIR): Set<string> {
  const out = new Set<string>();
  const add = (raw: unknown) => {
    if (typeof raw !== "string" || !raw) return;
    const o = originOf(raw);
    if (o) out.add(o);
  };
  add(ir.source?.entryUrl);
  for (const p of ir.pages ?? []) add(p.url);
  for (const p of ir.siteMap?.pages ?? []) add(p.url);
  return out;
}

/** 单个字符串：同源绝对地址 → 站内相对路径；JSON 字符串 → 递归清洗内部值。 */
export function rewriteProjectedUrlValue(
  value: string,
  origins: Set<string>,
  depth = 0,
): { value: string; rewritten: number } {
  if (!value || origins.size === 0) return { value, rewritten: 0 };

  // ① 绝对 URL，且 origin 正是本次采集服务
  const o = originOf(value);
  if (o && origins.has(o)) {
    const u = new URL(value);
    return { value: `${u.pathname || "/"}${u.search}${u.hash}`, rewritten: 1 };
  }

  // ② menuItems / items 等「JSON 字符串」里嵌的 href / src
  if (depth < MAX_JSON_DEPTH) {
    const trimmed = value.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        const inner = rewriteProjectedUrlJson(parsed, origins, depth + 1);
        if (inner.rewritten > 0) {
          return { value: JSON.stringify(inner.value), rewritten: inner.rewritten };
        }
      } catch {
        // 不是 JSON，按普通文本原样返回
      }
    }
  }
  return { value, rewritten: 0 };
}

function rewriteProjectedUrlJson(
  node: unknown,
  origins: Set<string>,
  depth: number,
): { value: unknown; rewritten: number } {
  if (typeof node === "string") {
    const r = rewriteProjectedUrlValue(node, origins, depth);
    return { value: r.value, rewritten: r.rewritten };
  }
  if (Array.isArray(node)) {
    let rewritten = 0;
    const out = node.map((v) => {
      const r = rewriteProjectedUrlJson(v, origins, depth);
      rewritten += r.rewritten;
      return r.value;
    });
    return rewritten > 0 ? { value: out, rewritten } : { value: node, rewritten: 0 };
  }
  if (node && typeof node === "object") {
    let rewritten = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      const r = rewriteProjectedUrlJson(v, origins, depth);
      rewritten += r.rewritten;
      out[k] = r.value;
    }
    return rewritten > 0 ? { value: out, rewritten } : { value: node, rewritten: 0 };
  }
  return { value: node, rewritten: 0 };
}

/** 清洗整份 blocks.map（内存态）。无改动时原对象引用不变，便于确定性重放。 */
export function rewriteProjectedUrlsInBlocksMap(
  map: BlocksMap,
  origins: Set<string>,
): { map: BlocksMap; rewritten: number } {
  let rewritten = 0;
  const proposals = (map.proposals ?? []).map((p) => {
    const cfg = rewriteProjectedUrlJson(p.config ?? {}, origins, 0);
    if (cfg.rewritten === 0) return p;
    rewritten += cfg.rewritten;
    return { ...p, config: cfg.value as Record<string, unknown> };
  });
  if (rewritten === 0) return { map, rewritten: 0 };
  return { map: { ...map, proposals }, rewritten };
}

/**
 * 反推「站内链接 → 视图」升级白名单（2026-11-19 视图收口 · 契约表）。
 *
 * 组件带链接字段的形态只有三种，全部逐族登记（新组件接入四键契约时在此补一行，
 * 配套测试 materialize-key-parity / projectedUrls 会双向对账）：
 * - `TOP_LEVEL_LINK_CONFIG`：config 顶层 link/linkType/sourceUrl 四键（image/video/
 *   audio/iframe/float-button 与 link-button/container/card 同契约）；
 * - `TOP_LEVEL_HREF_CONFIG`：config 顶层 href 作地址键（icon/icon-button）；
 * - `ITEMS_LINK_KEY` / `ITEMS_HREF_KEY`：条目数组族（数组 | JSON 串双形态），
 *   条目内 link 或 href 作地址键。
 */
const TOP_LEVEL_LINK_CONFIG = new Set([
  "link-button",
  "container",
  "card",
  "image",
  "video",
  "audio",
  "iframe",
  "float-button",
]);
const TOP_LEVEL_HREF_CONFIG = new Set(["icon", "icon-button"]);
const ITEMS_LINK_KEY: Record<string, string> = {
  "feature-cards": "items",
  "article-list-card": "items",
  "gallery-grid": "items",
  "logo-marquee": "items",
  "hero-band": "ctaItems",
  "site-footer": "links",
};
const ITEMS_HREF_KEY: Record<string, string> = { breadcrumb: "items" };

/**
 * 反推 navbar / 菜单「站内链接」升级：把命中已知 siteMap 页（含未抓取 skipped）的
 * `linkType:"url"` 菜单项升级成 `linkType:"page"`（href = `view_<slug>`）。
 * 其余带链接组件（白名单契约表）同口径升级 —— url 链接命中已知页 → page + view_<slug>。
 *
 * ## 为什么独立于 buildRuleBlocksMap
 * 规则版 `buildRuleBlocksMap` 走 `mapLinkToMenuItem` 已直接产 page；但盘上
 * `blocks.map.json`（LLM / 外部 Agent 作者文件）经 `mergeLlmOntoRules` 覆盖后，
 * 模型往往把同源站内链接写成 `linkType:"url"` + 绝对/相对地址。两类来源合并后，
 * 这里在 Stage 3 合并结果上统一升级，保证无论哪条路径产出的站内链接都能触发两端
 * 渲染器的 route 高亮兜底（#47）与视图切换，而不退化成单视图内的死链。
 *
 * ## 安全（与 projectedUrls 同口径）
 * - 只动内存合并结果，绝不回写作者文件；
 * - 只升级「命中已知页」的 url 链接；外链 / 锚点 / 已 page / 未命中 一律原样；
 * - 无改动返回原对象引用；JSON 字符串形态仅在真改动才重新 stringify。
 */
export function upgradeInternalNavLinks(
  map: BlocksMap,
  ir: SiteIR,
): { map: BlocksMap; upgraded: number } {
  const pathToSlug: Record<string, string> = {};
  for (const p of ir.siteMap?.pages ?? []) {
    pathToSlug[normPath(pathnameOfUrl(p.url))] = p.viewSlug;
  }
  // 防御：siteMap 缺失时退回 ir.pages，且不覆盖已写入的 skipped 映射。
  for (const p of ir.pages) {
    const k = normPath(pathnameOfUrl(p.url));
    if (!(k in pathToSlug)) pathToSlug[k] = p.viewSlug;
  }
  let upgraded = 0;
  const proposals = (map.proposals ?? []).map((prop) => {
    let next = prop;
    // ① navbar/menu 菜单项：url → page（#47 route 高亮兜底的最后一环）
    const mi = next.config?.menuItems;
    if (mi !== undefined && mi !== null) {
      const res = upgradeMenuLinks(mi, pathToSlug);
      if (res.changed > 0) {
        upgraded += res.changed;
        next = { ...next, config: { ...(next.config ?? {}), menuItems: res.value } };
      }
    }
    // ② 顶层 link 四键契约族：url 链接命中已知页 → page + view_<slug>。
    //    规则版已直接产 page 的组件这里零改动（幂等）；作者文件路径（LLM 写 url +
    //    绝对/相对地址）在此统一升级。
    if (TOP_LEVEL_LINK_CONFIG.has(next.componentType)) {
      const res = upgradeLinkButtonLink(next.config, pathToSlug);
      if (res.changed > 0) {
        upgraded += res.changed;
        next = { ...next, config: res.value };
      }
    }
    // ③ 顶层 href 族（icon/icon-button）：href 作地址键，同口径升级。
    if (TOP_LEVEL_HREF_CONFIG.has(next.componentType)) {
      const res = upgradeHrefLink(next.config, pathToSlug);
      if (res.changed > 0) {
        upgraded += res.changed;
        next = { ...next, config: res.value };
      }
    }
    // ④ 条目数组族：每条整卡链接同口径升级（数组 | JSON 串双形态）。
    const itemsKey = ITEMS_LINK_KEY[next.componentType];
    if (itemsKey) {
      const res = upgradeCardItemsLinks(next.config, pathToSlug, itemsKey);
      if (res.changed > 0) {
        upgraded += res.changed;
        next = { ...next, config: res.value };
      }
    }
    // ⑤ 条目 href 族（breadcrumb）：条目 href 作地址键，同口径升级。
    const hrefKey = ITEMS_HREF_KEY[next.componentType];
    if (hrefKey) {
      const res = upgradeHrefItemsLinks(next.config, pathToSlug, hrefKey);
      if (res.changed > 0) {
        upgraded += res.changed;
        next = { ...next, config: res.value };
      }
    }
    return next;
  });
  if (upgraded === 0) return { map, upgraded: 0 };
  return { map: { ...map, proposals }, upgraded };
}

/** href 作地址键的顶层链接升级（icon/icon-button）：命中已知页 → linkType:page + href=view_<slug> + sourceUrl */
function upgradeHrefLink(
  config: Record<string, unknown> | undefined,
  pathToSlug: Record<string, string>,
): { value: Record<string, unknown>; changed: number } {
  const href = config?.href;
  const linkType = config?.linkType;
  if (typeof href !== "string" || href.trim() === "") return { value: config ?? {}, changed: 0 };
  if (linkType === "page" || linkType === "anchor") return { value: config ?? {}, changed: 0 };
  if (href.startsWith("view_") || href.startsWith("#")) return { value: config ?? {}, changed: 0 };
  const slug = pathToSlug[normPath(pathnameOfUrl(href))];
  if (!slug) return { value: config ?? {}, changed: 0 };
  return {
    value: { ...(config ?? {}), linkType: "page", href: `view_${slug}`, sourceUrl: href },
    changed: 1,
  };
}

/** link-button 的 link 升级：url/缺省链接命中已知页 → linkType:"page" + view_<slug>；page/anchor/view_/# 原样 */
function upgradeLinkButtonLink(
  config: Record<string, unknown> | undefined,
  pathToSlug: Record<string, string>,
): { value: Record<string, unknown>; changed: number } {
  const link = config?.link;
  const linkType = config?.linkType;
  if (typeof link !== "string" || link.trim() === "") return { value: config ?? {}, changed: 0 };
  if (linkType === "page" || linkType === "anchor") return { value: config ?? {}, changed: 0 };
  if (link.startsWith("view_") || link.startsWith("#")) return { value: config ?? {}, changed: 0 };
  const slug = pathToSlug[normPath(pathnameOfUrl(link))];
  if (!slug) return { value: config ?? {}, changed: 0 };
  return { value: { ...(config ?? {}), linkType: "page", link: `view_${slug}`, sourceUrl: link }, changed: 1 };
}

/**
 * 卡组 items[] 的整卡链接升级。与 menuItems 同纪律：数组 | JSON 串双形态，
 * 只动内存、绝不回写作者文件，零改动返回原 config 引用与原条目引用。
 * 每项复用 upgradeLinkButtonLink —— cardLink 四键契约与 link-button 逐字同名。
 */
function upgradeCardItemsLinks(
  config: Record<string, unknown> | undefined,
  pathToSlug: Record<string, string>,
  itemsKey: string,
): { value: Record<string, unknown>; changed: number } {
  const base = config ?? {};
  const items = base[itemsKey];
  if (items === undefined || items === null) return { value: base, changed: 0 };
  let raw: unknown[];
  let wasString = false;
  if (Array.isArray(items)) {
    raw = items;
  } else if (typeof items === "string" && items.trim().startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(items.trim());
      if (!Array.isArray(parsed)) return { value: base, changed: 0 };
      raw = parsed;
      wasString = true;
    } catch {
      return { value: base, changed: 0 };
    }
  } else {
    return { value: base, changed: 0 };
  }
  let changed = 0;
  const out = raw.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    const res = upgradeLinkButtonLink(entry as Record<string, unknown>, pathToSlug);
    changed += res.changed;
    return res.changed > 0 ? res.value : entry;
  });
  if (changed === 0) return { value: base, changed: 0 };
  return {
    value: { ...base, [itemsKey]: wasString ? JSON.stringify(out) : out },
    changed,
  };
}

/** breadcrumb 类条目（href 作地址键）的逐条升级：数组 | JSON 串双形态，纪律同 upgradeCardItemsLinks */
function upgradeHrefItemsLinks(
  config: Record<string, unknown> | undefined,
  pathToSlug: Record<string, string>,
  itemsKey: string,
): { value: Record<string, unknown>; changed: number } {
  const base = config ?? {};
  const items = base[itemsKey];
  if (items === undefined || items === null) return { value: base, changed: 0 };
  let raw: unknown[];
  let wasString = false;
  if (Array.isArray(items)) {
    raw = items;
  } else if (typeof items === "string" && items.trim().startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(items.trim());
      if (!Array.isArray(parsed)) return { value: base, changed: 0 };
      raw = parsed;
      wasString = true;
    } catch {
      return { value: base, changed: 0 };
    }
  } else {
    return { value: base, changed: 0 };
  }
  let changed = 0;
  const out = raw.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    const res = upgradeHrefLink(entry as Record<string, unknown>, pathToSlug);
    changed += res.changed;
    return res.changed > 0 ? res.value : entry;
  });
  if (changed === 0) return { value: base, changed: 0 };
  return {
    value: { ...base, [itemsKey]: wasString ? JSON.stringify(out) : out },
    changed,
  };
}

function upgradeMenuLinks(
  menuItems: unknown,
  pathToSlug: Record<string, string>,
): { value: unknown; changed: number } {
  if (typeof menuItems === "string") {
    const trimmed = menuItems.trim();
    if (!trimmed.startsWith("[")) return { value: menuItems, changed: 0 };
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { value: menuItems, changed: 0 };
    }
    if (!Array.isArray(parsed)) return { value: menuItems, changed: 0 };
    const r = upgradeMenuItemsArray(parsed as Array<Record<string, unknown>>, pathToSlug);
    return r.changed > 0 ? { value: JSON.stringify(r.value), changed: r.changed } : { value: menuItems, changed: 0 };
  }
  if (Array.isArray(menuItems)) {
    const r = upgradeMenuItemsArray(menuItems as Array<Record<string, unknown>>, pathToSlug);
    return r.changed > 0 ? { value: r.value, changed: r.changed } : { value: menuItems, changed: 0 };
  }
  return { value: menuItems, changed: 0 };
}

function upgradeMenuItemsArray(
  items: Array<Record<string, unknown>>,
  pathToSlug: Record<string, string>,
): { value: Array<Record<string, unknown>>; changed: number } {
  let changed = 0;
  const out = items.map((item) => {
    if (item.linkType !== "url") return item;
    const href = item.href;
    if (typeof href !== "string") return item;
    const slug = pathToSlug[normPath(pathnameOfUrl(href))];
    if (!slug) return item;
    changed += 1;
    // 保住原 URL：目标视图未生成时发布端回退到它（#47 的 page 语义不变）
    return { ...item, linkType: "page", href: `view_${slug}`, sourceUrl: href };
  });
  return changed > 0 ? { value: out, changed } : { value: items, changed: 0 };
}
