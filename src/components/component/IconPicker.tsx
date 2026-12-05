import i18n from "../../core/i18n";
import React, { useState, useEffect, useMemo } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Paper from "@mui/material/Paper";
import Tabs from "@mui/material/Tabs";
import Button from "@mui/material/Button";
import Tab from "@mui/material/Tab";
import TextField from "@mui/material/TextField";
import InputAdornment from "@mui/material/InputAdornment";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import HistoryIcon from "@mui/icons-material/History";
import FolderIcon from "@mui/icons-material/Folder";
import CategoryIcon from "@mui/icons-material/Category";
import WidgetsIcon from "@mui/icons-material/Widgets";
import ExtensionIcon from "@mui/icons-material/Extension";
import SettingsIcon from "@mui/icons-material/Settings";
import DashboardIcon from "@mui/icons-material/Dashboard";
import LayersIcon from "@mui/icons-material/Layers";
import GridOnIcon from "@mui/icons-material/GridOn";
import SearchIcon from "@mui/icons-material/Search";
import AddIcon from "@mui/icons-material/Add";
import EditIcon from "@mui/icons-material/Edit";
import DeleteIcon from "@mui/icons-material/Delete";
import RefreshIcon from "@mui/icons-material/Refresh";
import CheckIcon from "@mui/icons-material/Check";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import InfoIcon from "@mui/icons-material/Info";
import WarningIcon from "@mui/icons-material/Warning";
import ErrorIcon from "@mui/icons-material/Error";
import HelpIcon from "@mui/icons-material/Help";
import StarIcon from "@mui/icons-material/Star";
import VisibilityIcon from "@mui/icons-material/Visibility";
import CloseIcon from "@mui/icons-material/Close";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import BarChartIcon from "@mui/icons-material/BarChart";
import InsertChartIcon from "@mui/icons-material/InsertChart";
import PieChartIcon from "@mui/icons-material/PieChart";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import TimelineIcon from "@mui/icons-material/Timeline";
import BubbleChartIcon from "@mui/icons-material/BubbleChart";
import ScatterPlotIcon from "@mui/icons-material/ScatterPlot";
import DonutLargeIcon from "@mui/icons-material/DonutLarge";
import StackedBarChartIcon from "@mui/icons-material/StackedBarChart";
import WaterfallChartIcon from "@mui/icons-material/WaterfallChart";
import TableChartIcon from "@mui/icons-material/TableChart";
import SpeedIcon from "@mui/icons-material/Speed";
import MapIcon from "@mui/icons-material/Map";
import ArchitectureIcon from "@mui/icons-material/Architecture";
import WallpaperIcon from "@mui/icons-material/Wallpaper";
import WhatshotIcon from "@mui/icons-material/Whatshot";
import PublicIcon from "@mui/icons-material/Public";
import ViewInArIcon from "@mui/icons-material/ViewInAr";
import TextFieldsIcon from "@mui/icons-material/TextFields";
import ImageIcon from "@mui/icons-material/Image";
import CropSquareIcon from "@mui/icons-material/CropSquare";
import VideocamIcon from "@mui/icons-material/Videocam";
import MusicNoteIcon from "@mui/icons-material/MusicNote";
import PaletteIcon from "@mui/icons-material/Palette";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import TimerIcon from "@mui/icons-material/Timer";
import UploadIcon from "@mui/icons-material/Upload";
import DownloadIcon from "@mui/icons-material/Download";
import { resolveIcon } from "../../editor/plugins";
import { ICON_SOURCE_PREFIX } from "../../utils/iconSource";
import { useIconStore } from "../../store/iconStore";
import { CustomIconTabs } from "./CustomIconTabs";

