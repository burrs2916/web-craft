/**
 * 主题补齐 —— 把"AI 给的半成品令牌"补成 `isSceneTheme` 认、`sceneThemeVarEntries` 读得全的那一份。
 *
 * 为什么要有这一层（刀 72 实测抖出来的缝，不是防御性冗余）：
 * - `shared/themeVars.ts:isSceneTheme` 是**严格全量校验**：brand 七键、surface 五键、text 四键、
 *   shape 四个数值 + space 数组、type.fontSize 九档，缺一即 false；
 * - 三个消费方（画布 `sceneThemeVarStyle` / 产物 `buildSceneThemeCSS` / 回读 `sceneApi.parseJsonOr`）
 *   都是"不通过就当没有"：画布不注入、产物不注入、**重开场景主题直接蒸发**（库里躺着一份读不出来的 JSON）；
 * - 而 `canvas_ops` 的 `theme_set` 闸门历史上只认"分组名合法"，不认"令牌齐不齐" —— AI 从目标站 CSS 里
 *   只能抄到 brand/surface 的几枚真值，发一个 `{scheme,brand,surface}` 就拿到 `ok:true theme-opened`，
 *   于是三方各说各话：回包说开了、画布没变、产物没变、下次打开连主题都没了。
 * - 人手那条路不存在这个问题：面板"从品牌色生成"用的是 `createStarterTheme`（全量有效）。
 *   ⇒ 本文件不新造基线，只把**同一个内核**借给 AI 这条路，缺的令牌由它推导补齐。
 *
 * 红线：
 * - **只补 AI 没给的键**，给了的一律以 AI 为准（真值优先，缺的才是基线）；
 * - 补齐必须**如实记名**（filled 列表进回包 warning），不许让基线值冒充目标站的值；
 * - 只做纯函数：不碰 store、不碰 Tauri、不写库。
 */
import i18n from "../core/i18n";
import { createStarterTheme } from "../reverse/theme/deriveTheme";
import { isSceneTheme } from "./themeVars";

/** 目标站没给 brand.primary（或给了不可解析的值）时的基线品牌色 —— 与编辑器面板起手值一致 */
const FALLBACK_PRIMARY = "#2f6bf6";

export interface ThemeCompletion {
  /** 补齐后的令牌包（AI 给的原值原样保留，缺的来自 createStarterTheme 基线） */
  theme: Record<string, unknown>;
  /** 被补的键路径（`brand.primaryHover` / `type.fontSize.2xl` …），顺序 = 基线遍历序 */
  filled: string[];
  /** 补齐结果是否通过严格校验（正常必为 true，留作调用方兜底判据） */
  valid: boolean;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** 递归把 base 里存在、target 里缺失的叶子补上（数组视为叶子：space 要么给要么整包用基线） */
function deepFill(base: Record<string, unknown>, target: Record<string, unknown>, prefix: string, filled: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const [key, bv] of Object.entries(base)) {
    const path = prefix ? `${prefix}.${key}` : key;
    const tv = out[key];
    if (tv === undefined || tv === null) {
      out[key] = bv;
      filled.push(path);
      continue;
    }
    if (isPlainObject(bv) && isPlainObject(tv)) {
      out[key] = deepFill(bv, tv, path, filled);
    }
  }
  return out;
}

/**
 * 用品牌色推导的基线补齐一份令牌包。
 * base 一律取 `createStarterTheme(primary)`（与编辑器面板"从品牌色生成"同内核）：
 * 目标站给了 brand.primary 就用它推导 hover/active/onPrimary/accent/link，没给就用缺省品牌色。
 */
export function completeTheme(input: Record<string, unknown>): ThemeCompletion {
  const brand = isPlainObject(input.brand) ? input.brand : {};
  const primary = typeof brand.primary === "string" && brand.primary.trim() ? brand.primary.trim() : FALLBACK_PRIMARY;
  const base = (createStarterTheme(primary) ?? createStarterTheme(FALLBACK_PRIMARY)) as unknown as Record<string, unknown>;
  const scheme = input.scheme === "dark" ? "dark" : "light";
  const filled: string[] = [];
  const theme = deepFill(base, { ...input, scheme }, "", filled);
  return { theme, filled, valid: isSceneTheme(theme) };
}

/** 现有令牌包还缺哪些键（patch 模式用：局部更新救不了残破底座，只如实提醒） */
export function missingThemeTokens(input: unknown): string[] {
  if (!isPlainObject(input)) return [i18n.t("shared:themeComplete.s_1")];
  const probe = completeTheme(input);
  // completeTheme 的 filled 正是"相对基线缺的键"，这里直接复用，杜绝第二套判据
  return probe.filled;
}
