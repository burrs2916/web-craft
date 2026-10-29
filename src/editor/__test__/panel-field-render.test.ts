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
 * ⚠️ 2026-10-16 起「真的渲染」的边界收窄：**只有简单内联控件**（text/textarea 无 placeholder、
 * select、color）的 help 以 ⓘ 形态渲染；复合编辑器（map-editor / tree-editor /
 * cascader-options / list-editor 等）的 ⓘ 被用户判定「没有实际的作用、还会导致页面有问题」
 * 一律删除（help 文案仍留在 schema，判据与源码锁见 number-field-help-inline.test.ts）。
 * table-editor / json-data 的 help 由编辑器内部 caption 呈现，不在此列。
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
  /* ⚠️ hookTimeout=120s：beforeAll 动态 import 拉起整个属性面板组件链
     （registerXxx + 全部 fields + TreeListEditor/ObjectListEditor），
     node 测试环境冷启动实测 16s+，默认 10s hook 超时会把整组用例判死。 */
}, 120_000);

describe("属性面板：field.help 必须真的渲染", () => {
  test("级联选择：简单内联字段的帮助文案在 DOM；复合编辑器「选项数据」不再渲染 ⓘ（2026-10-16）", () => {
    const html = renderSelected("form-cascader");
    // 「选项数据」四个字来自 diagnose 的 detail 文案（留空时提示在用内置示例），与 ⓘ 无关
    expect(html).toContain("选项数据");
    // 选项数据是 cascader-options 复合编辑器：ⓘ 只有 hover tooltip、没有实际作用，
    // 还会压住页面控件（2026-10-16 用户实测，同 number/toggle 口径）→ 不再渲染
    expect(html).not.toContain("逐条编辑显示名与提交值");
    // select（默认选中路径）与无 placeholder 的 text（路径分隔符）仍在保留面
    expect(html).toContain("各级提交值用 / 分隔");
    expect(html).toContain("既用于触发器上的路径显示");
  });

  test("帮助渲染是通用能力，不是级联专属（评分组件同样可见）", () => {
    const html = renderSelected("form-rate");
    // helperText 是无 placeholder 的 text 字段（ⓘ 落在输入框缺口空位、不压控件，仍渲染）
    expect(html).toContain("控件下方常驻说明文字，校验出错时让位");
  });

  test("隐藏字段连帮助一起不渲染（不留「有说明没控件」的孤儿文案）", () => {
    // separator 仅「显示完整路径」开启（或提交口径为路径）时可见
    // ⚠️ 曾用 labelGap 做样例，但它是 number 类型 —— number 字段按用户判定不再渲染
    // help ⓘ（见 number-field-help-inline.test.ts），显示态断言会假失败，故换 text 字段。
    const hidden = renderSelected("form-cascader", { showPath: false, submitMode: "value" });
    expect(hidden).not.toContain("既用于触发器上的路径显示");
    const shown = renderSelected("form-cascader", { showPath: true });
    expect(shown).toContain("既用于触发器上的路径显示");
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
    expect(SRC).toContain("field.label !== (field.addItemLabel ?? \"添加条目\")");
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
