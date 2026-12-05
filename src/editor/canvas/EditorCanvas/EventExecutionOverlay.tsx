import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import { useEffect, useReducer, useState } from "react";
import { useEditorStore } from "../../../store/editorStore";
import {
  subscribeExecutions,
  type ExecutionEntry,
} from "../../events/eventExecutionLog";

/** 单条反馈的存活时长（ms）—— 调试信息，看够即走，不常驻挡画布 */
const TTL_MS = 4000;
/** 浮层最多同时展示几条（更早的进日志但不展示） */
const MAX_VISIBLE = 4;

/**
 * 画布「事件执行反馈」浮层 —— P1-3「事件的设置要看得见效果」的可见性一环。
 *
 * 链路：用户在「事件」tab 配绑定 → 编辑态 Alt+点击（或预览态点击）组件 →
 * EventBindingEngine 触发并逐条记入 eventExecutionLog → 本浮层瞬时展示：
 *   「按钮A · 事件 onClick 已触发」→「按钮A → callApi ✓ 200」
 * 没配绑定也看得到「事件已触发」，回答「我点了到底有没有反应」。
 *
 * 位置：画布右下、缩放控制条上方；pointerEvents:none 不挡操作；预览态同样展示
 * （预览正是验证事件的主场）。
 */
export function EventExecutionOverlay() {
  const [entries, setEntries] = useState<ExecutionEntry[]>([]);
  const components = useEditorStore((s) => s.components);
  const [, tick] = useReducer((x: number) => x + 1, 0);

  useEffect(() => subscribeExecutions((all) => setEntries(all.slice(-MAX_VISIBLE))), []);
  // 到期清理：按 TTL 过滤，低频 tick 即可（调试浮层不需要 60fps）
  useEffect(() => {
    const id = setInterval(tick, 300);
    return () => clearInterval(id);
  }, []);

  const nameOf = (id: string) => {
    if (!id || id === "*") return i18n.t("editor:EventExecutionOverlay.s_1");
    return components.find((c) => c.id === id)?.name ?? id.slice(0, 8);
  };

  const now = Date.now();
  const visible = entries.filter((e) => now - e.ts < TTL_MS);
  if (visible.length === 0) return null;

  return (
    <Box
      sx={{
        position: "absolute",
        bottom: 56,
        right: 12,
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: 0.5,
        zIndex: 100,
        pointerEvents: "none",
        userSelect: "none",
      }}
    >
      {visible.map((e) => {
        const ok = e.status === "ok";
        const err = e.status === "error";
        const color = err ? "#f44336" : ok ? "#66bb6a" : "text.secondary";
        const mark = err ? "✕" : ok ? "✓" : "·";
        const head =
          e.kind === "event"
            ? i18n.t(`editor:EventExecutionOverlay.t_2`, { p0: nameOf(e.componentId), p1: e.event ?? "" })
            : `${nameOf(e.componentId)} → ${e.action ?? ""}`;
        return (
          <Box
            key={e.seq}
            sx={{
              display: "flex",
              alignItems: "baseline",
              gap: 0.5,
              px: 1,
              py: 0.25,
              borderRadius: 1,
              fontSize: 11,
              lineHeight: 1.5,
              color: "text.secondary",
              backgroundColor: (t) =>
                t.palette.mode === "dark" ? "rgba(30,30,42,0.9)" : "rgba(255,255,255,0.9)",
              border: 1,
              borderColor: (t) =>
                t.palette.mode === "dark" ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
              backdropFilter: "blur(8px)",
              boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
            }}
          >
            <Box component="span" sx={{ color, fontWeight: 700 }}>
              {mark}
            </Box>
            <Box component="span">{head}</Box>
            {e.message ? (
              <Box component="span" sx={{ opacity: 0.75 }}>
                {e.message}
              </Box>
            ) : null}
          </Box>
        );
      })}
    </Box>
  );
}
