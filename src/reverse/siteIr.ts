/**
 * SiteIR —— 网站反推的中间表示（与布局模式无关）
 *
 * 设计原则（对应 docs/网站反推为可运维组件-方案与账本 第三节核心判断）：
 * 1. **布局模式无关**：路线 B（语义组件优先）与路线 C（流式版面层）都消费同一份 IR；
 *    换 Mapper 只需重放本文件描述的产物，不重新采集、不重新问 LLM。
 * 2. **事实与判断分离**：`tag/rect/selector` 是采集事实；`role/confidence` 是结构判断；
 *    Mapper 的组件提案（MappingProposal）是第三段，绝不回写进 IR 本体。
 * 3. **可回溯（provenance）**：每个区块记录源页面 + 源选择器 + 源几何，
 *    这是"这块反推不对 → 回源节点修复"回流机制的锚点。
 * 4. **可运维铁律的结构表达**：重复结构（≥3 同构兄弟）必须归并成 `items` 数组
 *    （`structure/repeats.ts` 的确定性归并），而不是 N 个组件。
 *
 * 本文件只定义类型与常量，零运行时依赖；采集端（Rust reverse_ingest 透传 JSON）
 * 与结构化端（TS）共享本 schema，Rust 侧不做重复定义、按本文件产物的 JSON 字段读写。
 */
import type { ThemeSpec } from "./types";

/** SiteIR 结构版本 —— 产物文件必须携带；升级结构时递增，读取侧按版本做兼容迁移 */
export const SITE_IR_VERSION = 1 as const;

// ───────────────────────── 采集来源 ─────────────────────────

/** 反推入口的三种来源（对应"我的网站 → 导入为可运维网站"向导的三个分支） */
export type IrSourceKind = "url" | "local-dir" | "adopted-project";

export interface IrSource {
  kind: IrSourceKind;
  /** url / adopted-project 时的入口地址 */
  entryUrl?: string;
  /** local-dir / adopted-project 时的本地根路径（采集时真正起服务的根 / 部署根） */
  localPath?: string;
  /** 用户显式选的参考网站目录。与 localPath 分开：构建产物常在内层 dist/.svelte-kit/cloudflare */
  referenceDir?: string;
  /** 采集时实际起服务的部署根（Rust detect_deploy_root 的结果） */
  deployRoot?: string;
  capturedAt: number;
  /** 实测采样宽度（多宽度采集 → 断点信息），如 [1440, 768, 390] */
  viewports: number[];
  /** 工具与采集器版本，便于产物重放时判断兼容性 */
  generator?: string;
}

// ───────────────────────── 区块语义 ─────────────────────────

/**
 * 语义区块分类 —— capture/structure/Mapper 三端共享的词表。
 * 每个 role 都对应诊断文档"PageTree 映射表"里至少一个现有组件的承接位；
 * "unknown" 是唯一允许的兜底（落 container + 标记 needs-review，不硬猜）。
 */
export type BlockRole =
  | "header"
  | "nav"
  | "hero"
  | "feature-grid"
  | "steps"
  | "pricing"
  | "gallery"
  | "faq"
  | "form"
  | "cta"
  | "list"
  | "table"
  | "select"
  | "media"
  | "text"
  | "footer"
  | "section"
  | "unknown";

export interface IrRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 单节点溯源（落画布时整包写进组件 metadata.provenance） */
export interface IrProvenance {
  sourcePageUrl: string;
  /** 归一化后的源选择器，如 ".pricing-grid > :nth-child(2)" */
  sourceSelector: string;
  sourceRect: IrRect;
}

/**
 * 关键 computed 样式摘要 —— 采集端从 computed style 提炼的最小集。
 * 说明：完整 ThemeSpec 由 theme/deriveTheme.ts 从全量 StyleSample 聚合；
 * 这里保留的是"单区块重问/修复"时不再回头采集所需的局部值。
 */
