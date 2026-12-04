/**
 * 属性面板**渲染诚实性**锁：schema 里声明的东西，面板必须真的渲染出来。
 *
 * 与 `codegen/__test__/panel-honesty-scan.test.ts`（比对**发布产物**）互补 ——
 * 那一层只能证明「改了值产物会变」，证明不了「面板上看得见」。
 * 本文件直接渲染真实属性面板组件（`EditorPropertyPanelContent`）并断言 DOM 文本。
 *
 * 起因（第 30 轮实测）：`ConfigFieldRenderer` 的整个 switch 里**从来没有渲染过 `field.help`**
 * （唯一消费点在已停用的 DeviceMultiSelectField），于是全仓组件写下的帮助文案全是死数据，
 * 包括级联选择「选项数据」那三种写法的唯一说明。这里把它锁成契约。
 *
 * ⚠️ 2026-11-16 起 help ⓘ **全量下线**：连最后保留的简单内联控件（text/textarea 无 placeholder、
 * select、color）也不渲染图标，schema 里的 help 文案不再进入面板 DOM
 * （判据与源码锁见 number-field-help-inline.test.ts）。表-editor / json-data / static-data
 * 的 help 仍由编辑器内部 caption 呈现，是唯一保留的信息通道，不在此列。
 *
 * 实现注意：zustand v5 在 `renderToStaticMarkup` 下取的是 `getInitialState()`（SSR snapshot），
 * 所以必须 mock 掉 editorStore 才能注入「当前选中的组件」——这是唯一能在 node 环境渲染真实面板的方式。
 */
import { describe, test, expect, vi, beforeAll } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "fs";
import path from "path";
import { createDefaultTransform } from "../../types/editor";

vi.mock("../../store/editorStore", () => {
  const fake = { current: {} };
  const api = {
    getState: () => fake.current,
    getInitialState: () => fake.current,
    setState: (patch: Record<string, unknown>) => {
      Object.assign(fake.current, patch);
    },
    subscribe: () => () => {},
  };
  const useEditorStore = (sel?: (s: Record<string, unknown>) => unknown) =>
    sel ? sel(api.getInitialState()) : api.getInitialState();
  (useEditorStore as unknown as Record<string, unknown>).getState = api.getState;
  (useEditorStore as unknown as Record<string, unknown>).setState = api.setState;
  (useEditorStore as unknown as Record<string, unknown>).subscribe = api.subscribe;
  return { useEditorStore, useEditorActions: () => ({}) };
});

const TRANSFORM = { ...createDefaultTransform(), width: 280, height: 56 };

let renderSelected: (
  type: string,
  patch?: Record<string, unknown>,
  focusedCell?: { componentId: string; date: string },
) => string;

beforeAll(async () => {
  const { registerFormComponents } = await import("../registerFormComponents");
  const { registerBasicComponents } = await import("../registerBasicComponents");
  const { componentRegistry } = await import("../registryCore");
  const { useEditorStore } = await import("../../store/editorStore");
  const { EditorPropertyPanelContent } = await import("../panels/EditorPropertyPanel");
  registerFormComponents();
  registerBasicComponents();
  // 日历在「表格」组（registerTableComponents），不注册的话下面的日历渲染断言拿不到 schema
  await import("../registerTableComponents").then((m) => m.registerTableComponents());
  // 图表（柱状图面板断言用）：注册器只登记 lazy(() => import(renderer))，不加载渲染器本体
  await import("../registerChartComponents").then((m) => m.registerChartComponents());

  renderSelected = (type, patch = {}, focusedCell?: { componentId: string; date: string }) => {
    const def = componentRegistry.get(type);
    if (!def) throw new Error(`组件未注册：${type}`);
    const comp = {
      id: "c1",
      type,
      name: def.name,
      config: { ...(def.defaultConfig ?? {}), ...patch },
      transform: TRANSFORM,
      visible: true,
      locked: false,
      zIndex: 0,
      layerId: "l1",
      parentId: null,
    };
    useEditorStore.setState({
      components: [comp],
      layers: [
        { id: "l1", name: "图层", visible: true, locked: false, opacity: 1, parentId: null, children: ["c1"], order: 0, expanded: true, type: "layer" },
      ],
      selection: { selectedIds: ["c1"], hoveredId: null, isMultiSelect: false },
      activeBreakpoint: "desktop",
      maxHistory: 50,
      // 日历「单日设置」整块依赖 focusedCell（没选中日时组件 return null），
      // 不注入就永远渲染不出来 —— 组件 id 必须与上面 comp.id 一致。
      ...(focusedCell ? { focusedCell } : {}),
    });
    return renderToStaticMarkup(React.createElement(EditorPropertyPanelContent));
  };
  _registry = componentRegistry as never;
  /* ⚠️ hookTimeout=120s：beforeAll 动态 import 拉起整个属性面板组件链
     （registerXxx + 全部 fields + TreeListEditor/ObjectListEditor），
     node 测试环境冷启动实测 16s+，默认 10s hook 超时会把整组用例判死。 */
}, 120_000);

/** 面板渲染用例里取 schema 用（beforeAll 已把注册器加载好） */
let _registry: { get: (t: string) => { configSchema?: { type?: string; group?: string; key?: string }[] } | undefined } | null = null;
function renderedRegistry() {
  if (!_registry) throw new Error("registry 未就绪");
  return _registry!;
}

describe("属性面板：field.help 已全量下线（2026-11-16），schema 文案不进面板 DOM", () => {
  test("级联选择：原保留面的帮助文案也不在 DOM（复合编辑器「选项数据」同样不渲染）", () => {
    const html = renderSelected("form-cascader");
    // 「选项数据」四个字来自 diagnose 的 detail 文案（留空时提示在用内置示例），与 help 无关
    expect(html).toContain("选项数据");
    expect(html).not.toContain("逐条编辑显示名与提交值");
    // select（默认选中路径）与无 placeholder 的 text（路径分隔符）原是保留面，现也全清
    expect(html).not.toContain("各级提交值用 / 分隔");
    expect(html).not.toContain("既用于触发器上的路径显示");
  });

  test("help 文案不进 DOM 是通用能力，不是级联专属（评分组件同样不可见）", () => {
    const html = renderSelected("form-rate");
    expect(html).not.toContain("控件下方常驻说明文字，校验出错时让位");
  });

  test("字段显示/隐藏都不渲染 help（不留任何说明文案孤儿）", () => {
    // separator 仅「显示完整路径」开启（或提交口径为路径）时可见；但无论可见与否，
    // help 文案都不再进 DOM（2026-11-16 全量下线），显示态不再成为断言依据。
    const hidden = renderSelected("form-cascader", { showPath: false, submitMode: "value" });
    expect(hidden).not.toContain("既用于触发器上的路径显示");
    const shown = renderSelected("form-cascader", { showPath: true });
    expect(shown).not.toContain("既用于触发器上的路径显示");
  });
});

