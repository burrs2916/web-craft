# 对外智能体接口说明（Agent API · `agent-api`）

本目录是网站编辑器对**外部 AI 智能体**开放的接口契约目录。
外部智能体（ChatGPT / Claude / Cursor 等）据此理解组件的**属性设计**与**视图画布属性**，
并通过本目录配套的**本地智能体端点**直接操控编辑器内的组件。

> **自动分发说明**：本目录会被**自动复制**到两类工作目录，外部 AI Agent 无需联网即可了解接口调用方式：
> - **导入项目时**：经网站编辑器导入平台（`site_bind_project`）会把本目录写入被导入项目根。
> - **设置输出目录时**：「参考项目与工作目录」窗口会在「输出目录（工作目录）」写入一份，外部本地客户端
>   （Cursor / Claude Desktop 等）进入该目录即可调用 `127.0.0.1:18755`，并理解生成的代码 ↔ 编辑器面板的映射关系。
>
> 该窗口只做两件事：绑定**参考项目（只读源）**与指定**输出目录（可写工作目录）**；平台不再内置复刻调度外壳，
> 由外部 AI 助手自行读取参考项目、并经 `canvas_ops` 在网站编辑器中复现。
> 参考项目（只读源）**不会**收到本目录副本 —— 它保持只读，绝不改写用户源码。

## 目录内容

**本目录实际只写入这 5 份文件**（绑定目录 / 设置输出目录 / `contract_sync` 时写入）：

| 文件 | 用途 |
| --- | --- |
| `actions.json` | 动作清单（name / category / sideEffect / planForbidden / purpose + `contractDigest` / `version` / `generatedAt`）—— Rust `build.rs` 的真相源，防漂移。 |
| `openapi.json` | **OpenAPI 3.1 文档**：描述本地 HTTP 端点的 `/canvas-ops`、`/mcp`、`/health`、`/openapi.json`。注意 `servers` 里是**默认端口**，实际端口见 `project.json` 的 `endpoint`。 |
| `README.md` | 本手册。 |
| **`component-brief.json`** | **组件能力摘要（冷启动必读）**：每个组件的类型 / 用途（purpose，含【选型引导】/【层级样式】等引导段）/ 可写键 / configFieldTypes / **`nestedItemKeys`（list-editor 嵌套条目键的点分路径表：如 site-footer 的 `columns` → 列级键、`columns.links` → 行级键——冷启动即可知嵌套行怎么写，全量 itemFields 细节仍以在线 `component_schema` 为准）** / 导航 / `knownLimitations`，与全量 `component-api.json` **同源生成**但足够轻。**服务未启动、`component_schema` / `component_catalog` 不可用时，它就是唯一的组件事实来源**，不应因此断言「无法获取组件能力」。顶层 `reverseRuleVersion` 是当前反推规则行为版本，用来和作业 `fidelity.ruleVersion` 对比判陈旧。 |
| **`project.json`** | **项目目录上下文（本目录里唯一的运行时动态文件）**：`workDir` / `outputDir` / `referenceDir`（参考网站只读源）/ `site` / `scenes` / `endpoint`（实际端口与身份校验）以及 `paths.contractDir` / `paths.sceneFile` / `paths.reverseJobsDir` 的**完整绝对路径**。绑定目录时从 SQLite 现读生成，外部 Agent 一进目录先读它定位项目。详见第 0 节。 |

> **不随目录分发的 2 份**：`COMPONENT_API.md`、`component-api.json`（169 组件全量 schema，体积大）只留在源码仓库根的 `agent-api/`，
> **不会**复制到工作目录；`mcp-stdio-bridge.mjs` 同理，需要时从仓库获取。请勿按仓库版清单在本目录中查找。
> 工作目录里**有**的是上面那份轻量 `component-brief.json`：冷启动先读取它以获取组件类型与可写键，
> 服务起来后再用 `component_schema {type}` / `component_catalog` / `editor_introspect` 补**全量**
> `configSchema`、`writableConfigKeys` 与 `navigation` facet（与 brief 同一份注册表，brief 是它的精简投影）。
> 冷启动顺序：读 `project.json` 获取端点与目录 → 读 `component-brief.json` 获取组件事实 →
> `GET /health` 校验身份 → 需要逐字段细节再 `component_schema {type}` → `contract_sync` 把本目录五件套同步至当前二进制版本。
> 上面的 `actions.json` / `openapi.json` / `README.md` / `component-brief.json` 是**从二进制内嵌的静态副本**，
> 同一份内容会被写进每一个工作目录，因此它们**不可能**标明「当前目录归属哪个项目」。
> 运行时路径只在 `project.json`、`GET /health` 的 `projectContext`，以及 `capabilities` 回包顶层的 `projectContext` 里；实际监听端口同样只在 `project.json.endpoint` / `/health` / `capabilities` 里。

## 目录内容之外：建站工作流（从零到发布的有序步骤）

组件普查口径（每次 gen:api 随 component-brief.json 刷新）：注册表 **169 个组件**、12 类；
**全部组件都有事件**（交互四件套 onClick/onDblClick/onMouseEnter/onMouseLeave 全站通用，
数据类组件另有 onDataChange/onThreshold/onTimer）；**77 个组件具备 API 数据接入**
（dataMode/apiUrl/dataSourceId 键），其余为纯展示型（无数据通道是设计使然）；
动作 = 全站内置动作库 + 5 个组件的专属动作。先经 `component_catalog` 选型、
`component_schema {componentType}` 查询全量 schema，再 `component_add`。

按序执行（每步都有对应动作，缺步会在后续闸门被拒）：

| 步骤 | 动作 | 说明 |
| --- | --- | --- |
| ① 分析参考站（可选） | `reverse_inspect` / `reverse_from_dir` | 反推到画布，metadata.provenance 锚定回修 |
| ② 划视图 | `view_add` / `view_set_path` | 首页先行，URL 路径归一 |
| ③ 定画布 | `canvas_set` | 1920 宽、背景、字体（先读 canvas_get 契约） |
| ④ 建图层 | `layer_add` | 组织模型 = 分组(group，只做组织) ⊃ 图层(layer，管 z 序/可见/锁定) ⊃ 组件(layerId 挂层)——Photoshop 图层组同构，区块解耦、一眼可读。按区块建三到五层（导航/内容/页脚）；**有必要分组就分组**（一批层需要整组显隐/锁定/搬移时建 group，组内经 `parentId` 继续建渲染层），不为分组而分组；建渲染层即自动激活，随后 `component_add` 不带 layerId 也落进新层 |
| ⑤ 装配组件 | `component_add` | transform 是几何键；config 键须过 component_schema；静态站（siteMode=static）拒收后端依赖组件（`backendRequirement` ≠ null，见 component-api.json；错误码 `WC_SITE_MODE_COMPONENT_BLOCKED`）—— 改判动态（`api_set` 配 baseUrl）或换纯前端组件 |
| ⑥ 数据接入 | `datasource_add` + `api_set` | 先看 `scenes[].effectiveSiteMode`：**静态站跳过** |
| ⑦ 事件 | `event_definition_add` → `event_bind` | 先定义再绑定；数据触发只许动态站；state 未实现会被拒 |
| ⑧ 验证 | `preview_open` + `preview_dom` / `preview_screenshot` | 回看发布效果，绑定真实编译进 events-*.js |
| ⑨ 发布 | `site_deploy_check` → `site_deploy` | 检查先行，再部署 |

### 数据链路补充：场景变量 / 响应缓存 / 凭证（`api_set` 词表已含）

| 能力 | 怎么配 | 运行时语义 |
| --- | --- | --- |
| 场景变量直读 | `text` 组件 config 写 `bindVar`（变量名）+ `bindVarPath`（可选取值路径） | 变量有值即覆盖文本内容，随 `wc:sceneVar` 实时更新；与 segments/文字级动画互斥 |
| 写场景变量 | callApi 动作参数 `onSuccessWriteVar`（变量名） | 成功响应（可先经 `responsePath` 取值）写入全局变量，text bindVar 即时反映 |
| 变量持久化 | callApi 动作参数 `onSuccessVarPersist` = `localStorage` / `sessionStorage` | 写变量时同步落浏览器存储；发布端启动回种（刷新/下次访问自动恢复）+ 跨标签页 storage 事件实时同步 |
| 响应缓存 | `api_set { api: { cacheTtl: <秒> } }` | 仅 GET 生效；TTL 内同 URL 直接复用内存响应，编辑端预览与发布端 `__wc_http` 同语义；0=不缓存 |
| 凭证模式 | `api_set { api: { credentials: omit/same-origin/include } }` | 跨域第三方 API 用 cookie 会话时选 `include`；默认 `same-origin` |

> 数据源映射：全局数据源/组件绑定支持 `responseMapping`（字段映射，`datasource_add`/`data_config_set` 词表已含，叶子路径见响应取值路径同规则）。

