import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import { useMemo } from "react";
import { resolveChartApiState, type ChartApiState } from "../../chart/chartApiState";
import { useChartData } from "./useChartData";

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
 *
 * ⚠️ 判定逻辑本体已上移到 `src/editor/chart/chartApiState.ts` —— 编辑区与**发布端**
 * 共用同一份口径（发布端内联其孪生 JS）。此前发布端完全没有这个概念，
 * 造成「编辑区图表消失、发布出去还是假示例图」的状态分裂。
 */

export type ChartApiOverlayState = ChartApiState;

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
  return resolveChartApiState(input);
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

// ═══════════════════════════════════════════════════════════════
// 通用接入层 —— 让「接口空态 + 取数状态角标」成为所有图表的默认能力
//
// 背景：柱状图把这套逻辑手写在了自己的 JSX 里（15 行状态条 + 覆盖层 + 数据压制）。
// 其余 20 个图表各自 `config = useChartData(config).config`，把 loading/error/apiData
// 三个返回值整个丢掉 → 接口没数据时照画写死的示例数据，用户以为接口生效了。
// 这里做成一个 hook + 一个外壳组件：渲染器只需 ①换 hook ②声明数据键 ③包一层外壳。
// ═══════════════════════════════════════════════════════════════

export interface UseChartApiViewOptions {
  /**
   * 本图表的「数据键」清单。接口模式且无真实数据时这些键会被清空，
   * 使渲染层拿不到写死示例的回落值（画布显示空态而不是假图）。
   * 值类型按当前值推断：数组→[]，其余→undefined（删键）。
   */
  dataKeys?: string[];
}

export interface ChartApiView {
  /** 处理后的 config（空态时数据键已清空），直接替换原 config 使用 */
  config: Record<string, unknown>;
  /** 居中空态；null = 有真实数据，正常渲染 */
  overlay: ChartApiOverlayState | null;
  /** 左下角取数状态角标；null = 无需提示 */
  status: { label: string; color: string } | null;
  /** 是否处于空态（等价 overlay != null，便于调用处阅读） */
  dataEmpty: boolean;
}

/** 统一取数 + 空态判定 + 状态角标（编辑区侧；发布端孪生见 codegen/components/echarts.ts） */
export function useChartApiView(
  config: Record<string, unknown>,
  opts: UseChartApiViewOptions = {},
): ChartApiView {
  const { config: merged, loading, error, blocked, isApi, apiData } = useChartData(config);
  const dataMode = String(merged.dataMode ?? "static");
  const staticRaw = merged.staticData;
  const hasStaticData = typeof staticRaw === "string" ? staticRaw.trim() !== "" : Boolean(staticRaw);
  const overlay = resolveChartApiOverlay({ dataMode, isApi, loading, error, blocked, apiData, hasStaticData });

  const emptied = useMemo(() => {
    const keys = opts.dataKeys ?? [];
    if (!overlay || !keys.length) return merged;
    const next: Record<string, unknown> = { ...merged };
    for (const k of keys) {
      const cur = next[k];
      // 数组 → 空数组；数值/字符串 → 归零（仪表盘这类标量读数没有「空数组」可表达，
      // 留原值就会把示例数 68 继续画在空态底下骗人）；其余（对象等）→ 删键断掉回落。
      if (Array.isArray(cur)) next[k] = [];
      else if (typeof cur === "number") next[k] = 0;
      else if (typeof cur === "string") next[k] = "";
      else delete next[k];
    }
    return next;
  }, [merged, overlay, opts.dataKeys]);

  // 居中空态已经说得很清楚了，角标就让位，避免同一句话在中间和左下角各写一遍
  const status: ChartApiView["status"] = overlay
    ? null
    : !isApi
      ? null
      : loading
        ? { label: i18n.t("editor:chartApiEmptyState.label_1"), color: "rgba(33,150,243,0.92)" }
        : error
          ? { label: i18n.t(`editor:chartApiEmptyState.t_2`, { p0: error }), color: "rgba(211,47,47,0.92)" }
          : blocked
            ? { label: i18n.t("editor:chartApiEmptyState.label_3"), color: "rgba(237,108,2,0.92)" }
            : { label: i18n.t("editor:chartApiEmptyState.label_4"), color: "rgba(46,160,67,0.92)" };

  return { config: emptied, overlay, status, dataEmpty: overlay != null };
}

/** 图表外壳：铺满容器 + 居中空态覆盖层 + 左下角取数状态角标 */
export function ChartApiFrame({ overlay, status, children }: {
  overlay: ChartApiOverlayState | null;
  status: ChartApiView["status"];
  children: React.ReactNode;
}) {
  return (
    <Box sx={{ position: "relative", width: "100%", height: "100%" }}>
      {children}
      {overlay && <ChartApiOverlay state={overlay} />}
      {status && (
        <Box
          sx={{
            position: "absolute", left: 8, bottom: 8, px: 1, py: 0.25, borderRadius: 1,
            fontSize: 11, lineHeight: 1.4, color: "#fff", bgcolor: status.color,
            display: "flex", alignItems: "center", gap: 0.5, pointerEvents: "none",
            zIndex: 2, maxWidth: "92%",
          }}
        >
          {status.label.indexOf(i18n.t("editor:chartApiEmptyState.s_5")) >= 0 && <CircularProgress size={12} sx={{ color: "#fff" }} />}
          <span>{status.label}</span>
        </Box>
      )}
    </Box>
  );
}