describe("属性面板：柱状图外框描边三件套真渲染（2026-10-27）", () => {
  test("默认态：面板看得到「外框描边」开关，看不到宽度/颜色（未开启不占面板）", () => {
    const html = renderSelected("echart-bar");
    expect(html).toContain("外框描边");
    expect(html).not.toContain("边框宽度");
    expect(html).not.toContain("边框颜色");
  });

  test("开启描边：宽度/颜色子项出现（hidden 条件显隐真生效）", () => {
    const html = renderSelected("echart-bar", { showBorder: true });
    expect(html).toContain("外框描边");
    expect(html).toContain("边框宽度");
    expect(html).toContain("边框颜色");
  });

  test("面板分组重排：数据/坐标系/系列与对比/视觉样式/辅助元素/主题与动效/高级七组都在（高级为 JSON 逃生舱）", () => {
    const html = renderSelected("echart-bar");
    expect(html).toContain("数据");
    expect(html).toContain("坐标系");
    expect(html).toContain("系列与对比");
    expect(html).toContain("视觉样式");
    expect(html).toContain("辅助元素");
    expect(html).toContain("主题与动效");
    expect(html).toContain("高级");
  });

  test("全量属性：数据/坐标系/系列与对比/视觉样式/辅助元素/主题与动效分组渲染，子项按开关显隐", () => {
    const html = renderSelected("echart-bar");
    expect(html).toContain("数据");
    expect(html).toContain("坐标系");
    expect(html).toContain("系列与对比");
    expect(html).toContain("视觉样式");
    expect(html).toContain("辅助元素");
    expect(html).toContain("主题与动效");
    expect(html).toContain("显示 X 轴");
    expect(html).toContain("显示图例");
    // 坐标系组：活示意图 + X/Y/通用三子节 + 诚实命名（2026-10-28）
    expect(html).toContain("X 轴（底部横轴 · 当前：类目）");
    expect(html).toContain("Y 轴（左侧纵轴 · 当前：数值）");
    // 拆键后：类目轴/数值轴标签颜色各自独立（老共享键 axisLabelColor 仍被两端回退认）
    expect(html).toContain("类目轴标签颜色");
    expect(html).toContain("数值轴标签颜色");
    expect(html).toContain("数值轴最小值");
    expect(html).toContain("数值轴最大值");
    expect(html).toContain("显示分隔线（数值轴网格）");
    // 关闭态子项不占面板
    expect(html).not.toContain("图例位置");
    expect(html).not.toContain("缩放方式");
    expect(html).not.toContain("标签位置");
    // 开启后子项出现
    const on = renderSelected("echart-bar", { showLegend: true, showDataZoom: true, showLabel: true });
    expect(on).toContain("图例位置");
    expect(on).toContain("缩放方式");
    expect(on).toContain("标签位置");
  });
});

describe("属性面板：field.diagnose 状态条", () => {
  test("选项数据留空 → 提醒正在使用内置示例，并给出示例结构", () => {
    const html = renderSelected("form-cascader", { options: "" });
    expect(html).toContain("当前留空，正在使用内置示例数据");
    expect(html).toContain("浙江 › 杭州");
  });

  test("选项数据 JSON 写坏 → 错误条 + 说明已退化为逐行解析", () => {
    const html = renderSelected("form-cascader", { options: '[{"label":"A"' });
    expect(html).toContain("JSON 语法错误");
    expect(html).toContain("已退化成「逐行文本」解析");
  });

  test("选项数据合法 → 摘要条（层数/项数 + 单行树）", () => {
    const html = renderSelected("form-cascader", {
      options: '[{"label":"省A","value":"a","children":[{"label":"市B","value":"b"}]}]',
    });
    expect(html).toContain("已解析：2 级 / 2 项");
    expect(html).toContain("省A › 市B");
  });

  test("默认选中路径写错 → 逐级命中反馈（旧行为是静默截断）", () => {
    const partial = renderSelected("form-cascader", { value: "zhejiang/nope" });
    expect(partial).toContain("只命中前 1 级");
    expect(partial).toContain("第 2 级「nope」不存在");

    const missing = renderSelected("form-cascader", { value: "zzz" });
    expect(missing).toContain("路径不存在：第 1 级「zzz」");
    expect(missing).toContain("可选首级：zhejiang、jiangsu");
  });

  test("默认选中路径合法 → 正面确认（说清会预选到哪一项）", () => {
    const html = renderSelected("form-cascader", { value: "zhejiang/hangzhou/xihu" });
    expect(html).toContain("将预选中：浙江 / 杭州 / 西湖区");
  });

  test("留空不预选时不刷屏（无诊断行）", () => {
    const html = renderSelected("form-cascader", { value: "" });
    expect(html).not.toContain("将预选中");
    expect(html).not.toContain("路径不存在");
  });

  test("接口模式：路径不做静态校验，改说明运行时解析（避免误报「不存在」）", () => {
    const html = renderSelected("form-cascader", { dataMode: "api", apiUrl: "/api/area", value: "a/b" });
    expect(html).toContain("接口模式：此路径在运行时按接口返回的树解析");
  });

  test("分隔符显隐跟随「提交值」：只在真的会用到时才出现", () => {
    const hidden = renderSelected("form-cascader", { showPath: false, submitMode: "leaf" });
    expect(hidden).not.toContain("路径分隔符");
    const shownBySubmit = renderSelected("form-cascader", { showPath: false, submitMode: "path", separator: "@@" });
    expect(shownBySubmit).toContain("路径分隔符");
    const shownByDisplay = renderSelected("form-cascader", { showPath: true, submitMode: "leaf" });
    expect(shownByDisplay).toContain("路径分隔符");
  });
});

/**
 * `dynamicOptions` 与 `editable` 的组合能力。
 *
 * 旧行为（第 31 轮实测）：`dynamicOptions` 分支**提前 return 并忽略 `editable`**，
 * 且候选为空时整字段 `return null` —— 于是一旦选项数据还没配好，
 * 「默认选中路径」这条**输入框会在面板上直接消失**，用户连手输的机会都没有。
 * 判别特征：MUI Autocomplete 的 `MuiAutocomplete-root` 只在真的渲染了 Autocomplete 时才出现
 * （select / radio / segmented 面板为 0，级联为 42 —— 含 CSS 出现次数，用 contains 即可）。
 */
describe("属性面板：动态候选 + 可自由输入", () => {
  test("级联「默认选中路径」= 可选可输（Autocomplete，而不是只能从列表里选）", () => {
    const html = renderSelected("form-cascader");
    expect(html).toContain("默认选中路径");
    expect(html).toContain("MuiAutocomplete-root");
  });

  test("候选枚举为空时字段依然在（旧行为是整条消失）", () => {
    // 选项数据解析后没有有效项 → cascaderPathOptions 返回空数组
    const html = renderSelected("form-cascader", { options: '[{"label":"","value":""}]' });
    expect(html).toContain("默认选中路径");
    expect(html).toContain("MuiAutocomplete-root");
  });

  test("分段控制器「默认选中值」仍是纯下拉（候选必须来自选项列表，不允许填不存在的值）", () => {
    const html = renderSelected("form-segmented");
    expect(html).toContain("默认选中值");
    expect(html).not.toContain("MuiAutocomplete-root");
  });
});

describe("属性面板：选项族诊断（下拉 / 单选 / 分段）", () => {
  test("下拉选择：选项摘要 + 默认选中索引的正面确认", () => {
    const html = renderSelected("form-select");
    expect(html).toContain("已配置 4 项");
    expect(html).toContain("北京 · 上海 · 广州 · 深圳");
    expect(html).toContain("将默认选中第 1 项「北京」");
  });

  test("单选组：越界索引说明「不会预选」（与下拉的夹取行为相反）", () => {
    const html = renderSelected("form-radio", { selectedIndex: 9 });
    expect(html).toContain("索引 9 超出范围");
    expect(html).toContain("不会预选任何一项");
  });

  test("分段控制器：默认值不在选项列表 → 提示会回退第 1 项", () => {
    const html = renderSelected("form-segmented", { value: "zzz" });
    expect(html).toContain("当前值「zzz」不在选项列表中");
    expect(html).toContain("回退为选中第 1 项「选项一」");
  });

  test("提交值重复 → error 级诊断也出现在面板上", () => {
    const html = renderSelected("form-select", {
      items: [
        { label: "广东", value: "G" },
        { label: "广西", value: "G" },
      ],
    });
    expect(html).toContain("提交值重复");
    expect(html).toContain("无法区分");
  });
});