export const ICON_CATEGORIES: Array<{
  label: string;
  items: Array<{ key: string; label: string; Icon: React.ComponentType<any> }>;
}> = [
  {
    label: i18n.t("components:IconPicker.label_1"),
    items: [
      { key: "folder", label: i18n.t("components:IconPicker.label_2"), Icon: FolderIcon },
      { key: "category", label: i18n.t("components:IconPicker.label_3"), Icon: CategoryIcon },
      { key: "widgets", label: i18n.t("components:IconPicker.label_4"), Icon: WidgetsIcon },
      { key: "extension", label: i18n.t("components:IconPicker.label_5"), Icon: ExtensionIcon },
      { key: "settings", label: i18n.t("components:IconPicker.label_6"), Icon: SettingsIcon },
      { key: "dashboard", label: i18n.t("components:IconPicker.label_7"), Icon: DashboardIcon },
      { key: "layers", label: i18n.t("components:IconPicker.label_8"), Icon: LayersIcon },
      { key: "grid_on", label: i18n.t("components:IconPicker.label_9"), Icon: GridOnIcon },
      { key: "search", label: i18n.t("components:IconPicker.label_10"), Icon: SearchIcon },
      { key: "add", label: i18n.t("components:IconPicker.label_11"), Icon: AddIcon },
      { key: "edit", label: i18n.t("components:IconPicker.label_12"), Icon: EditIcon },
      { key: "delete", label: i18n.t("components:IconPicker.label_13"), Icon: DeleteIcon },
      { key: "refresh", label: i18n.t("components:IconPicker.label_14"), Icon: RefreshIcon },
      { key: "check", label: i18n.t("components:IconPicker.label_15"), Icon: CheckIcon },
      { key: "check_circle", label: i18n.t("components:IconPicker.label_16"), Icon: CheckCircleIcon },
      { key: "info", label: i18n.t("components:IconPicker.label_17"), Icon: InfoIcon },
      { key: "warning", label: i18n.t("components:IconPicker.label_18"), Icon: WarningIcon },
      { key: "error", label: i18n.t("components:IconPicker.label_19"), Icon: ErrorIcon },
      { key: "help", label: i18n.t("components:IconPicker.label_20"), Icon: HelpIcon },
      { key: "star", label: i18n.t("components:IconPicker.label_21"), Icon: StarIcon },
      { key: "visibility", label: i18n.t("components:IconPicker.label_22"), Icon: VisibilityIcon },
      { key: "close", label: i18n.t("components:IconPicker.label_23"), Icon: CloseIcon },
      { key: "arrow_back", label: i18n.t("components:IconPicker.label_24"), Icon: ArrowBackIcon },
      { key: "arrow_forward", label: i18n.t("components:IconPicker.label_25"), Icon: ArrowForwardIcon },
    ],
  },
  {
    label: i18n.t("components:IconPicker.label_26"),
    items: [
      { key: "bar_chart", label: i18n.t("components:IconPicker.label_27"), Icon: BarChartIcon },
      { key: "insert_chart", label: i18n.t("components:IconPicker.label_28"), Icon: InsertChartIcon },
      { key: "pie_chart", label: i18n.t("components:IconPicker.label_29"), Icon: PieChartIcon },
      { key: "show_chart", label: i18n.t("components:IconPicker.label_30"), Icon: ShowChartIcon },
      { key: "timeline", label: i18n.t("components:IconPicker.label_31"), Icon: TimelineIcon },
      { key: "bubble_chart", label: i18n.t("components:IconPicker.label_32"), Icon: BubbleChartIcon },
      { key: "scatter_plot", label: i18n.t("components:IconPicker.label_33"), Icon: ScatterPlotIcon },
      { key: "donut_large", label: i18n.t("components:IconPicker.label_34"), Icon: DonutLargeIcon },
      { key: "stacked_bar_chart", label: i18n.t("components:IconPicker.label_35"), Icon: StackedBarChartIcon },
      { key: "waterfall_chart", label: i18n.t("components:IconPicker.label_36"), Icon: WaterfallChartIcon },
      { key: "table_chart", label: i18n.t("components:IconPicker.label_37"), Icon: TableChartIcon },
      { key: "speed", label: i18n.t("components:IconPicker.label_38"), Icon: SpeedIcon },
    ],
  },
  {
    label: i18n.t("components:IconPicker.label_39"),
    items: [
      { key: "map", label: i18n.t("components:IconPicker.label_40"), Icon: MapIcon },
      { key: "architecture", label: i18n.t("components:IconPicker.label_41"), Icon: ArchitectureIcon },
      { key: "wallpaper", label: i18n.t("components:IconPicker.label_42"), Icon: WallpaperIcon },
      { key: "public", label: i18n.t("components:IconPicker.label_43"), Icon: PublicIcon },
      { key: "whatshot", label: i18n.t("components:IconPicker.label_44"), Icon: WhatshotIcon },
      { key: "layers", label: i18n.t("components:IconPicker.label_45"), Icon: LayersIcon },
      { key: "view_in_ar", label: i18n.t("components:IconPicker.label_46"), Icon: ViewInArIcon },
    ],
  },
  {
    label: i18n.t("components:IconPicker.label_47"),
    items: [
      { key: "text_fields", label: i18n.t("components:IconPicker.label_48"), Icon: TextFieldsIcon },
      { key: "image", label: i18n.t("components:IconPicker.label_49"), Icon: ImageIcon },
      { key: "crop_square", label: i18n.t("components:IconPicker.label_50"), Icon: CropSquareIcon },
      { key: "videocam", label: i18n.t("components:IconPicker.label_51"), Icon: VideocamIcon },
      { key: "music_note", label: i18n.t("components:IconPicker.label_52"), Icon: MusicNoteIcon },
      { key: "palette", label: i18n.t("components:IconPicker.label_53"), Icon: PaletteIcon },
      { key: "auto_awesome", label: i18n.t("components:IconPicker.label_54"), Icon: AutoAwesomeIcon },
      { key: "timer", label: i18n.t("components:IconPicker.label_55"), Icon: TimerIcon },
    ],
  },
  {
    label: i18n.t("components:IconPicker.label_56"),
    items: [
      { key: "upload", label: i18n.t("components:IconPicker.label_57"), Icon: UploadIcon },
      { key: "download", label: i18n.t("components:IconPicker.label_58"), Icon: DownloadIcon },
    ],
  },
];

