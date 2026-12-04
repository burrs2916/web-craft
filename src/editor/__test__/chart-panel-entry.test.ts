/**
 * 图表组件组「面板入口可达性」契约锁（2026-10-30）
 *
 * 起因（实测缺陷，不是理论担心）：仪表盘三件套的 value(当前值) / min / max / unit(单位) /
 * gaugeName(仪表名称) 五个键挂在 group「数据源」。属性栏对「数据源」组的判据是**整组过滤**
 * （`shouldHidePropertyField`，产品决策：数据接入统一走 API 面板），而 API 面板只认领
 * dataMode / dataSourceId / api* / chartApiMapper 这几类**取数键**。于是这五个键
 * 既不在属性栏、也不在 API 面板 —— 渲染器（GaugeChartRenderer）与发布端（codegen gauge 分支）
 * 两端都在真读它们，唯独没有任何控件：用户把仪表盘拖上画布后**改不了它的读数**。
 *
 * 这类缺陷的隐蔽之处在于：柱状图规格 C 条（两端源码锁）照样绿 —— 它锁的是「面板声明的键
 * 两端有没有真读」，从不问「面板有没有真发」。本文件补的正是缺的那一半：
 *  **凡该被用户改到的键，必须至少有一个 UI 入口真发**（属性栏渲染 或 API 配置面板渲染）。
 *
 * 三组锁：
 *  A. 全图表入口可达性（族级，逐字段判）—— 新图新增字段忘挑组名，这里当场红。
 *  B. 仪表盘读数五键的回归锁 + 真实属性栏 DOM 实测（面板里看不到 = 红）。
 *  C. 映射面板的形状诚实性：每种形状**在未拉取接口数据前**就要问出本形状的必填角色，
 *     且不串问别的形状的问题（桑基不许问饼图的「用哪几列」）。
 */
import { describe, test, expect, vi, beforeAll } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { createDefaultTransform } from "../../types/editor";
import type { ConfigField } from "../../types/editor";

vi.mock("../../store/editorStore", () => {
  const fake = { current: {} as Record<string, unknown> };
  const api = {
    getState: () => fake.current,
    getInitialState: () => fake.current,
    setState: (patch: Record<string, unknown>) => { Object.assign(fake.current, patch); },
    subscribe: () => () => {},
  };
  const useEditorStore = (sel?: (s: Record<string, unknown>) => unknown) =>
    sel ? sel(api.getInitialState()) : api.getInitialState();
  (useEditorStore as unknown as Record<string, unknown>).getState = api.getState;
  (useEditorStore as unknown as Record<string, unknown>).setState = api.setState;
  (useEditorStore as unknown as Record<string, unknown>).subscribe = api.subscribe;
  return { useEditorStore, useEditorActions: () => ({}) };
});

const TRANSFORM = { ...createDefaultTransform(), width: 400, height: 300 };
const PANEL_SRC_PATH = path.resolve(__dirname, "../panels/EditorPropertyPanel/ComponentConfigPanel.tsx");
const API_PANEL_SRC_PATH = path.resolve(__dirname, "../panels/EditorApiConfigPanel/ComponentApiSection.tsx");

let renderPropertyPanel: (type: string, patch?: Record<string, unknown>) => string;
let renderApiPanel: (type: string, patch?: Record<string, unknown>) => string;
let registryRef: { get: (t: string) => { configSchema?: ConfigField[]; defaultConfig?: Record<string, unknown> } | undefined; getAll: () => { type: string }[] };
let shouldHideRef: (f: ConfigField) => boolean;

