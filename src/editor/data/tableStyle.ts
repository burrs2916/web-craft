/**
 * 表格族（表格 / 分页 / 日历 / 描述列表 / 树形控件）的**唯一样式口径** ——
 * 编辑区渲染器与发布端 codegen 共用。
 *
 * 输出形态：**React 风格的 CSS 声明对象**（camelCase 键、值自带单位）。
 * - 编辑区：直接展开进 MUI `sx={{ ...decl }}`；
 * - 发布端：用 `cssText(decl)` 序列化成 `kebab-case:value;` 拼进 `style="…"`。
 * 两端因此读的是同一批字面量，不可能漂移。
 *
 * 圆角口径：表格族的 `borderRadius` 面板值是**像素**（不是表单/媒体族的"倍数"），
 * 两端一律输出 `${n}px`。历史实现里两端都是像素，保持一致，避免无谓的视觉回归。
 */

import i18n from "../../core/i18n";
import type { PaginationModel, TableModel } from "./tableData";
import { resolveTableData, getColumnDefs } from "./tableData";
import {
  type CssDecls,
  alignToFlex,
  alignToText,
  vAlignToFlex,
  bool,
  clampNum,
  str,
} from "./cssDecls";

// 序列化原语与取值小工具统一来自 `./cssDecls`，此处重导出保持既有引用不变
export { type CssDecls, kebab, cssText, styleAttr } from "./cssDecls";

/** 字重面板值 → 数字字重（两端同一张映射表） */
const FONT_WEIGHT_MAP: Record<string, string> = {
  normal: "400",
  medium: "500",
  bold: "600",
  "400": "400",
  "500": "500",
  "600": "600",
  "700": "700",
};

function resolveFontWeight(v: unknown, fallback = "600"): string {
  return FONT_WEIGHT_MAP[String(v ?? "").trim()] ?? fallback;
}

/* ══════════════════════════════════════════════
 * 1. 表格（table）
 * ══════════════════════════════════════════════ */

export type TableDensity = "compact" | "default" | "comfortable";

const DENSITY_PADDING: Record<TableDensity, [number, number]> = {
  compact: [4, 8],
  default: [8, 12],
  comfortable: [12, 16],
};

/** 单列差异化样式（由 ColumnDef 驱动） */
export interface ColumnStyle {
  /** 列宽：支持 px / % / fr / auto */
  width?: string;
  /** 水平对齐 */
  align?: string;
  /** 列内边距：覆盖整表 padY */
  padY?: number;
  /** 列内边距：覆盖整表 padX */
  padX?: number;
  /** 列字号：覆盖整表 rowFontSize */
  fontSize?: number;
  /** 列文字颜色：覆盖整表 rowColor */
  color?: string;
  /** 列背景色（仅表头或斑马纹外单独指定） */
  bgColor?: string;
  /** 列最小宽度 */
  minWidth?: string;
}

export interface TableStyle {
  headerBg: string;
  headerColor: string;
  headerFontSize: number;
  headerFontWeight: string;
  headerHeight: number;
  rowColor: string;
  rowFontSize: number;
  rowHeight: number;
  stripeEnabled: boolean;
  stripeColor: string;
  /** 行悬浮背景（空串=不启用） */
  hoverBg: string;
  borderEnabled: boolean;
  borderColor: string;
  borderWidth: number;
  borderStyle: string;
  radius: number;
  align: string;
  overflowX: string;
  overflowY: string;
  stickyHeader: boolean;
  showHeader: boolean;
  emptyText: string;
  emptyColor: string;
  emptyBg: string;
  /** 单元格内边距（纵向 / 横向，px） */
  padY: number;
  padX: number;
  /** 完整边框声明（未启用时为空串） */
  borderCss: string;
  /** 外层容器声明 */
  outer: CssDecls;
  /** 表头单元格声明（含背景/字色/字号/字重/边框/内边距/对齐） */
  th: CssDecls;
  /** 数据单元格声明（含斑马纹，需按行索引生成） */
  td: (rowIndex: number) => CssDecls;
  /** 空态单元格声明 */
  emptyTd: CssDecls;
  /** 按列解析出的差异化样式（无定义时回退整表默认） */
  columnStyles: (colIndex: number) => ColumnStyle;
}