const EMOJI_CATEGORIES: Array<{ label: string; items: string[] }> = [
  { label: i18n.t("components:IconPicker.label_59"), items: ["🔑", "🚪", "🔄", "✅", "👤", "🛡️", "🔒", "🔓", "🔐", "🔏", "📜", "🪪", "🗝️"] },
  { label: i18n.t("components:IconPicker.label_60"), items: ["⚙️", "🔧", "📊", "📈", "📉", "📋", "📁", "📂", "🗂️", "📅", "📆", "⏰", "⏱️", "🔔", "📢", "📣"] },
  { label: i18n.t("components:IconPicker.label_61"), items: ["📧", "💬", "📱", "💻", "🌐", "📡", "🔔", "📌", "📮", "✉️", "💌", "📨", "📤", "📥", "📫", "📪"] },
  { label: i18n.t("components:IconPicker.label_62"), items: ["🏢", "🏬", "🏦", "🏪", "🏭", "🏛️", "🏠", "🏗️", "🏘️", "🏨", "🏫", "🏬", "🏭"] },
  { label: i18n.t("components:IconPicker.label_63"), items: ["🎯", "👥", "👤", "👨‍💼", "👩‍💼", "👨‍💻", "👩‍💻", "👨‍🎨", "👩‍🎨", "👨‍🔬", "👩‍🔬", "👨‍🏫", "👩‍🏫", "👨‍⚕️", "👩‍⚕️", "👨‍🚀"] },
  { label: i18n.t("components:IconPicker.label_64"), items: ["🌟", "⭐", "☀️", "🌤️", "⛅", "🌥️", "☁️", "🌦️", "🌧️", "⛈️", "🌩️", "🌪️", "🌫️", "🌬️", "🌀", "🌈"] },
  { label: i18n.t("components:IconPicker.label_65"), items: ["👍", "👎", "👌", "✌️", "🤞", "🤟", "🤘", "🤙", "👋", "🖐️", "✋", "🖖", "👏", "🙌", "👐", "🤲"] },
];

/**
 * 是不是「裸 emoji 图标值」。
 *
 * ⚠️ 判据**不能看长度**（历史 bug：这里原来写的是 `&& value.length <= 2`）。
 * emoji 的 UTF-16 长度差异极大：
 * - `🔑` → 2（正常）
 * - `🛡️` `⏰` `☀️` → 3（**带变体选择符 U+FE0F**）
 * - `👨‍💼` `👩‍🚀` → 5（**ZWJ 组合序列**，中间是 U+200D）
 *
 * 全 106 个候选里有 **28 个**长度 > 2，于是它们一律走不进 emoji 分支：
 * 预览区渲染出 `<img src="🛡️">` 这种垃圾（**图标位置空白**）、名称回落成原始字符串、
 * 「最近使用」过滤也失效 —— 用户看到的就是「选了不显示」。
 *
 * 正确判据：**首码点是 Emoji，且不是其它形态**（material / custom- / 图片 URL）。
 * 用「排除法」而非枚举白名单，这样以后加新 emoji 不用改这里。
 */
function isEmojiIcon(icon: string): boolean {
  if (!icon) return false;
  if (icon.startsWith("material:") || icon.startsWith("custom-")) return false;
  if (/^(data:|https?:)/i.test(icon)) return false;
  return /^\p{Emoji}/u.test(icon);
}

