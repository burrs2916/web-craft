import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { componentRegistry } from "../../editor/registryCore";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-menu", name: "mn",
    transform: createDefaultTransform({ x: 0, y: 0, width: 200, height: 400 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "仪表盘", href: "/dashboard" },
        { label: "系统管理", children: [{ label: "用户管理", href: "/users" }] },
      ]),
      ...config,
    },
  };
  return getCodegen("tree-menu")!(comp, sink as never);
};

describe("导航菜单 tree-menu 契约（2026-10-07）", () => {
  test("①链接跳转（菜单独有）；节点级 target 折算进 data-blank（对齐通用树 tree.ts）", () => {
    const html = render({});
    // href 走属性插值，产物里是具体路径
    expect(html, "应把 href 烘进 data-href").toContain('data-href="/dashboard"');
    expect(html, "点击应触发跳转").toContain("window.location.href = href");
    // 节点级打开方式：组件级 fallback 与节点 target 在**生成期**折算成 data-blank，运行时只读它
    // （曾只在运行时看组件级 OPEN_NEW_TAB，节点 target 在发布端静默失效 → 两端漂移）
    expect(render({ openNewTab: true }), "组件级开新窗应折算成 data-blank").toContain('data-blank="1"');
    expect(render({ openNewTab: true })).toContain("window.open");
    const blankNode = render({
      data: JSON.stringify([{ label: "外链", href: "/x", target: "_blank" }]),
    });
    expect(blankNode, "节点 target=_blank 应得 data-blank（组件级未开也生效）").toContain('data-blank="1"');
    const selfNode = render({
      openNewTab: true,
      data: JSON.stringify([{ label: "内页", href: "/y", target: "_self" }]),
    });
    // 只查 <script> 前的静态 HTML：运行时重建源码里合法含有 data-blank 字面量（发射机制本身）
    expect(
      selfNode.split("<script")[0],
      "节点 target=_self 应压过组件级 fallback（不开新窗）",
    ).not.toContain('data-blank="1"');
  });

  test("② 选中路径高亮（菜单核心差异点）", () => {
    const html = render({ defaultSelected: "1-0" });
    // 祖先链高亮类
    expect(html, "应有路径高亮类").toContain("on-path");
    expect(html, "应有选中态类").toContain("is-active");
    expect(html, "应有高亮判定逻辑").toContain("function onPath");
    // 路径高亮用左侧竖条（后台侧边栏观感）
    expect(html, "路径高亮应有视觉区分").toContain("inset 2px 0 0");
  });

  test("③ 无选中时不高亮任何祖先", () => {
    const html = render({ defaultSelected: "" });
    expect(html, "空选中应为空串").toContain('var SEL = ""');
  });

  test("④ 分组标题样式（顶级项作分组）", () => {
    expect(render({ showGroups: true }), "应有分组类").toContain("is-group");
    expect(render({ showGroups: true }), "开关应生效").toContain("var SHOW_GROUPS = true");
    expect(render({ showGroups: false }), "关闭时无分组类").not.toContain("var SHOW_GROUPS = true");
  });

  test("⑤ 菜单图标（配了才出，且保同宽对齐）", () => {
    const withIcon = render({ data: JSON.stringify([{ label: "x", icon: "person" }]) });
    expect(withIcon, "配了图标应渲染").toContain("-ico");
    // 没配图标也要有同宽占位
    expect(render({ data: JSON.stringify([{ label: "y" }]) }), "无图标仍留占位").toContain(`-${""}ico{`);
  });

  test("⑥ 展开/折叠 + 缩进", () => {
    const html = render({ indent: 20 });
    expect(html, "应有展开态类").toContain("is-open");
    expect(html, "应记录展开集合").toContain("EXPAND.indexOf(key)");
    /**
     * 缩进判据锁**产物里的实际值**（层级 0 = 10px，层级 1 = 10+1×20 = 30px），
     * 不要去匹配源码里的算式 —— 编译期已插值成数字，源码形态不存在于产物。
     */
    expect(html, "根层级缩进应为 10px").toContain("padding-left:10px");
    expect(html, "子层级缩进应按 indent 累加").toContain("padding-left:30px");
  });

  test("⑦ 禁用不响应", () => {
    const off = render({ disabled: true });
    expect(off, "禁用应短路点击").toContain("var DISABLED = true");
    expect(off, "禁用时应带 is-ro").toContain("is-ro");
  });

  test("⑧ 接口模式：归一时保留菜单字段（href/icon 不能丢）", () => {
    const html = render({ apiUrl: "/api/menu", dataMode: "api" });
    expect(html, "应产出运行时归一").toContain("function normalize");
    expect(html, "应保留 href").toContain("raw.href");
    expect(html, "应保留 icon").toContain("raw.icon");
    expect(html, "应保留 menuIcon").toContain("raw.menuIcon");
  });

  test("⑨ 键名与样式层一致（曾写成 activeBg，样式层读 activeBgColor → 配置不生效）", () => {
    // 探针式断言：改值必须真的改变产物
    const on = render({ activeBgColor: "#123456" });
    expect(on, "选中背景色应进产物").toContain("#123456");
    expect(on, "选中底色应挂在选中态类上").toContain(".is-active{background-color:#123456");
  });

  test("⑩ 点击后重渲染契约（曾：API 模式只挂 root.__tree 从不渲染；静态模式点击只改 EXPAND 数组、DOM 不动）", () => {
    const html = render({});
    // JS 侧重建机制与生成期 buildItem 同构，静态/接口共用
    expect(html, "应内置 JS 侧重建函数").toContain("function buildItemJs");
    expect(html, "应有重建入口").toContain("function renderNow");
    expect(html, "点击收尾应重建 DOM（展开/折叠/箭头才即时生效）").toContain("renderNow();");
    // 静态模式：数据随产物烘入，点击重建可用；编译期已 seed，运行时不重复
    // ⚠️ 归一给带 href 的节点补 linkType 推断字段（对齐导航栏），JSON 键序随 normalize 键序
    expect(html, "静态模式应烘入数据供重建").toContain('var TREE_DATA = [{"label":"仪表盘","href":"/dashboard","linkType":"url"}');
    expect(html, "静态模式禁重复 seed").toContain("EXPAND_SEEDED = true;");
    // 接口模式：数据异步归一后必须真的渲染出 DOM
    const api = render({ apiUrl: "/api/menu", dataMode: "api" });
    expect(api, "应暴露渲染函数供 loader 回调").toContain("root.__renderMenu = function");
    expect(api, "归一后应触发重建（而非只挂 root.__tree）").toContain(
      "if (typeof root.__renderMenu === 'function') root.__renderMenu(root.__tree);",
    );
    expect(api, "接口模式数据运行时取（TREE_DATA 置空）").toContain("var TREE_DATA = null;");
    // 展开种子：与 collectKeysByLevel 同口径（depth 从 1 起）
    expect(api, "首渲染应种子化展开集合").toContain("seedExpand(nodes, 1, '');");
  });

  test("⑪ 徽标 Badge（P0：菜单项右侧计数，超上限 99+、可设告警阈值分档）", () => {
    const html = render({
      data: JSON.stringify([
        { label: "消息", badge: 5 },
        { label: "告警", badge: 150 },
      ]),
    });
    // 编译期 buildItem 直接渲染徽标（与发布端同口径）
    expect(html, "应有徽标类").toContain("-bg");
    expect(html, "普通计数应原样显示").toContain(">5<");
    expect(html, "超上限应显示 99+").toContain("99+");
    // ⚠️ 回归锁（2026-10-23）：nodeBadgeColor 第 4 参是「非告警态底色」，
    //   曾错传 s.badgeColor（文字色，白）→ 白底白字 = 白圈隐形。必须传 s.badgeBg。
    expect(html, "普通徽标底色应为 badgeBg（红）而非文字色（白）").toContain(
      'style="background-color:#FF5252"',
    );
    expect(html, "徽标内联底色禁止出现文字白").not.toContain('style="background-color:#ffffff"');
    // 配置字段应进运行时（与 tree-badge 同源）
    expect(html, "徽标上限应进运行时").toContain("var BADGE_MAX = 99");
    expect(html, "告警阈值应进运行时").toContain("var WARN_AT = 0");

    // 告警阈值分档：达到阈值用告警色（与 tree-badge 同逻辑）
    const warn = render({
      badgeWarnAt: 10,
      badgeWarnColor: "#FFA000",
      data: JSON.stringify([{ label: "告警", badge: 150 }]),
    });
    expect(warn, "达到告警阈值应使用告警色").toContain("background-color:#FFA000");
  });

  test("⑫ 缩进连接线 showLine（与树家族同款几何；默认关闭，老实例零回归）", () => {
    // 默认关闭：产物里不应出现连接线 CSS / 运行时开关（老实例逐字节不变）
    const off = render({});
    expect(off, "默认不应注入连接线 CSS（竖线）").not.toContain("is-sub::before");
    expect(off, "默认不应注入连接线 CSS（横拐角）").not.toContain("is-sub::after");
    expect(off, "默认不应开启 SHOW_LINE").not.toContain("var SHOW_LINE = true");

    // 开启：静态 HTML 带 is-sub 类 + --rail 变量；CSS 含连接线；运行时 SHOW_LINE=true
    const on = render({ showLine: true, indent: 24 });
    expect(on, "开启应注入连接线 CSS（竖线）").toContain(".is-sub::before");
    expect(on, "开启应注入连接线 CSS（横拐角）").toContain(".is-sub::after");
    expect(on, "开启应注入 SHOW_LINE 运行时开关").toContain("var SHOW_LINE = true");
    expect(on, "子级行应带 is-sub 类").toContain("is-sub");
    // 连接线颜色默认 rgba(255,255,255,0.18)（与 tree-table 同款回落）
    expect(on, "连接线颜色应进产物").toContain("rgba(255,255,255,0.18)");
    // --rail 几何：level 1 → 10 + 0*indent + RAIL(=min(14,24)=14) = 24px
    expect(on, "子级应注入 --rail 变量（对齐 codegen 几何）").toContain("--rail:24px");
    // RAIL 运行时变量（=min(14,INDENT)）
    expect(on, "应有 RAIL 运行时变量").toContain("var RAIL = Math.min(14, INDENT)");
    // 末行 is-last：竖线只到横拐角中点（与 tree-table 同款几何，非全高）
    expect(on, "末行应有 is-last CSS（竖线半高）").toContain(".is-sub.is-last::before");
    expect(on, "末行竖线应截止到 50%+1px").toContain("bottom:calc(50% + 1px)");
    expect(on, "末行应带 is-last 类（静态 + 运行时）").toContain("is-last");
  });

  test("⑬ 默认数据全图标 + 三级父子 + 行内间距 4px（2026-10-24 用户反馈修复）", () => {
    // 背景：默认数据曾只有「仪表盘」配 icon，其余行的 16px 图标盒是空的
    // → 箭头与文字间 32px 空洞，用户反馈「图标也没有 / 系统管理离左边太远 / 间距不正常」。
    // 修复：默认数据每个节点都配图标 + 补第二棵父树（数据统计）+ 三级深度（用户管理→角色权限）；
    //       行内间距 8px→4px（两端同源，对齐基础树家族标准，顶级文字 56px→48px）。
    const def = componentRegistry.get("tree-menu")!.defaultConfig as Record<string, unknown>;
    const rows = JSON.parse(String(def.data)) as Array<Record<string, any>>;
    let nodeCount = 0;
    let parentCount = 0;
    let maxDepth = 1;
    const walk = (list: Array<Record<string, any>>, depth: number) => {
      maxDepth = Math.max(maxDepth, depth);
      list.forEach((n) => {
        nodeCount += 1;
        if (n.children?.length) { parentCount += 1; walk(n.children, depth + 1); }
        expect(String(n.icon ?? n.menuIcon ?? ""), `默认节点「${n.label}」必须配图标`).not.toBe("");
      });
    };
    walk(rows, 1);
    expect(parentCount, "默认数据应至少两棵父树（父子结构演示）").toBeGreaterThanOrEqual(2);
    expect(maxDepth, "默认数据应有三层深度（父子→子）").toBeGreaterThanOrEqual(3);
    // 端到端：默认数据进 codegen，每个节点的 -ico 里都出真图标 svg
    const html = render({ data: def.data });
    const iconSvgs = (html.split("<script")[0].match(/-ico"><svg/g) || []).length;
    expect(iconSvgs, `默认数据 ${nodeCount} 个节点应全部渲染图标`).toBe(nodeCount);
    // 行内间距两端同源 4px（原 8px 顶级文字落 56px 过宽，用户明确要求缩短）
    expect(html, "行内间距应为 4px").toContain("gap:4px");
    expect(html, "不应残留 8px 行距").not.toContain("gap:8px");
  });
});