export function resolveTableStyle(c: Record<string, unknown>): TableStyle {
  const density = (["compact", "default", "comfortable"] as const).includes(
    String(c.density ?? "default") as TableDensity,
  )
    ? (String(c.density ?? "default") as TableDensity)
    : "default";

  const borderEnabled = bool(c.borderEnabled, true);
  const borderColor = str(c.borderColor, "rgba(255,255,255,0.12)");
  const borderWidth = clampNum(c.borderWidth, 1, 0, 8);
  const borderStyle = str(c.borderStyle, "solid");
  const radius = clampNum(c.borderRadius, 0, 0, 60);
  const padY = clampNum(c.cellPadY, DENSITY_PADDING[density][0], 0, 40);
  const padX = clampNum(c.cellPadX, DENSITY_PADDING[density][1], 0, 60);
  const borderCss = borderEnabled ? `${borderWidth}px ${borderStyle} ${borderColor}` : "";
  const overflowX = String(c.overflow ?? "scroll") === "hidden" ? "hidden" : "auto";
  const align = alignToText(c.align);

  const headerBg = str(c.headerBgColor, "rgba(255,255,255,0.08)");
  const headerColor = str(c.headerColor, "#ffffff");
  const headerFontSize = clampNum(c.headerFontSize, 13, 8, 32);
  const headerFontWeight = resolveFontWeight(c.headerFontWeight, "600");
  const headerHeight = clampNum(c.headerHeight, 0, 0, 200);
  const rowColor = str(c.rowColor, "rgba(255,255,255,0.75)");
  const rowFontSize = clampNum(c.rowFontSize, 13, 8, 32);
  const rowHeight = clampNum(c.rowHeight, 40, 20, 200);
  const stripeEnabled = bool(c.stripeEnabled, true);
  const stripeColor = str(c.stripeColor, "rgba(255,255,255,0.04)");
  const hoverBg = c.rowHoverEnabled === false ? "" : str(c.rowHoverBg, "rgba(255,255,255,0.06)");

  const thInner: CssDecls = {
    backgroundColor: headerBg,
    color: headerColor,
    fontSize: `${headerFontSize}px`,
    fontWeight: headerFontWeight,
    border: borderCss,
    padding: `${padY}px ${padX}px`,
    textAlign: align,
    whiteSpace: "nowrap",
  };
  if (headerHeight > 0) thInner.height = `${headerHeight}px`;

  const tdInner = (rowIndex: number): CssDecls => {
    const d: CssDecls = {
      color: rowColor,
      fontSize: `${rowFontSize}px`,
      height: `${rowHeight}px`,
      border: borderCss,
      padding: `${padY}px ${padX}px`,
      textAlign: align,
      whiteSpace: "nowrap",
    };
    if (stripeEnabled && rowIndex % 2 === 1) d.backgroundColor = stripeColor;
    return d;
  };

  // 列差异化样式：与数据层同一口径取最终列定义（columnDefs → headers → data 推断，
// 含 visible 过滤与 type 启发式对齐），config.columnStyles 再显式覆盖。
  const rawColDefs = getColumnDefs(resolveTableData({ config: c, isApi: false }));
  // 面板 columnStyles 是 textarea（JSON 字符串）或数组：双形态统一解析
  let colStylesRaw: unknown[] = [];
  if (Array.isArray(c.columnStyles)) {
    colStylesRaw = c.columnStyles as unknown[];
  } else if (typeof c.columnStyles === "string") {
    const trimmed = c.columnStyles.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) colStylesRaw = parsed;
      } catch {
        /* 非法 JSON：按无列样式覆盖处理 */
      }
    }
  }
  const rawColStyles = colStylesRaw as Record<string, unknown>[];
  const columnStyles = (colIndex: number): ColumnStyle => {
    // 先取 ColumnDef 口径（缺省 align 时 number 列右对齐，与 inferColumnDefs 同启发式）
    const def = rawColDefs[colIndex];
    const out: ColumnStyle = {};
    if (def) {
      if (def.align) out.align = alignToText(def.align);
      else if (def.type === "number") out.align = "right";
      if (def.width) out.width = String(def.width);
    }
    const raw = rawColStyles[colIndex];
    if (!raw || typeof raw !== "object") return out;
    const colWidth = raw.width != null ? String(raw.width) : undefined;
    const colAlign = raw.align != null ? alignToText(raw.align) : undefined;
    const colPadY = raw.padY != null ? clampNum(raw.padY, 0, 0, 40) : undefined;
    const colPadX = raw.padX != null ? clampNum(raw.padX, 0, 0, 60) : undefined;
    const colFontSize = raw.fontSize != null ? clampNum(raw.fontSize, 0, 8, 32) : undefined;
    const colColor = raw.color != null ? String(raw.color) : undefined;
    const colBg = raw.bgColor != null ? String(raw.bgColor) : undefined;
    const colMinW = raw.minWidth != null ? String(raw.minWidth) : undefined;
    if (colWidth !== undefined) out.width = colWidth;
    if (colAlign !== undefined) out.align = colAlign;
    if (colPadY !== undefined) out.padY = colPadY;
    if (colPadX !== undefined) out.padX = colPadX;
    if (colFontSize !== undefined) out.fontSize = colFontSize;
    if (colColor !== undefined) out.color = colColor;
    if (colBg !== undefined) out.bgColor = colBg;
    if (colMinW !== undefined) out.minWidth = colMinW;
    return out;
  };

  return {
    headerBg,
    headerColor,
    headerFontSize,
    headerFontWeight,
    headerHeight,
    rowColor,
    rowFontSize,
    rowHeight,
    stripeEnabled,
    stripeColor,
    hoverBg,
    borderEnabled,
    borderColor,
    borderWidth,
    borderStyle,
    radius,
    align,
    overflowX,
    overflowY: "hidden",
    stickyHeader: bool(c.stickyHeader, false),
    showHeader: bool(c.showHeader, true),
    emptyText: str(c.emptyText, i18n.t("editor:tableStyle.s_1")),
    emptyColor: str(c.emptyColor, "rgba(255,255,255,0.35)"),
    emptyBg: str(c.emptyBg, "transparent"),
    padY,
    padX,
    borderCss,
    outer: {
      width: "100%",
      height: "100%",
      overflowX,
      overflowY: "hidden",
      borderRadius: `${radius}px`,
    },
    th: thInner,
    td: tdInner,
    emptyTd: {
      color: str(c.emptyColor, "rgba(255,255,255,0.35)"),
      backgroundColor: str(c.emptyBg, "transparent"),
      fontSize: `${rowFontSize}px`,
      padding: "24px 12px",
      textAlign: "center",
      border: borderCss,
    },
    columnStyles,
  };
}

/** 表格实际列数（表头与首行取较大者；用于补齐表头空列） */
export function tableColumnCount(model: TableModel): number {
  if (model.columns && model.columns.length > 0) return model.columns.length;
  const headersLen = model.headers?.length ?? 0;
  const dataLen = model.data?.length ?? 0;
  const firstRowCells = model.rows?.[0]?.length ?? 0;
  return headersLen || (dataLen > 0 ? Object.keys(model.data![0]).length : firstRowCells) || 0;
}