interface IconPickerProps {
  value: string;
  onChange: (icon: string) => void;
  /** 默认值（用于"重置"按钮）— 不传则用 "folder" */
  defaultValue?: string;
  /** 隐藏顶部"图标"标题（内嵌到已有标题的表单时用） */
  hideCaption?: boolean;
  /**
   * 图标白名单（值应形如 `material:star`）。给了就**只能从这份名单里选**。
   *
   * 为什么需要：全量 IconPicker 允许挑 emoji / 自定义上传 / 图片 URL，
   * 但那些图标在某些消费端**根本不渲染**（日历格子只认发布端几何表收录的图标）。
   * 让用户自由挑 = 面板能选、发布端变占位圆点 —— 面板骗人，且是静默的。
   * 传了这份名单，选中项一定是「真的能生效」的。
   */
  options?: Array<{ label: string; value: unknown }>;
  /**
   * 只保留 Material 一档（隐藏 Emoji / 自定义两个页签）。
   *
   * ⚠️ 与 `options` 的关系：`options`（白名单）**只约束 Material 那一档的候选**，
   * 并不该把「自定义图标」也一起锁掉 —— 自定义图标走 `custom-{id}` + 图标库 data URL，
   * 和发布端几何表是两套东西，白名单管不着它。
   *
   * 所以本 prop 只在**显式传 true** 时才隐藏页签；日历那种「Material 限白名单、
   * 但仍允许自定义」的场景请**不要传 materialOnly**。
   */
  materialOnly?: boolean;
  /**
   * 紧凑模式：嵌在**窄容器**里时用（属性面板 280px 那种）。
   *
   * 背景（用户实测反馈「布局太局促」）：默认网格是 6 列 × `maxHeight: 150`，
   * 嵌到 280px 的属性栏里时 —— 上面还有搜索框 + 「最近使用」+ 三档页签，
   * 剩下的可视高度被压到只剩 4 行左右，想找 `cake` 要滚半天。
   * 窄容器里反而该**减少列数、加大高度**：每格更大更好认，一屏能看到更多行。
   *
   * 嵌在普通表单里（宽容器）不要开 —— 那时 6 列更省空间。
   */
  compact?: boolean;
}

/** 网格列数：窄栏 4 列（每格更大更好点），宽栏 6 列 */
const gridCols = (compact: boolean) => (compact ? 4 : 6);
/** 网格可视高度：窄栏放宽到 260px（少几行但每行更大），宽栏保持 150 */
const gridMaxH = (compact: boolean) => (compact ? 260 : 150);
/** 「最近使用」网格同样收紧（宽栏 8 列 → 窄栏 4 列） */
const recentCols = (compact: boolean) => (compact ? 4 : 8);

const RECENT_KEY = "iconpicker_recent_v1";
const RECENT_MAX = 12;

function loadRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch { return []; }
}

function saveRecent(icon: string) {
  try {
    const list = loadRecent().filter((x) => x !== icon);
    list.unshift(icon);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  } catch { /* swallow */ }
}

