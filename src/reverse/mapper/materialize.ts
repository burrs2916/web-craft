/**
 * 物化器（M4-B 第一段：SiteIR + 校验后提案 → SceneDSL draft）
 *
 * ## 管线位置
 * ```
 * capture/ → site.ir.json → blocks.map.json(规则或LLM提案)
 *          → validateBlocksMap(闸门) → materialize(本文件) → scene.draft.json → 落库/向导确认
 * ```
 * 本文件消费的是**闸门后的 `ValidatedProposal`**：type 与 config 键已被证明合法，
 * 所以这里只做确定性工作 —— 落坐标、拼图层、写溯源、展开表单字段。零判断、零幻觉面。
 *
 * ## 落坐标语义（账本 S1 定案的兑现处）
 * 画布模型是绝对定位（Figma 式），但复刻导入的站点走 `fitMode: 'width-fill'`
 * （按宽铺满 + 纵向滚动 + 内容高画布）。坐标策略：
 * - **顶层区块纵向堆叠**：x=0、width=画布宽、y=游标累加、height=源实测高 ——
 *   这样文案变长时区块互不重叠（游标已把源高度计入），删一个区块下面自然跟上来，
 *   正是"绝对定位但纵向可运维"的路线 B 表达；区块间不做等比缩放（多宽度走形
 *   在 report 里如实记账，P3 流式版面层前不宣称响应式）。
 * - **容器子件用源实测偏移**：child.x/y = 子 rect − 父 rect（父 padding 已被
 *   roleRules 归零，坐标即内容区坐标）。
 * - 归并组（items 组件）/导航/内容叶是**终态**：不再下钻，内部结构由组件自己的
 *   items 数组表达（改项 = 改数组，不是画布上找 N 个组件）。
 *
 * ## 确定性
 * 组件/图层/视图 id 全部从 jobId+slug+blockId 派生（不用随机数与系统时间，
 * `now` 由调用方注入）——同一份作业产物重放得到字节级相同的 scene.draft.json，
 * 这是 LEDGER 续跑"不重采、不重问"的物质基础。
 */

import i18n from "../../core/i18n";
import type { SceneComponent, LayerNode, Transform, EventBinding } from "../../types/editor";
import type { SceneDSL, SceneView } from "../../types/scene";
import { createDefaultApiConfig } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG, type CanvasConfig } from "../../types/canvasConfig";
import type { IrBlock, IrFormField, IrPage, SiteIR, SiteMapPage } from "../siteIr";
import type { BlocksMapValidation, ValidatedProposal } from "./validateProposal";

// ───────────────────────── 注入点 ─────────────────────────

/**
 * 组件默认配置来源（与 validateProposal 的 ComponentSpecSource 同族注入思想：
 * 物化器本体零注册表依赖，测试给 fake，运行时 `registryDefaultsSource` 适配）。
 * 物化必须合并 defaultConfig：编辑区渲染器/属性栏假定 config 完整（缺键即"未配置"，
 * 面板与两端同形都会漂）。
 */
export interface ComponentDefaultsSource {
  defaults(type: string): Record<string, unknown>;
}

export function registryDefaultsSource(registry: {
  get(type: string): { defaultConfig?: Record<string, unknown> } | undefined;
}): ComponentDefaultsSource {
  return {
    defaults(type) {
      const def = registry.get(type);
      if (!def?.defaultConfig) return {};
      // JSON 深拷贝：defaultConfig 里的数组/对象若被浅拷共享，
      // 两个同型组件会在内存里互相污染（改 A 列表，B 跟着变）。
      try {
        return JSON.parse(JSON.stringify(def.defaultConfig)) as Record<string, unknown>;
      } catch {
        return {};
      }
    },
  };
}

// ───────────────────────── 结果契约 ─────────────────────────

export interface ViewReport {
  viewSlug: string;
  componentCount: number;
  /** 刀 D · 本视图落进 eventBindings 的交互条数（丢弃的都在 needsReview 里点名） */
  eventBindingCount: number;
  /** 本视图 needs-review 条目（闸门 unresolved + 物化补记 + IR 层 unresolved） */
  needsReview: string[];
}

export interface MaterializeResult {
  scene: SceneDSL;
  report: {
    jobId: string;
    views: ViewReport[];
    totalComponents: number;
    needsReviewTotal: number;
    /** 明确写进 report 的诚实边界（不宣称响应式，账本第九节） */
    caveats: string[];
  };
}

export interface MaterializeOptions {
  defaults: ComponentDefaultsSource;
  /** 时间戳注入点：重放传固定值可得确定性产物；缺省 = 当前秒 */
  now?: () => number;
  /** 主采集宽度兜底（IR 缺 viewport 时） */
  fallbackViewportWidth?: number;
  /**
   * 全站统一画布宽（主视口宽）：画布宽全站一致是硬语义——宽度统一、
   * 高度按各视图内容适配（内容多高、少矮）。提供时覆盖每页各自的
   * page.viewport.width（次视口退化数据会诚实偏离源坐标，由上层告警）。
   */
  unifiedViewportWidth?: number;
}

