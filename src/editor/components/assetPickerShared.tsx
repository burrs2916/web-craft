// AssetPicker 拆分：资产缩略图 + 预览对话框 + 工具函数（内部组件，仅主文件消费）。
import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import IconButton from "@mui/material/IconButton";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import CloseIcon from "@mui/icons-material/Close";
import ImageIcon from "@mui/icons-material/Image";
import VideoIcon from "@mui/icons-material/Videocam";
import { useState, useEffect } from "react";

export interface AssetInfo {
  name: string;
  path: string;
  size: number;
  modified: string;
  mime_type: string;
  thumbnail: string | null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AssetThumbnail({
  asset,
  selected,
  onClick,
}: {
  asset: AssetInfo;
  selected: boolean;
  onClick: () => void;
}) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const loadThumbnail = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const url = await invoke<string>("get_asset_thumbnail", {
          filePath: asset.path,
          maxSize: 200,
        });
        if (!cancelled) setThumbUrl(url);
      } catch {
        if (!cancelled) setThumbUrl(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadThumbnail();
    return () => { cancelled = true; };
  }, [asset.path]);

  const isVideo = asset.mime_type.startsWith("video/");

  return (
    <Box
      onClick={onClick}
      sx={{
        position: "relative",
        borderRadius: 1,
        overflow: "hidden",
        cursor: "pointer",
        border: 2,
        borderColor: selected ? "primary.main" : "transparent",
        transition: "all 0.15s",
        aspectRatio: "4/3",
        backgroundColor: (theme) =>
          theme.palette.mode === "dark"
            ? "rgba(255,255,255,0.04)"
            : "rgba(0,0,0,0.03)",
        "&:hover": {
          borderColor: selected ? "primary.main" : "primary.light",
          transform: "scale(1.02)",
        },
      }}
    >
      {loading && (
        <Box
          sx={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Typography variant="caption" sx={{ color: "text.disabled", fontSize: 9 }}>
            {i18n.t(`editor:assetPickerShared.t_1`)}
          </Typography>
        </Box>
      )}

      {thumbUrl ? (
        <Box
          component="img"
          src={thumbUrl}
          sx={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: loading ? "none" : "block",
          }}
          onLoad={() => setLoading(false)}
        />
      ) : !loading ? (
        <Box
          sx={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 0.5,
          }}
        >
          {isVideo ? (
            <VideoIcon sx={{ fontSize: 24, color: "text.disabled" }} />
          ) : (
            <ImageIcon sx={{ fontSize: 24, color: "text.disabled" }} />
          )}
          <Typography
            variant="caption"
            sx={{
              fontSize: 8,
              color: "text.disabled",
              textAlign: "center",
              px: 0.5,
              lineHeight: 1.2,
              overflow: "hidden",
              textOverflow: "ellipsis",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
            }}
          >
            {asset.name}
          </Typography>
        </Box>
      ) : null}

      {selected && (
        <Box
          sx={{
            position: "absolute",
            top: 4,
            right: 4,
            width: 18,
            height: 18,
            borderRadius: "50%",
            backgroundColor: "primary.main",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#fff",
            fontSize: 11,
            fontWeight: 700,
          }}
        >
          ✓
        </Box>
      )}

      {isVideo && (
        <Box
          sx={{
            position: "absolute",
            bottom: 4,
            left: 4,
            px: 0.5,
            borderRadius: 0.25,
            backgroundColor: "rgba(0,0,0,0.6)",
          }}
        >
          <Typography variant="caption" sx={{ fontSize: 8, color: "#fff" }}>
            VIDEO
          </Typography>
        </Box>
      )}
    </Box>
  );
}

export function AssetPreviewDialog({
  asset,
  open,
  onClose,
}: {
  asset: AssetInfo | null;
  open: boolean;
  onClose: () => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !asset) return;
    let cancelled = false;
    const loadPreview = async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const url = await invoke<string>("read_file_as_data_url", {
          filePath: asset.path,
        });
        if (!cancelled) setPreviewUrl(url);
      } catch {
        if (!cancelled) setPreviewUrl(null);
      }
    };
    loadPreview();
    return () => { cancelled = true; };
  }, [open, asset]);

  if (!asset) return null;

  const isVideo = asset.mime_type.startsWith("video/");

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          py: 1,
          px: 2,
          cursor: "move",
        }}
      >
        <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 13 }}>
          {i18n.t(`editor:assetPickerShared.t_2`, { p0: asset.name })}
        </Typography>
        <IconButton size="small" onClick={onClose}>
          <CloseIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </DialogTitle>
      <DialogContent sx={{ p: 2 }}>
        <Box
          sx={{
            width: "100%",
            minHeight: 300,
            maxHeight: 500,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 1,
            overflow: "hidden",
            backgroundColor: (theme) =>
              theme.palette.mode === "dark" ? "rgba(0,0,0,0.3)" : "rgba(0,0,0,0.05)",
          }}
        >
          {previewUrl ? (
            isVideo ? (
              <video
                src={previewUrl}
                controls
                autoPlay
                muted
                style={{ maxWidth: "100%", maxHeight: 480 }}
              />
            ) : (
              <Box
                component="img"
                src={previewUrl}
                sx={{ maxWidth: "100%", maxHeight: 480, objectFit: "contain" }}
              />
            )
          ) : (
            <Typography variant="caption" sx={{ color: "text.disabled" }}>
              {i18n.t(`editor:assetPickerShared.t_3`)}
            </Typography>
          )}
        </Box>
        <Box sx={{ mt: 1.5, display: "flex", gap: 2, flexWrap: "wrap" }}>
          <Typography variant="caption" sx={{ color: "text.secondary", fontSize: 11 }}>
            {i18n.t(`editor:assetPickerShared.t_4`, { p0: asset.name })}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary", fontSize: 11 }}>
            {i18n.t(`editor:assetPickerShared.t_5`, { p0: formatFileSize(asset.size) })}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary", fontSize: 11 }}>
            {i18n.t(`editor:assetPickerShared.t_6`, { p0: asset.mime_type })}
          </Typography>
          <Typography variant="caption" sx={{ color: "text.secondary", fontSize: 11 }}>
            {i18n.t(`editor:assetPickerShared.t_7`, { p0: asset.modified })}
          </Typography>
        </Box>
      </DialogContent>
    </Dialog>
  );
}