export interface IrStyleSummary {
  color?: string;
  backgroundColor?: string;
  backgroundImage?: string;
  fontSize?: number;
  fontWeight?: string | number;
  lineHeightPx?: number;
  borderRadiusPx?: number;
  borderTopWidthPx?: number;
  borderColor?: string;
  boxShadow?: string;
  fontFamily?: string;
  display?: string;
  flexDirection?: string;
  gapPx?: number;
  paddingPx?: number[];
  opacity?: number;
  /** 图片填充模式（object-fit，仅 img 有意义） */
  objectFit?: string;
  /** 文字填充色（-webkit-text-fill-color）：渐变文字判据之一（透明 = background-clip:text） */
  textFillColor?: string;
  /** background-clip 计算值（"text" = 渐变文字的另一判据；与 textFillColor 互为备份） */
  backgroundClip?: string;
  /** text-align 计算值（center/left/right/justify；CSS `start`/`end` 由消费方归一） */
  textAlign?: string;
  /** ::after 伪元素摘要（导航下划线等装饰性指示） */
  after?: IrPseudoStyle;
  /**
   * :hover 伪类声明摘要（按钮悬停换色）。
   * 采集端读 CSSOM 的 :hover 规则声明值（两端生产/headless 同算法），
   * 拿不到时留空由 Mapper 照旧记 link-hover-flattened。
   */
  hover?: IrHoverStyle;
}

/** :hover 规则里的换色声明（只取可安全映射的三个色值） */
export interface IrHoverStyle {
  color?: string;
  backgroundColor?: string;
  borderColor?: string;
}

/**
 * ::after 伪元素的 computed style 摘要。
 * 装饰性信号（渐变下划线、箭头、角标）往往只存在于伪元素上，
 * 只采元素本身会整段丢失——这是反推"下划线不见了"的根因之一。
 */
export interface IrPseudoStyle {
  /** content 计算值（伪元素存在性判据） */
  content?: string;
  /** 渐变/图片背景（linear-gradient(...) 等） */
  backgroundImage?: string;
  backgroundColor?: string;
  heightPx?: number;
  widthPx?: number;
  borderRadiusPx?: number;
  /** 相对父元素的垂直偏移（负值 = 悬在元素下沿之外） */
  bottomPx?: number;
  transform?: string;
  transition?: string;
}

// ───────────────────────── 内容负载 ─────────────────────────

export interface IrTextContent {
  kind: "text";
  text: string;
  /** 若来自 h1–h6，记录层级，供 Mapper 决定落 text 组件的字号档或标题字段 */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
}

export interface IrImageContent {
  kind: "image";
  src: string;
  alt?: string;
}

export interface IrLinkContent {
  kind: "link";
  text: string;
  href: string;
  /** href 指向入口同域页面（可映射为 linkType:'page'） */
  sameOrigin?: boolean;
  /** 锚点链接（可映射为 linkType:'anchor'） */
  anchor?: boolean;
}

export interface IrMediaContent {
  kind: "media";
  mediaType: "video" | "audio" | "embed";
  src: string;
}

export interface IrFormField {
  type: "text" | "email" | "password" | "tel" | "number" | "select" | "textarea" | "checkbox" | "radio" | "date" | "file" | "submit";
  name?: string;
  label?: string;
  placeholder?: string;
  options?: string[];
  /** select 默认选中索引（采集端 el.selectedIndex，-1=无选中；仅 select 类型写入） */
  selectedIndex?: number;
  required?: boolean;
}

export interface IrFormContent {
  kind: "form";
  action?: string;
  method?: string;
  fields: IrFormField[];
  submitText?: string;
}

export type IrContent =
  | IrTextContent
  | IrImageContent
  | IrLinkContent
  | IrMediaContent
  | IrFormContent;

/**
 * 归并后的重复项（feature-grid / pricing / list 等区块的每一项）。
 * items 数组是"可运维"的核心表达：改文案 / 增删项 = 改数组元素，
 * 而不是在画布上找 N 个绝对定位组件挨个改。
 */