const DEFAULTS: Required<Pick<MaterializeOptions, "fallbackViewportWidth">> = { fallbackViewportWidth: 1440 };

// ───────────────────────── 基础工具 ─────────────────────────

function sanitizeIdent(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64) || "x";
}

function makeTransform(x: number, y: number, width: number, height: number): Transform {
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height), rotation: 0, scale: { x: 1, y: 1 } };
}

/** 源 rect 高度兜底：零高/负高区块给可读的最小高 */
function clampHeight(h: number | undefined, kind: "section" | "child"): number {
  const v = typeof h === "number" && Number.isFinite(h) ? h : 0;
  return v > 0 ? v : kind === "section" ? 120 : 32;
}

/** 视图 path：站内 pathname（S3 消费方；非 http(s) 源返回 undefined，宁缺勿破） */
function pathnameOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return undefined;
    return u.pathname || "/";
  } catch {
    return undefined;
  }
}

// ───────────────────────── 表单字段展开（确定性） ─────────────────────────

/** 字段类型 → (组件type, 该件占高)；file v1 不猜形态（needs-review 人工换），submit → 按钮 */
const FIELD_LAYOUT: Record<string, { type: string; height: number }> = {
  text: { type: "form-input", height: 44 },
  email: { type: "form-input", height: 44 },
  password: { type: "form-input", height: 44 },
  tel: { type: "form-input", height: 44 },
  number: { type: "form-input", height: 44 },
  select: { type: "form-select", height: 44 },
  textarea: { type: "form-textarea", height: 96 },
  radio: { type: "form-radio", height: 64 },
  date: { type: "form-date", height: 44 },
  submit: { type: "form-button", height: 40 },
};

/** 去掉 undefined 键：合并进 defaultConfig 时 undefined 会把默认值盖成"未配置" */
function cleanCfg(pairs: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(pairs)) if (v !== undefined) out[k] = v;
  return out;
}

function formFieldConfig(field: IrFormField): { type: string; config: Record<string, unknown> } | null {
  const label = field.label?.trim() || undefined;
  const placeholder = field.placeholder?.trim() || undefined;
  switch (field.type) {
    case "text":
    case "email":
    case "password":
    case "number":
    case "tel": {
      const inputType = field.type === "tel" ? "text" : field.type; // 面板只有四档，tel 归文本
      return { type: "form-input", config: cleanCfg({ label, placeholder, inputType, required: !!field.required }) };
    }
    case "textarea":
      return { type: "form-textarea", config: cleanCfg({ label, placeholder, required: !!field.required }) };
    case "select":
      return {
        type: "form-select",
        config: cleanCfg({
          label, placeholder,
          items: field.options && field.options.length > 0 ? field.options : [],
          // 默认选中态（采集端 selectedIndex；越界/负数交给组件出厂语义）
          ...(typeof field.selectedIndex === "number" &&
            field.selectedIndex >= 0 &&
            field.selectedIndex < (field.options?.length ?? 0)
            ? { selectedIndex: field.selectedIndex }
            : {}),
          required: !!field.required,
        }),
      };
    case "radio":
      return { type: "form-radio", config: cleanCfg({ label, items: field.options && field.options.length > 0 ? field.options : [], direction: "horizontal" }) };
    case "checkbox":
      // 本组件库的 checkbox 是单件（fieldName/label），多选项 = 多件，由调用方展开
      return { type: "form-checkbox", config: cleanCfg({ label: label ?? i18n.t("reverse:materialize.s_1") }) };
    case "date":
      return { type: "form-date", config: cleanCfg({ label, placeholder }) };
    case "submit":
      return { type: "form-button", config: cleanCfg({ text: label ?? i18n.t("reverse:materialize.s_2") }) };
    case "file":
    default:
      return null;
  }
}

/**
 * checkbox 的 options 摊平为多件；无 options 单件。
 * 返回空数组 = 本字段不承接（file 等），调用方记 needs-review，不落空壳占位件
 * —— 画布上一个 1400px 宽的透明容器只会妨碍运维视线。
 */
function expandFieldToControls(field: IrFormField): Array<{ type: string; config: Record<string, unknown>; height: number }> {
  if (field.type === "checkbox" && field.options && field.options.length > 0) {
    return field.options.map((opt) => ({ type: "form-checkbox", config: { label: opt }, height: 32 }));
  }
  const mapped = formFieldConfig(field);
  if (!mapped) return [];
  const layout = FIELD_LAYOUT[field.type] ?? { type: mapped.type, height: 44 };
  return [{ type: mapped.type, config: mapped.config, height: layout.height }];
}

// ───────────────────────── 区块落位 ─────────────────────────

