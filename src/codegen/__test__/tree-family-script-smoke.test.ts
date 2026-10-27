/**
 * 树族产物脚本「加载冒烟」（2026-10-17 复盘新增）
 *
 * 背景：tree-draggable 静态交互脚本曾因 JS buildNode 引用未声明的 UID/INDENT，
 * paint() 首帧 ReferenceError → 整个交互脚本死掉，而预烘 HTML 看着正常、
 * 字符串级 parity 测试零覆盖。行为级测试（eval 真实产物）才一发命中。
 *
 * 本测试把该范式固化为**全族回归锁**：对 15 个树变体的静态产物提取全部
 * <script> 段，在 node + DOM 桩下真实执行 —— 任何「加载即抛」都fail。
 * 桩只满足顶层执行（不驱动交互），富 DOM 需求说明该变体有加载期副作用，
 * 应改懒加载或补桩，不允许静默崩死。
 */
import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const TREE_TYPES = [
  "tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-editable",
  "tree-draggable", "tree-async", "tree-table", "tree-select",
  "tree-menu", "tree-transfer", "tree-icon", "tree-badge", "tree-rich",
];

const renderStatic = (type: string, config: Record<string, unknown> = {}): { html: string; pageScripts: string[] } => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type, name: "d",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config,
  };
  const html = getCodegen(type)!(comp, sink as never);
  return { html, pageScripts: sink.pageScripts };
};

/** DOM 桩：满足产物脚本顶层执行（querySelector/All、classList、事件注册）。
 *  querySelector 返回元素桩（非 null）—— 让 `if (!box) return` 式守卫放行，
 *  初始化路径真跑起来（tree-draggable 的 UID latent bug 正是 paint() 首帧抛的）。
 *  innerHTML 写入全记录 → NaN 哨兵断言（专杀 `+ + 'str'` 一元加号把字符串变 NaN 的
 *  静默 bug：语法合法、加载不抛，但行内样式/属性整段变 "NaN"）。 */
function makeDomStub() {
  const writes: string[] = [];
  const el = (): any => {
    const e: any = {
      textContent: "",
      style: {},
      dataset: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      children: [],
      parentElement: null,
      getAttribute: () => null,
      setAttribute() {}, removeAttribute() {},
      addEventListener() {}, removeEventListener() {},
      appendChild(c: any) { return c; },
      removeChild(c: any) { return c; },
      insertBefore(c: any) { return c; },
      querySelector: () => el(),
      querySelectorAll: () => [],
      closest: () => null,
      getBoundingClientRect: () => ({ top: 0, left: 0, width: 100, height: 20, bottom: 20, right: 100 }),
      /* 布局度量：真实 DOM 恒为数值，缺了会让 tree-virtual 的 first/padTop 变 NaN 级联 */
      scrollTop: 0, scrollLeft: 0, clientHeight: 0, clientWidth: 0,
      offsetHeight: 0, offsetWidth: 0, offsetTop: 0, offsetLeft: 0,
      focus() {}, blur() {}, scrollIntoView() {},
      setAttributeNS() {},
    };
    let html = "";
    Object.defineProperty(e, "innerHTML", {
      get: () => html,
      set: (v: string) => { html = String(v); writes.push(String(v)); },
    });
    return e;
  };
  const root = el();
  const doc: any = {
    getElementById: () => root,
    createElement: el,
    createEvent: () => ({ initCustomEvent() {} }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
    documentElement: el(),
    body: el(),
  };
  const timers: Array<() => void> = [];
  return {
    doc,
    env: {
      document: doc,
      window: { location: { href: "" }, open: () => null, addEventListener() {}, scrollTo() {} },
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
      fetch: () => Promise.reject(new Error("stub-fetch")),
      navigator: { userAgent: "stub" },
      requestAnimationFrame: (cb: any) => { timers.push(cb); return 1; },
      cancelAnimationFrame() {},
      IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
      ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
      CustomEvent: class { constructor(public type: string, public init: any = {}) {} },
      setTimeout: (cb: any) => { timers.push(cb); return 0; },
      clearTimeout() {},
      setInterval: () => 0,
      clearInterval() {},
      console,
    },
    timers,
    writes,
  };
}

/** 提取产物全部 <script> 段 */
const scriptsOf = (html: string): string[] => {
  const out: string[] = [];
  const re = /<script>([\s\S]*?)<\/script>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(m[1]);
  return out;
};

describe("树族产物脚本加载冒烟（eval 真实产物，防早期崩死）", () => {
  /** 三配置扫描：默认 + lazyUrl + 虚拟滚动（virtual:true）。
   *  第三条 2026-10-19 加：虚拟化下沉后 tree-table 默认开启窗口化，
   *  其 vpaint/VROW_H/RO 接线是新注入的模板路径，必须过加载冒烟；
   *  其余类型不消费 virtual 键（no-op），顺带验证无类型误读。 */
  const PASSES: [string, Record<string, unknown>][] = [
    ["默认配置", {}],
    ["懒加载配置", { lazyUrl: "https://example.com/api?value={value}" }],
    ["虚拟滚动配置", { virtual: true }],
  ];
  for (const type of TREE_TYPES) {
    for (const [label, config] of PASSES) {
      test(`${type}（${label}）：静态产物全部脚本段可加载（无 ReferenceError/TypeError/SyntaxError）`, () => {
        const { html, pageScripts } = renderStatic(type, config);
        const scripts = [...scriptsOf(html), ...pageScripts];
        expect(scripts.length, "应有脚本段").toBeGreaterThan(0);
        for (const [i, js] of scripts.entries()) {
          const { env, writes } = makeDomStub();
          try {
            const keys = Object.keys(env);
            // eslint-disable-next-line no-new-func
            const fn = new Function(...keys, js);
            fn(...keys.map((k) => (env as any)[k]));
          } catch (err) {
            throw new Error(`${type}（${label}）脚本段#${i} 加载即抛：${(err as Error).message}`);
          }
          // NaN 哨兵：运行时首绘输出不允许出现 NaN（`+ + 'str'` 一元加号 bug 的签名）
          const nanWrites = writes.filter((w) => w.includes("NaN"));
          expect(nanWrites, `${type}（${label}）运行时输出含 NaN（疑似一元加号把字符串变 NaN）`).toEqual([]);
        }
      });
    }
  }
});
