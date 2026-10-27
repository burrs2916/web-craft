// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-menu 发布端**自定义图标运行时修复**（2026-10-24）
 *
 * 用户实测：编辑区用 CustomIconImg 正常显示，但「预览/发布后自定义图标消失」。
 * 两处根因：
 *   1) 静态/首渲路径 iconHtml 把裸 ctx.iconData（Record）误传给 renderMenuIcon（第三参要 { iconData } 包裹）
 *      → 内部 ctx?.iconData?.[icon] 取到 undefined → 自定义图标静默丢失。
 *   2) 运行时重建路径 icoHtml 只查 Material 几何表（ICONS[k]），custom- 未命中回落圆点
 *      → 点击展开/折叠或接口模式下自定义图标被打回圆点。
 * 两处均在本次修复（icoHtml 复用 renderTreeIcon 走 CUST_ICONS；iconHtml 改为 { iconData } 包裹）。
 *
 * 本文件 boot 真实产物、触发 __renderMenu 重建 DOM，断言 custom- 在**静态 + 运行时重建**两路径
 * 都渲出 <img>（而非圆点 svg）。静态结构契约仍由 tree-menu-parity.test.ts ⑬ 锁。
 */
import { describe, test, expect, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const CUSTOM = "custom-x1";
const DATA_URL = "data:image/png;base64,AAAA";
const TREE = [
  { label: "工作台", icon: CUSTOM, children: [{ label: "概览", icon: "dashboard" }] },
  { label: "普通项", icon: "person" },
];

const render = (iconData?: Record<string, string>): string => {
  const sink: any = { pageScripts: [] as string[], pageStyles: [] as string[] };
  if (iconData) sink.iconData = iconData;
  const comp: any = {
    id: "c1", type: "tree-menu", name: "mn",
    transform: createDefaultTransform({ x: 0, y: 0, width: 220, height: 400 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: JSON.stringify(TREE), showIcon: true },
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
/** 取某节点 -ico 图标盒内的原始 HTML（精确，避免把箭头 svg 算进来） */
function icoOf(rebuilt: string, uid: string, key: string): string {
  const start = rebuilt.indexOf(`id="${uid}-node-${key}"`);
  if (start < 0) return "";
  const seg = rebuilt.slice(start);
  const m = seg.match(new RegExp(`<span class="${uid}-ico">([\\s\\S]*?)<\\/span>`));
  return m ? m[1] : "";
}

afterEach(() => {
  document.documentElement.innerHTML = "";
  window.onerror = null;
  bootErrors.length = 0;
});

describe("tree-menu 自定义图标发布端修复（2026-10-24）", () => {
  test("① 编译期烘入 CUST_ICONS + 静态 HTML 路径 custom- 经 renderMenuIcon 渲出 <img>", () => {
    const html = render({ [CUSTOM]: DATA_URL });
    // CUST_ICONS 在 <script> 运行时片段里（不在静态 HTML 段）
    expect(html, "编译期应烘入 CUST_ICONS 表").toContain(
      `var CUST_ICONS = {"${CUSTOM}":"${DATA_URL}"}`,
    );
    // 静态首渲（iconHtml→renderMenuIcon）也应直接渲出自定义图标 <img>
    const staticHtml = html.split("<script")[0];
    expect(staticHtml, "静态应直接渲出自定义图标 <img>").toContain(
      `<img src="${DATA_URL}"`,
    );
  });

  test("② 运行时重建路径（bug 核心）：__renderMenu 也渲出 <img>，不再回落圆点", () => {
    boot(render({ [CUSTOM]: DATA_URL }));
    expect(bootErrors, "产物 boot 不应抛错").toHaveLength(0);
    const r = root();
    expect(r, "应存在 tree 根").not.toBeNull();
    const uid = r!.id;
    // 触发运行时重建（等同点击展开/折叠后重绘的 DOM 来源）
    (r as any).__renderMenu(JSON.parse(JSON.stringify(TREE)));
    expect(bootErrors, "重建过程不应抛错").toHaveLength(0);
    const rebuilt = r!.innerHTML;
    const ico = icoOf(rebuilt, uid, "0");
    expect(ico, "运行时重建应渲出自定义图标 <img>").toContain(`<img src="${DATA_URL}"`);
    expect(ico, "custom 节点不应回落圆点 svg").not.toContain("<svg");
  });

  test("③ 普通 material 图标在运行时重建路径仍正常（无回归）", () => {
    boot(render({ [CUSTOM]: DATA_URL }));
    const r = root()!;
    (r as any).__renderMenu(JSON.parse(JSON.stringify(TREE)));
    const rebuilt = r.innerHTML;
    // 普通项（person）应仍是 svg（material 路径），证明改 icoHtml 没破坏 material
    expect(rebuilt, "普通 material 图标应仍为 svg").toContain("-ico\"><svg");
    const ico = icoOf(rebuilt, r.id, "1");
    expect(ico, "普通节点应是 svg 而非 img").toContain("<svg");
  });

  test("④ 未传 iconData：零注入 CUST_ICONS + 自定义节点不渲（不崩、逐字节稳定）", () => {
    const html = render(); // 无 iconData
    expect(html, "无 iconData 不应烘 CUST_ICONS（产物与旧行为逐字节一致）").not.toContain(
      "var CUST_ICONS",
    );
    boot(html);
    expect(bootErrors, "无 iconData 时 boot 不应抛错").toHaveLength(0);
    const r = root()!;
    const uid = r.id;
    (r as any).__renderMenu(JSON.parse(JSON.stringify(TREE)));
    expect(bootErrors, "无 iconData 时重建不应抛错").toHaveLength(0);
    // custom 节点无数据 → 空图标盒（与旧行为一致，不渲圆点、不崩）
    const ico = icoOf(r.innerHTML, uid, "0");
    expect(ico, "无数据时 custom 节点图标盒应为空").toBe("");
  });
});