beforeAll(async () => {
  const { registerChartComponents } = await import("../registerChartComponents");
  const { registerFormComponents } = await import("../registerFormComponents");
  const { registerBasicComponents } = await import("../registerBasicComponents");
  const registry = await import("../registryCore");
  const { shouldHidePropertyField } = await import("../panels/EditorPropertyPanel/ComponentConfigPanel");
  const { useEditorStore } = await import("../../store/editorStore");
  const { EditorPropertyPanelContent } = await import("../panels/EditorPropertyPanel");
  const { ComponentApiSection } = await import("../panels/EditorApiConfigPanel/ComponentApiSection");
  registerChartComponents();
  registerFormComponents();
  registerBasicComponents();
  registryRef = registry.componentRegistry as unknown as typeof registryRef;
  shouldHideRef = shouldHidePropertyField;

  const makeComp = (type: string, patch: Record<string, unknown>) => {
    const def = registryRef.get(type);
    if (!def) throw new Error(`组件未注册：${type}`);
    return {
      id: "c1", type, name: type,
      config: { ...(def.defaultConfig ?? {}), ...patch },
      transform: TRANSFORM, visible: true, locked: false, zIndex: 0, layerId: "l1", parentId: null,
    };
  };
  const inject = (comp: unknown) => {
    (useEditorStore as unknown as { setState: (p: unknown) => void }).setState({
      components: [comp],
      layers: [{ id: "l1", name: "图层", visible: true, locked: false, opacity: 1, parentId: null, children: ["c1"], order: 0, expanded: true, type: "layer" }],
      selection: { selectedIds: ["c1"], hoveredId: null, isMultiSelect: false },
      activeBreakpoint: "desktop",
      maxHistory: 50,
      eventBindings: [],
      dataSources: [],
      apiConfig: { baseUrl: "https://api.example.com", authEnabled: false, defaultHeaders: {}, timeout: 10000 },
      updateComponentConfig: () => {},
    });
  };
  renderPropertyPanel = (type, patch = {}) => {
    inject(makeComp(type, patch));
    return renderToStaticMarkup(React.createElement(EditorPropertyPanelContent as React.ComponentType));
  };
  renderApiPanel = (type, patch = {}) => {
    inject(makeComp(type, patch));
    return renderToStaticMarkup(React.createElement(ComponentApiSection as React.ComponentType<{ componentId: string }>, { componentId: "c1" }));
  };
}, 180_000);

const chartTypes = () =>
  registryRef.getAll().map((d) => d.type).filter((t) => t.startsWith("echart-")).sort();

/** 属性栏对「数据源」组的整组过滤判据 —— 用面板导出的真源，不许在测试里手抄条件 */
const hiddenInPropertyPanel = (f: ConfigField) => shouldHideRef(f);

/**
 * API 配置面板（ComponentApiSection）真正渲染的键。分三类，判据逐条来自该文件源码：
 *  ① 取数骨架：数据来源档位 / 全局源绑定 / 数据字段 / 接口方式与地址 / 数据取用与轮询 /
 *     高级请求 / 认证三级 / 表格列识别与行过滤 / 图表接口映射；
 *  ② 「接口字段映射」通用区：group 数据源 + type text + key 以 api 开头（源码里就是这条 filter）。
 * 新增类别时两边要一起改 —— A 组锁会抓住「面板加了字段、两个面板都不认」的漏挂。
 */
const API_PANEL_KEYS = new Set([
  "dataMode", "dataSourceId", "field", "dataField", "authEnabled",
  "apiUrl", "apiMethod", "apiDataPath", "apiInterval", "apiHeaders", "apiBody",
  "apiColumns", "rowFilters", "chartApiMapper",
]);
/** 有意不给 UI 入口的键 → 必须在这里写明理由；未登记的键一旦不可达，A 组直接红 */
const INTENTIONALLY_NO_ENTRY: Record<string, string> = {
  // 全局数据源管道的静态兜底槽：图表的数据编辑一律走「数据」组的结构化编辑器
  // （series-values / category-values / matrix / tree-editor / list-editor），
  // 再把一个裸 JSON 框放上面就是柱状图规格第 5 条禁止的东西。
  staticData: "全局数据源管道的存储槽，数据编辑由「数据」组结构化编辑器承担",
};

function entryOf(f: ConfigField): "属性栏" | "API面板" | "无" {
  if (!hiddenInPropertyPanel(f)) return "属性栏";
  if (API_PANEL_KEYS.has(String(f.key))) return "API面板";
  if (f.group === "数据源" && f.type === "text" && String(f.key).startsWith("api")) return "API面板";
  return "无";
}

