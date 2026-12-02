/**
 * Read-only inspection of the PUBLISHED artefact HTML (Phase 9 / P1).
 *
 * Why this exists: `preview_snapshot` describes the EDITOR store, and
 * `preview_screenshot` gives pixels but no machine-readable CSS values. A
 * black-box agent could write `menuColor`, get `ok:true` and still have no
 * deterministic way to prove the published HTML actually changed.
 *
 * This module inspects the EXACT HTML that `previewScene()` emits (same
 * generateHTML + combinePreviewPages chain), without writing any file and
 * without a second codegen implementation. It is deliberately honest about
 * its method: values come from inline `style` attributes, `<style>` rules and
 * injected variables in the generated source. They are NOT
 * `window.getComputedStyle` — runtime JS that mutates styles after load is out
 * of scope here (use `preview_screenshot` / the preview window for that).
 */

const MAX_SELECTOR = 300;
const MAX_KEYS = 30;
const MAX_NODES = 40;
const MAX_TEXT = 240;
const MAX_RULE = 2000;
const MAX_VARS = 40;

export interface PreviewArtifactQuery {
  /** CSS selector inside the generated HTML. Defaults to "body". */
  selector?: string;
  /** CSS property names to extract (e.g. ["color", "backgroundColor"]). */
  keys?: string[];
  /** Max matched elements returned (clamped to 1..40). */
  maxNodes?: number;
}

export interface MatchedNode {
  tag: string;
  id: string;
  className: string;
  text: string;
  style: string;
  inlineStyles: Record<string, string>;
  attrs: Record<string, string>;
}

interface ParsedArtifact {
  htmlBytes: number;
  htmlDigest: string;
  totalElements: number;
  styleBlockCount: number;
  scriptBlockCount: number;
  selector: string;
  matchedTotal: number;
  nodes: MatchedNode[];
  cssBlocks: string[];
  injectedVars: Array<{ name: string; value: string }>;
  warnings: string[];
}

