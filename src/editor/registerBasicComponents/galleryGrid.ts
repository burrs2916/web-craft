import { componentRegistry, lazy } from "../registryCore";
import { GALLERY_ITEM_LIMIT } from "../renderers/galleryGridShared";

/**
 * 图片画廊网格（刀 J · r234 · 内容站桥接第十词，对账表区块层顺位 10）。
 *
 * 为什么是它（对账表 §4 裁决）：role=gallery **有专席**（mapper 天天产出、现 carousel/list
 * 薄承 = 图片墙摊平成 media/text 碎片），且条目级媒体契约路径已被 logo-marquee/testimonial-wall
 * 跑通（source 与 image 顶层逐字同名先例 ×2 ⇒ 三处同构成本已降一档）。v1 = 静态网格
 * （图格阵列 + 可选题注 + 可选整格入口）；**灯箱/预览交互不立造假件**（r228 口径：运行时
 * 交互非提案落地面，落库后走 canvas_ops event_bind 修复通道）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ source, caption, link, linkTarget }`：source 与 image 顶层键逐字同名
 *   （媒体库路径 media/… 或完整 URL 原文直出）；source+caption 双空 ⇒ 整条诚实丢弃
 *   （幽灵图格防线）；有链 ⇒ 整格 <a> 可点（图格→详情页 = 图片墙 DOM 终态稳定事实），
 *   无链 ⇒ 诚实 <div> 不造假 href。
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽与 band 族同名同尺 ⇒ 顶层 schema 键集与
 *   testimonial-wall 逐字同名等值（锁测判据 = 谁偷加版式键当场红）。
 * - 列宽/列数/格距/格高/图注键零携带（常量单源）；渐变/hover/动画/星级零携带（宁缺勿造，
 *   裁决理由见 galleryGridShared 头注与对账表 r234 回写；锁测有零命中判据）。
 */
export function registerGalleryGrid(): void {
  componentRegistry.register({
    type: "gallery-grid",
    name: "图片画廊网格",
    icon: "photo_library",
    description:
      "内容站图片画廊：通栏色带 + 标题/引导语槽 + 图格阵列（每格 = 图片 + 可选题注，整格可带链接/打开方式，无链不可点；auto-fit 响应网格；灯箱预览属运行时交互，走事件绑定修复通道，本件出静态终态）",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 520 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: "图片精选",
      titleFontSize: 30,
      lead: "",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        { source: "", caption: "山间晨雾", link: "", linkTarget: "_self" },
        { source: "", caption: "海岸线", link: "", linkTarget: "_self" },
        { source: "", caption: "城市夜景", link: "", linkTarget: "_self" },
      ],
      bgKind: "color",
      bgColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 64,
      paddingX: 48,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/GalleryGridRenderer").then(m => ({ default: m.GalleryGridRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: "标题", type: "text", group: "内容", help: "留空 = 不渲染标题槽" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 12, max: 96, group: "内容" },
      { key: "lead", label: "引导语", type: "textarea", group: "内容", help: "留空 = 不渲染；换行按原样呈现" },
      { key: "leadFontSize", label: "引导语字号", type: "number", min: 10, max: 40, group: "内容" },
      { key: "titleColor", label: "标题色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-heading)" },
      { key: "leadColor", label: "引导语色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-body)" },
      { key: "items", label: "图片条目", type: "list-editor", group: "内容",
        itemLabelKey: "caption", addItemLabel: "添加图片", maxItems: GALLERY_ITEM_LIMIT,
        itemFields: [
          { key: "source", label: "图片路径", type: "text", defaultValue: "",
            help: "与图片件 source 同口径：媒体库路径（media/…）或完整 URL；与图注双留空 = 该格不渲染（幽灵图格 = 假图，诚实丢弃）" },
          { key: "caption", label: "图注", type: "text", defaultValue: "",
            help: "图下说明文字（figcaption）；留空 = 不画图注行；路径留空但有图注 = 只出图注行（终态有什么画什么）" },
          { key: "link", label: "跳转链接", type: "text", defaultValue: "",
            help: "整格可点（图格→详情页/大图页）；站内填路径，外链填完整地址；留空 = 整格不可点（诚实外观）" },
          { key: "linkTarget", label: "打开方式", type: "select", defaultValue: "_self",
            options: [
              { label: "当前页", value: "_self" },
              { label: "新窗口", value: "_blank" },
            ] },
          // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
          { key: "linkType", label: "链接类型", type: "select", defaultValue: "url", options: [
            { label: "站内页面（切视图）", value: "page" },
            { label: "外部链接", value: "url" },
            { label: "锚点滚动", value: "anchor" },
          ] },
          { key: "sourceUrl", label: "源站 URL", type: "text", defaultValue: "", hidden: () => true,
            help: "反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址" },
        ],
        help: "每格 = 图片（+图注），整格可带入口（链接契约与 image/hero-band/feature-cards/logo-marquee 逐字同名）；格等高按 4/3 裁切；灯箱预览属运行时交互（落库后走事件绑定，非本件字段）" },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: "背景", type: "select", group: "色带",
        options: [
          { label: "无底（透出页面背景）", value: "none" },
          { label: "色带", value: "color" },
        ],
        help: "渐变底不立词（刀 B 同判据：页面级渐变归主题背景层）" },
      { key: "bgColor", label: "色带底色", type: "color", group: "色带", hidden: (c) => c.bgKind !== "color",
        help: "留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5)" },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行）——
      { key: "align", label: "内容对齐", type: "select", group: "版式",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ],
        help: "标题/引导语的水平位置；图格阵列恒满宽排布（align 不下探格内）" },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "版式",
        help: "与 section-band 同尺：通栏摆放、内容居中限宽" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "版式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "版式" },
    ],
  });
}