## 零、项目目录上下文（进入目录后首先读取）

工作目录根另有 `AGENTS.md` 入口引导（契约刷新时同步重写）：浓缩指路（本文件与 project.json）与硬性规则，供第三方 AI 客户端落到项目根时先读。

外部 Agent 通过「进入某个工作目录」接入本站点，必须先知道**自己操作的是哪个项目、
完整绝对路径是什么**，否则只能猜测目录、拼错路径、改错文件。`agent-api/project.json` 正是为此而存在：
它在**绑定目录 / `contract_sync`** 那一刻从 SQLite 现读生成，不是编译期写死的。

| 字段 | 含义 |
| --- | --- |
| `workDir` / `outputDir` | 绑定的本地工作目录**绝对路径**，也就是本 `agent-api/` 的父目录。两个名字同值，分别对应场景元数据与绑定记录里的叫法。 |
| `referenceDir` | **参考网站目录（只读源）绝对路径**，按可信度取：反推作业 `source.json#referenceDir`（用户在向导里选的目录，最准）→ `site.ir.json#source.referenceDir`（管线从同一份事实投影进 IR 的权威值）→ `source.json#localPath` → `site.ir.json#source.localPath`（旧作业兜底）→ `sites.source_dir`；都没有时为 `null`。选作业时**显式字段优先于作业时间**：带 `referenceDir` 的旧作业比只有 `localPath` 的新作业可信。 |
| `referenceDirSource` | 说明 `referenceDir` 取自哪个字段：**`binding:.webcraft/reverse/source.json#referenceDir`（用户在窗口里显式绑定，优先级最高）** / `reverse-job:source.json#referenceDir` / `reverse-job:site.ir.json#source.referenceDir` / `reverse-job:source.json#localPath` / `reverse-job:site.ir.json#source.localPath` / `site-binding:source_dir` / `none`。 |
| `referenceDirConfidence` | `explicit` = 用户/管线明确写下的参考网站目录，可直接使用；`capture-root` = 旧作业只剩采集部署根，**可能指向内层构建产物**，按 `latestReverseJob.howToRefresh` 重跑；`site-binding` = 只有 adopted 目标项目根兜底；`none` = 暂无来源。 |
| `sourceDir` | 站点绑定里**被接管的已有项目根**（`adopted` 下常与 `workDir` 同值）。**不可与 `referenceDir` 混为一谈** —— 一个是目标项目，一个是参考网站。 |
| `latestReverseJob` | 最近一次反推作业的 `jobId` / `jobDir` / `sourceFile` / `irFile` / `referenceDirPath` / `referenceDirField` / `referenceDirConfidence` / `capturedLocalPath` / `deployRoot` / `irBlockCount` / `irLooksEmpty` / `howToRefresh`；无作业为 `null`。 **`bound:true` 表示这是窗口里的显式绑定、不是反推作业**：此时 `jobId` / `jobDir` 为 `null`、`referenceDirConfidence=explicit`，绑定文件见 `paths.referenceBindingFile`。 |
| `latestReverseJob.capturedLocalPath` / `deployRoot` | 采集时**真正起服务的根**。SvelteKit / Vite / Next 的构建产物常在内层目录（如 `.svelte-kit/cloudflare`），因此它**可能不等于** `referenceDir`。不可将其与用户所选参考网站目录混同。 |
| `latestReverseJob.irLooksEmpty` | `true` = 这份 `site.ir.json` 是旧版管线留下的 **0 组件空树**（`display:contents` 布局壳缺陷已修），**不是**当前反推效果；按 `howToRefresh` 用 `reverse_from_dir {referenceDir, waitSecs}` 重跑，再 `contract_sync` 刷新本文件。 |
| `referenceDirReadOnly` | 恒为 `true`：知道路径 ≠ 可以写。契约文件**绝不**落进参考目录，源码只读语义不变。 |
| `site` | `id` / `name` / `domain` / `bindingMode` / `detectedFramework` / `writePolicy`，来自 `sites` 表。 |
| `scenes` / `sceneCount` | 绑在该目录上的场景（`scenes.metadata.localWorkDir` 反查），按最近更新排序；`scenes[0].id` 就是默认该操作的 `sceneId`。 |
| `paths.contractDir` | 本目录绝对路径。 |
| `paths.sceneFile` | `{workDir}/.webcraft/scene.json` 绝对路径（场景磁盘投影；读取持久化真源仍用 `scene_read`）。 |
| `paths.reverseJobsDir` | `{workDir}/.webcraft/reverse` 绝对路径（反推作业产物）。 |
| `paths.referenceBindingFile` | `{workDir}/.webcraft/reverse/source.json` 绝对路径（**根级绑定文件**，不是某个作业的 source.json）。schema 为 `web-craft/reference-binding@1`，里面是用户在窗口里选定的只读参考项目；`project.json` 的 `referenceDir` 优先取它。 |
| `paths.frameworkOutputDir` | 探测到框架时给出 `{workDir}/{framework}` 绝对路径。 |
| `degraded` | `true` = 当时无法访问数据库，只有 `workDir` 可信，`site` / `scenes` 为 `null`。**不可据此推断站点**，应改用 `scene_read {detail:"list"}` 的 `workDir` 核对。 |
| `site:null` + `degraded:false` | **正常组合**：数据库可用，只是这个场景没有绑定站点记录。路径依然可信，不应视为失败。 |
| `endpoint` | 本进程 Agent API 的**实际监听端点**：`port` / `baseUrl` / `healthUrl` / `canvasOpsUrl` / `mcpUrl` / `serviceName` / `contractDigest` / `defaultPort` / `identityCheck`。见下一节。 |

### 端点发现：禁止硬猜 18755，不应仅凭端口连通判断

`18755` 只是默认值，可能被**其他应用**占用（它们也可能自称 `service:"agent-api"`）。本服务在默认端口被占用时会自动顺延 `+1…+10`，也可用 `WEBCRAFT_AGENT_PORT` 显式指定。所以：

1. 进工作目录 → 读 `project.json` 的 `endpoint.baseUrl`（`port` 为 `null` 表示本进程还没绑定成功，此时**不应**猜测端口）。
2. `GET {baseUrl}/health` → **必须核对** `serviceName === "web-craft"` 且 `contractDigest` 等于 `project.json.endpoint.contractDigest`（或 `actions.json` 里的值）。
3. 不一致说明连接的目标并非本服务，**立即停用该端点**；`contract_sync` 重刷或换端口后重试。
4. `/health` 自身也会回 `port` / `baseUrl` / `serviceName` / `contractDigest`，可交叉验证。

> `openapi.json` 的 `servers` 是编译期静态值（默认端口），**不代表实际监听端口**，一律以 `endpoint.baseUrl` 为准。

四种取法，按场景选：
1. 已经在工作目录里 → 直接读 `agent-api/project.json`（最完整，带站点与场景）。
2. 只知道端口、还没进目录 → `GET /health` 的 `projectContext`（精简版，同样含 `workDir` / `referenceDir` / `sceneFile`）。
3. **冷启动第一个动作** → `capabilities` 回包顶层直接带 `projectContext` 与 `projectContextFile`，每次从 SQLite 现读；没绑定目录时如实为 `null`。
4. 按 id 自助 → `capabilities` 回包的 `contract.workdirFiles` 会点名该文件；`scene_read {detail:"list"}` 每个场景带 `workDir`。

**绑定目录换绑、站点改名、参考网站目录变更后**，`project.json` 不会自动更新：重新绑定项目，
或调用 `contract_sync {dir?}` 重刷（回包 `projectContextWritten` 如实报告刷新结果）。
`project.json` 带 `generatedAtUnix`，可用于判断该上下文是否过期。

### 旧作业产物：`capture-root` 与 0 组件空树

`referenceDirConfidence=capture-root` 说明这份反推作业是旧版本生成的：`source.json` 里只有
`localPath`（采集时起服务的部署根），没有 `referenceDir`。它可能指向 `.svelte-kit/cloudflare`、
`dist`、`build` 这类**内层构建产物目录**，不是用户选的参考网站根目录。同理
`latestReverseJob.irLooksEmpty=true` 表示旧版管线留下了 0 组件空树（`display:contents` 布局壳
缺陷已修），**不是当前反推效果**，不应据此判断反推能力失效。

两种情况处置一致：用 `reverse_from_dir {referenceDir, waitSecs}` 重跑作业（新作业会把
`referenceDir` / `deployRoot` 写进 `source.json`，并投影到 `site.ir.json#source`），
再调 `contract_sync` 重刷 `project.json`。重跑前不可将 `capture-root` 的路径当作权威源站根并据此改写文件。
`/health` 的 `projectContext` 每次请求都从 SQLite 现读，**始终是最新值**。

### 旧作业的规则版本：`fidelity.ruleVersion` / `ruleStale`