interface PageCtx {
  jobId: string;
  viewSlug: string;
  defaults: ComponentDefaultsSource;
  proposals: Map<string, ValidatedProposal>;
  components: SceneComponent[];
  /** 站点品牌色（主题 brand.primary）：导航激活色等"源站没观测到、但站点级可推断"的兜底来源 */
  brandPrimary?: string;
  /** id → 组件（下钻回填 parentId 用，避免 O(n²) find） */
  byId: Map<string, SceneComponent>;
  /**
   * 刀 D · 页内块 id → 落位组件 id（交互二遍账的解析表）。
   * 只登记**真落位**的块：没落成组件的块（空叶/未承接）解析不到，
   * 引用它的交互会诚实丢弃 —— 不造悬空绑定。
   */
  compIdByBlock: Map<string, string>;
  needsReview: string[];
  /** 组件序号发号器（zIndex 与创建序同源，确定性） */
  z: number;
}

function baseComponent(ctx: PageCtx, block: IrBlock, type: string, transform: Transform): SceneComponent {
  const p = ctx.proposals.get(block.id);
  const merged = { ...ctx.defaults.defaults(type), ...(p?.config ?? {}) };
  // 背景显式关闭时，defaultConfig 里的背景色/透明度是**死键**：
  // 留着会让属性栏显示一个默认半透明白（用户把开关一开就是实白），
  // 也会让 AI 读 config 时误以为"这个件有底色"。故连同默认色一起清掉。
  if (p?.config?.backgroundEnabled === false) {
    delete merged.backgroundColor;
    delete merged.backgroundOpacity;
  }
  // 导航激活色：源站的激活态是**运行时类**（`.nav-link.active`），静态快照里看不到
  // 激活项（实测预渲染 HTML 里连 active 类都没烘出来）→ 提案拿不到激活色。
  // 组件默认是 Material 橙 `#FF9800`（与源站毫无关系），用**站点品牌色**兜底更接近真相
  // （"激活色 = 品牌色"是 UI 通用约定），主题品牌色由 :root 声明或颜色数学得出。
  if (type === "navbar-horizontal" && p?.config?.menuActiveColor === undefined && ctx.brandPrimary) {
    merged.menuActiveColor = ctx.brandPrimary;
  }
  const id = `rev_${sanitizeIdent(ctx.viewSlug)}_${sanitizeIdent(block.id)}`;
  const provenance: Record<string, unknown> = {
    jobId: ctx.jobId,
    /**
     * 命名空间块 id `<viewSlug>#<blockId>`（与 site_reverse.analyze_block 清单/闸门
     * 的提案 id 同一命名）：repair 回流"这块复刻不对 → 单块重问"的输入键。
     */
    blockId: `${ctx.viewSlug}#${block.id}`,
    sourcePageUrl: block.provenance.sourcePageUrl,
    sourceSelector: block.provenance.sourceSelector,
    sourceRect: block.provenance.sourceRect,
  };
  if (p) {
    provenance.confidence = p.confidence;
    provenance.requestedType = p.requestedType;
    if (p.degraded) provenance.degraded = true;
  }
  ctx.z += 1;
  const comp: SceneComponent = {
    id,
    type,
    name: `${block.role}:${(block.text ?? "").trim().slice(0, 16) || block.provenance.sourceSelector.slice(0, 24)}`,
    transform,
    layerId: `layer_${ctx.viewSlug}`,
    zIndex: ctx.z,
    locked: false,
    visible: true,
    config: merged,
    metadata: { provenance },
  };
  ctx.byId.set(id, comp);
  ctx.compIdByBlock.set(block.id, id);
  return comp;
}

/** 子件相对父 rect 的偏移（父 padding 已由 roleRules 归零） */
function childTransform(parent: IrBlock, child: IrBlock): Transform {
  const pr = parent.provenance.sourceRect;
  const cr = child.provenance.sourceRect;
  return makeTransform(
    Math.max(0, cr.x - pr.x),
    Math.max(0, cr.y - pr.y),
    cr.width > 0 ? cr.width : Math.max(80, pr.width - 32),
    clampHeight(cr.height, "child"),
  );
}

/**
 * 路线 C · 识别规则多列网格容器（products-grid 类）。
 *
 * 判据（全部满足才命中，否则返回 null ⇒ 该容器逐字保持绝对定位）：
 * - 子件 ≥ 2；
 * - 子件等宽等高（中位数 ±12px，容采集取整抖动）；
 * - **多列**（cols ≥ 2）：单列堆叠（如英雄区）保持绝对定位，避免 auto-fit 在宽屏
 *   把堆叠项拆成多列、破坏原意；
 * - 子件整齐吸附到 N×M 网格（每个子件的 x/y 都命中某个列/行坐标）；
 * - 列/行间距非负（子件不重叠 ⇒ 确为规整网格而非随意排布）。
 *
 * 命中返回流式栅格参数：最小列宽（采集卡宽）、行高（采集卡高）、间距（采集实测，
 * 列/行间距取均值）。materializeBlock 据此写 layout:"grid" + 三个 grid* 键。
 */
