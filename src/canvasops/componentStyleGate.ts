/**
 * 件级样式与件级数据绑定的写侧闸门（刀 93 · ㉑ 的第一段）。
 *
 * 全部是**纯函数**：入参 = AI 发来的原始 args + 组件上已有的值，出参 = 要写进 store 的最终值 +
 * 逐键理由。执行器只做裁决与回包，store 只负责落库与撤销账 —— 与 gateConfig/gateTransform 同一分工。
 *
 * 为什么闸门比"能写"更重要（三条来自仓库自己的教训）：
 *  1. 刀 61 的 `DEAD_LAYER_KEYS`：放开一个"回包 applied、屏幕不会变"的字段 = 教 AI 撒谎。
 *     ⇒ 这里放开的每一枚键都必须有真实渲染消费点。件级样式 = 画布
 *        `editor/utils/componentCanvasStyle.ts` + 产物端 `codegen/layout.ts componentWrapperStyle`；
 *        件级绑定 = 产物端 `codegen/scaffold/{components,data}.ts` 的运行时取数脚本
 *        （**画布端不预取实时数据**，回包里点名这件事，免得 AI 把"画布没变"当成失败反复重试）。
 *  2. 拍板项 ⑰（`api_set` 的 defaultHeaders 只进不退 ⇒ 删不掉、面板删行复活）：
 *     ⇒ 本动作**从第一天就支持删除**：`style` 的值给 `null` = 删掉那一条声明，回包逐条点名。
 *  3. 产物端会把 style 值直接拼进 `style="..."`、把 binding 落进运行时脚本 ⇒ 越界的字符就是
 *     交付物里的注入面。⇒ 值/键/targetProperty/sourceId 全部做字符级拒收，而不是"存下来再说"。
 */

import { formatCSSValue } from "../shared/cssValue";

/** 件级样式能挂的三种落点（desktop = 基线；tablet/mobile = 响应式覆盖） */
export const STYLE_BREAKPOINTS = ["desktop", "tablet", "mobile"] as const;
export type StyleBreakpoint = (typeof STYLE_BREAKPOINTS)[number];

/**
 * 布局系统自己拥有的键：这些键在画布与产物两端都由 `transform` / `visible` / `zIndex`
 * 三个字段驱动（画布用 translate，产物用 left/top —— 两套坐标语义，件级样式一插进去就分叉）。
 * 所以拒收并指路，不让 AI 写出"画布一个样、产物另一个样"的半成品。
 */
export const LAYOUT_OWNED_STYLE_KEYS: Record<string, string> = {
  position: "位置由 transform.x/y 驱动（画布 translate、产物 left/top 两套语义）：用 component_update {transform:{x,y}}",
  left: "同上：用 component_update {transform:{x,y}}",
  top: "同上：用 component_update {transform:{x,y}}",
  right: "同上：用 component_update {transform:{x,y}}",
  bottom: "同上：用 component_update {transform:{x,y}}",
  width: "宽度是几何事实（图层面板/对齐/批量几何都读它）：用 component_update {transform:{width}}",
  height: "高度是几何事实：用 component_update {transform:{height}}",
  transform: "几何走 component_update {transform:{...}}；件级 transform 会盖掉画布的 translate，件会瞬移到原点",
  zIndex: "层序是独立字段：用 component_update {zIndex}",
  display: "显隐是独立字段：用 component_update {visible:false}（产物端会输出 display:none）",
  visibility: "显隐走 component_update {visible:false}；件级 visibility 不进装配账，会骗过 overview 的计数",
};

/**
 * 编辑器 chrome 拥有的键：画布上它们排在件级样式之后（选择框/指针/可选中/拖拽期穿透必须始终有效），
 * 而产物端没有这些语义。放开 = 制造"编辑态看不见、产物里却有"的差异，因此一并拒收。
 */
export const CHROME_OWNED_STYLE_KEYS: Record<string, string> = {
  outline: "画布的选择框属于编辑器，不允许被件级样式抹掉",
  outlineOffset: "同上（编辑器 chrome）",
  cursor: "指针形态由编辑器按可交互性计算（resolveInteractivity），产物端也跟着交互语义走；件级 cursor 两端都落不了地",
  userSelect: "编辑态禁止选中文本（拖拽/框选依赖它），不接受件级样式覆盖",
  pointerEvents: "指针穿透由画布与发布端各自按交互规则决定（layout.ts 恒 auto），件级写它会破坏点击",
};