反推规则（哪些字段降级、哪些键合法、链接怎么提升）会迭代。旧作业的 needs-review 里可能
残留**已被修复**的文案（实测 `key-not-in-schema:link-button.borderEnabled` 早已改成 `borderWidth:0`），
照着它做降级会被旧产物误导。两个信号判断作业是否陈旧：

1. **有 `fidelity.json` 的新作业**：比 `fidelity.ruleVersion` 和 `component-brief.json` 的
   `reverseRuleVersion`，不一致即陈旧（精确）。
2. **`reverse_inspect {jobId}` 的 `ruleStale`**：直接给结论 —— `stale` / `jobRuleVersion` /
   `versionMismatch` / `matchedMarkers`（废弃文案 → 当前修法）/ `howToRefresh`。
   老作业即使没有 `fidelity.json`，也会扫 `report.md` 文本命中废弃文案，同样可拦。

陈旧时**无需重采**：`reverse_remap {jobId, forceRuleRemap:true}` 按当前规则重放 Stage 2→5
（不重采、不重问、LLM 作者档不回写），重新读取新 `fidelity.json` 即可。不可将旧 needs-review
视为当前组件能力限制。

## 布局前必读：画布怎么设（颜色 / 尺寸 / 高度 / 宽度）

**在装配第一个组件之前，先 `canvas_get`。** 画布不是「一块空白背景」：`width` 是所有组件绝对坐标的基准，
`background` 同时决定画布与浏览器外露区域的底色，`fitMode` 决定预览/发布页面的高度口径。
`canvas_get` 回包一次性给出当前 `canvasConfig` + 全字段语义 + `canvas_set` 的完整 JSON Schema
+ 四类背景配方 + 编辑区/预览/发布宽高说明；静态副本同样写在 `actions.json` 的
`actions[canvas_set].argsSchema.properties.canvas`。**不应凭记忆拼装字段。**

| 字段 | 类型 | 作用与边界 |
| --- | --- | --- |
| `width` | number > 0 | 设计稿宽度，**不是浏览器窗口宽度**。发布端 `.page` 带 `data-design-width`，适配脚本按 `innerWidth / width` 缩放；组件坐标按它绝对定位。反推导入取采集视口宽（常见 1440）。 |
| `height` | number > 0 | 编辑区设计稿高度，**可自由增加**：编辑区实际高 = `max(height, 最底组件 bottom)`，再乘 zoom，是可增长的工作区底板。`contain` 下它仍是 `.page` 的固定 `min-height`；`width-fill` 下已与浏览器页面高解耦，见下方「宽高口径」。 |
| `minHeight` | number 200~8640 | 内容不足时**编辑区**画布保持的最小高度（属性面板文案「模拟真实网页的首屏高度」）。只在编辑区生效，不参与发布端 `.page` 的 min-height。越界值会被拒收，不静默夹值。 |
| `background` | object | 背景对象，`type` 决定渲染分支，配方见下表。背景 CSS 同时落到 `body`，视口比例与画布不同时外露区域同色。 |
| `padding` | `{top,right,bottom,left}` | 画布内边距 px，发布端写成 `.page` 的 padding。反推导入一律置 0（采集坐标已含外边距）。 |
| `fontFamily` | string | 全局默认字体栈。反推导入取源站 `theme.type.fontSans`。 |
| `maxWidth` | number \| null | 内容区最大宽度约束，`null` = 跟随画布宽度。不改变 `width` 这个坐标基准。 |
| `metadata` | `{title,description,keywords,favicon}` | 页面 SEO 元数据。反推导入从被采集页 meta 取真值；**源站未写则留空，不得编造**。 |
| `fitMode` | `"contain"` \| `"width-fill"` | 缺省/undefined = `contain`（等比缩放适配视口、居中、禁滚动，老场景零变化）；`width-fill` = 按宽铺满 + 纵向滚动的长页，反推导入站点显式设置。 |

**背景四类配方**（`type` 只认这四个字面量；其它值会被 `droppedKeys` 逐名拒收）：

| type | 必填 | 示例 | 注意 |
| --- | --- | --- | --- |
| `solid` | `color` | `{"type":"solid","color":"#100c06"}` | 接受任意 CSS 颜色。不存在 `backgroundOpacity` 键，不得虚构。 |
| `gradient` | `gradient.direction` + `gradient.colors` | `{"type":"gradient","gradient":{"direction":"to-bottom","colors":["#1a1a2e","#16213e"]}}` | `colors` **必须恰好 2 个色值**（渲染层限制）；`direction` 见 schema enum（含 `radial`）。 |
| `image` | `imageUrl` | `{"type":"image","imageUrl":"https://…/bg.jpg","imageFit":"cover","color":"#000000"}` | `imageFit` 只认 `cover/contain/fill/none`；`color` 是加载失败兜底底色。素材可先 `asset_import`。 |
| `video` | `videoUrl` | `{"type":"video","videoUrl":"https://…/bg.mp4","videoAutoplay":true,"videoMuted":true,"videoLoop":true}` | codegen 会包一层 `overflow:hidden` 容器；自动播放通常必须 `videoMuted:true`。 |

```bash
# 第 1 步：读全量画布契约（含 schema / 背景配方 / 宽高口径）
curl -s -X POST http://127.0.0.1:18755/canvas-ops \
  -H 'content-type: application/json' -d '{"action":"canvas_get"}'

# 第 2 步：只改要改的键（增量 patch）。字段也可直接摊在 args 顶层
curl -s -X POST http://127.0.0.1:18755/canvas-ops \
  -H 'content-type: application/json' \
  -d '{"action":"canvas_set","args":{"canvas":{"width":1440,"height":900,"fitMode":"width-fill","background":{"type":"gradient","gradient":{"direction":"to-bottom","colors":["#100c06","#241a0e"]}}}}}'
```

`canvas_set` 回包的 `applied` 列出**真正生效**的键，`droppedKeys` 逐名列出被拒的键和原因
（未知键、非纯 JSON、越界 `minHeight`、非法 `fitMode`/`background.type`、非 2 色渐变），
`canvasConfig` 是写入后的**落库真值**——不可将提交值当作写入结果。

### 宽高口径：编辑区 ≠ 浏览器视口（width-fill 已解耦）

- **编辑区**是设计工作区：`canvasContentHeight = max(height, 组件最底边) + 底部留白`，按 zoom 缩放显示，
  随内容增长，与浏览器视口高度无关。调大 `height` 仅为编辑区预留排版余量。
- **发布/预览**共用同一份 HTML，适配逻辑只有一份 `buildViewportFitScript`。`.page` 固定 `width = canvasConfig.width`，
  `min-height` 按 `fitMode` 分流：
  - `contain`：`min-height = canvasConfig.height`，`scale = min(vw/dw, vh/dh)` 等比居中、禁滚动（历史行为，老场景逐字节零变化）；
  - `width-fill`：`min-height = 0`，`scale = vw/dw`；脚本先清空上一轮 `style.height`，再按
    `max(.page.scrollHeight, 视口高/scale)` 复算写回，长页纵向滚动且至少一屏。
    `data-design-height` 在此模式下退化为元数据。
- **预览窗口**尺寸取首个视图的 `canvasConfig.width/height`，再被 cap 到 `1920×1080`；
  窗口带标题栏，实际 `innerHeight` 更小。因此「画布设计高」与「浏览器可见高」本就不相等，
  这是设计使然，并非渲染缺陷。
- ✅ **已解耦（2026-11-14，方案 B）**：曾有一个 `height` 同时承担「编辑区可增长底板」与「浏览器文档固定
  min-height」两种语义的问题 —— 编辑区加高画布会连带延长发布页高度、底部出现无内容背景空白。
  现在 `width-fill` 下编辑区 `height` 只管工作区，浏览器页面高由真实内容与视口决定，底部空白消失。
  `contain` 仍按设计稿等比缩放（等比居中的明确设计，不是缺陷）。契约锁：
  `src/codegen/__test__/canvas-height-parity.test.ts` + `viewport-fit.test.ts`。

## 一、契约（怎么"读懂"）

1. **唯一操控通道**：经已闸门的 `canvas_ops` 动作面发起请求 / 接收回包：
   - 请求：`{ "action": "<动作名>", "args": { ... }, "requestId"?: "<追踪ID>" }`
   - 回包：`{ "ok": boolean, "data"?: unknown, "error"?: string }`
2. **边界纪律**：外部智能体**绝不**直连 Rust 命令或执行任意代码；只能走 `canvas_ops`。
   config 只接受组件 `defaultConfig ∪ configSchema[].key` 之内的键（越界键丢弃并上报）；
   `locked=true` 的组件拒绝被写/删；写动作会改变编辑器状态，请调用前确认意图。
3. **先取口径再写**：调写动作前，优先用读动作 `component_schema` / `field_types` / `component_catalog`
   取最新字段形状，不应凭记忆硬写。
