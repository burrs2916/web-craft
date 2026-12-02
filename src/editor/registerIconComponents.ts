import i18n from "../core/i18n";
import { componentRegistry, lazy } from "./registryCore";
import { dataSourceSchemaFields } from "./dataSourceFields";
import { DEFAULT_ICON_REF, parseIconItems } from "./data/iconStyle";

/**
 * 图标组件组注册（ccat_icon）
 *
 * 本组此前面向"图标"的能力是**不存在的**：Material 图标只作为导航/按钮等组件的
 * 内嵌装饰出现，没有独立可拖拽、可绑定数据、可单独调样式的图标组件。
 *
 * 三个组件的共同约定：
 * 1. 图标引用口径 → `editor/data/iconStyle.ts`（归一 + 样式 + 列表数据），两端只读它。
 * 2. 图标渲染管线 → 编辑区 `IconResolver.resolveIcon`；发布端 `iconPipeline.renderMenuIcon`。
 *    支持 `material:<name>` / `custom-<id>` / `http(s):` / `data:` / `text:` / emoji 六种引用，
 *    空值落 `material:widgets`（两端同一默认）。
 * 3. 动态数据 + 认证联动 → 与认证组件组同一套：编辑区 `useApiDataFetch`（`authEnabled` 三态
 *    透传 `websiteAuthStore`），发布端 `dataLoaderScript`（`__WC_AUTH_ENABLED` / `__WC_TOKEN_*`
 *    + `auth-state-change` 事件重取）。认证站点与纯静态站点都能用同一份配置。
 * 4. 居中 + 随框等比缩放 → 与评分/分页同一公式（`editor/data/scaleFit.ts` 的 fitFactor），
 *    发布端 `codegen/scaleFit.ts` 用 transform 实现（不触发重排）。
 */
