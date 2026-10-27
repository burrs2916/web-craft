// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-menu 图标列占位一致性（2026-10-24 用户反馈：发布端缩进/对齐与编辑模式不一致）
 *
 * 根因：编辑区 TreeMenuRenderer 的图标列 <Box> 永远渲染（无图标也占 16px）；
 *       发布端静态 iconHtml 也始终渲染 -ico 占位 span，但运行时重建 icoHtml 在无图标时
 *       整个 span 不输出 → 图标列塌陷 → 无图标节点文字左移 16+4=20px。
 *       结果：发布端初始静态与编辑区对齐，但点击展开/折叠后运行时重建的节点会对不齐，
 *       且整体与编辑模式观感不一致。
 *
 * 本文件锁：混合图标数据下，每个节点（含无图标节点）在**静态 + 运行时重建**两路径都保留
 * -ico 占位 span（与编辑区 / 静态侧同口径），图标列宽度恒定。
 */
import { describe, test, expect, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// 混合图标：节点0 有图标，节点1 无图标（菜单常见形态：部分项配图标、部分不配）
const MIXED = [
  { label: "有图标项", icon: "dashboard" },
  { label: "无图标项" },
];

const render = (config: Record<string, unknown>): string => {
  const sink: any = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-menu", name: "mn",
    transform: createDefaultTransform({ x: 0, y: 0, width: 220, height: 400 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: JSON.stringify(MIXED), showIcon: true, ...config },
  };
  return getCodegen("tree-menu")!(comp, sink as never);
};

const bootErrors: string[] = [];
function boot(html: string) {
  document.documentElement.innerHTML = html;
  window.onerror = (m: any) => { bootErrors.push(String(m)); };
  for (const s of Array.from(document.querySelectorAll("script"))) {
    try { eval(s.textContent || ""); }
    catch (e: any) { bootErrors.push(e?.message ?? String(e)); }
  }
}
const root = () => document.querySelector('[role="tree"]') as HTMLElement | null;
const countIcoSpans = (html: string) => (html.match(/class="tree-mn-[a-z0-9]+-ico"/g) || []).length;
const icoSpanOf = (html: string, key: string): string => {
  const m = html.match(new RegExp(`id="tree-mn-[a-z0-9]+-node-${key}"[^>]*>[\\s\\S]*?<span class="tree-mn-[a-z0-9]+-ico">([\\s\\S]*?)<\\/span>`));
  return m ? m[1] : "∅MISSING";
};

afterEach(() => {
  document.documentElement.innerHTML = "";
  window.onerror = null;
  bootErrors.length = 0;
});

describe("tree-menu 图标列占位一致性（对齐编辑模式，2026-10-24）", () => {
  test("① 静态首渲：每个节点都输出 -ico 占位 span（无图标项也留 16px 占位）", () => {
    const html = render({});
    const staticHtml = html.split("<script")[0];
    // 2 个节点 → 2 个 -ico span（与编辑区 TreeMenuRenderer 永远渲染图标列同源）
    expect(countIcoSpans(staticHtml), "节点数=图标列 span 数（含无图标项）").toBe(2);
    // 无图标项：span 存在但内部为空（不塌陷）
    expect(icoSpanOf(staticHtml, "1"), "无图标项图标列应为空占位（非塌陷）").toBe("");
    // 有图标项：span 内有 svg/img
    expect(icoSpanOf(staticHtml, "0"), "有图标项图标列应有内容").toMatch(/<svg|<img/);
  });

  test("② 运行时重建（点击展开/折叠）：同样每个节点都保留 -ico 占位 span", () => {
    boot(render({}));
    expect(bootErrors, "boot 不应抛错").toHaveLength(0);
    const r = root()!;
    (r as any).__renderMenu(JSON.parse(JSON.stringify(MIXED)));
    expect(bootErrors, "重建不应抛错").toHaveLength(0);
    const rebuilt = r.innerHTML;
    expect(countIcoSpans(rebuilt), "运行时重建后节点数=图标列 span 数").toBe(2);
    expect(icoSpanOf(rebuilt, "1"), "运行时重建：无图标项图标列应为空占位").toBe("");
    expect(icoSpanOf(rebuilt, "0"), "运行时重建：有图标项图标列应有内容").toMatch(/<svg|<img/);
  });

  test("③ 三级嵌套混合图标：所有层级图标列占位数量 == 节点数（缩进对齐一致）", () => {
    const deep = [
      { label: "A", icon: "dashboard", children: [
        { label: "A1", children: [{ label: "A1a" }] },
        { label: "A2", icon: "person" },
      ] },
      { label: "B" },
    ];
    const html = render({ data: JSON.stringify(deep) });
    // 静态展开（expandLevel 默认 99 → 全展开）：节点数 = 5（A,A1,A1a,A2,B）
    const staticHtml = html.split("<script")[0];
    expect(countIcoSpans(staticHtml), "全展开静态：图标列 span 数 == 节点数（5）").toBe(5);
    // 运行时重建后同样 5 个
    boot(html);
    const r = root()!;
    (r as any).__renderMenu(JSON.parse(JSON.stringify(deep)));
    expect(countIcoSpans(r.innerHTML), "全展开重建：图标列 span 数 == 节点数（5）").toBe(5);
  });
});

describe("tree-menu 箭头列占位一致性（同级别有/无子节点对齐，2026-10-24）", () => {
  // 同级别：A 有子节点（有箭头），B 无子节点（无箭头但必须留 14px 占位）
  const MIXED_CHILDREN = [
    { label: "A有子节点", icon: "dashboard", children: [{ label: "A-子", icon: "person" }] },
    { label: "B无子节点", icon: "settings" },
  ];
  const hasInline14 = (span: string | null) =>
    !!span && /style="[^"]*width:14px[^"]*"/.test(span);

  test("① 静态首渲：无子节点节点的箭头占位 -sp 带内联 width:14px（不依赖 class CSS）", () => {
    const html = render({ data: JSON.stringify(MIXED_CHILDREN) });
    const staticHtml = html.split("<script")[0];
    // B（无子节点）的 -sp 占位必须带内联 14px
    const spMatch = staticHtml.match(/<span class="tree-mn-[a-z0-9]+-sp"([^>]*)>/);
    expect(spMatch, "无子节点节点应有 -sp 占位 span").not.toBeNull();
    expect(hasInline14(spMatch ? spMatch[1] : null), "-sp 占位应带内联 width:14px（与箭头 span 一致）").toBe(true);
    // A（有子节点）的 -arrow 也带内联 14px
    const arrowMatch = staticHtml.match(/<span class="tree-mn-[a-z0-9]+-arrow"([^>]*)>/);
    expect(arrowMatch, "有子节点节点应有 -arrow span").not.toBeNull();
    expect(hasInline14(arrowMatch ? arrowMatch[1] : null), "-arrow 应带内联 width:14px").toBe(true);
  });

  test("② 运行时重建：无子节点节点的 -sp 同样带内联 width:14px", () => {
    boot(render({ data: JSON.stringify(MIXED_CHILDREN) }));
    expect(bootErrors, "boot 不应抛错").toHaveLength(0);
    const r = root()!;
    (r as any).__renderMenu(JSON.parse(JSON.stringify(MIXED_CHILDREN)));
    expect(bootErrors, "重建不应抛错").toHaveLength(0);
    const rebuilt = r.innerHTML;
    const spMatch = rebuilt.match(/<span class="tree-mn-[a-z0-9]+-sp"([^>]*)>/);
    expect(spMatch, "重建后无子节点节点应有 -sp 占位 span").not.toBeNull();
    expect(hasInline14(spMatch ? spMatch[1] : null), "重建后 -sp 应带内联 width:14px").toBe(true);
  });

  test("③ 同级别节点前缀一致：有/无子节点都占 14px 箭头列（文字 x 对齐）", () => {
    const html = render({ data: JSON.stringify(MIXED_CHILDREN) });
    const staticHtml = html.split("<script")[0];
    const rows = staticHtml.match(/<div class="tree-mn-[a-z0-9]+-it[^"]*"[^>]*>([\s\S]*?)<\/div>/g) || [];
    // 两行都应以箭头列占位开头（arrow 或 sp），且都带内联 14px → 前缀宽度一致
    const a0 = rows[0].match(/(<span class="tree-mn-[a-z0-9]+-(?:arrow|sp)"[^>]*>)/)?.[1] ?? "";
    const a1 = rows[1].match(/(<span class="tree-mn-[a-z0-9]+-(?:arrow|sp)"[^>]*>)/)?.[1] ?? "";
    expect(hasInline14(a0), "A 行箭头列应内联 14px").toBe(true);
    expect(hasInline14(a1), "B 行箭头列应内联 14px").toBe(true);
  });
});