/* ══════════════════════════════════════════════
 * 2. 分页（pagination）
 * ══════════════════════════════════════════════ */

export type PaginationShape = "square" | "round";

export interface PaginationStyle {
  btnSize: number;
  fontSize: number;
  radius: number;
  radiusCss: string;
  gap: number;
  themeColor: string;
  textColor: string;
  bgColor: string;
  activeBgColor: string;
  activeTextColor: string;
  borderColor: string;
  borderEnabled: boolean;
  hoverBg: string;
  align: string;
  /** 容器声明（自然尺寸内容在 stage 内按 align 摆放） */
  outer: CssDecls;
  /** 按钮基础声明（不含状态相关属性 —— 状态一律由类规则给） */
  btn: CssDecls;
}

/** 尺寸档位 → 按钮边长/字号（两端同一张表） */
export const PAGINATION_SIZE_MAP: Record<string, { btnSize: number; fontSize: number }> = {
  small: { btnSize: 24, fontSize: 11 },
  medium: { btnSize: 32, fontSize: 13 },
  large: { btnSize: 40, fontSize: 15 },
};

export function resolvePaginationStyle(c: Record<string, unknown>): PaginationStyle {
  const sizeKey = String(c.size ?? "medium");
  const dims = PAGINATION_SIZE_MAP[sizeKey] ?? PAGINATION_SIZE_MAP.medium;
  const shape = String(c.shape ?? "square") === "round" ? "round" : "square";
  const rawRadius = clampNum(c.borderRadius, 4, 0, 40);
  const radius = shape === "round" ? Math.round(dims.btnSize / 2) : rawRadius;

  const themeColor = str(c.color, "#2196F3");
  const textColor = str(c.textColor, "rgba(255,255,255,0.65)");
  const bgColor = str(c.bgColor, "transparent");
  const activeBgColor = str(c.activeBgColor, themeColor);
  const activeTextColor = str(c.activeTextColor, "#ffffff");
  const borderColor = str(c.borderColor, "rgba(255,255,255,0.12)");
  const borderEnabled = bool(c.borderEnabled, true);
  const hoverBg = str(c.hoverBgColor, "rgba(255,255,255,0.08)");

  return {
    btnSize: dims.btnSize,
    fontSize: dims.fontSize,
    radius,
    radiusCss: `${radius}px`,
    gap: clampNum(c.gap, 4, 0, 32),
    themeColor,
    textColor,
    bgColor,
    activeBgColor,
    activeTextColor,
    borderColor,
    borderEnabled,
    hoverBg,
    align: String(c.align ?? "center"),
    outer: {
      width: "100%",
      height: "100%",
      display: "flex",
      alignItems: "center",
      justifyContent: alignToFlex(c.align ?? "center"),
      minWidth: "0",
      minHeight: "0",
    },
    // 注意：颜色/背景/字重等"会随状态变化的属性"一律不写进基础声明，
    // 由 `.pg-item` / `.pg-item.is-active` / `.pg-item:hover` 类规则承载。
    btn: {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width: `${dims.btnSize}px`,
      height: `${dims.btnSize}px`,
      borderRadius: `${radius}px`,
      fontSize: `${dims.fontSize}px`,
      userSelect: "none",
      flexShrink: "0",
    },
  };
}

/* ══════════════════════════════════════════════
 * 2.1 表格分页栏（table.showPagination）
 * ──────────────────────────────────────────────
 * 独立分页器组件删除后，表格底部那条分页栏由这里接管口径。
 *
 * ⚠️ 曾经这里有三套各画各的字符串（`runtime.ts` 的 buildPagerHtml、
 * `staticScripts.ts` 的静态档 pagerHtml、`staticHtml.ts` 的容器），改一次外观要改三处、
 * 漏一处就变成"编辑区好看、发布端变样"。现在统一从本函数取值。
 *
 * 默认值 = 表格分页栏**现有的硬编码值**（26px/12px、#2196F3、0.75 文字…），
 * 老页面一个字段都不设也跟原来一模一样（零回归）；改外观才需要碰面板。
 * ══════════════════════════════════════════════ */

/** 尺寸档位 → 按钮边长/字号。`table` 档 = 表格分页栏现状（26/12），未设任何字段时用它 */
export const TABLE_PAGER_SIZE_MAP: Record<string, { btnSize: number; fontSize: number }> = {
  small: { btnSize: 24, fontSize: 11 },
  medium: { btnSize: 32, fontSize: 13 },
  large: { btnSize: 40, fontSize: 15 },
  table: { btnSize: 26, fontSize: 12 },
};

export interface TablePagerStyle {
  /** 按钮边长 / 字号 */
  btnSize: number;
  fontSize: number;
  /** 按钮圆角（px 字符串） */
  radius: string;
  /** 按钮间距 */
  gap: number;
  /** 最多显示几个页码（含首尾页与省略号，夹在 3~9） */
  maxButtons: number;
  /** 分页栏对齐 */
  align: string;
  /** 分页栏主轴对齐（flex 值） */
  justify: string;
  /** 主色（默认同时当选中底色） */
  color: string;
  /** 选中页文字色 */
  activeTextColor: string;
  /** 普通按钮文字色 */
  textColor: string;
  /** 「共 N 条」/省略号等次级文字色 */
  totalColor: string;
  /** 分页栏背景（透明 = 沿用表格底色） */
  bgColor: string;
  /** 按钮边框色 */
  borderColor: string;
  borderEnabled: boolean;
  /** 悬浮底色 */
  hoverBg: string;
  /** 每页条数下拉与跳转框的底色（现状 rgba(255,255,255,0.04)；面板暂未暴露此项） */
  fieldBg: string;
  /** 分页栏内边距（纵向 / 横向） */
  padY: number;
  padX: number;
  /** 分页栏顶部分隔线 */
  borderTop: string;
  /** 跳转按钮（快速跳转输入框旁的「跳」；发布端 inline style 写不了 :hover，同悬浮底色只在画布生效） */
  goButton: boolean;
  /** 总条数文案（{n} 会替换成实际条数） */
  totalText: string;
}

