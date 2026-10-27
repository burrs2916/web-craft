/**
 * tree-draggable 发布端 moveNode **行为级**测试（2026-10-16）
 *
 * 背景：既有 parity 测试全是字符串 contains → moveNode 的逻辑 bug
 * （detached 丢 icon、同层前移索引差一层）零覆盖、永远测不出。
 * 本测试用 node 沙箱 eval **真实产物脚本段**（DOM 桩满足 IIFE 顶层执行），
 * 经脚本尾部的测试钩子标记（TDG_TEST_HOOK 注释）注入导出语句，
 * 直接驱动 moveNode / remapKeys / applyMove —— 测的是产物原码，不是复刻。
 *
 * 判据与数据层 tree-drag.test.ts 的场景一一对应（两端同口径互锁）。
 */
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
        {
          label: "src", icon: "folder", children: [
            { label: "a.ts", icon: "insert_drive_file" },
            { label: "b.ts", icon: "insert_drive_file" },
            { label: "c.ts", icon: "insert_drive_file" },
          ],
        },
        { label: "public", icon: "public", children: [{ label: "index.html", icon: "html" }] },
        { label: "docs", icon: "menu_book" },
      ]),
      ...config,
    },
  };
  return getCodegen("tree-draggable")!(comp, sink as never);
};

/** 写回测试通用配置基底：接口模式 + 取数地址 + 保存地址；extra 覆盖/增补 */
const base = (extra: Record<string, unknown>) =>
  render({
    dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "",
    apiSaveUrl: "https://example.com/tree/move", ...extra,
  });

interface TdgHook {
  moveNode: (fromKey: string, toParentKey: string, toIndex: number) => any[];
  nodeAt: (list: any[], key: string) => any;
  insertAtFor: (fromKey: string, toParentKey: string, toIndex: number, nextTree: any[]) => number;
  newKeyOf: (toParentKey: string, at: number) => string;
  remapKeys: (keys: string[], fromKey: string, newKey: string, toParentKey: string, at: number) => string[];
  applyMove: (fromKey: string, toParentKey: string, toIndex: number) => boolean;
  getTREE: () => any[];
  setTREE: (t: any[]) => void;
  getEXPAND: () => string[];
  setEXPAND: (a: string[]) => void;
}

/** 取产物 <script> 段 → 替换尾部钩子标记为导出语句 → DOM 桩下 eval 执行 → 返回钩子 */
function loadHook(html: string): TdgHook {
  const a = html.indexOf("<script>");
  const b = html.lastIndexOf("</script>");
  expect(a, "应有交互脚本").toBeGreaterThan(-1);
  const js = html.slice(a + "<script>".length, b);
  const marker = "/*__TDG_TEST_HOOK__*/";
  expect(js, "脚本尾部应有测试钩子标记").toContain(marker);
  const hooked = js.replace(
    marker,
    "\n  globalThis.__tdg = {"
    + " moveNode: moveNode, nodeAt: nodeAt, insertAtFor: insertAtFor, newKeyOf: newKeyOf,"
    + " remapKeys: remapKeys, applyMove: applyMove,"
    + " getTREE: function(){ return TREE; }, setTREE: function(t){ TREE = t; },"
    + " getEXPAND: function(){ return EXPAND; }, setEXPAND: function(a){ EXPAND = a; } };",
  );
  // DOM 桩：只需满足 IIFE 顶层执行（paint → box.innerHTML；bind → querySelectorAll []）
  const box = { innerHTML: "" };
  const root: any = {
    __kb: false,
    querySelector: (sel: string) => (sel.indexOf("-box") >= 0 ? box : null),
    querySelectorAll: () => [],
    addEventListener: () => {},
    setAttribute: () => {},
    getAttribute: () => null,
  };
  const doc: any = { getElementById: (id: string) => (id.indexOf("tree-dg-") === 0 ? root : null) };
  const win: any = {};
  const store: any = { getItem: () => "" };
  new Function("document", "window", "localStorage", hooked)(doc, win, store);
  return (globalThis as any).__tdg as TdgHook;
}

const labels = (list: any[]): string[] => list.map((n) => n.label);
const srcChildren = (tree: any[]): string[] => (tree[0] && tree[0].children ? labels(tree[0].children) : []);