describe("A. 图表族入口可达性：两端要读的键，必须至少有一个 UI 入口", () => {
  test("① 28 个图表的每个 schema 字段都能在属性栏或 API 面板里被改到", () => {
    const unreachable: string[] = [];
    for (const type of chartTypes()) {
      for (const f of registryRef.get(type)?.configSchema ?? []) {
        if (entryOf(f) !== "无") continue;
        if (INTENTIONALLY_NO_ENTRY[String(f.key)]) continue;
        unreachable.push(`${type}.${String(f.key)}（label「${String(f.label)}」/ 组「${String(f.group)}」/ 类型 ${String(f.type)}）`);
      }
    }
    expect(unreachable, "以下字段没有任何 UI 入口（假控件的反面：真能力、死入口）：\n" + unreachable.join("\n")).toEqual([]);
  });

  test("② 例外表本身必须最小化：只允许 staticData，且它确实是被过滤的取数槽", () => {
    expect(Object.keys(INTENTIONALLY_NO_ENTRY)).toEqual(["staticData"]);
    for (const type of chartTypes()) {
      const f = (registryRef.get(type)?.configSchema ?? []).find((x) => x.key === "staticData");
      if (!f) continue;
      expect(hiddenInPropertyPanel(f), `${type}.staticData 已不再被属性栏过滤 → 例外表该删`);
      expect(f.group, `${type}.staticData 不在「数据源」组 → 例外表该删`).toBe("数据源");
    }
  });

  test("③ 面板真过滤「数据源」组（锁的是本锁判据的地基，面板放宽了这里先红）", () => {
    const panelSrc = fs.readFileSync(PANEL_SRC_PATH, "utf8");
    expect(panelSrc).toContain("DATA_SOURCE_GROUP_NAMES.has(field.group ?? '') && field.type !== 'list-editor'");
    // 反证：图表族仍有一批字段确实落在被过滤的组（说明本锁不是空跑）
    const filtered = chartTypes().flatMap((t) =>
      (registryRef.get(t)?.configSchema ?? []).filter((f) => hiddenInPropertyPanel(f)).map((f) => `${t}.${String(f.key)}`),
    );
    expect(filtered.length, "一个被过滤字段都没有 → A 组锁已经空跑").toBeGreaterThan(100);
  });
});

