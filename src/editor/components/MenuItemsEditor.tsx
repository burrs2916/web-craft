import i18n from "../../core/i18n";
import { useMemo, useState, useCallback, useEffect } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Select from "@mui/material/Select";
import MuiMenuItem from "@mui/material/MenuItem";
import Switch from "@mui/material/Switch";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Collapse from "@mui/material/Collapse";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import LinkIcon from "@mui/icons-material/Link";
import CloseIcon from "@mui/icons-material/Close";
import Divider from "@mui/material/Divider";

import { useEditorStore } from "../../store/editorStore";
import { useIconStore } from "../../store/iconStore";
import { IconTriggerRow } from "./IconTriggerRow";
import { resolveIcon } from "../plugins";
import { FormLabel, SectionTitle } from "./MenuItemFormParts";
import {
  parseMenuItems,
  serializeMenuItems,
  collectLinkTargets,
  LINK_TYPE_LABELS,
  type MenuItem,
  type MenuLinkType,
} from "../utils/menuItems";

interface MenuItemsEditorProps {
  value: string;
  onChange: (serialized: string) => void;
  activeKey?: string;
  onActiveKeyChange?: (key: string) => void;
  nested?: boolean;
}

function mapTree(items: MenuItem[], fn: (item: MenuItem) => MenuItem, key: string): MenuItem[] {  const path = key.split("-").map(Number);
  const walk = (list: MenuItem[], depth: number): MenuItem[] =>
    list.map((item, i) => {
      if (i !== path[depth]) return item;
      if (depth === path.length - 1) return fn(item);
      return { ...item, children: walk(item.children ?? [], depth + 1) };
    });
  return walk(items, 0);
}

function findItem(items: MenuItem[], key: string): MenuItem | undefined {
  const path = key.split("-").map(Number);
  let list = items;
  let item: MenuItem | undefined;
  for (const idx of path) {
    item = list[idx];
    if (!item) return undefined;
    list = item.children ?? [];
  }
  return item;
}


function ColorField({
  value, onChange, placeholder, onClear,
}: {
  value?: string;
  onChange: (v: string | undefined) => void;
  placeholder?: string;
  onClear?: () => void;
}) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flex: 1 }}>
      <input
        type="color"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        style={{ width: 32, height: 24, border: "1px solid #ccc", borderRadius: 4, cursor: "pointer", padding: 0, background: "none" }}
      />
      <TextField
        size="small" fullWidth
        placeholder={placeholder}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }}
      />
      {value && onClear && (
        <Tooltip title={i18n.t("editor:MenuItemsEditor.s_1")}>
          <IconButton size="small" onClick={onClear} sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "error.main" } }}>
            <CloseIcon sx={{ fontSize: 13 }} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );
}

