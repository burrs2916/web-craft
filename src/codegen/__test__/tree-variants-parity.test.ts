import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (type: string, config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type, name: "t",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
        { label: "public", children: [{ label: "index.html" }] },
      ]),
      ...config,
    },
  };
  return getCodegen(type)!(comp, sink as never);
};

describe("多选树 tree-multiple 契约（2026-10-07）", () => {
  test("① 多选语义：点击是 toggle（可并存多个选中），非互斥", () => {
    const html = render("tree-multiple", {});
    // 关键：classList.toggle 选中（基础树是 remove-all + add，互斥）
    expect(html, "多选应使用 toggle 切换").toContain("classList.toggle('is-sel')");
    // 不该有互斥式的"清空其他选中"
    expect(html, "多选不应清空其他选中项").not.toContain("is-sel'); x.classList.remove");
  });

  test("② 默认选中多个键路径 → 多个 is-sel", () => {
    const html = render("tree-multiple", { defaultSelectedKeys: "0,1" });
    /**
     * 只数**标签自身的 class 属性**，不能数全文：
     * 交互脚本里还有 `.…-lbl.is-sel` 这类querySelector 选择器字面量，会被一并命中。
     * 判据：class="…-lbl …" 且该属性串里含 is-sel。
     */
    const n = (html.match(/class="[^"]*-lbl[^"]*"/g) ?? [])
      .filter((c) => /\bis-sel\b/.test(c)).length;
    expect(n, "两个键都应带 is-sel").toBe(2);
  });

  test("③ 已选计数随点选更新", () => {
    const html = render("tree-multiple", { showSelectedCount: true });
    expect(html, "应有计数容器").toContain("-count");
    expect(html, "应统计选中数").toContain("已选 ");
    expect(html, "计数应随选中刷新").toContain("refreshCount");
    // 关掉则不产出计数
    expect(render("tree-multiple", { showSelectedCount: false }), "关闭后不应有计数").not.toContain("已选 ");
  });

  test("④ 状态只走类规则、inline 只给恒定属性", () => {
    const html = render("tree-multiple", { defaultSelectedKeys: "0" });
    for (const st of html.match(/style="[^"]*"/g) ?? []) {
      expect(st).toMatch(/margin-left|height:\d|border-radius|width:\d|left:\d|top:\d|overflow|padding|display|gap/);
    }
  });

  test("⑤ 只读短路", () => {
    expect(render("tree-multiple", { disabled: true })).toContain("if (true) return");
  });

  test("⑥ 接口模式不缺多选逻辑", () => {
    const html = render("tree-multiple", { apiUrl: "/api/t", dataMode: "api" });
    expect(html, "运行时应有 selectedSet").toContain("selectedSet");
    expect(html, "运行时应有 toggle 选中").toContain("toggle('is-sel')");
  });

  test("⑦ 键盘导航/ARIA：静态与接口双端齐备，焦点与选中分离", () => {
    const st = render("tree-multiple", {});
    // 容器：ARIA tree + 可聚焦
    expect(st, "容器应有 role=\"tree\"").toContain('role="tree"');
    expect(st, "容器应可聚焦（tabindex=0）").toContain('tabindex="0"');
    // 行节点：treeitem + aria-expanded/aria-selected（静态烘焙）
    expect(st, "行应有 role=\"treeitem\"").toContain('role="treeitem"');
    expect(st, "行应烘焙 aria-selected").toContain('aria-selected="');
    expect(st, "行应烘焙 aria-expanded").toContain('aria-expanded="');
    // 键盘运行时（多选语义：焦点/选中分离）
    expect(st, "应有可见表推导 mtVisible").toContain("function mtVisible()");
    expect(st, "焦点应走 aria-activedescendant").toContain("aria-activedescendant");
    // 接口模式同样齐备（renderBody 内 buildNode 串拼 + bind 尾部接入）
    const api = render("tree-multiple", { apiUrl: "/api/t", dataMode: "api" });
    expect(api, "接口模式应有键盘运行时 mtVisible").toContain("function mtVisible()");
    expect(api, "接口模式焦点走 aria-activedescendant").toContain("aria-activedescendant");
    // poll 会重跑 renderBody → bind() 重复执行 → 必须带哨兵，否则方向键一次跳多格
    expect(api, "重复 bind 应有 __mtkb 哨兵").toContain("__mtkb");
    expect(api, "接口模式行节点应有 ARIA").toContain("aria-selected=");
  });
});

