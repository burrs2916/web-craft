/**
 * 「历史数组键 → 两个数字键」的共享回落口径（2026-10-29 图表族 P2 去 JSON 化）。
 *
 * 背景：旭日图 / 极坐标折线 / 仪表盘 / 饼图这类图形的位置与尺寸在 ECharts 里天生是数组
 * （radius: ["10%","85%"]、center: ["50%","50%"]）。面板按柱状图规格把它换成两个数字框
 * （radiusInner/radiusOuter、centerX/centerY、polarRadiusInner/polarRadiusOuter）之后，
 * 老实例仍带着历史数组键 —— 于是每条读法都必须遵守同一条优先级：
 *
 *   ① 历史数组键非空 → 原样用它（老实例逐像素零变化，这是「缺省 = 原行为」红线）；
 *   ② 否则两个新数字键任一被写过 → 按「已写用其值、未写用缺省」拼出百分比数组；
 *   ③ 两者都没写过 → 各图表自己原来的写死值（null = 干脆不写这个键，交给 ECharts 默认）。
 *
 * 为什么要抽这一份而不是各渲染器手写：这个优先级一旦在两端写得不一样，就会出现
 * 「画布按老数组、发布按新数字」（或反过来）—— 图表族规格明令禁止的两端异形。
 * 发布端 `codegen/components/echarts.ts` 各分支内联的同名判据是它的孪生实现，
 * 由 echart-legacy-pair.test.ts 逐图比对两端产出。
 */

/**
 * 与发布端运行时 toNum 同判据（parseFloat 语义）：空值 / 非数值 → 缺省。
 * 刻意用 parseFloat 而不是 Number：面板 number 输入框偶尔会带单位（"12px"），
 * 两端必须给出同一个数，否则又是一个「画布一个值、发布另一个值」的漂移点。
 */
export function pairNum(v: unknown, def: number): number {
  if (v == null || v === "") return def;
  const n = parseFloat(String(v));
  return Number.isNaN(n) ? def : n;
}

/** 「写过」的判据与发布端一字不差：非 null/undefined 且非空串 */
function isSet(v: unknown): boolean {
  return v != null && v !== "";
}

/** 历史数组键是否算「非空」：必须是真数组且至少一项（与发布端 toArr(x).length 同判据） */
function legacyArr(v: unknown): [string | number, string | number] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  return [v[0] as string | number, v[1] as string | number];
}

export interface LegacyPairResolution {
  /** 历史数组键的值（radius / center / polarRadius） */
  legacy: unknown;
  /** 新数字键：内圈 / 横向 */
  inner: unknown;
  /** 新数字键：外圈 / 纵向 */
  outer: unknown;
  /** ② 档里未写那一侧的缺省值 —— 必须与该图发布端分支里的 toNum 缺省一致 */
  defs: [number, number];
  /** ③ 档该图原来的写死值；null = 两键皆空时不写这个键 */
  fallback: [string, string] | null;
}

/**
 * 按上述三档优先级解析出一对半径/圆心值；返回 null 表示「这个键不该出现在 option 里」。
 *
 * ⚠ ① 档**原样透传**历史数组元素，不做字符串化：老配置可能是 ["50%","60%"]，也可能是
 * [0, 120]（纯数字 = 像素）。把数字转成 "0"/"120" 会让 ECharts 换一种解释法 = 改了老实例的画面。
 */
export function resolveLegacyPair(r: LegacyPairResolution): [string | number, string | number] | null {
  const legacy = legacyArr(r.legacy);
  if (legacy) return legacy;
  const innerSet = isSet(r.inner);
  const outerSet = isSet(r.outer);
  if (innerSet || outerSet) {
    return [`${pairNum(r.inner, r.defs[0])}%`, `${pairNum(r.outer, r.defs[1])}%`];
  }
  return r.fallback;
}