function toRadius(v: number): string {
  return `${Math.round(v * 10) / 10}px`;
}

function alignToJustify(a: unknown): string {
  const s = String(a ?? "right");
  if (s === "left") return "flex-start";
  if (s === "center") return "center";
  return "flex-end"; // right（现状）
}

/**
 * 表格分页栏口径的唯一出处：发布端 buildPagerHtml / 静态档 pagerHtml /
 * 分页栏容器 / 编辑区 TableRenderer 全部从这里取值。
 *
 * 全部默认值 = 表格分页栏改造前的硬编码值；字段没设（undefined/空串）时
 * 解析成现状值，老页面零回归。
 */
export function resolveTablePagerStyle(c: Record<string, unknown> | null | undefined): TablePagerStyle {
  const map = TABLE_PAGER_SIZE_MAP;
  const dims = map[String(c?.pagerSize ?? "table")] ?? map.table;
  const shape = String(c?.pagerShape ?? "square") === "round" ? "round" : "square";
  const btnRadius = shape === "round" ? dims.btnSize / 2 : clampNum(c?.pagerBorderRadius, 4, 0, 40);

  const color = str(c?.pagerColor, "#2196F3");
  return {
    btnSize: dims.btnSize,
    fontSize: dims.fontSize,
    radius: toRadius(btnRadius),
    gap: clampNum(c?.pagerGap, 4, 0, 32),
    maxButtons: clampNum(c?.pagerMaxButtons, 5, 3, 9),
    align: String(c?.pagerAlign ?? "right"),
    justify: alignToJustify(c?.pagerAlign),
    color,
    activeTextColor: str(c?.pagerActiveTextColor, "#ffffff"),
    textColor: str(c?.pagerTextColor, "rgba(255,255,255,0.75)"),
    totalColor: str(c?.pagerTotalColor, "rgba(255,255,255,0.4)"),
    bgColor: str(c?.pagerBgColor, "transparent"),
    borderColor: str(c?.pagerBorderColor, "rgba(255,255,255,0.12)"),
    borderEnabled: bool(c?.pagerBorderEnabled, true),
    // 悬浮底色：发布端 buildPagerHtml 目前不输出 hover 态（老行为保持），
// 该值只作用于编辑画布 —— 面板字段挂了 diagnose 说明，避免"改了发布页没反应"。
    hoverBg: str(c?.pagerHoverBg, "rgba(255,255,255,0.12)"),
    fieldBg: str(c?.pagerFieldBg, "rgba(255,255,255,0.04)"),
    padY: clampNum(c?.pagerPadY, 4, 0, 40),
    padX: clampNum(c?.pagerPadX, 8, 0, 40),
    borderTop: `1px solid ${str(c?.pagerBorderColor, "rgba(255,255,255,0.12)")}`,
    goButton: bool(c?.pagerGoButton, false),
    totalText: str(c?.pagerTotalText, i18n.t("editor:tableStyle.s_2")),
  };
}

/** 分页缩放基准：设计尺寸 400×40（与注册表 defaultSize 一致） */
export const PAGINATION_FIT = { refW: 400, refH: 40, min: 0.5, max: 3 };

/** 分页展示文案（两端同一份，避免"共 N 条"措辞漂移） */
export function paginationTexts(m: PaginationModel, showTotal: boolean, showPageSize: boolean) {
  return {
    totalLabel: showTotal ? i18n.t(`editor:tableStyle.t_3`, { p0: m.total }) : "",
    pageSizeLabel: showPageSize ? i18n.t(`editor:tableStyle.t_4`, { p0: m.pageSize }) : "",
  };
}

/* ══════════════════════════════════════════════
 * 3. 日历（calendar）
 * ══════════════════════════════════════════════ */

export interface CalendarStyle {
  headerColor: string;
  headerBg: string;
  weekdayColor: string;
  dayColor: string;
  weekendColor: string;
  selectedBg: string;
  selectedText: string;
  todayBorderColor: string;
  todayBg: string;
  markDotColor: string;
  gridLineColor: string;
  /** 国际重点日（元旦/圣诞/母亲节…）提示文字色 */
  intlDayColor: string;
  /** 相邻月补位日期（无空白格时的首尾格子）的淡化透明度 */
  adjacentOpacity: number;
  fontSize: number;
  headerFontSize: number;
  weekdayFontSize: number;
  cellHeight: number;
  radius: number;
  /** 组件外框宽度（px，0 = 无外框；老配置无 borderWidth 键 → 0 零回归） */
  borderWidth: number;
  borderColor: string;
  fillHeight: boolean;
  showWeekend: boolean;
  showGridLines: boolean;
  showToday: boolean;
}

/**
 * 行高档位 → 行高（两端同一张表）。
 * "fill" = 随容器高度均分（对应老配置里的 `fillHeight: true`）；
 * "custom" = 用 customCellSize。这两个不是"档位尺寸"，是「行高怎么定」的两个特例。
 */