describe("搜索树 tree-search 契约（2026-10-07）", () => {
  test("① 搜索框存在且可配置占位文案", () => {
    expect(render("tree-search", {}), "应有搜索框").toContain("-box");
    expect(render("tree-search", { searchPlaceholder: "找文件" }), "占位文案应生效").toContain("找文件");
  });

  test("② 过滤内核齐备（命中保留子树 / 父链保留 / 剪枝）", () => {
    const html = render("tree-search", {});
    expect(html, "应有 filter 过滤函数").toContain("function filter");
    expect(html, "应有 matchedKeys 自动展开").toContain("function matchedKeys");
    // 自身命中 → 保留整棵原子树（children:n.children 而非过滤后 kids）
    expect(html, "命中应保留原子树").toContain("children:n.children");
  });

  test("③ 命中高亮样式齐备", () => {
    const html = render("tree-search", {});
    expect(html, "应有命中态类").toContain("is-hit");
    expect(html, "应有命中文字高亮").toContain("-hl");
    // 高亮色可配
    expect(render("tree-search", { hitColor: "#ff00ff" }), "命中色应生效").toContain("#ff00ff");
  });

  test("④ 无匹配提示文案可配", () => {
    expect(render("tree-search", {}), "默认无匹配提示").toContain("无匹配结果");
    expect(render("tree-search", { noMatchText: "没找到" }), "自定义提示应生效").toContain("没找到");
  });

  test("⑤ 输入即过滤（input 事件绑定）", () => {
    const html = render("tree-search", {});
    expect(html, "应监听输入").toContain("addEventListener('input'");
    expect(html, "应走 apply 过滤").toContain("apply(");
  });

  test("⑥ 只读时搜索框禁用", () => {
    expect(render("tree-search", { disabled: true })).toContain("disabled");
  });

  test("⑦ 接口模式不缺过滤逻辑", () => {
    const html = render("tree-search", { apiUrl: "/api/t", dataMode: "api" });
    expect(html, "运行时应有 filter").toContain("function filter");
    expect(html, "运行时应有 matchedKeys").toContain("function matchedKeys");
    expect(html, "运行时应有命中态").toContain("is-hit");
  });
});

describe("复选框树 tree-checkbox 接口模式契约（2026-10-14 补：对齐 tree-multiple ⑥ / tree-search ⑦）", () => {
  test("① 接口模式不丢复选逻辑（级联勾选 onBoxClick + 半选 is-half + 默认勾选键路径）", () => {
    const html = render("tree-checkbox", { apiUrl: "/api/t", dataMode: "api", defaultCheckedKeys: "0" });
    // 取数脚本入口（确认接口模式真生效，而非回落静态早返）
    expect(html, "运行时应有取数脚本 doFetch").toContain("doFetch");
    // 复选点击级联处理器（区别于多选的 toggle 选中）
    expect(html, "运行时应有复选点击级联 onBoxClick").toContain("onBoxClick");
    // 半选态（复选专属，区别于多选 is-sel）
    expect(html, "运行时应有半选态 is-half").toContain("is-half");
    // 默认勾选键路径在接口模式仍烘焙进 checkedSet（与静态模式③同源）
    expect(html, "接口模式默认勾选键路径仍生效").toContain('["0"]');
  });

  test("② 静态模式严格门控：不含取数脚本（与接口模式分支互斥）", () => {
    const html = render("tree-checkbox", {});
    // 静态产物走 line 279 早返，不应注入 dataLoaderScript 的 doFetch
    expect(html, "静态产物不应有取数脚本").not.toContain("doFetch");
    // 静态模式仍保留复选交互（onBoxClick 在静态 interactScript 里）
    expect(html, "静态产物仍保留复选级联 onBoxClick").toContain("onBoxClick");
  });
});

describe("搜索树 tree-search 键盘导航 / ARIA 契约（2026-10-14 补：对齐基础树/多选树）", () => {
  test("① 静态：容器与节点齐 ARIA（role=tree / treeitem / aria-expanded / aria-selected / id）", () => {
    const html = render("tree-search", {});
    expect(html, "树本体应 role=tree").toContain('role="tree"');
    expect(html, "节点应 role=treeitem").toContain('role="treeitem"');
    expect(html, "节点应带 aria-expanded").toContain("aria-expanded");
    expect(html, "节点应带 aria-selected").toContain("aria-selected");
    expect(html, "节点应带 id（aria-activedescendant 锚点）").toContain("-node-");
    // 搜索框不应被误标 role=tree（键盘容器只用 .-root，避免打字误触导航）
    expect(html, "键盘运行时哨兵应注入").toContain("__tskb");
  });

  test("② 接口模式：buildNode 同样带 ARIA + 键盘哨兵 __tskb", () => {
    const html = render("tree-search", { apiUrl: "/api/t", dataMode: "api" });
    expect(html, "接口模式节点应 role=treeitem").toContain('role="treeitem"');
    expect(html, "接口模式应带 aria-selected").toContain("aria-selected");
    expect(html, "接口模式键盘哨兵应注入").toContain("__tskb");
  });
});

describe("复选框树 tree-checkbox 键盘导航 / ARIA 契约（2026-10-14 补：对齐基础树/多选树）", () => {
  test("① 静态：容器与节点齐 ARIA（role=tree / treeitem / aria-expanded / aria-selected / id）", () => {
    const html = render("tree-checkbox", {});
    expect(html, "树本体应 role=tree").toContain('role="tree"');
    expect(html, "节点应 role=treeitem").toContain('role="treeitem"');
    expect(html, "节点应带 aria-expanded").toContain("aria-expanded");
    expect(html, "勾选态应反映到 aria-selected").toContain("aria-selected");
    expect(html, "节点应带 id（aria-activedescendant 锚点）").toContain("-node-");
    expect(html, "键盘运行时哨兵应注入").toContain("__tckb");
  });

  test("② 接口模式：buildNode 同样带 ARIA + 键盘哨兵 __tckb", () => {
    const html = render("tree-checkbox", { apiUrl: "/api/t", dataMode: "api" });
    expect(html, "接口模式节点应 role=treeitem").toContain('role="treeitem"');
    expect(html, "接口模式应带 aria-selected").toContain("aria-selected");
    expect(html, "接口模式键盘哨兵应注入").toContain("__tckb");
  });
});