describe("tree-draggable 发布端 moveNode 行为级（node 沙箱 eval 真实产物）", () => {
  test("同层前移（非根）：a.ts 拖到 c.ts 之前 → [b, a, c]", () => {
    // ⚠️ 2026-10-16 修复前此场景落错位（钳制到尾部 [b, c, a]）——根层偶然正确故一直没被发现
    const h = loadHook(render({}));
    const next = h.moveNode("0-0", "0", 2);
    expect(srcChildren(next)).toEqual(["b.ts", "a.ts", "c.ts"]);
    // 新键必须真指向被移节点（insertAtFor/newKeyOf 与 moveNode 内部同口径）
    const at = h.insertAtFor("0-0", "0", 2, next);
    expect(at).toBe(1);
    expect(h.nodeAt(next, h.newKeyOf("0", at)).label).toBe("a.ts");
  });

  test("同层后移：c.ts 拖到最前 → [c, a, b]", () => {
    const h = loadHook(render({}));
    const next = h.moveNode("0-2", "0", 0);
    expect(srcChildren(next)).toEqual(["c.ts", "a.ts", "b.ts"]);
    expect(h.nodeAt(next, h.newKeyOf("0", h.insertAtFor("0-2", "0", 0, next))).label).toBe("c.ts");
  });

  test("根层前移（偶然正确场景，锁住不回归）：src 拖到 docs 前 → [public, src, docs]", () => {
    const h = loadHook(render({}));
    const next = h.moveNode("0", "", 2);
    expect(labels(next)).toEqual(["public", "src", "docs"]);
  });

  test("跨层降级：a.ts 成为 public 的第一个子节点", () => {
    const h = loadHook(render({}));
    const next = h.moveNode("0-0", "1", 0);
    expect(labels(next[0].children)).toEqual(["b.ts", "c.ts"]);
    expect(labels(next[1].children)).toEqual(["a.ts", "index.html"]);
  });

  test("跨层升级：index.html 移出到根层末尾", () => {
    const h = loadHook(render({}));
    const next = h.moveNode("1-0", "", 99);
    expect(labels(next)).toEqual(["src", "public", "docs", "index.html"]);
    // 末尾插入：at 必须钳到**摘除后**长度 3（用插入后长度 4 会算错一位 → 新键指向不存在的位置）
    const at = h.insertAtFor("1-0", "", 99, next);
    expect(at).toBe(3);
    expect(h.nodeAt(next, h.newKeyOf("", at)).label).toBe("index.html");
  });

  test("防环：拖进自己/自己后代 → 原样返回（同一引用）", () => {
    const h = loadHook(render({}));
    const tree = h.getTREE();
    expect(h.moveNode("0", "0-0", 0), "拖进自己儿子").toBe(tree);
    expect(h.moveNode("0", "0", 0), "拖进自己").toBe(tree);
    expect(h.moveNode("0-0", "0-0-0", 0), "拖进自己孙子").toBe(tree);
  });

  test("icon 随移动保留（修复前拖完图标消失）", () => {
    const h = loadHook(render({}));
    const next = h.moveNode("0-0", "1", 0);
    expect(next[1].children[0].label).toBe("a.ts");
    expect(next[1].children[0].icon).toBe("insert_drive_file");
    // 整棵子树移动时深层 icon 也在（cloneList 同口径）：src 移进 public 后根层 [public, docs]
    const next2 = h.moveNode("0", "1", 0);
    expect(next2[0].children[0].icon).toBe("folder");
    expect(next2[0].children[0].children[0].icon).toBe("insert_drive_file");
  });

  test("loaded 懒加载标记随移动保留（cloneList/detached 同口径）", () => {
    const h = loadHook(render({ lazyUrl: "https://example.com/api?value={value}" }));
    const tree = h.getTREE();
    tree[0].children[0].loaded = true; // 模拟懒加载已完成
    const next = h.moveNode("0-0", "1", 0);
    expect(next[1].children[0].loaded).toBe(true);
  });

  test("remapKeys：同层前移后键漂移（②源后-1 与 ③目标位+1 叠加）", () => {
    const h = loadHook(render({}));
    const next = h.moveNode("0-0", "0", 2);
    const at = h.insertAtFor("0-0", "0", 2, next);
    const nk = h.newKeyOf("0", at);
    expect(h.remapKeys(["0-1", "0-2", "0-0", "1"], "0-0", nk, "0", at)).toEqual(["0-0", "0-2", "0-1", "1"]);
    // 重映射结果必须与真实落位一致
    expect(h.nodeAt(next, "0-0").label).toBe("b.ts");
    expect(h.nodeAt(next, "0-1").label).toBe("a.ts");
    expect(h.nodeAt(next, "0-2").label).toBe("c.ts");
  });

  test("applyMove：根层重排后 EXPAND 键整体重映射（修复前拖完展开态错位）", () => {
    const h = loadHook(render({}));
    expect(h.getEXPAND(), "默认全展开：src/public 是分支").toEqual(["0", "1"]);
    expect(h.applyMove("2", "", 0), "docs 提到最前").toBe(true);
    expect(labels(h.getTREE())).toEqual(["docs", "src", "public"]);
    // src/public 的分支键随之前移一位；子树内键换前缀
    expect(h.getEXPAND()).toEqual(["1", "2"]);
    expect(h.nodeAt(h.getTREE(), "1-0").label, "src 子节点键随前缀迁移").toBe("a.ts");
  });

  test("applyMove：inside 放置后自动展开目标父（重映射后的新键）", () => {
    const h = loadHook(render({}));
    h.setEXPAND([]); // 全折叠
    expect(h.applyMove("0-0", "1", 0), "a.ts 放进 public").toBe(true);
    expect(h.getEXPAND(), "public(1) 应被自动展开").toEqual(["1"]);
    expect(h.nodeAt(h.getTREE(), "1-0").label).toBe("a.ts");
  });

  test("拖父节点 = 整棵子树一并迁移（子节点不残留原处、键整体漂移）", () => {
    // 用户关注点：拖一个已带子树的父节点，其全部子孙必须随父一起移动，
    // 不能只搬父行、子节点残留在原坐标。detached 深拷整棵子树（tree.ts:627-630 / 发布端:214）。
    const h = loadHook(render({}));
    const next = h.moveNode("0", "", 99); // src（含 a.ts/b.ts/c.ts）拖到根层末尾
    expect(labels(next), "根层顺序").toEqual(["public", "docs", "src"]);
    expect(
      next[2].children.map((n: any) => n.label),
      "src 的三个子节点整棵随父迁移到新位置",
    ).toEqual(["a.ts", "b.ts", "c.ts"]);
    // 原 src 位置（现 public）不应残留被拖走子节点的引用
    expect(next[0].children.map((n: any) => n.label)).toEqual(["index.html"]);
    // 展开态随子树键前缀迁移：默认全展开，src 子键 "0-0" 应漂到 "2-0"；
    // 而源后方同层兄弟 public("1") 因源移走整体前移一位 → 键变成 "0"（remap 规则②）
    expect(h.remapKeys(["0", "0-0", "0-1", "0-2", "1"], "0", h.newKeyOf("", 2), "", 2))
      .toEqual(["2", "2-0", "2-1", "2-2", "0"]);
  });

  test("applyMove：非法移动返回 false 且不动树", () => {
    const h = loadHook(render({}));
    const before = JSON.stringify(h.getTREE());
    expect(h.applyMove("0", "0-0", 0), "防环").toBe(false);
    expect(h.applyMove("9-9", "0", 0), "源不存在").toBe(false);
    expect(JSON.stringify(h.getTREE())).toBe(before);
  });
});

