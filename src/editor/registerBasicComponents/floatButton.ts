import { componentRegistry, lazy } from "../registryCore";
import { FLOAT_SHAPE_VALUES } from "../renderers/floatButtonShared";

/**
 * 悬浮按钮（刀 L · r236 · 原子层 A1 首例，对账表 §3 FloatButton/Fab/SpeedDial 差集行）。
 *
 * 为什么是它（对账表 §4 刀 L 裁决）：区块层 19 行静态裁决完毕，原子层闸门按约开门；
 * A1 = 差集表头名建档在先 —— 营销站悬浮咨询/悬浮客服/回顶变体高频，官方四库
 * （antd FloatButton · MUI Fab · Semi · Naive）有而我方只有 backtop（只回顶的行为件，
 * 形态词表被回顶语义绑死）。本件补的是**通用悬浮动作形态**：固定视觉位置的小钮 +
 * 单内容槽 + 链接契约。
 *
 * 契约口径（键名零新词，锁测有先例旁证判据）：
 * - link/linkTarget(_self|_blank) 与 image/hero-band/feature-cards/site-footer/
 *   logo-marquee/article-list-card/gallery-grid **七方逐字同名**（悬浮客服→咨询链接是
 *   `<a class="float-btn" href>` DOM 终态稳定事实 = 携链判据族，与 stat/testimonial
 *   零携带相反两面）；
 * - 钮面外观（variant/customBg/customColor/gradient 四键/borderColor/borderWidth/
 *   fontSize/hoverEffect）逐字照 link-button —— resolveFloatButtonLook 内部复用
 *   resolveLinkButtonLook 单源；渐变四键与 link-button **同语境**（钮底渐变），合规携带；
 * - 面形 shape/size/borderRadius 逐字照 backtop（枚举 circle|square|rounded、
 *   size 32–80 默认 44、borderRadius 0–40 —— 零新数值尺）；
 * - **text 单内容槽原文直出**（emoji/文字都走这里，icon 键零立 = check-list 字形判据 +
 *   feature-cards icon 即 text 两先例合流）；
 * - **零携带**：scrollTarget/progressRing/ring 族/hoverScale/iconColor/bgColor 族
 *   （backtop 行为与配色词域）、sticky/fixed/position 键（Affix 判据：悬浮位置语义 =
 *   画布框坐标，滚动跟随走 canvas_ops event_bind 修复通道 r228 口径）、动画键、badge、
 *   SpeedDial 多钮组（运行时交互形态）；阴影恒画零键（FLOAT_SHADOW = backtop 在码同值串）。
 */
export function registerFloatButton(): void {
  componentRegistry.register({
    type: "float-button",
    name: "悬浮按钮",
    icon: "ads_click",
    description:
      "营销站悬浮动作件（悬浮咨询/客服/入口小钮）：面形圆角 + 单内容槽（文字或 emoji 原文直出）+ 链接契约（留空不可点）；画布框坐标 = 位置语义，滚动跟随属运行时行为不在本件词表",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 44, height: 44 },
    minSize: { width: 32, height: 32 },
    defaultConfig: {
      text: "咨询",
      link: "",
      linkTarget: "_self",
      shape: "circle",
      size: 44,
      borderRadius: 16,
      variant: "primary",
      customBg: "",
      customColor: "",
      gradientEnabled: false,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "135deg",
      borderColor: "rgba(255,255,255,0.28)",
      borderWidth: 0,
      fontSize: 16,
      hoverEffect: "liftGlow",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/FloatButtonRenderer").then(m => ({ default: m.FloatButtonRenderer }))),
    configSchema: [
      // —— 内容（单内容槽；空 ⇒ 不出内文，icon 键零立见头注判据）——
      { key: "text", label: "按钮内容", type: "text", group: "内容",
        help: "文字或 emoji 原文直出（悬浮钮的终态字形若在目标站是 SVG 图标，反推采不到字符 —— 直接在这里写字符）；留空 = 只画面壳不出字" },
      // —— 链接（与 image 等六方先例逐字同契约；留空诚实不可点）——
      { key: "link", label: "跳转链接", type: "text", group: "链接", placeholder: "如 https://… 或 /contact",
        help: "悬浮客服/咨询通常外跳填完整地址，站内页填路径；留空 = 不可点（纯外观）" },
      { key: "linkTarget", label: "打开方式", type: "select", group: "链接", hidden: (c) => !String(c.link ?? "").trim(),
        options: [
          { label: "当前页", value: "_self" },
          { label: "新窗口", value: "_blank" },
        ] },
      // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
      { key: "linkType", label: "链接类型", type: "select", group: "链接", hidden: (c) => !String(c.link ?? "").trim(),
        options: [
          { label: "站内页面（切视图）", value: "page" },
          { label: "外部链接", value: "url" },
          { label: "锚点滚动", value: "anchor" },
        ] },
      { key: "sourceUrl", label: "源站 URL", type: "text", group: "链接", defaultValue: "", hidden: () => true,
        help: "反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址" },
      // —— 面形（键名/值域/夹取逐字照 backtop）——
      { key: "shape", label: "形状", type: "select", group: "面形",
        options: FLOAT_SHAPE_VALUES.map((v) => ({
          label: v === "circle" ? "圆形" : v === "square" ? "方形" : "圆角",
          value: v,
        })) },
      { key: "size", label: "按钮大小", type: "number", min: 32, max: 80, group: "面形" },
      { key: "borderRadius", label: "圆角(圆角形状)", type: "number", min: 0, max: 40, group: "面形", hidden: (c) => c.shape !== "rounded" },
      // —— 钮面（逐字照 link-button 词表，外观裁决复用 resolveLinkButtonLook 单源）——
      { key: "variant", label: "风格", type: "select", group: "钮面",
        options: [
          { label: "实心主色", value: "primary" },
          { label: "浅底强调", value: "secondary" },
          { label: "描边", value: "outline" },
          { label: "幽灵", value: "ghost" },
        ] },
      { key: "customBg", label: "自定义底色", type: "color", group: "钮面", help: "留空用风格预设底" },
      { key: "customColor", label: "文字色", type: "color", group: "钮面", help: "留空用风格预设文字色" },
      { key: "gradientEnabled", label: "渐变底", type: "toggle", group: "钮面" },
      { key: "gradientFrom", label: "渐变起色", type: "color", group: "钮面", hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientTo", label: "渐变止色", type: "color", group: "钮面", hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientDirection", label: "渐变方向", type: "select", group: "钮面", hidden: (c) => c.gradientEnabled !== true,
        options: [
          { label: "135°（左上→右下）", value: "135deg" },
          { label: "90°（左→右）", value: "90deg" },
          { label: "180°（上→下）", value: "180deg" },
        ] },
      { key: "borderColor", label: "描边颜色", type: "color", group: "钮面", help: "描边风格默认用色；粗细 0 = 无描边" },
      { key: "borderWidth", label: "描边粗细", type: "number", min: 0, max: 6, group: "钮面" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 72, group: "钮面" },
      // —— 悬停（发布态类规则，link-button 词表单源；画布内不响应）——
      { key: "hoverEffect", label: "悬停效果", type: "select", group: "悬停",
        help: "发布产物带 CSS transition；滚动跟随（吸底悬浮）属运行时行为，不在本件词表（event_bind 修复通道）",
        options: [
          { label: "无", value: "none" },
          { label: "上浮", value: "lift" },
          { label: "辉光", value: "glow" },
          { label: "上浮+辉光", value: "liftGlow" },
        ] },
    ],
  });
}
