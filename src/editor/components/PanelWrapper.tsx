import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import { ReactNode, useState } from "react";
import { PanelResizeHandle } from "./PanelResizeHandle";

interface PanelWrapperProps {
  collapsed: boolean;
  onToggle: () => void;
  width: number;
  position?: "left" | "right";
  children: ReactNode;
  borderSide?: "left" | "right";
  /** 传入则渲染拖拽把手，允许鼠标手动调节宽度；不传则维持固定宽度旧行为 */
  onWidthChange?: (w: number) => void;
  minWidth?: number;
  maxWidth?: number;
  onResizeEnd?: () => void;
}

export function PanelWrapper({
  collapsed,
  onToggle,
  width,
  position = "left",
  children,
  borderSide = "right",
  onWidthChange,
  minWidth = 200,
  maxWidth = 480,
  onResizeEnd,
}: PanelWrapperProps) {
  // 拖拽中关掉 width 过渡，否则 0.2s 过渡会让连续跟手的宽度变化发飘
  const [resizing, setResizing] = useState(false);

  return (
    <Box
      sx={{
        width: collapsed ? 40 : width,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        borderRight: borderSide === "right" && !collapsed ? 1 : 0,
        borderLeft: borderSide === "left" && !collapsed ? 1 : 0,
        borderColor: "divider",
        transition: resizing ? "none" : "width 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
        position: "relative",
        backgroundColor: (theme) =>
          theme.palette.mode === "dark"
            ? "rgba(18, 18, 24, 0.6)"
            : "rgba(250, 250, 252, 0.8)",
      }}
    >
      {collapsed ? (
        <Box
          sx={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            pt: 1,
            gap: 0.5,
          }}
        >
          <Tooltip title={i18n.t("editor:PanelWrapper.s_1")} placement={position === "left" ? "right" : "left"}>
            <IconButton
              size="small"
              onClick={onToggle}
              sx={{
                width: 28,
                height: 28,
                borderRadius: 1,
                "&:hover": {
                  backgroundColor: (theme) =>
                    theme.palette.mode === "dark"
                      ? "rgba(255,255,255,0.08)"
                      : "rgba(0,0,0,0.06)",
                },
              }}
            >
              {position === "left" ? (
                <ChevronRightIcon sx={{ fontSize: 16 }} />
              ) : (
                <ChevronLeftIcon sx={{ fontSize: 16 }} />
              )}
            </IconButton>
          </Tooltip>
        </Box>
      ) : (
        <>
          {children}
          <Tooltip title={i18n.t("editor:PanelWrapper.s_2")} placement={position === "left" ? "right" : "left"}>
            <IconButton
              size="small"
              onClick={onToggle}
              sx={{
                position: "absolute",
                // 与 collapsed 态窄条里的「展开」按钮同尺寸（28×28 / 图标 16）：
                // 两个态切换时按钮大小零跳动，只有位置随面板收纳而移动。
                top: 8,
                right: position === "left" ? 4 : "auto",
                left: position === "right" ? 4 : "auto",
                width: 28,
                height: 28,
                borderRadius: 1,
                zIndex: 10,
                opacity: 0.45,
                transition: "opacity 0.2s, background-color 0.2s",
                "&:hover": {
                  opacity: 1,
                  backgroundColor: (theme) =>
                    theme.palette.mode === "dark"
                      ? "rgba(255,255,255,0.12)"
                      : "rgba(0,0,0,0.08)",
                },
              }}
            >
              {position === "left" ? (
                <ChevronLeftIcon sx={{ fontSize: 16 }} />
              ) : (
                <ChevronRightIcon sx={{ fontSize: 16 }} />
              )}
            </IconButton>
          </Tooltip>
          {onWidthChange && (
            <PanelResizeHandle
              edge={position === "left" ? "right" : "left"}
              width={width}
              minWidth={minWidth}
              maxWidth={maxWidth}
              onWidthChange={onWidthChange}
              onResizeEnd={onResizeEnd}
              onDragStart={() => setResizing(true)}
              onDragEnd={() => setResizing(false)}
            />
          )}
        </>
      )}
    </Box>
  );
}
