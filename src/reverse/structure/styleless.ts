/**
 * 无样式采集防线（Stage 2 后置闸）。
 *
 * 病根（2026-11-14 黑盒实测）：采集姿势错误（serve `prerendered/pages` 而非完整站点根）
 * 时 CSS/_app 静态资产全 404 → 浏览器加载的是**无样式 DOM** → computed style 全是
 * UA 默认值 → 反推产物视觉全崩。垃圾采集进管线 = 下游全部白干，必须在 Stage 2
 * 之后、闸门物化之前给出显式判读。
 *
 * 判据（确定性，三信号投票，≥2 票判疑似）：
 * 1. 字体信号：nodeStyles 里 UA 默认衬线字体（Times New Roman / Georgia）占比 ≥ 80%
 *    （样本 ≥ 5 才计票——太少不构成统计）；
 * 2. 链接色信号：UA 默认链接蓝 rgb(0, 0, 238) 出现 ≥ 3 次（normalize 空格后比对）；
 * 3. 令牌信号：cssVars 缺失或空（原站自己的 :root 令牌采不到 = 样式表多半没加载）。
 *
 * 本模块只产出**证据**，不拦截不抛错——拦截语义（report RED 段 + LEDGER nextAction
 * 改写）由 runPipeline/renderReport 决定，这里保持纯函数可单测。
 */
import type { CapturedPageInput } from "./buildSiteIr";

export interface StylelessPageEvidence {
  pageSlug: string;
  viewport: number;
  /** 命中的信号名（"font" / "link" / "vars"） */
  votes: string[];
  /** UA 默认衬线字体占比（0–1；分母 = 有 fontFamily 的样本数） */
  fontRatio: number;
  /** UA 默认链接蓝命中次数 */
  linkColorHits: number;
  /** 采集端是否有 :root 自定义属性 */
  hasCssVars: boolean;
}

export interface StylelessReport {
  /** clean = 无疑似；suspect = 至少一页 ≥2 票 */
  verdict: "clean" | "suspect";
  pages: StylelessPageEvidence[];
}

/** UA 默认衬线字体（无 CSS 时 Chrome 的 computed font-family；只认 Times New Roman——
 *  Georgia/serif 是真实站点的常用字栈，拿来投票会误杀） */
const UA_SERIF_FONT = /times new roman/i;
/** UA 默认链接蓝（Chrome computed color；比对前两侧都去空格） */
const UA_LINK_BLUE = "rgb(0,0,238)";

export function detectStylelessCapture(pages: CapturedPageInput[]): StylelessReport {
  const evidences: StylelessPageEvidence[] = [];
  for (const page of pages) {
    const computed = page.computed;
    if (!computed) continue;
    const styles = computed.nodeStyles ?? [];
    const withFont = styles.filter((s) => typeof s.style?.fontFamily === "string" && s.style.fontFamily.trim() !== "");
    const serifHits = withFont.filter((s) => UA_SERIF_FONT.test(String(s.style.fontFamily))).length;
    const fontRatio = withFont.length > 0 ? serifHits / withFont.length : 0;
    const linkColorHits = styles.filter((s) => {
      const c = String(s.style?.color ?? "").replace(/\s+/g, "").toLowerCase();
      return c === UA_LINK_BLUE;
    }).length;
    const hasCssVars = !!computed.cssVars && Object.keys(computed.cssVars).length > 0;

    const votes: string[] = [];
    if (withFont.length >= 5 && fontRatio >= 0.8) votes.push("font");
    if (linkColorHits >= 3) votes.push("link");
    if (!hasCssVars) votes.push("vars");

    evidences.push({
      pageSlug: page.pageSlug,
      viewport: computed.nodeStyles?.[0]?.viewport ?? 0,
      votes,
      fontRatio: Math.round(fontRatio * 100) / 100,
      linkColorHits,
      hasCssVars,
    });
  }
  const suspect = evidences.some((e) => e.votes.length >= 2);
  return { verdict: suspect ? "suspect" : "clean", pages: evidences };
}
