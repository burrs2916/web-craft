# 图表组件组：datasetTransform 步骤表单化（数据区去 JSON 化的最后一箱）

> 日期：2026-10-30 ｜ 范围：仅「图表组件组」（`ccat_chart` / `echart-*` 27 个组件），其它组件组零触碰
> 三关验证：`tsc --noEmit` 干净 ｜ `vitest run` **237 文件 3330 用例全绿** ｜ `vite build` 成功

---

## 1. 本轮性质与起点

27 个图表组件在此前各轮（10-26 → 10-30）已全部满足柱状图定稿的六条规格（契约锁 A–F 全绿）。
本轮做两件收尾中唯一不需要产品拍板的纯工程项，起点来自上一批文档的挂账：

> 「datasetTransform 保留 JSON 逃生舱：各档 transform config 形态不同，表单化只能覆盖一档 =
> 半套假控件。真要化掉它，得把三档分别做成表单。」

实测 ECharts 6.1（`lib/component/transform/install.js`）：dataset transform 注册档**只有
filter / sort 两种**（挂账文案里的 snapshot 档并不存在）。两档全部可被表单完整表达 →
做成整套，不是半套。

顺带挖出并修掉一个**真实的两端异形存量缺陷**：`datasetTransform` 一旦配置——

- 编辑区：整包 transform 交给 ECharts（系列仍按**原始表头**推断，画布是多条线）；
- 发布端：只认 `tr[0]`，且系列退化成**一条匿名线**（`datasetIndex: 1`）。

同一份配置，画布多条线、发布站一条线。裸 JSON 框一直把这个分裂藏在「进阶写法」背后。

## 2. 方案（三处同步，柱状图规格同款）

**存储键与值形态零迁移**：面板写回仍是 ECharts 原生 `[{type:"filter"|"sort", config:{…}}]`
（「等于」用 `{dimension, value}`、「序比较」用 `{dimension, ">": …}`，与历史手写 JSON 互通）。

| 处 | 文件 | 内容 |
|---|---|---|
| 注册面板 | `editor/chart/basicCharts.ts` + `fields/DatasetTransformEditor.tsx` + `ConfigFieldRenderer` 新 type `dataset-transform` | 步骤卡片：过滤行（7 档条件：等于/不等于/大于/大于等于/小于/小于等于/正则）+ 排序行（升降序）+ 多步骤上下移；列名下拉直读同面板 `datasetSource` 表头；表达不了的历史条目亮「进阶写法 · 已原样透传」徽章并可删。字段从「高级」组挪回 **Dataset** 组（组名已锁白名单） |
| 编辑区 | `editor/renderers/echarts/chartDatasetTransform.ts`（新建本体）+ `LineChartConfigBuilder.ts` dataset 分支 | 表单可表达的步骤**预应用到二维表**，再走本来已同构的系列推断 → 异形随路径合一消失。比较语义逐条镜像 ECharts 6.1 `dataValueHelper` 的 [FILTER_COMPARISON_RULE]/[SORT_COMPARISON_RULE]（eq 跨型数值相等、序比较非数值右值零命中、incomparable 沉底、稳定排序、双非数值字符串按字符串序） |
| 发布端 | `codegen/components/echarts.ts` 运行时孪生 `classifyTransformsC/applyStepsC` + dataset 分支重接 | 与编辑区同一对判据（ES5，无箭头/模板串内联安全）；预应用后走既有无-transform 推断路径；含透传项 → 维持旧 `tr[0]` 路径**产物零变化** |

补的第三处异形：变换后一行不剩时，发布端一直有兜底系列（y=第1列 的线），编辑区给
`series: []` —— 新增 `datasetSeriesOrFallback` 同款兜底，「全滤光 / 空表」两端同形。

**三条硬约束的落点**：
1. **缺省 = 原行为**：无键/空数组 → 表原引用、transform 键不写；非数组单对象、坏 JSON 串、
   组合条件/parser/lookup 等全部维持各自旧路径（契约锁 E 组逐条回归）。
2. **两端同构**：同批 17 个 fixture 分别喂 TS 本体与「从发布端源码真取出来跑」的 ES5 孪生，
   classify/apply 逐字段比对 + 完整 runtime（vm+stub）与编辑区 builder 真管线比对。
3. **面板字段真实生效**：面板给的每一档都是消费端认识的操作符（A 组别名表镜像锁）。

## 3. 契约锁与变异验证

- 新增 `src/codegen/__test__/echart-dataset-transform.test.ts` 契约锁 **54 条**
  （A 面板诚实 / B 语义本体逐档 / C 两端真跑比对 / D 真管线同形 / E 缺省与透传回归门 /
  F 行模型↔原生形态往返无损 / G 接线防漂移）；
- `panel-field-render.test.ts` +3 条真实 DOM 断言（出厂态、步骤回显 `value="Milk Tea"`、
  透传徽章），并把「datasetTransform 属高级不在数据区判据内」的过时注释改为正式关箱记录；
- **变异验证四刀全被抓**（防假绿，备份-改-跑-恢复，未动 git）：
  删发布端 `applyStepsC` 调用 → 3 红 ｜ 编辑区恒透传 → 3 红 ｜ 面板字段退回 json → 5 红 ｜
  孪生别名表删 `<>` → 3 红 ｜ 恢复后 54 全绿。

## 4. 图表组件组收尾状态

至此 **27 个组件的数据区无任何裸 JSON 输入框**（自定义配置组的 `option` 是有意保留的全局
逃生舱，不属于数据区；`echart-custom` 的 option 是其本体形态）。仍挂账且**需要人/产品拍板**的：

1. treemap 面包屑根节点文案（改不改、叫什么）；
2. 矩阵编辑器窄面板手感（需真机试用反馈）；
3. Tauri WebView 像素级抽查（需真机环境）。

按红线 5：全部改动未 commit，待用户过目。
