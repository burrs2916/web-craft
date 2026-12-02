# 图表组件组：箱线图 / K线图「数值标注」（markPoint 体系）

> 日期：2026-10-30 ｜ 范围：仅 `echart-boxplot` / `echart-candlestick` 两张图，图表组件组内闭环，其它组件组零触碰
> 三关验证：`tsc --noEmit` 干净 ｜ `vitest run` 全量 **236 文件 3273 用例全绿**（含本轮新增 27 条）｜ `vite build` 成功
> 本轮性质：把上轮结案时**唯一挂账的能力欠账**（"想读出中位数 / 收盘价，唯一可行路径是 markPoint"）按柱状图六条规格做成真实能力

---

## 1. 为什么这两张图特殊

ECharts 6.1 的 boxplot / candlestick 系列**没有原生 label 通路**（`lib/chart/boxplot`、`lib/chart/candlestick` 全文零处 label；SSR 实测写死 formatter 也画不出一个字）。上一轮「数值标签全家族化」据此把它们排除在外，并用常驻锁（`echart-label-ssr.test.ts` C 条）**禁止**面板给它们 `showLabel/label*` 五键 —— 给了就是 100% 假控件。

同轮结案写明唯一可行路径：**markPoint 标注体系**。本轮就是那条路径的落地，且实测先行：

- `symbol: "none"` 会让整个 markPoint（含 label）**不渲染** —— 只能挂一个 **0.5px 全透明 rect 锚点**把字"钉"在数据位上；
- `top/bottom/left/right/inside` 五档位置 SSR 全部实测出字；
- 标注点 `silent: true`：不进 tooltip、不挡点击、不进图例（markPoint 不是系列）——不像"叠一个 scatter 系列"那种伪方案会污染图例与提示框。

## 2. 面板（五项，两图各一份）

`chartAnnotationFields()` 产出器（`chartCommonFields.ts`）：

| 键 | 控件 | 说明 |
|---|---|---|
| `showAnnotation` | 开关 | **缺省关 = 原行为**：画面与两端产物零变化 |
| `annotationDim` | select | 箱线：中位数/下四分位/上四分位/最小/最大；K 线：收盘价/开盘/最低/最高。**第一档 = 只开开关的画面**（与标签内容档同口径） |
| `annotationPosition` | select | 上/下/左/右/点内（SSR 实测五档） |
| `annotationColor` | color | 缺省按主题：暗 `rgba(255,255,255,0.85)` / 亮 `#333` |
| `annotationFontSize` | number 8..40 | 缺省 = 本图标签字号档（随容器缩放） |

子项在开关没打开时不占面板（`hidden: showAnnotation !== true`）。文案按图形特征分档："标注哪个数"（箱线）/ "标注哪一价"（K 线）。

## 3. 两端同构（三处同步，逐 key）

- **编辑区**：`chartAnnotationConfig.applySeriesAnnotation(cfg, series, opts)` —— 唯一本体；档位下标表 `ANNOTATION_DIM_INDEX`（箱线五数概括 `[min,q1,median,q3,max]`、K 线 `[open,close,low,high]`，顺序写反一根就涨跌颠倒）
- **发布端**：`applySeriesAnnotation(ser, dims, defaultDim, defColor, defSize)` 运行时孪生，闭包直读 `cfg.<键>`（源码锁可抓真消费）；箱线只钉主箱体系列 `seriesBx[0]`（异常值散点不标），K 线钉 `optK.series[0]`
- **注册面板**：`relationCharts.ts` 两图各挂 `...chartAnnotationFields({ dims: CHART_ANNOTATION_DIMS.box/candle })`
- 脏数据口径两端一致：档位外值回落第一档、位置外值回落 top、非数组数据项 / 非有限数值跳过、`"16px"` → 16（parseFloat 同 `labNumS`）

## 4. 契约锁（新增 27 条）

`src/codegen/__test__/echart-annotation.test.ts`（25 条）：

- **A 面板诚实性**：五项只在箱线 / K 线；`annotationDim` 选项 = `ANNOTATION_DIM_INDEX` 逐键、第一档 = defaultDim；子项 hidden 判据；标注五键与 label 五键互斥且两图依旧无 label 键
- **B 两端真接线**：渲染器引用档位表 + defaultDim 字面量；发布端分支 dims **字面量表与编辑区逐键相等**（三方对齐）；位置白名单五档源码锁
- **C 缺省 = 原行为**：没写 / false → 编辑区 series 逐字不变、发布端 series 无 markPoint
- **D 两端同构**：7 组 cfg（档位 / 回落 / 位置 / 脏值 / 脏数据项）喂编辑区函数与发布端真 runtime → markPoint 逐字段相等；明暗缺省色同值
- **E SSR 真渲染**：开标注文字多集差 = **真算出来的档位数值**（箱线中位数 940/845、最小值 655/760、K 线收盘 34/40、最高 38/42）；关标注零差

`panel-field-render.test.ts` +2 条：真实面板 DOM —— 默认只见开关、子项不占面板、无标签控件混入；开开关五项齐现、两图文案各说各话。

**变异验证**（三刀全被抓，恢复后 188/188 绿）：删发布端调用 → B+D 红 3；编辑区门控改松 → C+E 红 2；面板第一档漂移 → A 红 1。

## 5. 过程中的坑（记录在案）

- 一次 codegen 编辑把 `case "echart-candlestick"` 写坏成带反斜杠的转义序（工具对转义的处理差异），`tsc` 照样绿（模板字符串内容不校验）、`family-spec` A 条与本轮 B 条同时红 —— **这就是源码锁存在的意义**，当场按 repr 定位修复。改 `echarts.ts` 这种「源码即产物」的文件后必须跑锁，不能只信 tsc。

## 6. 图表组件组当前边界（本轮之后）

- 27 个组件全部满足柱状图六条规格；数据区无裸 JSON（`自定义配置` 逃生口与 `datasetTransform`「高级」透传为有意保留，`panel-no-json` 豁免在册）
- 仍挂账的都是**需产品/人工拍板**项：treemap 面包屑根节点文案、矩阵编辑器窄面板手感、Tauri WebView 像素抽查、datasetTransform 三档表单化