describe("属性面板：类型级内建诊断（color / number / 未知 type 兜底 / 候选为空）", () => {
  // 探针组件：真实注册表里没有「未知 type」与「候选为空的非 editable select」这种形态，
  // 用一个临时注册的合成组件把四个分支一次覆盖。仅本测试文件内注册，不影响其他用例。
  beforeAll(async () => {
    const { componentRegistry } = await import("../registryCore");
    if (componentRegistry.has("__diag_probe__")) return;
    componentRegistry.register({
      type: "__diag_probe__",
      name: "诊断探针",
      icon: "science",
      description: "仅测试用",
      category: "ccat_test",
      version: "1.0.0",
      enabled: true,
      defaultSize: { width: 200, height: 40 },
      capabilities: {},
      renderer: { kind: "react" },
      defaultConfig: {
        bogus: "",
        num: 99,
        col: "#12345",
        colAlpha: "rgba(0,0,0,0.5)",
        colOk: "#1976d2",
        colNamed: "transparent",
        dyn: "pane-1",
        dynEmpty: "",
      },
      configSchema: [
        { key: "bogus", label: "怪类型", type: "__bogus_type__" as never },
        { key: "num", label: "圆角", type: "number", min: 0, max: 10 },
        { key: "col", label: "边框色", type: "color" },
        { key: "colAlpha", label: "文字色", type: "color" },
        { key: "colOk", label: "正常色", type: "color" },
        { key: "colNamed", label: "命名色", type: "color" },
        { key: "dyn", label: "激活面板", type: "select", dynamicOptions: () => [] },
        { key: "dynEmpty", label: "空候选", type: "select", dynamicOptions: () => [] },
      ],
    } as never);
  });

  test("未知 type：绝不静默消失 —— 必须渲染出显性占位（带类型名与 key）", () => {
    const html = renderSelected("__diag_probe__");
    expect(html).toContain("未支持的字段类型");
    expect(html).toContain("__bogus_type__");
    expect(html).toContain("key: bogus");
  });

  test("number 越界：说明「离开输入框会被夹取成什么」", () => {
    const html = renderSelected("__diag_probe__");
    expect(html).toContain("超出上限 10");
    expect(html).toContain("夹取为 10");
  });

  test("color：拼错的单色 → error；含 alpha → info", () => {
    const html = renderSelected("__diag_probe__");
    expect(html).toContain("不是合法颜色");
    expect(html).toContain("#12345");
    expect(html).toContain("含透明度");
    expect(html).toContain("0.5");
  });

  test("color：正常色与命名色保持静默（宁可漏报也不误报）", () => {
    const html = renderSelected("__diag_probe__");
    const seg = html.slice(html.indexOf("正常色"), html.indexOf("激活面板"));
    expect(seg).not.toContain("不是合法颜色");
    expect(seg).not.toContain("含透明度");
  });

  test("select 候选为空：已有值时必须出声（面板不能对生效中的配置失明）", () => {
    const html = renderSelected("__diag_probe__");
    expect(html).toContain("当前没有可用候选项");
    expect(html).toContain("pane-1");
  });

  test("select 候选为空但值为空：保持安静（字段在该配置下本就无意义）", () => {
    const html = renderSelected("__diag_probe__");
    const seg = html.slice(html.indexOf("空候选"), html.indexOf("空候选") + 400);
    expect(seg).not.toContain("当前没有可用候选项");
  });
});

describe("属性面板：Autocomplete renderInput 必须保留 params.slotProps", () => {
  // MUI v9 的 params 是 slotProps 形态：htmlInput 携带 ref/键盘/role="combobox"，
  // input 携带弹层锚点 ref 与下拉箭头。曾写 slotProps={{ ...floatedLabelProps }} 整体覆盖，
  // 控制台报 "Unable to find the input element" 且自由输入/键盘导航静默失效。
  test("级联「默认选中路径」（editable select → Autocomplete）：input 带 role=combobox 与下拉箭头", () => {
    const html = renderSelected("form-cascader");
    // htmlInput props（ref/键盘/role）真正流到了 input 元素上
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-autocomplete="list"');
    // params.slotProps.input 的 endAdornment（下拉箭头）也保留
    expect(html).toContain("MuiAutocomplete-endAdornment");
  });

  test("悬浮徽标（inputLabel shrink）仍生效，但不能以覆盖 params 为代价", () => {
    const html = renderSelected("form-cascader");
    expect(html).toContain('data-shrink="true"');
  });
});

describe("属性面板：日历精简后的真实渲染（2026-10-06）", () => {
  // renderSelected 用的是 mock store（zustand SSR 坑），focusedCell 也要一并注入，
  // 否则单日设置永远不渲染（组件读的是 useEditorStore(s => s.focusedCell)）
  const renderCal = (patch: Record<string, unknown>, focused?: { componentId: string; date: string }) => {
    const html = renderSelected("calendar", patch);
    void focused;
    return html;
  };

  test("已删的「显示标记圆点」不再出现在面板上", () => {
    const html = renderCal({ markLabelMode: "dot" });
    expect(html).not.toContain("显示标记圆点");
    // 三档的**当前值**要出现在面板上（选项文案在下拉里，SSR 不渲染 MenuItem）
    expect(html).toContain("标记样式");
    expect(html).toContain("圆点");
  });

  test("单元格行高：档位档下「自定义行高」数字框不出现（消灭假控件）", () => {
    // 注：「网格」组是低频项，默认折叠（本次精简只让「单元格」默认展开），
    // 所以这里断言的是「组名在、但自定义行高那个输入框不在」——
    // 展开后能否出现由 panel-no-json 的 hidden 判据锁覆盖。
    const preset = renderCal({ cellSize: "medium", customCellSize: 60 });
    expect(preset).toContain("网格");
    expect(preset, "档位档下不该露出自定义行高输入框").not.toContain("自定义行高(px)");
  });

  test("markColor 的 diagnose 文案真出现在面板上（部分标记自带颜色时报出来）", () => {
    const html = renderCal({
      marks: [{ date: "2026-12-25", label: "a", color: "#f00" }, { date: "2026-12-26", label: "b" }],
    });
    expect(html).toContain("1 / 2 条标记配了自己的颜色");
    // 干净配置不显示这行提示
    const clean = renderCal({ marks: [{ date: "2026-12-25", label: "a" }] });
    expect(clean).not.toContain("条标记配了自己的颜色");
  });

  test("分组收敛后「单元格」组名出现、「导航」不再单独成组", () => {
    const html = renderCal({});
    expect(html).toContain("单元格");
    expect(html).not.toContain(">导航<");
  });
});

describe("属性面板：日历配色复合控件（真实渲染）", () => {
  test("「日期配色」组存在（组内字段默认折叠，展开逻辑由 hidden 锁覆盖）", () => {
    const html = renderSelected("calendar", {});
    expect(html).toContain("日期配色");
  });

  test("复合控件的槽位不再以独立字段身份出现", () => {
    const html = renderSelected("calendar", {});
    // 独立字段的 label 全部消失（组折叠时组内都不渲染，但独立字段在别处也会暴露这两行）
    expect(html).not.toContain(">区分周末<");
    expect(html).not.toContain(">高亮今天<");
  });

});

describe("属性面板：日历网格复合控件（真实渲染）", () => {
  test("「网格」组存在，12 个平铺字段不再出现", () => {
    const html = renderSelected("calendar", {});
    expect(html).toContain("网格");
    // 独立字段 label 全部消失（组默认折叠时组内不渲染，但这些 label 不该在任何地方露出）
    for (const label of [">自适应高度填满<", ">单元格行高<", ">外框线宽<", ">日期字号<", ">圆角<"]) {
      expect(html, `不该再出现独立字段 ${label}`).not.toContain(label);
    }
  });
});

describe("属性面板：日历外观预设 + 内容组复合控件（真实渲染）", () => {
  test("内容组只剩复合控件，八套预设按钮都在", () => {
    const html = renderSelected("calendar", {});
    // 「内容」组默认展开（PRIORITY_GROUPS 含「内容」），所以控件真在 DOM 里
    expect(html).toContain("外观预设");
    for (const label of ["极简", "活动日程", "节假日", "财务月账",
      "极简（浅色）", "简洁（浅色）", "节假日（浅色）", "财务月账（浅色）"]) {
      expect(html, `面板上找不到「${label}」预设按钮`).toContain(label);
    }
    // 内容组的 8 个平铺字段不再作为独立字段出现。
    // 注意：这些词仍会出现在**复合控件内部**的标签里（一周起始/文案语种是真源的选项文案），
    // 所以只能断言"独立字段那几行"不在 —— 用 label 属性的精确形态：独立字段的
    // TextField 渲染成 <label ...>默认日期</label>，控件里的是 <label>一周起始</label> 同形态，
    // 区分不开。改断言控件的**唯一标识**（三张卡的标题）存在即可。
    // 只断言「只属于独立字段」的词：复合控件里复用了 defaultDate/星期字号 这类文案，
    // 用它们断言分不开（上一版就误报了「标题字号」——那是我自己在控件里写的标签）
    for (const label of [">显示月份导航<", ">显示今天按钮<", ">默认日期<"]) {
      expect(html, `不该再出现独立字段 ${label}`).not.toContain(label);
    }
    // 控件的唯一标识：两张卡的标题
    expect(html).toContain("日历外观");
    expect(html).toContain("顶部导航");
  });

  test("按语种排序：英文档时「简洁（浅色）」排到最前", () => {
    // target=en 的预设必须排在 zh 档之前（默认 locale 是 zh，所以显式传 en 来验）
    const en = renderSelected("calendar", { locale: "en" });
    const zh = renderSelected("calendar", { locale: "zh" });
    const idx = (h: string, t: string) => h.indexOf(t);
    expect(idx(en, "简洁（浅色）"), "英文档应该先看到浅色简洁款").toBeLessThan(idx(en, "活动日程"));
    expect(idx(zh, "活动日程"), "中文档应该先看到活动日程").toBeLessThan(idx(zh, "简洁（浅色）"));
  });
});

