import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-async", name: "a",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([{ label: "目录1" }, { label: "叶子", isLeaf: true }]),
      ...config,
    },
  };
  return getCodegen("tree-async")!(comp, sink as never);
};

/** 统计"选中行"数量：只数 class 属性里的 is-sel"（CSS 选择器 .is-sel{ 不会命中） */
const selCount = (html: string) => (html.match(/is-sel"/g) || []).length;

describe("tree-async 扩展契约（2026-10-16 · P0 交互 + P1 扩展）", () => {
  test("① 静态模式：容器/行 a11y（role=tree/treeitem + aria-expanded/selected）", () => {
    const html = render({});
    expect(html, "容器应 role=tree + tabindex=0").toContain('role="tree" tabindex="0"');
    expect(html, "行应 role=treeitem").toContain('role="treeitem"');
    expect(html, "行应带 aria-expanded").toContain('aria-expanded="');
    expect(html, "行应带 aria-selected").toContain('aria-selected="');
  });

  test("② 静态默认选中（键路径）生效：对应行 is-sel + aria-selected=true", () => {
    const html = render({
      data: JSON.stringify([{ label: "A", children: [{ label: "A0" }] }, { label: "B", isLeaf: true }]),
      defaultSelectedKeys: "0-0",
    });
    expect(selCount(html), "默认选中应恰好 1 行").toBe(1);
    expect(html, "选中行 aria-selected 应为 true").toContain('aria-selected="true"');
    // 选中行（is-sel）同 div 内 id 锚定 node-0-0（class 先于 id，正则跨属性匹配）
    expect(html, "选中行应为 node-0-0").toMatch(/is-sel"[^>]*id="[^"]*node-0-0"/);
  });

  test("③ 单选语义：多键只取首键（与编辑区初值同口径）", () => {
    const html = render({
      data: JSON.stringify([{ label: "A", children: [{ label: "A0" }] }, { label: "B", children: [{ label: "B0" }] }]),
      defaultSelectedKeys: "0-0,1-0",
    });
    expect(selCount(html), "多键只应选中首键（1 行）").toBe(1);
  });

  test("④ 未配置默认选中：零预选", () => {
    const html = render({});
    expect(selCount(html), "无默认选中时不应有 is-sel").toBe(0);
    expect((html.match(/aria-selected="true"/g) || []).length, "不应有选中态").toBe(0);
  });

  test("⑤ activeBgColor 生效（选中行底色可配；留空跟随选中文字色）", () => {
    const html = render({ activeBgColor: "#abcdef" });
    expect(html, "配置 activeBgColor 应进 .is-sel 底色").toContain("background-color:#abcdef");
    // 缺省回落：跟随 activeColor（#2196F3）13% 透明度 → #2196F322
    const def = render({});
    expect(def, "缺省回落应跟随选中文字色").toContain("background-color:#2196F322");
  });

  test("⑥ 加载/失败文案可配（缺省与迁移前逐字节一致，15 变体零回归）", () => {
    const html = render({ loadingText: "拉取中", errorText: "拉取失败" });
    expect(html, "加载中文案应进运行时").toContain('var LAZY_LOADING_TEXT = "拉取中"');
    expect(html, "失败文案应进运行时").toContain('var LAZY_ERROR_TEXT = "拉取失败"');
    const def = render({});
    expect(def, "缺省加载中文案").toContain('var LAZY_LOADING_TEXT = "加载中…"');
    expect(def, "缺省失败文案").toContain('var LAZY_ERROR_TEXT = "加载失败，点击重试"');
  });

  test("⑦ 静态节点链接：带 href 节点烘 data-href（actAttrsOf 同构）", () => {
    const html = render({ data: JSON.stringify([{ label: "A", href: "/x" }]) });
    expect(html, "节点链接应烘 data-href").toContain('data-href="/x"');
  });

  test("⑧ 接口模式交互闭环（P0 核心修复）：链接/选中/键盘/懒加载内核全在产物", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api", lazyUrl: "/api/c?key={key}" });
    expect(html, "接口模式也应有容器 a11y（renderBody 模板）").toContain('role="tree" tabindex="0"');
    expect(html, "API buildNode 应接入 actAttrsOf（节点链接同构）").toContain("actAttrsOf(node)");
    expect(html, "API 模式应注入选中集合").toContain("var selectedSet = {}");
    expect(html, "容器应绑定键盘导航").toContain("addEventListener('keydown'");
    expect(html, "懒加载内核应注入").toContain("function loadInto");
  });

  test("⑨ 接口模式默认选中键路径进运行时", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api", defaultSelectedKeys: "0-1" });
    expect(html, "接口模式选中键路径应进运行时").toContain('["0-1"]');
  });

  test("⑩ 静态/接口两模式 normalize 单源（无接口模式链接/图标漂移）", () => {
    // 接口模式下节点数据里的 icon/href 经 sharedRuntime 单源 normalize 透传；
    // 产物含 normalize 函数（不再自抄收窄版）即锁防回退
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "应有统一 normalize（防接口模式链接漂移）").toContain("function normalize");
  });

  test("⑪ 请求头支持对象形态（map-editor 直存对象，无需手写 JSON）", () => {
    // 对象 → 归一为 JSON 串注入，运行时 JSON.parse 还原；旧版字符串形态仍兼容
    const objHtml = render({ lazyUrl: "/api/c?value={value}", lazyHeaders: { "X-Token": "abc", "X-Org": "demo" } });
    expect(objHtml, "对象形态应注入 LAZY_HEADERS 且为字符串字面量").toContain('var LAZY_HEADERS = "');
    expect(objHtml, "应包含 X-Token 头名").toContain("X-Token");
    expect(objHtml, "应包含头值 abc").toContain("abc");
    expect(objHtml, "不得出现 [object Object] 二次编码").not.toContain("[object Object]");
    // 旧版字符串形态仍兼容
    const strHtml = render({ lazyUrl: "/api/c?value={value}", lazyHeaders: '{"X-Token":"abc"}' });
    expect(strHtml, "字符串形态应注入 LAZY_HEADERS").toContain('var LAZY_HEADERS = "');
    // 未配置 → null（与迁移前逐字节一致）
    const none = render({});
    expect(none, "未配置 lazyHeaders 应回落 null").toContain("var LAZY_HEADERS = null");
  });

  test("⑫ 发布端「整树接口」：apiUrl 自动派生子层（显式 lazyUrl 优先）", () => {
    // apiUrl 非空 → 内核注入 API_BASE（force 变体恒注入），子层默认复用 apiUrl?value=
    const apiHtml = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(apiHtml, "整树接口应注入 API_BASE").toContain('var API_BASE = "/api/tree"');
    // 未显式填子节点接口 → 内核仍注入（force），运行时 loadInto 用 API_BASE 派生 ?value=
    const onlyBase = render({ apiUrl: "/api/tree", dataMode: "api", lazyUrl: "" });
    expect(onlyBase, "仅 apiUrl 时也应注入懒加载内核（API_BASE 派生）").toContain('var API_BASE = "/api/tree"');
    // 显式 lazyUrl 仍优先：两者都注入，但运行时 LAZY_URL 优先
    const both = render({ apiUrl: "/api/tree", dataMode: "api", lazyUrl: "/api/c?value={value}" });
    expect(both, "显式 lazyUrl 应进 LAZY_URL").toContain('var LAZY_URL = "/api/c?value={value}"');
    expect(both, "显式 lazyUrl 时 API_BASE 仍并入（不冲突）").toContain('var API_BASE = "/api/tree"');
    // 默认配置（编辑器以 defaultConfig 将 lazyUrl 种子进组件 config，与发布端同口径）
    // 仍走显式 lazyUrl，API_BASE 为空串（无 apiUrl 时不派生）
    const def = render({ lazyUrl: "/api/tree/children?value={value}" });
    expect(def, "默认 lazyUrl 仍进 LAZY_URL（mock server 兼容零回归）").toContain('var LAZY_URL = "/api/tree/children?value={value}"');
    expect(def, "无 apiUrl 时 API_BASE 为空串（不误派生）").toContain('var API_BASE = ""');
  });
});
