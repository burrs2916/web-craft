import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { componentRegistry } from "../../editor/registryCore";
import type { SceneComponent } from "../../types/editor";


initBuiltinCodegens();
registerTableComponents();


/* ════════════════════════════════════════════
 * 节点链接契约（2026-10-09 对齐导航栏范式 · 用户拍板「只留 linkType，删 nodeAction」）
 *
 * 树节点跳转/链接配置 = 导航栏同款 linkType
 * （none/page/url/pane/modal/drawer/anchor），配置走 TreeListEditor 的
 * NodeLinkSection 分区（MenuItemsEditor 同款视觉），href/target 从 nodeFields 移除。
 * 产物端烘导航栏同款 data-* 属性（resolveMenuLink 口径），pane/modal/drawer/
 * 预览 page 交页面既有全局委托，url/发布 page/anchor 由树 fire 执行。
 * ════════════════════════════════════════════ */
describe("节点编辑器：链接区接管（nodeFields 不再有 href/target/action）", () => {
  const LINKABLE = [
    "tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-async", "tree-draggable",
    "tree-table", "tree-menu", "tree-icon", "tree-badge", "tree-rich",
  ];
  const NOT_LINKABLE = ["tree-select", "tree-transfer", "tree-editable"];

  const treeConfigOf = (t: string) => {
    const f = (componentRegistry.get(t)?.configSchema ?? []).find((x) => x.type === "tree-editor") as
      | (Record<string, unknown> & { treeConfig?: { nodeFields?: { key: string }[]; nodeLink?: boolean } })
      | undefined;
    return f?.treeConfig ?? {};
  };
  const nodeFieldsOf = (t: string): string[] => (treeConfigOf(t).nodeFields ?? []).map((x) => x.key);

  test("① 11 类可链接树：treeConfig.nodeLink=true（TreeListEditor 出链接区），nodeFields 不再有 href/target", () => {
    for (const t of LINKABLE) {
      expect(treeConfigOf(t).nodeLink, `${t} 应开 nodeLink（链接区接管）`).toBe(true);
      const nf = nodeFieldsOf(t);
      expect(nf, `${t} nodeFields 不该再有 href（链接区接管）`).not.toContain("href");
      expect(nf, `${t} nodeFields 不该再有 target（链接区接管）`).not.toContain("target");
      expect(nf, `${t} 不该有废弃的 action 字段`).not.toContain("action");
    }
  });

  test("② icon/badge/rich 树：nodeFields 只剩专属字段 + value（badge/rich 已接公用节点图标 2026-10-26）", () => {
    expect(nodeFieldsOf("tree-icon")).toEqual(["icon", "value"]);
    expect(nodeFieldsOf("tree-badge")).toEqual(["icon", "badge", "value"]);
    expect(nodeFieldsOf("tree-rich")).toEqual(["icon", "value", "descs"]);
  });

  test("③ 3 类语义冲突树：不开链接区、nodeFields 无 href（点击语义被占用）", () => {
    for (const t of NOT_LINKABLE) {
      expect(treeConfigOf(t).nodeLink, `${t} 不该开 nodeLink`).toBeUndefined();
      expect(nodeFieldsOf(t), `${t} 不该暴露 href`).not.toContain("href");
    }
  });

  test("④ TreeListEditor：链接区单源 collectLinkTargets + linkType 分区；不再有 NodeActionEditor", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../editor/components/TreeListEditor.tsx"),
      "utf8",
    );
    // 链接区：导航栏同款目标解析（与 MenuItemsEditor 共用一份）
    expect(src, "应从 menuItems 取 collectLinkTargets").toContain("collectLinkTargets");
    expect(src, "应有六类 linkType 标签").toContain("LINK_TYPE_LABELS");
    // 展开态里遍历 attrFields 渲染字段（P1-1 起与 columnFields 共用 renderFieldRow）
    expect(src, "应遍历 attrFields 渲染字段").toContain("attrFields.map(renderFieldRow)");
    // href/target 不进通用字段渲染，改由链接区呈现
    expect(src, "href/target 应被过滤出通用字段渲染").toContain(
      '(f) => f.key !== "target" && f.key !== "href"',
    );
    // 旧机制必须清干净
    expect(src, "不该再接 NodeActionEditor（已删）").not.toContain("NodeActionEditor");
    expect(src, "不该再读 node.action（已废弃字段）").not.toContain("node.action");
  });
});

/* ══════════════════════════════════════════════
 * 产物端契约：导航栏同款 data-* 属性 + fire 执行
 * ══════════════════════════════════════════════ */