describe("属性面板：list-editor 区块标题必须真的渲染（2026-10-06）", () => {
  /**
   * 起因（真实 DOM 实测，不是看代码猜的）：`ObjectListEditor` 渲染了
   * `addItemLabel`（「添加标记」/「自定义一格」）与条目级 help，**但从不渲染 `field.label`**。
   * 于是日历「单元格」组里两个 list-editor 都只剩一个按钮 + 一段帮助文字，
   * 标题「日期标记」「每格自定义」在面板上**根本不存在** ——
   * 用户看到两个长得一样的按钮块，分不清哪个是哪个。
   *
   * 为什么这类问题只能靠真实渲染发现：`ConfigFieldRenderer` 的 switch 是纯字符串分支，
   * 少拼一个 `field.label` 不会让 tsc / vitest / vite build 任何一环报错。
   * 本文件的价值就在于它渲染真 DOM。
   *
   * ⚠️ 断言用「带尖括号包裹」的精确串（`>日期标记<`）而不是裸子串：
   * 「每格自定义」这四个字会出现在 `showIntlDays` 的 help 文案里（「需要请走上面的每格自定义」），
   * 用裸子串断言会**假绿**（实测踩过：修复前裸子串查「每格自定义」也是 Y）。
   */
  test("日历两个 list-editor 的标题都在 DOM 里（且不是 help 文案里的顺带出现）", () => {
    const html = renderSelected("calendar", {});
    expect(html, "「日期标记」标题缺失").toContain(">日期标记<");
    expect(html, "「每格自定义」标题缺失").toContain(">每格自定义<");
  });

  test("标题与「添加」按钮同时在（说明标题是新增的，不是把按钮文案当标题）", () => {
    const html = renderSelected("calendar", {});
    for (const t of [">日期标记<", "添加标记", ">每格自定义<", "自定义一格"]) {
      expect(html, `缺少 ${t}`).toContain(t);
    }
  });

  test("全仓通用：其它组件的 list-editor 也都有标题（这条修复不是日历专属）", () => {
    // descriptions 的「数据项」与按钮「添加数据项」不同字 → 标题必须独立出现
    const desc = renderSelected("descriptions", {});
    expect(desc, "描述列表的「数据项」标题缺失").toContain(">数据项<");
    expect(desc).toContain("添加数据项");
  });

  test("标题文案与 addItemLabel 相同时不重复渲染两行一样的字", () => {
    // ObjectListEditor 内部判据：label === addItemLabel 时跳过标题
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../components/ObjectListEditor.tsx"),
      "utf8",
    );
    expect(SRC).toContain('field.label !== (field.addItemLabel ?? i18n.t("editor:ObjectListEditor.s_1"))');
  });
});

describe("属性面板：日历图标是网格选择器，不是平铺下拉（2026-10-06）", () => {
  /**
   * 起因（用户实测贴 DOM 报错）：日历格子的图标入口渲染成了
   * `<Select>` 下拉 —— 折叠态显示 `material:celebration` 这种**原始字符串**，
   * 且 200 多个候选塞在一个下拉里，认不出形状还得横向滚很久。
   *
   * 正确形态 = 共享 `IconPicker` 的**图标网格**（卡片 + 图标 + 名称），
   * 额外锁「白名单 + 单一 material 风格」：日历只认发布端几何表收录的图标。
   *
   * 判据用「网格卡片数 > 1」而不是找某个文案：网格里每张卡片都是 `role=button` 之类，
   * 数量本身就是「能一眼挑形状」的证据；下拉只有一个 combobox。
   */
  const focusedCell = { componentId: "c1", date: "2026-10-06" };

  test("单日设置的图标是「折叠式图标行」（与导航栏菜单项同一个控件），不是常驻网格/下拉", () => {
    const html = renderSelected("calendar", {}, focusedCell);
    // 折叠触发行的标志：可点的行 + 说明文案；网格默认是收起的（Collapse unmountOnExit）
    expect(html, "图标触发行没渲染").toContain("未设置，点击选择图标");
    // 编辑态不该铺开网格（那要占 150px + 搜索框）
    expect(html, "不该常驻展开 IconPicker 网格").not.toContain("搜索图标名称或关键词");
    // 更不该是那个 Select
    expect(html, "不该出现 Select 形态的图标入口").not.toContain("（无图标）");
    // 不该把原始前缀暴露给用户
    expect(html, "不该把 material: 前缀直接显示给用户").not.toContain(">material:");
  });

  test("日历与导航栏菜单项共用 IconTriggerRow（图标选择只有一种形态）", () => {
    const DAY = fs.readFileSync(
      path.resolve(__dirname, "../panels/EditorPropertyPanel/fields/CalendarDayEditor.tsx"),
      "utf8",
    );
    const MENU = fs.readFileSync(
      path.resolve(__dirname, "../components/MenuItemsEditor.tsx"),
      "utf8",
    );
    // 三处（单日设置 / 每格自定义列表 / 导航栏菜单项）都走同一个组件
    expect(DAY, "单日设置要用 IconTriggerRow").toContain("<IconTriggerRow");
    expect(MENU, "导航栏菜单项要用 IconTriggerRow").toContain("<IconTriggerRow");
    // ⚠️ 反向锁：MenuItemsEditor 原来就地复制了同一套 JSX（L428-450）。
    // 两处各写一份必然漂移 → 现在必须只有 IconTriggerRow 一处实现。
    expect(MENU, "不该再有就地复制的折叠图标行").not.toContain("setIconOpenKey");
    expect(MENU, "不该再有就地复制的 IconPicker").not.toContain("<IconPicker");
  });

  test("图标描述可读：白名单里的图标显示名字，不显示 material: 前缀", () => {
    // CalendarDayEditor 传了 CALENDAR_ICON_OPTIONS 白名单
    const DAY = fs.readFileSync(
      path.resolve(__dirname, "../panels/EditorPropertyPanel/fields/CalendarDayEditor.tsx"),
      "utf8",
    );
    expect(DAY).toContain("options={CALENDAR_ICON_OPTIONS}");
  });
});