4. **完整动作词表**：以 `actions.json` 的 `actions` 数组与 `GET /canvas-ops {"action":"capabilities"}` 回包为准
   （含副作用、应答方、是否禁止批处理、破坏性护栏、逐动作参数 schema）。`COMPONENT_API.md` 第二章与
   `openapi.json` 的 `x-capabilities` / `x-action-schemas` 同为生成产物。**本目录可能是旧版**：
   先 `GET /health` 比对回包里的 `contractDigest` / `actionCount` 与 `actions.json`，
   不一致时调用 `contract_sync` 刷新，再读文档（详见第七节）。

## 二、运行时调用（怎么"调得动"）

编辑器启动后，会在本机起一个**只绑 `127.0.0.1`** 的本地端点（不经过网络、不暴露给 LAN）。
默认地址：`http://127.0.0.1:18755/`。

| 路由 | 用途 |
| --- | --- |
| `POST /canvas-ops` | 执行一个 canvas_ops 动作（HTTP 原生接口，对应 OpenAPI 文档）。 |
| `POST /mcp` | MCP JSON-RPC 端点（initialize / tools/list / tools/call / ping），把 `actions.json` 登记的全部动作暴露为 MCP tools。 |
| `GET /health` | 存活探针（不依赖编辑器窗口是否打开），回 `contractDigest` / `actionCount` / **`serviceName`** / `port` / `baseUrl`；**同时动态回 `projectContext`**（`workDir` / `referenceDir` / `siteId` / `sceneId` / `contractDir` / `sceneFile` 的完整绝对路径，每次请求从 SQLite 现读）。连上后先按上一节校验身份。 |
| `GET /openapi.json` | 返回本目录的 OpenAPI 文档（含 `x-capabilities` / `x-action-schemas`）。 |

> **前置条件按动作分流**（`capabilities` 回包的 `executor` 字段）：
> - `executor: "rust"`（`capabilities` / `scene_read` / `stage_editor` / `audit_read` / `preview_open` /
>   `preview_screenshot` / `window_list` / `contract_sync`）**不需要编辑器窗口**，冷启动即可自助；
> - `executor: "frontend" | "orchestrated"` 需要 `/editor` 已打开并加载场景。先用
>   `scene_read {"detail":"list"}` 取 `sceneId`，再 `stage_editor {"sceneId":"..."}` 自助拉起，
>   然后 `overview` 确认 host 就绪。**不再需要用户手动开窗口。**
>
> 破坏性动作（`destructive: true`，如 `component_remove` / `view_remove` / `scene_reset` / `site_deploy`）必须带
> `args.confirm=true`；外部入口会自动先存检查点再执行，并写审计到 `{appData}/agent-api/audit.jsonl`。
>
> **检查点与恢复（snapshot & restore）**
>
> - 保留策略：检查点按来源分池滚动保留、各池独立计数 —— `agent` 池（写前快照与执行前快照）50 版、
>   `user` 池（手动存版）20 版、`anchor` 池（锚点）30 版；锚点不受其他池裁剪影响。锚点在发布成功与
>   用户显式保存时自动创建，亦可经 `checkpoint_save {pin:true}` 显式创建。
> - 即时撤销：每个写动作执行前系统自动创建写前快照，写动作回包携带 `undo: {checkpointId, label}`。
>   `scene_undo {}` 回滚最近一次写动作，`steps` 一次撤销多步（上限 10）；恢复前自动创建快照，撤销
>   本身可回退；回包不含 payload。
> - 指定版本恢复：`checkpoint_list` 检索版本 → `checkpoint_restore {id}`；`checkpoint_delete {id}`
>   清理锚点或误存版本。场景绑定工作目录时，全部快照同步镜像至 `snapshots/` 统一目录（见
>   `checkpoint_list` 回包 `snapshotDir`）；显式存版（user/anchor）前系统自动清理工作目录中的
>   可再生产物（node_modules / dist / .bak）。
> - 快照纪律：写前快照由系统在每个写动作执行前强制创建，调用方不得以磁盘空间等理由跳过、延迟或
>   停用；评估后续操作风险较高时，应在操作前显式创建锚点。
>
> **写动作必须定向窗口**：多个编辑器窗口并存时，frontend 写动作（`event_bind` / `api_set` /
> `component_update` 等）不带目标会被拒绝（`WC_CANVAS_TARGET_REQUIRED`，防跨站误写）。HTTP 入口把
> `window_list` 返回的 label 放在**请求体顶层 `target`** 字段；MCP 工具调用放在 `windowLabel` 参数。
> 单一窗口时可省略，但契约上始终携带 target 更稳妥。
>
> **落点核对纪律**：写动作回包带 `writtenViewId`、`component_list`（可传 `viewId` 列任意视图）回包带
> `listedViewId` —— 每次调用核对落点视图，是防跨视图误改的第一道检查。

### 调用示例

**HTTP（Custom GPT Action / curl / 任意 HTTP 客户端）**

```bash
# 存活探针
curl http://127.0.0.1:18755/health

# 取组件目录（先选型）
curl -s -X POST http://127.0.0.1:18755/canvas-ops \
  -H 'content-type: application/json' \
  -d '{"action":"component_catalog"}'

# 新增一个文本组件（几何键是 transform，不是 position；config 键须先过 component_schema）
curl -s -X POST http://127.0.0.1:18755/canvas-ops \
  -H 'content-type: application/json' \
  -d '{"action":"component_add","args":{"type":"text","name":"标题","transform":{"x":120,"y":80}}}'
```

<!-- GEN:component-numbering -->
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
<!-- /GEN:component-numbering -->

### 整卡链接：`card` / `feature-cards` / `article-list-card` 的四键契约

参考站的产品卡整张就是 `<a href>`。三型 card 组件共用与 `link-button` / `container`
逐字同名的四键，外部 Agent 掌握一次即可全站通用（写前先 `component_schema` / `field_state` 求显隐）：

| 键 | 位置 | 取值与语义 |
| --- | --- | --- |
| `link` | `card` 顶层；两个卡组的 `items[i]` | 空 = 整卡不可点（如实渲染为 `<div>`，不生成虚假 href）；`page` 填视图 id（如 `view_projects`），`url` 填完整 URL 或站内路径，`anchor` 填元素 id |
| `linkType` | 同上 | `page` 站内切视图 / `url` 外链 / `anchor` 页内滚动；缺省 `url` |
| `linkTarget` | 同上 | `_self` / `_blank`，仅 `url` 生效；`_blank` 必带 `rel=noopener noreferrer` |
| `sourceUrl` | 同上 | 反推溯源（属性面板恒隐藏）：目标视图缺失时发布端回退到此真实地址并打 `data-wc-missing-view` |

- 预览态 `page` 出 `href="#view_x"` + `data-view-link`（与 navbar / link-button 同一份运行时委托）；
  发布态解析成目标视图的 HTML 文件名；目标视图缺失且无 `sourceUrl` 时不产 `href="#"` 死链。
- `url` 走协议白名单：`http` / `https` / `mailto` / `tel` / `data` 与无 scheme 的相对路径、
  锚点、产物文件名放行；`javascript:` 等未知协议拒收，该卡退化为不可点 `<div>`。
- 两个卡组的 `items` 是 **JSON 字符串或数组**双形态；条目级链接用 `component_field_set`
  的逐项 path 写（与 `menuItems[1].href` 同款）。`linkType` / `linkTarget` / `sourceUrl`
  在 `link` 非空时才生效，写空链不会生成多余的 `<a>`。

### 事件链接：先定义、再绑定（`event_definition_*`）

事件的**定义侧**归网站（`SceneDSL.eventDefinitions[]`），**绑定侧**归组件实例（`EventBinding.definitionId`）。
同一条定义可被同一网站的多个组件实例 / 多个视图复用，绝不跨网站共享。

| 动作 | 用途 |
| --- | --- |
| `event_definition_list` | 列定义（含 `refCount` 引用计数） |
| `event_definition_add` | 建定义：`{definition:{name, triggerSource?, sourceEvent?, targetAction?, params?, actions?, condition?, throttle?, debounce?, dataTrigger?, thresholdTrigger?, timerTrigger?}}` |
| `event_definition_update` | 改定义（引用它的绑定下次触发即生效） |
| `event_definition_refs` | 定义↔绑定关联：给 `definitionId` 反查引用，给 `bindingId` 正查定义 |
| `event_definition_remove` | 删定义；仍被引用时默认拒绝（`WC_CANVAS_EVENT_DEFINITION_BOUNDED`），确需强删带 `confirm:true` |
| `event_bind` | 传 `{definitionId, sourceComponentId}` 即绑定；触发/动作字段从定义继承，绑定显式字段优先 |

- **作用域**：`event_bind` 的源组件必须在**当前活动视图**；换视图先 `view_switch`。
- **不需要目标组件的动作**（`switchView` / `navigate` / `navigateToScene` / `openDialog` /
  `setVariable` / `playSound` / `executeScript` / `showToast` / `callApi`）可以**不传
  `targetComponentId`**；其余动作（show/hide/setData/组件动作）必须是**另一个**真实组件。
