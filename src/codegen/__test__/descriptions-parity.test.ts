import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { resolveDescriptionsStyle } from "../../editor/data/tableStyle";
import { resolveDescriptionItems } from "../../editor/data/tableData";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "descriptions", name: "d",
    transform: createDefaultTransform({ x: 0, y: 0, width: 460, height: 260 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { layout: "horizontal", items: JSON.stringify([{ label: "名称", value: "A" }]), ...config },
  };
  return getCodegen("descriptions")!(comp, sink as never);
};

const cellsOf = (html: string) =>
  [...html.matchAll(/<div style="padding:[\d.]+px [\d.]+px[^"]*">([^<]*)<\/div>/g)].map((m) => m[1]);

describe("描述列表新增 5 项能力（2026-10-06，全部默认 = 老行为）", () => {
  test("① 空态：静态配不出空（回落默认项），接口空数组才出空态块", () => {
    /**
     * ⚠️ 事实澄清（写这条时才发现的）：**静态模式永远为空不了** ——
     * `resolveDescriptionItems` 在解析出 0 条时会回落 `DEFAULT_DESCRIPTION_ITEMS`
     * （产品名称/版本/技术栈/许可）。所以 `items: "[]"` 拿到的是 4 条默认项，不是空。
     * → 空态的实际生效场景是**接口模式返回空数组**（以及运行时 `collect()` 拿到空）。
     * 这里两条都锁住，避免以后有人以为静态也能空。
     */
    const bare = render({ items: "[]" });
    expect(bare, "静态 items=[] 应回落默认项，而不是变空").toContain("许可");
    expect(bare, "默认（未配 emptyText）时即使有空态分支也不出文案").not.toContain("还没有数据");

    // 空态只在**接口模式**的运行时脚本里生效：静态 items 永远非空 → 分支不触发、
    // 文案也不该被烘进静态产物（烘进去就是死代码）。
    const withText = render({ items: "[]", emptyText: "还没有数据" });
    expect(withText, "静态走默认项，不该渲染空态块").not.toContain("还没有数据");

    // 但接口模式的运行时脚本必须真的判空 + 带上空态变量
    const SRC = fs.readFileSync(path.resolve(__dirname, "../components/descriptions.ts"), "utf8");
    expect(SRC, "运行时应有空数据分支").toContain("items.length === 0");
    expect(SRC, "运行时应有 emptyText 变量").toContain("EMPTY_TEXT");
    expect(SRC, "解析层应能把 emptyText 烘进运行时变量").toContain("var EMPTY_TEXT = ${JSON.stringify(s.emptyText)}");

    // 编辑区同样要判空（编辑区是静态数据，但接口模式在画布上也会拿到空数组）
    const RENDERER = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/DescriptionsRenderer.tsx"),
      "utf8",
    );
    expect(RENDERER, "编辑区也应判空出空态").toContain("items.length === 0 && s.emptyText");
  });

  test("② 单元格内边距可配（默认 10/6 = 原写死值）", () => {
    const d = resolveDescriptionsStyle({});
    expect(d.padX, "默认 padX = 10（= 原 '6px 10px' 横向）").toBe(10);
    expect(d.padY, "默认 padY = 6（= 原 '6px 10px' 纵向）").toBe(6);
    const custom = resolveDescriptionsStyle({ padX: 20, padY: 12 });
    expect(custom.padX).toBe(20);
    expect(custom.padY).toBe(12);
    // 产物真的用上了
    expect(render({ padX: 20, padY: 12 })).toContain("padding:12px 20px");
    // 默认值产物仍是老样子
    expect(render({})).toContain("padding:6px 10px");
  });

  test("③ 标题间距可配（默认 8 = 原写死值）", () => {
    expect(resolveDescriptionsStyle({}).titleGap).toBe(8);
    expect(render({ title: "T", titleGap: 20 })).toContain("margin-bottom:20px");
    expect(render({ title: "T" })).toContain("margin-bottom:8px");
  });

  test("④ 值可换行：关 = nowrap+ellipsis（老行为），开 = pre-wrap", () => {
    expect(resolveDescriptionsStyle({}).valueWrap, "默认关 = 老行为").toBe(false);
    const off = render({});
    expect(off, "默认应保持省略号截断").toContain("text-overflow:ellipsis");
    const on = render({ valueWrap: true });
    expect(on, "开启后值格应允许换行").toContain("white-space:pre-wrap");
    /**
     * ⚠️ 不能断言「整个产物不含 ellipsis」—— **标签格仍保持单行**是有意的：
     * 标签通常短，截断即可；换行只放开给值格。所以只查值格那一段。
     */
    const valueCell = on.match(/<div style="padding:6px 10px[^"]*white-space:pre-wrap[^"]*">/);
    expect(valueCell, "开启后应至少有一格用 pre-wrap（值格）").toBeTruthy();
  });

  test("⑤ 只显示标签 / 只显示值：轨道数随之变化（否则错位）", () => {
    expect(resolveDescriptionsStyle({}).show, "默认都显示").toBe("both");
    // 2 列 → 4 条轨道 → 1 条数据补到 2 条 = 4 格（末尾两个是补位空格）
    expect(cellsOf(render({})), "默认：标签/值交替 + 补位").toEqual(["名称", "A", "", "—"]);

    const onlyLabel = render({ show: "label" });
    // 每条只 1 格 → 2 条 = 2 格（无值格、无补位空格）
    expect(cellsOf(onlyLabel), "只显示标签 → 每条只 1 格").toEqual(["名称", ""]);
    // 轨道数从 2 变 1：网格不该还是双轨
    expect(onlyLabel, "只显示标签时网格应为单轨").toContain("repeat(2, minmax(0,1fr))");
    expect(onlyLabel, "不该残留双轨模板").not.toContain("minmax(0,1fr) minmax(0,2fr)");

    const onlyValue = render({ show: "value" });
    expect(cellsOf(onlyValue), "只显示值 → 每条只 1 格").toEqual(["A", "—"]);
    expect(onlyValue, "只显示值时网格应为单轨").toContain("repeat(2, minmax(0,2fr))");
  });

  test("⑤-b 标签后缀", () => {
    expect(resolveDescriptionsStyle({}).labelSuffix, "默认不加").toBe("");
    expect(render({ labelSuffix: "：" }), "应追加后缀").toContain("名称：");
    expect(render({}), "默认不加后缀").toContain(">名称<");
  });

  test("⑥ 逐条配色：配了就生效，不配就跟随全局（老行为）", () => {
    const items = [
      { label: "普通", value: "跟随全局" },
      { label: "高亮", value: "红色", color: "#ff0000", bg: "#111111" },
    ];
    const html = render({ items: JSON.stringify(items) });
    // 逐条色真的进了产物
    expect(html, "逐条值色应生效").toContain("#ff0000");
    expect(html, "逐条底色应生效").toContain("#111111");
    // 没配的那条仍用全局色
    expect(html, "未配的条目应继续用全局值色").toContain("rgba(255,255,255,0.85)");
  });

  test("逐条配色：空串视作「没配」（不回落成脏值）", () => {
    const items = [{ label: "A", value: "1", color: "  ", bg: "" }];
    const parsed = resolveDescriptionItems({ config: { items: JSON.stringify(items) } });
    expect(parsed[0].color, "空白串应视作未配置").toBeUndefined();
    expect(parsed[0].bg).toBeUndefined();
  });

  test("诊断：新增字段不该把老配置的诊断打坏", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../editor/registerTableComponents.ts"),
      "utf8",
    );
    // 锚点用 type: "descriptions"（不是 key:—— 那个锚点会切错段，实测踩过）
    const seg = SRC.slice(SRC.indexOf('type: "descriptions"'), SRC.indexOf("// ───", SRC.indexOf('type: "descriptions"')));
    for (const k of ["emptyText", "padX", "padY", "titleGap", "valueWrap", "labelSuffix", "show", "vAlign"]) {
      expect(seg, `面板应暴露 ${k}`).toContain(`key: "${k}"`);
    }
    // 逐条配色的三个子字段
    expect(seg, "子字段应有逐条值色").toContain('key: "color"');
    expect(seg, "子字段应有逐条标签色").toContain('key: "labelColor"');
    expect(seg, "子字段应有逐条底色").toContain('key: "bg"');
  });

  test("运行时脚本也带上新变量（接口模式不能缺）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../components/descriptions.ts"),
      "utf8",
    );
    for (const v of ["EMPTY_TEXT", "VALUE_WRAP", "LABEL_SUFFIX", "SHOW", "WANT_LABEL", "TRACKS", "PAD", "VALIGN"]) {
      expect(SRC, `运行时应有 ${v}`).toContain(v);
    }
    // 接口模式也要带逐条配色
    expect(SRC, "collect() 应带出逐条 color").toContain("it.color");
  });

  test("⑦ 水平布局「间距」真实生效（A-1 修复：此前水平布局 gap 根本不出现）", () => {
    expect(resolveDescriptionsStyle({}).gap, "默认 0 → 零回归").toBe(0);
    // 默认（gap=0）时水平网格也应带上 gap:0px 声明（不再是「压根没有 gap 属性」）
    expect(render({}), "默认水平网格应声明 gap:0px").toContain("gap:0px");
    // 设了 gap 就真进水平网格
    expect(render({ gap: 16 }), "水平布局 gap 应注入到网格容器").toContain("gap:16px");
  });

  test("⑧ 标题内缩跟随 padX（A-3/B 修复：此前硬编码 0 4px，无法贴边）", () => {
    // 默认 padX=10 → 标题 padding:0 10px（与首格内容对齐）
    expect(render({ title: "T" }), "默认标题应 padding:0 10px").toContain("padding:0 10px");
    // 改 padX=20 → 标题 padding:0 20px；padX=0 时即贴边（修 B 拖框内容流边距）
    expect(render({ title: "T", padX: 20 }), "标题内缩应跟随 padX").toContain("padding:0 20px");
  });

  test("⑨ 编辑区与发布端同口径（防两端漂移：水平 gap + 标题 padX）", () => {
    const RENDERER = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/DescriptionsRenderer.tsx"),
      "utf8",
    );
    expect(RENDERER, "编辑区水平网格应带 gap").toContain('gap: `${s.gap}px`');
    expect(RENDERER, "编辑区标题内缩应跟随 padX").toContain('padding: `0 ${s.padX}px`');
  });

  test("⑩ 内容填满外层（修：内容到边框一大截空白）", () => {
    const html = render({});
    // 静态（编译期）水平网格应带 flex:1;min-height:0 填满外层剩余高度
    expect(html, "水平网格应 flex:1;min-height:0 填满外层").toContain("flex:1;min-height:0");
    const RENDERER = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/DescriptionsRenderer.tsx"),
      "utf8",
    );
    expect(RENDERER, "编辑区内容容器应 flex:1").toContain("flex: 1");
    expect(RENDERER, "编辑区内容容器应 minHeight:0").toContain("minHeight: 0");
  });

  test("⑪ 垂直对齐：默认居中（center，整块居中、行自然高度，修 #32 stretch 拉伸）；可选顶/底（vAlign 属性）", () => {
    expect(resolveDescriptionsStyle({}).vAlign, "默认居中 = center").toBe("center");
    // 默认（center）→ 编译期水平网格带 align-content:center
    expect(render({}), "默认水平网格应 align-content:center").toContain("align-content:center");
    // 纵向容器同样带
    expect(render({ layout: "vertical" }), "纵向容器应 align-content:center").toContain("align-content:center");
    // 可选顶 / 底 → 两端注入对应值
    expect(render({ vAlign: "top" }), "可选顶").toContain("align-content:flex-start");
    expect(render({ vAlign: "bottom" }), "可选底").toContain("align-content:flex-end");
    const RENDERER = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/DescriptionsRenderer.tsx"),
      "utf8",
    );
    expect(RENDERER, "编辑区应消费 vAlign").toContain("alignContent: s.vAlign");
  });
});