/** FNV-1a over the raw HTML: a cheap, deterministic "did it change?" handle. */
function htmlDigestOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fnv1a-${(h >>> 0).toString(16).padStart(8, "0")}`;
}

function clampInt(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : fallback;
  return Math.max(min, Math.min(max, n));
}

function styleEntries(styleAttr: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const decl of styleAttr.split(";")) {
    const at = decl.indexOf(":");
    if (at < 0) continue;
    const key = decl.slice(0, at).trim();
    const value = decl.slice(at + 1).trim();
    if (key && value) out[key] = value;
  }
  return out;
}

function cssBlocksOf(doc: Document): string[] {
  const blocks: string[] = [];
  for (const styleEl of Array.from(doc.querySelectorAll("style"))) {
    const css = styleEl.textContent ?? "";
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(css))) {
      const block = `${m[1].trim()} { ${m[2].trim()} }`;
      if (block.length <= MAX_RULE) blocks.push(block);
    }
  }
  return blocks;
}

function injectedVarsOf(doc: Document): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = [];
  const re = /\bvar\s+([A-Z_][A-Z0-9_]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|(-?\d+(?:\.\d+)?))\s*;/g;
  for (const script of Array.from(doc.querySelectorAll("script"))) {
    const src = script.textContent ?? "";
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      out.push({ name: m[1], value: m[2] ?? m[3] ?? m[4] ?? "" });
      if (out.length >= MAX_VARS) return out;
    }
  }
  return out;
}

function nodeFacts(el: Element): MatchedNode {
  const style = el.getAttribute("style") ?? "";
  const attrs: Record<string, string> = {};
  for (const a of Array.from(el.attributes)) {
    if (a.name === "style" || a.name === "class") continue;
    attrs[a.name] = a.value.slice(0, MAX_TEXT);
  }
  return {
    tag: el.tagName.toLowerCase(),
    id: el.id ?? "",
    className: (el.getAttribute("class") ?? "").slice(0, MAX_TEXT),
    text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT),
    style: style.slice(0, MAX_TEXT),
    inlineStyles: styleEntries(style),
    attrs,
  };
}

/** Injectable for headless tests; the editor always has DOMParser. */
export type HtmlParser = (html: string) => Document;

const browserParser: HtmlParser = (html) =>
  new DOMParser().parseFromString(html, "text/html");

function parseArtifact(html: string, query: PreviewArtifactQuery, parser: HtmlParser): ParsedArtifact {
  const selector = typeof query.selector === "string" && query.selector.trim()
    ? query.selector.trim().slice(0, MAX_SELECTOR)
    : "body";
  const maxNodes = clampInt(query.maxNodes, 12, 1, MAX_NODES);
  const warnings: string[] = [];
  let doc: Document;
  try {
    doc = parser(html);
  } catch (e) {
    throw new Error(`WC_PREVIEW_HTML_PARSE: ${e instanceof Error ? e.message : String(e)}`);
  }

  let matched: Element[] = [];
  try {
    matched = Array.from(doc.querySelectorAll(selector));
  } catch (e) {
    warnings.push(`非法 selector 被忽略，回落到 body：${e instanceof Error ? e.message : String(e)}`);
    matched = Array.from(doc.querySelectorAll("body"));
  }

  return {
    htmlBytes: html.length,
    htmlDigest: htmlDigestOf(html),
    totalElements: doc.querySelectorAll("*").length,
    styleBlockCount: doc.querySelectorAll("style").length,
    scriptBlockCount: doc.querySelectorAll("script").length,
    selector,
    matchedTotal: matched.length,
    nodes: matched.slice(0, maxNodes).map(nodeFacts),
    cssBlocks: cssBlocksOf(doc),
    injectedVars: injectedVarsOf(doc),
    warnings,
  };
}

function selectorTokens(selector: string): string[] {
  const tokens = selector.match(/[\w-]+/g) ?? [];
  return tokens.filter((t) => t.length > 1 && !/^(body|html)$/i.test(t));
}

function relevantBlocks(blocks: string[], selector: string, keys: string[]): string[] {
  const tokens = selectorTokens(selector);
  const loweredKeys = keys.map((k) => k.toLowerCase());
  return blocks.filter((b) => {
    const low = b.toLowerCase();
    if (loweredKeys.some((k) => low.includes(`${k}:`) || low.includes(`${k} :`))) return true;
    return tokens.some((t) => low.includes(t.toLowerCase()));
  });
}

export interface PreviewDomResult extends Omit<ParsedArtifact, "cssBlocks" | "injectedVars"> {
  method: "static-html";
  truncated: boolean;
  note: string;
}

/** Structural read-back: "is this element actually in the published HTML?" */
export function inspectPreviewDom(
  html: string,
  query: PreviewArtifactQuery = {},
  parser: HtmlParser = browserParser,
): PreviewDomResult {
  const { cssBlocks: _css, injectedVars: _vars, ...base } = parseArtifact(html, query, parser);
  return {
    ...base,
    method: "static-html",
    truncated: base.matchedTotal > base.nodes.length,
    note: "读取的是 previewScene 同源生成的发布产物 HTML 结构（不写盘、不启动窗口）。method=static-html 表示静态 DOM，不是运行时实时 DOM；JS 在加载后动态插入的节点不在此列。",
  };
}

export interface PreviewComputedResult {
  method: "static-html-cascade";
  htmlBytes: number;
  htmlDigest: string;
  selector: string;
  matchedCount: number;
  /** Requested properties resolved from inline style first, then matching CSS rules. */
  properties: Record<string, string | null>;
  inlineStyles: Record<string, string>;
  cssMatches: string[];
  injectedVars: Array<{ name: string; value: string }>;
  warnings: string[];
  note: string;
}

/**
 * Style read-back: "did my config change actually land in the artefact?"
 * Static cascade approximation — NOT window.getComputedStyle. Returning null
 * for a property is an honest "not found in this source", never a guess.
 */
export function inspectPreviewComputed(
  html: string,
  query: PreviewArtifactQuery = {},
  parser: HtmlParser = browserParser,
): PreviewComputedResult {
  const parsed = parseArtifact(html, query, parser);
  const keys = Array.isArray(query.keys)
    ? query.keys.filter((k) => typeof k === "string" && /^[\w-]+$/.test(k)).slice(0, MAX_KEYS)
    : [];
  const first = parsed.nodes[0];
  const inlineStyles = first?.inlineStyles ?? {};
  const blocks = relevantBlocks(parsed.cssBlocks, parsed.selector, keys);
  const properties: Record<string, string | null> = {};
  for (const key of keys) {
    const inlineKey = Object.keys(inlineStyles).find((k) => k.toLowerCase() === key.toLowerCase());
    if (inlineKey) {
      properties[key] = inlineStyles[inlineKey];
      continue;
    }
    let found: string | null = null;
    const re = new RegExp(`(?:^|[;{}\\s])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:\\s*([^;{}]+)`, "i");
    for (const block of blocks) {
      const m = re.exec(block);
      if (m) found = m[1].trim();
    }
    properties[key] = found;
  }
  return {
    method: "static-html-cascade",
    htmlBytes: parsed.htmlBytes,
    htmlDigest: parsed.htmlDigest,
    selector: parsed.selector,
    matchedCount: parsed.nodes.length,
    properties,
    inlineStyles,
    cssMatches: blocks.slice(0, 30),
    injectedVars: parsed.injectedVars,
    warnings: parsed.warnings,
    note: "静态层叠近似：值来自产物 HTML 的 inline style、<style> 规则和注入变量；不是 window.getComputedStyle，不能反映 JS 加载后动态改写的样式，也不计算继承/特异性。验证真像素请用 preview_screenshot。htmlDigest 可用于比对「改配置前后产物是否变化」。",
  };
}
