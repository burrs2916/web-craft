import i18n from "../core/i18n";
import { componentRegistry, lazy } from "./registryCore";
import { dataSourceSchemaFields, dataSourceSchemaFieldsNoStatic, treeApiFieldMapFields, treeLazyFields, treeSaveFields, treeVirtualFields } from "./dataSourceFields";
import type { ConfigField } from "../types/editor";
import {
  DEFAULT_TREE_DATA, hasUnifiedTableData, normalizeCalendarMarks, normalizeCalendarOverrides,
  maxMarksPerDate, calendarOverrideDiagnose, CALENDAR_ICON_SAMPLE, CALENDAR_ICON_OPTIONS,
  parseDescriptionItems, parseColumnDefs, resolveTreeData, inferTreeColumnDefs,
} from "./data/tableData";

// 分页口径（外部分页器联动 + 翻页取数参数名）与发布端 codegen 同源，别在这里另写 "page"/"pageSize"
import { PAGE_QUERY_KEY, PAGE_SIZE_QUERY_KEY } from "./data/paginationLink";

/**
 * 表格组件组注册
 *
 * 五个组件的共同约定（本次 2.0.0 统一收口，勿再各写一份）：
 * 1. **数据取值口径** → `editor/data/tableData.ts`（表头/行/描述项/树/分页模型/日历标记）
 * 2. **样式取值口径** → `editor/data/tableStyle.ts`（声明对象，编辑区展开进 sx、发布端 cssText 序列化）
 * 3. **动态数据接入** → `dataSourceSchemaFields`（全局数据源 / 静态 / 接口三态 + `authEnabled`
 *    三态：true 注入 Token、false 明确不注入、null 跟随站点全局认证态）
 * 4. 「能否绑定数据源」由 `registryCore.shouldInjectDataConfig` 决定：本组不属 layout/decoration，
 *    全部会获得统一数据源分组；因此这里显式声明 `dataSourceSchemaFields` 以控制字段顺序与文案。
 *
 * 认证联动：本组所有组件的 `authEnabled` 与认证组件组（登录表单 / 路由守卫 / OAuth）
 * 通过同一套运行时打通 —— 编辑区走 `useApiDataFetch` → `websiteAuthStore.buildAuthHeaders`；
 * 发布端走 `dataLoaderScript` 的 `window.__WC_AUTH_ENABLED` + `__WC_TOKEN_*`，并监听
 * `auth-state-change` 事件在登录/登出后立刻重取。三态语义两端严格一致。
 */
