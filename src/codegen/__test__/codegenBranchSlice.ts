import { expect } from "vitest";

/**
 * 发布端 `buildOption` 的 case 分支切片（契约锁共用）。
 *
 * 为什么不能「从自己的 case 标签切到下一个 case 标签」：共用一个块的类型
 * （仪表盘三型 `case A: case B: case C: {…}`、以及 2026-10-30 与堆叠折线共用块的
 * 基础折线图）从自己标签往后切只会切到下一行 `case "…"`，拿到一段没有代码的壳，
 * 于是「发布端没读 cfg.xxx / 没调 applySeriesLabel」全是**假错**；
 * 反过来一路放宽到整文件又等于没锁（谁的键都算读得到）。
 *
 * 判据（与 chart-shape-mapping 的实现同源）：
 *  1. 谁的 case 标签后面第一个非空 token 是 `{`，那个块就归谁（块 owner）；
 *  2. 切片从**自己**的标签起、到块 owner 之后的下一个 case 止
 *     —— 共享块里的键因此对块内每个类型都算真消费，但各类型仍只看得见自己那一段，
 *     不会顺着 fall-through 抓到后面别的分支的代码。
 */
export function makeBranchOf(codegenSrc: string) {
  const marks: Array<{ at: number; label: string }> = [];
  const re = /case "echart-[a-z0-9-]+":/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(codegenSrc)) !== null) marks.push({ at: m.index, label: m[0]! });
  const stripNoise = (s: string) => s.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, "");

  return function branchOf(type: string): string {
    const mine = marks.findIndex((x) => codegenSrc.startsWith(`case "${type}":`, x.at));
    expect(mine, `发布端缺少 ${type} 分支`).toBeGreaterThan(-1);
    let ownerIdx = -1;
    for (let k = mine; k < marks.length; k++) {
      const next = marks[k + 1]?.at ?? marks[k]!.at + 4000;
      if (stripNoise(codegenSrc.slice(marks[k]!.at + marks[k]!.label.length, next)).startsWith("{")) { ownerIdx = k; break; }
    }
    expect(ownerIdx, `${type} 所在的共享块找不到 owner（case 后面没有 { 起块？）`).toBeGreaterThan(-1);
    const open = codegenSrc.indexOf("{", marks[ownerIdx]!.at);
    const nextCase = marks.find((x) => x.at > open)?.at ?? codegenSrc.length;
    return codegenSrc.slice(marks[mine]!.at, nextCase);
  };
}
