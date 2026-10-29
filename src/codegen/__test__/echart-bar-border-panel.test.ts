/**
 * 柱状图属性栏「外框描边三件套」契约锁（2026-10-27）
 *
 * 背景（用户报障根因）：showBorder / borderWidth / borderColor 这三个 key，
 * 编辑区 BarChartRenderer 与发布端 codegen **一直都在消费**，但 configSchema 从未暴露
 * → 面板上根本看不到「外框描边」这个功能 → 用户报「柱状图属性栏功能太少」。
 * 本锁把三件事钉死：
 *  1. 面板暴露：schema 里有这三个字段，类型/分组正确；
 *  2. 条件显隐：宽度/颜色子项仅在 showBorder === true 时出现
 *     （沿用仓库既有范式：表格 borderEnabled + hidden 同款写法）；
 *  3. 诚实性：三个字段真能改变发布端产物（不是「配了没反应」的假控件），
 *     且编辑区与发布端消费同一组 key（两端同源）。
 *
 * 另锁「老实例零回归」：codegen 取 component.config 原始值、不 merge defaultConfig
 * → 新增 defaultConfig 键不会改动任何既有实例的产物字节。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { echartsCodegen } from "../components/echarts";
import { componentRegistry } from "../../editor/registryCore";
import { registerChartComponents } from "../../editor/registerChartComponents";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";
import type { CodegenContext } from "../types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { PALETTE } from "../../editor/renderers/echarts/echartsCore";

const SRC = {
  codegen: fs.readFileSync(path.resolve(__dirname, "../components/echarts.ts"), "utf8"),
  renderer: fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/echarts/BarChartRenderer.tsx"), "utf8"),
};

beforeAll(() => {
  registerChartComponents();
  // codegen 的 uid 用 Math.random —— 不钉死就无法做「同配置两次渲染必须逐字相同」的比对
  // （否则 uid 差异会让「产物必变」断言假绿：根本没证明配置真的生效）。
  Math.random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
});

let seed = 42;

const mkCtx = (type: string, config: Record<string, unknown>): CodegenContext => {
  const comp: SceneComponent = {
    id: "c1", type, name: "图表",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config,
    children: [], parentId: null,
  };
  const scene: SceneDSL = {
    id: "s", name: "S", status: "draft", tags: [], metadata: {},
    createdAt: 0, updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    views: [{ id: "v1", name: "D", components: [comp], layers: [] }],
  };
  return {
    view: scene.views![0]!, canvasConfig: scene.canvasConfig!, scene, preview: true,
    componentMap: new Map(scene.views![0]!.components.map((c) => [c.id, c])),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  };
};

const runtimeOf = (type: string, config: Record<string, unknown>): string => {
  const ctx = mkCtx(type, config);
  seed = 42; // 重置随机序列：同配置两次渲染必须逐字相同
  echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
  return ctx.pageScripts.join("\n");
};

/** runtime 是 27 个 chart 分支共用的大函数 —— 负向断言先切出目标分支 */
const branchOf = (runtime: string, from: string, to: string): string => {
  const a = runtime.indexOf(from);
  const b = runtime.indexOf(to, a);
  expect(a, `分支 ${from} 不在 runtime 中`).toBeGreaterThan(-1);
  expect(b, `分支终点 ${to} 不在 runtime 中`).toBeGreaterThan(a);
  return runtime.slice(a, b);
};

const barDef = () => {
  const d = componentRegistry.get("echart-bar");
  expect(d, "echart-bar 未注册").toBeTruthy();
  return d!;
};

const fieldOf = (key: string) => {
  const f = (barDef().configSchema ?? []).find((x) => x.key === key);
  expect(f, `面板缺少字段 ${key}`).toBeTruthy();
  return f!;
};