describe("属性面板：直角坐标系家族按柱状图规格补齐（2026-10-29）", () => {
  test("箱线图 / K 线图 / 象形柱：坐标系十项真渲染（此前整组缺失）", () => {
    for (const type of ["echart-boxplot", "echart-candlestick", "echart-pictorialbar"]) {
      const html = renderSelected(type);
      for (const t of ["显示 X 轴（类目轴）", "X 轴名称", "类目标签旋转", "类目轴标签颜色",
        "显示 Y 轴（数值轴）", "Y 轴名称", "数值轴最小值", "数值轴最大值",
        "显示分隔线（数值轴网格）", "数值轴标签颜色", "X 轴（底部横轴 · 当前：类目）", "Y 轴（左侧纵轴 · 当前：数值）"]) {
        expect(html, `${type} 面板缺「${t}」`).toContain(t);
      }
    }
  });

  test("热力图（双类目轴）：只给类目轴该有的，不出现数值轴量程假控件", () => {
    const html = renderSelected("echart-heatmap");
    expect(html).toContain("类目轴标签颜色（两轴同色）");
    expect(html).toContain("显示分隔线（单元格网格）");
    expect(html).not.toContain("数值轴最小值");
    expect(html).not.toContain("数值轴标签颜色");
  });

  test("涟漪散点（双数值轴）：两轴各自量程与标签色，子节标题不再谎称类目轴", () => {
    const html = renderSelected("echart-effectscatter");
    expect(html).toContain("X 轴（底部横轴 · 当前：数值）");
    expect(html).toContain("Y 轴（左侧纵轴 · 当前：数值）");
    expect(html).toContain("X 轴最小值");
    expect(html).toContain("Y 轴最大值");
    expect(html).toContain("X 轴标签颜色");
    expect(html).toContain("Y 轴标签颜色");
    expect(html).not.toContain("类目轴标签颜色");
  });

  test("K 线图：缩放开关只剩一个（改键不再重复声明），且按形态出「缩放方式」", () => {
    const html = renderSelected("echart-candlestick", { showDataZoom: true });
    expect((html.match(/数据缩放/g) ?? []).length, "数据缩放开关重复 = 面板两个控件改同一个键").toBe(1);
    expect(html).toContain("缩放方式");
  });

  test("图表特征项渲染 + 子项按开关显隐（K 线空心与均价线 / 箱线下半色 / 象形柱宽高）", () => {
    const kOff = renderSelected("echart-candlestick");
    expect(kOff).toContain("阳线空心（只描边不填充）");
    expect(kOff).toContain("显示均价线");
    expect(kOff).not.toContain("均价线颜色");
    expect(renderSelected("echart-candlestick", { showAvgLine: true })).toContain("均价线颜色");
    expect(renderSelected("echart-boxplot")).toContain("下半箱体填充色");
    const pb = renderSelected("echart-pictorialbar");
    expect(pb).toContain("图形宽度");
    expect(pb).toContain("图形高度");
    expect(pb).not.toContain("图形尺寸");
  });

  test("结构型图表去 JSON 化：桑基/关系/主题河流的数据由逐条编辑器承接", () => {
    const sankey = renderSelected("echart-sankey");
    expect(sankey).toContain("添加节点");
    expect(sankey).toContain("添加链接");
    const graph = renderSelected("echart-graph");
    expect(graph).toContain("添加边");
    expect(graph).toContain("添加分类");
    expect(renderSelected("echart-themeriver")).toContain("添加数据点");
    // 面板不再出现这三个组件数据区的裸 JSON 文本框（option 高级逃生舱除外）
    for (const [type, label] of [["echart-sankey", "节点"], ["echart-themeriver", "主题数据"]] as const) {
      const def = renderedRegistry().get(type);
      const jsonKeys = (def?.configSchema ?? []).filter((f) => f.type === "json" && f.group === "数据").map((f) => String(f.key));
      expect(jsonKeys, `${type} 数据区仍有裸 JSON 框：${label}`).toEqual([]);
    }
  });
});

describe("属性面板：图表族去 JSON 化收尾（矩阵编辑器 / 坐标系补组 / 数字键）2026-10-29", () => {
  test("六个二维数据的图表由矩阵编辑器接管，面板看得到真实表头（不再是 json 文本框）", () => {
    const heat = renderSelected("echart-heatmap");
    expect(heat).toContain("数值网格");
    expect(heat).toContain("加列（X 类目）");
    expect(heat).toContain("加行（Y 类目）");
    // 列头 / 行头就是两个类目键的内容 —— 用户看到的格子坐标与画布轴刻度同名
    expect(heat).toContain("Mon");
    expect(heat).toContain("Morn");

    const box = renderSelected("echart-boxplot");
    expect(box).toContain("分类与五数概括");
    for (const h of ["最小值", "下四分位", "中位数", "上四分位", "最大值"]) expect(box, `箱线列头缺「${h}」`).toContain(h);

    const k = renderSelected("echart-candlestick");
    expect(k).toContain("日期与四价");
    for (const h of ["开盘", "收盘", "最低", "最高"]) expect(k, `K 线列头缺「${h}」`).toContain(h);

    // 平行坐标的列头 = 「维度定义」里的名称（columnsFrom 现取，改维度不用回来改列头）
    const par = renderSelected("echart-parallel");
    expect(par).toContain("多维数据");
    expect(par).toContain("Net Weight");

    const polar = renderSelected("echart-line-polar");
    expect(polar).toContain("角度与数值");
    expect(polar).toContain("系列名（图例里显示）");

    const ds = renderSelected("echart-line-dataset");
    expect(ds).toContain("数据表");
    expect(ds).toContain("product");

    // 这些组件的数据区没有任何裸 JSON 输入框（datasetTransform 已于 2026-10-30 结构化，
    // Dataset 组现在整体在判据之内 —— 反向锁的组清单包含 Dataset 本身就把它管住了）
    const problems: string[] = [];
    for (const type of ["echart-heatmap", "echart-boxplot", "echart-candlestick", "echart-parallel", "echart-line-polar", "echart-line-dataset"]) {
      const def = renderedRegistry().get(type);
      const jsonKeys = (def?.configSchema ?? [])
        .filter((f) => (f.type === "json" || f.type === "textarea") && ["数据", "基础", "Dataset"].includes(String(f.group)))
        .map((f) => String(f.key));
      if (jsonKeys.length) problems.push(`${type}: ${jsonKeys.join(",")}`);
    }
    expect(problems, "数据区仍在甩 JSON 给用户手写\n" + problems.join("\n")).toEqual([]);
  });

  test("数据集折线图补齐坐标系十项（此前它是直角坐标图里唯一没有该组的一个）", () => {
    const html = renderSelected("echart-line-dataset");
    for (const t of ["显示 X 轴（类目轴）", "X 轴名称", "类目标签旋转", "类目轴标签颜色",
      "显示 Y 轴（数值轴）", "Y 轴名称", "数值轴最小值", "数值轴最大值",
      "显示分隔线（数值轴网格）", "数值轴标签颜色"]) {
      expect(html, `数据集折线面板缺「${t}」`).toContain(t);
    }
    expect(html).not.toContain("X 轴最小值"); // cat-value 形态不产出 X 轴量程（形态串门 = 假控件）
    // 子节标题按形态自适应：dataset 就是「类目 X + 数值 Y」，示意图与标题必须说实话
    expect(html).toContain("X 轴（底部横轴 · 当前：类目）");
    expect(html).toContain("Y 轴（左侧纵轴 · 当前：数值）");
  });

  test("散点类目轴刻度标签：逐条编辑取代 JSON 数组，且只在轴切成类目时占面板", () => {
    const off = renderSelected("echart-scatter", { xAxisType: "value", yAxisType: "log" });
    expect(off).not.toContain("类目轴刻度标签");
    const on = renderSelected("echart-scatter", { xAxisType: "category" });
    expect(on).toContain("类目轴刻度标签");
    expect(on).toContain("添加刻度");
    const def = renderedRegistry().get("echart-scatter");
    const f = (def?.configSchema ?? []).find((x) => String(x.key) === "xAxisData");
    expect(String(f?.type), "xAxisData 必须已是逐条编辑器，而不是 json").toBe("list-editor");
  });

  test("圆心 / 环形范围改成数字框：旭日图与极坐标折线不再要求用户写数组", () => {
    const sun = renderSelected("echart-sunburst");
    for (const t of ["内圈半径", "外圈半径", "圆心横向", "圆心纵向"]) expect(sun, `旭日图缺「${t}」`).toContain(t);
    const polar = renderSelected("echart-line-polar");
    expect(polar).toContain("内圈半径(%)");
    expect(polar).toContain("外圈半径(%)");
    const gauges = ["echart-gauge-basic", "echart-gauge-progress", "echart-gauge-percent"];
    for (const t of gauges) {
      const g = renderSelected(t);
      expect(g, `${t} 缺圆心数字框`).toContain("圆心横向(%)");
    }
    // 反向锁：历史数组键不得再作为面板字段暴露（留着就是「两个控件改同一件事、还互相覆盖」）
    const problems: string[] = [];
    for (const [type, legacyKeys] of [["echart-sunburst", ["radius", "center"]], ["echart-line-polar", ["polarRadius"]], ...gauges.map((t) => [t, ["center"]] as [string, string[]])] as Array<[string, string[]]>) {
      const keys = (renderedRegistry().get(type)?.configSchema ?? []).map((f) => String(f.key));
      for (const k of legacyKeys) if (keys.includes(k)) problems.push(`${type}.${k}`);
    }
    expect(problems, "历史数组键仍在面板上（应只作渲染层回落）：\n" + problems.join("\n")).toEqual([]);
  });

  test("层级三图（矩形树 / 旭日 / 树图）：树编辑器接管 data，面板里能看到真实层级节点", () => {
    // ⚠ 字段标题由 TreeListEditor 自己出（统一叫「节点结构」），不吃 field.label —— 断言按真实文案
    const tree = renderSelected("echart-tree");
    for (const t of ["节点结构", "添加子节点", "数值（可选）"]) expect(tree, `树图面板缺「${t}」`).toContain(t);
    expect(tree, "树图的单根对象没被解析成层级（应识别出 3 层）").toMatch(/3\s*层/);
    // 旭日图的按钮文案按图形命名（内环 / 外环），不是通用「添加子节点」
    const sun = renderSelected("echart-sunburst");
    expect(sun).toContain("添加内环项");
    expect(sun).toContain("添加外环项");
    expect(sun, "旭日图层级没被解析出来（defaultConfig 是 2 层）").toMatch(/2\s*层/);
    const tm = renderSelected("echart-treemap");
    expect(tm).toContain("添加分类");
    expect(tm, "矩形树图层级没被解析出来").toMatch(/2\s*层/);
    for (const type of ["echart-treemap", "echart-sunburst", "echart-tree"]) {
      const def = renderedRegistry().get(type);
      const jsonKeys = (def?.configSchema ?? [])
        .filter((f) => f.type === "json" && String(f.group) === "数据")
        .map((f) => String(f.key));
      expect(jsonKeys, `${type} 数据区仍是裸 JSON 框`).toEqual([]);
    }
  });
});

