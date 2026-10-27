/**
 * 表格族（表格 / 分页 / 日历 / 描述列表 / 树形控件）的**唯一取值口径**：数据解析。
 *
 * 拆分为多个子模块后由本文件聚合导出，对外 API 与拆分前保持一致。
 */
export { headersToColumnDefs, parseColumnDefs, inferColumnDefs, mergeColumnDefs, visibleColumnDefs } from './columns';
export type { ColumnDef } from './columns';
export { getTableHeaders, filterTableRows, sortTableRows, paginateTableRows, toggleRowSelection, toggleAllRowsSelection, getColumnDefs, getRowValues, formatCellDisplay, rowsToData, iterateTableRows, parseTableHeaders, parseTableRows, normalizeTablePayload, parseRowFilters, rowMatchesRules, filterRowsByRules, getCompareFn } from './rows';
export type { TableRow, TableModel, SortOrder, RowFilterOp, RowFilterRule } from './rows';
export { parseTableDataModel, resolveTableData, parseCSV, tableModelToCSV, csvToTableModel, hasUnifiedTableData } from './resolve';
export type { ResolveTableOptions } from './resolve';
export { tableEmptyText } from './empty';
export { DEFAULT_DESCRIPTION_ITEMS, parseDescriptionItems, normalizeDescriptionPayload, resolveDescriptionItems, padDescriptionItems } from './description';
export type { DescriptionItem } from './description';
export { DEFAULT_TREE_DATA, hasBranch, parseTreeNodes, normalizeTreePayload, resolveTreeData, buildTreeFieldMap, collectBranchKeys, collectKeysByLevel, countTreeNodes, cascadeCheck, isTreeChecked, hasCheckedDescendant, isFullyChecked, filterTreeNodes, collectMatchedKeys, getTreeNodeAt, renameTreeNode, addTreeChild, removeTreeNode, isTreeExpandable, needsLazyLoad, mergeLazyChildren, buildLazyUrl, isTreeDescendant, moveTreeNode, moveTreeNodeKeyed, remapTreeKey, remapTreeKeys, flattenTree, virtualSlice, virtualSliceHeights, countFlatRows, treeCellText, flattenTreeTable, treeTableDataFields, inferTreeColumnDefs, TREE_STRUCT_FIELDS, treeRowParentKey, sortTreeTableRows, nodeAtKey, treeKeyToLabel, treeKeyToPath, resolveSelectedKeys, selectedKeysToText, isOnSelectedPath, selectedPathKeys, menuHref, isMenuActionable, extractSubtrees, appendNodes, unselectedKeys, splitTransfer, nodeIconName, nodeBadgeCount, nodeBadgeText, nodeBadgeColor, nodeRichDescs, resolveNodeLink, nodeClickRecord, NODE_CLICK_EVENT } from './tree';
export type { FlatTreeRow, TreeTableRow, MenuItem, RichDescItem, NodeLink, NodeClickDetail, TreeFieldMap, TreeMoveResult } from './tree';
export type { FilterTreeNode } from './tree';
export type { TreeNodeModel } from './tree';
export { PAGE_SIZE_OPTIONS, buildPaginationModel, normalizePaginationTotal, resolveServerTotal, VIRTUAL_OVERSCAN, computeVirtualRange, applyFrozenColumns, renderRowDetail, readVirtualScroll, readColumnResize } from './pagination';
export type { PaginationModel, VirtualRange } from './pagination';
export { EDITABLE_CELL_TYPES, isCellEditable, initialEditValue, parseCellEditValue, tableRowSearchText, renderCellHtml, tableCellWriteBack, attachTableCellEditing } from './cellEditing';
export {
  WEEKDAY_LABELS, MONTH_LABELS, toDateKey, parseDateValue, daysInMonth, buildMonthGrid, weekdayLabels,
  isWeekendColumn, normalizeCalendarMarks, maxMarksPerDate, indexCalendarMarks, resolveCalendarMarks,
  isoWeekNumber, isoWeekNumberOfKey, buildMonthCells, normalizeCalendarOverrides, indexCalendarOverrides, resolveCalendarOverrides,
  upsertCalendarOverride, upsertCalendarMark,
  calendarOverrideDiagnose, isValidDateKey, CALENDAR_ICON_NAMES, normalizeIconName, calendarIconValue,
  CALENDAR_ICON_SAMPLE, CALENDAR_ICON_OPTIONS,
} from './calendar';
export type { CalendarMark, CalendarCell, CalendarOverride } from './calendar';
export {
  calendarLocale, calendarTitle, calendarWeekdayLabels,
  CALENDAR_LOCALE_OPTIONS, CALENDAR_WEEKDAY_LABELS, CALENDAR_MONTH_LABELS, CALENDAR_TODAY_LABELS,
} from './calendarLocale';
export type { CalendarLocale } from './calendarLocale';
export { internationalDayInfo } from './intlDays';
