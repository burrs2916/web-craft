import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { parsePanes } from "../utils/panes";
import { authEnabledField } from "../data/authMode";
import { parseModalFormFields, MODAL_FORM_FIELD_TYPES, modalFieldNeedsOptions } from "../data/modalFormFields";

export function registerContentPanel(): void {
  // ─── 内容面板 ───
  componentRegistry.register({
    type: "content-panel",
    name: i18n.t("editor:content.name_内容面板_253"),
    icon: "view_quilt",
    description: i18n.t("editor:content.description_与侧边栏菜单配套的内容区组件_菜单项_250"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 600, height: 400 },
    minSize: { width: 200, height: 120 },
    defaultConfig: {
      panes: `[\n  { "id": "pane-1", "name": "${i18n.t("editor:content.pane1_name")}", "content": "${i18n.t("editor:content.pane1_content")}", "bgColor": null },\n  { "id": "pane-2", "name": "${i18n.t("editor:content.pane2_name")}", "content": "${i18n.t("editor:content.pane2_content")}", "bgColor": null },\n  { "id": "pane-3", "name": "${i18n.t("editor:content.pane3_name")}", "content": "${i18n.t("editor:content.pane3_content")}", "bgColor": null }\n]`,
      activePaneId: "pane-1",
      // —— 数据绑定 ——
      dataMode: "static",
      apiUrl: "",
      apiMethod: "GET",
      apiInterval: 0,
      apiDataPath: "",
      authEnabled: false,
      // —— 面板内容样式 ——
      contentBg: "transparent",
      contentColor: "rgba(255,255,255,0.85)",
      contentFontSize: 14,
      contentLineHeight: 1.6,
      contentPaddingX: 12,
      contentPaddingY: 12,
      // —— 切换动画 ——
      animationEnabled: true,
      animationType: "fade",
      // —— 容器样式 ——
      backgroundColor: "rgba(30,30,50,0.6)",
      backgroundOpacity: 100,
      backgroundEnabled: true,
      borderEnabled: false,
      borderColor: "rgba(255,255,255,0.12)",
      borderWidth: 1,
      borderStyle: "solid",
      borderRadius: 0,
      paddingX: 16,
      paddingY: 16,
      shadowEnabled: false,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      shadowBlur: 12,
      shadowSpread: 0,
      shadowColor: "rgba(0,0,0,0.3)",
      overflow: "hidden",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/ContentPanelRenderer").then(m => ({ default: m.ContentPanelRenderer }))),
    configSchema: [
      // ── 面板 ──
      { key: "panes", label: i18n.t("editor:content.label_面板列表_1"), type: "pane-editor", group: i18n.t("editor:content.group_面板_149") },
      {
        key: "activePaneId", label: i18n.t("editor:content.label_默认激活面板_2"), type: "select", group: i18n.t("editor:content.group_面板_150"),
        dynamicOptions: (c) => {
          const panes = parsePanes(c.panes);
          if (panes.length === 0) return undefined;
          return panes.map((p) => ({ label: p.name || p.id, value: p.id }));
        },
        help: i18n.t("editor:content.help_页面加载时默认显示的面板_可在面板列_256"),
      },
      { key: "animationEnabled", label: i18n.t("editor:content.label_切换动画_3"), type: "toggle", group: i18n.t("editor:content.group_面板_151") },
      { key: "animationType", label: i18n.t("editor:content.label_动画类型_4"), type: "select", options: [
        { label: i18n.t("editor:content.label_淡入淡出_5"), value: "fade" },
        { label: i18n.t("editor:content.label_无动画_6"), value: "none" },
      ], group: i18n.t("editor:content.group_面板_152"), hidden: (c) => !c.animationEnabled },
      // ── 数据绑定 ──
      {
        key: "dataMode", label: i18n.t("editor:content.label_数据模式_7"), type: "select", group: i18n.t("editor:content.group_数据源_153"),
        options: [
          { label: i18n.t("editor:content.label_静态内容_8"), value: "static" },
          { label: i18n.t("editor:content.label_API_动态数据_9"), value: "api" },
        ],
        help: i18n.t("editor:content.help_静态_直接编辑面板内容_API_从接_257"),
      },
      {
        key: "apiUrl", label: i18n.t("editor:content.label_API_地址_10"), type: "text", group: i18n.t("editor:content.group_数据源_154"),
        placeholder: "https://api.example.com/data",
        hidden: (c) => c.dataMode !== "api",
      },
      {
        key: "apiPath", label: i18n.t("editor:content.label_接口路径_11"), type: "text", group: i18n.t("editor:content.group_数据源_155"),
        placeholder: "dashboard/summary",
        help: i18n.t("editor:content.help_与全局_baseUrl_拼接_填写完_258"),
        hidden: (c) => c.dataMode !== "api",
      },
      {
        key: "apiMethod", label: i18n.t("editor:content.label_请求方式_12"), type: "select", group: i18n.t("editor:content.group_数据源_156"),
        options: [{ label: "GET", value: "GET" }, { label: "POST", value: "POST" }],
        hidden: (c) => c.dataMode !== "api",
      },
      {
        key: "apiHeaders", label: i18n.t("editor:content.label_请求头_JSON_13"), type: "text", group: i18n.t("editor:content.group_数据源_157"),
        placeholder: '{"X-Org":"demo"}',
        hidden: (c) => c.dataMode !== "api",
      },
      {
        key: "apiBody", label: i18n.t("editor:content.label_请求体_JSON_14"), type: "text", group: i18n.t("editor:content.group_数据源_158"),
        placeholder: '{"id":1}',
        hidden: (c) => c.dataMode !== "api",
      },
      {
        key: "apiInterval", label: i18n.t("editor:content.label_轮询间隔_秒_15"), type: "number", group: i18n.t("editor:content.group_数据源_159"),
        min: 0, defaultValue: 0,
        help: i18n.t("editor:content.help_0_仅首次拉取_259"),
        hidden: (c) => c.dataMode !== "api",
      },
      {
        key: "apiDataPath", label: i18n.t("editor:content.label_数据路径_16"), type: "text", group: i18n.t("editor:content.group_数据源_160"),
        placeholder: "data.result",
        help: i18n.t("editor:content.help_从_JSON_响应中取值的路径_如_260"),
        hidden: (c) => c.dataMode !== "api",
      },
      authEnabledField({
        help: i18n.t("editor:content.help_开启后自动从认证组件读取_Token_261"),
        hidden: (c) => c.dataMode !== "api",
      }),
      // ── 面板内容样式 ──
      { key: "contentBg", label: i18n.t("editor:content.label_内容背景色_17"), type: "color", group: i18n.t("editor:content.group_面板样式_161") },
      { key: "contentColor", label: i18n.t("editor:content.label_内容文字色_18"), type: "color", group: i18n.t("editor:content.group_面板样式_162") },
      { key: "contentFontSize", label: i18n.t("editor:content.label_内容字号_19"), type: "number", min: 10, max: 40, group: i18n.t("editor:content.group_面板样式_163") },
      { key: "contentLineHeight", label: i18n.t("editor:content.label_内容行高_20"), type: "number", min: 1, max: 3, step: 0.1, group: i18n.t("editor:content.group_面板样式_164") },
      { key: "contentPaddingX", label: i18n.t("editor:content.label_内容水平内边距_21"), type: "number", min: 0, max: 100, group: i18n.t("editor:content.group_面板样式_165") },
      { key: "contentPaddingY", label: i18n.t("editor:content.label_内容垂直内边距_22"), type: "number", min: 0, max: 100, group: i18n.t("editor:content.group_面板样式_166") },
      // ── 容器样式 ──
      { key: "backgroundEnabled", label: i18n.t("editor:content.label_启用背景_23"), type: "toggle", group: i18n.t("editor:content.group_容器样式_167") },
      { key: "backgroundColor", label: i18n.t("editor:content.label_背景色_24"), type: "color", group: i18n.t("editor:content.group_容器样式_168"), hidden: (c) => !c.backgroundEnabled },
      { key: "backgroundOpacity", label: i18n.t("editor:content.label_背景透明度_25"), type: "slider", min: 0, max: 100, step: 5, group: i18n.t("editor:content.group_容器样式_169"), hidden: (c) => !c.backgroundEnabled },
      { key: "borderEnabled", label: i18n.t("editor:content.label_边框_26"), type: "toggle", group: i18n.t("editor:content.group_容器样式_170") },
      { key: "borderColor", label: i18n.t("editor:content.label_边框颜色_27"), type: "color", group: i18n.t("editor:content.group_容器样式_171"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:content.label_边框宽度_28"), type: "number", min: 0, max: 10, group: i18n.t("editor:content.group_容器样式_172"), hidden: (c) => !c.borderEnabled },
      { key: "borderStyle", label: i18n.t("editor:content.label_边框样式_29"), type: "select", options: [
        { label: i18n.t("editor:content.label_实线_30"), value: "solid" },
        { label: i18n.t("editor:content.label_虚线_31"), value: "dashed" },
        { label: i18n.t("editor:content.label_点线_32"), value: "dotted" },
      ], group: i18n.t("editor:content.group_容器样式_173"), hidden: (c) => !c.borderEnabled },
      { key: "borderRadius", label: i18n.t("editor:content.label_圆角_33"), type: "number", min: 0, max: 50, group: i18n.t("editor:content.group_容器样式_174") },
      { key: "paddingX", label: i18n.t("editor:content.label_容器水平内边距_34"), type: "number", min: 0, max: 200, group: i18n.t("editor:content.group_容器样式_175") },
      { key: "paddingY", label: i18n.t("editor:content.label_容器垂直内边距_35"), type: "number", min: 0, max: 200, group: i18n.t("editor:content.group_容器样式_176") },
      { key: "overflow", label: i18n.t("editor:content.label_内容溢出_36"), type: "select", options: [
        { label: i18n.t("editor:content.label_隐藏_37"), value: "hidden" },
        { label: i18n.t("editor:content.label_滚动_38"), value: "scroll" },
        { label: i18n.t("editor:content.label_自动_39"), value: "auto" },
        { label: i18n.t("editor:content.label_显示_40"), value: "visible" },
      ], group: i18n.t("editor:content.group_容器样式_177") },
      // ── 阴影 ──
      { key: "shadowEnabled", label: i18n.t("editor:content.label_阴影_41"), type: "toggle", group: i18n.t("editor:content.group_容器样式_178") },
      { key: "shadowOffsetX", label: i18n.t("editor:content.label_水平偏移_42"), type: "number", min: -60, max: 60, group: i18n.t("editor:content.group_容器样式_179"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowOffsetY", label: i18n.t("editor:content.label_垂直偏移_43"), type: "number", min: -60, max: 60, group: i18n.t("editor:content.group_容器样式_180"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowBlur", label: i18n.t("editor:content.label_模糊半径_44"), type: "number", min: 0, max: 60, group: i18n.t("editor:content.group_容器样式_181"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowSpread", label: i18n.t("editor:content.label_扩散范围_45"), type: "number", min: -60, max: 60, group: i18n.t("editor:content.group_容器样式_182"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowColor", label: i18n.t("editor:content.label_阴影颜色_46"), type: "color", group: i18n.t("editor:content.group_容器样式_183"), hidden: (c) => !c.shadowEnabled },
    ],
  });
}

export function registerContentModal(): void {
  // ─── 弹出框 ───
  componentRegistry.register({
    type: "content-modal",
    name: i18n.t("editor:content.name_弹出框_254"),
    icon: "open_in_new",
    description: i18n.t("editor:content.description_弹出框_Modal_组件_为链接_按_251"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 480, height: 320 },
    minSize: { width: 200, height: 120 },
    defaultConfig: {
      modals: `[\n  { "id": "modal-1", "name": "${i18n.t("editor:content.modal1_name")}", "title": "${i18n.t("editor:content.modal1_title")}", "content": "${i18n.t("editor:content.modal1_content")}", "bgColor": null }\n]`,
      // 功能类型：info=信息框 confirm=确认框 form=表单框
      modalStyle: "info",
      // 弹出框尺寸
      modalWidth: 480,
      modalMaxHeight: 80,
      // 按钮配置
      okText: i18n.t("editor:content.okText_确定_1"),
      cancelText: i18n.t("editor:content.cancelText_取消_3"),
      okButtonColor: "#4f9eff",
      cancelButtonColor: "#666666",
      // 表单字段（仅 form 类型适用）
      formFields: `[\n  { "name": "username", "label": "${i18n.t("editor:content.ff_label")}", "type": "text", "placeholder": "${i18n.t("editor:content.ff_placeholder")}", "required": true }\n]`,
      // 遮罩层
      overlayColor: "rgba(0,0,0,0.6)",
      overlayBlur: false,
      overlayBlurAmount: 4,
      closeOnClick: true,
      showCloseButton: true,
      animationEnabled: true,
      // 弹出框容器样式
      containerBg: "rgba(40,40,60,0.95)",
      containerColor: "#ffffff",
      titleColor: "#ffffff",
      titleFontSize: 18,
      contentColor: "rgba(255,255,255,0.85)",
      contentFontSize: 14,
      contentLineHeight: 1.6,
      // 外观
      borderRadius: 12,
      paddingX: 24,
      paddingY: 24,
      // 边框
      borderEnabled: false,
      borderColor: "rgba(255,255,255,0.12)",
      borderWidth: 1,
      borderStyle: "solid",
      // 阴影
      shadowEnabled: true,
      shadowBlur: 40,
      shadowColor: "rgba(0,0,0,0.5)",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/ModalRenderer").then(m => ({ default: m.ModalRenderer }))),
    configSchema: [
      { key: "modals", label: i18n.t("editor:content.label_弹出框列表_47"), type: "pane-editor", group: i18n.t("editor:content.group_弹出框_184") },
      // —— 功能类型 ——
      { key: "modalStyle", label: i18n.t("editor:content.label_类型_48"), type: "select", options: [
        { label: i18n.t("editor:content.label_信息框_49"), value: "info" },
        { label: i18n.t("editor:content.label_确认框_50"), value: "confirm" },
        { label: i18n.t("editor:content.label_表单框_51"), value: "form" },
      ], group: i18n.t("editor:content.group_功能_185") },
      // —— 尺寸 ——
      { key: "modalWidth", label: i18n.t("editor:content.label_弹出宽度_52"), type: "number", min: 200, max: 1200, group: i18n.t("editor:content.group_尺寸_186") },
      { key: "modalMaxHeight", label: i18n.t("editor:content.label_最大高度_53"), type: "number", min: 20, max: 100, group: i18n.t("editor:content.group_尺寸_187") },
      // —— 按钮配置 ——
      { key: "okText", label: i18n.t("editor:content.label_确认按钮文案_54"), type: "text", group: i18n.t("editor:content.group_按钮_188") },
      { key: "okButtonColor", label: i18n.t("editor:content.label_确认按钮颜色_55"), type: "color", group: i18n.t("editor:content.group_按钮_189") },
      { key: "cancelText", label: i18n.t("editor:content.label_取消按钮文案_56"), type: "text", group: i18n.t("editor:content.group_按钮_190"), hidden: (c) => c.modalStyle === "info" },
      { key: "cancelButtonColor", label: i18n.t("editor:content.label_取消按钮颜色_57"), type: "color", group: i18n.t("editor:content.group_按钮_191"), hidden: (c) => c.modalStyle === "info" },
      // —— 表单字段（仅 form） ——
      { key: "formFields", label: i18n.t("editor:content.label_表单字段_58"), type: "list-editor", group: i18n.t("editor:content.group_表单_192"),
        itemLabelKey: "label", itemSummaryKeys: ["name"], addItemLabel: i18n.t("editor:content.addItemLabel_添加字段_264"),
        hidden: (c) => c.modalStyle !== "form",
        help: i18n.t("editor:content.help_逐条添加_字段名_英文_提交用_显示_262"),
        itemNormalize: (raw) => parseModalFormFields(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          { key: "name", label: i18n.t("editor:content.label_字段名_59"), type: "text", placeholder: i18n.t("editor:content.placeholder_如_username_英文_提交用_141") },
          { key: "label", label: i18n.t("editor:content.label_显示标签_60"), type: "text", placeholder: i18n.t("editor:content.placeholder_如_用户名_142") },
          { key: "type", label: i18n.t("editor:content.label_控件类型_61"), type: "select", defaultValue: "text", options: MODAL_FORM_FIELD_TYPES },
          { key: "placeholder", label: i18n.t("editor:content.label_占位提示_62"), type: "text", placeholder: i18n.t("editor:content.placeholder_输入框内的灰字_143") },
          { key: "options", label: i18n.t("editor:content.label_候选值_63"), type: "textarea", placeholder: i18n.t("editor:content.placeholder_每行一个_仅下拉_多选需要_144"),
            hidden: (item) => !modalFieldNeedsOptions(item.type) },
          { key: "required", label: i18n.t("editor:content.label_必填_64"), type: "toggle" },
        ],
        diagnose: (c) => {
          const list = parseModalFormFields(c.formFields);
          if (list.length === 0) return null;
          const noLabel = list.filter((f) => !f.label.trim()).length;
          if (noLabel > 0) {
            return { level: "warn" as const, text: i18n.t("editor:content.warn_no_label", { count: noLabel }), detail: i18n.t("editor:content.warn_no_label_detail") };
          }
          return null;
        } },
      // —— 遮罩层 ——
      { key: "overlayColor", label: i18n.t("editor:content.label_遮罩颜色_65"), type: "color", group: i18n.t("editor:content.group_遮罩_193") },
      { key: "overlayBlur", label: i18n.t("editor:content.label_遮罩模糊_66"), type: "toggle", group: i18n.t("editor:content.group_遮罩_194") },
      { key: "overlayBlurAmount", label: i18n.t("editor:content.label_模糊强度_67"), type: "number", min: 1, max: 20, group: i18n.t("editor:content.group_遮罩_195"), hidden: (c) => !c.overlayBlur },
      { key: "closeOnClick", label: i18n.t("editor:content.label_点击遮罩关闭_68"), type: "toggle", group: i18n.t("editor:content.group_遮罩_196") },
      { key: "showCloseButton", label: i18n.t("editor:content.label_关闭按钮_69"), type: "toggle", group: i18n.t("editor:content.group_遮罩_197") },
      { key: "animationEnabled", label: i18n.t("editor:content.label_弹出动画_70"), type: "toggle", group: i18n.t("editor:content.group_遮罩_198") },
      // —— 文字 ——
      { key: "containerColor", label: i18n.t("editor:content.label_容器文字色_71"), type: "color", group: i18n.t("editor:content.group_文字_199") },
      { key: "titleColor", label: i18n.t("editor:content.label_标题颜色_72"), type: "color", group: i18n.t("editor:content.group_文字_200") },
      { key: "titleFontSize", label: i18n.t("editor:content.label_标题字号_73"), type: "number", min: 12, max: 40, group: i18n.t("editor:content.group_文字_201") },
      { key: "contentColor", label: i18n.t("editor:content.label_内容文字色_74"), type: "color", group: i18n.t("editor:content.group_文字_202") },
      { key: "contentFontSize", label: i18n.t("editor:content.label_内容字号_75"), type: "number", min: 10, max: 30, group: i18n.t("editor:content.group_文字_203") },
      { key: "contentLineHeight", label: i18n.t("editor:content.label_内容行高_76"), type: "number", min: 1, max: 3, step: 0.1, group: i18n.t("editor:content.group_文字_204") },
      // —— 容器外观 ——
      { key: "containerBg", label: i18n.t("editor:content.label_容器背景色_77"), type: "color", group: i18n.t("editor:content.group_容器_205") },
      { key: "borderRadius", label: i18n.t("editor:content.label_圆角_78"), type: "number", min: 0, max: 50, group: i18n.t("editor:content.group_容器_206") },
      { key: "paddingX", label: i18n.t("editor:content.label_水平内边距_79"), type: "number", min: 0, max: 200, group: i18n.t("editor:content.group_容器_207") },
      { key: "paddingY", label: i18n.t("editor:content.label_垂直内边距_80"), type: "number", min: 0, max: 200, group: i18n.t("editor:content.group_容器_208") },
      // —— 边框 ——
      { key: "borderEnabled", label: i18n.t("editor:content.label_边框_81"), type: "toggle", group: i18n.t("editor:content.group_边框_209") },
      { key: "borderColor", label: i18n.t("editor:content.label_边框颜色_82"), type: "color", group: i18n.t("editor:content.group_边框_210"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:content.label_边框宽度_83"), type: "number", min: 0, max: 10, group: i18n.t("editor:content.group_边框_211"), hidden: (c) => !c.borderEnabled },
      { key: "borderStyle", label: i18n.t("editor:content.label_边框样式_84"), type: "select", options: [
        { label: i18n.t("editor:content.label_实线_85"), value: "solid" },
        { label: i18n.t("editor:content.label_虚线_86"), value: "dashed" },
        { label: i18n.t("editor:content.label_点线_87"), value: "dotted" },
      ], group: i18n.t("editor:content.group_边框_212"), hidden: (c) => !c.borderEnabled },
      // —— 阴影 ——
      { key: "shadowEnabled", label: i18n.t("editor:content.label_阴影_88"), type: "toggle", group: i18n.t("editor:content.group_阴影_213") },
      { key: "shadowBlur", label: i18n.t("editor:content.label_阴影模糊_89"), type: "number", min: 0, max: 100, group: i18n.t("editor:content.group_阴影_214"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowColor", label: i18n.t("editor:content.label_阴影颜色_90"), type: "color", group: i18n.t("editor:content.group_阴影_215"), hidden: (c) => !c.shadowEnabled },
    ],
  });
}

export function registerContentDrawer(): void {
  // ─── 抽屉 ───
  componentRegistry.register({
    type: "content-drawer",
    name: i18n.t("editor:content.name_抽屉_255"),
    icon: "vertical_split",
    description: i18n.t("editor:content.description_抽屉_Drawer_组件_从四个边_252"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 320, height: 480 },
    minSize: { width: 200, height: 200 },
    defaultConfig: {
      modals: `[\n  { "id": "drawer-1", "name": "${i18n.t("editor:content.drawer1_name")}", "title": "${i18n.t("editor:content.drawer1_title")}", "content": "${i18n.t("editor:content.drawer1_content")}", "bgColor": null }\n]`,
      // 功能类型：info=信息框 confirm=确认框 form=表单框
      modalStyle: "info",
      // 抽屉方向：top/bottom/left/right
      direction: "right",
      // 抽屉尺寸（水平方向控制宽度，垂直方向控制高度）
      drawerWidth: 380,
      drawerHeight: 400,
      // 按钮配置
      okText: i18n.t("editor:content.okText_确定_2"),
      cancelText: i18n.t("editor:content.cancelText_取消_4"),
      okButtonColor: "#4f9eff",
      cancelButtonColor: "#666666",
      // 表单字段（仅 form 类型适用）
      formFields: `[\n  { "name": "username", "label": "${i18n.t("editor:content.ff_label")}", "type": "text", "placeholder": "${i18n.t("editor:content.ff_placeholder")}", "required": true }\n]`,
      // 遮罩层
      overlayColor: "rgba(0,0,0,0.6)",
      overlayBlur: false,
      overlayBlurAmount: 4,
      closeOnClick: true,
      showCloseButton: true,
      animationEnabled: true,
      animationDuration: 300,
      // 抽屉容器样式
      containerBg: "rgba(40,40,60,0.95)",
      containerColor: "#ffffff",
      titleColor: "#ffffff",
      titleFontSize: 18,
      contentColor: "rgba(255,255,255,0.85)",
      contentFontSize: 14,
      contentLineHeight: 1.6,
      // 外观
      borderRadius: 12,
      paddingX: 24,
      paddingY: 24,
      // 边框
      borderEnabled: false,
      borderColor: "rgba(255,255,255,0.12)",
      borderWidth: 1,
      borderStyle: "solid",
      // 阴影
      shadowEnabled: true,
      shadowBlur: 40,
      shadowColor: "rgba(0,0,0,0.5)",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/DrawerRenderer").then(m => ({ default: m.DrawerRenderer }))),
    configSchema: [
      { key: "modals", label: i18n.t("editor:content.label_抽屉列表_91"), type: "pane-editor", group: i18n.t("editor:content.group_抽屉_216") },
      // —— 功能类型 ——
      { key: "modalStyle", label: i18n.t("editor:content.label_类型_92"), type: "select", options: [
        { label: i18n.t("editor:content.label_信息框_93"), value: "info" },
        { label: i18n.t("editor:content.label_确认框_94"), value: "confirm" },
        { label: i18n.t("editor:content.label_表单框_95"), value: "form" },
      ], group: i18n.t("editor:content.group_功能_217") },
      // —— 方向 ——
      { key: "direction", label: i18n.t("editor:content.label_弹出方向_96"), type: "select", options: [
        { label: i18n.t("editor:content.label_右侧_97"), value: "right" },
        { label: i18n.t("editor:content.label_左侧_98"), value: "left" },
        { label: i18n.t("editor:content.label_上方_99"), value: "top" },
        { label: i18n.t("editor:content.label_下方_100"), value: "bottom" },
      ], group: i18n.t("editor:content.group_功能_218") },
      // —— 尺寸 ——
      { key: "drawerWidth", label: i18n.t("editor:content.label_宽度_水平方向_101"), type: "number", min: 200, max: 1200, group: i18n.t("editor:content.group_尺寸_219") },
      { key: "drawerHeight", label: i18n.t("editor:content.label_高度_垂直方向_102"), type: "number", min: 200, max: 1200, group: i18n.t("editor:content.group_尺寸_220") },
      // —— 按钮配置 ——
      { key: "okText", label: i18n.t("editor:content.label_确认按钮文案_103"), type: "text", group: i18n.t("editor:content.group_按钮_221") },
      { key: "okButtonColor", label: i18n.t("editor:content.label_确认按钮颜色_104"), type: "color", group: i18n.t("editor:content.group_按钮_222") },
      { key: "cancelText", label: i18n.t("editor:content.label_取消按钮文案_105"), type: "text", group: i18n.t("editor:content.group_按钮_223"), hidden: (c) => c.modalStyle === "info" },
      { key: "cancelButtonColor", label: i18n.t("editor:content.label_取消按钮颜色_106"), type: "color", group: i18n.t("editor:content.group_按钮_224"), hidden: (c) => c.modalStyle === "info" },
      // —— 表单字段（仅 form） ——
      { key: "formFields", label: i18n.t("editor:content.label_表单字段_107"), type: "list-editor", group: i18n.t("editor:content.group_表单_225"),
        itemLabelKey: "label", itemSummaryKeys: ["name"], addItemLabel: i18n.t("editor:content.addItemLabel_添加字段_265"),
        hidden: (c) => c.modalStyle !== "form",
        help: i18n.t("editor:content.help_逐条添加_字段名_英文_提交用_显示_263"),
        itemNormalize: (raw) => parseModalFormFields(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          { key: "name", label: i18n.t("editor:content.label_字段名_108"), type: "text", placeholder: i18n.t("editor:content.placeholder_如_username_英文_提交用_145") },
          { key: "label", label: i18n.t("editor:content.label_显示标签_109"), type: "text", placeholder: i18n.t("editor:content.placeholder_如_用户名_146") },
          { key: "type", label: i18n.t("editor:content.label_控件类型_110"), type: "select", defaultValue: "text", options: MODAL_FORM_FIELD_TYPES },
          { key: "placeholder", label: i18n.t("editor:content.label_占位提示_111"), type: "text", placeholder: i18n.t("editor:content.placeholder_输入框内的灰字_147") },
          { key: "options", label: i18n.t("editor:content.label_候选值_112"), type: "textarea", placeholder: i18n.t("editor:content.placeholder_每行一个_仅下拉_多选需要_148"),
            hidden: (item) => !modalFieldNeedsOptions(item.type) },
          { key: "required", label: i18n.t("editor:content.label_必填_113"), type: "toggle" },
        ],
        diagnose: (c) => {
          const list = parseModalFormFields(c.formFields);
          if (list.length === 0) return null;
          const noLabel = list.filter((f) => !f.label.trim()).length;
          if (noLabel > 0) {
            return { level: "warn" as const, text: i18n.t("editor:content.warn_no_label", { count: noLabel }), detail: i18n.t("editor:content.warn_no_label_detail") };
          }
          return null;
        } },
      // —— 遮罩层 ——
      { key: "overlayColor", label: i18n.t("editor:content.label_遮罩颜色_114"), type: "color", group: i18n.t("editor:content.group_遮罩_226") },
      { key: "overlayBlur", label: i18n.t("editor:content.label_遮罩模糊_115"), type: "toggle", group: i18n.t("editor:content.group_遮罩_227") },
      { key: "overlayBlurAmount", label: i18n.t("editor:content.label_模糊强度_116"), type: "number", min: 1, max: 20, group: i18n.t("editor:content.group_遮罩_228"), hidden: (c) => !c.overlayBlur },
      { key: "closeOnClick", label: i18n.t("editor:content.label_点击遮罩关闭_117"), type: "toggle", group: i18n.t("editor:content.group_遮罩_229") },
      { key: "showCloseButton", label: i18n.t("editor:content.label_关闭按钮_118"), type: "toggle", group: i18n.t("editor:content.group_遮罩_230") },
      { key: "animationEnabled", label: i18n.t("editor:content.label_滑动动画_119"), type: "toggle", group: i18n.t("editor:content.group_遮罩_231") },
      { key: "animationDuration", label: i18n.t("editor:content.label_动画时长_ms_120"), type: "number", min: 0, max: 2000, step: 50, group: i18n.t("editor:content.group_遮罩_232"), hidden: (c) => !c.animationEnabled },
      // —— 文字 ——
      { key: "containerColor", label: i18n.t("editor:content.label_容器文字色_121"), type: "color", group: i18n.t("editor:content.group_文字_233") },
      { key: "titleColor", label: i18n.t("editor:content.label_标题颜色_122"), type: "color", group: i18n.t("editor:content.group_文字_234") },
      { key: "titleFontSize", label: i18n.t("editor:content.label_标题字号_123"), type: "number", min: 12, max: 40, group: i18n.t("editor:content.group_文字_235") },
      { key: "contentColor", label: i18n.t("editor:content.label_内容文字色_124"), type: "color", group: i18n.t("editor:content.group_文字_236") },
      { key: "contentFontSize", label: i18n.t("editor:content.label_内容字号_125"), type: "number", min: 10, max: 30, group: i18n.t("editor:content.group_文字_237") },
      { key: "contentLineHeight", label: i18n.t("editor:content.label_内容行高_126"), type: "number", min: 1, max: 3, step: 0.1, group: i18n.t("editor:content.group_文字_238") },
      // —— 容器外观 ——
      { key: "containerBg", label: i18n.t("editor:content.label_容器背景色_127"), type: "color", group: i18n.t("editor:content.group_容器_239") },
      { key: "borderRadius", label: i18n.t("editor:content.label_圆角_128"), type: "number", min: 0, max: 50, group: i18n.t("editor:content.group_容器_240") },
      { key: "paddingX", label: i18n.t("editor:content.label_水平内边距_129"), type: "number", min: 0, max: 200, group: i18n.t("editor:content.group_容器_241") },
      { key: "paddingY", label: i18n.t("editor:content.label_垂直内边距_130"), type: "number", min: 0, max: 200, group: i18n.t("editor:content.group_容器_242") },
      // —— 边框 ——
      { key: "borderEnabled", label: i18n.t("editor:content.label_边框_131"), type: "toggle", group: i18n.t("editor:content.group_边框_243") },
      { key: "borderColor", label: i18n.t("editor:content.label_边框颜色_132"), type: "color", group: i18n.t("editor:content.group_边框_244"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:content.label_边框宽度_133"), type: "number", min: 0, max: 10, group: i18n.t("editor:content.group_边框_245"), hidden: (c) => !c.borderEnabled },
      { key: "borderStyle", label: i18n.t("editor:content.label_边框样式_134"), type: "select", options: [
        { label: i18n.t("editor:content.label_实线_135"), value: "solid" },
        { label: i18n.t("editor:content.label_虚线_136"), value: "dashed" },
        { label: i18n.t("editor:content.label_点线_137"), value: "dotted" },
      ], group: i18n.t("editor:content.group_边框_246"), hidden: (c) => !c.borderEnabled },
      // —— 阴影 ——
      { key: "shadowEnabled", label: i18n.t("editor:content.label_阴影_138"), type: "toggle", group: i18n.t("editor:content.group_阴影_247") },
      { key: "shadowBlur", label: i18n.t("editor:content.label_阴影模糊_139"), type: "number", min: 0, max: 100, group: i18n.t("editor:content.group_阴影_248"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowColor", label: i18n.t("editor:content.label_阴影颜色_140"), type: "color", group: i18n.t("editor:content.group_阴影_249"), hidden: (c) => !c.shadowEnabled },
    ],
  });
}