export function IconPicker({
  value,
  onChange,
  defaultValue = "folder",
  hideCaption = false,
  options,
  materialOnly = false,
  compact = false,
}: IconPickerProps) {
  const [mainTab, setMainTab] = useState(1);
  const [materialTab, setMaterialTab] = useState(0);
  const [emojiTab, setEmojiTab] = useState(0);
  const [search, setSearch] = useState("");
  const [recent, setRecent] = useState<string[]>(() => loadRecent());

  const customIcons = useIconStore((s) => s.icons);
  const iconFileUrls = useIconStore((s) => s.urls);
  const iconsLoading = useIconStore((s) => s.loading);
  const iconsLoaded = useIconStore((s) => s.loaded);
  const fetchAllIcons = useIconStore((s) => s.fetchAll);

  // 包装 onChange：写入"最近使用"
  const handleSelect = (icon: string) => {
    saveRecent(icon);
    setRecent(loadRecent());
    onChange(icon);
  };

  useEffect(() => {
    if (!iconsLoaded && !iconsLoading) {
      fetchAllIcons().catch(() => {});
    }
  }, [iconsLoaded, iconsLoading, fetchAllIcons]);

  /**
   * 白名单模式：把 `options` 归一成 `{ key, label }`（key 已剥掉 `material:` 前缀）。
   *
   * 白名单项**没有 React 组件**（它们来自发布端几何表 MATERIAL_ICON_PATHS，不是 @mui/icons-material），
   * 所以下面渲染时统一走 `resolveIcon("material:"+key)` 出矢量几何 ——
   * 面板上看到的形状 = 发布端真正画出来的形状，不会「面板好看、发布端变圆点」。
   */
  const whitelist = useMemo(
    () =>
      options && options.length > 0
        ? options.map((o) => {
            const raw = String(o.value);
            const key = raw.startsWith(ICON_SOURCE_PREFIX.material) ? raw.slice(ICON_SOURCE_PREFIX.material.length) : raw;
            return { key, label: String(o.label) };
          })
        : null,
    [options],
  );
  /** 白名单模式 = 只认这批；否则认内置的分类目录 */
  const materialSource = whitelist ?? null;

  // 搜索过滤：跨 Material/Emoji 模糊匹配
  const searchResults = useMemo(() => {
    if (!search.trim()) return null;
    const q = search.trim().toLowerCase();
    const materialMatches: Array<{ key: string; label: string; Icon?: React.ComponentType<any> }> = [];
    if (materialSource) {
      // 白名单模式：只在名单里搜（名单扁平，没有分类层级）
      for (const item of materialSource) {
        if (item.label.toLowerCase().includes(q) || item.key.toLowerCase().includes(q)) {
          materialMatches.push(item);
        }
      }
    } else {
      for (const cat of ICON_CATEGORIES) {
        for (const item of cat.items) {
          if (item.label.toLowerCase().includes(q) || item.key.toLowerCase().includes(q)) {
            materialMatches.push(item);
          }
        }
      }
    }
    // materialOnly：Emoji 一律不给（单一 material 风格）
    const emojiMatches: Array<{ emoji: string; label: string }> = [];
    if (!materialOnly) {
      for (const cat of EMOJI_CATEGORIES) {
        if (cat.label.toLowerCase().includes(q)) {
          cat.items.forEach((e) => emojiMatches.push({ emoji: e, label: cat.label }));
        } else {
          cat.items.filter((e) => e.includes(q)).forEach((e) => emojiMatches.push({ emoji: e, label: cat.label }));
        }
      }
    }
    return { material: materialMatches, emoji: emojiMatches };
  }, [search, materialSource, materialOnly]);

  /**
   * 「最近使用」是**全应用共享**的 localStorage，里面必然混着 emoji / 自定义图标。
   *
   * 过滤规则：白名单只约束 **Material 那一档**，所以这里放行
   * 「白名单内的 material」+「custom-（自定义图标库）」+「emoji」，
   * 只把**既不在白名单、又不是这些形态**的裸名挡掉。
   * （早期版本按 materialOnly 一刀切过滤，会把用户刚选的 custom- 也滤掉 —— 选完就消失。）
   */
  const recentVisible = useMemo(() => {
    if (!materialSource) return recent;
    const allowed = new Set(materialSource.map((i) => `${ICON_SOURCE_PREFIX.material}${i.key}`));
    // 白名单管不着 custom-（它走图标库，不走几何表），也管不着 emoji —— 两者都放行
    return recent.filter((r) => allowed.has(r) || r.startsWith("custom-") || isEmojiIcon(r));
  }, [recent, materialSource]);

  const getDisplayName = () => {
    if (isEmojiIcon(value)) {
      return value;
    }
    if (value.startsWith("custom-")) {
      const icon = customIcons.find((i) => i.id === value.replace("custom-", ""));
      return icon?.name || i18n.t("components:IconPicker.s_66");
    }
    // data URL / 网络图片：绝不渲染原始字符串（几 KB base64 会拖爆面板）
    if (/^data:image\//i.test(value)) return "自定义图片（上传）";
    if (/^https?:\/\//i.test(value)) return "网络图片";
    // Strip "material:" prefix for lookup
    const searchKey = value.startsWith("material:") ? value.slice(9) : value;
    // 白名单模式：先在名单里找 friendly 名字，找不到再回落内置目录。
    // （白名单项的 label 就是图标名本身；找不到时回落 searchKey 而不是暴露前缀）
    if (materialSource) {
      const inList = materialSource.find((i) => i.key === searchKey);
      if (inList) return inList.label;
    }
    const found = ICON_CATEGORIES.flatMap((c) => c.items).find((i) => i.key === searchKey);
    // 兜底护栏：未知形态的超长值（历史脏数据等）截断展示，绝不整串渲染
    if (!found && searchKey.length > 40) return `${searchKey.slice(0, 40)}…`;
    return found?.label || searchKey;
  };

  /**
   * 预览框副标题：人类可读摘要，绝不渲染原始 value。
   *
   * 背景（用户实测）：自定义图标的 value 是 data URL（几 KB base64），
   * 直接渲染会把属性面板拖出一整行长串 —— 界面上看着像坏了。
   * custom- 值显示图标名；data:/https: 显示形态描述；其余短值原样展示。
   */
  const getValueSummary = (): string => {
    if (!value) return i18n.t("components:IconPicker.s_67");
    if (value.startsWith("custom-")) {
      const icon = customIcons.find((i) => i.id === value.replace("custom-", ""));
      return icon?.name || i18n.t("components:IconPicker.s_68");
    }
    if (/^data:image\//i.test(value)) return "自定义图片（上传）";
    if (/^https?:\/\//i.test(value)) return "网络图片";
    return value;
  };

  const renderPreview = () => {
    // ⚠️ 这里原来也是 `length <= 2` → 带变体选择符/ZWJ 的 emoji 会走到下面
    // 的 resolveIcon，渲染出 `<img src="🛡️">`，**预览位一片空白**。
    if (isEmojiIcon(value)) {
      return <Typography sx={{ fontSize: 18 }}>{value}</Typography>;
    }
    if (value.startsWith("custom-")) {
      const iconId = value.replace("custom-", "");
      const url = iconFileUrls[iconId];
      return url ? (
        <img src={url} alt="" style={{ maxWidth: 18, maxHeight: 18 }} />
      ) : (
        <FolderIcon sx={{ fontSize: 18 }} />
      );
    }
    return resolveIcon(value, "folder", 18);
  };

  // 选中匹配函数：兼容裸值和 material: 前缀
  const isSelected = (key: string) => {
    return value === key || value === `${ICON_SOURCE_PREFIX.material}${key}`;
  };

  return (
    <Box>
      {!hideCaption && (
        <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary", mb: 0.5, display: "block" }}>
          {i18n.t(`components:IconPicker.t_72`)}
        </Typography>
      )}
      {/* 当前选中预览 + 重置（内嵌模式隐藏，外层触发行已展示） */}
      {!hideCaption && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            p: 0.75,
            borderRadius: 1,
            border: "1px solid",
            borderColor: "divider",
            mb: 1,
          }}
        >
          <Box
            sx={{
              width: 32,
              height: 32,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              bgcolor: "action.hover",
              borderRadius: 0.5,
              color: "text.secondary",
              flexShrink: 0,
            }}
          >
            {renderPreview()}
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="caption" sx={{ fontSize: 11, fontWeight: 600, display: "block", lineHeight: 1.2 }}>
              {getDisplayName()}
            </Typography>
            <Typography variant="caption" sx={{ fontSize: 10, color: "text.disabled", display: "block", lineHeight: 1.2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {getValueSummary()}
            </Typography>
          </Box>
          {value !== defaultValue && (
            <Tooltip title={i18n.t("components:IconPicker.s_69")}>
              <IconButton size="small" onClick={() => onChange(defaultValue)} sx={{ p: 0.5 }}>
                <RestartAltIcon sx={{ fontSize: 14 }} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      )}

      {/*
        白名单模式专属：清空按钮。
        为什么必须有：白名单消费端（如日历格子）允许「不配图标」，而网格里每个格子都是图标，
        没有清空入口就配不掉 —— 这正是旧下拉里那个「（无图标）」选项的职责，不能丢。
        用 onChange("") 而不是 defaultValue：清空 ≠ 恢复默认。
      */}
      {materialOnly && value && (
        <Button
          size="small"
          onClick={() => onChange("")}
          startIcon={<CloseIcon sx={{ fontSize: 13 }} />}
          sx={{ alignSelf: "flex-start", textTransform: "none", fontSize: 10, mb: 0.5, minHeight: 22, py: 0 }}
        >
          {i18n.t(`components:IconPicker.t_73`)}
        </Button>
      )}

      {/* 搜索框 */}
      <TextField
        size="small"
        fullWidth
        placeholder={i18n.t("components:IconPicker.s_70")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        sx={{ mb: 1, "& .MuiInputBase-input": { fontSize: 11, py: 0.5 } }}
        slotProps={{
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ fontSize: 14, color: "text.disabled" }} />
              </InputAdornment>
            ),
            endAdornment: search ? (
              <InputAdornment position="end">
                <IconButton size="small" onClick={() => setSearch("")} sx={{ p: 0.25 }}>
                  <CloseIcon sx={{ fontSize: 12 }} />
                </IconButton>
              </InputAdornment>
            ) : undefined,
          },
        }}
      />

      {/* 搜索结果 */}
      {searchResults && (
        <Box sx={{ mb: 1 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
            <SearchIcon sx={{ fontSize: 11, color: "text.secondary" }} />
            <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary" }}>
              {i18n.t(`components:IconPicker.t_74`, { p0: searchResults.material.length + searchResults.emoji.length })}
            </Typography>
          </Box>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: `repeat(${recentCols(compact)}, 1fr)`,
              gap: 0.5,
              maxHeight: gridMaxH(compact) + 30,
              overflow: "auto",
            }}
          >
            {searchResults.material.map((item) => (
              <Paper
                key={`m-${item.key}`}
                elevation={0}
                onClick={() => handleSelect(`${ICON_SOURCE_PREFIX.material}${item.key}`)}
                sx={{
                  p: 0.5,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 0.25,
                  borderRadius: 0.75,
                  cursor: "pointer",
                  border: "1px solid",
                  borderColor: isSelected(item.key) ? "primary.main" : "divider",
                  bgcolor: isSelected(item.key) ? "action.selected" : "transparent",
                  color: isSelected(item.key) ? "primary.main" : "text.secondary",
                  transition: "all 0.1s",
                  "&:hover": { borderColor: "primary.main", bgcolor: "action.hover" },
                }}
              >
                {/* 白名单项没有 React 图标组件 → 走 resolveIcon 出矢量几何 */}
                {item.Icon
                  ? <item.Icon sx={{ fontSize: 18 }} />
                  : resolveIcon(`${ICON_SOURCE_PREFIX.material}${item.key}`, "folder", 18)}
                <Typography variant="caption" sx={{ fontSize: 9, lineHeight: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>
                  {item.label}
                </Typography>
              </Paper>
            ))}
            {searchResults.emoji.map((e, idx) => (
              <Paper
                key={`e-${idx}-${e.emoji}`}
                elevation={0}
                onClick={() => handleSelect(e.emoji)}
                sx={{
                  p: 0.5,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 0.75,
                  cursor: "pointer",
                  border: "1px solid",
                  borderColor: value === e.emoji ? "primary.main" : "divider",
                  bgcolor: value === e.emoji ? "action.selected" : "transparent",
                  transition: "all 0.1s",
                  "&:hover": { borderColor: "primary.main", bgcolor: "action.hover" },
                }}
              >
                <Typography sx={{ fontSize: "1.1rem" }}>{e.emoji}</Typography>
              </Paper>
            ))}
            {searchResults.material.length === 0 && searchResults.emoji.length === 0 && (
              <Typography variant="caption" sx={{ fontSize: 10, color: "text.disabled", gridColumn: `span ${recentCols(compact)}`, textAlign: "center", py: 1 }}>
                {i18n.t(`components:IconPicker.t_75`)}
              </Typography>
            )}
          </Box>
        </Box>
      )}

      {/* 最近使用（白名单模式下已过滤掉 emoji/自定义，见 recentVisible 注释） */}
      {!searchResults && recentVisible.length > 0 && (
        <Box sx={{ mb: 1 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.5 }}>
            <HistoryIcon sx={{ fontSize: 11, color: "text.secondary" }} />
            <Typography variant="caption" sx={{ fontSize: 10, color: "text.secondary" }}>
              {i18n.t(`components:IconPicker.t_76`)}
            </Typography>
          </Box>
          <Box
            sx={{
              display: "grid",
              // 缩略图没名字标签，格子小一点也没关系；但窄栏里 8 列会挤成一条细带
              gridTemplateColumns: `repeat(${recentCols(compact)}, 1fr)`,
              gap: 0.5,
            }}
          >
            {recentVisible.map((iconStr, idx) => {
              const isEmoji = isEmojiIcon(iconStr);
              const isCustom = iconStr.startsWith("custom-");
              const sel = value === iconStr || (iconStr.startsWith("material:") && isSelected(iconStr.slice(9)));
              const customUrl = isCustom ? iconFileUrls[iconStr.slice(7)] : null;
              return (
                <Paper
                  key={`r-${idx}`}
                  elevation={0}
                  onClick={() => handleSelect(iconStr)}
                  sx={{
                    p: 0.5,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 0.75,
                    cursor: "pointer",
                    border: "1px solid",
                    borderColor: sel ? "primary.main" : "divider",
                    bgcolor: sel ? "action.selected" : "transparent",
                    transition: "all 0.1s",
                    "&:hover": { borderColor: "primary.main", bgcolor: "action.hover" },
                  }}
                >
                  {isEmoji ? (
                    <Typography sx={{ fontSize: "1rem" }}>{iconStr}</Typography>
                  ) : isCustom && customUrl ? (
                    <img src={customUrl} alt="" style={{ maxWidth: 16, maxHeight: 16, objectFit: "contain" }} />
                  ) : (
                    resolveIcon(iconStr, "folder", 16)
                  )}
                </Paper>
              );
            })}
          </Box>
        </Box>
      )}

      {/* materialOnly：只有 Material 一档，页签条本身没有意义（不显示，免得出现只有一个的页签） */}
      {!searchResults && !materialOnly && (
      <Tabs
        value={mainTab}
        onChange={(_, v) => setMainTab(v)}
        variant="fullWidth"
        sx={{
          minHeight: 28,
          mb: 0.5,
          "& .MuiTab-root": { minHeight: 28, py: 0, fontSize: 11, minWidth: "auto", px: 1 },
        }}
      >
        <Tab label="Emoji" />
        <Tab label="Material" />
        <Tab label={i18n.t("components:IconPicker.s_71")} />
      </Tabs>
      )}

      {/* materialOnly 强制落在 Material 档（用户点不到别的档，mainTab 保持默认 1） */}
      {!searchResults && !materialOnly && mainTab === 0 && (
        <>
          <Tabs
            value={emojiTab}
            onChange={(_, v) => setEmojiTab(v)}
            variant="scrollable"
            scrollButtons="auto"
            sx={{ minHeight: 26, mb: 0.5, "& .MuiTab-root": { minHeight: 26, py: 0, fontSize: 10, minWidth: "auto", px: 0.8 } }}
          >
            {EMOJI_CATEGORIES.map((cat, idx) => (
              <Tab key={idx} label={cat.label} />
            ))}
          </Tabs>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: `repeat(${recentCols(compact)}, 1fr)`,
              gap: 0.5,
              maxHeight: gridMaxH(compact),
              overflow: "auto",
              "&::-webkit-scrollbar": { width: 3 },
              "&::-webkit-scrollbar-thumb": { borderRadius: 2 },
            }}
          >
            {EMOJI_CATEGORIES[emojiTab]?.items.map((emoji, idx) => {
              const sel = value === emoji;
              return (
                <Paper
                  key={idx}
                  elevation={0}
                  onClick={() => handleSelect(emoji)}
                  sx={{
                    p: 0.5,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 0.75,
                    cursor: "pointer",
                    border: "1px solid",
                    borderColor: sel ? "primary.main" : "divider",
                    bgcolor: sel ? "action.selected" : "transparent",
                    transition: "all 0.1s",
                    "&:hover": {
                      bgcolor: "action.hover",
                      borderColor: "primary.main",
                    },
                  }}
                >
                  <Typography sx={{ fontSize: "1.1rem" }}>{emoji}</Typography>
                </Paper>
              );
            })}
          </Box>
        </>
      )}

      {!searchResults && mainTab === 1 && (
        <>
          {/* 白名单模式：没有分类层级（名单是扁平的），直接铺网格；否则先选分类再铺 */}
          {!materialSource && (
          <Tabs
            value={materialTab}
            onChange={(_, v) => setMaterialTab(v)}
            variant="scrollable"
            scrollButtons="auto"
            sx={{ minHeight: 26, mb: 0.5, "& .MuiTab-root": { minHeight: 26, py: 0, fontSize: 10, minWidth: "auto", px: 0.8 } }}
          >
            {ICON_CATEGORIES.map((cat, idx) => (
              <Tab key={idx} label={cat.label} />
            ))}
          </Tabs>
          )}
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: `repeat(${gridCols(compact)}, 1fr)`,
              gap: 0.5,
              maxHeight: gridMaxH(compact),
              overflow: "auto",
              "&::-webkit-scrollbar": { width: 3 },
              "&::-webkit-scrollbar-thumb": { borderRadius: 2 },
            }}
          >
            {(
              materialSource
                ?? ICON_CATEGORIES[materialTab]?.items
                ?? []
            ).map((item: { key: string; label: string; Icon?: React.ComponentType<any> }) => (
              <Paper
                key={item.key}
                elevation={0}
                onClick={() => handleSelect(`${ICON_SOURCE_PREFIX.material}${item.key}`)}
                sx={{
                  p: 0.5,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 0.25,
                  borderRadius: 0.75,
                  cursor: "pointer",
                  border: "1px solid",
                  borderColor: isSelected(item.key) ? "primary.main" : "divider",
                  bgcolor: isSelected(item.key) ? "action.selected" : "transparent",
                  color: isSelected(item.key) ? "primary.main" : "text.secondary",
                  transition: "all 0.1s",
                  "&:hover": {
                    bgcolor: "action.hover",
                    borderColor: "primary.main",
                  },
                }}
              >
                <Box
                  sx={{
                    width: 24,
                    height: 24,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {/* 白名单项没有 React 图标组件 → 走 resolveIcon 出矢量几何（与发布端同一张表） */}
                  {item.Icon
                    ? <item.Icon sx={{ fontSize: 18 }} />
                    : resolveIcon(`${ICON_SOURCE_PREFIX.material}${item.key}`, "folder", 18)}
                </Box>
                <Typography
                  variant="caption"
                  sx={{
                    fontSize: 9,
                    textAlign: "center",
                    lineHeight: 1,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "100%",
                  }}
                >
                  {item.label}
                </Typography>
              </Paper>
            ))}
          </Box>
        </>
      )}

      {!searchResults && !materialOnly && mainTab === 2 && (
        <Box sx={{ maxHeight: 250, overflow: "auto", "&::-webkit-scrollbar": { width: 3 }, "&::-webkit-scrollbar-thumb": { borderRadius: 2 } }}>
          <CustomIconTabs
            iconFileUrls={iconFileUrls}
            onSelectIcon={(iconId) => handleSelect(`custom-${iconId}`)}
            selectedIconId={value.startsWith("custom-") ? value.slice(8) : null}
          />
        </Box>
      )}
    </Box>
  );
}