export interface IrListItem {
  /** 该项在源 DOM 的选择器（数组内每项独立溯源） */
  selector: string;
  content: IrContent[];
  /** 项内不可归并的残余子树（如卡片底部按钮） */
  blocks?: IrBlock[];
  /**
   * 该项自己的 computed 样式摘要。
   * 归并时若丢弃它，同组里"唯一带激活态/装饰信号"的那一项就会被淹没在
   * 众数里 —— 例如导航里只有当前项带 `::after` 渐变下划线，
   * 丢了就再也找不回"哪一项是激活项"。
   */
  style?: IrStyleSummary;
}

// ───────────────────────── 区块树 ─────────────────────────

export interface IrBlock {
  id: string;
  role: BlockRole;
  /** 源 DOM 标签名（小写）—— 事实字段 */
  tag: string;
  provenance: IrProvenance;
  style?: IrStyleSummary;
  /** 直接文本摘要（含子树文本拼接，截断由采集端控制） */
  text?: string;
  content: IrContent[];
  children: IrBlock[];
  /**
   * 重复归并产物：本区块由 ≥minRepeat 个同构兄弟归并而来时写入。
   * 写入 items 后 children 必须为空（结构归并函数保证），二者互斥。
   */
  items?: IrListItem[];
  /** 归并审计：归并了几个兄弟、结构指纹、成员几何排布（row = 同行横排，column = 同列纵排） */
  repeatOf?: { count: number; fingerprint: string; arrangement?: "row" | "column" };
  /** 语义判定的辅助信号（aria/类名启发式命中记录），供 report 与调试 */
  roleSignals?: string[];
  /**
   * 源 DOM 节点原始属性（采集端 attrsOf 产出）。默认不落盘（绝大多数块无意义），
   * 仅当含反向工程需要的关键键（如 select 的 options）时才写入，供 Stage 2 物化器
   * 读取 —— 例如原生 `<select>` 的候选项在物化阶段重建下拉控件。
   */
  attrs?: Record<string, unknown>;
}

// ───────────────────────── 站点地图 ─────────────────────────

export interface SiteMapPage {
  url: string;
  /**
   * ASCII slug（诊断文档 L4 规则：不用中文标题当 view 名，避开两套文件名打架）。
   * 由 structure/slug.ts 的 slugFromPathname 生成：/pricing → pricing；根路径 → home。
   */
  viewSlug: string;
  title?: string;
  isEntry: boolean;
  reachedVia?: "entry" | "nav" | "link";
  status: "captured" | "needs-review" | "skipped";
  /** 菜单指向但抓取失败/404 的页面 → needs-review 原因 */
  issue?: string;
}

export interface SiteMap {
  pages: SiteMapPage[];
  /** 入口页在 pages 中的下标（对应 index.html / views[0]） */
  entryIndex: number;
}

// ───────────────────────── 页面与顶层 ─────────────────────────

export interface IrUnresolved {
  selector: string;
  reason: string;
}

export interface IrPage {
  viewSlug: string;
  url: string;
  /** 主采样宽度（区块 rect 基于该宽度的实测几何） */
  viewport: { width: number; height: number };
  /** 整页根区块（role 恒为 "section"，children 为顶层区块序列） */
  root: IrBlock;
  /** needs-review 清单：未识别区块 / 断链 / 被跳过的资源 */
  unresolved: IrUnresolved[];
  /** 页面级 meta（落 canvasConfig.metadata，逐 view 各存一份） */
  meta?: {
    title?: string;
    description?: string;
    favicon?: string;
  };
}

export interface SiteIR {
  version: typeof SITE_IR_VERSION;
  /** 反推作业 id（同时是 .webcraft/reverse/<job>/ 的目录名） */
  jobId: string;
  source: IrSource;
  siteMap: SiteMap;
  /** S2 主题内核的产物接线位（theme/deriveTheme.ts extractTheme 的输出） */
  theme?: ThemeSpec;
  pages: IrPage[];
  stats: {
    pageCount: number;
    blockCount: number;
    mergedGroups: number;
    unresolvedCount: number;
  };
}