- **纯跳转不绑事件**：`card` / `link-button` / `container` 已有声明式 `link/linkType`（见上节），
  同一组件叠加 `onClick→navigate` 会与 `<a href>` 双重触发。事件应保留给「跳转 + 复合行为」场景。
- **跨视图跳转用 `switchView`**（不是 `navigateToScene`；后者用于跨网站导航）。预览单页按 hash 切节，
  SPA / 多页发布按 `__WC_NAV_MAP` 解析，两端同一份运行时。

```bash
# 1) 建一条网站级定义：首页 Hero 点击切到产品页
curl -s -X POST http://127.0.0.1:18755/canvas-ops -H 'content-type: application/json' \
  -d '{"action":"event_definition_add","target":"main","args":{"definition":{"name":"Hero → 产品页","sourceEvent":"onClick","targetAction":"switchView","params":{"viewId":"view_projects"}}}}'

# 2) 绑定到具体组件实例（动作由定义提供，绑定只给源组件）
curl -s -X POST http://127.0.0.1:18755/canvas-ops -H 'content-type: application/json' \
  -d '{"action":"event_bind","target":"main","args":{"definitionId":"evt_def_xxx","sourceComponentId":"comp_hero"}}'

# 3) 删定义前先查引用（存在引用会被拒，不可强行删除）
curl -s -X POST http://127.0.0.1:18755/canvas-ops -H 'content-type: application/json' \
  -d '{"action":"event_definition_refs","args":{"definitionId":"evt_def_xxx"}}'
```

### API 链接：先分清站点性质，再谈 baseUrl

**站点性质（静态/动态）是 API 与事件能否正确配置的先决条件**：静态站没有后端，
配置 baseUrl 无效；动态站不配置 baseUrl，相对路径请求将无法命中。

| 场景 | 判据 / 做法 |
| --- | --- |
| 创建时声明 | `scene_create {siteMode:"static"/"dynamic"/"auto"}`（与编辑器「新建网站」对话框同一口径；auto/不传 = 按内容自动判定） |
| 冷启动判读 | `agent-api/project.json` 的 `scenes[]` 三件套：`siteMode`（原始声明）/ `effectiveSiteMode`（static/dynamic）/ `siteModeSource`（explicit/inferred）—— 不用等编辑器在线 |
| 编辑器在线 | `api_get` 回同一套 `effectiveSiteMode` + `siteModeSource` + `siteModeHint`（inferred 时提示 static ⇒ baseUrl 可留空 / dynamic ⇒ 必须配） |
| 事后改判 | `api_set {api:{siteMode:...}}`；或用户在「API 配置 → 站点模式」改 |

**对事件设置的约束**：静态站上 `callApi` 动作、data/threshold 数据触发没有任何数据通道，
**event_bind 闸门会直接拒绝**（报错里给出改判路径：`api_set {"api":{"siteMode":"dynamic"}}` +
`datasource_add`，或改绑交互触发）—— 静态站仅绑定交互触发（onClick 等）与 UI 类动作；需取数时应先把站点
判成 dynamic、建 `datasource_add {dataMode:"api"}`，再实施事件取数。

`siteMode=auto` 时 codegen 与 Agent API 用同一个推断函数：没有任何 API 数据源 / 接口绑定
就是纯静态站，`baseUrl` 留空即可；确需取数时再建 `datasource_add`（`dataMode:"api"`）并填
`apiPath`，或给组件填绝对 `apiUrl`。

### 组件嵌套：卡片里可以放按钮

`card` / `container` / `grid` / `columns` / `tabs` / `form-container` / `auth-guard`
是容器（`embeddable=true`）。参考站的产品卡里常有多枚 CTA：正确做法是把整卡链接写到
`card.link`，再把按钮作为**子组件**挂载至该卡，而非将全部按钮平铺为顶层兄弟组件。

| 判据 | 出处 |
| --- | --- |
| `nestable: true` | `component_catalog` 每个条目的标记 |
| `nesting.canNestChildren: true` | `component_schema {type}` 运行期回包 |
| `nesting` / `capabilities.embeddable` | `component-api.json` 静态契约（与运行期同一份裁决） |

```text
component_add { type:"link-button", parentId:"<卡片 id>",
                transform:{x:16,y:280,width:168,height:44},
                config:{ text:"在商店下载", link:"https://apps.microsoft.com/detail/...",
                         linkType:"url", linkTarget:"_blank" } }
```

- 子件 `transform` 的 `x/y` 相对**父组件内容盒左上角**；`children[]` 只排同胞顺序，无需手填。
- 编辑区由画布递归渲染，发布端由 codegen 读 `childrenByParent` 递归渲染；两端同源。
- 整卡设了 `link` 又嵌了自带链接的按钮时，发布端自动把整卡链接换成铺满卡片的空覆盖层 `<a>`，
  子件叠加其上 —— HTML 不允许 `<a>` 嵌套 `<a>`，否则浏览器会提前闭合外层。
- 若父组件 `nestable=false`，`component_add` 仍会成功但回 `parent-not-container` 警告：
  子件只在编辑区叠加，**预览/发布产物里不会出现**。不应将 `ok:true` 视为效果达成。
- `component_update` 明确拒收 `parentId`；重挂父级走 `component_reparent`（改父 + 坐标换算），或删除后重建。

### URL 拼写规则与结构化逐项写入（外部 Agent 必读）

`actions.json` 的每个参数现在带 `type` / `description` / 合法示例；下面两处是拼错代价最高的。
规则由 `shared/viewFile.ts::normalizeViewPath` 与 `canvasops/fieldPath.ts` 单一实现派生，
契约里写的是同一份口径（有回归测试活锁两者一致，不是手写第二套）。

**① `view_set_path {viewId, path}` —— 站内路径，不是完整 URL**

| 写法 | 结果 |
| --- | --- |
| `"/projects"`、`"/zh/about/"` | 采纳，归一为 `/projects`、`/zh/about`（裁尾斜杠） |
| `"projects"` | 自动补前导 `/` → `/projects` |
| `"/a//b?x=1#top"` | 剥 query/hash、合并重复 `/` → `/a/b` |
| `""` 或 `null` | 清除 path，产物文件名回到 `slugify(view.name)` 的 legacy 规则 |
| `"https://example.com/x"`、`"//host/x"`、`"/a/../b"`、`"a\\b"`、含控制字符 | 拒收 `WC_CANVAS_BAD_PATH`，本次不改动 |
| 与其他视图的 path 冲突 | 拒收 `WC_CANVAS_PATH_CONFLICT`；确需复用才带 `confirm:true` |

归一后的 path 决定**静态 HTML 文件名 / 脚手架路由 / 菜单 `data-href`** 三者同源，不应自行拼装文件名。
`linkType:"page"` 的链接值填**视图 id**（如 `view_projects`），不是 path —— 二者不可混用。

**② `component_field_set` —— 给整卡 / 菜单项设外链**

`component-api.json` 的 `navigation` facet 会明确告诉你链接写在哪：
`declarative.scope = "config" | "items[i]" | "menuItems[i]"`，并给出 `fieldPath` 与 `writeExample`。
运行期 `component_schema {type}` 的 `navigation` 同口径。三种落点词汇不同，**不可互换**：

| 组件 | scope | 键 | **动作** | args |
| --- | --- | --- | --- | --- |
| `card` / `link-button` / `container` | `config` | `link` + `linkType`（+ `linkTarget` / `sourceUrl`） | **`component_config_set`** | `{id, patch:{link:"https://…", linkType:"url", linkTarget:"_blank"}}` |
| `feature-cards` / `article-list-card` | `items[i]` | 同四键，但在 `items[]` 每条里 | **`component_field_set`** | `{id, field:"items", path:"0.link", value:"https://…"}` + 同条目 `{path:"0.linkType", value:"url"}` |
| `navbar-horizontal` / `sidebar-menu` | `menuItems[i]` | `href` + `linkType`（+ `sourceUrl` / `newTab`） | **`component_field_set`** | `{id, field:"menuItems", path:"0.href", value:"https://…"}` |

> **两个动作不可混用（经实测纠偏）**：`component_field_set` 的 `path` 是**必填**的，它只写结构化字段的某一项；
> 给 `card` 这类顶层标量链接写 `{field:"link"}` 不传 path，会被 `WC_CANVAS_BAD_ARGS` 明确拒绝。
> 顶层链接一律走 `component_config_set {id, patch:{...}}`，一次把 `link / linkType / linkTarget` 写齐。
> `navigation.declarative.writeExample.action` 会直接告诉你该用哪个。

