# 组件接口与外部操控说明书

> spec 版本 **1.1.0** · 生成时间 2026-12-22T08:45:20.224Z · 契约指纹 **fnv1a-3a407075** · 生成器 src/editor/apiSpec.ts

> `contractDigest` 对契约语义内容（动作表 / 组件 schema / 字段类型 / 数据模型 / 断点）取稳定哈希，**不含生成时间**；Rust 编译期把同一值嵌进二进制，`contract_sync` 回包会带出来。外部 Agent 以此判断本地目录契约是否对应当前运行的编辑器。

本说明书描述网站编辑器（视图画布）的组件属性设计、视图画布属性，以及外部 AI 智能体如何经已闸门的 canvas_ops 动作面直接操控它们。机器可读（JSON）+ 人类可读（Markdown）同源生成。

**规模一览**：组件 169 个 · 分类 12 个 · 动作 100 个 · 字段类型 49 种 · 响应式断点 3 个。

## 一、调用约定（外部智能体必须遵守）

所有外部操控都通过已闸门的 `canvas_ops` 动作面进行。请求/回包形状：

```ts
// 请求
{
  "requestId": "string? — 调用方自生成的幂等/追踪 ID，原样回传",
  "action": "string — 动作名，必须 ∈ 下方动作词表",
  "args": "Record<string,unknown>? — 该动作的入参"
}
// 回包
{
  "requestId": "string? — 回传请求 ID",
  "ok": "boolean — 是否成功",
  "data": "unknown? — 成功时的返回体（读动作有内容，写动作多为确认）",
  "error": "string? — 失败时的错误码/描述"
}
```

- 外部智能体只能通过已闸门的 canvas_ops 动作面（CanvasOpsRequest{action,args}）操控组件与画布，绝不直接调用 Rust 命令或任意代码执行。
- 键闸门：config 只接受该组件 defaultConfig ∪ configSchema[].key 之内的键，越界键一律丢弃并在返回里如实上报（droppedKeys）。
- 值形状：transform 只认 x/y/width/height/rotation 且必须是有限数值；config 值必须是纯 JSON（深度 ≤ 12），函数/类实例/循环引用一律拒收。
- 锁定即拒写：locked=true 的组件，写与删均被拒绝（对应用户明确的「不要改动」指令）。
- 批处理：将多步装配经 plan_apply 的 ops[] 一次性原子提交（单批上限 500），便于回读画布复核；plan_apply 自身及 checkpoint_*/window_list/action_invoke/layer_remove 禁止进入批处理。
- 读动作（sideEffect=read，如 component_get / preview_snapshot / component_schema）无副作用，可自由探查；写动作会改变编辑器状态，请在调用前确认意图。
- 精确入参形状以运行期执行器闸门为准；调用前优先经 component_schema / field_types / component_catalog 获取最新口径，不得凭记忆填写。

### 组件编号速查（类型号 typeNo ↔ 实例号 code）

**类型号 typeNo**：每个组件类型终身固定的纯数字编号（01、02、03 …，锚点表分配、不随注册顺序漂移）。用户在面板/画布上看到「02 号组件」时，用下表把 typeNo 反查成 `type` 字符串再调用；机器可读位置：`component-brief.json` 的 `components[].typeNo`、运行期 `component_catalog` / `component_schema` 回包。

**实例号 code**：场景内每个组件实例的纯数字编号（1、2、3 …，只增不复用、全场景唯一），就是画布上显示的编号。`id` 类入参（component_get/update/remove/config_set、批量 ids、事件 sourceComponentId/targetComponentId、component_add 的 parentId）**既可传实例号也可传完整 id**，二者一一对应；经 `component_list` / `scene_read` 获取，不得编造。

| 类型号 typeNo | type | 名称 | 分类 |
| --- | --- | --- | --- |
| 01 | `text` | 文本 | 基础组件 |
| 02 | `image` | 图片 | 媒体组件 |
| 03 | `shape` | 形状 | 形状组件 |
| 04 | `metric` | 指标卡 | 基础组件 |
| 05 | `progress` | 进度条 | 基础组件 |
| 06 | `skeleton` | 骨架屏 | 基础组件 |
| 07 | `spin` | 加载动画 | 基础组件 |
| 08 | `empty-state` | 空态占位 | 基础组件 |
| 09 | `video` | 视频 | 媒体组件 |
| 10 | `audio` | 音频 | 媒体组件 |
| 11 | `avatar` | 头像 | 基础组件 |
| 12 | `backtop` | 返回顶部 | 基础组件 |
| 13 | `tag` | 标签 | 基础组件 |
| 14 | `switch` | 开关 | 基础组件 |
| 15 | `badge` | 徽标 | 基础组件 |
| 16 | `link-button` | 链接按钮 | 基础组件 |
| 17 | `hero-band` | 主视觉段 | 基础组件 |
| 18 | `section-band` | 通栏版式段 | 基础组件 |
| 19 | `feature-cards` | 内容卡网格 | 基础组件 |
| 20 | `site-footer` | 站点页脚 | 基础组件 |
| 21 | `stat-band` | 数据统计带 | 基础组件 |
| 22 | `logo-marquee` | 品牌跑马灯 | 基础组件 |
| 23 | `testimonial-wall` | 客户证言墙 | 基础组件 |
| 24 | `article-list-card` | 文章列表卡 | 基础组件 |
| 25 | `gallery-grid` | 图片画廊网格 | 基础组件 |
| 26 | `check-list` | 特性清单 | 基础组件 |
| 27 | `float-button` | 悬浮按钮 | 基础组件 |
| 28 | `container` | 容器 | 布局组件 |
| 29 | `grid` | 栅格 | 布局组件 |
| 30 | `columns` | 分栏 | 布局组件 |
| 31 | `navbar-horizontal` | 水平导航栏 | 布局组件 |
| 32 | `sidebar-menu` | 侧边栏菜单 | 布局组件 |
| 33 | `tabs` | 标签页 | 布局组件 |
| 34 | `space` | 间距 | 布局组件 |
| 35 | `card` | 卡片 | 布局组件 |
| 36 | `content-panel` | 内容面板 | 布局组件 |
| 37 | `content-modal` | 弹出框 | 布局组件 |
| 38 | `content-drawer` | 抽屉 | 布局组件 |
| 39 | `accordion` | 折叠面板 | 布局组件 |
| 40 | `carousel` | 轮播 | 布局组件 |
| 41 | `list` | 列表 | 布局组件 |
| 42 | `steps` | 水平步骤条 | 布局组件 |
| 43 | `steps-vertical` | 垂直步骤条 | 布局组件 |
| 44 | `timeline` | 时间线 | 布局组件 |
| 45 | `breadcrumb` | 面包屑 | 布局组件 |
| 46 | `page-header` | 页头 | 布局组件 |
| 47 | `divider` | 水平分割线 | 布局组件 |
| 48 | `divider-vertical` | 垂直分割线 | 布局组件 |
| 49 | `alert` | 警告提示 | 布局组件 |
| 50 | `tooltip` | 文字提示 | 布局组件 |
| 51 | `form-container` | 表单容器 | 表单组件 |
| 52 | `form-button` | 按钮 | 表单组件 |
| 53 | `form-input` | 输入框 | 表单组件 |
| 54 | `form-textarea` | 文本域 | 表单组件 |
| 55 | `form-select` | 下拉选择 | 表单组件 |
| 56 | `form-checkbox` | 复选框 | 表单组件 |
| 57 | `form-radio` | 单选组 | 表单组件 |
| 58 | `form-label` | 标签 | 表单组件 |
| 59 | `form-switch` | 开关 | 表单组件 |
| 60 | `form-slider` | 滑块 | 表单组件 |
| 61 | `form-date` | 日期 | 表单组件 |
| 62 | `form-time` | 时间 | 表单组件 |
| 63 | `form-file` | 文件上传 | 表单组件 |
| 64 | `form-number` | 数字步进 | 表单组件 |
| 65 | `form-segmented` | 分段控制器 | 表单组件 |
| 66 | `form-rate` | 评分 | 表单组件 |
| 67 | `form-cascader` | 级联选择 | 表单组件 |
| 68 | `decoration-rect` | 矩形 | 装饰组件 |
| 69 | `decoration-circle` | 圆形 | 装饰组件 |
| 70 | `decoration-line` | 线条 | 装饰组件 |
| 71 | `decoration-arrow` | 箭头 | 装饰组件 |
| 72 | `decoration-ellipse` | 椭圆 | 装饰组件 |
| 73 | `decoration-triangle` | 三角形 | 装饰组件 |
| 74 | `decoration-polygon` | 多边形 | 装饰组件 |
| 75 | `decoration-star` | 星形 | 装饰组件 |
| 76 | `decoration-ring` | 圆环 | 装饰组件 |
| 77 | `decoration-diamond` | 菱形 | 装饰组件 |
| 78 | `decoration-cross` | 十字 | 装饰组件 |
| 79 | `decoration-divider` | 分隔线 | 装饰组件 |
| 80 | `decoration-wave` | 波浪线 | 装饰组件 |
| 81 | `decoration-dashed-box` | 虚线框 | 装饰组件 |
| 82 | `decoration-gradient` | 渐变块 | 装饰组件 |
| 83 | `decoration-corner` | 角标 | 装饰组件 |
| 84 | `decoration-dot` | 标记点 | 装饰组件 |
| 85 | `decoration-grid` | 网格背景 | 装饰组件 |
| 86 | `decoration-diagonal` | 斜线背景 | 装饰组件 |
| 87 | `decoration-dots-pattern` | 点阵背景 | 装饰组件 |
| 88 | `datav-border-1` | 科技感角标边框 | 装饰组件 |
| 89 | `datav-border-2` | 线段角标边框 | 装饰组件 |
| 90 | `datav-border-3` | 渐变线段边框 | 装饰组件 |
| 91 | `datav-border-4` | 流星边框 | 装饰组件 |
| 92 | `datav-border-5` | 切角边框 | 装饰组件 |
| 93 | `datav-border-6` | 三角角标边框 | 装饰组件 |
| 94 | `datav-border-7` | 光晕边框 | 装饰组件 |
| 95 | `datav-border-8` | 流光边框 | 装饰组件 |
| 96 | `datav-border-9` | 微光边框 | 装饰组件 |
| 97 | `datav-border-10` | 钻石角标边框 | 装饰组件 |
| 98 | `datav-border-11` | 金箔雕花边框 | 装饰组件 |
| 99 | `datav-border-12` | 扫描边框 | 装饰组件 |
| 100 | `datav-border-13` | 折线角标边框 | 装饰组件 |
| 101 | `datav-decoration-1` | 点阵装饰 | 装饰组件 |
| 102 | `datav-decoration-2` | 扫描线装饰 | 装饰组件 |
| 103 | `datav-decoration-3` | 闪烁点阵装饰 | 装饰组件 |
| 104 | `datav-decoration-4` | 渐变边框装饰 | 装饰组件 |
| 105 | `datav-decoration-5` | 折线装饰 | 装饰组件 |
| 106 | `datav-decoration-6` | 柱状跳动装饰 | 装饰组件 |
| 107 | `datav-decoration-7` | 双翼装饰 | 装饰组件 |
| 108 | `datav-decoration-8` | 缠枝纹饰带 | 装饰组件 |
| 109 | `datav-decoration-9` | 流光飘带 | 装饰组件 |
| 110 | `datav-decoration-10` | 雕花边框 | 装饰组件 |
| 111 | `datav-decoration-11` | 金色卷草花纹边框 | 装饰组件 |
| 112 | `datav-decoration-12` | 雷达装饰 | 装饰组件 |
| 113 | `echart-bar` | 柱状图 | 图表组件 |
| 114 | `echart-line` | 基础折线图 | 图表组件 |
| 115 | `echart-line-stacked` | 堆叠折线图 | 图表组件 |
| 116 | `echart-line-polar` | 极坐标折线图 | 图表组件 |
| 117 | `echart-line-dataset` | 数据集折线图 | 图表组件 |
| 118 | `echart-line-sparkline` | 迷你图矩阵 | 图表组件 |
| 119 | `echart-pie` | 饼图 | 图表组件 |
| 120 | `echart-scatter` | 散点图 | 图表组件 |
| 121 | `echart-radar` | 雷达图 | 图表组件 |
| 122 | `echart-gauge-basic` | 基础仪表盘 | 图表组件 |
| 123 | `echart-gauge-progress` | 进度条仪表盘 | 图表组件 |
| 124 | `echart-gauge-percent` | 百分比仪表盘 | 图表组件 |
| 125 | `echart-heatmap` | 热力图 | 图表组件 |
| 126 | `echart-treemap` | 矩形树图 | 图表组件 |
| 127 | `echart-sunburst` | 旭日图 | 图表组件 |
| 128 | `echart-boxplot` | 箱线图 | 图表组件 |
| 129 | `echart-candlestick` | K线图 | 图表组件 |
| 130 | `echart-funnel` | 漏斗图 | 图表组件 |
| 131 | `echart-sankey` | 桑基图 | 图表组件 |
| 132 | `echart-graph` | 关系图 | 图表组件 |
| 133 | `echart-tree` | 树图 | 图表组件 |
| 134 | `echart-themeriver` | 主题河流图 | 图表组件 |
| 135 | `echart-parallel` | 平行坐标图 | 图表组件 |
| 136 | `echart-map` | 地图 | 图表组件 |
| 137 | `echart-lines` | 线图 | 图表组件 |
| 138 | `echart-effectscatter` | 涟漪散点图 | 图表组件 |
| 139 | `echart-pictorialbar` | 象形柱图 | 图表组件 |
| 140 | `echart-custom` | 自定义图表 | 图表组件 |
| 141 | `table` | 表格 | 表格组件 |
| 142 | `calendar` | 日历 | 表格组件 |
| 143 | `descriptions` | 描述列表 | 表格组件 |
| 144 | `tree` | 树形控件 | 树形组件 |
| 145 | `tree-checkbox` | 复选框树 | 树形组件 |
| 146 | `tree-multiple` | 多选树 | 树形组件 |
| 147 | `tree-search` | 搜索树 | 树形组件 |
| 148 | `tree-editable` | 可编辑树 | 树形组件 |
| 149 | `tree-async` | 异步懒加载树 | 树形组件 |
| 150 | `tree-draggable` | 拖拽树 | 树形组件 |
| 151 | `tree-table` | 树形表格 | 树形组件 |
| 152 | `tree-select` | 树形选择器 | 树形组件 |
| 153 | `tree-menu` | 导航菜单树 | 树形组件 |
| 154 | `tree-transfer` | 树形穿梭框 | 树形组件 |
| 155 | `tree-icon` | 图标树 | 树形组件 |
| 156 | `tree-badge` | 徽标树 | 树形组件 |
| 157 | `tree-rich` | 富文本树 | 树形组件 |
| 158 | `icon` | 图标 | 图标组件 |
| 159 | `icon-list` | 图标列表 | 图标组件 |
| 160 | `icon-button` | 图标按钮 | 图标组件 |
| 161 | `auth-login-form` | 登录表单 | 认证组件 |
| 162 | `auth-guard` | 路由守卫 | 认证组件 |
| 163 | `auth-user-profile` | 用户信息 | 认证组件 |
| 164 | `auth-logout-button` | 退出登录 | 认证组件 |
| 165 | `auth-oauth-button` | OAuth 登录 | 认证组件 |
| 166 | `auth-register-form` | 注册表单 | 认证组件 |
| 167 | `auth-sso-button` | SSO 登录 | 认证组件 |
| 168 | `auth-api-key-config` | API Key 配置 | 认证组件 |
| 169 | `iframe` | 网页嵌入 | 外部嵌入 |

## 二、动作词表（100 个）

| 动作 | 分组 | 应答方 | 副作用 | 计划内禁用 | 破坏性护栏 | 用途 |
| --- | --- | --- | --- | --- | --- | --- |
| `overview` | 会话/概览 | frontend | read | — | — | 返回当前编辑会话的概览（组件数、视图、主题、画布尺寸等），供智能体先掌握全局。 |
| `window_list` | 会话/概览 | rust | read | ✅ | — | 列出当前可操控的窗口（由 Rust 侧应答，前端不处理）。 |
| `component_schema` | 组件查询 | frontend | read | — | — | 读取某个组件类型的完整属性 schema（configSchema 全量），外部智能体据此确定该组件可配置的键集。 |
| `component_list` | 组件查询 | frontend | read | — | — | 列出组件（type / id / name / layerId / transform 摘要）。detail=true 附带 config、binding、responsiveOverrides 与当前断点 computedTransform；detail='breakpoints' 额外展开多断点 override 摘要与断点上下文。可选 viewId 指定目标视图（缺省为当前活动视图），回包 listedViewId / listedViewActive 回显实际所列视图。写动作始终作用于当前活动视图，不支持跨视图写入。 |
| `component_get` | 组件查询 | frontend | read | — | — | 读取某个组件的完整实例（config + transform + style + 绑定）。 |
| `layer_tree` | 视图结构 | frontend | read | — | — | 读取图层树（含分组、可见/锁定/不透明度/背景），外部智能体据此理解画布层次。 |
| `component_add` | 组件写 | frontend | write | — | — | 在画布上新增一个组件（按类型取 defaultConfig 初始化）。坐标为画布**绝对定位**（transform.x/y）；layerId 缺省落点=编辑器当前活动图层（回包 landedLayer 如实回报实际落层与是否默认层；未显式传 layerId/parentId 却落进默认图层且视图里还有其他图层时回 landed-in-default-layer 警告），传入不存在的图层 id 会被拒收，不会静默改派；建层后放组件推荐显式传 layerId（layer_add 建层即激活，不带 layerId 也会落进新层）；挂载至容器经 parentId（子件坐标换算为相对父件）。认证组件组（ccat_auth）整组声明了 backendRequirement，在 siteMode=static 站拒收（错误码 WC_SITE_MODE_COMPONENT_BLOCKED）：改判 dynamic（api_set 配 baseUrl）或换纯前端组件。form-container 不受限（收集/校验/GET 跳转纯前端），仅静态站的写提交在产物端降级为告警 |
| `component_update` | 组件写 | frontend | write | — | — | 修改组件：config（经键闸门过滤）、transform（含 scale）、responsiveOverrides（断点 transform 覆盖，tablet/mobile）、breakpoint（本次 transform 写入的基准断点 desktop\|tablet\|mobile；省略 = 跟随编辑器当前断点，与 responsiveOverrides 不能同时给）、name、visible、locked 等。组件自身或任一祖先（所属图层 / 父组件）被锁定即拒绝写。parentId 本动作不受理：传入会被记名拒绝，不会静默忽略；父子关系变更经 component_reparent {id, parentId}（自动坐标换算），图层归属调整经 component_move_to_layer。 |
| `component_remove` | 组件写 | frontend | write | — | ⚠️ 快照 + `confirm:true` + 审计 | 删除一个组件；锁定组件拒绝删除。 |
| `canvas_get` | 画布/主题 | frontend | read | — | — | 布局前第一动作。读取画布完整契约：当前 canvasConfig + 全部字段语义 + canvas_set 的 JSON Schema + 四类背景设置配方 + 编辑区/预览/发布的宽高口径与已知冲突。 |
| `canvas_set` | 画布/主题 | frontend | write | — | — | 增量设置当前视图的画布：width/height 设计稿尺寸、minHeight、background(solid/gradient/image/video，各类型配方见 canvas_get.backgroundGuide)、padding、fontFamily、maxWidth、metadata、fitMode(contain/width-fill)。画布属于视图、逐视图设置；width 是全站统一基准（主视口 1440，改宽 = 全站重排，**组件装配前定稿**），height 按内容自适应。只写要改的键；未知键与越界值逐名拒收在 droppedKeys，回包 canvasConfig 为落库真值。完整字段见 actions.json 的 argsSchema.properties.canvas。 |
| `theme_get` | 画布/主题 | frontend | read | — | — | 读取当前主题。 |
| `theme_set` | 画布/主题 | frontend | write | — | — | 切换主题（light / dark 等）。 |
| `checkpoint_save` | 检查点 | orchestrated | write | ✅ | — | 保存检查点（host 编排写库）。pin=true 创建锚点：进入 anchor 池（独立保留额度 30，不受其他池裁剪影响）；发布成功与用户显式保存时系统自动创建锚点。快照纪律：写前快照由系统强制创建，调用方不得跳过；评估后续操作风险较高时，应在操作前显式创建锚点。 |
| `checkpoint_list` | 检查点 | orchestrated | read | ✅ | — | 列出检查点元数据（不含 payload）。可选 source 过滤（agent / user / anchor）；回包 policy 描述分池保留额度（agent 50 / user 20 / anchor 30），场景绑定工作目录时附带 snapshotDir。恢复流程：撤销最近写动作用 scene_undo；恢复指定版本用 checkpoint_restore。 |
| `checkpoint_restore` | 检查点 | orchestrated | write | ✅ | ⚠️ 快照 + `confirm:true` + 审计 | 恢复某个检查点（写 DB）。 |
| `view_list` | 视图 | frontend | read | — | — | 列出站点下的所有视图（页面）。 |
| `view_add` | 视图 | frontend | write | — | — | 新增一个视图（页面），站点地图新增一页；创建会清空 undo 栈，变更前建议先 checkpoint_save。创建后先 view_switch 切至该视图，再 canvas_set 设定画布，随后装配组件 |
| `view_remove` | 视图 | frontend | write | — | ⚠️ 快照 + `confirm:true` + 审计 | 删除一个视图。 |
| `view_switch` | 视图 | frontend | write | — | — | 切换当前正在编辑的视图。component_* / layer_* / canvas_* 的作用域均为**当前活动视图**：修改其它视图前必须先切换，否则写入会落在当前视图上，形成难以察觉的误改。切换会清空 undo 栈，变更前建议先 checkpoint_save |
| `view_rename` | 视图 | frontend | write | — | — | 重命名一个视图。 |
| `view_set_path` | 视图 | frontend | write | — | — | 设置视图的路由路径。path 与其它视图重复时默认拒绝（产物文件名会互相覆盖），确需复用时带 confirm:true 强制写入。 |
| `api_get` | 接口/数据源 | rust | read | — | — | 读取全局接口配置（baseUrl / authEnabled / defaultHeaders / timeout / siteMode / loadingFeedback / cacheTtl / credentials）。该配置在三层分离架构中是 L1 传输层 http.ts 的运行时输入——发布产物会生成 window.__WC_API_BASE / __WC_AUTH_ENABLED / __WC_TOKEN_* / __WC_CACHE_TTL / __WC_CREDENTIALS 全局注入脚本，http.ts 启动时读取这些值。另回 effectiveSiteMode（static/dynamic）与 siteModeSource（explicit/inferred）：siteMode=auto 时按场景内容自动判定，纯静态站点 baseUrl 可留空。Rust 原生（直读 SQLite），无需编辑器窗口；sceneId 必填，用 scene_read detail=list 获取。 |
| `api_set` | 接口/数据源 | rust | write | — | — | 设置全局接口配置（baseUrl / authEnabled / defaultHeaders / timeout / siteMode / loadingFeedback / cacheTtl / credentials）。cacheTtl=响应缓存 TTL 秒数（0=不缓存，仅 GET 生效，双端同语义内存缓存）；credentials=凭证模式 omit/same-origin/include（跨域第三方 API 用 cookie 会话时选 include）。Rust 原生（直写 SQLite 并刷新磁盘投影），无需编辑器窗口；sceneId 必填。写后广播事件，编辑器若开着该场景会自动重载 apiConfig。新值将在下次 preview_open / codegen_publish 时下发到 L1 http.ts 的 window.__WC_* 全局注入脚本。 |
| `datasource_list` | 接口/数据源 | frontend | read | — | — | 列出数据源（静态/接口/WebSocket/数据库）。每个 api 数据源的 apiUrl / apiPath / apiMethod 会自动纳入三层分离 L2 层 src/api/index.* 的业务 API 生成（按 path 首段分组为 MetricsApi / ChartApi 等）。 |
| `datasource_add` | 接口/数据源 | frontend | write | — | — | 新增一个数据源。dataMode 选 api 时必须提供 apiUrl 或 apiPath（二选一），可选 apiMethod（默认 GET）/apiHeaders/apiBody/apiDataPath/apiInterval/authEnabled/responseMapping。responseMapping 是响应字段映射 [{sourcePath:"响应路径",targetKey:"组件字段名"}]：第三方返回字段名与组件约定不一致时做别名对齐（仅追加别名，不删除原始键），绑定组件两端自动生效。新增后自动纳入 L2 src/api/index.* 的业务 API 扫描，无需手动声明。 |
| `datasource_update` | 接口/数据源 | frontend | write | — | — | 修改一个数据源。 |
| `datasource_remove` | 接口/数据源 | frontend | write | — | ⚠️ 快照 + `confirm:true` + 审计 | 删除一个数据源。 |
| `plan_apply` | 计划 | frontend | write | ✅ | — | 原子地批量应用一组动作（单批上限 500）；用于将单个页面的多步装配一次性提交，便于回读复核。 |
| `component_catalog` | 组件查询 | frontend | read | — | — | 轻量组件目录（一行一组件：类型/中文名/分类/默认尺寸/可写键分档），供装配前选型。 |
| `field_types` | 组件查询 | frontend | read | — | — | 返回所有字段类型的档位说明（标量/JSON/结构化/运行时/动作/标识符），即本说明书的「字段类型说明」段。 |
| `event_actions_doc` | 事件 | frontend | read | — | — | 返回事件系统文档：系统内置动作（targetAction 词表）、组件动作词表（componentActions，只对特定组件类型成立，如 openModal 只对 content-modal）、组件动作参数的实例级候选值（componentActionTargets，按当前场景每个组件实例的 config 现算 modalId/drawerId/tabId 可选值，避免外部 Agent 凭空推断 id）、完整动作词表（allActions，供动作序列 binding.actions[] 使用）、源事件按「触发源 × 组件类型」的完整矩阵（sourceEventsByTriggerSource）、哪些组件类型带特有事件（componentTypeExtras）、绑定字段含义。 |
| `event_list` | 事件 | frontend | read | — | — | 列出当前所有事件绑定。 |
| `event_bind` | 事件 | frontend | write | — | — | 绑定一个事件到动作（支持动作序列、节流/防抖、触发源扩展：交互/数据/阈值/定时/状态）。两种写法：① 内联绑定，直接给 sourceComponentId/sourceEvent/targetAction/targetComponentId；② 先定义、再绑定 —— 传 definitionId + sourceComponentId，其余触发/动作字段从该网站的事件定义继承（定义由 event_definition_add 创建，绑定显式字段优先）。argsRequired 里的四项是**最终绑定必须齐备**的字段（可由定义提供），并非要求调用方逐项手写。 |
| `event_update` | 事件 | frontend | write | — | — | 修改一条事件绑定。 |
| `event_unbind` | 事件 | frontend | write | — | ⚠️ 快照 + `confirm:true` + 审计 | 解除一条事件绑定。 |
| `scene_list` | 场景 | frontend | read | — | — | 列出站点下的场景（项目快照）。 |
| `scene_open` | 场景 | orchestrated | write | — | — | 打开一个场景到编辑器。 |
| `asset_import` | 资源 | orchestrated | write | — | — | 把素材导入站点媒体库（图片/媒体等）。两种来源至少提供一种：paths = 本机绝对路径数组（≤50，来自目标项目目录的真实文件，不得虚构）；urls = 远程素材地址数组（http/https，公网地址，内网/环回/云元数据地址会被安全拦截）。siteId = 目标站点（缺省取当前场景的 metadata.boundSiteId，未绑定站点时报 WC_CANVAS_NO_SITE）。导入后返回 assetId + storage_path，应将组件的图片字段指向 storage_path。（注：kind / source 是旧契约中从未实现的键，当前动作不受理。） |
| `action_invoke` | 运行期 | orchestrated | write | ✅ | — | 运行期直调组件动作（如 show/hide/play），由事件引擎按事件触发同一条动作链执行；不进入批处理，不产生场景写入副作用。 |
| `layer_add` | 图层写 | frontend | write | — | — | 新增一个图层或分组。图层只管理组件的层级（z 序）/可见/锁定/分组，**不决定组件坐标**——坐标为画布绝对定位，坐标修改经 component_update.transform。按区块建层（导航层/内容层/页脚层），不应逐组件建层。新建层会自动设为编辑器活动图层（与图层面板"新建即激活"同口径）：随后不带 layerId 的 component_add 也会落进这层，不会沉到默认图层 |
| `layer_update` | 图层写 | frontend | write | — | — | 修改图层属性（名称/可见/锁定/不透明度/颜色/背景）。作用于**当前视图**的图层；这些属性影响其下所有组件的呈现，不改组件的 config 与坐标 |
| `layer_move` | 图层写 | frontend | write | — | — | 调整图层顺序（order）。 |
| `layer_remove` | 图层写 | frontend | write | ✅ | ⚠️ 快照 + `confirm:true` + 审计 | 删除图层（连带删除其下组件，破坏性动作，禁止批处理）。 |
| `component_move_to_layer` | 组件写 | frontend | write | — | — | 把一个组件移动到另一个图层。**只改归属**（层级/可见/锁定随新图层），不改几何坐标、不改父子关系——坐标修改经 component_update.transform，父子关系变更经 component_reparent |
| `component_align` | 组件写 | frontend | write | — | — | 批量几何操作：等宽 / 等间距 / 一排对齐（最多 100 个）。breakpoint 指定本次对齐的基准断点（desktop\|tablet\|mobile）：tablet/mobile 时按该断点的有效几何（基线 + 覆盖）算目标并写进该断点覆盖，桌面坐标不动；省略 = 跟随编辑器当前断点。 |
| `component_style_set` | 组件写 | frontend | write | — | — | 设置组件级样式（覆盖 config 之外的件级 style 层）。 |
| `component_bind` | 组件写 | frontend | write | — | — | 建立组件数据绑定（值/样式/可见性/动作 四种绑定类型）。 |
| `component_unbind` | 组件写 | frontend | write | — | ⚠️ 快照 + `confirm:true` + 审计 | 解除组件的数据绑定（写入与解绑须分开调用，避免残留无法移除的绑定）。 |
| `preview_snapshot` | 视觉回读 | frontend | read | — | — | 结构化画布快照（组件树 + 几何 + 关键样式），供智能体核对已装配的结构；只读、无副作用。 |
| `preview_screenshot` | 视觉回读 | rust | read | — | — | 像素级截图（供视觉模型消费）。target 可置于 args.target / args.windowLabel 或请求体顶层 target；省略时自动选择 preview-*/live-* 窗口。无法捕获像素时返回结构化快照，并显式携带 fallback:true、captureError 与 howToFix，不以成功状态伪装。只读、无副作用。 |
| `capabilities` | 会话/概览 | rust | read | ✅ | — | 返回完整能力注册表：每个动作的用途、分组、应答方、副作用、护栏等级与逐键入参 schema，供外部 Agent 自描述。 |
| `scene_read` | 会话/概览 | rust | read | ✅ | — | 无需编辑器窗口，直接从持久化真源读场景列表；指定 sceneId 与 detail=full 可读到视图/组件/图层/事件/API/数据源全貌。 |
| `stage_editor` | 会话/控制 | rust | write | ✅ | — | 在主窗口的网站编辑器中自助打开指定场景（不依赖既有 CanvasOpsHost，补足 scene_open 的前置依赖）；回包 ack 表示受理，随后用 overview 确认 host 就绪。 |
| `audit_read` | 会话/概览 | rust | read | ✅ | — | 读取破坏性动作的审计日志（时间、来源、动作、确认状态、自动快照 ID、执行结果），用于事后追溯与恢复回退。 |
| `layout_get` | 布局 | frontend | read | — | — | 读取容器的布局规格与全部子件几何（容器尺寸、子件 transform、锁定状态），供调整布局前掌握现状。 |
| `layout_set` | 布局 | frontend | write | — | — | 给容器设置布局并自动重排子件：grid/row/column/stack 四种模式，支持列数、间距、行距、内边距、对齐、强制项宽高。布局是确定性坐标计算（规格存 config，子件 transform 真正改写），编辑器与发布产物两端同形；锁定子件会跳过并如实上报；排布超出容器时 warnings 会给出溢出量与修正建议。 |
| `preview_open` | 视觉回读 | rust | write | ✅ | — | 自助生成站点预览产物并打开 preview-* 窗口（Rust 原生调度 + 前端 codegen），回包给出 windowLabel 与 previewUrl；随后 preview_screenshot 才能捕获发布产物的真实像素。省略 sceneId 则使用当前活动场景。模板在新建网站时一次性锁定（react/vue/angular/svelte 四选一；static-html 仅存量兼容），产物目录 = {workDir}/{英文工程名}/（工程名取 metadata.projectSlug → 场景名归一化，目录名不含模板名；历史布局的 {workDir}/{framework}/ 目录会在生成前自动改名迁移），只写本次生成对应的那一个产物目录，不得修改其余目录。framework 参数只在场景未锁定模板（存量老场景）时作为首次选择生效；与锁定模板不一致会被 WC_PREVIEW_FRAMEWORK_LOCKED 拒收，省略即按锁定模板生成，无需读取标记来选择模板。回包的 activeFramework 是本次生成实际采用的模板（= 锁定模板），仅作产物核对。force=true 是测试态专用：切换到 foreign 目录（非空、无 manifest 的历史模板目录）默认被 WC_FOREIGN_DIR 写保护拒绝，显式 force=true 才强制清空该目录再生成；默认 false 守护写保护，编辑器手动预览从不携带 force。 |
| `scene_inspect` | 全景回读 | frontend | read | — | — | 实时读取编辑器内存态的整站全貌（不是 SQLite 持久化快照）：所有视图 + 每视图全部组件全字段（config/style/bindings/几何/层级/锁定）+ 图层 + 事件绑定 + 画布配置，以及全局主题/API/数据源；回包带稳定 digest 供清理前后比对；附带 viewIntegrity 视图完整性校验（反推指纹与所在视图对账，检测多页内容并入单一视图、同一组件重复充当多页内容的问题，异常时给出 view_add + component_reparent 修正指引）。用于复刻前盘点残留。省略 detail 默认 full；detail=ids 只回 id 清单。 |
| `scene_reset` | 原子清理 | frontend | write | ✅ | ⚠️ 快照 + `confirm:true` + 审计 | 一次调用清掉与参考项目不符的残留视图/画布/组件：keepViewIds 指定要保留的视图，其余视图连同组件、图层、事件一起删除；不传 keepViewIds 则新建一个空白视图并删除全部旧视图（从零复刻）。clearKeptComponents=true 连保留视图内的组件也清空；clearGlobals=true 清主题与数据源。破坏性动作：外部调用必须带 confirm=true，执行前自动快照并写审计。回包带 before/after 全貌摘要。时机语义按装配路径定死：路径②（旧场景手工搭建）必须先 reset 再实施（先清理后装配）——残留旧视图会进 preview.html 的 hash 合并页污染像素对照；路径①（reverse_apply 落库成场景：按绑定目录原地更新或新建）在装配后清残留（先 overview 核对再决定）。 |
| `contract_sync` | 契约自助 | rust | write | ✅ | — | 把当前二进制内嵌的最新 Agent API 契约（actions.json / openapi.json / README.md）写入工作目录的 agent-api/ 子目录，解决外部客户端读到旧版契约的问题；同时从 SQLite 现读重建 project.json（项目目录上下文：workDir / referenceDir 参考网站只读源 / site / scenes / sceneFile / contractDir 的完整绝对路径，外部 Agent 据此定位项目，无需猜测路径）。省略 dir 时从已绑定场景的 localWorkDir 自动推断；回包带刷新前后动作数比对、stale 判定与 projectContextWritten。 |
| `editor_introspect` | 全景回读 | frontend | read | — | — | 运行时获取编辑器的全量元数据：169 个组件的全量定义（configSchema 全字段含分组/选项/取值范围、capabilities 含 draggable、events、actions、defaultChildren、requiresInteraction、dataSchema）、49 种属性字段类型、完整事件与内置动作词表（含参数 schema）、链接/跳转类型与 data-* 委托属性、编辑器 UI 功能↔API 动作覆盖矩阵（如实标注缺口）、发布端交互模块与 20 份两端同形契约测试清单。detail 可分级取 overview/components/fields/events/links/coverage/parity/full，避免单次响应超出上下文容量；components 支持 type 或 category 过滤。 |
| `parity_audit` | 两端一致性 | frontend | read | — | — | 对当前场景逐组件审计「编辑区 ↔ 预览/发布产物」交互一致性：requiresInteraction 交互保活、capabilities.draggable 拖动能力、组件事件/动作、事件绑定引用的内置动作、菜单/树节点链接类型，再与发布端交互模块清单和 parity 契约测试比对，输出 covered / unverified / gaps 与逐件明细。只读，不改任何渲染或拖动实现。 |
| `component_duplicate` | 组件写 | frontend | write | — | — | 克隆一个组件（含其全部子组件子树），自动 +20/+20 偏移并落撤销栈，与编辑器右键「复制」完全同形。 |
| `editor_undo` | 历史/撤销 | frontend | write | — | — | 撤销上一步编辑（组件/图层/画布配置的快照级回退），与编辑器 Ctrl+Z 完全同形。每步写动作已自动入撤销栈，故外部 Agent 连续改动后可单步回退（比 checkpoint_save/restore 的整快照回退更细粒度）。栈底时 no-op，如实回 canUndo:false。 |
| `editor_redo` | 历史/撤销 | frontend | write | — | — | 重做被撤销的一步，与编辑器 Ctrl+Y 完全同形。栈顶（无后续可重做）时 no-op，如实回 canRedo:false。 |
| `reverse_inspect` | 反推/侦察 | orchestrated | read | ✅ | — | 只读反推侦察：探测本地参考项目目录（框架/包管理器/HTML 入口/静态产物候选）、列出已有反推作业；传入 jobId 时把该作业的 site.ir.json / scene.draft.json / report.md / fidelity.json 解析成外部 Agent 可直接消费的事实——页面清单与 SEO、viewPlan 视图规划建议草案（name/id/path/source/status，仅转述源站事实、不作推断）、每视图背景与 fitMode、全站链接目标、图片/logo 资源、主题色、未识别项。fidelity 是结构化保真度账本（needsReview 逐条带 view/code/severity/raw + needsReviewByCode + droppedKeys + styleless + ruleVersion），不依赖 detail 就顶层回传；ruleStale 判定作业是否旧规则产物（版本不符或 report 含废弃文案），stale=true 时按 howToRefresh 先 reverse_remap {jobId, forceRuleRemap:true}。detail:'full' 附产物原文（IR 里 block.provenance.sourceRect 是布局实测坐标的唯一真源）。绝不改动当前场景与数据库。 |
| `reverse_from_dir` | 反推/执行 | orchestrated | write | ✅ | — | 从本地参考项目目录触发反推，按五步流程分步执行：① 动态取绑定（referenceDir = project.json 的绑定参考项目，只读源）→ ② 采集（起 loopback 静态服务 + 隐藏窗口按视口采 DOM/样式；页级完成判定只认主视口 1440，次视口尽力采集）→ ③ 主视口对账补采 + 统一画布（各视图画布宽全站统一 = 1440，高度按各视图内容自适应；缺主视口的页补采、仍失败则占位承接）→ ④ 确定性管线（buildSiteIr → roleRules → materialize：视图清单/视图间链接关联/主题/图片全从源站事实推导）→ ⑤ 落盘回包（jobId、产物清单、IR 摘要、SceneDSL 草稿摘要、report.md 与结构化 fidelity.json：needsReview 逐条 + ruleVersion）。产物只落反推作业目录，绝不自动创建场景或写入编辑器（DB WRITE RULE）。装配草稿二选一：reverse_apply {jobId} 落库为可编辑场景（推荐），或全程使用 canvas_ops 按源码事实直接构建站点；plan_apply 不是反推草稿的装配入口。旧作业先用 reverse_remap {jobId, forceRuleRemap:true} 按当前规则重放，再读新 fidelity.json。 |
| `component_config_set` | 组件写 | frontend | write | — | — | 按 config 键整批写：{id, patch:{键:值}}。值为 null 表示**删除该键**（此前 config 侧仅支持新增/修改，无法删除）。键白名单与 component_update 一致（注册表可写键表，含复合字段配对键与接口映射键）；越界键丢弃并记名。 |
| `component_field_set` | 组件写 | frontend | write | — | — | 结构化字段的**字段内路径写入**：{id, field, path, value}，如把导航栏第 2 个菜单项的链接改成站内页面 → {field:"menuItems", path:"1.href", value:"view_xxx"}。读-改-写全程与属性面板共用同一实现（菜单项用 parseMenuItems/serializeMenuItems，树数据用树编辑器的三种写回形态），写入结果的存储形态与用户在面板中修改的结果完全一致。 |
| `field_state` | 组件查询 | frontend | read | — | — | 只读回读「字段有效性」：用注册表真实的 hidden 条件对指定组件（或指定 type+config）求值，返回当前 config 下哪些字段真正有效、哪些被显隐条件屏蔽、每个被屏蔽字段依赖哪些开关键。函数体不导出，只导出求值结果，零源码泄漏。消除静态契约剥离 hidden 条件后「写入键返回 ok:true 但预览不变」的盲区。 |
| `site_list` | 站点/部署 | orchestrated | read | — | — | 只读列出已配置的可部署站点（id / 名称 / 域名 / 绑定场景 / 上次部署时间），供外部 Agent 在发布前确定 siteId，无需猜测。 |
| `site_deploy_check` | 站点/部署 | orchestrated | read | — | — | 只读部署前就绪检查：结构化返回阻断项（未绑定服务器 / 产物缺失 / 配置不全等），外部 Agent 据此判断能否发布，不会盲目触发部署。注意：它只检查 dist 是否存在，**不校验 dist 是否过期于场景改动**——场景刚修改时 dist 可能已陈旧，部署不会重建产物，需先经编辑器发布/预览刷新产物。 |
| `deployment_list` | 站点/部署 | orchestrated | read | — | — | 只读列出指定站点的部署历史（状态 / 时间 / 触发来源），供外部 Agent 验证自己发起的部署是否成功。 |
| `site_deploy` | 站点/部署 | orchestrated | write | ✅ | ⚠️ 快照 + `confirm:true` + 审计 | 执行站点部署：把本地现成的产物 dist/（{workDir}/{英文工程名}/dist/，历史布局 {workDir}/{framework}/dist/ 同样兼容）上传到远端（蓝绿切换 + Nginx）。⚠️ 本动作**不重新构建产物**——场景改动后必须先用编辑器发布/预览（preview_open 会刷新根目录产物）并完成构建，dist 才与场景一致；直接部署会把旧 dist 发上线（2026-11-21 实测确认）。破坏性动作：必须带 args.confirm=true，执行前自动存检查点并写 audit.jsonl；强烈建议先调用 site_deploy_check 确认 dist 存在且为最新。不写场景内容（sceneWrite=false）。 |
| `preview_dom` | 视觉回读 | orchestrated | read | — | — | 只读回读发布产物 HTML 的 DOM 结构：与 previewScene 走同一条 codegen 链生成（不写盘、不开窗口），返回 htmlDigest/htmlBytes/元素总数/style 与 script 块数，以及按 selector 匹配的元素（tag/id/class/文本/inline style/属性）。method=static-html，不代表运行时实时 DOM；用 htmlDigest 可比对配置修改前后产物是否实际变化。 |
| `preview_computed` | 视觉回读 | orchestrated | read | — | — | 只读回读发布产物 HTML 的样式真值：按 selector + keys 返回 inline style、命中的 <style> 规则、注入变量与逐属性解析值（未命中返回 null，不做推断）。method=static-html-cascade，不是 window.getComputedStyle，不反映加载后 JS 动态改写的样式；适用于「修改 menuColor 后产物 color 是否变化」这类确定性问题；真实像素渲染请用 preview_screenshot。 |
| `reverse_remap` | 反推/重放 | orchestrated | write | ✅ | — | 对**已有反推作业**重跑确定性管线，不重采、不重问、不落库：{jobId, forceRuleRemap?}。默认 forceRuleRemap=true —— 忽略磁盘上陈旧的 blocks.map.json，用当前规则版 Mapper 重新生成 Stage 3 提案并重放闸门与物化，用于 Mapper/采集内核升级后使旧作业获得新规则修复；显式传 false 则仅按磁盘现有提案重放（等价 regen）。规则档映射会覆盖落盘，LLM 作者档（source=llm/mixed）绝不回写、仅内存生效。回包含 pipeline 判读事实（pages/views/accepted/degraded/ruleRemapApplied/usedDiskBlocksMap/artifactsWritten）、IR 与草稿摘要、report.md 原文与重放后的结构化 fidelity.json（新 ruleVersion，可再给 reverse_inspect 核对 ruleStale 已消除）。产物只落 {workDir}/.webcraft/reverse/<jobId>/，绝不改当前场景与数据库（DB WRITE RULE）；作业未采齐页面会明确报错而不是静默产空草稿。 |
| `reverse_apply` | 反推/落库 | orchestrated | write | ✅ | — | 把**已有反推作业**的 scene.draft.json 显式落库（DB WRITE）：{jobId, name?, createNew?}。落库语义按绑定目录分流（2026-11-20 冗余卡片治理）：默认 createNew 缺省 = 按 metadata.localWorkDir 匹配现有场景——唯一命中则**原地更新该网站**（保留 id/name/绑定/发布状态/分类标签，替换 views/组件/主题/画布等内容字段，审计链刷新为本次导入），**绝不新建卡片**；多命中回 WC_REVERSE_IMPORT_AMBIGUOUS 拒绝（先在「我的网站」清理重复卡片）；零命中回 WC_REVERSE_IMPORT_NO_TARGET 拒绝——目录没有已绑定的网站卡，落库无目标，默认语义绝不新建。只有用户明确要求新建网站时才显式传 createNew:true（唯一的新建通道：新建场景继承当前活动场景的 boundSiteId / localWorkDir 并设为活动场景；目录已被其它场景占用时会被 WC_SCENE_WORKDIR_TAKEN 拒绝——一目录一活场景）。复用向导同一条 parseSceneDraftJson → prepareImportedScene 落库通道，落库前全量普查组件类型（未知 type 原地降级 container + importNotes 留痕）。产物缺失、草稿缺 views、落库抛错一律回 ok:false + howToContinue，绝不将空草稿包装为成功响应。调用本动作即视为用户已授权本次落库；reverse_from_dir / reverse_remap 仍只产磁盘草稿、绝不自动建场景。落库后用 scene_list 看 id、scene_open 切过去、overview 核对装配。 |
| `component_reparent` | 组件写 | frontend | write | — | — | 改组件的父容器（重挂父级）：parentId 给容器组件 id 时将组件挂载至该容器，给 null/空串移回画布根级。坐标自动换算（保持视觉位置不变：按祖先链原点累加差值改写 x/y），layerId 自动继承新父所在层，新旧父的 children 登记双向维护。环检测：新父不能是组件自己或它的子孙（记名拒绝）。父组件须是 nestable=true 的容器（container/grid/columns/tabs/form-container/auth-guard/card），挂载至非容器父级时仅编辑区可见、发布产物不渲染（返回警告）。tablet/mobile 断点覆盖不自动换算（返回警告提示需重新调整）。 |
| `design_guide` | 反推/侦察 | frontend | read | — | — | 只读设计规范速查：全站复刻实施前应首先调用，一次性获取完整方法论——①七阶段流程（1 绑定+记忆；2 分析参考项目；3 规划视图清单并 view_add 建视图；4 定画布；5 组件组合与布局=结构期不做联动；6 联动与跳转=结构齐才开始；7 验收与修正回路），每阶段带完成判据；②画布规则（宽全站统一=主视口 1440，高按各视图内容自适应，navbar 置顶/footer 收底，背景色取自 reverse_inspect.backgrounds，四配方 solid/gradient/image/video 经 canvas_get）；③视图推导法（views.derive）与建议草案来源（reverse_inspect.viewPlan）；④组件六类组合模式、按区块建层、布局两步法（实测坐标取 IR 的 block.provenance.sourceRect）、嵌套经 component_reparent；⑤review 反馈映射表（颜色/大小/位置/内容/联动/组件定位失败/整站风格 → locate 定位动作 → fix 修正动作）；⑥推进记忆机制（{workDir}/agent-memory/，由 Agent 每阶段自行 memory_write，平台不代写）。同时带当前场景的视图/画布现状摘要，绝不改动场景。 |
| `memory_read` | 推进记忆 | orchestrated | read | — | — | 只读推进记忆：读 {workDir}/agent-memory/ 下的按日分档 markdown（agent-memory/YYYY-MM-DD.md）。缺省全量（按日期升序、最新在最后）；latestOnly:true 仅返回最新一档——**每轮作业开始前先调用**，以接续上次进度；date 参数可查指定一天。回包带每档条目数与原文。 |
| `memory_write` | 推进记忆 | orchestrated | write | — | — | 追加一条推进记忆（append-only，平台盖戳）：写入 {workDir}/agent-memory/{今天}.md，条目格式为 '## #序号 HH:MM:SS · tag' + 正文。**每完成一轮设计/装配/修正必须写一条**：完成内容、变更的视图/画布/组件、对照参考项目的偏差结论、下一步计划。序号 = 当日推进频率，由平台按档内已有条目数自动递增，顺序无法伪造；tag 单行短词（如 canvas / navbar / assets / review）。内容应为事实与结论，而非过程口号。 |
| `scene_create` | 场景 | rust | write | — | — | 创建一个新的空白场景（纯 Rust-native，无需编辑器窗口）。可选 siteMode 声明站点性质：static=纯静态（数据内联，无需配置 baseUrl，事件中 callApi/数据触发不可用）；dynamic=依赖 API 取数（装配后必须 api_set 配置 baseUrl）；auto/不传=按组件内容自动判定。创建后 scene_read detail=list 可取新 id，再 stage_editor 拉起编辑器。 |
| `scene_rename` | 场景 | rust | write | — | — | 重命名/改描述一个场景（纯 Rust-native，无需编辑器窗口）。先 get_by_id 再 update_row（update-only，防 delete-revival）。 |
| `scene_delete` | 场景 | rust | write | — | ⚠️ 快照 + `confirm:true` + 审计 | 删除一个场景（纯 Rust-native，无需编辑器窗口）。破坏性动作：外部调用必须带 confirm=true。 |
| `breakpoint_list` | 响应式断点 | frontend | read | — | — | 列出所有可用断点及其画布宽度（desktop=1920、tablet=768、mobile=393），只读。 |
| `breakpoint_get` | 响应式断点 | frontend | read | — | — | 查询当前 canvasops 写侧默认断点（executor 内部状态），只读。默认是 desktop；scene_open 后自动重置为 desktop。 |
| `breakpoint_switch` | 响应式断点 | frontend | none | — | — | 切换 canvasops 写侧默认断点（desktop\|tablet\|mobile）。**只改 executor 内部的写侧默认断点，不调 store.setActiveBreakpoint**——后者会修改画布宽度并复位超出基线的组件 x 坐标。画布基线（canvasConfig.width + 组件 transform.x）完全不变。component_update / component_align 等几何动作若未显式传 breakpoint 参数，将默认写到当前断点的 responsiveOverrides 上（tablet/mobile）或基线 transform 上（desktop）。 |
| `codegen_publish` | 发布与部署 | orchestrated | write | ✅ | ⚠️ 快照 + `confirm:true` + 审计 | 把当前编辑器打开的场景打包成项目产物写入 outputDir。复用 generateProjectScaffold → write_publish_file，与 preview_open 共用同一条 codegen 链（零分叉）。**纯产物生成，不做 nginx 部署、不绑站点**——site_deploy 是 CMS 站点实体的部署，那是 Phase 9 已暴露的另一条链。本动作写入磁盘后即返回，回包带产物清单（文件列表、总字节、输出目录）。framework 必填四选一（vue/react/angular/svelte），static-html 已退役，不再对用户暴露。preview=true 时不执行 minify、利于调试；false 时执行 minify。force=true 允许覆盖已存在文件（adopted 写回保护将以冲突拒绝）。三层分离架构：生成的产物自带 L1 传输层（src/api/http.*）、L2 业务 API（src/api/index.* 自动从数据源扫描）、L3 数据/事件脚本（走 window.__wc_http.request）。 |
| `component_batch_remove` | 组件写 | frontend | write | — | ⚠️ 快照 + `confirm:true` + 审计 | 批量移除多个组件（ids 数组）。atomic=true（默认）遇首个失败即停止；atomic=false 逐条执行并如实回报成功/失败项。每个组件复用 component_remove 的闸门（locked 拒写 + 子孙级联删除）。plan_apply 亦可实现同类操作，但本动作语义更明确、不占用批处理额度、护栏集中。 |
| `icon_list` | 资源与资产 | orchestrated | read | — | — | 列出图标库（分组 + 图标条目）。link-button / backtop 等组件的 icon 字段写值前先查可用图标。纯只读 Rust native 桥接（list_custom_icons + list_icon_groups），不暴露 upload/delete —— 二者需要文件二进制或属于破坏性操作。 |
| `scene_duplicate` | 场景 | rust | write | — | — | 复制一个现有场景并保存为新记录（Rust-native：读 DB → 深拷贝 → 新 id → insert_new）。适用于外部 Agent 先复制再修改的工作流，较从零创建更高效。新场景名字默认 `<原名> 副本`（可通过 name 参数覆盖），categoryId 跟随原场景。非破坏性（不删除原场景、也不覆盖目标）。 |
| `event_definition_list` | 事件 | frontend | read | — | — | 列出当前网站的站点级事件定义（「先定义、再绑定」的定义侧）。定义是**网站级**资产：同一网站内可被多个组件实例 / 多个视图通过 EventBinding.definitionId 复用，不跨网站共享。返回每条定义的 id / name / sourceEvent / triggerSource / 动作目标与引用计数。 |
| `event_definition_add` | 事件 | frontend | write | — | — | 新增一条站点级事件定义（事件链接的定义侧）。必填 name；可选 triggerSource（interaction/data/threshold/timer/state）、sourceEvent、targetComponentId、targetAction、params、actions[]（动作序列）、condition、throttle、debounce 及数据/阈值/定时触发配置。定义先建好，再用 event_bind 传 definitionId 绑定到具体组件实例；定义里给出的触发/动作字段会作为绑定默认值。 |
| `event_definition_update` | 事件 | frontend | write | — | — | 局部修改一条站点级事件定义。注意口径：event_bind 在绑定时已把定义里的触发/动作字段**继承进绑定实例**，因此改定义只影响之后的新绑定；已建绑定需同步变更时，用 event_update 修改对应绑定，或 event_unbind 后按新定义重绑。 |
| `event_definition_remove` | 事件 | frontend | write | — | ⚠️ 快照 + `confirm:true` + 审计 | 删除一条站点级事件定义。仍被任何视图的绑定引用时（EventBinding.definitionId 指向它）默认拒绝，防止悬空引用；仅当用户明确要求删除时才带 confirm:true（删除后相关绑定失去定义，需自行改绑或重建）。删前可经 event_definition_refs 查询引用。 |
| `event_definition_refs` | 事件 | frontend | read | — | — | 定义↔绑定的关联查询（全网站，不只看活动视图）。给 definitionId：反查所有引用它的绑定（含所属视图 viewId/viewName、绑定摘要）；给 bindingId：正查该绑定引用的定义；都不给：列出全部定义及各自引用计数。 |
| `checkpoint_delete` | 检查点 | orchestrated | write | ✅ | — | 按 id 删除检查点（锚点清理或误存版本清理）。destructive=false，不创建执行前快照；删除后该版本不可恢复，执行前应通过 checkpoint_list 确认 id。 |
| `scene_undo` | 检查点 | orchestrated | write | ✅ | — | 撤销最近 N 个 AI 写动作（steps 缺省 1，上限 10）：回滚至对应写动作执行前的自动快照。恢复前自动创建快照，撤销操作本身可再撤销（checkpoint_restore）。回包不含 payload，无需先 checkpoint_list 查询 id；撤销栈为空时自动回退至检查点池中最近的写前快照。 |

**副作用说明**：`read` = 只读无副作用；`write` = 会改变编辑器状态；`none` = 纯元信息。
**应答方说明**：`frontend` = 需要编辑器 host；`rust` = Agent API 原生应答（无需 host）；`orchestrated` = 由 host 异步编排（DB 往返）。

**破坏性护栏**：标记 `destructive` 的动作（含 `plan_apply` 批量清单里混有破坏性子动作的情况）必须带 `args.confirm=true`；执行前自动存检查点，回包附 `_guard.checkpointId`，可用 `checkpoint_restore {id}` 即时回退，全过程写审计日志（`audit_read` 可查）。该护栏只作用于外部 HTTP/MCP 通道，编辑器 UI 与应用内 AI 不受影响。
**完整能力注册表（机器可读）**：`GET /openapi.json` 的 `x-capabilities` 给出每个动作的分组、用途、应答方、副作用、护栏等级与逐键入参 schema（`argsSchema`）；`x-action-schemas` 是同一份 schema 的扁平索引。外部 Agent 应以此为唯一依据构造调用，不应依赖手抄的参数名。

**检查点与恢复（snapshot & restore）**：
- 保留策略：检查点按来源分池滚动保留，各池独立计数、互不影响 —— `agent` 池（写前快照与执行前快照）50 版、`user` 池（手动存版）20 版、`anchor` 池（锚点）30 版。锚点在发布成功与用户显式保存时自动创建，亦可经 `checkpoint_save {pin:true}` 显式创建。
- 即时撤销：每个写动作执行前系统自动创建写前快照，写动作回包携带 `undo.checkpointId`。`scene_undo {}` 回滚最近一次写动作，`steps` 参数可一次撤销多步（上限 10）。恢复执行前系统自动创建快照，撤销操作本身可回退；回包不含 payload。
- 指定版本恢复：`checkpoint_list` 检索版本元数据 → `checkpoint_restore {id}`；`checkpoint_delete {id}` 清理锚点或误存版本。场景绑定工作目录时，全部快照同步镜像至 `snapshots/` 统一目录（见 `checkpoint_list` 回包 `snapshotDir`）。
- 快照纪律：写前快照由系统在每个写动作执行前强制创建，调用方不得以磁盘空间等理由跳过、延迟或停用；评估后续操作风险较高时，应在操作前显式创建锚点。释放磁盘应清理依赖与构建产物（node_modules / dist / .bak 等），而非缩减快照配置。
- 落点核对：写动作回包携带 `writtenViewId`，`component_list` 回包携带 `listedViewId`；每次调用核对落点视图，防止跨视图误写。

**核心动作入参提示**：
- \`overview\`：{  }
- \`window_list\`：{  }
- \`component_schema\`：{ type }
- \`component_list\`：{ detail?, includeConfig?, layerId?, limit?, offset?, type?, viewId? }
- \`component_get\`：{ id }
- \`layer_tree\`：{ includeComponents?, layerId? }
- \`component_add\`：{ config?, layerId?, name?, parentId?, transform?, type }
  ```json
{
  "type": "text",
  "name": "标题文本",
  "transform": {
    "x": 120,
    "y": 80
  }
}
  ```
- \`component_update\`：{ breakpoint?, config?, id, locked?, name?, parentId?, responsiveOverrides?, transform?, visible?, zIndex? }
  ```json
{
  "id": "comp_xxx",
  "config": {
    "content": "新文案"
  },
  "transform": {
    "width": 320,
    "scale": {
      "x": 1,
      "y": 1
    }
  },
  "breakpoint": "desktop"
}
  ```
- \`component_remove\`：{ confirm?, id }
- \`canvas_get\`：{  }
- \`canvas_set\`：{ canvas? }
- \`theme_get\`：{  }
- \`theme_set\`：{ theme? }
- \`checkpoint_save\`：{ label?, pin? }
- \`checkpoint_list\`：{ limit?, source? }
- \`checkpoint_restore\`：{ confirm?, id }
- \`view_list\`：{  }
- \`view_add\`：{ name }
- \`view_remove\`：{ confirm?, viewId }
- \`view_switch\`：{ viewId }
- \`view_rename\`：{ name, viewId }
- \`view_set_path\`：{ confirm?, path, viewId }
- \`api_get\`：{ sceneId }
- \`api_set\`：{ api, sceneId }
- \`datasource_list\`：{  }
- \`datasource_add\`：{ dataSource?, name }
- \`datasource_update\`：{ dataSource?, id }
- \`datasource_remove\`：{ confirm?, id }
- \`plan_apply\`：{ atomic?, confirm?, ops }
- \`component_catalog\`：{ categories?, category?, fields?, fieldsIncluded?, limit?, offset?, query? }
- \`field_types\`：{ kind? }
- \`event_actions_doc\`：{ componentType? }
- \`event_list\`：{  }
- \`event_bind\`：{ actions?, binding?, condition?, definitionId?, params?, sourceComponentId, sourceEvent, targetAction, targetComponentId, triggerSource? }
- \`event_update\`：{ binding?, id }
- \`event_unbind\`：{ confirm?, id }
- \`scene_list\`：{  }
- \`scene_open\`：{ sceneId }
- \`asset_import\`：{ paths?, siteId?, urls? }
- \`action_invoke\`：{ action, componentId, params? }
- \`layer_add\`：{ color?, kind?, name, order?, parentId? }
- \`layer_update\`：{ color?, layerId, locked?, name?, opacity?, order?, visible? }
- \`layer_move\`：{ layerId, order, parentId? }
- \`layer_remove\`：{ confirm?, layerId }
- \`component_move_to_layer\`：{ componentId?, componentIds?, layerId }
- \`component_align\`：{ align?, breakpoint?, componentIds, distribute?, equalSize?, gap?, sizeRef? }
- \`component_style_set\`：{ bp?, breakpoint?, id, style }
- \`component_bind\`：{ binding, bindingId?, id }
- \`component_unbind\`：{ bindingId?, confirm?, id, targetProperty?, type? }
- \`preview_snapshot\`：{  }
- \`preview_screenshot\`：{ target?, windowLabel? }
- \`capabilities\`：{  }
- \`scene_read\`：{ detail?, sceneId? }
- \`stage_editor\`：{ sceneId }
- \`audit_read\`：{ limit? }
- \`layout_get\`：{ id }
- \`layout_set\`：{ apply?, id, layout }
- \`preview_open\`：{ framework?, sceneId?, viewId?, force? }
- \`scene_inspect\`：{ detail? }
- \`scene_reset\`：{ keepViewIds?, clearKeptComponents?, clearGlobals?, newViewName?, confirm? }
- \`contract_sync\`：{ dir?, sceneId? }
- \`editor_introspect\`：{ detail?, type?, category?, limit?, offset? }
- \`parity_audit\`：{ viewId?, detail? }
- \`component_duplicate\`：{ id }
  ```json
{
  "id": "comp_xxx"
}
  ```
- \`editor_undo\`：{  }
- \`editor_redo\`：{  }
- \`reverse_inspect\`：{ referenceDir?, jobId?, detail? }
  ```json
{
  "referenceDir": "/abs/path/to/reference-site"
}
  ```
- \`reverse_from_dir\`：{ referenceDir, entry?, viewports?, waitSecs?, jobId? }
  ```json
{
  "referenceDir": "/abs/path/to/reference-site",
  "waitSecs": 90
}
  ```
- \`component_config_set\`：{ id, patch }
  ```json
{
  "id": "comp_xxx",
  "patch": {
    "brandText": "ACME",
    "apiUrl": null
  }
}
  ```
- \`component_field_set\`：{ field, id, path, value? }
  ```json
{
  "id": "comp_xxx",
  "field": "menuItems",
  "path": "1.href",
  "value": "view_about"
}
  ```
- \`field_state\`：{ id?, type?, config? }
  ```json
{
  "type": "navbar-horizontal"
}
  ```
- \`site_list\`：{  }
- \`site_deploy_check\`：{ siteId }
- \`deployment_list\`：{ siteId }
- \`site_deploy\`：{ siteId, confirm? }
- \`preview_dom\`：{ selector?, maxNodes?, framework? }
- \`preview_computed\`：{ selector?, keys?, framework? }
- \`reverse_remap\`：{ jobId, forceRuleRemap? }
  ```json
{
  "jobId": "agent-reverse-1000",
  "forceRuleRemap": true
}
  ```
- \`reverse_apply\`：{ jobId, name?, createNew? }
  ```json
{
  "jobId": "agent-reverse-1000"
}
  ```
- \`component_reparent\`：{ id, parentId }
  ```json
{
  "id": "comp_btn",
  "parentId": "comp_card_1"
}
  ```
- \`design_guide\`：{  }
- \`memory_read\`：{ date?, latestOnly? }
  ```json
{
  "latestOnly": true
}
  ```
- \`memory_write\`：{ content, tag?, date? }
  ```json
{
  "content": "已把 en-about 画布从 768 统一为 1440（宽全站一致），高度 1567 按内容；下一步补 navbar 菜单联动",
  "tag": "canvas"
}
  ```
- \`scene_create\`：{ name, categoryId?, description?, siteMode? }
  ```json
{
  "name": "我的新站点",
  "description": "这是一个空白起点",
  "siteMode": "static"
}
  ```
- \`scene_rename\`：{ id, name, description? }
  ```json
{
  "id": "scene_xxx",
  "name": "更新后的站点名"
}
  ```
- \`scene_delete\`：{ id, confirm? }
  ```json
{
  "id": "scene_xxx",
  "confirm": true
}
  ```
- \`breakpoint_list\`：{  }
  ```json
{}
  ```
- \`breakpoint_get\`：{  }
  ```json
{}
  ```
- \`breakpoint_switch\`：{ breakpoint }
  ```json
{
  "breakpoint": "tablet"
}
  ```
- \`codegen_publish\`：{ dir, framework?, preview?, force?, confirm? }
  ```json
{
  "dir": "/tmp/my-site",
  "framework": "vue",
  "force": true,
  "confirm": true
}
  ```
- \`component_batch_remove\`：{ ids, atomic?, confirm? }
  ```json
{
  "ids": [
    "comp_1",
    "comp_2",
    "comp_3"
  ],
  "confirm": true
}
  ```
- \`icon_list\`：{  }
  ```json
{}
  ```
- \`scene_duplicate\`：{ id, name?, categoryId? }
  ```json
{
  "id": "scene_abc",
  "name": "我的副本"
}
  ```
- \`event_definition_list\`：{  }
  ```json
{}
  ```
- \`event_definition_add\`：{ definition?, name }
  ```json
{
  "definition": {
    "name": "打开详情弹窗",
    "sourceEvent": "onClick",
    "targetComponentId": "comp_modal",
    "targetAction": "openModal",
    "params": {
      "modalId": "detail"
    }
  }
}
  ```
- \`event_definition_update\`：{ definition?, id }
  ```json
{
  "id": "evt_def_abc",
  "definition": {
    "targetAction": "openDrawer"
  }
}
  ```
- \`event_definition_remove\`：{ confirm?, id }
  ```json
{
  "id": "evt_def_abc",
  "confirm": true
}
  ```
- \`event_definition_refs\`：{ bindingId?, definitionId? }
  ```json
{
  "definitionId": "evt_def_abc"
}
  ```
- \`checkpoint_delete\`：{ id }
  ```json
{
  "id": "cp-1795858869394-1784c670"
}
  ```
- \`scene_undo\`：{ steps? }

## 三、视图画布数据模型（属性设计）

### SceneComponent

| 字段 | 类型 / 说明 |
| --- | --- |
| `id` | string — 组件实例唯一 ID |
| `type` | string — 组件类型，必须 ∈ components[] 的 type |
| `name` | string — 显示名 |
| `transform` | { x, y, width, height, rotation, scale:{x,y} } — 几何与定位 |
| `layerId` | string — 所属图层 ID |
| `zIndex` | number — 层内叠放次序 |
| `locked` | boolean — 锁定后拒绝被写/删 |
| `visible` | boolean — 是否可见 |
| `config` | Record<string,unknown> — 组件属性（键集 ⊆ 该组件 configSchema + defaultConfig） |
| `style` | Record<string,unknown>? — 组件级样式（覆盖层） |
| `responsiveOverrides` | { tablet?, mobile? }? — 响应式断点覆盖（仅存与桌面不同的 transform/style） |
| `bindings` | DataBinding[]? — 数据绑定 |
| `events` | EventBinding[]? — 事件绑定 |
| `children` | string[]? — 容器类组件子组件 ID 列表 |
| `parentId` | string \| null — 父组件 ID |
| `metadata` | Record<string,unknown>? — 增量元信息（如反推 provenance） |

### Transform

| 字段 | 类型 / 说明 |
| --- | --- |
| `x` | number |
| `y` | number |
| `width` | number |
| `height` | number |
| `rotation` | number — 角度 |
| `scale` | { x: number, y: number } |

### ComponentCapabilities

| 字段 | 类型 / 说明 |
| --- | --- |
| `resizable` | boolean |
| `rotatable` | boolean |
| `draggable` | boolean |
| `connectable` | boolean |
| `embeddable` | boolean |

### EventBinding

| 字段 | 类型 / 说明 |
| --- | --- |
| `id` | string |
| `sourceComponentId` | string — 触发方组件 |
| `sourceEvent` | string — 事件名（如 onClick） |
| `targetComponentId` | string — 接收方组件 |
| `targetAction` | string — 动作名 |
| `params` | Record<string,unknown>? — 动作参数（支持 {{value}} 占位符） |
| `condition` | string? — 触发条件表达式 |
| `actions` | EventActionStep[]? — 动作序列（优先于单动作路径） |
| `enabled` | boolean? — 是否启用（默认 true） |
| `throttle` | number? — 节流间隔 ms |
| `debounce` | number? — 防抖延迟 ms |
| `triggerSource` | 'interaction'\|'data'\|'threshold'\|'timer'? — 触发源（默认 interaction）。state 尚未实现会被拒绝 |
| `dataTrigger` | DataTriggerConfig? — 数据变化触发配置 |
| `thresholdTrigger` | ThresholdTriggerConfig? — 阈值触发配置 |
| `timerTrigger` | TimerTriggerConfig? — 定时触发配置 |

### DataBinding

| 字段 | 类型 / 说明 |
| --- | --- |
| `id` | string |
| `sourceId` | string — 数据源/组件 ID |
| `field` | string — 监听字段路径 |
| `targetProperty` | string — 绑定到目标组件的属性 |
| `transform` | string? — 转换表达式 |
| `type` | 'value'\|'style'\|'visibility'\|'action' — 绑定类型 |

### DataSchema

| 字段 | 类型 / 说明 |
| --- | --- |
| `sourceType` | 'static'\|'api'\|'websocket'\|'database' |
| `staticData` | unknown? — 静态数据 |
| `apiConfig` | { url, method, headers?, body?, refreshInterval? }? — 接口配置 |
| `websocketConfig` | { url, protocols? }? — WebSocket 配置 |
| `transform` | string? — 数据转换表达式 |

### LayerNode

| 字段 | 类型 / 说明 |
| --- | --- |
| `id` | string |
| `name` | string |
| `type` | 'layer'\|'group' |
| `visible` | boolean |
| `locked` | boolean |
| `opacity` | number — 0~1 |
| `blendMode` | string? |
| `parentId` | string \| null |
| `children` | string[] — 子节点 ID |
| `order` | number |
| `expanded` | boolean |
| `color` | string? |
| `isDefault` | boolean? |
| `isBackground` | boolean? |
| `background` | CanvasBackground? |

### CanvasBackground

| 字段 | 类型 / 说明 |
| --- | --- |
| `type` | 'solid'\|'gradient'\|'image'\|'video' |
| `color` | string |
| `gradient` | { direction, colors:[string,string] } |
| `imageUrl` | string |
| `imageFit` | 'cover'\|'contain'\|'fill'\|'none' |
| `videoUrl` | string |
| `videoAutoplay` | boolean |
| `videoMuted` | boolean |
| `videoLoop` | boolean |

### 响应式断点

| 断点 | 标签 | 画布宽 | 最小宽 | 最大宽 |
| --- | --- | --- | --- | --- |
| desktop | 桌面 | 1920 | 1024 |  |
| tablet | 平板 | 768 | 768 | 1023 |
| mobile | 手机 | 393 | 320 | 767 |

## 四、字段类型说明（49 种）

| 类型 | 档位 | 值形状 | 提示 |
| --- | --- | --- | --- |
| `number` | scalar | number（受 min/max/step 约束） |  |
| `text` | scalar | string |  |
| `select` | scalar | options[].value 之一；editable=true 时可自由输入 |  |
| `color` | scalar | 颜色字符串，建议 #RRGGBB（`rgb()` 会被产物层归一，但别依赖） |  |
| `toggle` | scalar | boolean |  |
| `slider` | scalar | number（min/max/step 必填于面板，写值仍按区间） |  |
| `textarea` | scalar | string（可多行） |  |
| `date` | scalar | 日期字符串（面板日期控件的产出格式） |  |
| `json` | json | 任意纯 JSON（禁函数 / 类实例 / NaN） | 该组件自己解释含义；写前读同类实例。 |
| `json-data` | json | 数据集形状通常由组件文档化属性优先；这里只放它接受的结构 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `group` | structured | 对象，子键见该字段的 fields[]（component_schema 递归展开全部嵌套层级） | 按子键各自档位处理：标量子键可直写，复合子键仍需照抄同类实例。 |
| `file` | runtime | 媒体引用（id 或站点内路径） | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `icon-picker` | identifier | 图标名字符串 | 合法图标名来自运行时资源，照抄同类实例最稳。 |
| `metric-icon-picker` | identifier | 指标图标名 | 同上：照抄同类实例。 |
| `mapLibrary` | runtime | 地图资源引用（mapType 见字段声明：cad/tile/blueprint/globe/heatmap） | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `datasource` | runtime | 数据源标识 | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `datafield` | runtime | 数据字段名 | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `deviceSelect` | runtime | 单个设备标识 | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `deviceMultiSelect` | runtime | 设备标识数组（maxSelectable 可限数量） | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `tagMultiSelect` | runtime | 标签名数组（选项由 dynamicOptions 从当前设备的 ProductTag 现取） | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `dbTable` | runtime | 库表名 | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `dbColumn` | runtime | 列名（columnFilter 可限 time/numeric） | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `dataSourceInfo` | runtime | 数据源信息对象（由面板写入） | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `global-datasource` | runtime | 全局数据源引用（配合 datasource_* 动作） | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `action` | action | 不是数据值：点击触发注册在 actionHandlers 的动作 | 别把它当可写属性。 |
| `button-action` | action | 同上（按钮类组件的动作配置） | 别当普通键写。 |
| `keyValueMapping` | structured | 键值对集合（面板双列编辑写入） | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `menu-items` | structured | 菜单项数组（nested=true 时允许 children 子级） | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `pane-editor` | structured | 面板项数组 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `tab-editor` | structured | 标签页数组 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `list-editor` | structured | 列表项数组 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `tree-editor` | structured | 树节点数组（含层级） | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `cascader-options` | structured | 级联选项树数组 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `map-editor` | structured | 地图图层/点位集合 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `table-editor` | structured | 表格行列集合（表头 + 行数组） | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `row-filters` | structured | 行过滤条件数组 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `form-fields` | structured | 表单字段描述数组 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `api-field-picker` | runtime | 接口返回字段名 | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `api-columns-picker` | runtime | 接口返回的列集合 | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `tree-api-columns-picker` | runtime | 树形接口列集合 | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `chart-api-mapper` | runtime | 接口→图表数据映射（形状由 mapShape 声明，缺省 name-value） | 取值集合来自运行时（设备列表 / 库表结构 / 数据源清单 / 媒体库），**不要凭空造值**：先 `component_get` 找一个同类实例照抄，或干脆不写这个键（宁缺勿假）。 |
| `calendar-day-editor` | structured | 日历日配置 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `calendar-color-editor` | structured | 日历配色配置 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `calendar-grid-editor` | structured | 日历网格配置 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `calendar-basic-editor` | structured | 日历基础配置 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `category-values` | structured | 平行数组：categories / values（可含 colors 逐项配色，与类目等长） | 仍是两个（或三个）平行数组，长度必须对齐。 |
| `series-values` | structured | 多系列集合（系列名 + 各自数据 + 可选逐系列配色） | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `matrix-values` | structured | 矩阵（行×列数值） | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |
| `dataset-transform` | structured | 数据加工步骤集合 | 结构无 JSON Schema（属性面板使用专用编辑器，仅 diagnose 校验可用），**勿臆测结构**：请用 `component_get` 读取同类实例，按其实际形状书写。 |

## 五、组件接口（169 个）

> 每个组件给出：分类、说明、默认尺寸、能力、可配置属性表（递归展开全部嵌套层级：↳ 一层、↳ ↳ 两层）、事件/动作、默认配置摘要（完整 defaultConfig 见 companion JSON）。

### 分类：ccat_basic（23）

#### 文本 `text`

- **分类**：基础组件
- **说明**：文本组件，支持丰富排版、数据绑定、渐变文字、动画效果
- **默认尺寸**：240 × 80
- **能力**：resizable/rotatable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| content | 文本内容 | textarea | 可直写 |  |  |
| segments | 多色片段 | json | 写前读实例 |  | 可选；[{text,color,backgroundColor,borderRadius,paddingX,paddingY}]。填值后覆盖 content，每段独立 pill 样式；文字级动画（打字机/逐字/逐行/跑马灯/轮播）自动跳过。 |
| autoFit | 自适应大小 | toggle | 可直写 |  |  |
| fontFamily | 字体 | select | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 字重 | select | 可直写 |  |  |
| fontStyle | 字体样式 | select | 可直写 |  |  |
| lineHeight | 行高 | number | 可直写 |  |  |
| letterSpacing | 字间距 | number | 可直写 |  |  |
| textAlign | 水平对齐 | select | 可直写 |  |  |
| verticalAlign | 垂直对齐 | select | 可直写 |  |  |
| color | 文字颜色 | color | 可直写 |  |  |
| gradientEnabled | 渐变文字 | toggle | 可直写 |  |  |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientMid | 渐变中间色 | color | 可直写 |  | 留空 = 两色渐变（起始色→终止色）；填值 = 三色渐变（起始色→中间色→终止色） |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| textDecoration | 文字装饰 | select | 可直写 |  |  |
| textShadowEnabled | 文字阴影 | toggle | 可直写 |  |  |
| textShadowColor | 阴影颜色 | color | 可直写 |  |  |
| textShadowBlur | 阴影模糊 | number | 可直写 |  |  |
| textShadowOffsetX | 阴影X偏移 | number | 可直写 |  |  |
| textShadowOffsetY | 阴影Y偏移 | number | 可直写 |  |  |
| backgroundEnabled | 背景 | toggle | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| backgroundOpacity | 背景透明度 | slider | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| padding | 内边距（四边） | number | 可直写 |  | 四边统一；分轴需求用下方左右/上下覆盖 |
| paddingX | 左右内边距 | number | 可直写 |  | 留空 = 沿用四边内边距；填值 = 覆盖左右 |
| paddingY | 上下内边距 | number | 可直写 |  | 留空 = 沿用四边内边距；填值 = 覆盖上下（源站上下/左右不等的胶囊文字块） |
| cursor | 鼠标样式 | select | 可直写 |  |  |
| hoverEffect | 悬停效果 | select | 可直写 |  |  |
| link | 跳转链接 | text | 可直写 | "" | 留空 = 整卡不可点；链接类型=站内页面时填视图 id（如 view_home） |
| linkType | 链接类型 | select | 可直写 | "url" | 与 container / link-button / 导航栏同词汇；站内页面由发布端解析成真实视图文件 |
| linkTarget | 打开方式 | select | 可直写 | "_self" | 新窗口必带 rel=noopener noreferrer |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| bindVar | 绑定场景变量 | text | 可直写 |  | 填场景变量名（如 callApi「成功写入场景变量」写的名字）：变量有值即覆盖文本内容，随变量广播实时刷新；留空 = 纯静态文本 |
| bindVarPath | 变量取值路径 | text | 可直写 |  | 可选；变量是对象时按点号路径取值（如 data.value），留空 = 取整个变量值 |
| animation | 入场动画 | select | 可直写 |  |  |
| animationDuration | 入场动画时长(ms) | number | 可直写 |  |  |
| loopAnimation | 循环动画 | select | 可直写 |  |  |
| loopAnimationDuration | 循环动画时长(ms) | number | 可直写 |  |  |
| overflow | 溢出处理 | select | 可直写 |  |  |
| marqueeDirection | 跑马灯方向 | select | 可直写 |  |  |
| marqueeSpeed | 跑马灯速度(ms) | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"content":"文本内容","autoFit":true,"fontFamily":"inherit","fontSize":16,"fontWeight":"normal","fontStyle":"normal","color":"#ffffff","textAlign":"center","verticalAlign":"middle","lineHeight":1.5,"letterSpacing":0,"gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientMid":"","gradientDirection":"to-right","textDecoration":"none","textShadowEnabled":false,"textShadowColor":"rgba(0,0,0,0.5)","textShadowBlur":4,"textShadowOffsetX":1,"textShadowOffsetY":1,"backgroundEnabled":false,"backgroundColor":"#1a1a2e","backgroundOpacity":80,"borderEnabled":false,"borderColor":"#ffffff","borderWidth":1,"borderRadius":4,"padding":8,"cursor":"default","hoverEffect":"none","animation":"none","animationDuration":500,"loopAnimation":"none","loopAnimationDuration":2000,"overflow":"hidden","marqueeDirection":"left","marqueeSpeed":5000,"link":"","linkType":"url","linkTarget":"_self","sourceUrl":"","bindVar":"","bindVarPath":""}
```

#### 指标卡 `metric`

- **分类**：基础组件
- **说明**：数据驱动的指标显示组件，支持 API 轮询、认证联动、实时数值、趋势百分比和状态颜色
- **默认尺寸**：220 × 120
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataMode | 数据模式 | select | 可直写 |  | 静态值：手动填写；API 轮询：配置 HTTP 接口自动拉取；数据源绑定：关联编辑器数据源 |
| value | 默认值 | text | 可直写 |  | 静态值或无数据时显示的值 |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取，不轮询 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应中提取值的路径，如 data.value 或 result.score |
| authEnabled | 认证注入 | select | 可直写 | null | 开启后自动从认证组件读取 Token 并注入 Authorization header |
| dataSourceId | 数据源 | datasource | 勿凭空构造 |  |  |
| field | 数据字段 | datafield | 勿凭空构造 |  |  |
| title | 标题 | text | 可直写 |  |  |
| subtitle | 副标题 | text | 可直写 |  |  |
| unit | 单位 | text | 可直写 |  |  |
| precision | 小数位数 | number | 可直写 | 1 |  |
| prefix | 前缀 | text | 可直写 |  |  |
| suffix | 后缀 | text | 可直写 |  |  |
| icon | 图标 | metric-icon-picker | 照抄实例 |  |  |
| layout | 布局 | select | 可直写 |  |  |
| showTrend | 显示趋势 | toggle | 可直写 |  | 数值变化时显示上下箭头和百分比 |
| color | 主题色 | color | 可直写 | "#2196F3" |  |
| valueColor | 数值颜色 | color | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| subtitleColor | 副标题颜色 | color | 可直写 |  |  |
| unitColor | 单位颜色 | color | 可直写 |  |  |
| prefixColor | 前缀颜色 | color | 可直写 | "" | 留空则跟随单位颜色 |
| suffixColor | 后缀颜色 | color | 可直写 | "" | 留空则跟随单位颜色 |
| fontSize | 数值字号 | number | 可直写 | 28 |  |
| titleFontSize | 标题字号 | number | 可直写 | 11 |  |
| subtitleFontSize | 副标题字号 | number | 可直写 | 10 |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 | 4 |  |
| padding | 内边距 | number | 可直写 | 12 |  |
| statusRules | 状态规则 | list-editor | 写前读实例 |  | 按数值区间匹配状态颜色与标签，命中顺序从上到下 |
| ↳ min | 最小值 | number | 可直写 |  |  |
| ↳ max | 最大值(不含) | number | 可直写 |  |  |
| ↳ color | 颜色 | color | 可直写 | "#4caf50" |  |
| ↳ label | 标签 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"dataMode":"static","dataSourceId":"","field":"","value":"--","apiUrl":"","apiMethod":"GET","apiInterval":0,"apiDataPath":"","authEnabled":false,"title":"指标名称","subtitle":"","unit":"","precision":1,"prefix":"","suffix":"","showTrend":true,"icon":"","layout":"vertical","color":"#2196F3","titleColor":"rgba(255,255,255,0.5)","subtitleColor":"rgba(255,255,255,0.35)","valueColor":"#2196F3","unitColor":"rgba(255,255,255,0.4)","prefixColor":"","suffixColor":"","fontSize":28,"titleFontSize":11,"subtitleFontSize":10,"backgroundColor":"rgba(0,0,0,0.2)","borderRadius":4,"padding":12,"statusRules":[]}
```

#### 进度条 `progress`

- **分类**：基础组件
- **说明**：数据驱动的进度条组件，支持线性/圆形、渐变、条纹动画、状态色与 API/数据源绑定
- **默认尺寸**：260 × 48
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataMode | 数据模式 | select | 可直写 |  | 静态值：手动填写；API 轮询：配置 HTTP 接口自动拉取；数据源绑定：关联编辑器数据源 |
| value | 默认值 | number | 可直写 |  | 静态值或无数据时显示的值（数字取值失败保持现状，不闪 0） |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取，不轮询 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应中提取值的路径，如 data.value 或 result.score |
| authEnabled | 认证注入 | select | 可直写 | null | 开启后自动从认证组件读取 Token 并注入 Authorization header |
| dataSourceId | 数据源 | datasource | 勿凭空构造 |  |  |
| field | 数据字段 | datafield | 勿凭空构造 |  |  |
| max | 最大值 | number | 可直写 | 100 | 进度百分比按 value/max 换算 |
| shape | 形状 | select | 可直写 |  |  |
| showLabel | 显示百分比 | toggle | 可直写 |  |  |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| height | 条高(px) | number | 可直写 |  | 0 = 跟随尺寸档位 |
| circleSize | 圆径(px) | number | 可直写 |  |  |
| labelColor | 百分比颜色 | color | 可直写 | "" | 留空则跟随默认白色系 |
| status | 状态色 | select | 可直写 |  |  |
| color | 主题色 | color | 可直写 | "#2196F3" |  |
| trackColor | 轨道颜色 | color | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  |  |
| gradientTo | 渐变终点色 | color | 可直写 |  |  |
| striped | 条纹 | toggle | 可直写 |  |  |
| animated | 动画 | toggle | 可直写 |  | 条纹流动 / 预览模式进度增长 |
| strokeLinecap | 端点样式 | select | 可直写 |  |  |
| strokeWidth | 描边宽(px) | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"dataMode":"static","dataSourceId":"","field":"","value":60,"max":100,"apiUrl":"","apiMethod":"GET","apiInterval":0,"apiDataPath":"","authEnabled":false,"shape":"line","size":"medium","color":"#2196F3","trackColor":"rgba(255,255,255,0.08)","labelColor":"","gradientEnabled":false,"gradientTo":"#64B5F6","showLabel":true,"labelPosition":"right","striped":false,"animated":false,"status":"normal","strokeLinecap":"round","strokeWidth":6,"height":0,"circleSize":80}
```

#### 骨架屏 `skeleton`

- **分类**：基础组件
- **说明**：内容加载占位，支持预设模板与自定义行布局，可由接口探测驱动显隐
- **默认尺寸**：320 × 200
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| visibilityMode | 显隐模式 | select | 可直写 |  | 接口驱动：轮询下方接口，按结果自动显示/隐藏本组件 |
| bindUrl | 探测接口地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| bindMethod | 请求方式 | select | 可直写 |  |  |
| bindHeaders | 请求头(JSON) | text | 可直写 |  |  |
| bindBody | 请求体(JSON) | text | 可直写 |  |  |
| bindInterval | 轮询间隔(秒) | number | 可直写 |  | 0 = 仅探测一次，大于 0 则周期性刷新显隐状态 |
| bindAuthEnabled | 认证注入 | select | 可直写 | null | 与内容数据源同一口径：跟随站点全局 / 强制注入 / 公开接口明确不带 |
| hideOnError | 请求失败隐藏 | toggle | 可直写 | false | 开：探测失败时隐藏本组件；关：失败时继续显示 |
| preset | 预设模板 | text | 可直写 |  | 如 card；custom 为手动配置 |
| layout | 布局 | select | 可直写 |  |  |
| rows | 行配置 | list-editor | 写前读实例 |  |  |
| ↳ label | 标签 | text | 可直写 |  |  |
| baseColor | 底色 | color | 可直写 |  |  |
| highlightColor | 高亮色 | color | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 | 1500 |  |
| gap | 间距(px) | number | 可直写 | 10 |  |
| paddingX | 内边距X | number | 可直写 | 16 |  |
| paddingY | 内边距Y | number | 可直写 | 16 |  |
| borderRadius | 圆角(px) | number | 可直写 | 4 |  |
| bgColor | 背景色 | color | 可直写 | "transparent" |  |
| avatarSize | 头像尺寸 | number | 可直写 | 40 | 布局含头像时生效 |
| avatarGap | 头像间距 | number | 可直写 | 12 |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"visibilityMode":"always","bindUrl":"","bindMethod":"GET","bindHeaders":"","bindBody":"","bindInterval":0,"bindAuthEnabled":null,"hideOnError":false,"preset":"custom","layout":"simple","rows":[],"baseColor":"rgba(255,255,255,0.08)","highlightColor":"rgba(255,255,255,0.15)","animation":"wave","animationDuration":1500,"gap":10,"paddingX":16,"paddingY":16,"borderRadius":4,"bgColor":"transparent","avatarSize":40,"avatarGap":12}
```

#### 加载动画 `spin`

- **分类**：基础组件
- **说明**：加载中动画，支持圆环/点阵/条形变体，可由接口探测驱动显隐
- **默认尺寸**：80 × 80
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| visibilityMode | 显隐模式 | select | 可直写 |  | 接口驱动：轮询下方接口，按结果自动显示/隐藏本组件 |
| bindUrl | 探测接口地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| bindMethod | 请求方式 | select | 可直写 |  |  |
| bindHeaders | 请求头(JSON) | text | 可直写 |  |  |
| bindBody | 请求体(JSON) | text | 可直写 |  |  |
| bindInterval | 轮询间隔(秒) | number | 可直写 |  | 0 = 仅探测一次，大于 0 则周期性刷新显隐状态 |
| bindAuthEnabled | 认证注入 | select | 可直写 | null | 与内容数据源同一口径：跟随站点全局 / 强制注入 / 公开接口明确不带 |
| hideOnError | 请求失败隐藏 | toggle | 可直写 | false | 开：探测失败时隐藏本组件；关：失败时继续显示 |
| variant | 变体 | select | 可直写 |  |  |
| tip | 提示文字 | text | 可直写 |  |  |
| tipPosition | 文字位置 | select | 可直写 |  |  |
| tipFontSize | 文字字号 | number | 可直写 | 13 |  |
| tipColor | 文字颜色 | color | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| customSize | 自定义尺寸(px) | number | 可直写 |  | 0 = 跟随尺寸档位 |
| color | 颜色 | color | 可直写 | "#2196F3" |  |
| speed | 速度(秒/圈) | number | 可直写 | 1 |  |
| strokeWidth | 描边宽(px) | number | 可直写 | 3 |  |
| gradientEnabled | 渐变 | toggle | 可直写 |  |  |
| gradientFrom | 渐变起点色 | color | 可直写 |  |  |
| gradientTo | 渐变终点色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"visibilityMode":"always","bindUrl":"","bindMethod":"GET","bindHeaders":"","bindBody":"","bindInterval":0,"bindAuthEnabled":null,"hideOnError":false,"variant":"circle","size":"medium","customSize":0,"color":"#2196F3","speed":1,"strokeWidth":3,"gradientEnabled":false,"gradientFrom":"#0D9488","gradientTo":"#0EA5E9","tip":"","tipPosition":"bottom","tipFontSize":13,"tipColor":"rgba(255,255,255,0.5)"}
```

#### 空态占位 `empty-state`

- **分类**：基础组件
- **说明**：无数据占位组件，支持预设图标、渐变光晕、操作按钮与判空驱动的显隐
- **默认尺寸**：320 × 240
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| visibilityMode | 显隐模式 | select | 可直写 |  | 接口驱动：轮询下方接口，按结果自动显示/隐藏本组件 |
| bindUrl | 探测接口地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| bindMethod | 请求方式 | select | 可直写 |  |  |
| bindHeaders | 请求头(JSON) | text | 可直写 |  |  |
| bindBody | 请求体(JSON) | text | 可直写 |  |  |
| bindInterval | 轮询间隔(秒) | number | 可直写 |  | 0 = 仅探测一次，大于 0 则周期性刷新显隐状态 |
| bindAuthEnabled | 认证注入 | select | 可直写 | null | 与内容数据源同一口径：跟随站点全局 / 强制注入 / 公开接口明确不带 |
| bindDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值用于判空，支持点路径；留空用整个响应 |
| emptyWhen | 判空规则 | select | 可直写 |  |  |
| showWhenEmpty | 空值显示 | toggle | 可直写 | true | 开：返回值算空则显示占位；关：算空则隐藏 |
| hideOnError | 请求失败隐藏 | toggle | 可直写 | true | 开：探测失败时隐藏占位；关：失败时继续显示 |
| icon | 图标 | text | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| description | 描述 | text | 可直写 |  |  |
| showButton | 显示按钮 | toggle | 可直写 |  |  |
| buttonAction | 按钮行为 | select | 可直写 |  |  |
| buttonText | 按钮文字 | text | 可直写 |  |  |
| buttonHref | 按钮链接 | text | 可直写 |  |  |
| buttonTarget | 链接打开方式 | select | 可直写 |  |  |
| iconSize | 图标尺寸 | number | 可直写 | 64 |  |
| iconColor | 图标颜色 | color | 可直写 |  |  |
| iconGradientEnabled | 光晕渐变 | toggle | 可直写 |  |  |
| iconGradientFrom | 光晕起点色 | color | 可直写 |  |  |
| iconGradientTo | 光晕终点色 | color | 可直写 |  |  |
| iconEntrance | 入场动画 | select | 可直写 |  |  |
| iconAnimation | 循环动画 | select | 可直写 |  |  |
| iconAnimDuration | 动画时长(ms) | number | 可直写 | 640 |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 | 16 |  |
| descColor | 描述颜色 | color | 可直写 |  |  |
| descFontSize | 描述字号 | number | 可直写 | 13 |  |
| descMaxWidth | 描述宽度(%) | number | 可直写 | 84 |  |
| buttonColor | 按钮文字色 | color | 可直写 |  |  |
| buttonBgColor | 按钮背景色 | color | 可直写 |  |  |
| buttonFontSize | 按钮字号 | number | 可直写 | 13 |  |
| bgColor | 背景色 | color | 可直写 | "transparent" |  |
| padding | 内边距(px) | number | 可直写 | 24 |  |
| gap | 间距(px) | number | 可直写 | 12 |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"visibilityMode":"always","bindUrl":"","bindMethod":"GET","bindHeaders":"","bindBody":"","bindInterval":0,"bindAuthEnabled":null,"bindDataPath":"","emptyWhen":"emptyValue","showWhenEmpty":true,"hideOnError":false,"preset":"custom","icon":"material:inbox","title":"暂无数据","description":"","showButton":false,"buttonAction":"link","buttonText":"刷新","buttonHref":"","buttonTarget":"_self","iconSize":64,"iconColor":"rgba(255,255,255,0.28)","iconGradientEnabled":false,"iconGradientFrom":"rgba(79,195,247,0.45)","iconGradientTo":"rgba(79,195,247,0.08)","iconEntrance":"none","iconAnimation":"none","iconAnimDuration":640,"titleColor":"rgba(255,255,255,0.62)","titleFontSize":16,"descColor":"rgba(255,255,255,0.42)","descFontSize":13,"descMaxWidth":84,"bgColor":"transparent","padding":24,"gap":12,"buttonColor":"#FF9800","buttonBgColor":"rgba(255,152,0,0.16)","buttonFontSize":13}
```

#### 头像 `avatar`

- **分类**：基础组件
- **说明**：身份头像组件：支持远程图片链接或 API 动态数据（可接入认证体系），图片/名称首字母/占位图标三级降级，登录态徽章
- **默认尺寸**：80 × 80
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| name | 名称 | text | 可直写 |  | 兜底名称：无图片或 API 未返回时显示首字符 |
| alt | 替代文字 | text | 可直写 |  | 无障碍描述，图片无法显示时展示 |
| sourceMode | 数据来源 | select | 可直写 |  | 直接图片：填写远程链接；API 数据：动态请求并勾选返回字段 |
| src | 远程图片链接 | text | 可直写 |  | 直接模式：填写远程图片地址（完整链接或相对路径） |
| apiUrl | API 地址 | text | 可直写 |  | API 模式：完整地址直连；相对路径自动拼接全局 baseUrl |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| authEnabled | 认证注入 | select | 可直写 | null | 开启后请求自动携带认证 Token，登录后获取用户数据 |
| apiDataPath | 数据路径 | text | 可直写 |  | 响应对象取值路径，留空取整个响应 |
| apiFieldPicker | 字段识别 | api-field-picker | 勿凭空构造 |  | 获取字段后自动识别图片与名称字段，勾选确认；也可手动填写 |
| sizeMode | 尺寸模式 | select | 可直写 |  | 铺满组件：头像随画布拖拽缩放；固定：使用下方固定像素 |
| size | 大小 | number | 可直写 |  |  |
| shape | 形状 | select | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| fontSize | 文字字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| objectFit | 图片填充 | select | 可直写 |  |  |
| badgeMode | 徽章模式 | select | 可直写 |  |  |
| badgeColor | 徽章颜色 | color | 可直写 |  |  |
| badgeSize | 徽章大小 | number | 可直写 |  |  |
| badgePosition | 徽章位置 | select | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"name":"A","alt":"","text":"","sourceMode":"direct","src":"","authEnabled":false,"apiUrl":"","apiMethod":"GET","apiDataPath":"","avatarField":"avatar","nameField":"name","bindMode":"none","syncWithLoginForm":true,"tokenKey":"auth_token","tokenStorage":"localStorage","sizeMode":"fill","size":48,"shape":"circle","bgColor":"rgba(255,152,0,0.15)","textColor":"#FF9800","fontSize":18,"fontWeight":"600","borderEnabled":false,"borderColor":"rgba(255,255,255,0.2)","borderWidth":2,"objectFit":"cover","badgeMode":"none","showBadge":false,"badgeColor":"#4CAF50","badgeSize":12,"badgePosition":"bottom-right"}
```

#### 返回顶部 `backtop`

- **分类**：基础组件
- **说明**：滚动返回顶部按钮，支持图标/滚动进度环/渐变光晕、固定或绝对定位、悬停动效、可绑定滚动容器
- **默认尺寸**：44 × 44
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| shape | 形状 | select | 可直写 |  |  |
| size | 按钮大小 | number | 可直写 |  |  |
| icon | 图标 | icon-picker | 照抄实例 |  | 留空使用默认向上箭头 |
| iconSize | 图标大小 | number | 可直写 |  |  |
| showText | 显示文字 | toggle | 可直写 |  |  |
| text | 文字内容 | text | 可直写 |  |  |
| textSize | 文字字号 | number | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| bgColorHover | 悬停背景色 | color | 可直写 |  |  |
| gradientEnabled | 渐变背景 | toggle | 可直写 |  | 用品牌青蓝渐变替代纯色背景，视觉更立体 |
| gradientFrom | 渐变起色 | color | 可直写 |  |  |
| gradientTo | 渐变止色 | color | 可直写 |  |  |
| iconColor | 图标颜色 | color | 可直写 |  |  |
| iconColorHover | 悬停图标色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderRadius | 圆角(圆角形状) | number | 可直写 |  |  |
| boxShadow | 阴影 | toggle | 可直写 |  |  |
| hoverScale | 悬停放大 | toggle | 可直写 |  | 开启后鼠标悬停时轻轻放大，增强点击反馈 |
| progressRing | 滚动进度环 | toggle | 可直写 |  | 在按钮外围绘制环形进度条，直观展示当前滚动进度 |
| ringColor | 进度环颜色 | color | 可直写 |  |  |
| ringWidth | 进度环宽度 | number | 可直写 |  |  |
| ringTrackColor | 进度环底色 | color | 可直写 |  |  |
| scrollTarget | 滚动容器(可选) | text | 可直写 |  | 回顶与进度环作用的滚动容器不是 window 时，填它的 CSS 选择器，如 #list |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shape":"circle","size":44,"icon":"","iconSize":24,"showText":false,"text":"顶部","textSize":11,"bgColor":"rgba(255,152,0,0.15)","bgColorHover":"rgba(255,152,0,0.25)","gradientEnabled":false,"gradientFrom":"rgba(13,148,136,0.85)","gradientTo":"rgba(14,165,233,0.9)","iconColor":"#FF9800","iconColorHover":"#ffffff","textColor":"#FF9800","borderEnabled":false,"borderColor":"rgba(255,152,0,0.3)","borderWidth":1,"borderRadius":50,"boxShadow":true,"hoverScale":true,"progressRing":false,"ringColor":"#FF9800","ringWidth":3,"ringTrackColor":"rgba(255,255,255,0.15)","scrollTarget":""}
```

#### 标签 `tag`

- **分类**：基础组件
- **说明**：标签组件：支持颜色预设/风格/尺寸/可关闭/图标，可绑定接口按返回值映射为状态色（红灯绿灯式）
- **默认尺寸**：80 × 26
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| text | 文字 | text | 可直写 |  |  |
| icon | 图标 | icon-picker | 照抄实例 |  |  |
| iconSize | 图标大小 | number | 可直写 |  |  |
| closable | 可关闭 | toggle | 可直写 |  |  |
| apiUrl | 状态接口地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 取值路径 | text | 可直写 |  | 从响应取此路径的值进行映射与判断，留空取整个响应 |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 = 仅拉取一次；旧键 bindInterval 自动兼容 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| dataMode | 数据模式 | select | 可直写 | "static" | 静态：固定文字与颜色；绑定接口：按接口返回值映射状态色（如 pending→警告、success→成功）。接口地址在右侧「API」标签页配置 |
| judgeMode | 判色方式 | select | 可直写 | "exact" | 精确值：返回某值时套用预设色；数值区间：按≥阈值从高到低匹配，适合红灯绿灯式指标（如温度、占比、电量） |
| valuePolicies | 值→状态映射 | list-editor | 写前读实例 |  | 接口返回该值时套用对应颜色预设；未命中则用「样式」组的「颜色预设」 |
| ↳ value | 返回值 | text | 可直写 | "" |  |
| ↳ preset | 状态色 | select | 可直写 | "success" |  |
| thresholds | 阈值→状态色 | list-editor | 写前读实例 |  | 从上到下依次判断「返回值 ≥ 阈值」：命中即套用预设；全部未命中则用「颜色预设」。例如 90→成功、60→警告、0→错误 |
| ↳ threshold | 阈值(≥) | number | 可直写 | 0 |  |
| ↳ preset | 状态色 | select | 可直写 | "success" |  |
| useValueAsText | 用返回值当文字 | toggle | 可直写 |  | 开启后把接口返回值直接作为标签文字显示 |
| emptyWhen | 判空规则 | select | 可直写 |  |  |
| showWhenEmpty | 空值显示 | toggle | 可直写 |  | 开：返回值算空则显示(保持静态外观)；关：算空则隐藏 |
| hideOnError | 请求失败隐藏 | toggle | 可直写 |  |  |
| showLoading | 加载态 | toggle | 可直写 | true | 首次请求期间显示灰色加载态，避免空白/闪烁 |
| bindTimeout | 请求超时(秒) | number | 可直写 |  | 0=不设超时；超过时限按请求失败处理 |
| errorPreset | 失败状态色 | select | 可直写 | "error" | 请求失败且未开启「请求失败隐藏」时套用的状态色 |
| colorPreset | 颜色预设 | select | 可直写 |  |  |
| variant | 风格 | select | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| customBg | 自定义背景 | color | 可直写 |  |  |
| customColor | 自定义文字色 | color | 可直写 |  |  |
| customBorder | 自定义描边色 | color | 可直写 |  | 仅描边风格生效；留空用预设描边色 |
| borderRadius | 圆角 | number | 可直写 |  |  |
| fontSize | 字号(0=自动) | number | 可直写 |  |  |
| fontWeight | 字重 | select | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"标签","colorPreset":"primary","variant":"light","size":"medium","closable":false,"icon":"","iconSize":14,"customBg":"","customColor":"","customBorder":"","borderRadius":4,"fontSize":0,"fontWeight":"normal","dataMode":"static","apiUrl":"","apiMethod":"GET","apiDataPath":"","apiInterval":0,"authEnabled":false,"judgeMode":"exact","valuePolicies":[],"thresholds":[],"useValueAsText":false,"emptyWhen":"emptyValue","showWhenEmpty":true,"hideOnError":false,"showLoading":true,"bindTimeout":0,"errorPreset":"error"}
```

#### 开关 `switch`

- **分类**：基础组件
- **说明**：控制型开关：接口轮询回读真实开/关状态，可点击翻转并派发「值变更」事件（事件面板绑「调用接口」下发命令）；填字段名可参与表单提交
- **默认尺寸**：200 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataMode | 数据模式 | select | 可直写 | "static" | 静态：固定状态；绑定接口：轮询接口回读真实开/关（接口地址在右侧「API」标签页配置）。开启交互时，点击乐观翻转、下一次轮询自动校正 |
| interactive | 可点击 | toggle | 可直写 | true | 开：点击翻转状态并派发「值变更」事件（事件面板可绑「调用接口」下发开/关命令）；关：只读纯展示 |
| onValue | 「开」期望值 | text | 可直写 |  | 接口返回该值（不区分大小写）视为开；留空用内置词表（on/open/运行/在线…） |
| offValue | 「关」期望值 | text | 可直写 |  | 接口返回该值视为关；留空用内置词表（off/停止/离线…） |
| apiUrl | 状态接口地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取，不轮询 |
| apiDataPath | 取值路径 | text | 可直写 |  | 从响应取此路径的值判定开/关，留空取整个响应 |
| authEnabled | 认证注入 | select | 可直写 | null | 开启后自动从认证组件读取 Token 并注入 Authorization header |
| label | 标签文字 | text | 可直写 |  |  |
| checked | 默认状态为开 | toggle | 可直写 |  |  |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| fieldName | 字段名 | text | 可直写 |  | 填写后该开关参与表单容器提交（提交布尔值 true/false）；留空则为纯控制开关 |
| required | 必填 | toggle | 可直写 |  | 开启后必须打开开关才能提交（提交时统一拦截并提示） |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| helperText | 帮助文字 | text | 可直写 |  | 开关下方常驻说明文字，校验出错时让位于错误提示 |
| disabled | 禁用 | toggle | 可直写 |  | 灰显且不可点击；表单提交时跳过该字段 |
| textColor | 文字颜色 | color | 可直写 |  |  |
| accentColor | 开启颜色 | color | 可直写 |  | 开启时滑块与轨道的颜色 |
| fontSize | 字号 | number | 可直写 |  |  |
| trackOffColor | 关闭轨道色 | color | 可直写 |  |  |
| trackOffOpacity | 关闭轨道透明度 | slider | 可直写 |  |  |
| trackOnOpacity | 开启轨道透明度 | slider | 可直写 |  |  |
| thumbOffColor | 关闭滑块色 | color | 可直写 |  |  |
| bgColor | 底色 | color | 可直写 |  | 留空为透明；底色挂在缩放内层，会随拖动框一起放大缩小 |
| borderColor | 边框色 | color | 可直写 |  | 留空无边框；配合下方圆角使用 |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 | 0 | 面板值 × 10 = 实际像素（与表单组其它控件同一口径）；需设置底色或边框后才可见 |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| opacity | 不透明度 | slider | 可直写 | 1 |  |
| fontWeight | 标签字重 | select | 可直写 | 400 |  |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：内容按设计基准等比放大/缩小并居中（保持比例、不拉伸变形），拖动框连续改变尺寸时实时跟随；关：始终按原始尺寸显示 |
| align | 水平对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的水平位置 |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的垂直位置；默认居中 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`input`、`change`、`focus`、`blur`、`keyup`
**动作**：无

**默认配置（defaultConfig）**

```json
{"label":"设备电源","checked":false,"labelPlacement":"right","size":"medium","interactive":true,"onValue":"","offValue":"","fieldName":"","required":false,"validateMessage":"","errorColor":"#f44336","helperText":"","disabled":false,"textColor":"#333333","accentColor":"#1976d2","fontSize":14,"scaleFit":true,"align":"center","vAlign":"center","dataMode":"static","apiUrl":"","apiPath":"","apiMethod":"GET","apiInterval":0,"apiDataPath":"","apiHeaders":"","apiBody":"","authEnabled":false}
```

#### 徽标 `badge`

- **分类**：基础组件
- **说明**：数字/文字/圆点徽标，支持四角定位、独立显示、边框
- **默认尺寸**：80 × 30
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| variant | 类型 | select | 可直写 |  |  |
| content | 内容 | text | 可直写 |  |  |
| max | 最大值 | number | 可直写 |  |  |
| position | 位置 | select | 可直写 |  |  |
| triggerText | 触发文字 | text | 可直写 |  |  |
| color | 徽标色 | color | 可直写 |  |  |
| gradientEnabled | 渐变 | toggle | 可直写 |  |  |
| gradientFrom | 渐变起色 | color | 可直写 |  |  |
| gradientTo | 渐变止色 | color | 可直写 |  |  |
| textColor | 文字色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| dotSize | 圆点大小 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| minWidth | 最小宽度 | number | 可直写 |  |  |
| height | 高度 | number | 可直写 |  |  |
| padding | 内边距 | number | 可直写 |  |  |
| showBorder | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| offsetX | 水平偏移 | number | 可直写 |  |  |
| offsetY | 垂直偏移 | number | 可直写 |  |  |
| triggerColor | 触发文字色 | color | 可直写 |  |  |
| triggerFontSize | 触发文字字号 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"content":"5","variant":"number","position":"top-right","color":"#F44336","gradientEnabled":false,"gradientFrom":"#0D9488","gradientTo":"#0EA5E9","textColor":"#ffffff","fontSize":11,"dotSize":8,"borderRadius":10,"minWidth":16,"height":16,"padding":2,"showBorder":false,"borderColor":"#ffffff","borderWidth":2,"max":99,"offsetX":0,"offsetY":0,"triggerText":"消息","triggerColor":"rgba(255,255,255,0.7)","triggerFontSize":14}
```

#### 链接按钮 `link-button`

- **分类**：基础组件
- **说明**：导航型按钮（是链接不是表单控件）：四种风格变体 + 渐变底 + 新窗口打开 + 悬浮上浮/辉光；整块可点，href 原样保留
- **默认尺寸**：168 × 48
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| text | 按钮文字 | text | 可直写 |  |  |
| link | 跳转链接 | text | 可直写 |  | 链接类型=站内页面时填视图 id（如 view_home）；外部链接填完整地址或站内路径；锚点填元素 id；留空 = 不可点（纯外观） |
| linkType | 链接类型 | select | 可直写 |  | 站内页面 = 点击切换到目标视图（与导航栏同机制）；反推站内 CTA 自动落此类型 |
| sourceUrl | 源站 URL | text | 可直写 |  | 反推保留的原始站内地址；目标视图未生成时发布端回退到此地址 |
| linkTarget | 打开方式 | select | 可直写 |  |  |
| variant | 风格 | select | 可直写 |  |  |
| customBg | 自定义底色 | color | 可直写 |  | 留空用风格预设底 |
| customColor | 文字色 | color | 可直写 |  | 留空用风格预设文字色 |
| gradientEnabled | 渐变底 | toggle | 可直写 |  |  |
| gradientFrom | 渐变起色 | color | 可直写 |  |  |
| gradientTo | 渐变止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| radius | 圆角 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 字重 | select | 可直写 |  |  |
| borderColor | 描边颜色 | color | 可直写 |  | 描边风格默认用色；其余风格可不填 |
| borderWidth | 描边粗细 | number | 可直写 |  |  |
| textAlign | 画布内位置 | select | 可直写 |  |  |
| hoverEffect | 悬停效果 | select | 可直写 |  | 内容站惯例：悬停上浮/辉光；发布产物带 CSS transition，编辑画布内不响应。源站仅换底色时选「无」并填下方悬停颜色 |
| hoverBgColor | 悬停底色 | color | 可直写 |  | 留空 = 悬停不换底色 |
| hoverBorderColor | 悬停描边色 | color | 可直写 |  | 留空 = 悬停不换描边色 |
| hoverTextColor | 悬停文字色 | color | 可直写 |  | 留空 = 悬停不换文字色 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"开始了解","link":"","linkType":"url","sourceUrl":"","linkTarget":"_self","variant":"primary","customBg":"","customColor":"","gradientEnabled":false,"gradientFrom":"#fbbf24","gradientTo":"#ef9f27","gradientDirection":"135deg","radius":12,"paddingX":28,"paddingY":14,"fontSize":16,"fontWeight":"600","borderColor":"rgba(255,255,255,0.28)","borderWidth":1,"hoverEffect":"liftGlow","hoverBgColor":"","hoverBorderColor":"","hoverTextColor":"","textAlign":"center"}
```

#### 主视觉段 `hero-band`

- **分类**：基础组件
- **说明**：内容站首屏主视觉：徽章胶囊 + 渐变字标题 + 副标题 + 描述 + CTA 按钮组（每钮带链接/打开方式，无链不可点），通栏色带可透出页面背景
- **默认尺寸**：1440 × 560
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| badgeText | 徽章文字 | text | 可直写 |  | 标题上方的小胶囊（emoji 直接打进文字即可）；留空 = 不渲染 |
| title | 主标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 主标题字号 | number | 可直写 |  |  |
| subtitle | 副标题 | text | 可直写 |  | 留空 = 不渲染 |
| subtitleFontSize | 副标题字号 | number | 可直写 |  |  |
| description | 描述 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| descriptionFontSize | 描述字号 | number | 可直写 |  |  |
| gradientEnabled | 标题渐变字 | toggle | 可直写 |  |  |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| ctaItems | CTA 按钮组 | list-editor | 写前读实例 |  | 每钮 = 一枚内嵌 link-button（外观共用刀 107 裁决，链接契约逐字同名）；渐变底暂未开放，需要时改用独立 link-button 件 |
| ↳ text | 按钮文字 | text | 可直写 | "按钮" |  |
| ↳ link | 跳转链接 | text | 可直写 | "" | 站内页填路径（如 /projects）；外链填完整地址；留空 = 该钮不可点（诚实外观） |
| ↳ linkTarget | 打开方式 | select | 可直写 | "_self" |  |
| ↳ linkType | 链接类型 | select | 可直写 | "url" |  |
| ↳ sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| ↳ variant | 风格 | select | 可直写 | "primary" |  |
| ctaGap | 按钮间距 | number | 可直写 |  |  |
| ctaHoverEffect | 按钮悬停 | select | 可直写 |  | 发布产物带 CSS 类规则（同 link-button 口径）；编辑画布内不响应 |
| titleColor | 主标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading)；开启渐变字时本项不参与 |
| subtitleColor | 副标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| descriptionColor | 描述色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-muted) |
| bgKind | 背景 | select | 可直写 |  | 参考站 hero 常直接坐在页面级深色渐变底上（主题背景层负责），band 本身默认无底 |
| bgColor | 色带底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface) |
| align | 内容对齐 | select | 可直写 |  |  |
| contentMaxWidth | 内容限宽 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| radius | 色带圆角 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"badgeText":"","title":"把创意做成产品","titleFontSize":48,"subtitleFontSize":20,"subtitle":"一句话讲清这个产品是什么","description":"两到三行描述：给谁用、解决什么、凭什么不一样。","descriptionFontSize":15,"gradientEnabled":false,"gradientFrom":"#fbbf24","gradientTo":"#ef9f27","gradientDirection":"to-right","titleColor":"","subtitleColor":"","descriptionColor":"","ctaItems":[{"text":"开始了解","link":"","linkTarget":"_self","variant":"primary"},{"text":"查看项目","link":"","linkTarget":"_self","variant":"outline"}],"ctaGap":16,"ctaHoverEffect":"liftGlow","bgKind":"none","bgColor":"","align":"center","contentMaxWidth":1120,"paddingY":96,"paddingX":48,"radius":0}
```

#### 通栏版式段 `section-band`

- **分类**：基础组件
- **说明**：内容站通栏区块骨架：色带背景 + 内容居中限宽 + 标题/引导语槽（标题可渐变字、色带可留空随主题令牌）
- **默认尺寸**：1440 × 420
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| lead | 引导语 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| leadFontSize | 引导语字号 | number | 可直写 |  |  |
| gradientEnabled | 标题渐变字 | toggle | 可直写 |  |  |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading)；开启渐变字时本项不参与 |
| leadColor | 引导语色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| bgKind | 背景 | select | 可直写 |  | 渐变底本刀不立词：等反推真机撞到局部渐变色带再裁词表（对账 r224） |
| bgColor | 色带底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5) |
| dividerEnabled | 底部分隔线 | toggle | 可直写 |  |  |
| dividerColor | 分隔线色 | color | 可直写 |  | 留空随主题令牌 var(--wc-border) |
| align | 内容对齐 | select | 可直写 |  |  |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | band 通栏、内容居中限宽（参考站 860~1000px 惯例） |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| radius | 色带圆角 | number | 可直写 |  | 0 = 直角通栏；>0 = 半透明面板感 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"版块标题","lead":"一段引导语，说明这个版块讲什么。","titleFontSize":30,"leadFontSize":15,"gradientEnabled":false,"gradientFrom":"#fbbf24","gradientTo":"#ef9f27","gradientDirection":"to-right","titleColor":"","leadColor":"","bgKind":"color","bgColor":"","dividerEnabled":false,"dividerColor":"","align":"center","contentMaxWidth":1000,"paddingY":72,"paddingX":48,"radius":0}
```

#### 内容卡网格 `feature-cards`

- **分类**：基础组件
- **说明**：内容站特性/价值/定价卡网格：标题引导语槽 + 数据驱动卡片阵列（每卡 emoji 图标/标题/描述，整卡可点带链接/打开方式，无链不可点），auto-fit 响应网格或定列
- **默认尺寸**：1440 × 520
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| lead | 引导语 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| leadFontSize | 引导语字号 | number | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading) |
| leadColor | 引导语色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| items | 卡片条目 | list-editor | 写前读实例 |  | 每卡 = icon+标题+描述，整卡可点（链接契约与 image/hero-band 逐字同名）；逐卡徽标/CTA 暂未开放（撞了再立词） |
| ↳ icon | 图标（emoji） | text | 可直写 | "" | emoji 或单字符直接填入（如 🚀）；留空 = 不出图标槽 |
| ↳ title | 卡片标题 | text | 可直写 | "特性" | 留空 = 该条整张卡不渲染（幽灵卡 = 假占位，诚实丢弃） |
| ↳ desc | 描述 | textarea | 可直写 | "" | 留空 = 不渲染描述槽；换行按原样呈现 |
| ↳ link | 跳转链接 | text | 可直写 | "" | 留空 = 整卡不可点；链接类型=站内页面时填视图 id（如 view_home） |
| ↳ linkType | 链接类型 | select | 可直写 | "url" | 与 container / link-button / 导航栏同词汇；站内页面由发布端解析成真实视图文件 |
| ↳ linkTarget | 打开方式 | select | 可直写 | "_self" | 新窗口必带 rel=noopener noreferrer |
| ↳ sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| columnMode | 列模式 | select | 可直写 |  | 自动适配 = 参考站 auto-fit minmax 响应网格（按卡最小宽折行）；固定列数 = 定价三列类惯例 |
| columns | 列数 | number | 可直写 |  |  |
| cardMinWidth | 卡最小宽 | number | 可直写 |  | 参考站 minmax(260px,1fr) 惯例；容器越宽列自动越多 |
| gap | 卡片间距 | number | 可直写 |  |  |
| align | 标题对齐 | select | 可直写 |  | 标题/引导语位置（卡片内容随其继承） |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | 与 section-band 同尺：通栏摆放、内容居中限宽 |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| cardBg | 卡片底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透面板感可填 rgba(…,0.5) |
| cardRadius | 卡片圆角 | number | 可直写 |  |  |
| cardPadding | 卡片内边距 | number | 可直写 |  |  |
| cardBorderColor | 卡片描边色 | color | 可直写 |  | 留空随主题令牌 var(--wc-border) |
| cardBorderWidth | 卡片描边宽 | number | 可直写 |  | 0 = 不画描边 |
| cardHoverEffect | 卡片悬停 | select | 可直写 |  | 发布产物带 CSS 类规则（同 link-button 词表与出码口径）；编辑画布内不响应 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"我们能做什么","titleFontSize":30,"lead":"一句话说明这组卡片讲什么。","leadFontSize":15,"titleColor":"","leadColor":"","align":"center","contentMaxWidth":1000,"paddingY":24,"paddingX":24,"columnMode":"auto","columns":3,"cardMinWidth":260,"gap":20,"cardBg":"","cardRadius":16,"cardPadding":20,"cardBorderColor":"","cardBorderWidth":1,"cardHoverEffect":"liftGlow","items":[{"icon":"⚡","title":"快速起步","desc":"模板与素材库让想法在几分钟内变成页面。","link":"","linkTarget":"_self","linkType":"url","sourceUrl":""},{"icon":"🧩","title":"模块化区块","desc":"区块即积木：每块可独立编辑、复用与发布。","link":"","linkTarget":"_self","linkType":"url","sourceUrl":""},{"icon":"🚀","title":"一键发布","desc":"生成静态产物，可部署到任意托管环境。","link":"","linkTarget":"_self","linkType":"url","sourceUrl":""}]}
```

#### 站点页脚 `site-footer`

- **分类**：基础组件
- **说明**：内容站页脚：品牌名 + 分栏链接（行×列结构：每列有列标题，列下挂各自的链接行，每行带跳转/打开方式，无链诚实不可点）+ 版权行，通栏色带随主题令牌。【层级样式】列=分类、行=子项：组件级 groupFontSize/groupFontWeight/groupColor 定基调，列/行条目可逐条覆盖（fontSize/fontWeight/color，0/空 = 继承上级）—— 拉开分类与子项的视觉层级。【选型引导】只要做站点页脚/底部版权栏/© 版权信息，一律用本组件（把文案填 copyright/band 键），不要用 text 手写版权行——用 text 拼的页脚坐标各异、三视图对不齐、长页会跑中间。【贴底】本组件恒定贴页面最底部、不覆盖上方内容（页面高度自动为页脚让位），reveal 控制展示方式：always 常驻 / hover 悬浮弹出 / on-scroll 滚动到底显示；hover/on-scroll 收起后只保留一条窄条，显示什么由 peekMode 自由选择（版权行文字 / 链接条目任选一条 / 空白）、水平位置由 peekAlign 左/中/右动态调；展开态内容超出组件盒时可在页脚上滚动鼠标查看全量（overflow-y:auto，不写死裁切）；位置由 bottom:0 语义决定、不可拖动，无需设置 y 坐标。
- **默认尺寸**：1440 × 320
- **能力**：resizable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| brand | 品牌名 | text | 可直写 |  | 留空 = 不渲染品牌行；logo 图像槽暂未开放（撞了再立词，画布可单摆 image 件） |
| brandFontSize | 品牌字号 | number | 可直写 |  | 品牌名文字大小（12–40，默认 17） |
| brandFontWeight | 品牌字重 | select | 可直写 | "800" | 品牌名的字重，默认 800 特粗（品牌语义） |
| brandColor | 品牌颜色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading) |
| copyrightFontSize | 版权字号 | number | 可直写 |  | 版权行（及收起窄条）文字大小（10–24，默认 12） |
| copyrightColor | 版权颜色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-muted)（弱化灰） |
| columns | 链接条目 | list-editor | 写前读实例 |  | 按列组织：每列有列标题，列下挂各自的链接行；发布端按列分栏渲染 |
| ↳ title | 列标题 | text | 可直写 | "" | 这一栏的标题（如「产品」「资源」）；发布端按列分栏渲染，同列链接共享此标题 |
| ↳ icon | 列图标 | icon-picker | 照抄实例 | "" | 列标题前的小图标（可选）；留空 = 不显示 |
| ↳ iconSize | 图标尺寸 | number | 可直写 | 0 | 列标题图标尺寸（12–48）；0 = 跟随「图标尺寸」组件属性（默认 16） |
| ↳ fontSize | 列标题字号 | number | 可直写 | 0 | 列标题（分类名）字号，与链接行区分层级；0 = 跟随「列标题字号」组件属性（默认 13） |
| ↳ fontWeight | 列标题字重 | select | 可直写 | "0" | 列标题（分类名）的字重，与链接行拉开层级；0 = 跟随「列标题字重」组件属性（默认 700 加粗） |
| ↳ color | 列标题颜色 | color | 可直写 | "" | 留空 = 跟随「列标题颜色」组件属性（默认随主题令牌）；链接行默认弱化灰 —— 选更深/更亮的色可拉开层级 |
| ↳ links | 本列链接 | list-editor | 写前读实例 |  | 这一列下的链接行（每行：图标 + 文字 + 跳转 + 打开方式） |
| ↳ ↳ text | 链接文字 | text | 可直写 | "链接" | 留空 = 该行整行不渲染（幽灵链接 = 假可点，诚实丢弃） |
| ↳ ↳ icon | 图标 | icon-picker | 照抄实例 | "" | 链接文字前的小图标（可选）；留空 = 不显示 |
| ↳ ↳ iconSize | 图标尺寸 | number | 可直写 | 0 | 这一行图标的尺寸（12–48）；0 = 跟随「图标尺寸」组件属性（默认 16） |
| ↳ ↳ fontSize | 文字大小 | number | 可直写 | 0 | 这一行的字号；0 = 默认 13px —— 行是分类下的子项，通常不大于列标题 |
| ↳ ↳ fontWeight | 文字字重 | select | 可直写 | "0" | 这一行的字重；0 = 默认常规（400）—— 行是分类下的子项，通常不比列标题粗 |
| ↳ ↳ color | 文字颜色 | color | 可直写 | "" | 留空 = 默认弱化灰（随主题令牌）；逐行可覆盖 |
| ↳ ↳ link | 跳转链接 | text | 可直写 | "" | 站内页填路径（如 /about）；外链填完整地址；留空 = 该行不可点（诚实外观） |
| ↳ ↳ linkTarget | 打开方式 | select | 可直写 | "_self" |  |
| ↳ ↳ linkType | 链接类型 | select | 可直写 | "url" |  |
| ↳ ↳ sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| copyright | 版权行 | text | 可直写 |  | 留空 = 不渲染版权行 |
| bgKind | 背景 | select | 可直写 |  | 渐变底不立词（刀 B 同判据：页面级渐变归主题背景层） |
| bgColor | 色带底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5) |
| topBorderColor | 顶分隔线色 | color | 可直写 |  | 留空随主题令牌 var(--wc-border) |
| topBorderWidth | 顶分隔线宽 | number | 可直写 |  | 0 = 不画顶分隔线 |
| align | 内容对齐 | select | 可直写 |  | 品牌行/版权行的水平位置；链接列内文字恒左排（页脚惯例） |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | 与 section-band 同尺：通栏摆放、内容居中限宽 |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| groupFontSize | 列标题字号 | number | 可直写 |  | 列标题（分类名，如「产品」「资源」）的字号；链接行恒为 13px —— 拉大即可与子项拉开层级 |
| groupFontWeight | 列标题字重 | select | 可直写 | "700" | 列标题（分类名）的字重，与链接行拉开层级；默认 700 加粗（分类语义），链接行默认常规 400 |
| groupColor | 列标题颜色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body)；链接行用弱化灰（var(--wc-text-muted)）—— 选更深/更亮的色可与子项区分 |
| iconSize | 图标尺寸 | number | 可直写 |  | 列头/链接行小图标的统一尺寸（12–48，默认 16）；列/行条目 iconSize 可逐条覆盖 |
| copyrightGap | 版权行间距 | number | 可直写 |  | 版权行（常驻底部）与上方最后一行链接的距离；高度自适应会跟随此间距，不会挨在一起（默认 14） |
| columnMode | 分栏模式 | select | 可直写 |  | auto = 按内容自动折行（页脚惯例）；fixed = 固定列数（定价三列类惯例），列数由「分栏列数」决定 |
| columnCount | 分栏列数 | number | 可直写 | 3 | 分栏模式=固定列数时生效（1–8） |
| columnGap | 列间距 | number | 可直写 |  | 链接列与列之间的水平间距（4–96，默认 24） |
| linkGap | 行间距 | number | 可直写 |  | 列内链接行与行的垂直间距（2–48，默认 8） |
| reveal | 展示方式 | select | 可直写 |  | 页脚恒定贴页面最底部、不随其它区域高度偏移。always=常驻；hover=收成窄条移入展开；on-scroll=滚到页底才展开 |
| peekMode | 收起后显示内容 | select | 可直写 |  | 鼠标移开后页脚收成一条窄条，保留的那一行显示什么：版权行文字 / 从链接条目里选一条 / 空白。仅 hover 与 on-scroll 生效（always 常驻不收起） |
| peekLinkIndex | 收起后显示第几条链接 | number | 可直写 |  | 收起后显示内容=链接条目时生效：取全部列展开后的链接行序（第 0 列自上而下，再第 1 列…，从 0 开始数）；越界或该行无文字时回退显示版权行 |
| peekAlign | 版权行对齐（收起后） | select | 可直写 |  | 收起后窄条里版权行（或所选链接）文字的水平位置：左/中/右动态可调，不写死 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"brand":"站点品牌","copyright":"© 2026 站点品牌. 保留所有权利。","columns":[{"title":"产品","links":[{"text":"功能概览","link":"/features","linkType":"url","linkTarget":"_self","sourceUrl":""},{"text":"定价","link":"/pricing","linkType":"url","linkTarget":"_self","sourceUrl":""}]},{"title":"资源","links":[{"text":"文档","link":"/docs","linkType":"url","linkTarget":"_self","sourceUrl":""},{"text":"博客","link":"/blog","linkType":"url","linkTarget":"_blank","sourceUrl":""}]}],"bgKind":"color","bgColor":"","topBorderColor":"","topBorderWidth":1,"align":"left","contentMaxWidth":1000,"paddingY":48,"paddingX":48,"groupFontSize":13,"groupFontWeight":700,"groupColor":"","iconSize":16,"brandFontSize":17,"brandFontWeight":800,"brandColor":"","copyrightFontSize":12,"copyrightColor":"","columnMode":"auto","columnCount":3,"columnGap":24,"linkGap":8,"copyrightGap":14,"reveal":"always","peekMode":"copyright","peekLinkIndex":0,"peekAlign":"center"}
```

#### 数据统计带 `stat-band`

- **分类**：基础组件
- **说明**：营销站数据统计带：通栏色带 + 标题/引导语槽 + 数字阵列（每格 = 数字原文 + 标签，空数字条目诚实不渲染；版式随主题令牌，与 section-band/site-footer 同尺同名）
- **默认尺寸**：1440 × 320
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| lead | 引导语 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| leadFontSize | 引导语字号 | number | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading) |
| leadColor | 引导语色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| items | 统计条目 | list-editor | 写前读实例 |  | 每格 = 数字 + 标签，宽度自适应排带（窄屏自动折行）；数字滚动动画暂未立词（countUp 属运行时动画面，撞了再开键） |
| ↳ value | 数字 | text | 可直写 | "100+" | 原文直出（如 99.9% / 10W+ / $5M，单位量级随原文）；留空 = 该条整格不渲染（幽灵统计 = 假数字，诚实丢弃） |
| ↳ label | 标签 | text | 可直写 | "统计标签" | 数字下方的说明文字；留空 = 不渲染标签行（数字仍在） |
| bgKind | 背景 | select | 可直写 |  | 渐变底不立词（刀 B 同判据：页面级渐变归主题背景层） |
| bgColor | 色带底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5) |
| align | 内容对齐 | select | 可直写 |  | 标题/引导语的水平位置；数字格内容恒居中（数据带惯例，随 shared 口径） |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | 与 section-band 同尺：通栏摆放、内容居中限宽 |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"用数字说话","titleFontSize":30,"lead":"一组关键数据，一眼建立信任。","leadFontSize":15,"titleColor":"","leadColor":"","items":[{"value":"120+","label":"服务客户"},{"value":"99.9%","label":"在线可用性"},{"value":"10W+","label":"累计请求"},{"value":"24h","label":"响应承诺"}],"bgKind":"color","bgColor":"","align":"center","contentMaxWidth":1000,"paddingY":56,"paddingX":48}
```

#### 品牌跑马灯 `logo-marquee`

- **分类**：基础组件
- **说明**：营销站客户/合作伙伴 logo 跑马灯：通栏色带 + 标题/引导语槽 + logo 无缝循环带（每格 = 品牌名 + 图片路径，无图落文字 wordmark，可点带链接/打开方式，无链不可点）；纯 CSS 动画，悬停可暂停
- **默认尺寸**：1440 × 340
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| lead | 引导语 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| leadFontSize | 引导语字号 | number | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading) |
| leadColor | 引导语色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| items | 品牌条目 | list-editor | 写前读实例 |  | 每格 = logo 图（或品牌名 wordmark），可点带链接（契约与 image/hero-band/feature-cards 逐字同名）；带尾自动接一份无缝循环，不占配置 |
| ↳ name | 品牌名 | text | 可直写 | "品牌" | 无图时作为文字 wordmark 呈现；有图时作为 alt；与图片路径双空 = 该条整格不渲染（幽灵 logo = 假占位，诚实丢弃） |
| ↳ source | 图片路径 | text | 可直写 | "" | 与图片件 source 同口径：媒体库路径（media/…）或完整 URL；留空 = 该格落文字 wordmark |
| ↳ link | 跳转链接 | text | 可直写 | "" | 站内页填路径（如 /partners）；外链填完整地址；留空 = 该格不可点（诚实外观） |
| ↳ linkTarget | 打开方式 | select | 可直写 | "_self" |  |
| ↳ linkType | 链接类型 | select | 可直写 | "url" |  |
| ↳ sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| direction | 滚动方向 | select | 可直写 |  | 右滚 = 同一份 @keyframes 倒放（animation-direction:reverse），零第二套动画 |
| duration | 循环时长（秒） | number | 可直写 |  | 走完一整份 logo 带的时长；越小越快，30 = 合作带惯例节奏 |
| gap | logo 间距 | number | 可直写 |  | 落格右外边距（无缝循环的数学前提：轨道总宽恰为两份拷贝） |
| logoHeight | logo 高度 | number | 可直写 |  | 全带恒定高、宽按比例（合作墙单尺惯例）；wordmark 文字格不受影响 |
| pauseOnHover | 悬停暂停 | toggle | 可直写 |  | 鼠标移入暂停（带链接时点得到的前提）；发布产物同款类规则 |
| bgKind | 背景 | select | 可直写 |  | 渐变底不立词（刀 B 同判据：页面级渐变归主题背景层） |
| bgColor | 色带底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5) |
| align | 内容对齐 | select | 可直写 |  | 标题/引导语的水平位置；跑马灯带随内容限宽满铺 |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | 与 section-band 同尺：通栏摆放、内容居中限宽（跑马灯视口在限宽内） |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"合作伙伴","titleFontSize":30,"lead":"","leadFontSize":15,"titleColor":"","leadColor":"","items":[{"name":"品牌 A","source":"","link":"","linkTarget":"_self"},{"name":"品牌 B","source":"","link":"","linkTarget":"_self"},{"name":"品牌 C","source":"","link":"","linkTarget":"_self"},{"name":"品牌 D","source":"","link":"","linkTarget":"_self"},{"name":"品牌 E","source":"","link":"","linkTarget":"_self"}],"direction":"left","duration":30,"gap":48,"logoHeight":44,"pauseOnHover":true,"bgKind":"color","bgColor":"","align":"center","contentMaxWidth":1000,"paddingY":48,"paddingX":48}
```

#### 客户证言墙 `testimonial-wall`

- **分类**：基础组件
- **说明**：营销站客户证言墙：通栏色带 + 标题/引导语槽 + 证言卡阵列（每卡 = 引文 + 署名者姓名/身份/头像，空引文条目诚实不渲染；版式随主题令牌，与 section-band/stat-band 同尺同名）
- **默认尺寸**：1440 × 420
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| lead | 引导语 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| leadFontSize | 引导语字号 | number | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading) |
| leadColor | 引导语色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| items | 证言条目 | list-editor | 写前读实例 |  | 每卡 = 引文 + 头像/署名（格内恒左排，卡宽自适应排墙、窄屏自动折行）；星级评分暂未立词（form-rate 刻度词表，撞了再裁） |
| ↳ text | 引文 | text | 可直写 | "这里是客户的评价原文。" | 评价正文（换行按原样呈现）；留空 = 该条整卡不渲染（幽灵证言 = 假卡，诚实丢弃） |
| ↳ name | 姓名 | text | 可直写 | "署名" | 署名者姓名，引文下方；留空 = 不出姓名行 |
| ↳ role | 身份 | text | 可直写 | "" | 署名者身份/职务/公司（如「某科技公司 · 架构师」）；留空 = 不出身份行 |
| ↳ source | 头像路径 | text | 可直写 | "" | 与图片件 source 同口径：媒体库路径（media/…）或完整 URL；留空 = 不画头像（不造首字母占位盘） |
| bgKind | 背景 | select | 可直写 |  | 渐变底不立词（刀 B 同判据：页面级渐变归主题背景层） |
| bgColor | 色带底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5) |
| align | 内容对齐 | select | 可直写 |  | 标题/引导语的水平位置；证言卡内恒左排（长文阅读方向，随 shared 口径） |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | 与 section-band 同尺：通栏摆放、内容居中限宽 |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"客户心声","titleFontSize":30,"lead":"","leadFontSize":15,"titleColor":"","leadColor":"","items":[{"text":"从接入到上线只用了一个下午，默认值和文档都很诚实，没踩到坑。","name":"王工","role":"某科技公司 · 架构师","source":""},{"text":"数据带和页脚一次就搭出来了，省掉一整天的排版返工。","name":"李小姐","role":"电商运营负责人","source":""},{"text":"遇到问题在对话里提一句就改好了，像随叫随到的前端。","name":"Kevin","role":"独立开发者","source":""}],"bgKind":"color","bgColor":"","align":"center","contentMaxWidth":1000,"paddingY":64,"paddingX":48}
```

#### 文章列表卡 `article-list-card`

- **分类**：基础组件
- **说明**：内容站博客/资讯文章列表：标题引导语槽 + 数据驱动文章卡阵列（每卡 标题/摘要/日期/标签，整卡可点带链接/打开方式，无链不可点），auto-fit 响应网格或定列
- **默认尺寸**：1440 × 520
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| lead | 引导语 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| leadFontSize | 引导语字号 | number | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading) |
| leadColor | 引导语色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| items | 文章条目 | list-editor | 写前读实例 |  | 每卡 = 标题+摘要+标签/日期行，整卡可点（链接契约与 image/hero-band/feature-cards 逐字同名）；卡面图/多标签形态暂未开放（撞了再立词） |
| ↳ title | 文章标题 | text | 可直写 | "文章标题" | 留空 = 该条整张卡不渲染（幽灵卡 = 假入口，诚实丢弃） |
| ↳ excerpt | 摘要 | textarea | 可直写 | "" | 留空 = 不渲染摘要段；换行按原样呈现 |
| ↳ date | 日期 | text | 可直写 | "" | 文字原文直出（如 2026-11-03 / 3天前）；留空 = 不显示 |
| ↳ tag | 标签 | text | 可直写 | "" | 分类/标签文字（单段）；留空 = 不显示；胶囊形态暂未开放（撞了再立词） |
| ↳ link | 跳转链接 | text | 可直写 | "" | 留空 = 整卡不可点；链接类型=站内页面时填视图 id（如 view_home） |
| ↳ linkType | 链接类型 | select | 可直写 | "url" | 与 container / link-button / 导航栏同词汇；站内页面由发布端解析成真实视图文件 |
| ↳ linkTarget | 打开方式 | select | 可直写 | "_self" | 新窗口必带 rel=noopener noreferrer |
| ↳ sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| columnMode | 列模式 | select | 可直写 |  | 自动适配 = auto-fit minmax 响应网格（按卡最小宽折行）；固定列数 = 三列资讯墙类惯例 |
| columns | 列数 | number | 可直写 |  |  |
| cardMinWidth | 卡最小宽 | number | 可直写 |  | 与 feature-cards 同尺 minmax(260px,1fr)；容器越宽列自动越多 |
| gap | 卡片间距 | number | 可直写 |  |  |
| align | 标题对齐 | select | 可直写 |  | 标题/引导语位置（卡内文字恒左排 = 长文阅读方向，testimonial 同款裁决） |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | 与 section-band/feature-cards 同尺：通栏摆放、内容居中限宽 |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| cardBg | 卡片底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透面板感可填 rgba(…,0.5) |
| cardRadius | 卡片圆角 | number | 可直写 |  |  |
| cardPadding | 卡片内边距 | number | 可直写 |  |  |
| cardBorderColor | 卡片描边色 | color | 可直写 |  | 留空随主题令牌 var(--wc-border) |
| cardBorderWidth | 卡片描边宽 | number | 可直写 |  | 0 = 不画描边 |
| cardHoverEffect | 卡片悬停 | select | 可直写 |  | 发布产物带 CSS 类规则（同 feature-cards 词表与出码口径）；编辑画布内不响应 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"最新文章","titleFontSize":30,"lead":"资讯、教程与案例。","leadFontSize":15,"titleColor":"","leadColor":"","align":"center","contentMaxWidth":1000,"paddingY":24,"paddingX":24,"columnMode":"auto","columns":3,"cardMinWidth":260,"gap":20,"cardBg":"","cardRadius":16,"cardPadding":20,"cardBorderColor":"","cardBorderWidth":1,"cardHoverEffect":"liftGlow","items":[{"title":"把网站复现成可编辑组件","excerpt":"从 DOM 终态到组件词表的映射思路与取舍。","date":"2026-11-01","tag":"产品","link":"","linkTarget":"_self","linkType":"url","sourceUrl":""},{"title":"双轨推进的节奏","excerpt":"一次一刀：反推工作站与网站编辑如何互相供词。","date":"2026-10-28","tag":"工程","link":"","linkTarget":"_self","linkType":"url","sourceUrl":""},{"title":"三处同构纪律","excerpt":"注册、画布、导出码共用一份外观裁决的实践记录。","date":"2026-10-20","tag":"工程","link":"","linkTarget":"_self","linkType":"url","sourceUrl":""}]}
```

#### 图片画廊网格 `gallery-grid`

- **分类**：基础组件
- **说明**：内容站图片画廊：通栏色带 + 标题/引导语槽 + 图格阵列（每格 = 图片 + 可选题注，整格可带链接/打开方式，无链不可点；auto-fit 响应网格；灯箱预览属运行时交互，走事件绑定修复通道，本件出静态终态）
- **默认尺寸**：1440 × 520
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| lead | 引导语 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| leadFontSize | 引导语字号 | number | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading) |
| leadColor | 引导语色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| items | 图片条目 | list-editor | 写前读实例 |  | 每格 = 图片（+图注），整格可带入口（链接契约与 image/hero-band/feature-cards/logo-marquee 逐字同名）；格等高按 4/3 裁切；灯箱预览属运行时交互（落库后走事件绑定，非本件字段） |
| ↳ source | 图片路径 | text | 可直写 | "" | 与图片件 source 同口径：媒体库路径（media/…）或完整 URL；与图注双留空 = 该格不渲染（幽灵图格 = 假图，诚实丢弃） |
| ↳ caption | 图注 | text | 可直写 | "" | 图下说明文字（figcaption）；留空 = 不画图注行；路径留空但有图注 = 只出图注行（终态有什么画什么） |
| ↳ link | 跳转链接 | text | 可直写 | "" | 整格可点（图格→详情页/大图页）；站内填路径，外链填完整地址；留空 = 整格不可点（诚实外观） |
| ↳ linkTarget | 打开方式 | select | 可直写 | "_self" |  |
| ↳ linkType | 链接类型 | select | 可直写 | "url" |  |
| ↳ sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| bgKind | 背景 | select | 可直写 |  | 渐变底不立词（刀 B 同判据：页面级渐变归主题背景层） |
| bgColor | 色带底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5) |
| align | 内容对齐 | select | 可直写 |  | 标题/引导语的水平位置；图格阵列恒满宽排布（align 不下探格内） |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | 与 section-band 同尺：通栏摆放、内容居中限宽 |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"图片精选","titleFontSize":30,"lead":"","leadFontSize":15,"titleColor":"","leadColor":"","items":[{"source":"","caption":"山间晨雾","link":"","linkTarget":"_self"},{"source":"","caption":"海岸线","link":"","linkTarget":"_self"},{"source":"","caption":"城市夜景","link":"","linkTarget":"_self"}],"bgKind":"color","bgColor":"","align":"center","contentMaxWidth":1000,"paddingY":64,"paddingX":48}
```

#### 特性清单 `check-list`

- **分类**：基础组件
- **说明**：内容站特性清单：通栏色带 + 标题/引导语槽 + 条目阵列（每条 = 一段文字，前置字形随文字原文；auto-fit 响应网格；条目不是链接 —— 入口由色带/卡片件承接）
- **默认尺寸**：1440 × 420
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  | 留空 = 不渲染标题槽 |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| lead | 引导语 | textarea | 可直写 |  | 留空 = 不渲染；换行按原样呈现 |
| leadFontSize | 引导语字号 | number | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-heading) |
| leadColor | 引导语色 | color | 可直写 |  | 留空随主题令牌 var(--wc-text-body) |
| items | 清单条目 | list-editor | 写前读实例 |  | 每条 = 一行带描边条目（格内恒左排、宽自适应排网格、窄屏自动折行）；条目不可点（特性清单是展示文字不是入口） |
| ↳ text | 条目文字 | text | 可直写 | "✓ 一条特性" | 条目原文（换行按原样呈现）；前置字形（✓/✔/✅）直接写进文字 —— 字形是文字的一部分，本件不另设图标字段；留空 = 该行不渲染（幽灵行 = 假行，诚实丢弃） |
| bgKind | 背景 | select | 可直写 |  | 渐变底不立词（刀 B 同判据：页面级渐变归主题背景层） |
| bgColor | 色带底色 | color | 可直写 |  | 留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5) |
| align | 内容对齐 | select | 可直写 |  | 标题/引导语的水平位置；清单条目恒左排（长文阅读方向，随 shared 口径） |
| contentMaxWidth | 内容限宽 | number | 可直写 |  | 与 section-band 同尺：通栏摆放、内容居中限宽（参考站清单常收窄到 ~700 = 填这个键，不另立列数键） |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"核心功能","titleFontSize":30,"lead":"","leadFontSize":15,"titleColor":"","leadColor":"","items":[{"text":"✓ 多模式截屏（全屏 / 区域 / 长截图）"},{"text":"✓ 系统级 OCR 文字识别"},{"text":"✓ 全局快捷键与历史记录"}],"bgKind":"color","bgColor":"","align":"center","contentMaxWidth":1000,"paddingY":64,"paddingX":48}
```

#### 悬浮按钮 `float-button`

- **分类**：基础组件
- **说明**：营销站悬浮动作件（悬浮咨询/客服/入口小钮）：面形圆角 + 单内容槽（文字或 emoji 原文直出）+ 链接契约（留空不可点）；画布框坐标 = 位置语义，滚动跟随属运行时行为不在本件词表
- **默认尺寸**：44 × 44
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| text | 按钮内容 | text | 可直写 |  | 文字或 emoji 原文直出（悬浮钮的终态字形若在目标站是 SVG 图标，反推采不到字符 —— 直接在这里写字符）；留空 = 只画面壳不出字 |
| link | 跳转链接 | text | 可直写 |  | 悬浮客服/咨询通常外跳填完整地址，站内页填路径；留空 = 不可点（纯外观） |
| linkTarget | 打开方式 | select | 可直写 |  |  |
| linkType | 链接类型 | select | 可直写 |  |  |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| shape | 形状 | select | 可直写 |  |  |
| size | 按钮大小 | number | 可直写 |  |  |
| borderRadius | 圆角(圆角形状) | number | 可直写 |  |  |
| variant | 风格 | select | 可直写 |  |  |
| customBg | 自定义底色 | color | 可直写 |  | 留空用风格预设底 |
| customColor | 文字色 | color | 可直写 |  | 留空用风格预设文字色 |
| gradientEnabled | 渐变底 | toggle | 可直写 |  |  |
| gradientFrom | 渐变起色 | color | 可直写 |  |  |
| gradientTo | 渐变止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| borderColor | 描边颜色 | color | 可直写 |  | 描边风格默认用色；粗细 0 = 无描边 |
| borderWidth | 描边粗细 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| hoverEffect | 悬停效果 | select | 可直写 |  | 发布产物带 CSS transition；滚动跟随（吸底悬浮）属运行时行为，不在本件词表（event_bind 修复通道） |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"咨询","link":"","linkTarget":"_self","shape":"circle","size":44,"borderRadius":16,"variant":"primary","customBg":"","customColor":"","gradientEnabled":false,"gradientFrom":"#fbbf24","gradientTo":"#ef9f27","gradientDirection":"135deg","borderColor":"rgba(255,255,255,0.28)","borderWidth":0,"fontSize":16,"hoverEffect":"liftGlow"}
```

### 分类：ccat_media（3）

#### 图片 `image`

- **分类**：媒体组件
- **说明**：图片组件：支持静态资源与接口动态取图（含认证接入、全局数据源绑定）、链接跳转、题注、懒加载、悬浮放大
- **默认尺寸**：300 × 200
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| source | 图片 | file | 勿凭空构造 |  | 支持上传/粘贴资源地址；接口模式下由数据源提供 |
| alt | 替代文字 | text | 可直写 |  | 图片加载失败或读屏软件朗读时使用；留空回退组件名 |
| fit | 填充模式 | select | 可直写 |  |  |
| objectPosition | 对齐位置 | select | 可直写 |  |  |
| lazyLoading | 懒加载 | toggle | 可直写 |  | 开启后图片进入视口才开始加载，长页面首屏更快 |
| caption | 题注 | text | 可直写 |  | 叠在图片底部的说明文字 |
| emptyText | 空态提示 | text | 可直写 |  | 未设置图片或加载失败时显示 |
| link | 跳转链接 | text | 可直写 | "" | 留空 = 整卡不可点；链接类型=站内页面时填视图 id（如 view_home） |
| linkType | 链接类型 | select | 可直写 | "url" | 与 container / link-button / 导航栏同词汇；站内页面由发布端解析成真实视图文件 |
| linkTarget | 打开方式 | select | 可直写 | "_self" | 新窗口必带 rel=noopener noreferrer |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiSrcField | 图片地址字段 | text | 可直写 |  | 从响应中取图片地址的字段（支持 data.x.y 点路径）；留空依次尝试 url → src → image → imageUrl → path |
| borderRadius | 圆角 | number | 可直写 |  | 面板值 × 主题圆角基数（10）——与表单/媒体族全组同一口径 |
| bgColor | 背景色 | color | 可直写 |  | 图片未铺满时露出的底色 |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| boxShadow | 阴影 | text | 可直写 |  | 完整 CSS box-shadow 值；留空无阴影 |
| opacity | 不透明度 | number | 可直写 |  |  |
| hoverScale | 悬浮放大倍数 | number | 可直写 |  | 1 表示不放大；1.05 表示指针悬浮时放大 5% |
| hoverDuration | 悬浮动画时长 | number | 可直写 |  | 秒 |
| captionFontSize | 题注字号 | number | 可直写 |  |  |
| captionColor | 题注文字色 | color | 可直写 |  |  |
| captionBg | 题注背景 | text | 可直写 |  | 任意 CSS background 值（支持渐变）；留空为纯色兜底 |
| emptyBg | 空态底色 | color | 可直写 |  |  |
| emptyColor | 空态文字色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"source":"","alt":"","caption":"","fit":"cover","objectPosition":"center center","lazyLoading":false,"emptyText":"未设置图片","emptyBg":"","emptyColor":"","link":"","linkTarget":"_self","dataSourceId":"","dataMode":"static","apiUrl":"","apiMethod":"GET","apiInterval":0,"apiDataPath":"","authEnabled":false,"apiSrcField":"","bgColor":"#f5f5f7","borderWidth":0,"borderColor":"#d0d0d8","borderStyle":"solid","borderRadius":2,"boxShadow":"0 2px 12px rgba(0,0,0,0.08)","opacity":1,"hoverScale":1.02,"hoverDuration":0.3,"captionColor":"rgba(255,255,255,0.92)","captionBg":"rgba(0,0,0,0.40)","captionFontSize":13}
```

#### 视频 `video`

- **分类**：媒体组件
- **说明**：视频播放组件：封面图、播放控制、填充模式、题注、起播时间/音量/倍速
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| source | 视频源 | file | 勿凭空构造 |  | 支持上传/粘贴资源地址；接口模式下由数据源提供 |
| poster | 封面图 | file | 勿凭空构造 |  | 留空则显示视频首帧（部分浏览器显示为黑底） |
| caption | 题注 | text | 可直写 |  |  |
| link | 跳转链接 | text | 可直写 | "" | 留空 = 整卡不可点；链接类型=站内页面时填视图 id（如 view_home） |
| linkType | 链接类型 | select | 可直写 | "url" | 与 container / link-button / 导航栏同词汇；站内页面由发布端解析成真实视图文件 |
| linkTarget | 打开方式 | select | 可直写 | "_self" | 新窗口必带 rel=noopener noreferrer |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| fit | 填充模式 | select | 可直写 |  |  |
| objectPosition | 对齐位置 | select | 可直写 |  |  |
| emptyText | 空态提示 | text | 可直写 |  | 未设置视频源时显示 |
| autoplay | 自动播放 | toggle | 可直写 |  | 浏览器策略要求自动播放必须静音，开启后会自动兜底静音（两端行为一致） |
| muted | 静音 | toggle | 可直写 |  |  |
| controls | 显示控件 | toggle | 可直写 |  |  |
| loop | 循环播放 | toggle | 可直写 |  |  |
| playsInline | 内联播放 | toggle | 可直写 |  | 移动端不自动全屏播放（建议保持开启） |
| preload | 预加载 | select | 可直写 |  |  |
| startTime | 起播时间 | number | 可直写 |  | 秒；0 表示从头播放 |
| volume | 音量 | number | 可直写 |  | 0~1；留空跟随浏览器默认 |
| playbackRate | 播放倍速 | number | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiSrcField | 视频地址字段 | text | 可直写 |  | 从响应中取视频地址的字段（支持 data.x.y 点路径）；留空依次尝试 url → src → video → videoUrl → path |
| apiPosterField | 封面地址字段 | text | 可直写 |  | 从响应中取封面图地址的字段；留空依次尝试 poster → cover → image → thumbnail |
| borderRadius | 圆角 | number | 可直写 |  | 面板值 × 主题圆角基数（10）——与表单/媒体族全组同一口径 |
| bgColor | 背景色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| boxShadow | 阴影 | text | 可直写 |  |  |
| opacity | 不透明度 | number | 可直写 |  |  |
| hoverScale | 悬浮放大倍数 | number | 可直写 |  |  |
| captionFontSize | 题注字号 | number | 可直写 |  |  |
| captionColor | 题注文字色 | color | 可直写 |  |  |
| captionBg | 题注背景 | text | 可直写 |  | 任意 CSS background 值（支持渐变）；留空为纯色兜底 |
| emptyBg | 空态底色 | color | 可直写 |  |  |
| emptyColor | 空态文字色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"source":"","poster":"","caption":"","autoplay":false,"muted":true,"controls":true,"loop":false,"playsInline":true,"preload":"metadata","startTime":0,"playbackRate":1,"fit":"contain","objectPosition":"center center","bgColor":"#000000","borderWidth":0,"borderColor":"#d0d0d8","borderRadius":2,"boxShadow":"0 2px 12px rgba(0,0,0,0.08)","opacity":1,"hoverScale":1.02,"hoverDuration":0.3,"captionColor":"rgba(255,255,255,0.92)","captionBg":"rgba(0,0,0,0.40)","captionFontSize":13,"emptyText":"暂无视频","emptyBg":"","emptyColor":"","link":"","linkTarget":"_self"}
```

#### 音频 `audio`

- **分类**：媒体组件
- **说明**：音频播放组件：封面/图标 + 标题副标题 + 原生播放控件，未设置音源时给出空态占位
- **默认尺寸**：360 × 68
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| source | 音频源 | text | 可直写 |  | 接口模式下由数据源提供，留空时用下方「音频地址字段」从响应里取 |
| title | 标题 | text | 可直写 |  |  |
| subtitle | 副标题 | text | 可直写 |  |  |
| cover | 封面图 | text | 可直写 |  | 填写后替代左侧图标位置 |
| showIcon | 显示图标 | toggle | 可直写 |  |  |
| icon | 图标 | select | 可直写 |  |  |
| emptyText | 空态提示 | text | 可直写 |  | 未设置音频源时显示 |
| link | 跳转链接 | text | 可直写 | "" | 留空 = 整卡不可点；链接类型=站内页面时填视图 id（如 view_home） |
| linkType | 链接类型 | select | 可直写 | "url" | 与 container / link-button / 导航栏同词汇；站内页面由发布端解析成真实视图文件 |
| linkTarget | 打开方式 | select | 可直写 | "_self" | 新窗口必带 rel=noopener noreferrer |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiSrcField | 音频地址字段 | text | 可直写 |  | 从响应中取音频地址的字段（支持 data.x.y 点路径）；留空依次尝试 url → src → audio → audioUrl → path |
| apiCoverField | 封面地址字段 | text | 可直写 |  | 从响应中取封面图地址；留空依次尝试 cover → poster → image → thumbnail |
| controls | 显示控件 | toggle | 可直写 |  |  |
| autoplay | 自动播放 | toggle | 可直写 |  | 浏览器策略要求自动播放必须静音，开启后会自动兜底静音 |
| muted | 静音 | toggle | 可直写 |  |  |
| loop | 循环播放 | toggle | 可直写 |  |  |
| preload | 预加载 | select | 可直写 |  |  |
| align | 水平对齐 | select | 可直写 |  | 内容在拖动框内的水平位置 |
| bgColor | 背景色 | color | 可直写 |  |  |
| accentColor | 图标底色 | color | 可直写 |  |  |
| textColor | 标题颜色 | color | 可直写 |  |  |
| subtitleColor | 副标题颜色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  | 面板值 × 主题圆角基数（10） |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| boxShadow | 阴影 | text | 可直写 |  | 完整 CSS box-shadow 值；留空无阴影。与图片/视频同口径 |
| emptyBg | 空态底色 | color | 可直写 |  |  |
| emptyColor | 空态文字色 | color | 可直写 |  |  |
| gap | 元素间距 | number | 可直写 |  |  |
| padding | 左右内边距 | number | 可直写 |  |  |
| opacity | 不透明度 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"source":"","title":"音频标题","subtitle":"","cover":"","icon":"music_note","showIcon":true,"controls":true,"autoplay":false,"muted":false,"loop":false,"preload":"metadata","emptyText":"未设置音频","bgColor":"rgba(255,255,255,0.06)","textColor":"#E5E7EB","subtitleColor":"rgba(229,231,235,0.6)","accentColor":"#1976d2","borderWidth":0,"borderColor":"#d0d0d8","borderStyle":"solid","borderRadius":4,"gap":12,"padding":12,"align":"left","opacity":1,"boxShadow":"","emptyBg":"","emptyColor":"","dataMode":"static","dataSourceId":"","authEnabled":false,"apiSrcField":"","apiCoverField":""}
```

### 分类：ccat_shape（1）

#### 形状 `shape`

- **分类**：形状组件
- **说明**：基础形状：矩形/圆形/椭圆/线条/三角/菱形/星形/多边形/十字/虚线框，支持渐变填充、描边细节、透明度与阴影
- **默认尺寸**：200 × 150
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| shapeType | 形状类型 | select | 可直写 |  | 几何与装饰组件组共用同一份实现：同名形状在两组里画出来完全一致 |
| sides | 边数 | number | 可直写 |  | 正多边形的边数 |
| points | 角数 | number | 可直写 |  | 星形的角数 |
| innerRatio | 内径比 | number | 可直写 |  | 内顶点与外顶点半径之比：越小越尖 |
| thickness | 笔画粗细 | number | 可直写 |  | 十字的臂宽 |
| lineDirection | 线条方向 | select | 可直写 |  |  |
| dashLength | 虚线段长 | number | 可直写 |  |  |
| gapLength | 虚线间隔 | number | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开启后用渐变替代纯色填充（圆形/线条/十字以外均支持） |
| fill | 填充色 | color | 可直写 |  |  |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| stroke | 描边色 | color | 可直写 |  |  |
| strokeWidth | 描边粗细 | number | 可直写 |  |  |
| borderStyle | 描边样式 | select | 可直写 |  | 线条形状下等价于线型 |
| lineCap | 端点样式 | select | 可直写 |  |  |
| lineJoin | 转折样式 | select | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  | 矩形/虚线框/渐变块的圆角(px) |
| opacity | 透明度 | slider | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shapeType":"rect","fill":"rgba(33, 150, 243, 0.3)","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","stroke":"#2196F3","strokeWidth":2,"borderStyle":"solid","borderRadius":0,"sides":6,"points":5,"innerRatio":0.4,"thickness":10,"lineDirection":"horizontal","dashLength":8,"gapLength":4,"lineCap":"","lineJoin":"","opacity":1,"shadow":"none"}
```

### 分类：ccat_layout（23）

#### 容器 `container`

- **分类**：布局组件
- **说明**：通用容器，可配置背景、边框、圆角、阴影等样式
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/embeddable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| backgroundEnabled | 背景 | toggle | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| backgroundOpacity | 背景透明度 | slider | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowOffsetX | 水平偏移 | number | 可直写 |  |  |
| shadowOffsetY | 垂直偏移 | number | 可直写 |  |  |
| shadowBlur | 模糊半径 | number | 可直写 |  |  |
| shadowSpread | 扩散范围 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |
| overflow | 内容溢出 | select | 可直写 |  |  |
| showLabel | 显示标签 | toggle | 可直写 |  |  |
| labelText | 标签文字 | text | 可直写 |  |  |
| scaleFit | 随框缩放 | toggle | 可直写 |  |  |
| layout | 布局方式 | select | 可直写 |  | 流式栅格：子件按 CSS grid 自动换列（auto-fit），窄屏自动减列、宽屏自动增列，根治绝对像素定位不响应式。反推规则多列网格会自定落此项。 |
| gridMinColWidth | 最小列宽(px) | number | 可直写 |  |  |
| gridRowHeight | 行高(px) | number | 可直写 |  |  |
| gridGap | 间距(px) | number | 可直写 |  |  |
| link | 跳转链接 | text | 可直写 |  | 链接类型=站内页面时填视图 id（如 view_home）；留空 = 整卡不可点（纯容器） |
| linkType | 链接类型 | select | 可直写 |  | 反推源站整卡 <a href> 时自动落此配置；站内页面与导航栏同机制 |
| sourceUrl | 源站 URL | text | 可直写 |  | 反推保留的原始站内地址；目标视图未生成时发布端回退到此地址 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"backgroundEnabled":true,"backgroundColor":"rgba(255,255,255,0.05)","backgroundOpacity":100,"borderEnabled":false,"borderColor":"#3a3a5c","borderWidth":1,"borderStyle":"solid","borderRadius":8,"paddingX":16,"paddingY":16,"shadowEnabled":false,"shadowOffsetX":0,"shadowOffsetY":4,"shadowBlur":12,"shadowSpread":0,"shadowColor":"rgba(0,0,0,0.3)","overflow":"hidden","showLabel":false,"labelText":"容器","scaleFit":true,"layout":"absolute","gridMinColWidth":240,"gridRowHeight":200,"gridGap":16,"link":"","linkType":"url","sourceUrl":""}
```

#### 栅格 `grid`

- **分类**：布局组件
- **说明**：CSS Grid 栅格布局，支持多列模式、对齐、间距等完整栅格能力
- **默认尺寸**：480 × 320
- **能力**：resizable/draggable/embeddable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| columnMode | 列模式 | select | 可直写 |  |  |
| columns | 列数 | number | 可直写 |  |  |
| columnWidth | 列宽 (px) | number | 可直写 |  |  |
| columnMinWidth | 最小列宽 (px) | number | 可直写 |  |  |
| rowMode | 行模式 | select | 可直写 |  |  |
| rows | 行数 | number | 可直写 |  |  |
| rowHeight | 行高 (px) | number | 可直写 |  |  |
| columnGap | 列间距 | number | 可直写 |  |  |
| rowGap | 行间距 | number | 可直写 |  |  |
| justifyItems | 单元格水平对齐 | select | 可直写 |  |  |
| alignItems | 单元格垂直对齐 | select | 可直写 |  |  |
| justifyContent | 整体水平对齐 | select | 可直写 |  |  |
| alignContent | 整体垂直对齐 | select | 可直写 |  |  |
| showLines | 显示网格线 | toggle | 可直写 |  |  |
| lineColor | 线条颜色 | color | 可直写 |  |  |
| lineStyle | 线条样式 | select | 可直写 |  |  |
| lineWidth | 线条粗细 | number | 可直写 |  |  |
| showCellBg | 单元格背景 | toggle | 可直写 |  |  |
| cellBg | 单元格背景色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| overflow | 内容溢出 | select | 可直写 |  |  |
| backgroundEnabled | 背景 | toggle | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| backgroundOpacity | 背景透明度 | slider | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowOffsetX | 水平偏移 | number | 可直写 |  |  |
| shadowOffsetY | 垂直偏移 | number | 可直写 |  |  |
| shadowBlur | 模糊半径 | number | 可直写 |  |  |
| shadowSpread | 扩散范围 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"columnMode":"equal","columns":3,"columnWidth":120,"columnMinWidth":100,"rowMode":"equal","rows":2,"rowHeight":80,"columnGap":8,"rowGap":8,"justifyItems":"stretch","alignItems":"stretch","justifyContent":"start","alignContent":"start","showLines":true,"lineColor":"rgba(255,255,255,0.15)","lineStyle":"dashed","lineWidth":1,"showCellBg":false,"cellBg":"rgba(255,255,255,0.02)","backgroundEnabled":false,"backgroundColor":"rgba(255,255,255,0.03)","backgroundOpacity":100,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.1)","borderWidth":1,"borderStyle":"solid","borderRadius":0,"paddingX":0,"paddingY":0,"shadowEnabled":false,"shadowOffsetX":0,"shadowOffsetY":4,"shadowBlur":12,"shadowSpread":0,"shadowColor":"rgba(0,0,0,0.3)","overflow":"hidden"}
```

#### 分栏 `columns`

- **分类**：布局组件
- **说明**：水平分栏布局，每栏可独立设置宽度（比例/固定/自适应），支持垂直对齐
- **默认尺寸**：480 × 240
- **能力**：resizable/draggable/embeddable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| count | 栏数 | number | 可直写 |  |  |
| gap | 栏间距 | number | 可直写 |  |  |
| alignItems | 垂直对齐 | select | 可直写 |  |  |
| col1Type | 第 1 栏 | select | 可直写 |  |  |
| col1Value | 第 1 栏数值 | number | 可直写 |  |  |
| col2Type | 第 2 栏 | select | 可直写 |  |  |
| col2Value | 第 2 栏数值 | number | 可直写 |  |  |
| col3Type | 第 3 栏 | select | 可直写 |  |  |
| col3Value | 第 3 栏数值 | number | 可直写 |  |  |
| col4Type | 第 4 栏 | select | 可直写 |  |  |
| col4Value | 第 4 栏数值 | number | 可直写 |  |  |
| col5Type | 第 5 栏 | select | 可直写 |  |  |
| col5Value | 第 5 栏数值 | number | 可直写 |  |  |
| col6Type | 第 6 栏 | select | 可直写 |  |  |
| col6Value | 第 6 栏数值 | number | 可直写 |  |  |
| showLines | 显示栏线 | toggle | 可直写 |  |  |
| lineColor | 栏线颜色 | color | 可直写 |  |  |
| lineStyle | 栏线样式 | select | 可直写 |  |  |
| lineWidth | 栏线粗细 | number | 可直写 |  |  |
| showCellBg | 栏背景 | toggle | 可直写 |  |  |
| cellBg | 栏背景色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| overflow | 内容溢出 | select | 可直写 |  |  |
| backgroundEnabled | 背景 | toggle | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| backgroundOpacity | 背景透明度 | slider | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowOffsetX | 水平偏移 | number | 可直写 |  |  |
| shadowOffsetY | 垂直偏移 | number | 可直写 |  |  |
| shadowBlur | 模糊半径 | number | 可直写 |  |  |
| shadowSpread | 扩散范围 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"count":3,"gap":12,"alignItems":"stretch","col1Type":"fr","col1Value":1,"col2Type":"fr","col2Value":1,"col3Type":"fr","col3Value":1,"col4Type":"fr","col4Value":1,"col5Type":"fr","col5Value":1,"col6Type":"fr","col6Value":1,"showLines":true,"lineColor":"rgba(255,255,255,0.12)","lineStyle":"dashed","lineWidth":1,"showCellBg":false,"cellBg":"rgba(255,255,255,0.03)","backgroundEnabled":false,"backgroundColor":"rgba(255,255,255,0.02)","backgroundOpacity":100,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.1)","borderWidth":1,"borderStyle":"solid","borderRadius":0,"paddingX":0,"paddingY":0,"shadowEnabled":false,"shadowOffsetX":0,"shadowOffsetY":4,"shadowBlur":12,"shadowSpread":0,"shadowColor":"rgba(0,0,0,0.3)","overflow":"hidden"}
```

#### 水平导航栏 `navbar-horizontal`

- **分类**：布局组件
- **说明**：顶部/底部水平导航栏，支持下拉子菜单、下划线高亮、图标、毛玻璃等
- **默认尺寸**：800 × 56
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| horizontalAlign | 水平对齐 | select | 可直写 |  |  |
| itemTextAlign | 菜单项文字对齐 | select | 可直写 |  |  |
| menuItems | 菜单项 | menu-items | 写前读实例 |  |  |
| menuColor | 菜单颜色 | color | 可直写 |  |  |
| menuActiveColor | 高亮颜色 | color | 可直写 |  |  |
| menuFontSize | 菜单字号 | number | 可直写 |  |  |
| menuFontWeight | 菜单字重 | select | 可直写 |  |  |
| menuActiveWeight | 高亮字重 | select | 可直写 |  |  |
| activeMode | 高亮模式 | select | 可直写 |  |  |
| menuGap | 菜单项间距 | number | 可直写 |  |  |
| itemIconSize | 图标大小 | number | 可直写 |  |  |
| itemPaddingX | 水平内边距 | number | 可直写 |  |  |
| itemPaddingY | 垂直内边距 | number | 可直写 |  |  |
| itemRadius | 圆角 | number | 可直写 |  |  |
| itemMinWidth | 最小宽度 | number | 可直写 |  |  |
| itemBgEnabled | 菜单项背景 | toggle | 可直写 |  |  |
| itemActiveBg | 高亮背景色 | color | 可直写 |  |  |
| indicatorEnabled | 下划线指示 | toggle | 可直写 |  |  |
| indicatorColor | 下划线颜色 | color | 可直写 |  |  |
| indicatorWidth | 下划线粗细 | number | 可直写 |  |  |
| indicatorGradientEnabled | 渐变下划线 | toggle | 可直写 |  |  |
| indicatorGradient | 下划线渐变 | text | 可直写 |  |  |
| dividerEnabled | 分割线 | toggle | 可直写 |  |  |
| dividerColor | 分割线颜色 | color | 可直写 |  |  |
| dividerWidth | 分割线粗细 | number | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| backgroundOpacity | 背景透明度 | slider | 可直写 |  |  |
| blurEnabled | 毛玻璃效果 | toggle | 可直写 |  |  |
| blurAmount | 模糊强度 | number | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| overflow | 内容溢出 | select | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowOffsetX | 水平偏移 | number | 可直写 |  |  |
| shadowOffsetY | 垂直偏移 | number | 可直写 |  |  |
| shadowBlur | 模糊半径 | number | 可直写 |  |  |
| shadowSpread | 扩散范围 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"horizontalAlign":"center","itemTextAlign":"center","menuItems":"[\\n  { \"label\": \"首页\" },\\n  { \"label\": \"产品\", \"children\": [\\n    { \"label\": \"产品 A\" },\\n    { \"label\": \"产品 B\" }\\n  ]},\\n  { \"label\": \"方案\" },\\n  { \"label\": \"关于\" }\\n]","menuColor":"rgba(255,255,255,0.85)","menuFontSize":14,"menuFontWeight":"normal","menuActiveColor":"#FF9800","menuActiveWeight":"600","activeKey":"0","menuGap":24,"itemIconSize":16,"itemPaddingX":16,"itemPaddingY":8,"itemRadius":6,"itemMinWidth":0,"itemBgEnabled":false,"itemActiveBg":"rgba(255,152,0,0.15)","indicatorEnabled":true,"indicatorColor":"","indicatorWidth":2,"indicatorGradientEnabled":false,"indicatorGradient":"linear-gradient(90deg, #fcd34d, #ef9f27)","dividerEnabled":false,"dividerColor":"rgba(255,255,255,0.1)","dividerWidth":1,"backgroundColor":"rgba(20,20,40,0.95)","backgroundOpacity":100,"blurEnabled":false,"blurAmount":12,"paddingX":16,"paddingY":0,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.1)","borderWidth":1,"borderStyle":"solid","borderRadius":0,"shadowEnabled":false,"shadowOffsetX":0,"shadowOffsetY":2,"shadowBlur":8,"shadowSpread":0,"shadowColor":"rgba(0,0,0,0.3)","overflow":"visible"}
```

#### 侧边栏菜单 `sidebar-menu`

- **分类**：布局组件
- **说明**：垂直侧边栏菜单，支持多级展开折叠、层级缩进、左侧指示线、分割线等
- **默认尺寸**：240 × 480
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| verticalAlign | 垂直分布 | select | 可直写 |  |  |
| menuItems | 菜单项 | menu-items | 写前读实例 |  |  |
| menuColor | 菜单颜色 | color | 可直写 |  |  |
| menuActiveColor | 高亮颜色 | color | 可直写 |  |  |
| menuFontSize | 菜单字号 | number | 可直写 |  |  |
| menuFontWeight | 菜单字重 | select | 可直写 |  |  |
| menuActiveWeight | 高亮字重 | select | 可直写 |  |  |
| menuGap | 菜单项间距 | number | 可直写 |  |  |
| itemHeight | 菜单项高度 | number | 可直写 |  |  |
| itemIconSize | 图标大小 | number | 可直写 |  |  |
| itemIndent | 子菜单缩进 | number | 可直写 |  |  |
| itemBgEnabled | 菜单项背景 | toggle | 可直写 |  |  |
| itemActiveBg | 高亮背景色 | color | 可直写 |  |  |
| itemPaddingX | 水平内边距 | number | 可直写 |  |  |
| itemPaddingY | 垂直内边距 | number | 可直写 |  |  |
| itemRadius | 圆角 | number | 可直写 |  |  |
| indicatorEnabled | 左侧指示线 | toggle | 可直写 |  |  |
| indicatorColor | 指示线颜色 | color | 可直写 |  |  |
| indicatorWidth | 指示线粗细 | number | 可直写 |  |  |
| dividerEnabled | 分割线 | toggle | 可直写 |  |  |
| dividerColor | 分割线颜色 | color | 可直写 |  |  |
| dividerWidth | 分割线粗细 | number | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| backgroundOpacity | 背景透明度 | slider | 可直写 |  |  |
| blurEnabled | 毛玻璃效果 | toggle | 可直写 |  |  |
| blurAmount | 模糊强度 | number | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| overflow | 内容溢出 | select | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowOffsetX | 水平偏移 | number | 可直写 |  |  |
| shadowOffsetY | 垂直偏移 | number | 可直写 |  |  |
| shadowBlur | 模糊半径 | number | 可直写 |  |  |
| shadowSpread | 扩散范围 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"verticalAlign":"flex-start","menuItems":"[\n  { \"label\": \"仪表盘\", \"children\": [\n    { \"label\": \"总览\" },\n    { \"label\": \"分析\" }\n  ]},\n  { \"label\": \"用户管理\" },\n  { \"label\": \"订单管理\", \"children\": [\n    { \"label\": \"全部订单\" },\n    { \"label\": \"待处理\" },\n    { \"label\": \"已完成\" }\n  ]},\n  { \"label\": \"设置\" }\n]","menuColor":"rgba(255,255,255,0.85)","menuFontSize":14,"menuFontWeight":"normal","menuActiveColor":"#FF9800","menuActiveWeight":"600","activeKey":"0","menuGap":4,"itemHeight":40,"itemIconSize":16,"itemIndent":24,"itemBgEnabled":true,"itemActiveBg":"rgba(255,152,0,0.15)","itemPaddingX":12,"itemPaddingY":6,"itemRadius":6,"indicatorEnabled":false,"indicatorColor":"","indicatorWidth":3,"dividerEnabled":false,"dividerColor":"rgba(255,255,255,0.1)","dividerWidth":1,"backgroundColor":"rgba(30,30,50,0.9)","backgroundOpacity":100,"blurEnabled":false,"blurAmount":12,"paddingX":8,"paddingY":8,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.1)","borderWidth":1,"borderStyle":"solid","borderRadius":8,"shadowEnabled":false,"shadowOffsetX":0,"shadowOffsetY":4,"shadowBlur":12,"shadowSpread":0,"shadowColor":"rgba(0,0,0,0.3)","overflow":"auto"}
```

#### 标签页 `tabs`

- **分类**：布局组件
- **说明**：标签页组件，支持多标签切换内容，4种形态+4个方向，内容区可嵌入任意组件
- **默认尺寸**：480 × 320
- **能力**：resizable/draggable/embeddable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| tabs | 标签列表 | tab-editor | 写前读实例 |  |  |
| tabPosition | 标签位置 | select | 可直写 |  |  |
| variant | 标签样式 | select | 可直写 |  |  |
| tabSize | 标签尺寸 | select | 可直写 |  |  |
| tabGap | 标签间距 | number | 可直写 |  |  |
| tabColor | 标签文字色 | color | 可直写 |  |  |
| activeTabColor | 激活文字色 | color | 可直写 |  |  |
| tabBg | 标签背景色 | color | 可直写 |  |  |
| activeTabBg | 激活背景色 | color | 可直写 |  |  |
| indicatorColor | 指示线/填充色 | color | 可直写 |  |  |
| indicatorWidth | 指示线粗细 | number | 可直写 |  |  |
| contentBgEnabled | 内容背景 | toggle | 可直写 |  |  |
| contentBg | 背景色 | color | 可直写 |  |  |
| contentBorderEnabled | 内容边框 | toggle | 可直写 |  |  |
| contentBorderColor | 边框颜色 | color | 可直写 |  |  |
| contentBorderWidth | 边框宽度 | number | 可直写 |  |  |
| contentPaddingX | 水平内边距 | number | 可直写 |  |  |
| contentPaddingY | 垂直内边距 | number | 可直写 |  |  |
| contentRadius | 圆角 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：`switchTab`

**默认配置（defaultConfig）**

```json
{"tabs":"[{\"id\":\"tab-0\",\"label\":\"标签 1\"},{\"id\":\"tab-1\",\"label\":\"标签 2\"},{\"id\":\"tab-2\",\"label\":\"标签 3\"}]","activeTabId":"tab-0","tabPosition":"top","variant":"underline","tabSize":"medium","tabGap":4,"tabBg":"transparent","tabColor":"rgba(255,255,255,0.7)","activeTabBg":"rgba(255,255,255,0.08)","activeTabColor":"#ffffff","indicatorColor":"#FF9800","indicatorWidth":2,"contentBgEnabled":true,"contentBg":"rgba(255,255,255,0.02)","contentBorderEnabled":true,"contentBorderColor":"rgba(255,255,255,0.1)","contentBorderWidth":1,"contentPaddingX":16,"contentPaddingY":16,"contentRadius":8}
```

#### 间距 `space`

- **分类**：布局组件
- **说明**：间距组件，支持空白留白和分隔线两种类型；分隔线支持水平/垂直方向和可选标签文字
- **默认尺寸**：400 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| type | 类型 | select | 可直写 |  |  |
| bgEnabled | 背景色 | toggle | 可直写 |  |  |
| bgColor | 背景颜色 | color | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| radius | 圆角 | number | 可直写 |  |  |
| showPlaceholder | 显示占位 | toggle | 可直写 |  |  |
| placeholderText | 占位文字 | text | 可直写 |  |  |
| placeholderColor | 文字颜色 | color | 可直写 |  |  |
| placeholderFontSize | 文字字号 | number | 可直写 |  |  |
| placeholderBgColor | 占位背景色 | color | 可直写 |  |  |
| orientation | 方向 | select | 可直写 |  |  |
| label | 标签文字 | text | 可直写 |  |  |
| labelAlign | 标签对齐 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"type":"blank","bgEnabled":false,"bgColor":"rgba(255,255,255,0.04)","borderEnabled":false,"borderStyle":"dashed","borderColor":"rgba(255,255,255,0.15)","borderWidth":1,"radius":0,"showPlaceholder":false,"placeholderText":"间距","placeholderColor":"rgba(255,255,255,0.3)","placeholderFontSize":12,"placeholderBgColor":"rgba(255,255,255,0.08)","orientation":"horizontal","label":"","labelAlign":"center","labelColor":"rgba(255,255,255,0.5)","labelFontSize":12}
```

#### 卡片 `card`

- **分类**：布局组件
- **说明**：内容卡片，支持标题、副标题、正文、图片、圆角、阴影等样式
- **默认尺寸**：320 × 360
- **能力**：resizable/draggable/embeddable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  |  |
| subtitle | 副标题 | text | 可直写 |  |  |
| content | 正文 | textarea | 可直写 |  |  |
| titleIcon | 标题图标 | icon-picker | 照抄实例 |  |  |
| gap | 元素间距 | number | 可直写 |  |  |
| contentVerticalAlign | 垂直对齐 | select | 可直写 |  |  |
| textAlign | 文字对齐 | select | 可直写 |  |  |
| titleLineClamp | 标题行数限制 | number | 可直写 |  | 0=不限制 |
| contentOverflow | 正文溢出 | select | 可直写 |  |  |
| contentBgEnabled | 内容区背景 | toggle | 可直写 |  |  |
| contentBgColor | 背景颜色 | color | 可直写 |  |  |
| dividerEnabled | 分隔线 | toggle | 可直写 |  |  |
| dividerStyle | 分隔线样式 | select | 可直写 |  |  |
| dividerColor | 分隔线颜色 | color | 可直写 |  |  |
| imageSource | 图片地址 | text | 可直写 |  |  |
| imagePosition | 图片位置 | select | 可直写 |  |  |
| imageHeight | 图片高度 | number | 可直写 |  |  |
| imageRadius | 图片圆角 | number | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| backgroundOpacity | 背景透明度 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| padding | 内边距 | number | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowOffsetX | 水平偏移 | number | 可直写 |  |  |
| shadowOffsetY | 垂直偏移 | number | 可直写 |  |  |
| shadowBlur | 阴影模糊 | number | 可直写 |  |  |
| shadowSpread | 阴影扩展 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| titleFontWeight | 标题字重 | select | 可直写 |  |  |
| subtitleColor | 副标题颜色 | color | 可直写 |  |  |
| subtitleFontSize | 副标题字号 | number | 可直写 |  |  |
| contentColor | 正文颜色 | color | 可直写 |  |  |
| contentFontSize | 正文字号 | number | 可直写 |  |  |
| link | 跳转链接 | text | 可直写 | "" | 留空 = 整卡不可点；链接类型=站内页面时填视图 id（如 view_home） |
| linkType | 链接类型 | select | 可直写 | "url" | 与 container / link-button / 导航栏同词汇；站内页面由发布端解析成真实视图文件 |
| linkTarget | 打开方式 | select | 可直写 | "_self" | 新窗口必带 rel=noopener noreferrer |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"卡片标题","subtitle":"副标题","content":"这里是卡片正文内容，可以放置描述信息。","titleIcon":"","titleFontWeight":"bold","gap":6,"contentVerticalAlign":"top","titleLineClamp":0,"contentOverflow":"hidden","contentBgEnabled":false,"contentBgColor":"rgba(255,255,255,0.06)","dividerEnabled":false,"dividerColor":"rgba(255,255,255,0.12)","dividerStyle":"solid","imageSource":"","imagePosition":"top","imageHeight":120,"imageRadius":0,"backgroundColor":"rgba(40,40,60,0.8)","backgroundOpacity":100,"titleColor":"#ffffff","titleFontSize":16,"subtitleColor":"rgba(255,255,255,0.55)","subtitleFontSize":12,"contentColor":"rgba(255,255,255,0.75)","contentFontSize":13,"padding":16,"borderRadius":12,"borderEnabled":false,"borderStyle":"solid","borderColor":"rgba(255,255,255,0.12)","borderWidth":1,"shadowEnabled":true,"shadowOffsetX":0,"shadowOffsetY":4,"shadowBlur":16,"shadowSpread":0,"shadowColor":"rgba(0,0,0,0.4)","textAlign":"left","link":"","linkType":"url","linkTarget":"_self","sourceUrl":""}
```

#### 内容面板 `content-panel`

- **分类**：布局组件
- **说明**：与侧边栏菜单配套的内容区组件，菜单项绑定面板后可在同视图内切换内容，无需跨页面跳转
- **默认尺寸**：600 × 400
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| panes | 面板列表 | pane-editor | 写前读实例 |  |  |
| activePaneId | 默认激活面板 | select | 可直写 |  | 页面加载时默认显示的面板，可在面板列表中点击切换 |
| animationEnabled | 切换动画 | toggle | 可直写 |  |  |
| animationType | 动画类型 | select | 可直写 |  |  |
| dataMode | 数据模式 | select | 可直写 |  | 静态：直接编辑面板内容；API：从接口拉取数据，面板内容中可用 {字段名} 插值 |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应中取值的路径，如 data.metrics 或 result |
| authEnabled | 认证注入 | select | 可直写 | null | 开启后自动从认证组件读取 Token 并注入 Authorization header |
| contentBg | 内容背景色 | color | 可直写 |  |  |
| contentColor | 内容文字色 | color | 可直写 |  |  |
| contentFontSize | 内容字号 | number | 可直写 |  |  |
| contentLineHeight | 内容行高 | number | 可直写 |  |  |
| contentPaddingX | 内容水平内边距 | number | 可直写 |  |  |
| contentPaddingY | 内容垂直内边距 | number | 可直写 |  |  |
| backgroundEnabled | 启用背景 | toggle | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| backgroundOpacity | 背景透明度 | slider | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 容器水平内边距 | number | 可直写 |  |  |
| paddingY | 容器垂直内边距 | number | 可直写 |  |  |
| overflow | 内容溢出 | select | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowOffsetX | 水平偏移 | number | 可直写 |  |  |
| shadowOffsetY | 垂直偏移 | number | 可直写 |  |  |
| shadowBlur | 模糊半径 | number | 可直写 |  |  |
| shadowSpread | 扩散范围 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"panes":"[\n  { \"id\": \"pane-1\", \"name\": \"面板 1\", \"content\": \"面板 1 的内容，可以放置文字、描述等。\", \"bgColor\": null },\n  { \"id\": \"pane-2\", \"name\": \"面板 2\", \"content\": \"面板 2 的内容。\", \"bgColor\": null },\n  { \"id\": \"pane-3\", \"name\": \"面板 3\", \"content\": \"面板 3 的内容。\", \"bgColor\": null }\n]","activePaneId":"pane-1","dataMode":"static","apiUrl":"","apiMethod":"GET","apiInterval":0,"apiDataPath":"","authEnabled":false,"contentBg":"transparent","contentColor":"rgba(255,255,255,0.85)","contentFontSize":14,"contentLineHeight":1.6,"contentPaddingX":12,"contentPaddingY":12,"animationEnabled":true,"animationType":"fade","backgroundColor":"rgba(30,30,50,0.6)","backgroundOpacity":100,"backgroundEnabled":true,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.12)","borderWidth":1,"borderStyle":"solid","borderRadius":0,"paddingX":16,"paddingY":16,"shadowEnabled":false,"shadowOffsetX":0,"shadowOffsetY":4,"shadowBlur":12,"shadowSpread":0,"shadowColor":"rgba(0,0,0,0.3)","overflow":"hidden"}
```

#### 弹出框 `content-modal`

- **分类**：布局组件
- **说明**：弹出框/Modal 组件，为链接、按钮或事件绑定弹出框内容，点击触发弹出
- **默认尺寸**：480 × 320
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| modals | 弹出框列表 | pane-editor | 写前读实例 |  |  |
| modalStyle | 类型 | select | 可直写 |  |  |
| modalWidth | 弹出宽度 | number | 可直写 |  |  |
| modalMaxHeight | 最大高度(%) | number | 可直写 |  |  |
| okText | 确认按钮文案 | text | 可直写 |  |  |
| okButtonColor | 确认按钮颜色 | color | 可直写 |  |  |
| cancelText | 取消按钮文案 | text | 可直写 |  |  |
| cancelButtonColor | 取消按钮颜色 | color | 可直写 |  |  |
| formFields | 表单字段 | list-editor | 写前读实例 |  | 逐条添加：字段名（英文，提交用）+ 显示标签 + 控件类型 |
| ↳ name | 字段名 | text | 可直写 |  |  |
| ↳ label | 显示标签 | text | 可直写 |  |  |
| ↳ type | 控件类型 | select | 可直写 | "text" |  |
| ↳ placeholder | 占位提示 | text | 可直写 |  |  |
| ↳ options | 候选值 | textarea | 可直写 |  |  |
| ↳ required | 必填 | toggle | 可直写 |  |  |
| overlayColor | 遮罩颜色 | color | 可直写 |  |  |
| overlayBlur | 遮罩模糊 | toggle | 可直写 |  |  |
| overlayBlurAmount | 模糊强度 | number | 可直写 |  |  |
| closeOnClick | 点击遮罩关闭 | toggle | 可直写 |  |  |
| showCloseButton | 关闭按钮 | toggle | 可直写 |  |  |
| animationEnabled | 弹出动画 | toggle | 可直写 |  |  |
| containerColor | 容器文字色 | color | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| contentColor | 内容文字色 | color | 可直写 |  |  |
| contentFontSize | 内容字号 | number | 可直写 |  |  |
| contentLineHeight | 内容行高 | number | 可直写 |  |  |
| containerBg | 容器背景色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowBlur | 阴影模糊 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：`openModal`、`closeModal`

**默认配置（defaultConfig）**

```json
{"modals":"[\n  { \"id\": \"modal-1\", \"name\": \"弹出框 1\", \"title\": \"弹出标题\", \"content\": \"这里是弹出框内容，可以放置说明文字、表单或提示信息。\", \"bgColor\": null }\n]","modalStyle":"info","modalWidth":480,"modalMaxHeight":80,"okText":"确定","cancelText":"取消","okButtonColor":"#4f9eff","cancelButtonColor":"#666666","formFields":"[\n  { \"name\": \"username\", \"label\": \"用户名\", \"type\": \"text\", \"placeholder\": \"请输入用户名\", \"required\": true }\n]","overlayColor":"rgba(0,0,0,0.6)","overlayBlur":false,"overlayBlurAmount":4,"closeOnClick":true,"showCloseButton":true,"animationEnabled":true,"containerBg":"rgba(40,40,60,0.95)","containerColor":"#ffffff","titleColor":"#ffffff","titleFontSize":18,"contentColor":"rgba(255,255,255,0.85)","contentFontSize":14,"contentLineHeight":1.6,"borderRadius":12,"paddingX":24,"paddingY":24,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.12)","borderWidth":1,"borderStyle":"solid","shadowEnabled":true,"shadowBlur":40,"shadowColor":"rgba(0,0,0,0.5)"}
```

#### 抽屉 `content-drawer`

- **分类**：布局组件
- **说明**：抽屉/Drawer 组件，从四个边（上/下/左/右）滑动出现，为链接、按钮或事件绑定内容，点击触发弹出
- **默认尺寸**：320 × 480
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| modals | 抽屉列表 | pane-editor | 写前读实例 |  |  |
| modalStyle | 类型 | select | 可直写 |  |  |
| direction | 弹出方向 | select | 可直写 |  |  |
| drawerWidth | 宽度（水平方向） | number | 可直写 |  |  |
| drawerHeight | 高度（垂直方向） | number | 可直写 |  |  |
| okText | 确认按钮文案 | text | 可直写 |  |  |
| okButtonColor | 确认按钮颜色 | color | 可直写 |  |  |
| cancelText | 取消按钮文案 | text | 可直写 |  |  |
| cancelButtonColor | 取消按钮颜色 | color | 可直写 |  |  |
| formFields | 表单字段 | list-editor | 写前读实例 |  | 逐条添加：字段名（英文，提交用）+ 显示标签 + 控件类型 |
| ↳ name | 字段名 | text | 可直写 |  |  |
| ↳ label | 显示标签 | text | 可直写 |  |  |
| ↳ type | 控件类型 | select | 可直写 | "text" |  |
| ↳ placeholder | 占位提示 | text | 可直写 |  |  |
| ↳ options | 候选值 | textarea | 可直写 |  |  |
| ↳ required | 必填 | toggle | 可直写 |  |  |
| overlayColor | 遮罩颜色 | color | 可直写 |  |  |
| overlayBlur | 遮罩模糊 | toggle | 可直写 |  |  |
| overlayBlurAmount | 模糊强度 | number | 可直写 |  |  |
| closeOnClick | 点击遮罩关闭 | toggle | 可直写 |  |  |
| showCloseButton | 关闭按钮 | toggle | 可直写 |  |  |
| animationEnabled | 滑动动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| containerColor | 容器文字色 | color | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| contentColor | 内容文字色 | color | 可直写 |  |  |
| contentFontSize | 内容字号 | number | 可直写 |  |  |
| contentLineHeight | 内容行高 | number | 可直写 |  |  |
| containerBg | 容器背景色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| shadowEnabled | 阴影 | toggle | 可直写 |  |  |
| shadowBlur | 阴影模糊 | number | 可直写 |  |  |
| shadowColor | 阴影颜色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：`openDrawer`、`closeDrawer`

**默认配置（defaultConfig）**

```json
{"modals":"[\n  { \"id\": \"drawer-1\", \"name\": \"抽屉 1\", \"title\": \"抽屉标题\", \"content\": \"这里是抽屉内容，可以放置说明文字、表单或提示信息。\", \"bgColor\": null }\n]","modalStyle":"info","direction":"right","drawerWidth":380,"drawerHeight":400,"okText":"确定","cancelText":"取消","okButtonColor":"#4f9eff","cancelButtonColor":"#666666","formFields":"[\n  { \"name\": \"username\", \"label\": \"用户名\", \"type\": \"text\", \"placeholder\": \"请输入用户名\", \"required\": true }\n]","overlayColor":"rgba(0,0,0,0.6)","overlayBlur":false,"overlayBlurAmount":4,"closeOnClick":true,"showCloseButton":true,"animationEnabled":true,"animationDuration":300,"containerBg":"rgba(40,40,60,0.95)","containerColor":"#ffffff","titleColor":"#ffffff","titleFontSize":18,"contentColor":"rgba(255,255,255,0.85)","contentFontSize":14,"contentLineHeight":1.6,"borderRadius":12,"paddingX":24,"paddingY":24,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.12)","borderWidth":1,"borderStyle":"solid","shadowEnabled":true,"shadowBlur":40,"shadowColor":"rgba(0,0,0,0.5)"}
```

#### 折叠面板 `accordion`

- **分类**：布局组件
- **说明**：可展开/折叠的内容面板，支持手风琴模式和自定义样式
- **默认尺寸**：360 × 320
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| items | 面板列表 | list-editor | 写前读实例 |  | 每个条目 = 一个可展开/折叠的面板；icon 可选（material 图标名 / 图片链接 / emoji） |
| ↳ title | 面板标题 | text | 可直写 | "新面板" |  |
| ↳ content | 面板内容 | text | 可直写 | "" |  |
| ↳ icon | 图标 | icon-picker | 照抄实例 | "" | 点右侧图标按钮选择：内置图标 / 自定义图标 / emoji |
| ↳ iconColor | 图标颜色 | color | 可直写 | "" | 可选：单独设置该面板图标的颜色 |
| accordionMode | 手风琴模式 | toggle | 可直写 |  | 开启时同一时间只能展开一个面板 |
| defaultExpandFirst | 默认展开第一个 | toggle | 可直写 |  |  |
| headerBgColor | 头部背景色 | color | 可直写 |  |  |
| headerColor | 头部文字色 | color | 可直写 |  |  |
| headerFontSize | 头部字号 | number | 可直写 |  |  |
| itemIconSize | 图标尺寸 | number | 可直写 |  | 面板图标的独立尺寸，不受标题字号影响 |
| headerFontWeight | 头部字重 | select | 可直写 |  |  |
| headerHeight | 头部高度 | number | 可直写 |  |  |
| contentBgColor | 内容背景色 | color | 可直写 |  |  |
| contentColor | 内容文字色 | color | 可直写 |  |  |
| contentFontSize | 内容字号 | number | 可直写 |  |  |
| contentPadding | 内容内边距 | number | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| gap | 面板间距 | number | 可直写 |  |  |
| scaleFit | 随框缩放 | toggle | 可直写 |  | 开启后头部/内容字号与间距随组件框等比例缩放 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"items":[{"title":"面板一","content":"这是面板一的内容。","icon":"widgets"},{"title":"面板二","content":"这是面板二的内容。","icon":"settings"},{"title":"面板三","content":"这是面板三的内容。","icon":"info"}],"accordionMode":true,"defaultExpandFirst":true,"headerBgColor":"rgba(255,255,255,0.06)","headerColor":"#e0e0e0","headerFontSize":14,"headerFontWeight":"medium","headerHeight":44,"itemIconSize":16,"contentBgColor":"rgba(0,0,0,0.15)","contentColor":"rgba(255,255,255,0.7)","contentFontSize":13,"contentPadding":12,"borderEnabled":true,"borderColor":"rgba(255,255,255,0.1)","borderWidth":1,"borderRadius":6,"gap":8,"scaleFit":true}
```

#### 轮播 `carousel`

- **分类**：布局组件
- **说明**：幻灯片轮播组件，支持自动播放、左右箭头、指示点、淡入淡出/滑动切换
- **默认尺寸**：600 × 320
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| slides | 幻灯片数据 | list-editor | 写前读实例 |  | 逐条添加幻灯片，填写标题、描述、图片地址、背景色和图标即可；切换「接口读取」时由接口响应驱动 |
| ↳ title | 标题 | text | 可直写 |  |  |
| ↳ description | 描述 | textarea | 可直写 |  |  |
| ↳ imageUrl | 图片地址 | text | 可直写 |  |  |
| ↳ bgColor | 背景色 | color | 可直写 |  |  |
| ↳ icon | 图标 | icon-picker | 照抄实例 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| autoplay | 自动播放 | toggle | 可直写 |  |  |
| interval | 切换间隔(ms) | number | 可直写 |  |  |
| showArrows | 显示箭头 | toggle | 可直写 |  |  |
| showDots | 显示指示点 | toggle | 可直写 |  |  |
| transition | 切换动画 | select | 可直写 |  |  |
| arrowColor | 箭头颜色 | color | 可直写 |  |  |
| dotColor | 指示点颜色 | color | 可直写 |  |  |
| dotActiveColor | 激活点颜色 | color | 可直写 |  |  |
| titleColor | 标题色 | color | 可直写 |  |  |
| descColor | 描述色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| descFontSize | 描述字号 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| objectFit | 图片填充 | select | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"slides":[{"title":"轮播一","description":"这是第一张幻灯片的内容描述。","imageUrl":"","bgColor":"rgba(255,152,0,0.15)","icon":"auto_awesome"},{"title":"轮播二","description":"这是第二张幻灯片的内容描述。","imageUrl":"","bgColor":"rgba(33,150,243,0.15)","icon":"speed"},{"title":"轮播三","description":"这是第三张幻灯片的内容描述。","imageUrl":"","bgColor":"rgba(76,175,80,0.15)","icon":"whatshot"}],"autoplay":true,"interval":4000,"showArrows":true,"showDots":true,"transition":"slide","arrowColor":"rgba(255,255,255,0.8)","dotColor":"rgba(255,255,255,0.3)","dotActiveColor":"#ffffff","titleColor":"#ffffff","titleFontSize":22,"descColor":"rgba(255,255,255,0.7)","descFontSize":14,"borderRadius":8,"objectFit":"cover"}
```

#### 列表 `list`

- **分类**：布局组件
- **说明**：通用列表组件，支持图标/头像、副标题、徽章、分隔线、水平/垂直布局
- **默认尺寸**：300 × 240
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| items | 列表数据 | list-editor | 写前读实例 |  | 逐条添加列表项，填写文本、副标题、徽章、图标或头像即可，无需编写代码 |
| ↳ text | 文本 | text | 可直写 |  |  |
| ↳ subtext | 副标题 | text | 可直写 |  |  |
| ↳ badge | 徽章 | text | 可直写 |  |  |
| ↳ icon | 图标 | icon-picker | 照抄实例 |  |  |
| ↳ avatarUrl | 头像图片地址 | text | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| layout | 排列方向 | select | 可直写 |  |  |
| showDivider | 分隔线 | toggle | 可直写 |  |  |
| showIcon | 显示图标 | toggle | 可直写 |  |  |
| itemHeight | 项高度 | number | 可直写 |  |  |
| gap | 项间距 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| textFontSize | 文字字号 | number | 可直写 |  |  |
| textFontWeight | 文字字重 | select | 可直写 |  |  |
| subtextColor | 副标题颜色 | color | 可直写 |  |  |
| subtextFontSize | 副标题字号 | number | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| itemBgColor | 项背景色 | color | 可直写 |  |  |
| itemHoverColor | 悬停色 | color | 可直写 |  |  |
| dividerColor | 分隔线颜色 | color | 可直写 |  |  |
| badgeColor | 徽章文字色 | color | 可直写 |  |  |
| badgeBgColor | 徽章背景色 | color | 可直写 |  |  |
| iconSize | 图标大小 | number | 可直写 |  |  |
| avatarSize | 头像大小 | number | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"items":[{"text":"列表项一","subtext":"","icon":"star","avatarUrl":"","badge":""},{"text":"列表项二","subtext":"","icon":"info","avatarUrl":"","badge":""},{"text":"列表项三","subtext":"","icon":"check_circle","avatarUrl":"","badge":""}],"layout":"vertical","showDivider":true,"showIcon":true,"itemHeight":48,"textColor":"rgba(255,255,255,0.85)","textFontSize":14,"textFontWeight":"normal","subtextColor":"rgba(255,255,255,0.45)","subtextFontSize":12,"dividerColor":"rgba(255,255,255,0.08)","bgColor":"transparent","itemBgColor":"transparent","itemHoverColor":"rgba(255,255,255,0.04)","badgeColor":"#FF9800","badgeBgColor":"rgba(255,152,0,0.15)","borderEnabled":false,"borderColor":"rgba(255,255,255,0.1)","borderWidth":1,"borderRadius":6,"paddingX":0,"paddingY":0,"gap":0,"iconSize":20,"avatarSize":36}
```

#### 水平步骤条 `steps`

- **分类**：布局组件
- **说明**：水平流程步骤指示器，支持圆点/数字/方形样式、完成/进行/未开始状态
- **默认尺寸**：480 × 120
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| steps | 步骤数据 | list-editor | 写前读实例 |  | 逐条添加步骤，填写标题和描述即可；切换「接口读取」时由接口响应驱动 |
| ↳ title | 标题 | text | 可直写 |  |  |
| ↳ description | 描述 | text | 可直写 |  |  |
| current | 当前步骤 | number | 可直写 |  | 0 表示第一步正在进行，从 0 开始计数；接口返回数字或 current 字段时自动更新 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| variant | 样式 | select | 可直写 |  |  |
| showDescription | 显示描述 | toggle | 可直写 |  |  |
| showLastConnector | 末尾连接线 | toggle | 可直写 |  | 在最后一步之后继续绘制连接线，形成闭环 |
| stepSize | 步骤点大小 | number | 可直写 |  |  |
| gap | 步骤间距 | number | 可直写 |  | 相邻步骤之间的距离，垂直模式下同时保证连接线最小长度 |
| activeColor | 进行中颜色 | color | 可直写 |  |  |
| completedColor | 已完成颜色 | color | 可直写 |  |  |
| pendingColor | 未开始颜色 | color | 可直写 |  |  |
| activeBgColor | 进行中背景 | color | 可直写 |  |  |
| completedBgColor | 已完成背景 | color | 可直写 |  |  |
| connectorColor | 连接线颜色 | color | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| descColor | 描述颜色 | color | 可直写 |  |  |
| descFontSize | 描述字号 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"steps":[{"title":"步骤一","description":"填写信息"},{"title":"步骤二","description":"确认信息"},{"title":"步骤三","description":"完成提交"}],"current":1,"variant":"dot","showDescription":true,"showLastConnector":false,"gap":0,"activeColor":"#FF9800","completedColor":"#4CAF50","pendingColor":"rgba(255,255,255,0.25)","activeBgColor":"rgba(255,152,0,0.15)","completedBgColor":"rgba(76,175,80,0.15)","connectorColor":"rgba(255,255,255,0.15)","titleColor":"rgba(255,255,255,0.85)","titleFontSize":14,"descColor":"rgba(255,255,255,0.45)","descFontSize":12,"stepSize":28,"direction":"horizontal"}
```

#### 垂直步骤条 `steps-vertical`

- **分类**：布局组件
- **说明**：垂直流程步骤指示器，支持圆点/数字/方形样式、完成/进行/未开始状态
- **默认尺寸**：260 × 340
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| steps | 步骤数据 | list-editor | 写前读实例 |  | 逐条添加步骤，填写标题和描述即可；切换「接口读取」时由接口响应驱动 |
| ↳ title | 标题 | text | 可直写 |  |  |
| ↳ description | 描述 | text | 可直写 |  |  |
| current | 当前步骤 | number | 可直写 |  | 0 表示第一步正在进行，从 0 开始计数；接口返回数字或 current 字段时自动更新 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| variant | 样式 | select | 可直写 |  |  |
| showDescription | 显示描述 | toggle | 可直写 |  |  |
| showLastConnector | 末尾连接线 | toggle | 可直写 |  | 在最后一步之后继续绘制连接线，形成闭环 |
| stepSize | 步骤点大小 | number | 可直写 |  |  |
| gap | 步骤间距 | number | 可直写 |  | 相邻步骤之间的距离，垂直模式下同时保证连接线最小长度 |
| activeColor | 进行中颜色 | color | 可直写 |  |  |
| completedColor | 已完成颜色 | color | 可直写 |  |  |
| pendingColor | 未开始颜色 | color | 可直写 |  |  |
| activeBgColor | 进行中背景 | color | 可直写 |  |  |
| completedBgColor | 已完成背景 | color | 可直写 |  |  |
| connectorColor | 连接线颜色 | color | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| descColor | 描述颜色 | color | 可直写 |  |  |
| descFontSize | 描述字号 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"steps":[{"title":"步骤一","description":"填写信息"},{"title":"步骤二","description":"确认信息"},{"title":"步骤三","description":"完成提交"}],"current":1,"variant":"dot","showDescription":true,"showLastConnector":false,"gap":8,"activeColor":"#FF9800","completedColor":"#4CAF50","pendingColor":"rgba(255,255,255,0.25)","activeBgColor":"rgba(255,152,0,0.15)","completedBgColor":"rgba(76,175,80,0.15)","connectorColor":"rgba(255,255,255,0.15)","titleColor":"rgba(255,255,255,0.85)","titleFontSize":14,"descColor":"rgba(255,255,255,0.45)","descFontSize":12,"stepSize":28,"direction":"vertical"}
```

#### 时间线 `timeline`

- **分类**：布局组件
- **说明**：时间轴组件，支持左侧/右侧/交替三种布局模式，展示事件时间序列
- **默认尺寸**：400 × 320
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| items | 时间线数据 | list-editor | 写前读实例 |  | 逐条添加事件，填写标题/描述/时间/颜色即可；切换「接口读取」时由接口响应驱动 |
| ↳ title | 标题 | text | 可直写 |  |  |
| ↳ content | 描述 | text | 可直写 |  |  |
| ↳ timestamp | 时间 | text | 可直写 |  |  |
| ↳ color | 圆点颜色 | color | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| mode | 布局模式 | select | 可直写 |  |  |
| dotSize | 圆点大小 | number | 可直写 |  |  |
| itemGap | 项间距 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| dotColor | 圆点颜色 | color | 可直写 |  |  |
| lineColor | 连线颜色 | color | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| contentColor | 内容颜色 | color | 可直写 |  |  |
| timestampColor | 时间戳颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| contentFontSize | 内容字号 | number | 可直写 |  |  |
| timestampFontSize | 时间戳字号 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"items":[{"title":"事件一","content":"这是事件一的内容描述。","timestamp":"2024-01-01","color":""},{"title":"事件二","content":"这是事件二的内容描述。","timestamp":"2024-03-15","color":""},{"title":"事件三","content":"这是事件三的内容描述。","timestamp":"2024-06-30","color":""}],"mode":"left","dotSize":12,"lineColor":"rgba(255,255,255,0.15)","dotColor":"#FF9800","titleColor":"rgba(255,255,255,0.85)","titleFontSize":14,"contentColor":"rgba(255,255,255,0.6)","contentFontSize":13,"timestampColor":"rgba(255,255,255,0.35)","timestampFontSize":12,"itemGap":20,"paddingX":16}
```

#### 面包屑 `breadcrumb`

- **分类**：布局组件
- **说明**：页面导航路径指示器，支持图标/文本分隔符、链接点击跳转
- **默认尺寸**：400 × 48
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| items | 面包屑项 | list-editor | 写前读实例 |  | 逐条添加面包屑；图标走选择器（同导航栏，支持自定义图标），链接可新窗口打开 |
| ↳ label | 标签 | text | 可直写 |  |  |
| ↳ href | 链接 | text | 可直写 |  |  |
| ↳ icon | 图标 | icon-picker | 照抄实例 | "material:folder" |  |
| ↳ newTab | 新窗口打开 | toggle | 可直写 |  |  |
| ↳ linkType | 链接类型 | select | 可直写 | "url" |  |
| ↳ sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| itemLabelField | 响应·标签字段 | text | 可直写 |  | 接口每一项里代表标题的字段名，支持点路径如 nested.title |
| itemHrefField | 响应·链接字段 | text | 可直写 |  | 接口每一项里代表跳转链接的字段名 |
| itemIconField | 响应·图标字段 | text | 可直写 |  | 接口每一项里代表图标的字段名，如 iconName |
| separator | 分隔符样式 | select | 可直写 |  |  |
| separatorText | 分隔文本 | text | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 当前项颜色 | color | 可直写 |  |  |
| iconColor | 分隔符颜色 | color | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 字重 | select | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"items":[{"label":"首页","href":"/","icon":"material:home","newTab":false},{"label":"分类","href":"","icon":"material:folder","newTab":false},{"label":"当前页","href":"","icon":"material:article","newTab":false}],"separator":"chevron","separatorText":"/","textColor":"rgba(255,255,255,0.6)","activeColor":"#ffffff","fontSize":14,"fontWeight":"normal","iconColor":"rgba(255,255,255,0.3)","bgColor":"transparent","paddingX":12,"paddingY":8,"borderRadius":6,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.1)","borderWidth":1}
```

#### 页头 `page-header`

- **分类**：布局组件
- **说明**：页面标题区域，支持标题、副标题、返回按钮、水平/垂直布局
- **默认尺寸**：600 × 120
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  |  |
| subtitle | 副标题 | text | 可直写 |  |  |
| showBack | 显示返回按钮 | toggle | 可直写 |  |  |
| backText | 返回文字 | text | 可直写 |  |  |
| backIcon | 返回图标 | icon-picker | 照抄实例 |  |  |
| backAction | 返回点击行为 | select | 可直写 |  |  |
| backHref | 跳转链接 | text | 可直写 |  |  |
| backNewTab | 新窗口打开链接 | toggle | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| titleField | 标题字段路径 | text | 可直写 |  | 从接口响应取标题，点路径取值 |
| subtitleField | 副标题字段路径 | text | 可直写 |  | 从接口响应取副标题，点路径取值 |
| layout | 标题布局 | select | 可直写 |  |  |
| align | 对齐方式 | select | 可直写 |  |  |
| gap | 标题间距 | number | 可直写 |  |  |
| paddingX | 水平内边距 | number | 可直写 |  |  |
| paddingY | 垂直内边距 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| titleFontWeight | 标题字重 | select | 可直写 |  |  |
| subtitleColor | 副标题颜色 | color | 可直写 |  |  |
| subtitleFontSize | 副标题字号 | number | 可直写 |  |  |
| backColor | 返回文字色 | color | 可直写 |  |  |
| backFontSize | 返回字号 | number | 可直写 |  |  |
| iconColor | 图标颜色 | color | 可直写 |  |  |
| iconSize | 图标大小 | number | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"title":"页面标题","subtitle":"这是页面的副标题描述","showBack":true,"backText":"返回","backIcon":"material:arrow_back","backAction":"back","backHref":"","backNewTab":false,"titleField":"title","subtitleField":"subtitle","titleColor":"#ffffff","titleFontSize":24,"titleFontWeight":"bold","subtitleColor":"rgba(255,255,255,0.5)","subtitleFontSize":14,"backColor":"rgba(255,255,255,0.5)","backFontSize":13,"iconColor":"rgba(255,255,255,0.5)","iconSize":18,"bgColor":"transparent","paddingX":24,"paddingY":20,"borderRadius":0,"borderEnabled":false,"borderColor":"rgba(255,255,255,0.1)","borderWidth":1,"layout":"vertical","align":"left","gap":8}
```

#### 水平分割线 `divider`

- **分类**：布局组件
- **说明**：水平分割线，支持实线/虚线/点线/渐变，可带文字与数据源
- **默认尺寸**：360 × 48
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| variant | 样式 | select | 可直写 |  |  |
| color | 颜色 | color | 可直写 |  |  |
| gradientColor | 渐变主色 | color | 可直写 |  |  |
| thickness | 粗细 | number | 可直写 |  |  |
| widthMode | 宽度 | select | 可直写 |  |  |
| widthValue | 固定宽度(px) | number | 可直写 |  |  |
| align | 水平对齐 | select | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| gap | 文字与线间距 | number | 可直写 |  |  |
| text | 文字 | text | 可直写 |  |  |
| textAlign | 文字位置 | select | 可直写 |  |  |
| fontSize | 文字字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| textBg | 文字背景 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"variant":"solid","color":"rgba(255,255,255,0.12)","gradientColor":"rgba(255,255,255,0.12)","thickness":1,"widthMode":"full","widthValue":320,"align":"center","paddingX":8,"paddingY":0,"gap":12,"text":"","textAlign":"center","fontSize":14,"textColor":"rgba(255,255,255,0.6)","textBg":"transparent"}
```

#### 垂直分割线 `divider-vertical`

- **分类**：布局组件
- **说明**：垂直分割线，支持实线/虚线/点线/渐变，默认居中于容器
- **默认尺寸**：20 × 160
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| variant | 样式 | select | 可直写 |  |  |
| color | 颜色 | color | 可直写 |  |  |
| gradientColor | 渐变主色 | color | 可直写 |  |  |
| thickness | 粗细 | number | 可直写 |  |  |
| heightMode | 长度 | select | 可直写 |  |  |
| heightValue | 固定长度(px) | number | 可直写 |  |  |
| align | 垂直对齐 | select | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"orientation":"vertical","variant":"solid","color":"rgba(255,255,255,0.12)","gradientColor":"rgba(255,255,255,0.12)","thickness":1,"heightMode":"full","heightValue":120,"align":"center","paddingX":8,"paddingY":0}
```

#### 警告提示 `alert`

- **分类**：布局组件
- **说明**：警告横幅，支持 success/info/warning/error 四种类型、可关闭
- **默认尺寸**：400 × 60
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| severity | 类型 | select | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showDescription | 显示描述 | toggle | 可直写 |  |  |
| description | 描述 | textarea | 可直写 |  |  |
| showIcon | 显示图标 | toggle | 可直写 |  |  |
| iconMode | 图标来源 | select | 可直写 |  |  |
| icon | 自定义图标 | icon-picker | 照抄实例 |  |  |
| iconColor | 图标颜色 | color | 可直写 |  |  |
| closable | 可关闭 | toggle | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| titleField | 标题字段路径 | text | 可直写 |  |  |
| descriptionField | 描述字段路径 | text | 可直写 |  |  |
| variant | 风格 | select | 可直写 |  |  |
| customColors | 自定义颜色 | toggle | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| descriptionColor | 描述颜色 | color | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| iconSize | 图标大小 | number | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| fontSize | 描述字号 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"severity":"info","title":"提示标题","showTitle":true,"description":"这是一段描述文字","showDescription":true,"showIcon":true,"iconMode":"type","icon":"material:warning","iconColor":"","closable":false,"variant":"standard","customColors":false,"titleColor":"","descriptionColor":"","paddingX":14,"paddingY":10,"iconSize":22,"fontSize":14,"titleFontSize":15,"borderRadius":6,"titleField":"title","descriptionField":"description"}
```

#### 文字提示 `tooltip`

- **分类**：布局组件
- **说明**：悬浮/点击展示提示文字，支持四方向、箭头、主题色
- **默认尺寸**：120 × 30
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| triggerText | 触发文字 | text | 可直写 |  |  |
| triggerStyle | 触发形态 | select | 可直写 |  |  |
| triggerIcon | 触发图标 | icon-picker | 照抄实例 |  |  |
| text | 提示内容 | textarea | 可直写 |  |  |
| placement | 方向 | select | 可直写 |  |  |
| trigger | 触发方式 | select | 可直写 |  |  |
| showArrow | 显示箭头 | toggle | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| textField | 内容字段路径 | text | 可直写 |  |  |
| iconColor | 图标颜色 | color | 可直写 |  |  |
| triggerIconSize | 图标大小 | number | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| padding | 内边距 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| maxWidth | 最大宽度 | number | 可直写 |  |  |
| triggerColor | 触发文字色 | color | 可直写 |  |  |
| triggerUnderline | 触发文字下划线 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"这是一段提示文字","placement":"top","trigger":"hover","triggerStyle":"icon-text","triggerIcon":"material:info","triggerIconSize":16,"iconColor":"","showArrow":true,"bgColor":"rgba(50,50,50,0.9)","textColor":"#ffffff","fontSize":12,"padding":6,"borderRadius":4,"maxWidth":200,"triggerText":"悬停查看","triggerColor":"rgba(255,255,255,0.7)","triggerUnderline":true,"textField":"text"}
```

### 分类：ccat_form（17）

#### 表单容器 `form-container`

- **分类**：表单组件
- **说明**：表单容器
- **默认尺寸**：320 × 360
- **能力**：resizable/draggable/embeddable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| __formFields | 表单字段 | form-fields | 写前读实例 |  |  |
| submitMethod | 提交方式 | select | 可直写 |  |  |
| submitUrl | 提交地址 | text | 可直写 |  | 留空则提交功能不生效，仅展示结构 |
| authToken | 认证方式 | select | 可直写 |  |  |
| afterAction | 成功后动作 | select | 可直写 |  |  |
| redirectUrl | 跳转地址 | text | 可直写 |  |  |
| okMessage | 成功提示 | text | 可直写 |  |  |
| afterWriteVar | 写入变量名 | text | 可直写 |  | 提交成功后把响应写入该场景变量 |
| afterRefreshSourceIds | 刷新组件数据源 | text | 可直写 |  | 提交成功后重新拉取这些组件绑定的接口 |
| afterEventId | 触发的事件ID | text | 可直写 |  | 提交成功后派发该事件绑定 |
| errMessage | 失败提示 | text | 可直写 |  |  |
| loadingHint | 提交时加载态 | toggle | 可直写 |  | 提交期间按钮显示加载转圈并禁用，防止重复提交 |
| showHeader | 显示标题区 | toggle | 可直写 |  | 需同时填写标题或副标题后生效 |
| title | 标题 | text | 可直写 |  |  |
| subtitle | 副标题 | text | 可直写 |  |  |
| showSubmit | 显示提交按钮 | toggle | 可直写 |  |  |
| submitText | 按钮文字 | text | 可直写 |  |  |
| submitWidthMode | 按钮宽度 | select | 可直写 |  |  |
| submitWidth | 固定宽度 | number | 可直写 |  |  |
| submitAlign | 按钮对齐 | select | 可直写 |  |  |
| submitBgColor | 按钮背景色 | color | 可直写 |  |  |
| submitTextColor | 按钮文字色 | color | 可直写 |  |  |
| showReset | 显示重置按钮 | toggle | 可直写 |  |  |
| resetText | 重置文字 | text | 可直写 |  |  |
| resetVariant | 重置样式 | select | 可直写 |  |  |
| columns | 列数 | number | 可直写 |  | 空态占位示意图的列数；发布端子控件按画布位置自由排布，不受列数约束 |
| fieldGap | 控件间距 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| bgEnabled | 背景 | toggle | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| borderEnabled | 边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"submitMethod":"POST","submitUrl":"","authToken":false,"afterAction":"none","afterWriteVar":"","afterRefreshSourceIds":[],"afterEventId":"","redirectUrl":"","okMessage":"提交成功","errMessage":"提交失败","loadingHint":true,"showHeader":false,"title":"","subtitle":"","columns":1,"showSubmit":true,"submitText":"提交","submitWidthMode":"full","submitWidth":180,"submitAlign":"center","submitBgColor":"#1976d2","submitTextColor":"#ffffff","showReset":false,"resetText":"重置","resetVariant":"outlined","bgEnabled":true,"bgColor":"rgba(255,255,255,0.04)","borderEnabled":true,"borderColor":"#4c5b70","borderRadius":6,"paddingX":16,"paddingY":12,"fieldGap":10}
```

#### 按钮 `form-button`

- **分类**：表单组件
- **说明**：表单按钮
- **默认尺寸**：120 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| text | 按钮文字 | text | 可直写 |  |  |
| variant | 样式 | select | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  | 控制按钮高度与左右内距（宽度由文字与图标决定）；文字大小请用下方「字号」 |
| fullWidth | 宽度撑满 | toggle | 可直写 |  | 开：按钮铺满拖动框（宽高都随框拉伸），此时下方对齐/缩放设置不生效；关：按内容自然尺寸显示，在拖动框内居中并可等比缩放 |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 字重 | number | 可直写 |  |  |
| letterSpacing | 字间距 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| borderColor | 边框色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  |  |
| icon | 图标 | icon-picker | 照抄实例 |  |  |
| iconPosition | 图标位置 | select | 可直写 |  |  |
| iconGap | 图标间距 | number | 可直写 |  | 图标与文字之间的距离（像素） |
| iconOnly | 纯图标按钮 | toggle | 可直写 |  | 仅显示图标，隐藏按钮文字 |
| __action | 点击行为 | button-action | 非数据 |  | 配置按钮点击后触发的行为（跳转/打开链接/弹窗/调用接口等），映射为事件绑定 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：内容按设计基准等比放大/缩小并居中（保持比例、不拉伸变形），拖动框连续改变尺寸时实时跟随；关：始终按原始尺寸显示 |
| align | 水平对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的水平位置 |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的垂直位置；默认居中 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"提交","variant":"contained","size":"medium","bgColor":"#1976d2","textColor":"#ffffff","fontSize":14,"fontWeight":500,"letterSpacing":0,"borderRadius":4,"borderColor":"","borderWidth":1,"shadow":"none","icon":"","iconPosition":"left","iconGap":6,"iconOnly":false,"fullWidth":false,"disabled":false,"scaleFit":true,"align":"center","vAlign":"center"}
```

#### 输入框 `form-input`

- **分类**：表单组件
- **说明**：单行文本输入框
- **默认尺寸**：280 × 56
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签 | text | 可直写 |  |  |
| placeholder | 占位文字 | text | 可直写 |  |  |
| value | 默认值 | text | 可直写 |  |  |
| inputType | 类型 | select | 可直写 |  |  |
| labelPlacement | 标签位置 | select | 可直写 |  | 内置悬浮：标题常驻边框左上角缺口（经典 Material 风格），占位提示信息常驻输入框内；外部上方：标签在输入框上方；无标签：仅显示占位文字 |
| required | 必填 | toggle | 可直写 |  |  |
| clearable | 一键清空 | toggle | 可直写 |  | 输入内容非空时显示清除按钮 |
| maxLength | 最大长度 | number | 可直写 |  | 允许输入的最大字符数，0 表示不限制 |
| showCount | 字数统计 | toggle | 可直写 |  | 在输入框下方显示已输入/限制字符数 |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| readonly | 只读 | toggle | 可直写 |  | 可聚焦、可复制，但不能编辑 |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| focusBorderColor | 聚焦边框色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  | 输入框内文字的粗细（标题标签字重由 MUI 控制，此处仅作用于输入内容） |
| labelColor | 标签颜色 | color | 可直写 |  | 悬浮/上方标签的文字颜色，留空跟随输入文字色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 内置悬浮与外部上方标签均生效；0 或留空表示跟随输入框字号 |
| labelBgColor | 标签背景色 | color | 可直写 |  | 内置悬浮标签的底色，留空跟随输入框背景色（形成无缝缺口）；可设为对比色做成徽章 |
| labelRadius | 标签背景圆角 | number | 可直写 |  | 标签背景胶囊的圆角(px)，0 为直角；控制背景形状 |
| labelGap | 标签间距 | number | 可直写 |  | 外部上方标签与输入框之间的间距（像素）；仅「外部上方」标签位置生效 |
| helperText | 帮助文字 | text | 可直写 |  | 输入框下方常驻说明文字，校验出错时让位于错误提示 |
| prefixText | 前缀文本 | text | 可直写 |  | 显示在输入框左侧的固定文字（如 ¥、+86） |
| suffixText | 后缀文本 | text | 可直写 |  | 显示在输入框右侧的固定文字（如 元、kg、%） |
| paddingX | 水平内边距 | number | 可直写 |  | 输入内容与左右边框的距离(px)，默认 14 |
| align | 文字对齐 | select | 可直写 |  | 输入文字的对齐方式 |
| autocomplete | 自动填充 | select | 可直写 |  | 提示浏览器自动填充（登录/地址场景） |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`input`、`change`、`focus`、`blur`、`keyup`
**动作**：无

**默认配置（defaultConfig）**

```json
{"label":"姓名","placeholder":"请输入姓名","value":"","inputType":"text","labelPlacement":"inside","required":false,"clearable":false,"maxLength":0,"showCount":false,"disabled":false,"readonly":false,"errorColor":"#f44336","bgColor":"#ffffff","textColor":"#333333","borderColor":"#d0d0d8","borderWidth":1,"focusBorderColor":"#1976d2","borderRadius":4,"fontSize":14,"fontWeight":"normal","labelColor":"","labelFontSize":0,"labelBgColor":"","labelRadius":4,"labelGap":4,"helperText":"","prefixText":"","suffixText":"","paddingX":14,"align":"left","autocomplete":""}
```

#### 文本域 `form-textarea`

- **分类**：表单组件
- **说明**：多行文本输入框
- **默认尺寸**：280 × 120
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |
| fieldName | 字段名 | text | 可直写 |  |  |
| label | 标签 | text | 可直写 |  |  |
| placeholder | 占位文字 | text | 可直写 |  |  |
| value | 默认值 | text | 可直写 |  |  |
| rows | 行数 | number | 可直写 |  |  |
| labelPlacement | 标签位置 | select | 可直写 |  | 内置悬浮：标题常驻边框左上角缺口（经典 Material 风格），占位提示信息常驻输入框内；外部上方：标签在输入框上方；无标签：仅显示占位文字 |
| required | 必填 | toggle | 可直写 |  |  |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| focusBorderColor | 聚焦边框色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  | 文本域内文字的粗细 |
| labelColor | 标签颜色 | color | 可直写 |  | 悬浮/上方标签的文字颜色，留空跟随输入文字色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 内置悬浮与外部上方标签均生效；0 或留空表示跟随文本域字号 |
| labelBgColor | 标签背景色 | color | 可直写 |  | 内置悬浮标签的底色，留空跟随文本域背景色（形成无缝缺口）；可设为对比色做成徽章 |
| labelRadius | 标签背景圆角 | number | 可直写 |  | 标签背景胶囊的圆角(px)，0 为直角；控制背景形状 |
| labelGap | 标签间距 | number | 可直写 |  | 外部上方标签与文本域之间的间距（像素）；仅「外部上方」标签位置生效 |
| helperText | 帮助文字 | text | 可直写 |  | 文本域下方常驻说明文字，校验出错时让位于错误提示 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`input`、`change`、`focus`、`blur`、`keyup`
**动作**：无

**默认配置（defaultConfig）**

```json
{"label":"留言","placeholder":"请输入留言内容","value":"","rows":4,"labelPlacement":"inside","required":false,"disabled":false,"errorColor":"#f44336","bgColor":"#ffffff","textColor":"#333333","borderColor":"#d0d0d8","focusBorderColor":"#1976d2","borderRadius":4,"fontSize":14,"fontWeight":"normal","labelColor":"","labelFontSize":0,"labelBgColor":"","labelRadius":4,"labelGap":4,"helperText":""}
```

#### 下拉选择 `form-select`

- **分类**：表单组件
- **说明**：下拉选择框
- **默认尺寸**：280 × 56
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |
| fieldName | 字段名 | text | 可直写 |  |  |
| label | 标签 | text | 可直写 |  |  |
| items | 选项列表 | list-editor | 写前读实例 |  | 逐条添加选项：显示名、提交值、图标；切换「接口读取」时改由接口响应驱动 |
| ↳ label | 显示名 | text | 可直写 |  |  |
| ↳ value | 提交值 | text | 可直写 |  |  |
| ↳ icon | 图标 | icon-picker | 照抄实例 |  |  |
| placeholder | 占位/未选提示 | text | 可直写 |  | 留空则默认选中首项；填写后下拉初始为空（可表达未选择），必填校验能正确拦截 |
| selectedIndex | 默认选中索引 | number | 可直写 |  | 有占位提示时：0=未选，>0=跳过占位的第 N 项 |
| labelPlacement | 标签位置 | select | 可直写 |  | 内置悬浮：标题常驻边框左上角缺口（Material 风格）；外部上方：标签在框上方；无标签：仅显示占位/选中文字 |
| helperText | 帮助文字 | text | 可直写 |  | 字段下方常驻说明，校验出错时让位于错误提示 |
| clearable | 一键清空 | toggle | 可直写 |  | 已选择时显示清除按钮，清空后回到未选状态 |
| required | 必填 | toggle | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiValueField | 选项值字段 | text | 可直写 |  | 接口返回对象的取值字段作为提交值；留空依次回退 id → value |
| apiLabelField | 选项显示字段 | text | 可直写 |  | 接口返回对象的显示字段作为下拉文字；留空依次回退 name → label → text → 值 |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| focusBorderColor | 聚焦边框色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| contentPaddingX | 内容左右内边距 | number | 可直写 |  | 选中文字距框左侧的距离(px)，右侧会自动为箭头留位；窄框（如语言切换器）可设 0 避免文字被截断 |
| fontWeight | 文字字重 | select | 可直写 |  | 下拉框内文字的粗细 |
| labelColor | 标签颜色 | color | 可直写 |  | 悬浮/上方标签的文字颜色，留空跟随输入文字色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 内置悬浮与外部上方标签均生效；0 或留空表示跟随下拉框字号 |
| labelBgColor | 标签背景色 | color | 可直写 |  | 内置悬浮标签的底色，留空跟随下拉框背景色（形成无缝缺口）；可设为对比色做成徽章 |
| labelRadius | 标签背景圆角 | number | 可直写 |  | 标签背景胶囊的圆角(px)，0 为直角；控制背景形状 |
| labelGap | 标签间距 | number | 可直写 |  | 外部上方标签与下拉框之间的间距（像素）；仅「外部上方」标签位置生效 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`input`、`change`、`focus`、`blur`、`keyup`
**动作**：无

**默认配置（defaultConfig）**

```json
{"label":"城市","items":[{"label":"北京","value":"北京"},{"label":"上海","value":"上海"},{"label":"广州","value":"广州"},{"label":"深圳","value":"深圳"}],"placeholder":"","selectedIndex":0,"labelPlacement":"inside","helperText":"","clearable":false,"required":false,"disabled":false,"bgColor":"#ffffff","textColor":"#333333","borderColor":"#d0d0d8","borderWidth":1,"focusBorderColor":"#1976d2","borderRadius":4,"fontSize":14,"contentPaddingX":14,"fontWeight":"normal","labelColor":"","labelFontSize":0,"labelBgColor":"","labelRadius":4,"labelGap":4}
```

#### 复选框 `form-checkbox`

- **分类**：表单组件
- **说明**：复选框
- **默认尺寸**：200 × 42
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签文字 | text | 可直写 |  |  |
| checked | 默认勾选 | toggle | 可直写 |  |  |
| indeterminate | 半选状态 | toggle | 可直写 |  | 显示为半选（横线）图标，常用于「全选」母项；优先于勾选状态 |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| helperText | 帮助文字 | text | 可直写 |  | 复选框下方常驻说明文字，校验出错时让位于错误提示 |
| required | 必填 | toggle | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：内容按设计基准等比放大/缩小并居中（保持比例、不拉伸变形），拖动框连续改变尺寸时实时跟随；关：始终按原始尺寸显示 |
| align | 水平对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的水平位置 |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的垂直位置；默认居中 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| accentColor | 选中颜色 | color | 可直写 |  |  |
| uncheckedColor | 未选中颜色 | color | 可直写 |  | 未勾选时方框的颜色，留空跟随选中颜色 |
| fontSize | 字号 | number | 可直写 |  |  |
| bgColor | 底色 | color | 可直写 |  | 留空为透明；底色挂在缩放内层，会随拖动框一起放大缩小 |
| borderColor | 边框色 | color | 可直写 |  | 留空无边框；配合下方圆角使用 |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 | 0 | 面板值 × 10 = 实际像素（与表单组其它控件同一口径）；需设置底色或边框后才可见 |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| opacity | 不透明度 | slider | 可直写 | 1 |  |
| fontWeight | 标签字重 | select | 可直写 | 400 |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"同意服务条款","checked":false,"indeterminate":false,"labelPlacement":"right","helperText":"","required":false,"validateMessage":"","errorColor":"#f44336","disabled":false,"size":"medium","textColor":"#333333","accentColor":"#1976d2","fontSize":14,"scaleFit":true,"align":"center","vAlign":"center"}
```

#### 单选组 `form-radio`

- **分类**：表单组件
- **说明**：单选按钮组
- **默认尺寸**：280 × 100
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 组标签 | text | 可直写 |  |  |
| items | 选项列表 | list-editor | 写前读实例 |  | 逐条添加选项：显示名、提交值、图标；切换「接口读取」时改由接口响应驱动 |
| ↳ label | 显示名 | text | 可直写 |  |  |
| ↳ value | 提交值 | text | 可直写 |  |  |
| ↳ icon | 图标 | icon-picker | 照抄实例 |  |  |
| selectedIndex | 默认选中索引 | number | 可直写 |  | 对应选项列表中的第 N 项（0 起）；超出范围则不预选；接口模式下恒取第 1 项 |
| direction | 排列方向 | select | 可直写 |  |  |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| helperText | 帮助文字 | text | 可直写 |  | 选项组下方常驻说明文字，校验出错时让位于错误提示 |
| required | 必填 | toggle | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiValueField | 选项值字段 | text | 可直写 |  | 接口返回对象的取值字段作为提交值；留空依次回退 id → value |
| apiLabelField | 选项显示字段 | text | 可直写 |  | 接口返回对象的显示字段作为选项文字；留空依次回退 name → label → text → 值 |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：内容按设计基准等比放大/缩小并居中（保持比例、不拉伸变形），拖动框连续改变尺寸时实时跟随；关：始终按原始尺寸显示 |
| align | 水平对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的水平位置 |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的垂直位置；默认居中 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| accentColor | 强调色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"性别","items":[{"label":"男","value":"男"},{"label":"女","value":"女"}],"selectedIndex":0,"direction":"vertical","labelPlacement":"top","size":"small","helperText":"","required":false,"validateMessage":"","errorColor":"#f44336","disabled":false,"textColor":"#333333","accentColor":"#1976d2","fontSize":14,"scaleFit":true,"align":"center","vAlign":"center"}
```

#### 标签 `form-label`

- **分类**：表单组件
- **说明**：表单标签文字
- **默认尺寸**：32 × 22
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| text | 文字 | text | 可直写 |  | 接口模式下作为数据到达前的占位文案 |
| suffix | 后缀文字 | text | 可直写 |  | 排在必填星号之前；留空不显示 |
| required | 必填标记 | toggle | 可直写 |  | 在文字后追加星号 * |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiTextField | 文字取值字段 | text | 可直写 |  | 从接口响应中取该字段作为标签文字；留空依次回退 text → label → name → value → title |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：内容按设计基准等比放大/缩小并居中（保持比例、不拉伸变形），拖动框连续改变尺寸时实时跟随；关：始终按原始尺寸显示 |
| align | 文字对齐 | select | 可直写 |  | 文字（自然尺寸）在拖动框内的水平位置 |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的垂直位置；默认居中 |
| textColor | 文字颜色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  |  |
| lineHeight | 行高 | number | 可直写 |  | 倍数；默认 1.4375（对齐 MUI FormLabel 约定与发布端） |
| letterSpacing | 字间距 | number | 可直写 |  | 单位 px；0 表示不调整间距 |
| textDecoration | 文字装饰 | select | 可直写 |  |  |
| errorColor | 必填星号色 | color | 可直写 |  | 仅开启必填标记时生效 |
| bgColor | 背景色 | color | 可直写 |  | 留空为透明 |
| paddingX | 左右内边距 | number | 可直写 |  | 有底色时给出左右留白；0 表示不额外留白 |
| paddingY | 上下内边距 | number | 可直写 |  | 有底色时给出上下留白；0 表示不额外留白 |
| borderRadius | 圆角 | number | 可直写 |  | 档位 ×10 px；4 约为胶囊形 |
| opacity | 不透明度 | number | 可直写 |  | 0 完全透明、1 完全不透明 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"标签","suffix":"","required":false,"textColor":"#333333","fontSize":14,"fontWeight":"normal","textDecoration":"none","lineHeight":1.4375,"letterSpacing":0,"align":"center","vAlign":"center","scaleFit":true,"errorColor":"#f44336","bgColor":"","paddingX":0,"paddingY":0,"borderRadius":0,"opacity":1,"dataSourceId":"","dataMode":"static","apiUrl":"","apiMethod":"GET","apiInterval":0,"apiDataPath":"","authEnabled":false,"apiTextField":""}
```

#### 开关 `form-switch`

- **分类**：表单组件
- **说明**：开关
- **默认尺寸**：200 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key；开关提交布尔值 |
| label | 标签文字 | text | 可直写 |  |  |
| checked | 默认开启 | toggle | 可直写 |  |  |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| helperText | 帮助文字 | text | 可直写 |  | 开关下方常驻说明文字，校验出错时让位于错误提示 |
| required | 必填 | toggle | 可直写 |  | 开启后必须打开开关才能提交（提交时统一拦截并提示） |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：内容按设计基准等比放大/缩小并居中（保持比例、不拉伸变形），拖动框连续改变尺寸时实时跟随；关：始终按原始尺寸显示 |
| align | 水平对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的水平位置 |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的垂直位置；默认居中 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| accentColor | 开启颜色 | color | 可直写 |  | 开启时滑块与轨道的颜色 |
| trackOffColor | 关闭轨道色 | color | 可直写 |  |  |
| trackOffOpacity | 关闭轨道透明度 | slider | 可直写 |  |  |
| trackOnOpacity | 开启轨道透明度 | slider | 可直写 |  |  |
| thumbOffColor | 关闭滑块色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| bgColor | 底色 | color | 可直写 |  | 留空为透明；底色挂在缩放内层，会随拖动框一起放大缩小 |
| borderColor | 边框色 | color | 可直写 |  | 留空无边框；配合下方圆角使用 |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 | 0 | 面板值 × 10 = 实际像素（与表单组其它控件同一口径）；需设置底色或边框后才可见 |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| paddingY | 上下内边距 | number | 可直写 |  |  |
| opacity | 不透明度 | slider | 可直写 | 1 |  |
| fontWeight | 标签字重 | select | 可直写 | 400 |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"启用通知","checked":false,"labelPlacement":"right","size":"medium","helperText":"","required":false,"validateMessage":"","errorColor":"#f44336","disabled":false,"textColor":"#333333","accentColor":"#1976d2","fontSize":14,"scaleFit":true,"align":"center","vAlign":"center"}
```

#### 滑块 `form-slider`

- **分类**：表单组件
- **说明**：范围滑块
- **默认尺寸**：280 × 56
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签 | text | 可直写 |  |  |
| min | 最小值 | number | 可直写 |  |  |
| max | 最大值 | number | 可直写 |  |  |
| step | 步长 | number | 可直写 |  |  |
| value | 默认值 | number | 可直写 |  |  |
| dataMode | 数据模式 | select | 可直写 |  | 静态值：手动填写；API 轮询：配置 HTTP 接口自动拉取当前值；数据源绑定：关联编辑器数据源 |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取，不轮询 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应中提取数值的路径，如 data.level 或 result.position |
| authEnabled | 认证注入 | select | 可直写 | null | 开启后自动从认证组件读取 Token 并注入 Authorization header |
| dataSourceId | 数据源 | datasource | 勿凭空构造 |  |  |
| field | 数据字段 | datafield | 勿凭空构造 |  |  |
| showValue | 显示当前值 | toggle | 可直写 |  | 在标签行右侧实时回显当前数值 |
| valueSuffix | 数值单位 | text | 可直写 |  | 回显数值后的单位文字 |
| valueBubble | 数值气泡 | toggle | 可直写 |  | 在滑块上方显示跟随移动的数值气泡；与「显示当前值」互不冲突，可同时开启 |
| showMinMax | 端点数值 | toggle | 可直写 |  | 在轨道下方显示最小/最大值，便于用户判断区间 |
| showTicks | 刻度标记 | toggle | 可直写 |  | 在轨道上等距绘制刻度线，便于用户预估拖动位置 |
| tickCount | 刻度数量 | number | 可直写 |  | 含两端；建议取「区间能被整除」的份数 + 1 |
| tickSize | 刻度高度 | number | 可直写 |  | 单位 px；高于轨道高度才能露出来，默认 8 |
| tickColor | 刻度颜色 | color | 可直写 |  | 留空跟随滑块颜色 |
| showTickLabels | 刻度数值 | toggle | 可直写 |  | 在刻度下方标注对应数值（如 0/25/50/75/100），按 min/max 与刻度数量自动等分 |
| helperText | 帮助文字 | text | 可直写 |  | 滑块下方常驻说明文字 |
| size | 尺寸 | select | 可直写 |  | 同时缩放轨道高度与滑块直径 |
| textColor | 文字颜色 | color | 可直写 |  |  |
| accentColor | 滑块颜色 | color | 可直写 |  | 轨道、填充条、滑块与数值回显共用同一强调色 |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  | 作用于标签文字（数值回显恒为中等字重） |
| labelColor | 标签文字色 | color | 可直写 |  | 留空跟随文字颜色；同时决定帮助文字的颜色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 0 表示跟随上方字号 |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |
| disabled | 禁用 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`input`、`change`、`focus`、`blur`、`keyup`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"音量","min":0,"max":100,"step":1,"value":50,"size":"medium","showValue":true,"valueSuffix":"","showMinMax":false,"valueBubble":false,"showTicks":false,"showTickLabels":false,"tickCount":5,"tickSize":8,"tickColor":"","helperText":"","disabled":false,"textColor":"#333333","accentColor":"#1976d2","labelColor":"","labelFontSize":0,"fontSize":14,"fontWeight":"normal","dataMode":"static","dataSourceId":"","field":"","apiUrl":"","apiPath":"","apiMethod":"GET","apiInterval":0,"apiDataPath":"","apiHeaders":"","apiBody":"","authEnabled":false}
```

#### 日期 `form-date`

- **分类**：表单组件
- **说明**：日期选择器
- **默认尺寸**：280 × 56
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签 | text | 可直写 |  |  |
| value | 默认值 | text | 可直写 |  |  |
| defaultToToday | 默认今天 | toggle | 可直写 |  | 开启且未填「默认值」时，发布端用当天日期初始化（编辑区画布同步显示）；接口/数据源接管后自动隐藏（改由数据驱动，不再预填今天） |
| placeholder | 占位文字 | text | 可直写 |  | 原生日期框不支持占位提示，此处由覆盖层复刻：空值显示、有值时自动隐藏 |
| labelPlacement | 标签位置 | select | 可直写 |  | 内置悬浮：标题常驻边框左上角缺口；外部上方：标签在框上方；无标签：仅显示占位/日期 |
| required | 必填 | toggle | 可直写 |  |  |
| clearable | 一键清空 | toggle | 可直写 |  | 已选日期时显示清除按钮 |
| minDate | 最早日期 | text | 可直写 |  | 留空不限制 |
| maxDate | 最晚日期 | text | 可直写 |  | 留空不限制 |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| helperText | 帮助文字 | text | 可直写 |  | 日期框下方常驻说明文字，校验出错时让位 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| focusBorderColor | 聚焦边框色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  | 留空跟随控件文字色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 0 或留空表示跟随控件字号 |
| labelBgColor | 标签背景色 | color | 可直写 |  | 内置悬浮标签底色；留空跟随控件背景色形成无缝缺口 |
| labelRadius | 标签背景圆角 | number | 可直写 |  |  |
| labelGap | 标签间距 | number | 可直写 |  | 外部上方标签与控件之间的间距；仅「外部上方」标签位置生效 |
| dataMode | 数据模式 | select | 可直写 |  | 静态值：手动填写；API 轮询：配置 HTTP 接口自动拉取当前值；数据源绑定：关联编辑器数据源 |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取，不轮询 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应中提取日期字符串的路径，如 data.date 或 result.time |
| authEnabled | 认证注入 | select | 可直写 | null | 开启后自动从认证组件读取 Token 并注入 Authorization header |
| dataSourceId | 数据源 | datasource | 勿凭空构造 |  |  |
| field | 数据字段 | datafield | 勿凭空构造 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"选择日期","value":"","defaultToToday":false,"placeholder":"","labelPlacement":"inside","required":false,"clearable":false,"minDate":"","maxDate":"","dataMode":"static","dataSourceId":"","staticData":"","apiUrl":"","apiPath":"","apiMethod":"GET","apiHeaders":"","apiBody":"","apiInterval":0,"apiDataPath":"","authEnabled":null,"field":"","helperText":"","disabled":false,"bgColor":"#ffffff","textColor":"#333333","borderColor":"#d0d0d8","borderWidth":1,"focusBorderColor":"#1976d2","borderRadius":4,"fontSize":14,"fontWeight":"normal","labelColor":"","labelFontSize":0,"labelBgColor":"","labelRadius":4,"labelGap":4}
```

#### 时间 `form-time`

- **分类**：表单组件
- **说明**：时间选择器
- **默认尺寸**：280 × 56
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签 | text | 可直写 |  |  |
| value | 默认值 | text | 可直写 |  |  |
| placeholder | 占位文字 | text | 可直写 |  | 原生时间框不支持占位提示，此处由覆盖层复刻：空值显示、有值时自动隐藏 |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| stepMinutes | 分钟步长 | number | 可直写 |  | 相邻可选时间的分钟间隔（如 15 → 00/15/30/45） |
| required | 必填 | toggle | 可直写 |  |  |
| clearable | 一键清空 | toggle | 可直写 |  | 已选时间时显示清除按钮 |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| helperText | 帮助文字 | text | 可直写 |  | 时间框下方常驻说明文字，校验出错时让位 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| focusBorderColor | 聚焦边框色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  | 留空跟随控件文字色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 0 或留空表示跟随控件字号 |
| labelBgColor | 标签背景色 | color | 可直写 |  | 内置悬浮标签底色；留空跟随控件背景色形成无缝缺口 |
| labelRadius | 标签背景圆角 | number | 可直写 |  |  |
| labelGap | 标签间距 | number | 可直写 |  | 外部上方标签与控件之间的间距；仅「外部上方」标签位置生效 |
| dataMode | 数据模式 | select | 可直写 |  | 静态值：手动填写；API 轮询：配置 HTTP 接口自动拉取当前值；数据源绑定：关联编辑器数据源 |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取，不轮询 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应中提取时间字符串的路径，如 data.time 或 result.start |
| authEnabled | 认证注入 | select | 可直写 | null | 开启后自动从认证组件读取 Token 并注入 Authorization header |
| dataSourceId | 数据源 | datasource | 勿凭空构造 |  |  |
| field | 数据字段 | datafield | 勿凭空构造 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"选择时间","value":"","placeholder":"","labelPlacement":"inside","stepMinutes":1,"required":false,"clearable":false,"dataMode":"static","dataSourceId":"","staticData":"","apiUrl":"","apiPath":"","apiMethod":"GET","apiHeaders":"","apiBody":"","apiInterval":0,"apiDataPath":"","authEnabled":null,"field":"","helperText":"","disabled":false,"bgColor":"#ffffff","textColor":"#333333","borderColor":"#d0d0d8","borderWidth":1,"focusBorderColor":"#1976d2","borderRadius":4,"fontSize":14,"fontWeight":"normal","labelColor":"","labelFontSize":0,"labelBgColor":"","labelRadius":4,"labelGap":4}
```

#### 文件上传 `form-file`

- **分类**：表单组件
- **说明**：文件上传
- **默认尺寸**：280 × 96
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key（值为文件名） |
| label | 标签 | text | 可直写 |  |  |
| placeholder | 提示文字 | text | 可直写 |  | 拖放区中央的引导文案 |
| accept | 允许类型 | text | 可直写 |  | 原生 accept 语法；留空不限制；拖放投放同样按此过滤 |
| multiple | 允许多选 | toggle | 可直写 |  |  |
| maxFileSize | 单个大小上限(MB) | number | 可直写 |  | 超限文件被拒绝并提示；0 或留空表示不限制 |
| maxCount | 数量上限 | number | 可直写 |  | 多选时的最大文件数，超出的被拒绝并提示；0 或留空不限制 |
| labelPlacement | 标签位置 | select | 可直写 |  | 标签骑在虚线框上沿（拖放区占满整盒，内容居中）；旧档的「外部上方」自动按悬浮框沿渲染 |
| required | 必填 | toggle | 可直写 |  | 未选择文件时提交被拦截 |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| helperText | 帮助文字 | text | 可直写 |  | 拖放区下方常驻说明文字，校验出错时让位 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 虚线颜色 | color | 可直写 |  |  |
| focusBorderColor | 悬浮/拖入色 | color | 可直写 |  | 鼠标悬浮或文件拖入时的边框高亮色 |
| borderRadius | 圆角 | number | 可直写 |  | 拖放区圆角按像素生效（建议 0–24，超出按 24 处理） |
| fontSize | 字号 | number | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  | 留空跟随控件文字色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 0 或留空表示跟随控件字号 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"上传文件","placeholder":"点击或拖拽文件到此处","accept":"","multiple":false,"maxFileSize":0,"maxCount":0,"labelPlacement":"inside","required":false,"helperText":"","disabled":false,"bgColor":"#f5f5f5","textColor":"#333333","borderColor":"#d0d0d8","borderWidth":1,"focusBorderColor":"#1976d2","borderRadius":8,"fontSize":14,"fontWeight":"normal","labelColor":"","labelFontSize":0,"labelBgColor":"","labelRadius":4}
```

#### 数字步进 `form-number`

- **分类**：表单组件
- **说明**：数字步进
- **默认尺寸**：200 × 56
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签 | text | 可直写 |  |  |
| value | 默认值 | number | 可直写 |  |  |
| min | 最小值 | number | 可直写 |  |  |
| max | 最大值 | number | 可直写 |  |  |
| step | 步长 | number | 可直写 |  |  |
| precision | 小数位 | number | 可直写 |  | 0 = 整数（步进结果按整数显示）；>0 按位四舍五入 |
| buttonPlacement | 按钮布局 | select | 可直写 |  |  |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| required | 必填 | toggle | 可直写 |  |  |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| helperText | 帮助文字 | text | 可直写 |  | 控件下方常驻说明文字，校验出错时让位 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| focusBorderColor | 聚焦边框色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  |  |
| accentColor | 按钮色 | color | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  | 留空跟随控件文字色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 0 或留空表示跟随控件字号 |
| labelBgColor | 标签背景色 | color | 可直写 |  | 内置悬浮标签底色；留空跟随控件背景色形成无缝缺口 |
| labelRadius | 标签背景圆角 | number | 可直写 |  |  |
| labelGap | 标签间距 | number | 可直写 |  | 仅「外部上方」标签位置生效 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"数量","value":1,"min":0,"max":999,"step":1,"precision":0,"buttonPlacement":"both","labelPlacement":"inside","required":false,"helperText":"","disabled":false,"bgColor":"#ffffff","textColor":"#333333","borderColor":"#d0d0d8","borderWidth":1,"focusBorderColor":"#1976d2","borderRadius":2,"fontSize":14,"fontWeight":"normal","accentColor":"#1976d2","labelColor":"","labelFontSize":0,"labelBgColor":"","labelRadius":4,"labelGap":4}
```

#### 分段控制器 `form-segmented`

- **分类**：表单组件
- **说明**：分段控制器
- **默认尺寸**：320 × 44
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签 | text | 可直写 |  | 仅当「标签位置」不为「无」时显示；也用于推导表单字段名 |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| items | 选项列表 | list-editor | 写前读实例 |  | 逐条添加选项：显示名、提交值、图标；切换「接口读取」时改由接口响应驱动 |
| ↳ label | 显示名 | text | 可直写 |  |  |
| ↳ value | 提交值 | text | 可直写 |  |  |
| ↳ icon | 图标 | icon-picker | 照抄实例 |  |  |
| value | 默认选中值 | select | 可直写 |  | 选项来自上方「选项列表」；接口读取时恒取第 1 项 |
| required | 必填 | toggle | 可直写 |  |  |
| helperText | 帮助文字 | text | 可直写 |  | 控件下方常驻说明文字，校验出错时让位 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiValueField | 选项值字段 | text | 可直写 |  | 接口返回对象的取值字段作为提交值；留空依次回退 id → value |
| apiLabelField | 选项显示字段 | text | 可直写 |  | 接口返回对象的显示字段作为选项文字；留空依次回退 name → label → text → 值 |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| showIcon | 显示图标 | toggle | 可直写 |  | 仅对静态选项生效：接口读取的选项运行期不解析图标 |
| iconSize | 图标大小 | number | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| fullWidth | 宽度撑满 | toggle | 可直写 |  | 各段等分撑满整个组件宽度；全宽态不再叠加等比缩放 |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：内容按设计基准等比放大/缩小并居中（保持比例、不拉伸变形），拖动框连续改变尺寸时实时跟随；关：始终按原始尺寸显示 |
| align | 水平对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的水平位置 |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的垂直位置；默认居中 |
| bgColor | 背景色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeTextColor | 选中文字色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 字重 | select | 可直写 |  |  |
| activeFontWeight | 选中字重 | select | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| gap | 间距 | number | 可直写 |  |  |
| disabled | 禁用 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"","labelPlacement":"none","items":[{"label":"选项一","value":"opt1","icon":""},{"label":"选项二","value":"opt2","icon":""},{"label":"选项三","value":"opt3","icon":""}],"value":"opt1","size":"medium","fullWidth":false,"block":false,"align":"center","vAlign":"center","scaleFit":true,"required":false,"helperText":"","showIcon":false,"iconSize":16,"bgColor":"rgba(255,255,255,0.06)","activeBgColor":"#FF9800","textColor":"rgba(255,255,255,0.6)","activeTextColor":"#ffffff","fontSize":13,"fontWeight":"normal","activeFontWeight":"600","borderRadius":8,"gap":4,"disabled":false}
```

#### 评分 `form-rate`

- **分类**：表单组件
- **说明**：评分
- **默认尺寸**：220 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签 | text | 可直写 |  | 仅当「标签位置」不为「无」时显示；也用于推导表单字段名与无障碍名称 |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| value | 默认分值 | number | 可直写 |  | 0 = 未评分（必填校验视为未填）；超过「最大星数」时按最大星数计 |
| max | 最大星数 | number | 可直写 |  |  |
| allowHalf | 允许半星 | toggle | 可直写 |  | 开启后：鼠标点星的左半格取半星，方向键按 0.5 步进 |
| icon | 图标 | select | 可直写 |  |  |
| showText | 显示文字 | toggle | 可直写 |  | 开启后在星条右侧显示分值文案（如「满意」）；关闭时下方「文字字号/文字颜色」不生效 |
| required | 必填 | toggle | 可直写 |  | 「必填」语义为必须给出评分（0 分视为未评分） |
| helperText | 帮助文字 | text | 可直写 |  | 控件下方常驻说明文字，校验出错时让位 |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| color | 激活颜色 | color | 可直写 |  |  |
| inactiveColor | 未激活颜色 | color | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| customSize | 自定义大小 | number | 可直写 |  | 0 表示按尺寸档位 |
| gap | 间距 | number | 可直写 |  |  |
| fontSize | 文字字号 | number | 可直写 |  | 分值文案的字号；开启「显示文字」后生效 |
| textColor | 文字颜色 | color | 可直写 |  | 分值文案的颜色；开启「显示文字」后生效 |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：内容按设计基准等比放大/缩小并居中（保持比例、不拉伸变形），拖动框连续改变尺寸时实时跟随；关：始终按原始尺寸显示 |
| align | 水平对齐 | select | 可直写 |  | 星条（自然尺寸）在拖动框内的水平位置 |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容（自然尺寸）在拖动框内的垂直位置；默认居中 |
| bgColor | 背景色 | color | 可直写 |  | 留空为透明 |
| paddingX | 左右内边距 | number | 可直写 |  | 有底色时给出左右留白；0 表示不额外留白 |
| paddingY | 上下内边距 | number | 可直写 |  | 有底色时给出上下留白；0 表示不额外留白 |
| borderRadius | 圆角 | number | 可直写 |  | 档位 ×10 px；4 约为胶囊形 |
| opacity | 不透明度 | number | 可直写 |  | 0 完全透明、1 完全不透明；只读态在此基础上再压暗一半 |
| disabled | 只读 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`input`、`change`、`focus`、`blur`、`keyup`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"","labelPlacement":"none","value":3,"max":5,"allowHalf":false,"required":false,"helperText":"","icon":"star","color":"#FF9800","inactiveColor":"rgba(148,163,184,0.45)","size":"medium","customSize":0,"gap":4,"scaleFit":true,"align":"center","vAlign":"center","showText":false,"fontSize":13,"textColor":"#94A3B8","bgColor":"","paddingX":0,"paddingY":0,"borderRadius":0,"opacity":1,"disabled":false}
```

#### 级联选择 `form-cascader`

- **分类**：表单组件
- **说明**：级联选择器
- **默认尺寸**：280 × 56
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fieldName | 字段名 | text | 可直写 |  | 提交到接口时的字段 key |
| label | 标签 | text | 可直写 |  |  |
| placeholder | 占位/未选提示 | text | 可直写 |  |  |
| labelPlacement | 标签位置 | select | 可直写 |  |  |
| options | 选项数据 | cascader-options | 写前读实例 |  | 逐条编辑显示名与提交值，「添加下级选项」构成层级；旧的 JSON/逐行文本会自动解析进面板 |
| value | 默认选中路径 | select | 可直写 |  | 各级提交值用 / 分隔（也接受 JSON 数组）；留空则不预选任何项 |
| showPath | 显示完整路径 | toggle | 可直写 |  | 关闭则只显示末级名称 |
| separator | 路径分隔符 | text | 可直写 |  | 既用于触发器上的路径显示，也用于「提交值」选完整路径时的拼接（如 / 、- 、>） |
| submitMode | 提交值 | select | 可直写 |  | 表单提交时写入的取值口径：末级值 / 各级提交值以分隔符相连 / 各级显示名以分隔符相连 |
| clearable | 一键清空 | toggle | 可直写 |  |  |
| required | 必填 | toggle | 可直写 |  |  |
| helperText | 帮助文字 | text | 可直写 |  | 控件下方常驻说明文字，校验出错时让位 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiValueField | 取值字段 | text | 可直写 |  | 接口返回对象的取值字段；留空依次回退 value → id |
| apiLabelField | 显示字段 | text | 可直写 |  | 接口返回对象的显示字段；留空依次回退 label → name → text |
| apiChildrenField | 子级字段 | text | 可直写 |  | 接口返回对象的下级数组字段；留空依次回退 children → items |
| validateType | 额外校验 | select | 可直写 |  | 在必填之外附加格式校验，提交时统一拦截并提示 |
| validateMin | 数值下限 | number | 可直写 |  | 数字类型的取值下限（含等值）；留空不限制 |
| validateMax | 数值上限 | number | 可直写 |  | 数字类型的取值上限（含等值）；留空不限制 |
| validateRegex | 正则表达式 | text | 可直写 |  |  |
| validateMessage | 错误提示 | text | 可直写 |  | 优先级高于规则默认文案 |
| errorColor | 错误颜色 | color | 可直写 |  | 校验失败时边框与提示文字的颜色，默认红色 |
| disabled | 禁用 | toggle | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| focusBorderColor | 聚焦边框色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| accentColor | 选项强调色 | color | 可直写 |  | 展开面板中选中/悬浮项的背景色 |
| fontSize | 字号 | number | 可直写 |  |  |
| fontWeight | 文字字重 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  | 留空跟随控件文字色 |
| labelFontSize | 标签字号 | number | 可直写 |  | 0 或留空表示跟随控件字号 |
| labelBgColor | 标签背景色 | color | 可直写 |  | 内置悬浮标签底色；留空跟随控件背景色形成无缝缺口 |
| labelRadius | 标签背景圆角 | number | 可直写 |  |  |
| labelGap | 标签间距 | number | 可直写 |  | 仅「外部上方」标签位置生效 |
| scaleFit | 文字随框缩放 | toggle | 可直写 |  | 开：字号随拖动框相对默认尺寸的倍率等比缩放（框放大一倍、文字也放大一倍，适配大屏）；关：字号固定 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fieldName":"","label":"所在地区","options":"","value":[],"placeholder":"请选择地区","labelPlacement":"inside","showPath":true,"separator":" / ","submitMode":"leaf","clearable":false,"required":false,"helperText":"","disabled":false,"bgColor":"#ffffff","textColor":"#333333","borderColor":"#d0d0d8","borderWidth":1,"focusBorderColor":"#1976d2","borderRadius":4,"accentColor":"#1976d2","fontSize":14,"fontWeight":"normal","labelColor":"","labelFontSize":0,"labelBgColor":"","labelRadius":4,"labelGap":4}
```

### 分类：ccat_decoration（45）

#### 矩形 `decoration-rect`

- **分类**：装饰组件
- **说明**：矩形装饰组件
- **默认尺寸**：200 × 150
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开：用渐变替代纯色填充（起始色→终止色）；关：使用「填充色」 |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","fill":"rgba(33, 150, 243, 0.3)","stroke":"#2196F3","strokeWidth":2,"borderRadius":0,"borderStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 圆形 `decoration-circle`

- **分类**：装饰组件
- **说明**：圆形装饰组件
- **默认尺寸**：150 × 150
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开：用渐变替代纯色填充（起始色→终止色）；关：使用「填充色」 |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","fill":"rgba(33, 150, 243, 0.3)","stroke":"#2196F3","strokeWidth":2,"borderStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 线条 `decoration-line`

- **分类**：装饰组件
- **说明**：线条装饰组件
- **默认尺寸**：200 × 20
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| stroke | 颜色 | color | 可直写 |  |  |
| strokeWidth | 粗细 | number | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| lineStyle | 线型 | select | 可直写 |  |  |
| direction | 方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineCap | 端点样式 | select | 可直写 |  | 线条两端的收口方式；虚线/点线下最明显（平头=短横、圆头=圆点） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineCap":"round","shadow":"none","stroke":"#2196F3","strokeWidth":3,"lineStyle":"solid","direction":"horizontal","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 箭头 `decoration-arrow`

- **分类**：装饰组件
- **说明**：箭头装饰组件
- **默认尺寸**：300 × 60
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| strokeWidth | 粗细 | number | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| lineStyle | 线条样式 | select | 可直写 |  |  |
| direction | 方向 | select | 可直写 |  |  |
| arrowShape | 箭头形状 | select | 可直写 |  |  |
| arrowType | 箭头类型 | select | 可直写 |  |  |
| arrowSize | 箭头大小 | number | 可直写 |  |  |
| arrowCount | 箭头数量 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineCap | 端点样式 | select | 可直写 |  | 线条两端的收口方式；虚线/点线下最明显（平头=短横、圆头=圆点） |
| lineJoin | 转折样式 | select | 可直写 |  | 多边形/星形等拐角处的连接方式 |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineCap":"round","lineJoin":"round","shadow":"none","color1":"#FF7BAC","color2":"#FF99C3","strokeWidth":1,"direction":"right","arrowType":"double","arrowSize":10,"arrowShape":"diamond","arrowCount":3,"lineStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 椭圆 `decoration-ellipse`

- **分类**：装饰组件
- **说明**：椭圆装饰组件
- **默认尺寸**：200 × 120
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开：用渐变替代纯色填充（起始色→终止色）；关：使用「填充色」 |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","fill":"rgba(33, 150, 243, 0.3)","stroke":"#2196F3","strokeWidth":2,"borderStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 三角形 `decoration-triangle`

- **分类**：装饰组件
- **说明**：三角形装饰组件
- **默认尺寸**：150 × 130
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| direction | 方向 | select | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开：用渐变替代纯色填充（起始色→终止色）；关：使用「填充色」 |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineJoin | 转折样式 | select | 可直写 |  | 多边形/星形等拐角处的连接方式 |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineJoin":"round","shadow":"none","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","fill":"rgba(33, 150, 243, 0.3)","stroke":"#2196F3","strokeWidth":2,"direction":"up","borderStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 多边形 `decoration-polygon`

- **分类**：装饰组件
- **说明**：多边形装饰组件
- **默认尺寸**：150 × 150
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| sides | 边数 | number | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开：用渐变替代纯色填充（起始色→终止色）；关：使用「填充色」 |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineJoin | 转折样式 | select | 可直写 |  | 多边形/星形等拐角处的连接方式 |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineJoin":"round","shadow":"none","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","fill":"rgba(33, 150, 243, 0.3)","stroke":"#2196F3","strokeWidth":2,"sides":6,"borderStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 星形 `decoration-star`

- **分类**：装饰组件
- **说明**：星形装饰组件
- **默认尺寸**：150 × 150
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| points | 角数 | number | 可直写 |  |  |
| innerRatio | 内径比 | slider | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开：用渐变替代纯色填充（起始色→终止色）；关：使用「填充色」 |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineJoin | 转折样式 | select | 可直写 |  | 多边形/星形等拐角处的连接方式 |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineJoin":"round","shadow":"none","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","fill":"rgba(255, 193, 7, 0.4)","stroke":"#FFC107","strokeWidth":2,"points":5,"innerRatio":0.4,"borderStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 圆环 `decoration-ring`

- **分类**：装饰组件
- **说明**：圆环装饰组件
- **默认尺寸**：120 × 120
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| stroke | 颜色 | color | 可直写 |  |  |
| ringWidth | 环宽 | number | 可直写 |  |  |
| strokeWidth | 外环粗细 | number | 可直写 |  | 大于 0 时在环外侧再描一圈半透明细边（双环效果） |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| borderStyle | 线型 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","stroke":"#2196F3","ringWidth":6,"strokeWidth":0,"borderStyle":"solid","fill":"none","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 菱形 `decoration-diamond`

- **分类**：装饰组件
- **说明**：菱形装饰组件
- **默认尺寸**：150 × 150
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开：用渐变替代纯色填充（起始色→终止色）；关：使用「填充色」 |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineJoin | 转折样式 | select | 可直写 |  | 多边形/星形等拐角处的连接方式 |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineJoin":"round","shadow":"none","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","fill":"rgba(33, 150, 243, 0.3)","stroke":"#2196F3","strokeWidth":2,"borderStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 十字 `decoration-cross`

- **分类**：装饰组件
- **说明**：十字/加号装饰组件
- **默认尺寸**：100 × 100
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 填充色 | color | 可直写 |  |  |
| thickness | 粗细 | number | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| gradientEnabled | 渐变填充 | toggle | 可直写 |  | 开：用渐变替代纯色填充（起始色→终止色）；关：使用「填充色」 |
| gradientFrom | 渐变起始色 | color | 可直写 |  |  |
| gradientTo | 渐变终止色 | color | 可直写 |  |  |
| gradientDirection | 渐变方向 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineJoin | 转折样式 | select | 可直写 |  | 多边形/星形等拐角处的连接方式 |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineJoin":"round","shadow":"none","gradientEnabled":false,"gradientFrom":"#2196F3","gradientTo":"#FF9800","gradientDirection":"to-right","fill":"#2196F3","stroke":"transparent","strokeWidth":0,"thickness":10,"opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 分隔线 `decoration-divider`

- **分类**：装饰组件
- **说明**：装饰性分隔线
- **默认尺寸**：200 × 20
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| stroke | 颜色 | color | 可直写 |  |  |
| strokeWidth | 粗细 | number | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| lineStyle | 线条样式 | select | 可直写 |  |  |
| style | 样式 | select | 可直写 |  |  |
| gap | 双线间距 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineCap | 端点样式 | select | 可直写 |  | 线条两端的收口方式；虚线/点线下最明显（平头=短横、圆头=圆点） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineCap":"round","shadow":"none","stroke":"#2196F3","strokeWidth":2,"style":"single","gap":3,"lineStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 波浪线 `decoration-wave`

- **分类**：装饰组件
- **说明**：装饰性波浪线
- **默认尺寸**：200 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| stroke | 颜色 | color | 可直写 |  |  |
| strokeWidth | 粗细 | number | 可直写 |  |  |
| lineStyle | 线条样式 | select | 可直写 |  |  |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| amplitude | 振幅 | number | 可直写 |  |  |
| wavelength | 波长 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineCap | 端点样式 | select | 可直写 |  | 线条两端的收口方式；虚线/点线下最明显（平头=短横、圆头=圆点） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineCap":"round","shadow":"none","stroke":"#2196F3","strokeWidth":2,"amplitude":10,"wavelength":30,"lineStyle":"solid","fill":"none","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 虚线框 `decoration-dashed-box`

- **分类**：装饰组件
- **说明**：虚线边框区域
- **默认尺寸**：200 × 150
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| dashLength | 线段长度 | number | 可直写 |  |  |
| gapLength | 间距 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineCap | 端点样式 | select | 可直写 |  | 线条两端的收口方式；虚线/点线下最明显（平头=短横、圆头=圆点） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineCap":"butt","shadow":"none","stroke":"#2196F3","strokeWidth":2,"dashLength":8,"gapLength":4,"borderRadius":0,"fill":"none","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 渐变块 `decoration-gradient`

- **分类**：装饰组件
- **说明**：渐变色块装饰
- **默认尺寸**：200 × 150
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| gradientFrom | 起始色 | color | 可直写 |  |  |
| gradientTo | 终止色 | color | 可直写 |  |  |
| direction | 方向 | select | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| animated | 渐变动画 | toggle | 可直写 |  |  |
| speed | 动画速度 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","gradientFrom":"#2196F3","gradientTo":"#FF9800","direction":"to-right","borderRadius":0,"stroke":"none","strokeWidth":0,"animated":false,"speed":3000,"opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 角标 `decoration-corner`

- **分类**：装饰组件
- **说明**：四角装饰标记
- **默认尺寸**：200 × 150
- **能力**：resizable/rotatable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| stroke | 颜色 | color | 可直写 |  |  |
| strokeWidth | 粗细 | number | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| style | 样式 | select | 可直写 |  |  |
| size | 角标长度 | number | 可直写 |  |  |
| position | 位置 | select | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| lineCap | 端点样式 | select | 可直写 |  | 线条两端的收口方式；虚线/点线下最明显（平头=短横、圆头=圆点） |
| lineJoin | 转折样式 | select | 可直写 |  | 多边形/星形等拐角处的连接方式 |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"lineCap":"round","lineJoin":"round","shadow":"none","stroke":"#2196F3","size":15,"strokeWidth":2,"position":"all","style":"bracket","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 标记点 `decoration-dot`

- **分类**：装饰组件
- **说明**：装饰性标记点，支持多种形状
- **默认尺寸**：30 × 30
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| shape | 形状 | select | 可直写 |  |  |
| fill | 填充色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| stroke | 边框色 | color | 可直写 |  |  |
| strokeWidth | 边框宽度 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","fill":"#2196F3","stroke":"transparent","strokeWidth":0,"shape":"circle","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 网格背景 `decoration-grid`

- **分类**：装饰组件
- **说明**：网格图案背景
- **默认尺寸**：200 × 200
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| stroke | 网格色 | color | 可直写 |  |  |
| strokeWidth | 线宽 | number | 可直写 |  |  |
| lineStyle | 线条样式 | select | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| spacing | 间距 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","stroke":"rgba(255,255,255,0.1)","strokeWidth":1,"spacing":20,"lineStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 斜线背景 `decoration-diagonal`

- **分类**：装饰组件
- **说明**：斜线填充图案
- **默认尺寸**：200 × 200
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| stroke | 线条色 | color | 可直写 |  |  |
| strokeWidth | 线宽 | number | 可直写 |  |  |
| lineStyle | 线条样式 | select | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| spacing | 间距 | number | 可直写 |  |  |
| angle | 角度 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","stroke":"rgba(255,255,255,0.1)","strokeWidth":1,"spacing":10,"angle":45,"lineStyle":"solid","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 点阵背景 `decoration-dots-pattern`

- **分类**：装饰组件
- **说明**：点阵填充图案
- **默认尺寸**：200 × 200
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fill | 点色 | color | 可直写 |  |  |
| shape | 形状 | select | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| dotSize | 点大小 | number | 可直写 |  |  |
| spacing | 间距 | number | 可直写 |  |  |
| shadow | 阴影 | select | 可直写 |  | 按形状轮廓投射（drop-shadow，镂空形状不会变成方块阴影） |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"shadow":"none","fill":"rgba(255,255,255,0.15)","dotSize":2,"spacing":12,"shape":"circle","opacity":1,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 科技感角标边框 `datav-border-1`

- **分类**：装饰组件
- **说明**：科技感角标边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":1,"color1":"#4fd2dd","color2":"#235fa7","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 线段角标边框 `datav-border-2`

- **分类**：装饰组件
- **说明**：线段角标边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":2,"color1":"#fff","color2":"rgba(255,255,255,0.6)","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 渐变线段边框 `datav-border-3`

- **分类**：装饰组件
- **说明**：渐变线段边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":3,"color1":"#2862b7","color2":"#2862b7","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 流星边框 `datav-border-4`

- **分类**：装饰组件
- **说明**：流星边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| reverse | 反转方向 | toggle | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":4,"color1":"red","color2":"rgba(0,0,255,0.8)","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 切角边框 `datav-border-5`

- **分类**：装饰组件
- **说明**：切角边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| reverse | 反转方向 | toggle | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":5,"color1":"rgba(255,255,255,0.35)","color2":"rgba(255,255,255,0.20)","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 三角角标边框 `datav-border-6`

- **分类**：装饰组件
- **说明**：三角角标边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":6,"color1":"rgba(255,255,255,0.35)","color2":"gray","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 光晕边框 `datav-border-7`

- **分类**：装饰组件
- **说明**：光晕边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色(光晕+边框+外角) | color | 可直写 |  |  |
| color2 | 副色(内角) | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":7,"color1":"rgba(128,128,128,0.3)","color2":"rgba(128,128,128,0.5)","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 流光边框 `datav-border-8`

- **分类**：装饰组件
- **说明**：流光边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色(静态底边) | color | 可直写 |  |  |
| color2 | 副色(流光高亮) | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| reverse | 反转追光方向 | toggle | 可直写 |  |  |
| dur | 流光周期(秒) | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":8,"color1":"#235fa7","color2":"#4fd2dd","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 微光边框 `datav-border-9`

- **分类**：装饰组件
- **说明**：微光边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色(渐变深底) | color | 可直写 |  |  |
| color2 | 副色(渐变高光) | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":9,"color1":"#11eefd","color2":"#0078d2","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 钻石角标边框 `datav-border-10`

- **分类**：装饰组件
- **说明**：钻石角标边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":10,"color1":"#1d48c4","color2":"#d3e1f8","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 金箔雕花边框 `datav-border-11`

- **分类**：装饰组件
- **说明**：四周带雕花卷曲装饰的标题边框（继承自 SVG 参考，标题位置可灵活调整）
- **默认尺寸**：500 × 320
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| reverse | 反转方向 | toggle | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":11,"color1":"#e1b86c","color2":"#8c5c00","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 扫描边框 `datav-border-12`

- **分类**：装饰组件
- **说明**：扫描边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":12,"color1":"#2e6099","color2":"#7ce7fd","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 折线角标边框 `datav-border-13`

- **分类**：装饰组件
- **说明**：折线角标边框
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| padding | 内边距 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"border","datavIndex":13,"color1":"#6586ec","color2":"#2cf7fe","backgroundColor":"transparent","opacity":1,"strokeWidth":1,"padding":0,"borderRadius":0,"reverse":false,"dur":3,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 点阵装饰 `datav-decoration-1`

- **分类**：装饰组件
- **说明**：点阵装饰
- **默认尺寸**：400 × 50
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":1,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#fff","color2":"#0de7c2","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 扫描线装饰 `datav-decoration-2`

- **分类**：装饰组件
- **说明**：扫描线装饰
- **默认尺寸**：400 × 6
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| reverse | 反转方向 | toggle | 可直写 |  |  |
| dur | 动画时长(秒) | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":2,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":6,"color1":"#3faacb","color2":"#fff","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 闪烁点阵装饰 `datav-decoration-3`

- **分类**：装饰组件
- **说明**：闪烁点阵装饰
- **默认尺寸**：400 × 35
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":3,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#7acaec","color2":"transparent","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 渐变边框装饰 `datav-decoration-4`

- **分类**：装饰组件
- **说明**：渐变边框装饰
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| reverse | 反转方向 | toggle | 可直写 |  |  |
| dur | 动画时长(秒) | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":4,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"rgba(255,255,255,0.3)","color2":"rgba(255,255,255,0.3)","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 折线装饰 `datav-decoration-5`

- **分类**：装饰组件
- **说明**：折线装饰
- **默认尺寸**：400 × 60
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| dur | 动画时长(秒) | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":5,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":1.2,"color1":"#3f96a5","color2":"#3f96a5","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 柱状跳动装饰 `datav-decoration-6`

- **分类**：装饰组件
- **说明**：柱状跳动装饰
- **默认尺寸**：400 × 35
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":6,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#7acaec","color2":"#7acaec","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 双翼装饰 `datav-decoration-7`

- **分类**：装饰组件
- **说明**：双翼装饰（左右对角张开 + 中间弧形带）
- **默认尺寸**：540 × 180
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":7,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#FF0000","color2":"#750000","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 缠枝纹饰带 `datav-decoration-8`

- **分类**：装饰组件
- **说明**：缠枝纹饰带（徽章形双环 + 四角缠枝纹）
- **默认尺寸**：300 × 50
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":8,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#C89F49","color2":"#C89F49","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 流光飘带 `datav-decoration-9`

- **分类**：装饰组件
- **说明**：流光飘带（细弧放射 + 金色渐变上下水流动）
- **默认尺寸**：300 × 450
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| dur | 动画时长(秒) | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":9,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#8C5C00","color2":"#FFE680","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 雕花边框 `datav-decoration-10`

- **分类**：装饰组件
- **说明**：雕花边框（4 角花 + 左/右各 3 边花，矩形装饰）
- **默认尺寸**：300 × 450
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":10,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#00AEEF","color2":"rgba(0,174,239,0.3)","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 金色卷草花纹边框 `datav-decoration-11`

- **分类**：装饰组件
- **说明**：金色卷草花纹边框（对角线 L 形饰带 + 右上左下卷草花纹，参考古典金箔雕花风格）
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| reverse | 反转方向 | toggle | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":11,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#C89F49","color2":"#8c5c00","animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

#### 雷达装饰 `datav-decoration-12`

- **分类**：装饰组件
- **说明**：雷达装饰
- **默认尺寸**：200 × 200
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| color1 | 主色 | color | 可直写 |  |  |
| color2 | 副色 | color | 可直写 |  |  |
| opacity | 透明度 | slider | 可直写 |  |  |
| strokeWidth | 线条粗细 | slider | 可直写 |  |  |
| scanDur | 扫描时长(秒) | number | 可直写 |  |  |
| haloDur | 光晕时长(秒) | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| animation | 动画 | select | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| lineEffect | 线条效果 | select | 可直写 |  |  |
| lineEffectColor | 效果颜色 | color | 可直写 |  |  |
| lineEffectIntensity | 效果强度 | number | 可直写 |  |  |
| lineEffectSpeed | 效果速度(ms) | number | 可直写 |  |  |
| lineEffectWidth | 效果线宽 | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"datavKind":"decoration","datavIndex":12,"opacity":1,"strokeWidth":1,"borderRadius":0,"reverse":false,"dur":3,"color1":"#2783ce","color2":"#2cf7fe","scanDur":3,"haloDur":2,"animation":"none","animationDuration":2000,"lineEffect":"none","lineEffectColor":"","lineEffectIntensity":4,"lineEffectSpeed":2000,"lineEffectWidth":0}
```

### 分类：ccat_chart（28）

#### 柱状图 `echart-bar`

- **分类**：图表组件
- **说明**：ECharts 柱状图，支持纵向/横向、渐变、圆角等配置
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| multiSeries | 图表数据 | series-values | 写前读实例 |  |  |
| orientation | 方向 | select | 可直写 |  |  |
| showXAxis | 显示 X 轴 | toggle | 可直写 |  |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| axisLabelRotate | 类目标签旋转 | number | 可直写 |  |  |
| catLabelColor | 类目轴标签颜色 | color | 可直写 |  |  |
| showYAxis | 显示 Y 轴 | toggle | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| yAxisMin | 数值轴最小值 | number | 可直写 |  |  |
| yAxisMax | 数值轴最大值 | number | 可直写 |  |  |
| showSplitLine | 显示分隔线（数值轴网格） | toggle | 可直写 |  |  |
| valueLabelColor | 数值轴标签颜色 | color | 可直写 |  |  |
| barLayout | 布局方式 | select | 可直写 |  |  |
| barWidth | 柱宽 | text | 可直写 |  |  |
| barGap | 柱间距 | text | 可直写 |  |  |
| barCategoryGap | 类目间距 | text | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| gradient | 渐变色 | toggle | 可直写 |  |  |
| barColor | 默认柱体颜色 | color | 可直写 |  |  |
| showBackground | 显示背景条 | toggle | 可直写 |  |  |
| barBgColor | 背景条颜色 | color | 可直写 |  |  |
| showBorder | 外框描边 | toggle | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| showLabel | 显示标签 | toggle | 可直写 |  |  |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`seriesColors`、`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`multiSeries`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","orientation":"vertical","categories":["Mon","Tue","Wed","Thu","Fri","Sat","Sun"],"values":[120,200,150,80,70,110,130],"seriesName":"数据","barWidth":"45%","borderRadius":4,"showLabel":false,"gradient":true,"showBorder":false,"borderWidth":14,"borderColor":"#00c1de","showXAxis":true,"showYAxis":true,"showSplitLine":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 基础折线图 `echart-line`

- **分类**：图表组件
- **说明**：多系列趋势折线，支持平滑、数据点、面积填充、阶梯线与堆叠
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| multiSeries | 图表数据 | series-values | 写前读实例 |  |  |
| xAxisType | X 轴类型 | select | 可直写 |  | 横轴是「周一/周二」这种格子就选类目；是真实时间点就选时间轴 |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| xAxisLabelRotate | 类目标签旋转 | number | 可直写 |  | 类目太长时转 30°~45° 避免叠字 |
| yAxisType | Y 轴类型 | select | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| yAxisMin | 数值轴最小值 | number | 可直写 |  | 留空 = 按数据自动定范围；想让线不贴底就填 0 |
| yAxisMax | 数值轴最大值 | number | 可直写 |  |  |
| showXAxis | 显示 X 轴 | toggle | 可直写 |  |  |
| showYAxis | 显示 Y 轴 | toggle | 可直写 |  |  |
| catLabelColor | 类目轴标签颜色 | color | 可直写 |  |  |
| valueLabelColor | 数值轴标签颜色 | color | 可直写 |  |  |
| showSplitLine | 显示分隔线（数值轴网格） | toggle | 可直写 |  |  |
| stack | 堆叠方式 | select | 可直写 |  | 百分比堆叠只在画面上归一，不改你填的数据 |
| smooth | 平滑曲线 | toggle | 可直写 |  |  |
| lineWidth | 线条宽度 | number | 可直写 |  |  |
| lineType | 线条类型 | select | 可直写 |  |  |
| lineColor | 线条颜色 | color | 可直写 |  | 留空 = 按调色板逐系列配色；填了则覆盖所有没单独配色的线 |
| showSymbol | 显示数据点 | toggle | 可直写 |  |  |
| symbolType | 点形状 | select | 可直写 |  |  |
| symbolSize | 点大小 | number | 可直写 |  |  |
| areaStyle | 面积填充 | toggle | 可直写 |  | 线下填色：读「量的大小」比读走势更直观 |
| areaOpacity | 面积透明度 | number | 可直写 |  | 0 = 全透明，1 = 实心；多条线叠着看时调低一点才看得清 |
| step | 阶梯线 | select | 可直写 |  | 阶梯状变化（电价、汇率生效时刻）用平阶线才不会读出中间值 |
| connectNulls | 空值连线 | toggle | 可直写 |  | 数据里有空洞时，默认断成两段；开启后跨过空洞连一条线 |
| showLabel | 显示数值标签 | toggle | 可直写 |  | 打开后在每个数据位上画出数值/名称 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`seriesColors`、`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`multiSeries`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","smooth":false,"areaStyle":false,"areaOpacity":0.25,"stack":"","showSymbol":true,"symbolType":"circle","symbolSize":6,"lineWidth":2,"lineType":"solid","xAxisType":"category","yAxisType":"value","showXAxis":true,"showYAxis":true,"showSplitLine":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center","seriesNames":["今年","去年"],"seriesData":[[120,200,150,80,170,230,190],[90,140,110,130,160,150,170]],"xAxisData":["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]}
```

#### 堆叠折线图 `echart-line-stacked`

- **分类**：图表组件
- **说明**：多系列堆叠展示
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| multiSeries | 图表数据 | series-values | 写前读实例 |  |  |
| xAxisType | X 轴类型 | select | 可直写 |  |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| xAxisLabelRotate | 类目标签旋转 | number | 可直写 |  |  |
| yAxisType | Y 轴类型 | select | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| yAxisMin | 数值轴最小值 | number | 可直写 |  |  |
| yAxisMax | 数值轴最大值 | number | 可直写 |  |  |
| showXAxis | 显示 X 轴 | toggle | 可直写 |  |  |
| showYAxis | 显示 Y 轴 | toggle | 可直写 |  |  |
| catLabelColor | 类目轴标签颜色 | color | 可直写 |  |  |
| valueLabelColor | 数值轴标签颜色 | color | 可直写 |  |  |
| showSplitLine | 显示分隔线（数值轴网格） | toggle | 可直写 |  |  |
| stack | 堆叠方式 | select | 可直写 |  |  |
| lineWidth | 线条宽度 | number | 可直写 |  |  |
| lineType | 线条类型 | select | 可直写 |  |  |
| lineColor | 线条颜色 | color | 可直写 |  | 留空 = 按调色板逐系列配色；填了则覆盖所有没单独配色的线，线/数据点/面积同色 |
| showSymbol | 显示数据点 | toggle | 可直写 |  |  |
| symbolType | 点形状 | select | 可直写 |  |  |
| symbolSize | 点大小 | number | 可直写 |  |  |
| showLabel | 显示数值标签 | toggle | 可直写 |  | 打开后在每个数据位上画出数值/名称 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`seriesColors`、`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`multiSeries`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","smooth":true,"areaStyle":true,"areaOpacity":0.25,"stack":"total","showSymbol":false,"lineWidth":2,"xAxisType":"category","yAxisType":"value","showXAxis":true,"showYAxis":true,"showSplitLine":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center","seriesNames":["邮件营销","联盟广告","视频广告","直接访问","搜索引擎"],"seriesData":[[120,132,101,134,90,230,210],[220,182,191,234,290,330,310],[150,232,201,154,190,330,410],[320,332,301,334,390,330,320],[820,932,901,934,1290,1330,1320]],"xAxisData":["周一","周二","周三","周四","周五","周六","周日"]}
```

#### 极坐标折线图 `echart-line-polar`

- **分类**：图表组件
- **说明**：极坐标系双数值轴
- **默认尺寸**：400 × 400
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| polarPoints | 角度与数值 | matrix-values | 写前读实例 |  | 角度从 0° 起算，一圈 360°；同名的点连成一条螺旋线 |
| smooth | 平滑曲线 | toggle | 可直写 |  |  |
| areaStyle | 面积填充 | toggle | 可直写 |  |  |
| lineWidth | 线条宽度 | number | 可直写 |  |  |
| lineColor | 线条颜色 | color | 可直写 |  | 留空 = 按家族色板逐系列配色；填了则线、数据点、面积填充一起改成这个色 |
| showSymbol | 显示数据点 | toggle | 可直写 |  |  |
| symbolType | 点形状 | select | 可直写 |  |  |
| symbolSize | 点大小 | number | 可直写 |  |  |
| polarRadiusInner | 内圈半径(%) | number | 可直写 |  | 0 = 从圆心开始画线 |
| polarRadiusOuter | 外圈半径(%) | number | 可直写 |  |  |
| showLabel | 显示数值标签 | toggle | 可直写 |  | 打开后在每个数据位上画出数值/名称 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelContent | 标签内容 | select | 可直写 |  | 这一项决定每个标签上打的是哪个数（列表第一项就是只开开关时的画面） |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`polarPoints`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","smooth":true,"areaStyle":false,"showSymbol":true,"symbolSize":4,"lineWidth":2,"polarEnable":true,"polarRadiusInner":10,"polarRadiusOuter":75,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center","seriesNames":["极坐标数据"],"seriesData":[[[0,50],[30,80],[60,60],[90,90],[120,70],[150,85],[180,55],[210,75],[240,65],[270,88],[300,72],[330,60]]]}
```

#### 数据集折线图 `echart-line-dataset`

- **分类**：图表组件
- **说明**：Dataset + Transform 数据驱动
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| smooth | 平滑曲线 | toggle | 可直写 |  |  |
| areaStyle | 面积填充 | toggle | 可直写 |  |  |
| lineWidth | 线条宽度 | number | 可直写 |  |  |
| lineColor | 线条颜色 | color | 可直写 |  | 留空 = 按家族色板逐系列配色（一条线 = 一个数值列）；填了则所有线、数据点、面积一起改 |
| datasetTable | 数据表 | matrix-values | 写前读实例 |  | 首行是列名（第一列填产品/类目名），往右加列就是往右加一条线 |
| datasetTransform | 数据转换步骤 | dataset-transform | 写前读实例 |  | 按顺序过滤 / 排序数据表的行；清空 = 不转换 |
| showLabel | 显示数值标签 | toggle | 可直写 |  | 打开后在每个数据位上画出数值/名称 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelContent | 标签内容 | select | 可直写 |  | 这一项决定每个标签上打的是哪个数（列表第一项就是只开开关时的画面） |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| showXAxis | 显示 X 轴（类目轴） | toggle | 可直写 |  |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| axisLabelRotate | 类目标签旋转 | number | 可直写 |  | 类目太长时转 30°~45° 避免叠字 |
| catLabelColor | 类目轴标签颜色 | color | 可直写 |  |  |
| showYAxis | 显示 Y 轴（数值轴） | toggle | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| yAxisMin | 数值轴最小值 | number | 可直写 |  | 留空 = 按数据自动定范围 |
| yAxisMax | 数值轴最大值 | number | 可直写 |  |  |
| showSplitLine | 显示分隔线（数值轴网格） | toggle | 可直写 |  |  |
| valueLabelColor | 数值轴标签颜色 | color | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapCategories`、`chartMapValues`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`datasetTable`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","smooth":true,"areaStyle":false,"datasetSource":[["product","2015","2016","2017"],["Matcha Latte",43.3,85.8,93.7],["Milk Tea",83.1,73.4,55.1],["Cheese Cocoa",86.4,65.2,82.5]],"showXAxis":true,"showYAxis":true,"showSplitLine":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 迷你图矩阵 `echart-line-sparkline`

- **分类**：图表组件
- **说明**：多图矩阵布局
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| sparkData | 图表数据 | series-values | 写前读实例 |  |  |
| smooth | 平滑曲线 | toggle | 可直写 |  |  |
| areaStyle | 面积填充 | toggle | 可直写 |  |  |
| lineWidth | 线条宽度 | number | 可直写 |  |  |
| lineColor | 线条颜色 | color | 可直写 |  | 留空 = 每个子图各按家族色板取一色；填了则所有子图同色（本图不画数据点） |
| sparklineGrids | 多图布局 | list-editor | 写前读实例 |  | 一条 = 一个子图，第 N 条放第 N 个系列；条目数少于系列数时多出的线没地方画 |
| ↳ left | 左边距 | text | 可直写 | "5%" | 如 5% 或 20 |
| ↳ top | 上边距 | text | 可直写 | "10%" |  |
| ↳ width | 宽度 | text | 可直写 | "40%" |  |
| ↳ height | 高度 | text | 可直写 | "30%" |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`sparkData`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","smooth":true,"showSymbol":false,"areaStyle":false,"lineWidth":1,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center","sparklineGrids":[{"left":"5%","top":"10%","width":"40%","height":"30%"},{"left":"55%","top":"10%","width":"40%","height":"30%"},{"left":"5%","top":"55%","width":"40%","height":"30%"},{"left":"55%","top":"55%","width":"40%","height":"30%"}],"seriesNames":["温度","湿度","压力","流量"],"seriesData":[[22,23,24,25,26,24,23],[45,50,55,60,58,52,48],[101,102,103,104,105,103,102],[12,15,18,20,17,14,11]],"xAxisData":["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]}
```

#### 饼图 `echart-pie`

- **分类**：图表组件
- **说明**：ECharts 饼图，支持南丁格尔玫瑰图、环形图
- **默认尺寸**：350 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| pieData | 扇区数据 | category-values | 写前读实例 |  |  |
| roseType | 玫瑰图 | select | 可直写 |  |  |
| radiusInner | 内半径(%) | number | 可直写 |  | 0 = 实心饼；>0 = 环形图 |
| radiusOuter | 外半径(%) | number | 可直写 |  |  |
| centerX | 圆心横向(%) | number | 可直写 |  |  |
| centerY | 圆心纵向(%) | number | 可直写 |  |  |
| startAngle | 起始角度 | number | 可直写 |  | 第一块扇区的起始角，默认 90（正上方顺时针） |
| minAngle | 最小扇区角度 | number | 可直写 |  | 数值很小的项也不会被压成看不见的一条线 |
| padAngle | 扇区间隙角度 | number | 可直写 |  |  |
| selectedMode | 点击分离扇区 | toggle | 可直写 |  |  |
| selectedOffset | 分离距离(px) | number | 可直写 |  |  |
| pieColor | 统一扇区颜色 | color | 可直写 |  | 给所有扇区上同一个颜色；留色 = 按工业色板逐扇区循环。「扇区数据」里单独选过色的扇区以那一色为准 |
| borderRadius | 扇区圆角 | number | 可直写 |  |  |
| borderWidth | 扇区描边宽度 | number | 可直写 |  |  |
| borderColor | 扇区描边颜色 | color | 可直写 |  |  |
| shadowBlur | 扇区阴影模糊 | number | 可直写 |  | 0 = 无阴影；留空 = 暗色 10 / 亮色 4 |
| shadowColor | 扇区阴影颜色 | color | 可直写 |  |  |
| showLabel | 显示标签 | toggle | 可直写 |  |  |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelFormatter | 标签内容 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| showLabelLine | 显示标签引导线 | toggle | 可直写 |  |  |
| labelLineColor | 引导线颜色 | color | 可直写 |  |  |
| labelLineLength | 引导线第一段 | number | 可直写 |  |  |
| labelLineLength2 | 引导线第二段 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`itemColors`、`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`pieData`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","categories":["A","B","C","D","E"],"values":[1048,735,580,484,300],"roseType":false,"radiusInner":35,"radiusOuter":65,"centerX":50,"centerY":50,"showLabel":true,"labelPosition":"outside","borderRadius":6,"borderWidth":2,"showLegend":true,"legendPosition":"bottom-center","showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 散点图 `echart-scatter`

- **分类**：图表组件
- **说明**：ECharts 散点图，用于数据分布与相关性分析；支持第三维度气泡大小
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| scatterData | 散点数据 | category-values | 写前读实例 |  |  |
| seriesName | 系列名 | text | 可直写 |  |  |
| xAxisType | X 轴类型 | select | 可直写 |  |  |
| xAxisData | 类目轴刻度标签 | list-editor | 写前读实例 |  | 任一轴切成「类目轴」时按顺序作为该轴的刻度标签；老写法是 JSON 数组，一样读得出来 |
| ↳ v | 刻度标签 | text | 可直写 | "" |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| showXAxis | 显示 X 轴 | toggle | 可直写 |  |  |
| xAxisMin | X 轴最小值 | number | 可直写 |  |  |
| xAxisMax | X 轴最大值 | number | 可直写 |  |  |
| xAxisLabelColor | X 轴标签颜色 | color | 可直写 |  |  |
| axisLabelRotate | X 轴标签旋转 | number | 可直写 |  |  |
| yAxisType | Y 轴类型 | select | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| showYAxis | 显示 Y 轴 | toggle | 可直写 |  |  |
| yAxisMin | Y 轴最小值 | number | 可直写 |  |  |
| yAxisMax | Y 轴最大值 | number | 可直写 |  |  |
| yAxisLabelColor | Y 轴标签颜色 | color | 可直写 |  |  |
| showSplitLine | 显示分隔线（网格） | toggle | 可直写 |  |  |
| symbolType | 点形状 | select | 可直写 |  |  |
| symbolSize | 点大小 | number | 可直写 |  |  |
| sizeFromValue | 按数值缩放点大小（气泡） | toggle | 可直写 |  | 开：数据每项第 3 位数值决定点大小（需在数据 JSON 里写 [x,y,数值]） |
| bubbleFactor | 气泡缩放倍率 | number | 可直写 |  |  |
| itemColor | 点填充色 | color | 可直写 |  | 留空 = 主题主色 |
| itemOpacity | 点透明度 | slider | 可直写 | 1 |  |
| itemBorderWidth | 点描边宽度 | number | 可直写 |  |  |
| itemBorderColor | 点描边颜色 | color | 可直写 |  |  |
| showLabel | 显示数值标签 | toggle | 可直写 |  | 打开后在每个数据位上画出数值/名称 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelContent | 标签内容 | select | 可直写 |  | 这一项决定每个标签上打的是哪个数（列表第一项就是只开开关时的画面） |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`scatterData`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","categories":[10,8,13,9,11,14,6,4,12,7],"values":[8.04,6.95,7.58,8.81,8.33,9.96,7.24,4.26,10.84,4.82],"seriesName":"散点","symbolSize":10,"symbolType":"circle","xAxisType":"value","yAxisType":"value","showXAxis":true,"showYAxis":true,"showSplitLine":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 雷达图 `echart-radar`

- **分类**：图表组件
- **说明**：ECharts 雷达图，多维度指标对比
- **默认尺寸**：350 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| multiSeries | 图表数据 | series-values | 写前读实例 |  |  |
| radarIndicatorMax | 指标上限 | number | 可直写 |  | 所有指标共用同一上限（历史 JSON indicator 里逐项写的 max 优先） |
| radarShape | 雷达形状 | select | 可直写 |  |  |
| splitNumber | 网格层数 | number | 可直写 |  |  |
| radarRadius | 半径(%) | number | 可直写 |  |  |
| centerX | 圆心横向(%) | number | 可直写 |  |  |
| centerY | 圆心纵向(%) | number | 可直写 |  |  |
| startAngle | 起始角度 | number | 可直写 |  | 第一个指标轴的角度，默认 90（正上方） |
| showRadarAxisLine | 显示辐轴线 | toggle | 可直写 |  |  |
| radarAxisLineColor | 辐轴线颜色 | color | 可直写 |  |  |
| showSplitLine | 显示网格环 | toggle | 可直写 |  |  |
| splitLineColor | 网格环颜色 | color | 可直写 |  |  |
| showSplitArea | 网格交替底色 | toggle | 可直写 |  |  |
| axisNameColor | 指标名颜色 | color | 可直写 |  |  |
| axisNameFontSize | 指标名字号 | number | 可直写 |  |  |
| axisNameGap | 指标名间距 | number | 可直写 |  |  |
| radarLineWidth | 线条宽度 | number | 可直写 |  |  |
| radarLineType | 线条类型 | select | 可直写 |  |  |
| showArea | 面积填充 | toggle | 可直写 |  |  |
| areaOpacity | 填充透明度 | slider | 可直写 | 0.125 | 暗色主题未调过时的实际缺省 0.125、亮色 0.09；拖过之后对所有系列生效 |
| showSymbol | 显示数据点 | toggle | 可直写 |  |  |
| symbolType | 点形状 | select | 可直写 |  |  |
| symbolSize | 点大小 | number | 可直写 |  |  |
| showLabel | 显示各指标数值 | toggle | 可直写 |  | 打开后在每个数据位上画出数值/名称 |
| labelColor | 数值颜色 | color | 可直写 |  |  |
| labelFontSize | 数值字号 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`seriesColors`、`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`multiSeries`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","categories":["Sales","Admin","Tech","Support","Dev","Marketing"],"values":[[80,70,90,60,85,75],[60,80,65,90,70,85]],"seriesName":["预算","实际"],"radarIndicatorMax":100,"radarShape":"polygon","splitNumber":5,"radarRadius":65,"centerX":50,"centerY":48,"showSplitLine":true,"showSplitArea":true,"showRadarAxisLine":true,"showArea":true,"showSymbol":true,"showLegend":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 基础仪表盘 `echart-gauge-basic`

- **分类**：图表组件
- **说明**：通用仪表盘，支持自定义范围、单位、颜色
- **默认尺寸**：250 × 220
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 数据源 | datasource | 勿凭空构造 |  |  |
| dataMode | 数据模式 | select | 可直写 |  | 静态：固定值；实时：绑定数据源设备字段；API：从接口拉取数值 |
| dataField | 数据字段 | datafield | 勿凭空构造 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  | 静态模式下用作图表数据集；留空沿用组件自带的静态字段 |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应取值的路径 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| value | 当前值 | number | 可直写 |  | 静态与接口模式下的出厂读数（接口没回来时指针停在这里） |
| min | 最小值 | number | 可直写 |  |  |
| max | 最大值 | number | 可直写 |  |  |
| unit | 单位 | text | 可直写 |  | 跟在读数后面的单位文字；选了「传感器预设」会被预设的单位覆盖 |
| gaugeName | 仪表名称 | text | 可直写 |  | 写在读数下方的名称，留空不显示 |
| splitNumber | 分割段数 | number | 可直写 |  |  |
| showPointer | 显示指针 | toggle | 可直写 |  |  |
| showProgress | 显示进度条 | toggle | 可直写 |  |  |
| progressWidth | 进度条宽度 | number | 可直写 |  |  |
| pointerWidth | 指针宽度 | number | 可直写 |  |  |
| startAngle | 起始角度 | number | 可直写 |  |  |
| endAngle | 结束角度 | number | 可直写 |  |  |
| gaugeStyle | 风格 | select | 可直写 |  |  |
| sensorPreset | 传感器预设 | select | 可直写 |  | 选中后量程/单位/色段按工业现场参数覆盖手填值 |
| radius | 半径 | text | 可直写 |  |  |
| centerX | 圆心横向(%) | number | 可直写 |  |  |
| centerY | 圆心纵向(%) | number | 可直写 |  |  |
| showDetail | 显示读数 | toggle | 可直写 | true | 表盘中央那个大数字；关掉后单位与数值都不再写出 |
| detailOffsetY | 读数纵向偏移(%) | number | 可直写 |  | 相对半径的百分比：0 = 表心，正数往下。留空 = 按风格（工业 0% / 现代 50%） |
| detailColor | 读数颜色 | color | 可直写 |  | 留空 = 按主题（暗色白 / 亮色深灰） |
| detailFontSize | 读数字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| showGaugeName | 显示仪表名称 | toggle | 可直写 | true | 关掉后即使填了名称也不显示（不用清空文字） |
| gaugeNameOffsetY | 名称纵向偏移(%) | number | 可直写 |  | 相对半径的百分比。留空 = 按风格（工业 100% / 现代 80%） |
| gaugeNameColor | 名称颜色 | color | 可直写 |  | 留空 = 按主题 |
| gaugeNameFontSize | 名称字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| scaleLabelMode | 刻度数字 | select | 可直写 |  | 工业分段色环出厂不写刻度数字、现代渐变环出厂写；选「跟随风格」就是各自出厂观感 |
| scaleLabelColor | 刻度数字颜色 | color | 可直写 |  | 留空 = 按主题（暗色半透白 / 亮色灰） |
| scaleLabelFontSize | 刻度数字字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| scaleLabelOffset | 刻度数字距环距离(px) | number | 可直写 |  | 留空 = 按画布尺寸自动 |
| showScaleLine | 显示分段线 | toggle | 可直写 | true | 色环上按「分割段数」画出的长线；关掉后只剩色环本身 |
| showScaleTick | 显示细分刻度 | toggle | 可直写 | true | 两段之间的短刻度线；大屏字密集时关掉能让表盘更干净 |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapValue`、`chartMapMax`、`chartMapMin`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","gaugeStyle":"modern","value":68,"min":0,"max":100,"unit":"","gaugeName":"","splitNumber":10,"showPointer":true,"showProgress":true,"progressWidth":18,"pointerWidth":4,"startAngle":220,"endAngle":-40,"dataSourceId":"","dataMode":"static","dataField":"","staticData":"","centerX":50,"centerY":60,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 进度条仪表盘 `echart-gauge-progress`

- **分类**：图表组件
- **说明**：现代风格仪表盘，渐变色进度条，适合百分比展示
- **默认尺寸**：250 × 250
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 数据源 | datasource | 勿凭空构造 |  |  |
| dataMode | 数据模式 | select | 可直写 |  | 静态：固定值；实时：绑定数据源设备字段；API：从接口拉取数值 |
| dataField | 数据字段 | datafield | 勿凭空构造 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  | 静态模式下用作图表数据集；留空沿用组件自带的静态字段 |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应取值的路径 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| value | 当前值 | number | 可直写 |  | 静态与接口模式下的出厂读数（接口没回来时指针停在这里） |
| min | 最小值 | number | 可直写 |  |  |
| max | 最大值 | number | 可直写 |  |  |
| unit | 单位 | text | 可直写 |  | 跟在读数后面的单位文字；选了「传感器预设」会被预设的单位覆盖 |
| gaugeName | 仪表名称 | text | 可直写 |  | 写在读数下方的名称，留空不显示 |
| progressWidth | 进度条宽度 | number | 可直写 |  |  |
| showPointer | 显示指针 | toggle | 可直写 |  |  |
| splitNumber | 分割段数 | number | 可直写 |  |  |
| startAngle | 起始角度 | number | 可直写 |  |  |
| endAngle | 结束角度 | number | 可直写 |  |  |
| showProgress | 显示进度环 | toggle | 可直写 |  |  |
| pointerWidth | 指针宽度 | number | 可直写 |  |  |
| gaugeStyle | 风格 | select | 可直写 |  |  |
| sensorPreset | 传感器预设 | select | 可直写 |  | 选中后量程/单位/色段按工业现场参数覆盖手填值 |
| radius | 半径 | text | 可直写 |  |  |
| centerX | 圆心横向(%) | number | 可直写 |  |  |
| centerY | 圆心纵向(%) | number | 可直写 |  |  |
| showDetail | 显示读数 | toggle | 可直写 | true | 表盘中央那个大数字；关掉后单位与数值都不再写出 |
| detailOffsetY | 读数纵向偏移(%) | number | 可直写 |  | 相对半径的百分比：0 = 表心，正数往下。留空 = 按风格（工业 0% / 现代 50%） |
| detailColor | 读数颜色 | color | 可直写 |  | 留空 = 按主题（暗色白 / 亮色深灰） |
| detailFontSize | 读数字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| showGaugeName | 显示仪表名称 | toggle | 可直写 | true | 关掉后即使填了名称也不显示（不用清空文字） |
| gaugeNameOffsetY | 名称纵向偏移(%) | number | 可直写 |  | 相对半径的百分比。留空 = 按风格（工业 100% / 现代 80%） |
| gaugeNameColor | 名称颜色 | color | 可直写 |  | 留空 = 按主题 |
| gaugeNameFontSize | 名称字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| scaleLabelMode | 刻度数字 | select | 可直写 |  | 工业分段色环出厂不写刻度数字、现代渐变环出厂写；选「跟随风格」就是各自出厂观感 |
| scaleLabelColor | 刻度数字颜色 | color | 可直写 |  | 留空 = 按主题（暗色半透白 / 亮色灰） |
| scaleLabelFontSize | 刻度数字字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| scaleLabelOffset | 刻度数字距环距离(px) | number | 可直写 |  | 留空 = 按画布尺寸自动 |
| showScaleLine | 显示分段线 | toggle | 可直写 | true | 色环上按「分割段数」画出的长线；关掉后只剩色环本身 |
| showScaleTick | 显示细分刻度 | toggle | 可直写 | true | 两段之间的短刻度线；大屏字密集时关掉能让表盘更干净 |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapValue`、`chartMapMax`、`chartMapMin`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","gaugeStyle":"modern","value":75,"min":0,"max":100,"unit":"%","gaugeName":"完成率","showPointer":false,"showProgress":true,"progressWidth":20,"splitNumber":10,"startAngle":220,"endAngle":-40,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center","dataSourceId":"","dataMode":"static","dataField":"","staticData":"","centerX":50,"centerY":60}
```

#### 百分比仪表盘 `echart-gauge-percent`

- **分类**：图表组件
- **说明**：半圆仪表盘，0-100% 百分比展示，简洁风格
- **默认尺寸**：200 × 140
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 数据源 | datasource | 勿凭空构造 |  |  |
| dataMode | 数据模式 | select | 可直写 |  | 静态：固定值；实时：绑定数据源设备字段；API：从接口拉取数值 |
| dataField | 数据字段 | datafield | 勿凭空构造 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  | 静态模式下用作图表数据集；留空沿用组件自带的静态字段 |
| apiUrl | API 地址 | text | 可直写 |  |  |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiHeaders | 请求头(JSON) | text | 可直写 |  |  |
| apiBody | 请求体(JSON) | text | 可直写 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 | 0 | 0 = 仅首次拉取 |
| apiDataPath | 数据路径 | text | 可直写 |  | 从 JSON 响应取值的路径 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| value | 当前值 | number | 可直写 |  | 静态与接口模式下的出厂读数（接口没回来时指针停在这里） |
| min | 最小值 | number | 可直写 |  |  |
| max | 最大值 | number | 可直写 |  |  |
| unit | 单位后缀 | text | 可直写 |  | 跟在读数后面的单位文字；选了「传感器预设」会被预设的单位覆盖 |
| gaugeName | 仪表名称 | text | 可直写 |  | 写在读数下方的名称，留空不显示 |
| progressWidth | 进度条宽度 | number | 可直写 |  |  |
| showPointer | 显示指针 | toggle | 可直写 |  |  |
| pointerWidth | 指针宽度 | number | 可直写 |  |  |
| splitNumber | 分割段数 | number | 可直写 |  |  |
| startAngle | 起始角度 | number | 可直写 |  |  |
| endAngle | 结束角度 | number | 可直写 |  |  |
| showProgress | 显示进度环 | toggle | 可直写 |  |  |
| gaugeStyle | 风格 | select | 可直写 |  |  |
| sensorPreset | 传感器预设 | select | 可直写 |  | 选中后量程/单位/色段按工业现场参数覆盖手填值 |
| radius | 半径 | text | 可直写 |  |  |
| centerX | 圆心横向(%) | number | 可直写 |  |  |
| centerY | 圆心纵向(%) | number | 可直写 |  |  |
| showDetail | 显示读数 | toggle | 可直写 | true | 表盘中央那个大数字；关掉后单位与数值都不再写出 |
| detailOffsetY | 读数纵向偏移(%) | number | 可直写 |  | 相对半径的百分比：0 = 表心，正数往下。留空 = 按风格（工业 0% / 现代 50%） |
| detailColor | 读数颜色 | color | 可直写 |  | 留空 = 按主题（暗色白 / 亮色深灰） |
| detailFontSize | 读数字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| showGaugeName | 显示仪表名称 | toggle | 可直写 | true | 关掉后即使填了名称也不显示（不用清空文字） |
| gaugeNameOffsetY | 名称纵向偏移(%) | number | 可直写 |  | 相对半径的百分比。留空 = 按风格（工业 100% / 现代 80%） |
| gaugeNameColor | 名称颜色 | color | 可直写 |  | 留空 = 按主题 |
| gaugeNameFontSize | 名称字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| scaleLabelMode | 刻度数字 | select | 可直写 |  | 工业分段色环出厂不写刻度数字、现代渐变环出厂写；选「跟随风格」就是各自出厂观感 |
| scaleLabelColor | 刻度数字颜色 | color | 可直写 |  | 留空 = 按主题（暗色半透白 / 亮色灰） |
| scaleLabelFontSize | 刻度数字字号 | number | 可直写 |  | 留空 = 按画布尺寸自动缩放 |
| scaleLabelOffset | 刻度数字距环距离(px) | number | 可直写 |  | 留空 = 按画布尺寸自动 |
| showScaleLine | 显示分段线 | toggle | 可直写 | true | 色环上按「分割段数」画出的长线；关掉后只剩色环本身 |
| showScaleTick | 显示细分刻度 | toggle | 可直写 | true | 两段之间的短刻度线；大屏字密集时关掉能让表盘更干净 |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapValue`、`chartMapMax`、`chartMapMin`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","gaugeStyle":"modern","value":60,"min":0,"max":100,"unit":"%","gaugeName":"","showPointer":true,"showProgress":true,"progressWidth":15,"pointerWidth":3,"splitNumber":5,"startAngle":180,"endAngle":0,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center","dataSourceId":"","dataMode":"static","dataField":"","staticData":"","centerX":50,"centerY":60}
```

#### 热力图 `echart-heatmap`

- **分类**：图表组件
- **说明**：ECharts 热力图，数据密度与分布可视化
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| heatGrid | 数值网格 | matrix-values | 写前读实例 |  | 列头是 X 轴类目、行头是 Y 轴类目，格子里填数值；空着的格子不出现在图上 |
| min | 色标尺最小值 | number | 可直写 |  |  |
| max | 色标尺最大值 | number | 可直写 |  |  |
| showVisualMap | 显示色标尺 | toggle | 可直写 |  |  |
| visualMapOrient | 色标尺方向 | select | 可直写 |  |  |
| visualMapColors | 色标尺色带 | text | 可直写 |  | 逗号分隔的颜色序列，从低值到高值渐变 |
| visualMapCalculable | 色标尺可拖选 | toggle | 可直写 |  |  |
| showValueLabel | 显示格内数值 | toggle | 可直写 |  |  |
| cellLabelColor | 格内数值颜色 | color | 可直写 |  |  |
| cellLabelFontSize | 格内数值字号 | number | 可直写 |  |  |
| showSplitArea | 显示斑马底纹 | toggle | 可直写 |  |  |
| cellBorderWidth | 单元格描边宽度 | number | 可直写 |  |  |
| cellBorderColor | 单元格描边色 | color | 可直写 |  |  |
| cellBorderRadius | 单元格圆角 | number | 可直写 |  |  |
| showXAxis | 显示 X 轴（类目） | toggle | 可直写 |  |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| axisLabelRotate | 类目标签旋转 | number | 可直写 |  | 类目太长时转 30°~45° 避免叠字 |
| catLabelColor | 类目轴标签颜色（两轴同色） | color | 可直写 |  |  |
| showYAxis | 显示 Y 轴（类目） | toggle | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| showSplitLine | 显示分隔线（单元格网格） | toggle | 可直写 |  | 类目轴默认不画分隔线；开启后按类目出网格 |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapX`、`chartMapY`、`chartMapValue`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`heatGrid`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","xAxisData":["Mon","Tue","Wed","Thu","Fri","Sat","Sun"],"yAxisData":["Morn","Noon","Eve","Night"],"data":[[0,0,50],[0,1,30],[0,2,70],[0,3,20],[1,0,60],[1,1,40],[1,2,80],[1,3,30],[2,0,55],[2,1,35],[2,2,65],[2,3,25],[3,0,45],[3,1,25],[3,2,75],[3,3,35],[4,0,50],[4,1,30],[4,2,60],[4,3,20],[5,0,70],[5,1,50],[5,2,85],[5,3,40],[6,0,40],[6,1,20],[6,2,55],[6,3,15]],"min":0,"max":100,"showXAxis":true,"showYAxis":true,"showSplitArea":true,"showVisualMap":true,"visualMapCalculable":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 矩形树图 `echart-treemap`

- **分类**：图表组件
- **说明**：ECharts 矩形树图，层级数据占比可视化
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| data | 层级数据 | tree-editor | 写前读实例 |  | 块面积按「数值」分配；父块的数值留空就按下级合计 |
| breadcrumb | 面包屑导航 | toggle | 可直写 |  |  |
| gapWidth | 块间隙 | number | 可直写 |  |  |
| borderWidth | 块描边宽度 | number | 可直写 |  |  |
| treemapColor | 块底色（留空按色板） | color | 可直写 |  |  |
| visibleMin | 最小可见值 | number | 可直写 |  | 小于该值的叶子不显示，防止碎块挤爆画面 |
| showLabel | 显示块标签 | toggle | 可直写 |  | 默认显示；关掉后该图不再画这些数据文字 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 块标签颜色 | color | 可直写 |  |  |
| labelFontSize | 块标签字号 | number | 可直写 |  |  |
| roam | 允许缩放平移 | toggle | 可直写 |  |  |
| nodeClick | 点击下钻 | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapName`、`chartMapValue`、`chartMapParent`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showLabel":true,"data":[{"name":"A","value":40,"children":[{"name":"A1","value":20},{"name":"A2","value":20}]},{"name":"B","value":30,"children":[{"name":"B1","value":15},{"name":"B2","value":15}]},{"name":"C","value":20},{"name":"D","value":10}],"breadcrumb":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 旭日图 `echart-sunburst`

- **分类**：图表组件
- **说明**：ECharts 旭日图，多层级数据径向可视化
- **默认尺寸**：350 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| data | 层级数据 | tree-editor | 写前读实例 |  | 每一层子节点 = 往外一圈；旭日图按层数自动出环 |
| radiusInner | 内圈半径(%) | number | 可直写 |  | 0 = 实心从圆心开始 |
| radiusOuter | 外圈半径(%) | number | 可直写 |  |  |
| centerX | 圆心横向(%) | number | 可直写 |  |  |
| centerY | 圆心纵向(%) | number | 可直写 |  |  |
| sort | 排序 | select | 可直写 |  |  |
| minAngle | 最小扇形角 | number | 可直写 |  | 值很小的项也能露出来，避免细到看不见 |
| borderWidth | 层间描边宽度 | number | 可直写 |  | 留空 = 出厂观感；填了 = 内外两圈同一套描边 |
| borderColor | 层间描边颜色 | color | 可直写 |  | 留空 = 出厂观感；填了 = 内外两圈同一套描边 |
| showLabel | 显示层名 | toggle | 可直写 |  | 默认显示；关掉后该图不再画这些数据文字 |
| labelRotate | 文字走向 | select | 可直写 |  | 扇形排布时文字沿半径还是沿切线 |
| labelColor | 层名颜色 | color | 可直写 |  |  |
| labelFontSize | 层名字号 | number | 可直写 |  |  |
| nodeClick | 点击下钻 | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapName`、`chartMapValue`、`chartMapParent`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showLabel":true,"data":[{"name":"A","value":40,"children":[{"name":"A1","value":20},{"name":"A2","value":20}]},{"name":"B","value":30,"children":[{"name":"B1","value":15},{"name":"B2","value":15}]},{"name":"C","value":30,"children":[{"name":"C1","value":10},{"name":"C2","value":20}]}],"radiusInner":10,"radiusOuter":85,"centerX":50,"centerY":50,"sort":"desc","showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 箱线图 `echart-boxplot`

- **分类**：图表组件
- **说明**：ECharts 箱线图，数据分布统计（五数概括法）
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| boxTable | 分类与五数概括 | matrix-values | 写前读实例 |  | 一行一个分类，五个数依次是箱体的下须/下箱/中线/上箱/上须 |
| outliers | 异常值 | list-editor | 写前读实例 |  | 画在箱体上下的离群点；编辑区与发布端同步绘制 |
| ↳ at | 属于第几个分类（从 0 起） | number | 可直写 |  | 0 = 上面第一行的分类 |
| ↳ value | 数值 | number | 可直写 | 100 |  |
| boxColor | 箱体填充色 | color | 可直写 |  |  |
| boxColor0 | 下半箱体填充色 | color | 可直写 |  | 留空 = 与上半同色；设了就按中位数分上下两色 |
| boxBorderColor | 箱体描边色 | color | 可直写 |  |  |
| boxBorderWidth | 箱体描边宽度 | number | 可直写 |  |  |
| boxWidth | 箱体宽度 | text | 可直写 |  | 留空 = 按类目带宽自适应；支持百分比与像素 |
| boxMaxWidth | 箱体最大宽度 | number | 可直写 |  | 0 / 留空 = 不限制 |
| outlierColor | 异常值颜色 | color | 可直写 |  |  |
| outlierSize | 异常值大小 | number | 可直写 |  |  |
| outlierSymbol | 异常值形状 | select | 可直写 |  |  |
| showAnnotation | 显示数值标注 | toggle | 可直写 |  | 在每个数据位旁写出所选数值。这类图形没有原生数据标签，标注由渲染端单独绘制（不进提示框与图例） |
| annotationDim | 标注哪个数 | select | 可直写 |  | 列表第一项就是只开开关时标出的那个数 |
| annotationPosition | 标注位置 | select | 可直写 |  |  |
| annotationColor | 标注颜色 | color | 可直写 |  |  |
| annotationFontSize | 标注字号 | number | 可直写 |  |  |
| showXAxis | 显示 X 轴（类目轴） | toggle | 可直写 |  |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| axisLabelRotate | 类目标签旋转 | number | 可直写 |  | 类目太长时转 30°~45° 避免叠字 |
| catLabelColor | 类目轴标签颜色 | color | 可直写 |  |  |
| showYAxis | 显示 Y 轴（数值轴） | toggle | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| yAxisMin | 数值轴最小值 | number | 可直写 |  | 留空 = 按数据自动定范围 |
| yAxisMax | 数值轴最大值 | number | 可直写 |  |  |
| showSplitLine | 显示分隔线（数值轴网格） | toggle | 可直写 |  |  |
| valueLabelColor | 数值轴标签颜色 | color | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapCategory`、`chartMapMin`、`chartMapQ1`、`chartMapMedian`、`chartMapQ3`、`chartMapMax`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`boxTable`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","categories":["A","B","C","D","E"],"data":[[655,850,940,980,1070],[760,800,845,885,960],[620,750,810,870,950],[670,780,830,910,990],[730,850,920,960,1020]],"outliers":[],"showXAxis":true,"showYAxis":true,"showSplitLine":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### K线图 `echart-candlestick`

- **分类**：图表组件
- **说明**：ECharts K线图，股票/期货等金融数据
- **默认尺寸**：500 × 350
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| candleTable | 日期与四价 | matrix-values | 写前读实例 |  | 收盘 ≥ 开盘算涨（走上色），反之走跌色 |
| riseColor | 上涨色（收盘≥开盘） | color | 可直写 |  |  |
| fallColor | 下跌色（收盘<开盘） | color | 可直写 |  |  |
| barMaxWidth | K 线最大宽度 | number | 可直写 |  | 0 / 留空 = 按数据量自适应 |
| hollowRise | 阳线空心（只描边不填充） | toggle | 可直写 |  |  |
| showAvgLine | 显示均价线 | toggle | 可直写 |  | 收盘价的平均水平线（markLine average） |
| avgLineColor | 均价线颜色 | color | 可直写 |  |  |
| showAnnotation | 显示数值标注 | toggle | 可直写 |  | 在每个数据位旁写出所选数值。这类图形没有原生数据标签，标注由渲染端单独绘制（不进提示框与图例） |
| annotationDim | 标注哪一价 | select | 可直写 |  | 列表第一项就是只开开关时标出的那个数 |
| annotationPosition | 标注位置 | select | 可直写 |  |  |
| annotationColor | 标注颜色 | color | 可直写 |  |  |
| annotationFontSize | 标注字号 | number | 可直写 |  |  |
| showXAxis | 显示 X 轴（类目轴） | toggle | 可直写 |  |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| axisLabelRotate | 类目标签旋转 | number | 可直写 |  | 类目太长时转 30°~45° 避免叠字 |
| catLabelColor | 类目轴标签颜色 | color | 可直写 |  |  |
| showYAxis | 显示 Y 轴（数值轴） | toggle | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| yAxisMin | 数值轴最小值 | number | 可直写 |  | 留空 = 按数据自动定范围 |
| yAxisMax | 数值轴最大值 | number | 可直写 |  |  |
| showSplitLine | 显示分隔线（数值轴网格） | toggle | 可直写 |  |  |
| valueLabelColor | 数值轴标签颜色 | color | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapDate`、`chartMapOpen`、`chartMapClose`、`chartMapLow`、`chartMapHigh`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`candleTable`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","xAxisData":["2024-01","2024-02","2024-03","2024-04","2024-05","2024-06","2024-07"],"data":[[2320,2420,2280,2385],[2385,2450,2320,2400],[2400,2480,2350,2420],[2420,2460,2380,2405],[2405,2490,2390,2470],[2470,2520,2440,2490],[2490,2550,2460,2510]],"showDataZoom":true,"dataZoomType":"both","showXAxis":true,"showYAxis":true,"showSplitLine":true,"hollowRise":false,"showAvgLine":false,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 漏斗图 `echart-funnel`

- **分类**：图表组件
- **说明**：ECharts 漏斗图，转化率/流程分析
- **默认尺寸**：350 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| funnelData | 阶段数据 | category-values | 写前读实例 |  |  |
| sort | 排序 | select | 可直写 |  |  |
| orient | 方向 | select | 可直写 |  |  |
| funnelAlign | 对齐 | select | 可直写 |  |  |
| gap | 阶段间距 | number | 可直写 |  |  |
| minSize | 最窄边尺寸 | text | 可直写 |  |  |
| maxSize | 最宽边尺寸 | text | 可直写 |  |  |
| borderWidth | 阶段描边宽度 | number | 可直写 |  | 留空 = 出厂观感（暗色半透黑 / 亮色白） |
| borderColor | 阶段描边颜色 | color | 可直写 |  | 留空 = 出厂观感（暗色半透黑 / 亮色白） |
| showLabel | 显示阶段标签 | toggle | 可直写 |  | 默认显示；关掉后该图不再画这些数据文字 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`itemColors`、`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`funnelData`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showLabel":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center","categories":["展现","点击","访问","咨询","成交"],"values":[100,80,60,40,20],"sort":"descending","orient":"vertical","funnelAlign":"center"}
```

#### 桑基图 `echart-sankey`

- **分类**：图表组件
- **说明**：ECharts 桑基图，能量/物料/资金流动分析
- **默认尺寸**：500 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| nodes | 节点 | list-editor | 写前读实例 |  | 节点之间的流量在下方「链接」里逐条填 |
| ↳ name | 节点名 | text | 可直写 |  |  |
| ↳ value | 节点数值（可选） | number | 可直写 |  | 留空 = 由流入/流出量自动求和 |
| links | 链接 | list-editor | 写前读实例 |  | 起点/终点必须与上方节点名逐字一致，否则这条流不会出现在图上 |
| ↳ source | 起点节点 | text | 可直写 |  |  |
| ↳ target | 终点节点 | text | 可直写 |  |  |
| ↳ value | 流量（决定流带粗细） | number | 可直写 | 1 |  |
| orient | 方向 | select | 可直写 |  |  |
| nodeWidth | 节点宽度 | number | 可直写 |  | 留空 = ECharts 默认 20 |
| nodeGap | 节点间隙 | number | 可直写 |  | 留空 = ECharts 默认 8 |
| nodeAlign | 节点对齐 | select | 可直写 |  |  |
| layoutIterations | 布局迭代次数 | number | 可直写 |  | 0 = 按录入顺序；越大排布越省交叉 |
| lineCurveness | 连线曲率 | number | 可直写 |  |  |
| linkColorMode | 连线配色 | select | 可直写 |  | 留空 = 出厂观感；选了「统一连线色」后这一项不再生效 |
| lineColor | 连线统一色 | color | 可直写 |  | 填了 = 所有连线一个色；留空 = 出厂观感（按主题） |
| lineOpacity | 连线透明度 | number | 可直写 |  | 留空 = 按主题（暗色更透一档） |
| showLabel | 显示节点名 | toggle | 可直写 |  | 默认显示；关掉后该图不再画这些数据文字 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 节点标签颜色 | color | 可直写 |  |  |
| labelFontSize | 节点标签字号 | number | 可直写 |  |  |
| draggable | 可拖拽节点 | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapSource`、`chartMapTarget`、`chartMapValue`、`chartMapNodeName`、`chartMapNodeValue`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showLabel":true,"nodes":[{"name":"a"},{"name":"b"},{"name":"c"},{"name":"d"},{"name":"e"}],"links":[{"source":"a","target":"b","value":5},{"source":"a","target":"c","value":3},{"source":"b","target":"d","value":4},{"source":"c","target":"d","value":2},{"source":"c","target":"e","value":1},{"source":"b","target":"e","value":1}],"orient":"horizontal","draggable":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 关系图 `echart-graph`

- **分类**：图表组件
- **说明**：ECharts 关系图，节点与边的网络拓扑
- **默认尺寸**：400 × 350
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| nodes | 节点 | list-editor | 写前读实例 |  |  |
| ↳ name | 节点名 | text | 可直写 |  |  |
| ↳ symbolSize | 节点大小 | number | 可直写 | 30 |  |
| ↳ category | 所属分类下标 | number | 可直写 |  | 从 0 起，指向下方「分类」里的第几项（决定配色与图例） |
| links | 边 | list-editor | 写前读实例 |  | 起点/终点写的是节点名，须与上方节点逐字一致 |
| ↳ source | 起点节点名 | text | 可直写 |  |  |
| ↳ target | 终点节点名 | text | 可直写 |  |  |
| ↳ value | 权重（可选） | number | 可直写 |  | 留空 = 等宽；力导向可据此调连线松紧 |
| categories | 分类 | list-editor | 写前读实例 |  | 图例项来自这里；节点的「所属分类下标」按顺序指向它 |
| ↳ name | 分类名 | text | 可直写 |  |  |
| layout | 布局 | select | 可直写 |  |  |
| forceRepulsion | 节点斥力 | number | 可直写 |  |  |
| forceEdgeLength | 连线理想长度 | number | 可直写 |  |  |
| forceGravity | 向心力 | number | 可直写 |  |  |
| lineCurveness | 连线曲率 | number | 可直写 |  |  |
| edgeColorMode | 连线取色 | select | 可直写 |  | 留空 = 出厂观感；选了「统一连线色」后这一项不再生效 |
| lineColor | 连线统一色 | color | 可直写 |  | 填了 = 所有连线一个色；留空 = 出厂观感（按主题） |
| lineWidth | 连线粗细 | number | 可直写 |  | 留空 = 按画布尺寸自动 |
| lineOpacity | 连线透明度 | number | 可直写 |  | 留空 = 按主题（暗色更透一档） |
| showLabel | 显示节点名 | toggle | 可直写 |  | 默认显示；关掉后该图不再画这些数据文字 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 节点文字颜色 | color | 可直写 |  |  |
| labelFontSize | 节点文字字号 | number | 可直写 |  |  |
| roam | 可漫游（缩放平移） | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapSource`、`chartMapTarget`、`chartMapWeight`、`chartMapNodeName`、`chartMapNodeSize`、`chartMapNodeCategory`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showLabel":true,"nodes":[{"name":"Node 1","symbolSize":40,"category":0},{"name":"Node 2","symbolSize":30,"category":1},{"name":"Node 3","symbolSize":30,"category":1},{"name":"Node 4","symbolSize":25,"category":2},{"name":"Node 5","symbolSize":25,"category":2}],"links":[{"source":"Node 1","target":"Node 2"},{"source":"Node 1","target":"Node 3"},{"source":"Node 2","target":"Node 4"},{"source":"Node 3","target":"Node 5"},{"source":"Node 4","target":"Node 5"}],"categories":[{"name":"核心"},{"name":"一级"},{"name":"二级"}],"layout":"force","roam":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 树图 `echart-tree`

- **分类**：图表组件
- **说明**：ECharts 树图，层级结构可视化
- **默认尺寸**：500 × 350
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| data | 层级结构 | tree-editor | 写前读实例 |  | 本图只有一个根节点，从它往下加子节点就是各层分支 |
| orient | 方向 | select | 可直写 |  |  |
| edgeShape | 边形状 | select | 可直写 |  |  |
| edgeForkPosition | 折线分叉位置 | text | 可直写 |  |  |
| symbolSize | 节点大小 | number | 可直写 |  |  |
| lineColor | 连线颜色 | color | 可直写 |  | 填了 = 所有枝干一个色；留空 = 按主题（暗色半透青 / 亮色灰） |
| lineWidth | 连线粗细 | number | 可直写 |  | 留空 = 按画布尺寸自动 |
| lineCurveness | 连线弯曲度 | number | 可直写 |  | 0 = 笔直 / 折线；越大弯得越夸张 |
| nodeColor | 节点颜色 | color | 可直写 |  | 留空 = 主题主色（同时作用于节点描边） |
| showLabel | 显示节点名 | toggle | 可直写 |  | 默认显示；关掉后该图不再画这些数据文字 |
| labelColor | 节点文字颜色 | color | 可直写 |  |  |
| labelFontSize | 节点文字字号 | number | 可直写 |  |  |
| expandAndCollapse | 可折叠 | toggle | 可直写 |  |  |
| initialTreeDepth | 初始展开深度 | number | 可直写 |  | -1 = 全部展开 |
| roam | 可漫游（缩放平移） | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapName`、`chartMapValue`、`chartMapParent`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showLabel":true,"data":{"name":"根","children":[{"name":"A","children":[{"name":"A1"},{"name":"A2"}]},{"name":"B","children":[{"name":"B1"},{"name":"B2"}]}]},"orient":"LR","edgeShape":"curve","expandAndCollapse":true,"initialTreeDepth":2,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 主题河流图 `echart-themeriver`

- **分类**：图表组件
- **说明**：ECharts 主题河流图，时序多主题演变可视化
- **默认尺寸**：500 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| data | 主题数据 | list-editor | 写前读实例 |  |  |
| ↳ date | 时间 | text | 可直写 |  | 时间轴刻度，如 2024-01 |
| ↳ value | 数值 | number | 可直写 | 1 |  |
| ↳ name | 主题名 | text | 可直写 |  | 同名的数据点会堆成同一条河 |
| singleAxisType | 时间轴类型 | select | 可直写 |  |  |
| xAxisLabelRotate | 时间轴标签旋转 | number | 可直写 |  |  |
| boundaryGap | 两端留白 | toggle | 可直写 |  |  |
| showLabel | 显示主题标签 | toggle | 可直写 |  | 打开后在每个数据位上画出数值/名称 |
| labelColor | 主题名颜色 | color | 可直写 |  |  |
| labelFontSize | 主题名字号 | number | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapDate`、`chartMapValue`、`chartMapName`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","data":[["2024-01",10,"A"],["2024-01",15,"B"],["2024-01",8,"C"],["2024-02",12,"A"],["2024-02",18,"B"],["2024-02",10,"C"],["2024-03",15,"A"],["2024-03",12,"B"],["2024-03",14,"C"],["2024-04",18,"A"],["2024-04",8,"B"],["2024-04",16,"C"],["2024-05",14,"A"],["2024-05",20,"B"],["2024-05",12,"C"]],"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 平行坐标图 `echart-parallel`

- **分类**：图表组件
- **说明**：ECharts 平行坐标图，多维数据对比分析
- **默认尺寸**：500 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| parallelAxis | 维度定义 | list-editor | 写前读实例 |  | 一条 = 一根平行的坐标轴，顺序就是从左到右的排法；留空量程则按数据自动定 |
| ↳ name | 维度名称 | text | 可直写 |  |  |
| ↳ min | 量程下限（可选） | number | 可直写 |  | 留空 = 按这一列数据自动定 |
| ↳ max | 量程上限（可选） | number | 可直写 |  | 留空 = 按这一列数据自动定 |
| parallelData | 多维数据 | matrix-values | 写前读实例 |  | 一行 = 一条记录，每列对应上面同序的维度 |
| lineColor | 线颜色 | color | 可直写 |  |  |
| lineWidth | 线宽 | number | 可直写 |  |  |
| lineOpacity | 线透明度 | number | 可直写 |  |  |
| smooth | 平滑曲线 | toggle | 可直写 |  |  |
| axisLineColor | 维度轴线颜色 | color | 可直写 |  | 留空 = 按主题；作用于一根 = 作用于全部维度轴 |
| axisLabelColor | 刻度标签颜色 | color | 可直写 |  | 留空 = 按主题 |
| axisNameColor | 维度名称颜色 | color | 可直写 |  | 留空 = 按主题（就是轴顶上那个维度名） |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapDims`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`parallelData`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","parallelAxis":[{"dim":0,"name":"Price"},{"dim":1,"name":"Net Weight"},{"dim":2,"name":"Amount"},{"dim":3,"name":"Score","min":0,"max":100}],"data":[[12.99,100,82,77],[9.99,80,77,69],[20,120,60,85],[15,110,71,72],[30,150,90,88]],"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 地图 `echart-map`

- **分类**：图表组件
- **说明**：ECharts 地图，区域数据可视化
- **默认尺寸**：500 × 400
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| mapData | 区域数据 | category-values | 写前读实例 |  | 区域名须与地图行政区划名一致（如「北京」），否则该区域不着色 |
| mapName | 地图名 | text | 可直写 |  | china 走 DataV 边界 GeoJSON，也可直接填行政区划代码 |
| visualMapMin | 色阶最小值 | number | 可直写 |  |  |
| visualMapMax | 色阶最大值 | number | 可直写 |  |  |
| visualMapShow | 显示色阶尺 | toggle | 可直写 |  |  |
| visualMapColors | 色阶色带 | text | 可直写 |  | 逗号分隔，从低值到高值 |
| visualMapCalculable | 色阶尺可拖选 | toggle | 可直写 |  |  |
| areaColor | 区域底色 | color | 可直写 |  |  |
| areaBorderColor | 区域描边色 | color | 可直写 |  |  |
| emphasisColor | 悬停高亮色 | color | 可直写 |  |  |
| showLabel | 常显区域标签 | toggle | 可直写 |  | 打开后在每个数据位上画出数值/名称 |
| labelContent | 区域标签内容 | select | 可直写 |  | 这一项决定每个标签上打的是哪个数（列表第一项就是只开开关时的画面） |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| roam | 可漫游（缩放平移） | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`mapData`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showTooltip":true,"showAnimation":true,"titlePosition":"top-center","categories":["北京","上海","广东","四川","浙江"],"values":[200,180,150,120,100],"roam":true,"visualMapMin":0,"visualMapMax":200}
```

#### 线图 `echart-lines`

- **分类**：图表组件
- **说明**：ECharts 线图/航线图，地理轨迹与流动效果
- **默认尺寸**：500 × 400
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| mapName | 地图名 | text | 可直写 |  |  |
| pointsData | 节点数据 | list-editor | 写前读实例 |  | 节点是航线的落点，也是图上那些带名字的圆点 |
| ↳ name | 节点名 | text | 可直写 |  |  |
| ↳ lng | 经度 | number | 可直写 | 116.46 |  |
| ↳ lat | 纬度 | number | 可直写 | 39.92 |  |
| linesData | 航线 | list-editor | 写前读实例 |  | 起终点经纬度决定这条线画在哪；两端对上「节点数据」里的坐标才会落在圆点上 |
| ↳ name | 这条航线叫什么（提示框里显示） | text | 可直写 |  |  |
| ↳ fromLng | 起点经度 | number | 可直写 | 116.46 |  |
| ↳ fromLat | 起点纬度 | number | 可直写 | 39.92 |  |
| ↳ toLng | 终点经度 | number | 可直写 | 121.48 |  |
| ↳ toLat | 终点纬度 | number | 可直写 | 31.22 |  |
| effectShow | 流动效果 | toggle | 可直写 |  |  |
| effectPeriod | 流动周期(秒) | number | 可直写 |  |  |
| effectTrail | 拖尾长度 | number | 可直写 |  |  |
| effectSymbol | 流动图形 | select | 可直写 |  |  |
| lineColor | 航线颜色 | color | 可直写 |  | 留空 = 主题主色；端点没单独选色时也用它 |
| lineWidth | 线宽 | number | 可直写 |  |  |
| lineCurveness | 线曲率 | number | 可直写 |  |  |
| lineOpacity | 航线透明度 | number | 可直写 |  | 留空 = 按主题（暗 0.6 / 亮 0.5） |
| pointSymbolSize | 节点大小 | number | 可直写 |  |  |
| pointColor | 节点颜色 | color | 可直写 |  | 留空 = 用上面「航线颜色」同一个色 |
| pointSymbol | 节点形状 | select | 可直写 |  |  |
| areaColor | 底图区域色 | color | 可直写 |  | 留空 = 按主题（暗色半透青 / 亮色浅灰） |
| areaBorderColor | 底图边界色 | color | 可直写 |  | 留空 = 按主题 |
| emphasisColor | 底图高亮色 | color | 可直写 |  | 鼠标移到省份上时的填充色；留空 = 出厂观感 |
| showPointLabel | 显示节点名 | toggle | 可直写 |  |  |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| roam | 可漫游（缩放平移） | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapPointName`、`chartMapPointLng`、`chartMapPointLat`、`chartMapLinkFrom`、`chartMapLinkTo`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","mapName":"china","linesData":[{"coords":[[116.46,39.92],[121.48,31.22]]},{"coords":[[116.46,39.92],[104.06,30.67]]},{"coords":[[121.48,31.22],[113.23,23.16]]}],"pointsData":[{"name":"北京","value":[116.46,39.92]},{"name":"上海","value":[121.48,31.22]},{"name":"成都","value":[104.06,30.67]},{"name":"广州","value":[113.23,23.16]}],"effectShow":true,"showPointLabel":true,"showTooltip":true,"showAnimation":true,"titlePosition":"top-center"}
```

#### 涟漪散点图 `echart-effectscatter`

- **分类**：图表组件
- **说明**：ECharts 涟漪散点图，突出关键数据点
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| effectScatterData | 散点数据 | category-values | 写前读实例 |  |  |
| seriesName | 系列名 | text | 可直写 |  | 图例与提示框里显示的点集名称 |
| symbolSize | 点大小 | number | 可直写 |  |  |
| symbolType | 点形状 | select | 可直写 |  |  |
| itemColor | 点颜色 | color | 可直写 |  |  |
| showEffect | 涟漪效果 | toggle | 可直写 |  |  |
| rippleBrushType | 涟漪类型 | select | 可直写 |  |  |
| rippleScale | 涟漪放大倍数 | number | 可直写 |  |  |
| ripplePeriod | 涟漪周期(秒) | number | 可直写 |  |  |
| showLabel | 显示点标签 | toggle | 可直写 |  | 默认显示；关掉后该图不再画这些数据文字 |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelContent | 标签内容 | select | 可直写 |  | 这一项决定每个标签上打的是哪个数（列表第一项就是只开开关时的画面） |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| showXAxis | 显示 X 轴 | toggle | 可直写 |  |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| xAxisMin | X 轴最小值 | number | 可直写 |  | 留空 = 按数据自动定范围 |
| xAxisMax | X 轴最大值 | number | 可直写 |  |  |
| xAxisLabelColor | X 轴标签颜色 | color | 可直写 |  |  |
| axisLabelRotate | X 轴标签旋转 | number | 可直写 |  | 类目太长时转 30°~45° 避免叠字 |
| showYAxis | 显示 Y 轴 | toggle | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| yAxisMin | Y 轴最小值 | number | 可直写 |  | 留空 = 按数据自动定范围 |
| yAxisMax | Y 轴最大值 | number | 可直写 |  |  |
| yAxisLabelColor | Y 轴标签颜色 | color | 可直写 |  |  |
| showSplitLine | 显示分隔线（网格） | toggle | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`effectScatterData`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showTooltip":true,"showAnimation":true,"titlePosition":"top-center","categories":[10,30,50,70],"values":[20,40,60,30],"symbolSize":15,"showEffect":true,"rippleBrushType":"stroke","showXAxis":true,"showYAxis":true,"showSplitLine":true,"showLabel":true}
```

#### 象形柱图 `echart-pictorialbar`

- **分类**：图表组件
- **说明**：ECharts 象形柱图，使用图形符号填充柱体
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| chartApiMapper | 接口数据映射 | chart-api-mapper | 勿凭空构造 |  | 把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改 |
| pictorialData | 图表数据 | category-values | 写前读实例 |  |  |
| seriesName | 系列名 | text | 可直写 |  | 图例与提示框里显示的柱体系列名称 |
| max | 满值（量程顶） | number | 可直写 |  |  |
| symbol | 图形 | select | 可直写 |  |  |
| symbolRepeat | 重复填充 | toggle | 可直写 |  |  |
| symbolSizeW | 图形宽度 | number | 可直写 |  | 留空 = 沿用历史「图形尺寸」或默认 12 |
| symbolSizeH | 图形高度 | number | 可直写 |  | 留空 = 沿用历史「图形尺寸」或默认 6 |
| symbolMargin | 图形间隙 | number | 可直写 |  |  |
| symbolClip | 按值裁切图形 | toggle | 可直写 |  |  |
| showBackground | 显示底槽背景条 | toggle | 可直写 |  |  |
| barBgColor | 底槽颜色 | color | 可直写 |  |  |
| barColor | 柱体颜色 | color | 可直写 |  |  |
| showLabel | 显示数值标签 | toggle | 可直写 |  |  |
| labelPosition | 标签位置 | select | 可直写 |  |  |
| labelColor | 标签颜色 | color | 可直写 |  |  |
| labelFontSize | 标签字号 | number | 可直写 |  |  |
| showXAxis | 显示 X 轴（类目轴） | toggle | 可直写 |  |  |
| xAxisName | X 轴名称 | text | 可直写 |  |  |
| axisLabelRotate | 类目标签旋转 | number | 可直写 |  | 类目太长时转 30°~45° 避免叠字 |
| catLabelColor | 类目轴标签颜色 | color | 可直写 |  |  |
| showYAxis | 显示 Y 轴（数值轴） | toggle | 可直写 |  |  |
| yAxisName | Y 轴名称 | text | 可直写 |  |  |
| yAxisMin | 数值轴最小值 | number | 可直写 |  | 留空 = 按数据自动定范围 |
| yAxisMax | 数值轴最大值 | number | 可直写 |  |  |
| showSplitLine | 显示分隔线（数值轴网格） | toggle | 可直写 |  |  |
| valueLabelColor | 数值轴标签颜色 | color | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |
| option | 自定义配置 | json | 写前读实例 |  |  |


> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：`chartMapShape`、`chartMapCategories`、`chartMapValues`、`chartMapSeriesName`

> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：`pictorialData`

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showTooltip":true,"showAnimation":true,"titlePosition":"top-center","categories":["A","B","C","D","E"],"values":[60,80,45,90,70],"seriesName":"数据","max":100,"symbol":"rect","symbolRepeat":true,"symbolSize":[12,6],"symbolSizeW":12,"symbolSizeH":6,"symbolMargin":2,"showBackground":true,"symbolClip":true,"showLabel":true,"labelPosition":"top","showXAxis":true,"showYAxis":true,"showSplitLine":true}
```

#### 自定义图表 `echart-custom`

- **分类**：图表组件
- **说明**：ECharts 自定义系列，完全自定义 renderItem 渲染逻辑
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/connectable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| option | ECharts配置 | json | 写前读实例 |  |  |
| title | 标题 | text | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titlePosition | 标题位置 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| showLegend | 显示图例 | toggle | 可直写 |  |  |
| legendPosition | 图例位置 | select | 可直写 |  |  |
| legendColor | 图例颜色 | color | 可直写 |  |  |
| legendFontSize | 图例字号 | number | 可直写 |  |  |
| showTooltip | 显示提示框 | toggle | 可直写 |  |  |
| tooltipTrigger | 触发方式 | select | 可直写 |  |  |
| showDataZoom | 数据缩放 | toggle | 可直写 |  |  |
| dataZoomType | 缩放方式 | select | 可直写 |  |  |
| theme | 主题 | select | 可直写 |  |  |
| backgroundColor | 背景色 | color | 可直写 |  |  |
| showAnimation | 开启动画 | toggle | 可直写 |  |  |
| animationDuration | 动画时长(ms) | number | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"theme":"dark","showTooltip":true,"showAnimation":true,"titlePosition":"top-center","option":{"xAxis":{"type":"category","data":["A","B","C","D"]},"yAxis":{"type":"value"},"series":[{"type":"custom","data":[120,200,150,80]}]}}
```

### 分类：ccat_table（3）

#### 表格 `table`

- **分类**：表格组件
- **说明**：结构化数据表格：列定义模型（字段/类型/宽度/对齐）、对象数组数据、斑马纹/边框/密度/悬浮高亮/固定表头/空态，支持静态或接口动态数据；兼容旧版逗号分隔表头
- **默认尺寸**：500 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| showHeader | 显示表头 | toggle | 可直写 |  |  |
| tableData | 表格数据 | table-editor | 写前读实例 |  | 列定义与数据行统一管理：添加列自动同步到所有行，添加行自动按列定义填充空单元格 |
| columnDefs | 列定义（旧版兼容） | list-editor | 写前读实例 |  | 新版请用「表格数据」替代 |
| ↳ field | 字段名 | text | 可直写 |  |  |
| ↳ header | 列标题 | text | 可直写 |  |  |
| ↳ type | 数据类型 | select | 可直写 | "text" |  |
| ↳ options | 选项（逗号分隔） | text | 可直写 |  | 仅下拉（select）类型生效 |
| ↳ width | 列宽 | text | 可直写 |  |  |
| ↳ align | 对齐 | select | 可直写 | "left" |  |
| ↳ sortable | 允许排序 | toggle | 可直写 | true |  |
| ↳ visible | 显示 | toggle | 可直写 | true |  |
| ↳ editable | 可编辑 | toggle | 可直写 | true | 仅编辑型类型（文本/数字/日期/布尔/下拉）生效 |
| data | 数据（旧版兼容） | json-data | 写前读实例 |  | 新版请用「表格数据」替代 |
| columnStyles | 列样式覆盖（旧版兼容） | json-data | 写前读实例 |  | 新版请用「表格数据」替代 |
| headers | 表头（旧版兼容） | text | 可直写 |  | 逗号分隔。推荐用「表格数据」替代 |
| rows | 行数据（旧版兼容） | textarea | 可直写 |  | 每行一个记录，列之间用英文逗号分隔。推荐用「表格数据」替代 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiColumns | API 列识别 | api-columns-picker | 勿凭空构造 |  | 获取接口返回数据自动识别字段：勾选 = 显示该列；下拉 = 单元格渲染形态。结果写入「表格数据」的列定义（可在其中继续微调列标题/宽度/对齐） |
| headerBgColor | 表头背景色 | color | 可直写 |  |  |
| headerColor | 表头文字颜色 | color | 可直写 |  |  |
| headerFontSize | 表头字号 | number | 可直写 |  |  |
| headerFontWeight | 表头字重 | select | 可直写 |  |  |
| headerHeight | 表头高度 | number | 可直写 |  | 0 = 随内容自适应 |
| rowColor | 行文字颜色 | color | 可直写 |  |  |
| rowFontSize | 行字号 | number | 可直写 |  |  |
| rowHeight | 行高 | number | 可直写 |  |  |
| density | 密度 | select | 可直写 |  | 影响单元格默认内边距；显式配置「单元格内边距」时以其为准 |
| cellPadY | 单元格纵向内边距 | number | 可直写 |  |  |
| cellPadX | 单元格横向内边距 | number | 可直写 |  |  |
| stripeEnabled | 斑马纹 | toggle | 可直写 |  |  |
| stripeColor | 斑马纹颜色 | color | 可直写 |  |  |
| borderEnabled | 显示边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框线型 | select | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| rowFilters | 行过滤规则 | row-filters | 写前读实例 |  | 按字段值筛选行，多条规则需同时满足。字段下拉来自列定义（接口模式先用「API 列识别」获取字段）；规则在编辑区与发布端行为一致 |
| showSearch | 显示搜索框 | toggle | 可直写 |  | 在表格顶部显示实时搜索输入框，按任意列内容过滤 |
| searchPlaceholder | 搜索占位文字 | text | 可直写 |  |  |
| rowHoverEnabled | 行悬浮高亮 | toggle | 可直写 |  |  |
| rowHoverBg | 悬浮背景色 | color | 可直写 |  |  |
| stickyHeader | 固定表头 | toggle | 可直写 |  | 纵向滚动时表头保持在顶部 |
| showPagination | 显示分页 | toggle | 可直写 |  | 在表格底部显示分页控件（页码导航、每页条数、快速跳转） |
| pageSize | 每页条数 | number | 可直写 |  |  |
| showPageSizeOptions | 显示每页条数选择 | toggle | 可直写 |  |  |
| showQuickJumper | 快速跳转 | toggle | 可直写 |  | 分页栏显示「跳至 [页码] 页」；输入后回车或点到别处即跳转，超出范围的页码自动夹到有效范围 |
| pagerGoButton | 跳转按钮 | toggle | 可直写 |  | 快速跳转输入框旁显示「跳」按钮；不开也能回车或失焦跳转 |
| paginationMode | 分页来源 | select | 可直写 |  | 分页是表格的启动项（表格底部那条分页栏），不分页时整条隐藏 |
| pagingFetch | 翻页取数 | select | 可直写 |  | 选「接口分页」：翻页时把分页参数拼进请求重新取数（参数名可在下面两栏改，总数从响应里的 total/totalCount 等字段取） |
| pagerPageParam | 页码参数名 | text | 可直写 |  | 翻页时拼进请求的页码参数名，如 pageNum / current；留空用 page |
| pagerPageSizeParam | 条数参数名 | text | 可直写 |  | 翻页时拼进请求的每页条数参数名，如 size / pageSize；留空用 pageSize |
| pagerTotalField | 总条数取值路径 | text | 可直写 |  | 响应里总条数的取值路径（支持点路径，如 result.total）；留空按顶层 total/totalCount/totalElements/count 兜底。取不到时表格只能翻一页 —— 接口分页翻不动多半是这里 |
| pagerSize | 按钮尺寸 | select | 可直写 |  | 分页栏按钮边长与字号；默认档 26px/12px，与本次改造前观感一致 |
| pagerShape | 按钮形状 | select | 可直写 |  |  |
| pagerBorderRadius | 按钮圆角 | number | 可直写 |  | 按钮圆角（px）；形状选「圆形」时强制为边长的一半，此项自动隐藏 |
| pagerGap | 按钮间距 | number | 可直写 |  |  |
| pagerAlign | 分页栏对齐 | select | 可直写 |  |  |
| pagerMaxButtons | 最多页码数 | number | 可直写 |  | 页码区最多显示几项（含首尾页与省略号）；默认 5 |
| pagerColor | 主色（选中页底色） | color | 可直写 |  |  |
| pagerActiveTextColor | 选中页文字色 | color | 可直写 |  |  |
| pagerTextColor | 按钮文字色 | color | 可直写 |  |  |
| pagerTotalColor | 「共 N 条」与省略号色 | color | 可直写 |  |  |
| pagerTotalText | 总条数文案 | text | 可直写 |  | {n} 会替换成实际条数，如「共 {n} 条」「第 {n} 条数据」 |
| pagerBgColor | 分页栏背景色 | color | 可直写 |  |  |
| pagerBorderColor | 边框色 | color | 可直写 |  |  |
| pagerBorderEnabled | 显示按钮边框 | toggle | 可直写 |  |  |
| pagerHoverBg | 悬浮底色 | color | 可直写 |  |  |
| showRowSelection | 行选择（复选框） | toggle | 可直写 |  | 首列显示复选框，支持全选/单选/反选，选中变化时通过 row-selection-change 事件暴露选中行数据 |
| showRowExpand | 行展开详情 | toggle | 可直写 |  | 行首显示展开箭头，展开后显示详情行；与虚拟滚动互斥（开启虚拟滚动时忽略） |
| detailField | 详情字段名 | text | 可直写 |  | 行对象中承载详情的字段：对象→键值对列表，字符串→文本；该字段为空的行不显示箭头，如 [{"name":"苹果","detail":{"产地":"山东"}}] |
| editEnabled | 单元格编辑 | toggle | 可直写 |  | 开启后双击可编辑类型（文本/数字/日期/布尔/下拉）的单元格进入编辑态；编辑区仅本地预览，发布端按下方配置写回 |
| editApiUrl | 写回接口地址 | text | 可直写 |  | 留空 = 仅本地修改不写回服务器；请求体为 { 行主键: 值, 字段: 新值 }，认证注入与数据接口同口径 |
| editApiMethod | 写回方法 | select | 可直写 |  |  |
| editIdField | 行主键字段 | text | 可直写 |  | 写回请求体中标识行的字段名（行数据里应存在该字段），如 id |
| resizableColumns | 列宽拖拽 | toggle | 可直写 |  | 表头右侧出现拖拽手柄，拖动调整列宽（运行时交互，不写入列定义） |
| frozenColumns | 冻结列数 | number | 可直写 |  | 冻结前 N 列：横向滚动时这些列常驻左侧。被冻结列建议设置显式宽度以保证对齐 |
| virtualScroll | 虚拟滚动 | toggle | 可直写 |  | 大数据量（万行级）下仅渲染可视区行，大幅降低 DOM 与重绘成本；开启后忽略分页 |
| virtualScrollHeight | 滚动区高度 | number | 可直写 |  | 虚拟滚动模式下表格滚动区的高度（px），行超出时出现纵向滚动条 |
| exportCsv | 允许导出 CSV | toggle | 可直写 |  | 在表格顶部显示「导出 CSV」按钮，访客可将当前加载的数据下载为 CSV（带 BOM，Excel 中文不乱码） |
| emptyText | 空数据提示 | text | 可直写 |  |  |
| emptyColor | 空态文字颜色 | color | 可直写 |  |  |
| emptyBg | 空态背景色 | color | 可直写 |  |  |
| align | 文字对齐 | select | 可直写 |  |  |
| overflow | 内容溢出 | select | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置**：较长（1427 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 日历 `calendar`

- **分类**：表格组件
- **说明**：月视图日历：日期选择、今日高亮、周末区分、接口驱动的日期标记，单元格自适应填满
- **默认尺寸**：280 × 260
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| calendarBasic | 外观预设 / 日历外观 / 顶部 | calendar-basic-editor | 写前读实例 |  | 先选一套预设，再按需单独微调每一项 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| focusedDay | 单日设置 | calendar-day-editor | 写前读实例 |  | 在画布上点日历里的任意一天，这里就会只显示那天的设置 |
| marks | 日期标记 | list-editor | 写前读实例 |  | 逐条添加：选日期 → 填文字 → 选颜色。同一天可以加多条（每格最多显示 3 条） |
| ↳ date | 日期（点画布上那一天更快） | date | 可直写 | "" |  |
| ↳ label | 标记文字 | text | 可直写 |  |  |
| ↳ color | 标记颜色 | color | 可直写 | "" |  |
| markLabelMode | 标记样式 | select | 可直写 |  | 文字档显示每天第一个标记的 label；无 label 的标记仍画圆点 |
| markColor | 标记颜色 | color | 可直写 |  | 没配色的标记用这个颜色；单条标记自己配了颜色则以它为准 |
| cellOverrides | 每格自定义 | list-editor | 写前读实例 |  | 按日期单独设定某一格：提示文字、副提示、图标、背景、文字色、边框、字号。图标走选择器（只列发布端真收录的：celebration / cake / star / favorite / flag / event / today / flight…） |
| ↳ date | 日期（点画布上那一天更快） | date | 可直写 | "" |  |
| ↳ label | 提示文字 | text | 可直写 |  |  |
| ↳ subLabel | 副提示（可空） | text | 可直写 |  |  |
| ↳ icon | 图标 | icon-picker | 照抄实例 | "" | 留空 = 不显示图标；只列发布端真收录的图标 |
| ↳ bgColor | 格子背景 | color | 可直写 | "" |  |
| ↳ textColor | 文字颜色 | color | 可直写 | "" |  |
| ↳ borderColor | 边框颜色 | color | 可直写 | "" | 留空 = 不画边框 |
| ↳ fontSize | 日号字号 | number | 可直写 |  |  |
| ↳ labelFontSize | 提示文字字号 | number | 可直写 |  |  |
| ↳ iconSize | 图标尺寸 | number | 可直写 |  |  |
| showWeekNumber | 显示 ISO 周数 | toggle | 可直写 |  | 左侧加一列周数（1~53）。周一为一周之首，含 1 月 4 日的那周是第 1 周，所以有些年份有 53 周 |
| showAdjacentDays | 首尾补相邻月日期（无空白格） | toggle | 可直写 |  | 开: 首尾格显示上/下月日期（淡化显示），网格永远不留空白格; 关: 回到空白补齐的老行为 |
| adjacentOpacity | 相邻月日期淡化 | number | 可直写 |  | 上下月补位格的数字透明度（0.1~1，默认 0.45；=1 则和不补位的格子一样清楚） |
| showIntlDays | 标注国际重点日 | toggle | 可直写 |  | 元旦/情人节/愚人节/劳动节/母亲节/父亲节/万圣夜/平安夜/圣诞节/感恩节/复活节等国际通行节日；同一格出现自定义文字或标记文字时以它们优先。地区性节日不在这张表里（需要请走上面的每格自定义） |
| intlDayColor | 重点日提示文字色 | color | 可直写 |  | 国际重点日那行小字的颜色 |
| calendarGrid | 行高 / 线条 / 文字 | calendar-grid-editor | 写前读实例 |  | 每行高度、边框与网格线、日期与星期字号、星期栏配色 |
| dayColor | 日期颜色 | color | 可直写 |  |  |
| calendarColors | 周末 / 今天 / 选中 | calendar-color-editor | 写前读实例 |  | 按「组」配色：关掉某组开关，该组的效果就不画了 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"value":"","weekStartsOn":1,"locale":"zh","disabled":false,"showNav":true,"showTodayHighlight":true,"showWeekend":true,"showGridLines":true,"marks":"","markLabelMode":"dot","markColor":"#FF9800","showAdjacentDays":true,"showIntlDays":true,"intlDayColor":"rgba(255,255,255,0.62)","cellOverrides":"","showTodayButton":true,"headerColor":"#ffffff","headerBgColor":"rgba(255,255,255,0.08)","weekdayColor":"","dayColor":"rgba(255,255,255,0.75)","weekendColor":"rgba(255,255,255,0.45)","selectedBgColor":"#2196F3","selectedTextColor":"#ffffff","todayBorderColor":"#FF9800","todayBgColor":"transparent","gridLineColor":"rgba(255,255,255,0.08)","borderWidth":1,"borderColor":"rgba(255,255,255,0.15)","cellSize":"fill","fontSize":13,"headerFontSize":14,"weekdayFontSize":12,"borderRadius":6}
```

#### 描述列表 `descriptions`

- **分类**：表格组件
- **说明**：键值对详情展示：多列布局、水平/垂直排列、标签宽度与对齐、斑马纹、边框、接口动态数据
- **默认尺寸**：400 × 200
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| title | 标题 | text | 可直写 |  |  |
| items | 数据项 | list-editor | 写前读实例 |  | 逐条添加「标签 + 值」 |
| ↳ label | 标签 | text | 可直写 |  |  |
| ↳ value | 值 | text | 可直写 |  |  |
| ↳ color | 这条值的文字色 | color | 可直写 |  | 留空 = 跟随上方「值文字颜色」 |
| ↳ labelColor | 这条标签的文字色 | color | 可直写 |  | 留空 = 跟随上方「标签文字颜色」 |
| ↳ bg | 这条的背景色 | color | 可直写 |  | 留空 = 跟随全局（标签底色 / 斑马纹） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| layout | 排列方向 | select | 可直写 |  |  |
| columns | 列数 | number | 可直写 |  |  |
| gap | 间距 | number | 可直写 |  |  |
| border | 显示边框 | toggle | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| labelWidth | 标签列宽度 | number | 可直写 |  | 0 = 自适应；仅水平布局生效 |
| labelAlign | 标签对齐 | select | 可直写 |  |  |
| valueAlign | 值对齐 | select | 可直写 |  |  |
| vAlign | 垂直对齐 | select | 可直写 |  | 内容块在组件框内的上下分布：顶（默认，贴顶，修 #32 拉伸副作用）/ 居中 / 底 |
| fontSize | 字号 | number | 可直写 |  |  |
| labelBgColor | 标签背景色 | color | 可直写 |  |  |
| labelColor | 标签文字颜色 | color | 可直写 |  |  |
| labelFontWeight | 标签字重 | number | 可直写 |  |  |
| valueColor | 值文字颜色 | color | 可直写 |  |  |
| striped | 隔行变色 | toggle | 可直写 |  |  |
| valueWrap | 值允许换行 | toggle | 可直写 |  | 关 = 过长时省略号截断（一行）；开 = 自动换行，行高变高 |
| labelSuffix | 标签后缀 | text | 可直写 |  | 每个标签后面追加的固定字符，如冒号 |
| show | 显示内容 | select | 可直写 |  |  |
| titleColor | 标题颜色 | color | 可直写 |  |  |
| titleFontSize | 标题字号 | number | 可直写 |  |  |
| titleGap | 标题与内容间距 | number | 可直写 |  |  |
| padX | 单元格左右内边距 | number | 可直写 |  |  |
| padY | 单元格上下内边距 | number | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  | 没有任何数据项时显示的提示文案（留空则保持空白） |
| emptyColor | 空态文字颜色 | color | 可直写 |  |  |
| emptyBg | 空态背景色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"items":"","title":"","columns":2,"layout":"horizontal","border":true,"striped":false,"labelWidth":0,"labelAlign":"left","valueAlign":"left","vAlign":"center","labelBgColor":"rgba(255,255,255,0.06)","labelColor":"rgba(255,255,255,0.5)","labelFontWeight":500,"valueColor":"rgba(255,255,255,0.85)","borderColor":"rgba(255,255,255,0.1)","fontSize":13,"titleColor":"rgba(255,255,255,0.9)","titleFontSize":15,"borderRadius":4,"gap":0,"emptyText":"","padX":10,"padY":6,"titleGap":8,"valueWrap":false,"labelSuffix":"","show":"both"}
```

### 分类：ccat_tree（14）

#### 树形控件 `tree`

- **分类**：树形组件
- **说明**：树形数据展示：展开/折叠、默认展开层级、选中高亮、连线与缩进、接口动态数据、空态
- **默认尺寸**：260 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  | 0 = 全部折叠；99 = 全部展开 |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| lineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px） |
| gap | 节点间距 | number | 可直写 |  |  |
| rowHeight | 行高 | number | 可直写 |  | 0 = 随内容自适应 |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 展开箭头颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1368 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 复选框树 `tree-checkbox`

- **分类**：树形组件
- **说明**：树形多选：复选框勾选、父子级联、半选态、默认勾选、展开层级、接口动态数据
- **默认尺寸**：260 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  | 0 = 全部折叠；99 = 全部展开 |
| defaultCheckedKeys | 默认勾选（键路径） | text | 可直写 |  |  |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| lineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px） |
| gap | 节点间距 | number | 可直写 |  |  |
| rowHeight | 行高 | number | 可直写 |  | 0 = 随内容自适应 |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中/勾选色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 展开箭头颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| checkSize | 复选框尺寸 | number | 可直写 |  |  |
| checkBorder | 复选框边框色 | color | 可直写 |  |  |
| checkIndeterminate | 半选对勾色 | color | 可直写 | "#2196F3" |  |
| halfBg | 半选行底色 | color | 可直写 | "rgba(33,150,243,0.09)" |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1491 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 多选树 `tree-multiple`

- **分类**：树形组件
- **说明**：树形多选：点选切换、可同时选中多个节点、已选计数、默认选中、展开层级、接口动态数据；可选开启虚拟滚动（万级节点不卡）
- **默认尺寸**：260 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  | 0 = 全部折叠；99 = 全部展开 |
| defaultSelectedKeys | 默认选中（键路径） | text | 可直写 |  | 逗号分隔的节点键路径；留空 = 不预选 |
| showSelectedCount | 显示已选计数 | toggle | 可直写 |  | 底部显示「已选 N 项」，随点选实时更新 |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| lineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| gap | 节点间距 | number | 可直写 |  |  |
| rowHeight | 行高 | number | 可直写 |  | 0 = 随内容自适应 |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 展开箭头颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1399 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 搜索树 `tree-search`

- **分类**：树形组件
- **说明**：可搜索的树：内置搜索框、实时过滤、命中高亮、自动展开到命中、无匹配提示
- **默认尺寸**：260 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  | 0 = 全部折叠；99 = 全部展开；搜索时自动展开到命中项 |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| searchPlaceholder | 搜索框占位文案 | text | 可直写 |  |  |
| noMatchText | 无匹配提示 | text | 可直写 |  | 搜索无结果时显示的文案 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| lineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| gap | 节点间距 | number | 可直写 |  |  |
| rowHeight | 行高 | number | 可直写 |  | 0 = 随内容自适应 |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 展开箭头颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| hitColor | 命中高亮色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1368 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 可编辑树 `tree-editable`

- **分类**：树形组件
- **说明**：可编辑的树：双击改名、行尾加/删节点、增删开关、编辑框样式、接口动态数据
- **默认尺寸**：260 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  | 0 = 全部折叠；99 = 全部展开 |
| disabled | 只读 | toggle | 可直写 |  |  |
| newNodeLabel | 新增节点默认名 | text | 可直写 |  |  |
| editable | 启用编辑 | toggle | 可直写 |  | 关 = 退化为只读展示树 |
| allowRename | 允许改名 | toggle | 可直写 |  | 双击节点进入编辑 |
| allowAdd | 允许新增 | toggle | 可直写 |  | 行尾「+」加子节点，底部可加顶层节点 |
| allowDelete | 允许删除 | toggle | 可直写 |  | 行尾「−」删除该节点及其子树 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| lineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| gap | 节点间距 | number | 可直写 |  |  |
| rowHeight | 行高 | number | 可直写 |  | 0 = 随内容自适应 |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 展开箭头颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| editBg | 编辑框背景色 | color | 可直写 |  |  |
| dangerColor | 删除危险色 | color | 可直写 |  |  |
| actionGap | 操作按钮间距 | number | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1436 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 异步懒加载树 `tree-async`

- **分类**：树形组件
- **说明**：按需加载的树：展开时才请求子节点、加载中/失败重试、默认选中、键盘导航、节点跳转链接
- **默认尺寸**：260 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 根层数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  | 懒加载树建议保持 0（全折叠），避免展开时批量触发请求 |
| defaultSelectedKeys | 默认选中（键路径） | text | 可直写 |  | 逗号分隔的节点键路径；留空 = 不预选 |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 展开节点时才按此地址拉它的子层；支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码。留空时：配了根层接口则自动复用同一地址拉子层；纯静态数据则展开为空 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| lineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| gap | 节点间距 | number | 可直写 |  |  |
| rowHeight | 行高 | number | 可直写 |  | 0 = 随内容自适应 |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 展开箭头颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| loadingColor | 加载中文字色 | color | 可直写 |  |  |
| errorColor | 加载失败文字色 | color | 可直写 |  |  |
| loadingText | 加载中文案 | text | 可直写 | "加载中…" | 懒加载子节点请求期间的行内提示 |
| errorText | 加载失败文案 | text | 可直写 | "加载失败，点击重试" | 请求失败时的行内提示（点击该行可重试） |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（2737 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 拖拽树 `tree-draggable`

- **分类**：树形组件
- **说明**：可拖拽调整结构的树：拖到节点上成为子节点、拖到间隙同层重排、防环、放置指示线
- **默认尺寸**：260 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  | 0 = 全部折叠；99 = 全部展开 |
| disabled | 只读 | toggle | 可直写 |  | 只读 = 不可拖拽 |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| apiSaveUrl | 拖拽写回接口 | text | 可直写 |  | 接口模式下拖拽节点后，把移动增量同步到此接口（{action:"move", nodeId, parentId, index}，节点用业务主键）；留空 = 只改前端显示，不回写服务器 |
| apiSaveMethod | 请求方法 | select | 可直写 |  | 默认 POST |
| apiSaveBody | 请求体模板 | textarea | 可直写 |  | 留空 = 用默认增量体（开箱即用）。自定义模板支持占位符 {nodeId}/{parentId}/{index}（新位置）；解析失败自动回落默认体 |
| apiSaveAuth | 写回认证 | select | 可直写 | null | 写回请求（拖拽同步服务器）的 Token 注入策略；默认跟随站点全局，与上方「数据源」组的取数认证互不干扰，可单独设为强制注入或不注入 |
| dragOpacity | 拖起时透明度 | slider | 可直写 |  | 拖起节点时的半透明程度（越小越淡） |
| dropBefore | 允许同层重排 | toggle | 可直写 |  | 关 = 只能拖到节点内部（成为子节点），拖到间隙会当作放入 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| lineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| gap | 节点间距 | number | 可直写 |  |  |
| rowHeight | 行高 | number | 可直写 |  | 0 = 随内容自适应 |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 展开箭头颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1334 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 树形表格 `tree-table`

- **分类**：树形组件
- **说明**：树结构 + 多列数据：可展开的树列 + 任意业务字段列（大小/类型/时间等），列宽、对齐、排序可配，可开复选框级联多选；默认开启虚拟滚动，万级节点不卡
- **默认尺寸**：520 × 320
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| firstColumnHeader | 树列标题 | text | 可直写 |  |  |
| showHeader | 显示表头 | toggle | 可直写 |  |  |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  | 0 = 全部折叠；99 = 全部展开 |
| showCheckbox | 显示复选框 | toggle | 可直写 |  | 开启后行首显示复选框：勾父铺满全部后代、取消清空全部后代，部分勾选父节点显示半选 |
| defaultCheckedKeys | 默认勾选（键路径） | text | 可直写 |  |  |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| searchable | 内置搜索 | toggle | 可直写 |  | 开启后表格顶部显示搜索框：输入关键字实时过滤节点，命中项自动展开并高亮 |
| searchPlaceholder | 搜索框占位文案 | text | 可直写 |  |  |
| noMatchText | 无匹配提示 | text | 可直写 |  |  |
| apiColumns | 从接口识别列 | tree-api-columns-picker | 勿凭空构造 |  | 获取接口返回数据自动识别树业务字段列：勾选 = 显示该列；下拉 = 单元格渲染形态（链接/图片/状态）。结果写入下方「数据列」（可在其中继续微调列标题/宽度/对齐） |
| columns | 数据列 | list-editor | 写前读实例 |  | 树列右侧的业务字段列：字段名对应节点数据里的键，列标题可另起名；树结构字段（label/children）不作为数据列 |
| ↳ field | 字段名 | text | 可直写 |  | 对应节点数据里的键名：可手打，也可从下拉选（候选=树数据里的字段；点选自动带出类型） |
| ↳ header | 列标题 | text | 可直写 |  |  |
| ↳ width | 列宽 | text | 可直写 |  |  |
| ↳ type | 数据类型 | select | 可直写 | "text" | 决定排序比较口径与格式化/富渲染方式（链接/图片/状态将于后续版本渲染为链接/缩略图/徽标） |
| ↳ format | 格式化 | text | 可直写 |  | 仅对「数字 / 日期」生效：日期按 YYYY-MM-DD HH:mm:ss 重排；数字填整数 N=保留 N 位小数，percent=乘100加% |
| ↳ align | 对齐 | select | 可直写 | "left" |  |
| ↳ sortable | 可排序 | toggle | 可直写 | true | 开启后点击表头排序：升序 → 降序 → 取消；只重排同级行，不影响展开/选中状态 |
| ↳ visible | 显示 | toggle | 可直写 | true |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| treeLineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| lineColor | 行分隔线颜色 | color | 可直写 |  |  |
| loadingColor | 加载中文字色 | color | 可直写 |  |  |
| errorColor | 加载失败文字色 | color | 可直写 |  |  |
| loadingText | 加载中文案 | text | 可直写 | "加载中…" | 懒加载子节点请求期间的行内提示 |
| errorText | 加载失败文案 | text | 可直写 | "加载失败，点击重试" | 请求失败时的行内提示（点击该行可重试） |
| fontSize | 字号 | number | 可直写 |  |  |
| checkSize | 复选框尺寸 | number | 可直写 |  |  |
| checkBorder | 复选框边框色 | color | 可直写 |  |  |
| checkIndeterminate | 半选对勾色 | color | 可直写 | "#2196F3" |  |
| halfBg | 半选行底色 | color | 可直写 | "rgba(33,150,243,0.09)" |  |
| headerBgColor | 表头背景色 | color | 可直写 |  | 表头常驻顶部，横向滚动时行内容从表头底下过，需不透明底色 |
| headerHeight | 表头高度 | number | 可直写 |  | 0 = 随内容自适应 |
| stripeEnabled | 斑马纹 | toggle | 可直写 |  | 奇数行铺底色，行多时更易逐行读数 |
| stripeColor | 斑马纹颜色 | color | 可直写 |  |  |
| rowHoverEnabled | 行悬浮高亮 | toggle | 可直写 |  |  |
| freezeTreeColumn | 冻结树列 | toggle | 可直写 |  | 横向滚动多列时，第一列（树/层级）固定在左侧不随滚动消失；需配下方底色才能不透明（高亮行自动跟随选中/斑马色） |
| bodyBgColor | 列底色 | color | 可直写 |  | 冻结列的基础底色：不透明时横向滚动的内容不会从树列底下透出，建议与页面背景一致；选中/半选/斑马行自动用各自底色 |
| showToolbar | 展开/折叠工具条 | toggle | 可直写 |  | 开启后表格顶部显示「展开全部 / 折叠全部」两个按钮 |
| wrapBorderEnabled | 显示外框 | toggle | 可直写 |  |  |
| wrapBorderColor | 外框颜色 | color | 可直写 |  |  |
| wrapBorderWidth | 外框宽度 | number | 可直写 |  |  |
| wrapBorderStyle | 外框线型 | select | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 表头/箭头颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（2043 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 树形选择器 `tree-select`

- **分类**：树形组件
- **说明**：树形选择：单选/多选、路径回溯显示层级、内置搜索、可清空、失效键自动过滤
- **默认尺寸**：260 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultValue | 默认选中（键路径） | text | 可直写 |  | 逗号分隔；数据里已不存在的键会自动过滤 |
| placeholder | 占位文案 | text | 可直写 |  |  |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  |  |
| disabled | 只读 | toggle | 可直写 |  |  |
| multiple | 多选 | toggle | 可直写 |  | 开 = 可选多个，浮层底部带「确定（已选 N 项）」 |
| checkboxMode | 复选框选择 | toggle | 可直写 |  | 多选时行首显示复选框：勾父铺满全部后代、取消清空全部后代，父节点部分勾选显示半选；选中值只取叶子节点 |
| showPath | 显示层级路径 | toggle | 可直写 |  | 开 = 触发器显示「根 / 子 / 孙」，便于确认选中的深层节点 |
| searchable | 内置搜索 | toggle | 可直写 |  |  |
| clearable | 可清空 | toggle | 可直写 |  | 有值时显示 ✕ 清空按钮 |
| fieldName | 字段名 | text | 可直写 |  | 提交到表单容器的字段名；留空则回落组件标签或“tree-select” |
| separator | 多选连接符 | text | 可直写 |  | 多个选中值的拼接字符（默认英文逗号），单选取单个值不受影响 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| triggerHeight | 触发器高度 | number | 可直写 |  |  |
| panelBg | 浮层背景色 | color | 可直写 |  |  |
| panelBorder | 浮层边框色 | color | 可直写 |  |  |
| panelMaxH | 浮层最大高度 | number | 可直写 |  |  |
| selectSearchPlaceholder | 搜索框占位 | text | 可直写 |  |  |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| showLine | 显示连接线 | toggle | 可直写 |  |  |
| treeLineColor | 连接线颜色 | color | 可直写 |  |  |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 箭头/图标颜色 | color | 可直写 |  |  |
| leafIconColor | 叶子节点颜色 | color | 可直写 |  |  |
| hitBg | 搜索命中底色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1630 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 导航菜单树 `tree-menu`

- **分类**：树形组件
- **说明**：侧边栏导航菜单：可折叠分组、菜单图标、链接跳转、选中路径高亮、顶级分组样式
- **默认尺寸**：200 × 400
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 菜单数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultSelected | 默认选中（键路径） | text | 可直写 |  | 选中的项及其**全部祖先**都会高亮（侧边栏通行观感） |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  |  |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| showGroups | 顶级项作分组标题 | toggle | 可直写 |  | 开 = 顶级项用分组色+加粗（适合做二级导航的分组标签） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| itemHeight | 菜单项高度 | number | 可直写 |  |  |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 菜单项数据里配了图标时生效（px） |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| groupColor | 分组标题色 | color | 可直写 |  |  |
| iconColor | 图标颜色 | color | 可直写 |  |  |
| badgeBg | 徽标底色 | color | 可直写 |  |  |
| badgeColor | 徽标文字色 | color | 可直写 |  |  |
| badgeMax | 徽标上限 | number | 可直写 |  | 超过则显示 99+ 形式 |
| badgeWarnAt | 告警阈值 | number | 可直写 |  | 徽标数达到该值用告警色；0 = 不分档 |
| badgeWarnColor | 告警色 | color | 可直写 |  |  |
| showLine | 显示连接线 | toggle | 可直写 |  | 显示层级缩进引导线（竖向 + 横向拐角），树形层级一目了然 |
| treeLineColor | 连接线颜色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1407 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 树形穿梭框 `tree-transfer`

- **分类**：树形组件
- **说明**：树形穿梭框：左右两栏分配、复选框勾选、按子树整体搬运、去重、全部移动
- **默认尺寸**：460 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| data | 可选数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点 → 继续往下加 |
| defaultRight | 默认在右栏的键 | text | 可直写 |  | 逗号分隔；这些键（及其子树）初始就在右栏 |
| titleLeft | 左栏标题 | text | 可直写 |  |  |
| titleRight | 右栏标题 | text | 可直写 |  |  |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  |  |
| disabled | 只读 | toggle | 可直写 |  |  |
| showReverse | 显示全部移动按钮 | toggle | 可直写 |  | 显示 »/« 一对按钮：把整栏节点一次性全部搬到另一侧 |
| dedupe | 目标栏同名去重 | toggle | 可直写 |  | 开 = 搬过去的项若目标栏已有同名节点则跳过（防重复） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| indent | 缩进 | number | 可直写 |  | 每一级相对父级的水平缩进（px），可设到 2px 等极紧值 |
| lineColor | 边框/分隔线颜色 | color | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 勾选色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 箭头/边框弱色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（1379 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 图标树 `tree-icon`

- **分类**：树形组件
- **说明**：带图标的树：节点配 icon 字段（内置 Material 图形集），未知图标自动兜底
- **默认尺寸**：240 × 260
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点；图标/徽标在展开后填 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  |  |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| iconShape | 图标芯片形状 | select | 可直写 | "none" | 把节点图标渲染成带底色的「图标芯片」；选「无」回落原来的裸图标（与导航菜单树同观感） |
| iconBgColor | 图标芯片底色 | color | 可直写 |  | 仅当「图标芯片形状」不为「无」时生效 |
| indent | 缩进 | number | 可直写 |  |  |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 箭头/图标颜色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（2677 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 徽标树 `tree-badge`

- **分类**：树形组件
- **说明**：带计数徽标的树：节点配 badge/count，超上限显示 99+，可设告警阈值分档
- **默认尺寸**：240 × 260
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点；图标/徽标在展开后填 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  |  |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| indent | 缩进 | number | 可直写 |  |  |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 箭头/图标颜色 | color | 可直写 |  |  |
| badgeBg | 徽标底色 | color | 可直写 |  |  |
| badgeColor | 徽标文字色 | color | 可直写 |  |  |
| badgeMax | 徽标上限 | number | 可直写 |  | 超过则显示 99+ 形式 |
| badgeWarnAt | 告警阈值 | number | 可直写 |  | 徽标数达到该值用告警色；0 = 不分档 |
| badgeWarnColor | 告警色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（2619 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 富文本树 `tree-rich`

- **分类**：树形组件
- **说明**：节点 + 描述项的树：descs 配标签与值，可横排/竖排，值不出 [object Object]
- **默认尺寸**：260 × 300
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| data | 树数据 | tree-editor | 写前读实例 |  | 逐个添加节点：填名称 → 添加子节点；图标/徽标在展开后填 |
| defaultExpandLevel | 默认展开层级 | number | 可直写 |  |  |
| disabled | 只读 | toggle | 可直写 |  |  |
| openNewTab | 新窗口打开链接 | toggle | 可直写 |  | 节点链接默认的打开方式：开 = 新窗口打开；节点自己声明了打开方式时以节点为准（仅对配了链接的节点生效） |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiLabelField | 标签字段名 | text | 可直写 |  | 接口返回里「节点显示名」的字段名；留空回落默认别名 |
| apiValueField | 值字段名 | text | 可直写 |  | 节点业务主键字段名；留空用 rec.value |
| apiChildrenField | 子节点字段名 | text | 可直写 |  | 子节点数组字段名；留空回落默认别名 |
| apiLeafField | 叶子判定字段名 | text | 可直写 |  | 声明节点是否为叶子的字段名；留空用 rec.isLeaf |
| lazyUrl | 子节点接口地址 | text | 可直写 |  | 开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完 |
| lazyMethod | 请求方法 | select | 可直写 |  |  |
| lazyHeaders | 请求头 | map-editor | 写前读实例 |  | 逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头 |
| virtual | 虚拟滚动 | toggle | 可直写 |  | 开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线） |
| virtualRowHeight | 行高 | number | 可直写 |  | 虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置 |
| overscan | 缓冲行数 | number | 可直写 |  | 视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能 |
| showIcon | 显示展开箭头 | toggle | 可直写 |  |  |
| nodeIconSize | 图标尺寸 | number | 可直写 |  | 节点数据里配了图标时生效（px） |
| indent | 缩进 | number | 可直写 |  |  |
| borderRadius | 节点圆角 | number | 可直写 |  |  |
| fontSize | 字号 | number | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| activeColor | 选中文字色 | color | 可直写 |  |  |
| activeBgColor | 选中背景色 | color | 可直写 |  | 留空则按选中文字色自动生成 |
| hoverBgColor | 悬停背景色 | color | 可直写 |  |  |
| iconColor | 箭头/图标颜色 | color | 可直写 |  |  |
| descColumns | 描述项竖排 | toggle | 可直写 |  | 开 = 标签与值上下排列（窄栏更易读） |
| descGap | 描述项间距 | number | 可直写 |  |  |
| descLabelColor | 描述项标签色 | color | 可直写 |  |  |
| descValueColor | 描述项值色 | color | 可直写 |  |  |
| emptyText | 空数据提示 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`、`node-click`
**动作**：无

**默认配置**：较长（2639 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

### 分类：ccat_icon（3）

#### 图标 `icon`

- **分类**：图标组件
- **说明**：单个图标：六种图标来源、尺寸/配色/底色/圆角/边框/阴影/透明度、旋转翻转与持续旋转、悬浮放大、可挂链接、可绑定接口动态图标
- **默认尺寸**：64 × 64
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| icon | 图标 | icon-picker | 照抄实例 |  | 支持 Material 图标、自定义图标库、图片 URL、Emoji、文字图元 |
| size | 图标尺寸 | number | 可直写 |  | 自然尺寸；开启「随拖动框等比缩放」时会按框大小整体缩放 |
| label | 说明文字 | text | 可直写 |  | 留空则只显示图标 |
| layout | 图标文字排布 | select | 可直写 |  |  |
| gap | 图标与文字间距 | number | 可直写 |  |  |
| labelSize | 文字字号 | number | 可直写 |  |  |
| labelColor | 文字颜色 | color | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| color | 图标颜色 | color | 可直写 |  | 留空跟随文字色（currentColor） |
| bgColor | 背景色 | color | 可直写 |  |  |
| padding | 内边距 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  | 面板值为倍数，实际像素 = 值 × 主题圆角基数（与表单/媒体组件同口径） |
| borderWidth | 边框宽度 | number | 可直写 |  |  |
| borderStyle | 边框线型 | select | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| shadow | 投影 | toggle | 可直写 |  |  |
| opacity | 不透明度 | number | 可直写 |  |  |
| rotate | 旋转角度 | number | 可直写 |  |  |
| flipH | 水平翻转 | toggle | 可直写 |  |  |
| flipV | 垂直翻转 | toggle | 可直写 |  |  |
| spin | 持续旋转 | toggle | 可直写 |  | 常用于加载/刷新类图标 |
| spinDuration | 旋转周期(秒) | number | 可直写 |  |  |
| hoverScale | 悬浮放大倍数 | number | 可直写 |  |  |
| hoverDuration | 过渡时长(秒) | number | 可直写 |  |  |
| href | 跳转链接 | text | 可直写 |  |  |
| linkTarget | 打开方式 | select | 可直写 |  |  |
| linkType | 链接类型 | select | 可直写 |  |  |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| align | 水平对齐 | select | 可直写 |  |  |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  | 开：图标按拖动框尺寸整体等比缩放并居中；关：保持自然尺寸 |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"icon":"material:widgets","size":32,"label":"","href":"","linkTarget":"_blank","color":"","bgColor":"transparent","padding":0,"borderRadius":0,"borderWidth":0,"borderColor":"rgba(255,255,255,0.2)","borderStyle":"solid","shadow":false,"opacity":1,"rotate":0,"flipH":false,"flipV":false,"spin":false,"spinDuration":2,"hoverScale":1,"hoverDuration":0.25,"scaleFit":true,"align":"center","layout":"horizontal","gap":8,"labelSize":13,"labelColor":"rgba(255,255,255,0.85)"}
```

#### 图标列表 `icon-list`

- **分类**：图标组件
- **说明**：图标 + 文字的条目列表：横向/纵向排布、多列、条目底色与悬浮态、图标配色，支持接口动态条目与认证联动
- **默认尺寸**：320 × 80
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| items | 条目 | list-editor | 写前读实例 |  | 逐条添加：选图标 → 填文字 → （可选）填提交值 |
| ↳ icon | 图标 | icon-picker | 照抄实例 | "material:star" |  |
| ↳ label | 文字 | text | 可直写 |  |  |
| ↳ value | 提交值（可空） | text | 可直写 |  |  |
| layout | 排布方向 | select | 可直写 |  |  |
| columns | 列数（仅横向） | number | 可直写 |  | 0 = 自动排列不换行 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| iconSize | 图标尺寸 | number | 可直写 |  |  |
| iconColor | 图标颜色 | color | 可直写 |  | 留空跟随文字色 |
| labelSize | 文字字号 | number | 可直写 |  |  |
| labelColor | 文字颜色 | color | 可直写 |  |  |
| gap | 条目间距 | number | 可直写 |  |  |
| itemPadding | 条目内边距 | number | 可直写 |  |  |
| itemBgColor | 条目背景色 | color | 可直写 |  |  |
| itemRadius | 条目圆角 | number | 可直写 |  |  |
| itemBorderWidth | 条目边框宽度 | number | 可直写 |  |  |
| itemBorderColor | 条目边框颜色 | color | 可直写 |  |  |
| hoverBgColor | 条目悬浮背景色 | color | 可直写 |  |  |
| align | 水平对齐 | select | 可直写 |  |  |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"items":"dashboard|总览\nbar_chart|统计\nsettings|设置","layout":"horizontal","columns":0,"iconSize":20,"iconColor":"","labelSize":13,"labelColor":"rgba(255,255,255,0.85)","gap":16,"itemPadding":6,"itemBgColor":"transparent","itemRadius":0,"itemBorderWidth":0,"itemBorderColor":"rgba(255,255,255,0.12)","hoverBgColor":"rgba(255,255,255,0.08)","align":"left","scaleFit":true}
```

#### 图标按钮 `icon-button`

- **分类**：图标组件
- **说明**：带图标（可含文字）的按钮：实心/描边/文字三种形态、尺寸档位、配色、投影、禁用与链接、接口动态图标
- **默认尺寸**：120 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| icon | 图标 | icon-picker | 照抄实例 |  |  |
| text | 按钮文字 | text | 可直写 |  | 留空则为纯图标按钮 |
| variant | 形态 | select | 可直写 |  |  |
| size | 尺寸 | select | 可直写 |  |  |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| staticData | 静态数据 | json-data | 写前读实例 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| color | 主题色 | color | 可直写 |  |  |
| textColor | 按钮文字色 | color | 可直写 |  | 留空时：实心形态白字、描边/文字形态跟随主题色 |
| iconColor | 图标颜色 | color | 可直写 |  | 留空跟随按钮文字色 |
| hoverBgColor | 悬浮背景色 | color | 可直写 |  | 留空则按形态自动派生 |
| opacity | 不透明度 | number | 可直写 |  |  |
| fontSize | 文字字号 | number | 可直写 |  |  |
| paddingX | 左右内边距 | number | 可直写 |  |  |
| gap | 图标与文字间距 | number | 可直写 |  |  |
| borderRadius | 圆角 | number | 可直写 |  |  |
| borderWidth | 边框宽度 | number | 可直写 |  | 仅「描边」形态生效 |
| shadow | 投影 | toggle | 可直写 |  |  |
| hoverScale | 悬浮放大倍数 | number | 可直写 |  |  |
| hoverDuration | 过渡时长(秒) | number | 可直写 |  |  |
| disabled | 禁用 | toggle | 可直写 |  |  |
| href | 跳转链接 | text | 可直写 |  |  |
| linkTarget | 打开方式 | select | 可直写 |  |  |
| linkType | 链接类型 | select | 可直写 |  |  |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| align | 水平对齐 | select | 可直写 |  |  |
| scaleFit | 随拖动框等比缩放 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"icon":"material:add","text":"新建","variant":"solid","size":"medium","color":"#2196F3","textColor":"","iconColor":"","fontSize":13,"paddingX":16,"gap":6,"borderRadius":4,"borderWidth":1,"shadow":false,"opacity":1,"hoverBgColor":"","hoverScale":1,"hoverDuration":0.25,"disabled":false,"href":"","linkTarget":"_blank","scaleFit":true,"align":"left"}
```

### 分类：ccat_auth（8）

#### 登录表单 `auth-login-form`

- **分类**：认证组件
- **说明**：支持 Session / JWT / Basic Auth 三种模式，每个元素可独立配置样式
- **默认尺寸**：380 × 420
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| authPreset | 认证预设 | select | 可直写 |  | 选择匹配你后端的预设，所有配置自动填充，只需填入 API 地址即可使用。自定义预设可在下方保存 |
| authMode | 认证模式 | select | 可直写 |  | JWT 最通用；OAuth2 用于 accessToken/refreshToken 风格；Session 依赖 Cookie；Basic 适合简单 API |
| apiUrl | 登录 API 地址 | text | 可直写 |  | 登录接口的完整 URL 或相对路径；推荐在「端点配置」里引用接口定义（API Tab 先定义、此处引用，改定义全端点生效） |
| method | 请求方法 | select | 可直写 |  | 绝大多数登录接口用 POST |
| savePresetName | 预设名称 | text | 可直写 |  | 将当前配置保存为自定义预设，下次可直接选择 |
| _savePresetAction | 保存为自定义预设 | action | 非数据 |  | 将当前所有认证配置保存为自定义预设，保存后可在上方下拉中复用 |
| showAdvanced | 展开高级选项 | toggle | 可直写 |  | 自定义预设/手动配置端点/映射/Token 存储等 |
| endpoints | API 端点列表 | list-editor | 写前读实例 |  |  |
| ↳ id | ID | text | 可直写 | "" |  |
| ↳ name | 名称 | text | 可直写 | "" |  |
| ↳ endpointType | 类型 | select | 可直写 | "login" |  |
| ↳ dataSourceId | 接口定义 | select | 可直写 | "" | 引用 API Tab「接口定义」处已定义的接口：路径与方法随定义自动跟随；改定义即全端点生效。不引用则手填下方路径 |
| ↳ path | 路径 | text | 可直写 | "" | 未引用接口定义时手填；完整 URL 或相对路径（相对路径拼全局根地址） |
| ↳ method | 方法 | select | 可直写 | "POST" |  |
| ↳ contentType | 请求体类型 | select | 可直写 | "" | 按端点配置请求体的编码方式。默认 JSON；后端期望表单可直接选“表单”，不必改代码 |
| mappingTemplate | 映射模板 | select | 可直写 |  | 选择匹配后端响应结构的模板，自动生成字段映射。不确定选哪个？登录后系统会自动探测字段名 |
| responseMappings | 字段映射 | list-editor | 写前读实例 |  |  |
| ↳ sourcePath | 响应路径 | text | 可直写 | "" |  |
| ↳ targetKey | 缓存键 | text | 可直写 | "" |  |
| ↳ saveToCache | 存缓存 | toggle | 可直写 | true |  |
| ↳ isExpirationTime | 过期时间 | toggle | 可直写 | false |  |
| tokenField | Token 字段路径 | text | 可直写 |  | 从登录响应中提取 token 的路径。留空时自动探测 |
| refreshTokenField | RefreshToken 字段 | text | 可直写 |  | 留空时自动探测 |
| expiresInField | 过期时间字段 | text | 可直写 |  | 留空时自动探测 |
| userField | User 字段路径 | text | 可直写 |  | 留空时自动探测 |
| codeField | 业务码字段路径 | text | 可直写 |  | 很多后端业务失败也返回 HTTP 200，错误提示放在业务码+信息字段里。填写业务码所在路径后，命中即可判定成败；留空则 HTTP 200 即成功（兼容返回纯数据的后端） |
| successCodes | 成功业务码 | text | 可直写 |  | 逗号分隔的数字，业务码命中即为成功。默认 0,200 |
| msgField | 错误信息字段路径 | text | 可直写 |  | 业务失败时从哪个字段取错误提示 |
| msgFallback | 兜底错误文案 | text | 可直写 |  | 错误信息字段为空时的默认提示 |
| tokenStorage | 存储方式 | select | 可直写 |  |  |
| tokenKey | Token 键名 | text | 可直写 |  | 存储到 localStorage/sessionStorage 的键名，一般不需改 |
| tokenHeader | Header 名称 | text | 可直写 |  | 注入请求头的名称，如 Authorization / X-Auth-Token |
| tokenPrefix | Token 前缀 | text | 可直写 |  | Token 前缀，如 Bearer / Basic / 空 |
| refreshEnabled | 启用自动刷新 | toggle | 可直写 |  | Token 过期前自动刷新，避免用户重新登录 |
| refreshThreshold | 提前刷新秒数 | slider | 可直写 |  | Token 过期前多少秒触发刷新，建议 30-60 秒 |
| refreshEndpointPath | 刷新端点路径 | text | 可直写 |  | 刷新 Token 的 API 路径，选预设后自动填充 |
| refreshEndpointMethod | 刷新请求方法 | select | 可直写 |  | POST 把 refreshToken 放在请求体；GET 放在 URL 参数 |
| headerConfigs | 自定义 Header 列表 | list-editor | 写前读实例 |  |  |
| ↳ headerName | Header 名称 | text | 可直写 | "" |  |
| ↳ valueTemplate | 值模板 | text | 可直写 | "" |  |
| useDynamicParams | 启用动态参数模式 | toggle | 可直写 |  | 启用后从 authParams 列表动态渲染表单输入框，彻底替代硬编码的用户名/密码/租户等字段。每个参数可配置 key/label/位置(body/query/formData)/必填/是否密码 |
| authParams | 认证参数列表 | list-editor | 写前读实例 |  |  |
| ↳ id | ID | text | 可直写 | "" |  |
| ↳ key | 参数名 | text | 可直写 | "" |  |
| ↳ label | 标签 | text | 可直写 | "" |  |
| ↳ location | 位置 | select | 可直写 | "body" |  |
| ↳ required | 必填 | toggle | 可直写 | false |  |
| ↳ isSecret | 密码 | toggle | 可直写 | false |  |
| initiallyHidden | 初始隐藏 | toggle | 可直写 |  | 启用后表单初始不可见，需由 auth-guard 唤起时才显示 |
| containerBgColor | 背景色 | color | 可直写 |  |  |
| containerBorderColor | 边框颜色 | color | 可直写 |  |  |
| containerBorderRadius | 圆角 | slider | 可直写 |  |  |
| containerPadding | 内边距 | slider | 可直写 |  |  |
| fieldGap | 字段间距 | slider | 可直写 |  |  |
| containerShadow | 阴影 | select | 可直写 |  |  |
| showTitle | 显示标题 | toggle | 可直写 |  |  |
| titleText | 标题文字 | text | 可直写 |  |  |
| titleFontSize | 字体大小 | slider | 可直写 |  |  |
| titleColor | 文字颜色 | color | 可直写 |  |  |
| titleFontWeight | 字重 | select | 可直写 |  |  |
| titleAlign | 对齐 | select | 可直写 |  |  |
| titleMarginBottom | 下边距 | slider | 可直写 |  |  |
| showSubtitle | 显示副标题 | toggle | 可直写 |  |  |
| subtitleText | 副标题文字 | text | 可直写 |  |  |
| subtitleFontSize | 字体大小 | slider | 可直写 |  |  |
| subtitleColor | 文字颜色 | color | 可直写 |  |  |
| subtitleAlign | 对齐 | select | 可直写 |  |  |
| usernameLabel | 标签文字 | text | 可直写 |  |  |
| usernamePlaceholder | 占位提示 | text | 可直写 |  |  |
| usernameBgColor | 背景色 | color | 可直写 |  |  |
| usernameTextColor | 文字颜色 | color | 可直写 |  |  |
| usernameBorderColor | 边框颜色 | color | 可直写 |  |  |
| usernameFocusColor | 聚焦边框色 | color | 可直写 |  |  |
| usernameBorderRadius | 圆角 | slider | 可直写 |  |  |
| usernameHeight | 高度 | slider | 可直写 |  |  |
| usernameFontSize | 字体大小 | slider | 可直写 |  |  |
| usernameLabelColor | 标签颜色 | color | 可直写 |  |  |
| passwordLabel | 标签文字 | text | 可直写 |  |  |
| passwordPlaceholder | 占位提示 | text | 可直写 |  |  |
| passwordBgColor | 背景色 | color | 可直写 |  |  |
| passwordTextColor | 文字颜色 | color | 可直写 |  |  |
| passwordBorderColor | 边框颜色 | color | 可直写 |  |  |
| passwordFocusColor | 聚焦边框色 | color | 可直写 |  |  |
| passwordBorderRadius | 圆角 | slider | 可直写 |  |  |
| passwordHeight | 高度 | slider | 可直写 |  |  |
| passwordFontSize | 字体大小 | slider | 可直写 |  |  |
| passwordLabelColor | 标签颜色 | color | 可直写 |  |  |
| passwordShowToggle | 显示/隐藏密码切换 | toggle | 可直写 |  |  |
| buttonText | 按钮文字 | text | 可直写 |  |  |
| buttonBgColor | 背景色 | color | 可直写 |  |  |
| buttonTextColor | 文字颜色 | color | 可直写 |  |  |
| buttonHoverColor | 悬停背景色 | color | 可直写 |  |  |
| buttonFontSize | 字体大小 | slider | 可直写 |  |  |
| buttonBorderRadius | 圆角 | slider | 可直写 |  |  |
| buttonHeight | 高度 | slider | 可直写 |  |  |
| buttonFullWidth | 撑满宽度 | toggle | 可直写 |  |  |
| showRemember | 显示记住我 | toggle | 可直写 |  |  |
| rememberLabel | 标签文字 | text | 可直写 |  |  |
| rememberFontSize | 字体大小 | slider | 可直写 |  |  |
| rememberColor | 文字颜色 | color | 可直写 |  |  |
| rememberAccentColor | 勾选色 | color | 可直写 |  |  |
| showForgot | 显示忘记密码 | toggle | 可直写 |  |  |
| forgotText | 链接文字 | text | 可直写 |  |  |
| forgotUrl | 链接地址 | text | 可直写 |  |  |
| forgotLinkColor | 链接颜色 | color | 可直写 |  |  |
| forgotFontSize | 字体大小 | slider | 可直写 |  |  |
| errorBgColor | 背景色 | color | 可直写 |  |  |
| errorTextColor | 文字颜色 | color | 可直写 |  |  |
| errorBorderRadius | 圆角 | slider | 可直写 |  |  |
| showTenantField | 显示租户输入框 | toggle | 可直写 |  | 多租户系统使用，租户值通过 Header 注入请求 |
| tenantLabel | 标签文字 | text | 可直写 |  |  |
| tenantPlaceholder | 占位提示 | text | 可直写 |  |  |
| tenantRequired | 必填 | toggle | 可直写 |  |  |
| tenantHeaderName | Header 名称 | text | 可直写 |  | 租户值注入的请求头名称 |
| tenantDefaultValue | 默认值 | text | 可直写 |  | 预设的租户ID，用户不填时使用此值 |
| tenantBgColor | 背景色 | color | 可直写 |  |  |
| tenantTextColor | 文字颜色 | color | 可直写 |  |  |
| tenantBorderColor | 边框颜色 | color | 可直写 |  |  |
| tenantFocusColor | 聚焦边框色 | color | 可直写 |  |  |
| tenantBorderRadius | 圆角 | slider | 可直写 |  |  |
| tenantHeight | 高度 | slider | 可直写 |  |  |
| tenantFontSize | 字体大小 | slider | 可直写 |  |  |
| tenantLabelColor | 标签颜色 | color | 可直写 |  |  |
| showCaptcha | 显示验证码 | toggle | 可直写 |  | 图形验证码、滑块验证码或点选验证码 |
| captchaType | 验证码类型 | select | 可直写 |  |  |
| captchaLabel | 标签文字 | text | 可直写 |  |  |
| captchaPlaceholder | 占位提示 | text | 可直写 |  |  |
| captchaEndpoint | 验证码图片 API | text | 可直写 |  | 获取验证码图片的接口地址，返回图片或 base64；建议改用上方「接口定义引用」 |
| captchaDataSourceId | 接口定义引用 | select | 可直写 |  | 引用 API Tab 定义的接口（相对路径进 apiPath、完整 URL 进 apiUrl），选中后地址随定义；不引用则用手填地址 |
| captchaWidth | 图片宽度 | slider | 可直写 |  |  |
| captchaHeight | 图片高度 | slider | 可直写 |  |  |
| captchaBgColor | 输入框背景色 | color | 可直写 |  |  |
| captchaTextColor | 输入框文字色 | color | 可直写 |  |  |
| captchaBorderColor | 输入框边框色 | color | 可直写 |  |  |
| captchaBorderRadius | 圆角 | slider | 可直写 |  |  |
| captchaFontSize | 字体大小 | slider | 可直写 |  |  |
| captchaRefreshColor | 刷新按钮色 | color | 可直写 |  |  |
| loginType | 登录方式 | select | 可直写 |  | 选择「两者都支持」会在表单顶部显示切换 Tab |
| smsLabel | 手机号标签 | text | 可直写 |  |  |
| smsPlaceholder | 手机号占位提示 | text | 可直写 |  |  |
| smsCodeLabel | 验证码标签 | text | 可直写 |  |  |
| smsCodePlaceholder | 验证码占位提示 | text | 可直写 |  |  |
| smsCodeLength | 验证码长度 | slider | 可直写 |  |  |
| smsButtonText | 发送按钮文字 | text | 可直写 |  |  |
| smsEndpoint | 发送验证码 API | text | 可直写 |  | 发送短信验证码的接口地址；建议改用上方「接口定义引用」 |
| smsDataSourceId | 接口定义引用 | select | 可直写 |  | 引用 API Tab 定义的接口，选中后地址随定义；不引用则用手填地址 |
| smsCooldown | 冷却秒数 | slider | 可直写 |  | 发送后倒计时秒数 |
| smsBgColor | 手机号背景色 | color | 可直写 |  |  |
| smsTextColor | 手机号文字色 | color | 可直写 |  |  |
| smsBorderColor | 手机号边框色 | color | 可直写 |  |  |
| smsBorderRadius | 手机号圆角 | slider | 可直写 |  |  |
| smsHeight | 手机号高度 | slider | 可直写 |  |  |
| smsFontSize | 手机号字体 | slider | 可直写 |  |  |
| smsLabelColor | 手机号标签色 | color | 可直写 |  |  |
| smsCodeBgColor | 验证码背景色 | color | 可直写 |  |  |
| smsCodeTextColor | 验证码文字色 | color | 可直写 |  |  |
| smsCodeBorderColor | 验证码边框色 | color | 可直写 |  |  |
| smsCodeBorderRadius | 验证码圆角 | slider | 可直写 |  |  |
| smsCodeHeight | 验证码高度 | slider | 可直写 |  |  |
| smsCodeFontSize | 验证码字体 | slider | 可直写 |  |  |
| smsCodeLabelColor | 验证码标签色 | color | 可直写 |  |  |
| smsButtonBgColor | 发送按钮背景色 | color | 可直写 |  |  |
| smsButtonTextColor | 发送按钮文字色 | color | 可直写 |  |  |
| smsButtonFontSize | 发送按钮字体 | slider | 可直写 |  |  |
| smsButtonBorderRadius | 发送按钮圆角 | slider | 可直写 |  |  |
| smsButtonHoverColor | 发送按钮悬停色 | color | 可直写 |  |  |
| showSocialLogin | 显示社交登录 | toggle | 可直写 |  | 显示第三方登录按钮（微信/GitHub/Google 等） |
| socialLoginTitle | 标题文字 | text | 可直写 |  |  |
| socialLoginTitleColor | 标题颜色 | color | 可直写 |  |  |
| socialLoginTitleFontSize | 标题字体 | slider | 可直写 |  |  |
| socialLoginGap | 按钮间距 | slider | 可直写 |  |  |
| socialLoginBgColor | 按钮背景色 | color | 可直写 |  | 自定义社交按钮的默认背景色（可被单独覆盖） |
| socialLoginBorderRadius | 按钮圆角 | slider | 可直写 |  |  |
| socialLoginSize | 按钮大小 | slider | 可直写 |  |  |
| socialLoginLayout | 布局方式 | select | 可直写 |  |  |
| socialButtons | 社交按钮列表 | list-editor | 写前读实例 |  |  |
| ↳ id | ID | text | 可直写 | "" |  |
| ↳ label | 标签 | text | 可直写 | "" |  |
| ↳ icon | 图标 | select | 可直写 | "github" |  |
| ↳ authUrl | OAuth 地址 | text | 可直写 | "" |  |
| ↳ bgColor | 背景色 | text | 可直写 | "#333333" |  |
| ↳ textColor | 文字色 | text | 可直写 | "#ffffff" |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置**：较长（4698 字符），见 companion JSON 的 `components.<type>.defaultConfig`。

#### 路由守卫 `auth-guard`

- **分类**：认证组件
- **说明**：未登录时显示登录入口，已登录时渲染子内容
- **默认尺寸**：400 × 300
- **能力**：resizable/draggable/embeddable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| fallbackText | 提示文字 | text | 可直写 |  |  |
| showLoginButton | 显示登录按钮 | toggle | 可直写 |  |  |
| fallbackButtonText | 按钮文字 | text | 可直写 |  |  |
| loginRedirectUrl | 登录页地址 | text | 可直写 |  |  |
| onUnauthenticatedAction | 未认证时动作 | select | 可直写 |  | 选择「唤起登录表单」时，未认证会 dispatch CustomEvent 到指定 login-form 组件 |
| loginFormId | 登录表单组件 | select | 可直写 |  | 目标 login-form 的组件 ID（候选 = 页面上的 login-form 组件，面板动态生成），留空则广播事件 |
| autoRedirect | 未认证自动跳转 | toggle | 可直写 |  | 启用后，未认证时自动跳转到指定 URL（覆盖 fallback 显示） |
| autoRedirectUrl | 跳转地址 | text | 可直写 |  |  |
| checkTokenExpiry | 检查 token 过期 | toggle | 可直写 |  | 启用后，JWT 模式下检查 token 过期时间，过期时尝试 refresh |
| syncWithLoginForm | 与登录组件同步配置 | toggle | 可直写 | true | 开启时自动跟随登录表单的 Token 存储方式与键名 |
| tokenKey | Token 键名 | text | 可直写 |  | 必须与登录组件的 Token 键名一致 |
| tokenStorage | 存储方式 | select | 可直写 |  | 内存模式仅限单页应用，多页面站点请用 localStorage/sessionStorage |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| buttonBgColor | 按钮背景色 | color | 可直写 |  |  |
| buttonTextColor | 按钮文字色 | color | 可直写 |  |  |
| borderRadius | 圆角 | slider | 可直写 |  |  |
| fontSize | 字体大小 | slider | 可直写 |  |  |
| hideWhenAuthenticated | 已认证时隐藏守卫 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"fallbackText":"请先登录后查看内容","fallbackButtonText":"去登录","loginRedirectUrl":"/login","showLoginButton":true,"hideWhenAuthenticated":true,"onUnauthenticatedAction":"none","loginFormId":"","autoRedirect":false,"autoRedirectUrl":"/login","checkTokenExpiry":true,"syncWithLoginForm":true,"tokenKey":"auth_token","tokenStorage":"localStorage","bgColor":"#f5f5f5","textColor":"#666666","buttonBgColor":"#1976d2","buttonTextColor":"#ffffff","borderRadius":8,"fontSize":14}
```

#### 用户信息 `auth-user-profile`

- **分类**：认证组件
- **说明**：展示当前登录用户的头像、名称、角色等信息
- **默认尺寸**：220 × 50
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| showAvatar | 显示头像 | toggle | 可直写 |  |  |
| showName | 显示名称 | toggle | 可直写 |  |  |
| showRole | 显示角色 | toggle | 可直写 |  |  |
| showEmail | 显示邮箱 | toggle | 可直写 |  |  |
| layout | 布局方向 | select | 可直写 |  |  |
| nameField | 名称字段 | text | 可直写 |  |  |
| avatarField | 头像字段 | text | 可直写 |  |  |
| roleField | 角色字段 | text | 可直写 |  |  |
| emailField | 邮箱字段 | text | 可直写 |  |  |
| userDisplayConfig | 展示字段映射 | list-editor | 写前读实例 |  | 多条 displayType 为「头像」的配置，仅第一条生效 |
| ↳ cacheKey | 存储键名 | text | 可直写 | "" |  |
| ↳ objectPath | 对象路径 | text | 可直写 | "" |  |
| ↳ displayType | 展示类型 | select | 可直写 | "name" |  |
| ↳ customLabel | 自定义标签 | text | 可直写 | "" |  |
| syncWithLoginForm | 与登录组件同步配置 | toggle | 可直写 | true | 开启时自动跟随登录表单的 Token 存储方式与键名 |
| tokenKey | Token 键名 | text | 可直写 |  | 必须与登录组件的 Token 键名一致，用于读取缓存的用户数据 |
| tokenStorage | 存储方式 | select | 可直写 |  | 内存模式仅限单页应用，多页面站点请用 localStorage/sessionStorage |
| avatarSize | 头像大小 | slider | 可直写 |  |  |
| fontSize | 字体大小 | slider | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| avatarBgColor | 头像底色 | color | 可直写 |  |  |
| placeholderName | 占位名称 | text | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"showAvatar":true,"showName":true,"showRole":false,"showEmail":false,"avatarSize":40,"fontSize":14,"nameField":"name","avatarField":"avatar","roleField":"role","emailField":"email","bgColor":"transparent","textColor":"#333333","avatarBgColor":"#1976d2","layout":"horizontal","placeholderName":"未登录","userDisplayConfig":[],"syncWithLoginForm":true,"tokenKey":"auth_token","tokenStorage":"localStorage"}
```

#### 退出登录 `auth-logout-button`

- **分类**：认证组件
- **说明**：清除认证状态并跳转，可选调用后端 logout API
- **默认尺寸**：120 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| text | 按钮文字 | text | 可直写 |  |  |
| redirectUrl | 跳转地址 | text | 可直写 |  |  |
| variant | 样式 | select | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字色 | color | 可直写 |  |  |
| fontSize | 字体大小 | slider | 可直写 |  |  |
| borderRadius | 圆角 | slider | 可直写 |  |  |
| confirmBeforeLogout | 退出前确认 | toggle | 可直写 |  |  |
| confirmText | 确认提示 | text | 可直写 |  |  |
| callLogoutApi | 调用后端退出 API | toggle | 可直写 |  |  |
| logoutApiUrl | 退出 API 地址 | text | 可直写 |  |  |
| logoutMethod | 退出 API 方法 | select | 可直写 |  |  |
| syncWithLoginForm | 与登录组件同步配置 | toggle | 可直写 | true | 开启时自动跟随登录表单的 Token 存储方式与键名 |
| tokenKey | Token 键名 | text | 可直写 |  | 必须与登录组件的 Token 键名一致，否则退出时无法清除正确的 token |
| tokenStorage | 存储方式 | select | 可直写 |  | 内存模式仅限单页应用，多页面站点请用 localStorage/sessionStorage |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"退出登录","redirectUrl":"/login","variant":"contained","bgColor":"#f44336","textColor":"#ffffff","fontSize":14,"borderRadius":4,"confirmBeforeLogout":false,"confirmText":"确定要退出登录吗？","callLogoutApi":false,"logoutApiUrl":"","logoutMethod":"POST","syncWithLoginForm":true,"tokenKey":"auth_token","tokenStorage":"localStorage"}
```

#### OAuth 登录 `auth-oauth-button`

- **分类**：认证组件
- **说明**：OAuth 2.0 授权码模式登录按钮，支持 PKCE
- **默认尺寸**：200 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| text | 按钮文字 | text | 可直写 |  |  |
| authUrl | 授权 URL | text | 可直写 |  |  |
| clientId | Client ID | text | 可直写 |  |  |
| clientSecret | Client Secret | text | 可直写 |  | PKCE 模式无需填写；标准授权码模式用于后端换 token |
| redirectUri | 回调地址 | text | 可直写 |  |  |
| scope | Scope | text | 可直写 |  |  |
| usePKCE | 启用 PKCE | toggle | 可直写 |  |  |
| tokenEndpoint | Token 端点 | text | 可直写 |  | 用授权码换 access_token 的 API 地址 |
| userInfoEndpoint | 用户信息端点 | text | 可直写 |  | 获取用户信息的 API 地址（可选） |
| tokenField | Token 字段路径 | text | 可直写 |  | token 端点响应中凭证字段的路径，支持点号嵌套，如 data.access_token |
| refreshTokenField | 刷新令牌字段 | text | 可直写 |  | token 端点响应中刷新令牌字段的路径 |
| expiresInField | 过期秒数字段 | text | 可直写 |  | token 端点响应中过期时间（秒）字段的路径 |
| syncWithLoginForm | 与登录组件同步配置 | toggle | 可直写 | true | 开启时自动跟随登录表单的 Token 存储方式与键名 |
| tokenKey | Token 键名 | text | 可直写 |  | 必须与登录组件的 Token 键名一致 |
| tokenStorage | 存储方式 | select | 可直写 |  | 内存模式仅限单页应用，多页面站点请用 localStorage/sessionStorage |
| variant | 样式 | select | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字色 | color | 可直写 |  |  |
| fontSize | 字体大小 | slider | 可直写 |  |  |
| borderRadius | 圆角 | slider | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"使用第三方登录","authUrl":"","clientId":"","clientSecret":"","redirectUri":"","scope":"openid profile email","usePKCE":false,"tokenEndpoint":"","userInfoEndpoint":"","tokenField":"access_token","refreshTokenField":"refresh_token","expiresInField":"expires_in","syncWithLoginForm":true,"tokenKey":"auth_token","tokenStorage":"localStorage","variant":"outlined","bgColor":"#1976d2","textColor":"#ffffff","fontSize":14,"borderRadius":4}
```

#### 注册表单 `auth-register-form`

- **分类**：认证组件
- **说明**：用户自助注册表单，字段完全可配置，注册成功后可自动登录并联动认证体系
- **默认尺寸**：360 × 380
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| apiUrl | API 地址 | text | 可直写 |  |  |
| method | 请求方法 | select | 可直写 |  |  |
| title | 标题 | text | 可直写 |  |  |
| buttonText | 按钮文字 | text | 可直写 |  |  |
| fields | 表单字段 | list-editor | 写前读实例 |  |  |
| ↳ name | 字段名 | text | 可直写 | "" | 提交到 API 的键名 |
| ↳ label | 标签 | text | 可直写 | "" |  |
| ↳ type | 类型 | select | 可直写 | "text" |  |
| ↳ required | 必填 | toggle | 可直写 | false |  |
| ↳ placeholder | 占位提示 | text | 可直写 | "" |  |
| ↳ minLength | 最小长度 | text | 可直写 | "0" | 0 表示不限制 |
| ↳ showToggle | 密码可见切换 | toggle | 可直写 | false | 仅密码类型有效 |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字颜色 | color | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderRadius | 圆角 | slider | 可直写 |  |  |
| fontSize | 字体大小 | slider | 可直写 |  |  |
| successText | 成功提示 | text | 可直写 |  |  |
| redirectUrl | 跳转地址 | text | 可直写 |  |  |
| autoLoginAfterRegister | 注册后自动登录 | toggle | 可直写 |  | 开启后从注册响应提取 token 并写入认证状态 |
| autoLoginMode | 自动登录模式 | select | 可直写 |  | 注册后写入 __webcraft_auth_mode 缓存键，AuthGuard 据此识别认证模式 |
| tokenField | Token 字段名 | text | 可直写 |  |  |
| refreshTokenField | RefreshToken 字段名 | text | 可直写 |  |  |
| expiresInField | ExpiresIn 字段名 | text | 可直写 |  |  |
| userField | User 字段名 | text | 可直写 |  |  |
| syncWithLoginForm | 与登录组件同步配置 | toggle | 可直写 | true | 开启时自动跟随登录表单的 Token 存储方式与键名 |
| tokenKey | Token 存储键名 | text | 可直写 |  | 必须与登录组件的 Token 键名一致 |
| tokenStorage | 存储方式 | select | 可直写 |  | 内存模式仅限单页应用，多页面站点请用 localStorage/sessionStorage |
| buttonBgColor | 按钮背景色 | color | 可直写 |  |  |
| buttonTextColor | 按钮文字色 | color | 可直写 |  |  |
| redirectDelay | 跳转延迟(ms) | slider | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"apiUrl":"","method":"POST","title":"注册","buttonText":"注册","bgColor":"#ffffff","textColor":"#333333","borderColor":"#e0e0e0","borderRadius":8,"fontSize":14,"fields":[{"name":"username","label":"用户名","type":"text","required":true,"placeholder":"请输入用户名","minLength":"3","group":"UI 样式"},{"name":"password","label":"密码","type":"password","required":true,"placeholder":"请输入密码","minLength":"6","showToggle":true,"group":"UI 样式"},{"name":"confirmPassword","label":"确认密码","type":"password","required":true,"placeholder":"请再次输入密码","minLength":"0","showToggle":true,"group":"UI 样式"},{"name":"email","label":"邮箱","type":"email","required":false,"placeholder":"请输入邮箱","minLength":"0","group":"UI 样式"}],"buttonBgColor":"#1976d2","buttonTextColor":"#ffffff","tokenField":"token","refreshTokenField":"refreshToken","expiresInField":"expiresIn","userField":"user","autoLoginAfterRegister":false,"syncWithLoginForm":true,"tokenKey":"auth_token","tokenStorage":"localStorage","successText":"注册成功","redirectUrl":"/login","redirectDelay":1500}
```

#### SSO 登录 `auth-sso-button`

- **分类**：认证组件
- **说明**：SSO 单点登录按钮，支持 CAS / SAML / OIDC 协议，含完整回调处理链
- **默认尺寸**：200 × 40
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| text | 按钮文字 | text | 可直写 |  |  |
| ssoUrl | SSO 授权地址 | text | 可直写 |  |  |
| protocol | 协议 | select | 可直写 |  |  |
| redirectUri | 回调地址 | text | 可直写 |  |  |
| tokenEndpoint | Token 端点 | text | 可直写 |  | 用授权码/token 换 access_token 的 API 地址 |
| userInfoEndpoint | 用户信息端点 | text | 可直写 |  | 获取用户信息的 API 地址（可选） |
| tokenField | 响应 Token 字段 | text | 可直写 |  | Token 端点响应中凭证字段的路径，支持点号嵌套，如 data.access_token |
| refreshTokenField | 刷新令牌字段 | text | 可直写 |  | Token 端点响应中刷新令牌字段的路径 |
| expiresInField | 过期秒数字段 | text | 可直写 |  | Token 端点响应中过期时间（秒）字段的路径 |
| userField | 响应 User 字段 | text | 可直写 |  | 用户信息响应中用户对象的字段名 |
| syncWithLoginForm | 与登录组件同步配置 | toggle | 可直写 | true | 开启时自动跟随登录表单的 Token 存储方式与键名 |
| tokenKey | 存储键名 | text | 可直写 |  | 必须与登录组件的 Token 键名一致 |
| tokenStorage | 存储方式 | select | 可直写 |  | 内存模式仅限单页应用，多页面站点请用 localStorage/sessionStorage |
| redirectOnSuccess | 成功跳转地址 | text | 可直写 |  | 留空则不跳转 |
| redirectDelay | 跳转延迟(ms) | slider | 可直写 |  |  |
| variant | 样式 | select | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字色 | color | 可直写 |  |  |
| borderColor | 边框色 | color | 可直写 |  |  |
| fontSize | 字体大小 | slider | 可直写 |  |  |
| borderRadius | 圆角 | slider | 可直写 |  |  |
| fullWidth | 撑满宽度 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"text":"SSO 登录","ssoUrl":"","protocol":"oidc","tokenEndpoint":"","userInfoEndpoint":"","redirectUri":"","syncWithLoginForm":true,"tokenKey":"auth_token","tokenStorage":"localStorage","tokenField":"access_token","refreshTokenField":"refresh_token","expiresInField":"expires_in","userField":"user","redirectOnSuccess":"","redirectDelay":1500,"variant":"outlined","bgColor":"#1976d2","textColor":"#ffffff","borderColor":"#1976d2","fontSize":14,"borderRadius":4,"fullWidth":true}
```

#### API Key 配置 `auth-api-key-config`

- **分类**：认证组件
- **说明**：API Key 输入组件，支持 header / query 两种注入方式，保存后联动认证体系
- **默认尺寸**：300 × 44
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| headerName | Header 名称 | text | 可直写 |  |  |
| position | 注入位置 | select | 可直写 |  |  |
| placeholder | 输入框占位文字 | text | 可直写 |  |  |
| buttonText | 按钮文字 | text | 可直写 |  |  |
| syncWithLoginForm | 与登录组件同步配置 | toggle | 可直写 | true | 开启时自动跟随登录表单的 Token 存储方式与键名 |
| tokenKey | 存储键名 | text | 可直写 |  | 必须与登录组件的 Token 键名一致 |
| tokenStorage | 存储方式 | select | 可直写 |  | 内存模式仅限单页应用，多页面站点请用 localStorage/sessionStorage |
| redirectOnSuccess | 成功跳转地址 | text | 可直写 |  | 留空则不跳转 |
| redirectDelay | 跳转延迟(ms) | slider | 可直写 |  |  |
| variant | 按钮样式 | select | 可直写 |  |  |
| bgColor | 背景色 | color | 可直写 |  |  |
| textColor | 文字色 | color | 可直写 |  |  |
| borderColor | 边框色 | color | 可直写 |  |  |
| buttonBgColor | 按钮背景色 | color | 可直写 |  |  |
| buttonTextColor | 按钮文字色 | color | 可直写 |  |  |
| fontSize | 字体大小 | slider | 可直写 |  |  |
| borderRadius | 圆角 | slider | 可直写 |  |  |
| fullWidth | 撑满宽度 | toggle | 可直写 |  |  |
| showPasswordToggle | 密码可见切换 | toggle | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"headerName":"X-API-Key","position":"header","placeholder":"输入 API Key","buttonText":"保存","syncWithLoginForm":true,"tokenKey":"auth_token","tokenStorage":"localStorage","redirectOnSuccess":"","redirectDelay":1500,"bgColor":"#ffffff","textColor":"#333333","borderColor":"#d0d0d8","buttonBgColor":"#1976d2","buttonTextColor":"#ffffff","variant":"contained","fontSize":14,"borderRadius":8,"fullWidth":true,"showPasswordToggle":true}
```

### 分类：ccat_embed（1）

#### 网页嵌入 `iframe`

- **分类**：外部嵌入
- **说明**：网页嵌入组件：嵌入外部网页/表单/地图/在线视频，支持全屏、沙箱策略、懒加载与接口动态地址
- **默认尺寸**：480 × 320
- **能力**：resizable/draggable

**可配置属性（configSchema）**

| key | 标签 | 类型 | 档位 | 默认 | 说明 |
| --- | --- | --- | --- | --- | --- |
| src | 嵌入地址 | text | 可直写 |  | 支持完整地址/相对路径；接口模式下由数据源提供 |
| title | 无障碍标题 | text | 可直写 |  | 读屏软件朗读的嵌入内容说明；留空回退「嵌入式内容」 |
| ariaLabel | ARIA 标签 | text | 可直写 |  | 辅助技术（读屏软件）朗读的精确标签；留空回退「无障碍标题」 |
| caption | 题注 | text | 可直写 |  | 叠在嵌入内容底部的说明文字 |
| emptyText | 空态提示 | text | 可直写 |  | 未设置嵌入地址时显示 |
| link | 跳转链接 | text | 可直写 |  | 填写后 iframe 组件整体变为可点击链接 |
| linkTarget | 打开方式 | select | 可直写 |  |  |
| linkType | 链接类型 | select | 可直写 |  |  |
| sourceUrl | 源站 URL | text | 可直写 | "" | 反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址 |
| allowFullscreen | 允许全屏 | toggle | 可直写 |  | 嵌入内容可进入全屏（在线视频/地图/PPT 等需要） |
| loading | 加载方式 | select | 可直写 |  | 懒加载减少首屏负担；需要立即生效的嵌入（如问卷统计）选立即加载 |
| sandbox | 沙箱策略 | select | 可直写 |  | 限制嵌入内容的权限等级：🔓 开放=无限制（仅信任网站），🔒 锁定=仅脚本+同源，⚠️ 交互=额外开放表单和弹窗 |
| allow | 功能权限 | text | 可直写 |  | 透传 Feature Policy：允许嵌入页使用的能力（分号分隔）；留空不加限制 |
| autoHeight | 自适应高度 | toggle | 可直写 |  | 开启后嵌入页按内容实际高度自动撑开，不再裁切在画布固定高度内。同源场景自动测量内容高度；跨域场景需内容页向父页发送 postMessage({ type: 'auto-height', height }) 回传。编辑画布内不生效（编辑态沙箱收窄，无法读取同源文档高度），预览态与发布端生效 |
| responsiveScale | 响应式缩放 | toggle | 可直写 |  | 开启后容器级 transform:scale() 按画布实际宽度自适应缩放嵌入内容，防止固定宽度嵌入页在窄容器内出现横向滚动条。打印态自动关闭以保正文清晰 |
| loadTimeoutSec | 加载超时 | number | 可直写 |  | 秒数；超过该时长仍未加载完成则显示「加载超时」提示（跨域嵌入没有可用的失败事件，定时器是唯一可靠兜底）。0 = 关闭，保持一直显示加载中 |
| referrerPolicy | 来源标识 | select | 可直写 |  | 嵌入请求携带的来源信息；涉及隐私或防盗链时可选不发送 |
| dataSourceId | 全局数据源 | global-datasource | 勿凭空构造 |  | 绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置 |
| dataMode | 数据模式 | select | 可直写 |  |  |
| apiUrl | API 地址 | text | 可直写 |  | 完整地址直连；相对路径自动拼接全局 baseUrl |
| apiPath | 接口路径 | text | 可直写 |  | 与全局 baseUrl 拼接；填写完整 API 地址时可留空 |
| apiMethod | 请求方式 | select | 可直写 |  |  |
| apiDataPath | 数据路径 | text | 可直写 |  | 从接口响应取值，支持点路径 |
| apiHeaders | 请求头 | map-editor | 写前读实例 |  |  |
| apiBody | 请求体 | map-editor | 写前读实例 |  |  |
| apiInterval | 轮询间隔(秒) | number | 可直写 |  | 0 表示仅加载一次，大于 0 则周期性刷新 |
| authEnabled | 认证注入 | select | 可直写 | null | 跟随站点全局：站点开启认证就带 Token，否则不带；强制注入：即使站点全局关闭也带上；不注入：公开接口，明确不带 |
| apiSrcField | 嵌入地址字段 | text | 可直写 |  | 从响应中取嵌入地址的字段（支持 data.x.y 点路径）；留空依次尝试 url → src → iframe → embed → path |
| borderRadius | 圆角 | number | 可直写 |  | 面板值 × 主题圆角基数（10）——与表单/媒体族全组同一口径 |
| bgColor | 背景色 | color | 可直写 |  | 嵌入内容未铺满时露出的底色 |
| borderWidth | 边框粗细 | number | 可直写 |  |  |
| borderColor | 边框颜色 | color | 可直写 |  |  |
| borderStyle | 边框样式 | select | 可直写 |  |  |
| boxShadow | 阴影 | text | 可直写 |  | 完整 CSS box-shadow 值；留空无阴影 |
| opacity | 不透明度 | number | 可直写 |  |  |
| hoverScale | 悬浮放大倍数 | number | 可直写 |  | 1 表示不放大；1.05 表示指针悬浮时放大 5% |
| hoverDuration | 悬浮动画时长 | number | 可直写 |  | 秒 |
| captionFontSize | 题注字号 | number | 可直写 |  |  |
| captionColor | 题注文字色 | color | 可直写 |  |  |
| captionBg | 题注背景 | text | 可直写 |  | 任意 CSS background 值（支持渐变）；留空为纯色兜底 |
| emptyBg | 空态底色 | color | 可直写 |  |  |
| emptyColor | 空态文字色 | color | 可直写 |  |  |

**事件**：`onClick`、`onDblClick`、`onMouseEnter`、`onMouseLeave`
**动作**：无

**默认配置（defaultConfig）**

```json
{"src":"","title":"","ariaLabel":"","caption":"","emptyText":"未设置嵌入地址","link":"","linkTarget":"_self","allowFullscreen":false,"loading":"lazy","referrerPolicy":"no-referrer-when-downgrade","sandbox":"","allow":"","autoHeight":false,"loadTimeoutSec":0,"dataSourceId":"","dataMode":"static","apiUrl":"","apiMethod":"GET","apiInterval":0,"apiDataPath":"","authEnabled":false,"apiSrcField":"","bgColor":"transparent","borderWidth":0,"borderColor":"#d0d0d8","borderStyle":"solid","borderRadius":0,"boxShadow":"","opacity":1,"hoverScale":1,"hoverDuration":0.3,"captionColor":"rgba(255,255,255,0.92)","captionBg":"linear-gradient(transparent, rgba(0,0,0,0.62))","captionFontSize":13,"emptyBg":"","emptyColor":"","responsiveScale":false}
```

## 六、API 数据集成（三层分离架构）

发布产物遵循三层分离（对齐企业级 Vue3 后台模板的组织方式），外部智能体为组件接入数据前必须理解这三层：

| 层 | 产物文件 | 职责 | 由谁生成 |
| --- | --- | --- | --- |
| L1 传输层 | `src/api/http.*` | 统一 `window.__wc_http.request()`：拼 baseUrl、注入 token、JSON 编解码、错误归一。auth 三态（true/false/null=跟随全局） | codegen 自动生成，读全局 apiConfig |
| L2 业务层 | `src/api/index.*` | 按 endpoint 路径首段自动分组（`/metrics/cpu` → `MetricsApi.getCpu`） | codegen 从数据源 + 组件绑定自动扫描生成 |
| L3 消费层 | `pages/*` + `scripts/*` | 组件取数与事件脚本，**只调 L1/L2，绝不裸 fetch** | codegen 自动生成 |

### 推荐工作流（先定义、后关联）

| 步骤 | 动作 | 说明 |
| --- | --- | --- |
| 1. 配全局传输 | `api_set` | baseUrl / authEnabled / defaultHeaders / timeout / siteMode。siteMode 留 `auto`（缺省）时 codegen 会按场景内容自动推断：有 API 绑定 → dynamic，全静态 → static |
| 2. 定义数据源 | `datasource_add` | dataMode=`api` 时必须给 apiUrl 或 apiPath（二选一），可带 apiMethod/apiHeaders/apiBody/apiDataPath/apiInterval/authEnabled。**定义后自动进入 L2 扫描，无需手动声明** |
| 3. 绑定到组件 | `component_config` | 给组件 config 写 `dataSourceId`（引全局源）——或展示型组件直接写 dataMode:'api' + apiUrl/apiPath（绑定型组件如 metric/progress 用 dataMode 档位切换） |
| 4. 发布生效 | `codegen_publish` | 下次发布时 L1 注入脚本 + L2 业务模块自动生成；`preview_open` 同样会带最新配置 |

### 组件 API 绑定键（写进 config）

| 键 | 类型 | 说明 |
| --- | --- | --- |
| `dataMode` | `static \| api \| datasource` | 取数模式；绑全局源用 datasource+dataSourceId，直连用 api |
| `dataSourceId` | string | 引用 `datasource_list` 里的全局源 id（一处定义多组件复用） |
| `apiUrl` | string | 完整 URL（http/https 开头，跳过 baseUrl 拼接） |
| `apiPath` | string | 相对路径，发布时拼 `{baseUrl}{apiPath}` |
| `apiMethod` | `GET \| POST \| PUT \| DELETE \| PATCH` | 缺省 GET |
| `apiHeaders` / `apiBody` | object | 请求头 / 请求体 |
| `apiDataPath` | string | 响应 JSON 的点分取值路径（如 `data.list`） |
| `apiInterval` | number | 轮询间隔 ms（0=只拉一次） |
| `authEnabled` | boolean | 认证三态；null/缺省=跟随全局 apiConfig.authEnabled |

### 事件联动调用 API

事件系统的 `callApi` 动作（`event_add` 的 targetAction）在产物里走 `window.__wc_http.request()` 统一通道（不是裸 fetch），支持 `{{value}}/{{label}}/{{key}}` 占位符注入事件负载。为按钮/卡片接入「点击调用接口」使用此链路，不得绕开。
优先引用「接口定义」：绑定 params 传 `dataSourceId`（取 `datasource_list` 中 dataMode=api 的 id），地址/方式随定义解析，不必手填 url/method；引用失效或手填 url 的旧写法仍兼容。

### 认证组件组（ccat_auth）使用约定

组件清单（8 个，`component_catalog` 的 `backendRequirement` 均为 `auth`）：`auth-login-form`（登录表单）/ `auth-register-form`（注册表单）/ `auth-guard`（路由守卫）/ `auth-logout-button`（退出登录）/ `auth-oauth-button`（OAuth 登录）/ `auth-sso-button`（SSO 登录）/ `auth-user-profile`（用户信息）/ `auth-api-key-config`（API Key 配置）。
siteMode=static 站**整组拒收**（`component_add` 报 `WC_SITE_MODE_COMPONENT_BLOCKED`）——认证的登录/注册/会话语义离了后端都不成立，没有例外，也不要尝试变通（如拖表单代替登录）；静态站交付纯前端页面，需要认证先 `api_set` 改判 dynamic。存量场景里的认证组件在静态站产物端整组降级（渲染停用态 + 说明条，不产出认证脚本），发布回执 `degradedComponents` 如实列出。
动态站配登录的推荐链路（先定义、后引用，与接口定义同一套引用体系）：
1. `api_set` 配 baseUrl（后端根地址）；
2. `datasource_add` 定义登录接口（如 POST /auth/login）；
3. `component_add auth-login-form`，config.endpoints 每条端点的 `dataSourceId` 引用接口定义（地址/方式随定义解析，不手填 path）；短信发送（`smsDataSourceId`）与图形验证码（`captchaDataSourceId`）端点同理可引用；
4. 需要门禁的页面 `component_add auth-guard`（联动同一认证态，无需单独配接口）；
5. `auth-user-profile` 直接展示当前登录用户（读认证态）；`auth-logout-button` / `auth-api-key-config` 按需追加。
表单容器（form-container）**不在**认证组：收集/校验/GET 跳转纯前端，静态站可用；仅"提交到地址"（config.submitUrl）在静态站产物端降级为告警，回执 `degradedComponents` 以 `kind:"submit"` 标注。

### 排查提示

- `api_get` 回包只含全局配置；组件级绑定看 `component_get` 的 config（dataSourceId/dataMode/apiUrl…）与 `datasource_list`。
- 场景无任何 API 数据源时，产物 L2 是一行注释空壳（`http` 客户端已就绪）——这是正常形态，不是缺文件。
- 全局源的增删改**不会**自动同步到已绑定它的组件 config；改字段后请自行核对引用它的组件。

---
*本说明书由 `src/editor/apiSpec.ts` 从组件注册表实时生成，与运行期编辑器口径一致。*