describe("B. 仪表盘读数五键：从「数据源」组迁出后的回归锁", () => {
  const GAUGES = ["echart-gauge-basic", "echart-gauge-progress", "echart-gauge-percent"];
  const CONTENT_KEYS = ["value", "min", "max", "unit", "gaugeName"];

  test("① 五个键都不再挂在被整组过滤的「数据源」组，且组名在面板默认可见白名单内", () => {
    const panelSrc = fs.readFileSync(PANEL_SRC_PATH, "utf8");
    const start = panelSrc.indexOf("const PRIORITY_GROUPS = new Set([");
    expect(start, "面板 PRIORITY_GROUPS 找不到（面板结构变了？同步更新本锁）").toBeGreaterThan(-1);
    // 分组名已 i18n 化：先把 i18n.t("editor:X.y") 解析回 zh 词表值，再收集字面量
    let body = panelSrc.slice(start, panelSrc.indexOf("]);", start));
    const zhBook = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../../locales/zh-CN/editor.json"), "utf8"),
    ) as Record<string, Record<string, string>>;
    body = body.replace(/i18n\.t\("([^"]+)"\)/g, (_m, key: string) => {
      const [file, sub] = key.split(":")[1].split(".");
      return `'${zhBook[file]?.[sub] ?? key}'`;
    });
    const PRIORITY = new Set([...body.matchAll(/'([^']+)'|"([^"]+)"/g)].map((m) => m[1] ?? m[2] ?? ""));
    for (const type of GAUGES) {
      const schema = registryRef.get(type)?.configSchema ?? [];
      for (const key of CONTENT_KEYS) {
        const f = schema.find((x) => x.key === key);
        expect(f, `${type} 少了内容键 ${key}（不许改名，改名=历史实例读数丢失）`).toBeTruthy();
        expect(hiddenInPropertyPanel(f!), `${type}.${key} 又被塞回「数据源」组 → 属性栏整组过滤，用户改不到`).toBe(false);
        expect(PRIORITY.has(String(f!.group)), `${type}.${key} 的组「${String(f!.group)}」不在白名单 → 默认折叠等于没加`).toBe(true);
        expect(entryOf(f!)).toBe("属性栏");
      }
    }
  });

  test("② 真实属性栏 DOM 里五个控件都在（不是只在 schema 里声明）", () => {
    for (const type of GAUGES) {
      const html = renderPropertyPanel(type);
      const unitLabel = type === "echart-gauge-percent" ? "单位后缀" : "单位";
      for (const t of ["当前值", "最小值", "最大值", unitLabel, "仪表名称"]) {
        expect(html, `${type} 属性栏看不到「${t}」`).toContain(t);
      }
    }
  });

  test("③ 键名与默认值一字未改（零迁移）：defaultConfig 仍带这五个键", () => {
    for (const type of GAUGES) {
      const dc = registryRef.get(type)?.defaultConfig ?? {};
      for (const key of CONTENT_KEYS) expect(key in dc, `${type}.defaultConfig 丢了 ${key}`).toBe(true);
    }
    // 迁组不得顺带改语义：realtime 档仍隐藏「当前值」（读数由设备字段接管，留着就是假控件）
    const vf = (registryRef.get("echart-gauge-basic")?.configSchema ?? []).find((x) => x.key === "value")!;
    expect((vf.hidden! as (c: Record<string, unknown>) => boolean)({ dataMode: "realtime" })).toBe(true);
    expect((vf.hidden! as (c: Record<string, unknown>) => boolean)({ dataMode: "static" })).toBe(false);
  });

  test("④ 两端确实读这五个键（迁组不是把字段挪进无人消费的空组）", () => {
    const renderer = fs.readFileSync(path.resolve(__dirname, "../renderers/echarts/GaugeChartRenderer.tsx"), "utf8");
    const codegen = fs.readFileSync(path.resolve(__dirname, "../../codegen/components/echarts.ts"), "utf8");
    for (const key of CONTENT_KEYS) {
      expect(renderer, `编辑区渲染器没读 config.${key}`).toContain(`config.${key}`);
    }
    for (const probe of ["cfg.min", "cfg.max", "cfg.unit", "cfg.value", "cfg.gaugeName"]) {
      expect(codegen, `发布端没读 ${probe}`).toContain(probe);
    }
  });

  test("⑤ 三兄弟共用同一产出器：同一能力在面板同一位置、同一措辞口径", () => {
    const groupsOf = (t: string) => (registryRef.get(t)?.configSchema ?? []).map((f) => String(f.key));
    const idx = (t: string, k: string) => groupsOf(t).indexOf(k);
    for (const type of GAUGES) {
      // 五键必须连续出现（同一个 gaugeValueFields 展开），不许再散落在视觉样式之间
      const pos = CONTENT_KEYS.map((k) => idx(type, k));
      expect(pos.every((p) => p >= 0), `${type} 缺内容键`).toBe(true);
      expect(Math.max(...pos) - Math.min(...pos), `${type} 读数五键被拆散了`).toBe(CONTENT_KEYS.length - 1);
    }
    const apiPanelSrc = fs.readFileSync(API_PANEL_SRC_PATH, "utf8");
    expect(apiPanelSrc, "API 面板结构变了 → 本文件 API_PANEL_KEYS 需同步").toContain("chart-api-mapper");
  });
});

