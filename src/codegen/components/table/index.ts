import i18n from "../../../core/i18n";
import type { ComponentCodegenFn } from "../../types";
import { dataLoaderScript } from "../../dataLoader";
import { normalizeResponseMapping } from "../../../shared/responseMapping";
import {
  resolveTableData,
  getColumnDefs,
  parseColumnDefs,
  parseTableDataModel,
  readVirtualScroll,
  readColumnResize,
  parseRowFilters,
  filterRowsByRules,
  type ColumnDef,
} from "../../../editor/data/tableData";
import {
  resolveTableStyle,
  resolveTablePagerStyle,
  cssText,
  type CssDecls,
} from "../../../editor/data/tableStyle";
import { readAuthEnabled } from "../../../editor/data/authMode";
import { resolveBoundData } from "../../../editor/data/boundData";
import {
  readPageParamKeys,
  readPaginationSource,
  readPagingFetchMode,
} from "../../../editor/data/paginationLink";
import { buildMountScript } from "./mountScript";
import { buildStaticHtml } from "./staticHtml";
import {
  buildCsvExportScript,
  buildStaticCsvDataScript,
  buildStaticEditScript,
  buildStaticExpandScript,
  buildStaticFrozenScript,
  buildStaticPagerScript,
  buildStaticResizeScript,
  buildStaticRowSelectScript,
  buildStaticSearchScript,
  buildStaticVirtualBootstrap,
} from "./staticScripts";

/**
 * table 组件 → HTML（与编辑区 TableRenderer 结构同构）
 *
 * 新版支持 ColumnDef 列定义模型：
 *   - 按 field 从对象数组取值
 *   - 列宽/对齐/格式化按列差异化
 *   - 多态单元格渲染（boolean 圆点 / status 徽章 / link 外链 / image 缩略图）
 *   - 兼容旧版 headers + rows 降级
 *
 * 数据解析与样式口径全部来自 `editor/data/tableData.ts` / `tableStyle.ts`，
 * 本文件**不写任何默认值字面量**。
 *
 * 交互铁律：行悬浮高亮由 `.tbl-<uid> tbody tr:hover td` 类规则承载，
 * **不能写成 inline style**（inline 恒胜过样式表，会把悬浮态永久压死）。
 *
 * 拆分后：静态 HTML 骨架、静态交互脚本、接口/虚拟模式运行时脚本分别收口到
 * `./staticHtml` / `./staticScripts` / `./mountScript`，运行时内联常量在 `./runtime`，
 * 本文件只负责配置解析与最终拼装，对外 API 与拆分前保持一致。
 */