/** 带真实原生 DnD 事件链的 loader：构造 lbl 桩 + dataTransfer 桩，能真派发
 *  dragstart → dragover → drop。dragover 期间 dataTransfer 处于 protected mode
 *  （getData 返回空串），这正是 2026-10-17 修复的真根因。 */
function loadHookDnd(html: string): { tdg: TdgHook; dispatch: (fromKey: string, toKey: string, clientY: number) => { dragoverPrevented: boolean } } {
  const a = html.indexOf("<script>");
  const b = html.lastIndexOf("</script>");
  const js = html.slice(a + "<script>".length, b);
  const hooked = js.replace(
    "/*__TDG_TEST_HOOK__*/",
    "\n  globalThis.__tdg = {"
    + " moveNode: moveNode, nodeAt: nodeAt, insertAtFor: insertAtFor, newKeyOf: newKeyOf,"
    + " remapKeys: remapKeys, applyMove: applyMove,"
    + " getTREE: function(){ return TREE; }, setTREE: function(t){ TREE = t; },"
    + " getEXPAND: function(){ return EXPAND; }, setEXPAND: function(a){ EXPAND = a; } };",
  );
  const makeLbl = (key: string) => {
    const listeners: Record<string, Function[]> = {};
    return {
      key, listeners,
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      getAttribute: (k: string) => (k === "data-key" ? key : null),
      setAttribute() {}, removeAttribute() {},
      closest: () => null, parentNode: null,
      getBoundingClientRect: () => ({ top: 0, left: 0, width: 100, height: 20, bottom: 20, right: 100 }),
      addEventListener: (t: string, fn: Function) => { (listeners[t] = listeners[t] || []).push(fn); },
    };
  };
  const lbls = [makeLbl("0"), makeLbl("1")];
  const box = { innerHTML: "" };
  const root: any = {
    __kb: false,
    querySelector: (sel: string) => (sel.indexOf("-box") >= 0 ? box : null),
    querySelectorAll: (sel: string) => (sel.indexOf("-lbl") >= 0 ? lbls : []),
    addEventListener: () => {},
    setAttribute: () => {},
    getAttribute: () => null,
  };
  const doc: any = { getElementById: (id: string) => (id.indexOf("tree-dg-") === 0 ? root : null) };
  new Function("document", "window", "localStorage", hooked)(doc, {}, { getItem: () => "" });
  const dispatch = (fromKey: string, toKey: string, clientY: number) => {
    const store: any = {};
    let allowRead = true;
    const dt: any = {
      setData: (k: string, v: string) => { store[k] = v; },
      getData: (k: string) => (allowRead ? (store[k] || "") : ""),
      set effectAllowed(_v: string) {}, get effectAllowed() { return ""; },
      set dropEffect(_v: string) {}, get dropEffect() { return ""; },
      _setProtected: (p: boolean) => { allowRead = !p; },
    };
    const from = lbls.find((l) => l.key === fromKey)!;
    const to = lbls.find((l) => l.key === toKey)!;
    from.listeners["dragstart"]?.forEach((fn) => fn({ dataTransfer: dt, preventDefault() {} }));
    dt._setProtected(true); // dragover 进入 protected mode：getData 返空串
    let prevented = false;
    to.listeners["dragover"]?.forEach((fn) => fn({ dataTransfer: dt, clientY, preventDefault: () => { prevented = true; } }));
    dt._setProtected(false);
    to.listeners["drop"]?.forEach((fn) => fn({ dataTransfer: dt, clientY, preventDefault() {}, stopPropagation() {} }));
    return { dragoverPrevented: prevented };
  };
  return { tdg: (globalThis as any).__tdg as TdgHook, dispatch };
}

