import i18n from "../../core/i18n";
import { useState, useMemo } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import CloseIcon from "@mui/icons-material/Close";
import VerticalSplitIcon from "@mui/icons-material/VerticalSplit";
import type { ComponentRendererProps } from "../../types/editor";

/** 抽屉数据结构 */
interface DrawerPane {
  id: string;
  name: string;
  title: string;
  content: string;
  bgColor?: string | null;
}

/** 表单字段结构 */
interface FormField {
  name: string;
  label: string;
  type: string;
  placeholder?: string;
  required?: boolean;
  options?: string[];
  dataBinding?: { source: string; field: string } | null;
}

const DEFAULT_DRAWERS: DrawerPane[] = [
  { id: "drawer-1", name: i18n.t("editor:DrawerRenderer.name_1"), title: i18n.t("editor:DrawerRenderer.title_2"), content: i18n.t("editor:DrawerRenderer.content_3"), bgColor: null },
];

const DEFAULT_FORM_FIELDS: FormField[] = [
  { name: "username", label: i18n.t("editor:DrawerRenderer.label_4"), type: "text", placeholder: i18n.t("editor:DrawerRenderer.placeholder_5"), required: true },
];

function parseFormFields(raw: string): FormField[] {
  const trimmed = String(raw).trim();
  if (!trimmed.startsWith("[")) return DEFAULT_FORM_FIELDS;
  try {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_FORM_FIELDS;
    return parsed
      .filter((f: Record<string, unknown>) => f && typeof f.name === "string")
      .map((f: Record<string, unknown>) => ({
        name: String(f.name ?? ""),
        label: String(f.label ?? ""),
        type: String(f.type ?? "text"),
        placeholder: f.placeholder ? String(f.placeholder) : undefined,
        required: f.required === true,
        options: Array.isArray(f.options) ? f.options.map(String) : undefined,
        dataBinding: f.dataBinding && typeof f.dataBinding === "object"
          ? { source: String((f.dataBinding as Record<string, unknown>).source ?? ""), field: String((f.dataBinding as Record<string, unknown>).field ?? "") }
          : null,
      }));
  } catch {
    return DEFAULT_FORM_FIELDS;
  }
}

function buttonStyleStr(bgColor: string): string {
  return [
    "display:inline-flex", "align-items:center", "justify-content:center",
    "padding:8px 20px", "border-radius:6px", "font-size:13px", "font-weight:500",
    "cursor:pointer", "border:none", "white-space:nowrap",
    `background:${bgColor}`, "color:#fff", "transition:opacity 0.15s",
  ].join(";");
}

/** 按方向计算 content 定位、尺寸、初始 transform 和动画 transition */
function getDirectionStyles(
  direction: string,
  drawerWidth: number,
  drawerHeight: number,
  animationEnabled: boolean,
  animationDuration: number,
): { position: Partial<React.CSSProperties>; initialTransform: string; openTransform: string; transition: string } {
  const dur = animationEnabled ? `${animationDuration}ms` : "0ms";
  const transition = `transform ${dur} ease, opacity ${dur} ease`;

  switch (direction) {
    case "left":
      return {
        position: { top: 0, left: 0, width: `${drawerWidth}px`, maxWidth: "100vw", height: "100%" },
        initialTransform: "translateX(-100%)",
        openTransform: "translateX(0)",
        transition,
      };
    case "top":
      return {
        position: { top: 0, left: 0, right: 0, width: "100%", height: `${drawerHeight}px`, maxHeight: "100vh" },
        initialTransform: "translateY(-100%)",
        openTransform: "translateY(0)",
        transition,
      };
    case "bottom":
      return {
        position: { bottom: 0, left: 0, right: 0, width: "100%", height: `${drawerHeight}px`, maxHeight: "100vh" },
        initialTransform: "translateY(100%)",
        openTransform: "translateY(0)",
        transition,
      };
    default: // right
      return {
        position: { top: 0, right: 0, width: `${drawerWidth}px`, maxWidth: "100vw", height: "100%" },
        initialTransform: "translateX(100%)",
        openTransform: "translateX(0)",
        transition,
      };
  }
}

/** 按方向计算圆角（只在与内容区相接的边保留 0） */
function getDirectionBorderRadius(direction: string, borderRadius: number): string {
  switch (direction) {
    case "left": return `0 ${borderRadius}px ${borderRadius}px 0`;
    case "top": return `0 0 ${borderRadius}px ${borderRadius}px`;
    case "bottom": return `${borderRadius}px ${borderRadius}px 0 0`;
    default: return `${borderRadius}px 0 0 ${borderRadius}px`;
  }
}