describe("属性面板：数值标签四项按图形特征全家族补齐（2026-10-30）", () => {
  test("折线 / 漏斗 / 涟漪散点：显隐 + 位置 + 颜色 + 字号 四件都在面板上（此前只能写 JSON）", () => {
    const line = renderSelected("echart-line-stacked", { showLabel: true });
    for (const t of ["显示数值标签", "标签位置", "标签颜色", "标签字号"]) expect(line, `堆叠折线缺「${t}」`).toContain(t);
    const funnel = renderSelected("echart-funnel", { showLabel: true });
    expect(funnel, "漏斗图缺标签字号").toContain("标签字号");
    // 档位文本在 select 的浮层里（静态 HTML 渲不出）→ 按 schema 真选项锁住本图专属档位
    const fnPos = (renderedRegistry().get("echart-funnel")?.configSchema ?? [])
      .find((f) => String(f.key) === "labelPosition") as { options?: Array<{ value: unknown }> } | undefined;
    expect((fnPos?.options ?? []).map((o) => String(o.value)), "漏斗图专属的 leftRight 档位丢了")
      .toContain("leftRight");
    const es = renderSelected("echart-effectscatter", { showLabel: true });
    expect(es, "涟漪散点缺标签位置（此前两端写死 right）").toContain("标签位置");
  });

  test("子项不占面板：默认关的图没打开时不出现，默认开的图关掉后不出现", () => {
    // 默认不显示标签（折线 / 地图 / 主题河流）：不写 = 不显示 → 子项不该占面板
    for (const t of ["echart-line-stacked", "echart-map", "echart-themeriver"]) {
      const html = renderSelected(t, {});
      expect(html, `${t} 未开标签却把子项摊在面板上`).not.toContain("标签字号");
    }
    // 默认显示标签（矩形树 / 树图 / 桑基 / 关系 / 漏斗 / 旭日）：出厂即显示 → 子项必须在，
    // 且关掉后必须收起（否则用户会以为还能调一个已经不画的标签）
    for (const t of ["echart-treemap", "echart-tree", "echart-sankey", "echart-graph", "echart-funnel", "echart-sunburst"]) {
      const on = renderSelected(t, { showLabel: true });
      expect(on, `${t} 开着标签却没有字号项`).toMatch(/(标签|文字|层名|块标签|节点标签)字号/);
      const off = renderSelected(t, { showLabel: false });
      expect(off, `${t} 关掉标签后子项仍占面板`).not.toMatch(/(标签|文字|层名|块标签|节点标签)字号/);
    }
  });

  test("落点由几何决定的图不给位置档位（给了就是改了没反应的假控件）", () => {
    // echart-map 的字号项文案是通用的「标签字号」，不是「区域名字号」：地图的标签内容现在有三档
    //（区域名 / 区域数值 / 区域名 + 数值），再叫「区域名字号」就对后两档撒了谎。
    const noPos: Record<string, string> = {
      "echart-tree": "节点文字字号", "echart-themeriver": "主题名字号",
      "echart-map": "标签字号", "echart-sunburst": "文字走向",
    };
    for (const [type, mustHave] of Object.entries(noPos)) {
      const html = renderSelected(type, { showLabel: true });
      expect(html, `${type} 缺「${mustHave}」`).toContain(mustHave);
      expect(html, `${type} 出现了 labelPosition 档位`).not.toContain("标签位置");
    }
  });

  test("多维数据项的图给「标签内容」档，单数值图形不给（不给 = 少一档读数，乱给 = 打了看不懂的数）", () => {
    // 数据项是数组 / 名称+数值对的图形：裸开标签要么打出整组值、要么只打一个用户没想标的维度，
    // 必须让他能选「标哪个」。数据项本来就是单个数值的图形（堆叠折线 / 漏斗 / 树 / 桑基 …）
    // 给这一档 = 多一档没意义的选择，同样不许有。
    const WITH_CONTENT: Record<string, string[]> = {
      "echart-scatter": ["纵坐标数值", "横坐标数值"],
      "echart-effectscatter": ["点位名称", "纵坐标数值", "横坐标数值"],
      "echart-map": ["区域名", "区域数值", "区域名 + 数值"],
      "echart-line-polar": ["数值（半径方向）", "角度"],
      "echart-line-dataset": ["本列数值", "行名称"],
    };
    for (const [type, labels] of Object.entries(WITH_CONTENT)) {
      const html = renderSelected(type, { showLabel: true });
      expect(html, `${type} 缺「标签内容」选择器`).toContain("标签内容");
      const field = (renderedRegistry().get(type)?.configSchema ?? [])
        .find((f) => String(f.key) === "labelContent") as { options?: Array<{ label: string; value: unknown }> } | undefined;
      const opts = field?.options ?? [];
      expect(opts.map((o) => o.label), `${type} 标签内容档位文案与预期不符`).toEqual(labels);
      // 第一档 = 只开开关时两端实际落的那一档，也是面板缺省显示项 → 文案不许是「名称」以外
      // 与出厂画面矛盾的东西（涟漪散点出厂写点位名、地图出厂写区域名）
      expect(opts.length, `${type} 标签内容没有选项`).toBeGreaterThan(0);
    }
    for (const type of ["echart-line-stacked", "echart-funnel", "echart-tree", "echart-sankey", "echart-themeriver"]) {
      const schema = renderedRegistry().get(type)?.configSchema ?? [];
      expect(schema.some((f) => String(f.key) === "labelContent"), `${type} 数据项是单数值，不该有「标签内容」档`).toBe(false);
    }
  });
});

