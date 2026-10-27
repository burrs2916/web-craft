import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-transfer", name: "tr",
    transform: createDefaultTransform({ x: 0, y: 0, width: 460, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] },
        { label: "public" },
      ]),
      ...config,
    },
  };
  return getCodegen("tree-transfer")!(comp, sink as never);
};

describe("树形穿梭框 tree-transfer 契约（2026-10-07）", () => {
  test("① 两栏结构 + 中间按钮组", () => {
    const html = render({});
    expect(html, "应有列容器类").toContain("-col");
    expect(html, "应有中间按钮组").toContain("-mid");
    expect(html, "应有列表容器类").toContain("-list");
    /**
     * ⚠️ 两栏内容是**运行时渲染**的（产物里初始容器为空，render() 填充），
     * 所以 `data-list="l"` 只存在于运行时生成串里 —— 判据锁列/列表结构类，
     * 不锁只在运行时出现的属性。
     */
    expect(html, "应有渲染入口").toContain("function render");
    expect(html, "应能区分左右栏").toContain("paintList");
  });

  test("② 搬运内核：按 key 摘整棵子树 + 保留 icon 等全字段", () => {
    const html = render({});
    expect(html, "应有 extract（摘子树）").toContain("function extract");
    // 搬运靠 key 定位，不是 label 匹配
    expect(html, "应按 data-key 定位").toContain("data-key=");
    // 2026-10-24 修复：摘子树要深拷 children 并保留整节点（icon/value），不再只拷 {label,children}
    expect(html, "摘子树深拷 children").toContain("children.map");
    expect(html, "搬子树保留整节点字段（icon 等）").toContain("Object.assign");
  });

  test("③ 移入/移出双向", () => {
    const html = render({});
    expect(html, "应有移入右栏").toContain("toRight");
    expect(html, "应有移出到左栏").toContain("toLeft");
    // 两栏各自独立维护勾选与展开
    expect(html, "应有左右独立勾选集").toContain("CHK_L");
    expect(html, "应有右栏勾选集").toContain("CHK_R");
    expect(html, "左右栏独立展开态").toContain("OPEN_L");
  });

  test("④ 去重可关（防同名重复进栏）", () => {
    expect(render({ dedupe: true }), "去重开启").toContain("var DEDUPE = true");
    expect(render({ dedupe: false }), "去重关闭").toContain("var DEDUPE = false");
    expect(render({}), "去重应作用于 append").toContain("function append");
  });

  test("⑤ 全部移动按钮 »/«（历史键 showReverse 门控，老配置不破坏）", () => {
    const on = render({ showReverse: true });
    expect(on, "默认应渲染全部右移按钮").toContain('data-act="toRightAll"');
    expect(on, "默认应渲染全部左移按钮").toContain('data-act="toLeftAll"');
    expect(on, "全部右移应取左栏整栏 key").toContain("allKeys(LEFT)");
    expect(on, "全部左移应取右栏整栏 key").toContain("allKeys(RIGHT)");
    // 反选内核已随 ⇄ 钮移除（数据层 unselectedKeys 原语自带测试，不在此锁）
    expect(on, "不应再有反选内核").not.toContain("function unselected");
    // 关闭时 »/« 成对消失（老配置显式关掉时零按钮）
    const off = render({ showReverse: false });
    expect(off, "关闭时不应有全部右移按钮").not.toContain('data-act="toRightAll"');
    expect(off, "关闭时不应有全部左移按钮").not.toContain('data-act="toLeftAll"');
  });

  test("⑥ 勾选/展开态走类规则", () => {
    const html = render({});
    expect(html, "应有勾选态类").toContain("is-checked");
    expect(html, "应有展开态类").toContain("is-open");
    expect(html, "应有未激活按钮类").toContain("is-off");
  });

  test("⑦ 初始分配：右栏键进右栏", () => {
    const html = render({ defaultRight: "0" });
    expect(html, "右栏键应烘进产物（Set 包裹：消费侧 extract 走 keys.has）").toContain('var RIGHT_KEYS = new Set(["0"])');
    const empty = render({});
    expect(empty, "默认无右栏").toContain("var RIGHT_KEYS = new Set([])");
  });

  test("⑧ 空栏兜底", () => {
    expect(render({ emptyText: "暂无可选" }), "空栏提示应生效").toContain("暂无可选");
    expect(render({}), "应有空列表兜底").toContain("-empty");
  });

  test("⑨ 禁用不响应", () => {
    const off = render({ disabled: true });
    expect(off, "禁用开关应生效").toContain("var DISABLED = true");
    expect(off, "禁用时不绑定交互").toContain("if (DISABLED) return");
  });

  test("⑩ 接口模式：归一后同一套搬运逻辑", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "应产出运行时归一").toContain("function normalize");
    expect(html, "应挂到 root").toContain("root.__tree");
    // 搬运逻辑必须复用，不另写一套
    expect(html, "应复用 extract").toContain("function extract");
    expect(html, "接口模式应复用全部移动分支").toContain("act === 'toRightAll'");
    // 2026-10-25 修复断言：loader 容器必须声明 el（模板第二行 if (!el) return）
    expect(html, "loader 容器应声明 el（dataLoaderScript 契约）").toContain("var el = document.getElementById");
    // 数据到达后必须触发重渲染（此前只挂 root.__tree 从不重渲 → 永远空态）
    expect(html, "数据到达后应触发重渲染入口").toContain("root.__trBoot");
    // defaultRight 接口模式不丢（与编辑端 useTreeLazyLoad → splitTransfer 同口径）
    const withRight = render({ apiUrl: "/api/tree", dataMode: "api", defaultRight: "1" });
    expect(withRight, "接口模式 defaultRight 应生效").toContain('var RIGHT_KEYS = new Set(["1"])');
  });
});