export const tableCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;

  // ── 全局数据源绑定：绑定了 dataSourceId 时以该源覆盖组件自带取数配置 ──
  // 查源 + 判据走共享层 boundData（与编辑区 TableRenderer 同一个 isApiActive + resolveBoundData）。
  // 此前发布端完全没做这层覆盖，而编辑区 TableRenderer 做了 → 绑定 api 型数据源时
  // 编辑区在取数、发布端拿着空地址当静态渲染，两端又一个分裂。
  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);

  // 与编辑区 TableRenderer 同一个口径（isApiActive）：dataMode === "api" 只是意图，
  // 地址没配时按静态渲染。此前这里只判 apiUrl/apiPath、编辑区只判 dataMode，
  // 两端判法相反 → 预览有数据、编辑区盖一行「未配置 API 地址」。
  const isApi = bound.isApi;
  const s = resolveTableStyle(c);

  // 编译期解析列定义（静态模式优先用面板配置；接口模式等运行时重建）
  const staticModel = resolveTableData({ config: c, isApi: false });
  const staticColumns = getColumnDefs(staticModel);
  const staticColCount = staticColumns.length;

  // 行过滤规则（rowFilters）：口径唯一（tableData/rows.ts）。
  // 静态 bake 模式 → 编译期直接过滤（不渲染不匹配行，分页/搜索/选择/CSV 全部基于渲染行，天然一致）；
  // 接口 / 静态虚拟滚动 → 运行时过滤（mountScript，数据到达后应用同一规则）。
  const rowFilters = parseRowFilters(c.rowFilters);

  // 面板列定义（与编辑端 resolveTableData 的 API 分支同口径：优先 tableData，其次 columnDefs）。
  // 接口模式下发布端必须把它合并进 API 派生列，否则编辑器预览（已合并）与发布后（未合并）漂移。
  let panelColumns: ColumnDef[] = [];
  if (c.tableData != null) {
    const unified = parseTableDataModel(c.tableData);
    if (unified) panelColumns = unified.columns;
  }
  if (panelColumns.length === 0) panelColumns = parseColumnDefs(c.columnDefs);

  // P4 虚拟滚动 / 列宽拖拽：口径与编辑端唯一（tableData.ts）
  const vs = readVirtualScroll(c);
  const resizableColumns = readColumnResize(c);
  // 虚拟滚动与分页互斥（与编辑端同口径）
  const virtualStatic = !isApi && vs.enabled && staticColCount > 0;
  const runtimeRowFilter = !!isApi || virtualStatic;
  // bake 模式编译期过滤后的模型（列不变，只滤行）；virtualStatic 时不过滤（运行时做）
  const bakedModel =
    !runtimeRowFilter && rowFilters.length > 0
      ? { ...staticModel, data: filterRowsByRules(staticModel.data ?? [], rowFilters) }
      : staticModel;
  // 行展开详情（P2-2）：与虚拟滚动互斥（详情行破坏等高窗口 spacer 数学，与分页同口径）
  const showRowExpand = c.showRowExpand === true && !vs.enabled;
  const detailField = String(c.detailField ?? "detail").trim() || "detail";

  // 单元格编辑（多维第一档）：editEnabled 开启后双击可编辑类型单元格进入编辑态。
  // 写回配置：url 留空 = 仅本地修改；method 限 PUT/POST/PATCH；idField 为行主键字段。
  const editEnabled = c.editEnabled === true;
  const editApiUrl = String(c.editApiUrl ?? "").trim();
  const editApiMethodRaw = String(c.editApiMethod ?? "PUT").toUpperCase();
  const editApiMethod = ["PUT", "POST", "PATCH"].indexOf(editApiMethodRaw) >= 0 ? editApiMethodRaw : "PUT";
  const editIdField = String(c.editIdField ?? "id").trim() || "id";
  const editAuth = readAuthEnabled(bound.effective.authEnabled);
  const editAuthLiteral = editAuth === null ? "null" : String(editAuth);

  const uid = `tbl-${Math.random().toString(36).slice(2, 9)}`;

  const stickyInline = s.stickyHeader ? "position:sticky;top:0;z-index:1;" : "";
  const thStyle = cssText(s.th) + (stickyInline ? `;${stickyInline}` : "");
  const emptyTdStyle = cssText(s.emptyTd);

  /* ── 样式规则（含行悬浮 —— 状态属性只能由类规则承载） ── */
  const hoverRule = s.hoverBg
    ? `.${uid} tbody tr:hover td{background-color:${s.hoverBg};}`
    : "";

  const showRowSelection = c.showRowSelection === true;
  // 空态/详情行的总列跨度（可见数据列 + 行选择列 + 展开列；visible:false 列不占位）
  const visibleStaticColCount = staticColumns.filter((col) => col.visible !== false).length;
  const spanAll = visibleStaticColCount + (showRowSelection ? 1 : 0) + (showRowExpand ? 1 : 0);
  // 行选中高亮由类规则承载（同悬停纪律：状态属性不得写 inline）
  const rowSelectedRule = showRowSelection
    ? `.${uid} tbody tr.${uid}-row-selected td{background-color:rgba(33,150,243,0.10);}`
    : "";
  const selCheckStyle = "width:14px;height:14px;cursor:pointer;vertical-align:middle";
  const selHeaderCell = showRowSelection
    ? `<th style="${thStyle};width:36px;text-align:center"><input type="checkbox" data-sel-all style="${selCheckStyle}" /></th>`
    : "";
  // 展开列表头（无 data-col-index：非数据列，冻结/列宽拖拽自动跳过）
  const expandHeaderCell = showRowExpand
    ? `<th style="${thStyle};width:36px;text-align:center"></th>`
    : "";
  // 行首列复选框（仅在有列定义的新版模型下渲染，与编辑端同构）
  // 同上：cssText 结果末尾不带分号，接后续声明必须先补 ";"，否则整条声明作废。
  const selRowCell = (ri: number) =>
    showRowSelection
      ? `<td style="${cssText(s.td(ri))};width:36px;text-align:center"><input type="checkbox" data-sel-row="${ri}" style="${selCheckStyle}" /></td>`
      : "";

  const showSearch = c.showSearch === true;
  const showExportCsv = c.exportCsv === true;
  // 冻结列（P2）：冻结前 N 列（按可见列序号），横向滚动时常驻左侧
  const frozenCount = Math.max(0, Math.min(50, Math.floor(Number(c.frozenColumns) || 0)));

  // ── 分页来源（口径 editor/data/paginationLink.ts，与编辑区 TableRenderer 同源） ──
  // 分页是表格自己的启动项：showPagination 打开就画一套页码、翻页真的切行。
  // 曾经还有一档 external（页码交给页面上的独立 `pagination` 组件），那个组件已被删除，
  // `readPaginationSource` 现在把 external 一律降级为 builtin，所以这里**永远是画自己的页码**。
  const pagerSource = readPaginationSource(c as Record<string, unknown>);
  // 虚拟滚动开启时忽略分页（与编辑端 readVirtualScroll 互斥口径一致）
  const showPagination = pagerSource !== "off" && !vs.enabled;
  // 翻页取数（默认 client = 老行为：一次取全量、前端切页）
  // server 模式下页码要靠 window 跨 <script> 传给 loader，两个键名都由 uid 派生。
  const serverPaging = readPagingFetchMode(c as Record<string, unknown>) === "server";
  // 服务端分页查询参数名（面板 pagerPageParam/pagerPageSizeParam，缺省 page/pageSize 老口径）
  const pageParamKeys = readPageParamKeys(c as Record<string, unknown>);
  // 响应总条数取值路径（面板 pagerTotalField，支持点路径；留空 = 顶层兜底键）
  const pagerTotalField = String((c as Record<string, unknown>).pagerTotalField || "");
  const pagerStateGlobal = `__wcTblPager_${uid}`;
  const refetchGlobal = `__wcTblFetch_${uid}`;
  const staticPageSize = Math.max(1, Math.floor(Number(c.pageSize) || 10));
  const showPageSizeOptions = c.showPageSizeOptions !== false;
  const showQuickJumper = c.showQuickJumper === true;
  // 分页栏外观：面板 pager* 字段的唯一解析入口（发布端静态档 / 运行时 / 编辑区共用同一份）
  const pagerStyle = resolveTablePagerStyle(c as Record<string, unknown>);

  // 静态 HTML 骨架（表头/表体/搜索框/工具栏/分页容器/样式/整体）
  const { styleTag, outer } = buildStaticHtml({
    uid,
    s,
    thStyle,
    emptyTdStyle,
    resizableColumns,
    showRowSelection,
    showRowExpand,
    spanAll,
    selHeaderCell,
    expandHeaderCell,
    selRowCell,
    detailField,
    isApi: !!isApi,
    virtualStatic,
    vs,
    showSearch,
    showExportCsv,
    showPagination,
    pagerStyle,
    searchPlaceholder: String(c.searchPlaceholder ?? i18n.t("codegen:cg.s_69")),
    hoverRule,
    rowSelectedRule,
    staticColumns,
    staticModel: bakedModel,
  });

  // 静态模式交互脚本：搜索过滤 / 分页 / 行选择 / 列宽拖拽 / 行展开 / 单元格编辑 / 数据岛 / 导出 / 冻结列
  const staticSearchScript = buildStaticSearchScript({ uid, showSearch, showPagination, virtualStatic });
  const staticPagerScript = buildStaticPagerScript({
    uid,
    showSearch,
    showPagination,
    staticPageSize,
    showPageSizeOptions,
    showQuickJumper,
    pagerStyle,
    pagerTotalField,
  });
  const staticResizeScript = buildStaticResizeScript({ uid, resizableColumns });
  const staticRowSelectScript = buildStaticRowSelectScript({ uid, showRowSelection, staticModel: bakedModel });
  const staticCsvDataScript = buildStaticCsvDataScript({
    uid,
    showExportCsv,
    editEnabled,
    isApi: !!isApi,
    virtualStatic,
    staticColumns,
    staticModel: bakedModel,
  });
  const csvExportScript = buildCsvExportScript({ uid, showExportCsv });
  const staticExpandScript = buildStaticExpandScript({ uid, showRowExpand, isApi: !!isApi, virtualStatic });
  const staticFrozenScript = buildStaticFrozenScript({ uid, frozenCount, s });
  const staticEditScript = buildStaticEditScript({
    uid,
    editEnabled,
    isApi: !!isApi,
    virtualStatic,
    editApiUrl,
    editApiMethod,
    editIdField,
    editAuthLiteral,
  });
  const staticVirtualBootstrap = buildStaticVirtualBootstrap({ uid, virtualStatic, staticColumns, staticModel: bakedModel });

  // 接口模式 / 静态虚拟滚动：运行时重建（同一份解析与样式口径的 JS 化）
  const thDecls: CssDecls = { ...s.th, ...(s.stickyHeader ? { position: "sticky", top: "0", zIndex: "1" } : {}) };
  const mountScript = buildMountScript({
    uid,
    showRowSelection,
    showRowExpand,
    detailField,
    vs,
    resizableColumns,
    editEnabled,
    editApiUrl,
    editApiMethod,
    editIdField,
    editAuthLiteral,
    panelColumns,
    frozenCount,
    s,
    staticColCount,
    emptyTdStyle,
    showSearch,
    showPagination,
    serverPaging,
    pagerStateGlobal: serverPaging ? pagerStateGlobal : "",
    refetchGlobal: serverPaging ? refetchGlobal : "",
    staticPageSize,
    showPageSizeOptions,
    showQuickJumper,
    pagerStyle,
    pagerTotalField,
    selCheckStyle,
    thDecls,
    rowFilters,
  });

  // 取数字段必须读**覆盖后**的配置（eff）。只把 isApi 判据接了覆盖解析是不够的：
  // 判出来走接口、loader 里却拿着组件自己的空地址 → 请求打向 "" 然后静默失败，
  // 用户看到的就是「选了数据源，表格还是空的」。
  const eff = bound.effective;
  const loader = dataLoaderScript({
    container: `var el = document.getElementById("${uid}-body");`,
    apiUrl: String(eff.apiUrl ?? ""),
    apiPath: String(eff.apiPath ?? ""),
    apiMethod: String(eff.apiMethod ?? "GET"),
    apiHeaders: String(eff.apiHeaders ?? ""),
    apiBody: String(eff.apiBody ?? ""),
    apiInterval: Number(eff.apiInterval ?? 0),
    apiDataPath: String(eff.apiDataPath ?? ""),
    apiMapping: normalizeResponseMapping(eff.responseMapping),
    authEnabled: readAuthEnabled(eff.authEnabled),
    renderBody: `if (window["__wcTbl_${uid}"]) window["__wcTbl_${uid}"](data, json);`,
    paging: serverPaging
      ? {
          pageExpr: `window[${JSON.stringify(pagerStateGlobal)}].page`,
          pageSizeExpr: `window[${JSON.stringify(pagerStateGlobal)}].pageSize`,
          refetchGlobal,
          pageKey: pageParamKeys.page,
          sizeKey: pageParamKeys.size,
        }
      : undefined,
  });

  if (!isApi) {
    if (virtualStatic) {
      // mountScript 先定义 __wcTbl_${uid}，bootstrap 再灌入编译期数据触发首屏渲染
      return `${styleTag}${outer}${mountScript}${staticVirtualBootstrap}${csvExportScript}${staticFrozenScript}`;
    }
    return `${styleTag}${outer}${staticSearchScript}${staticPagerScript}${staticResizeScript}${staticRowSelectScript}${staticCsvDataScript}${csvExportScript}${staticExpandScript}${staticFrozenScript}${staticEditScript}`;
  }
  return `${styleTag}${outer}${mountScript}${loader}${csvExportScript}`;
};