describe("C. 映射面板形状诚实性：没拉数据也得问对本图的问题", () => {
  test("① 每个形状的代表图：未拉取即问出全部必填角色，且写明本图数据形态", async () => {
    const { CHART_MAP_SHAPES } = await import("../chart/chartMappingShapes");
    const API_PATCH = { dataMode: "api", apiUrl: "https://api.example.com/x" };
    for (const [shape, def] of Object.entries(CHART_MAP_SHAPES)) {
      const type = def.types[0];
      expect(type, `形状 ${shape} 没有对应图表`).toBeTruthy();
      const html = renderApiPanel(type, API_PATCH);
      expect(html, `${type}（${shape}）没渲染映射入口`).toContain("接口数据映射");
      expect(html, `${type} 没交代本图数据形态`).toContain("本图数据形态");
      expect(html, `${type} 数据形态名没出现`).toContain(def.label);
      for (const role of def.roles.filter((r) => r.required)) {
        expect(html, `${type}（${shape}）没问必填角色「${role.label}」`).toContain(role.label);
      }
    }
  });

  test("② 形状之间不串问：本形状之外的必填提问词一个都不许多", async () => {
    const { CHART_MAP_SHAPES } = await import("../chart/chartMappingShapes");
    const API_PATCH = { dataMode: "api", apiUrl: "https://api.example.com/x" };
    const problems: string[] = [];
    for (const [shape, def] of Object.entries(CHART_MAP_SHAPES)) {
      const own = def.roles.map((r) => r.label);
      const html = renderApiPanel(def.types[0]!, API_PATCH);
      for (const [other, otherDef] of Object.entries(CHART_MAP_SHAPES)) {
        if (other === shape) continue;
        for (const r of otherDef.roles) {
          // 文案天然互为子串时不作判据（如「这一列是时间」⊂「这一列是时间 / 日期」）
          if (own.some((o) => o.includes(r.label))) continue;
          if (html.includes(r.label)) problems.push(`${shape} 面板出现了 ${other} 的提问「${r.label}」`);
        }
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("③ 静态模式与非图表组件：连提问都不该出现（还没接接口就问映射 = 假控件）", () => {
    const staticHtml = renderApiPanel("echart-sankey", {});
    expect(staticHtml).not.toContain("接口数据映射");
    expect(staticHtml).not.toContain("流量起点");
    const bound = renderApiPanel("echart-sankey", { dataMode: "api", apiUrl: "https://api.example.com/x", dataSourceId: "ds-1" });
    expect(bound).not.toContain("流量起点");
    const nonChart = renderApiPanel("form-select", { dataMode: "api", apiUrl: "https://api.example.com/x" });
    expect(nonChart).not.toContain("接口数据映射");
    expect(nonChart).not.toContain("本图数据形态");
  });

  test("④ 未拉取时的选列控件必须是禁用/占位态（能问不能答，不许给出可点却无选项的控件）", () => {
    const html = renderApiPanel("echart-candlestick", { dataMode: "api", apiUrl: "https://api.example.com/x" });
    // 必填提问在
    expect(html).toContain("开盘价列");
    // 但没有可点的真下拉：MUI 禁用态带 aria-disabled / disabled
    expect(html).toMatch(/aria-disabled="true"|disabled=""/);
    expect(html).not.toContain("（不用这一项）");
  });
});

describe("D. 结构型图表「连线与节点配色」批次：真实属性栏 DOM 实测（2026-10-30）", () => {
  /** 每张图本批新增的控件文案（面板 label，用户在属性栏里看到的那行字） */
  const BATCH_LABELS: Record<string, string[]> = {
    "echart-tree": ["连线颜色", "连线粗细", "连线弯曲度", "节点颜色"],
    "echart-sankey": ["连线配色", "连线统一色", "连线透明度"],
    "echart-graph": ["连线取色", "连线统一色", "连线粗细", "连线透明度"],
    "echart-parallel": ["维度轴线颜色", "刻度标签颜色", "维度名称颜色"],
    "echart-lines": ["航线透明度", "节点颜色", "节点形状", "底图区域色", "底图边界色", "底图高亮色"],
    "echart-funnel": ["阶段描边宽度", "阶段描边颜色"],
    "echart-sunburst": ["层间描边宽度", "层间描边颜色"],
  };

  test("① 七张图的本批新控件在真实面板 DOM 里都渲染出来了", () => {
    for (const [type, labels] of Object.entries(BATCH_LABELS)) {
      const html = renderPropertyPanel(type);
      for (const t of labels) {
        expect(html, `${type} 属性栏里没有「${t}」控件（schema 声明了却没渲染出来）`).toContain(t);
      }
    }
  }, 120_000);

  test("② 形态不给假控件：树图切到「折线」边形状后弯曲度控件收起（ECharts 折线不吃 curveness）", () => {
    expect(renderPropertyPanel("echart-tree", { edgeShape: "curve" })).toContain("连线弯曲度");
    expect(renderPropertyPanel("echart-tree", { edgeShape: "polyline" })).not.toContain("连线弯曲度");
  }, 120_000);

  test("③ 桑基没有「连线粗细」控件：流带宽度就是流量本身（给了就是和数据抢方向盘）", () => {
    const html = renderPropertyPanel("echart-sankey");
    expect(html).not.toContain("连线粗细");
    const schema = (registryRef.get("echart-sankey")?.configSchema ?? []).map((f) => String(f.key));
    expect(schema).not.toContain("lineWidth");
    expect(schema).toContain("nodeWidth");
  }, 120_000);
});

describe("E. 仪表盘族「文字与刻度」批次：真实属性栏 DOM 实测（2026-10-30）", () => {
  /** 三兄弟共用的本批新控件文案（面板 label = 用户在属性栏里看到的那行字） */
  const GAUGE_TEXT_LABELS = [
    "显示读数", "读数纵向偏移(%)", "读数颜色", "读数字号",
    "显示仪表名称", "名称纵向偏移(%)", "名称颜色", "名称字号",
    "刻度数字", "刻度数字颜色", "刻度数字字号", "刻度数字距环距离(px)",
    "显示分段线", "显示细分刻度",
  ];

  /** 某行 label 之后一小段里有没有 checked —— MUI Switch 的开关状态就在同一行右侧 */
  const switchIsOn = (html: string, label: string): boolean => {
    const at = html.indexOf(label);
    expect(at, `面板里没有「${label}」`).toBeGreaterThan(-1);
    return /checked/.test(html.slice(at, at + 900));
  };

  test("① 三兄弟的本批新控件在真实面板 DOM 里都渲染出来了", () => {
    for (const type of ["echart-gauge-basic", "echart-gauge-progress", "echart-gauge-percent"]) {
      const html = renderPropertyPanel(type);
      for (const t of GAUGE_TEXT_LABELS) {
        expect(html, `${type} 属性栏里没有「${t}」控件（schema 声明了却没渲染出来）`).toContain(t);
      }
    }
  }, 180_000);

  test("② 开关默认状态 = 画面真实状态（出厂四项都开着，面板不许显示「关」）", () => {
    const html = renderPropertyPanel("echart-gauge-basic");
    for (const t of ["显示读数", "显示仪表名称", "显示分段线", "显示细分刻度"]) {
      expect(switchIsOn(html, t), `「${t}」出厂是显示的，面板开关却显示关 = 撒谎面板`).toBe(true);
    }
  }, 180_000);

  test("③ 关掉读数 / 名称后，其颜色与字号项真从面板收起（不给改了没反应的控件占位）", () => {
    const on = renderPropertyPanel("echart-gauge-basic");
    expect(on).toContain("读数字号");
    expect(on).toContain("名称颜色");
    const off = renderPropertyPanel("echart-gauge-basic", { showDetail: false, showGaugeName: false });
    expect(off, "读数已关，字号控件还占着面板").not.toContain("读数字号");
    expect(off, "读数已关，颜色控件还占着面板").not.toContain("读数颜色");
    expect(off, "名称已关，颜色控件还占着面板").not.toContain("名称颜色");
    // 与读数无关的项不许跟着消失
    expect(off).toContain("刻度数字");
    expect(off).toContain("显示分段线");
  }, 180_000);
});