describe("柱状图属性栏：外框描边三件套已暴露", () => {
  test("① 面板暴露 showBorder / borderWidth / borderColor（类型 + 分组正确）", () => {
    const sb = fieldOf("showBorder");
    expect(sb.type).toBe("toggle");
    expect(sb.group).toBe("视觉样式");

    const bw = fieldOf("borderWidth");
    expect(bw.type).toBe("number");
    expect(bw.group).toBe("视觉样式");

    const bc = fieldOf("borderColor");
    expect(bc.type).toBe("color");
    expect(bc.group).toBe("视觉样式");
  });

  test("② 条件显隐：宽度/颜色仅在 showBorder === true 时出现", () => {
    for (const key of ["borderWidth", "borderColor"]) {
      const f = fieldOf(key);
      expect(f.hidden, `${key} 缺 hidden 条件显隐`).toBeTruthy();
      // 开启 → 显示
      expect(f.hidden?.({ showBorder: true })).toBe(false);
      // 关闭 / 未配置 → 隐藏（老实例 config 无此键也不该冒出无关项）
      expect(f.hidden?.({ showBorder: false })).toBe(true);
      expect(f.hidden?.({})).toBe(true);
    }
  });

  test("③ 两端同源：编辑区渲染器与发布端 codegen 消费同一组 key", () => {
    expect(SRC.renderer).toContain("config.showBorder");
    expect(SRC.renderer).toContain("config.borderWidth");
    expect(SRC.renderer).toContain("config.borderColor");
    expect(SRC.codegen).toContain("cfg.showBorder");
    expect(SRC.codegen).toContain("cfg.borderWidth");
    expect(SRC.codegen).toContain("cfg.borderColor");
  });

  test("④ 诚实性：三个字段真能改变发布端产物（不是假控件）", () => {
    const off = runtimeOf("echart-bar", { showBorder: false, borderWidth: 14, borderColor: "#00c1de" });
    const on = runtimeOf("echart-bar", { showBorder: true, borderWidth: 14, borderColor: "#00c1de" });
    // 同配置两次渲染必须逐字相同（uid 已钉死）——否则下面「产物必变」全是噪音
    expect(runtimeOf("echart-bar", { showBorder: true, borderWidth: 14, borderColor: "#00c1de" })).toBe(on);
    expect(on, "开启描边后产物必须变").not.toBe(off);

    // 改宽度 → 产物变
    expect(runtimeOf("echart-bar", { showBorder: true, borderWidth: 8, borderColor: "#00c1de" })).not.toBe(on);
    // 改颜色 → 产物变
    expect(runtimeOf("echart-bar", { showBorder: true, borderWidth: 14, borderColor: "#ff0000" })).not.toBe(on);

    // 配置真被烘进产物 cfg（不只是「某处文本不同」的弱证明）
    expect(on).toContain('"showBorder":true');
    expect(on).toContain('"borderWidth":14');
    expect(on).toContain('"borderColor":"#00c1de"');

    // 描边分支真实存在且消费两个子项
    const branch = branchOf(on, 'case "echart-bar"', 'case "echart-line-stacked"');
    expect(branch).toContain("if (showBorderB) {");
    expect(branch).toContain('barWidth: borderWidthB + "px"');
    expect(branch).toContain("borderColor: borderColorB");
  });

  test("⑤ defaultConfig 与两端代码内兜底完全一致（预览 ≡ 产物）", () => {
    const dc = barDef().defaultConfig as Record<string, unknown>;
    expect(dc.showBorder).toBe(false);
    expect(dc.borderWidth).toBe(14);
    expect(dc.borderColor).toBe("#00c1de");
    // 编辑区兜底 PALETTE.primary === 发布端兜底 "#00c1de" → 两端默认值天然对齐
    expect(PALETTE.primary).toBe(dc.borderColor);
  });

  test("⑥ 老实例零回归：codegen 不 merge defaultConfig（老实例产物字节不变）", () => {
    // codegen 取组件原始 config → 新增 defaultConfig 键不会渗进既有实例的产物
    expect(SRC.codegen).toContain("const c = component.config;");
    expect(SRC.codegen).not.toContain("defaultConfig");

    // 老实例（config 无这三键）与「显式写默认值」实例的 runtime 只差 cfg 字面量，逻辑完全一致
    const stripCfg = (rt: string) => rt.replace(/var cfg = [\s\S]*?;\n/, "var cfg = /*CFG*/;\n");
    const legacy = runtimeOf("echart-bar", {});
    const withDefaults = runtimeOf("echart-bar", { showBorder: false, borderWidth: 14, borderColor: "#00c1de" });
    expect(stripCfg(legacy)).toBe(stripCfg(withDefaults));
  });
});
