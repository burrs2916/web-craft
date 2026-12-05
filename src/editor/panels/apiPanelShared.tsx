// EditorApiConfigPanel 拆分：被锁面板共用的纯展示件 + 类型/常量。
// 注意：本文件刻意不包含任何「契约锁」字符串（fieldOf("dataMode")/isHidden("dataSourceId")/
// f.group === "数据源"/API_MAPPING_RENDERED_KEYS/api* 键），契约测试聚合扫描
// EditorApiConfigPanel/ 目录下的 .tsx（含 ComponentApiSection.tsx），本文件在目录之外，故
// 仅把这些无锁的共用件外移，被锁逻辑集中在 ComponentApiSection.tsx。
import i18n from "../../core/i18n";
import { forwardRef } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { useEditorStore } from "../../store/editorStore";
import { resolveEffectiveSiteMode, type SiteModeEffectiveResult } from "../data/siteModeEffective";

/**
 * 站点性质解析（编辑器侧单一出口）：
 * - declared = 用户声明（static/dynamic/auto，缺省 auto）；
 * - effective = 实际生效：显式声明直接采纳；auto 用 inferSiteMode 全站扫
 *   （活动视图组件 + 其余视图 + 全局组件 + 全局数据源）解析出**具体的**
 *   静态或动态 —— auto 不是黑盒，解析结果让用户看得见、调得动；
 * - source = explicit / inferred。
 *
 * 与 Agent API 三件套（api_get / scene_read / project.json）同一推断函数，口径一致。
 */
export function useEffectiveSiteMode(): SiteModeEffectiveResult {
  const apiConfig = useEditorStore((s) => s.apiConfig);
  const dataSources = useEditorStore((s) => s.dataSources);
  const activeComponents = useEditorStore((s) => s.components);
  const views = useEditorStore((s) => s.views);
  const activeViewId = useEditorStore((s) => s.activeViewId);
  const globalComponents = useEditorStore((s) => s.globalComponents);

  // 解析逻辑在 data/siteModeEffective（纯函数，与事件引擎共用；活动视图旧副本排除在里面做）
  return resolveEffectiveSiteMode({
    siteMode: apiConfig?.siteMode,
    dataSources,
    activeComponents,
    views,
    activeViewId,
    globalComponents,
  });
}

export function SectionHeader({
  title,
  icon,
  expanded,
  onToggle,
  extra,
}: {
  title: string;
  icon: React.ReactNode;
  expanded: boolean;
  onToggle: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <Box
      onClick={onToggle}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1,
        cursor: "pointer",
        userSelect: "none",
        py: 0.75,
        "&:hover": { opacity: 0.8 },
      }}
    >
      <Box sx={{ color: "primary.main", display: "flex", alignItems: "center", fontSize: 18 }}>
        {icon}
      </Box>
      <Typography
        variant="caption"
        sx={{ fontWeight: 700, color: "text.primary", fontSize: 12.5, flex: 1, letterSpacing: 0.3 }}
      >
        {title}
      </Typography>
      {extra}
      <Box sx={{ color: "text.disabled", display: "flex", alignItems: "center" }}>
        {expanded ? <ExpandLessIcon sx={{ fontSize: 18 }} /> : <ExpandMoreIcon sx={{ fontSize: 18 }} />}
      </Box>
    </Box>
  );
}

export function Hint({ children }: { children: React.ReactNode }) {
  return (
    <Typography variant="caption" sx={{ color: "text.disabled", fontSize: 10.5, lineHeight: 1.6, px: 0.5, display: "block" }}>
      {children}
    </Typography>
  );
}

export interface SettingRowProps extends React.HTMLAttributes<HTMLDivElement> {
  label: string;
  children: React.ReactNode;
  labelWidth?: number;
}

/**
 * **必须 forwardRef**：MUI 的 `Tooltip`（以及 Popper/Trigger 家族）要把 ref 挂到 children 的根
 * DOM 上来测量位置与绑定事件。普通函数组件吃不住 ref → dev 模式报
 * 「Failed prop type: Invalid prop `children` supplied to ForwardRef(Tooltip)」并「Function components
 * cannot be given refs」，tooltip 定位/显隐也跟着残废。这里把 ref 转发到根 `Box` 即可，
 * 其它不传 ref 的调用点零影响。
 */
export const SettingRow = forwardRef<HTMLDivElement, SettingRowProps>(
  function SettingRow({ label, children, labelWidth = 72, ...other }, ref) {
    // Tooltip 注入的 onMouseEnter/onFocus/aria-describedby 等必须 spread 到挂 ref 的同一元素，
    // 否则 dev 报「children is not forwarding its props correctly」且 tooltip hover 失效。
    return (
      <Box ref={ref} {...other} sx={{ display: "flex", alignItems: "center", gap: 1, minHeight: 34 }}>
        <Typography
          variant="caption"
          sx={{ color: "text.secondary", width: labelWidth, flexShrink: 0, fontSize: 12, lineHeight: "34px" }}
        >
          {label}
        </Typography>
        <Box sx={{ flex: 1, display: "flex", alignItems: "center", gap: 0.75, minWidth: 0 }}>{children}</Box>
      </Box>
    );
  },
);

export const inputSx = {
  "& .MuiInputBase-input": { fontSize: 12.5, py: 0.5, px: 1 },
  "& .MuiInputBase-root": { minHeight: 30 },
  "& .MuiInputLabel-root": { fontSize: 12.5 },
} as const;

export type HeaderRow = { key: string; value: string };

export const RULE_HINTS: Array<{ title: string; desc: string }> = [
  { title: i18n.t("editor:apiPanelShared.title_1"), desc: i18n.t("editor:apiPanelShared.desc_2") },
  { title: i18n.t("editor:apiPanelShared.title_3"), desc: i18n.t("editor:apiPanelShared.desc_4") },
  { title: i18n.t("editor:apiPanelShared.title_5"), desc: i18n.t("editor:apiPanelShared.desc_6") },
  { title: i18n.t("editor:apiPanelShared.title_7"), desc: i18n.t("editor:apiPanelShared.desc_8") },
];
