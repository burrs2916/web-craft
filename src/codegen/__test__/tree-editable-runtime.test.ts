import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

// ── 极简 DOM 桩：满足可编辑树发布端 paint() + bind() + 加/删/改名/键盘 的最小 API ──
// 关键：容器是 id="${uid}-body"，paint() 必须按 id 查（2026-10-15 修复前用类选择器查 → box=null）。
// 2026-10-15 扩展：嵌套解析 + 递归 querySelector(All) + textContent + value/focus，
//   以支撑「新增后自动进入编辑态」与「键盘 Delete」的执行型断言。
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
  uid: string;
  attrs: Record<string, string> = {};
  classList: FakeClassList;
  listeners: Record<string, Array<(e: any) => void>> = {};
  _html = "";
  text = "";
  value = "";
  children: FakeEl[] = [];
  constructor(tag: string, uid: string) {
    this.tag = tag;
    this.uid = uid;
    this.classList = new FakeClassList();
  }
  set innerHTML(v: string) { this._html = v; this.children = parseHtml(v, this.uid); }
  get innerHTML() { return this._html; }
  get textContent() { return this.text; }
  set textContent(v: string) { this.text = v; }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v;
    if (k === "class") this.classList = new FakeClassList(v);
  }
  getAttribute(k: string) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(t: string, fn: (e: any) => void) { (this.listeners[t] ||= []).push(fn); }
  dispatchEvent(ev: any) { (this.listeners[ev.type] || []).forEach((fn) => fn(ev)); }
  focus() { /* no-op */ }
  click() {
    (this.listeners["click"] || []).forEach((fn) =>
      fn({ stopPropagation() {}, target: { classList: { contains: () => false } } }),
    );
  }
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
  querySelector(sel: string): FakeEl | null {
    return this.querySelectorAll(sel)[0] || null;
  }
}

// 嵌套解析（保留父子）+ 文本节点捕获（供 textContent）
function parseHtml(html: string, uid: string): FakeEl[] {
  const root = new FakeEl("#frag", uid);
  const stack: FakeEl[] = [root];
  const re = /<(\/?)(\w+)([^>]*?)\/?>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[4] != null) {
      const t = m[4].replace(/\s+/g, " ").trim();
      if (t) stack[stack.length - 1].text += t;
      continue;
    }
    const closing = m[1] === "/";
    const tag = m[2];
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    const el = new FakeEl(tag, uid);
    const attrRe = /([\w-]+)\s*=\s*"([^"]*)"/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(m[3]))) el.setAttribute(a[1], a[2]);
    const selfClose = m[0].endsWith("/>") || tag === "input" || tag === "br" || tag === "img" || tag === "path" || tag === "circle";
    stack[stack.length - 1].children.push(el);
    if (!selfClose) stack.push(el);
  }
  return root.children;
}

function makeHost(uid: string): { host: FakeEl; body: FakeEl } {
  const body = new FakeEl("div", uid);
  body.setAttribute("id", uid + "-body");
  const host = new FakeEl("div", uid);
  host.setAttribute("id", uid);
  host.children = [body];
  return { host, body };
}

const render = (config: Record<string, unknown>): string => {
  const sink: any = { pageScripts: [], pageStyles: [] };
  const comp: any = {
    id: "c1", type: "tree-editable", name: "e",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([{ label: "src", children: [{ label: "a.ts" }] }]),
      ...config,
    },
  };
  return getCodegen("tree-editable")!(comp, sink as never);
};

/** 跑静态模式发布脚本（IIFE：getElementById → TREE → paint() → bind()） */
const runStatic = (html: string) => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const script = scripts.find((s) => s.includes("document.getElementById"))!;
  const uid = script.match(/getElementById\("([^"]+)"\)/)![1];
  const { host } = makeHost(uid);
  const sandbox: any = {
    document: { getElementById: () => host },
    window: {},
    Event: class { constructor(_t: string) {} },
  };
  const fn = new Function("document", "window", "Event", script);
  fn(sandbox.document, sandbox.window, sandbox.Event);
  // 读「活的」body：API 模式 el.innerHTML 会重建 body 元素，必须用 querySelector 现查
  return { host, uid, get body() { return host.querySelector("#" + uid + "-body")!; } };
};