/** camelCase 化的 CSS 属性键（库里只存 camelCase：React 只认它，产物端 camelToKebab 由它反推） */
export function normalizeStyleKey(rawKey: string): string {
  const key = rawKey.trim();
  if (!key.includes("-")) return key;
  return key.replace(/-([a-z0-9])/gi, (_m, c: string) => c.toUpperCase());
}

/** 键名形状：字母开头的 camelCase（含数字），不接受 `--var` / `&:hover` / 空格 */
const STYLE_KEY_SHAPE = /^[a-z][a-z0-9]*$/i;

/**
 * 值安全：产物端把值原样拼进 `style="..."`，所以能把声明/标签拆开的字符一律拒收。
 * 括号与逗号要放行（rgba()/linear-gradient() 是真需求）。
 */
const UNSAFE_VALUE_CHARS = /[<>"'\\{};]/;
const UNSAFE_VALUE_PATTERNS = [/javascript\s*:/i, /expression\s*\(/i, /@import/i, /vbscript\s*:/i];

export interface StyleGateResult {
  /** 要新增/覆盖的声明（值已归一成 CSS 字符串） */
  accepted: Record<string, string>;
  /** 要删除的声明键（值给 null 的那些） */
  removals: string[];
  /** 被拒收的键与逐条理由 */
  droppedKeys: Array<{ key: string; reason: string }>;
  /** 结构性错误（整个 style 参数不成立，执行器据此拒写） */
  errors: string[];
}

/**
 * 裁决一次件级样式写入。
 * `raw` 期望形状：`{ backgroundColor: "#fff", opacity: 0.8, "font-size": "14px", margin: null }`
 * —— kebab 键会被归一成 camelCase 并在 `normalizedKeys` 之外静默接受（AI 写 CSS 的直觉形状）。
 */
export function gateStyleWrite(raw: unknown): StyleGateResult {
  const accepted: Record<string, string> = {};
  const removals: string[] = [];
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const errors: string[] = [];

  if (raw === undefined || raw === null) {
    errors.push("component_style_set 需要 {style:{...}}；要清空整段样式请对每一枚键发 null（删除是显式动作，不用空包表示）");
    return { accepted, removals, droppedKeys, errors };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    errors.push("style 必须是对象（CSS 属性名 → 值）");
    return { accepted, removals, droppedKeys, errors };
  }

  for (const [rawKey, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizeStyleKey(rawKey);
    if (!STYLE_KEY_SHAPE.test(key)) {
      droppedKeys.push({ key: rawKey, reason: "键名只认 CSS 属性名（camelCase 或 kebab-case 皆可，会归一成 camelCase）；CSS 变量与 :hover 这类选择器本动作不开" });
      continue;
    }
    if (LAYOUT_OWNED_STYLE_KEYS[key]) {
      droppedKeys.push({ key: rawKey, reason: LAYOUT_OWNED_STYLE_KEYS[key] });
      continue;
    }
    if (CHROME_OWNED_STYLE_KEYS[key]) {
      droppedKeys.push({ key: rawKey, reason: CHROME_OWNED_STYLE_KEYS[key] });
      continue;
    }
    if (value === null) {
      removals.push(key);
      continue;
    }
    if (typeof value === "boolean" || typeof value === "object") {
      droppedKeys.push({ key: rawKey, reason: "值只认字符串或数字（boolean/对象/数组在 CSS 里没有对应语义）" });
      continue;
    }
    if (typeof value === "number" && !Number.isFinite(value)) {
      droppedKeys.push({ key: rawKey, reason: "数值不是有限数" });
      continue;
    }
    if (typeof value === "string" && value.trim() === "") {
      // 产物端 styleRecordToCSS 会跳过空串（画布也会），存下来 = 写了一条"看起来生效其实不存在"的声明
      droppedKeys.push({ key: rawKey, reason: "空串会被两端一起丢掉（等于没写）。要删除这条声明请把值发成 null" });
      continue;
    }
    const text = formatCSSValue(key, value);
    if (UNSAFE_VALUE_CHARS.test(text) || UNSAFE_VALUE_PATTERNS.some((re) => re.test(text))) {
      droppedKeys.push({ key: rawKey, reason: "值里有会拆掉 style 声明或构成脚本的字符（< > \" ' \\ { } ; / javascript: / expression( / @import），已拒收；渐变与颜色用括号逗号即可" });
      continue;
    }
    accepted[key] = text;
  }
  return { accepted, removals, droppedKeys, errors };
}

/**
 * 把闸门结果落到已有的 style 记录上（纯函数，不碰 store）。
 * 返回 `next = null` 表示"整段样式已经没有内容了"⇒ 执行器请调用方把字段清掉，别留空对象。
 */
export function applyStyleMerge(
  existing: Record<string, unknown> | undefined,
  gate: StyleGateResult,
): { next: Record<string, unknown> | null; added: number; removed: number } {
  const base: Record<string, unknown> = { ...(existing ?? {}) };
  for (const key of gate.removals) delete base[key];
  for (const [key, value] of Object.entries(gate.accepted)) base[key] = value;
  const removed = gate.removals.filter((k) => k in (existing ?? {})).length;
  const added = Object.keys(gate.accepted).filter(
    (k) => !Object.keys(existing ?? {}).includes(k) || existing?.[k] !== gate.accepted[k],
  ).length;
  return { next: Object.keys(base).length > 0 ? base : null, added, removed };
}

// ─────────────────────── 件级数据绑定 ───────────────────────

/** 与 `types/editor.ts` 的 DataBindingType 同源（复制一份就是第二事实源，所以只做字面量清单校验） */
export const BINDING_TYPES = ["value", "style", "visibility", "action"] as const;
export type BindingType = (typeof BINDING_TYPES)[number];

export interface BindingWrite {
  id: string;
  sourceId: string;
  field: string;
  targetProperty: string;
  type: BindingType;
  transform?: string;
}

export interface BindingGateResult {
  binding?: BindingWrite;
  errors: string[];
  /** 被我们**补齐并点名**的字段（与刀 72 theme_set「半包就补齐并点名」同一条口径） */
  normalized: string[];
}

/**
 * 裁决一条件级绑定。这里**不**校验 sourceId 是否真实存在 —— 那需要场景数据源清单，
 * 由执行器拿 ctx.dataSources() 复核（闸门保持纯函数，复核失败执行器拒写并点名可选项）。
 */
export function gateBindingWrite(raw: unknown): BindingGateResult {
  const errors: string[] = [];
  const normalized: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { errors: ["绑定必须是对象 {sourceId, field, targetProperty, type?}"], normalized };
  }
  const r = raw as Record<string, unknown>;
  const sourceId = typeof r.sourceId === "string" ? r.sourceId.trim() : "";
  const field = typeof r.field === "string" ? r.field.trim() : "";
  const targetProperty = typeof r.targetProperty === "string" ? r.targetProperty.trim() : "";
  const typeRaw = typeof r.type === "string" ? r.type.trim() : "value";

  if (!sourceId) errors.push("sourceId 不能为空：绑定必须指向一个真实数据源（先 datasource_list 取 id，绝不用假 id 占位）");
  if (!targetProperty) errors.push("targetProperty 不能为空：它决定取到的值落到哪（value 类走 textContent/value/src/config.*/属性，style 类走 style.xxx，visibility 类控制显隐）");
  if (!(BINDING_TYPES as readonly string[]).includes(typeRaw)) {
    errors.push(`type 只认 ${BINDING_TYPES.join("/")}，收到 "${typeRaw}"`);
  }
  const UNSAFE = /[<>"'\\;]/;
  if (UNSAFE.test(sourceId) || UNSAFE.test(targetProperty) || UNSAFE.test(field)) {
    errors.push("sourceId/field/targetProperty 里不允许出现 < > \" ' \\ ; —— 这些值会进交付物的运行时脚本");
  }
  // 交付物里 value 类的兜底分支是 `el.setAttribute(targetProperty, value)`：
  // 一个 on* 键就是"数据驱动的脚本注入"，AI 门不开这条路。
  if (/^on[a-z]/i.test(targetProperty)) {
    errors.push(`targetProperty "${targetProperty}" 是指名事件处理器，交付物里会被当成 attribute 写进 DOM ⇒ 拒收（交互请用 event_bind）`);
  }
  if (targetProperty === "innerHTML") {
    errors.push("innerHTML 绑定会把接口值当 HTML 注入交付物 ⇒ AI 门不开这条路（需要富文本请落组件自身的 config 键）");
  }
  // 产物端 style 类分支是 `el.style[targetProperty.replace('style.','')]`：少了前缀就是"写一个空属性名"。
  let property = targetProperty;
  if (typeRaw === "style" && property && !property.startsWith("style.")) {
    property = `style.${property}`;
    normalized.push(`type=style 的 targetProperty 需要 style. 前缀（产物端按它剥前缀取属性名），已自动补成 "${property}"`);
  }
  if (typeRaw === "visibility" && property !== "visible") {
    normalized.push(`visibility 类不看 targetProperty（产物端固定按值真假切 display），已按 "visible" 记账`);
    property = "visible";
  }

  if (errors.length > 0) return { errors, normalized };
  const binding: BindingWrite = {
    id: typeof r.id === "string" && r.id.trim() ? r.id.trim() : "",
    sourceId,
    field,
    targetProperty: property,
    type: typeRaw as BindingType,
  };
  // transform 在产物端走 `new Function('value', 'return (' + transform + ')')` ⇒ 它是交付物里的一段
  // 可执行 JS。AI 门不收：需要变形就在数据源侧把值处理好，或让人手在面板里写并自己负责。
  if (r.transform !== undefined && r.transform !== null && r.transform !== "") {
    return {
      errors: ['transform 会被产物端当 JS 源码 new Function 执行 ⇒ AI 门不收这个字段（要变形请在数据源侧完成，或请用户在绑定面板里手写）'],
      normalized,
    };
  }
  return { binding, errors: [], normalized };
}

/**
 * 落进已有绑定数组：有 id 且命中 ⇒ 整条替换；无 id ⇒ 按 (type+targetProperty) 命中则替换；
 * 都不命中 ⇒ 追加，id 由这里生成（`${组件id}-bind-N`，与产物端自动生成的 `-datasource` 同族命名）。
 */
export function upsertBinding(
  componentId: string,
  existing: Record<string, unknown>[] | undefined,
  binding: BindingWrite,
): { next: Record<string, unknown>[]; mode: "replaced" | "appended"; id: string } {
  const list = (existing ?? []).map((b) => ({ ...b }));
  const byId = binding.id ? list.findIndex((b) => b.id === binding.id) : -1;
  // 同形状判据 = **type + targetProperty**（不看 field/sourceId）：一个属性只能有一个来源。
  // 产物端运行时是"按数组顺序逐条应用"的，同 targetProperty 留两条 = 后者静默盖掉前者，
  // 那正是最难查的一种假象；AI 想换来源/换字段，语义就是替换，不是并存。
  const byShape = list.findIndex(
    (b) => b.type === binding.type && b.targetProperty === binding.targetProperty,
  );
  const idx = byId >= 0 ? byId : byShape;
  if (idx >= 0) {
    const keepId = String(list[idx].id || binding.id || "");
    list[idx] = { ...binding, id: keepId };
    return { next: list, mode: "replaced", id: keepId };
  }
  const id = binding.id || freeBindingId(componentId, list);
  list.push({ ...binding, id });
  return { next: list, mode: "appended", id };
}

function freeBindingId(componentId: string, list: Record<string, unknown>[]): string {
  const taken = new Set(list.map((b) => String(b.id ?? "")));
  let n = 1;
  while (taken.has(`${componentId}-bind-${n}`)) n += 1;
  return `${componentId}-bind-${n}`;
}

export interface UnbindMatch {
  bindingId?: string;
  targetProperty?: string;
  type?: string;
}

/** 解绑：按 id 精确删；或按 targetProperty(+type) 批量删。返回删掉的条数与剩余数组（纯函数） */
export function removeMatchingBindings(
  existing: Record<string, unknown>[] | undefined,
  match: UnbindMatch,
): { next: Record<string, unknown>[]; removedIds: string[] } {
  const list = (existing ?? []).map((b) => ({ ...b }));
  const removedIds: string[] = [];
  const next = list.filter((b) => {
    const hit = match.bindingId
      ? String(b.id ?? "") === match.bindingId
      : String(b.targetProperty ?? "") === (match.targetProperty ?? "")
        && (!match.type || String(b.type ?? "") === match.type);
    if (hit) removedIds.push(String(b.id ?? "(无 id)"));
    return !hit;
  });
  return { next, removedIds };
}
