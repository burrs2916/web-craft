/**
 * IconTriggerRow —— 「折叠式图标选择器」行（图标区通用控件）。
 *
 * 抽出来是为了让**图标选择**在全仓只有一种形态。参考实现是
 * `MenuItemsEditor.tsx`（垂直/水平导航栏的菜单项图标都走它）：
 * 一行 24×24 图标预览 + 人类可读的图标名 + 清除按钮 + 箭头，
 * **点箭头才展开** IconPicker，编辑态只占一行高度。
 *
 * 为什么必须是这个形态（都踩过）：
 * - 常驻网格：每条记录都摊开 150px 网格 + 搜索框，配 20 天就要滚很久；
 *   而菜单项/格子这类记录本来就是**逐条展开编辑**的，图标不该常驻占位。
 * - `<Select>` 下拉：折叠态只能显示 `material:celebration` 这种原始字符串，
 *   认不出形状，且 200+ 候选要横向滚。
 *
 * 与菜单项那条的区别只有一个：图标名怎么描述。
 * 菜单项用 `describeIcon()`（能查自定义图标库的名字、emoji、网络图标）；
 * 这里默认用「图标名 + 前缀形态说明」，因为日历的候选是自己给的 options 白名单，
 * 没有自定义库那套命名需求。白名单存在时优先用白名单里的 label。
 *
 * help ⓘ 行内渲染（2026-10-13）：字段帮助文案以行内小 ⓘ 呈现（title 提示），
 * 排在描述文字与清除按钮之间。**不要**改回外层 `position:absolute; top:2; right:0` ——
 * 在 hideLabel 场景（树节点属性区）wrapper 顶部就是行首，绝对定位的 ⓘ 会精准压住
 * 行尾展开箭头，两个小按钮叠同一个角上（用户实测反馈的冲突 bug）。
 */
import { useState } from "react";
import Box from "@mui/material/Box";
import Collapse from "@mui/material/Collapse";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { IconPicker } from "../../components/component";
import { resolveIcon } from "../plugins";

/** 图标值的可读描述：白名单优先，其次查内置目录，最后回落原值 */
export function describeIconValue(
  icon: string,
  options?: Array<{ label: string; value: unknown }>,
  customNames?: Record<string, string>,
): string {
  if (!icon) return "未设置，点击选择图标";
  if (icon.startsWith("custom-")) return customNames?.[icon.slice(7)] ?? "自定义图标";
  const raw = icon.startsWith("material:") ? icon.slice(9) : icon;
  if (/^\p{Emoji}/u.test(icon) && icon.length <= 2) return icon;
  if (/^(data:|https?:\/\/)/i.test(icon)) return "网络图标";
  const fromList = options?.find((o) => String(o.value) === icon || String(o.value) === `material:${raw}`);
  if (fromList) return fromList.label;
  return raw;
}

export function IconTriggerRow({
  value,
  onChange,
  options,
  label,
  help,
  customNames,
}: {
  /** 当前图标值（空串 = 未设置） */
  value: string;
  onChange: (v: string) => void;
  /** 候选白名单（可选）：给了就只在这些里选 */
  options?: Array<{ label: string; value: unknown }>;
  /** 左侧标签（如「图标」）；不传则不显示 */
  label?: string;
  /** 字段帮助文案：行内渲染小 ⓘ（title 提示）；不传则不渲染 */
  help?: string;
  /** 自定义图标 id → 名字（来自图标库）。给了才能把 `custom-x` 显示成它的名字而不是「自定义图标」 */
  customNames?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const text = describeIconValue(value, options, customNames);

  return (
    <Box sx={{ minWidth: 0 }}>
      {label && (
        <Typography sx={{ fontSize: 9, fontWeight: 500, color: "text.secondary", mb: 0.25 }}>{label}</Typography>
      )}
      <Box
        onClick={() => setOpen((o) => !o)}
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          minWidth: 0,
          pl: 0.75,
          pr: 0.5,
          py: 0.5,
          border: "1px solid",
          borderColor: open ? "primary.main" : "divider",
          borderRadius: 1,
          cursor: "pointer",
          "&:hover": { borderColor: "primary.main", bgcolor: "action.hover" },
        }}
      >
        <Box
          sx={{
            width: 24,
            height: 24,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            bgcolor: "action.hover",
            borderRadius: 0.5,
            flexShrink: 0,
            color: "text.secondary",
          }}
        >
          {value ? resolveIcon(value, undefined, 16) : <AddIcon sx={{ fontSize: 14 }} />}
        </Box>
        <Typography
          noWrap
          sx={{
            flex: 1,
            minWidth: 0,
            fontSize: 11.5,
            color: value ? "text.primary" : "text.disabled",
          }}
        >
          {text}
        </Typography>
        {/* 帮助 ⓘ：行内排在描述文字与清除按钮之间 —— 与展开箭头同处一行但各有其位，
            结构上不可能重叠（旧实现是外层 absolute top:2 right:0，会压住行尾箭头） */}
        {help && (
          <InfoOutlinedIcon
            sx={{
              fontSize: 12,
              color: "text.disabled",
              opacity: 0.5,
              flexShrink: 0,
              cursor: "help",
              "&:hover": { opacity: 1 },
            }}
            titleAccess={help}
          />
        )}
        {value && (
          <Tooltip title="清除图标">
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              sx={{ p: 0.25, color: "text.disabled", "&:hover": { color: "error.main" } }}
            >
              <CloseIcon sx={{ fontSize: 13 }} />
            </IconButton>
          </Tooltip>
        )}
        <ChevronRightIcon
          sx={{
            fontSize: 14,
            color: "text.disabled",
            transform: open ? "rotate(90deg)" : "none",
            transition: "transform 0.15s",
          }}
        />
      </Box>
      <Collapse in={open} unmountOnExit>
        <Box sx={{ pt: 0.5 }}>
          {/* compact：属性栏只有 280px 宽，网格用 4 列 + 260px 高
              （默认 6 列/150px 在窄栏里被压得只剩 4 行，太局促）。 */}
          <IconPicker
            hideCaption
            compact
            value={value}
            defaultValue={value}
            onChange={(v) => onChange(v || "")}
            {...(options && options.length > 0 ? { options } : {})}
          />
        </Box>
      </Collapse>
    </Box>
  );
}