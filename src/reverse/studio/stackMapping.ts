/**
 * 【内部能力 · 不暴露 UI】2026-11-14 轻量窗口改造后，「目标栈」输入与 chips 从界面移除；
 * 「AI 报告的栈名 → 平台四栈」这张纯映射表仍可复用于外部 Agent 判栈 / 出码栈裁决，
 * 保留供别处 import。没有 UI 消费者 ≠ 死代码。
 *
 * 刀 91 · ㉗ 同栈映射表（第 153 轮 · 李先生点头「下一步继续」后开工）。
 *
 * 一句话：AI 扫栈报告（刀 88 写进任务书的"扫完必报目标栈"）→ 「生成代码到工作目录」
 * 的 framework 参数。此前孪生出口 V1 固定 static-html（刀 89），映射表落地后
 * 命中平台栈的报告才真正把出码切到同栈 —— 反推的终点是"客户搬完不再需要原项目"，
 * 出码栈越贴近原栈，落地后可维护性越高。
 *
 * 映射表 = r144 提案终稿（接手卡 ㉗ 逐字抄录，禁自扩）：
 *   vue → vue ｜ react / vite-react → react ｜ angular → angular ｜ 其余 → static-html
 * 产物端只有四栈（`codegen/types.ts` 的 `CodegenFramework`）。表外报告（svelte/next/astro…）
 * **不改道** —— 刀 88 任务书口径：视觉与结构 1:1 复现，代码按平台栈输出，"这是口径，不是遗憾"。
 * 空报告 = AI 还没扫完 ⇒ 维持 V1（static-html），不拦出码。
 *
 * 本文件纯、可测、零运行时依赖（除类型）；页面里不许出现第二套判据。
 */
import i18n from "../../core/i18n";
import type { CodegenFramework } from "../../codegen/types";

/** 快速上报 chips（仅 UI 快捷，判据只看映射表；表外 chip 演示"其余"桶去向）。 */
export const STACK_REPORT_CHIPS = ["vue", "react", "vite-react", "angular", "svelte", "next", "astro"] as const;

/** 映射表本体（唯一真源）。键一律小写比较（normalizeStackKey）。 */
const STACK_TABLE: Readonly<Record<string, CodegenFramework>> = {
  vue: "vue",
  react: "react",
  "vite-react": "react",
  angular: "angular",
};

const normalizeStackKey = (detected: string | null | undefined): string => (detected ?? "").trim().toLowerCase();

/** 唯一裁决：AI 报告的栈名 → 平台四栈之一。大小写/首尾空格不敏感；表外一律 static-html。 */
export function mapStackToCodegenFramework(detected: string | null | undefined): CodegenFramework {
  return STACK_TABLE[normalizeStackKey(detected)] ?? "static-html";
}

/**
 * 人话回显（孪生出口界面上"现在按什么栈出码、为什么"）。
 * 三种情形与刀 88 两口径一一对应：同名命中 = 同栈复现；别名命中（vite-react→react）= 同栈复现；
 * 表外 = 1:1 复现 + 平台栈出码；空 = V1 缺省。
 */
export function stackMappingNote(detected: string | null | undefined): string {
  const raw = (detected ?? "").trim();
  const fw = mapStackToCodegenFramework(raw);
  if (!raw) {
    return i18n.t("reverse:stackMapping.s_1");
  }
  const key = normalizeStackKey(raw);
  if (key === fw) {
    return i18n.t(`reverse:stackMapping.t_2`, { p0: fw });
  }
  if (STACK_TABLE[key]) {
    return i18n.t(`reverse:stackMapping.t_3`, { p0: raw, p1: fw });
  }
  return i18n.t(`reverse:stackMapping.t_4`, { p0: raw });
}
