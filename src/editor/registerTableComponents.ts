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
    name: "表格",
    icon: "table_chart",
    description: "结构化数据表格：列定义模型（字段/类型/宽度/对齐）、对象数组数据、斑马纹/边框/密度/悬浮高亮/固定表头/空态，支持静态或接口动态数据；兼容旧版逗号分隔表头",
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
          { field: "name", header: "名称", type: "text", align: "left", sortable: true, visible: true },
          { field: "price", header: "价格", type: "number", align: "right", sortable: true, visible: true },
          { field: "count", header: "数量", type: "number", align: "right", sortable: true, visible: true },
        ],
        rows: [
          { name: "苹果", price: 5.5, count: 10, detail: { 产地: "山东烟台", 等级: "A" } },
          { name: "香蕉", price: 3.2, count: 20 },
          { name: "橙子", price: 4.8, count: 15 },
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
      emptyText: "暂无数据",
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
      { key: "showHeader", label: "显示表头", type: "toggle", group: "内容" },
      { key: "tableData", label: "表格数据", type: "table-editor", group: "内容",
        help: "列定义与数据行统一管理：添加列自动同步到所有行，添加行自动按列定义填充空单元格" },
      // 旧版兼容（tableData 有值时自动隐藏）
      { key: "columnDefs", label: "列定义（旧版兼容）", type: "list-editor", group: "内容（兼容）",
        help: "新版请用「表格数据」替代",
        addItemLabel: "添加列", itemLabelKey: "header",
        itemFields: [
          { key: "field", label: "字段名", type: "text", placeholder: "如 name" },
          { key: "header", label: "列标题", type: "text", placeholder: "如 名称" },
          { key: "type", label: "数据类型", type: "select", options: [
            { label: "文本", value: "text" },
            { label: "数字", value: "number" },
            { label: "日期", value: "date" },
            { label: "布尔", value: "boolean" },
            { label: "状态", value: "status" },
            { label: "链接", value: "link" },
            { label: "图片", value: "image" },
            { label: "下拉", value: "select" },
          ], defaultValue: "text" },
          { key: "options", label: "选项（逗号分隔）", type: "text", placeholder: "如 高,中,低",
            help: "仅下拉（select）类型生效" },
          { key: "width", label: "列宽", type: "text", placeholder: "如 120px" },
          { key: "align", label: "对齐", type: "select", options: [
            { label: "左对齐", value: "left" },
            { label: "居中", value: "center" },
            { label: "右对齐", value: "right" },
          ], defaultValue: "left" },
          { key: "sortable", label: "允许排序", type: "toggle", defaultValue: true },
          { key: "visible", label: "显示", type: "toggle", defaultValue: true },
          { key: "editable", label: "可编辑", type: "toggle", defaultValue: true,
            help: "仅编辑型类型（文本/数字/日期/布尔/下拉）生效" },
        ],
        hidden: hasUnifiedTableData,
      },
      { key: "data", label: "数据（旧版兼容）", type: "json-data", group: "内容（兼容）",
        help: "新版请用「表格数据」替代", hidden: hasUnifiedTableData },
      { key: "columnStyles", label: "列样式覆盖（旧版兼容）", type: "json-data", group: "内容（兼容）",
        help: "新版请用「表格数据」替代", hidden: hasUnifiedTableData },
      { key: "headers", label: "表头（旧版兼容）", type: "text", group: "内容（兼容）",
        help: "逗号分隔。推荐用「表格数据」替代", hidden: (c) =>
          hasUnifiedTableData(c) ||
          (Array.isArray(c.columnDefs) && c.columnDefs.length > 0),
      },
      { key: "rows", label: "行数据（旧版兼容）", type: "textarea", group: "内容（兼容）",
        help: "每行一个记录，列之间用英文逗号分隔。推荐用「表格数据」替代", hidden: (c) =>
          hasUnifiedTableData(c) ||
          (Array.isArray(c.columnDefs) && c.columnDefs.length > 0),
      },
      // —— 数据源（共享字段组：全局源 / 静态 / 接口 + 认证三态）——
      ...dataSourceSchemaFields,
      // —— API 列识别（接口模式专用）：取数自动识别字段，勾选控显隐、下拉定单元格形态 ——
      { key: "apiColumns", label: "API 列识别", type: "api-columns-picker", group: "内容（API）",
        help: "获取接口返回数据自动识别字段：勾选 = 显示该列；下拉 = 单元格渲染形态。结果写入「表格数据」的列定义（可在其中继续微调列标题/宽度/对齐）",
        // ⚠️ 绑定了全局数据源同样需要列识别（GlobalDataSourceSelect 只写 dataSourceId 不写 dataMode），
        //    故 hidden 判据须含 `|| dataSourceId`，否则绑定源组件看不到列识别入口。
        hidden: (c) => c.dataMode !== "api" && !c.dataSourceId },
      // —— 表头样式 ——
      { key: "headerBgColor", label: "表头背景色", type: "color", group: "表头", hidden: (c) => c.showHeader === false },
      { key: "headerColor", label: "表头文字颜色", type: "color", group: "表头", hidden: (c) => c.showHeader === false },
      { key: "headerFontSize", label: "表头字号", type: "number", min: 8, max: 32, group: "表头", hidden: (c) => c.showHeader === false },
      { key: "headerFontWeight", label: "表头字重", type: "select", group: "表头", hidden: (c) => c.showHeader === false,
        options: [
          { label: "常规", value: "normal" },
          { label: "中等", value: "medium" },
          { label: "加粗", value: "bold" },
        ] },
      { key: "headerHeight", label: "表头高度", type: "number", min: 0, max: 200, group: "表头",
        help: "0 = 随内容自适应", hidden: (c) => c.showHeader === false },
      // —— 行样式 ——
      { key: "rowColor", label: "行文字颜色", type: "color", group: "行样式" },
      { key: "rowFontSize", label: "行字号", type: "number", min: 8, max: 32, group: "行样式" },
      { key: "rowHeight", label: "行高", type: "number", min: 20, max: 200, group: "行样式" },
      { key: "density", label: "密度", type: "select", group: "行样式",
        help: "影响单元格默认内边距；显式配置「单元格内边距」时以其为准", options: [
          { label: "紧凑", value: "compact" },
          { label: "默认", value: "default" },
          { label: "宽松", value: "comfortable" },
        ] },
      { key: "cellPadY", label: "单元格纵向内边距", type: "number", min: 0, max: 40, group: "行样式" },
      { key: "cellPadX", label: "单元格横向内边距", type: "number", min: 0, max: 60, group: "行样式" },
      // —— 斑马纹 ——
      { key: "stripeEnabled", label: "斑马纹", type: "toggle", group: "斑马纹" },
      { key: "stripeColor", label: "斑马纹颜色", type: "color", group: "斑马纹", hidden: (c) => !c.stripeEnabled },
      // —— 边框与圆角 ——
      { key: "borderEnabled", label: "显示边框", type: "toggle", group: "边框" },
      { key: "borderColor", label: "边框颜色", type: "color", group: "边框", hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: "边框宽度", type: "number", min: 0, max: 8, group: "边框", hidden: (c) => !c.borderEnabled },
      { key: "borderStyle", label: "边框线型", type: "select", group: "边框", hidden: (c) => !c.borderEnabled,
        options: [
          { label: "实线", value: "solid" },
          { label: "虚线", value: "dashed" },
          { label: "点线", value: "dotted" },
        ] },
      { key: "borderRadius", label: "圆角", type: "number", min: 0, max: 60, group: "边框" },
      // —— 交互 ——
      { key: "rowFilters", label: "行过滤规则", type: "row-filters", group: "交互",
        help: "按字段值筛选行，多条规则需同时满足。字段下拉来自列定义（接口模式先用「API 列识别」获取字段）；规则在编辑区与发布端行为一致" },
      { key: "showSearch", label: "显示搜索框", type: "toggle", group: "交互",
        help: "在表格顶部显示实时搜索输入框，按任意列内容过滤" },
      { key: "searchPlaceholder", label: "搜索占位文字", type: "text", group: "交互", hidden: (c) => c.showSearch !== true },
      { key: "rowHoverEnabled", label: "行悬浮高亮", type: "toggle", group: "交互" },
      { key: "rowHoverBg", label: "悬浮背景色", type: "color", group: "交互", hidden: (c) => c.rowHoverEnabled === false },
      { key: "stickyHeader", label: "固定表头", type: "toggle", group: "交互",
        help: "纵向滚动时表头保持在顶部" },
      { key: "showPagination", label: "显示分页", type: "toggle", group: "分页",
        help: "在表格底部显示分页控件（页码导航、每页条数、快速跳转）",
        // ⚠️ 开关不能吃掉自己：这里曾有 hidden: c.showPagination !== true || ...，
        // 而 defaultConfig.showPagination = false → 开关关闭时整组 19 个字段（含开关本身）
        // 全部不可见，用户永远打不开分页（实测报障「分页属性好像没有实现」）。
        // 虚拟滚动下分页不渲染是事实，用 diagnose 说出来，不用 hidden 藏起来。
        diagnose: (c) =>
          c.paginationMode === "external"
            ? {
                level: "warn" as const,
                text: "原配的外部分页器组件已从组件中心移除，表格已回退为内置分页",
                detail: "独立分页器不是一个能独立使用的组件，能力都在表格的这条分页开关上；如需换位置或改外观，请把表格整体放在目标区域。",
              }
            : c.virtualScroll === true
              ? {
                  level: "warn" as const,
                  text: "已开启虚拟滚动，分页栏不会渲染",
                  detail: "虚拟滚动与分页互斥（表格按视口高度整页渲染）；要看到分页栏请先关闭「交互」组里的虚拟滚动。",
                }
              : null },
      { key: "pageSize", label: "每页条数", type: "number", min: 1, max: 500, group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true },
      { key: "showPageSizeOptions", label: "显示每页条数选择", type: "toggle", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true },
      { key: "showQuickJumper", label: "快速跳转", type: "toggle", group: "分页",
        help: "分页栏显示「跳至 [页码] 页」；输入后回车或点到别处即跳转，超出范围的页码自动夹到有效范围",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true },
      // 级联下游：只在快速跳转开着时才有意义（下游引用上游，合法）
      { key: "pagerGoButton", label: "跳转按钮", type: "toggle", group: "分页",
        help: "快速跳转输入框旁显示「跳」按钮；不开也能回车或失焦跳转",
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
      { key: "paginationMode", label: "分页来源", type: "select", group: "分页",
        options: [
          { label: "表格内置分页", value: "builtin" },
          { label: "不分页", value: "off" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        help: "分页是表格的启动项（表格底部那条分页栏），不分页时整条隐藏" },
      // 翻页取数：默认「前端切页」= 老行为；选「接口分页」后翻页会把 page/pageSize 拼进请求参数重新取。
      { key: "pagingFetch", label: "翻页取数", type: "select", group: "分页",
        options: [
          { label: "前端切页（默认）", value: "client" },
          { label: "接口分页（带分页参数）", value: "server" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        help: `选「接口分页」：翻页时把分页参数拼进请求重新取数（参数名可在下面两栏改，总数从响应里的 total/totalCount 等字段取）`,
        diagnose: (c) => {
          if (c.pagingFetch !== "server") return null;
          const isApiMode = c.dataMode === "api" || String(c.apiUrl ?? "") || String(c.apiPath ?? "");
          if (!isApiMode) return { level: "warn" as const, text: "当前不是接口模式，翻页取数不会生效" };
          // 输出最终请求形态（调试提示：参数名与接口不一致是最常见的接入错误）
          const pk = String(c.pagerPageParam || PAGE_QUERY_KEY);
          const sk = String(c.pagerPageSizeParam || PAGE_SIZE_QUERY_KEY);
          return {
            level: "info" as const,
            text: `翻页时请求将带上 ?${pk}=页码&${sk}=每页条数`,
            detail: "参数名与接口不一致时，用下面两栏「页码参数名/条数参数名」改成接口要求的写法。",
          };
        },
      },
      // 级联下游：只有「接口分页」才需要改参数名
      { key: "pagerPageParam", label: "页码参数名", type: "text", group: "分页",
        help: "翻页时拼进请求的页码参数名，如 pageNum / current；留空用 page",
        hidden: (c) => c.pagingFetch !== "server" || c.showPagination !== true || c.virtualScroll === true,
        placeholder: "page" },
      { key: "pagerPageSizeParam", label: "条数参数名", type: "text", group: "分页",
        help: "翻页时拼进请求的每页条数参数名，如 size / pageSize；留空用 pageSize",
        hidden: (c) => c.pagingFetch !== "server" || c.showPagination !== true || c.virtualScroll === true,
        placeholder: "pageSize" },
      { key: "pagerTotalField", label: "总条数取值路径", type: "text", group: "分页",
        help: "响应里总条数的取值路径（支持点路径，如 result.total）；留空按顶层 total/totalCount/totalElements/count 兜底。取不到时表格只能翻一页 —— 接口分页翻不动多半是这里",
        hidden: (c) => c.pagingFetch !== "server" || c.showPagination !== true || c.virtualScroll === true,
        placeholder: "total" },
      // —— 分页栏外观 ——
      // 分页是表格的启动项：开关/条数/取数在上面那几条；这里的字段只管分页栏长什么样。
      // 解析口径唯一在 `editor/data/tableStyle.ts` 的 resolveTablePagerStyle，发布端与编辑区共用同一份。
      // ⚠️ 每项默认值 = 改造前 buildPagerHtml 里的硬编码值（26px/12px、#2196F3、0.75 按钮文字、
      // 0.4 次级文字、透明底、0.12 边框、4px 间距、居右）——老页面一个字段都不设产出不变（零回归）。
      { key: "pagerSize", label: "按钮尺寸", type: "select", group: "分页",
        options: [
          { label: "默认（26px）", value: "table" },
          { label: "紧凑（24px）", value: "small" },
          { label: "中等（32px）", value: "medium" },
          { label: "宽松（40px）", value: "large" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        help: "分页栏按钮边长与字号；默认档 26px/12px，与本次改造前观感一致" },
      { key: "pagerShape", label: "按钮形状", type: "select", group: "分页",
        options: [
          { label: "直角", value: "square" },
          { label: "圆形", value: "round" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerBorderRadius", label: "按钮圆角", type: "number", min: 0, max: 40, group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true || c.pagerShape === "round",
        help: "按钮圆角（px）；形状选「圆形」时强制为边长的一半，此项自动隐藏" },
      { key: "pagerGap", label: "按钮间距", type: "number", min: 0, max: 32, group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerAlign", label: "分页栏对齐", type: "select", group: "分页",
        options: [
          { label: "居左", value: "left" },
          { label: "居中", value: "center" },
          { label: "居右（默认）", value: "right" },
        ],
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerMaxButtons", label: "最多页码数", type: "number", min: 3, max: 9, group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        help: "页码区最多显示几项（含首尾页与省略号）；默认 5" },
      { key: "pagerColor", label: "主色（选中页底色）", type: "color", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerActiveTextColor", label: "选中页文字色", type: "color", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerTextColor", label: "按钮文字色", type: "color", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerTotalColor", label: "「共 N 条」与省略号色", type: "color", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerTotalText", label: "总条数文案", type: "text", group: "分页",
        help: "{n} 会替换成实际条数，如「共 {n} 条」「第 {n} 条数据」",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true },
      { key: "pagerBgColor", label: "分页栏背景色", type: "color", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerBorderColor", label: "边框色", type: "color", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      { key: "pagerBorderEnabled", label: "显示按钮边框", type: "toggle", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true, },
      // 悬浮底色：发布端 buildPagerHtml 走 inline style，`:hover` 写不进 inline，
// 目前**只有编辑画布会真的变**（老发布端也没有 hover 态，保持不动）。
// 与其让这条字段静默半生效，不如把话说清楚 —— 否则用户改完发布页发现没反应。
{ key: "pagerHoverBg", label: "悬浮底色", type: "color", group: "分页",
        hidden: (c) => c.showPagination !== true || c.virtualScroll === true,
        diagnose: () => ({
          level: "info" as const,
          text: "悬浮底色只在编辑画布实时预览生效",
          detail: "发布端分页按钮仍是 inline style（:hover 写不进 inline），过渡期不输出悬停态；先按画布所见配置，后续补 hover 时会同步。",
        }),
      },
      { key: "showRowSelection", label: "行选择（复选框）", type: "toggle", group: "交互",
        help: "首列显示复选框，支持全选/单选/反选，选中变化时通过 row-selection-change 事件暴露选中行数据" },
      { key: "showRowExpand", label: "行展开详情", type: "toggle", group: "交互",
        help: "行首显示展开箭头，展开后显示详情行；与虚拟滚动互斥（开启虚拟滚动时忽略）" },
      { key: "detailField", label: "详情字段名", type: "text", group: "交互",
        hidden: (c) => c.showRowExpand !== true,
        help: '行对象中承载详情的字段：对象→键值对列表，字符串→文本；该字段为空的行不显示箭头，如 [{"name":"苹果","detail":{"产地":"山东"}}]' },
      // —— 单元格编辑（多维第一档）——
      { key: "editEnabled", label: "单元格编辑", type: "toggle", group: "编辑",
        help: "开启后双击可编辑类型（文本/数字/日期/布尔/下拉）的单元格进入编辑态；编辑区仅本地预览，发布端按下方配置写回" },
      { key: "editApiUrl", label: "写回接口地址", type: "text", group: "编辑",
        hidden: (c) => c.editEnabled !== true,
        help: "留空 = 仅本地修改不写回服务器；请求体为 { 行主键: 值, 字段: 新值 }，认证注入与数据接口同口径" },
      { key: "editApiMethod", label: "写回方法", type: "select", group: "编辑",
        hidden: (c) => c.editEnabled !== true,
        options: [
          { label: "PUT", value: "PUT" },
          { label: "POST", value: "POST" },
          { label: "PATCH", value: "PATCH" },
        ] },
      { key: "editIdField", label: "行主键字段", type: "text", group: "编辑",
        hidden: (c) => c.editEnabled !== true,
        help: "写回请求体中标识行的字段名（行数据里应存在该字段），如 id" },
      { key: "resizableColumns", label: "列宽拖拽", type: "toggle", group: "交互",
        help: "表头右侧出现拖拽手柄，拖动调整列宽（运行时交互，不写入列定义）" },
      { key: "frozenColumns", label: "冻结列数", type: "number", min: 0, max: 10, group: "交互",
        help: "冻结前 N 列：横向滚动时这些列常驻左侧。被冻结列建议设置显式宽度以保证对齐" },
      { key: "virtualScroll", label: "虚拟滚动", type: "toggle", group: "交互",
        help: "大数据量（万行级）下仅渲染可视区行，大幅降低 DOM 与重绘成本；开启后忽略分页" },
      { key: "virtualScrollHeight", label: "滚动区高度", type: "number", min: 120, max: 2000, group: "交互",
        hidden: (c) => c.virtualScroll !== true,
        help: "虚拟滚动模式下表格滚动区的高度（px），行超出时出现纵向滚动条" },
      { key: "exportCsv", label: "允许导出 CSV", type: "toggle", group: "交互",
        help: "在表格顶部显示「导出 CSV」按钮，访客可将当前加载的数据下载为 CSV（带 BOM，Excel 中文不乱码）" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
      { key: "emptyColor", label: "空态文字颜色", type: "color", group: "空态" },
      { key: "emptyBg", label: "空态背景色", type: "color", group: "空态" },
      // —— 布局 ——
      { key: "align", label: "文字对齐", type: "select", group: "布局",
        options: [
          { label: "左对齐", value: "left" },
          { label: "居中", value: "center" },
          { label: "右对齐", value: "right" },
        ] },
      { key: "overflow", label: "内容溢出", type: "select", group: "布局",
        options: [
          { label: "横向滚动", value: "scroll" },
          { label: "隐藏", value: "hidden" },
        ] },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // ─────────────────────────────────────────────────────────────
  // 日历
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "calendar",
    name: "日历",
    icon: "calendar_month",
    description: "月视图日历：日期选择、今日高亮、周末区分、接口驱动的日期标记，单元格自适应填满",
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
      { key: "calendarBasic", label: "外观预设 / 日历外观 / 顶部", type: "calendar-basic-editor", group: "内容",
        help: "先选一套预设，再按需单独微调每一项" },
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
      { key: "focusedDay", label: "单日设置", type: "calendar-day-editor", group: "单元格",
        help: "在画布上点日历里的任意一天，这里就会只显示那天的设置" },
      // 逐条可视化添加（不是 JSON 文本框）：目标客户是普通用户，手写数组填不出来
      { key: "marks", label: "日期标记", type: "list-editor", group: "单元格",
        itemLabelKey: "date", itemSummaryKeys: ["label"], addItemLabel: "添加标记",
        help: "逐条添加：选日期 → 填文字 → 选颜色。同一天可以加多条（每格最多显示 3 条）",
        itemNormalize: (raw) => normalizeCalendarMarks(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          // ⚠️ 这里刻意**不设** readOnly：批量加新的一天必须能填日期。
          // 只把「更快的方式」写在 label/help 里指向上面的单日设置（画布点一下就能配）。
          { key: "date", label: "日期（点画布上那一天更快）", type: "date", defaultValue: "" },
          { key: "label", label: "标记文字", type: "text", placeholder: "如 Product Launch" },
          { key: "color", label: "标记颜色", type: "color", defaultValue: "" },
        ],
        diagnose: (c) => {
          // 老配置可能存过 staticData，而它的优先级高于本列表 —— 不报出来就是「配了没反应」
          const legacy = normalizeCalendarMarks(c.staticData);
          if (legacy.length > 0 && String(c.dataMode ?? "static") !== "api") {
            return {
              level: "warn" as const,
              text: `这份日历还有 ${legacy.length} 条旧版「静态数据」在生效`,
              detail: "旧数据的优先级高于下面这份标记列表，你在下面加的条目不会显示。旧数据需要从场景数据里清空（面板已不再提供该入口）",
            };
          }
          const marks = normalizeCalendarMarks(c.marks);
          if (marks.length === 0) return null;
          const max = maxMarksPerDate(marks);
          if (max > 3) {
            return { level: "warn" as const, text: `单日最多 ${max} 个标记`, detail: "每格最多显示 3 个标记，多余的会被截断，请拆分日期或减少同日条目" };
          }
          return null;
        },
      },
      // 三档已完整覆盖「要不要圆点」：dot=只圆点 / label=只文字 / both=两者都要。
      // 2026-10-06 删掉了独立的 showMarkDot 开关 —— 渲染端是
      // `showDots = SHOW_MARK && LABEL_MODE !== 'label'`，所以「标记样式=文字 + 关闭圆点」
      // 与「标记样式=文字」是同一个画面，两处能配同一件事 = 冗余控件。
      // 解析器仍认老配置里的 showMarkDot（`markLabelMode=label` 时照旧不出圆点，零回归）。
      { key: "markLabelMode", label: "标记样式", type: "select", group: "单元格",
        options: [
          { label: "只显示圆点", value: "dot" },
          { label: "只显示文字", value: "label" },
          { label: "圆点 + 文字", value: "both" },
        ],
        help: "文字档显示每天第一个标记的 label；无 label 的标记仍画圆点" },
      { key: "markColor", label: "标记颜色", type: "color", group: "单元格",
        help: "没配色的标记用这个颜色；单条标记自己配了颜色则以它为准",
        // 全局色与「每条标记自带颜色」优先级相反，且过去完全静默 ——
        // 用户改了全局色却看到部分标记没变，属于「面板骗人」，必须报出来
        diagnose: (c) => {
          const marks = normalizeCalendarMarks(c.marks);
          const colored = marks.filter((m) => m.color).length;
          if (colored === 0) return null;
          if (colored === marks.length) {
            return { level: "info" as const, text: "所有标记都配了自己的颜色", detail: "这个「标记颜色」对它们全部不生效，可以忽略" };
          }
          return {
            level: "warn" as const,
            text: `${colored} / ${marks.length} 条标记配了自己的颜色`,
            detail: "这些标记用各自的颜色，其余用上面这个「标记颜色」",
          };
        } },
      // —— 每格自定义 ——
      { key: "cellOverrides", label: "每格自定义", type: "list-editor", group: "单元格",
        itemLabelKey: "date", itemSummaryKeys: ["label", "subLabel"], addItemLabel: "自定义一格",
        help: `按日期单独设定某一格：提示文字、副提示、图标、背景、文字色、边框、字号。图标走选择器（只列发布端真收录的：${CALENDAR_ICON_SAMPLE.join(" / ")}…）`,
        itemNormalize: (raw) => normalizeCalendarOverrides(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          { key: "date", label: "日期（点画布上那一天更快）", type: "date", defaultValue: "" },
          { key: "label", label: "提示文字", type: "text", placeholder: "如 Christmas" },
          { key: "subLabel", label: "副提示（可空）", type: "text", placeholder: "小字，显示在提示文字下方" },
          { key: "icon", label: "图标", type: "icon-picker", defaultValue: "", options: CALENDAR_ICON_OPTIONS,
            help: "留空 = 不显示图标；只列发布端真收录的图标" },
          { key: "bgColor", label: "格子背景", type: "color", defaultValue: "", group: "配色与字号" },
          { key: "textColor", label: "文字颜色", type: "color", defaultValue: "" },
          { key: "borderColor", label: "边框颜色", type: "color", defaultValue: "", help: "留空 = 不画边框" },
          { key: "fontSize", label: "日号字号", type: "number", min: 8, max: 48, defaultValue: undefined },
          { key: "labelFontSize", label: "提示文字字号", type: "number", min: 8, max: 32, defaultValue: undefined },
          { key: "iconSize", label: "图标尺寸", type: "number", min: 8, max: 64, defaultValue: undefined },
        ],
        diagnose: (c) => {
          const warns = calendarOverrideDiagnose(c.cellOverrides);
          if (warns.length === 0) return null;
          return { level: "warn" as const, text: warns[0], detail: warns.join("；") };
        },
      },
      // —— 无空白格 / 国际重点日 ——
      { key: "showWeekNumber", label: "显示 ISO 周数", type: "toggle", group: "单元格",
        help: "左侧加一列周数（1~53）。周一为一周之首，含 1 月 4 日的那周是第 1 周，所以有些年份有 53 周" },
      { key: "showAdjacentDays", label: "首尾补相邻月日期（无空白格）", type: "toggle", group: "单元格",
        help: "开: 首尾格显示上/下月日期（淡化显示），网格永远不留空白格; 关: 回到空白补齐的老行为" },
      { key: "adjacentOpacity", label: "相邻月日期淡化", type: "number", min: 0.1, max: 1, step: 0.05, group: "单元格",
        hidden: (c) => c.showAdjacentDays === false,
        help: "上下月补位格的数字透明度（0.1~1，默认 0.45；=1 则和不补位的格子一样清楚）" },
      { key: "showIntlDays", label: "标注国际重点日", type: "toggle", group: "单元格",
        help: "元旦/情人节/愚人节/劳动节/母亲节/父亲节/万圣夜/平安夜/圣诞节/感恩节/复活节等国际通行节日；同一格出现自定义文字或标记文字时以它们优先。地区性节日不在这张表里（需要请走上面的每格自定义）" },
      { key: "intlDayColor", label: "重点日提示文字色", type: "color", group: "单元格",
        hidden: (c) => c.showIntlDays !== true,
        help: "国际重点日那行小字的颜色" },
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
      { key: "calendarGrid", label: "行高 / 线条 / 文字", type: "calendar-grid-editor", group: "网格",
        help: "每行高度、边框与网格线、日期与星期字号、星期栏配色" },
      // —— 日期配色 ——
      // 原 8 个平铺字段（dayColor + 周末 2 + 选中 2 + 今天 3）收成一个复合控件：
      // 用户脑子里的概念是「周末 / 今天 / 选中长什么样」三组，面板上却是 8 行开关+颜色框，
      // 配完一个日历要翻两屏。复合控件里每组自带「要不要」的开关（选中除外：它是核心反馈）。
      // ⚠️ 写回仍是下面这 8 个 key（解析器 / codegen / 编辑区渲染器一个字没改），
      // 面板控件只是把它们按概念分组显示。
      { key: "dayColor", label: "日期颜色", type: "color", group: "日期配色" },
      { key: "calendarColors", label: "周末 / 今天 / 选中", type: "calendar-color-editor", group: "日期配色",
        help: "按「组」配色：关掉某组开关，该组的效果就不画了" },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 描述列表
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "descriptions",
    name: "描述列表",
    icon: "list_alt",
    description: "键值对详情展示：多列布局、水平/垂直排列、标签宽度与对齐、斑马纹、边框、接口动态数据",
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
      { key: "title", label: "标题", type: "text", group: "内容" },
      { key: "items", label: "数据项", type: "list-editor", group: "内容",
        itemLabelKey: "label", itemSummaryKeys: ["value"], addItemLabel: "添加数据项",
        help: "逐条添加「标签 + 值」",
        itemNormalize: (raw) => parseDescriptionItems(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          { key: "label", label: "标签", type: "text", placeholder: "如 产品名称" },
          { key: "value", label: "值", type: "text", placeholder: "如 你的产品名" },
          { key: "color", label: "这条值的文字色", type: "color", help: "留空 = 跟随上方「值文字颜色」" },
          { key: "labelColor", label: "这条标签的文字色", type: "color", help: "留空 = 跟随上方「标签文字颜色」" },
          { key: "bg", label: "这条的背景色", type: "color", help: "留空 = 跟随全局（标签底色 / 斑马纹）" },
        ],
        diagnose: (c) => {
          const list = parseDescriptionItems(c.items);
          if (list.length === 0) return null;
          const noValue = list.filter((i) => !i.value).length;
          if (noValue > 0) {
            return { level: "warn" as const, text: `${noValue} 条数据项没有填「值」`, detail: "没有值的条目在组件上只显示标签、不显示内容" };
          }
          return null;
        } },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // —— 布局 ——
      { key: "layout", label: "排列方向", type: "select", group: "布局",
        options: [
          { label: "水平（标签在左）", value: "horizontal" },
          { label: "垂直（标签在上）", value: "vertical" },
        ],
      },
      { key: "columns", label: "列数", type: "number", min: 1, max: 6, group: "布局" },
      { key: "gap", label: "间距", type: "number", min: 0, max: 32, group: "布局" },
      { key: "border", label: "显示边框", type: "toggle", group: "布局" },
      { key: "borderColor", label: "边框颜色", type: "color", group: "布局", hidden: (c) => c.border === false },
      { key: "borderRadius", label: "圆角", type: "number", min: 0, max: 40, group: "布局" },
      { key: "labelWidth", label: "标签列宽度", type: "number", min: 0, max: 400, group: "布局",
        help: "0 = 自适应；仅水平布局生效", hidden: (c) => c.layout === "vertical" },
      { key: "labelAlign", label: "标签对齐", type: "select", group: "布局",
        options: [
          { label: "左", value: "left" },
          { label: "居中", value: "center" },
          { label: "右", value: "right" },
        ] },
      { key: "valueAlign", label: "值对齐", type: "select", group: "布局",
        options: [
          { label: "左", value: "left" },
          { label: "居中", value: "center" },
          { label: "右", value: "right" },
        ] },
      { key: "vAlign", label: "垂直对齐", type: "select", group: "布局",
        help: "内容块在组件框内的上下分布：顶（默认，贴顶，修 #32 拉伸副作用）/ 居中 / 底",
        options: [
          { label: "顶", value: "top" },
          { label: "居中", value: "center" },
          { label: "底", value: "bottom" },
        ] },
      // —— 样式 ——
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "样式" },
      { key: "labelBgColor", label: "标签背景色", type: "color", group: "样式" },
      { key: "labelColor", label: "标签文字颜色", type: "color", group: "样式" },
      { key: "labelFontWeight", label: "标签字重", type: "number", min: 100, max: 900, step: 100, group: "样式" },
      { key: "valueColor", label: "值文字颜色", type: "color", group: "样式" },
      { key: "striped", label: "隔行变色", type: "toggle", group: "样式", hidden: (c) => c.layout === "vertical" },
      { key: "valueWrap", label: "值允许换行", type: "toggle", group: "样式",
        help: "关 = 过长时省略号截断（一行）；开 = 自动换行，行高变高" },
      { key: "labelSuffix", label: "标签后缀", type: "text", group: "样式",
        placeholder: "如 ：（留空 = 不加）", help: "每个标签后面追加的固定字符，如冒号" },
      { key: "show", label: "显示内容", type: "select", group: "样式",
        options: [
          { label: "标签 + 值", value: "both" },
          { label: "只显示标签", value: "label" },
          { label: "只显示值", value: "value" },
        ] },
      { key: "titleColor", label: "标题颜色", type: "color", group: "样式" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 8, max: 40, group: "样式" },
      { key: "titleGap", label: "标题与内容间距", type: "number", min: 0, max: 40, group: "样式" },
      // —— 间距 ——
      { key: "padX", label: "单元格左右内边距", type: "number", min: 0, max: 24, group: "间距" },
      { key: "padY", label: "单元格上下内边距", type: "number", min: 0, max: 24, group: "间距" },
      // —— 空态（口径对齐 table 等组件：emptyText 留空 = 不显示）——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态",
        placeholder: "留空 = 不显示空态", help: "没有任何数据项时显示的提示文案（留空则保持空白）" },
      { key: "emptyColor", label: "空态文字颜色", type: "color", group: "空态",
        hidden: (c) => !c.emptyText },
      { key: "emptyBg", label: "空态背景色", type: "color", group: "空态",
        hidden: (c) => !c.emptyText },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree",
    name: "树形控件",
    icon: "account_tree",
    description: "树形数据展示：展开/折叠、默认展开层级、选中高亮、连线与缩进、接口动态数据、空态",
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
      emptyText: "暂无数据",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeRenderer").then(m => ({ default: m.TreeRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: "树数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          nodeLink: true,
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
            { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容",
        help: "0 = 全部折叠；99 = 全部展开" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      { key: "openNewTab", label: "新窗口打开链接", type: "toggle", group: "内容",
        help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },

      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（渲染层能力；开启后复用 tree-virtual 内核，行高固定、连接线不可用）——
      ...treeVirtualFields(),
      // —— 节点样式 ——
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },

      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点", hidden: (c) => c.virtual === true },
      { key: "lineColor", label: "连接线颜色", type: "color", group: "节点", hidden: (c) => !c.showLine || c.virtual === true },
      { key: "indent", label: "缩进", type: "number", min: 8, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px）" },
      { key: "gap", label: "节点间距", type: "number", min: 0, max: 24, group: "节点" },
      { key: "rowHeight", label: "行高", type: "number", min: 0, max: 80, group: "节点", help: "0 = 随内容自适应", hidden: (c) => c.virtual === true },
      { key: "borderRadius", label: "节点圆角", type: "number", min: 0, max: 24, group: "节点" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中文字色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "展开箭头颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·复选框树（tree-checkbox）
  // 与基础树 tree 同构（共享数据层 tableData/tree + 样式层 resolveTreeStyle），
  // 差异在勾选模型：父子级联 + 半选态。独立类型独立注册，挂 ccat_tree 组。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-checkbox",
    name: "复选框树",
    icon: "checklist",
    description: "树形多选：复选框勾选、父子级联、半选态、默认勾选、展开层级、接口动态数据",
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
      emptyText: "暂无数据",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeCheckboxRenderer").then(m => ({ default: m.TreeCheckboxRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: "树数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          nodeLink: true,
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
            { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key:"defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容",
        help: "0 = 全部折叠；99 = 全部展开" },
      { key: "defaultCheckedKeys", label: "默认勾选（键路径）", type: "text", group: "内容",
        // 口径已由 placeholder 说清（根为 0，子为 0-1），help ⓘ 压在浮动标签上观感突兀 —— 不渲染
        placeholder: "如 0,0-1（根为 0，子为 0-1），留空 = 不预勾" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      { key: "openNewTab", label: "新窗口打开链接", type: "toggle", group: "内容",
        help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },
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
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点", hidden: (c) => c.virtual === true },
      { key: "lineColor", label: "连接线颜色", type: "color", group: "节点", hidden: (c) => !c.showLine || c.virtual === true },
      { key: "indent", label: "缩进", type: "number", min: 8, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px）" },
      { key: "gap", label: "节点间距", type: "number", min: 0, max: 24, group: "节点" },
      { key: "rowHeight", label: "行高", type: "number", min: 0, max: 80, group: "节点", help: "0 = 随内容自适应", hidden: (c) => c.virtual === true },
      { key: "borderRadius", label: "节点圆角", type: "number", min: 0, max: 24, group: "节点" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中/勾选色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "展开箭头颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      // —— 复选框 ——
      { key: "checkSize", label: "复选框尺寸", type: "number", min: 10, max: 24, group: "复选框" },
      { key: "checkBorder", label: "复选框边框色", type: "color", group: "复选框" },
      // 半选专用色（2026-10-13 暴露）：checkActive 与 activeColor 重复故不暴露；
      // defaultValue = 样式层回落，老实例缺键时面板显示值与实际生效一致
      { key: "checkIndeterminate", label: "半选对勾色", type: "color", group: "复选框", defaultValue: "#2196F3" },
      { key: "halfBg", label: "半选行底色", type: "color", group: "复选框", defaultValue: "rgba(33,150,243,0.09)" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·多选树（tree-multiple）
  // 与基础树 tree 同构，差异在选中模型：selected 是集合、可同时选中多个节点，
  // **不做父子级联**（级联语义属 tree-checkbox，两种勾选语义刻意分开）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-multiple",
    name: "多选树",
    icon: "checklist",
    description: "树形多选：点选切换、可同时选中多个节点、已选计数、默认选中、展开层级、接口动态数据；可选开启虚拟滚动（万级节点不卡）",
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
      emptyText: "暂无数据",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeMultipleRenderer").then(m => ({ default: m.TreeMultipleRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: "树数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          nodeLink: true,
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
            { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容",
        help: "0 = 全部折叠；99 = 全部展开" },
      { key: "defaultSelectedKeys", label: "默认选中（键路径）", type: "text", group: "内容",
        placeholder: "如 0,0-1（根为 0，子为 0-1）",
        help: "逗号分隔的节点键路径；留空 = 不预选" },
      { key: "showSelectedCount", label: "显示已选计数", type: "toggle", group: "内容",
        help: "底部显示「已选 N 项」，随点选实时更新" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      { key: "openNewTab", label: "新窗口打开链接", type: "toggle", group: "内容",
        help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },

      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（渲染层能力；开启后复用共享虚拟内核多选模式，行高固定、连接线不可用）——
      ...treeVirtualFields(),

      // —— 节点样式 ——
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点", hidden: (c) => c.virtual === true },
      { key: "lineColor", label: "连接线颜色", type: "color", group: "节点", hidden: (c) => !c.showLine || c.virtual === true },
      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "gap", label: "节点间距", type: "number", min: 0, max: 24, group: "节点" },
      { key: "rowHeight", label: "行高", type: "number", min: 0, max: 80, group: "节点", help: "0 = 随内容自适应", hidden: (c) => c.virtual === true },
      { key: "borderRadius", label: "节点圆角", type: "number", min: 0, max: 24, group: "节点" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中文字色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "展开箭头颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·搜索过滤树（tree-search）
  // 与基础树同构，差异在搜索层：内置搜索框 + 命中高亮 + 自动展开到命中项。
  // 过滤规则走数据层 filterTreeNodes / collectMatchedKeys（两端同口径）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-search",
    name: "搜索树",
    icon: "search",
    description: "可搜索的树：内置搜索框、实时过滤、命中高亮、自动展开到命中、无匹配提示",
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
      searchPlaceholder: "搜索节点",
      noMatchText: "无匹配结果",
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
      emptyText: "暂无数据",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeSearchRenderer").then(m => ({ default: m.TreeSearchRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: "树数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          nodeLink: true,
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
            { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容",
        help: "0 = 全部折叠；99 = 全部展开；搜索时自动展开到命中项" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      { key: "openNewTab", label: "新窗口打开链接", type: "toggle", group: "内容",
        help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },

      // —— 搜索 ——
      { key: "searchPlaceholder", label: "搜索框占位文案", type: "text", group: "搜索" },
      { key: "noMatchText", label: "无匹配提示", type: "text", group: "搜索",
        placeholder: "如 无匹配结果", help: "搜索无结果时显示的文案" },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,

      // —— 节点样式 ——
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点" },
      { key: "lineColor", label: "连接线颜色", type: "color", group: "节点", hidden: (c) => !c.showLine },
      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "gap", label: "节点间距", type: "number", min: 0, max: 24, group: "节点" },
      { key: "rowHeight", label: "行高", type: "number", min: 0, max: 80, group: "节点", help: "0 = 随内容自适应" },
      { key: "borderRadius", label: "节点圆角", type: "number", min: 0, max: 24, group: "节点" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中文字色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "展开箭头颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      { key: "hitColor", label: "命中高亮色", type: "color", group: "配色" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·行内编辑树（tree-editable）
  // 与基础树同构，差异在可维护性：双击改名 / 行尾加子节点 / 删节点。
  // 编辑只改**浏览器内内存树**，不回写数据源（预览态，不污染已配内容）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-editable",
    name: "可编辑树",
    icon: "edit_note",
    description: "可编辑的树：双击改名、行尾加/删节点、增删开关、编辑框样式、接口动态数据",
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
      newNodeLabel: "新节点",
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
      emptyText: "暂无数据",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeEditableRenderer").then(m => ({ default: m.TreeEditableRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: "树数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
          ],
        },
      },
      { key:"defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容",
        help: "0 = 全部折叠；99 = 全部展开" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      { key: "newNodeLabel", label: "新增节点默认名", type: "text", group: "内容", placeholder: "如 新节点" },
      // —— 编辑能力 ——
      { key: "editable", label: "启用编辑", type: "toggle", group: "编辑",
        help: "关 = 退化为只读展示树" },
      { key: "allowRename", label: "允许改名", type: "toggle", group: "编辑",
        help: "双击节点进入编辑", hidden: (c) => c.editable === false },
      { key: "allowAdd", label: "允许新增", type: "toggle", group: "编辑",
        help: "行尾「+」加子节点，底部可加顶层节点", hidden: (c) => c.editable === false },
      { key: "allowDelete", label: "允许删除", type: "toggle", group: "编辑",
        help: "行尾「−」删除该节点及其子树", hidden: (c) => c.editable === false },
      // —— 数据源（共享字段组）——
      // ⚠️ 刻意**不暴露** nodeAction：本组件的点击语义不是"选中高亮"
      //   （勾选树=切换勾选 / 选择器=开浮层 / 穿梭框=勾选搬运 / 可编辑树=双击改名），
      //   塞跳转/事件进去会与既有交互冲突 → 要节点可跳转请用 tree-menu。
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 节点样式 ——
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点" },
      { key: "lineColor", label: "连接线颜色", type: "color", group: "节点", hidden: (c) => !c.showLine },
      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "gap", label: "节点间距", type: "number", min: 0, max: 24, group: "节点" },
      { key: "rowHeight", label: "行高", type: "number", min: 0, max: 80, group: "节点", help: "0 = 随内容自适应" },
      { key: "borderRadius", label: "节点圆角", type: "number", min: 0, max: 24, group: "节点" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "展开箭头颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      // —— 编辑样式 ——
      { key: "editBg", label: "编辑框背景色", type: "color", group: "编辑样式", hidden: (c) => c.editable === false },
      { key: "dangerColor", label: "删除危险色", type: "color", group: "编辑样式", hidden: (c) => !(c.editable !== false && c.allowDelete !== false) },
      { key: "actionGap", label: "操作按钮间距", type: "number", min: 0, max: 16, group: "编辑样式", hidden: (c) => c.editable === false },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·异步懒加载树（tree-async）
  // 根层走数据源拿第一层；展开「无子节点的分支」时才按 lazyUrl 请求其子节点。
  // isLeaf=true（服务端声明叶子）→ 不显示箭头、永不请求；请求回空也标记为已加载。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-async",
    name: "异步懒加载树",
    icon: "cloud_download",
    description: "按需加载的树：展开时才请求子节点、加载中/失败重试、默认选中、键盘导航、节点跳转链接",
    category: "ccat_tree",
    version: "2.1.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 300 },
    minSize: { width: 160, height: 120 },
    defaultConfig: {
      // 根层数据（示例：3 层组织架构，含分支/叶子混合；算法组故意留空以演示展开懒加载）
      data: JSON.stringify([
        { label: "研发中心", value: "rd", children: [
          { label: "前端组", value: "fe", children: [
            { label: "Web 平台", value: "web", isLeaf: true },
            { label: "小程序", value: "mp", isLeaf: true },
          ]},
          { label: "后端组", value: "be", children: [
            { label: "订单服务", value: "order", isLeaf: true },
            { label: "用户服务", value: "user", isLeaf: true },
            { label: "支付服务", value: "pay", isLeaf: true },
          ]},
          { label: "算法组", value: "algo", isLeaf: false },
        ]},
        { label: "产品中心", value: "pd", children: [
          { label: "设计组", value: "design", isLeaf: true },
          { label: "策划组", value: "plan", isLeaf: true },
        ]},
        { label: "市场部", value: "mkt", children: [
          { label: "华东大区", value: "east", children: [
            { label: "上海", value: "sh", isLeaf: true },
            { label: "杭州", value: "hz", isLeaf: true },
          ]},
          { label: "华南大区", value: "south", children: [
            { label: "深圳", value: "sz", isLeaf: true },
            { label: "广州", value: "gz", isLeaf: true },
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
      loadingText: "加载中…",
      errorText: "加载失败，点击重试",
      // 空态
      emptyText: "暂无数据",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeAsyncRenderer").then(m => ({ default: m.TreeAsyncRenderer }))),
    configSchema: [
      // —— 根层数据 ——
      { key: "data", label: "根层数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          nodeLink: true,
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
            { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容",
        help: "懒加载树建议保持 0（全折叠），避免展开时批量触发请求" },
      { key: "defaultSelectedKeys", label: "默认选中（键路径）", type: "text", group: "内容",
        placeholder: "如 0,0-1（根为 0，子为 0-1）",
        help: "逗号分隔的节点键路径；留空 = 不预选" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      { key: "openNewTab", label: "新窗口打开链接", type: "toggle", group: "内容",
        help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },

      // —— 懒加载（共享字段组，与 14 个树变体同源）——
      // ⚠️ lazyUrl help 按 async 语义改写：共享文案「留空则整棵树一次性取完」对 async 不准——
      //    留空时：配了根层接口（apiUrl）则子层自动复用同一地址拉取；纯静态数据则展开为空（loadInto 短路）。
      //    用 map 覆盖而非改共享文案：其余 13 个变体「留空 = 不懒加载、整树一次性取完」的表述是准确的。
      ...treeLazyFields.map((f) =>
        f.key === "lazyUrl"
          ? {
              ...f,
              help: "展开节点时才按此地址拉它的子层；支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码。留空时：配了根层接口则自动复用同一地址拉子层；纯静态数据则展开为空",
            }
          : f,
      ),
      // —— 数据源（根层；共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,

      // —— 节点样式 ——
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点" },
      { key: "lineColor", label: "连接线颜色", type: "color", group: "节点", hidden: (c) => !c.showLine },
      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "gap", label: "节点间距", type: "number", min: 0, max: 24, group: "节点" },
      { key: "rowHeight", label: "行高", type: "number", min: 0, max: 80, group: "节点", help: "0 = 随内容自适应" },
      { key: "borderRadius", label: "节点圆角", type: "number", min: 0, max: 24, group: "节点" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中文字色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "展开箭头颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      // —— 加载态 ——
      { key: "loadingColor", label: "加载中文字色", type: "color", group: "加载态" },
      { key: "errorColor", label: "加载失败文字色", type: "color", group: "加载态" },
      { key: "loadingText", label: "加载中文案", type: "text", group: "加载态",
        defaultValue: "加载中…", help: "懒加载子节点请求期间的行内提示" },
      { key: "errorText", label: "加载失败文案", type: "text", group: "加载态",
        defaultValue: "加载失败，点击重试", help: "请求失败时的行内提示（点击该行可重试）" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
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
    name: "拖拽树",
    icon: "drag_indicator",
    description: "可拖拽调整结构的树：拖到节点上成为子节点、拖到间隙同层重排、防环、放置指示线",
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
      emptyText: "暂无数据",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeDraggableRenderer").then(m => ({ default: m.TreeDraggableRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: "树数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          nodeLink: true,
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
            { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容",
        help: "0 = 全部折叠；99 = 全部展开" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容", help: "只读 = 不可拖拽" },
      { key: "openNewTab", label: "新窗口打开链接", type: "toggle", group: "内容",
        help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },

      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      ...treeSaveFields,

      // —— 拖拽 ——
      { key: "dragOpacity", label: "拖起时透明度", type: "slider", min: 0.1, max: 1, step: 0.1, group: "拖拽",
        help: "拖起节点时的半透明程度（越小越淡）" },
      { key: "dropBefore", label: "允许同层重排", type: "toggle", group: "拖拽",
        help: "关 = 只能拖到节点内部（成为子节点），拖到间隙会当作放入" },
      // —— 节点样式 ——
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点" },
      { key: "lineColor", label: "连接线颜色", type: "color", group: "节点", hidden: (c) => !c.showLine },
      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "gap", label: "节点间距", type: "number", min: 0, max: 24, group: "节点" },
      { key: "rowHeight", label: "行高", type: "number", min: 0, max: 80, group: "节点", help: "0 = 随内容自适应" },
      { key: "borderRadius", label: "节点圆角", type: "number", min: 0, max: 24, group: "节点" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中文字色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "展开箭头颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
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
    name: "树形表格",
    icon: "table_rows",
    description: "树结构 + 多列数据：可展开的树列 + 任意业务字段列（大小/类型/时间等），列宽、对齐、排序可配，可开复选框级联多选；默认开启虚拟滚动，万级节点不卡",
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
        { label: "src", icon: "folder", type: "目录", size: 1280, children: [
          { label: "a.ts", icon: "description", type: "文件", size: 512 },
          { label: "b.ts", icon: "description", type: "文件", size: 256 },
        ] },
        { label: "docs", icon: "folder", type: "目录", size: 64, children: [
          { label: "guide.md", icon: "description", type: "文件", size: 32 },
        ] },
      ], null, 2),
      columns: [
        { field: "type", header: "类型", width: "100px", align: "left", visible: true, sortable: true },
        { field: "size", header: "大小", width: "90px", align: "right", visible: true, sortable: true },
      ],
      firstColumnHeader: "名称",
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
      loadingText: "加载中…",
      errorText: "加载失败，点击重试",
      // 内置搜索过滤（2026-10-20 P1-4，默认关闭：老实例无 searchable 键 → 产物与行为逐字节不变）
      searchable: false,
      searchPlaceholder: "搜索节点",
      noMatchText: "无匹配结果",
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
      emptyText: "暂无数据",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("./renderers/TreeTableRenderer").then(m => ({ default: m.TreeTableRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "data", label: "树数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          nodeLink: true,
          // 数据列派生节点字段（2026-10-20 P1-1）：按「数据列」组配置为每个可见列
          // 自动生成一个节点字段，业务值直接在树数据面板填（此前只能改 JSON）
          dataColumnsKey: "columns",
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          summaryKeys: ["href", "value"],
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
            { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
          ],
        },
      },
      { key: "firstColumnHeader", label: "树列标题", type: "text", group: "内容", placeholder: "如 名称" },
      // 表格形态（2026-10-20 P2-a）：显示表头（与表格家族同名同组；关闭后表头组整组隐藏）
      { key: "showHeader", label: "显示表头", type: "toggle", group: "内容" },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容",
        help: "0 = 全部折叠；99 = 全部展开" },
      // 复选框多选（2026-10-20 P1-3）：开启后每行行首带复选框，父子级联勾选 + 半选态
      { key: "showCheckbox", label: "显示复选框", type: "toggle", group: "内容",
        help: "开启后行首显示复选框：勾父铺满全部后代、取消清空全部后代，部分勾选父节点显示半选" },
      { key: "defaultCheckedKeys", label: "默认勾选（键路径）", type: "text", group: "内容",
        hidden: (c) => c.showCheckbox !== true,
        // 口径已由 placeholder 说清（根为 0，子为 0-1），help ⓘ 压在浮动标签上观感突兀 —— 不渲染
        placeholder: "如 0,0-1（根为 0，子为 0-1），留空 = 不预勾" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      { key: "openNewTab", label: "新窗口打开链接", type: "toggle", group: "内容",
        help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },
      // 内置搜索过滤（2026-10-20 P1-4）：开启后表格顶部出现搜索框，输入即过滤节点
      // （命中项保留整棵子树 + 父链保留 + 无关剪枝），自动展开到命中项并高亮命中文字。
      // ⚠️ 组名/label 与 tree-search 家族逐字对齐（家族属性栏一致性契约锁）
      { key: "searchable", label: "内置搜索", type: "toggle", group: "搜索",
        help: "开启后表格顶部显示搜索框：输入关键字实时过滤节点，命中项自动展开并高亮" },
      { key: "searchPlaceholder", label: "搜索框占位文案", type: "text", group: "搜索",
        hidden: (c) => c.searchable !== true, placeholder: "如 搜索节点" },
      { key: "noMatchText", label: "无匹配提示", type: "text", group: "搜索",
        hidden: (c) => c.searchable !== true, placeholder: "如 无匹配结果" },

      // —— 列 ——
      // API 列识别（接口/绑定源模式专用，2026-10-21 方案 A 收编进「列」组）：
      // 列和树节点本是一体 —— 识别按钮与列编辑放同一组，用户不用跨组找。
      { key: "apiColumns", label: "从接口识别列", type: "tree-api-columns-picker", group: "列",
        help: "获取接口返回数据自动识别树业务字段列：勾选 = 显示该列；下拉 = 单元格渲染形态（链接/图片/状态）。结果写入下方「数据列」（可在其中继续微调列标题/宽度/对齐）",
        hidden: (c) => c.dataMode !== "api" && !c.dataSourceId },
      // 列口径与表格组件同一套（parseColumnDefs）：老配置存的是 JSON 串，
      // itemNormalize 复用真源归一函数读出（数组 / JSON 串 / 逗号分隔三形态通吃），
      // 用户可视化逐条增删，不再手写 JSON。
      { key: "columns", label: "数据列", type: "list-editor", group: "列",
        help: "树列右侧的业务字段列：字段名对应节点数据里的键，列标题可另起名；树结构字段（label/children）不作为数据列",
        addItemLabel: "添加数据列", itemLabelKey: "header", itemSummaryKeys: ["field"],
        itemNormalize: (raw) => parseColumnDefs(raw) as unknown as Record<string, unknown>[],
        itemFields: [
          // 字段名数据感知（2026-10-21 方案 A）：freeSolo 下拉，候选来自当前树数据的业务字段
          // ∪ 已配列字段。手打 = 原文本编辑（不受限）；点选候选自动带出推断的数据类型/对齐/格式
          // （仅当条目未配类型或与推断一致时覆盖，手动选过的不踩）。
          { key: "field", label: "字段名", type: "text", placeholder: "如 size",
            suggestionsOf: treeFieldSuggestions, onPickSuggestion: suggestFieldMeta,
            help: "对应节点数据里的键名：可手打，也可从下拉选（候选=树数据里的字段；点选自动带出类型）" },
          { key: "header", label: "列标题", type: "text", placeholder: "如 大小" },
          { key: "width", label: "列宽", type: "text", placeholder: "如 90px" },
          // 列值格式化（P0-格式，2026-10-21）：与表格家族同口径——ColumnDef.type/format
          // 已由 parseColumnDefs 解析，此前树表格渲染只走 treeCellText（纯 String）丢弃了它。
          // 这里把两个字段暴露给列编辑器；老配置无这两个键 → 渲染回落 String，逐字节不变。
          { key: "type", label: "数据类型", type: "select", options: [
            { label: "文本", value: "text" },
            { label: "数字", value: "number" },
            { label: "日期", value: "date" },
            { label: "布尔", value: "boolean" },
            { label: "状态", value: "status" },
            { label: "链接", value: "link" },
            { label: "图片", value: "image" },
            { label: "下拉", value: "select" },
          ], defaultValue: "text",
            help: "决定排序比较口径与格式化/富渲染方式（链接/图片/状态将于后续版本渲染为链接/缩略图/徽标）" },
          { key: "format", label: "格式化", type: "text", placeholder: "如 YYYY-MM-DD / 2 / percent",
            help: "仅对「数字 / 日期」生效：日期按 YYYY-MM-DD HH:mm:ss 重排；数字填整数 N=保留 N 位小数，percent=乘100加%" },
          { key: "align", label: "对齐", type: "select", options: [
            { label: "左对齐", value: "left" },
            { label: "居中", value: "center" },
            { label: "右对齐", value: "right" },
          ], defaultValue: "left" },
          // 列排序（2026-10-20 P1-2）：开启后表头可点击排序（升序 → 降序 → 取消）；
          // 排序只重排同级行视图、不改节点键路径 → 展开/选中状态不漂移
          { key: "sortable", label: "可排序", type: "toggle", defaultValue: true,
            help: "开启后点击表头排序：升序 → 降序 → 取消；只重排同级行，不影响展开/选中状态" },
          { key: "visible", label: "显示", type: "toggle", defaultValue: true },
        ] },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟化（共享字段组；rowHeightAlways：树表格行高是常驻配置，不随虚拟化开关隐显）——
      ...treeVirtualFields({ rowHeightAlways: true }),

      // —— 节点 ——
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      // 树连接线（2026-10-20 补齐 tree 家族能力）：父子层级间的竖线 + 横拐角
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点" },
      // 连接线颜色独立于行分隔线颜色（树表里 lineColor 是「行分隔线颜色」，一色一义）
      { key: "treeLineColor", label: "连接线颜色", type: "color", group: "节点",
        hidden: (c) => c.showLine !== true },      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "lineColor", label: "行分隔线颜色", type: "color", group: "节点" },
      // —— 加载态（懒加载行内提示；与 tree-async 同名同义，两端口径一致）——
      // ⚠️ 这四项此前只在 codegen 里消费（s.loadingColor/s.errorColor/s.loadingText/s.errorText），
      //   面板一个都没暴露 → 用户改不了（且编辑端硬编码「加载失败」与发布端漂移）。
      // 显隐：没开懒加载就没有这行提示 → 不出现在面板（渐进显隐，避免假控件）。
      { key: "loadingColor", label: "加载中文字色", type: "color", group: "加载态", hidden: ttNoLazy },
      { key: "errorColor", label: "加载失败文字色", type: "color", group: "加载态", hidden: ttNoLazy },
      { key: "loadingText", label: "加载中文案", type: "text", group: "加载态", hidden: ttNoLazy,
        defaultValue: "加载中…", help: "懒加载子节点请求期间的行内提示" },
      { key: "errorText", label: "加载失败文案", type: "text", group: "加载态", hidden: ttNoLazy,
        defaultValue: "加载失败，点击重试", help: "请求失败时的行内提示（点击该行可重试）" },
      //⚠️ 刻意**不暴露** borderRadius：表格行是整行铺满的方块，选中态走整行底色，
      //   行圆角会在行间形成缺口（视觉破损），故不提供该开关。
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 复选框（仅 showCheckbox 开启时可见；口径对齐 tree-checkbox）——
      { key: "checkSize", label: "复选框尺寸", type: "number", min: 10, max: 24, group: "复选框",
        hidden: (c) => c.showCheckbox !== true },
      { key: "checkBorder", label: "复选框边框色", type: "color", group: "复选框",
        hidden: (c) => c.showCheckbox !== true },
      // 半选专用色（对齐 tree-checkbox：checkActive 与 activeColor 重复故不暴露；
      // defaultValue = 样式层回落，老实例缺键时面板显示值与实际生效一致）
      { key: "checkIndeterminate", label: "半选对勾色", type: "color", group: "复选框", defaultValue: "#2196F3",
        hidden: (c) => c.showCheckbox !== true },
      { key: "halfBg", label: "半选行底色", type: "color", group: "复选框", defaultValue: "rgba(33,150,243,0.09)",
        hidden: (c) => c.showCheckbox !== true },
      // —— 表头（2026-10-20 P2-a）：showHeader 关 → 整组隐藏。
      //    表头文字色不单独暴露：iconColor 的 label「表头/箭头颜色」已覆盖（一色一义），
      //    样式层 headerColor 回落跟随 iconColor 供 codegen 消费。 ——
      { key: "headerBgColor", label: "表头背景色", type: "color", group: "表头", hidden: (c) => c.showHeader === false,
        help: "表头常驻顶部，横向滚动时行内容从表头底下过，需不透明底色" },
      { key: "headerHeight", label: "表头高度", type: "number", min: 0, max: 200, group: "表头",
        help: "0 = 随内容自适应", hidden: (c) => c.showHeader === false },
      // —— 斑马纹（2026-10-20 P2-a）：奇数行铺底色（全局行索引，滚动/过滤不跳变）——
      { key: "stripeEnabled", label: "斑马纹", type: "toggle", group: "斑马纹",
        help: "奇数行铺底色，行多时更易逐行读数" },
      { key: "stripeColor", label: "斑马纹颜色", type: "color", group: "斑马纹", hidden: (c) => !c.stripeEnabled },
      // —— 交互（2026-10-20 P2-a）——
      { key: "rowHoverEnabled", label: "行悬浮高亮", type: "toggle", group: "交互" },
      // 冻结树列（P1-冻结，2026-10-21）：横向滚动多列时第一列 sticky 冻结，保留层级上下文
      { key: "freezeTreeColumn", label: "冻结树列", type: "toggle", group: "交互",
        help: "横向滚动多列时，第一列（树/层级）固定在左侧不随滚动消失；需配下方底色才能不透明（高亮行自动跟随选中/斑马色）" },
      { key: "bodyBgColor", label: "列底色", type: "color", group: "交互",
        hidden: (c) => c.freezeTreeColumn !== true,
        help: "冻结列的基础底色：不透明时横向滚动的内容不会从树列底下透出，建议与页面背景一致；选中/半选/斑马行自动用各自底色" },
      // 展开/折叠全部工具条（P2-a）
      { key: "showToolbar", label: "展开/折叠工具条", type: "toggle", group: "交互",
        help: "开启后表格顶部显示「展开全部 / 折叠全部」两个按钮" },
      // —— 边框（2026-10-20 P2-a：容器外框；keys 带 wrapBorder 前缀 ——
      //    lineColor 在树表已占「行分隔线颜色」语义，一色一义不复用）——
      { key: "wrapBorderEnabled", label: "显示外框", type: "toggle", group: "边框" },
      { key: "wrapBorderColor", label: "外框颜色", type: "color", group: "边框", hidden: (c) => !c.wrapBorderEnabled },
      { key: "wrapBorderWidth", label: "外框宽度", type: "number", min: 1, max: 8, group: "边框", hidden: (c) => !c.wrapBorderEnabled },
      { key: "wrapBorderStyle", label: "外框线型", type: "select", group: "边框", hidden: (c) => !c.wrapBorderEnabled,
        options: [
          { label: "实线", value: "solid" },
          { label: "虚线", value: "dashed" },
          { label: "点线", value: "dotted" },
        ] },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中文字色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "表头/箭头颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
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
    name: "树形选择器",
    icon: "arrow_drop_down_circle",
    description: "树形选择：单选/多选、路径回溯显示层级、内置搜索、可清空、失效键自动过滤",
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 40 },
    minSize: { width: 160, height: 32 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultValue: "",
      placeholder: "请选择",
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
      selectSearchPlaceholder: "搜索",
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
      emptyText: "暂无数据",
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
      { key: "data", label: "树数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
          ],
        },
      },
      { key:"defaultValue", label: "默认选中（键路径）", type: "text", group: "内容",
        placeholder: "如 0,0-1（根为 0，子为 0-1）",
        help: "逗号分隔；数据里已不存在的键会自动过滤" },
      { key: "placeholder", label: "占位文案", type: "text", group: "内容", placeholder: "如 请选择" },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },

      // —— 选择行为 ——
      { key: "multiple", label: "多选", type: "toggle", group: "选择",
        help: "开 = 可选多个，浮层底部带「确定（已选 N 项）」" },
      // 复选框模式（2026-10-21 P1-1）：多选行首勾框 + 父子级联 + 半选派生（与 tree-checkbox 家族同口径）
      { key: "checkboxMode", label: "复选框选择", type: "toggle", group: "选择",
        hidden: (c) => c.multiple !== true,
        help: "多选时行首显示复选框：勾父铺满全部后代、取消清空全部后代，父节点部分勾选显示半选；选中值只取叶子节点" },
      { key: "showPath", label: "显示层级路径", type: "toggle", group: "选择",
        help: "开 = 触发器显示「根 / 子 / 孙」，便于确认选中的深层节点" },
      { key: "searchable", label: "内置搜索", type: "toggle", group: "选择" },
      { key: "clearable", label: "可清空", type: "toggle", group: "选择", help: "有值时显示 ✕ 清空按钮" },
      // —— 表单回写（P2，2026-10-22）：隐藏 input[name] 承载选中值，供表单容器收集 + 变更事件 ——
      { key: "fieldName", label: "字段名", type: "text", group: "表单",
        help: "提交到表单容器的字段名；留空则回落组件标签或“tree-select”" },
      { key: "separator", label: "多选连接符", type: "text", group: "表单",
        help: "多个选中值的拼接字符（默认英文逗号），单选取单个值不受影响" },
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
      { key: "triggerHeight", label: "触发器高度", type: "number", min: 24, max: 64, group: "触发器" },
      { key: "panelBg", label: "浮层背景色", type: "color", group: "触发器" },
      { key: "panelBorder", label: "浮层边框色", type: "color", group: "触发器" },
      { key: "panelMaxH", label: "浮层最大高度", type: "number", min: 120, max: 720, group: "触发器" },
      { key: "selectSearchPlaceholder", label: "搜索框占位", type: "text", group: "触发器",
        hidden: (cfg) => cfg.searchable === false },
      // —— 节点 ——
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      // 树连接线（2026-10-22 P1-2，与 tree 家族同口径）：父子层级间的竖线 + 横拐角
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点" },
      { key: "treeLineColor", label: "连接线颜色", type: "color", group: "节点",
        hidden: (c) => c.showLine !== true },
      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中文字色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "箭头/图标颜色", type: "color", group: "配色" },
      { key: "leafIconColor", label: "叶子节点颜色", type: "color", group: "配色" },
      { key: "hitBg", label: "搜索命中底色", type: "color", group: "配色" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
    ],
  });

  // ─────────────────────────────────────────────────────────────
  // 树形控件·导航菜单（tree-menu）
  // 后台侧边栏形态：可折叠项 + 图标 + 链接跳转 + **选中路径高亮**（祖先链一起亮）。
  // 菜单项专用字段：href（跳转）、icon/menuIcon（图标）。
  // ─────────────────────────────────────────────────────────────
  componentRegistry.register({
    type: "tree-menu",
    name: "导航菜单树",
    icon: "menu",
    description: "侧边栏导航菜单：可折叠分组、菜单图标、链接跳转、选中路径高亮、顶级分组样式",
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 400 },
    minSize: { width: 120, height: 120 },
    defaultConfig: {
      data: JSON.stringify([
        { label: "仪表盘", icon: "dashboard", href: "/dashboard" },
        {
          label: "系统管理",
          icon: "settings",
          children: [
            {
              label: "用户管理",
              icon: "person",
              children: [
                { label: "角色权限", icon: "security", href: "/roles" },
              ],
            },
            { label: "菜单维护", icon: "menu", href: "/menus" },
          ],
        },
        {
          label: "数据统计",
          icon: "bar_chart",
          children: [
            { label: "实时看板", icon: "stacked_bar_chart" },
            { label: "历史报表", icon: "trending_flat" },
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
      emptyText: "暂无菜单",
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
      { key: "data", label: "菜单数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          nodeLink: true,
        addRootLabel: "添加菜单项", addChildLabel: "添加子菜单", summaryKeys: ["href"],
        nodeFields: [
          { key: "icon", label: "图标", type: "icon-picker", defaultValue: "" },
          { key: "badge", label: "徽标数（留空不显示）", type: "number", defaultValue: 0 },
        ],
      },
      },
      { key: "defaultSelected", label: "默认选中（键路径）", type: "text", group: "内容",
        placeholder: "如 1-0（根为 0，子为 0-1）",
        help: "选中的项及其**全部祖先**都会高亮（侧边栏通行观感）" },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      { key: "openNewTab", label: "新窗口打开链接", type: "toggle", group: "内容",
        help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },
      // —— 行为 ——
      { key: "showGroups", label: "顶级项作分组标题", type: "toggle", group: "行为",
        help: "开 = 顶级项用分组色+加粗（适合做二级导航的分组标签）" },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（树家族通用属性）——
      // ⚠️ 不挂 virtualRowHeight：菜单行高 = 既有 itemHeight（菜单项高度），
      //    两个行高字段同屏即假控件；虚拟态把 itemHeight 的 min-height 升格为固定 height。
      ...treeVirtualFields().filter((f) => f.key !== "virtualRowHeight"),
      // —— 节点 ——
      { key: "itemHeight", label: "菜单项高度", type: "number", min: 24, max: 72, group: "节点" },
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "菜单项数据里配了图标时生效（px）" },
      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "选中文字色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "groupColor", label: "分组标题色", type: "color", group: "配色",
        hidden: (cfg) => cfg.showGroups !== true },
      { key: "iconColor", label: "图标颜色", type: "color", group: "配色" },
      // —— 徽标（侧边栏菜单项右侧计数：badge 字段，超上限 99+、可设告警阈值分档）——
      { key: "badgeBg", label: "徽标底色", type: "color", group: "徽标" },
      { key: "badgeColor", label: "徽标文字色", type: "color", group: "徽标" },
      { key: "badgeMax", label: "徽标上限", type: "number", min: 1, max: 9999, group: "徽标",
        help: "超过则显示 99+ 形式" },
      { key: "badgeWarnAt", label: "告警阈值", type: "number", min: 0, max: 9999, group: "徽标",
        help: "徽标数达到该值用告警色；0 = 不分档" },
      { key: "badgeWarnColor", label: "告警色", type: "color", group: "徽标",
        hidden: (cfg: Record<string, unknown>) => !(Number(cfg.badgeWarnAt) > 0) },
      // —— 连接线（缩进引导线：竖线 + 横拐角，对齐 tree-table 同款几何）——
      { key: "showLine", label: "显示连接线", type: "toggle", group: "节点",
        help: "显示层级缩进引导线（竖向 + 横向拐角），树形层级一目了然" },
      { key: "treeLineColor", label: "连接线颜色", type: "color", group: "节点",
        hidden: (cfg: Record<string, unknown>) => cfg.showLine !== true },
      // ⚠️ 刻意**不暴露** leafIconColor：菜单没有"叶子圆点"概念
      //   （箭头位用固定宽度占位保持对齐），暴露了就是假控件。
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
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
    name: "树形穿梭框",
    icon: "swap_horiz",
    description: "树形穿梭框：左右两栏分配、复选框勾选、按子树整体搬运、去重、全部移动",
    category: "ccat_tree",
    version: "2.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 460, height: 300 },
    minSize: { width: 320, height: 180 },
    defaultConfig: {
      data: JSON.stringify(DEFAULT_TREE_DATA, null, 2),
      defaultRight: "",
      titleLeft: "可选",
      titleRight: "已选",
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
      emptyText: "无可选项",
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
      { key: "data", label: "可选数据", type: "tree-editor", group: "内容",
        help: "逐个添加节点：填名称 → 添加子节点 → 继续往下加",
        treeConfig: {
          addRootLabel: "添加根节点", addChildLabel: "添加子节点",
          nodeFields: [
            { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "",
              help: "留空 = 不显示图标；与水平/垂直导航栏的菜单项图标同一控件" },
          ],
        } },
      { key: "defaultRight", label: "默认在右栏的键", type: "text", group: "内容",
        placeholder: "如 0,1-2",
        help: "逗号分隔；这些键（及其子树）初始就在右栏" },
      { key: "titleLeft", label: "左栏标题", type: "text", group: "内容", placeholder: "可选" },
      { key: "titleRight", label: "右栏标题", type: "text", group: "内容", placeholder: "已选" },
      { key: "defaultExpandLevel", label: "默认展开层级", type: "number", min: 0, max: 99, group: "内容" },
      { key: "disabled", label: "只读", type: "toggle", group: "内容" },
      // —— 行为 ——
      // ⚠️ 键名沿用历史 showReverse（老配置不破坏）；语义已从「反选」改为「显示 »/« 全部移动按钮对」
      { key: "showReverse", label: "显示全部移动按钮", type: "toggle", group: "行为",
        help: "显示 »/« 一对按钮：把整栏节点一次性全部搬到另一侧" },
      { key: "dedupe", label: "目标栏同名去重", type: "toggle", group: "行为",
        help: "开 = 搬过去的项若目标栏已有同名节点则跳过（防重复）" },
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
      { key: "showIcon", label: "显示展开箭头", type: "toggle", group: "节点" },
      { key: "nodeIconSize", label: "图标尺寸", type: "number", min: 10, max: 48, group: "节点",
        help: "节点数据里配了图标时生效（px）" },
      { key: "indent", label: "缩进", type: "number", min: 0, max: 60, group: "节点", help: "每一级相对父级的水平缩进（px），可设到 2px 等极紧值" },
      { key: "lineColor", label: "边框/分隔线颜色", type: "color", group: "节点" },
      { key: "fontSize", label: "字号", type: "number", min: 8, max: 28, group: "节点" },
      // —— 配色 ——
      { key: "textColor", label: "文字颜色", type: "color", group: "配色" },
      { key: "activeColor", label: "勾选色", type: "color", group: "配色" },
      { key: "activeBgColor", label: "选中背景色", type: "color", group: "配色", help: "留空则按选中文字色自动生成" },
      { key: "hoverBgColor", label: "悬停背景色", type: "color", group: "配色" },
      { key: "iconColor", label: "箭头/边框弱色", type: "color", group: "配色" },
      // —— 空态 ——
      { key: "emptyText", label: "空数据提示", type: "text", group: "空态" },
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
        label: "工作区", icon: "folder", badge: 8, descs: [{ label: "项目", value: "12" }],
        children: [
          {
            label: "文档", icon: "description", descs: [{ label: "大小", value: "1.2MB" }], badge: 3,
            children: [
              { label: "需求文档", icon: "description", descs: [{ label: "大小", value: "240KB" }] },
              { label: "设计稿", icon: "image", descs: [{ label: "大小", value: "3.4MB" }], badge: 5 },
            ],
          },
          {
            label: "图片", icon: "image", descs: [{ label: "大小", value: "340KB" }], badge: 12,
            children: [
              { label: "产品图", icon: "image", badge: 7 },
              { label: "截图", icon: "image" },
            ],
          },
          {
            label: "归档", icon: "folder", badge: 150,
            children: [
              { label: "2024", icon: "folder" },
              { label: "2025", icon: "folder", badge: 30 },
            ],
          },
        ],
      },
      { label: "回收站", icon: "delete", badge: 2, descs: [{ label: "项", value: "2" }] },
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
    emptyText: "暂无数据",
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
      key: "data", label: "树数据", type: "tree-editor" as const, group: "内容",
      help: "逐个添加节点：填名称 → 添加子节点；图标/徽标在展开后填",
      treeConfig: opts.nodeFields
        ? {
            addRootLabel: "添加节点", addChildLabel: "添加子节点",
            nodeLink: true,
            summaryKeys: opts.summaryKeys ?? [],
            nodeFields: opts.nodeFields,
          }
        : { addRootLabel: "添加节点", addChildLabel: "添加子节点" },
    },
    { key: "defaultExpandLevel", label: "默认展开层级", type: "number" as const, min: 0, max: 99, group: "内容" },
    { key: "disabled", label: "只读", type: "toggle" as const, group: "内容" },
    { key: "openNewTab", label: "新窗口打开链接", type: "toggle" as const, group: "内容",
      help: "节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效）" },

    ...dataSourceSchemaFields,
      ...treeApiFieldMapFields,
      ...treeLazyFields,
      // —— 虚拟滚动（树家族通用属性）——
      ...treeVirtualFields(),
    { key: "showIcon", label: "显示展开箭头", type: "toggle" as const, group: "节点" },
    { key: "nodeIconSize", label: "图标尺寸", type: "number" as const, min: 10, max: 48, group: "节点",
      help: "节点数据里配了图标时生效（px）" },
    /* ══ 图标树独占：图标芯片（让图标树一眼区别于导航菜单树的裸点缀） ══
     * iconBgColor 仅在 shape≠none 时可见（hidden 门控），否则诚实性扫描会误报假控件。 */
    ...(opts.icon
      ? [
        { key: "iconShape", label: "图标芯片形状", type: "select" as const, group: "图标芯片",
          defaultValue: "none",
          options: [
            { label: "无（裸图标）", value: "none" },
            { label: "圆形", value: "circle" },
            { label: "圆角", value: "rounded" },
            { label: "方形", value: "square" },
          ],
          help: "把节点图标渲染成带底色的「图标芯片」；选「无」回落原来的裸图标（与导航菜单树同观感）" },
        { key: "iconBgColor", label: "图标芯片底色", type: "color" as const, group: "图标芯片",
          hidden: (cfg: Record<string, unknown>) => !(cfg.iconShape && cfg.iconShape !== "none"),
          help: "仅当「图标芯片形状」不为「无」时生效" },
      ]
      : []),
    { key: "indent", label: "缩进", type: "number" as const, min: 8, max: 60, group: "节点" },
    { key: "borderRadius", label: "节点圆角", type: "number" as const, min: 0, max: 24, group: "节点" },
    { key: "fontSize", label: "字号", type: "number" as const, min: 8, max: 28, group: "节点" },
    { key: "textColor", label: "文字颜色", type: "color" as const, group: "配色" },
    { key: "activeColor", label: "选中文字色", type: "color" as const, group: "配色" },
    { key: "activeBgColor", label: "选中背景色", type: "color" as const, group: "配色", help: "留空则按选中文字色自动生成" },
    { key: "hoverBgColor", label: "悬停背景色", type: "color" as const, group: "配色" },
    { key: "iconColor", label: "箭头/图标颜色", type: "color" as const, group: "配色" },
    ...(opts.badge
      ? [
        { key: "badgeBg", label: "徽标底色", type: "color" as const, group: "徽标" },
        { key: "badgeColor", label: "徽标文字色", type: "color" as const, group: "徽标" },
        { key: "badgeMax", label: "徽标上限", type: "number" as const, min: 1, max: 9999, group: "徽标",
          help: "超过则显示 99+ 形式" },
        { key: "badgeWarnAt", label: "告警阈值", type: "number" as const, min: 0, max: 9999, group: "徽标",
          help: "徽标数达到该值用告警色；0 = 不分档" },
        { key: "badgeWarnColor", label: "告警色", type: "color" as const, group: "徽标",
          hidden: (cfg: Record<string, unknown>) => !(Number(cfg.badgeWarnAt) > 0) },
      ]
      : []),
    ...(opts.rich
      ? [
        { key: "descColumns", label: "描述项竖排", type: "toggle" as const, group: "描述项",
          help: "开 = 标签与值上下排列（窄栏更易读）" },
        { key: "descGap", label: "描述项间距", type: "number" as const, min: 0, max: 32, group: "描述项" },
        { key: "descLabelColor", label: "描述项标签色", type: "color" as const, group: "描述项" },
        { key: "descValueColor", label: "描述项值色", type: "color" as const, group: "描述项" },
      ]
      : []),
    { key: "emptyText", label: "空数据提示", type: "text" as const, group: "空态" },
  ];

  componentRegistry.register({
    type: "tree-icon",
    name: "图标树",
    icon: "account_tree",
    description: "带图标的树：节点配 icon 字段（内置 Material 图形集），未知图标自动兜底",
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
        { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "" },
        { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
      ],
    }),
  });

  componentRegistry.register({
    type: "tree-badge",
    name: "徽标树",
    icon: "notifications",
    description: "带计数徽标的树：节点配 badge/count，超上限显示 99+，可设告警阈值分档",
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
        { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "" },
        { key: "badge", label: "徽标数（留空不显示）", type: "number" as const, defaultValue: 0 },
        { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
      ],
    }),
  });

  componentRegistry.register({
    type: "tree-rich",
    name: "富文本树",
    icon: "subject",
    description: "节点 + 描述项的树：descs 配标签与值，可横排/竖排，值不出 [object Object]",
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
        { key: "icon", label: "图标", type: "icon-picker" as const, defaultValue: "" },
        { key: "value", label: "节点值", type: "text" as const, defaultValue: "" },
        // 描述项编辑入口（2026-10-26）：此前 descs 只能靠默认数据/接口，编辑区无 UI 可改
        { key: "descs", label: "描述项", type: "list-editor" as const, defaultValue: [],
          itemLabelKey: "label",
          addItemLabel: "添加描述项",
          itemFields: [
            { key: "label", label: "标签", type: "text" as const, defaultValue: "" },
            { key: "value", label: "内容", type: "text" as const, defaultValue: "" },
          ],
        },
      ],
    }),
  });
}
