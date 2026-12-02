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

describe("异步懒加载树 tree-async 契约（2026-10-07）", () => {
  test("① isLeaf 决定是否可展开（不显示箭头、永不请求）", () => {
    const html = render({});
    // 叶子节点带 data-leaf、可展开节点带 data-branch
    expect(html, "叶子应标data-leaf").toContain('data-leaf="1"');
    expect(html, "非叶子应标 data-branch").toContain('data-branch="1"');
    // 懒加载判定函数在产物里
    expect(html, "应有 needsLoad 判定").toContain("function needsLoad");
    expect(html, "isLeaf 判定").toContain("data-leaf') === '1'");
  });

  test("② 展开时才请求（懒加载核心）", () => {
    const html = render({});
    expect(html, "应有 loadInto 请求函数").toContain("function loadInto");
    expect(html, "应使用 fetch").toContain("__wc_http.request");
    // 请求发生在展开分支内
    expect(html, "展开时应触发加载").toContain("loadInto(lbl)");
  });

  test("③ URL 模板占位替换（{key}/{value}/{label}）", () => {
    const html = render({ lazyUrl: "/api/children?key={key}&label={label}" });
    expect(html, "接口地址应进产物").toContain("/api/children?key={key}&label={label}");
    expect(html, "应有 buildUrl 占位替换").toContain("function buildUrl");
    expect(html, "应替换 key").toContain("{key}");
    expect(html, "应做 URL 编码").toContain("encodeURIComponent");
  });

  test("④ 免重复请求：已加载 / 叶子不再请求", () => {
    const html = render({});
    expect(html, "应检查 data-loaded").toContain("data-loaded') === '1'");
    // 子层地址 tpl = 显式 lazyUrl 优先，否则 API_BASE 派生；任一为空或已加载则 return
    expect(html, "已加载/无地址应return").toContain("if (!tpl || !needsLoad(lbl)) return;");
    expect(html, "子层地址应优先用显式 LAZY_URL").toContain("var tpl = LAZY_URL;");
    expect(html, "无 lazyUrl 时应从 API_BASE 派生 ?value=").toContain("tpl = API_BASE + (API_BASE.indexOf('?') >= 0 ? '&' : '?') + 'value={value}'");
  });

  test("⑤ 请求回空 → 标记为叶子（不再反复请求）", () => {
    const html = render({});
    expect(html, "空结果应标为叶子").toContain("lbl.setAttribute('data-leaf', '1')");
    expect(html, "应移除 data-branch").toContain("lbl.removeAttribute('data-branch')");
  });

  test("⑥ 加载中 / 失败提示（行内、不另起块）", () => {
    const html = render({});
    expect(html, "应有提示容器").toContain("-hint");
    expect(html, "应有加载中文案").toContain("加载中…");
    expect(html, "应有失败文案").toContain("加载失败，点击重试");
    expect(html, "失败态应有独立色class").toContain("is-error");
    // 颜色可配
    expect(render({ loadingColor: "#00ff00" }), "加载色应生效").toContain("#00ff00");
    expect(render({ errorColor: "#ff0000" }), "失败色应生效").toContain("#ff0000");
  });

  test("⑦ 失败后点击重试", () => {
    const html = render({});
    expect(html, "失败态点击应重试").toContain("hint.classList.contains('is-error')");
  });

  test("⑧ 归一时保留 isLeaf/loaded 标记", () => {
    const html = render({});
    expect(html, "运行时归一应读 isLeaf").toContain("raw.isLeaf");
    expect(html, "应写 isLeaf").toContain("node.isLeaf");
  });

  test("⑨ 只读不请求", () => {
    expect(render({ disabled: true }), "只读应短路").toContain("if (true) return");
  });

  test("⑩ 接口模式：根层走数据源 + 保留懒加载标记", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "应产出运行时归一").toContain("function normalize");
    expect(html, "运行时也应保留 isLeaf").toContain("raw.isLeaf");
    expect(html, "运行时叶子标记").toContain("data-leaf");
  });
});
