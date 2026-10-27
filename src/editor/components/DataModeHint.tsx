import Box from "@mui/material/Box";
import { describeDataMode } from "../data/apiMode";

/** describeDataMode 的返回值形态（null = 无需提示） */
export type DataModeHintInfo = NonNullable<ReturnType<typeof describeDataMode>>;

/**
 * 数据源可达性提示条（画布侧）—— 与属性栏 diagnose **共用同一口径**
 * （data/apiMode.describeDataMode），两侧文案永不漂移。
 *
 * 背景：面板把数据模式切成「接口读取」只是**意图**，用户此刻最需要知道的是
 * 「我配的数据到底从哪来、够不够得着」。此前只有 TableRenderer 内联渲染了这个提示，
 * 树/列表/指标等组件配了接口却配一半时画布零感知 —— 现在由画布包裹层
 * （EditorCanvasComponent）统一渲染，全部数据型组件一套机制全覆盖。
 *
 * 视觉：画布背景可由用户配置（默认纯白），旧版 TableRenderer 内联用的
 * `rgba(255,255,255,0.45)` 弱化文字在白底画布上直接不可见 —— 这里改为
 * 主题感知的 chip 底色 + 边框，任意画布背景均可读。
 */
export function DataModeHint({ hint }: { hint: DataModeHintInfo }) {
  const isWarn = hint.level === "warn";
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "baseline",
        gap: 0.5,
        fontSize: 11,
        lineHeight: 1.5,
        px: 1,
        py: 0.25,
        borderRadius: 1,
        color: isWarn ? "#FFB74D" : "text.secondary",
        backgroundColor: (t) =>
          isWarn
            ? "rgba(255,167,38,0.12)"
            : t.palette.mode === "dark"
              ? "rgba(30,30,42,0.85)"
              : "rgba(255,255,255,0.85)",
        border: 1,
        borderColor: (t) =>
          isWarn
            ? "rgba(255,167,38,0.35)"
            : t.palette.mode === "dark"
              ? "rgba(255,255,255,0.08)"
              : "rgba(0,0,0,0.08)",
      }}
    >
      {/* 前缀符号 + 颜色双通道，色盲用户同样读得出来 */}
      <Box component="span" sx={{ fontWeight: 700 }}>
        {isWarn ? "!" : "i"}
      </Box>
      <Box component="span">{hint.text}</Box>
      {hint.detail ? (
        <Box component="span" sx={{ opacity: 0.75 }}>
          （{hint.detail}）
        </Box>
      ) : null}
    </Box>
  );
}
