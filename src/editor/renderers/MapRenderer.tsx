import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import PublicIcon from "@mui/icons-material/Public";
import type { ComponentRendererProps } from "../../types/editor";

export function MapRenderer({ config }: ComponentRendererProps) {
  const mapType = (config.mapType as string) || "tile";
  const zoom = (config.zoom as number) || 10;

  const mapLabel =
    mapType === "3d"
      ? i18n.t("editor:MapRenderer.s_1")
      : mapType === "cad"
        ? i18n.t("editor:MapRenderer.s_2")
        : i18n.t("editor:MapRenderer.s_3");

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "rgba(0,20,40,0.6)",
        borderRadius: 1,
        border: "1px solid rgba(255,152,0,0.3)",
        position: "relative",
        overflow: "hidden",
        gap: 1,
      }}
    >
      <Box
        sx={{
          position: "absolute",
          inset: 0,
          backgroundImage: `
            linear-gradient(0deg, rgba(255,152,0,0.03) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255,152,0,0.03) 1px, transparent 1px)
          `,
          backgroundSize: "40px 40px",
          pointerEvents: "none",
        }}
      />
      <PublicIcon sx={{ fontSize: 36, color: "rgba(255,152,0,0.4)" }} />
      <Typography variant="body2" sx={{ color: "rgba(255,255,255,0.6)", fontWeight: 500 }}>
        {mapLabel}
      </Typography>
      <Typography variant="caption" sx={{ color: "rgba(255,152,0,0.5)" }}>
        {i18n.t(`editor:MapRenderer.t_4`)}
      </Typography>
      <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.3)" }}>
        {i18n.t(`editor:MapRenderer.t_5`, { p0: zoom })}
      </Typography>
    </Box>
  );
}