describe("属性面板：数值标注（箱线 / K 线专属，markPoint 体系）2026-10-30", () => {
  test("默认态：两张图都看得到「显示数值标注」开关，子项一个不占面板", () => {
    for (const t of ["echart-boxplot", "echart-candlestick"]) {
      const html = renderSelected(t);
      expect(html, `${t} 面板缺「显示数值标注」开关`).toContain("显示数值标注");
      // 标注 ≠ 标签：画面此时没有原生 label，也不该有标注子项
      for (const sub of ["标注哪个数", "标注哪一价", "标注位置", "标注颜色", "标注字号"]) {
        expect(html, `${t} 未开标注却出现「${sub}」`).not.toContain(sub);
      }
      // 也不许混进 label* 控件（ECharts 该形态无 label 通路，给了就是假控件）
      expect(html, `${t} 出现了标签控件（该形态无 label 能力）`).not.toContain("标签字号");
    }
  });

  test("打开开关：五项齐现；档位文案按图形特征各说各话", () => {
    const box = renderSelected("echart-boxplot", { showAnnotation: true });
    for (const s of ["标注哪个数", "标注位置", "标注颜色", "标注字号"]) {
      expect(box, `箱线开标注后缺「${s}」`).toContain(s);
    }
    expect(box, "箱线不该出现 K 线措辞").not.toContain("标注哪一价");
    const k = renderSelected("echart-candlestick", { showAnnotation: true });
    expect(k, "K 线开标注后缺「标注哪一价」").toContain("标注哪一价");
    expect(k).toContain("标注位置");
    expect(k, "K 线不该出现箱线措辞").not.toContain("标注哪个数");
    // 关掉后子项收起（画布此刻真的没有标注 —— 与两端「showAnnotation !== true 不加键」同语义）
    expect(renderSelected("echart-boxplot", { showAnnotation: false }), "关掉标注子项仍占面板").not.toContain("标注哪个数");
  });
});

describe("属性面板：数据转换步骤编辑器（数据集折线图 2026-10-30 去 JSON 化收尾）", () => {
  test("出厂态：步骤卡片 + 两个添加入口；旧的「进阶写法」JSON 框措辞不再出现在面板", () => {
    const html = renderSelected("echart-line-dataset");
    expect(html, "缺「数据转换步骤」字段标题").toContain("数据转换步骤");
    expect(html).toContain("过滤行");
    expect(html).toContain("排序行");
    expect(html).toContain("不转换 = 表格里的数据原样出图");
    expect(html, "旧 JSON 框的措辞还挂着？").not.toContain("数据转换（进阶写法）");
    // Dataset 组里已无任何 json/textarea 字段（数据区最后一箱正式关箱）
    const schema = renderedRegistry().get("echart-line-dataset")?.configSchema ?? [];
    const dirty = schema
      .filter((f) => String(f.group) === "Dataset" && (String(f.type) === "json" || String(f.type) === "textarea"))
      .map((f) => String(f.key));
    expect(dirty, "Dataset 组仍有裸 JSON 输入框").toEqual([]);
  });

  test("已配步骤真实回显：过滤条件按列名显示、值原样进输入框；排序显示升降档", () => {
    const html = renderSelected("echart-line-dataset", {
      datasetTransform: [
        { type: "filter", config: { dimension: "product", "<>": "Milk Tea" } },
        { type: "sort", config: { dimension: "2016", order: "desc" } },
      ],
    });
    expect(html, "过滤步骤没回显出条件列").toContain("「product」列");
    expect(html, "比较值没进输入框").toContain('value="Milk Tea"');
    expect(html, "不等于档位没显示").toContain("不等于");
    expect(html, "排序步骤没显示降序档").toContain("从大到小");
    expect(html, "数值列名没作为排序候选出现").toContain("「2016」列");
  });

  test("表达不了的历史条目：亮「已原样透传」徽章并说明后果，绝不静默丢弃", () => {
    const html = renderSelected("echart-line-dataset", {
      datasetTransform: [
        { type: "filter", config: { dimension: "product", value: "Milk Tea" } },
        { type: "lookup", config: { dimension: "x" } },
      ],
    });
    expect(html).toContain("进阶写法 · 已原样透传");
    expect(html, "透传条目类型没告诉用户").toContain("lookup");
    expect(html).toContain("整体按旧方式");
    // 表单步骤依旧可见（透传不禁用编辑器，只说明当前真实生效路径）
    expect(html).toContain("过滤行");
  });
});

describe("属性面板：基础折线图（echart-line，2026-10-30 新增成员）", () => {
  test("出厂态：数据 / 坐标轴 / 系列与对比 / 视觉样式 / 通用组都在真实 DOM 里（不是只写在 schema）", () => {
    const html = renderSelected("echart-line", {});
    const must = [
      "图表数据",                       // series-values 可视化编辑器（无裸 JSON）
      "X 轴类型", "X 轴名称", "类目标签旋转", "Y 轴名称", "数值轴最小值",
      "显示 X 轴", "显示 Y 轴", "类目轴标签颜色", "数值轴标签颜色", "显示分隔线（数值轴网格）",
      "堆叠方式", "线条宽度", "线条类型", "线条颜色",
      "显示数据点", "面积填充", "阶梯线", "空值连线",
      "标题位置", "显示图例", "显示提示框", "数据缩放", "背景色", "开启动画",
    ];
    for (const t of must) expect(html, `基础折线图面板缺「${t}」`).toContain(t);
  });

  test("堆叠方式第一档就是「不堆叠」——本图出厂读趋势，不是读构成", () => {
    const f = (renderedRegistry().get("echart-line")?.configSchema ?? [])
      .find((x) => String(x.key) === "stack") as { options?: Array<{ value: unknown; label: unknown }> } | undefined;
    const opts = (f?.options ?? []).map((o) => String(o.value));
    expect(opts[0], "第一档必须是「不堆叠」，否则默认值与画面各说一套").toBe("");
    expect(opts).toEqual(["", "total", "percent"]);
  });

  test("子项按父开关收放：面积透明度跟面积填充，点形状与点大小跟显示数据点", () => {
    expect(renderSelected("echart-line", {}), "没开面积填充却摊出「面积透明度」= 改了不画的控件").not.toContain("面积透明度");
    const filled = renderSelected("echart-line", { areaStyle: true });
    expect(filled, "开了面积填充却没有「面积透明度」").toContain("面积透明度");
    // 数据点出厂是显示的 → 点形状/点大小必须在；显式关掉后必须收起
    const dots = renderSelected("echart-line", {});
    expect(dots).toContain("点形状");
    expect(dots).toContain("点大小");
    const noDots = renderSelected("echart-line", { showSymbol: false });
    expect(noDots, "关掉数据点后仍摊出点形状/点大小").not.toContain("点形状");
    expect(noDots).not.toContain("点大小");
  });

  test("未开标签时子项不占面板；本图数据项是单数值，不许出现「标签内容」档", () => {
    // 措辞撞车说明：坐标系组本身有「类目轴标签颜色 / 数值轴标签颜色」两项，
    // 因此「标签颜色」的显隐不能在 DOM 文本里判（永远为真/永远为假都是假锁）——
    // 那一项的 hidden 判据由 echart-line-basic.test.ts 按 schema 函数直接验。
    const html = renderSelected("echart-line", {});
    expect(html).toContain("显示数值标签");
    expect(html, "未开标签却摊出「标签位置」").not.toContain("标签位置");
    expect(html, "未开标签却摊出「标签字号」").not.toContain("标签字号");
    const on = renderSelected("echart-line", { showLabel: true });
    expect(on, "开了标签却没有「标签位置」").toContain("标签位置");
    expect(on, "开了标签却没有「标签字号」").toContain("标签字号");
    expect(on, "单数值数据项的图给了「标签内容」= 一档改了没反应").not.toContain("标签内容");
  });
});

/* ═══════════════════════════════════════════════════════════════════════════
   图表组 · 逐数据项配色（itemColors）在真实面板 DOM 里的样子（2026-10-30）
   配套的行为/两端同构锁在 codegen/__test__/echart-item-colors.test.ts。
   这里只管一件事：面板**看得见**这一列，且色块显示的是「这一项不选色时真正会拿到的颜色」。
   ═══════════════════════════════════════════════════════════════════════════ */

const countOf = (hay: string, needle: string) => hay.split(needle).length - 1;
/**
 * 只数色块自己那条提示。⚠ 必须带 `title="` 前缀：饼图「统一扇区颜色」的 help 文案里
 * 也写着「留色 = 按工业色板逐扇区循环」，裸数「留色 = 」会把它也算进去（首轮实测多 1）。
 */
const swatchCount = (html: string) => countOf(html, 'title="留色 = ');

