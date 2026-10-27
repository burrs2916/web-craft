import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MutableRefObject, UIEvent } from "react";
import { virtualSlice, virtualSliceHeights } from "../data/tableData";

/**
 * 树形控件·虚拟滚动窗口化共享 hook（编辑区；与发布端 treeVirtualRuntime 同口径）
 *
 * 把「滚动容器 ref + 视口测量 + 切片 + 键盘滚动跟随」收口成一处，
 * 各树变体（tree-virtual / tree-table …）接一个 hook 即获得窗口化能力，
 * 不再逐个重写 ResizeObserver + scrollTop + virtualSlice 三件套。
 *
 * 实现要点（与 TreeVirtualRenderer 原内联实现同行为）：
 *  - 视口高度用 ResizeObserver 测量；未测出前回落 `rowH * fallbackRows` 行
 *    （隐藏 tab 首渲 clientHeight=0，回落保证仍有可见行）
 *  - ResizeObserver 同时覆盖「组件缩放」与「隐藏→可见」（显示后不重绘会大片空白），
 *    与发布端 tree-virtual.ts 的 RO 注入同目的
 *  - 切片走数据层 virtualSlice：占位高度守恒（padTop + 窗口行高 + padBottom = totalH），
 *    否则滚动会跳
 *  - ensureVisible 供键盘导航把焦点行滚进视口（行高固定才能算偏移）
 *
 * ⚠️ 前提：**固定行高**。虚拟滚动靠行高算偏移，行高不定（内容自适应）时
 *    占位高度只能是近似值 —— 树族各变体接入时应把行高固定（虚拟化字段组负责）。
 */
export interface UseTreeWindowingArgs<T> {
  /** 扁平化后的全量可见行（键路径与展开集合同源） */
  rows: T[];
  /** 固定行高（px）——虚拟滚动必须固定行高才能算位置 */
  rowH: number;
  /** 视口上下各多渲染几行，快速滚动不易白屏 */
  overscan?: number;
  /** 视口尚未测量出来时的兜底可见行数（默认 6） */
  fallbackRows?: number;
  /** 变高行高数组（与 rows 对齐；tree-rich 描述项块高等场景）。
   *  传入后切片走前缀和 + 二分（与发布端 treeWindowRuntime 同口径），
   *  缺省 = 统一 rowH 纯乘法（virtualSlice）。 */
  heights?: number[];
}

export interface UseTreeWindowingResult<T> {
  /** 挂到滚动容器（外层 Box）的 ref */
  scrollRef: MutableRefObject<HTMLDivElement | null>;
  /** 滚动容器的 onScroll */
  onScroll: (e: UIEvent<HTMLDivElement>) => void;
  /** 切片结果（含 padTop/padBottom/totalH，供占位 div 使用） */
  slice: { start: number; end: number; padTop: number; padBottom: number; totalH: number };
  /** 切片后的可见行（只渲染这些） */
  visible: T[];
  /** 把第 idx 行滚进视口（键盘导航跟随；调用方负责把 idx 钳到合法范围） */
  ensureVisible: (idx: number) => void;
}

export function useTreeWindowing<T>({
  rows,
  rowH,
  overscan = 2,
  fallbackRows = 6,
  heights,
}: UseTreeWindowingArgs<T>): UseTreeWindowingResult<T> {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(0);

  // 容器尺寸测量（虚拟化需要视口高度才能算可见行数）
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setViewportH(el.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    setScrollTop(e.currentTarget.scrollTop);
  }, []);

  const variable = !!(heights && heights.length === rows.length && rows.length > 0);
  const slice = useMemo(
    () =>
      variable && heights
        ? virtualSliceHeights(rows, heights, scrollTop, viewportH || rowH * fallbackRows, overscan)
        : virtualSlice(rows, scrollTop, viewportH || rowH * fallbackRows, rowH, overscan),
    [rows, scrollTop, viewportH, rowH, overscan, fallbackRows, variable, heights],
  );
  const visible = useMemo(() => rows.slice(slice.start, slice.end), [rows, slice.start, slice.end]);

  const ensureVisible = useCallback(
    (idx: number) => {
      const el = scrollRef.current;
      if (!el) return;
      let off = idx * rowH;
      let h = rowH;
      if (variable && heights) {
        off = 0;
        for (let i = 0; i < idx; i++) off += heights[i] || 0;
        h = heights[idx] || rowH;
      }
      if (off < el.scrollTop) el.scrollTop = off;
      else if (off + h > el.scrollTop + el.clientHeight) el.scrollTop = off + h - el.clientHeight;
    },
    [rowH, variable, heights],
  );

  return { scrollRef, onScroll, slice, visible, ensureVisible };
}