`items` / `menuItems` 的存储形态可能是 JSON 字符串或数组，闸门按注册表原形态回写，不应自行反序列化整包。
`linkType:"url"` 走协议白名单（http / https / mailto / tel / data 与相对路径）；空链或未知协议
不会生成多余的 `<a>`，整卡如实退化为 `<div>`。

### 复刻参考站点前：先掌握全貌，再清理残留

> **参考项目是「源码目录」，不是一张静态 HTML**：`project.json.referenceDir` 指向只读源项目根。
> SvelteKit / Next / Vite 这类客户端渲染站点，预渲染 HTML 常常只有 CSS/JS 引用与导航链接，
> 商品数据、外链、详情页内容在 `src/` 源码与运行时 JS 里（例如 `src/lib/projects.ts` 里的商城链接）。
> 外部 Agent 应按目录读源文件（路由文件 / 数据模块 / 组件模板）再决定视图与链接；
> 仅抓取单个 `index.html` 会遗漏整站内容，尤其是「引导购买」这类业务目标链接。
> 反推作业目录里的 `site.ir.json` 只反映当时采集到的 DOM，**不能**当作参考项目的全貌。

外部智能体进入工作目录后的标准实施顺序（`capabilities` 回包的 `workflow` 也给出同一条链路；本清单是它的**路径②投影**——memory_read / reverse_inspect 属 reverse 主线前置步，手搭简化版省略，完整 12 步以 capabilities.workflow 为准）：

```text
1  capabilities                       获取动作、参数 schema、护栏标记
2  contract_sync                      把本目录契约同步至当前二进制版本
3  scene_read {"detail":"list"}       取 sceneId（无需编辑器窗口）
4  stage_editor {"sceneId":"..."}     自助拉起场景编辑器 host
5  design_guide                       设计规范速查 + 当前场景视图/画布现状（设计实施前必读）
6  scene_inspect                      实时整站全貌：所有视图 + 全字段组件/图层/事件 + digest
7  与参考项目比对 → scene_reset       清掉不符合的残留视图/画布/组件（必须 confirm:true）
8  canvas_get → canvas_set             布局前先定画布：width/height/background/fitMode（详见「布局前必读」章）
9  scene_inspect 复查 digest → 装配 → preview_open + preview_screenshot 像素验证
```

> **第 7 步的时机语义按装配路径定死（两份清单顺序差异的唯一来源）**：
> 本清单第 7 步在第 9 步装配**之前** = **路径②（旧场景手搭）的先清后搭**——残留旧视图会进
> preview.html 的 hash 合并页，污染像素对照与导航死链判定；走**路径①（reverse_apply 落库
> 新场景）**时 reset 在装配后清残留（capabilities.workflow 第 10 步即此顺序）。实施前先明确
> 所走路径，它决定 reset 的执行时机。

> **第 8 步不可跳过**：`width` 是所有组件绝对坐标的基准，装配完成后再改宽度等同于全站重排；
> `background` 有四类互斥配方，`fitMode` 决定预览页高度口径。
> `canvas_get` 一次回包给全（schema + 字段语义 + 背景配方），静态副本在 `actions.json`。
> 这一步在 `capabilities` 回包的 `workflow` 里同样是画布步。

> **视图与画布设计口径（全站复刻硬约束）**：
> ① 画布宽**全站统一 = 主视口 1440**——编辑区画布宽度不一致属于设计缺陷（`design_guide` 的 widthRule）；
> ② 画布高**按各视图内容自适应**——内容多高、内容少矮，高度不是全站一致；
> ③ 第一步是**规划视图清单**：站内划分几个视图、每个视图叫什么、承载什么信息（对照参考项目 siteMap 与导航）；
> ④ 视图间用 `linkType:'page'` + `href:'view_<slug>'` 关联，不制造孤岛、不遗留死链；
> ⑤ 组件对照参考项目信息块选型（`component_catalog`），父子挂载经 `component_reparent`，图层 `layer_*`，联动 `event_bind`。

> **复刻七阶段（`design_guide` 回包的 workflow 全文，不按阶段推进等同于盲目复刻）**：
> 阶段① 绑定+读记忆 → 阶段② 分析参考项目（`reverse_inspect` 的 `viewPlan` 直接给视图规划草案；每信息块实测坐标取 IR 的 `block.provenance.sourceRect`，不应目测估计）→ 阶段③ 规划视图清单并 `view_add` 建视图（推导法见 design_guide.views.derive）→ 阶段④ 定画布（宽统一/高自适应/背景色取自 reverse_inspect.backgrounds）→ 阶段⑤ 组件组合与布局（**结构期，不做联动**：区块 nav 置顶、footer 收尾、先骨架后细部、组合模式与图层组织见 design_guide.components）→ 阶段⑥ 联动与跳转、数据接线（**交互期**，结构全部完成之后才开始；跳转一律走视图，数据源/事件先查既有再新建，组件数据绑定指向全局数据源、不得写死在组件 config）→ 阶段⑦ 验收与修正回路（preview_screenshot 逐视图对照 → 用户反馈 → 按 design_guide.review.map 定位修正 → 再验证循环）。
> 每阶段完成 `memory_write` 记录进度；阶段③-⑤各自带「完成判据」（见 design_guide.workflow），判据不满足时不得进入下一阶段。

> **推进记忆（{workDir}/agent-memory/）**：第三方 Agent 做全站复刻是多轮对话逐步推进的，平台按日分档写入
> markdown 记忆（`agent-memory/YYYY-MM-DD.md`，append-only）。条目由平台盖戳（`## #序号 HH:MM:SS · tag`，
> 序号 = 当日推进频率），写入口只有 `memory_write {content, tag?}`、读入口 `memory_read {date?, latestOnly?}`，
> 路径白名单限定在目录一级（Agent API 无裸文件动作，属刻意设计）。
> **记忆由第三方 Agent 自行写入并负责**——平台绝不代写（平台无法代为表达「本轮完成内容与下一步计划」，
> 代写条目仅产生噪音）；每轮完成后自行调用 `memory_write` 记录：变更的视图/画布/组件、对照参考项目的
> 偏差结论、用户反馈、下一步计划。更换会话或隔日继续时，先 `memory_read {latestOnly:true}` 读取自身记忆再继续实施，
> 不应凭空重开。

> **确定性反推管线（全站复刻的机器通道）**：`reverse_inspect` / `reverse_from_dir` 仍在动作表里，
> 定位是「全站复刻的确定性采集通道」——`reverse_from_dir` 按**五步流程**分步执行：
> ① 动态取绑定：`referenceDir` 来自 `project.json`（绑定参考项目，只读源）；
> ② 采集：起 loopback 静态服务 + 隐藏窗口按视口采 DOM/样式，页级完成判定**只认主视口 1440**（次视口尽力采集、不阻塞）；
> ③ 主视口对账补采 + 统一画布：缺主视口的页 append 补采 1440；各视图**画布宽全站统一 = 1440，高度按各视图内容自适应**（内容多高、少矮——高度不是全站一致）；
> ④ 确定性管线（buildSiteIr → roleRules → materialize）：视图清单、视图间链接关联、主题、图片全部从源站事实推导；
> ⑤ 落盘回包：产物只落 `{workDir}/.webcraft/reverse/<jobId>/`，**不建场景、不写编辑器、不落库**（DB WRITE RULE）。
> 外部 Agent 不应将 `scene.draft.json` 视为「已装配完成的站点」—— 它只是草稿。
>
> **编排回包时机（实测注意事项，2026-11-19）**：`reverse_from_dir` 这类 orchestrated 动作的 HTTP 等待默认 30s，
> 编排超过 30s 时回 `WC_CANVAS_NO_EDITOR` 但**后台继续执行完毕**——判读以产物（LEDGER.md / fidelity.json）为准。
> 如需获取完整回包（含续采 warnings：「续采页面 X 采集失败」等），在 **POST body 顶层**传 `wait_secs`（秒）延长等待，
> 例如 `{"action":"reverse_from_dir","args":{...},"wait_secs":300}`；`args` 里的 `waitSecs` 是采集页级等待，二者不可混用。
>
> **链接闭环复查（预览前必做）**：`preview_open` 回包带 `placeholderViews`（反推 skipped 页的占位视图清单）
> 与 `placeholderHint`——非空说明存在「链接可达但内容为空」的断链页面，先续采补齐或手工搭建，再交付。
>
> **装配草稿只有两条合法入口，二选一**：① `reverse_apply {jobId}` 落库为可编辑场景（下方专节，
> 推荐优先执行该动作以获得可编辑的基础场景）；② 完全用 `canvas_ops` 按源码事实直接构建站点（本 README 的 8 步实施顺序）。
> `plan_apply` 是内部计划落点，不是反推草稿的装配入口，不得用它消费 `scene.draft.json`。
> 任务书已禁用更老的动作（`capture_start` / `emit_scene` / `analyze_block` / `submit_proposals` 等）。