describe("tree-draggable 发布端 原生拖拽事件链（protected mode 复现 + 回归锁）", () => {
  test("dragover 必须 preventDefault 否则浏览器拒 drop；drop 真改树（2026-10-17 修复：旧代码 dragover 读 getData 返空被拦截）", () => {
    // 复现路径：dragstart 设 key → dragover(getData 受保护返"")判据失败 → 旧代码直接 return 不 preventDefault
    // → 真实浏览器判定不可放置 → drop 永不触发 → 拖拽整条死链（用户实测"点击节点拖拽无任何效果"）。
    // 修复后 dragover 读闭包变量 DRAG_FROM（由 dragstart 写入），不再依赖 getData，必须 preventDefault。
    const { tdg, dispatch } = loadHookDnd(render({}));
    const r = dispatch("0", "1", 10); // clientY=10/height=20 → ratio 0.5 → inside 放置
    expect(r.dragoverPrevented, "dragover 必须调 preventDefault 让浏览器允许 drop（修复前为 false）").toBe(true);
    expect(tdg.getTREE().map((n: any) => n.label), "src 拖进 public 后根层只剩 public/docs").toEqual(["public", "docs"]);
    expect(tdg.getTREE()[0].children[0].label, "src 成为 public 的首个子节点").toBe("src");
  });
});

/**
 * API 模式原生拖拽事件链 loader（P0 验证：接口模式拖拽链路打通）。
 *
 * 接口模式产物结构：`styleTag + bodyHTML + interactScript + loader`（两段独立 <script>）。
 *  - interactScript 定义 `root.__boot`（读 root.__tree 重绘 + bind 拖拽内核），首次立即 boot
 *    一次（__tree 空 → 跳过渲染），并暴露测试钩子；
 *  - loader 的 `doFetch()` 拉到数据 → renderBody 把归一树挂 `el.__tree` → 触发 `rb.__boot()`。
 * 本 loader 用 stub fetch 让真实 loader 跑完整路径，从而验证「接口数据到达后拖拽内核可用」。
 */
