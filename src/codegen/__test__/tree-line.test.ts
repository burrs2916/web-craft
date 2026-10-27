import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { createDefaultTransform } from "../../types/editor";

initBuiltinCodegens();
registerTableComponents();

/**
 * 标准 tree 连接线（showLine）契约锁 —— 竖轨锚定 .node.ln（覆盖整棵子树）、横 tick 仍锚定 .lbl（行心连父导轨）。
 *
 * 关键几何（Ant Design / Element Plus 同款，纯 CSS %/calc → rowHeight=0 自动行高亦精确，无 --half/--parent-rail 运行时变量）：
 *  - .node.ln::before 竖轨（本次修复新锚点）：left=var(--rail-x)（内联，=(level-1)*indent+RAIL 按深度递进）；
 *    top:-gap、非末 height:calc(100%+gap) 覆盖整棵 node（含展开子树）、末行 .ln-last height:calc(50%+gap) 收行心。
 *    → 旧画法把竖轨锚在 .lbl（只覆盖一行），展开带子树的节点后，其下一兄弟的竖轨与父轨之间漏掉整段子树高度 → 断裂。
 *  - .lbl.is-child::after 横 tick（未动）：left=RAIL-indent、top:50%（行心）、width=indent-RAIL → 父导轨连到本行左缘。
 *  - .stub 父节点下行短轨：left=RAIL（子女导轨）、top:50%;height:50% → 父行心→父行底，仅 .is-open 显示（折叠态不出线）。
 *  - is-child/is-last 仍挂 lbl（仅供 ::after 横 tick 与末段判定）；ln/ln-last 挂 node（供 ::before 竖轨）。
 * 竖轨 x = 箭头中心（padding-left 6 + 箭头宽 16 的一半 8 = 14）→ 线与图标对齐；indent<14 退化到行左缘。
 *
 * 锁防回退到旧画法（竖轨锚 .lbl / node 锚定贯穿子树缺失）：展开父节点后兄弟断裂 / 末叶子下方拖线 /
 * tick 飘进标签内部 / 叶子无横线 / 接口模式 JS buildNode 完全不画线。
 *
 * 复选框树 tree-checkbox 是专用口径（行首是复选框而非箭头）：RAIL=6=复选框左缘（lbl padding-left），
 * 详见文末 describe —— 锁「线沿盒左缘列、不穿透盒中心」。
 */

// ── 极简 DOM 桩：支撑接口模式 renderBody 的 el.innerHTML 重建 + querySelector(All) ──
class FakeClassList {
  private set = new Set<string>();
  constructor(init?: string) {
    if (init) init.split(/\s+/).forEach((c) => c && this.set.add(c));
  }
  add(c: string) { this.set.add(c); }
  remove(c: string) { this.set.delete(c); }
  toggle(c: string, force?: boolean): boolean {
    const n = force === undefined ? !this.set.has(c) : force;
    if (n) this.set.add(c); else this.set.delete(c);
    return n;
  }
  contains(c: string) { return this.set.has(c); }
}

class FakeEl {
  tag: string;
  attrs: Record<string, string> = {};
  classList: FakeClassList;
  listeners: Record<string, Array<(e: any) => void>> = {};
  _html = "";
  children: FakeEl[] = [];
  constructor(tag: string) { this.tag = tag; this.classList = new FakeClassList(); }
  set innerHTML(v: string) { this._html = v; this.children = parseHtml(v); }
  get innerHTML() { return this._html; }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
    if (k === "class") this.classList = new FakeClassList(v);
  }
  getAttribute(k: string) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(t: string, fn: (e: any) => void) { (this.listeners[t] ||= []).push(fn); }
  dispatchEvent(ev: any) { (this.listeners[ev.type] || []).forEach((fn) => fn(ev)); }
  private matchSel(sel: string): boolean {
    const clsM = sel.match(/\.([\w-]+)/);
    const idM = sel.match(/#([\w-]+)/);
    const attrM = sel.match(/\[([\w-]+)="([^"]*)"\]/);
    if (clsM && !this.classList.contains(clsM[1])) return false;
    if (idM && this.getAttribute("id") !== idM[1]) return false;
    if (attrM && this.getAttribute(attrM[1]) !== attrM[2]) return false;
    return true;
  }
  querySelectorAll(sel: string): FakeEl[] {
    const out: FakeEl[] = [];
    const walk = (el: FakeEl) => {
      if (el.matchSel(sel)) out.push(el);
      el.children.forEach(walk);
    };
    this.children.forEach(walk);
    return out;
  }
  querySelector(sel: string): FakeEl | null { return this.querySelectorAll(sel)[0] || null; }
}