> **只换映射、不重采**：盘上的 `blocks.map.json` 是作者文件，Mapper / 采集内核升级后**旧作业不会自动应用新规则**。
> 用 `reverse_remap {jobId}` 对已有作业重跑确定性管线：默认 `forceRuleRemap:true` —— 忽略陈旧映射、
> 按当前规则版重生成提案并重放闸门与物化；显式传 `false` 则按现有提案只重放（等价 `regen`）。
> 规则档覆盖落盘，LLM 作者档（`source=llm/mixed`）绝不回写。该动作不采集、不询问、不落库，
> 产物仍只落同一作业目录；`scene.draft.json` 依旧不是已装配站点。

> **要把草稿落成可编辑场景**：`reverse_apply {jobId, name?}` 是反推动作族里**唯一**触发 DB WRITE 的入口，
> 复用向导同一条 `parseSceneDraftJson` → `prepareImportedScene` → `createScene` 通道，把指定作业的
> `scene.draft.json` 落库为一个新场景（`createScene` 会把它设为活动场景；新场景继承当前活动场景的
> `boundSiteId` / `localWorkDir`）。产物缺失、草稿缺 `views`、落库异常一律回 `ok:false` + `howToContinue`，
> 绝不将空草稿包装为成功响应。**调用它即视为用户已授权这次落库**；落库后用 `scene_list` 查看 id、
> `scene_open {sceneId}` 切换至该场景、`overview` 核对装配。它仍只是「草稿 → 场景」，不等于已按参考站 1:1 装配完成。

> **来源标识（source）**：每个 `canvas_ops` 请求都带 `source`（`http` / `mcp` / `in-app` / `probe`），
> 写进 `canvas-ops-request` 的 payload，前端据此把「谁改了场景」落到检查点表与审计账（`audit.jsonl`）。
> 内置 AI 助手（in-app）与外部 Agent API（http/mcp）**共用同一份派发内核与同一份审计账**——
> 旧版只有外部动作有账、内置动作无记录，现已统一；`audit_read` 能查两条入口的全部改动。

> **两条入口的边界**：内置 AI 助手需要本机配置 provider / api_key，能力较低，是备用通道；
> 外部 Agent API 是主通道（应用启动即拉起，不依赖任何模型配置）。二者都只通过 `canvas_ops` 写编辑器，运行时互不依赖。
> 参考目录「只读硬闸」（`agent/run/tools.rs` 禁 terminal、收窄 file 可写根）**只约束内置 AI 反推台读源项目**；
> 外部 Agent **需要知道参考网站目录在哪**才能定位到准确路径：它从 `project.json` 的 `referenceDir`
> 或 `GET /health` 的 `projectContext.referenceDir` 获取绝对路径，但 `referenceDirReadOnly` 恒为 `true` ——
> 契约文件不落该目录、也不往里写任何东西。外部 Agent 通过 `canvas_ops` 修复 / 重建的始终是
> **本项目自己的工作目录**（`workDir`），两条路入口不同、互不干扰。

`scene_inspect` 读的是**编辑器内存态**（活动视图取实时 `state.components`，其余视图取各自资产），
`scene_read {detail:"full"}` 读的是 **SQLite 持久化真源**，两者用途不同，不可混用。
`scene_reset` 不传 `keepViewIds` 会新建一个空白视图并删除全部旧视图，适合从零复刻；
传 `keepViewIds` 则只删其余视图，`clearKeptComponents:true` 连保留页上的旧组件一起清。
发布产物 `preview.html` 会合并**所有视图**，所以不清理旧视图会直接污染预览像素。

**MCP（Claude Desktop / Cursor / 任意 MCP 客户端）**
- 支持 **MCP-over-HTTP** 的客户端：直接把 `http://127.0.0.1:18755/mcp` 配置为 MCP Server URL。
- **Claude Desktop（stdio-only）**：用本目录的 `mcp-stdio-bridge.mjs` 起桥，见下方「Claude Desktop 配置」。

### Claude Desktop 配置（stdio 桥）

`claude_desktop_config.json`：

```json
{
  "mcpServers": {
    "agent-api": {
      "command": "node",
      "args": ["/绝对路径/web-craft/agent-api/mcp-stdio-bridge.mjs"],
      "env": {}
    }
  }
}
```

若本地端点设了 `WEBCRAFT_AGENT_TOKEN`，在 `env` 里加 `"WEBCRAFT_AGENT_TOKEN": "你的token"`（桥会自动带上 `Authorization: Bearer`）。
改完重启 Claude Desktop 即可在工具列表看到 `agent-api` 的全部工具（每个动作一个，数量以 `actions.json` 为准）。

## 三、安全模型

- **仅 127.0.0.1**：端点只监听本机回环地址，**绝不绑定 `0.0.0.0`**，因此不会暴露到局域网。
- **来源边界（默认开启，写端点）**：`/canvas-ops` 与 `/mcp` 要求请求的 **Host 标识是本机地址**
  （`127.0.0.1` / `localhost` / `[::1]`，端口需与实际监听端口一致），**Origin 存在时其主机也必须是本机**。
  该边界防御的是 **DNS rebinding**：攻击者网页把一个自己控制的域名解析到 `127.0.0.1`，
  浏览器会按「同源」放行 —— 跨源限制与 `Sec-Fetch-Site` 对 rebinding **全部失效**，
  仅 Host 校验可阻断。本机开发者起在 `localhost:3000` 的调试页面访问本机端点**不受影响**
  （Origin 主机是本机即放行，端口不限）。
- **可选 token**：环境变量 `WEBCRAFT_AGENT_TOKEN` 非空时，`/canvas-ops` 与 `/mcp` 必须带
  `Authorization: Bearer <token>`；比较走**恒定时间**比较（不泄露前缀匹配进度）。
  `?token=<token>` 查询参数**默认不被接受** —— token 出现在 URL 中会进入浏览器历史、访问日志、
  shell history、Referer 头，泄露面比 header 大一个量级；确需手工 `curl` 调试可显式开
  `WEBCRAFT_AGENT_TOKEN_QUERY=1`。`/health`、`/openapi.json` 始终公开。
- **未配 token ≠ 无保护**：没配 token 时写端点**匿名可用**（保持开箱即用的默认体验），
  此时靠上面的**来源边界**兜底 —— 但本机任何进程均可访问该端口，**建议生产/多人机器上配 token**。
- **不改闸门语义**：所有请求仍过前端 `canvas_ops` 执行器闸门（键闸门 / 锁定拒写 / plan 批处理限制）。
  本地端点只是把"AI 工具调用"换成"网络调用"，**没有新增任何权限、没有直连 Rust 命令、没有代码执行**。
- **两条入口的护栏形态不同，但均需用户确认**：外部入口的 8 个破坏性动作必须带 `args.confirm=true`，
  执行前自动存检查点并写 `audit.jsonl`；内置 AI 助手把破坏性动作升到 `High` 风险，由编辑器权限卡确认，
  并写**同一份**审计流水。检查点的 `source` 会标出是 `agent-api` / `in-app-ai` / `probe` / `user`。
- **参考项目（只读源）的边界必须明确**：`agent/run/tools.rs` 对本软件**内置** AI 助手做了文件系统级
  硬闸（不暴露 `terminal` / `terminal_session`，`file` 工具可写根收窄到 `workspace/output`）。
  外部 Agent 是独立进程，**不受这套限制** —— 「只读源」对它只是契约约束，必须由调用方自行保证
  （例如把参考目录挂成只读卷 / 只提供只读 file 工具）。不可将内置通道的硬闸视为外部通道的保证。
- **查询当前端点的真实边界**：`GET /health` 会回 `authRequired` / `allowAnon` / `protection`
  （以可读形式描述当前启用的保护机制）—— 以服务端返回为准。
- **远程素材（`asset_import {urls:[…]}`）有 SSRF 防护**：只收 `http/https`；目标地址解析后
  **每一个 IP 都必须不是内网/环回/链路本地**（含云元数据地址 `169.254.169.254`），
  且**校验过的 IP 会被钉进连接**（防 DNS rebinding）；重定向逐跳重做 IP 校验、跳数封顶；
  单文件 20MB 上限。命中内网 ⇒ 该条目进入 `failed[]` 并如实带原因，不会静默跳过。
  远程素材只应指向**公网 CDN**。

## 四、端口与配置（环境变量）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `WEBCRAFT_AGENT_PORT` | `18755` | 本地端点端口；被占用时自动尝试 `+1 … +10`。 |
| `WEBCRAFT_AGENT_TOKEN` | 空（不鉴权） | 设了则要求 Bearer token（恒定时间比较）。 |
| `WEBCRAFT_AGENT_TOKEN_QUERY` | 空（关） | `1` = 额外接受 `?token=<token>` 查询参数。**token 出现在 URL 中会进入浏览器历史/访问日志/shell history** —— 仅本机调试用，共享机器上不建议开启。 |
| `WEBCRAFT_AGENT_ALLOW_ANON` | 空（关） | `1` = 显式降级为**免鉴权**（配了 token 也不校验）。**不会**放宽来源边界。 |
| `WEBCRAFT_AGENT_ALLOW_HOSTS` | 空 | 逗号分隔的额外 Host/Origin 主机名白名单（如 `agent.example.com`）—— 为本机反向代理 / 自定义域名场景提供例外通道。**配置后等同于让出这一层来源校验，请只填写自己控制的域名。** |

