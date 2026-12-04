import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { DataModeHint } from "../components/DataModeHint";
import { describeDataMode } from "../data/apiMode";

/**
 * 画布「数据源可达性提示」（P0-1）契约锁。
 *
 * 锁三件事：
 * 1. DataModeHint 的渲染行为（warn/ok 两态、双通道符号、detail 呈现）；
 * 2. 画布包裹层 EditorCanvasComponent 真的接了 describeDataMode + DataModeHint
 *    （口径与属性栏 diagnose 同源，且覆盖全部数据型组件，不逐渲染器接线）；
 * 3. 提示条挂设计盒下方、预览态不渲染（保持发布观感）。
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("DataModeHint：提示条渲染", () => {
  test("warn 态：! 前缀 + 文案 + detail 全登场", () => {
    const hint = describeDataMode({ dataMode: "api", apiUrl: "", apiPath: "" })!;
    expect(hint.level).toBe("warn");
    const html = renderToStaticMarkup(<DataModeHint hint={hint} />);
    expect(html).toContain(">!<");
    expect(html).toContain(hint.text);
    expect(html).toContain(`（${hint.detail}）`);
  });

  test("ok 态：i 前缀、无 warn 底色", () => {
    const hint = describeDataMode({ dataMode: "api", apiUrl: "https://x/api" })!;
    expect(hint.level).toBe("ok");
    const html = renderToStaticMarkup(<DataModeHint hint={hint} />);
    expect(html).toContain(">i<");
    expect(html).toContain(hint.text);
  });

  test("绑定全局数据源：文案说清「自带配置暂不生效」", () => {
    const hint = describeDataMode({ dataSourceId: "ds1" })!;
    const html = renderToStaticMarkup(<DataModeHint hint={hint} />);
    expect(html).toContain("暂不生效");
  });
});

describe("契约锁：画布包裹层统一渲染提示", () => {
  const canvas = read("src/editor/canvas/EditorCanvasComponent.tsx");

  test("接线 describeDataMode + DataModeHint（口径与属性栏 diagnose 同源）", () => {
    expect(canvas).toContain("describeDataMode(cfg, boundSource)");
    expect(canvas).toContain("<DataModeHint hint={dataHint} />");
    // boundSource 从 editorStore.dataSources 现查（绑定后源被改 → 提示实时跟随）
    expect(canvas).toContain("boundSourceFromList(dataSources, dsId)");
  });

  test("提示条挂设计盒下方、预览态不渲染、不挡画布操作", () => {
    expect(canvas).toContain('top: "100%"');
    expect(canvas).toContain("{!previewMode && dataHint && (");
    expect(canvas).toContain('pointerEvents: "none"');
  });
});

describe("契约锁：编辑态事件试跑（P0-2）", () => {
  const canvas = read("src/editor/canvas/EditorCanvasComponent.tsx");
  const hud = read("src/editor/canvas/EditorCanvas/CanvasFloatingHud.tsx");
  const index = read("src/editor/canvas/EditorCanvas/index.tsx");

  test("Alt+点击放行树节点（node-click 派发不被捕获阶段拦截）", () => {
    // 编辑态默认拦截树节点点击改为「选中+定位」；Alt 是试跑逃生口
    expect(canvas).toContain("if (previewMode || e.altKey) return;");
  });

  test("Alt+点击/双击补派发组件级 onClick/onDblClick（与预览态同口径）", () => {
    expect(canvas).toContain('if (e.altKey) {');
    expect(canvas).toContain('emitComponentEvent(component.id, "onClick"');
    expect(canvas).toContain('emitComponentEvent(component.id, "onDblClick"');
    expect(canvas).toContain("onDoubleClick={previewMode ? (effectiveInteractive ? handlePreviewDblClick : undefined) : handleEditDblClick}");
  });

  test("HUD 有试跑提示（有事件绑定时才出现）", () => {
    expect(hud).toContain("editor:CanvasFloatingHud.t_6");
    expect(hud).toContain("hasEventBindings");
    expect(index).toContain("hasEventBindings={eventBindings.length > 0}");
  });
});

describe("契约锁：事件执行反馈浮层（P1-3）", () => {
  test("画布挂载 EventExecutionOverlay", () => {
    const index = read("src/editor/canvas/EditorCanvas/index.tsx");
    expect(index).toContain("<EventExecutionOverlay />");
  });
});
