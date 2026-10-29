import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";

/**
 * 图表 API 模式居中空态 —— 对齐树组件「中间提示」行为。
 *
 * 背景：此前柱状图/折线图切到「接口读取」后，若还没取到真实数据，渲染器会回落到
 * 写死的示例数据（Mon/Tue…）或干脆不渲染，用户在画布上既看不到「我配的接口生效没」、
 * 也看不到「为什么没数据」。树组件在 API 模式无数据时是在组件**中间居中**显示 emptyText，
 * 这里给图表补齐同样的中间提示：
 *   - 选了接口但没配地址         → 请配置接口获取动态数据
 *   - 已配地址、正在拉取          → 数据加载中…（带转圈）
 *   - 已配地址、拉取失败          → 接口错误：xxx
 *   - 已配地址、拉到了但为空       → 暂无数据
 *   - 站点静态模式禁用了动态接口   → 站点为静态模式，动态接口已停用
 *
 * 仅在 dataMode==="api" 且确无真实数据时才返回非 null；静态模式一律 null（按静态/示例渲染）。
 */

export type ChartApiOverlayState =
  | { type: "loading"; text: string }
  | { type: "error"; text: string }
  | { type: "warn"; text: string }
  | { type: "info"; text: string };

export interface ResolveChartApiOverlayInput {
  /** 合并后的 dataMode（缺省 "static"） */
  dataMode: string;
  /** 严格档：api 意图 + 地址已配齐（useChartData.isApi） */
  isApi: boolean;
  loading: boolean;
  error: string | null;
  /** 站点静态模式导致动态接口被停用 */
  blocked: boolean;
  /** 接口原始返回（null = 尚未取到任何接口数据） */
  apiData: unknown;
  /** 组件自带 staticData 是否非空（有则视为有真实静态数据可画） */
  hasStaticData: boolean;
}

/** 判定图表当前应显示哪种居中空态；返回 null 表示有真实数据、正常渲染。 */
export function resolveChartApiOverlay(input: ResolveChartApiOverlayInput): ChartApiOverlayState | null {
  if (input.dataMode !== "api") return null; // 静态模式：永不覆盖
  if (input.blocked) return { type: "warn", text: "站点为静态模式，动态接口已停用" };
  if (input.loading) return { type: "loading", text: "数据加载中…" };
  if (input.error) return { type: "error", text: `接口错误：${input.error}` };
  // 意图是接口，但地址没配齐（isApi=false）→ 引导去配地址
  if (!input.isApi) return { type: "info", text: "请配置接口获取动态数据" };
  // 地址齐了、拉取完成、却没数据回来
  if (input.apiData == null && !input.hasStaticData) return { type: "info", text: "暂无数据" };
  return null; // 有真实数据，正常渲染图表
}

const TONE_COLOR: Record<ChartApiOverlayState["type"], string> = {
  loading: "#2196f3",
  error: "#d32f2f",
  warn: "#ed6c02",
  info: "#9e9e9e",
};

/** 居中空态覆盖层：绝对定位铺满父容器（父容器需 position:relative），不挡交互。 */
export function ChartApiOverlay({ state }: { state: ChartApiOverlayState }) {
  const color = TONE_COLOR[state.type];
  return (
    <Box
      sx={{
        position: "absolute",
        inset: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 1,
        textAlign: "center",
        px: 2,
        pointerEvents: "none",
        zIndex: 3,
      }}
    >
      {state.type === "loading" && <CircularProgress size={26} sx={{ color }} />}
      <Box
        sx={{
          fontSize: 13,
          lineHeight: 1.5,
          color,
          fontWeight: 600,
          maxWidth: "100%",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {state.text}
      </Box>
    </Box>
  );
}