/** 跑接口模式 renderBody（dataLoader 把 renderBody 包进 function render(data,json)）；
 *  fetchImpl 供懒加载测试注入 mock fetch（非懒加载不该被调，默认 reject 兜底） */
const runApi = (html: string, data: unknown, fetchImpl: (...a: any[]) => Promise<any> = () => Promise.reject(new Error("unexpected fetch"))) => {
  const m = html.match(/function render\(data, json\) \{([\s\S]*?)\n  \}\n\n  function doFetch/);
  if (!m) throw new Error("未找到接口模式 renderBody（dataLoader 包装变更？）");
  const renderBody = m[1];
  const uid = html.match(/getElementById\("([^"]+)"\)/)![1];
  const { host } = makeHost(uid);
  const docStub = { getElementById: () => host };
  const evStub = class { constructor(_t: string) {} };
  // 暴露 poll(newData)：用完整 7 参数重跑 renderBody，模拟接口轮询（dataLoader setInterval→doFetch→render）。
  // 仅传 2 参会令 el 形参为 undefined → 第二次调用即崩；故在此闭包补全参数，测试只调 poll(newData)。
  const renderFn = new Function("data", "json", "el", "document", "window", "Event", "fetch", renderBody);
  renderFn(data, data, host, docStub, {}, evStub, fetchImpl);
  return {
    host,
    uid,
    poll: (newData: unknown) => renderFn(newData, newData, host, docStub, {}, evStub, fetchImpl),
    get body() { return host.querySelector("#" + uid + "-body")!; },
  };
};