export function registerIconComponents(): void {

  // ─────────────────────────────────────────────────────────────
  // 单图标
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "icon",
    name: i18n.t("editor:registerIconComponents.name_图标_180"),
    icon: "star",
    description: i18n.t("editor:registerIconComponents.description_单个图标_六种图标来源_尺寸_配色_176"),
    category: "ccat_icon",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 64, height: 64 },
    minSize: { width: 24, height: 24 },
    defaultConfig: {
      icon: DEFAULT_ICON_REF,
      size: 32,
      label: "",
      href: "",
      linkTarget: "_blank",
      // 配色
      color: "",
      bgColor: "transparent",
      padding: 0,
      borderRadius: 0,
      borderWidth: 0,
      borderColor: "rgba(255,255,255,0.2)",
      borderStyle: "solid",
      shadow: false,
      opacity: 1,
      // 变换
      rotate: 0,
      flipH: false,
      flipV: false,
      spin: false,
      spinDuration: 2,
      hoverScale: 1,
      hoverDuration: 0.25,
      // 布局
      scaleFit: true,
      align: "center",
      layout: "horizontal",
      gap: 8,
      labelSize: 13,
      labelColor: "rgba(255,255,255,0.85)",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/IconRenderer").then(m => ({ default: m.IconRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "icon", label: i18n.t("editor:registerIconComponents.label_图标_1"), type: "icon-picker", group: i18n.t("editor:registerIconComponents.group_内容_107"),
        help: i18n.t("editor:registerIconComponents.help_支持_Material_图标_自定义_183") },
      { key: "size", label: i18n.t("editor:registerIconComponents.label_图标尺寸_2"), type: "number", min: 6, max: 400, group: i18n.t("editor:registerIconComponents.group_内容_108"),
        help: i18n.t("editor:registerIconComponents.help_自然尺寸_开启_随拖动框等比缩放_时_184") },
      { key: "label", label: i18n.t("editor:registerIconComponents.label_说明文字_3"), type: "text", group: i18n.t("editor:registerIconComponents.group_内容_109"), help: i18n.t("editor:registerIconComponents.help_留空则只显示图标_185") },
      { key: "layout", label: i18n.t("editor:registerIconComponents.label_图标文字排布_4"), type: "select", group: i18n.t("editor:registerIconComponents.group_内容_110"),
        hidden: (c) => !c.label,
        options: [
          { label: i18n.t("editor:registerIconComponents.label_横向_5"), value: "horizontal" },
          { label: i18n.t("editor:registerIconComponents.label_纵向_6"), value: "vertical" },
        ] },
      { key: "gap", label: i18n.t("editor:registerIconComponents.label_图标与文字间距_7"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerIconComponents.group_内容_111"),
        hidden: (c) => !c.label },
      { key: "labelSize", label: i18n.t("editor:registerIconComponents.label_文字字号_8"), type: "number", min: 6, max: 80, group: i18n.t("editor:registerIconComponents.group_内容_112"),
        hidden: (c) => !c.label },
      { key: "labelColor", label: i18n.t("editor:registerIconComponents.label_文字颜色_9"), type: "color", group: i18n.t("editor:registerIconComponents.group_内容_113"),
        hidden: (c) => !c.label },
      // —— 数据源（共享字段组：接口动态图标 + 认证三态） ——
      ...dataSourceSchemaFields,
      // —— 配色与容器 ——
      { key: "color", label: i18n.t("editor:registerIconComponents.label_图标颜色_10"), type: "color", group: i18n.t("editor:registerIconComponents.group_样式_114"),
        help: i18n.t("editor:registerIconComponents.help_留空跟随文字色_currentCol_186") },
      { key: "bgColor", label: i18n.t("editor:registerIconComponents.label_背景色_11"), type: "color", group: i18n.t("editor:registerIconComponents.group_样式_115") },
      { key: "padding", label: i18n.t("editor:registerIconComponents.label_内边距_12"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerIconComponents.group_样式_116") },
      { key: "borderRadius", label: i18n.t("editor:registerIconComponents.label_圆角_13"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerIconComponents.group_样式_117"),
        help: i18n.t("editor:registerIconComponents.help_面板值为倍数_实际像素_值_主题圆角_187") },
      { key: "borderWidth", label: i18n.t("editor:registerIconComponents.label_边框宽度_14"), type: "number", min: 0, max: 12, group: i18n.t("editor:registerIconComponents.group_样式_118") },
      { key: "borderStyle", label: i18n.t("editor:registerIconComponents.label_边框线型_15"), type: "select", group: i18n.t("editor:registerIconComponents.group_样式_119"),
        hidden: (c) => !c.borderWidth,
        options: [
          { label: i18n.t("editor:registerIconComponents.label_实线_16"), value: "solid" },
          { label: i18n.t("editor:registerIconComponents.label_虚线_17"), value: "dashed" },
          { label: i18n.t("editor:registerIconComponents.label_点线_18"), value: "dotted" },
        ] },
      { key: "borderColor", label: i18n.t("editor:registerIconComponents.label_边框颜色_19"), type: "color", group: i18n.t("editor:registerIconComponents.group_样式_120"), hidden: (c) => !c.borderWidth },
      { key: "shadow", label: i18n.t("editor:registerIconComponents.label_投影_20"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_样式_121") },
      { key: "opacity", label: i18n.t("editor:registerIconComponents.label_不透明度_21"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:registerIconComponents.group_样式_122") },
      // —— 变换 ——
      { key: "rotate", label: i18n.t("editor:registerIconComponents.label_旋转角度_22"), type: "number", min: -360, max: 360, group: i18n.t("editor:registerIconComponents.group_变换_123") },
      { key: "flipH", label: i18n.t("editor:registerIconComponents.label_水平翻转_23"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_变换_124") },
      { key: "flipV", label: i18n.t("editor:registerIconComponents.label_垂直翻转_24"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_变换_125") },
      { key: "spin", label: i18n.t("editor:registerIconComponents.label_持续旋转_25"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_变换_126"), help: i18n.t("editor:registerIconComponents.help_常用于加载_刷新类图标_188") },
      { key: "spinDuration", label: i18n.t("editor:registerIconComponents.label_旋转周期_秒_26"), type: "number", min: 0.2, max: 20, step: 0.1, group: i18n.t("editor:registerIconComponents.group_变换_127"),
        hidden: (c) => !c.spin },
      { key: "hoverScale", label: i18n.t("editor:registerIconComponents.label_悬浮放大倍数_27"), type: "number", min: 1, max: 3, step: 0.05, group: i18n.t("editor:registerIconComponents.group_变换_128") },
      { key: "hoverDuration", label: i18n.t("editor:registerIconComponents.label_过渡时长_秒_28"), type: "number", min: 0, max: 5, step: 0.05, group: i18n.t("editor:registerIconComponents.group_变换_129") },
      // —— 行为与布局 ——
      { key: "href", label: i18n.t("editor:registerIconComponents.label_跳转链接_29"), type: "text", group: i18n.t("editor:registerIconComponents.group_行为_130"), placeholder: "https://example.com" },
      { key: "linkTarget", label: i18n.t("editor:registerIconComponents.label_打开方式_30"), type: "select", group: i18n.t("editor:registerIconComponents.group_行为_131"), hidden: (c) => !c.href,
        options: [
          { label: i18n.t("editor:registerIconComponents.label_新窗口_31"), value: "_blank" },
          { label: i18n.t("editor:registerIconComponents.label_当前窗口_32"), value: "_self" },
        ] },
      // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
      { key: "linkType", label: i18n.t("editor:registerIconComponents.label_链接类型_33"), type: "select", group: i18n.t("editor:registerIconComponents.group_行为_132"), hidden: (c) => !c.href,
        options: [
          { label: i18n.t("editor:registerIconComponents.label_站内页面_切视图_34"), value: "page" },
          { label: i18n.t("editor:registerIconComponents.label_外部链接_35"), value: "url" },
          { label: i18n.t("editor:registerIconComponents.label_锚点滚动_36"), value: "anchor" },
        ] },
      { key: "sourceUrl", label: i18n.t("editor:registerIconComponents.label_源站_URL_37"), type: "text", group: i18n.t("editor:registerIconComponents.group_行为_133"), defaultValue: "", hidden: () => true,
        help: i18n.t("editor:registerIconComponents.help_反推溯源字段_面板恒隐藏_目标视图缺_189") },
      { key: "align", label: i18n.t("editor:registerIconComponents.label_水平对齐_38"), type: "select", group: i18n.t("editor:registerIconComponents.group_布局_134"),
        options: [
          { label: i18n.t("editor:registerIconComponents.label_左_39"), value: "left" },
          { label: i18n.t("editor:registerIconComponents.label_居中_40"), value: "center" },
          { label: i18n.t("editor:registerIconComponents.label_右_41"), value: "right" },
        ] },
      { key: "scaleFit", label: i18n.t("editor:registerIconComponents.label_随拖动框等比缩放_42"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_布局_135"),
        help: i18n.t("editor:registerIconComponents.help_开_图标按拖动框尺寸整体等比缩放并居_190") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 图标列表
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "icon-list",
    name: i18n.t("editor:registerIconComponents.name_图标列表_181"),
    icon: "view_list",
    description: i18n.t("editor:registerIconComponents.description_图标_文字的条目列表_横向_纵向排布_177"),
    category: "ccat_icon",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 320, height: 80 },
    minSize: { width: 120, height: 32 },
    defaultConfig: {
      items: `dashboard|${i18n.t("editor:registerIconComponents.item_总览_1")}\nbar_chart|${i18n.t("editor:registerIconComponents.item_统计_2")}\nsettings|${i18n.t("editor:registerIconComponents.item_设置_3")}`,
      layout: "horizontal",
      columns: 0,
      // 图标
      iconSize: 20,
      iconColor: "",
      // 文字
      labelSize: 13,
      labelColor: "rgba(255,255,255,0.85)",
      // 条目
      gap: 16,
      itemPadding: 6,
      itemBgColor: "transparent",
      itemRadius: 0,
      itemBorderWidth: 0,
      itemBorderColor: "rgba(255,255,255,0.12)",
      hoverBgColor: "rgba(255,255,255,0.08)",
      align: "left",
      scaleFit: true,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/IconListRenderer").then(m => ({ default: m.IconListRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "items", label: i18n.t("editor:registerIconComponents.label_条目_43"), type: "list-editor", group: i18n.t("editor:registerIconComponents.group_内容_136"),
        itemLabelKey: "label", itemSummaryKeys: ["value"], addItemLabel: i18n.t("editor:registerIconComponents.addItemLabel_添加条目_200"),
        help: i18n.t("editor:registerIconComponents.help_逐条添加_选图标_填文字_可选_填提_191"),
        itemNormalize: (raw) => parseIconItems(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          { key: "icon", label: i18n.t("editor:registerIconComponents.label_图标_44"), type: "icon-picker", defaultValue: "material:star" },
          { key: "label", label: i18n.t("editor:registerIconComponents.label_文字_45"), type: "text", placeholder: i18n.t("editor:registerIconComponents.placeholder_如_收藏_105") },
          { key: "value", label: i18n.t("editor:registerIconComponents.label_提交值_可空_46"), type: "text", placeholder: i18n.t("editor:registerIconComponents.placeholder_点击时传给外部的值_106") },
        ] },
      { key: "layout", label: i18n.t("editor:registerIconComponents.label_排布方向_47"), type: "select", group: i18n.t("editor:registerIconComponents.group_内容_137"),
        options: [
          { label: i18n.t("editor:registerIconComponents.label_横向_48"), value: "horizontal" },
          { label: i18n.t("editor:registerIconComponents.label_纵向_49"), value: "vertical" },
        ] },
      { key: "columns", label: i18n.t("editor:registerIconComponents.label_列数_仅横向_50"), type: "number", min: 0, max: 12, group: i18n.t("editor:registerIconComponents.group_内容_138"),
        help: i18n.t("editor:registerIconComponents.help_0_自动排列不换行_192"), hidden: (c) => c.layout === "vertical" },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // —— 图标 ——
      { key: "iconSize", label: i18n.t("editor:registerIconComponents.label_图标尺寸_51"), type: "number", min: 6, max: 120, group: i18n.t("editor:registerIconComponents.group_图标_139") },
      { key: "iconColor", label: i18n.t("editor:registerIconComponents.label_图标颜色_52"), type: "color", group: i18n.t("editor:registerIconComponents.group_图标_140"), help: i18n.t("editor:registerIconComponents.help_留空跟随文字色_193") },
      // —— 文字 ——
      { key: "labelSize", label: i18n.t("editor:registerIconComponents.label_文字字号_53"), type: "number", min: 6, max: 60, group: i18n.t("editor:registerIconComponents.group_文字_141") },
      { key: "labelColor", label: i18n.t("editor:registerIconComponents.label_文字颜色_54"), type: "color", group: i18n.t("editor:registerIconComponents.group_文字_142") },
      // —— 条目样式 ——
      { key: "gap", label: i18n.t("editor:registerIconComponents.label_条目间距_55"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerIconComponents.group_条目_143") },
      { key: "itemPadding", label: i18n.t("editor:registerIconComponents.label_条目内边距_56"), type: "number", min: 0, max: 40, group: i18n.t("editor:registerIconComponents.group_条目_144") },
      { key: "itemBgColor", label: i18n.t("editor:registerIconComponents.label_条目背景色_57"), type: "color", group: i18n.t("editor:registerIconComponents.group_条目_145") },
      { key: "itemRadius", label: i18n.t("editor:registerIconComponents.label_条目圆角_58"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerIconComponents.group_条目_146") },
      { key: "itemBorderWidth", label: i18n.t("editor:registerIconComponents.label_条目边框宽度_59"), type: "number", min: 0, max: 8, group: i18n.t("editor:registerIconComponents.group_条目_147") },
      { key: "itemBorderColor", label: i18n.t("editor:registerIconComponents.label_条目边框颜色_60"), type: "color", group: i18n.t("editor:registerIconComponents.group_条目_148"), hidden: (c) => !c.itemBorderWidth },
      { key: "hoverBgColor", label: i18n.t("editor:registerIconComponents.label_条目悬浮背景色_61"), type: "color", group: i18n.t("editor:registerIconComponents.group_条目_149") },
      // —— 布局 ——
      { key: "align", label: i18n.t("editor:registerIconComponents.label_水平对齐_62"), type: "select", group: i18n.t("editor:registerIconComponents.group_布局_150"),
        options: [
          { label: i18n.t("editor:registerIconComponents.label_左_63"), value: "left" },
          { label: i18n.t("editor:registerIconComponents.label_居中_64"), value: "center" },
          { label: i18n.t("editor:registerIconComponents.label_右_65"), value: "right" },
        ] },
      { key: "scaleFit", label: i18n.t("editor:registerIconComponents.label_随拖动框等比缩放_66"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_布局_151") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 图标按钮
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "icon-button",
    name: i18n.t("editor:registerIconComponents.name_图标按钮_182"),
    icon: "smart_button",
    description: i18n.t("editor:registerIconComponents.description_带图标_可含文字_的按钮_实心_描边_178"),
    category: "ccat_icon",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 120, height: 40 },
    minSize: { width: 40, height: 28 },
    defaultConfig: {
      icon: "material:add",
      text: i18n.t("editor:registerIconComponents.text_新建_179"),
      variant: "solid",
      size: "medium",
      color: "#2196F3",
      textColor: "",
      iconColor: "",
      fontSize: 13,
      paddingX: 16,
      gap: 6,
      borderRadius: 4,
      borderWidth: 1,
      shadow: false,
      opacity: 1,
      hoverBgColor: "",
      hoverScale: 1,
      hoverDuration: 0.25,
      disabled: false,
      href: "",
      linkTarget: "_blank",
      scaleFit: true,
      align: "left",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/IconButtonRenderer").then(m => ({ default: m.IconButtonRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "icon", label: i18n.t("editor:registerIconComponents.label_图标_67"), type: "icon-picker", group: i18n.t("editor:registerIconComponents.group_内容_152") },
      { key: "text", label: i18n.t("editor:registerIconComponents.label_按钮文字_68"), type: "text", group: i18n.t("editor:registerIconComponents.group_内容_153"), help: i18n.t("editor:registerIconComponents.help_留空则为纯图标按钮_194") },
      { key: "variant", label: i18n.t("editor:registerIconComponents.label_形态_69"), type: "select", group: i18n.t("editor:registerIconComponents.group_内容_154"),
        options: [
          { label: i18n.t("editor:registerIconComponents.label_实心_70"), value: "solid" },
          { label: i18n.t("editor:registerIconComponents.label_描边_71"), value: "outline" },
          { label: i18n.t("editor:registerIconComponents.label_文字_72"), value: "text" },
        ] },
      { key: "size", label: i18n.t("editor:registerIconComponents.label_尺寸_73"), type: "select", group: i18n.t("editor:registerIconComponents.group_内容_155"),
        options: [
          { label: i18n.t("editor:registerIconComponents.label_小_74"), value: "small" },
          { label: i18n.t("editor:registerIconComponents.label_中_75"), value: "medium" },
          { label: i18n.t("editor:registerIconComponents.label_大_76"), value: "large" },
        ] },
      // —— 数据源（共享字段组：接口动态图标 + 认证三态） ——
      ...dataSourceSchemaFields,
      // —— 配色 ——
      { key: "color", label: i18n.t("editor:registerIconComponents.label_主题色_77"), type: "color", group: i18n.t("editor:registerIconComponents.group_配色_156") },
      { key: "textColor", label: i18n.t("editor:registerIconComponents.label_按钮文字色_78"), type: "color", group: i18n.t("editor:registerIconComponents.group_配色_157"),
        help: i18n.t("editor:registerIconComponents.help_留空时_实心形态白字_描边_文字形态_195") },
      { key: "iconColor", label: i18n.t("editor:registerIconComponents.label_图标颜色_79"), type: "color", group: i18n.t("editor:registerIconComponents.group_配色_158"), help: i18n.t("editor:registerIconComponents.help_留空跟随按钮文字色_196") },
      { key: "hoverBgColor", label: i18n.t("editor:registerIconComponents.label_悬浮背景色_80"), type: "color", group: i18n.t("editor:registerIconComponents.group_配色_159"), help: i18n.t("editor:registerIconComponents.help_留空则按形态自动派生_197") },
      { key: "opacity", label: i18n.t("editor:registerIconComponents.label_不透明度_81"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:registerIconComponents.group_配色_160") },
      // —— 尺寸与边框 ——
      { key: "fontSize", label: i18n.t("editor:registerIconComponents.label_文字字号_82"), type: "number", min: 6, max: 40, group: i18n.t("editor:registerIconComponents.group_尺寸_161") },
      { key: "paddingX", label: i18n.t("editor:registerIconComponents.label_左右内边距_83"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerIconComponents.group_尺寸_162") },
      { key: "gap", label: i18n.t("editor:registerIconComponents.label_图标与文字间距_84"), type: "number", min: 0, max: 40, group: i18n.t("editor:registerIconComponents.group_尺寸_163") },
      { key: "borderRadius", label: i18n.t("editor:registerIconComponents.label_圆角_85"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerIconComponents.group_尺寸_164") },
      { key: "borderWidth", label: i18n.t("editor:registerIconComponents.label_边框宽度_86"), type: "number", min: 0, max: 8, group: i18n.t("editor:registerIconComponents.group_尺寸_165"),
        hidden: (c) => c.variant !== "outline", help: i18n.t("editor:registerIconComponents.help_仅_描边_形态生效_198") },
      { key: "shadow", label: i18n.t("editor:registerIconComponents.label_投影_87"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_尺寸_166") },
      // —— 交互 ——
      { key: "hoverScale", label: i18n.t("editor:registerIconComponents.label_悬浮放大倍数_88"), type: "number", min: 1, max: 2, step: 0.05, group: i18n.t("editor:registerIconComponents.group_交互_167") },
      { key: "hoverDuration", label: i18n.t("editor:registerIconComponents.label_过渡时长_秒_89"), type: "number", min: 0, max: 5, step: 0.05, group: i18n.t("editor:registerIconComponents.group_交互_168") },
      { key: "disabled", label: i18n.t("editor:registerIconComponents.label_禁用_90"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_交互_169") },
      { key: "href", label: i18n.t("editor:registerIconComponents.label_跳转链接_91"), type: "text", group: i18n.t("editor:registerIconComponents.group_交互_170"), placeholder: "https://example.com" },
      { key: "linkTarget", label: i18n.t("editor:registerIconComponents.label_打开方式_92"), type: "select", group: i18n.t("editor:registerIconComponents.group_交互_171"), hidden: (c) => !c.href,
        options: [
          { label: i18n.t("editor:registerIconComponents.label_新窗口_93"), value: "_blank" },
          { label: i18n.t("editor:registerIconComponents.label_当前窗口_94"), value: "_self" },
        ] },
      // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
      { key: "linkType", label: i18n.t("editor:registerIconComponents.label_链接类型_95"), type: "select", group: i18n.t("editor:registerIconComponents.group_交互_172"), hidden: (c) => !c.href,
        options: [
          { label: i18n.t("editor:registerIconComponents.label_站内页面_切视图_96"), value: "page" },
          { label: i18n.t("editor:registerIconComponents.label_外部链接_97"), value: "url" },
          { label: i18n.t("editor:registerIconComponents.label_锚点滚动_98"), value: "anchor" },
        ] },
      { key: "sourceUrl", label: i18n.t("editor:registerIconComponents.label_源站_URL_99"), type: "text", group: i18n.t("editor:registerIconComponents.group_交互_173"), defaultValue: "", hidden: () => true,
        help: i18n.t("editor:registerIconComponents.help_反推溯源字段_面板恒隐藏_目标视图缺_199") },
      // —— 布局 ——
      { key: "align", label: i18n.t("editor:registerIconComponents.label_水平对齐_100"), type: "select", group: i18n.t("editor:registerIconComponents.group_布局_174"),
        options: [
          { label: i18n.t("editor:registerIconComponents.label_左_101"), value: "left" },
          { label: i18n.t("editor:registerIconComponents.label_居中_102"), value: "center" },
          { label: i18n.t("editor:registerIconComponents.label_右_103"), value: "right" },
        ] },
      { key: "scaleFit", label: i18n.t("editor:registerIconComponents.label_随拖动框等比缩放_104"), type: "toggle", group: i18n.t("editor:registerIconComponents.group_布局_175") },
    ],
  });
}