## 五、重新生成契约

```bash
npm run gen:api      # 等价于 GEN_API=1 vitest run src/editor/__test__/generateComponentApi.test.ts
```

该命令会基于组件注册表**实时**重建 `COMPONENT_API.md` / `component-api.json` / `component-brief.json` / `openapi.json` / `actions.json`，
因此与运行期编辑器的组件口径**零偏差**（`component-brief.json` 与全量 `component-api.json` 同源，不会出现口径分歧）。
生成器源码：`src/editor/apiSpec.ts`；
Rust 侧 `build.rs` 读取 `actions.json` / `component-brief.json` 编译成 `&'static str` 常量（动作名零硬编码、零漂移）。

## 六、编辑器全细节自描述与两端一致性（Phase 8）

外部 Agent 无需依赖猜测或仅读静态文件，`canvas_ops` 直接提供运行时事实：

| 动作 | 给什么 |
| --- | --- |
| `editor_introspect` | 169 个组件的**全量定义**（`configSchema` 全字段：分组 / 选项 / 取值范围 / 字段档位；`capabilities` 含 `draggable`；`events` / `actions` / `defaultChildren` / `requiresInteraction` / `dataSchema`）、49 种属性字段类型、完整事件与内置动作词表（含参数 schema）、链接类型与 `data-*` 委托属性、编辑器 UI 功能 ↔ API 动作覆盖矩阵（**如实标注无出口的缺口**）、发布端交互模块与两端同形契约测试清单。 |
| `parity_audit` | 对当前场景逐组件核对「编辑区 ↔ 预览/发布产物」交互一致性：交互保活、拖动能力、事件/动作、事件绑定引用的动作、菜单/树节点链接类型，输出 `covered` / `gap` 明细与验证步骤。 |

`detail` 分级取数，避免单次响应超出上下文容量：

```bash
curl -s -X POST http://127.0.0.1:18755/canvas-ops -H 'content-type: application/json' \
  -d '{"action":"editor_introspect","args":{"detail":"overview"}}'
curl -s -X POST http://127.0.0.1:18755/canvas-ops -H 'content-type: application/json' \
  -d '{"action":"editor_introspect","args":{"detail":"components","type":"navbar-horizontal"}}'
curl -s -X POST http://127.0.0.1:18755/canvas-ops -H 'content-type: application/json' \
  -d '{"action":"editor_introspect","args":{"detail":"full"}}'
curl -s -X POST http://127.0.0.1:18755/canvas-ops -H 'content-type: application/json' \
  -d '{"action":"parity_audit"}'
```

> 这两个动作**只读**，不改渲染器、不改 codegen、不改拖动实现。`parity_audit` 的 `method` 为
> `static-contract`：它核对注册表与已存在的发布端交互模块/契约测试清单，**不代表运行时验证**。
> 要保证「预览/发布与编辑区效果一样」，最后仍须 `preview_open` + `preview_screenshot`
> 逐区块比对，并在预览窗口里实测拖放、跳转、事件。
>
> **条件显隐不是静态契约能给的**：`hidden` 是函数，序列化时会被剥离，`component-api.json`
> 只保留 `hasHiddenCondition: true` 这个「此字段有条件」的纯数据标记。写 config 前必须用
> `field_state {type, config}`（或 `{id}`）在当前配置上求值，读 `activeKeys` / `inactiveKeys` /
> `inactive[].requires`。否则可能写出 `ok:true`、`droppedKeys:[]`，但预览毫无变化的无效键。
>
> **改了配置，如何确认产物实际生效**：`preview_dom` / `preview_computed` 与 `previewScene()` 走
> 同一条 codegen 链生成发布产物 HTML（不写盘、不开窗口、不改场景），返回 `htmlDigest`、
> DOM 节点、inline style、命中的 `<style>` 规则与注入变量。用
> `preview_computed {selector, keys:["color"]}` 可直接验证「改 `menuColor` → 产物 `color` 变了」；
> 比对两次 `htmlDigest` 可确认产物是否变化。两者 `method` 分别是 `static-html` /
> `static-html-cascade`，**不是 `window.getComputedStyle`**：不计算继承/特异性，也不反映加载后
> JS 动态改写的样式，这部分仍须 `preview_screenshot` 或预览窗口实测。
>
> **组件级动作（targetAction 的第二类取值）**：除系统内置动作外，`event_actions_doc` 的
> `componentActions` 列出「只对特定组件类型成立」的动作 —— 当前是
> `openModal` / `closeModal`（`content-modal`）、`openDrawer` / `closeDrawer`（`content-drawer`）、
> `switchTab`（`tabs`）。它们**必须**绑到支持该动作的组件上，绑错类型 `event_bind` 会明确拒绝；
> 参数 `modalId` / `drawerId` / `tabId` 是**条目 id**（取自该组件 `config.modals[]` / `config.tabs[]`，
> 见 doc 里 `params.source`），不是组件 id。`allActions` 给出完整词表（含动作序列 `binding.actions[]`
> 的合法取值）。这些动作在`action_invoke` 里也可即时直调（同样按目标组件类型裁决）。
>
> **不得虚构条目 id**：`event_actions_doc.componentActionTargets` 按当前场景里每个带组件动作的
> **实例**现算 `params[].values` —— 例如某个 `content-modal` 实例会给出它真实拥有的
> `["modal-1"]` 而非让 Agent 推断。`editor_introspect {detail:'events'}` 也带同一份数据。
> 只覆盖活动视图（切页后 `view_switch` 再查一次）；`values: null` = 该参数不可枚举，
> `values: []` = 这个实例确实没有条目。注意 `config.modals` / `config.tabs` 存的是 **JSON 字符串**，
> 直接当数组读会得到空列表。
> `content-panel` 的面板切换**暂不在词表**：编辑区与发布端的面板 DOM 结构异形，列入词表会成为虚假控件。
>
> 覆盖矩阵里 `api: []` 的项**仍是真缺口**，不是省略；外部 Agent 不应假定可以驱动它们。
> 当前真缺口是：画布缩放/网格吸附、多选/框选/右键菜单、站点与场景的绑定向导、
> transform 断点覆盖读侧、主题预设列表、场景写侧导入、断点切换、多窗口只读、
> `content-panel` 的面板切换（两端 DOM 结构异形，列入词表会形成虚假控件），
> 以及浏览器级真 `getComputedStyle`。
>
> **已补齐，不应再视为缺口**：撤销/重做（`editor_undo` / `editor_redo`）、复制/克隆
> （`component_duplicate`）、断点写入基准（`component_update` / `component_align` 的 `breakpoint`）、
> 字段有效性（`field_state`）、逐项链接写入（`component_field_set` 改 `menuItems[1].href` /
> `linkType`，存储形态与属性面板一致）、发布上线闭环（`site_list` / `site_deploy_check` /
> `deployment_list` / `site_deploy`）、组件级动作（`event_actions_doc.componentActions` +
> `componentActionTargets` 实例级候选值 + `event_bind` / `action_invoke` 按目标类型放行）、
> 压缩构建下 `field_state.requires` 的依赖键提取（动态读 hidden 形参名）。
> `site_deploy` 是破坏性动作，必须带 `confirm:true`；它**只上传现成 dist，不重新构建**
> ——场景改动后需先用编辑器发布/预览刷新产物，否则会把旧 dist 发上线。

## 七、版本与一致性

- `component-api.json` 的 `meta.specVersion` 标记说明书版本（当前 `1.1.0`）；`stats` 给出
  组件/分类/动作/字段类型计数；`meta.generatedAt` 是**真实生成时间**（只有测试里为保持
  确定性才固定成 `FIXED-FOR-TEST`）。
- `meta.contractDigest` 对契约语义内容（动作表 / 组件 schema / 字段类型 / 数据模型 / 断点）
  取稳定哈希，**不含生成时间**。`actions.json` → `contractDigest`、`openapi.json` →
  `x-contract-digest` 同值；Rust `build.rs` 把它编译进二进制。**先 `GET /health` 读
  `contractDigest` 与 `actionCount`，和本目录 `actions.json` 比对**：不一致就说明手上这份
  契约不对应当前运行的编辑器，须调 `contract_sync` 刷新（其回包也带 `contractDigest`）。
- 契约测试会在「执行器新增/删除动作」或「`PLAN_FORBIDDEN` 禁用集变动」时让 CI 变红，
  确保本目录不会静默过期。