export const CALENDAR_CELL_MAP: Record<string, number> = { small: 28, medium: 34, large: 42 };

export function resolveCalendarStyle(c: Record<string, unknown>): CalendarStyle {
  const rawSize = String(c.cellSize ?? "fill");
  // ⚠️ 档位表合并了老的 `fillHeight` 开关（2026-10-06）：渲染端是
  // `FILL ? '100%' : CELL_H + 'px'` —— fill 开着时 cellHeight **整个被忽略**，
  // 两个控件（开关 + 档位下拉）都在决定行高 = 两个入口干同一件事。
  // 现在「自适应高度」是 cellSize 的第一档，解析器仍认老配置里的 fillHeight（下方兜底）。
  const sizeIsCustom = rawSize === "custom";
  const cellSize = sizeIsCustom ? "custom" : (CALENDAR_CELL_MAP[rawSize] ? rawSize : "medium");
  const custom = sizeIsCustom ? clampNum(c.customCellSize, 34, 16, 120) : 0;
  const fontSize = clampNum(c.fontSize, 13, 8, 28);
  return {
    headerColor: str(c.headerColor, "#ffffff"),
    headerBg: str(c.headerBgColor, "rgba(255,255,255,0.08)"),
    weekdayColor: str(c.weekdayColor, str(c.headerColor, "#ffffff")),
    dayColor: str(c.dayColor, "rgba(255,255,255,0.75)"),
    weekendColor: str(c.weekendColor, "rgba(255,255,255,0.45)"),
    selectedBg: str(c.selectedBgColor, "#2196F3"),
    selectedText: str(c.selectedTextColor, "#ffffff"),
    todayBorderColor: str(c.todayBorderColor, "#FF9800"),
    todayBg: str(c.todayBgColor, "transparent"),
    markDotColor: str(c.markColor, "#FF9800"),
    gridLineColor: str(c.gridLineColor, "rgba(255,255,255,0.08)"),
    intlDayColor: str(c.intlDayColor, "rgba(255,255,255,0.62)"),
    adjacentOpacity: clampNum(c.adjacentOpacity, 0.45, 0.1, 1),
    fontSize,
    headerFontSize: clampNum(c.headerFontSize, 14, 8, 32),
    weekdayFontSize: clampNum(c.weekdayFontSize, Math.max(8, fontSize - 1), 8, 28),
    cellHeight: custom || CALENDAR_CELL_MAP[cellSize] || CALENDAR_CELL_MAP.medium,
    radius: clampNum(c.borderRadius, 6, 0, 40),
    // 缺省 1px 外框 / 0.08 网格线：老实例 config 里没有这两个键，靠解析器缺省也能看见边界
    // （用户明确要求外框可见；显式设 0 = 无外框仍然有效）
    borderWidth: clampNum(c.borderWidth, 1, 0, 8),
    borderColor: str(c.borderColor, "rgba(255,255,255,0.15)"),
    // 行高归一：档位表并入了老 fillHeight，两种老配置都要认。
    //   ① 只有 fillHeight（没 cellSize）→ 直接按它；
    //   ② 两个都有（老版 defaultConfig 预置过 cellSize:"medium" + fillHeight:true）→
    //      显式 false 必须生效（老配置存过 false 就是要关自适应，不能被 cellSize 盖掉），
    //      缺省 true 时看 cellSize 是不是固定档位（固定档位才真正决定了"不铺满"）。
    fillHeight: c.cellSize == null
      ? bool(c.fillHeight, true)
      : (c.fillHeight === false
        ? false
        : !(CALENDAR_CELL_MAP[String(c.cellSize)] || String(c.cellSize) === "custom")),
    showWeekend: bool(c.showWeekend, true),
    showGridLines: bool(c.showGridLines, true),
    showToday: bool(c.showTodayHighlight, true),
  };
}

/* ══════════════════════════════════════════════
 * 4. 描述列表（descriptions）
 * ══════════════════════════════════════════════ */

export interface DescriptionsStyle {
  labelBg: string;
  labelColor: string;
  labelFontWeight: number;
  valueColor: string;
  borderColor: string;
  borderEnabled: boolean;
  fontSize: number;
  titleColor: string;
  titleFontSize: number;
  radius: number;
  gap: number;
  columns: number;
  layout: "horizontal" | "vertical";
  labelWidth: number;
  labelAlign: string;
  valueAlign: string;
  /** 垂直对齐：内容块在组件框内的上下分布（顶/居中/底），默认顶 */
  vAlign: string;
  striped: boolean;
  /** 空数据提示文案（空串 = 不显示空态块）。口径对齐 table 等组件的 emptyText/emptyColor/emptyBg */
  emptyText: string;
  emptyColor: string;
  emptyBg: string;
  /** 单元格内边距（px，0~24）。默认 10/6 保持老观感 */
  padX: number;
  padY: number;
  /** 标题与内容之间的间距（px）。默认 8 保持老观感 */
  titleGap: number;
  /** 值是否允许换行（关 = nowrap+ellipsis，老行为） */
  valueWrap: boolean;
  /** 标签分隔后缀（如「：」），空串 = 不加 */
  labelSuffix: string;
  /** 只显示标签 / 只显示值 / 都显示 */
  show: "both" | "label" | "value";
  /** 网格/单元格完整边框声明 */
  borderCss: string;
}

