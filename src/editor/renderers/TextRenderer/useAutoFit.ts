import { useEffect, useRef } from "react";

export function useAutoFit(
  contentRef: React.RefObject<HTMLDivElement | null>,
  containerRef: React.RefObject<HTMLDivElement | null>,
  autoFit: boolean,
  onConfigChange: ((key: string, value: unknown) => void) | undefined,
  paddingX: number,
  paddingY: number,
  borderWidth: number,
  deps: React.DependencyList,
) {
  const fittedRef = useRef(false);
  const prevAutoFitRef = useRef(autoFit);
  // 纵深防御（2026-11-19 Maximum update depth 事故第二道闸）：
  // deps 里有不稳定引用（历史上是每次渲染新建的 segments 数组）会反复重置 fittedRef，
  // 造成「同值反复写 _autoFitSize → store 更新 → 重渲染」死循环。
  // 同值不写：无论 deps 怎么抖，尺寸没变就绝不再进 store，循环在此必然断掉。
  const lastWrittenRef = useRef("");

  useEffect(() => {
    if (autoFit && !prevAutoFitRef.current) {
      fittedRef.current = false;
    }
    prevAutoFitRef.current = autoFit;
  }, [autoFit]);

  useEffect(() => {
    if (!autoFit) return;
    fittedRef.current = false;
  }, deps);

  useEffect(() => {
    if (!autoFit || fittedRef.current || !contentRef.current || !containerRef.current) return;

    const contentEl = contentRef.current;
    const savedWidth = contentEl.style.width;
    const savedWhiteSpace = contentEl.style.whiteSpace;
    const savedWordBreak = contentEl.style.wordBreak;
    contentEl.style.width = "max-content";
    contentEl.style.whiteSpace = "nowrap";
    contentEl.style.wordBreak = "normal";

    const contentW = contentEl.scrollWidth;
    const contentH = contentEl.scrollHeight;

    contentEl.style.width = savedWidth;
    contentEl.style.whiteSpace = savedWhiteSpace;
    contentEl.style.wordBreak = savedWordBreak;

    const fitW = Math.ceil(contentW + paddingX * 2 + borderWidth * 2);
    const fitH = Math.ceil(contentH + paddingY * 2 + borderWidth * 2);

    if (fitW > 0 && fitH > 0 && onConfigChange) {
      const sig = `${fitW}x${fitH}`;
      if (lastWrittenRef.current !== sig) {
        onConfigChange("_autoFitSize", { width: fitW, height: fitH });
        lastWrittenRef.current = sig;
      }
      // 同值时也标记已处理：本轮 deps 变化已经消化完，等下一轮真实变化再算
      fittedRef.current = true;
    }
  }, [autoFit, onConfigChange, paddingX, paddingY, borderWidth, contentRef, containerRef, ...deps]);
}