describe("节点链接：产物级（data-* 属性 + 独占点击）", () => {
  const LINKABLE = [
    "tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-async", "tree-draggable",
    "tree-table", "tree-menu", "tree-icon", "tree-badge", "tree-rich",
  ];

  const codegenOf = (t: string, data: unknown) => {
    const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
    const comp = {
      id: "x", type: t, name: "n",
      transform: { x: 0, y: 0, width: 260, height: 300, rotation: 0, scaleX: 1, scaleY: 1 },
      layerId: "l", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
      config: { data: JSON.stringify(data) },
    } as unknown as SceneComponent;
    return getCodegen(t)!(comp, sink as never);
  };

  test("④ 节点配 href 就直接生效（url 静态烘 data-href + 运行时判据 resolveNodeLink2 + fire）", () => {
    for (const t of LINKABLE) {
      const html = codegenOf(t, [{ label: "A", href: "/x" }]);
      const hasAttr = html.includes('data-href="/x"');
      const hasRuntime = html.includes("resolveNodeLink2(") || html.includes("actAttrsOf(");
      const canJump = html.includes("function fire(") || html.includes("location.href");
      expect(
        hasAttr || hasRuntime,
        `${t} 应识别节点上的 href（静态属性=${hasAttr} 运行时判据=${hasRuntime}）`,
      ).toBe(true);
      expect(canJump, `${t} 应有跳转执行能力`).toBe(true);
      // 旧机制必须清干净（产物级）
      expect(html, `${t} 不该再烘 data-node-action`).not.toContain('data-node-action="');
    }
  });

  test("⑤ 显式 linkType=pane 烘 data-pane-link（导航栏同款，交全局委托）", () => {
    // 静态模式直接烘 HTML 的变体：锁实例级属性
    const STATIC = ["tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-async", "tree-draggable", "tree-menu"];
    // 纯 JS 运行时渲染的变体（virtual/table/visual 三件套）：锁 JS 源码级属性串
    const RUNTIME = ["tree-table", "tree-icon", "tree-badge", "tree-rich"];
    for (const t of STATIC) {
      const html = codegenOf(t, [{ label: "A", linkType: "pane", href: "pane-1" }]);
      expect(html, `${t} 应烘 data-pane-link`).toContain('data-pane-link="pane-1"');
      expect(html, `${t} 应派发 node-click 源事件`).toContain("node-click");
    }
    for (const t of RUNTIME) {
      const html = codegenOf(t, [{ label: "A", linkType: "pane", href: "pane-1" }]);
      expect(html, `${t} 运行时 actAttrsOf 应烘 data-pane-link 属性串`).toContain(' data-pane-link="');
      expect(html, `${t} 应派发 node-click 源事件`).toContain("node-click");
    }
  });

  test("⑥ 节点 target=_blank 时 url 链接新窗口打开（打开方式下沉为节点级，对齐导航栏）", () => {
    const html = codegenOf("tree", [{ label: "A", href: "/x", target: "_blank" }]);
    expect(html, "应烘出 data-blank").toContain('data-blank="1"');
    expect(html, "应走 window.open").toContain("window.open(href, '_blank', 'noopener')");
  });

  test("⑦ 编辑区同样按节点声明（linkType：node-click 源事件，导航交给发布端）", () => {
    const hook = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/useTreeNodeAction.ts"),
      "utf8",
    );
    expect(hook, "hook 不该再有 nodeActionMode").not.toContain("nodeActionMode");
    expect(hook, "hook 复用数据层 resolveNodeLink（与发布端同源）").toContain("resolveNodeLink");
    expect(hook, "应经事件系统派发 node-click").toContain("emitComponentEvent");
    expect(hook, "应使用 NODE_CLICK_EVENT 源事件").toContain("NODE_CLICK_EVENT");
    // 机制 B（直执行）已删：编辑区只派发源事件，不做导航/开面板
    expect(hook, "不该再直执行节点动作").not.toContain("executeInlineAction");
  });

  test("⑧ 节点点击不再 stopPropagation（native click 冒泡，事件 tab 的 onClick 绑定收得到）", () => {
    for (const f of ["tree.ts", "tree-checkbox.ts", "tree-async.ts",
      "tree-visual.ts", "tree-search.ts", "tree-multiple.ts", "tree-table.ts"]) {
      const lines = fs.readFileSync(
        path.resolve(__dirname, "../components", f),
        "utf8",
      ).split("\n");
      // 判据：每个 fire( 调用点，向上回溯到监听器边界（});）之内不得出现 stopPropagation()。
      // 勾选盒/拖拽等独立槽位的 stopPropagation 与 fire 之间隔了监听器收尾，不会被误伤。
      const offenders: string[] = [];
      lines.forEach((line, i) => {
        if (!line.includes("fire(")) return;
        for (let j = i - 1; j >= 0 && i - j <= 6; j--) {
          if (lines[j].includes("});")) break;
          if (lines[j].includes("stopPropagation()")) {
            offenders.push(`${f}:${i + 1}`);
            break;
          }
        }
      });
      expect(offenders, `${f} 节点点击处不该 stopPropagation`).toEqual([]);
    }
  });
});

/* ══════════════════════════════════════════════
 * 两端对称契约（编辑区 ↔ 发布端）
 * ══════════════════════════════════════════════ */
