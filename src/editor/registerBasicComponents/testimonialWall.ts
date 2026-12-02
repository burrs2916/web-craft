import { componentRegistry, lazy } from "../registryCore";
import { TESTIMONIAL_ITEM_LIMIT } from "../renderers/testimonialWallShared";

/**
 * 证言墙（刀 H · r232 · 内容站桥接第八词，对账表区块层顺位 7）。
 *
 * 为什么是它（对账表 §4 裁决）：营销站「客户证言/评价墙」高频（引文 + 头像 + 署名阵列），
 * 但 role 词表无 testimonial 专席 ⇒ 现落 section 摊平成 band 壳 + avatar/text 碎片，
 * 逐枚摆不成墙（无组标题槽、无色带、署名与引文失配）。对标七库官方词表唯一近似 =
 * Arco Comment（评论区），区块形态各家皆无 ⇒ 本件按 band 族惯例自建。本件一次吃掉
 * 「通栏色带 + 标题/引导语 + 证言卡阵列」的整块形态，版式与 band 族同尺同名
 * （AI 已在 hero/section/footer/stat/marquee 上学过这套键，零新词汇负担）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ text, name, role, source }`：text 空 ⇒ 整条诚实丢弃（幽灵证言防线）；
 *   source 与 image 顶层键逐字同名（留空 = 不画头像，不造首字母盘）；
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽与 section-band/stat-band/logo-marquee 同名；
 * - 链接 / 渐变 / hover / 星级 / 列与卡面键五套词表零携带（宁缺勿造，裁决理由见
 *   testimonialWallShared 头注与对账表 r232 回写；锁测有零命中判据）。
 */
export function registerTestimonialWall(): void {
  componentRegistry.register({
    type: "testimonial-wall",
    name: "客户证言墙",
    icon: "format_quote",
    description:
      "营销站客户证言墙：通栏色带 + 标题/引导语槽 + 证言卡阵列（每卡 = 引文 + 署名者姓名/身份/头像，空引文条目诚实不渲染；版式随主题令牌，与 section-band/stat-band 同尺同名）",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 420 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: "客户心声",
      titleFontSize: 30,
      lead: "",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        {
          text: "从接入到上线只用了一个下午，默认值和文档都很诚实，没踩到坑。",
          name: "王工",
          role: "某科技公司 · 架构师",
          source: "",
        },
        {
          text: "数据带和页脚一次就搭出来了，省掉一整天的排版返工。",
          name: "李小姐",
          role: "电商运营负责人",
          source: "",
        },
        {
          text: "遇到问题在对话里提一句就改好了，像随叫随到的前端。",
          name: "Kevin",
          role: "独立开发者",
          source: "",
        },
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
    renderer: lazy(() => import("../renderers/TestimonialWallRenderer").then(m => ({ default: m.TestimonialWallRenderer }))),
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
      { key: "items", label: "证言条目", type: "list-editor", group: "内容",
        itemLabelKey: "text", addItemLabel: "添加证言", maxItems: TESTIMONIAL_ITEM_LIMIT,
        itemFields: [
          { key: "text", label: "引文", type: "text", defaultValue: "这里是客户的评价原文。",
            help: "评价正文（换行按原样呈现）；留空 = 该条整卡不渲染（幽灵证言 = 假卡，诚实丢弃）" },
          { key: "name", label: "姓名", type: "text", defaultValue: "署名",
            help: "署名者姓名，引文下方；留空 = 不出姓名行" },
          { key: "role", label: "身份", type: "text", defaultValue: "",
            help: "署名者身份/职务/公司（如「某科技公司 · 架构师」）；留空 = 不出身份行" },
          { key: "source", label: "头像路径", type: "text", defaultValue: "",
            help: "与图片件 source 同口径：媒体库路径（media/…）或完整 URL；留空 = 不画头像（不造首字母占位盘）" },
        ],
        help: "每卡 = 引文 + 头像/署名（格内恒左排，卡宽自适应排墙、窄屏自动折行）；星级评分暂未立词（form-rate 刻度词表，撞了再裁）" },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: "背景", type: "select", group: "色带",
        options: [
          { label: "无底（透出页面背景）", value: "none" },
          { label: "色带", value: "color" },
        ],
        help: "渐变底不立词（刀 B 同判据：页面级渐变归主题背景层）" },
      { key: "bgColor", label: "色带底色", type: "color", group: "色带", hidden: (c) => c.bgKind !== "color",
        help: "留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5)" },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行，卡内恒左排）——
      { key: "align", label: "内容对齐", type: "select", group: "版式",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ],
        help: "标题/引导语的水平位置；证言卡内恒左排（长文阅读方向，随 shared 口径）" },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "版式",
        help: "与 section-band 同尺：通栏摆放、内容居中限宽" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "版式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "版式" },
    ],
  });
}
