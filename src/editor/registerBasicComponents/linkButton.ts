import { componentRegistry, lazy } from "../registryCore";

/**
 * 链接按钮（刀 107 · r222）—— 内容站桥接的第一块新词。
 *
 * 为什么是它：biosphere-static 每页 2~7 个 `<a class="btn">`，而 Mapper 的 cta/hero
 * 白名单里没有"可点的件"，链接只能拍平成灰字（roleRules 旧口径 link-target-unmapped）。
 * 本件把 IR 的 link(href/target/sameOrigin) 承接成**可点、可编辑、可出码**的组件。
 *
 * 链接契约照 image 先例逐字同名：`link` + `linkTarget(_self|_blank)` —— AI 学一次全站通用；
 * 渐变词汇照 text 先例逐字同名：gradientEnabled/From/To/Direction（参考站 CTA 全是渐变钮）。
 */
export function registerLinkButton(): void {
  componentRegistry.register({
    type: "link-button",
    name: "链接按钮",
    icon: "link",
    description:
      "导航型按钮（是链接不是表单控件）：四种风格变体 + 渐变底 + 新窗口打开 + 悬浮上浮/辉光；整块可点，href 原样保留",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 168, height: 48 },
    minSize: { width: 64, height: 28 },
    defaultConfig: {
      text: "开始了解",
      link: "",
      linkType: "url",
      // 反推溯源：升级成 page 前的源站 URL；仅发布端目标视图缺失时作回退，手工件留空零漂移
      sourceUrl: "",
      linkTarget: "_self",
      variant: "primary",
      customBg: "",
      customColor: "",
      gradientEnabled: false,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "135deg",
      radius: 12,
      paddingX: 28,
      paddingY: 14,
      fontSize: 16,
      fontWeight: "600",
      borderColor: "rgba(255,255,255,0.28)",
      borderWidth: 1,
      hoverEffect: "liftGlow",
      // 悬停换色：留空 = 不换，历史按钮产物逐字不变；"color" 档 = 纯换色无位移无辉光
      hoverBgColor: "",
      hoverBorderColor: "",
      hoverTextColor: "",
      textAlign: "center",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/LinkButtonRenderer").then(m => ({ default: m.LinkButtonRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "text", label: "按钮文字", type: "text", group: "内容" },
      // —— 链接（linkType 与导航栏同词汇：page=站内视图切换 / url=外链 / anchor=锚点）——
      { key: "link", label: "跳转链接", type: "text", group: "链接", placeholder: "如 view_home、/projects 或 https://…",
        help: "链接类型=站内页面时填视图 id（如 view_home）；外部链接填完整地址或站内路径；锚点填元素 id；留空 = 不可点（纯外观）" },
      { key: "linkType", label: "链接类型", type: "select", group: "链接", hidden: (c) => !String(c.link ?? "").trim(),
        options: [
          { label: "站内页面（切视图）", value: "page" },
          { label: "外部链接", value: "url" },
          { label: "锚点滚动", value: "anchor" },
        ],
        help: "站内页面 = 点击切换到目标视图（与导航栏同机制）；反推站内 CTA 自动落此类型" },
      // 反推溯源字段（面板恒隐藏）：defaultConfig⊆configSchema 契约要求登记，
      // 但它不是给用户编辑的能力，只是发布端目标视图缺失时的回退地址。
      { key: "sourceUrl", label: "源站 URL", type: "text", group: "链接", hidden: () => true,
        help: "反推保留的原始站内地址；目标视图未生成时发布端回退到此地址" },
      { key: "linkTarget", label: "打开方式", type: "select", group: "链接", hidden: (c) => !String(c.link ?? "").trim() || String(c.linkType ?? "url") !== "url",
        options: [
          { label: "当前页", value: "_self" },
          { label: "新窗口", value: "_blank" },
        ] },
      // —— 样式 ——
      { key: "variant", label: "风格", type: "select", group: "样式",
        options: [
          { label: "实心主色", value: "primary" },
          { label: "浅底强调", value: "secondary" },
          { label: "描边", value: "outline" },
          { label: "幽灵", value: "ghost" },
        ] },
      { key: "customBg", label: "自定义底色", type: "color", group: "样式", help: "留空用风格预设底" },
      { key: "customColor", label: "文字色", type: "color", group: "样式", help: "留空用风格预设文字色" },
      { key: "gradientEnabled", label: "渐变底", type: "toggle", group: "样式" },
      { key: "gradientFrom", label: "渐变起色", type: "color", group: "样式", hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientTo", label: "渐变止色", type: "color", group: "样式", hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientDirection", label: "渐变方向", type: "select", group: "样式", hidden: (c) => c.gradientEnabled !== true,
        options: [
          { label: "135°（左上→右下）", value: "135deg" },
          { label: "90°（左→右）", value: "90deg" },
          { label: "180°（上→下）", value: "180deg" },
        ] },
      { key: "radius", label: "圆角", type: "number", min: 0, max: 999, group: "样式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 96, group: "样式" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 48, group: "样式" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 72, group: "样式" },
      { key: "fontWeight", label: "字重", type: "select", group: "样式",
        options: [
          { label: "正常", value: "400" },
          { label: "中等", value: "500" },
          { label: "中粗", value: "600" },
          { label: "加粗", value: "700" },
          { label: "特粗", value: "800" },
        ] },
      { key: "borderColor", label: "描边颜色", type: "color", group: "样式", help: "描边风格默认用色；其余风格可不填" },
      { key: "borderWidth", label: "描边粗细", type: "number", min: 0, max: 6, group: "样式" },
      { key: "textAlign", label: "画布内位置", type: "select", group: "样式",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "flex-start" },
          { label: "右", value: "flex-end" },
        ] },
      // —— 悬停 ——
      { key: "hoverEffect", label: "悬停效果", type: "select", group: "悬停",
        help: "内容站惯例：悬停上浮/辉光；发布产物带 CSS transition，编辑画布内不响应。源站仅换底色时选「无」并填下方悬停颜色",
        options: [
          { label: "无", value: "none" },
          { label: "上浮", value: "lift" },
          { label: "辉光", value: "glow" },
          { label: "上浮+辉光", value: "liftGlow" },
        ] },
      { key: "hoverBgColor", label: "悬停底色", type: "color", group: "悬停", help: "留空 = 悬停不换底色" },
      { key: "hoverBorderColor", label: "悬停描边色", type: "color", group: "悬停", help: "留空 = 悬停不换描边色" },
      { key: "hoverTextColor", label: "悬停文字色", type: "color", group: "悬停", help: "留空 = 悬停不换文字色" },
    ],
  });
}