async function loadHookDndApi(
  html: string,
  treeJson: any,
  opts?: { failSave?: boolean; deferSave?: boolean; globalAuth?: boolean; authToken?: string },
): Promise<{
  tdg: TdgHook;
  root: any;
  calls: Array<{ url: string; method: string; body?: string; headers?: Record<string, string> }>;
  dispatch: (fromKey: string, toKey: string, clientY: number) => { dragoverPrevented: boolean };
  releaseSave: () => void;
  pendingSaveCount: () => number;
  flushSaves: () => Promise<void>;
}> {
  const failSave = !!(opts && opts.failSave);
  const deferSave = !!(opts && opts.deferSave);
  const authToken = (opts && opts.authToken) || "";
  const calls: Array<{ url: string; method: string; body?: string; headers?: Record<string, string> }> = [];
  const pendingSaves: Array<(v: any) => void> = [];
  const makeSaveResponse = () =>
    failSave ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({}) };
  const marker = "/*__TDG_TEST_HOOK__*/";
  // 交互脚本：含钩子标记的 <script> 段（取该标记之前最近的 <script> 起点）
  const hookPos = html.indexOf(marker);
  expect(hookPos, "产物交互脚本应含测试钩子标记").toBeGreaterThan(-1);
  const iStart = html.lastIndexOf("<script>", hookPos);
  const iEnd = html.indexOf("</script>", hookPos) + "</script>".length;
  const iJs = html.slice(iStart + "<script>".length, iEnd - "</script>".length);
  const hooked = iJs.replace(
    marker,
    "\n  globalThis.__tdg = {"
    + " moveNode: moveNode, nodeAt: nodeAt, insertAtFor: insertAtFor, newKeyOf: newKeyOf,"
    + " remapKeys: remapKeys, applyMove: applyMove,"
    + " getTREE: function(){ return TREE; }, setTREE: function(t){ TREE = t; },"
    + " getEXPAND: function(){ return EXPAND; }, setEXPAND: function(a){ EXPAND = a; } };",
  );
  // loader：最后一个 <script> 段（含 doFetch + renderBody + 触发 boot）
  const lStart = html.lastIndexOf("<script>");
  const lEnd = html.lastIndexOf("</script>") + "</script>".length;
  const lJs = html.slice(lStart + "<script>".length, lEnd - "</script>".length);

  const makeLbl = (key: string) => {
    const listeners: Record<string, Function[]> = {};
    return {
      key, listeners,
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      getAttribute: (k: string) => (k === "data-key" ? key : null),
      setAttribute() {}, removeAttribute() {},
      closest: () => null,
      parentNode: { appendChild() {} },
      getBoundingClientRect: () => ({ top: 0, left: 0, width: 100, height: 20, bottom: 20, right: 100 }),
      addEventListener: (t: string, fn: Function) => { (listeners[t] = listeners[t] || []).push(fn); },
    };
  };
  const lbls = [makeLbl("0"), makeLbl("1")];
  const box = { innerHTML: "" };
  const root: any = {
    __kb: false,
    querySelector: (sel: string) => (sel.indexOf("-box") >= 0 ? box : null),
    querySelectorAll: (sel: string) => (sel.indexOf("-lbl") >= 0 ? lbls : []),
    addEventListener: () => {},
    setAttribute: () => {},
    getAttribute: () => null,
  };
  const doc: any = { getElementById: (id: string) => (id.indexOf("tree-dg-") === 0 ? root : null) };
  const win: any = { addEventListener() {}, __WC_AUTH_ENABLED: !!(opts && opts.globalAuth) }; // 不挂 __WC_SITE_MODE → doFetch 正常走
  const ls = { getItem: (k: string) => (k === "auth_token" ? authToken : "") };
  // 统一 fetch 桩：GET（取数）返回 treeJson；非 GET（保存）按 failSave 模拟成功/失败，
  // 并把每次调用（含请求头）记进 calls 供断言（保存是否真发出、payload 对不对、认证头有没有）。
  // deferSave：保存请求挂起（Promise 不 resolve），供测「串行队列 + 前序失败级联作废」——
  //   悬挂期间 save2 还排在 save1 之后（链在 await fetch 处），故 calls 仅 1 条 POST；
  //   releaseSave 逐个 resolve，flushSaves 循环排空整条链。
  const fetchStub = async (url: string, o: any) => {
    const headers = (o && o.headers) || {};
    calls.push({ url, method: (o && o.method) || "GET", body: o && o.body, headers });
    if (o && o.method && o.method !== "GET") {
      if (deferSave) return new Promise((resolve) => { pendingSaves.push(resolve); });
      return makeSaveResponse();
    }
    return { ok: true, json: async () => treeJson };
  };

  (globalThis as any).__tdg = undefined;
  // 先 eval 交互脚本：定义 root.__boot + 暴露 __tdg（首次 boot 因 __tree 空提前 return）；
  // fetch 同样注入 —— 增量写回（doSaveMove）走的是全局 fetch
  new Function("document", "window", "localStorage", "fetch", hooked)(doc, win, ls, fetchStub);
  // 再 eval loader：doFetch → fetchStub 解析 → renderBody 挂 root.__tree → 触发 __boot → paint/bind
  new Function("document", "window", "localStorage", "fetch", lJs)(doc, win, ls, fetchStub);
  await new Promise((r) => setTimeout(r, 0)); // 等 fetch 微任务链 flush，boot 完成

  const dispatch = (fromKey: string, toKey: string, clientY: number) => {
    const store: any = {};
    let allowRead = true;
    const dt: any = {
      setData: (k: string, v: string) => { store[k] = v; },
      getData: (k: string) => (allowRead ? (store[k] || "") : ""),
      set effectAllowed(_v: string) {}, get effectAllowed() { return ""; },
      set dropEffect(_v: string) {}, get dropEffect() { return ""; },
      _setProtected: (p: boolean) => { allowRead = !p; },
    };
    const from = lbls.find((l) => l.key === fromKey)!;
    const to = lbls.find((l) => l.key === toKey)!;
    from.listeners["dragstart"]?.forEach((fn) => fn({ dataTransfer: dt, preventDefault() {} }));
    dt._setProtected(true); // dragover 进入 protected mode：getData 返空串（2026-10-17 修复点）
    let prevented = false;
    to.listeners["dragover"]?.forEach((fn) => fn({ dataTransfer: dt, clientY, preventDefault: () => { prevented = true; } }));
    dt._setProtected(false);
    to.listeners["drop"]?.forEach((fn) => fn({ dataTransfer: dt, clientY, preventDefault() {}, stopPropagation() {} }));
    return { dragoverPrevented: prevented };
  };
  const releaseSave = () => {
    const pending = pendingSaves.splice(0);
    pending.forEach((resolve) => resolve(makeSaveResponse()));
  };
  const pendingSaveCount = () => pendingSaves.length;
  const flushSaves = async () => {
    let guard = 0;
    while (pendingSaves.length && guard++ < 100) {
      releaseSave();
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  return { tdg: (globalThis as any).__tdg as TdgHook, root, calls, dispatch, releaseSave, pendingSaveCount, flushSaves };
}

describe("tree-draggable 发布端 API 模式拖拽可用（P0：boot 后 drag 真改 TREE）", () => {
  test("接口数据到达后 boot 打通拖拽内核：拖 alpha 进 beta → TREE 变更", async () => {
    const treeJson = [
      { label: "alpha" },
      { label: "beta" },
    ];
    const { tdg, dispatch } = await loadHookDndApi(
      render({ dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "" }),
      treeJson,
    );
    // boot 后 TREE 应为 fetch 到的归一树（2 个根节点）
    expect(tdg.getTREE().map((n: any) => n.label), "boot 后 TREE 应为接口归一树").toEqual(["alpha", "beta"]);
    // 拖 alpha(0) 进 beta(1)：clientY=10/height=20 → ratio .5 → inside 放置
    const r = dispatch("0", "1", 10);
    expect(r.dragoverPrevented, "API 模式 dragover 同样必须 preventDefault（protected mode 修复点）").toBe(true);
    expect(tdg.getTREE().map((n: any) => n.label), "alpha 移入 beta 后根层只剩 beta").toEqual(["beta"]);
    expect(tdg.getTREE()[0].children[0].label, "alpha 成为 beta 首个子节点").toBe("alpha");
  });
});

describe("tree-draggable 发布端 增量写回（P1：乐观更新 + 异步 POST 稳定 id + 失败回滚）", () => {
  test("配置保存地址：拖完异步 POST {action,nodeId,parentId,index}，发稳定 id（value）不发层级 key", async () => {
    const { tdg, root, calls, dispatch } = await loadHookDndApi(
      render({
        dataMode: "api",
        apiUrl: "https://example.com/tree",
        apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move",
        apiSaveMethod: "POST",
      }),
      [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
    );
    dispatch("0", "1", 10); // alpha 拖进 beta（inside）
    // 乐观更新已落地（保存异步进行中界面已是新结构）
    expect(tdg.getTREE().map((n: any) => n.label), "乐观更新：根层只剩 beta").toEqual(["beta"]);
    // 保存进行中 dirty 标记置位（轮询不得覆盖，P3 保护）
    expect(root.__tdgDirty, "保存进行中 __tdgDirty 必须为 true").toBe(true);
    await new Promise((r) => setTimeout(r, 0)); // 等保存 POST 微任务 flush
    const save = calls.find((c) => c.method === "POST");
    expect(save, "应恰好发出一次保存 POST").toBeTruthy();
    expect(save!.url).toBe("https://example.com/tree/move");
    const payload = JSON.parse(save!.body!);
    expect(payload, "增量写回约定四字段").toEqual({ action: "move", nodeId: "a1", parentId: "b1", index: 0 });
    // 关键：nodeId/parentId 是稳定 id（value），绝不是层级 key "0"/"1"
    expect(payload.nodeId).not.toBe("0");
    expect(payload.parentId).not.toBe("1");
    // 保存成功后 dirty 清除（下一轮轮询照常渲染）
    expect(root.__tdgDirty, "保存成功后 __tdgDirty 必须清除").toBe(false);
  });

  test("保存失败：乐观更新撤回（TREE 回滚到拖前）+ dirty 清除", async () => {
    const { tdg, root, calls, dispatch } = await loadHookDndApi(
      render({
        dataMode: "api",
        apiUrl: "https://example.com/tree",
        apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move",
      }),
      [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
      { failSave: true },
    );
    dispatch("0", "1", 10);
    expect(tdg.getTREE().map((n: any) => n.label), "失败前乐观更新已生效").toEqual(["beta"]);
    await new Promise((r) => setTimeout(r, 0)); // 等保存失败 → 回滚
    expect(calls.find((c) => c.method === "POST"), "失败场景也应发出保存请求").toBeTruthy();
    expect(tdg.getTREE().map((n: any) => n.label), "回滚后恢复拖前结构").toEqual(["alpha", "beta"]);
    expect(root.__tdgDirty, "回滚后 dirty 必须清除").toBe(false);
  });

  test("未配置保存地址：纯本地不报错、零网络请求（降级铁律）", async () => {
    const { tdg, calls, dispatch } = await loadHookDndApi(
      render({ dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "" }),
      [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
    );
    dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    expect(tdg.getTREE().map((n: any) => n.label), "本地移动照常生效").toEqual(["beta"]);
    expect(calls.some((c) => c.method === "POST"), "未配置保存地址 → 不得发任何写回请求").toBe(false);
  });

  test("键盘移动（applyMove 统一入口）同样触发增量写回", async () => {
    const { calls } = await loadHookDndApi(
      render({
        dataMode: "api",
        apiUrl: "https://example.com/tree",
        apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move",
      }),
      [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
    );
    // applyMove 直接驱动（键盘 Ctrl+方向键 走同一入口）
    // src=alpha(0) 根层重排到末尾：toParentKey="" toIndex=99
    (globalThis as any).__tdg.applyMove("0", "", 99);
    await new Promise((r) => setTimeout(r, 0));
    const save = calls.find((c) => c.method === "POST");
    expect(save, "键盘移动也应写回").toBeTruthy();
    const payload = JSON.parse(save!.body!);
    expect(payload.nodeId).toBe("a1");
    expect(payload.parentId, "根层移动 parentId 为空串约定").toBe("");
  });
});

describe("tree-draggable 增量写回 串行化（P3：P1-a 串行队列回归锁）", () => {
  // 两次快速拖拽（间隔 < 单次 fetch RTT）曾因「布尔 dirty + 各自快照」互相残杀：
  // 前序完成即清 dirty 露出空窗 → 后序被轮询整树覆盖；前序失败把后序一并回滚。
  // 串行队列须保证：两次都发出、payload 各自正确、全程 dirty 保护、顺序不串。
  test("两次快速拖拽 → 恰好 2 次 POST，payload 各自正确，dirty 全程置位", async () => {
    const { tdg, root, calls, flushSaves } = await loadHookDndApi(
      render({
        dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move",
      }),
      [{ label: "a", value: "a1" }, { label: "b", value: "b1" }, { label: "c", value: "c1" }],
      { deferSave: true },
    );
    // ① c 提到最前（根层），② b 提到最前（根层）——两次都走 applyMove 统一入口
    expect(tdg.applyMove("2", "", 0), "第一次移动生效").toBe(true);
    expect(tdg.applyMove("2", "", 0), "第二次移动生效").toBe(true);
    // 让 save1 的 fetch 微任务进入排队（deferSave 使其 pending），save2 仍在链后未发
    await new Promise((r) => setTimeout(r, 0));
    // 悬挂期间：save2 排在 save1 之后（链 await fetch 处），故仅 1 条 POST 已发出
    expect(root.__tdgDirty, "保存进行中 dirty 必须置位（轮询不得覆盖）").toBe(true);
    const duringDefer = calls.filter((c) => c.method !== "GET");
    expect(duringDefer.length, "悬挂期间仅首条保存已发出，第二条仍在队列").toBe(1);
    // 乐观树已反映两次移动
    expect(tdg.getTREE().map((n: any) => n.label)).toEqual(["b", "c", "a"]);
    // 排空整条链
    await flushSaves();
    const posts = calls.filter((c) => c.method !== "GET");
    expect(posts.length, "两次拖拽应恰好发出 2 次保存").toBe(2);
    // payload 各自正确、未串（c 先提、b 后提，均落根层 index 0）
    expect(JSON.parse(posts[0].body!)).toEqual({ action: "move", nodeId: "c1", parentId: "", index: 0 });
    expect(JSON.parse(posts[1].body!)).toEqual({ action: "move", nodeId: "b1", parentId: "", index: 0 });
    expect(root.__tdgDirty, "全部保存完成 dirty 必须清除").toBe(false);
  });

  test("前序保存失败 → 作废其后未发项 + 回滚到前序快照（不误伤无辜拖拽）", async () => {
    const { tdg, root, calls, flushSaves } = await loadHookDndApi(
      render({
        dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move",
      }),
      [{ label: "a", value: "a1" }, { label: "b", value: "b1" }, { label: "c", value: "c1" }],
      { deferSave: true, failSave: true },
    );
    tdg.applyMove("2", "", 0); // c 提最前（快照=原始 [a,b,c]）
    tdg.applyMove("2", "", 0); // b 提最前（基于第一次后的树）
    await new Promise((r) => setTimeout(r, 0)); // 让首条 fetch 进入 pending
    expect(root.__tdgDirty).toBe(true);
    expect(calls.filter((c) => c.method !== "GET").length, "失败前仅首条已发出").toBe(1);
    await flushSaves(); // 首条 500 → catch 作废 save2 + 回滚到 save1 快照
    expect(calls.filter((c) => c.method !== "GET").length, "后续未发项被作废 → 仅 1 条 POST").toBe(1);
    // 回滚到第一次移动的快照（原始 [a,b,c]），而非把第二次也一起撤或把第一次成功的部分保留错乱
    expect(tdg.getTREE().map((n: any) => n.label), "回滚到首条保存的拖前快照").toEqual(["a", "b", "c"]);
    expect(root.__tdgDirty, "回滚后 dirty 清除").toBe(false);
  });
});

describe("tree-draggable 保存认证三态（P3：saveAuth 与取数三态同口径）", () => {
  test("全局鉴权开 + 组件跟随(null) → 带 Authorization 头（Bearer token）", async () => {
    const { dispatch, calls } = await loadHookDndApi(
      base({}), [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
      { globalAuth: true, authToken: "tok123" },
    );
    dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    const post = calls.find((c) => c.method !== "GET")!;
    expect(post.headers && post.headers["Authorization"], "跟随全局开 → 注入 Bearer token").toBe("Bearer tok123");
  });

  test("组件显式 false 覆盖全局开 → 不带 Authorization 头", async () => {
    const { dispatch, calls } = await loadHookDndApi(
      base({ authEnabled: false }), [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
      { globalAuth: true, authToken: "tok123" },
    );
    dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    const post = calls.find((c) => c.method !== "GET")!;
    expect(post.headers && post.headers["Authorization"], "组件显式 false 必须压过全局开").toBeUndefined();
  });

  test("全局鉴权关 → 不带 Authorization 头", async () => {
    const { dispatch, calls } = await loadHookDndApi(
      base({}), [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
      { globalAuth: false, authToken: "tok123" },
    );
    dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    const post = calls.find((c) => c.method !== "GET")!;
    expect(post.headers && post.headers["Authorization"], "全局关 → 不带头").toBeUndefined();
  });
});

describe("tree-draggable 写回认证独立三态（P2-4：与取数认证解耦）", () => {
  // 新增独立键 apiSaveAuth：默认 null = 跟随站点全局（与取数认证互不影响）；
  // 显式 true/false 独立控制写回请求 Token 注入，解决「公开读+认证写」无法分设的耦合。
  test("写回认证显式 true 覆盖全局关 → 仍带 Authorization 头", async () => {
    const { dispatch, calls } = await loadHookDndApi(
      base({ apiSaveAuth: true }), [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
      { globalAuth: false, authToken: "tok123" },
    );
    dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    const post = calls.find((c) => c.method !== "GET")!;
    expect(post.headers && post.headers["Authorization"], "写回强制注入压过全局关").toBe("Bearer tok123");
  });

  test("写回认证显式 false 覆盖全局开 → 不带 Authorization 头", async () => {
    const { dispatch, calls } = await loadHookDndApi(
      base({ apiSaveAuth: false }), [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
      { globalAuth: true, authToken: "tok123" },
    );
    dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    const post = calls.find((c) => c.method !== "GET")!;
    expect(post.headers && post.headers["Authorization"], "写回显式不注入压过全局开").toBeUndefined();
  });

  test("写回认证默认 null（跟随站点全局）：全局开→带头、全局关→不带头", async () => {
    const on = await loadHookDndApi(
      base({ apiSaveAuth: null }), [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
      { globalAuth: true, authToken: "tok123" },
    );
    on.dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    expect(on.calls.find((c) => c.method !== "GET")!.headers?.["Authorization"], "null+全局开 → 带头").toBe("Bearer tok123");

    const off = await loadHookDndApi(
      base({ apiSaveAuth: null }), [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
      { globalAuth: false, authToken: "tok123" },
    );
    off.dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    expect(off.calls.find((c) => c.method !== "GET")!.headers?.["Authorization"], "null+全局关 → 不带头").toBeUndefined();
  });
});

describe("tree-draggable 请求体模板（P3：自定义模板同构替换 + 非法回落默认体）", () => {
  test("自定义模板占位符同构替换（与 buildSavePayload 一致）", async () => {
    const { dispatch, calls } = await loadHookDndApi(
      render({
        dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move",
        apiSaveBody: '{"event":"move","id":"{nodeId}","to":"{parentId}","pos":{index}}',
      }),
      [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
    );
    dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    const payload = JSON.parse(calls.find((c) => c.method !== "GET")!.body!);
    expect(payload).toEqual({ event: "move", id: "a1", to: "b1", pos: 0 });
  });

  test("非法模板 → 静默回落默认增量体（不抛错、不破坏写回）", async () => {
    const { dispatch, calls } = await loadHookDndApi(
      render({
        dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move",
        apiSaveBody: '{"action":"move","nodeId":"{nodeId}" BROKEN', // 故意非法 JSON
      }),
      [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
    );
    dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    // 回落默认体：四字段俱全，节点稳定 id
    const payload = JSON.parse(calls.find((c) => c.method !== "GET")!.body!);
    expect(payload).toEqual({ action: "move", nodeId: "a1", parentId: "b1", index: 0 });
  });
});

describe("tree-draggable 保存方法 + 同层前移 payload index（P3：方法透传 + 索引修正）", () => {
  test("PUT / PATCH 方法透传（默认 POST）", async () => {
    const put = await loadHookDndApi(
      render({
        dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move", apiSaveMethod: "PUT",
      }),
      [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
    );
    put.dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    expect(put.calls.find((c) => c.method !== "GET")!.method, "PUT 透传").toBe("PUT");

    const patch = await loadHookDndApi(
      render({
        dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move", apiSaveMethod: "PATCH",
      }),
      [{ label: "alpha", value: "a1" }, { label: "beta", value: "b1" }],
    );
    patch.dispatch("0", "1", 10);
    await new Promise((r) => setTimeout(r, 0));
    expect(patch.calls.find((c) => c.method !== "GET")!.method, "PATCH 透传").toBe("PATCH");
  });

  test("同层前移 payload.index 为修正后插入位（非原始目标位）", async () => {
    const { tdg, calls } = await loadHookDndApi(
      render({
        dataMode: "api", apiUrl: "https://example.com/tree", apiDataPath: "",
        apiSaveUrl: "https://example.com/tree/move",
      }),
      [{ label: "a", value: "a1" }, { label: "b", value: "b1" }, { label: "c", value: "c1" }],
    );
    // c(键2) 提到根层最前：同层前移修正（摘除后长度-1 钳制），index 应为 0
    expect(tdg.applyMove("2", "", 0), "同层前移生效").toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    const payload = JSON.parse(calls.find((c) => c.method !== "GET")!.body!);
    expect(payload).toEqual({ action: "move", nodeId: "c1", parentId: "", index: 0 });
  });
});