export function DrawerRenderer({ config, mode }: ComponentRendererProps) {
  const modalsRaw = (config.modals as string) ?? "";
  const drawers = useMemo<DrawerPane[]>(() => {
    const trimmed = String(modalsRaw).trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          const list = parsed
            .map((m: Record<string, unknown>) => ({
              id: String(m.id ?? ""),
              name: String(m.name ?? ""),
              title: String(m.title ?? ""),
              content: String(m.content ?? ""),
              bgColor: m.bgColor !== undefined ? String(m.bgColor) : null,
            }))
            .filter((m: DrawerPane) => m.id);
          if (list.length > 0) return list;
        }
      } catch { /* fall through */ }
    }
    return DEFAULT_DRAWERS;
  }, [modalsRaw]);

  const modalStyle = (config.modalStyle as string) ?? "info";
  const direction = (config.direction as string) ?? "right";
  const drawerWidth = (config.drawerWidth as number) ?? 380;
  const drawerHeight = (config.drawerHeight as number) ?? 400;
  const okText = (config.okText as string) ?? i18n.t("editor:DrawerRenderer.s_6");
  const cancelText = (config.cancelText as string) ?? i18n.t("editor:DrawerRenderer.s_7");
  const okButtonColor = (config.okButtonColor as string) ?? "#4f9eff";
  const cancelButtonColor = (config.cancelButtonColor as string) ?? "#666666";
  const formFields = useMemo(() => parseFormFields((config.formFields as string) ?? ""), [config.formFields]);

  const [previewId, setPreviewId] = useState<string>(drawers[0]?.id ?? "");
  const currentPreviewId = drawers.some((m) => m.id === previewId) ? previewId : drawers[0]?.id ?? "";

  const overlayColor = (config.overlayColor as string) ?? "rgba(0,0,0,0.6)";
  const overlayBlur = (config.overlayBlur as boolean) ?? false;
  const overlayBlurAmount = (config.overlayBlurAmount as number) ?? 4;
  const showCloseButton = (config.showCloseButton as boolean) ?? true;
  const animationEnabled = (config.animationEnabled as boolean) ?? true;
  const animationDuration = (config.animationDuration as number) ?? 300;

  const containerBg = (config.containerBg as string) ?? "rgba(40,40,60,0.95)";
  const containerColor = (config.containerColor as string) ?? "#ffffff";
  const titleColor = (config.titleColor as string) ?? "#ffffff";
  const titleFontSize = (config.titleFontSize as number) ?? 18;
  const contentColor = (config.contentColor as string) ?? "rgba(255,255,255,0.85)";
  const contentFontSize = (config.contentFontSize as number) ?? 14;
  const contentLineHeight = (config.contentLineHeight as number) ?? 1.6;
  const borderRadius = (config.borderRadius as number) ?? 12;
  const paddingX = (config.paddingX as number) ?? 24;
  const paddingY = (config.paddingY as number) ?? 24;

  const borderEnabled = (config.borderEnabled as boolean) ?? false;
  const borderColor = (config.borderColor as string) ?? "rgba(255,255,255,0.12)";
  const borderWidth = (config.borderWidth as number) ?? 1;
  const borderStyle = (config.borderStyle as string) ?? "solid";

  const shadowEnabled = (config.shadowEnabled as boolean) ?? true;
  const shadowBlur = (config.shadowBlur as number) ?? 40;
  const shadowColor = (config.shadowColor as string) ?? "rgba(0,0,0,0.5)";

  const finalShadow = shadowEnabled ? `0 0 ${shadowBlur}px ${shadowColor}` : "none";
  const finalBorder = borderEnabled ? `${borderWidth}px ${borderStyle} ${borderColor}` : "none";
  const dirBorderRadius = getDirectionBorderRadius(direction, borderRadius);

  const styleLabel = modalStyle === "confirm" ? i18n.t("editor:DrawerRenderer.s_8") : modalStyle === "form" ? i18n.t("editor:DrawerRenderer.s_9") : i18n.t("editor:DrawerRenderer.s_10");
  const dirLabel = direction === "left" ? i18n.t("editor:DrawerRenderer.s_11") : direction === "top" ? i18n.t("editor:DrawerRenderer.s_12") : direction === "bottom" ? i18n.t("editor:DrawerRenderer.s_13") : i18n.t("editor:DrawerRenderer.s_14");

  // ========================================================
  //  编辑模式 — 紧凑占位符
  // ========================================================
  if (mode === "edit") {
    const [showPreview, setShowPreview] = useState(false);
    const previewDrawer = drawers.find((m) => m.id === currentPreviewId) ?? drawers[0];

    if (!showPreview || !previewDrawer) {
      return (
        <Box
          onDoubleClick={(e) => { e.stopPropagation(); setShowPreview(true); }}
          sx={{
            width: "100%", height: "100%",
            display: "flex", flexDirection: "column",
            alignItems: "center", justifyContent: "center",
            gap: 0.75, cursor: "pointer",
            border: "2px dashed rgba(79,158,255,0.35)",
            borderRadius: "8px",
            bgcolor: "rgba(79,158,255,0.04)",
            transition: "all 0.2s",
            "&:hover": { borderColor: "primary.main", bgcolor: "rgba(79,158,255,0.08)" },
          }}
        >
          <VerticalSplitIcon sx={{ fontSize: 32, color: "rgba(79,158,255,0.5)" }} />
          <Box sx={{ display: "flex", gap: 0.5, alignItems: "center" }}>
            <Box sx={{ px: 1, py: 0.25, fontSize: 10, fontWeight: 600, color: "primary.main", bgcolor: "rgba(79,158,255,0.1)", borderRadius: "4px", whiteSpace: "nowrap" }}>
              {i18n.t(`editor:DrawerRenderer.t_26`, { p0: dirLabel })}
            </Box>
            <Box sx={{ px: 1, py: 0.25, fontSize: 10, fontWeight: 600, color: "secondary.main", bgcolor: "rgba(156,39,176,0.08)", borderRadius: "4px", whiteSpace: "nowrap" }}>
              {styleLabel}
            </Box>
            {drawers.length > 1 && (
              <Box sx={{ fontSize: 10, color: "text.secondary" }}>
                {i18n.t(`editor:DrawerRenderer.t_27`, { p0: drawers.length })}
              </Box>
            )}
          </Box>
          <Typography sx={{ fontSize: 11, color: "text.disabled", fontStyle: "italic" }}>
            {i18n.t(`editor:DrawerRenderer.t_28`)}
          </Typography>
        </Box>
      );
    }

    const drawerBg = previewDrawer.bgColor || containerBg;
    const dirStyles = getDirectionStyles(direction, drawerWidth, drawerHeight, animationEnabled, animationDuration);

    return (
      <Box sx={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, overflow: "auto", padding: "8px" }}>
        <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", justifyContent: "center", alignItems: "center" }}>
          <Box sx={{ px: 1, py: 0.25, fontSize: 10, fontWeight: 600, color: "primary.main", bgcolor: "rgba(79,158,255,0.1)", borderRadius: "4px", whiteSpace: "nowrap" }}>
            {i18n.t(`editor:DrawerRenderer.t_29`, { p0: dirLabel })}
          </Box>
          <Box sx={{ px: 1, py: 0.25, fontSize: 10, fontWeight: 600, color: "secondary.main", bgcolor: "rgba(156,39,176,0.08)", borderRadius: "4px", whiteSpace: "nowrap" }}>
            {styleLabel}
          </Box>
          {drawers.length > 1 && drawers.map((m) => (
            <Box key={m.id} onClick={(e) => { e.stopPropagation(); setPreviewId(m.id); }}
              sx={{ px: 1, py: 0.25, fontSize: 11, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap", borderRadius: "4px",
                color: m.id === currentPreviewId ? "#fff" : "text.secondary",
                backgroundColor: m.id === currentPreviewId ? "primary.main" : "transparent",
                "&:hover": { backgroundColor: "action.hover" }, transition: "all 0.2s" }}>
              {m.name || m.id}
            </Box>
          ))}
          <Box onClick={(e) => { e.stopPropagation(); setShowPreview(false); }}
            sx={{ px: 1, py: 0.25, fontSize: 11, cursor: "pointer", userSelect: "none", borderRadius: "4px",
              color: "text.secondary", "&:hover": { backgroundColor: "action.hover" } }}>
            {i18n.t(`editor:DrawerRenderer.t_30`)}
          </Box>
        </Box>

        <Box data-drawer-id={previewDrawer.id}
          sx={{
            ...dirStyles.position,
            position: "relative",
            backgroundColor: drawerBg, color: containerColor,
            borderRadius: `${dirBorderRadius}`, border: finalBorder,
            boxShadow: finalShadow, padding: `${paddingY}px ${paddingX}px`,
            display: "flex", flexDirection: "column", gap: 1.5, overflow: "auto",
            maxWidth: "100% !important", maxHeight: "400px !important",
          }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
            <Typography sx={{ fontSize: `${titleFontSize}px`, fontWeight: 600, color: titleColor }}>
              {previewDrawer.title || i18n.t("editor:DrawerRenderer.s_15")}
            </Typography>
            {showCloseButton && (
              <IconButton size="small" sx={{ color: "rgba(255,255,255,0.5)", flexShrink: 0 }}>
                <CloseIcon sx={{ fontSize: 18 }} />
              </IconButton>
            )}
          </Box>

          {modalStyle === "form" ? (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, flex: 1, overflowY: "auto" }}>
              {formFields.map((field) => (
                <Box key={field.name} sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                  <Typography sx={{ fontSize: 12.5, color: contentColor, fontWeight: 500 }}>
                    {field.label || field.name}{field.required ? " *" : ""}
                  </Typography>
                  {field.type === "textarea" ? (
                    <Box sx={{ height: 48, border: "1px solid rgba(255,255,255,0.15)", borderRadius: "4px", bgcolor: "rgba(255,255,255,0.03)" }} />
                  ) : field.type === "select" ? (
                    <Box sx={{ height: 32, border: "1px solid rgba(255,255,255,0.15)", borderRadius: "4px", bgcolor: "rgba(255,255,255,0.03)", display: "flex", alignItems: "center", px: 1 }}>
                      <Typography sx={{ fontSize: 12, color: "rgba(255,255,255,0.4)" }}>{field.placeholder || i18n.t("editor:DrawerRenderer.s_16")}</Typography>
                    </Box>
                  ) : field.type === "checkbox" ? (
                    <Box sx={{ width: 18, height: 18, border: "1px solid rgba(255,255,255,0.3)", borderRadius: "3px" }} />
                  ) : (
                    <Box sx={{ height: 32, border: "1px solid rgba(255,255,255,0.15)", borderRadius: "4px", bgcolor: "rgba(255,255,255,0.03)" }} />
                  )}
                </Box>
              ))}
            </Box>
          ) : (
            <Box sx={{ color: contentColor, fontSize: `${contentFontSize}px`, lineHeight: contentLineHeight, overflowY: "auto", flex: 1 }}>
              {previewDrawer.content || i18n.t("editor:DrawerRenderer.s_17")}
            </Box>
          )}

          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, flexShrink: 0, pt: 0.5 }}>
            {modalStyle !== "info" && (
              <Box sx={{ px: 2, py: 0.75, fontSize: 13, fontWeight: 500, borderRadius: "6px", cursor: "pointer", bgcolor: cancelButtonColor, color: "#fff", whiteSpace: "nowrap" }}>
                {cancelText}
              </Box>
            )}
            <Box sx={{ px: 2, py: 0.75, fontSize: 13, fontWeight: 500, borderRadius: "6px", cursor: "pointer", bgcolor: okButtonColor, color: "#fff", whiteSpace: "nowrap" }}>
              {modalStyle === "form" ? i18n.t("editor:DrawerRenderer.s_18") : okText}
            </Box>
          </Box>
        </Box>
      </Box>
    );
  }

  // ========================================================
  //  预览/发布模式 — 默认隐藏，点击触发，从四边滑动出现
  // ========================================================
  return (
    <>
      {drawers.map((drawer) => {
        const drawerBg = drawer.bgColor || containerBg;
        const dirStyles = getDirectionStyles(direction, drawerWidth, drawerHeight, animationEnabled, animationDuration);

        const overlayStyle: React.CSSProperties = {
          position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
          display: "none", zIndex: 10000,
          backgroundColor: overlayColor,
          ...(overlayBlur ? { backdropFilter: `blur(${overlayBlurAmount}px)` } : {}),
        };

        const contentStyle: React.CSSProperties = {
          position: "fixed",
          ...dirStyles.position,
          backgroundColor: drawerBg, color: containerColor,
          borderRadius: dirBorderRadius,
          border: finalBorder, boxShadow: finalShadow,
          padding: `${paddingY}px ${paddingX}px`,
          display: "none", flexDirection: "column", gap: "8px", overflow: "auto",
          zIndex: 10001,
          transform: dirStyles.initialTransform,
          transition: dirStyles.transition,
        };

        const formFieldsHTML = modalStyle === "form"
          ? formFields.map((field) => {
              const labelHTML = `<label style="font-size:12.5px;font-weight:500;color:${contentColor};margin-bottom:4px;display:block">${escapeHTML(field.label || field.name)}${field.required ? ' <span style="color:#f44">*</span>' : ""}</label>`;
              let inputHTML = "";
              if (field.type === "textarea") {
                inputHTML = `<textarea name="${escapeHTML(field.name)}" data-drawer-field placeholder="${escapeHTML(field.placeholder ?? "")}" style="width:100%;min-height:60px;padding:8px 10px;border-radius:4px;border:1px solid rgba(255,255,255,0.15);background:rgba(255,255,255,0.03);color:${containerColor};font-size:13px;resize:vertical;box-sizing:border-box"></textarea>`;
              } else if (field.type === "select") {
                const opts = (field.options ?? []).map((o) => `<option value="${escapeHTML(o)}">${escapeHTML(o)}</option>`).join("");
                inputHTML = i18n.t(`editor:DrawerRenderer.t_20`, { p0: escapeHTML(field.name), p1: containerColor, p2: escapeHTML(field.placeholder ?? i18n.t("editor:DrawerRenderer.s_19")), p3: opts });
              } else if (field.type === "checkbox") {
                inputHTML = `<input type="checkbox" name="${escapeHTML(field.name)}" data-drawer-field style="width:16px;height:16px;cursor:pointer" />`;
              } else {
                inputHTML = `<input type="${escapeHTML(field.type)}" name="${escapeHTML(field.name)}" data-drawer-field placeholder="${escapeHTML(field.placeholder ?? "")}" style="width:100%;height:34px;padding:0 10px;border-radius:4px;border:1px solid rgba(255,255,255,0.15);background:rgba(255,255,255,0.03);color:${containerColor};font-size:13px;box-sizing:border-box" />`;
              }
              return `<div style="display:flex;flex-direction:column;margin-bottom:12px">${labelHTML}${inputHTML}</div>`;
            }).join("")
          : "";

        const bodyHTML = modalStyle === "form"
          ? `<div style="flex:1;overflow-y:auto">${formFieldsHTML}</div>`
          : i18n.t(`editor:DrawerRenderer.t_22`, { p0: contentColor, p1: contentFontSize, p2: contentLineHeight, p3: escapeHTML(drawer.content || i18n.t("editor:DrawerRenderer.s_21")) });

        const cancelButton = modalStyle !== "info"
          ? `<button data-drawer-close data-drawer-action="cancel" style="${buttonStyleStr(cancelButtonColor)}">${escapeHTML(cancelText)}</button>`
          : "";
        const okButtonLabel = modalStyle === "form" ? i18n.t("editor:DrawerRenderer.s_23") : okText;
        const okAction = modalStyle === "form" ? "submit" : "ok";
        const okButton = `<button data-drawer-close data-drawer-action="${okAction}" style="${buttonStyleStr(okButtonColor)}">${escapeHTML(okButtonLabel)}</button>`;
        const buttonsHTML = `<div style="display:flex;justify-content:flex-end;gap:8px;flex-shrink:0;padding-top:4px">${cancelButton}${okButton}</div>`;

        const closeHTML = showCloseButton
          ? `<div data-drawer-close style="cursor:pointer;color:rgba(255,255,255,0.5);flex-shrink:0;padding:4px;border-radius:4px;display:flex;align-items:center" onmouseover="this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.background='transparent'"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></div>`
          : "";
        const titleHTML = i18n.t(`editor:DrawerRenderer.t_25`, { p0: titleFontSize, p1: titleColor, p2: escapeHTML(drawer.title || i18n.t("editor:DrawerRenderer.s_24")), p3: closeHTML });

        return (
          <Box key={drawer.id} data-drawer-id={drawer.id} data-drawer-open="false" data-drawer-style={modalStyle} data-drawer-direction={direction} style={{ display: "contents" }}>
            <Box data-drawer-overlay style={overlayStyle} />
            <Box data-drawer-content style={contentStyle} dangerouslySetInnerHTML={{ __html: titleHTML + bodyHTML + buttonsHTML }} />
          </Box>
        );
      })}
    </>
  );
}

function escapeHTML(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