describe("节点链接两端对称（编辑区↔发布端）", () => {
  const SUPPORTED = [
    { type: "tree", renderer: "TreeRenderer" },
    { type: "tree-checkbox", renderer: "TreeCheckboxRenderer" },
    { type: "tree-multiple", renderer: "TreeMultipleRenderer" },
    { type: "tree-search", renderer: "TreeSearchRenderer" },
    { type: "tree-async", renderer: "TreeAsyncRenderer" },
    { type: "tree-draggable", renderer: "TreeDraggableRenderer" },
    { type: "tree-table", renderer: "TreeTableRenderer" },
  ];

  test("① 共享 hook 是唯一判据来源（不各写一份，且已改为 linkType 声明）", () => {
    const hook = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/useTreeNodeAction.ts"),
      "utf8",
    );
    expect(hook, "hook 不该再有 nodeActionMode").not.toContain("nodeActionMode");
    expect(hook, "hook 应复用 resolveNodeLink").toContain("resolveNodeLink");
    // 各渲染器不该自己实现判据
    for (const f of fs.readdirSync(path.resolve(__dirname, "../../editor/renderers"))) {
      if (!f.startsWith("Tree") || f === "useTreeNodeAction.ts") continue;
      const src = fs.readFileSync(
        path.resolve(__dirname, "../../editor/renderers", f),
        "utf8",
      );
      if (src.includes("fireNodeAction")) {
        expect(
          src.includes("import { useTreeNodeAction }") || src.includes("fireNodeAction }"),
          `${f} 应从共享 hook 取判据`,
        ).toBe(true);
        // 渲染器直接调 resolveNodeLink(node,...) 是错的（判据应在 hook 内）
        expect(src, `${f} 不该自己调 resolveNodeLink(node`).not.toContain("resolveNodeLink(node");
      }
    }
  });

  test("② 8 类有独立渲染器的树：编辑区都接了独占", () => {
    for (const { renderer } of SUPPORTED) {
      const src = fs.readFileSync(
        path.resolve(__dirname, "../../editor/renderers", `${renderer}.tsx`),
        "utf8",
      );
      expect(src, `${renderer} 应导入共享 hook`).toContain("useTreeNodeAction");
      expect(src, `${renderer} 应调用 fireNodeAction`).toMatch(/fireNodeAction\([^)]*\)\) return/);
      expect(src, `${renderer} 应有独占注释`).toContain("带动作的节点只执行动作");
    }
  });

  test("③ 视觉三件套共用一个渲染文件，3 处都接了", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/TreeVisualRenderers.tsx"),
      "utf8",
    );
    const calls = src.match(/fireNodeAction\(node, key\)\) return/g) ?? [];
    expect(calls.length, "三个组件都应接入（icon/badge/rich）").toBe(3);
    // useTreeBase 统一分发（解构里还带节点联动的 linkedPath/reportNodePath/mode，2026-10-14 补自报）
    expect(src, "应通过 useTreeBase 分发").toContain("fireNodeAction, linkedPath, reportNodePath, mode, lazyEnabled }");
  });

  test("④ 3 类语义冲突树：编辑区也不该有动作", () => {
    for (const f of [
      "TreeSelectRenderer",
      "TreeTransferRenderer",
      "TreeEditableRenderer",
    ]) {
      const src = fs.readFileSync(
        path.resolve(__dirname, "../../editor/renderers", `${f}.tsx`),
        "utf8",
      );
      expect(src, `${f} 不该接节点动作`).not.toContain("useTreeNodeAction");
    }
  });

  test("⑤ 两端的事件名一致（外部只需监听一个名字：node-click 源事件）", () => {
    const hook = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/useTreeNodeAction.ts"),
      "utf8",
    );
    expect(hook, "编辑区应经事件系统派发 node-click").toContain("NODE_CLICK_EVENT");
    const tree = fs.readFileSync(
      path.resolve(__dirname, "../components/treeRuntime.ts"),
      "utf8",
    );
    expect(tree, "发布端应派发同一源事件（收口到共享片段）").toContain("JSON.stringify(NODE_CLICK_EVENT)");
    // 旧裸前缀必须清干净
    expect(hook, "编辑区不该再有裸前缀").not.toContain("NODE_EVENT_PREFIX");
    expect(tree, "发布端不该再有裸前缀").not.toContain("NODE_EVENT_PREFIX");
  });

  test("⑥ 旧「动作引擎内核常驻」机制已回退（5 条管线无残骸，事件绑定体内联 helpers）", () => {
    const events = fs.readFileSync(
      path.resolve(__dirname, "../scaffold/events.ts"),
      "utf8",
    );
    expect(events, "内核构建函数应已删除").not.toContain("buildCoreEngineLines");
    expect(events, "内核产物名应已删除").not.toContain("coreInlineScript");
    expect(events, "execAction 恢复内联定义").toContain("function execAction(");
    for (const file of [
      "../engine.ts",
      "../scaffold/static-html.ts",
      "../scaffold/vue.ts",
      "../scaffold/react.ts",
      "../scaffold/angular.ts",
    ] as const) {
      const src = fs.readFileSync(path.resolve(__dirname, file), "utf8");
      expect(src, `${file} 不该再注入动作引擎内核`).not.toContain("action-engine.js");
      expect(src, `${file} 不该再有内核注入变量`).not.toContain("coreInlineScript");
    }
  });
});