function detectGridLayout(parent: IrBlock): { columns: number; minColWidth: number; rowHeight: number; gap: number } | null {
  const kids = parent.children;
  if (kids.length < 2) return null;
  const rects = kids
    .map((k) => k.provenance.sourceRect)
    .filter((r): r is NonNullable<typeof r> => !!r && r.width > 0 && r.height > 0);
  if (rects.length < 2) return null;

  const median = (a: number[]): number => {
    const s = [...a].sort((x, y) => x - y);
    return s[Math.floor(s.length / 2)];
  };
  const wMed = median(rects.map((r) => r.width));
  const hMed = median(rects.map((r) => r.height));
  const TOL = 12;
  if (rects.some((r) => Math.abs(r.width - wMed) > TOL || Math.abs(r.height - hMed) > TOL)) return null;

  const xs = [...new Set(rects.map((r) => Math.round(r.x)))].sort((a, b) => a - b);
  const ys = [...new Set(rects.map((r) => Math.round(r.y)))].sort((a, b) => a - b);
  const cols = xs.length;
  const rows = ys.length;
  if (cols < 2) return null; // 单列堆叠不命中

  const colSet = new Set(xs);
  const rowSet = new Set(ys);
  if (!rects.every((r) => colSet.has(Math.round(r.x)) && rowSet.has(Math.round(r.y)))) return null;

  const gapX = cols > 1 ? xs[1] - xs[0] - wMed : 0;
  const gapY = rows > 1 ? ys[1] - ys[0] - hMed : 0;
  if (gapX < -TOL || gapY < -TOL) return null; // 子件重叠 ⇒ 非规整网格

  const gaps: number[] = [];
  if (cols > 1) gaps.push(gapX);
  if (rows > 1) gaps.push(gapY);
  const gap = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0;

  return { columns: cols, minColWidth: Math.round(wMed), rowHeight: Math.round(hMed), gap };
}

/**
 * 刀 D · 交互二遍账（在**全部**组件落位之后运行，源与目标都以落位事实为准）。
 *
 * 落位判据（全部诚实口径，任何一条不满足 = 不落 + needs-review 点名）：
 * - 源块真的落成了组件（compIdByBlock 命中）；
 * - targetBlockId 解析到同页落位组件（带本页命名空间前缀可剥；他页前缀 = 跨视图，
 *   事件绑定是视图资产，绑不了，绝不产悬空 id）；
 * - 源 ≠ 目标（canvas_ops event_bind 闸门同判据，两端一把尺）。
 * 绑定 id 从 viewSlug+blockId+序号派生（与组件 id 同一确定性纪律：重放字节级一致）。
 */
function materializeEventBindings(ctx: PageCtx, prefix: string): EventBinding[] {
  const out: EventBinding[] = [];
  let seq = 0;
  for (const [blockId, p] of ctx.proposals) {
    if (p.eventBindings.length === 0) continue;
    const sourceId = ctx.compIdByBlock.get(blockId);
    if (!sourceId) {
      ctx.needsReview.push(i18n.t(`reverse:materialize.t_3`, { p0: blockId }));
      continue;
    }
    for (const eb of p.eventBindings) {
      const label = `${eb.sourceEvent}→${eb.targetAction}`;
      let targetKey = eb.targetBlockId ?? "";
      if (targetKey.includes("#")) {
        if (!targetKey.startsWith(prefix)) {
          ctx.needsReview.push(i18n.t(`reverse:materialize.t_4`, { p0: blockId, p1: label, p2: eb.targetBlockId }));
          continue;
        }
        targetKey = targetKey.slice(prefix.length);
      }
      const targetId = ctx.compIdByBlock.get(targetKey);
      if (!targetId) {
        ctx.needsReview.push(i18n.t(`reverse:materialize.t_5`, { p0: blockId, p1: label, p2: eb.targetBlockId }));
        continue;
      }
      if (targetId === sourceId) {
        ctx.needsReview.push(i18n.t(`reverse:materialize.t_6`, { p0: blockId, p1: label }));
        continue;
      }
      seq += 1;
      const binding: EventBinding = {
        id: `evt_${sanitizeIdent(ctx.viewSlug)}_${sanitizeIdent(blockId)}_${seq}`,
        sourceComponentId: sourceId,
        sourceEvent: eb.sourceEvent,
        targetComponentId: targetId,
        targetAction: eb.targetAction,
      };
      if (eb.params && Object.keys(eb.params).length > 0) binding.params = eb.params;
      if (eb.condition) binding.condition = eb.condition;
      if (eb.enabled !== undefined) binding.enabled = eb.enabled;
      out.push(binding);
    }
  }
  return out;
}

/**
 * 落一个区块为组件；terminal（有提案且闸门收录 / 归并组 / nav / 内容叶）不下钻。
 * 返回组件 id（null = 该块没落成组件，已记 needs-review）。
 */