function parseHtml(html: string): FakeEl[] {
  const root = new FakeEl("#frag");
  const stack: FakeEl[] = [root];
  const re = /<(\/?)(\w+)([^>]*?)\/?>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[4] != null) continue;
    const closing = m[1] === "/";
    const tag = m[2];
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const el = new FakeEl(tag);
    const attrRe = /([\w-]+)\s*=\s*"([^"]*)"/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(m[3]))) el.setAttribute(a[1], a[2]);
    const selfClose = m[0].endsWith("/>") || tag === "input" || tag === "br" || tag === "img" || tag === "path" || tag === "circle";
    stack[stack.length - 1].children.push(el);
    if (!selfClose) stack.push(el);
  }
  return root.children;
}

const ctx = { pageScripts: [] } as never;

const render = (config: Record<string, unknown>): string => {
  const comp: any = {
    id: "c1", type: "tree", name: "t",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: JSON.stringify([{ label: "src", children: [{ label: "a" }, { label: "b", children: [{ label: "b1" }] }] }]), ...config },
  };
  return getCodegen("tree")!(comp, ctx);
};

/** 跑接口模式 renderBody（dataLoader 包装：function render(data, json){...}），返回容器元素 */
const runApi = (html: string, data: unknown) => {
  const m = html.match(/function render\(data, json\) \{([\s\S]*?)\n  \}\n\n  function doFetch/);
  if (!m) throw new Error("未找到接口模式 renderBody（dataLoader 包装变更？）");
  const renderBody = m[1];
  // escapeHtml 由 dataLoader 包装提供（在 render 函数外、renderBody 作用域内），抽出来一并注入
  const escFn = html.match(/function escapeHtml\(s\) \{[\s\S]*?\n  \}/);
  if (!escFn) throw new Error("未找到 dataLoader 的 escapeHtml（包装变更？）");
  const uid = html.match(/<div id="(tree-[a-z0-9]+)"/)![1];
  const host = new FakeEl("div");
  host.setAttribute("id", uid);
  const docStub = { getElementById: () => host };
  const evStub = class { constructor(_t: string) {} };
  const renderFn = new Function("data", "json", "el", "document", "window", "Event", "fetch", escFn[0] + "\n" + renderBody);
  renderFn(data, data, host, docStub, {}, evStub, () => Promise.reject(new Error("unexpected fetch")));
  return { host, uid };
};

