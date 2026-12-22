import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Button from "@mui/material/Button";
import PublicIcon from "@mui/icons-material/Public";
import SettingsIcon from "@mui/icons-material/Settings";
import { ApiDefinitionSection } from "./ApiDefinitionSection";
import { ComponentApiSection } from "./ComponentApiSection";
import { useEditorStore } from "../../../store/editorStore";
import { useSceneStore } from "../../../store/sceneStore";
import { openGlobalConfigWindow } from "../../../core/services/window.service";
import { useEffectiveSiteMode } from "../apiPanelShared";
import i18n from "../../../core/i18n";

/**
 * EditorApiConfigPanel — 右侧面板「🔗 API」Tab 主容器
 *
 * 业务分层（2026-11-27 重构；2026-11-30 补站点模式快捷改判）：
 *   L0 站点性质（本 Tab 顶部条）
 *     └─ siteMode 声明与自动判定结果在此看得见、改得动 —— 后端依赖组件闸门同源
 *
 *   L1 全局配置（「我的网站 → 全局配置」）
 *     └─ 只负责服务器根地址 / 认证 / 超时 / 请求头 / 加载反馈 —— 不在这里
 *
 *   L2 接口定义（本 Tab 顶部）· ApiDefinitionSection
 *     └─ 本站具体的 API：相对路径 + 方法 + 认证 + 轮询 + 响应取值路径
 *        （自动拼上 L1 的根地址；一处定义、多个组件绑定）
 *
 *   L3 组件绑定（本 Tab 底部）· ComponentApiSection
 *     └─ 当前组件绑定哪条接口、取哪个数据字段、字段映射
 *
 * 也就是说：打开 API Tab 第一眼看到的是「本站有哪些具体接口」，
 * 选中组件后才在下方编辑这个组件的绑定，而不是整站全局配置。
 */
interface EditorApiConfigPanelProps {
  /** 当前选中组件 id；传给组件级接口面板进行可编辑 */
  componentId?: string;
  /** 从 API 面板跳转到事件 Tab 并定位指定事件绑定的回调（由 SceneEditor 提供） */
  onNavigateToEvent?: (bindingId: string) => void;
}

export function EditorApiConfigPanel({ componentId, onNavigateToEvent }: EditorApiConfigPanelProps) {
  // 站点模式快捷改判（装配层闭环）：后端依赖组件置灰/警示/发布降级都跟随它，
  // 用户在编辑器内就能改判，不必跳出编辑器去网站页的全局配置。
  const apiConfig = useEditorStore((s) => s.apiConfig);
  const setApiConfig = useEditorStore((s) => s.setApiConfig);
  const { effective, source } = useEffectiveSiteMode();
  const siteMode = apiConfig?.siteMode ?? "auto";

  return (
    <Box sx={{ width: "100%", display: "flex", flexDirection: "column", height: "100%" }}>
      {/* ── 滚动内容 ── */}
      <Box sx={{
        flex: 1, overflow: "auto", px: 1.5, py: 1.5,
        display: "flex", flexDirection: "column", gap: 1,
        "&::-webkit-scrollbar": { width: 6 },
        "&::-webkit-scrollbar-thumb": { borderRadius: 3, backgroundColor: "action.disabled" },
        "&::-webkit-scrollbar-thumb:hover": { backgroundColor: "action.disabledOpacity" },
      }}>
        {/* L0 站点性质 + 全局配置指路（一处维护的声明在这里看得见、改得动） */}
        <Box sx={{
          display: "flex", alignItems: "center", gap: 0.75,
          px: 1, py: 0.75, borderRadius: 1,
          bgcolor: "action.hover", flexShrink: 0,
        }}>
          <PublicIcon sx={{ fontSize: 14, color: "primary.main", flexShrink: 0 }} />
          <TextField
            select
            size="small"
            label={i18n.t("editor:EditorApiConfigPanel.s_1")}
            value={siteMode}
            onChange={(e) => setApiConfig({ siteMode: e.target.value as "static" | "dynamic" | "auto" })}
            sx={{ width: 190, '& .MuiInputBase-input': { fontSize: 11, py: 0.4 } }}
          >
            <MenuItem value="auto">
              {i18n.t("editor:EditorApiConfigPanel.s_2", {
                p0: effective === "static"
                  ? i18n.t("editor:EditorApiConfigPanel.s_3")
                  : i18n.t("editor:EditorApiConfigPanel.s_4"),
              })}
            </MenuItem>
            <MenuItem value="dynamic">{i18n.t("editor:EditorApiConfigPanel.s_5")}</MenuItem>
            <MenuItem value="static">{i18n.t("editor:EditorApiConfigPanel.s_6")}</MenuItem>
          </TextField>
          <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary", lineHeight: 1.5, flex: 1 }}>
            {source === "inferred"
              ? i18n.t("editor:EditorApiConfigPanel.s_7")
              : siteMode === "static"
                ? i18n.t("editor:EditorApiConfigPanel.s_8")
                : i18n.t("editor:EditorApiConfigPanel.s_9")}
            {i18n.t("editor:EditorApiConfigPanel.s_10")}
          </Typography>
        </Box>

        {/* L1 全局配置直达入口：独立窗口维护根地址 / 认证 / 多环境 / 重试 / 请求头 / 加载反馈。
            保存后 webcraft:api-config-updated 广播，SceneEditor 既有监听热重载 apiConfig。 */}
        <Button
          size="small"
          variant="outlined"
          startIcon={<SettingsIcon sx={{ fontSize: 14 }} />}
          onClick={() => {
            const sceneStore = useSceneStore.getState();
            const sceneId = sceneStore.activeSceneId;
            if (!sceneId) return;
            const scene = sceneStore.scenes.find((s) => s.id === sceneId);
            void openGlobalConfigWindow({ sceneId, sceneName: scene?.name });
          }}
          sx={{ alignSelf: "flex-start", textTransform: "none", fontSize: 11 }}
        >
          {i18n.t("editor:EditorApiConfigPanel.s_11")}
        </Button>

        {/* L2 接口定义：本站具体的 API（根地址已抽到 L1 全局配置） */}
        <ApiDefinitionSection />

        <Divider sx={{ my: 0.25 }} />

        {/* L3 组件绑定 + 字段映射 */}
        <ComponentApiSection componentId={componentId} onNavigateToEvent={onNavigateToEvent} />
      </Box>
    </Box>
  );
}