export function resolveDescriptionsStyle(c: Record<string, unknown>): DescriptionsStyle {
  const borderEnabled = bool(c.border, true);
  const borderColor = str(c.borderColor, "rgba(255,255,255,0.1)");
  const fontSize = clampNum(c.fontSize, 13, 8, 28);
  return {
    labelBg: str(c.labelBgColor, "rgba(255,255,255,0.06)"),
    labelColor: str(c.labelColor, "rgba(255,255,255,0.5)"),
    labelFontWeight: clampNum(c.labelFontWeight, 500, 100, 900),
    valueColor: str(c.valueColor, "rgba(255,255,255,0.85)"),
    borderColor,
    borderEnabled,
    fontSize,
    titleColor: str(c.titleColor, "rgba(255,255,255,0.9)"),
    titleFontSize: clampNum(c.titleFontSize, fontSize + 2, 8, 40),
    radius: clampNum(c.borderRadius, 4, 0, 40),
    gap: clampNum(c.gap, 0, 0, 32),
    columns: clampNum(c.columns, 2, 1, 6),
    layout: String(c.layout ?? "horizontal") === "vertical" ? "vertical" : "horizontal",
    labelWidth: clampNum(c.labelWidth, 0, 0, 400),
    labelAlign: alignToText(c.labelAlign ?? "left"),
    valueAlign: alignToText(c.valueAlign ?? "left"),
    // 垂直对齐：默认居中（center）。修复 #32 给网格加 flex:1 后
    // CSS Grid/Flex 默认 align-content:stretch 把少量行拉伸填满整框的副作用
    // （stretch 才显得"浮空/拉伸"；贴顶/居中/底均为整体分布，行保持自然高度）。
    vAlign: vAlignToFlex(c.vAlign ?? "center"),
    striped: bool(c.striped, false),
    // —— 新增能力（2026-10-06）：全部默认值 = 老行为，逐项零回归 ——
    // 空态：defaultConfig 不预置 emptyText → 空串 → 不显示空态块（老行为）
    emptyText: str(c.emptyText, ""),
    emptyColor: str(c.emptyColor, "rgba(255,255,255,0.35)"),
    emptyBg: str(c.emptyBg, "transparent"),
    // 内边距：默认 10/6 = 原写死的 "6px 10px" / "4px 8px" 里的横向值
    padX: clampNum(c.padX, 10, 0, 24),
    padY: clampNum(c.padY, 6, 0, 24),
    titleGap: clampNum(c.titleGap, 8, 0, 40),
    valueWrap: bool(c.valueWrap, false),
    labelSuffix: str(c.labelSuffix, ""),
    show: (c.show === "label" || c.show === "value" ? c.show : "both") as "both" | "label" | "value",
    borderCss: borderEnabled ? `1px solid ${borderColor}` : "",
  };
}

/* ══════════════════════════════════════════════
 * 5. 树形控件（tree）
 * ══════════════════════════════════════════════ */

type TreeStyle = {
  textColor: string;
  activeColor: string;
  activeBg: string;
  hoverBg: string;
  iconColor: string;
  leafIconColor: string;
  /** 表头底色（tree-table sticky 表头；横向滚动防行内容透出） */
  headerBg: string;
  /** 是否显示表头（tree-table 表格形态；老实例无键 → true → 表头照常渲染，行为不变） */
  showHeader: boolean;
  /** 表头高度（0 = 跟随行高自适应；tree-table 表格形态） */
  headerHeight: number;
  /** 表头文字色（tree-table；缺省回落 iconColor → 老实例逐字节不变） */
  headerColor: string;
  /** 行悬浮高亮开关（tree-table；关闭时不出 hover 规则；老实例无键 → true → hover 照常） */
  rowHoverEnabled: boolean;
  /** 斑马纹（隔行底色；tree-table 表格形态，默认关 → 老实例零注入） */
  stripeEnabled: boolean;
  /** 斑马纹颜色 */
  stripeColor: string;
  /** 容器外框（tree-table 表格形态，默认关 → 老实例零注入）。
   *  ⚠️ 刻意**不叫** borderEnabled：表格组件的 borderEnabled 是「单元格边框」，
   *  同名不同义会误导（表格家族口径 vs 树表口径），故用 wrap 前缀区分。 */
  wrapBorderEnabled: boolean;
  /** 外框颜色 */
  wrapBorderColor: string;
  /** 外框宽度（px） */
  wrapBorderWidth: number;
  /** 外框线型 */
  wrapBorderStyle: string;
  /** 冻结树列（tree-table：横向滚动多列时第一列 sticky 冻结）；老实例缺键 → false → 零注入，逐字节不变 */
  freezeTreeColumn: boolean;
  /** 冻结列底色（sticky 树列需不透明底色防横向滚动穿透；高亮行自动跟随选中/半选/斑马色，基础行走此色） */
  bodyBgColor: string;
  fontSize: number;
  gap: number;
  indent: number;
  rowHeight: number;
  radius: number;
  showLine: boolean;
  lineColor: string;
  /** 树连接线颜色（tree-table 专用：lineColor 在树表里是「行分隔线颜色」，连接线另开一色，一色一义） */
  treeLineColor: string;
  showIcon: boolean;
  emptyText: string;
  disabled: boolean;
  // —— 视觉增强类（tree-icon / tree-badge / tree-rich 用）——
  /** 节点图标尺寸 */
  nodeIconSize: number;
  /** 徽标底色 */
  badgeBg: string;
  /** 徽标文字色 */
  badgeColor: string;
  /** 徽标超阈值（显示 99+） */
  badgeMax: number;
  /** 徽标告警阈值（达到则用告警色）；0 = 不分档 */
  badgeWarnAt: number;
  /** 徽标告警色 */
  badgeWarnColor: string;
  /** 富文本描述项间距 */
  descGap: number;
  /** 富文本描述项标签色 */
  descLabelColor: string;
  /** 富文本描述项值色 */
  descValueColor: string;
  // —— 菜单类（tree-menu 用）——
  /** 菜单项高度 */
  itemHeight: number;
  /** 分组标题色 */
  groupColor: string;
  // —— 选择器类（tree-select 用）——
  /** 触发器高度 */
  triggerHeight: number;
  /** 浮层背景色 */
  panelBg: string;
  /** 浮层边框色 */
  panelBorder: string;
  /** 浮层最大高度（超出滚动） */
  panelMaxH: number;
  /** 搜索框占位（tree-select 内置搜索时用） */
  selectSearchPlaceholder: string;
  // —— 虚拟滚动类（tree-virtual / tree-table 等按需开启）——
  /** 是否开启虚拟滚动（只渲染可视窗口行）；老实例缺键 → false → 全量渲染，行为逐字节不变 */
  virtual: boolean;
  /** 行高（虚拟滚动必须固定高度才能算位，0=自适应但性能下降） */
  virtualRowHeight: number;
  /** 视口缓冲行数（上下各多渲染几行，减少快速滚动白屏） */
  overscan: number;
  // —— 拖拽类（tree-draggable 用）——
  /** 拖起的节点透明度 */
  dragOpacity: number;
  /** 放置指示线颜色 */
  dropLineColor: string;
  /** 允许拖到节点之前（同层重排） */
  dropBefore: boolean;
  // —— 异步懒加载类（tree-async 用）——
  /** 加载中文字色 */
  loadingColor: string;
  /** 加载失败文字色 */
  errorColor: string;
  /** 加载中行内文案（可配；缺省与迁移前硬编码一致） */
  loadingText: string;
  /** 加载失败行内文案（可配；缺省与迁移前硬编码一致） */
  errorText: string;
  // —— 编辑类（tree-editable 用）——
  /** 行内编辑框底色 */
  editBg: string;
  /** 行内编辑框边框色 */
  editBorder: string;
  /** 删除按钮/悬停危险色 */
  dangerColor: string;
  /** 行尾操作区按钮间距 */
  actionGap: number;
  // —— 搜索类（tree-search 用）——
  /** 搜索框占位文案 */
  searchPlaceholder: string;
  /** 搜索框底色 */
  searchBg: string;
  /** 搜索框边框色 */
  searchBorder: string;
  /** 命中高亮底色 */
  hitBg: string;
  /** 命中文字色 */
  hitColor: string;
  // —— 勾选/复选框类（tree-checkbox / tree-multiple 共用）——
  /** 勾选框尺寸（px） */
  checkSize: number;
  /** 勾选框边框色 */
  checkBorder: string;
  /** 勾选框对勾色 */
  checkActive: string;
  /** 父节点半选（indeterminate）时的对勾色 */
  checkIndeterminate: string;
  /** 半选态底色 */
  halfBg: string;
  /** 容器声明（超出滚动） */
  outer: CssDecls;
};

