import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import LockIcon from "@mui/icons-material/Lock";
import type { ComponentType } from "react";
import type { ComponentRendererProps } from "../../types/editor";
import { useEffectiveSiteMode } from "../panels/apiPanelShared";
import { STATIC_SITE_AUTH_DEGRADE_TEXT } from "../data/backendRequirement";

/**
 * 认证组件组 × 静态站的**画布预览层**降级门禁（与产物层 codegen 同口径）。
 *
 * 背景：静态站（siteMode=static，生效值——显式声明与自动识别同一推断函数）下，
 * 认证组件组整组停用。产物端各 codegen 已降级为停用态 + 说明条；此前画布预览层
 * 没有感知 —— 用户在画布上看到的是"可用"的登录表单，点一下还会真发请求，
 * 和发布产物完全两样。本 HOC 统一套在 8 个认证 renderer 外层：
 *   - 组件弱化呈现（半透明 + 灰度），交互被遮罩拦截（预览不误发请求）；
 *   - 中央胶囊如实标注"认证功能已停用"（与产物说明条同一文案常量）；
 *   - 遮罩层事件冒泡可达画布选中逻辑，组件仍可选中/移动/删改。
 * 动态站（dynamic/auto 推断 dynamic）零包装直通，无额外开销。
 */
export function withStaticSiteAuthGate<P extends ComponentRendererProps>(
  Renderer: ComponentType<P>,
): ComponentType<P> {
  return function StaticSiteAuthGate(props: P) {
    const { effective } = useEffectiveSiteMode();
    if (effective !== "static") return <Renderer {...props} />;
    return (
      <Box sx={{ position: "relative", width: "100%", height: "100%" }}>
        <Box
          sx={{
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            opacity: 0.4,
            filter: "grayscale(0.7)",
          }}
        >
          <Renderer {...props} />
        </Box>
        <Box
          title={STATIC_SITE_AUTH_DEGRADE_TEXT}
          sx={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            bgcolor: "rgba(245,158,11,0.10)",
            borderRadius: 1,
            overflow: "hidden",
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 0.5,
              px: 1,
              py: 0.4,
              borderRadius: 1.5,
              bgcolor: "rgba(255,255,255,0.92)",
              border: 1,
              borderColor: "warning.main",
              maxWidth: "92%",
            }}
          >
            <LockIcon sx={{ fontSize: 13, color: "warning.main" }} />
            <Typography sx={{ fontSize: 10.5, fontWeight: 600, color: "warning.main", whiteSpace: "nowrap" }}>
              {i18n.t(`editor:staticSiteAuthGate.t_1`)}
            </Typography>
          </Box>
        </Box>
      </Box>
    );
  };
}
