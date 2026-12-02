/**
 * 结构归并 —— "重复结构 → items 数组"的确定性算法（Stage 2 核心规则之一）
 *
 * 铁律来源：docs/网站反推保真度诊断与前端方案 第二节 PageTree ——
 *   重复结构（≥3 个同构兄弟节点）必须归并成一个组件的 items 数组，
 *   不许落成 N 个组件；否则用户改一处文案要改 N 遍，那就不是"可运维"。
 *
 * 设计约束：
 * - **纯函数、确定性**：同一输入永远同一输出，可单测、可重放；
 * - 指纹只看结构（tag + 子树形状），**不含文本**——卡片之间文案不同恰恰是
 *   "它们是一组重复项"的证据，而不是"它们不同构"的证据；
 * - 归并只处理**连续**同构兄弟（DOM 排布的主流情形）；
 *   交错重复（card/divider/card/divider）留给区块切分阶段处理，此处不猜；
 * - 自底向上归并（先children后自身），嵌套重复结构（section 内每组卡片各含一项列表）也能收敛；
 * - 归并后 `items` 与 `children` 互斥（每 item 携带自己的溯源 selector）。
 */
import type { IrBlock, IrContent, IrListItem } from "../siteIr";

/** 结构指纹深度上限：更深的子树折叠为 "*"，防止巨型卡片导致指纹爆炸 */
const FINGERPRINT_MAX_DEPTH = 6;

export interface RepeatGroupOptions {
  /** 连续同构兄弟达到该数量才归并，默认 3（诊断文档定案） */
  minRepeat?: number;
}

/**
 * 计算区块的结构指纹：同构兄弟的指纹必然相同。
 * 文本、样式、几何都不参与 —— 只回答"形状是否一样"。
 */
export function structuralFingerprint(block: IrBlock, depth = 0): string {
  const tag = (block.tag || "div").toLowerCase();
  if (depth >= FINGERPRINT_MAX_DEPTH) return `${tag}(*)`;
  if (!block.children || block.children.length === 0) {
    // 叶子：内容类型也进指纹（纯文本叶子 vs 图片叶子 不同构）
    const kinds = block.content.map((c) => c.kind).sort().join("+");
    return `${tag}[${kinds}]`;
  }
  const inner = block.children.map((c) => structuralFingerprint(c, depth + 1)).join(",");
  return `${tag}(${inner})`;
}

function toListItem(block: IrBlock): IrListItem {
  const item: IrListItem = {
    selector: block.provenance.sourceSelector,
    content: block.content as IrContent[],
  };
  // 子树整体保留为项内区块（例如卡片底部独立按钮区），不再参与跨项归并
  if (block.children.length > 0) item.blocks = block.children;
  // 各项自己的样式必须带走：归并后只剩首项的样式在块上，
  // 组内"唯一带激活态/装饰信号"的那一项会连同它的 ::after 一起消失
  if (block.style) item.style = block.style;
  return item;
}

/**
 * 归并成员的几何排布（采集 rect 的事实，不是猜）：
 * - row：所有成员 y 在容差内（横排网格 / 特性行）；
 * - column：所有成员 x 在容差内（纵向列表）；
 * - 其余（多行网格等）返回 undefined，消费方按 unknown 处理。
 */
function arrangementOf(run: IrBlock[]): "row" | "column" | undefined {
  const rects = run.map((b) => b.provenance.sourceRect);
  const TOL = 4;
  const rowAligned = rects.every((r) => Math.abs(r.y - rects[0].y) <= TOL);
  const colAligned = rects.every((r) => Math.abs(r.x - rects[0].x) <= TOL);
  if (rowAligned && !colAligned) return "row";
  if (colAligned && !rowAligned) return "column";
  if (rowAligned && colAligned) return "row"; // 单项或完全重叠：按横排语义兜底
  return undefined;
}

/** 归并一组同构兄弟为一个带 items 的区块（first 代表组，溯源取 first） */
function mergeRun(run: IrBlock[]): IrBlock {
  const first = run[0];
  const fingerprint = structuralFingerprint(first);
  // 归并组 rect = 全体成员的包围盒。此前直接继承首项 rect，
  // 三列网格会被压成 312px 首列宽（"Why I Build" 三特性塌左下即此根因）。
  const rects = run.map((b) => b.provenance.sourceRect);
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  return {
    ...first,
    provenance: { ...first.provenance, sourceRect: { x, y, width: right - x, height: bottom - y } },
    // 归并组的 role 继承首个区块：role 判定发生在结构归并之后的区块切分阶段；
    // 若归并前已被判为 list/feature-grid 等，正好保持
    content: [],
    children: [],
    items: run.map(toListItem),
    repeatOf: { count: run.length, fingerprint, arrangement: arrangementOf(run) },
  };
}

/**
 * 自底向上归并：递归进入每个区块的 children，先把可归并的连续同构组
 * 折成 items，再对当前层做同样的事。
 *
 * @returns blocks 归并后的新区块序列（原数组不被修改）；mergedGroups 归并组数
 */
export function groupRepeats(
  blocks: IrBlock[],
  options: RepeatGroupOptions = {},
): { blocks: IrBlock[]; mergedGroups: number } {
  const minRepeat = Math.max(2, options.minRepeat ?? 3);

  // 第一遍：递归归并子层
  let mergedGroups = 0;
  const recursed: IrBlock[] = blocks.map((b) => {
    if (b.items || b.children.length === 0) return b;
    const sub = groupRepeats(b.children, options);
    mergedGroups += sub.mergedGroups;
    return sub.mergedGroups > 0 ? { ...b, children: sub.blocks } : b;
  });

  // 第二遍：归并当前层的连续同构组（按指纹分组前先跳过已归并组）
  const out: IrBlock[] = [];
  let i = 0;
  while (i < recursed.length) {
    const current = recursed[i];
    if (current.items) {
      out.push(current);
      i += 1;
      continue;
    }
    const fp = structuralFingerprint(current);
    let j = i + 1;
    while (j < recursed.length && !recursed[j].items && structuralFingerprint(recursed[j]) === fp) {
      j += 1;
    }
    const runLen = j - i;
    if (runLen >= minRepeat) {
      out.push(mergeRun(recursed.slice(i, j)));
      mergedGroups += 1;
    } else {
      out.push(...recursed.slice(i, j));
    }
    i = j;
  }
  return { blocks: out, mergedGroups };
}