export type { TreeStyle };

export function resolveTreeStyle(c: Record<string, unknown>): TreeStyle {
  const activeColor = str(c.activeColor, "#2196F3");
  const fontSize = clampNum(c.fontSize, 13, 8, 28);
  const iconColor = str(c.iconColor, "rgba(255,255,255,0.4)");
  return {
    textColor: str(c.textColor, "rgba(255,255,255,0.75)"),
    activeColor,
    activeBg: str(c.activeBgColor, `${activeColor}22`),
    hoverBg: str(c.hoverBgColor, "rgba(255,255,255,0.06)"),
    iconColor,
    leafIconColor: str(c.leafIconColor, "rgba(255,255,255,0.25)"),
    // 表头底色（tree-table sticky 表头专用；横向滚动时行内容从表头底下过，必须不透明）。
    // 口径对齐表格组件 headerBgColor 默认值
    headerBg: str(c.headerBgColor, "rgba(255,255,255,0.08)"),
    // —— 表格形态视觉属性（2026-10-20 P2-a）——
    // 老实例无键 → 回落值必须**等于迁移前行为**，否则产物逐字节会漂移：
    //   showHeader      → true  （表头照常渲染）
    //   headerHeight    → 0     （跟随行高自适应，与迁移前 min-height=rowH 同）
    //   headerColor     → iconColor（表头字色迁移前就是 iconColor）
    //   rowHoverEnabled → true  （hover 规则照常产出）
    //   stripeEnabled   → false （斑马纹是新增能力 → 默认关 → 零注入）
    //   wrapBorderEnabled → false（外框是新增能力 → 默认关 → 零注入）
    showHeader: bool(c.showHeader, true),
    headerHeight: clampNum(c.headerHeight, 0, 0, 200),
    headerColor: str(c.headerColor, iconColor),
    rowHoverEnabled: bool(c.rowHoverEnabled, true),
    stripeEnabled: bool(c.stripeEnabled, false),
    stripeColor: str(c.stripeColor, "rgba(255,255,255,0.04)"),
    wrapBorderEnabled: bool(c.wrapBorderEnabled, false),
    wrapBorderColor: str(c.wrapBorderColor, "rgba(255,255,255,0.12)"),
    wrapBorderWidth: clampNum(c.wrapBorderWidth, 1, 0, 8),
    wrapBorderStyle: str(c.wrapBorderStyle, "solid"),
    // —— 冻结树列（P1-冻结，2026-10-21）——
    // freezeTreeColumn：新增能力，老实例无键 → false → 不冻结，产物逐字节不变
    freezeTreeColumn: bool(c.freezeTreeColumn, false),
    // bodyBgColor：sticky 树列基础底色（高亮行由 buildRow/renderRow 内联覆盖；默认透明，用户按页面底色配）
    bodyBgColor: str(c.bodyBgColor, "transparent"),
    fontSize,
    gap: clampNum(c.gap, 2, 0, 24),
    // 缩进地板放开到 0：默认 18 不变；tree-select 需支持极紧缩进（如 2px），
    // 其它树组件面板 min:8 仍在、存值均 ≥8，不受影响（仅放开 clamp 地板，不回填默认值）。
    // 注意：tree-select 的实际默认缩进由其 defaultConfig.indent 决定（registerTableComponents）。
    indent: clampNum(c.indent, 18, 0, 60),
    rowHeight: clampNum(c.rowHeight, 0, 0, 80),
    radius: clampNum(c.borderRadius, 3, 0, 24),
    showLine: bool(c.showLine, false),
    lineColor: str(c.lineColor, "rgba(255,255,255,0.12)"),
    treeLineColor: str(c.treeLineColor, "rgba(255,255,255,0.18)"),
    showIcon: bool(c.showIcon, true),
    emptyText: str(c.emptyText, i18n.t("editor:tableStyle.s_5")),
    disabled: bool(c.disabled, false),
    // —— 视觉增强类 ——
    nodeIconSize: clampNum(c.nodeIconSize, 16, 10, 48),
    badgeBg: str(c.badgeBg, "#FF5252"),
    badgeColor: str(c.badgeColor, "#ffffff"),
    badgeMax: clampNum(c.badgeMax, 99, 1, 9999),
    badgeWarnAt: clampNum(c.badgeWarnAt, 0, 0, 9999),
    badgeWarnColor: str(c.badgeWarnColor, "#FF5252"),
    descGap: clampNum(c.descGap, 6, 0, 32),
    descLabelColor: str(c.descLabelColor, "rgba(255,255,255,0.45)"),
    descValueColor: str(c.descValueColor, "rgba(255,255,255,0.75)"),
    // —— 菜单类 ——
    itemHeight: clampNum(c.itemHeight, 36, 24, 72),
    groupColor: str(c.groupColor, "rgba(255,255,255,0.45)"),
    // —— 选择器类 ——
    triggerHeight: clampNum(c.triggerHeight, 36, 24, 64),
    // 浮层背景：对齐发布端页面默认深色 #1a1a2e（body 硬编码值），与树家族透明底 + 浅色文字语言一致；
    // 此前回落 #ffffff（form 家族浅色底）配树家族 rgba(255,255,255,0.75) 浅色文字 = 白字白底隐形。
    // 边框走树家族线色 rgba(255,255,255,0.12)（与 lineColor / wrapBorderColor 同口径）。
    panelBg: str(c.panelBg, "#1a1a2e"),
    panelBorder: str(c.panelBorder, "rgba(255,255,255,0.12)"),
    panelMaxH: clampNum(c.panelMaxH, 280, 120, 720),
    selectSearchPlaceholder: str(c.selectSearchPlaceholder, i18n.t("editor:tableStyle.s_6")),
    // —— 虚拟滚动类 ——
    // 老实例无 virtual 键 → false → 全量渲染（编辑区与产物端均逐字节保持迁移前行为）；
    // 新实例由各组件 defaultConfig 决定（tree-table 预置 true，其余 false 按需开）
    virtual: bool(c.virtual, false),
    virtualRowHeight: clampNum(c.virtualRowHeight, 28, 16, 80),
    overscan: clampNum(c.overscan, 3, 0, 20),
    // —— 拖拽类 ——
    dragOpacity: clampNum(c.dragOpacity, 0.5, 0.1, 1),
    dropLineColor: str(c.dropLineColor, activeColor),
    dropBefore: bool(c.dropBefore, true),
    // —— 异步懒加载类 ——
    loadingColor: str(c.loadingColor, "rgba(255,255,255,0.45)"),
    errorColor: str(c.errorColor, "#FF5252"),
    // 懒加载行内文案（2026-10-16 暴露到面板）：缺省 = treeRuntime/编辑区迁移前硬编码值，
    // 老实例无此键 → 产物与编辑区显示均逐字节不变
    loadingText: str(c.loadingText, i18n.t("editor:tableStyle.s_7")),
    errorText: str(c.errorText, i18n.t("editor:tableStyle.s_8")),
    // —— 编辑类（默认 = 老观感）——
    editBg: str(c.editBg, "rgba(255,255,255,0.1)"),
    editBorder: str(c.editBorder, activeColor),
    dangerColor: str(c.dangerColor, "#FF5252"),
    actionGap: clampNum(c.actionGap, 4, 0, 16),
    // —— 搜索类（默认 = 老观感，不影响不读这些键的组件）——
    searchPlaceholder: str(c.searchPlaceholder, i18n.t("editor:tableStyle.s_9")),
    searchBg: str(c.searchBg, "rgba(255,255,255,0.06)"),
    searchBorder: str(c.searchBorder, "rgba(255,255,255,0.12)"),
    hitBg: str(c.hitBg, `${activeColor}33`),
    hitColor: str(c.hitColor, activeColor),
    // —— 勾选/复选框类（默认 = 老观感，不影响 tree 等不读这些键的组件）——
    checkSize: clampNum(c.checkSize, 14, 10, 24),
    checkBorder: str(c.checkBorder, "rgba(255,255,255,0.35)"),
    checkActive: str(c.checkActive, activeColor),
    checkIndeterminate: str(c.checkIndeterminate, activeColor),
    halfBg: str(c.halfBg, `${activeColor}18`),
    outer: {
      width: "100%",
      height: "100%",
      overflowX: "hidden",
      overflowY: "auto",
      padding: "4px",
    },
  };
}