function materializeBlock(ctx: PageCtx, block: IrBlock, parent: IrBlock | null, sectionTop: number, sectionWidth: number): string | null {
  const p = ctx.proposals.get(block.id);
  const type = p?.componentType ?? null;

  // 无提案：容器有子 → 仍落 container 壳继续下钻；空叶 → 跳过并记 needs-review
  if (!type) {
    if (block.children.length === 0) {
      ctx.needsReview.push(i18n.t(`reverse:materialize.t_7`, { p0: block.provenance.sourceSelector, p1: block.role }));
      return null;
    }
  }

  const finalType = type ?? "container";
  const transform = parent
    ? childTransform(parent, block)
    : makeTransform(0, sectionTop, sectionWidth, clampHeight(block.provenance.sourceRect.height, "section"));
  const comp = baseComponent(ctx, block, finalType, transform);
  ctx.components.push(comp);
  if (p) for (const u of p.unresolved) ctx.needsReview.push(`[${block.provenance.sourceSelector}] ${u}`);

  // 终态判定（定案）：**有提案且提案类型不是 container** → 整块承接、不下钻。
  // container 提案是 roleRules 的"壳"语义（下钻由子件表达内容）；
  // 其余类型（items 组件 / navbar / 内容叶 / form / 单子空壳合并）结构即内容，
  // 再下钻会重复落件（如空壳合并后子树与提案各落一份）。
  const isTerminal = !!type && finalType !== "container";
  if (isTerminal) {
    if (finalType === "form-container") {
      // 表单字段展开（确定性）：IR 里字段是 form content，不是子区块
      const form = block.content.find((c) => c.kind === "form");
      if (form && form.kind === "form") {
        const childIds: string[] = [];
        let y = 16;
        const controlWidth = Math.max(80, transform.width - 32); // 左右各留 16
        for (const field of form.fields) {
          const ctlList = expandFieldToControls(field);
          if (ctlList.length === 0) {
            ctx.needsReview.push(i18n.t(`reverse:materialize.t_8`, { p0: block.provenance.sourceSelector, p1: field.type, p2: field.label ?? "" }));
            continue;
          }
          for (const ctl of ctlList) {
            const cid = `${comp.id}_f${childIds.length}`;
            ctx.z += 1;
            const control: SceneComponent = {
              id: cid,
              type: ctl.type,
              name: `${field.type}:${field.label ?? ""}`.slice(0, 32),
              transform: makeTransform(16, y, controlWidth, ctl.height),
              layerId: comp.layerId,
              zIndex: ctx.z,
              locked: false,
              visible: true,
              config: { ...ctx.defaults.defaults(ctl.type), ...ctl.config },
              parentId: comp.id,
            };
            ctx.components.push(control);
            ctx.byId.set(cid, control);
            childIds.push(cid);
            y += ctl.height + 12;
          }
        }
        if (childIds.length > 0) comp.children = childIds;
      }
      return comp.id;
    }
    return comp.id;
  }

  // 容器：下钻（children 坐标 = 源 rect 相对父 rect；parentId 回填编辑器父子链）
  const childIds: string[] = [];
  for (const child of block.children) {
    const cid = materializeBlock(ctx, child, block, 0, 0);
    if (cid) {
      childIds.push(cid);
      const childComp = ctx.byId.get(cid);
      if (childComp) childComp.parentId = comp.id;
    }
  }
  if (childIds.length > 0) comp.children = childIds;

  // 路线 C：规则多列网格容器（products-grid 类）⇒ 标 grid 流式布局，发布端/编辑区
  // 都按 CSS grid 重排（auto-fit 列数随宽自适应），根治绝对像素定位不响应式。
  // 仅容器、且几何确实是规整多列网格才命中，其余逐字保持绝对定位（142 组件零漂移）。
  const grid = finalType === "container" ? detectGridLayout(block) : null;
  if (grid) {
    comp.config.layout = "grid";
    comp.config.gridMinColWidth = grid.minColWidth;
    comp.config.gridRowHeight = grid.rowHeight;
    comp.config.gridGap = grid.gap;
  }
  return comp.id;
}

// ───────────────────────── 页 → view ─────────────────────────