// ───────────────────────── Stage 3 契约：AI 提案 ─────────────────────────

/**
 * 刀 D · 提案级交互绑定（blocks.map 的事件通道，v1 只收单动作绑定）。
 *
 * 字段与 `types/editor.EventBinding` **逐字同名**（sourceEvent/targetAction/
 * params/condition/enabled），物化器只做一件事：blockId → 落位组件 id 的解析，
 * 不翻译词汇、不改写参数 —— 第二套事件词汇 = 禁区（r221 断点③的教训）。
 * 与 EventBinding 的两个刻意差异：
 * - 没有 sourceComponentId：绑定声明在哪块提案上，源就是那块落位的组件；
 * - 目标写 targetBlockId（页内块 id 或 `<本页viewSlug>#<id>`）：提案期组件 id
 *   还不存在，块 id 才是此刻的事实；解析不到 = 诚实丢弃进 needs-review。
 */
export interface ProposalEventBinding {
  /** 与 EventBinding.sourceEvent 同名；必须 ∈ 源组件类型的事件表（闸门裁决） */
  sourceEvent: string;
  /** 与 EventBinding.targetAction 同名；必须 ∈ 内置动作注册表（闸门裁决） */
  targetAction: string;
  /** 页内目标块 id（可带本页命名空间前缀）；组件目标型动作必填 */
  targetBlockId?: string;
  /** 与 EventBinding.params 同名；形状由动作注册表 paramsSchema 裁决（与 canvas_ops 同一闸门函数） */
  params?: Record<string, unknown>;
  /** 与 EventBinding.condition 同名（可选，透传） */
  condition?: string;
  /** 与 EventBinding.enabled 同名（可选，透传） */
  enabled?: boolean;
}

/**
 * LLM 对单个区块的组件提案 —— "提案"而非"结果"。
 * 落地前必须过 Mapper 校验：componentType 必须在 componentRegistry 存在，
 * config 的键必须在该 type 的 configSchema 内；越界字段丢弃、未知 type
 * 降级为 container/text 并写入 unresolved。画布永远不直接消费 LLM 输出。
 */
export interface MappingProposal {
  /** 对应 IrBlock.id */
  blockId: string;
  componentType: string;
  config: Record<string, unknown>;
  /** 0–1 */
  confidence: number;
  reason?: string;
  /** LLM 明确说"我处理不了"的部分（如区块内某个交互），进 needs-review */
  unresolved: string[];
  /**
   * 刀 D 事件通道（可选；缺省/空数组 = 本块无交互提案，老 blocks.map.json
   * 零迁移重放不变）。裁决与落地面见 `mapper/eventRules.ts`（唯一事实源）；
   * 老产物不带该键 = 合法（SITE_IR_VERSION 不动，加性可选字段）。
   */
  eventBindings?: ProposalEventBinding[];
}

/** blocks.map.json 的顶层结构（Stage 3 产物，可重放） */
export interface BlocksMap {
  version: typeof SITE_IR_VERSION;
  jobId: string;
  proposals: MappingProposal[];
}

// ───────────────────────── 作业目录约定（LEDGER 续跑的地基） ─────────────────────────

/**
 * 反推作业目录（相对 localWorkDir 或 app 数据目录）：
 * 任何一次中断，下一个 run 从 LEDGER.md + 已存在产物恢复，不重采、不重问。
 */
export const REVERSE_JOB_LAYOUT = {
  root: ".webcraft/reverse",
  ledger: "LEDGER.md",
  captureDir: "capture",
  domJson: "capture/dom.json",
  computedJson: "capture/computed.json",
  assetsDir: "capture/assets",
  siteIr: "site.ir.json",
  blocksMap: "blocks.map.json",
  sceneDraft: "scene.draft.json",
  report: "report.md",
} as const;

/** 作业目录相对路径（posix 风格；跨平台拼接由 Rust/Node 侧完成） */
export function reverseJobDir(jobId: string): string {
  return `${REVERSE_JOB_LAYOUT.root}/${jobId}`;
}