export function registerTableComponents(): void {

  // ─────────────────────────────────────────────────────────────
  // 表格
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "table",
    name: i18n.t("editor:registerTableComponents.name_表格_1088"),
    icon: "table_chart",
    description: i18n.t("editor:registerTableComponents.description_结构化数据表格_列定义模型_字段_类_1066"),
    category: "ccat_table",
    version: "2.1.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 500, height: 300 },
    minSize: { width: 200, height: 100 },
    defaultConfig: {
      // 内容 —— 统一表格编辑器（列定义 + 数据行同时管理）
      showHeader: true,
      tableData: {
        columns: [
          { field: "name", header: i18n.t("editor:registerTableComponents.header_1"), type: "text", align: "left", sortable: true, visible: true },
          { field: "price", header: i18n.t("editor:registerTableComponents.header_2"), type: "number", align: "right", sortable: true, visible: true },
          { field: "count", header: i18n.t("editor:registerTableComponents.header_3"), type: "number", align: "right", sortable: true, visible: true },
        ],
        rows: [
          { name: i18n.t("editor:registerTableComponents.name_苹果_1089"), price: 5.5, count: 10, detail: { 产地: i18n.t("editor:registerTableComponents.s_4"), 等级: "A" } },
          { name: i18n.t("editor:registerTableComponents.name_香蕉_1090"), price: 3.2, count: 20 },
          { name: i18n.t("editor:registerTableComponents.name_橙子_1091"), price: 4.8, count: 15 },
        ],
      },
      // 旧版兼容字段不再预置默认值：新拖入组件只带 tableData；旧文档里已有的
      // headers/rows/columnDefs/data/columnStyles 仍按原口径解析（resolve.ts 兼容链），
      // 兼容字段仅在 tableData 缺失/无列时才在面板显示。
      // 表头
      headerBgColor: "rgba(255,255,255,0.08)",
      headerColor: "#ffffff",
      headerFontSize: 13,
      headerFontWeight: "bold",
      headerHeight: 0,
      // 行
      rowColor: "rgba(255,255,255,0.75)",
      rowFontSize: 13,
      rowHeight: 40,
      density: "default",
      // cellPadY/cellPadX 不再预置：密度（density）提供默认档位，显式配置仍可覆盖
      // 斑马纹
      stripeEnabled: true,
      stripeColor: "rgba(255,255,255,0.04)",
      // 边框与圆角（px 口径）
      borderEnabled: true,
      borderColor: "rgba(255,255,255,0.12)",
      borderWidth: 1,
      borderStyle: "solid",
      borderRadius: 0,
      // 交互
      rowHoverEnabled: true,
      rowHoverBg: "rgba(255,255,255,0.06)",
      stickyHeader: false,
      // 行过滤规则（多规则 AND；口径 tableData/rows.ts，三端同源）
      rowFilters: "",
      // 高级（P4）：列宽拖拽 / 虚拟滚动
      resizableColumns: false,
      // 冻结列（P2）：冻结前 N 列，横向滚动时常驻左侧
      frozenColumns: 0,
      virtualScroll: false,
      virtualScrollHeight: 360,
      // 分页
      showPagination: false,
      pageSize: 10,
      showPageSizeOptions: true,
      showQuickJumper: false,
      // 行选择
      showRowSelection: false,
      // 行展开详情（与虚拟滚动互斥：详情行破坏等高窗口数学）
      showRowExpand: false,
      detailField: "detail",
      // 单元格编辑（多维第一档）：开启后双击可编辑类型单元格进入编辑态
      editEnabled: false,
      editApiUrl: "",
      editApiMethod: "PUT",
      editIdField: "id",
      // 导出
      exportCsv: false,
      // 空态
      emptyText: i18n.t("editor:registerTableComponents.emptyText_5"),
      emptyColor: "rgba(255,255,255,0.35)",
      emptyBg: "transparent",
      // 布局
      align: "left",
      overflow: "scroll",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TableRenderer").then(m => ({ default: m.TableRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "showHeader", label: i18n.t("editor:registerTableComponents.label_显示表头_1"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_638") },
      { key: "tableData", label: i18n.t("editor:registerTableComponents.label_表格数据_2"), type: "table-editor", group: i18n.t("editor:registerTableComponents.group_内容_639"),
        help: i18n.t("editor:registerTableComponents.help_列定义与数据行统一管理_添加列自动同_1108") },
      // 旧版兼容（tableData 有值时自动隐藏）
      { key: "columnDefs", label: i18n.t("editor:registerTableComponents.label_列定义_旧版兼容_3"), type: "list-editor", group: i18n.t("editor:registerTableComponents.group_内容_兼容_640"),
        help: i18n.t("editor:registerTableComponents.help_新版请用_表格数据_替代_1109"),
        addItemLabel: i18n.t("editor:registerTableComponents.addItemLabel_添加列_1297"), itemLabelKey: "header",
        itemFields: [
          { key: "field", label: i18n.t("editor:registerTableComponents.label_字段名_4"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_name_607") },
          { key: "header", label: i18n.t("editor:registerTableComponents.label_列标题_5"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_名称_608") },
          { key: "type", label: i18n.t("editor:registerTableComponents.label_数据类型_6"), type: "select", options: [
            { label: i18n.t("editor:registerTableComponents.label_文本_7"), value: "text" },
            { label: i18n.t("editor:registerTableComponents.label_数字_8"), value: "number" },
            { label: i18n.t("editor:registerTableComponents.label_日期_9"), value: "date" },
            { label: i18n.t("editor:registerTableComponents.label_布尔_10"), value: "boolean" },
            { label: i18n.t("editor:registerTableComponents.label_状态_11"), value: "status" },
            { label: i18n.t("editor:registerTableComponents.label_链接_12"), value: "link" },
            { label: i18n.t("editor:registerTableComponents.label_图片_13"), value: "image" },
            { label: i18n.t("editor:registerTableComponents.label_下拉_14"), value: "select" },
          ], defaultValue: "text" },
          { key: "options", label: i18n.t("editor:registerTableComponents.label_选项_逗号分隔_15"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_高_中_低_609"),
            help: i18n.t("editor:registerTableComponents.help_仅下拉_select_类型生效_1110") },
          { key: "width", label: i18n.t("editor:registerTableComponents.label_列宽_16"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_120px_610") },
          { key: "align", label: i18n.t("editor:registerTableComponents.label_对齐_17"), type: "select", options: [
            { label: i18n.t("editor:registerTableComponents.label_左对齐_18"), value: "left" },
            { label: i18n.t("editor:registerTableComponents.label_居中_19"), value: "center" },
            { label: i18n.t("editor:registerTableComponents.label_右对齐_20"), value: "right" },
          ], defaultValue: "left" },
          { key: "sortable", label: i18n.t("editor:registerTableComponents.label_允许排序_21"), type: "toggle", defaultValue: true },
          { key: "visible", label: i18n.t("editor:registerTableComponents.label_显示_22"), type: "toggle", defaultValue: true },
          { key: "editable", label: i18n.t("editor:registerTableComponents.label_可编辑_23"), type: "toggle", defaultValue: true,
            help: i18n.t("editor:registerTableComponents.help_仅编辑型类型_文本_数字_日期_布尔_1111") },
        ],
        hidden: hasUnifiedTableData,
      },
      { key: "data", label: i18n.t("editor:registerTableComponents.label_数据_旧版兼容_24"), type: "json-data", group: i18n.t("editor:registerTableComponents.group_内容_兼容_641"),
        help: i18n.t("editor:registerTableComponents.help_新版请用_表格数据_替代_1112"), hidden: hasUnifiedTableData },
      { key: "columnStyles", label: i18n.t("editor:registerTableComponents.label_列样式覆盖_旧版兼容_25"), type: "json-data", group: i18n.t("editor:registerTableComponents.group_内容_兼容_642"),
        help: i18n.t("editor:registerTableComponents.help_新版请用_表格数据_替代_1113"), hidden: hasUnifiedTableData },
      { key: "headers", label: i18n.t("editor:registerTableComponents.label_表头_旧版兼容_26"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_兼容_643"),
        help: i18n.t("editor:registerTableComponents.help_逗号分隔_推荐用_表格数据_替代_1114"), hidden: (c) =>
          hasUnifiedTableData(c) ||
          (Array.isArray(c.columnDefs) && c.columnDefs.length > 0),
      },
      { key: "rows", label: i18n.t("editor:registerTableComponents.label_行数据_旧版兼容_27"), type: "textarea", group: i18n.t("editor:registerTableComponents.group_内容_兼容_644"),
        help: i18n.t("editor:registerTableComponents.help_每行一个记录_列之间用英文逗号分隔_1115"), hidden: (c) =>
          hasUnifiedTableData(c) ||
          (Array.isArray(c.columnDefs) && c.columnDefs.length > 0),
      },
      // —— 数据源（共享字段组：全局源 / 静态 / 接口 + 认证三态）——
      ...dataSourceSchemaFields,
      // —— API 列识别（接口模式专用）：取数自动识别字段，勾选控显隐、下拉定单元格形态 ——
      { key: "apiColumns", label: i18n.t("editor:registerTableComponents.label_API_列识别_28"), type: "api-columns-picker", group: i18n.t("editor:registerTableComponents.group_内容_API_645"),
        help: i18n.t("editor:registerTableComponents.help_获取接口返回数据自动识别字段_勾选_1116"),
        // ⚠️ 绑定了全局数据源同样需要列识别（GlobalDataSourceSelect 只写 dataSourceId 不写 dataMode），
        //    故 hidden 判据须含 `|| dataSourceId`，否则绑定源组件看不到列识别入口。
        hidden: (c) => c.dataMode !== "api" && !c.dataSourceId },
      // —— 表头样式 ——
      { key: "headerBgColor", label: i18n.t("editor:registerTableComponents.label_表头背景色_29"), type: "color", group: i18n.t("editor:registerTableComponents.group_表头_646"), hidden: (c) => c.showHeader === false },
      { key: "headerColor", label: i18n.t("editor:registerTableComponents.label_表头文字颜色_30"), type: "color", group: i18n.t("editor:registerTableComponents.group_表头_647"), hidden: (c) => c.showHeader === false },
      { key: "headerFontSize", label: i18n.t("editor:registerTableComponents.label_表头字号_31"), type: "number", min: 8, max: 32, group: i18n.t("editor:registerTableComponents.group_表头_648"), hidden: (c) => c.showHeader === false },
      { key: "headerFontWeight", label: i18n.t("editor:registerTableComponents.label_表头字重_32"), type: "select", group: i18n.t("editor:registerTableComponents.group_表头_649"), hidden: (c) => c.showHeader === false,
        options: [
          { label: i18n.t("editor:registerTableComponents.label_常规_33"), value: "normal" },
          { label: i18n.t("editor:registerTableComponents.label_中等_34"), value: "medium" },
          { label: i18n.t("editor:registerTableComponents.label_加粗_35"), value: "bold" },
        ] },
      { key: "headerHeight", label: i18n.t("editor:registerTableComponents.label_表头高度_36"), type: "number", min: 0, max: 200, group: i18n.t("editor:registerTableComponents.group_表头_650"),
        help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1117"), hidden: (c) => c.showHeader === false },
      // —— 行样式 ——
      { key: "rowColor", label: i18n.t("editor:registerTableComponents.label_行文字颜色_37"), type: "color", group: i18n.t("editor:registerTableComponents.group_行样式_651") },
      { key: "rowFontSize", label: i18n.t("editor:registerTableComponents.label_行字号_38"), type: "number", min: 8, max: 32, group: i18n.t("editor:registerTableComponents.group_行样式_652") },
      { key: "rowHeight", label: i18n.t("editor:registerTableComponents.label_行高_39"), type: "number", min: 20, max: 200, group: i18n.t("editor:registerTableComponents.group_行样式_653") },
      { key: "density", label: i18n.t("editor:registerTableComponents.label_密度_40"), type: "select", group: i18n.t("editor:registerTableComponents.group_行样式_654"),
        help: i18n.t("editor:registerTableComponents.help_影响单元格默认内边距_显式配置_单元_1118"), options: [
          { label: i18n.t("editor:registerTableComponents.label_紧凑_41"), value: "compact" },
          { label: i18n.t("editor:registerTableComponents.label_默认_42"), value: "default" },
          { label: i18n.t("editor:registerTableComponents.label_宽松_43"), value: "comfortable" },
        ] },
      { key: "cellPadY", label: i18n.t("editor:registerTableComponents.label_单元格纵向内边距_44"), type: "number", min: 0, max: 40, group: i18n.t("editor:registerTableComponents.group_行样式_655") },
      { key: "cellPadX", label: i18n.t("editor:registerTableComponents.label_单元格横向内边距_45"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_行样式_656") },
      // —— 斑马纹 ——
      { key: "stripeEnabled", label: i18n.t("editor:registerTableComponents.label_斑马纹_46"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_斑马纹_657") },
      { key: "stripeColor", label: i18n.t("editor:registerTableComponents.label_斑马纹颜色_47"), type: "color", group: i18n.t("editor:registerTableComponents.group_斑马纹_658"), hidden: (c) => !c.stripeEnabled },
      // —— 边框与圆角 ——
      { key: "borderEnabled", label: i18n.t("editor:registerTableComponents.label_显示边框_48"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_边框_659") },
      { key: "borderColor", label: i18n.t("editor:registerTableComponents.label_边框颜色_49"), type: "color", group: i18n.t("editor:registerTableComponents.group_边框_660"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:registerTableComponents.label_边框宽度_50"), type: "number", min: 0, max: 8, group: i18n.t("editor:registerTableComponents.group_边框_661"), hidden: (c) => !c.borderEnabled },
      { key: "borderStyle", label: i18n.t("editor:registerTableComponents.label_边框线型_51"), type: "select", group: i18n.t("editor:registerTableComponents.group_边框_662"), hidden: (c) => !c.borderEnabled,
        options: [
          { label: i18n.t("editor:registerTableComponents.label_实线_52"), value: "solid" },
          { label: i18n.t("editor:registerTableComponents.label_虚线_53"), value: "dashed" },
          { label: i18n.t("editor:registerTableComponents.label_点线_54"), value: "dotted" },
        ] },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_圆角_55"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_边框_663") },
      // —— 交互 ——
      { key: "rowFilters", label: i18n.t("editor:registerTableComponents.label_行过滤规则_56"), type: "row-filters", group: i18n.t("editor:registerTableComponents.group_交互_664"),
        help: i18n.t("editor:registerTableComponents.help_按字段值筛选行_多条规则需同时满足_1119") },
      { key: "showSearch", label: i18n.t("editor:registerTableComponents.label_显示搜索框_57"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_665"),
        help: i18n.t("editor:registerTableComponents.help_在表格顶部显示实时搜索输入框_按任意_1120") },
      { key: "searchPlaceholder", label: i18n.t("editor:registerTableComponents.label_搜索占位文字_58"), type: "text", group: i18n.t("editor:registerTableComponents.group_交互_666"), hidden: (c) => c.showSearch !== true },
      { key: "rowHoverEnabled", label: i18n.t("editor:registerTableComponents.label_行悬浮高亮_59"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_667") },
      { key: "rowHoverBg", label: i18n.t("editor:registerTableComponents.label_悬浮背景色_60"), type: "color", group: i18n.t("editor:registerTableComponents.group_交互_668"), hidden: (c) => c.rowHoverEnabled === false },
      { key: "stickyHeader", label: i18n.t("editor:registerTableComponents.label_固定表头_61"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_669"),
        help: i18n.t("editor:registerTableComponents.help_纵向滚动时表头保持在顶部_1121") },
      { key: "showPagination", label: i18n.t("editor:registerTableComponents.label_显示分页_62"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_分页_670"),
        help: i18n.t("editor:registerTableComponents.help_在表格底部显示分页控件_页码导航_每_1122"),
        // ⚠️ 开关不能吃掉自己：这里曾有 hidden: c.showPagination !== true || ...，
        // 而 defaultConfig.showPagination = false → 开关关闭时整组 19 个字段（含开关本身）
        // 全部不可见，用户永远打不开分页（实测报障「分页属性好像没有实现」）。
        // 虚拟滚动下分页不渲染是事实，用 diagnose 说出来，不用 hidden 藏起来。
        diagnose: (c) =>
          c.paginationMode === "external"
            ? {
                level: "warn" as const,
                text: i18n.t("editor:registerTableComponents.text_原配的外部分页器组件已从组件中心移除_1083"),
                detail: i18n.t("editor:registerTableComponents.detail_独立分页器不是一个能独立使用的组件_1303"),
              }
            : c.virtualScroll === true
              ? {
                  level: "warn" as const,
                  text: i18n.t("editor:registerTableComponents.text_已开启虚拟滚动_分页栏不会渲染_1084"),
                  detail: i18n.t("editor:registerTableComponents.detail_虚拟滚动与分页互斥_表格按视口高度整_1304"),
                }
              : null },
      { key: "pageSize", label: i18n.t("editor:registerTableComponents.label_每页条数_63"), type: "number", min: 1, max: 500, group: i18n.t("editor:registerTableComponents.group_分页_671"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true },
      { key: "showPageSizeOptions", label: i18n.t("editor:registerTableComponents.label_显示每页条数选择_64"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_分页_672"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true },
      { key: "showQuickJumper", label: i18n.t("editor:registerTableComponents.label_快速跳转_65"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_分页_673"),
        help: i18n.t("editor:registerTableComponents.help_分页栏显示_跳至_页码_页_输入后回_1123"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true },
      // 级联下游：只在快速跳转开着时才有意义（下游引用上游，合法）
      { key: "pagerGoButton", label: i18n.t("editor:registerTableComponents.label_跳转按钮_66"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_分页_674"),
        help: i18n.t("editor:registerTableComponents.help_快速跳转输入框旁显示_跳_按钮_不开_1124"),
        hidden: (c) => c.showQuickJumper !== true || c.showPagination !== true || c.virtualScroll === true },
      // 分页来源：表格内置分页 / 不分页。
      // 缺省不预置字段（旧文档按 showPagination 推导为 builtin）；修改此处不影响既有页面兼容性。
      //
      // ⚠️ 面板不再给「外部分页器组件（external）」这一档：独立 `pagination` 组件已从
      // 组件中心下线（见下方注册处的说明），用户不可能再指出一个分页器 id —— 面板留着
      // 这档就是"能选但指不到东西"的死路（早年的铁律：选了不生效 = 面板骗人）。
      // 老场景 config 里如果还留着 `paginationMode:"external"` + `paginationTargetId`，
      // `editor/data/paginationLink.ts` 的 `readPaginationSource` 照旧认它，表格仍只切行、
      // 不画自带页码，行为与下线前一模一样。
      { key: "paginationMode", label: i18n.t("editor:registerTableComponents.label_分页来源_67"), type: "select", group: i18n.t("editor:registerTableComponents.group_分页_675"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_表格内置分页_68"), value: "builtin" },
          { label: i18n.t("editor:registerTableComponents.label_不分页_69"), value: "off" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        help: i18n.t("editor:registerTableComponents.help_分页是表格的启动项_表格底部那条分页_1125") },
      // 翻页取数：默认「前端切页」= 老行为；选「接口分页」后翻页会把 page/pageSize 拼进请求参数重新取。
      { key: "pagingFetch", label: i18n.t("editor:registerTableComponents.label_翻页取数_70"), type: "select", group: i18n.t("editor:registerTableComponents.group_分页_676"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_前端切页_默认_71"), value: "client" },
          { label: i18n.t("editor:registerTableComponents.label_接口分页_带分页参数_72"), value: "server" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        help: i18n.t(`editor:registerTableComponents.t_6`),
        diagnose: (c) => {
          if (c.pagingFetch !== "server") return null;
          const isApiMode = c.dataMode === "api" || String(c.apiUrl ?? "") || String(c.apiPath ?? "");
          if (!isApiMode) return { level: "warn" as const, text: i18n.t("editor:registerTableComponents.text_当前不是接口模式_翻页取数不会生效_1085") };
          // 输出最终请求形态（调试提示：参数名与接口不一致是最常见的接入错误）
          const pk = String(c.pagerPageParam || PAGE_QUERY_KEY);
          const sk = String(c.pagerPageSizeParam || PAGE_SIZE_QUERY_KEY);
          return {
            level: "info" as const,
            text: i18n.t(`editor:registerTableComponents.t_7`, { p0: pk, p1: sk }),
            detail: i18n.t("editor:registerTableComponents.detail_参数名与接口不一致时_用下面两栏_页_1305"),
          };
        },
      },
      // 级联下游：只有「接口分页」才需要改参数名
      { key: "pagerPageParam", label: i18n.t("editor:registerTableComponents.label_页码参数名_73"), type: "text", group: i18n.t("editor:registerTableComponents.group_分页_677"),
        help: i18n.t("editor:registerTableComponents.help_翻页时拼进请求的页码参数名_如_pa_1126"),
        hidden: (c) => c.pagingFetch !== "server" || c.showPagination !== true || c.virtualScroll === true,
        placeholder: "page" },
      { key: "pagerPageSizeParam", label: i18n.t("editor:registerTableComponents.label_条数参数名_74"), type: "text", group: i18n.t("editor:registerTableComponents.group_分页_678"),
        help: i18n.t("editor:registerTableComponents.help_翻页时拼进请求的每页条数参数名_如_1127"),
        hidden: (c) => c.pagingFetch !== "server" || c.showPagination !== true || c.virtualScroll === true,
        placeholder: "pageSize" },
      { key: "pagerTotalField", label: i18n.t("editor:registerTableComponents.label_总条数取值路径_75"), type: "text", group: i18n.t("editor:registerTableComponents.group_分页_679"),
        help: i18n.t("editor:registerTableComponents.help_响应里总条数的取值路径_支持点路径_1128"),
        hidden: (c) => c.pagingFetch !== "server" || c.showPagination !== true || c.virtualScroll === true,
        placeholder: "total" },
      // —— 分页栏外观 ——
      // 分页是表格的启动项：开关/条数/取数在上面那几条；这里的字段只管分页栏长什么样。
      // 解析口径唯一在 `editor/data/tableStyle.ts` 的 resolveTablePagerStyle，发布端与编辑区共用同一份。
      // ⚠️ 每项默认值 = 改造前 buildPagerHtml 里的硬编码值（26px/12px、#2196F3、0.75 按钮文字、
      // 0.4 次级文字、透明底、0.12 边框、4px 间距、居右）——老页面一个字段都不设产出不变（零回归）。
      { key: "pagerSize", label: i18n.t("editor:registerTableComponents.label_按钮尺寸_76"), type: "select", group: i18n.t("editor:registerTableComponents.group_分页_680"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_默认_26px_77"), value: "table" },
          { label: i18n.t("editor:registerTableComponents.label_紧凑_24px_78"), value: "small" },
          { label: i18n.t("editor:registerTableComponents.label_中等_32px_79"), value: "medium" },
          { label: i18n.t("editor:registerTableComponents.label_宽松_40px_80"), value: "large" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        help: i18n.t("editor:registerTableComponents.help_分页栏按钮边长与字号_默认档_26p_1129") },
      { key: "pagerShape", label: i18n.t("editor:registerTableComponents.label_按钮形状_81"), type: "select", group: i18n.t("editor:registerTableComponents.group_分页_681"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_直角_82"), value: "square" },
          { label: i18n.t("editor:registerTableComponents.label_圆形_83"), value: "round" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerBorderRadius", label: i18n.t("editor:registerTableComponents.label_按钮圆角_84"), type: "number", min: 0, max: 40, group: i18n.t("editor:registerTableComponents.group_分页_682"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true || c.pagerShape === "round",
        help: i18n.t("editor:registerTableComponents.help_按钮圆角_px_形状选_圆形_时强制_1130") },
      { key: "pagerGap", label: i18n.t("editor:registerTableComponents.label_按钮间距_85"), type: "number", min: 0, max: 32, group: i18n.t("editor:registerTableComponents.group_分页_683"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerAlign", label: i18n.t("editor:registerTableComponents.label_分页栏对齐_86"), type: "select", group: i18n.t("editor:registerTableComponents.group_分页_684"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_居左_87"), value: "left" },
          { label: i18n.t("editor:registerTableComponents.label_居中_88"), value: "center" },
          { label: i18n.t("editor:registerTableComponents.label_居右_默认_89"), value: "right" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerMaxButtons", label: i18n.t("editor:registerTableComponents.label_最多页码数_90"), type: "number", min: 3, max: 9, group: i18n.t("editor:registerTableComponents.group_分页_685"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        help: i18n.t("editor:registerTableComponents.help_页码区最多显示几项_含首尾页与省略号_1131") },
      { key: "pagerColor", label: i18n.t("editor:registerTableComponents.label_主色_选中页底色_91"), type: "color", group: i18n.t("editor:registerTableComponents.group_分页_686"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerActiveTextColor", label: i18n.t("editor:registerTableComponents.label_选中页文字色_92"), type: "color", group: i18n.t("editor:registerTableComponents.group_分页_687"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerTextColor", label: i18n.t("editor:registerTableComponents.label_按钮文字色_93"), type: "color", group: i18n.t("editor:registerTableComponents.group_分页_688"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerTotalColor", label: i18n.t("editor:registerTableComponents.label_共_N_条_与省略号色_94"), type: "color", group: i18n.t("editor:registerTableComponents.group_分页_689"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerTotalText", label: i18n.t("editor:registerTableComponents.label_总条数文案_95"), type: "text", group: i18n.t("editor:registerTableComponents.group_分页_690"),
        help: i18n.t("editor:registerTableComponents.help_n_会替换成实际条数_如_共_n_1132"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true },
      { key: "pagerBgColor", label: i18n.t("editor:registerTableComponents.label_分页栏背景色_96"), type: "color", group: i18n.t("editor:registerTableComponents.group_分页_691"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerBorderColor", label: i18n.t("editor:registerTableComponents.label_边框色_97"), type: "color", group: i18n.t("editor:registerTableComponents.group_分页_692"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerBorderEnabled", label: i18n.t("editor:registerTableComponents.label_显示按钮边框_98"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_分页_693"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      // 悬浮底色：发布端 buildPagerHtml 走 inline style，`:hover` 写不进 inline，
// 目前**只有编辑画布会真的变**（老发布端也没有 hover 态，保持不动）。
// 与其让这条字段静默半生效，不如把话说清楚 —— 否则用户改完发布页发现没反应。
{ key: "pagerHoverBg", label: i18n.t("editor:registerTableComponents.label_悬浮底色_99"), type: "color", group: i18n.t("editor:registerTableComponents.group_分页_694"),
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        diagnose: () => ({
          level: "info" as const,
          text: i18n.t("editor:registerTableComponents.text_悬浮底色只在编辑画布实时预览生效_1086"),
          detail: i18n.t("editor:registerTableComponents.detail_发布端分页按钮仍是_inline_s_1306"),
        }),
      },
      { key: "showRowSelection", label: i18n.t("editor:registerTableComponents.label_行选择_复选框_100"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_695"),
        help: i18n.t("editor:registerTableComponents.help_首列显示复选框_支持全选_单选_反选_1133") },
      { key: "showRowExpand", label: i18n.t("editor:registerTableComponents.label_行展开详情_101"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_696"),
        help: i18n.t("editor:registerTableComponents.help_行首显示展开箭头_展开后显示详情行_1134") },
      { key: "detailField", label: i18n.t("editor:registerTableComponents.label_详情字段名_102"), type: "text", group: i18n.t("editor:registerTableComponents.group_交互_697"),
        hidden: (c) => c.showRowExpand !== true,
        help: i18n.t('editor:registerTableComponents.help_行对象中承载详情的字段_对象_键值对_1296') },
      // —— 单元格编辑（多维第一档）——
      { key: "editEnabled", label: i18n.t("editor:registerTableComponents.label_单元格编辑_103"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_编辑_698"),
        help: i18n.t("editor:registerTableComponents.help_开启后双击可编辑类型_文本_数字_日_1135") },
      { key: "editApiUrl", label: i18n.t("editor:registerTableComponents.label_写回接口地址_104"), type: "text", group: i18n.t("editor:registerTableComponents.group_编辑_699"),
        hidden: (c) => c.editEnabled !== true,
        help: i18n.t("editor:registerTableComponents.help_留空_仅本地修改不写回服务器_请求体_1136") },
      { key: "editApiMethod", label: i18n.t("editor:registerTableComponents.label_写回方法_105"), type: "select", group: i18n.t("editor:registerTableComponents.group_编辑_700"),
        hidden: (c) => c.editEnabled !== true,
        options: [
          { label: "PUT", value: "PUT" },
          { label: "POST", value: "POST" },
          { label: "PATCH", value: "PATCH" },
        ] },
      { key: "editIdField", label: i18n.t("editor:registerTableComponents.label_行主键字段_106"), type: "text", group: i18n.t("editor:registerTableComponents.group_编辑_701"),
        hidden: (c) => c.editEnabled !== true,
        help: i18n.t("editor:registerTableComponents.help_写回请求体中标识行的字段名_行数据里_1137") },
      { key: "resizableColumns", label: i18n.t("editor:registerTableComponents.label_列宽拖拽_107"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_702"),
        help: i18n.t("editor:registerTableComponents.help_表头右侧出现拖拽手柄_拖动调整列宽_1138") },
      { key: "frozenColumns", label: i18n.t("editor:registerTableComponents.label_冻结列数_108"), type: "number", min: 0, max: 10, group: i18n.t("editor:registerTableComponents.group_交互_703"),
        help: i18n.t("editor:registerTableComponents.help_冻结前_N_列_横向滚动时这些列常驻_1139") },
      { key: "virtualScroll", label: i18n.t("editor:registerTableComponents.label_虚拟滚动_109"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_704"),
        help: i18n.t("editor:registerTableComponents.help_大数据量_万行级_下仅渲染可视区行_1140") },
      { key: "virtualScrollHeight", label: i18n.t("editor:registerTableComponents.label_滚动区高度_110"), type: "number", min: 120, max: 2000, group: i18n.t("editor:registerTableComponents.group_交互_705"),
        hidden: (c) => c.virtualScroll !== true,
        help: i18n.t("editor:registerTableComponents.help_虚拟滚动模式下表格滚动区的高度_px_1141") },
      { key: "exportCsv", label: i18n.t("editor:registerTableComponents.label_允许导出_CSV_111"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_706"),
        help: i18n.t("editor:registerTableComponents.help_在表格顶部显示_导出_CSV_按钮_1142") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_112"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_707") },
      { key: "emptyColor", label: i18n.t("editor:registerTableComponents.label_空态文字颜色_113"), type: "color", group: i18n.t("editor:registerTableComponents.group_空态_708") },
      { key: "emptyBg", label: i18n.t("editor:registerTableComponents.label_空态背景色_114"), type: "color", group: i18n.t("editor:registerTableComponents.group_空态_709") },
      // —— 布局 ——
      { key: "align", label: i18n.t("editor:registerTableComponents.label_文字对齐_115"), type: "select", group: i18n.t("editor:registerTableComponents.group_布局_710"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_左对齐_116"), value: "left" },
          { label: i18n.t("editor:registerTableComponents.label_居中_117"), value: "center" },
          { label: i18n.t("editor:registerTableComponents.label_右对齐_118"), value: "right" },
        ] },
      { key: "overflow", label: i18n.t("editor:registerTableComponents.label_内容溢出_119"), type: "select", group: i18n.t("editor:registerTableComponents.group_布局_711"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_横向滚动_120"), value: "scroll" },
          { label: i18n.t("editor:registerTableComponents.label_隐藏_121"), value: "hidden" },
        ] },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // ─────────────────────────────────────────────────────────────
  // 日历
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "calendar",
    name: i18n.t("editor:registerTableComponents.name_日历_1092"),
    icon: "calendar_month",
    description: i18n.t("editor:registerTableComponents.description_月视图日历_日期选择_今日高亮_周末_1067"),
    category: "ccat_table",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 280, height: 260 },
    minSize: { width: 200, height: 200 },
    defaultConfig: {
      value: "",
      // 目标客户在海外 → 新日历默认周一起始（ISO 8601）；老配置没有这个键，解析仍走 0（零回归）
      weekStartsOn: 1,
      // 新日历默认中文文案；老配置没有 locale 键 → calendarLocale 回落 zh（零回归）
      locale: "zh",
      disabled: false,
      showNav: true,
      showTodayHighlight: true,
      showWeekend: true,
      showGridLines: true,
      // 标记（接口/静态）
      marks: "",
      markLabelMode: "dot",
      markColor: "#FF9800",
      // 内容：无空白格 + 国际重点日（老配置无这两个键 → 零回归；相邻月补位反过来默认开）
      showAdjacentDays: true,
      showIntlDays: true,
      intlDayColor: "rgba(255,255,255,0.62)",
      cellOverrides: "",
      // 导航
      showTodayButton: true,
      // 样式
      headerColor: "#ffffff",
      headerBgColor: "rgba(255,255,255,0.08)",
      weekdayColor: "",
      dayColor: "rgba(255,255,255,0.75)",
      weekendColor: "rgba(255,255,255,0.45)",
      selectedBgColor: "#2196F3",
      selectedTextColor: "#ffffff",
      todayBorderColor: "#FF9800",
      todayBgColor: "transparent",
      gridLineColor: "rgba(255,255,255,0.08)",
      borderWidth: 1,
      borderColor: "rgba(255,255,255,0.15)",
      // 行高：新组件预置 "fill"（自适应高度）—— 老配置存的是 `fillHeight: true` + 另一档 cellSize，
      // 解析器按「cellSize 优先、fillHeight 兜底」换算，零回归
      cellSize: "fill",
      fontSize: 13,
      headerFontSize: 14,
      weekdayFontSize: 12,
      borderRadius: 6,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/CalendarRenderer").then(m => ({ default: m.CalendarRenderer }))),
    configSchema: [
      // —— 内容 ——
      // 原 8 个平铺字段（默认日期/周起始/语种/只读 + 导航/今天按钮/标题字号/标题色）+
      // **三套外观预设** 收成一个复合控件。
      // 预设是这一批的重点：复合控件把「选择」组织起来了，但用户仍要逐项调；
      // 海外普通用户要的是"看起来对就行"，一键套用三套常见方案（极简/活动日程/节假日）。
      // ⚠️ 写回仍是原来这些 key —— 预设不改解析器、不改 codegen，套用后与手调完全同源。
      { key: "calendarBasic", label: i18n.t("editor:registerTableComponents.label_外观预设_日历外观_顶部_122"), type: "calendar-basic-editor", group: i18n.t("editor:registerTableComponents.group_内容_712"),
        help: i18n.t("editor:registerTableComponents.help_先选一套预设_再按需单独微调每一项_1143") },
      // —— 数据源 ——
      // ⚠️ 用 NoStatic 变体，不给「静态数据」入口（三个理由）：
      //   ① 它的编辑器就是 JSON 表格 + 右上角「高级模式（JSON）」，普通用户不会用；
      //   ② 它和下面「日期标记」是**两个入口干同一件事**，而 resolveCalendarMarks 里
      //      staticData 优先级**高于** marks —— 用户在标记里配半天，上面非空就全被盖掉，
      //      改了看不到效果（面板骗人，且是静默的）；
      //   ③ 日历的内容就是「日期标记」，跟面包屑/步骤条/列表同类，条目编辑器已足够承载。
      // 老配置里的 staticData 仍会被 resolveCalendarMarks 读到（零回归），只是不再作为入口暴露。
      ...dataSourceSchemaFieldsNoStatic,
      // —— 标记 ——
      // 【编辑态联动】画布上点某一天 → 这里出现「正在配置这一天」的单日设置。
      // 放在最前面：用户点完格子第一眼要看到的是「我在配哪天 + 这一天的全部能力」，
      // 下面的批量列表是补充而不是替代（配 20 天仍然靠列表）。
      // 没有选中日就整块不渲染 → 不占属性栏空间（面板内 return null，不是 hidden 占位）。
      //
      // ⚠️ key 刻意**不叫 cellOverrides**：这个字段自己不存数据，只负责读写 cellOverrides。
      // 叫同一个 key 会让「schema.find('cellOverrides')` 拿到单日面板而不是真列表，
      // 诊断/校验/测试全都会指向错的那个 —— 面板里同名 key 必须是唯一 owner。
      { key: "focusedDay", label: i18n.t("editor:registerTableComponents.label_单日设置_123"), type: "calendar-day-editor", group: i18n.t("editor:registerTableComponents.group_单元格_713"),
        help: i18n.t("editor:registerTableComponents.help_在画布上点日历里的任意一天_这里就会_1144") },
      // 逐条可视化添加（不是 JSON 文本框）：目标客户是普通用户，手写数组填不出来
      { key: "marks", label: i18n.t("editor:registerTableComponents.label_日期标记_124"), type: "list-editor", group: i18n.t("editor:registerTableComponents.group_单元格_714"),
        itemLabelKey: "date", itemSummaryKeys: ["label"], addItemLabel: i18n.t("editor:registerTableComponents.addItemLabel_添加标记_1298"),
        help: i18n.t("editor:registerTableComponents.help_逐条添加_选日期_填文字_选颜色_同_1145"),
        itemNormalize: (raw) => normalizeCalendarMarks(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          // ⚠️ 这里刻意**不设** readOnly：批量加新的一天必须能填日期。
          // 只把「更快的方式」写在 label/help 里指向上面的单日设置（画布点一下就能配）。
          { key: "date", label: i18n.t("editor:registerTableComponents.label_日期_点画布上那一天更快_125"), type: "date", defaultValue: "" },
          { key: "label", label: i18n.t("editor:registerTableComponents.label_标记文字_126"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_Product_Launch_611") },
          { key: "color", label: i18n.t("editor:registerTableComponents.label_标记颜色_127"), type: "color", defaultValue: "" },
        ],
        diagnose: (c) => {
          // 老配置可能存过 staticData，而它的优先级高于本列表 —— 不报出来就是「配了没反应」
          const legacy = normalizeCalendarMarks(c.staticData);
          if (legacy.length > 0 && String(c.dataMode ?? "static") !== "api") {
            return {
              level: "warn" as const,
              text: i18n.t(`editor:registerTableComponents.t_8`, { p0: legacy.length }),
              detail: i18n.t("editor:registerTableComponents.detail_旧数据的优先级高于下面这份标记列表_1307"),
            };
          }
          const marks = normalizeCalendarMarks(c.marks);
          if (marks.length === 0) return null;
          const max = maxMarksPerDate(marks);
          if (max > 3) {
            return { level: "warn" as const, text: i18n.t(`editor:registerTableComponents.t_9`, { p0: max }), detail: i18n.t("editor:registerTableComponents.detail_每格最多显示_3_个标记_多余的会被_1308") };
          }
          return null;
        },
      },
      // 三档已完整覆盖「要不要圆点」：dot=只圆点 / label=只文字 / both=两者都要。
      // 2026-10-06 删掉了独立的 showMarkDot 开关 —— 渲染端是
      // `showDots = SHOW_MARK && LABEL_MODE !== 'label'`，所以「标记样式=文字 + 关闭圆点」
      // 与「标记样式=文字」是同一个画面，两处能配同一件事 = 冗余控件。
      // 解析器仍认老配置里的 showMarkDot（`markLabelMode=label` 时照旧不出圆点，零回归）。
      { key: "markLabelMode", label: i18n.t("editor:registerTableComponents.label_标记样式_128"), type: "select", group: i18n.t("editor:registerTableComponents.group_单元格_715"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_只显示圆点_129"), value: "dot" },
          { label: i18n.t("editor:registerTableComponents.label_只显示文字_130"), value: "label" },
          { label: i18n.t("editor:registerTableComponents.label_圆点_文字_131"), value: "both" },
        ],
        help: i18n.t("editor:registerTableComponents.help_文字档显示每天第一个标记的_labe_1146") },
      { key: "markColor", label: i18n.t("editor:registerTableComponents.label_标记颜色_132"), type: "color", group: i18n.t("editor:registerTableComponents.group_单元格_716"),
        help: i18n.t("editor:registerTableComponents.help_没配色的标记用这个颜色_单条标记自己_1147"),
        // 全局色与「每条标记自带颜色」优先级相反，且过去完全静默 ——
        // 用户改了全局色却看到部分标记没变，属于「面板骗人」，必须报出来
        diagnose: (c) => {
          const marks = normalizeCalendarMarks(c.marks);
          const colored = marks.filter((m) => m.color).length;
          if (colored === 0) return null;
          if (colored === marks.length) {
            return { level: "info" as const, text: i18n.t("editor:registerTableComponents.text_所有标记都配了自己的颜色_1087"), detail: i18n.t("editor:registerTableComponents.detail_这个_标记颜色_对它们全部不生效_可_1309") };
          }
          return {
            level: "warn" as const,
            text: i18n.t(`editor:registerTableComponents.t_10`, { p0: colored, p1: marks.length }),
            detail: i18n.t("editor:registerTableComponents.detail_这些标记用各自的颜色_其余用上面这个_1310"),
          };
        } },
      // —— 每格自定义 ——
      { key: "cellOverrides", label: i18n.t("editor:registerTableComponents.label_每格自定义_133"), type: "list-editor", group: i18n.t("editor:registerTableComponents.group_单元格_717"),
        itemLabelKey: "date", itemSummaryKeys: ["label", "subLabel"], addItemLabel: i18n.t("editor:registerTableComponents.addItemLabel_自定义一格_1299"),
        help: i18n.t(`editor:registerTableComponents.t_11`, { p0: CALENDAR_ICON_SAMPLE.join(" / ") }),
        itemNormalize: (raw) => normalizeCalendarOverrides(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          { key: "date", label: i18n.t("editor:registerTableComponents.label_日期_点画布上那一天更快_134"), type: "date", defaultValue: "" },
          { key: "label", label: i18n.t("editor:registerTableComponents.label_提示文字_135"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_Christmas_612") },
          { key: "subLabel", label: i18n.t("editor:registerTableComponents.label_副提示_可空_136"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_小字_显示在提示文字下方_613") },
          { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_137"), type: "icon-picker", defaultValue: "", options: CALENDAR_ICON_OPTIONS,
            help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_只列发布端真收录的_1148") },
          { key: "bgColor", label: i18n.t("editor:registerTableComponents.label_格子背景_138"), type: "color", defaultValue: "", group: i18n.t("editor:registerTableComponents.group_配色与字号_718") },
          { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_139"), type: "color", defaultValue: "" },
          { key: "borderColor", label: i18n.t("editor:registerTableComponents.label_边框颜色_140"), type: "color", defaultValue: "", help: i18n.t("editor:registerTableComponents.help_留空_不画边框_1149") },
          { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_日号字号_141"), type: "number", min: 8, max: 48, defaultValue: undefined },
          { key: "labelFontSize", label: i18n.t("editor:registerTableComponents.label_提示文字字号_142"), type: "number", min: 8, max: 32, defaultValue: undefined },
          { key: "iconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_143"), type: "number", min: 8, max: 64, defaultValue: undefined },
        ],
        diagnose: (c) => {
          const warns = calendarOverrideDiagnose(c.cellOverrides);
          if (warns.length === 0) return null;
          return { level: "warn" as const, text: warns[0], detail: warns.join("；") };
        },
      },
      // —— 无空白格 / 国际重点日 ——
      { key: "showWeekNumber", label: i18n.t("editor:registerTableComponents.label_显示_ISO_周数_144"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_单元格_719"),
        help: i18n.t("editor:registerTableComponents.help_左侧加一列周数_1_53_周一为一周_1150") },
      { key: "showAdjacentDays", label: i18n.t("editor:registerTableComponents.label_首尾补相邻月日期_无空白格_145"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_单元格_720"),
        help: i18n.t("editor:registerTableComponents.help_开_首尾格显示上_下月日期_淡化显示_1151") },
      { key: "adjacentOpacity", label: i18n.t("editor:registerTableComponents.label_相邻月日期淡化_146"), type: "number", min: 0.1, max: 1, step: 0.05, group: i18n.t("editor:registerTableComponents.group_单元格_721"),
        hidden: (c) => c.showAdjacentDays === false,
        help: i18n.t("editor:registerTableComponents.help_上下月补位格的数字透明度_0_1_1_1152") },
      { key: "showIntlDays", label: i18n.t("editor:registerTableComponents.label_标注国际重点日_147"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_单元格_722"),
        help: i18n.t("editor:registerTableComponents.help_元旦_情人节_愚人节_劳动节_母亲节_1153") },
      { key: "intlDayColor", label: i18n.t("editor:registerTableComponents.label_重点日提示文字色_148"), type: "color", group: i18n.t("editor:registerTableComponents.group_单元格_723"),
        hidden: (c) => c.showIntlDays !== true,
        help: i18n.t("editor:registerTableComponents.help_国际重点日那行小字的颜色_1154") },
      // 「顶部导航」4 条（showNav / showTodayButton / headerFontSize / headerColor）
      // 已并入内容组顶部的 calendar-basic-editor 复合控件，这里不再重复声明
      // （同名 key 声明两次会让面板出现两行、且 schema.find 拿到错的那个）。
      // —— 日期网格 ——
      // 原 12 个平铺字段收成一个复合控件：这一屏要配的是「行高多少 / 线条怎么画 / 文字多大」，
      // 面板上却是 12 行下拉+数字+颜色框，翻三屏才配得完一个日历。
      // ⚠️ 写回仍是下面这些 key（解析器 / codegen / 编辑区渲染器一字未改）。
      //
      // 本次同时把老的 `fillHeight` 开关并进 cellSize：渲染端是
      // `FILL ? '100%' : CELL_H + 'px'` —— 自适应开着时 cellHeight **整个被忽略**，
      // 两个控件都在决定行高 = 两个入口干同一件事。现在「自适应高度」是 cellSize 的第一档；
      // 解析器仍认老配置里的 fillHeight（只存它的按它换算，零回归）。
      { key: "calendarGrid", label: i18n.t("editor:registerTableComponents.label_行高_线条_文字_149"), type: "calendar-grid-editor", group: i18n.t("editor:registerTableComponents.group_网格_724"),
        help: i18n.t("editor:registerTableComponents.help_每行高度_边框与网格线_日期与星期字_1155") },
      // —— 日期配色 ——
      // 原 8 个平铺字段（dayColor + 周末 2 + 选中 2 + 今天 3）收成一个复合控件：
      // 用户脑子里的概念是「周末 / 今天 / 选中长什么样」三组，面板上却是 8 行开关+颜色框，
      // 配完一个日历要翻两屏。复合控件里每组自带「要不要」的开关（选中除外：它是核心反馈）。
      // ⚠️ 写回仍是下面这 8 个 key（解析器 / codegen / 编辑区渲染器一个字没改），
      // 面板控件只是把它们按概念分组显示。
      { key: "dayColor", label: i18n.t("editor:registerTableComponents.label_日期颜色_150"), type: "color", group: i18n.t("editor:registerTableComponents.group_日期配色_725") },
      { key: "calendarColors", label: i18n.t("editor:registerTableComponents.label_周末_今天_选中_151"), type: "calendar-color-editor", group: i18n.t("editor:registerTableComponents.group_日期配色_726"),
        help: i18n.t("editor:registerTableComponents.help_按_组_配色_关掉某组开关_该组的效_1156") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 描述列表
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "descriptions",
    name: i18n.t("editor:registerTableComponents.name_描述列表_1093"),
    icon: "list_alt",
    description: i18n.t("editor:registerTableComponents.description_键值对详情展示_多列布局_水平_垂直_1068"),
    category: "ccat_table",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 200 },
    minSize: { width: 200, height: 100 },
    defaultConfig: {
      items: "",
      title: "",
      columns: 2,
      layout: "horizontal",
      border: true,
      striped: false,
      labelWidth: 0,
      labelAlign: "left",
      valueAlign: "left",
      vAlign: "center", // 垂直对齐：默认居中（顶/底可选，靠 vAlign 属性控制）
      labelBgColor: "rgba(255,255,255,0.06)",
      labelColor: "rgba(255,255,255,0.5)",
      labelFontWeight: 500,
      valueColor: "rgba(255,255,255,0.85)",
      borderColor: "rgba(255,255,255,0.1)",
      fontSize: 13,
      titleColor: "rgba(255,255,255,0.9)",
      titleFontSize: 15,
      borderRadius: 4,
      gap: 0,
      // —— 以下为 2026-10-06 新增：默认值全部 = 老行为（老实例靠解析器 fallback 兜底）——
      emptyText: "",          // 空串 = 不显示空态块
      padX: 10,               // = 原写死的 "6px 10px" 横向
      padY: 6,                // = 原写死的 "6px 10px" 纵向
      titleGap: 8,            // = 原写死的 marginBottom:8px
      valueWrap: false,       // = 原 nowrap + ellipsis
      labelSuffix: "",        // 不加后缀
      show: "both",           // 标签 + 值都显示
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/DescriptionsRenderer").then(m => ({ default: m.DescriptionsRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "title", label: i18n.t("editor:registerTableComponents.label_标题_152"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_727") },
      { key: "items", label: i18n.t("editor:registerTableComponents.label_数据项_153"), type: "list-editor", group: i18n.t("editor:registerTableComponents.group_内容_728"),
        itemLabelKey: "label", itemSummaryKeys: ["value"], addItemLabel: i18n.t("editor:registerTableComponents.addItemLabel_添加数据项_1300"),
        help: i18n.t("editor:registerTableComponents.help_逐条添加_标签_值_1157"),
        itemNormalize: (raw) => parseDescriptionItems(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          { key: "label", label: i18n.t("editor:registerTableComponents.label_标签_154"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_产品名称_614") },
          { key: "value", label: i18n.t("editor:registerTableComponents.label_值_155"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_你的产品名_615") },
          { key: "color", label: i18n.t("editor:registerTableComponents.label_这条值的文字色_156"), type: "color", help: i18n.t("editor:registerTableComponents.help_留空_跟随上方_值文字颜色_1158") },
          { key: "labelColor", label: i18n.t("editor:registerTableComponents.label_这条标签的文字色_157"), type: "color", help: i18n.t("editor:registerTableComponents.help_留空_跟随上方_标签文字颜色_1159") },
          { key: "bg", label: i18n.t("editor:registerTableComponents.label_这条的背景色_158"), type: "color", help: i18n.t("editor:registerTableComponents.help_留空_跟随全局_标签底色_斑马纹_1160") },
        ],
        diagnose: (c) => {
          const list = parseDescriptionItems(c.items);
          if (list.length === 0) return null;
          const noValue = list.filter((i) => !i.value).length;
          if (noValue > 0) {
            return { level: "warn" as const, text: i18n.t(`editor:registerTableComponents.t_12`, { p0: noValue }), detail: i18n.t("editor:registerTableComponents.detail_没有值的条目在组件上只显示标签_不显_1311") };
          }
          return null;
        } },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // —— 布局 ——
      { key: "layout", label: i18n.t("editor:registerTableComponents.label_排列方向_159"), type: "select", group: i18n.t("editor:registerTableComponents.group_布局_729"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_水平_标签在左_160"), value: "horizontal" },
          { label: i18n.t("editor:registerTableComponents.label_垂直_标签在上_161"), value: "vertical" },
        ],
      },
      { key: "columns", label: i18n.t("editor:registerTableComponents.label_列数_162"), type: "number", min: 1, max: 6, group: i18n.t("editor:registerTableComponents.group_布局_730") },
      { key: "gap", label: i18n.t("editor:registerTableComponents.label_间距_163"), type: "number", min: 0, max: 32, group: i18n.t("editor:registerTableComponents.group_布局_731") },
      { key: "border", label: i18n.t("editor:registerTableComponents.label_显示边框_164"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_布局_732") },
      { key: "borderColor", label: i18n.t("editor:registerTableComponents.label_边框颜色_165"), type: "color", group: i18n.t("editor:registerTableComponents.group_布局_733"), hidden: (c) => c.border === false },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_圆角_166"), type: "number", min: 0, max: 40, group: i18n.t("editor:registerTableComponents.group_布局_734") },
      { key: "labelWidth", label: i18n.t("editor:registerTableComponents.label_标签列宽度_167"), type: "number", min: 0, max: 400, group: i18n.t("editor:registerTableComponents.group_布局_735"),
        help: i18n.t("editor:registerTableComponents.help_0_自适应_仅水平布局生效_1161"), hidden: (c) => c.layout === "vertical" },
      { key: "labelAlign", label: i18n.t("editor:registerTableComponents.label_标签对齐_168"), type: "select", group: i18n.t("editor:registerTableComponents.group_布局_736"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_左_169"), value: "left" },
          { label: i18n.t("editor:registerTableComponents.label_居中_170"), value: "center" },
          { label: i18n.t("editor:registerTableComponents.label_右_171"), value: "right" },
        ] },
      { key: "valueAlign", label: i18n.t("editor:registerTableComponents.label_值对齐_172"), type: "select", group: i18n.t("editor:registerTableComponents.group_布局_737"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_左_173"), value: "left" },
          { label: i18n.t("editor:registerTableComponents.label_居中_174"), value: "center" },
          { label: i18n.t("editor:registerTableComponents.label_右_175"), value: "right" },
        ] },
      { key: "vAlign", label: i18n.t("editor:registerTableComponents.label_垂直对齐_176"), type: "select", group: i18n.t("editor:registerTableComponents.group_布局_738"),
        help: i18n.t("editor:registerTableComponents.help_内容块在组件框内的上下分布_顶_默认_1162"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_顶_177"), value: "top" },
          { label: i18n.t("editor:registerTableComponents.label_居中_178"), value: "center" },
          { label: i18n.t("editor:registerTableComponents.label_底_179"), value: "bottom" },
        ] },
      // —— 样式 ——
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_180"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_样式_739") },
      { key: "labelBgColor", label: i18n.t("editor:registerTableComponents.label_标签背景色_181"), type: "color", group: i18n.t("editor:registerTableComponents.group_样式_740") },
      { key: "labelColor", label: i18n.t("editor:registerTableComponents.label_标签文字颜色_182"), type: "color", group: i18n.t("editor:registerTableComponents.group_样式_741") },
      { key: "labelFontWeight", label: i18n.t("editor:registerTableComponents.label_标签字重_183"), type: "number", min: 100, max: 900, step: 100, group: i18n.t("editor:registerTableComponents.group_样式_742") },
      { key: "valueColor", label: i18n.t("editor:registerTableComponents.label_值文字颜色_184"), type: "color", group: i18n.t("editor:registerTableComponents.group_样式_743") },
      { key: "striped", label: i18n.t("editor:registerTableComponents.label_隔行变色_185"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_样式_744"), hidden: (c) => c.layout === "vertical" },
      { key: "valueWrap", label: i18n.t("editor:registerTableComponents.label_值允许换行_186"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_样式_745"),
        help: i18n.t("editor:registerTableComponents.help_关_过长时省略号截断_一行_开_自动_1163") },
      { key: "labelSuffix", label: i18n.t("editor:registerTableComponents.label_标签后缀_187"), type: "text", group: i18n.t("editor:registerTableComponents.group_样式_746"),
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_留空_不加_616"), help: i18n.t("editor:registerTableComponents.help_每个标签后面追加的固定字符_如冒号_1164") },
      { key: "show", label: i18n.t("editor:registerTableComponents.label_显示内容_188"), type: "select", group: i18n.t("editor:registerTableComponents.group_样式_747"),
        options: [
          { label: i18n.t("editor:registerTableComponents.label_标签_值_189"), value: "both" },
          { label: i18n.t("editor:registerTableComponents.label_只显示标签_190"), value: "label" },
          { label: i18n.t("editor:registerTableComponents.label_只显示值_191"), value: "value" },
        ] },
      { key: "titleColor", label: i18n.t("editor:registerTableComponents.label_标题颜色_192"), type: "color", group: i18n.t("editor:registerTableComponents.group_样式_748") },
      { key: "titleFontSize", label: i18n.t("editor:registerTableComponents.label_标题字号_193"), type: "number", min: 8, max: 40, group: i18n.t("editor:registerTableComponents.group_样式_749") },
      { key: "titleGap", label: i18n.t("editor:registerTableComponents.label_标题与内容间距_194"), type: "number", min: 0, max: 40, group: i18n.t("editor:registerTableComponents.group_样式_750") },
      // —— 间距 ——
      { key: "padX", label: i18n.t("editor:registerTableComponents.label_单元格左右内边距_195"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_间距_751") },
      { key: "padY", label: i18n.t("editor:registerTableComponents.label_单元格上下内边距_196"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_间距_752") },
      // —— 空态（口径对齐 table 等组件：emptyText 留空 = 不显示）——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_197"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_753"),
        placeholder: i18n.t("editor:registerTableComponents.placeholder_留空_不显示空态_617"), help: i18n.t("editor:registerTableComponents.help_没有任何数据项时显示的提示文案_留空_1165") },
      { key: "emptyColor", label: i18n.t("editor:registerTableComponents.label_空态文字颜色_198"), type: "color", group: i18n.t("editor:registerTableComponents.group_空态_754"),
        hidden: (c) => !c.emptyText },
      { key: "emptyBg", label: i18n.t("editor:registerTableComponents.label_空态背景色_199"), type: "color", group: i18n.t("editor:registerTableComponents.group_空态_755"),
        hidden: (c) => !c.emptyText },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree",
    name: i18n.t("editor:registerTableComponents.name_树形控件_1094"),
    icon: "account_tree",
    description: i18n.t("editor:registerTableComponents.description_树形数据展示_展开_折叠_默认展开层_1069"),
    category: "ccat_tree",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 120 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultExpandLevel: 99,
      disabled: false,
      // 虚拟滚动（渲染层能力，默认关；开启后复用 tree-virtual 内核）
      virtual: false,
      virtualRowHeight: 28,
      overscan: 3,
      // 样式
      showIcon: true,
      showLine: false,
      lineColor: "rgba(255,255,255,0.12)",
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      activeBgColor: "",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 18,
      gap: 2,
      rowHeight: 0,
      borderRadius: 3,
      // 空态
      emptyText: i18n.t("editor:registerTableComponents.emptyText_13"),
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeRenderer").then(m => ({ default: m.TreeRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_200"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_756"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1166"),
        treeConfig: {
          nodeLink: true,
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_14"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_15"),
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_201"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1167") },
            { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_202"), type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_203"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_757"),
        help: i18n.t("editor:registerTableComponents.help_0_全部折叠_99_全部展开_1168") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_204"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_758") },
      { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_205"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_759"),
        help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1169") },

      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（渲染层能力；开启后复用 tree-virtual 内核，行高固定、连接线不可用）——
      ...treeVirtualFields(),
      // —— 节点样式 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_206"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_760") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_207"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_761"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1170") },

      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_208"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_762"), hidden: (c) => c.virtual === true },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_209"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_763"), hidden: (c) => !c.showLine || c.virtual === true },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_210"), type: "number", min: 8, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_764"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_1171") },
      { key: "gap", label: i18n.t("editor:registerTableComponents.label_节点间距_211"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_765") },
      { key: "rowHeight", label: i18n.t("editor:registerTableComponents.label_行高_212"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerTableComponents.group_节点_766"), help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1172"), hidden: (c) => c.virtual === true },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_节点圆角_213"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_767") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_214"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_768") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_215"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_769") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_216"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_770") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_217"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_771"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1173") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_218"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_772") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_展开箭头颜色_219"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_773") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_220"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_774") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_221"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_775") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·复选框树（tree-checkbox）
  // 与基础树 tree 同构（共享数据层 tableData/tree + 样式层 resolveTreeStyle），
  // 差异在勾选模型：父子级联 + 半选态。独立类型独立注册，挂 ccat_tree 组。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-checkbox",
    name: i18n.t("editor:registerTableComponents.name_复选框树_1095"),
    icon: "checklist",
    description: i18n.t("editor:registerTableComponents.description_树形多选_复选框勾选_父子级联_半选_1070"),
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 120 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultExpandLevel: 99,
      defaultCheckedKeys: "",
      disabled: false,
      // 虚拟滚动（渲染层能力，默认关；开启后走窗口化 + 键映射级联，连接线不可用）
      virtual: false,
      virtualRowHeight: 28,
      overscan: 3,
      // 节点
      showIcon: true,
      showLine: false,
      lineColor: "rgba(255,255,255,0.12)",
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 18,
      gap: 2,
      rowHeight: 0,
      borderRadius: 3,
      // 复选框
      checkSize: 14,
      checkBorder: "rgba(255,255,255,0.35)",
      // 半选专用色（2026-10-13 暴露到面板）：默认值 = 样式层既有回落，老实例无此键行为不变
      checkIndeterminate: "#2196F3",
      halfBg: "rgba(33,150,243,0.09)",
      // 空态
      emptyText: i18n.t("editor:registerTableComponents.emptyText_16"),
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeCheckboxRenderer").then(m => ({ default: m.TreeCheckboxRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_222"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_776"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1174"),
        treeConfig: {
          nodeLink: true,
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_17"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_18"),
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_223"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1175") },
            { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_224"), type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key:"defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_225"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_777"),
        help: i18n.t("editor:registerTableComponents.help_0_全部折叠_99_全部展开_1176") },
      { key: "defaultCheckedKeys", label: i18n.t("editor:registerTableComponents.label_默认勾选_键路径_226"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_778"),
        // 口径已由 placeholder 说清（根为 0，子为 0-1），help ⓘ 压在浮动标签上观感突兀 —— 不渲染
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_0_0_1_根为_0_子为_0_618") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_227"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_779") },
      { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_228"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_780"),
        help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1177") },
      // —— 数据源（共享字段组）——
      // ⚠️ checkbox 节点动作已落地（2026-10-08 用户反转拍板「保留 checkbox node-action」）：
      //   标签点击先 fireNodeAction（跳转/派发）独占 return，tick 勾选盒独立 stopPropagation
      //   不抢语义 —— 与基础树同口径。节点上配 href/action/target 即生效（见上方 nodeFields）。
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（渲染层能力；开启后走窗口化 + 键映射级联，行高固定、连接线不可用）——
      ...treeVirtualFields(),
      // —— 节点样式 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_229"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_781") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_230"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_782"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1178") },
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_231"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_783"), hidden: (c) => c.virtual === true },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_232"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_784"), hidden: (c) => !c.showLine || c.virtual === true },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_233"), type: "number", min: 8, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_785"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_1179") },
      { key: "gap", label: i18n.t("editor:registerTableComponents.label_节点间距_234"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_786") },
      { key: "rowHeight", label: i18n.t("editor:registerTableComponents.label_行高_235"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerTableComponents.group_节点_787"), help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1180"), hidden: (c) => c.virtual === true },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_节点圆角_236"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_788") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_237"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_789") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_238"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_790") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中_勾选色_239"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_791") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_240"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_792"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1181") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_241"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_793") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_展开箭头颜色_242"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_794") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_243"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_795") },
      // —— 复选框 ——
      { key: "checkSize", label: i18n.t("editor:registerTableComponents.label_复选框尺寸_244"), type: "number", min: 10, max: 24, group: i18n.t("editor:registerTableComponents.group_复选框_796") },
      { key: "checkBorder", label: i18n.t("editor:registerTableComponents.label_复选框边框色_245"), type: "color", group: i18n.t("editor:registerTableComponents.group_复选框_797") },
      // 半选专用色（2026-10-13 暴露）：checkActive 与 activeColor 重复故不暴露；
      // defaultValue = 样式层回落，老实例缺键时面板显示值与实际生效一致
      { key: "checkIndeterminate", label: i18n.t("editor:registerTableComponents.label_半选对勾色_246"), type: "color", group: i18n.t("editor:registerTableComponents.group_复选框_798"), defaultValue: "#2196F3" },
      { key: "halfBg", label: i18n.t("editor:registerTableComponents.label_半选行底色_247"), type: "color", group: i18n.t("editor:registerTableComponents.group_复选框_799"), defaultValue: "rgba(33,150,243,0.09)" },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_248"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_800") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·多选树（tree-multiple）
  // 与基础树 tree 同构，差异在选中模型：selected 是集合、可同时选中多个节点，
  // **不做父子级联**（级联语义属 tree-checkbox，两种勾选语义刻意分开）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-multiple",
    name: i18n.t("editor:registerTableComponents.name_多选树_1096"),
    icon: "checklist",
    description: i18n.t("editor:registerTableComponents.description_树形多选_点选切换_可同时选中多个节_1071"),
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 120 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultExpandLevel: 99,
      defaultSelectedKeys: "",
      showSelectedCount: true,
      disabled: false,
      // 虚拟滚动（渲染层能力，默认关；开启后复用共享虚拟内核的多选模式）
      virtual: false,
      virtualRowHeight: 28,
      overscan: 3,
      // 节点
      showIcon: true,
      showLine: false,
      lineColor: "rgba(255,255,255,0.12)",
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 18,
      gap: 2,
      rowHeight: 0,
      borderRadius: 3,
      // 空态
      emptyText: i18n.t("editor:registerTableComponents.emptyText_19"),
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeMultipleRenderer").then(m => ({ default: m.TreeMultipleRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_249"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_801"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1182"),
        treeConfig: {
          nodeLink: true,
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_20"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_21"),
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_250"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1183") },
            { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_251"), type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_252"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_802"),
        help: i18n.t("editor:registerTableComponents.help_0_全部折叠_99_全部展开_1184") },
      { key: "defaultSelectedKeys", label: i18n.t("editor:registerTableComponents.label_默认选中_键路径_253"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_803"),
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_0_0_1_根为_0_子为_0_619"),
        help: i18n.t("editor:registerTableComponents.help_逗号分隔的节点键路径_留空_不预选_1185") },
      { key: "showSelectedCount", label: i18n.t("editor:registerTableComponents.label_显示已选计数_254"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_804"),
        help: i18n.t("editor:registerTableComponents.help_底部显示_已选_N_项_随点选实时更_1186") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_255"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_805") },
      { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_256"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_806"),
        help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1187") },

      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（渲染层能力；开启后复用共享虚拟内核多选模式，行高固定、连接线不可用）——
      ...treeVirtualFields(),

      // —— 节点样式 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_257"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_807") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_258"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_808"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1188") },
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_259"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_809"), hidden: (c) => c.virtual === true },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_260"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_810"), hidden: (c) => !c.showLine || c.virtual === true },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_261"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_811"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1189") },
      { key: "gap", label: i18n.t("editor:registerTableComponents.label_节点间距_262"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_812") },
      { key: "rowHeight", label: i18n.t("editor:registerTableComponents.label_行高_263"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerTableComponents.group_节点_813"), help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1190"), hidden: (c) => c.virtual === true },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_节点圆角_264"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_814") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_265"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_815") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_266"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_816") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_267"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_817") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_268"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_818"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1191") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_269"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_819") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_展开箭头颜色_270"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_820") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_271"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_821") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_272"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_822") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·搜索过滤树（tree-search）
  // 与基础树同构，差异在搜索层：内置搜索框 + 命中高亮 + 自动展开到命中项。
  // 过滤规则走数据层 filterTreeNodes / collectMatchedKeys（两端同口径）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-search",
    name: i18n.t("editor:registerTableComponents.name_搜索树_1097"),
    icon: "search",
    description: i18n.t("editor:registerTableComponents.description_可搜索的树_内置搜索框_实时过滤_命_1072"),
    category: "ccat_tree",
    version: "2.1.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 120 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultExpandLevel: 99,
      disabled: false,
      // 搜索
      searchPlaceholder: i18n.t("editor:registerTableComponents.searchPlaceholder_22"),
      noMatchText: i18n.t("editor:registerTableComponents.noMatchText_23"),
      // 节点
      showIcon: true,
      showLine: false,
      lineColor: "rgba(255,255,255,0.12)",
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 18,
      gap: 2,
      rowHeight: 0,
      borderRadius: 3,
      // 命中高亮
      hitColor: "#2196F3",
      // 空态
      emptyText: i18n.t("editor:registerTableComponents.emptyText_24"),
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeSearchRenderer").then(m => ({ default: m.TreeSearchRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_273"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_823"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1192"),
        treeConfig: {
          nodeLink: true,
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_25"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_26"),
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_274"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1193") },
            { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_275"), type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_276"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_824"),
        help: i18n.t("editor:registerTableComponents.help_0_全部折叠_99_全部展开_搜索时_1194") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_277"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_825") },
      { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_278"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_826"),
        help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1195") },

      // —— 搜索 ——
      { key: "searchPlaceholder", label: i18n.t("editor:registerTableComponents.label_搜索框占位文案_279"), type: "text", group: i18n.t("editor:registerTableComponents.group_搜索_827") },
      { key: "noMatchText", label: i18n.t("editor:registerTableComponents.label_无匹配提示_280"), type: "text", group: i18n.t("editor:registerTableComponents.group_搜索_828"),
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_无匹配结果_620"), help: i18n.t("editor:registerTableComponents.help_搜索无结果时显示的文案_1196") },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,

      // —— 节点样式 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_281"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_829") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_282"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_830"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1197") },
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_283"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_831") },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_284"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_832"), hidden: (c) => !c.showLine },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_285"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_833"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1198") },
      { key: "gap", label: i18n.t("editor:registerTableComponents.label_节点间距_286"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_834") },
      { key: "rowHeight", label: i18n.t("editor:registerTableComponents.label_行高_287"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerTableComponents.group_节点_835"), help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1199") },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_节点圆角_288"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_836") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_289"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_837") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_290"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_838") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_291"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_839") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_292"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_840"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1200") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_293"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_841") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_展开箭头颜色_294"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_842") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_295"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_843") },
      { key: "hitColor", label: i18n.t("editor:registerTableComponents.label_命中高亮色_296"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_844") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_297"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_845") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·行内编辑树（tree-editable）
  // 与基础树同构，差异在可维护性：双击改名 / 行尾加子节点 / 删节点。
  // 编辑只改**浏览器内内存树**，不回写数据源（预览态，不污染已配内容）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-editable",
    name: i18n.t("editor:registerTableComponents.name_可编辑树_1098"),
    icon: "edit_note",
    description: i18n.t("editor:registerTableComponents.description_可编辑的树_双击改名_行尾加_删节点_1073"),
    category: "ccat_tree",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 120 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultExpandLevel: 99,
      disabled: false,
      editable: true,
      allowRename: true,
      allowAdd: true,
      allowDelete: true,
      newNodeLabel: i18n.t("editor:registerTableComponents.newNodeLabel_27"),
      // 节点
      showIcon: true,
      showLine: false,
      lineColor: "rgba(255,255,255,0.12)",
      textColor: "rgba(255,255,255,0.75)",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 18,
      gap: 2,
      rowHeight: 0,
      borderRadius: 3,
      // 编辑样式
      // ⚠️ 不预置 activeColor：本组件无"选中高亮"语义（双击改名），编辑端/发布端均不消费该键；
      //   resolveTreeStyle 的 editBorder 等派生回落走 activeColor 缺省 #2196F3，删键后逐字节不变。
      editBg: "rgba(255,255,255,0.1)",
      dangerColor: "#FF5252",
      actionGap: 4,
      // 空态
      emptyText: i18n.t("editor:registerTableComponents.emptyText_28"),
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeEditableRenderer").then(m => ({ default: m.TreeEditableRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_298"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_846"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1201"),
        treeConfig: {
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_29"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_30"),
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_299"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1202") },
          ],
        },
      },
      { key:"defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_300"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_847"),
        help: i18n.t("editor:registerTableComponents.help_0_全部折叠_99_全部展开_1203") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_301"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_848") },
      { key: "newNodeLabel", label: i18n.t("editor:registerTableComponents.label_新增节点默认名_302"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_849"), placeholder: i18n.t("editor:registerTableComponents.placeholder_如_新节点_621") },
      // —— 编辑能力 ——
      { key: "editable", label: i18n.t("editor:registerTableComponents.label_启用编辑_303"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_编辑_850"),
        help: i18n.t("editor:registerTableComponents.help_关_退化为只读展示树_1204") },
      { key: "allowRename", label: i18n.t("editor:registerTableComponents.label_允许改名_304"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_编辑_851"),
        help: i18n.t("editor:registerTableComponents.help_双击节点进入编辑_1205"), hidden: (c) => c.editable === false },
      { key: "allowAdd", label: i18n.t("editor:registerTableComponents.label_允许新增_305"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_编辑_852"),
        help: i18n.t("editor:registerTableComponents.help_行尾_加子节点_底部可加顶层节点_1206"), hidden: (c) => c.editable === false },
      { key: "allowDelete", label: i18n.t("editor:registerTableComponents.label_允许删除_306"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_编辑_853"),
        help: i18n.t("editor:registerTableComponents.help_行尾_删除该节点及其子树_1207"), hidden: (c) => c.editable === false },
      // —— 数据源（共享字段组）——
      // ⚠️ 刻意**不暴露** nodeAction：本组件的点击语义不是"选中高亮"
      //   （勾选树=切换勾选 / 选择器=开浮层 / 穿梭框=勾选搬运 / 可编辑树=双击改名），
      //   塞跳转/事件进去会与既有交互冲突 → 要节点可跳转请用 tree-menu。
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 节点样式 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_307"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_854") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_308"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_855"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1208") },
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_309"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_856") },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_310"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_857"), hidden: (c) => !c.showLine },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_311"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_858"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1209") },
      { key: "gap", label: i18n.t("editor:registerTableComponents.label_节点间距_312"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_859") },
      { key: "rowHeight", label: i18n.t("editor:registerTableComponents.label_行高_313"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerTableComponents.group_节点_860"), help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1210") },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_节点圆角_314"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_861") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_315"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_862") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_316"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_863") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_317"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_864") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_展开箭头颜色_318"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_865") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_319"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_866") },
      // —— 编辑样式 ——
      { key: "editBg", label: i18n.t("editor:registerTableComponents.label_编辑框背景色_320"), type: "color", group: i18n.t("editor:registerTableComponents.group_编辑样式_867"), hidden: (c) => c.editable === false },
      { key: "dangerColor", label: i18n.t("editor:registerTableComponents.label_删除危险色_321"), type: "color", group: i18n.t("editor:registerTableComponents.group_编辑样式_868"), hidden: (c) => !(c.editable !== false && c.allowDelete !== false) },
      { key: "actionGap", label: i18n.t("editor:registerTableComponents.label_操作按钮间距_322"), type: "number", min: 0, max: 16, group: i18n.t("editor:registerTableComponents.group_编辑样式_869"), hidden: (c) => c.editable === false },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_323"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_870") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·异步懒加载树（tree-async）
  // 根层走数据源拿第一层；展开「无子节点的分支」时才按 lazyUrl 请求其子节点。
  // isLeaf=true（服务端声明叶子）→ 不显示箭头、永不请求；请求回空也标记为已加载。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-async",
    name: i18n.t("editor:registerTableComponents.name_异步懒加载树_1099"),
    icon: "cloud_download",
    description: i18n.t("editor:registerTableComponents.description_按需加载的树_展开时才请求子节点_加_1074"),
    category: "ccat_tree",
    version: "2.1.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 120 },
    defaultConfig: {
      // 根层数据（示例：3 层组织架构，含分支/叶子混合；算法组故意留空以演示展开懒加载）
      data: JSON.stringify([
        { label: i18n.t("editor:registerTableComponents.label_研发中心_324"), value: "rd", children: [
          { label: i18n.t("editor:registerTableComponents.label_前端组_325"), value: "fe", children: [
            { label: i18n.t("editor:registerTableComponents.label_Web_平台_326"), value: "web", isLeaf: true },
            { label: i18n.t("editor:registerTableComponents.label_小程序_327"), value: "mp", isLeaf: true },
          ]},
          { label: i18n.t("editor:registerTableComponents.label_后端组_328"), value: "be", children: [
            { label: i18n.t("editor:registerTableComponents.label_订单服务_329"), value: "order", isLeaf: true },
            { label: i18n.t("editor:registerTableComponents.label_用户服务_330"), value: "user", isLeaf: true },
            { label: i18n.t("editor:registerTableComponents.label_支付服务_331"), value: "pay", isLeaf: true },
          ]},
          { label: i18n.t("editor:registerTableComponents.label_算法组_332"), value: "algo", isLeaf: false },
        ]},
        { label: i18n.t("editor:registerTableComponents.label_产品中心_333"), value: "pd", children: [
          { label: i18n.t("editor:registerTableComponents.label_设计组_334"), value: "design", isLeaf: true },
          { label: i18n.t("editor:registerTableComponents.label_策划组_335"), value: "plan", isLeaf: true },
        ]},
        { label: i18n.t("editor:registerTableComponents.label_市场部_336"), value: "mkt", children: [
          { label: i18n.t("editor:registerTableComponents.label_华东大区_337"), value: "east", children: [
            { label: i18n.t("editor:registerTableComponents.label_上海_338"), value: "sh", isLeaf: true },
            { label: i18n.t("editor:registerTableComponents.label_杭州_339"), value: "hz", isLeaf: true },
          ]},
          { label: i18n.t("editor:registerTableComponents.label_华南大区_340"), value: "south", children: [
            { label: i18n.t("editor:registerTableComponents.label_深圳_341"), value: "sz", isLeaf: true },
            { label: i18n.t("editor:registerTableComponents.label_广州_342"), value: "gz", isLeaf: true },
          ]},
        ]},
      ], null, 2),
      defaultExpandLevel: 0,
      defaultSelectedKeys: "",
      disabled: false,
      // 懒加载
      lazyUrl: "/api/tree/children?value={value}",
      lazyMethod: "GET",
      lazyHeaders: "",
      // 节点
      showIcon: true,
      showLine: false,
      lineColor: "rgba(255,255,255,0.12)",
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 18,
      gap: 2,
      rowHeight: 0,
      borderRadius: 3,
      // 加载态
      loadingColor: "rgba(255,255,255,0.45)",
      errorColor: "#FF5252",
      loadingText: i18n.t("editor:registerTableComponents.loadingText_31"),
      errorText: i18n.t("editor:registerTableComponents.errorText_32"),
      // 空态
      emptyText: i18n.t("editor:registerTableComponents.emptyText_33"),
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeAsyncRenderer").then(m => ({ default: m.TreeAsyncRenderer }))),
    configSchema: [
      // —— 根层数据 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_根层数据_343"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_871"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1211"),
        treeConfig: {
          nodeLink: true,
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_34"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_35"),
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_344"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1212") },
            { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_345"), type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_346"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_872"),
        help: i18n.t("editor:registerTableComponents.help_懒加载树建议保持_0_全折叠_避免展_1213") },
      { key: "defaultSelectedKeys", label: i18n.t("editor:registerTableComponents.label_默认选中_键路径_347"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_873"),
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_0_0_1_根为_0_子为_0_622"),
        help: i18n.t("editor:registerTableComponents.help_逗号分隔的节点键路径_留空_不预选_1214") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_348"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_874") },
      { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_349"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_875"),
        help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1215") },

      // —— 懒加载（共享字段组，与 14 个树变体同源）——
      // ⚠️ lazyUrl help 按 async 语义改写：共享文案「留空则整棵树一次性取完」对 async 不准——
      //    留空时：配了根层接口（apiUrl）则子层自动复用同一地址拉取；纯静态数据则展开为空（loadInto 短路）。
      //    用 map 覆盖而非改共享文案：其余 13 个变体「留空 = 不懒加载、整树一次性取完」的表述是准确的。
      ...treeLazyFields.map((f) =>
        f.key === "lazyUrl"
          ? {
              ...f,
              help: i18n.t("editor:registerTableComponents.help_展开节点时才按此地址拉它的子层_支持_1216"),
            }
          : f,
      ),
      // —— 数据源（根层；共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,

      // —— 节点样式 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_350"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_876") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_351"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_877"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1217") },
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_352"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_878") },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_353"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_879"), hidden: (c) => !c.showLine },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_354"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_880"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1218") },
      { key: "gap", label: i18n.t("editor:registerTableComponents.label_节点间距_355"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_881") },
      { key: "rowHeight", label: i18n.t("editor:registerTableComponents.label_行高_356"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerTableComponents.group_节点_882"), help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1219") },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_节点圆角_357"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_883") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_358"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_884") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_359"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_885") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_360"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_886") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_361"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_887"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1220") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_362"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_888") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_展开箭头颜色_363"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_889") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_364"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_890") },
      // —— 加载态 ——
      { key: "loadingColor", label: i18n.t("editor:registerTableComponents.label_加载中文字色_365"), type: "color", group: i18n.t("editor:registerTableComponents.group_加载态_891") },
      { key: "errorColor", label: i18n.t("editor:registerTableComponents.label_加载失败文字色_366"), type: "color", group: i18n.t("editor:registerTableComponents.group_加载态_892") },
      { key: "loadingText", label: i18n.t("editor:registerTableComponents.label_加载中文案_367"), type: "text", group: i18n.t("editor:registerTableComponents.group_加载态_893"),
        defaultValue: i18n.t("editor:registerTableComponents.defaultValue_36"), help: i18n.t("editor:registerTableComponents.help_懒加载子节点请求期间的行内提示_1221") },
      { key: "errorText", label: i18n.t("editor:registerTableComponents.label_加载失败文案_368"), type: "text", group: i18n.t("editor:registerTableComponents.group_加载态_894"),
        defaultValue: i18n.t("editor:registerTableComponents.defaultValue_37"), help: i18n.t("editor:registerTableComponents.help_请求失败时的行内提示_点击该行可重试_1222") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_369"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_895") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·拖拽树（tree-draggable）
  // 结构可调：行可拖，落到节点上=成为其子节点，落在间隙=同层重排。
  // 防环（禁止拖进自己后代）与索引修正都在数据层 moveTreeNode 内核。
  // 拖拽只改内存树（预览态），不回写用户config。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-draggable",
    name: i18n.t("editor:registerTableComponents.name_拖拽树_1100"),
    icon: "drag_indicator",
    description: i18n.t("editor:registerTableComponents.description_可拖拽调整结构的树_拖到节点上成为子_1075"),
    category: "ccat_tree",
    version: "2.1.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 120 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultExpandLevel: 99,
      disabled: false,
      // 节点
      showIcon: true,
      showLine: false,
      lineColor: "rgba(255,255,255,0.12)",
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 18,
      gap: 2,
      rowHeight: 0,
      borderRadius: 3,
      // 拖拽
      dragOpacity: 0.5,
      dropBefore: true,
      // 空态
      emptyText: i18n.t("editor:registerTableComponents.emptyText_38"),
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeDraggableRenderer").then(m => ({ default: m.TreeDraggableRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_370"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_896"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1223"),
        treeConfig: {
          nodeLink: true,
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_39"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_40"),
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_371"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1224") },
            { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_372"), type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_373"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_897"),
        help: i18n.t("editor:registerTableComponents.help_0_全部折叠_99_全部展开_1225") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_374"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_898"), help: i18n.t("editor:registerTableComponents.help_只读_不可拖拽_1226") },
      { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_375"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_899"),
        help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1227") },

      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      ...treeSaveFields,

      // —— 拖拽 ——
      { key: "dragOpacity", label: i18n.t("editor:registerTableComponents.label_拖起时透明度_376"), type: "slider", min: 0.1, max: 1, step: 0.1, group: i18n.t("editor:registerTableComponents.group_拖拽_900"),
        help: i18n.t("editor:registerTableComponents.help_拖起节点时的半透明程度_越小越淡_1228") },
      { key: "dropBefore", label: i18n.t("editor:registerTableComponents.label_允许同层重排_377"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_拖拽_901"),
        help: i18n.t("editor:registerTableComponents.help_关_只能拖到节点内部_成为子节点_拖_1229") },
      // —— 节点样式 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_378"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_902") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_379"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_903"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1230") },
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_380"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_904") },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_381"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_905"), hidden: (c) => !c.showLine },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_382"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_906"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1231") },
      { key: "gap", label: i18n.t("editor:registerTableComponents.label_节点间距_383"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_907") },
      { key: "rowHeight", label: i18n.t("editor:registerTableComponents.label_行高_384"), type: "number", min: 0, max: 80, group: i18n.t("editor:registerTableComponents.group_节点_908"), help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1232") },
      { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_节点圆角_385"), type: "number", min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_909") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_386"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_910") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_387"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_911") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_388"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_912") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_389"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_913"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1233") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_390"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_914") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_展开箭头颜色_391"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_915") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_392"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_916") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_393"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_917") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·树形表格（tree-table）
  // 树（第一列，可展开）+ 右侧多列数据：组织架构、分类管理、文件列表带大小/时间等。
  // 列定义**复用表格口径**（parseColumnDefs/visibleColumnDefs），不另造列模型。
  // ─────────────────────────────────────────────────────────────
  // 加载态（懒加载行内提示）显隐判据：**没开懒加载就看不到这行提示** → 面板不该出现这四项
  // （与 treeLazyFields 的 lazyMethod/lazyHeaders 渐进显隐同范式）。
  // 懒加载开启 = 显式 lazyUrl 非空，或接口模式下有 apiUrl（子层地址自动派生）。
  const ttNoLazy = (c: Record<string, unknown>) => {
    if (String(c.lazyUrl ?? "").trim()) return false;
    if ((c.dataMode ?? "static") !== "api") return true;
    return !String(c.apiUrl ?? "").trim();
  };
  // ── 列编辑器数据感知（2026-10-21 方案 A）────────────────────────────
  // 字段名候选 = 当前树数据推断的业务字段 ∪ 已配列字段。**纯函数**：面板每次渲染都调，
  // 不得有副作用 / 不得改传入对象。接口模式下静态 data 通常为空 → 候选回落已配列字段
  // （接口取数要动态识别列仍走「从接口识别列」按钮，那是异步探针的职责）。
  const treeFieldSuggestions = (ctx: { item: Record<string, unknown>; config: Record<string, unknown> }): string[] => {
    const config = ctx.config;
    const set = new Set<string>();
    try {
      for (const def of inferTreeColumnDefs(resolveTreeData({ config }))) set.add(def.field);
    } catch { /* 树数据形态异常 → 静默回落已配列字段 */ }
    if (config.columns != null) {
      try {
        for (const col of parseColumnDefs(config.columns)) {
          if (col.field) set.add(col.field);
        }
      } catch { /* 列配置形态异常 → 忽略 */ }
    }
    return [...set];
  };
  // 点选字段候选的联动回填：按该字段的推断列定义带出 type/align/format。
  // 只在条目当前未配类型（空/text）或与推断一致时覆盖 —— 用户手动选过的类型不踩。
  const suggestFieldMeta = (
    picked: string,
    ctx: { item: Record<string, unknown>; config: Record<string, unknown> },
  ): Partial<Record<string, unknown>> => {
    const patch: Partial<Record<string, unknown>> = {};
    try {
      const def = inferTreeColumnDefs(resolveTreeData({ config: ctx.config })).find((d) => d.field === picked);
      if (!def) return patch;
      const cur = String(ctx.item.type ?? "text");
      if (cur !== "text" && cur !== "" && cur !== def.type) return patch;
      if (def.type !== "text") patch.type = def.type;
      if (def.align && def.align !== "left") patch.align = def.align;
      if (def.format) patch.format = def.format;
    } catch { /* ignore */ }
    return patch;
  };
  componentRegistry.register({
    type: "tree-table",
    name: i18n.t("editor:registerTableComponents.name_树形表格_1101"),
    icon: "table_rows",
    description: i18n.t("editor:registerTableComponents.description_树结构_多列数据_可展开的树列_任意_1076"),
    category: "ccat_tree",
    version: "2.3.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 520, height: 320 },
    minSize: { width: 320, height: 160 },
    defaultConfig: {
      // ⚠️ 默认数据必须是**嵌套树**（2026-10-20 修）：此前是 3 个平级节点
      //   → 新建实例只有一行行平铺的表，没有分支、没有展开箭头、什么都不能展开
      //   （tree 家族 8 个变体一律用嵌套的 DEFAULT_TREE_DATA，tree-table 独自写了扁平数据）。
      // 现在带图标 + 业务列字段（type/size），拖到画布上即刻看到「树 + 表格列」完整形态。
      data: JSON.stringify([
        { label: "src", icon: "folder", type: i18n.t("editor:registerTableComponents.type_41"), size: 1280, children: [
          { label: "a.ts", icon: "description", type: i18n.t("editor:registerTableComponents.type_42"), size: 512 },
          { label: "b.ts", icon: "description", type: i18n.t("editor:registerTableComponents.type_43"), size: 256 },
        ] },
        { label: "docs", icon: "folder", type: i18n.t("editor:registerTableComponents.type_44"), size: 64, children: [
          { label: "guide.md", icon: "description", type: i18n.t("editor:registerTableComponents.type_45"), size: 32 },
        ] },
      ], null, 2),
      columns: [
        { field: "type", header: i18n.t("editor:registerTableComponents.header_46"), width: "100px", align: "left", visible: true, sortable: true },
        { field: "size", header: i18n.t("editor:registerTableComponents.header_47"), width: "90px", align: "right", visible: true, sortable: true },
      ],
      firstColumnHeader: i18n.t("editor:registerTableComponents.firstColumnHeader_48"),
      defaultExpandLevel: 99,
      disabled: false,
      // 复选框多选（2026-10-20 P1-3，默认关闭：老实例无 showCheckbox 键 → 产物与行为逐字节不变）
      showCheckbox: false,
      defaultCheckedKeys: "",
      checkSize: 14,
      checkBorder: "rgba(255,255,255,0.35)",
      // 半选专用色（对齐 tree-checkbox：checkActive 与 activeColor 重复故不单独配）
      checkIndeterminate: "#2196F3",
      halfBg: "rgba(33,150,243,0.09)",
      openNewTab: false,
      // 树连接线（2026-10-20 补齐 tree 家族能力：树形控件/多选树/勾选树都有此开关）
      showLine: false,
      // 连接线颜色（独立于行分隔线颜色：一色一义；与 tree 家族其它变体同名同义）
      treeLineColor: "rgba(255,255,255,0.18)",
      // 加载态（懒加载行内提示；此前 codegen 已消费但面板未暴露 → 用户改不了）
      loadingColor: "rgba(255,255,255,0.45)",
      errorColor: "#FF5252",
      loadingText: i18n.t("editor:registerTableComponents.loadingText_49"),
      errorText: i18n.t("editor:registerTableComponents.errorText_50"),
      // 内置搜索过滤（2026-10-20 P1-4，默认关闭：老实例无 searchable 键 → 产物与行为逐字节不变）
      searchable: false,
      searchPlaceholder: i18n.t("editor:registerTableComponents.searchPlaceholder_51"),
      noMatchText: i18n.t("editor:registerTableComponents.noMatchText_52"),
      showIcon: true,
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      // 表头底色（sticky 表头横向滚动防透出；口径对齐表格组件默认值）
      headerBgColor: "rgba(255,255,255,0.08)",
      // 表格形态视觉属性（2026-10-20 P2-a，与表格家族同口径）：
      // 老实例无键 → resolveTreeStyle 回落值 = 迁移前行为（逐字节不变）；
      // 斑马纹/外框是新增能力 → 默认关（新能力默认保持老行为）
      showHeader: true,
      headerHeight: 0,
      rowHoverEnabled: true,
      stripeEnabled: false,
      stripeColor: "rgba(255,255,255,0.04)",
      wrapBorderEnabled: false,
      wrapBorderColor: "rgba(255,255,255,0.12)",
      wrapBorderWidth: 1,
      wrapBorderStyle: "solid",
      // 冻结树列（P1-冻结，2026-10-21）：横向滚动多列时第一列 sticky 冻结；
      // 默认关（老实例无键→不冻结，逐字节不变）；开启需配 bodyBgColor 才能不透明。
      freezeTreeColumn: false,
      bodyBgColor: "transparent",
      // 展开/折叠全部工具条（P2-a，默认关：老实例无键→不渲染）
      showToolbar: false,
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 18,
      lineColor: "rgba(255,255,255,0.12)",
      // 虚拟滚动（2026-10-19 下沉为树家族共享能力，参照 ExtJS BufferedRenderer）：
      // 树表格是大数据场景（列数据 + 可能的上万行），默认开启；
      // 老实例无 virtual 键 → resolveTreeStyle 回落 false → 全量渲染，逐字节不变
      virtual: true,
      virtualRowHeight: 28,
      overscan: 3,
      emptyText: i18n.t("editor:registerTableComponents.emptyText_53"),
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeTableRenderer").then(m => ({ default: m.TreeTableRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_394"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_918"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1234"),
        treeConfig: {
          nodeLink: true,
          // 数据列派生节点字段（2026-10-20 P1-1）：按「数据列」组配置为每个可见列
          // 自动生成一个节点字段，业务值直接在树数据面板填（此前只能改 JSON）
          dataColumnsKey: "columns",
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_54"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_55"),
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_395"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1235") },
            { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_396"), type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "firstColumnHeader", label: i18n.t("editor:registerTableComponents.label_树列标题_397"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_919"), placeholder: i18n.t("editor:registerTableComponents.placeholder_如_名称_623") },
      // 表格形态（2026-10-20 P2-a）：显示表头（与表格家族同名同组；关闭后表头组整组隐藏）
      { key: "showHeader", label: i18n.t("editor:registerTableComponents.label_显示表头_398"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_920") },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_399"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_921"),
        help: i18n.t("editor:registerTableComponents.help_0_全部折叠_99_全部展开_1236") },
      // 复选框多选（2026-10-20 P1-3）：开启后每行行首带复选框，父子级联勾选 + 半选态
      { key: "showCheckbox", label: i18n.t("editor:registerTableComponents.label_显示复选框_400"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_922"),
        help: i18n.t("editor:registerTableComponents.help_开启后行首显示复选框_勾父铺满全部后_1237") },
      { key: "defaultCheckedKeys", label: i18n.t("editor:registerTableComponents.label_默认勾选_键路径_401"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_923"),
        hidden: (c) => c.showCheckbox !== true,
        // 口径已由 placeholder 说清（根为 0，子为 0-1），help ⓘ 压在浮动标签上观感突兀 —— 不渲染
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_0_0_1_根为_0_子为_0_624") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_402"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_924") },
      { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_403"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_925"),
        help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1238") },
      // 内置搜索过滤（2026-10-20 P1-4）：开启后表格顶部出现搜索框，输入即过滤节点
      // （命中项保留整棵子树 + 父链保留 + 无关剪枝），自动展开到命中项并高亮命中文字。
      // ⚠️ 组名/label 与 tree-search 家族逐字对齐（家族属性栏一致性契约锁）
      { key: "searchable", label: i18n.t("editor:registerTableComponents.label_内置搜索_404"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_搜索_926"),
        help: i18n.t("editor:registerTableComponents.help_开启后表格顶部显示搜索框_输入关键字_1239") },
      { key: "searchPlaceholder", label: i18n.t("editor:registerTableComponents.label_搜索框占位文案_405"), type: "text", group: i18n.t("editor:registerTableComponents.group_搜索_927"),
        hidden: (c) => c.searchable !== true, placeholder: i18n.t("editor:registerTableComponents.placeholder_如_搜索节点_625") },
      { key: "noMatchText", label: i18n.t("editor:registerTableComponents.label_无匹配提示_406"), type: "text", group: i18n.t("editor:registerTableComponents.group_搜索_928"),
        hidden: (c) => c.searchable !== true, placeholder: i18n.t("editor:registerTableComponents.placeholder_如_无匹配结果_626") },

      // —— 列 ——
      // API 列识别（接口/绑定源模式专用，2026-10-21 方案 A 收编进「列」组）：
      // 列和树节点本是一体 —— 识别按钮与列编辑放同一组，用户不用跨组找。
      { key: "apiColumns", label: i18n.t("editor:registerTableComponents.label_从接口识别列_407"), type: "tree-api-columns-picker", group: i18n.t("editor:registerTableComponents.group_列_929"),
        help: i18n.t("editor:registerTableComponents.help_获取接口返回数据自动识别树业务字段列_1240"),
        hidden: (c) => c.dataMode !== "api" && !c.dataSourceId },
      // 列口径与表格组件同一套（parseColumnDefs）：老配置存的是 JSON 串，
      // itemNormalize 复用真源归一函数读出（数组 / JSON 串 / 逗号分隔三形态通吃），
      // 用户可视化逐条增删，不再手写 JSON。
      { key: "columns", label: i18n.t("editor:registerTableComponents.label_数据列_408"), type: "list-editor", group: i18n.t("editor:registerTableComponents.group_列_930"),
        help: i18n.t("editor:registerTableComponents.help_树列右侧的业务字段列_字段名对应节点_1241"),
        addItemLabel: i18n.t("editor:registerTableComponents.addItemLabel_添加数据列_1301"), itemLabelKey: "header", itemSummaryKeys: ["field"],
        itemNormalize: (raw) => parseColumnDefs(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          // 字段名数据感知（2026-10-21 方案 A）：freeSolo 下拉，候选来自当前树数据的业务字段
          // ∪ 已配列字段。手打 = 原文本编辑（不受限）；点选候选自动带出推断的数据类型/对齐/格式
          // （仅当条目未配类型或与推断一致时覆盖，手动选过的不踩）。
          { key: "field", label: i18n.t("editor:registerTableComponents.label_字段名_409"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_size_627"),
            suggestionsOf: treeFieldSuggestions, onPickSuggestion: suggestFieldMeta,
            help: i18n.t("editor:registerTableComponents.help_对应节点数据里的键名_可手打_也可从_1242") },
          { key: "header", label: i18n.t("editor:registerTableComponents.label_列标题_410"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_大小_628") },
          { key: "width", label: i18n.t("editor:registerTableComponents.label_列宽_411"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_90px_629") },
          // 列值格式化（P0-格式，2026-10-21）：与表格家族同口径——ColumnDef.type/format
          // 已由 parseColumnDefs 解析，此前树表格渲染只走 treeCellText（纯 String）丢弃了它。
          // 这里把两个字段暴露给列编辑器；老配置无这两个键 → 渲染回落 String，逐字节不变。
          { key: "type", label: i18n.t("editor:registerTableComponents.label_数据类型_412"), type: "select", options: [
            { label: i18n.t("editor:registerTableComponents.label_文本_413"), value: "text" },
            { label: i18n.t("editor:registerTableComponents.label_数字_414"), value: "number" },
            { label: i18n.t("editor:registerTableComponents.label_日期_415"), value: "date" },
            { label: i18n.t("editor:registerTableComponents.label_布尔_416"), value: "boolean" },
            { label: i18n.t("editor:registerTableComponents.label_状态_417"), value: "status" },
            { label: i18n.t("editor:registerTableComponents.label_链接_418"), value: "link" },
            { label: i18n.t("editor:registerTableComponents.label_图片_419"), value: "image" },
            { label: i18n.t("editor:registerTableComponents.label_下拉_420"), value: "select" },
          ], defaultValue: "text",
            help: i18n.t("editor:registerTableComponents.help_决定排序比较口径与格式化_富渲染方式_1243") },
          { key: "format", label: i18n.t("editor:registerTableComponents.label_格式化_421"), type: "text", placeholder: i18n.t("editor:registerTableComponents.placeholder_如_YYYY_MM_DD_2_per_630"),
            help: i18n.t("editor:registerTableComponents.help_仅对_数字_日期_生效_日期按_YY_1244") },
          { key: "align", label: i18n.t("editor:registerTableComponents.label_对齐_422"), type: "select", options: [
            { label: i18n.t("editor:registerTableComponents.label_左对齐_423"), value: "left" },
            { label: i18n.t("editor:registerTableComponents.label_居中_424"), value: "center" },
            { label: i18n.t("editor:registerTableComponents.label_右对齐_425"), value: "right" },
          ], defaultValue: "left" },
          // 列排序（2026-10-20 P1-2）：开启后表头可点击排序（升序 → 降序 → 取消）；
          // 排序只重排同级行视图、不改节点键路径 → 展开/选中状态不漂移
          { key: "sortable", label: i18n.t("editor:registerTableComponents.label_可排序_426"), type: "toggle", defaultValue: true,
            help: i18n.t("editor:registerTableComponents.help_开启后点击表头排序_升序_降序_取消_1245") },
          { key: "visible", label: i18n.t("editor:registerTableComponents.label_显示_427"), type: "toggle", defaultValue: true },
        ] },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟化（共享字段组；rowHeightAlways：树表格行高是常驻配置，不随虚拟化开关隐显）——
      ...treeVirtualFields({ rowHeightAlways: true }),

      // —— 节点 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_428"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_931") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_429"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_932"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1246") },
      // 树连接线（2026-10-20 补齐 tree 家族能力）：父子层级间的竖线 + 横拐角
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_430"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_933") },
      // 连接线颜色独立于行分隔线颜色（树表里 lineColor 是「行分隔线颜色」，一色一义）
      { key: "treeLineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_431"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_934"),
        hidden: (c) => c.showLine !== true },      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_432"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_935"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1247") },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_行分隔线颜色_433"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_936") },
      // —— 加载态（懒加载行内提示；与 tree-async 同名同义，两端口径一致）——
      // ⚠️ 这四项此前只在 codegen 里消费（s.loadingColor/s.errorColor/s.loadingText/s.errorText），
      //   面板一个都没暴露 → 用户改不了（且编辑端硬编码「加载失败」与发布端漂移）。
      // 显隐：没开懒加载就没有这行提示 → 不出现在面板（渐进显隐，避免假控件）。
      { key: "loadingColor", label: i18n.t("editor:registerTableComponents.label_加载中文字色_434"), type: "color", group: i18n.t("editor:registerTableComponents.group_加载态_937"), hidden: ttNoLazy },
      { key: "errorColor", label: i18n.t("editor:registerTableComponents.label_加载失败文字色_435"), type: "color", group: i18n.t("editor:registerTableComponents.group_加载态_938"), hidden: ttNoLazy },
      { key: "loadingText", label: i18n.t("editor:registerTableComponents.label_加载中文案_436"), type: "text", group: i18n.t("editor:registerTableComponents.group_加载态_939"), hidden: ttNoLazy,
        defaultValue: i18n.t("editor:registerTableComponents.defaultValue_56"), help: i18n.t("editor:registerTableComponents.help_懒加载子节点请求期间的行内提示_1248") },
      { key: "errorText", label: i18n.t("editor:registerTableComponents.label_加载失败文案_437"), type: "text", group: i18n.t("editor:registerTableComponents.group_加载态_940"), hidden: ttNoLazy,
        defaultValue: i18n.t("editor:registerTableComponents.defaultValue_57"), help: i18n.t("editor:registerTableComponents.help_请求失败时的行内提示_点击该行可重试_1249") },
      //⚠️ 刻意**不暴露** borderRadius：表格行是整行铺满的方块，选中态走整行底色，
      //   行圆角会在行间形成缺口（视觉破损），故不提供该开关。
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_438"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_941") },
      // —— 复选框（仅 showCheckbox 开启时可见；口径对齐 tree-checkbox）——
      { key: "checkSize", label: i18n.t("editor:registerTableComponents.label_复选框尺寸_439"), type: "number", min: 10, max: 24, group: i18n.t("editor:registerTableComponents.group_复选框_942"),
        hidden: (c) => c.showCheckbox !== true },
      { key: "checkBorder", label: i18n.t("editor:registerTableComponents.label_复选框边框色_440"), type: "color", group: i18n.t("editor:registerTableComponents.group_复选框_943"),
        hidden: (c) => c.showCheckbox !== true },
      // 半选专用色（对齐 tree-checkbox：checkActive 与 activeColor 重复故不暴露；
      // defaultValue = 样式层回落，老实例缺键时面板显示值与实际生效一致）
      { key: "checkIndeterminate", label: i18n.t("editor:registerTableComponents.label_半选对勾色_441"), type: "color", group: i18n.t("editor:registerTableComponents.group_复选框_944"), defaultValue: "#2196F3",
        hidden: (c) => c.showCheckbox !== true },
      { key: "halfBg", label: i18n.t("editor:registerTableComponents.label_半选行底色_442"), type: "color", group: i18n.t("editor:registerTableComponents.group_复选框_945"), defaultValue: "rgba(33,150,243,0.09)",
        hidden: (c) => c.showCheckbox !== true },
      // —— 表头（2026-10-20 P2-a）：showHeader 关 → 整组隐藏。
      //    表头文字色不单独暴露：iconColor 的 label「表头/箭头颜色」已覆盖（一色一义），
      //    样式层 headerColor 回落跟随 iconColor 供 codegen 消费。 ——
      { key: "headerBgColor", label: i18n.t("editor:registerTableComponents.label_表头背景色_443"), type: "color", group: i18n.t("editor:registerTableComponents.group_表头_946"), hidden: (c) => c.showHeader === false,
        help: i18n.t("editor:registerTableComponents.help_表头常驻顶部_横向滚动时行内容从表头_1250") },
      { key: "headerHeight", label: i18n.t("editor:registerTableComponents.label_表头高度_444"), type: "number", min: 0, max: 200, group: i18n.t("editor:registerTableComponents.group_表头_947"),
        help: i18n.t("editor:registerTableComponents.help_0_随内容自适应_1251"), hidden: (c) => c.showHeader === false },
      // —— 斑马纹（2026-10-20 P2-a）：奇数行铺底色（全局行索引，滚动/过滤不跳变）——
      { key: "stripeEnabled", label: i18n.t("editor:registerTableComponents.label_斑马纹_445"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_斑马纹_948"),
        help: i18n.t("editor:registerTableComponents.help_奇数行铺底色_行多时更易逐行读数_1252") },
      { key: "stripeColor", label: i18n.t("editor:registerTableComponents.label_斑马纹颜色_446"), type: "color", group: i18n.t("editor:registerTableComponents.group_斑马纹_949"), hidden: (c) => !c.stripeEnabled },
      // —— 交互（2026-10-20 P2-a）——
      { key: "rowHoverEnabled", label: i18n.t("editor:registerTableComponents.label_行悬浮高亮_447"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_950") },
      // 冻结树列（P1-冻结，2026-10-21）：横向滚动多列时第一列 sticky 冻结，保留层级上下文
      { key: "freezeTreeColumn", label: i18n.t("editor:registerTableComponents.label_冻结树列_448"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_951"),
        help: i18n.t("editor:registerTableComponents.help_横向滚动多列时_第一列_树_层级_固_1253") },
      { key: "bodyBgColor", label: i18n.t("editor:registerTableComponents.label_列底色_449"), type: "color", group: i18n.t("editor:registerTableComponents.group_交互_952"),
        hidden: (c) => c.freezeTreeColumn !== true,
        help: i18n.t("editor:registerTableComponents.help_冻结列的基础底色_不透明时横向滚动的_1254") },
      // 展开/折叠全部工具条（P2-a）
      { key: "showToolbar", label: i18n.t("editor:registerTableComponents.label_展开_折叠工具条_450"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_交互_953"),
        help: i18n.t("editor:registerTableComponents.help_开启后表格顶部显示_展开全部_折叠全_1255") },
      // —— 边框（2026-10-20 P2-a：容器外框；keys 带 wrapBorder 前缀 ——
      //    lineColor 在树表已占「行分隔线颜色」语义，一色一义不复用）——
      { key: "wrapBorderEnabled", label: i18n.t("editor:registerTableComponents.label_显示外框_451"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_边框_954") },
      { key: "wrapBorderColor", label: i18n.t("editor:registerTableComponents.label_外框颜色_452"), type: "color", group: i18n.t("editor:registerTableComponents.group_边框_955"), hidden: (c) => !c.wrapBorderEnabled },
      { key: "wrapBorderWidth", label: i18n.t("editor:registerTableComponents.label_外框宽度_453"), type: "number", min: 1, max: 8, group: i18n.t("editor:registerTableComponents.group_边框_956"), hidden: (c) => !c.wrapBorderEnabled },
      { key: "wrapBorderStyle", label: i18n.t("editor:registerTableComponents.label_外框线型_454"), type: "select", group: i18n.t("editor:registerTableComponents.group_边框_957"), hidden: (c) => !c.wrapBorderEnabled,
        options: [
          { label: i18n.t("editor:registerTableComponents.label_实线_455"), value: "solid" },
          { label: i18n.t("editor:registerTableComponents.label_虚线_456"), value: "dashed" },
          { label: i18n.t("editor:registerTableComponents.label_点线_457"), value: "dotted" },
        ] },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_458"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_958") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_459"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_959") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_460"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_960"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1256") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_461"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_961") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_表头_箭头颜色_462"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_962") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_463"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_963") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_464"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_964") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·树形选择器（tree-select）
  // 表单里"选一个/多个树节点"。浮层与可达性约定**沿用 form-select**
  // （fixed 浮层 + data-wcsel-panel + 键盘 Enter/Space/ArrowDown/Esc + ARIA），
  // 保证表单族观感与键盘行为一致。
  // 体验关键：路径回溯（选深层节点显示"根/子/孙"）、失效键过滤、单选即关。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-select",
    name: i18n.t("editor:registerTableComponents.name_树形选择器_1102"),
    icon: "arrow_drop_down_circle",
    description: i18n.t("editor:registerTableComponents.description_树形选择_单选_多选_路径回溯显示层_1077"),
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 40 },
    minSize: { width: 160, height: 32 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultValue: "",
      placeholder: i18n.t("editor:registerTableComponents.placeholder_请选择_631"),
      multiple: false,
      // 复选框模式（2026-10-21 P1-1）：多选时行首勾框 + 父子级联 + 半选；
      // 老实例无键 → false → 回落行高亮多选（逐字节不变）
      checkboxMode: false,
      showPath: false,
      searchable: true,
      clearable: true,
      fieldName: "",            // 表单回写字段名（空 = 回落 组件标签 / "tree-select"）
      separator: ",",           // 多选提交值连接符（默认英文逗号）
      defaultExpandLevel: 99,
      disabled: false,
      // 触发器/浮层（2026-10-22 修正：树家族深色语言——浮层背景对齐发布端页面 #1a1a2e，
      // 边框走树家族线色 rgba(255,255,255,0.12)；此前误用 form 家族白底导致浅色文字隐形）
      triggerHeight: 36,
      panelBg: "#1a1a2e",
      panelBorder: "rgba(255,255,255,0.12)",
      panelMaxH: 280,
      selectSearchPlaceholder: i18n.t("editor:registerTableComponents.selectSearchPlaceholder_59"),
      // 树节点
      showIcon: true,
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      // 缩进（2026-10-23 定版 18）：用户实测 2px 观感「像没缩进一样」，要求合理区间内
      // （2~24px）的正常可见值，对齐 tree-checkbox（18）的家族观感；树形控件为 30 偏大不取。
      // 极紧值仍可手动设（面板 min:0，clamp 地板 0）。注意 showLine 连接线横 tick 宽 =
      // indent - RAIL（RAIL=min(14,indent)）：indent=18 时 tick 宽 4 可用；indent≤14 连接线退化。
      indent: 18,
      // 树连接线（2026-10-22 P1-2，与发布端同口径）：父子层级间竖线 + 横拐角，默认关
      showLine: false,
      treeLineColor: "rgba(255,255,255,0.18)",
      hitBg: "rgba(33,150,243,0.12)",
      emptyText: i18n.t("editor:registerTableComponents.emptyText_60"),
      // 虚拟滚动（树家族通用属性）：窗口化在浮层选项容器内
      virtual: false,
      virtualRowHeight: 28,
      overscan: 3,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeSelectRenderer").then(m => ({ default: m.TreeSelectRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_465"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_965"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1257"),
        treeConfig: {
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_61"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_62"),
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_466"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1258") },
          ],
        },
      },
      { key:"defaultValue", label: i18n.t("editor:registerTableComponents.label_默认选中_键路径_467"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_966"),
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_0_0_1_根为_0_子为_0_632"),
        help: i18n.t("editor:registerTableComponents.help_逗号分隔_数据里已不存在的键会自动过_1259") },
      { key: "placeholder", label: i18n.t("editor:registerTableComponents.label_占位文案_468"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_967"), placeholder: i18n.t("editor:registerTableComponents.placeholder_如_请选择_633") },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_469"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_968") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_470"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_969") },

      // —— 选择行为 ——
      { key: "multiple", label: i18n.t("editor:registerTableComponents.label_多选_471"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_选择_970"),
        help: i18n.t("editor:registerTableComponents.help_开_可选多个_浮层底部带_确定_已选_1260") },
      // 复选框模式（2026-10-21 P1-1）：多选行首勾框 + 父子级联 + 半选派生（与 tree-checkbox 家族同口径）
      { key: "checkboxMode", label: i18n.t("editor:registerTableComponents.label_复选框选择_472"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_选择_971"),
        hidden: (c) => c.multiple !== true,
        help: i18n.t("editor:registerTableComponents.help_多选时行首显示复选框_勾父铺满全部后_1261") },
      { key: "showPath", label: i18n.t("editor:registerTableComponents.label_显示层级路径_473"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_选择_972"),
        help: i18n.t("editor:registerTableComponents.help_开_触发器显示_根_子_孙_便于确认_1262") },
      { key: "searchable", label: i18n.t("editor:registerTableComponents.label_内置搜索_474"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_选择_973") },
      { key: "clearable", label: i18n.t("editor:registerTableComponents.label_可清空_475"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_选择_974"), help: i18n.t("editor:registerTableComponents.help_有值时显示_清空按钮_1263") },
      // —— 表单回写（P2，2026-10-22）：隐藏 input[name] 承载选中值，供表单容器收集 + 变更事件 ——
      { key: "fieldName", label: i18n.t("editor:registerTableComponents.label_字段名_476"), type: "text", group: i18n.t("editor:registerTableComponents.group_表单_975"),
        help: i18n.t("editor:registerTableComponents.help_提交到表单容器的字段名_留空则回落组_1264") },
      { key: "separator", label: i18n.t("editor:registerTableComponents.label_多选连接符_477"), type: "text", group: i18n.t("editor:registerTableComponents.group_表单_976"),
        help: i18n.t("editor:registerTableComponents.help_多个选中值的拼接字符_默认英文逗号_1265") },
      // —— 数据源（共享字段组）——
      // ⚠️ 刻意**不暴露** nodeAction：本组件的点击语义不是"选中高亮"
      //   （勾选树=切换勾选 / 选择器=开浮层 / 穿梭框=勾选搬运 / 可编辑树=双击改名），
      //   塞跳转/事件进去会与既有交互冲突 → 要节点可跳转请用 tree-menu。
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（树家族通用属性；窗口化在浮层选项容器内）——
      ...treeVirtualFields(),

      // —— 触发器 ——
      { key: "triggerHeight", label: i18n.t("editor:registerTableComponents.label_触发器高度_478"), type: "number", min: 24, max: 64, group: i18n.t("editor:registerTableComponents.group_触发器_977") },
      { key: "panelBg", label: i18n.t("editor:registerTableComponents.label_浮层背景色_479"), type: "color", group: i18n.t("editor:registerTableComponents.group_触发器_978") },
      { key: "panelBorder", label: i18n.t("editor:registerTableComponents.label_浮层边框色_480"), type: "color", group: i18n.t("editor:registerTableComponents.group_触发器_979") },
      { key: "panelMaxH", label: i18n.t("editor:registerTableComponents.label_浮层最大高度_481"), type: "number", min: 120, max: 720, group: i18n.t("editor:registerTableComponents.group_触发器_980") },
      { key: "selectSearchPlaceholder", label: i18n.t("editor:registerTableComponents.label_搜索框占位_482"), type: "text", group: i18n.t("editor:registerTableComponents.group_触发器_981"),
        hidden: (cfg) => cfg.searchable === false },
      // —— 节点 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_483"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_982") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_484"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_983"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1266") },
      // 树连接线（2026-10-22 P1-2，与 tree 家族同口径）：父子层级间的竖线 + 横拐角
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_485"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_984") },
      { key: "treeLineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_486"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_985"),
        hidden: (c) => c.showLine !== true },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_487"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_986"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1267") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_488"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_987") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_489"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_988") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_490"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_989") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_491"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_990"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1268") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_492"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_991") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_箭头_图标颜色_493"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_992") },
      { key: "leafIconColor", label: i18n.t("editor:registerTableComponents.label_叶子节点颜色_494"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_993") },
      { key: "hitBg", label: i18n.t("editor:registerTableComponents.label_搜索命中底色_495"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_994") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_496"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_995") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·导航菜单（tree-menu）
  // 后台侧边栏形态：可折叠项 + 图标 + 链接跳转 + **选中路径高亮**（祖先链一起亮）。
  // 菜单项专用字段：href（跳转）、icon/menuIcon（图标）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-menu",
    name: i18n.t("editor:registerTableComponents.name_导航菜单树_1103"),
    icon: "menu",
    description: i18n.t("editor:registerTableComponents.description_侧边栏导航菜单_可折叠分组_菜单图标_1078"),
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 400 },
    minSize: { width: 120, height: 120 },
    defaultConfig: {
      data: JSON.stringify([
        { label: i18n.t("editor:registerTableComponents.label_仪表盘_497"), icon: "dashboard", href: "/dashboard" },
        {
          label: i18n.t("editor:registerTableComponents.label_系统管理_498"),
          icon: "settings",
          children: [
            {
              label: i18n.t("editor:registerTableComponents.label_用户管理_499"),
              icon: "person",
              children: [
                { label: i18n.t("editor:registerTableComponents.label_角色权限_500"), icon: "security", href: "/roles" },
              ],
            },
            { label: i18n.t("editor:registerTableComponents.label_菜单维护_501"), icon: "menu", href: "/menus" },
          ],
        },
        {
          label: i18n.t("editor:registerTableComponents.label_数据统计_502"),
          icon: "bar_chart",
          children: [
            { label: i18n.t("editor:registerTableComponents.label_实时看板_503"), icon: "stacked_bar_chart" },
            { label: i18n.t("editor:registerTableComponents.label_历史报表_504"), icon: "trending_flat" },
          ],
        },
      ], null, 2),
      defaultSelected: "",
      defaultExpandLevel: 99,
      disabled: false,
      openNewTab: false,
      showGroups: false,
      // 虚拟滚动（树家族通用属性）：菜单行高就是 itemHeight（常驻配置）→ 不挂第二个行高字段
      virtual: false,
      overscan: 3,
      // 菜单样式
      itemHeight: 36,
      showIcon: true,
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      activeBgColor: "rgba(33,150,243,0.14)",
      groupColor: "rgba(255,255,255,0.45)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      indent: 14,
      emptyText: i18n.t("editor:registerTableComponents.emptyText_63"),
      // 徽标（侧边栏菜单项右侧计数：badge 字段，超上限 99+，可设告警阈值分档）
      badgeBg: "#FF5252",
      badgeColor: "#ffffff",
      badgeMax: 99,
      badgeWarnAt: 0,
      badgeWarnColor: "#FF5252",
      // 缩进连接线（侧边栏层级引导线：竖向 + 横向拐角，让树形层级一目了然）
      showLine: false,
      treeLineColor: "rgba(255,255,255,0.18)",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeMenuRenderer").then(m => ({ default: m.TreeMenuRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_菜单数据_505"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_996"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1269"),
        treeConfig: {
          nodeLink: true,
        addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_64"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_65"), summaryKeys: ["href"],
        nodeFields: [
          { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_506"), type: "icon-picker", defaultValue: "" },
          { key: "badge", label: i18n.t("editor:registerTableComponents.label_徽标数_留空不显示_507"), type: "number", defaultValue: 0 },
        ],
      },
      },
      { key: "defaultSelected", label: i18n.t("editor:registerTableComponents.label_默认选中_键路径_508"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_997"),
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_1_0_根为_0_子为_0_1_634"),
        help: i18n.t("editor:registerTableComponents.help_选中的项及其_全部祖先_都会高亮_侧_1270") },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_509"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_998") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_510"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_999") },
      { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_511"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_1000"),
        help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1271") },
      // —— 行为 ——
      { key: "showGroups", label: i18n.t("editor:registerTableComponents.label_顶级项作分组标题_512"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_行为_1001"),
        help: i18n.t("editor:registerTableComponents.help_开_顶级项用分组色_加粗_适合做二级_1272") },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（树家族通用属性）——
      // ⚠️ 不挂 virtualRowHeight：菜单行高 = 既有 itemHeight（菜单项高度），
      //    两个行高字段同屏即假控件；虚拟态把 itemHeight 的 min-height 升格为固定 height。
      ...treeVirtualFields().filter((f) => f.key !== "virtualRowHeight"),
      // —— 节点 ——
      { key: "itemHeight", label: i18n.t("editor:registerTableComponents.label_菜单项高度_513"), type: "number", min: 24, max: 72, group: i18n.t("editor:registerTableComponents.group_节点_1002") },
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_514"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_1003") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_515"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_1004"),
        help: i18n.t("editor:registerTableComponents.help_菜单项数据里配了图标时生效_px_1273") },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_516"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_1005"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1274") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_517"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_1006") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_518"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1007") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_519"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1008") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_520"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1009"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1275") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_521"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1010") },
      { key: "groupColor", label: i18n.t("editor:registerTableComponents.label_分组标题色_522"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1011"),
        hidden: (cfg) => cfg.showGroups !== true },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_图标颜色_523"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1012") },
      // —— 徽标（侧边栏菜单项右侧计数：badge 字段，超上限 99+、可设告警阈值分档）——
      { key: "badgeBg", label: i18n.t("editor:registerTableComponents.label_徽标底色_524"), type: "color", group: i18n.t("editor:registerTableComponents.group_徽标_1013") },
      { key: "badgeColor", label: i18n.t("editor:registerTableComponents.label_徽标文字色_525"), type: "color", group: i18n.t("editor:registerTableComponents.group_徽标_1014") },
      { key: "badgeMax", label: i18n.t("editor:registerTableComponents.label_徽标上限_526"), type: "number", min: 1, max: 9999, group: i18n.t("editor:registerTableComponents.group_徽标_1015"),
        help: i18n.t("editor:registerTableComponents.help_超过则显示_99_形式_1276") },
      { key: "badgeWarnAt", label: i18n.t("editor:registerTableComponents.label_告警阈值_527"), type: "number", min: 0, max: 9999, group: i18n.t("editor:registerTableComponents.group_徽标_1016"),
        help: i18n.t("editor:registerTableComponents.help_徽标数达到该值用告警色_0_不分档_1277") },
      { key: "badgeWarnColor", label: i18n.t("editor:registerTableComponents.label_告警色_528"), type: "color", group: i18n.t("editor:registerTableComponents.group_徽标_1017"),
        hidden: (cfg: Record<string, unknown>) => !(Number(cfg.badgeWarnAt) > 0) },
      // —— 连接线（缩进引导线：竖线 + 横拐角，对齐 tree-table 同款几何）——
      { key: "showLine", label: i18n.t("editor:registerTableComponents.label_显示连接线_529"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_1018"),
        help: i18n.t("editor:registerTableComponents.help_显示层级缩进引导线_竖向_横向拐角_1278") },
      { key: "treeLineColor", label: i18n.t("editor:registerTableComponents.label_连接线颜色_530"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_1019"),
        hidden: (cfg: Record<string, unknown>) => cfg.showLine !== true },
      // ⚠️ 刻意**不暴露** leafIconColor：菜单没有"叶子圆点"概念
      //   （箭头位用固定宽度占位保持对齐），暴露了就是假控件。
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_531"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_1020") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·树形穿梭框（tree-transfer）
  // 左右两栏 + 中间按钮组：把"可选项"分配到"已选项"。
  // 搬运语义：按 key 搬**整棵子树**、按 label 去重；中钮 Ant 同款四钮
  // （› 选中右移 / » 全部右移 / « 全部左移 / ‹ 选中左移）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-transfer",
    name: i18n.t("editor:registerTableComponents.name_树形穿梭框_1104"),
    icon: "swap_horiz",
    description: i18n.t("editor:registerTableComponents.description_树形穿梭框_左右两栏分配_复选框勾选_1079"),
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 460, height: 300 },
    minSize: { width: 320, height: 180 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultRight: "",
      titleLeft: i18n.t("editor:registerTableComponents.titleLeft_66"),
      titleRight: i18n.t("editor:registerTableComponents.titleRight_67"),
      defaultExpandLevel: 99,
      disabled: false,
      showReverse: true,
      dedupe: true,
      // 样式
      showIcon: true,
      textColor: "rgba(255,255,255,0.75)",
      activeColor: "#2196F3",
      hoverBgColor: "rgba(255,255,255,0.06)",
      fontSize: 13,
      iconColor: "rgba(255,255,255,0.4)",
      leafIconColor: "rgba(255,255,255,0.25)",
      indent: 16,
      lineColor: "rgba(255,255,255,0.12)",
      emptyText: i18n.t("editor:registerTableComponents.emptyText_68"),
      // 虚拟滚动（树家族通用属性）：行高固定；穿梭框左右两栏各自独立窗口化
      virtual: false,
      virtualRowHeight: 28,
      overscan: 3,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeTransferRenderer").then(m => ({ default: m.TreeTransferRenderer }))),
    configSchema: [
      // —— 虚拟化（树家族通用；穿梭框左右两栏各自按窗口渲染，十万级节点不卡）——
      ...treeVirtualFields(),
      // —— 内容 ——
      { key: "data", label: i18n.t("editor:registerTableComponents.label_可选数据_532"), type: "tree-editor", group: i18n.t("editor:registerTableComponents.group_内容_1021"),
        help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_继_1279"),
        treeConfig: {
          addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_69"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_70"),
          nodeFields: [
            { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_533"), type: "icon-picker" as const, defaultValue: "",
              help: i18n.t("editor:registerTableComponents.help_留空_不显示图标_与水平_垂直导航栏_1280") },
          ],
        } },
      { key: "defaultRight", label: i18n.t("editor:registerTableComponents.label_默认在右栏的键_534"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_1022"),
        placeholder: i18n.t("editor:registerTableComponents.placeholder_如_0_1_2_635"),
        help: i18n.t("editor:registerTableComponents.help_逗号分隔_这些键_及其子树_初始就在_1281") },
      { key: "titleLeft", label: i18n.t("editor:registerTableComponents.label_左栏标题_535"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_1023"), placeholder: i18n.t("editor:registerTableComponents.placeholder_可选_636") },
      { key: "titleRight", label: i18n.t("editor:registerTableComponents.label_右栏标题_536"), type: "text", group: i18n.t("editor:registerTableComponents.group_内容_1024"), placeholder: i18n.t("editor:registerTableComponents.placeholder_已选_637") },
      { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_537"), type: "number", min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_1025") },
      { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_538"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_内容_1026") },
      // —— 行为 ——
      // ⚠️ 键名沿用历史 showReverse（老配置不破坏）；语义已从「反选」改为「显示 »/« 全部移动按钮对」
      { key: "showReverse", label: i18n.t("editor:registerTableComponents.label_显示全部移动按钮_539"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_行为_1027"),
        help: i18n.t("editor:registerTableComponents.help_显示_一对按钮_把整栏节点一次性全部_1282") },
      { key: "dedupe", label: i18n.t("editor:registerTableComponents.label_目标栏同名去重_540"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_行为_1028"),
        help: i18n.t("editor:registerTableComponents.help_开_搬过去的项若目标栏已有同名节点则_1283") },
      // —— 数据源（共享字段组）——
      // ⚠️ 刻意**不暴露** nodeAction：本组件的点击语义不是"选中高亮"
      //   （勾选树=切换勾选 / 选择器=开浮层 / 穿梭框=勾选搬运 / 可编辑树=双击改名），
      //   塞跳转/事件进去会与既有交互冲突 → 要节点可跳转请用 tree-menu。
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      // ⚠️ 刻意**不暴露** lazyUrl：穿梭框的双栏是「源树的快照」、各自独立 key，
      //   逐栏懒加载会与「勾选搬运」状态冲突（展开触发懒合并→双栏被重置→已搬运丢失），
      //   属回归风险点；且穿梭框本就不是「按需拉子层」的典型场景。故编辑器不消费、面板也不暴露，
      //   其余 12 个树变体（标准展开/菜单/选择器/表格/拖拽/编辑…）仍共用懒加载能力。

      // —— 节点 ——
      { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_541"), type: "toggle", group: i18n.t("editor:registerTableComponents.group_节点_1029") },
      { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_542"), type: "number", min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_1030"),
        help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1284") },
      { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_543"), type: "number", min: 0, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_1031"), help: i18n.t("editor:registerTableComponents.help_每一级相对父级的水平缩进_px_可设_1285") },
      { key: "lineColor", label: i18n.t("editor:registerTableComponents.label_边框_分隔线颜色_544"), type: "color", group: i18n.t("editor:registerTableComponents.group_节点_1032") },
      { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_545"), type: "number", min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_1033") },
      // —— 配色 ——
      { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_546"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1034") },
      { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_勾选色_547"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1035") },
      { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_548"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1036"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1286") },
      { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_549"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1037") },
      { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_箭头_边框弱色_550"), type: "color", group: i18n.t("editor:registerTableComponents.group_配色_1038") },
      // —— 空态 ——
      { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_551"), type: "text", group: i18n.t("editor:registerTableComponents.group_空态_1039") },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·视觉增强三件套（tree-icon / tree-badge / tree-rich）
  // 三个组件共享同一套骨架（编辑区 useTreeBase / 发布端 buildRuntime），
  // 差异只在节点右侧（或下方）渲染什么 —— 行为天然一致，改一处三处同步。
  // 数据侧约定：icon（图标名）、badge/count（徽标数）、descs（描述项）。
  // ─────────────────────────────────────────────────────────────
  const visualDefaults = {
    data: JSON.stringify([
      {
        label: i18n.t("editor:registerTableComponents.label_工作区_552"), icon: "folder", badge: 8, descs: [{ label: i18n.t("editor:registerTableComponents.label_项目_553"), value: "12" }],
        children: [
          {
            label: i18n.t("editor:registerTableComponents.label_文档_554"), icon: "description", descs: [{ label: i18n.t("editor:registerTableComponents.label_大小_555"), value: "1.2MB" }], badge: 3,
            children: [
              { label: i18n.t("editor:registerTableComponents.label_需求文档_556"), icon: "description", descs: [{ label: i18n.t("editor:registerTableComponents.label_大小_557"), value: "240KB" }] },
              { label: i18n.t("editor:registerTableComponents.label_设计稿_558"), icon: "image", descs: [{ label: i18n.t("editor:registerTableComponents.label_大小_559"), value: "3.4MB" }], badge: 5 },
            ],
          },
          {
            label: i18n.t("editor:registerTableComponents.label_图片_560"), icon: "image", descs: [{ label: i18n.t("editor:registerTableComponents.label_大小_561"), value: "340KB" }], badge: 12,
            children: [
              { label: i18n.t("editor:registerTableComponents.label_产品图_562"), icon: "image", badge: 7 },
              { label: i18n.t("editor:registerTableComponents.label_截图_563"), icon: "image" },
            ],
          },
          {
            label: i18n.t("editor:registerTableComponents.label_归档_564"), icon: "folder", badge: 150,
            children: [
              { label: "2024", icon: "folder" },
              { label: "2025", icon: "folder", badge: 30 },
            ],
          },
        ],
      },
      { label: i18n.t("editor:registerTableComponents.label_回收站_565"), icon: "delete", badge: 2, descs: [{ label: i18n.t("editor:registerTableComponents.label_项_566"), value: "2" }] },
    ], null, 2),
    defaultExpandLevel: 99,
    disabled: false,
    showIcon: true,
    textColor: "rgba(255,255,255,0.75)",
    activeColor: "#2196F3",
    hoverBgColor: "rgba(255,255,255,0.06)",
    activeBgColor: "rgba(33,150,243,0.14)",
    fontSize: 13,
    iconColor: "rgba(255,255,255,0.4)",
    leafIconColor: "rgba(255,255,255,0.25)",
    indent: 18,
    borderRadius: 3,
    nodeIconSize: 16,
    badgeBg: "#FF5252",
    badgeColor: "#ffffff",
    badgeMax: 99,
    badgeWarnAt: 0,
    badgeWarnColor: "#FF5252",
    descGap: 6,
    descLabelColor: "rgba(255,255,255,0.45)",
    descValueColor: "rgba(255,255,255,0.75)",
    emptyText: i18n.t("editor:registerTableComponents.emptyText_71"),
    // 虚拟滚动（树家族通用属性）：行高固定；rich 描述项块高可确定 → 变高窗口化
    virtual: false,
    virtualRowHeight: 28,
    overscan: 3,
  };

  /** 三组件共用的字段（按需挂各自的专属组） */
  const visualSchema = (opts: {
    icon?: boolean; badge?: boolean; rich?: boolean;
    /** 树编辑器里每个节点的附加字段（图标 / 徽标等） */
    nodeFields?: ConfigField[];
    summaryKeys?: string[];
  }) => [
    {
      key: "data", label: i18n.t("editor:registerTableComponents.label_树数据_567"), type: "tree-editor" as const, group: i18n.t("editor:registerTableComponents.group_内容_1040"),
      help: i18n.t("editor:registerTableComponents.help_逐个添加节点_填名称_添加子节点_图_1287"),
      treeConfig: opts.nodeFields
        ? {
            addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_72"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_73"),
            nodeLink: true,
            summaryKeys: opts.summaryKeys ?? [],
            nodeFields: opts.nodeFields,
          }
        : { addRootLabel: i18n.t("editor:registerTableComponents.addRootLabel_74"), addChildLabel: i18n.t("editor:registerTableComponents.addChildLabel_75") },
    },
    { key: "defaultExpandLevel", label: i18n.t("editor:registerTableComponents.label_默认展开层级_568"), type: "number" as const, min: 0, max: 99, group: i18n.t("editor:registerTableComponents.group_内容_1041") },
    { key: "disabled", label: i18n.t("editor:registerTableComponents.label_只读_569"), type: "toggle" as const, group: i18n.t("editor:registerTableComponents.group_内容_1042") },
    { key: "openNewTab", label: i18n.t("editor:registerTableComponents.label_新窗口打开链接_570"), type: "toggle" as const, group: i18n.t("editor:registerTableComponents.group_内容_1043"),
      help: i18n.t("editor:registerTableComponents.help_节点链接默认的打开方式_开_新窗口打_1288") },

    ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（树家族通用属性）——
      ...treeVirtualFields(),
    { key: "showIcon", label: i18n.t("editor:registerTableComponents.label_显示展开箭头_571"), type: "toggle" as const, group: i18n.t("editor:registerTableComponents.group_节点_1044") },
    { key: "nodeIconSize", label: i18n.t("editor:registerTableComponents.label_图标尺寸_572"), type: "number" as const, min: 10, max: 48, group: i18n.t("editor:registerTableComponents.group_节点_1045"),
      help: i18n.t("editor:registerTableComponents.help_节点数据里配了图标时生效_px_1289") },
    /* ══ 图标树独占：图标芯片（让图标树一眼区别于导航菜单树的裸点缀） ══
     * iconBgColor 仅在 shape≠none 时可见（hidden 门控），否则诚实性扫描会误报假控件。 */
    ...(opts.icon
      ? [
        { key: "iconShape", label: i18n.t("editor:registerTableComponents.label_图标芯片形状_573"), type: "select" as const, group: i18n.t("editor:registerTableComponents.group_图标芯片_1046"),
          defaultValue: "none",
          options: [
            { label: i18n.t("editor:registerTableComponents.label_无_裸图标_574"), value: "none" },
            { label: i18n.t("editor:registerTableComponents.label_圆形_575"), value: "circle" },
            { label: i18n.t("editor:registerTableComponents.label_圆角_576"), value: "rounded" },
            { label: i18n.t("editor:registerTableComponents.label_方形_577"), value: "square" },
          ],
          help: i18n.t("editor:registerTableComponents.help_把节点图标渲染成带底色的_图标芯片_1290") },
        { key: "iconBgColor", label: i18n.t("editor:registerTableComponents.label_图标芯片底色_578"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_图标芯片_1047"),
          hidden: (cfg: Record<string, unknown>) => !(cfg.iconShape && cfg.iconShape !== "none"),
          help: i18n.t("editor:registerTableComponents.help_仅当_图标芯片形状_不为_无_时生效_1291") },
      ]
      : []),
    { key: "indent", label: i18n.t("editor:registerTableComponents.label_缩进_579"), type: "number" as const, min: 8, max: 60, group: i18n.t("editor:registerTableComponents.group_节点_1048") },
    { key: "borderRadius", label: i18n.t("editor:registerTableComponents.label_节点圆角_580"), type: "number" as const, min: 0, max: 24, group: i18n.t("editor:registerTableComponents.group_节点_1049") },
    { key: "fontSize", label: i18n.t("editor:registerTableComponents.label_字号_581"), type: "number" as const, min: 8, max: 28, group: i18n.t("editor:registerTableComponents.group_节点_1050") },
    { key: "textColor", label: i18n.t("editor:registerTableComponents.label_文字颜色_582"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_配色_1051") },
    { key: "activeColor", label: i18n.t("editor:registerTableComponents.label_选中文字色_583"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_配色_1052") },
    { key: "activeBgColor", label: i18n.t("editor:registerTableComponents.label_选中背景色_584"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_配色_1053"), help: i18n.t("editor:registerTableComponents.help_留空则按选中文字色自动生成_1292") },
    { key: "hoverBgColor", label: i18n.t("editor:registerTableComponents.label_悬停背景色_585"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_配色_1054") },
    { key: "iconColor", label: i18n.t("editor:registerTableComponents.label_箭头_图标颜色_586"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_配色_1055") },
    ...(opts.badge
      ? [
        { key: "badgeBg", label: i18n.t("editor:registerTableComponents.label_徽标底色_587"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_徽标_1056") },
        { key: "badgeColor", label: i18n.t("editor:registerTableComponents.label_徽标文字色_588"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_徽标_1057") },
        { key: "badgeMax", label: i18n.t("editor:registerTableComponents.label_徽标上限_589"), type: "number" as const, min: 1, max: 9999, group: i18n.t("editor:registerTableComponents.group_徽标_1058"),
          help: i18n.t("editor:registerTableComponents.help_超过则显示_99_形式_1293") },
        { key: "badgeWarnAt", label: i18n.t("editor:registerTableComponents.label_告警阈值_590"), type: "number" as const, min: 0, max: 9999, group: i18n.t("editor:registerTableComponents.group_徽标_1059"),
          help: i18n.t("editor:registerTableComponents.help_徽标数达到该值用告警色_0_不分档_1294") },
        { key: "badgeWarnColor", label: i18n.t("editor:registerTableComponents.label_告警色_591"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_徽标_1060"),
          hidden: (cfg: Record<string, unknown>) => !(Number(cfg.badgeWarnAt) > 0) },
      ]
      : []),
    ...(opts.rich
      ? [
        { key: "descColumns", label: i18n.t("editor:registerTableComponents.label_描述项竖排_592"), type: "toggle" as const, group: i18n.t("editor:registerTableComponents.group_描述项_1061"),
          help: i18n.t("editor:registerTableComponents.help_开_标签与值上下排列_窄栏更易读_1295") },
        { key: "descGap", label: i18n.t("editor:registerTableComponents.label_描述项间距_593"), type: "number" as const, min: 0, max: 32, group: i18n.t("editor:registerTableComponents.group_描述项_1062") },
        { key: "descLabelColor", label: i18n.t("editor:registerTableComponents.label_描述项标签色_594"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_描述项_1063") },
        { key: "descValueColor", label: i18n.t("editor:registerTableComponents.label_描述项值色_595"), type: "color" as const, group: i18n.t("editor:registerTableComponents.group_描述项_1064") },
      ]
      : []),
    { key: "emptyText", label: i18n.t("editor:registerTableComponents.label_空数据提示_596"), type: "text" as const, group: i18n.t("editor:registerTableComponents.group_空态_1065") },
  ];

  componentRegistry.register({
    type: "tree-icon",
    name: i18n.t("editor:registerTableComponents.name_图标树_1105"),
    icon: "account_tree",
    description: i18n.t("editor:registerTableComponents.description_带图标的树_节点配_icon_字段_1080"),
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 240, height: 260 },
    minSize: { width: 140, height: 120 },
    defaultConfig: { ...visualDefaults, iconShape: "none", iconBgColor: "rgba(125,125,125,0.18)" },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("./renderers/TreeVisualRenderers").then(m => ({ default: m.TreeIconRenderer }))),
    configSchema: visualSchema({
      icon: true,
      summaryKeys: ["icon", "href", "value"],
      nodeFields: [
        { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_597"), type: "icon-picker" as const, defaultValue: "" },
        { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_598"), type: "text" as const, defaultValue: "" },
      ],
    }),
  });

  componentRegistry.register({
    type: "tree-badge",
    name: i18n.t("editor:registerTableComponents.name_徽标树_1106"),
    icon: "notifications",
    description: i18n.t("editor:registerTableComponents.description_带计数徽标的树_节点配_badge_1081"),
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 240, height: 260 },
    minSize: { width: 140, height: 120 },
    defaultConfig: visualDefaults,
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("./renderers/TreeVisualRenderers").then(m => ({ default: m.TreeBadgeRenderer }))),
    configSchema: visualSchema({
      badge: true,
      summaryKeys: ["icon", "badge", "href"],
      nodeFields: [
        // 节点图标（2026-10-26 公用属性）：裸图标形态（芯片仍是图标树独占）；配了才渲染
        { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_599"), type: "icon-picker" as const, defaultValue: "" },
        { key: "badge", label: i18n.t("editor:registerTableComponents.label_徽标数_留空不显示_600"), type: "number" as const, defaultValue: 0 },
        { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_601"), type: "text" as const, defaultValue: "" },
      ],
    }),
  });

  componentRegistry.register({
    type: "tree-rich",
    name: i18n.t("editor:registerTableComponents.name_富文本树_1107"),
    icon: "subject",
    description: i18n.t("editor:registerTableComponents.description_节点_描述项的树_descs_配标签_1082"),
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 140 },
    defaultConfig: { ...visualDefaults, descColumns: false },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("./renderers/TreeVisualRenderers").then(m => ({ default: m.TreeRichRenderer }))),
    configSchema: visualSchema({
      rich: true,
      summaryKeys: ["icon", "href", "value"],
      nodeFields: [
        // 节点图标（2026-10-26）：裸图标形态（不带图标芯片——那是图标树的独占特征）；
        // 数据配了 icon/menuIcon 才渲染，发布端 iconSvg 复用（chip 门控恒关）
        { key: "icon", label: i18n.t("editor:registerTableComponents.label_图标_602"), type: "icon-picker" as const, defaultValue: "" },
        { key: "value", label: i18n.t("editor:registerTableComponents.label_节点值_603"), type: "text" as const, defaultValue: "" },
        // 描述项编辑入口（2026-10-26）：此前 descs 只能靠默认数据/接口，编辑区无 UI 可改
        { key: "descs", label: i18n.t("editor:registerTableComponents.label_描述项_604"), type: "list-editor" as const, defaultValue: [],
          itemLabelKey: "label",
          addItemLabel: i18n.t("editor:registerTableComponents.addItemLabel_添加描述项_1302"),
          itemFields: [
            { key: "label", label: i18n.t("editor:registerTableComponents.label_标签_605"), type: "text" as const, defaultValue: "" },
            { key: "value", label: i18n.t("editor:registerTableComponents.label_内容_606"), type: "text" as const, defaultValue: "" },
          ],
        },
      ],
    }),
  });
}