export function materializePage(
  ir: SiteIR,
  page: IrPage,
  accepted: ValidatedProposal[],
  opts: MaterializeOptions,
): { view: SceneView; report: ViewReport } {
  const fallback = opts.fallbackViewportWidth ?? DEFAULTS.fallbackViewportWidth;
  // 画布宽全站统一（主视口宽优先）> 该页采集视口宽 > 兜底。高度不在此处固定，
  // contentHeight（551 行）按各视图内容实测 —— 宽统一、高自适应。
  const width = opts.unifiedViewportWidth && opts.unifiedViewportWidth > 0
    ? opts.unifiedViewportWidth
    : page.viewport.width > 0
      ? page.viewport.width
      : fallback;
  // 提案键 = "viewSlug#blockId"（roleRules.namespacedBlockId，跨页防撞）。
  // 也接受纯 blockId 的调用方（单页直调/单测）：前缀命中剥掉，未命中原样入表。
  const prefix = `${page.viewSlug}#`;
  const proposals = new Map<string, ValidatedProposal>();
  for (const p of accepted) {
    const key = p.blockId.startsWith(prefix) ? p.blockId.slice(prefix.length) : p.blockId;
    if (!proposals.has(key)) proposals.set(key, p);
  }
  const ctx: PageCtx = {
    jobId: ir.jobId,
    viewSlug: page.viewSlug,
    defaults: opts.defaults,
    proposals,
    components: [],
    byId: new Map(),
    compIdByBlock: new Map(),
    needsReview: [],
    z: 0,
    brandPrimary:
      typeof ir.theme?.brand?.primary === "string" && ir.theme.brand.primary.length > 0
        ? ir.theme.brand.primary
        : undefined,
  };

  // 顶层区块纵向堆叠（游标 = 上一区块底部）
  let cursor = 0;
  const topIds: string[] = [];
  for (const top of page.root.children) {
    const id = materializeBlock(ctx, top, null, cursor, width);
    if (id) topIds.push(id);
    const h = clampHeight(top.provenance.sourceRect.height, "section");
    cursor += h;
  }
  for (const u of page.unresolved) ctx.needsReview.push(`[ir] ${u.selector}: ${u.reason}`);

  // 刀 D · 交互二遍账：全部组件落位后，把闸门通过的 eventBindings 解析成
  // view.eventBindings（事件绑定是**视图资产**，跨视图绑定结构性不可为 ⇒ 诚实丢弃）。
  const eventBindings = materializeEventBindings(ctx, prefix);

  const contentHeight = Math.max(cursor, 1);
  const bg = ir.theme?.surface?.background;
  const bgColor = typeof bg === "string" && bg.length > 0 ? pickSafeColor(bg) : DEFAULT_CANVAS_CONFIG.background.color;
  const canvasConfig: CanvasConfig = {
    ...DEFAULT_CANVAS_CONFIG,
    width,
    height: contentHeight,
    minHeight: Math.min(DEFAULT_CANVAS_CONFIG.minHeight, contentHeight),
    background: {
      ...DEFAULT_CANVAS_CONFIG.background,
      type: "solid",
      color: bgColor,
      // 实色档就**清干净**其余档位的残留（默认渐变是靛蓝 #1a1a2e→#16213e）：
      // 留着 = 产物里挂着一条与真实底色无关的半状态，任何"不看 type 只看 gradient"
      // 的消费方都会把页面刷成靛蓝。渐变两色都取实色底 = 即便被误读也是同一个颜色。
      gradient: { direction: "to-bottom", colors: [bgColor, bgColor] },
      imageUrl: "",
      videoUrl: "",
    },
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    fontFamily: typeof ir.theme?.type?.fontSans === "string" ? ir.theme.type.fontSans : DEFAULT_CANVAS_CONFIG.fontFamily,
    maxWidth: null,
    metadata: {
      title: page.meta?.title ?? page.viewSlug,
      description: page.meta?.description ?? "",
      keywords: [],
      favicon: page.meta?.favicon ?? "",
    },
    fitMode: "width-fill",
  };

  const layer: LayerNode = {
    id: `layer_${page.viewSlug}`,
    name: i18n.t("reverse:materialize.name_9"),
    type: "layer",
    visible: true,
    locked: false,
    opacity: 1,
    parentId: null,
    children: topIds,
    order: 0,
    expanded: true,
    isDefault: true,
    metadata: { reverseJobId: ir.jobId },
  };

  const view: SceneView = {
    id: `view_${page.viewSlug}`,
    name: page.meta?.title?.trim() || page.viewSlug,
    path: pathnameOf(page.url),
    components: ctx.components,
    layers: [layer],
    canvasConfig,
    // 刀 D：交互是视图资产（SceneView.eventBindings 既有契约）；零绑定 ⇒ 不落空数组，
    // 老作业的 scene.draft.json 重放形状逐字节不变。
    ...(eventBindings.length > 0 ? { eventBindings } : {}),
  };
  return {
    view,
    report: {
      viewSlug: page.viewSlug,
      componentCount: ctx.components.length,
      eventBindingCount: eventBindings.length,
      needsReview: ctx.needsReview,
    },
  };
}