export function MenuItemsEditor({
  value, onChange, activeKey, onActiveKeyChange, nested = true,
}: MenuItemsEditorProps) {
  const views = useEditorStore((s) => s.views);
  const components = useEditorStore((s) => s.components);
  const customIcons = useIconStore((s) => s.icons);
  const iconsLoaded = useIconStore((s) => s.loaded);
  const iconsLoading = useIconStore((s) => s.loading);
  const fetchIcons = useIconStore((s) => s.fetchAll);

  useEffect(() => {
    if (!iconsLoaded && !iconsLoading) fetchIcons().catch(() => {});
  }, [iconsLoaded, iconsLoading, fetchIcons]);

  const items = useMemo(() => parseMenuItems(value), [value]);
  const customNames = useMemo(
    () => Object.fromEntries(customIcons.map((i) => [i.id, i.name])),
    [customIcons],
  );

  // pane/modal/drawer 可选目标（解析逻辑单源在 menuItems.collectLinkTargets，
  // 与 TreeListEditor 的树节点链接区共用）
  const linkTargets = useMemo(() => collectLinkTargets(components), [components]);
  const availablePanes = linkTargets.panes;
  const availableModals = linkTargets.modals;
  const availableDrawers = linkTargets.drawers;

  const [editingKey, setEditingKey] = useState<string | null>(null);
  
  const commit = useCallback((next: MenuItem[]) => {
    onChange(serializeMenuItems(next));
  }, [onChange]);

  const updateItem = useCallback((key: string, patch: Partial<MenuItem>) => {
    commit(mapTree(parseMenuItems(value), (item) => ({ ...item, ...patch }), key));
  }, [value, commit]);

  const removeItem = useCallback((key: string) => {
    const parentKey = key.includes("-") ? key.slice(0, key.lastIndexOf("-")) : null;
    const parsed = parseMenuItems(value);
    const path = key.split("-").map(Number);
    const last = path[path.length - 1];
    if (parentKey === null) {
      parsed.splice(last, 1);
    } else {
      const parent = findItem(parsed, parentKey);
      if (parent?.children) {
        parent.children.splice(last, 1);
        if (parent.children.length === 0) delete parent.children;
      }
    }
    commit(parsed);
    if (editingKey === key) setEditingKey(null);
  }, [value, commit, editingKey]);

  const addItem = useCallback((parentKey: string | null, isDividerItem = false) => {
    const parsed = parseMenuItems(value);
    const item: MenuItem = isDividerItem
      ? { label: "", linkType: "none", isDivider: true }
      : { label: i18n.t("editor:MenuItemsEditor.label_2"), linkType: "none" };
    if (parentKey === null) {
      parsed.push(item);
      commit(parsed);
      setEditingKey(String(parsed.length - 1));
    } else {
      const parent = findItem(parsed, parentKey);
      if (parent) {
        if (!parent.children) parent.children = [];
        parent.children.push(item);
        commit(parsed);
        setEditingKey(`${parentKey}-${parent.children.length - 1}`);
      }
    }
  }, [value, commit]);

  const moveItem = useCallback((key: string, dir: -1 | 1) => {
    const parsed = parseMenuItems(value);
    const parentKey = key.includes("-") ? key.slice(0, key.lastIndexOf("-")) : null;
    const path = key.split("-").map(Number);
    const last = path[path.length - 1];
    const list = parentKey === null ? parsed : findItem(parsed, parentKey)?.children;
    if (!list) return;
    const target = last + dir;
    if (target < 0 || target >= list.length) return;
    [list[last], list[target]] = [list[target], list[last]];
    commit(parsed);
  }, [value, commit]);

  const toggleActive = useCallback((key: string) => {
    if (!onActiveKeyChange) return;
    onActiveKeyChange(activeKey === key ? "" : key);
  }, [activeKey, onActiveKeyChange]);

  const renderRow = (item: MenuItem, key: string, depth: number, ancestorLast: boolean[], isLast: boolean) => {
    const isEditing = editingKey === key;
    const isActive = activeKey === key;

    // 分割符项特殊渲染
    if (item.isDivider) {
      return (
        <Box key={key}>
          <Box sx={{ display: "flex", alignItems: "stretch" }}>
            {ancestorLast.map((aLast, i) => (
              <Box key={`g${i}`} sx={{ width: 14, flexShrink: 0, borderLeft: aLast ? "none" : "1px solid", borderColor: "divider" }} />
            ))}
            {depth > 0 && <Box sx={{ width: 14, flexShrink: 0 }} />}
            <Box
              onClick={() => setEditingKey(isEditing ? null : key)}
              sx={{
                flex: 1, display: "flex", alignItems: "center", gap: 0.5,
                py: 0.25, pl: 0.5, pr: 0.5, borderRadius: 1, cursor: "pointer",
                backgroundColor: isEditing ? "action.selected" : "transparent",
                "&:hover": { backgroundColor: "action.hover" },
              }}
            >
              <Divider sx={{ flex: 1 }} />
              {item.groupTitle && (
                <Typography sx={{ fontSize: 10, color: "text.disabled", fontStyle: "italic", whiteSpace: "nowrap" }}>
                  {item.groupTitle}
                </Typography>
              )}
              <Divider sx={{ flex: 1 }} />
              <Box sx={{ display: "flex", flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                <IconButton size="small" onClick={() => moveItem(key, -1)} sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "text.primary" } }}>
                  <ArrowUpwardIcon sx={{ fontSize: 13 }} />
                </IconButton>
                <IconButton size="small" onClick={() => moveItem(key, 1)} sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "text.primary" } }}>
                  <ArrowDownwardIcon sx={{ fontSize: 13 }} />
                </IconButton>
                <IconButton size="small" onClick={() => removeItem(key)} sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "error.main" } }}>
                  <DeleteIcon sx={{ fontSize: 14 }} />
                </IconButton>
              </Box>
            </Box>
          </Box>
          <Collapse in={isEditing} unmountOnExit>
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1, pt: 1, pr: 1, pb: 1, pl: (depth + 1) * 1.75 + 1, mt: 0.5, mb: 0.5, border: "1px solid", borderColor: "divider", borderRadius: 1 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <FormLabel>{i18n.t("editor:MenuItemsEditor.s_3")}</FormLabel>
                <TextField
                  size="small" fullWidth placeholder={i18n.t("editor:MenuItemsEditor.s_4")}
                  value={item.groupTitle ?? ""}
                  onChange={(e) => updateItem(key, { groupTitle: e.target.value || undefined })}
                  sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }}
                />
              </Box>
            </Box>
          </Collapse>
        </Box>
      );
    }

    const linkLabel = item.linkType && item.linkType !== "none"
      ? (item.linkType === "page"
        ? i18n.t(`editor:MenuItemsEditor.t_6`, { p0: views.find((v) => v.id === item.href)?.name ?? i18n.t("editor:MenuItemsEditor.s_5") })
        : item.linkType === "pane"
          ? i18n.t(`editor:MenuItemsEditor.t_8`, { p0: availablePanes.find((p) => p.id === item.href)?.name ?? item.href ?? i18n.t("editor:MenuItemsEditor.s_7") })
          : item.linkType === "modal"
            ? i18n.t(`editor:MenuItemsEditor.t_10`, { p0: availableModals.find((m) => m.id === item.href)?.name ?? item.href ?? i18n.t("editor:MenuItemsEditor.s_9") })
            : item.linkType === "drawer"
              ? i18n.t(`editor:MenuItemsEditor.t_12`, { p0: availableDrawers.find((d) => d.id === item.href)?.name ?? item.href ?? i18n.t("editor:MenuItemsEditor.s_11") })
              : item.linkType === "anchor"
              ? i18n.t(`editor:MenuItemsEditor.t_14`, { p0: item.href || i18n.t("editor:MenuItemsEditor.s_13") })
              : item.href || i18n.t("editor:MenuItemsEditor.s_15"))
      : null;
    const contentPad = depth === 0 ? 0 : (depth + 1) * 1.75;

    return (
      <Box key={key}>
        <Box sx={{ display: "flex", alignItems: "stretch" }}>
          {ancestorLast.map((aLast, i) => (
            <Box key={`g${i}`} sx={{ width: 14, flexShrink: 0, borderLeft: aLast ? "none" : "1px solid", borderColor: "divider" }} />
          ))}
          {depth > 0 && (
            <Box sx={{ width: 14, flexShrink: 0, position: "relative" }}>
              <Box sx={{ position: "absolute", left: 0, top: 0, height: "50%", borderLeft: "1px solid", borderColor: "divider" }} />
              {!isLast && <Box sx={{ position: "absolute", left: 0, top: "50%", bottom: 0, borderLeft: "1px solid", borderColor: "divider" }} />}
              <Box sx={{ position: "absolute", left: 0, top: "50%", width: 9, borderTop: "1px solid", borderColor: "divider" }} />
            </Box>
          )}

          {/* 行内容 */}
          <Box
            onClick={() => { setEditingKey(isEditing ? null : key); }}
            sx={{
              flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 0.5,
              py: 0.25, pl: 0.5, pr: 0.5, borderRadius: 1, cursor: "pointer",
              backgroundColor: isEditing ? "action.selected" : "transparent",
              "&:hover": { backgroundColor: "action.hover" },
            }}
          >
            {isActive && (
              <Tooltip title={i18n.t("editor:MenuItemsEditor.s_16")}>
                <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: "primary.main", flexShrink: 0 }} />
              </Tooltip>
            )}
            {item.icon && <Box sx={{ display: "inline-flex", flexShrink: 0 }}>{resolveIcon(item.icon, undefined, 14)}</Box>}
            <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: isActive ? 600 : 400, color: item.disabled ? "text.disabled" : "text.primary", textDecoration: item.disabled ? "line-through" : "none" }}>
              {item.label || i18n.t("editor:MenuItemsEditor.s_17")}
            </Typography>
            {/* 徽标指示器 */}
            {item.badge && (
              <Box sx={{
                px: 0.5, borderRadius: 99, fontSize: 9, fontWeight: 600, lineHeight: "14px",
                bgcolor: item.badgeBg ?? "error.main", color: item.badgeColor ?? "#fff",
                flexShrink: 0, maxWidth: 40, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}>
                {item.badge}
              </Box>
            )}
            {/* 快捷键指示器 */}
            {item.shortcut && (
              <Typography sx={{ fontSize: 9, color: "text.disabled", flexShrink: 0, px: 0.25, border: "1px solid", borderColor: "divider", borderRadius: 0.5, lineHeight: "14px" }}>
                {item.shortcut}
              </Typography>
            )}
            {linkLabel && (
              <Tooltip title={linkLabel}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.25, color: "primary.main", flexShrink: 0 }}>
                  <LinkIcon sx={{ fontSize: 12 }} />
                  <Typography noWrap sx={{ fontSize: 10, maxWidth: 70 }}>{linkLabel}</Typography>
                </Box>
              </Tooltip>
            )}
            <Box sx={{ display: "flex", alignItems: "center", flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
              <IconButton size="small" onClick={() => moveItem(key, -1)} sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "text.primary" } }}>
                <ArrowUpwardIcon sx={{ fontSize: 13 }} />
              </IconButton>
              <IconButton size="small" onClick={() => moveItem(key, 1)} sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "text.primary" } }}>
                <ArrowDownwardIcon sx={{ fontSize: 13 }} />
              </IconButton>
              <IconButton size="small" onClick={() => removeItem(key)} sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "error.main" } }}>
                <DeleteIcon sx={{ fontSize: 14 }} />
              </IconButton>
            </Box>
            <ChevronRightIcon sx={{ fontSize: 14, color: "text.disabled", flexShrink: 0, transform: isEditing ? "rotate(90deg)" : "none", transition: "transform 0.15s" }} />
          </Box>
        </Box>

        {/* 行内编辑表单 */}
        <Collapse in={isEditing} unmountOnExit>
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, pt: 1, pr: 1, pb: 1, pl: contentPad + 1, mt: 0.5, mb: 0.5, border: "1px solid", borderColor: "divider", borderRadius: 1 }}>
            {/* 基础 */}
            <SectionTitle>{i18n.t("editor:MenuItemsEditor.s_18")}</SectionTitle>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_19")}</FormLabel>
              <TextField size="small" fullWidth value={item.label} onChange={(e) => updateItem(key, { label: e.target.value })} sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }} />
            </Box>

            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_20")}</FormLabel>
              <ColorField value={item.color} onChange={(v) => updateItem(key, { color: v })} placeholder={i18n.t("editor:MenuItemsEditor.s_21")} onClear={() => updateItem(key, { color: undefined })} />
            </Box>

            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_22")}</FormLabel>
              {/* 形态复用 IconTriggerRow（折叠式图标行）——与日历格子的图标入口同一个控件。
                  原来这里是就地复制的同一套 JSX（L428-450），两处各写一份必然漂移。 */}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <IconTriggerRow value={item.icon ?? ""} customNames={customNames} onChange={(v) => updateItem(key, { icon: v || undefined })} />
              </Box>
            </Box>

            {/* 链接 */}
            <SectionTitle>{i18n.t("editor:MenuItemsEditor.s_23")}</SectionTitle>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_24")}</FormLabel>
              <Select size="small" value={item.linkType ?? "none"} onChange={(e) => updateItem(key, { linkType: e.target.value as MenuLinkType })} sx={{ fontSize: 12.5, width: 110, flexShrink: 0 }}>
                {(Object.keys(LINK_TYPE_LABELS) as MenuLinkType[]).map((t) => (
                  <MuiMenuItem key={t} value={t} sx={{ fontSize: 12.5 }}>{LINK_TYPE_LABELS[t]}</MuiMenuItem>
                ))}
              </Select>
              {item.linkType === "page" && (
                <Select size="small" displayEmpty value={item.href ?? ""} onChange={(e) => updateItem(key, { href: e.target.value })} sx={{ fontSize: 12.5, flex: 1, minWidth: 0 }}>
                  <MuiMenuItem value="" disabled sx={{ fontSize: 12.5 }}>{i18n.t("editor:MenuItemsEditor.s_25")}</MuiMenuItem>
                  {views.map((v) => (<MuiMenuItem key={v.id} value={v.id} sx={{ fontSize: 12.5 }}>{v.name}</MuiMenuItem>))}
                </Select>
              )}
              {item.linkType === "pane" && (
                availablePanes.length > 0 ? (
                  <Select size="small" displayEmpty value={item.href ?? ""} onChange={(e) => updateItem(key, { href: e.target.value })} sx={{ fontSize: 12.5, flex: 1, minWidth: 0 }}>
                    <MuiMenuItem value="" disabled sx={{ fontSize: 12.5 }}>{i18n.t("editor:MenuItemsEditor.s_26")}</MuiMenuItem>
                    {availablePanes.map((p) => (<MuiMenuItem key={p.id} value={p.id} sx={{ fontSize: 12.5 }}>{p.name} ({p.compName})</MuiMenuItem>))}
                  </Select>
                ) : (
                  <Typography sx={{ flex: 1, fontSize: 11, color: "warning.main", fontStyle: "italic" }}>{i18n.t("editor:MenuItemsEditor.s_27")}</Typography>
                )
              )}
              {item.linkType === "modal" && (
                availableModals.length > 0 ? (
                  <Select size="small" displayEmpty value={item.href ?? ""} onChange={(e) => updateItem(key, { href: e.target.value })} sx={{ fontSize: 12.5, flex: 1, minWidth: 0 }}>
                    <MuiMenuItem value="" disabled sx={{ fontSize: 12.5 }}>{i18n.t("editor:MenuItemsEditor.s_28")}</MuiMenuItem>
                    {availableModals.map((m) => (<MuiMenuItem key={m.id} value={m.id} sx={{ fontSize: 12.5 }}>{m.name} ({m.compName})</MuiMenuItem>))}
                  </Select>
                ) : (
                  <Typography sx={{ flex: 1, fontSize: 11, color: "warning.main", fontStyle: "italic" }}>{i18n.t("editor:MenuItemsEditor.s_29")}</Typography>
                )
              )}
              {item.linkType === "drawer" && (
                availableDrawers.length > 0 ? (
                  <Select size="small" displayEmpty value={item.href ?? ""} onChange={(e) => updateItem(key, { href: e.target.value })} sx={{ fontSize: 12.5, flex: 1, minWidth: 0 }}>
                    <MuiMenuItem value="" disabled sx={{ fontSize: 12.5 }}>{i18n.t("editor:MenuItemsEditor.s_30")}</MuiMenuItem>
                    {availableDrawers.map((d) => (<MuiMenuItem key={d.id} value={d.id} sx={{ fontSize: 12.5 }}>{d.name} ({d.compName})</MuiMenuItem>))}
                  </Select>
                ) : (
                  <Typography sx={{ flex: 1, fontSize: 11, color: "warning.main", fontStyle: "italic" }}>{i18n.t("editor:MenuItemsEditor.s_31")}</Typography>
                )
              )}
              {item.linkType === "url" && (
                <TextField size="small" fullWidth placeholder="https://..." value={item.href ?? ""} onChange={(e) => updateItem(key, { href: e.target.value })} sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }} />
              )}
              {item.linkType === "anchor" && (
                <TextField size="small" fullWidth placeholder={i18n.t("editor:MenuItemsEditor.s_32")} value={item.href ?? ""} onChange={(e) => updateItem(key, { href: e.target.value })} sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }} />
              )}
              {(!item.linkType || item.linkType === "none") && (
                <Typography sx={{ flex: 1, fontSize: 11, color: "text.disabled", fontStyle: "italic" }}>{i18n.t("editor:MenuItemsEditor.s_33")}</Typography>
              )}
            </Box>

            {/* 徽标 */}
            <SectionTitle>{i18n.t("editor:MenuItemsEditor.s_34")}</SectionTitle>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_35")}</FormLabel>
              <TextField
                size="small" fullWidth placeholder={i18n.t("editor:MenuItemsEditor.s_36")}
                value={item.badge ?? ""}
                onChange={(e) => updateItem(key, { badge: e.target.value || undefined })}
                sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }}
              />
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_37")}</FormLabel>
              <ColorField value={item.badgeBg} onChange={(v) => updateItem(key, { badgeBg: v })} placeholder={i18n.t("editor:MenuItemsEditor.s_38")} onClear={() => updateItem(key, { badgeBg: undefined })} />
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_39")}</FormLabel>
              <ColorField value={item.badgeColor} onChange={(v) => updateItem(key, { badgeColor: v })} placeholder={i18n.t("editor:MenuItemsEditor.s_40")} onClear={() => updateItem(key, { badgeColor: undefined })} />
            </Box>

            {/* 交互 */}
            <SectionTitle>{i18n.t("editor:MenuItemsEditor.s_41")}</SectionTitle>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_42")}</FormLabel>
              <TextField
                size="small" fullWidth placeholder={i18n.t("editor:MenuItemsEditor.s_43")}
                value={item.shortcut ?? ""}
                onChange={(e) => updateItem(key, { shortcut: e.target.value || undefined })}
                sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }}
              />
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_44")}</FormLabel>
              <TextField
                size="small" fullWidth placeholder={i18n.t("editor:MenuItemsEditor.s_45")}
                value={item.description ?? ""}
                onChange={(e) => updateItem(key, { description: e.target.value || undefined })}
                sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }}
              />
            </Box>

            {/* 样式 */}
            <SectionTitle>{i18n.t("editor:MenuItemsEditor.s_46")}</SectionTitle>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_47")}</FormLabel>
              <TextField
                size="small" type="number" fullWidth placeholder={i18n.t("editor:MenuItemsEditor.s_48")}
                value={item.fontSize ?? ""}
                onChange={(e) => updateItem(key, { fontSize: e.target.value ? Number(e.target.value) : undefined })}
                slotProps={{ htmlInput: { min: 10, max: 40 } }}
                sx={{ "& .MuiInputBase-input": { fontSize: 12.5 } }}
              />
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_49")}</FormLabel>
              <ColorField value={item.iconColor} onChange={(v) => updateItem(key, { iconColor: v })} placeholder={i18n.t("editor:MenuItemsEditor.s_50")} onClear={() => updateItem(key, { iconColor: undefined })} />
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <FormLabel>{i18n.t("editor:MenuItemsEditor.s_51")}</FormLabel>
              <ColorField value={item.hoverBg} onChange={(v) => updateItem(key, { hoverBg: v })} placeholder={i18n.t("editor:MenuItemsEditor.s_52")} onClear={() => updateItem(key, { hoverBg: undefined })} />
            </Box>

            {/* 选项 */}
            <SectionTitle>{i18n.t("editor:MenuItemsEditor.s_53")}</SectionTitle>
            <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5, pl: "50px" }}>
              {onActiveKeyChange && (
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Switch size="small" checked={isActive} onChange={() => toggleActive(key)} />
                  <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>{i18n.t("editor:MenuItemsEditor.s_54")}</Typography>
                </Box>
              )}
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                <Switch size="small" checked={item.disabled === true} onChange={(e) => updateItem(key, { disabled: e.target.checked })} />
                <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>{i18n.t("editor:MenuItemsEditor.s_55")}</Typography>
              </Box>
              {item.linkType === "url" && (
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <Switch size="small" checked={item.newTab !== false} onChange={(e) => updateItem(key, { newTab: e.target.checked })} />
                  <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>{i18n.t("editor:MenuItemsEditor.s_56")}</Typography>
                </Box>
              )}
            </Box>

            {nested && (
              <Box onClick={() => addItem(key)} sx={{ display: "flex", alignItems: "center", gap: 0.5, cursor: "pointer", pl: "50px", color: "primary.main", "&:hover": { opacity: 0.8 } }}>
                <AddIcon sx={{ fontSize: 14 }} />
                <Typography sx={{ fontSize: 11.5 }}>{i18n.t("editor:MenuItemsEditor.s_57")}</Typography>
              </Box>
            )}
          </Box>
        </Collapse>

        {/* 子级 */}
        {nested && item.children && item.children.length > 0 && (
          <Box>
            {item.children.map((child, i) =>
              renderRow(child, `${key}-${i}`, depth + 1, [...ancestorLast, isLast], i === (item.children?.length ?? 0) - 1),
            )}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
      <Typography sx={{ fontSize: 11, color: "text.secondary", fontWeight: 500, mb: 0.25 }}>
        {i18n.t(`editor:MenuItemsEditor.t_60`)}
      </Typography>
      {items.length === 0 && (
        <Typography sx={{ fontSize: 11.5, color: "text.disabled", fontStyle: "italic", py: 1, textAlign: "center" }}>
          {i18n.t(`editor:MenuItemsEditor.t_61`)}
        </Typography>
      )}
      {items.map((item, i) => renderRow(item, String(i), 0, [], i === items.length - 1))}
      <Box sx={{ display: "flex", gap: 0.5, mt: 0.25 }}>
        <Box
          onClick={() => addItem(null)}
          sx={{
            flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 0.5,
            cursor: "pointer", py: 0.5,
            border: "1px dashed", borderColor: "divider", borderRadius: 1,
            color: "text.secondary", "&:hover": { borderColor: "primary.main", color: "primary.main" },
          }}
        >
          <AddIcon sx={{ fontSize: 15 }} />
          <Typography sx={{ fontSize: 12 }}>{i18n.t("editor:MenuItemsEditor.s_58")}</Typography>
        </Box>
        <Box
          onClick={() => addItem(null, true)}
          sx={{
            display: "flex", alignItems: "center", justifyContent: "center", gap: 0.5,
            cursor: "pointer", py: 0.5, px: 1,
            border: "1px dashed", borderColor: "divider", borderRadius: 1,
            color: "text.secondary", "&:hover": { borderColor: "primary.main", color: "primary.main" },
          }}
        >
          <Divider sx={{ width: 15 }} />
          <Typography sx={{ fontSize: 12 }}>{i18n.t("editor:MenuItemsEditor.s_59")}</Typography>
        </Box>
      </Box>
    </Box>
  );
}
