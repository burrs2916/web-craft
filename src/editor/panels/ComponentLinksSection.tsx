import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import BoltIcon from "@mui/icons-material/Bolt";
import ApiIcon from "@mui/icons-material/Api";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import AddIcon from "@mui/icons-material/Add";
import { useEditorStore } from "../../store/editorStore";
import { componentRegistry } from "../registry";
import { TRIGGER_SOURCE_LABELS } from "./EventBindingPanel";
import type { EventTriggerSource } from "../../types/editor";

interface ComponentLinksSectionProps {
  componentId: string;
  /** bindingId 非空 → 切 Events Tab 并高亮定位该绑定；null → 只切 Tab 新建（源组件已按选中项预填） */
  onNavigateToEvent: (bindingId: string | null) => void;
  /** 切 API Tab（API 面板自动进入该组件的接口编辑） */
  onNavigateToApi: () => void;
}

/** 触发源 → 色条颜色（与 EventBindingPanel 分组色一致） */
const TRIGGER_COLORS: Record<EventTriggerSource, string> = {
  interaction: "primary.main",
  data: "success.main",
  threshold: "warning.main",
  timer: "info.main",
  state: "secondary.main",
};

/**
 * ComponentLinksSection — 属性面板底部「关联」区
 *
 * 工作流（先定义、后关联）：
 *   组件需要跳转/交互 → 点「添加事件」→ 切 Events Tab（源组件已预填）→ 创建 → 这里即时回显
 *   组件需要取数      → 点「API 配置」→ 切 API Tab（自动进入该组件接口编辑）→ 配置 → 这里即时回显
 */
export function ComponentLinksSection({ componentId, onNavigateToEvent, onNavigateToApi }: ComponentLinksSectionProps) {
  const eventBindings = useEditorStore((s) => s.eventBindings);
  const components = useEditorStore((s) => s.components);
  const comp = components.find((c) => c.id === componentId);

  // 该组件作为源的事件绑定
  const bindings = eventBindings.filter((b) => b.sourceComponentId === componentId);

  // 该组件的 API 绑定状态（config: dataSourceId / dataMode=api + apiUrl|apiPath）
  const cfg = (comp?.config ?? {}) as Record<string, unknown>;
  const dataSourceId = typeof cfg.dataSourceId === "string" ? cfg.dataSourceId : "";
  const dataMode = String(cfg.dataMode ?? "static");
  const apiUrl = typeof cfg.apiUrl === "string" ? cfg.apiUrl : "";
  const apiPath = typeof cfg.apiPath === "string" ? cfg.apiPath : "";
  const dataSource = useEditorStore((s) =>
    dataSourceId ? s.dataSources?.find((ds) => ds.id === dataSourceId) : undefined,
  );
  const apiLinked = !!dataSourceId || (dataMode === "api" && !!(apiUrl || apiPath));
  const apiLabel = dataSource?.name || apiUrl || apiPath || "";

  // 数据接入能力与 API 面板同源判据（schema 驱动，两处口径必须一致）：
  //   · 支持接口取数（dataMode 档位或 dataSourceId 字段）→ 展示绑定状态 + 绑定入口
  //   · 不支持但可绑场景变量（bindVar，如 text）→ 提示走「数据绑定」分组，不放假按钮
  //   · 两者都没有 → 整行隐藏
  const schemaFields = comp ? (componentRegistry.get(comp.type)?.configSchema ?? []) : [];
  const supportsDataFetch = schemaFields.some(
    (f: { key: string; options?: unknown[] }) =>
      f.key === "dataSourceId" || (f.key === "dataMode" && (f.options?.length ?? 0) > 0),
  );
  const supportsBindVar = schemaFields.some((f: { key: string }) => f.key === "bindVar");

  return (
    <Box sx={{ px: 1.25, py: 1, borderTop: 1, borderColor: "divider", display: "flex", flexDirection: "column", gap: 0.75 }}>
      {/* ─── 事件关联 ─── */}
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
        <BoltIcon sx={{ fontSize: 13, color: "warning.main" }} />
        <Typography sx={{ fontSize: 11.5, fontWeight: 700, flex: 1 }}>
          事件{bindings.length > 0 ? ` (${bindings.length})` : ""}
        </Typography>
        <Button
          size="small"
          startIcon={<AddIcon sx={{ fontSize: 12 }} />}
          onClick={() => onNavigateToEvent(null)}
          sx={{ minHeight: 0, fontSize: 10, textTransform: "none", px: 0.75, py: 0.1 }}
        >
          {i18n.t(`editor:ComponentLinksSection.t_8`)}
        </Button>
      </Box>
      {bindings.length === 0 ? (
        <Typography sx={{ fontSize: 10, color: "text.disabled", pl: 2.5, lineHeight: 1.6 }}>
          {i18n.t(`editor:ComponentLinksSection.t_9`)}
        </Typography>
      ) : (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25 }}>
          {bindings.map((b) => {
            const target = components.find((c) => c.id === b.targetComponentId);
            return (
              <Box
                key={b.id}
                onClick={() => onNavigateToEvent(b.id)}
                sx={{
                  display: "flex", alignItems: "center", gap: 0.75,
                  pl: 0.75, py: 0.4, borderRadius: 0.75, cursor: "pointer",
                  "&:hover": { bgcolor: "action.hover" },
                }}
              >
                <Box sx={{ width: 2.5, height: 12, borderRadius: 1, bgcolor: TRIGGER_COLORS[b.triggerSource ?? "interaction"], flexShrink: 0 }} />
                <Typography sx={{ fontSize: 10, color: "text.secondary", flexShrink: 0 }}>
                  {TRIGGER_SOURCE_LABELS[b.triggerSource ?? "interaction"].label}
                </Typography>
                <Typography sx={{ fontSize: 10.5, fontWeight: 500, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {b.targetAction}
                  {target ? ` → ${target.name}` : ""}
                </Typography>
                <ArrowForwardIcon sx={{ fontSize: 11, color: "text.disabled" }} />
              </Box>
            );
          })}
        </Box>
      )}

      {/* ─── API 关联（仅支持数据接入的组件；bindVar 型组件给出口提示，其余隐藏） ─── */}
      {(supportsDataFetch || supportsBindVar) && (
        <>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mt: 0.5 }}>
            <ApiIcon sx={{ fontSize: 13, color: "primary.main" }} />
            <Typography sx={{ fontSize: 11.5, fontWeight: 700, flex: 1 }}>{i18n.t("editor:ComponentLinksSection.s_1")}</Typography>
            {supportsDataFetch && (
              <Button
                size="small"
                onClick={onNavigateToApi}
                sx={{ minHeight: 0, fontSize: 10, textTransform: "none", px: 0.75, py: 0.1 }}
              >
                {apiLinked ? i18n.t("editor:ComponentLinksSection.s_2") : i18n.t("editor:ComponentLinksSection.s_3")}
              </Button>
            )}
          </Box>
          <Typography sx={{ fontSize: 10, color: apiLinked ? "text.secondary" : "text.disabled", pl: 2.5, lineHeight: 1.6 }}>
            {apiLinked
              ? i18n.t(`editor:ComponentLinksSection.t_5`, { p0: apiLabel, p1: dataSourceId ? i18n.t("editor:ComponentLinksSection.s_4") : "" })
              : supportsDataFetch
                ? i18n.t("editor:ComponentLinksSection.s_6")
                : i18n.t("editor:ComponentLinksSection.s_7")}
          </Typography>
        </>
      )}
    </Box>
  );
}