/** 颜色消毒：主题令牌值已由 S2 sanitizeThemeValue 管过，这里只挡明显非色值进 canvasConfig */
function pickSafeColor(raw: string): string {
  const v = raw.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(v)) return v;
  if (/^rgba?\(\s*[\d.,/\s%]+\)$/.test(v)) return v.replace(/["'<>{};\\]/g, "");
  return DEFAULT_CANVAS_CONFIG.background.color;
}

// ───────────────────────── 站 → SceneDSL ─────────────────────────

/**
 * 未采集页占位视图（P0-2 死链治理）。
 * siteMap 中 status=skipped 的页不进 ir.pages → 不产生视图 → 指向它的 page 链接
 * 发布端回退 sourceUrl（站内路径）= 死链。生成极简占位视图给链接一个真实落点
 * （导航 100% 有效），empty-state 组件诚实标注「源站此页未能采集」。
 * 颜色/字体承接站点主题（与 materializePage 同口径 pickSafeColor），不另起风格。
 */
function placeholderViewFor(page: SiteMapPage, ir: SiteIR, width: number): { view: SceneView; report: ViewReport } {
  const slug = page.viewSlug;
  const title = page.title?.trim() || slug;
  const bg = ir.theme?.surface?.background;
  const bgColor = typeof bg === "string" && bg.length > 0 ? pickSafeColor(bg) : DEFAULT_CANVAS_CONFIG.background.color;
  const height = 640;
  const compId = `rev_${slug}_placeholder`;
  const component: SceneComponent = {
    id: compId,
    type: "empty-state",
    name: i18n.t("reverse:materialize.name_10"),
    transform: {
      x: Math.max(Math.round((width - 420) / 2), 24),
      y: Math.round(height * 0.3),
      width: 420,
      height: 240,
      rotation: 0,
      scale: { x: 1, y: 1 },
    },
    layerId: `layer_${slug}`,
    zIndex: 1,
    locked: false,
    visible: true,
    config: {
      visibilityMode: "always",
      preset: "custom",
      icon: "material:cloud_off",
      title,
      description: i18n.t(`reverse:materialize.t_11`),
      showButton: false,
    },
  };
  const layer: LayerNode = {
    id: `layer_${slug}`,
    name: i18n.t("reverse:materialize.name_12"),
    type: "layer",
    visible: true,
    locked: false,
    opacity: 1,
    parentId: null,
    children: [compId],
    order: 0,
    expanded: true,
    isDefault: true,
    metadata: { reverseJobId: ir.jobId },
  };
  const canvasConfig: CanvasConfig = {
    ...DEFAULT_CANVAS_CONFIG,
    width,
    height,
    minHeight: Math.min(DEFAULT_CANVAS_CONFIG.minHeight, height),
    background: {
      ...DEFAULT_CANVAS_CONFIG.background,
      type: "solid",
      color: bgColor,
      gradient: { direction: "to-bottom", colors: [bgColor, bgColor] },
      imageUrl: "",
      videoUrl: "",
    },
    padding: { top: 0, right: 0, bottom: 0, left: 0 },
    fontFamily: typeof ir.theme?.type?.fontSans === "string" ? ir.theme.type.fontSans : DEFAULT_CANVAS_CONFIG.fontFamily,
    maxWidth: null,
    // placeholder 标记：预览/发布链路据此把「链接可达但内容为空」的断头路如实报出来
    metadata: { title, description: "", keywords: [], favicon: "", placeholder: true },
    fitMode: "width-fill",
  };
  return {
    view: {
      id: `view_${slug}`,
      name: title,
      path: pathnameOf(page.url),
      components: [component],
      layers: [layer],
      canvasConfig,
    },
    report: {
      viewSlug: slug,
      componentCount: 1,
      eventBindingCount: 0,
      needsReview: [i18n.t(`reverse:materialize.t_13`, { p0: page.url })],
    },
  };
}

/**
 * 后置 pass：列表卡直达购买页。
 *
 * 当列表卡（container / card）的链接指向一个**已被采集**的兄弟详情视图，且该详情视图
 * 含有占主导的「应用商店」类外部 CTA（Microsoft Store / App Store / Google Play /
 * Steam 等），把该外链自动承接为列表卡自身外链（link/linkType=url/sourceUrl）。
 *
 * 动机：忠实反推下列表卡默认链到详情页（源站 ProjectCard 即 `<a href="/projects/{slug}">`），
 * 但用户站点的购买漏斗最终落在详情页的商店 CTA 上；自动承接让卡片也能直达购买，
 * 不必先跳详情页再找 CTA。
 *
 * 保守门控（无回归）：
 * - 仅当目标详情视图**确实被采集**（在 views 里有真实组件、能拿到其 CTA）才承接；
 *   详情页未采（skipped）时不承接，列表卡保持指向详情视图（发布端回退 sourceUrl）。
 * - 仅承接 store-host 外链；其他外链（官网/GitHub 等）不自动上提，避免误猜。
 * - 只处理顶层卡壳 container / card；feature-cards / article-list-card 的 items[] 承接
 *   属同一契约但嵌套不同，留作后续（本 pass 不触碰，避免误改归并组）。
 */
const STORE_HOST_RE =
  /(?:^|\.)apps\.microsoft\.com$|(?:^|\.)apps\.apple\.com$|(?:^|\.)play\.google\.com$|(?:^|\.)store\.steampowered\.com$|(?:^|\.)www\.microsoft\.com$|(?:^|\.)mac\.appstore\.com$/i;

function isStoreHost(link: string): boolean {
  try {
    return STORE_HOST_RE.test(new URL(link).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function promoteDetailCtaToCard(views: SceneView[]): void {
  // 1) 收集每个视图里的外部 CTA（link-button，linkType=url，http(s)）
  const ctaByView = new Map<string, { link: string; sourceUrl: string }[]>();
  for (const v of views) {
    const list: { link: string; sourceUrl: string }[] = [];
    for (const c of v.components) {
      if (c.type !== "link-button") continue;
      const cfg = c.config ?? {};
      const link = cfg.link;
      if (cfg.linkType !== "url" || typeof link !== "string" || !/^https?:\/\//i.test(link)) continue;
      list.push({ link, sourceUrl: typeof cfg.sourceUrl === "string" ? cfg.sourceUrl : link });
    }
    ctaByView.set(v.id, list);
  }

  // 2) 承接到列表卡：仅当目标视图有 store-host 外链时
  const CARD_SHELL = new Set(["container", "card"]);
  for (const v of views) {
    for (const c of v.components) {
      if (!CARD_SHELL.has(c.type)) continue;
      const cfg = c.config ?? {};
      const link = cfg.link;
      if (typeof link !== "string" || !link.startsWith("view_")) continue;
      const ctas = ctaByView.get(link);
      if (!ctas || ctas.length === 0) continue;
      const store = ctas.find((t) => isStoreHost(t.link));
      if (!store) continue; // 保守：目标详情视图无 store-host 外链，不承接
      c.config = { ...cfg, link: store.link, linkType: "url", sourceUrl: store.sourceUrl };
    }
  }
}

export function assembleSceneDraft(ir: SiteIR, validation: BlocksMapValidation, opts: MaterializeOptions): MaterializeResult {
  const now = opts.now?.() ?? Math.floor(Date.now() / 1000);
  const views: SceneView[] = [];
  const reportViews: ViewReport[] = [];
  for (const page of ir.pages) {
    const { view, report } = materializePage(ir, page, validation.accepted, opts);
    views.push(view);
    reportViews.push(report);
  }
  // P0-2 死链治理：siteMap skipped 页（未被采集）补占位视图，让指向它们的
  // page 链接有真实落点；发布产物不再出现站内死链，占位页诚实标注未采集。
  const materializedSlugs = new Set(views.map((v) => v.id));
  // 占位视图宽同样全站统一：不再跟随 views[0]（可能是次视口退化页）漂移。
  const phWidth = opts.unifiedViewportWidth && opts.unifiedViewportWidth > 0
    ? opts.unifiedViewportWidth
    : views[0]?.canvasConfig?.width ?? opts.fallbackViewportWidth ?? DEFAULTS.fallbackViewportWidth;
  for (const sm of ir.siteMap.pages) {
    if (sm.status !== "skipped") continue;
    if (materializedSlugs.has(`view_${sm.viewSlug}`)) continue;
    if (!/^https?:\/\//i.test(sm.url)) continue;
    const ph = placeholderViewFor(sm, ir, phWidth);
    views.push(ph.view);
    reportViews.push(ph.report);
  }
  // 后置 pass：列表卡承接已采详情页的商店 CTA（见 promoteDetailCtaToCard 注释）
  promoteDetailCtaToCard(views);
  const entrySlug = ir.siteMap.pages[ir.siteMap.entryIndex]?.viewSlug ?? views[0]?.id.replace(/^view_/, "");
  const entry = views.find((v) => v.id === `view_${entrySlug}`) ?? views[0];

  const theme = ir.theme
    ? {
        scheme: ir.theme.scheme,
        brand: ir.theme.brand,
        surface: ir.theme.surface,
        text: ir.theme.text,
        shape: ir.theme.shape,
        type: ir.theme.type,
      }
    : undefined;

  const scene: SceneDSL = {
    id: `scene_rev_${sanitizeIdent(ir.jobId)}`,
    name: entry?.name?.trim() || i18n.t(`reverse:materialize.t_14`, { p0: ir.jobId }),
    status: "draft",
    tags: ["reverse-import"],
    views,
    activeViewId: entry?.id,
    apiConfig: createDefaultApiConfig(),
    metadata: {
      reverse: {
        jobId: ir.jobId,
        source: ir.source,
        siteMap: ir.siteMap,
        materializedBy: "webcraft-reverse-mapper-v1",
      },
    },
    createdAt: now,
    updatedAt: now,
  };
  if (theme) scene.theme = theme;

  const needsReviewTotal = reportViews.reduce((n, v) => n + v.needsReview.length, 0);
  return {
    scene,
    report: {
      jobId: ir.jobId,
      views: reportViews,
      totalComponents: reportViews.reduce((n, v) => n + v.componentCount, 0),
      needsReviewTotal,
      caveats: [
        i18n.t("reverse:materialize.s_15"),
        i18n.t("reverse:materialize.s_16"),
      ],
    },
  };
}

/**
 * 物化器**闸门后硬编码写入**的 config 键契约（P1-E · 2026-11-19）。
 *
 * 物化器除了透传提案 config（已被 validateProposal 按注册表裁决），还会在
 * 闸门**之后**按识别规则硬编码写一部分键：navbar 品牌激活色、container 流式栅格、
 * empty-state 占位文案、卡片商店 CTA 承接。这些写入绕过了提案闸门 ——
 * 唯一的安全网是"键必须真实存在于该组件注册表 schema"，否则属性面板看不见它、
 * 发布端不消费它（假键进画布）。materialize-key-parity.test.ts 用真实注册表
 * 对本表逐键断言成员资格；本表新增键时必须同步组件 schema，反之亦然。
 */
export const MATERIALIZED_CONFIG_KEYS: Readonly<Record<string, readonly string[]>> = {
  "navbar-horizontal": ["menuActiveColor"],
  container: ["layout", "gridMinColWidth", "gridRowHeight", "gridGap"],
  "empty-state": ["visibilityMode", "preset", "icon", "title", "description", "showButton"],
  // CTA 承接（promoteDetailCtaToCard）写 container/card 的整卡外链；link-button 是采集源
  card: ["link", "linkType", "sourceUrl"],
  "link-button": ["link", "linkType", "sourceUrl"],
};

