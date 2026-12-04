import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { authEnabledField } from "../data/authMode";

export function registerTag(): void {
  // ─── 标签 ───
  componentRegistry.register({
    type: "tag",
    name: i18n.t("editor:tag.name_标签_111"),
    icon: "label",
    description: i18n.t("editor:tag.description_标签组件_支持颜色预设_风格_尺寸_109"),
    category: "ccat_basic",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 80, height: 26 },
    minSize: { width: 40, height: 18 },
    defaultConfig: {
      text: i18n.t("editor:tag.text_标签_110"),
      colorPreset: "primary",
      variant: "light",
      size: "medium",
      closable: false,
      icon: "",
      iconSize: 14,
      customBg: "",
      customColor: "",
      customBorder: "",
      borderRadius: 4,
      fontSize: 0,
      fontWeight: "normal",
      // —— 数据感知状态 ——
      // canonical 值与 metric/progress 对齐：static/api（旧场景残留 "plain" 在两端按非 api 即静态处理）
      dataMode: "static",
      apiUrl: "",
      apiMethod: "GET",
      apiDataPath: "",
      apiInterval: 0,           // 秒，0=仅拉取一次（旧键 bindInterval 作为回退仍被读取）
      authEnabled: false,
      judgeMode: "exact",       // exact=精确值匹配；threshold=数值阈值判色
      valuePolicies: [],        // [{value, preset}] 值→预设映射
      thresholds: [],           // [{threshold, preset}] 数值边界(≥)→预设映射
      useValueAsText: false,    // true=用返回值当文字
      emptyWhen: "emptyValue",
      showWhenEmpty: true,
      hideOnError: false,
      showLoading: true,       // 首次请求期间显示灰色加载态
      bindTimeout: 0,          // 请求超时(秒)，0=不设超时
      errorPreset: "error",    // 请求失败未隐藏时的状态色
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/TagRenderer").then(m => ({ default: m.TagRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "text", label: i18n.t("editor:tag.label_文字_1"), type: "text", group: i18n.t("editor:tag.group_内容_81") },
      { key: "icon", label: i18n.t("editor:tag.label_图标_2"), type: "icon-picker", group: i18n.t("editor:tag.group_内容_82") },
      { key: "iconSize", label: i18n.t("editor:tag.label_图标大小_3"), type: "number", min: 10, max: 24, group: i18n.t("editor:tag.group_内容_83") },
      { key: "closable", label: i18n.t("editor:tag.label_可关闭_4"), type: "toggle", group: i18n.t("editor:tag.group_内容_84") },
      // —— 数据源（纯取数配置：网站编辑器属性栏过滤本分组，入口 = API 标签页「切换为接口读取」）——
      { key: "apiUrl", label: i18n.t("editor:tag.label_状态接口地址_5"), type: "text", group: i18n.t("editor:tag.group_数据源_85"), hidden: (c) => c.dataMode !== "api",
        placeholder: "https://…/api/order/status", help: i18n.t("editor:tag.help_完整地址直连_相对路径自动拼接全局_112") },
      { key: "apiMethod", label: i18n.t("editor:tag.label_请求方式_6"), type: "select", group: i18n.t("editor:tag.group_数据源_86"), hidden: (c) => c.dataMode !== "api",
        options: [
          { label: "GET", value: "GET" },
          { label: "POST", value: "POST" },
        ] },
      { key: "apiDataPath", label: i18n.t("editor:tag.label_取值路径_7"), type: "text", group: i18n.t("editor:tag.group_数据源_87"), hidden: (c) => c.dataMode !== "api",
        placeholder: "data.status / data", help: i18n.t("editor:tag.help_从响应取此路径的值进行映射与判断_留_113") },
      { key: "apiInterval", label: i18n.t("editor:tag.label_轮询间隔_秒_8"), type: "number", min: 0, group: i18n.t("editor:tag.group_数据源_88"), hidden: (c) => c.dataMode !== "api",
        help: i18n.t("editor:tag.help_0_仅拉取一次_旧键_bindInt_114") },
      authEnabledField({ hidden: (c) => c.dataMode !== "api" }),
      // —— 状态映射（判色规则属组件行为而非数据获取，属性栏直接可见可配）——
      { key: "dataMode", label: i18n.t("editor:tag.label_数据模式_9"), type: "select", group: i18n.t("editor:tag.group_状态映射_89"), defaultValue: "static",
        help: i18n.t("editor:tag.help_静态_固定文字与颜色_绑定接口_按接_115"),
        options: [
          { label: i18n.t("editor:tag.label_静态_10"), value: "static" },
          { label: i18n.t("editor:tag.label_绑定接口判态_11"), value: "api" },
        ] },
      { key: "judgeMode", label: i18n.t("editor:tag.label_判色方式_12"), type: "select", group: i18n.t("editor:tag.group_状态映射_90"), hidden: (c) => c.dataMode !== "api", defaultValue: "exact",
        help: i18n.t("editor:tag.help_精确值_返回某值时套用预设色_数值区_116"),
        options: [
          { label: i18n.t("editor:tag.label_精确值匹配_13"), value: "exact" },
          { label: i18n.t("editor:tag.label_数值区间_阈值_14"), value: "threshold" },
        ] },
      { key: "valuePolicies", label: i18n.t("editor:tag.label_值_状态映射_15"), type: "list-editor", group: i18n.t("editor:tag.group_状态映射_91"), hidden: (c) => c.dataMode !== "api",
        itemLabelKey: "preset", addItemLabel: i18n.t("editor:tag.addItemLabel_添加映射_125"),
        help: i18n.t("editor:tag.help_接口返回该值时套用对应颜色预设_未命_117"),
        itemFields: [
          { key: "value", label: i18n.t("editor:tag.label_返回值_16"), type: "text", defaultValue: "" },
          { key: "preset", label: i18n.t("editor:tag.label_状态色_17"), type: "select", defaultValue: "success",
            options: [
              { label: i18n.t("editor:tag.label_默认_18"), value: "default" },
              { label: i18n.t("editor:tag.label_主要_19"), value: "primary" },
              { label: i18n.t("editor:tag.label_成功_20"), value: "success" },
              { label: i18n.t("editor:tag.label_警告_21"), value: "warning" },
              { label: i18n.t("editor:tag.label_错误_22"), value: "error" },
              { label: i18n.t("editor:tag.label_信息_23"), value: "info" },
              { label: i18n.t("editor:tag.label_紫色_24"), value: "purple" },
              { label: i18n.t("editor:tag.label_青色_25"), value: "cyan" },
            ] },
        ] },
      { key: "thresholds", label: i18n.t("editor:tag.label_阈值_状态色_26"), type: "list-editor", group: i18n.t("editor:tag.group_状态映射_92"), hidden: (c) => c.dataMode !== "api" || c.judgeMode !== "threshold",
        itemLabelKey: "threshold", addItemLabel: i18n.t("editor:tag.addItemLabel_添加阈值_126"),
        help: i18n.t("editor:tag.help_从上到下依次判断_返回值_阈值_命中_118"),
        itemFields: [
          { key: "threshold", label: i18n.t("editor:tag.label_阈值_27"), type: "number", defaultValue: 0 },
          { key: "preset", label: i18n.t("editor:tag.label_状态色_28"), type: "select", defaultValue: "success",
            options: [
              { label: i18n.t("editor:tag.label_默认_29"), value: "default" },
              { label: i18n.t("editor:tag.label_主要_30"), value: "primary" },
              { label: i18n.t("editor:tag.label_成功_31"), value: "success" },
              { label: i18n.t("editor:tag.label_警告_32"), value: "warning" },
              { label: i18n.t("editor:tag.label_错误_33"), value: "error" },
              { label: i18n.t("editor:tag.label_信息_34"), value: "info" },
              { label: i18n.t("editor:tag.label_紫色_35"), value: "purple" },
              { label: i18n.t("editor:tag.label_青色_36"), value: "cyan" },
            ] },
        ] },
      { key: "useValueAsText", label: i18n.t("editor:tag.label_用返回值当文字_37"), type: "toggle", group: i18n.t("editor:tag.group_状态映射_93"), hidden: (c) => c.dataMode !== "api",
        help: i18n.t("editor:tag.help_开启后把接口返回值直接作为标签文字显_119") },
      { key: "emptyWhen", label: i18n.t("editor:tag.label_判空规则_38"), type: "select", group: i18n.t("editor:tag.group_状态映射_94"), hidden: (c) => c.dataMode !== "api",
        options: [
          { label: i18n.t("editor:tag.label_空值_空对象_39"), value: "emptyValue" },
          { label: i18n.t("editor:tag.label_空数组_40"), value: "emptyArray" },
          { label: i18n.t("editor:tag.label_等于_0_41"), value: "zero" },
          { label: i18n.t("editor:tag.label_为假值_42"), value: "falsy" },
        ] },
      { key: "showWhenEmpty", label: i18n.t("editor:tag.label_空值显示_43"), type: "toggle", group: i18n.t("editor:tag.group_状态映射_95"), hidden: (c) => c.dataMode !== "api",
        help: i18n.t("editor:tag.help_开_返回值算空则显示_保持静态外观_120") },
      { key: "hideOnError", label: i18n.t("editor:tag.label_请求失败隐藏_44"), type: "toggle", group: i18n.t("editor:tag.group_状态映射_96"), hidden: (c) => c.dataMode !== "api" },
      { key: "showLoading", label: i18n.t("editor:tag.label_加载态_45"), type: "toggle", group: i18n.t("editor:tag.group_状态映射_97"), hidden: (c) => c.dataMode !== "api", defaultValue: true,
        help: i18n.t("editor:tag.help_首次请求期间显示灰色加载态_避免空白_121") },
      { key: "bindTimeout", label: i18n.t("editor:tag.label_请求超时_秒_46"), type: "number", min: 0, group: i18n.t("editor:tag.group_状态映射_98"), hidden: (c) => c.dataMode !== "api",
        help: i18n.t("editor:tag.help_0_不设超时_超过时限按请求失败处理_122") },
      { key: "errorPreset", label: i18n.t("editor:tag.label_失败状态色_47"), type: "select", group: i18n.t("editor:tag.group_状态映射_99"), hidden: (c) => c.dataMode !== "api", defaultValue: "error",
        help: i18n.t("editor:tag.help_请求失败且未开启_请求失败隐藏_时套_123"),
        options: [
          { label: i18n.t("editor:tag.label_默认_48"), value: "default" },
          { label: i18n.t("editor:tag.label_主要_49"), value: "primary" },
          { label: i18n.t("editor:tag.label_成功_50"), value: "success" },
          { label: i18n.t("editor:tag.label_警告_51"), value: "warning" },
          { label: i18n.t("editor:tag.label_错误_52"), value: "error" },
          { label: i18n.t("editor:tag.label_信息_53"), value: "info" },
          { label: i18n.t("editor:tag.label_紫色_54"), value: "purple" },
          { label: i18n.t("editor:tag.label_青色_55"), value: "cyan" },
        ] },
      // —— 样式 ——
      { key: "colorPreset", label: i18n.t("editor:tag.label_颜色预设_56"), type: "select", group: i18n.t("editor:tag.group_样式_100"),
        options: [
          { label: i18n.t("editor:tag.label_默认_57"), value: "default" },
          { label: i18n.t("editor:tag.label_主要_58"), value: "primary" },
          { label: i18n.t("editor:tag.label_成功_59"), value: "success" },
          { label: i18n.t("editor:tag.label_警告_60"), value: "warning" },
          { label: i18n.t("editor:tag.label_错误_61"), value: "error" },
          { label: i18n.t("editor:tag.label_信息_62"), value: "info" },
          { label: i18n.t("editor:tag.label_紫色_63"), value: "purple" },
          { label: i18n.t("editor:tag.label_青色_64"), value: "cyan" },
        ] },
      { key: "variant", label: i18n.t("editor:tag.label_风格_65"), type: "select", group: i18n.t("editor:tag.group_样式_101"),
        options: [
          { label: i18n.t("editor:tag.label_浅色_66"), value: "light" },
          { label: i18n.t("editor:tag.label_描边_67"), value: "outlined" },
          { label: i18n.t("editor:tag.label_填充_68"), value: "filled" },
        ] },
      { key: "size", label: i18n.t("editor:tag.label_尺寸_69"), type: "select", group: i18n.t("editor:tag.group_样式_102"),
        options: [
          { label: i18n.t("editor:tag.label_小_70"), value: "small" },
          { label: i18n.t("editor:tag.label_中_71"), value: "medium" },
          { label: i18n.t("editor:tag.label_大_72"), value: "large" },
        ] },
      { key: "customBg", label: i18n.t("editor:tag.label_自定义背景_73"), type: "color", group: i18n.t("editor:tag.group_样式_103") },
      { key: "customColor", label: i18n.t("editor:tag.label_自定义文字色_74"), type: "color", group: i18n.t("editor:tag.group_样式_104") },
      { key: "customBorder", label: i18n.t("editor:tag.label_自定义描边色_75"), type: "color", group: i18n.t("editor:tag.group_样式_105"),
        help: i18n.t("editor:tag.help_仅描边风格生效_留空用预设描边色_124") },
      { key: "borderRadius", label: i18n.t("editor:tag.label_圆角_76"), type: "number", min: 0, max: 20, group: i18n.t("editor:tag.group_样式_106") },
      { key: "fontSize", label: i18n.t("editor:tag.label_字号_0_自动_77"), type: "number", min: 0, max: 24, group: i18n.t("editor:tag.group_样式_107") },
      { key: "fontWeight", label: i18n.t("editor:tag.label_字重_78"), type: "select", group: i18n.t("editor:tag.group_样式_108"),
        options: [
          { label: i18n.t("editor:tag.label_正常_79"), value: "normal" },
          { label: i18n.t("editor:tag.label_加粗_80"), value: "bold" },
          { label: "500", value: "500" },
          { label: "600", value: "600" },
        ] },
    ],
  });
}
