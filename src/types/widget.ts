import i18n from "../core/i18n";
export type WidgetFamily = "widget" | "spatial" | "canvas" | "monitor";

export type WidgetType =
  | "metric"
  | "chart-line"
  | "chart-bar"
  | "chart-pie"
  | "chart-gauge"
  | "table"
  | "text"
  | "map"
  | "cad"
  | "blueprint"
  | "globe"
  | "scene"
  | "dashboard"
  | "alert"
  | "log"
  | "event-timeline";

export type WidgetFamilyMap = {
  widget: WidgetType[];
  spatial: WidgetType[];
  canvas: WidgetType[];
  monitor: WidgetType[];
};

export const WIDGET_FAMILY_MEMBERS: WidgetFamilyMap = {
  widget: ["metric", "chart-line", "chart-bar", "chart-pie", "chart-gauge", "table", "text"],
  spatial: ["map", "cad", "blueprint", "globe"],
  canvas: ["scene", "dashboard"],
  monitor: ["alert", "log", "event-timeline"],
};

export function getWidgetFamily(type: WidgetType): WidgetFamily | null {
  for (const [family, members] of Object.entries(WIDGET_FAMILY_MEMBERS)) {
    if (members.includes(type)) return family as WidgetFamily;
  }
  return null;
}

export const WIDGET_TYPE_LABELS: Record<WidgetType, string> = {
  metric: i18n.t("types:widget.metric_1"),
  "chart-line": i18n.t("types:widget.s_2"),
  "chart-bar": i18n.t("types:widget.s_3"),
  "chart-pie": i18n.t("types:widget.s_4"),
  "chart-gauge": i18n.t("types:widget.s_5"),
  table: i18n.t("types:widget.table_6"),
  text: i18n.t("types:widget.text_7"),
  map: i18n.t("types:widget.map_8"),
  cad: i18n.t("types:widget.cad_9"),
  blueprint: i18n.t("types:widget.blueprint_10"),
  globe: i18n.t("types:widget.globe_11"),
  scene: i18n.t("types:widget.scene_12"),
  dashboard: i18n.t("types:widget.dashboard_13"),
  alert: i18n.t("types:widget.alert_14"),
  log: i18n.t("types:widget.log_15"),
  "event-timeline": i18n.t("types:widget.s_16"),
};

export interface BaseWidgetProps {
  id: string;
  title?: string;
  dataSourceId?: string;
  dataBinding?: UnifiedBinding;
  refreshInterval?: number;
  visible?: boolean;
  style?: React.CSSProperties;
  className?: string;
  onInteract?: InteractionHandler;
}

export interface UnifiedBinding {
  id: string;
  sourceId: string;
  metricPath: string;
  transform?: TransformChain;
  refreshInterval?: number;
  fallback?: unknown;
}

export interface TransformChain {
  steps: TransformStep[];
}

export interface TransformStep {
  type: "map" | "filter" | "aggregate" | "format" | "custom";
  expression?: string;
  function?: string;
  params?: Record<string, unknown>;
}

export interface InteractionEvent {
  type: "click" | "hover" | "select" | "deselect" | "range-select";
  sourceId: string;
  data?: unknown;
  timestamp: number;
}

export type InteractionHandler = (event: InteractionEvent) => void;

export type DataStatus = "idle" | "loading" | "success" | "error" | "stale";

export interface WidgetDataResult<T = unknown> {
  data: T | null;
  status: DataStatus;
  error: string | null;
  lastUpdated: string | null;
  refresh: () => Promise<void>;
}

export function createDefaultBinding(partial?: Partial<UnifiedBinding>): UnifiedBinding {
  return {
    id: `bind_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
    sourceId: "",
    metricPath: "",
    ...partial,
  };
}
