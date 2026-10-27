import Box from "@mui/material/Box";
import { useCallback, useEffect, useRef, useState } from "react";

export interface PanelResizeHandleProps {
  /**
   * 把手贴面板哪条缘：
   * - "left"  = 面板左缘（向左拖 = 变宽，用于右栏）
   * - "right" = 面板右缘（向右拖 = 变宽，用于左栏）
   */
  edge: "left" | "right";
  /** 当前面板宽度（px），起拖时取作基准值 */
  width: number;
  minWidth: number;
  maxWidth: number;
  onWidthChange: (width: number) => void;
  /** 拖拽结束回调（用于持久化收尾） */
  onResizeEnd?: () => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  disabled?: boolean;
}

/**
 * 拖拽增量 → 目标宽度（纯函数，便于单测）。
 * edge="left"：clientX 变小（向左拖）= 变宽；edge="right"：clientX 变大（向右拖）= 变宽。
 * 用起拖基准 + 增量而非绝对坐标，面板在视口中的绝对位置怎么变都不会漂。
 * 结果始终 clamp 到 [minWidth, maxWidth]。
 */
export function nextPanelWidth(
  edge: "left" | "right",
  startWidth: number,
  startX: number,
  clientX: number,
  minWidth: number,
  maxWidth: number
): number {
  const delta = clientX - startX;
  const raw = edge === "left" ? startWidth - delta : startWidth + delta;
  return Math.min(maxWidth, Math.max(minWidth, raw));
}

/**
 * 面板宽度拖拽把手（零依赖，「只加不改」）。
 * mousedown 起拖 → window mousemove 按增量算宽并 clamp → mouseup 收尾。
 * 拖拽中渲染全屏透明 overlay 挡住画布/组件指针事件（防止误触选择/拖动组件），
 * 并置 body userSelect=none 防止拖拽时选中文本。
 */
export function PanelResizeHandle({
  edge,
  width,
  minWidth,
  maxWidth,
  onWidthChange,
  onResizeEnd,
  onDragStart,
  onDragEnd,
  disabled = false,
}: PanelResizeHandleProps) {
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; w: number } | null>(null);
  const widthRef = useRef(width);
  widthRef.current = width;

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (disabled || e.button !== 0) return;
      e.preventDefault();
      startRef.current = { x: e.clientX, w: widthRef.current };
      onDragStart?.();
      setDragging(true);
    },
    [disabled, onDragStart]
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const start = startRef.current;
      if (!start) return;
      onWidthChange(nextPanelWidth(edge, start.w, start.x, e.clientX, minWidth, maxWidth));
    };
    const onUp = () => {
      setDragging(false);
      startRef.current = null;
      onResizeEnd?.();
      onDragEnd?.();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging, edge, minWidth, maxWidth, onWidthChange, onResizeEnd, onDragEnd]);

  // 拖拽期间禁止文本选中，结束时还原
  useEffect(() => {
    if (!dragging) return;
    const prev = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    return () => {
      document.body.style.userSelect = prev;
    };
  }, [dragging]);

  return (
    <>
      <Box
        onMouseDown={handleMouseDown}
        sx={{
          position: "absolute",
          top: 0,
          bottom: 0,
          ...(edge === "left" ? { left: 0 } : { right: 0 }),
          width: 5,
          zIndex: 5,
          cursor: disabled ? "default" : "col-resize",
          backgroundColor: dragging ? "primary.main" : "transparent",
          opacity: dragging ? 0.6 : 1,
          transition: "background-color 0.15s, opacity 0.15s",
          "&:hover": disabled
            ? {}
            : { backgroundColor: "primary.main", opacity: 0.35 },
        }}
      />
      {dragging && (
        <Box sx={{ position: "fixed", inset: 0, zIndex: 1300, cursor: "col-resize" }} />
      )}
    </>
  );
}