describe("属性面板：图表逐数据项配色列（饼图 / 漏斗图）", () => {
  test("饼图出厂 5 个扇区 → 5 个色块，未选色时块上写的是回落色本尊", () => {
    const html = renderSelected("echart-pie", {});
    expect(swatchCount(html), "每个未选色的数据行都该有一个色块").toBe(5);
    // 回落表按位取（PIE_ITEM_COLORS）：第一块就是 #1089E7，不是猜的
    expect(html).toContain('title="留色 = #1089E7"');
    expect(html).toContain('title="留色 = #F57474"');
  });

  test("饼图「统一扇区颜色」有值时，色块跟着显示那个值（面板不许显示蓝、画面却是橙）", () => {
    const html = renderSelected("echart-pie", { pieColor: "#FF8800" });
    expect(countOf(html, 'title="留色 = #FF8800"'), "5 行都该显示全局色").toBe(5);
    expect(html).not.toContain('title="留色 = #1089E7"');
    // 色块 input 的 value 也必须是同一个颜色（用户看到的就是取色器里那一格）。
    // ⚠ 计数必须锁「数据行色块」自身那条 title→input 相邻链：全面板裸数 value="#FF8800"
    // 会把「统一扇区颜色」全局字段自己的两个镜像也数进来（color input + 同步文本框），
    // 那是全局字段的正常渲染，不是数据行 —— 首轮实测就是被这 2 个多计数拖红。
    const rowSwatches = html.match(/title="留色 = #FF8800"><input type="color" style="width:32px[^"]*" value="#FF8800"\/>/g) ?? [];
    expect(rowSwatches.length, "5 行数据色块的取色器里那一格都该是全局色").toBe(5);
  });

  test("某一行选过色 → 该行色块显示所选色并改口径说明优先级", () => {
    const html = renderSelected("echart-pie", { itemColors: ["#111111", "", "", "", ""] });
    expect(html).toContain('value="#111111"');
    expect(html).toContain("该项独立颜色（优先于全局色 / 调色板）");
    // 其余 4 行没选 → 仍是回落说明
    expect(swatchCount(html)).toBe(4);
  });

  test("漏斗图同样有这一列（阶段色 = 漏斗的读图习惯），回落取主题色板", () => {
    const html = renderSelected("echart-funnel", {});
    expect(swatchCount(html)).toBe(5);
    expect(html).toContain('title="留色 = #00c1de"');
  });

  test("没声明 colors 列的图：一个色块都不许多出来（散点 / 象形柱 / 涟漪散点 / 地图）", () => {
    for (const type of ["echart-scatter", "echart-pictorialbar", "echart-effectscatter", "echart-map"]) {
      const html = renderSelected(type, {});
      expect(swatchCount(html), `${type} 不该出现逐数据项色块`).toBe(0);
      expect(html, `${type} 不该出现「该项独立颜色」提示`).not.toContain("该项独立颜色");
    }
  });

  test("接口读取模式下这一列不占面板（数据由接口来，逐行色块无对应行可编辑）", () => {
    const html = renderSelected("echart-pie", { dataMode: "api", apiUrl: "https://api.example.com/x" });
    expect(swatchCount(html)).toBe(0);
    // 静态编辑器整套退场（添加钮/列头都没了），不是只藏色块留半套假表格
    expect(html).not.toContain("添加数据");
    // ⚠ 「接口数据映射」入口**故意不在属性栏**：数据源组被面板整组过滤
    // （判据唯一真源 shouldHidePropertyField，锁在 data-source-group-filter.test.ts，
    // 产品决策：数据接入统一在 API 配置面板）。映射面板的真实挂载与形状差异化
    // 由 chart-api-mapper-mount.test.ts 在接口配置面板侧逐图锁死。
    expect(html).not.toContain("接口数据映射");
  });
});

/* ═══════════════════════════════════════════════════════════════════════════
   图表组 · 逐系列配色（seriesColors）在真实面板 DOM 里的样子（2026-10-30）
   配套判据锁在 codegen/__test__/echart-series-colors.test.ts。
   本组只锁用户报的那一件事：**色块显示的颜色必须等于画布/发布页真正会用到的那个色**。
   旧实现把柱状图那套工业五色写死在 SeriesValuesEditor 里当缺省值，折线族实际却是
   「不写颜色 → 吃 echarts init 自带调色板」→ 色块是蓝的、线是另一个颜色。
   ═══════════════════════════════════════════════════════════════════════════ */

/** 逐系列色块：未选色时那条「不选色 = #xxxxxx」提示（与逐数据项的「留色 = 」刻意不同文案，两族各自可数） */
const seriesSwatchCount = (html: string) => countOf(html, 'title="不选色 = ');

describe("属性面板：图表逐系列配色色块（柱图 / 折线 / 堆叠折线 / 雷达）", () => {
  test("基础折线图出厂两系列 → 两个色块，写的是折线族回落色（不再是柱图那套工业五色）", () => {
    const html = renderSelected("echart-line", {});
    expect(seriesSwatchCount(html), "每个未配色的系列都该有一个色块").toBe(2);
    // 色块提示 + 取色器里那一格必须同值，且等于两端真正会画出的 LINE_SERIES_PALETTE[0..1]
    expect(html).toContain('title="不选色 = #00c1de"');
    expect(html).toContain('title="不选色 = #1089E7"');
    const s0 = html.match(/title="不选色 = #00c1de"><input type="color" style="width:32px[^"]*" value="#00c1de"\/>/);
    const s1 = html.match(/title="不选色 = #1089E7"><input type="color" style="width:32px[^"]*" value="#1089E7"\/>/);
    expect(s0, "第 1 系列色块里那一格显示的不是回落色").toBeTruthy();
    expect(s1, "第 2 系列色块里那一格显示的不是回落色").toBeTruthy();
  });

  test("折线「线条颜色」有值 → 未单独配色的系列色块跟着改口（面板说的「覆盖所有没单独配色的线」得是实话）", () => {
    const html = renderSelected("echart-line", { lineColor: "#FF8800" });
    expect(countOf(html, 'title="不选色 = #FF8800"'), "两系列都该显示全局线色").toBe(2);
    expect(html).not.toContain('title="不选色 = #00c1de"');
  });

  test("某系列选过色 → 该块显示所选色并改口径说明优先级，其余系列仍是回落", () => {
    const html = renderSelected("echart-line", { seriesColors: ["#111111", ""] });
    expect(html).toContain('value="#111111"');
    expect(html).toContain("该系列独立颜色（优先于全局色 / 调色板）");
    expect(seriesSwatchCount(html)).toBe(1);
    expect(html).toContain('title="不选色 = #1089E7"'); // 第 2 系列落色板第 2 位
  });

  test("柱状图出厂仍是工业五色（本轮修复没动它的既有观感）", () => {
    const html = renderSelected("echart-bar", {});
    expect(seriesSwatchCount(html), "柱图出厂单系列").toBe(1);
    expect(html).toContain('title="不选色 = #1089E7"');
  });

  test("雷达图回落 = 两端写死的 THEME_COLORS（不是柱图那套五色）", () => {
    const html = renderSelected("echart-radar", {});
    expect(seriesSwatchCount(html)).toBe(2);
    expect(html).toContain('title="不选色 = #00c1de"'); // THEME_COLORS[0]
    expect(html).toContain('title="不选色 = #1089E7"'); // THEME_COLORS[1]
  });

  test("历史洞值 [null,#f00] 不冒充颜色：色块落回落色，并老实说明「不选色」", () => {
    const html = renderSelected("echart-line", { seriesColors: [null, "#FF0000"] });
    expect(html).toContain('title="不选色 = #00c1de"');
    expect(html).not.toContain("null");
    expect(html).toContain('value="#FF0000"');
  });

  test("没声明 colors 列的折线三兄弟不出色块（面板无入口 = 不该让人误以为能逐系列配色）", () => {
    for (const type of ["echart-line-polar", "echart-line-sparkline", "echart-line-dataset"]) {
      const html = renderSelected(type, {});
      expect(seriesSwatchCount(html), `${type} 不该出现逐系列色块`).toBe(0);
      expect(html, `${type} 不该出现「该系列独立颜色」提示`).not.toContain("该系列独立颜色");
    }
  });
});