describe("标准 tree 连接线 showLine：node.ln 锚定竖轨（覆盖子树） + lbl 锚定横 tick（静态 + 接口两端）", () => {
  // 同一份数据：src(level0) → a(首,非末) / b(末,带子树) → b1(独子)
  const tree = [{ label: "src", children: [{ label: "a" }, { label: "b", children: [{ label: "b1" }] }] }];

  test("① 静态 CSS：竖轨锚 .node.ln（覆盖子树）/ 横 tick 锚 .lbl.is-child / 末段收行心，旧 lbl 竖轨规则已移除", () => {
    const raw = render({ showLine: true, rowHeight: 28 });
    const uid = raw.match(/<div id="(tree-[a-z0-9]+)"/)![1];
    expect(raw, "父节点下行短轨 .stub").toContain(`.${uid}-stub{display:none;position:absolute;left:14px;top:50%;height:50%;width:1px;`);
    expect(raw, "stub 仅展开态显示").toContain(`.${uid}-lbl.is-open .${uid}-stub{display:block;`);
    // 竖轨锚定 .node.ln（left 消费内联 --rail-x，覆盖整棵 node 含子树）
    expect(raw, "竖线段规则 .node.ln::before（锚定外层 node，覆盖整棵子树 → 展开后连续）")
      .toContain(`.${uid}-node.ln::before{content:'';position:absolute;left:var(--rail-x);top:-2px;width:1px;height:calc(100% + 2px);`);
    expect(raw, "末段收自身行心 .node.ln.ln-last::before").toContain(`.${uid}-node.ln.ln-last::before{height:calc(50% + 2px);}`);
    // 竖轨 left 必须消费内联 --rail-x（而非旧常量），按深度递进
    expect(raw, "竖轨 left 应消费内联 --rail-x").toContain(`left:var(--rail-x);`);
    // 横 tick 仍锚定 .lbl.is-child（行心连父导轨到本行左缘）
    expect(raw, "横 tick .lbl.is-child::after").toContain(`.${uid}-lbl.is-child::after{content:'';position:absolute;left:-4px;top:50%;width:4px;height:1px;`);
    // .node 必须 position:relative（行盒定位上下文/拖拽 drop-line 包含块）
    expect(raw, ".node 应 position:relative").toContain(`.${uid}-node{display:flex;flex-direction:column;position:relative;}`);
    // 横 tick 宽 = indent - RAIL = 18-14 = 4px（RAIL=14=箭头中心 → 线与图标对齐）
    expect(raw, "横 tick 宽应为 indent-RAIL=4px（竖轨对齐箭头中心 14）").toContain(`top:50%;width:4px;height:1px;`);
    // 旧 lbl 锚定竖轨规则必须彻底移除（回归锁：防止回退到展开后兄弟断裂的画法）
    expect(raw, "旧 .lbl.is-child::before 竖轨规则应移除").not.toContain(`-lbl.is-child::before`);
    expect(raw, "旧 .lbl.is-child.is-last::before 规则应移除").not.toContain(`-lbl.is-child.is-last::before`);
    // node 锚定旧画法（贯穿子树却漏子树高度）与 .line div 规则已移除
    expect(raw, "node 锚定旧规则应移除").not.toContain(`-node.is-child::before`);
    expect(raw, "旧 .line div CSS 规则应移除").not.toContain(`-line{position:absolute`);
    expect(raw, "不应再有 --half/--parent-rail 运行时变量（几何全在 CSS）").not.toContain("--parent-rail:");
    expect(raw).not.toContain("--half:");
  });

  test("② 静态 HTML：主类 ln/ln-last 挂 node（覆盖子树）、is-child/is-last 仍挂 lbl（供 ::after），同层兄弟 --rail-x 同列", () => {
    const raw = render({ showLine: true, rowHeight: 28 });
    const uid = raw.match(/<div id="(tree-[a-z0-9]+)"/)![1];
    // 顶层节点不画线（level 0）；node div 一律不带线类
    expect(raw, "顶层 src 的 node div 不带类").toContain(`class="${uid}-node">`);
    expect(raw, "node div 不应挂 is-child 类（is-child 只在 lbl）").not.toContain(`class="${uid}-node is-child`);
    // 主类 ln/ln-last 现在挂 node：a(L1,首,非末) / b(L1,末) / b1(L2,独子)
    expect(raw, "a(L1,首,非末) node 应 ln + --rail-x:14px").toContain(`class="${uid}-node ln" style="--rail-x:14px"`);
    expect(raw, "b(L1,末,展开父) node 应 ln ln-last + --rail-x:14px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:14px"`);
    expect(raw, "b1(L2,独子,叶子) node 应 ln ln-last + --rail-x:32px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:32px"`);
    // 同层兄弟 a、b 的 --rail-x 必须同为 14px → 竖轨同列连续（断裂回归锁）
    expect(raw.match(/style="--rail-x:14px"/g)?.length, "L1 节点(--rail-x:14px) 应为 2 个（a、b）").toBe(2);
    // a=首,非末（叶子）：行挂 is-child；b=末（展开父）：行挂 is-open is-child is-last；b1=独子（叶子）：行挂 is-child is-last
    expect(raw, "a(首,非末叶子) 行应 is-child").toContain(`class="${uid}-lbl is-child"`);
    expect(raw, "b(末,展开) 行应 is-open is-child is-last").toContain(`class="${uid}-lbl is-open is-child is-last"`);
    expect(raw, "b1(独子叶子) 行应 is-child is-last").toContain(`class="${uid}-lbl is-child is-last"`);
    // 可展开行烘下行短轨（src、b 两处；叶子 a/b1 不烘）
    expect(raw, "可展开行应烘 stub（src/b 共 2 处）").toContain(`<i class="${uid}-stub"></i>`);
    expect(raw.match(new RegExp(`<i class="${uid}-stub"></i>`, "g"))!.length, "stub 数量应为 2").toBe(2);
    // 旧画法机制全数移除
    expect(raw, "不应有 is-first（新几何无需首段类）").not.toContain("is-first");
    expect(raw, "旧 .line div 节点应移除").not.toContain(`class="${uid}-line"`);
  });

  test("③ 静态：showLine 关 → node 不挂 ln、lbl 不挂 is-child、不烘 stub", () => {
    const raw = render({});
    const uid = raw.match(/<div id="(tree-[a-z0-9]+)"/)![1];
    expect(raw, "关闭时 .node 不挂 ln").not.toContain(`class="${uid}-node ln`);
    expect(raw, "关闭时 .lbl 不挂 is-child").not.toContain(`class="${uid}-lbl is-child`);
    expect(raw, "关闭时不烘 stub 元素").not.toContain(`<i class="${uid}-stub"`);
    expect(raw, "关闭时不烘 --parent-rail 几何变量").not.toContain("--parent-rail:");
  });

  test("④ 接口模式：JS buildNode 节点 ln 类/ --rail-x / stub 同构（修复前接口端完全无连接线）", () => {
    const raw = render({ showLine: true, rowHeight: 28, apiUrl: "/api/t", dataMode: "api" });
    const { host, uid } = runApi(raw, tree);
    const html = host.innerHTML;
    expect(html, "接口模式 a 节点应 ln + --rail-x:14px").toContain(`class="${uid}-node ln" style="--rail-x:14px"`);
    expect(html, "接口模式 b 节点应 ln ln-last + --rail-x:14px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:14px"`);
    expect(html, "接口模式 b1 节点应 ln ln-last + --rail-x:32px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:32px"`);
    expect(html, "接口模式 a 行应 is-child").toContain(`class="${uid}-lbl is-child"`);
    expect(html, "接口模式 b 行应 is-open is-child is-last").toContain(`class="${uid}-lbl is-open is-child is-last"`);
    expect(html, "接口模式 b1 行应 is-child is-last").toContain(`class="${uid}-lbl is-child is-last"`);
    expect(html, "接口模式可展开行烘 stub").toContain(`<i class="${uid}-stub"></i>`);
    expect(html, "接口模式 node div 不挂 is-child 类").not.toContain(`class="${uid}-node is-child`);
    expect(html, "接口模式不应有旧 .line div 节点").not.toContain(`class="${uid}-line"`);
  });

  test("⑤ 几何退化：indent=10(<14) → 竖轨退化到行左缘（--rail-x=10）、横 tick 宽 0、stub 导轨=10px（不画超出节点的线）", () => {
    const raw = render({ showLine: true, rowHeight: 28, indent: 10 });
    const uid = raw.match(/<div id="(tree-[a-z0-9]+)"/)![1];
    // 竖轨 left 仍消费内联 --rail-x，indent=10 时 RAIL=10 → L1 内联 --rail-x:10px
    expect(raw, "indent=10 时竖线段 left 消费 var(--rail-x)（值由内联退化到 10）")
      .toContain(`.${uid}-node.ln::before{content:'';position:absolute;left:var(--rail-x);top:-2px;`);
    expect(raw, "indent=10 时 L1 节点内联 --rail-x:10px").toContain(`style="--rail-x:10px"`);
    expect(raw, "indent=10 时横 tick 宽 0（导轨即行左缘，无需横线）").toContain(`top:50%;width:0px;height:1px;`);
    expect(raw, "indent=10 时 stub 导轨=10px").toContain(`left:10px;top:50%;height:50%;width:1px;`);
  });

  test("⑥ 回归：非末节点展开带子树 → 其下一兄弟竖轨连续（.node.ln 覆盖整棵子树，旧 .lbl 锚定会断裂）", () => {
    const deep = [{ label: "src", children: [{ label: "a", children: [{ label: "a1" }] }, { label: "b" }] }];
    const raw = render({ showLine: true, rowHeight: 28, data: JSON.stringify(deep) });
    const uid = raw.match(/<div id="(tree-[a-z0-9]+)"/)![1];
    // 竖轨锚定在 .node.ln（覆盖整棵子树），而非旧 .lbl.is-child（只覆盖一行 → 展开后兄弟断裂）
    expect(raw, "新竖轨规则必须锚定 .node.ln::before（覆盖整棵子树）")
      .toContain(`.${uid}-node.ln::before{content:'';position:absolute;left:var(--rail-x);top:-2px;width:1px;height:calc(100% + 2px);`);
    expect(raw, "旧 .lbl.is-child::before 锚定必须已移除（回归锁）").not.toContain(`-lbl.is-child::before`);
    // a（L1 非末，带子树 a1）与 b（L1 末）同层 → rail-x 同为 14px，竖轨同列连续
    expect(raw, "a(L1,非末,带子树) node 应 ln(非末) + --rail-x:14px").toContain(`class="${uid}-node ln" style="--rail-x:14px"`);
    expect(raw, "b(L1,末) node 应 ln ln-last + --rail-x:14px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:14px"`);
    expect(raw.match(/style="--rail-x:14px"/g)?.length, "L1 节点(--rail-x:14px) 应为 2 个（a、b）").toBe(2);
    expect(raw.match(/style="--rail-x:32px"/g)?.length, "L2 节点(--rail-x:32px) 应为 1 个（a1）").toBe(1);
    // a1 必须嵌套在 a 的 node 内（结构保证 .node.ln 竖轨贯穿子树，而非仅覆盖一行）
    const host = new FakeEl("div");
    host.innerHTML = raw;
    const allNodes = host.querySelectorAll(`.${uid}-node`);
    expect(allNodes.length, "应解析出 4 个 node（src/a/a1/b）").toBe(4);
    const aNode = allNodes.find(
      (n) => n.getAttribute("class") === `${uid}-node ln` && n.getAttribute("style") === "--rail-x:14px",
    );
    expect(aNode, "应找到 a 的 node（ln 非末, --rail-x:14px）").toBeTruthy();
    const descendants = aNode!.querySelectorAll(`.${uid}-node`);
    expect(descendants.some((d) => d.getAttribute("style") === "--rail-x:32px"), "a 的 node 应嵌套包含 a1（L2, --rail-x:32px）").toBe(true);
  });
});

/**
 * 复选框树 tree-checkbox 连接线专用口径契约（2026-10-15）：
 * 行首是复选框（box，lbl padding-left 6）而非箭头 → RAIL=PAD=6（盒左缘列），不能走盒中心 14：
 *  · stub/竖轨沿盒左边框列（z-index:-1 被 border 遮住 → 沿盒左缘下行），未勾选时盒内透明也不会见线穿透；
 *  · 中心随 checkSize 漂移（checkSize=18 时中心 16≠14），左缘列与 checkSize 无关 → 换 checkSize 导轨不动；
 *  · 横 tick 宽 = indent+PAD-RAIL（基础树是 indent-RAIL）→ 父导轨经行左缘连到盒左缘，不停在行左缘留缺口。
 * 锁防回退：stub left:14px（盒中心穿透）/ tick width:12px(=indent-RAIL 旧式，留 6px 缺口到盒)。
 */
const cbRender = (config: Record<string, unknown>): string => {
  const comp: any = {
    id: "c1", type: "tree-checkbox", name: "cb",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: JSON.stringify([{ label: "src", children: [{ label: "a" }, { label: "b", children: [{ label: "b1" }] }] }]), ...config },
  };
  return getCodegen("tree-checkbox")!(comp, ctx);
};

/** 跑复选框树接口模式 renderBody（uid 前缀 tree-cb-，与基础树 runApi 同沙箱） */
const runCbApi = (html: string, data: unknown) => {
  const m = html.match(/function render\(data, json\) \{([\s\S]*?)\n  \}\n\n  function doFetch/);
  if (!m) throw new Error("未找到复选框树接口模式 renderBody（dataLoader 包装变更？）");
  const renderBody = m[1];
  const escFn = html.match(/function escapeHtml\(s\) \{[\s\S]*?\n  \}/);
  if (!escFn) throw new Error("未找到 dataLoader 的 escapeHtml（包装变更？）");
  const uid = html.match(/<div id="(tree-cb-[a-z0-9]+)"/)![1];
  const host = new FakeEl("div");
  host.setAttribute("id", uid);
  const docStub = { getElementById: () => host };
  const evStub = class { constructor(_t: string) {} };
  const renderFn = new Function("data", "json", "el", "document", "window", "Event", "fetch", escFn[0] + "\n" + renderBody);
  renderFn(data, data, host, docStub, {}, evStub, () => Promise.reject(new Error("unexpected fetch")));
  return { host, uid };
};

describe("复选框树 tree-checkbox 连接线：RAIL=PAD=6 沿复选框左缘列（不走盒中心 14），静态 + 接口两端", () => {
  // 同一份数据：src(level0) → a(首,非末) / b(末,带子树) → b1(独子；默认 indent=18 → L1 轨 6px、L2 轨 24px）
  const tree = [{ label: "src", children: [{ label: "a" }, { label: "b", children: [{ label: "b1" }] }] }];

  test("⑦ 静态 CSS：stub/tick 走盒左缘列（left:6px / left:-12px width:18px），旧盒中心几何已移除", () => {
    const raw = cbRender({ showLine: true, rowHeight: 28 });
    const uid = raw.match(/<div id="(tree-cb-[a-z0-9]+)"/)![1];
    // stub 导轨 = 盒左缘 6（RAIL=PAD），非盒中心 14
    expect(raw, "父节点下行短轨 .stub 应落在复选框左缘 6px").toContain(`.${uid}-stub{display:none;position:absolute;left:6px;top:50%;height:50%;width:1px;`);
    expect(raw, "stub 仅展开态显示").toContain(`.${uid}-lbl.is-open .${uid}-stub{display:block;`);
    // 竖轨仍锚 .node.ln、left 消费内联 --rail-x（与基础树同锚点，仅 RAIL 值不同）
    expect(raw, "竖轨 .node.ln::before").toContain(`.${uid}-node.ln::before{content:'';position:absolute;left:var(--rail-x);top:-2px;width:1px;height:calc(100% + 2px);`);
    expect(raw, "末段收行心 .node.ln.ln-last::before").toContain(`.${uid}-node.ln.ln-last::before{height:calc(50% + 2px);}`);
    // 横 tick：left=RAIL-indent=-12、width=indent+PAD-RAIL=18 → 父导轨经行左缘连到盒左缘
    expect(raw, "横 tick 应连到复选框左缘（left:-12px width:18px）").toContain(`.${uid}-lbl.is-child::after{content:'';position:absolute;left:-12px;top:50%;width:18px;height:1px;`);
    // lbl padding-left 与 RAIL 同源（都=PAD=6）：防止改了 RAIL 忘改 padding → 轨与盒左缘脱节
    expect(raw, "lbl padding-left 应与 RAIL 同源保持 6px").toContain(`.${uid}-lbl{display:flex;align-items:center;gap:4px;padding:3px 6px;`);
    // 回归锁：旧盒中心几何（stub left:14px / tick left:-4px width:4px）必须彻底移除
    expect(raw, "旧 stub 盒中心 14px 应移除").not.toContain(`.${uid}-stub{display:none;position:absolute;left:14px;`);
    expect(raw, "旧 tick（停在行左缘、留 6px 缺口到盒）应移除").not.toContain(`.${uid}-lbl.is-child::after{content:'';position:absolute;left:-4px;top:50%;width:4px;`);
  });

  test("⑧ 静态 HTML：L1 轨 6px / L2 轨 24px（盒左缘列按深度递进），同层兄弟同列，stub 2 处", () => {
    const raw = cbRender({ showLine: true, rowHeight: 28 });
    const uid = raw.match(/<div id="(tree-cb-[a-z0-9]+)"/)![1];
    // 顶层 src（level0）不画线
    expect(raw, "顶层 src 的 node div 不带类").toContain(`class="${uid}-node">`);
    // L1 轨 =(1-1)*18+6=6px；L2 轨 =(2-1)*18+6=24px
    expect(raw, "a(L1,首,非末) node 应 ln + --rail-x:6px").toContain(`class="${uid}-node ln" style="--rail-x:6px"`);
    expect(raw, "b(L1,末,展开父) node 应 ln ln-last + --rail-x:6px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:6px"`);
    expect(raw, "b1(L2,独子,叶子) node 应 ln ln-last + --rail-x:24px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:24px"`);
    // 同层兄弟 a、b 的 --rail-x 同为 6px → 竖轨同列连续（断裂回归锁）
    expect(raw.match(/style="--rail-x:6px"/g)?.length, "L1 节点(--rail-x:6px) 应为 2 个（a、b）").toBe(2);
    expect(raw.match(/style="--rail-x:24px"/g)?.length, "L2 节点(--rail-x:24px) 应为 1 个（b1）").toBe(1);
    // is-child/is-last 仍挂 lbl（供 ::after 横 tick 与末段判定）
    expect(raw, "a(首,非末叶子) 行应 is-child").toContain(`class="${uid}-lbl is-child"`);
    expect(raw, "b(末,展开) 行应 is-open is-child is-last").toContain(`class="${uid}-lbl is-open is-child is-last"`);
    expect(raw, "b1(独子叶子) 行应 is-child is-last").toContain(`class="${uid}-lbl is-child is-last"`);
    // 可展开行烘 stub（src、b 两处；叶子 a/b1 不烘）
    expect(raw, "可展开行应烘 stub（src/b 共 2 处）").toContain(`<i class="${uid}-stub"></i>`);
    expect(raw.match(new RegExp(`<i class="${uid}-stub"></i>`, "g"))!.length, "stub 数量应为 2").toBe(2);
  });

  test("⑨ checkSize 无关性：checkSize=18（盒中心 16≠14）导轨仍钉盒左缘 6px（旧口径会随盒中心漂移）", () => {
    const raw = cbRender({ showLine: true, rowHeight: 28, checkSize: 18 });
    const uid = raw.match(/<div id="(tree-cb-[a-z0-9]+)"/)![1];
    expect(raw, "checkSize=18 时 stub 仍应落在盒左缘 6px（不随盒中心 16 漂移）").toContain(`.${uid}-stub{display:none;position:absolute;left:6px;`);
    expect(raw, "checkSize=18 时 L1 内联 --rail-x 仍为 6px").toContain(`style="--rail-x:6px"`);
    // 盒体本身确实按 18 渲染（证明测试真的换了尺寸，不是空跑）
    expect(raw, "复选框尺寸应进类规则").toContain("width:18px");
  });

  test("⑩ 接口模式：JS buildNode 同构（RAIL=6 / --rail-x:6px|24px / stub），懒加载内核 LAZY_RAIL=6", () => {
    const raw = cbRender({ showLine: true, rowHeight: 28, apiUrl: "/api/t", dataMode: "api" });
    // JS 侧 RAIL 常量走盒左缘 6（静态 CSS 与接口 buildNode 共用同一份 styleTag）
    expect(raw, "接口 JS 运行时 RAIL 应为 6（盒左缘）").toContain("var RAIL = Math.min(6, INDENT);");
    const { host, uid } = runCbApi(raw, tree);
    const html = host.innerHTML;
    expect(html, "接口模式 a 节点应 ln + --rail-x:6px").toContain(`class="${uid}-node ln" style="--rail-x:6px"`);
    expect(html, "接口模式 b 节点应 ln ln-last + --rail-x:6px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:6px"`);
    expect(html, "接口模式 b1 节点应 ln ln-last + --rail-x:24px").toContain(`class="${uid}-node ln ln-last" style="--rail-x:24px"`);
    expect(html, "接口模式 b 行应 is-open is-child is-last").toContain(`class="${uid}-lbl is-open is-child is-last"`);
    expect(html, "接口模式可展开行烘 stub").toContain(`<i class="${uid}-stub"></i>`);
    // 懒加载内核（静态 + 接口两份）：子节点导轨也走盒左缘 6，不走盒中心 14
    const lazy = cbRender({ showLine: true, lazyUrl: "/api/lazy?key={key}" });
    expect(lazy, "懒加载内核 LAZY_RAIL 应为 6（盒左缘，与 buildNode 同列）").toContain("var LAZY_RAIL = 6;");
    expect(lazy, "懒加载内核不应走盒中心 14").not.toContain("var LAZY_RAIL = 14;");
  });

  test("⑪ showLine 关 → node 不挂 ln、lbl 不挂 is-child、不烘 stub（与基础树同门控）", () => {
    const raw = cbRender({});
    const uid = raw.match(/<div id="(tree-cb-[a-z0-9]+)"/)![1];
    expect(raw, "关闭时 .node 不挂 ln").not.toContain(`class="${uid}-node ln`);
    expect(raw, "关闭时 .lbl 不挂 is-child").not.toContain(`class="${uid}-lbl is-child`);
    expect(raw, "关闭时不烘 stub 元素").not.toContain(`<i class="${uid}-stub"`);
  });
});