const keyCount = (html: string) => (html.match(/data-key="/g) || []).length;

describe("可编辑树 发布端 加/删/改名/键盘 运行时实证（2026-10-15 修 paint() 容器查法 + 补键盘删除/新增即编辑）", () => {
  // ① 修复前：box=null → paint() 在 bind() 前崩溃 → 发布态整棵树不渲染、不接线
  test("① 发布态 paint() 真正渲染（box 非空、含节点）", () => {
    const { body } = runStatic(render({}));
    expect(body.innerHTML.length, "paint() 应渲染出节点 HTML（修复前为 0：box=null 提前 return）").toBeGreaterThan(0);
    expect(body.innerHTML, "应含根节点 src").toContain("src");
    expect(body.innerHTML, "应含子节点 a.ts").toContain("a.ts");
  });

  // ② 点击行尾删除按钮 → doDel 改内存树并 paint 重绘 → 节点消失
  test("② 发布态 点击删除按钮 → 节点被移除并重绘", () => {
    const { host, body, uid } = runStatic(render({}));
    const delBtns = host.querySelectorAll("." + uid + "-btn").filter((b) => b.getAttribute("data-del") != null);
    const aTsDel = delBtns.find((b) => b.getAttribute("data-del") === "0-0");
    expect(aTsDel, "a.ts 应存在删除按钮（key=0-0）").toBeTruthy();
    aTsDel!.click();
    expect(body.innerHTML, "删除后 a.ts 应消失").not.toContain("a.ts");
    expect(body.innerHTML, "删除后 src 仍在").toContain("src");
  });

  // ③ 点击节点「+」→ doAdd 追加子节点（默认名 新节点），标签数 +1
  test("③ 发布态 点击节点「+」→ 追加子节点（默认名 新节点）", () => {
    const { host, body, uid } = runStatic(render({}));
    const addBtns = host.querySelectorAll("." + uid + "-btn").filter((b) => b.getAttribute("data-add") != null);
    const srcAdd = addBtns.find((b) => b.getAttribute("data-add") === "0");
    expect(srcAdd, "src 应存在添加子节点按钮（data-add=0）").toBeTruthy();
    const before = keyCount(body.innerHTML);
    srcAdd!.click();
    const after = keyCount(body.innerHTML);
    expect(after, "添加子节点后标签数应 +1").toBe(before + 1);
    expect(body.innerHTML, "新子节点默认名应为 新节点").toContain("新节点");
  });

  // ④ 点击根级「+ 新节点」→ doAdd("") 追加根节点，标签数 +1
  test("④ 发布态 点击根级「+ 新节点」→ 追加根节点", () => {
    const { host, body, uid } = runStatic(render({}));
    const rootAdd = host.querySelectorAll("." + uid + "-add").find((b) => b.getAttribute("data-add") === "");
    expect(rootAdd, "应存在根级新增块").toBeTruthy();
    const before = keyCount(body.innerHTML);
    rootAdd!.click();
    const after = keyCount(body.innerHTML);
    expect(after, "根级新增后标签数应 +1").toBe(before + 1);
    expect(body.innerHTML, "根级新增默认名应为 新节点").toContain("新节点");
  });

  // ⑤ 接口模式：renderBody 注入同一份 treeEditableRuntime（含 paint），同样按 id 查 body → 可增删
  test("⑤ 接口模式 同样接入编辑内核并可增删（共用 paint()）", () => {
    const data = [{ label: "src", children: [{ label: "a.ts" }] }];
    const { host, body, uid } = runApi(render({ apiUrl: "/api/t", dataMode: "api" }), data);
    expect(body.innerHTML.length, "接口模式 paint() 应渲染出节点").toBeGreaterThan(0);
    expect(body.innerHTML, "接口模式应含 src").toContain("src");
    const delBtns = host.querySelectorAll("." + uid + "-btn").filter((b) => b.getAttribute("data-del") != null);
    const aTsDel = delBtns.find((b) => b.getAttribute("data-del") === "0-0");
    expect(aTsDel, "接口模式 a.ts 应存在删除按钮").toBeTruthy();
    aTsDel!.click();
    expect(body.innerHTML, "接口模式删除后 a.ts 应消失").not.toContain("a.ts");
    const rootAdd = host.querySelectorAll("." + uid + "-add").find((b) => b.getAttribute("data-add") === "");
    rootAdd!.click();
    expect(body.innerHTML, "接口模式根级新增应含 新节点").toContain("新节点");
  });

  // ⑥ 键盘 Delete/Backspace 删除聚焦节点（对齐鼠标「−」；2026-10-15 补的两端都缺的操作）
  test("⑥ 发布态 键盘 Delete 删除聚焦节点", () => {
    const { host, body, uid } = runStatic(render({}));
    // 聚焦 a.ts（key=0-0），模拟键盘导航定位
    host.setAttribute("aria-activedescendant", uid + "-node-0-0");
    host.dispatchEvent({ type: "keydown", key: "Delete", preventDefault() {} });
    expect(body.innerHTML, "Delete 后 a.ts 应消失").not.toContain("a.ts");
    expect(body.innerHTML, "Delete 后 src 仍在").toContain("src");
    // Backspace 同效：聚焦根节点 src（key=0）删除
    host.setAttribute("aria-activedescendant", uid + "-node-0");
    host.dispatchEvent({ type: "keydown", key: "Backspace", preventDefault() {} });
    expect(body.innerHTML, "Backspace 后 src 应消失").not.toContain("src");
  });

  // ⑦ 发布态 点击「+」后自动进入编辑态（对齐编辑器"新增即改名"；2026-10-15 补的发布端缺口）
  test("⑦ 发布态 点击节点「+」后自动进入编辑态（is-editing + 输入框预填默认名）", () => {
    const { host, uid } = runStatic(render({}));
    const addBtns = host.querySelectorAll("." + uid + "-btn").filter((b) => b.getAttribute("data-add") != null);
    const srcAdd = addBtns.find((b) => b.getAttribute("data-add") === "0");
    srcAdd!.click();
    // src 原 1 子(a.ts) → 新子 key = 0-1
    const newLbl = host.querySelector("." + uid + "-lbl[data-key=\"0-1\"]");
    expect(newLbl, "新节点 lbl 应存在（key=0-1）").toBeTruthy();
    expect(newLbl!.classList.contains("is-editing"), "新增后应直接进入编辑态（is-editing 类）").toBe(true);
    const input = newLbl!.querySelector("." + uid + "-edit");
    expect(input, "应有编辑输入框").toBeTruthy();
    expect(input!.value, "编辑框应预填默认名 新节点").toBe("新节点");
  });

  // ⑧ 接口模式懒加载（2026-10-15 补，对齐编辑端 lazyUrl）：展开「无子节点非叶子」分支 →
  //    loadInto fetch 子层 → mergeLazyKids 合入 TREE + paint 重绘。此前接口模式 lazy 被强制关闭。
  test("⑧ 接口模式 懒加载：展开无子节点分支 → fetch 子层并合并重绘", async () => {
    const kidsJson = [{ label: "child1" }, { label: "child2" }];
    const fetchImpl = () => Promise.resolve({ ok: true, json: () => Promise.resolve(kidsJson) });
    const { host, body, uid } = runApi(
      render({ apiUrl: "/api/t", dataMode: "api", lazyUrl: "/api/lazy?key={key}" }),
      [{ label: "root", isLeaf: false }],
      fetchImpl,
    );
    // 初始：root 是「无 children 非叶子」→ 可展开分支（canExpand = hasKids || LAZY_ON && !isLeaf），无子层
    expect(body.innerHTML, "应含根节点 root").toContain("root");
    expect(body.innerHTML, "初始不应有懒加载子层").not.toContain("child1");
    const rootLbl = host.querySelector("." + uid + "-lbl[data-key=\"0\"]");
    expect(rootLbl, "root 应渲染出行").toBeTruthy();
    expect(rootLbl!.getAttribute("data-branch"), "root 应为可展开分支（data-branch=1）").toBe("1");
    // 展开 root → click handler 走 loadInto → fetch → mergeLazyKids + paint
    rootLbl!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(body.innerHTML, "懒加载子层 child1 应合并进树并渲染").toContain("child1");
    expect(body.innerHTML, "懒加载子层 child2 应合并进树并渲染").toContain("child2");
  });

  // ⑨ ④ 接口轮询清本地编辑（用户拍板"编辑后跳过轮询重绘"）：用户在浏览器内新增后，
  //    服务端数据轮询到达 → renderBody 顶部 el.__localEdited 早退 → 保留本地编辑、不被覆盖
  test("⑨ ④ 接口轮询：本地编辑后跳过重绘，保留编辑结果（不被服务端数据覆盖）", () => {
    const data = [{ label: "src", children: [{ label: "a.ts" }] }];
    const { host, uid, poll, body } = runApi(
      render({ apiUrl: "/api/t", dataMode: "api", apiInterval: 5 }),
      data,
    );
    expect(body.innerHTML, "初始应含 src / a.ts").toContain("a.ts");
    // 用户编辑：点 src「+」加子节点（默认名 新节点）
    const srcAdd = host.querySelectorAll("." + uid + "-btn").find((b) => b.getAttribute("data-add") === "0");
    expect(srcAdd, "src 应有新增子节点按钮").toBeTruthy();
    srcAdd!.click();
    expect(body.innerHTML, "用户新增应生效（含 新节点）").toContain("新节点");
    // 模拟轮询：服务端返回全新数据（不含用户的 新节点）
    const serverNow = [{ label: "server-new" }];
    poll(serverNow);
    // 因 el.__localEdited，renderBody 早退，body 仍保留用户编辑，不应被 server-new 覆盖
    expect(body.innerHTML, "本地编辑(新节点)应保留，不被轮询覆盖").toContain("新节点");
    expect(body.innerHTML, "不应被服务端新数据(server-new)覆盖").not.toContain("server-new");
    expect(body.innerHTML, "原 a.ts 也应保留").toContain("a.ts");
  });

  // ⑩ showLine 连接线（竖轨锚 .node.ln 覆盖整棵子树 + 横 tick 锚 .lbl.is-child）：行挂 is-child/is-last（::after 横 tick），
  //    末行 .is-last 竖轨收自身行心，可展开行烘 .stub（父行心→父行底下行短轨，仅 .is-open 显示）。静态 + 接口两端同口径。
  test("⑩ showLine 连接线：竖轨 .node.ln + 横 tick .lbl.is-child + stub 下行短轨，旧 lbl 竖轨与 line div 已移除（静态 + 接口两端）", () => {
    const tree = [{ label: "src", children: [{ label: "a" }, { label: "b", children: [{ label: "b1" }] }] }];
    const raw = render({ showLine: true, rowHeight: 28, data: JSON.stringify(tree) });
    // CSS：竖轨 .node.ln::before（left 消费内联 --rail-x，覆盖子树）+ 末段收行心 + 横 tick .lbl.is-child::after + stub 规则在位；
    //      旧 lbl 竖轨规则 / node 锚定旧规则 / 旧 .line div / 旧父轨 .is-line::after 已移除
    expect(raw, "应含竖线段规则 .node.ln::before").toContain("-node.ln::before");
    expect(raw, "应含末段收行心规则 .node.ln.ln-last::before").toContain("-node.ln.ln-last::before");
    expect(raw, "竖轨 left 应消费内联 --rail-x").toContain("left:var(--rail-x);");
    expect(raw, "旧 .lbl.is-child::before 竖轨规则应移除").not.toContain("-lbl.is-child::before");
    expect(raw, "应含 stub 规则").toContain("-stub{display:none;position:absolute;left:14px;top:50%;height:50%;width:1px;");
    expect(raw, "stub 仅展开态显示").toContain("-lbl.is-open .");
    expect(raw, "应含横 tick 规则 .lbl.is-child::after").toContain("-lbl.is-child::after");
    expect(raw, "不应再有 node 锚定旧规则").not.toContain("-node.is-child::before");
    expect(raw, "不应再有旧 .line div CSS 规则").not.toContain("-line{position:absolute");
    expect(raw, "不应再有旧父轨 .node.is-line::after").not.toContain("-node.is-line::after");
    // 静态模式结构：a=首非末（叶子行 is-child）、b=末（展开行 is-open is-child is-last）、b1=独子（叶子行 is-child is-last）
    const { uid, body } = runStatic(raw);
    const html = body.innerHTML;
    expect(html, "不应再有旧 .line div 节点").not.toContain(`class="${uid}-line"`);
    expect(html, "node div 不应再挂线类").not.toContain(`${uid}-node is-child`);
    expect(html, "a(首,非末叶子) 行应 is-child").toContain(`${uid}-lbl is-child"`);
    expect(html, "b(末,展开) 行应 is-open is-child is-last").toContain(`${uid}-lbl is-open is-child is-last"`);
    expect(html, "b1(独子叶子) 行应 is-child is-last").toContain(`${uid}-lbl is-child is-last"`);
    // 竖轨主类 ln/ln-last 挂 node（覆盖整棵子树）；同层兄弟 a/b 的 --rail-x 同为 14px → 竖轨同列连续
    expect(html, "a(L1,首,非末) node 应 ln + --rail-x:14px").toContain(`${uid}-node ln" style="--rail-x:14px"`);
    expect(html, "b(L1,末) node 应 ln ln-last + --rail-x:14px").toContain(`${uid}-node ln ln-last" style="--rail-x:14px"`);
    expect(html, "b1(L2,独子) node 应 ln ln-last + --rail-x:32px").toContain(`${uid}-node ln ln-last" style="--rail-x:32px"`);
    expect(html, "可展开行应烘 stub").toContain(`<i class="${uid}-stub"></i>`);
    expect(html, "不应有 is-first（新几何无需首段类）").not.toContain("is-first");
    // 接口模式：JS buildNode 行类/ stub 同构（此前接口模式完全无连接线）
    const { body: apiBody, uid: apiUid } = runApi(
      render({ showLine: true, rowHeight: 28, apiUrl: "/api/t", dataMode: "api" }),
      tree,
    );
    const apiHtml = apiBody.innerHTML;
    expect(apiHtml, "接口模式 a 行应 is-child").toContain(`${apiUid}-lbl is-child"`);
    expect(apiHtml, "接口模式 b 行应 is-open is-child is-last").toContain(`${apiUid}-lbl is-open is-child is-last"`);
    expect(apiHtml, "接口模式 b1 行应 is-child is-last").toContain(`${apiUid}-lbl is-child is-last"`);
    expect(apiHtml, "接口模式可展开行烘 stub").toContain(`<i class="${apiUid}-stub"></i>`);
    expect(apiHtml, "接口模式不应再有旧 .line div 节点").not.toContain(`class="${apiUid}-line"`);
  });
});
