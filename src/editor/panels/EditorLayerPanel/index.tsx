import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Divider from "@mui/material/Divider";
import AddIcon from "@mui/icons-material/Add";
import DriveFileMoveOutlinedIcon from "@mui/icons-material/DriveFileMoveOutlined";
import { useLayerPanelState } from "./useLayerPanelState";
import { NewFolderIcon } from "./NewFolderIcon";
import { LayerItem } from "./LayerItem";
import { LayerInspector } from "./LayerInspector";
import { LayerContextMenu } from "./LayerContextMenu";
import i18n from "../../../core/i18n";

/**
 * 图层面板：图层树（含组件树）、选中图层属性面板、右键菜单。
 *
 * 拆分说明：常量见 `constants.ts`，图标见 `NewFolderIcon.tsx`，
 * 树节点见 `ComponentItem.tsx` / `LayerItem.tsx`，
 * 状态与交互逻辑见 `useLayerPanelState.ts`，
 * 属性面板与右键菜单见 `LayerInspector.tsx` / `LayerContextMenu.tsx`。
 */
export function EditorLayerPanelContent() {
  const st = useLayerPanelState();
  const {
    rootLayers,
    layerMap,
    components,
    selection,
    selectedLayerId,
    editingLayerId,
    editValue,
    setEditValue,
    dragOverLayerId,
    dragOverPosition,
    toggleLayerExpanded,
    toggleLayerVisibility,
    toggleLayerLock,
    selectComponent,
    setHoveredComponent,
    removeComponent,
    toggleComponentVisibility,
    handleAddLayer,
    handleAddGroup,
    handleLayerClick,
    handleLayerDoubleClick,
    handleContextMenu,
    handleEditBlur,
    handleEditKeyDown,
    handleDragStart,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleDragEnd,
    handleComponentContextMenu,
    handleComponentMenuClose,
    moveComponentToLayer,
    componentMenu,
    layers,
  } = st;

  return (
    <Box
      sx={{
        width: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        height: "100%",
      }}
    >
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          px: 1,
          py: 0.5,
          borderBottom: 1,
          borderColor: "divider",
          flexShrink: 0,
        }}
      >
        <Typography
          variant="caption"
          sx={{ fontWeight: 600, color: "text.secondary", fontSize: 11 }}
        >
          {i18n.t("editor:EditorLayerPanel.s_1")}
        </Typography>
        <Box sx={{ display: "flex", gap: 0 }}>
          <Tooltip title={i18n.t("editor:EditorLayerPanel.s_2")}>
            <IconButton size="small" onClick={handleAddLayer} sx={{ p: 0.25 }}>
              <AddIcon sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title={i18n.t("editor:EditorLayerPanel.s_3")}>
            <IconButton size="small" onClick={handleAddGroup} sx={{ p: 0.25 }}>
              <NewFolderIcon fontSize={14} />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      <Box
        sx={{
          flex: 1,
          overflow: "auto",
          py: 0.25,
          minHeight: 0,
          "&::-webkit-scrollbar": { width: 4 },
          "&::-webkit-scrollbar-thumb": {
            backgroundColor: "rgba(128,128,128,0.2)",
            borderRadius: 2,
          },
        }}
      >
        {rootLayers.length === 0 ? (
          <Box sx={{ p: 2, textAlign: "center" }}>
            <Typography variant="caption" color="text.secondary" sx={{ opacity: 0.5 }}>
              {i18n.t("editor:EditorLayerPanel.s_4")}
            </Typography>
          </Box>
        ) : (
          rootLayers.map((layer) => (
            <LayerItem
              key={layer.id}
              layer={layer}
              depth={0}
              selectedLayerId={selectedLayerId}
              dragOverLayerId={dragOverLayerId}
              dragOverPosition={dragOverPosition}
              onLayerClick={handleLayerClick}
              onLayerDoubleClick={handleLayerDoubleClick}
              onContextMenu={handleContextMenu}
              onToggleExpand={toggleLayerExpanded}
              onToggleVisibility={toggleLayerVisibility}
              onToggleLock={toggleLayerLock}
              onDragStart={handleDragStart}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onDragEnd={handleDragEnd}
              editingLayerId={editingLayerId}
              editValue={editValue}
              onEditChange={setEditValue}
              onEditBlur={handleEditBlur}
              onEditKeyDown={handleEditKeyDown}
              layerMap={layerMap}
              components={components}
              selection={selection}
              selectComponent={selectComponent}
              setHoveredComponent={setHoveredComponent}
              removeComponent={removeComponent}
              toggleComponentVisibility={toggleComponentVisibility}
              onComponentContextMenu={handleComponentContextMenu}
            />
          ))
        )}
      </Box>

      <LayerInspector st={st} />

      <LayerContextMenu st={st} />

      {/* 组件右键菜单：移动到图层（存量错绑组件的手动迁移入口） */}
      <Menu
        open={componentMenu !== null}
        onClose={handleComponentMenuClose}
        anchorReference="anchorPosition"
        anchorPosition={
          componentMenu ? { top: componentMenu.y, left: componentMenu.x } : undefined
        }
      >
        <MenuItem disabled sx={{ fontSize: 11, opacity: 0.7 }}>
          {i18n.t("editor:EditorLayerPanel.s_5")}
        </MenuItem>
        <Divider sx={{ my: 0.25 }} />
        {(() => {
          const comp = components.find((c) => c.id === componentMenu?.compId);
          const targets = layers.filter(
            (l) => l.type === "layer" && l.id !== comp?.layerId,
          );
          if (!comp || targets.length === 0) {
            return (
              <MenuItem disabled sx={{ fontSize: 11 }}>
                {i18n.t("editor:EditorLayerPanel.s_6")}
              </MenuItem>
            );
          }
          return targets.map((l) => (
            <MenuItem
              key={l.id}
              dense
              onClick={() => {
                moveComponentToLayer(l.id);
                handleComponentMenuClose();
              }}
            >
              <ListItemIcon sx={{ minWidth: 28 }}>
                <DriveFileMoveOutlinedIcon sx={{ fontSize: 15 }} />
              </ListItemIcon>
              <ListItemText
                primary={l.name}
                slotProps={{ primary: { sx: { fontSize: 12 } } }}
              />
            </MenuItem>
          ));
        })()}
      </Menu>
    </Box>
  );
}

export function EditorLayerPanel(_props: { collapsed: boolean; onToggle: () => void }) {
  return (
    <EditorLayerPanelContent />
  );
}