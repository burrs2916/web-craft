import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogActions from "@mui/material/DialogActions";
import Tooltip from "@mui/material/Tooltip";
import InputAdornment from "@mui/material/InputAdornment";
import Paper from "@mui/material/Paper";
import React, { useState, useCallback, useEffect, useRef } from "react";
import CloseIcon from "@mui/icons-material/Close";
import UploadIcon from "@mui/icons-material/Upload";
import DeleteIcon from "@mui/icons-material/Delete";
import SearchIcon from "@mui/icons-material/Search";
import VisibilityIcon from "@mui/icons-material/Visibility";
import ImageIcon from "@mui/icons-material/Image";
import VideoIcon from "@mui/icons-material/Videocam";
import RefreshIcon from "@mui/icons-material/Refresh";
import EditIcon from "@mui/icons-material/Edit";
import CheckIcon from "@mui/icons-material/Check";
import WarningIcon from "@mui/icons-material/Warning";
import { useEditorStore } from "../../store/editorStore";

import { AssetThumbnail, AssetPreviewDialog, formatFileSize, type AssetInfo } from "./assetPickerShared";

export type AssetPickerMode = "image" | "video";

interface AssetPickerProps {
  open: boolean;
  mode: AssetPickerMode;
  onClose: () => void;
  onSelect: (path: string) => void;
  currentValue?: string;
}
export function AssetPicker({ open, mode, onClose, onSelect, currentValue }: AssetPickerProps) {
  const [assets, setAssets] = useState<AssetInfo[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(currentValue || null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<AssetInfo | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [renamingAsset, setRenamingAsset] = useState<AssetInfo | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AssetInfo | null>(null);
  const [deleteBindings, setDeleteBindings] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const checkAssetBindings = useCallback((assetPath: string): string[] => {
    const bindings: string[] = [];
    const state = useEditorStore.getState();
    const bg = state.canvasConfig.background;

    if (mode === "image" && bg.type === "image" && bg.imageUrl === assetPath) {
      bindings.push(i18n.t("editor:AssetPicker.s_1"));
    }
    if (mode === "video" && bg.type === "video" && bg.videoUrl === assetPath) {
      bindings.push(i18n.t("editor:AssetPicker.s_2"));
    }

    for (const layer of state.layers) {
      if (layer.background) {
        if (mode === "image" && layer.background.type === "image" && layer.background.imageUrl === assetPath) {
          bindings.push(i18n.t(`editor:AssetPicker.t_3`, { p0: layer.name }));
        }
        if (mode === "video" && layer.background.type === "video" && layer.background.videoUrl === assetPath) {
          bindings.push(i18n.t(`editor:AssetPicker.t_4`, { p0: layer.name }));
        }
      }
    }

    for (const comp of state.components) {
      const config = comp.config || {};
      for (const [key, value] of Object.entries(config)) {
        if (typeof value === "string" && value === assetPath) {
          bindings.push(i18n.t(`editor:AssetPicker.t_5`, { p0: comp.name, p1: key }));
        }
      }
    }

    return bindings;
  }, [mode]);

  const cleanupAssetBindings = useCallback((assetPath: string) => {
    const state = useEditorStore.getState();
    const bg = state.canvasConfig.background;
    let bgChanged = false;
    const bgUpdates: Partial<typeof bg> = {};

    if (mode === "image" && bg.type === "image" && bg.imageUrl === assetPath) {
      bgUpdates.imageUrl = "";
      bgUpdates.type = "solid";
      bgUpdates.color = "#ffffff";
      bgChanged = true;
    }
    if (mode === "video" && bg.type === "video" && bg.videoUrl === assetPath) {
      bgUpdates.videoUrl = "";
      bgUpdates.type = "solid";
      bgUpdates.color = "#ffffff";
      bgChanged = true;
    }

    if (bgChanged) {
      state.setCanvasConfig({ background: { ...bg, ...bgUpdates } });
    }

    for (const layer of state.layers) {
      if (layer.background) {
        let layerBgChanged = false;
        const layerBgUpdates: Partial<typeof layer.background> = {};

        if (mode === "image" && layer.background.type === "image" && layer.background.imageUrl === assetPath) {
          layerBgUpdates.imageUrl = "";
          layerBgUpdates.type = "solid";
          layerBgUpdates.color = "#ffffff";
          layerBgChanged = true;
        }
        if (mode === "video" && layer.background.type === "video" && layer.background.videoUrl === assetPath) {
          layerBgUpdates.videoUrl = "";
          layerBgUpdates.type = "solid";
          layerBgUpdates.color = "#ffffff";
          layerBgChanged = true;
        }

        if (layerBgChanged) {
          state.updateLayer(layer.id, {
            background: { ...layer.background, ...layerBgUpdates },
          });
        }
      }
    }

    for (const comp of state.components) {
      const config = { ...comp.config };
      let compChanged = false;

      for (const [key, value] of Object.entries(config)) {
        if (typeof value === "string" && value === assetPath) {
          config[key] = "";
          compChanged = true;
        }
      }

      if (compChanged) {
        state.updateComponent(comp.id, { config });
      }
    }
  }, [mode]);

  const category = "backgrounds";
  const subcategory = mode === "image" ? "images" : "videos";

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const list = await invoke<AssetInfo[]>("list_assets", {
        category,
        subcategory,
      });
      setAssets(list);
    } catch (err) {
      console.warn("[AssetPicker] Failed to load assets:", err);
      setAssets([]);
    }
    setLoading(false);
  }, [mode]);

  useEffect(() => {
    if (open) {
      loadAssets();
      setSelectedPath(currentValue || null);
      setSearch("");
    }
  }, [open, mode, currentValue, loadAssets]);

  const handleUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const arrayBuffer = await file.arrayBuffer();
      const uint8 = new Uint8Array(arrayBuffer);
      const result = await invoke<AssetInfo>("save_asset", {
        category,
        subcategory,
        fileName: file.name,
        data: Array.from(uint8),
      });
      setAssets((prev) => [result, ...prev]);
      setSelectedPath(result.path);
    } catch (err) {
      console.error("[AssetPicker] Upload failed:", err);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [mode]);

  const handleDelete = useCallback((asset: AssetInfo) => {
    const bindings = checkAssetBindings(asset.path);
    if (bindings.length > 0) {
      setDeleteTarget(asset);
      setDeleteBindings(bindings);
      setDeleteConfirmOpen(true);
    } else {
      performDelete(asset.path);
    }
  }, [checkAssetBindings]);

  const performDelete = useCallback(async (path: string) => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("delete_asset", { filePath: path });
      setAssets((prev) => prev.filter((a) => a.path !== path));
      if (selectedPath === path) setSelectedPath(null);
    } catch (err) {
      console.error("[AssetPicker] Delete failed:", err);
    }
  }, [selectedPath]);

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteTarget) return;
    cleanupAssetBindings(deleteTarget.path);
    await performDelete(deleteTarget.path);
    setDeleteConfirmOpen(false);
    setDeleteTarget(null);
    setDeleteBindings([]);
  }, [deleteTarget, cleanupAssetBindings, performDelete]);

  const handleDeleteCancel = useCallback(() => {
    setDeleteConfirmOpen(false);
    setDeleteTarget(null);
    setDeleteBindings([]);
  }, []);

  const handleConfirm = useCallback(() => {
    if (selectedPath) {
      onSelect(selectedPath);
      onClose();
    }
  }, [selectedPath, onSelect, onClose]);

  const handleRename = useCallback(async () => {
    if (!renamingAsset || !renameValue.trim()) return;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const newPath = await invoke<string>("rename_asset", {
        filePath: renamingAsset.path,
        newName: renameValue.trim(),
      });
      setAssets((prev) =>
        prev.map((a) =>
          a.path === renamingAsset.path
            ? { ...a, name: renameValue.trim(), path: newPath }
            : a
        )
      );
      if (selectedPath === renamingAsset.path) {
        setSelectedPath(newPath);
      }
      setRenamingAsset(null);
      setRenameValue("");
    } catch (err) {
      console.error("[AssetPicker] Rename failed:", err);
    }
  }, [renamingAsset, renameValue, selectedPath]);

  const filteredAssets = assets.filter((a) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return a.name.toLowerCase().includes(q) || a.mime_type.toLowerCase().includes(q);
  });

  const selectedAsset = assets.find((a) => a.path === selectedPath);

  const acceptTypes = mode === "image" ? ".svg,.jpg,.jpeg,.png,.gif,.webp,.bmp,.ai,.eps,.psd,.tiff,.tif,image/*" : "video/*";
  const title = mode === "image" ? i18n.t("editor:AssetPicker.s_6") : i18n.t("editor:AssetPicker.s_7");
  const uploadLabel = mode === "image" ? i18n.t("editor:AssetPicker.s_8") : i18n.t("editor:AssetPicker.s_9");

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        maxWidth="sm"
        fullWidth
        slotProps={{
          paper: {
            sx: {
              height: "80vh",
              maxHeight: 700,
              display: "flex",
              flexDirection: "column",
              m: 2,
            },
          },
        }}
      >
        <DialogTitle
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            py: 1,
            px: 2,
            cursor: "move",
            borderBottom: 1,
            borderColor: "divider",
            flexShrink: 0,
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            {mode === "image" ? (
              <ImageIcon sx={{ fontSize: 18, color: "primary.main" }} />
            ) : (
              <VideoIcon sx={{ fontSize: 18, color: "primary.main" }} />
            )}
            <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }}>
              {title}
            </Typography>
          </Box>
          <IconButton size="small" onClick={onClose}>
            <CloseIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </DialogTitle>

        <DialogContent sx={{ p: 0, flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              px: 2,
              py: 1,
              borderBottom: 1,
              borderColor: "divider",
              flexShrink: 0,
            }}
          >
            <TextField
              size="small"
              placeholder={i18n.t("editor:AssetPicker.s_10")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              sx={{ flex: 1, "& .MuiInputBase-input": { fontSize: 12, py: 0.5 } }}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon sx={{ fontSize: 14, color: "text.secondary" }} />
                    </InputAdornment>
                  ),
                },
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept={acceptTypes}
              style={{ display: "none" }}
              onChange={handleUpload}
            />
            <Button
              size="small"
              variant="contained"
              startIcon={<UploadIcon sx={{ fontSize: 14 }} />}
              onClick={() => fileInputRef.current?.click()}
              sx={{ fontSize: 11, textTransform: "none", whiteSpace: "nowrap" }}
            >
              {uploadLabel}
            </Button>
            <Tooltip title={i18n.t("editor:AssetPicker.s_11")}>
              <IconButton size="small" onClick={loadAssets} disabled={loading}>
                <RefreshIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          </Box>

          <Box
            sx={{
              flex: 1,
              overflow: "auto",
              p: 1.5,
              "&::-webkit-scrollbar": { width: 4 },
              "&::-webkit-scrollbar-thumb": { borderRadius: 2 },
            }}
          >
            {loading && assets.length === 0 ? (
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}>
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {i18n.t(`editor:AssetPicker.t_19`)}
                </Typography>
              </Box>
            ) : filteredAssets.length === 0 ? (
              <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", gap: 1 }}>
                {mode === "image" ? (
                  <ImageIcon sx={{ fontSize: 40, color: "text.disabled", opacity: 0.3 }} />
                ) : (
                  <VideoIcon sx={{ fontSize: 40, color: "text.disabled", opacity: 0.3 }} />
                )}
                <Typography variant="caption" sx={{ color: "text.secondary" }}>
                  {search ? i18n.t("editor:AssetPicker.s_15") : i18n.t(`editor:AssetPicker.t_14`, { p0: mode === "image" ? i18n.t("editor:AssetPicker.s_12") : i18n.t("editor:AssetPicker.s_13") })}
                </Typography>
              </Box>
            ) : (
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(100px, 1fr))",
                  gap: 1,
                }}
              >
                {filteredAssets.map((asset) => (
                  <Box key={asset.path}>
                    <AssetThumbnail
                      asset={asset}
                      selected={selectedPath === asset.path}
                      onClick={() => setSelectedPath(asset.path)}
                    />
                    <Typography
                      variant="caption"
                      sx={{
                        fontSize: 9,
                        color: "text.secondary",
                        display: "block",
                        mt: 0.25,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        px: 0.25,
                      }}
                    >
                      {asset.name}
                    </Typography>
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        </DialogContent>

        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            px: 2,
            py: 1,
            borderTop: 1,
            borderColor: "divider",
            flexShrink: 0,
            backgroundColor: (theme) =>
              theme.palette.mode === "dark"
                ? "rgba(18,18,24,0.95)"
                : "rgba(248,248,252,0.95)",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, flex: 1, minWidth: 0 }}>
            {renamingAsset ? (
              <>
                <TextField
                  size="small"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleRename();
                    if (e.key === "Escape") { setRenamingAsset(null); setRenameValue(""); }
                  }}
                  sx={{ flex: 1, minWidth: 0, "& .MuiInputBase-input": { fontSize: 11, py: 0.5 } }}
                  autoFocus
                />
                <IconButton size="small" onClick={handleRename} sx={{ color: "primary.main" }}>
                  <CheckIcon sx={{ fontSize: 16 }} />
                </IconButton>
                <IconButton size="small" onClick={() => { setRenamingAsset(null); setRenameValue(""); }} sx={{ color: "text.disabled" }}>
                  <CloseIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </>
            ) : selectedAsset ? (
              <>
                <Typography
                  variant="caption"
                  sx={{
                    fontSize: 11,
                    color: "text.primary",
                    fontWeight: 500,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {i18n.t(`editor:AssetPicker.t_20`, { p0: selectedAsset.name })}
                </Typography>
                <Typography variant="caption" sx={{ fontSize: 9, color: "text.disabled", flexShrink: 0 }}>
                  ({formatFileSize(selectedAsset.size)})
                </Typography>
              </>
            ) : (
              <Typography variant="caption" sx={{ fontSize: 11, color: "text.disabled" }}>
                {i18n.t(`editor:AssetPicker.t_21`)}
              </Typography>
            )}
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexShrink: 0 }}>
            {selectedAsset && (
              <>
                <Tooltip title={i18n.t("editor:AssetPicker.s_16")}>
                  <IconButton
                    size="small"
                    onClick={() => {
                      setRenamingAsset(selectedAsset);
                      setRenameValue(selectedAsset.name);
                    }}
                  >
                    <EditIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
                <Tooltip title={i18n.t("editor:AssetPicker.s_17")}>
                  <IconButton
                    size="small"
                    onClick={() => {
                      setPreviewAsset(selectedAsset);
                      setPreviewOpen(true);
                    }}
                  >
                    <VisibilityIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
                <Tooltip title={i18n.t("editor:AssetPicker.s_18")}>
                  <IconButton
                    size="small"
                    onClick={() => handleDelete(selectedAsset)}
                    sx={{ color: "text.disabled", "&:hover": { color: "error.main" } }}
                  >
                    <DeleteIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              </>
            )}
            <Button
              size="small"
              variant="outlined"
              onClick={onClose}
              sx={{ fontSize: 11, textTransform: "none" }}
            >
              {i18n.t(`editor:AssetPicker.t_22`)}
            </Button>
            <Button
              size="small"
              variant="contained"
              disabled={!selectedPath}
              onClick={handleConfirm}
              sx={{ fontSize: 11, textTransform: "none" }}
            >
              {i18n.t(`editor:AssetPicker.t_23`)}
            </Button>
          </Box>
        </Box>
      </Dialog>

      <Dialog open={deleteConfirmOpen} onClose={handleDeleteCancel} maxWidth="xs" fullWidth>
        <DialogTitle
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            py: 1.5,
            px: 2,
          }}
        >
          <WarningIcon sx={{ fontSize: 20, color: "warning.main" }} />
          <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }}>
            {i18n.t(`editor:AssetPicker.t_24`)}
          </Typography>
        </DialogTitle>
        <DialogContent sx={{ px: 2, py: 1 }}>
          <DialogContentText sx={{ fontSize: 12, color: "text.primary", mb: 1.5 }}>
            {i18n.t(`editor:AssetPicker.t_25`, { p0: deleteTarget?.name })}
          </DialogContentText>
          <Paper
            variant="outlined"
            sx={{
              px: 1.5,
              py: 1,
              maxHeight: 160,
              overflow: "auto",
              "&::-webkit-scrollbar": { width: 4 },
              "&::-webkit-scrollbar-thumb": { borderRadius: 2 },
            }}
          >
            {deleteBindings.map((binding, idx) => (
              <Box
                key={idx}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.75,
                  py: 0.5,
                  borderBottom: idx < deleteBindings.length - 1 ? 1 : 0,
                  borderColor: "divider",
                }}
              >
                <Box
                  sx={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    backgroundColor: "warning.main",
                    flexShrink: 0,
                  }}
                />
                <Typography variant="caption" sx={{ fontSize: 11, color: "text.secondary" }}>
                  {binding}
                </Typography>
              </Box>
            ))}
          </Paper>
        </DialogContent>
        <DialogActions sx={{ px: 2, py: 1.5 }}>
          <Button size="small" onClick={handleDeleteCancel} sx={{ fontSize: 11, textTransform: "none" }}>
            {i18n.t(`editor:AssetPicker.t_26`)}
          </Button>
          <Button
            size="small"
            variant="contained"
            color="error"
            onClick={handleDeleteConfirm}
            sx={{ fontSize: 11, textTransform: "none" }}
          >
            {i18n.t(`editor:AssetPicker.t_27`)}
          </Button>
        </DialogActions>
      </Dialog>

      <AssetPreviewDialog
        asset={previewAsset}
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
      />
    </>
  );
}
