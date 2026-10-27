import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-draggable", name: "d",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
        { label: "public" },
      ]),
      ...config,
    },
  };
  return getCodegen("tree-draggable")!(comp, sink as never);
};

/**
 * 只取**静态 HTML 区**（`</style>` 之后、首个 `<script>` 之前）。
 * ⚠️ 交互脚本里也含 `draggable="true"` 的**字符串字面量**（运行时重绘用），
 * 全文搜索会永远命中 → "只读时不该有 draggable" 这类反向断言必须限定静态区。
 */
const staticHtml = (html: string): string => {
  const a = html.indexOf("</style>");
  const b = html.indexOf("<script>", a);
  return a < 0 ? html : html.slice(a, b < 0 ? html.length : b);
};

describe("拖拽树 tree-draggable 契约（2026-10-07）", () => {
  test("① 节点可拖（draggable）", () => {
    const html = render({});
    expect(html, "节点应标记 draggable").toContain('draggable="true"');
  });

  test("② 拖拽生命周期事件齐备", () => {
    const html = render({});
    expect(html, "应有 dragstart").toContain("dragstart");
    expect(html, "应有 dragend").toContain("dragend");
    expect(html, "应有 dragover").toContain("dragover");
    expect(html, "应有 drop").toContain("'drop'");
    // dragover 必须 preventDefault 才能放下
    expect(html, "dragover 需 preventDefault").toContain("e.preventDefault()");
  });

  test("③ 拖起态半透明（类规则，非inline）", () => {
    const html = render({});
    expect(html, "应有拖起态类").toContain("is-drag");
    expect(html, "拖起透明度应走 CSS 类").toContain(".is-drag{opacity:");
    // 透明度可配
    expect(render({ dragOpacity: 0.3 }), "拖起透明度应生效").toContain("opacity:0.3");
  });

  test("④ 三段放置位判定（上=前/中=内部/下=后）", () => {
    const html = render({});
    expect(html, "应按纵向位置判定放置位").toContain("0.33");
    expect(html, "应有 after 判定").toContain("0.67");
    expect(html, "应有 inside 放置").toContain("'inside'");
  });

  test("⑤ 同层重排可关（dropBefore）", () => {
    // 开：允许 before/after
    const on = render({ dropBefore: true });
    expect(on, "开启时 DROP_BEFORE 为 true").toContain("var DROP_BEFORE = true");
    // 关：before 降级为 inside
    const off = render({ dropBefore: false });
    expect(off, "关闭时 DROP_BEFORE 为 false").toContain("var DROP_BEFORE = false");
    expect(off, "关闭时 before 应降级为 inside").toContain("where === 'inside'");
  });

  test("⑥ 防环：不能拖进自己后代", () => {
    const html = render({});
    expect(html, "应有后代判定").toContain("function isDescendant");
    expect(html, "应拦截成环移动").toContain("isDescendant(key, from)");
    // 分段比对而非 startsWith
    expect(html, "应按分段比对（防 1/10 误判）").toContain("k.length <= a.length");
  });

  test("⑦ 移动内核：先摘后插 + 索引修正", () => {
    const html = render({});
    expect(html, "应有 moveNode").toContain("function moveNode");
    expect(html, "应先摘除").toContain("splice(fIdx, 1)");
    expect(html, "应再插入").toContain("target.splice(at, 0, detached)");
    expect(html, "应有目标父索引修正").toContain("pIdx = tIdx - 1");
  });

  test("⑧ 放置指示线", () => {
    const html = render({});
    expect(html, "应有指示线类").toContain("-drop-line");
    // 判据用**插值后的实际色值**，不能写模板字面量 `${s.dropLineColor}`
    expect(render({ activeColor: "#ff00ff" }), "指示线色跟随 activeColor").toContain("#ff00ff");
    expect(render({ activeColor: "#00ff00" }), "改色应真的改变产物").toContain("#00ff00");
  });

  test("⑨ 放入内部时自动展开父节点（经键重映射后的目标父键）", () => {
    const html = render({});
    // 2026-10-16：旧代码直接 EXPAND.push(key) 不重映射 → 拖完展开态/选中态错位到别的节点；
    // 现统一走 applyMove：先 remapKeys 重映射全键，再 push 目标父的**新键**
    expect(html, "自动展开应基于重映射后的目标父键").toContain("EXPAND.push(tk)");
    expect(html, "移动后 EXPAND 应整体重映射").toContain("EXPAND = remapKeys(EXPAND, fromKey, nk, toParentKey, at)");
  });

  test("⑩ 只读不可拖", () => {
    const off = render({ disabled: true });
    expect(off, "只读应短路（不绑定拖拽）").toContain("if (true) return");
    // 静态 HTML 区不应有 draggable（脚本区那处是运行时字面量，被短路保护）
    expect(staticHtml(off), "只读时静态节点不该可拖").not.toContain('draggable="true"');
  });

  test("⑪ aria / role 家族基线（容器 role=tree + 行 role=treeitem）", () => {
    const html = render({});
    expect(html, "容器应有 role=tree + tabindex").toContain('role="tree" tabindex="0"');
    expect(html, "行应有 role=treeitem").toContain('role="treeitem"');
    expect(html, "行应有 aria-expanded").toContain('aria-expanded="');
    expect(html, "行应有 id（aria-activedescendant 锚点）").toContain('id="tree-dg-');
  });

  test("⑫ 键盘导航 + Ctrl 结构移动（发布端与编辑区同口径）", () => {
    const html = render({});
    expect(html, "应挂 keydown").toContain("addEventListener('keydown'");
    expect(html, "应有可见行计算（折叠子树不可导航）").toContain("function visibleItems()");
    expect(html, "应有 Ctrl/⌘ 判定").toContain("e.ctrlKey || e.metaKey");
    expect(html, "应有键盘结构移动函数").toContain("function keyMove(dir)");
    expect(html, "点击/Enter 应收敛到 activate").toContain("function activate(lbl)");
  });

  test("⑬ moveNode 字段全量拷贝（icon/loaded 曾丢 → 拖完图标消失）", () => {
    const html = render({});
    expect(html, "detached 应拷 icon").toContain("icon:src.icon");
    expect(html, "detached 应拷 loaded").toContain("loaded:src.loaded");
    expect(html, "cloneList 应拷 icon").toContain("icon:n.icon");
    expect(html, "cloneList 应拷 loaded").toContain("loaded:n.loaded");
  });

  test("⑭ 同层插入位判据对齐数据层（曾与父链比、差一层 → 非根前移落错位）", () => {
    const html = render({});
    expect(html, "判据应与目标父键直接比").toContain("srcParent === toParentKey && fIdx < toIndex");
    expect(html, "不应再有父链比较的旧写法").not.toContain("toParentNorm");
  });

  test("⑮ 键重映射配套函数（与数据层 moveTreeNodeKeyed/remapTreeKey 同口径）", () => {
    const html = render({});
    expect(html, "应有插入位复算").toContain("function insertAtFor(");
    expect(html, "应有新键计算").toContain("function newKeyOf(");
    expect(html, "应有键重映射").toContain("function remapKeys(");
    expect(html, "应有移动总入口").toContain("function applyMove(");
  });
});
