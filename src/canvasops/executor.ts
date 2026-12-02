/**
 * canvasops/executor —— AI ↔ 画布组件级操作的纯执行器（M12）。
 *
 * 设计（与 reverse/pipeline/runPipeline 同一注入思想）：
 * - 本文件**零编辑器运行时依赖**：editorStore / componentRegistry 由 host 注入，
 *   因此可进 node 直渲 harness、可脱离 Tauri 单测；
 * - Rust `canvas_ops` 工具只负责"发请求 + 等回包"；语义裁决全在这里：
 *   1. 动作词表外一律 WC_CANVAS_BAD_ACTION（Rust 已拦一道，这里防御性双保险）；
 *   2. config 键闸门 = 注册表 defaultConfig ∪ configSchema 的键并集，
 *      越界键**丢弃并如实上报 droppedKeys**（与反推闸门同思想：宁缺勿假，绝不静默接受）；
 *   3. transform 只认 x/y/width/height/rotation 数值；
 *   4. 写操作经注入的 ctx 落到 editorStore 既有 action（自带 pushHistory → 可撤销；
 *      markDirty → 保存永远是用户动作）——本模块与 host 都不触碰数据库/磁盘；
 *   5. 锁定的组件拒绝写（locked = 用户明确要求不可改动）。
 */

import { CAPABILITY_ORDER, PLAN_FORBIDDEN_ACTIONS } from "./capabilities";
import { BREAKPOINTS, type BreakpointId } from "../types/editor";
import {
  computeLayout,
  detectLayoutOverflow,
  layoutFromConfig,
  LAYOUT_CONFIG_KEYS,
  normalizeLayout,
} from "../editor/data/layoutModel";
import { judgeFieldValue } from "../editor/data/fieldValueGate";
import { resolveComponentConfig } from "../editor/data/resolveComponentConfig";
import { parseFieldPath, setAtPath } from "./fieldPath";
import { parseStructuredField, serializeStructuredField } from "../editor/data/structuredFieldCodec";
import { navigationOf, type NavigationFacet, type NavSchemaField } from "../editor/data/navigationContract";
import { nestingOf } from "../editor/data/nestingContract";
import {
  BG_TYPES,
  CANVAS_MAX_H,
  CANVAS_MIN_H,
  CANVAS_TOP_KEYS,
  FIT_MODES,
  buildCanvasGetPayload,
} from "./canvasContract";

export interface OpsRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 组件的执行器视角形状（SceneComponent 的结构子集，避免 import 编辑器类型造成耦合） */
export interface OpsComponent {
  id: string;
  type: string;
  name: string;
  transform: OpsRect & { rotation?: number; scale?: { x: number; y: number } };
  layerId: string;
  parentId?: string | null;
  children?: string[];
  visible?: boolean;
  locked?: boolean;
  zIndex?: number;
  config: Record<string, unknown>;
  /**
   * Read-only effective config view. `config` stays raw on purpose; agents that
   * need to know what the canvas / published output actually uses read this.
   */
  resolvedConfig?: Record<string, unknown>;
  /**
   * 件级样式（刀 93 起可读可写）。两端消费点：画布
   * `editor/utils/componentCanvasStyle.ts` 与产物端 `codegen/layout.ts componentWrapperStyle`。
   */
  style?: Record<string, unknown>;
  /**
   * 件级数据绑定（刀 93 起可读可写）。消费点在**产物端**运行时取数脚本
   * （`codegen/scaffold/{components,data}.ts`）；画布不预取实时数据，回包会点名这件事。
   */
  bindings?: Record<string, unknown>[];
  /** 断点覆盖（tablet/mobile）。style 半边刀 93 起可写；transform 半边自 P0-3 起经 args.responsiveOverrides 可写 */
  responsiveOverrides?: Record<string, { transform?: Record<string, unknown>; style?: Record<string, unknown> }>;
}

/** 面板字段的执行器视角（结构化写入需要知道字段类型与树形态配置） */
export interface OpsConfigField {
  key: string;
  label?: string;
  type?: string;
  /**
   * select 的静态候选与数值边界（2026-11-19 · 值级校验）。
   * 宿主 realCtx.registryDef 从真实 ConfigField 透传；
   * editable / dynamicOptions（候选运行时计算）字段只透传布尔位，闸门对它们放行。
   */
  options?: Array<{ value: unknown; label?: unknown }>;
  min?: number;
  max?: number;
  editable?: boolean;
  dynamicOptions?: boolean;
  /**
   * 该面板字段**实际写进 config 的键**（层 1）。
   * 普通字段 = 字段名自己；复合字段（面板写配对键）= 配对键数组。
   */
  writes?: string[];
  /** 该字段名是虚拟键（面板不写它、也没有消费点读它）—— 不许当 config 键写 */
  virtual?: boolean;
  /** 树字段的写回形态（串 / 真数组 / 单根对象）—— 结构化写入要照它保持原形态 */
  treeConfig?: { labelKey?: string; childrenKey?: string; emitParsed?: boolean; singleRoot?: boolean };
  /**
   * `list-editor` 条目字段（2026-11-14 黑盒复检补透传；2026-11-20 升级为递归全形态）。
   * 宿主 `realCtx.registryDef` 必须把它带过来，否则 `component_schema.navigation`
   * 看不到 `items[].link/linkType`，会与静态 `component-api.json` 漂移（两份契约同口径）；
   * 2026-11-20 起嵌套 itemFields 完整递归（site-footer 列×行 + 行级 icon），
   * component_schema 回包可展开任意深度 —— 外部 Agent 写嵌套值不再靠猜。
   */
  itemFields?: OpsConfigField[];
}

/** 注册表的执行器视角（宿主从 componentRegistry.get 映射：只暴露闸门需要的字段） */
export interface OpsRegistryDef {
  type: string;
  name?: string;
  defaultConfig?: Record<string, unknown>;
  configSchema?: OpsConfigField[];
  /**
   * 展开后的可写 config 键全集（2026-11-10 · 全量打通 · 层 1）。
   *
   * = defaultConfig ∪ configSchema[].key ∪ **复合字段的配对键** ∪ **chartMap* 硬编码键**。
   * 后两类在注册表里**没有任何声明**（它们由字段自身的 `pairKeys/seriesKeys/matrixKeys`
   * 与图表形状表推导出来），只看 `defaultConfig ∪ configSchema[].key` 会漏 ——
   * 漏掉的后果是「面板能写、Agent 写不进」。
   *
   * 宿主侧由 `editor/data/configKeySurface` 计算；缺省时本执行器回落到旧口径
   * （defaultConfig ∪ configSchema[].key），保证 fake ctx / 旧宿主不受影响。
   */
  configKeys?: string[];
  /**
   * 组件能力位。2026-11-16 黑盒复检：`embeddable` 是「能否当父容器」的唯一真源
   * （画布 hitTestContainer、发布端 childrenByParent、Agent API nesting facet 共用）。
   * 宿主必须透传，缺省 = 不知道，不许猜。
   */
  capabilities?: { embeddable?: boolean } | null;
  /**
   * 后端依赖声明（siteMode=static 的组件闸门真源，editor/data/backendRequirement 同口径）。
   * 宿主必须从注册表透传；缺省 = 纯前端组件，任何站点模式都可用。
   */
  backendRequirement?: "auth" | "submit-endpoint" | "api-data";
}

/**
 * Phase 9 · `field_state` 回包：`hidden` 条件在编辑器进程内求值后的**纯数据**结果。
 * 函数体不导出（不泄漏源码），外部 Agent 只拿到「当前 config 下哪些键有效」。
 */
export interface FieldStateResult {
  type: string;
  /** 本次求值依据的 config（defaultConfig 打底 + 传入覆盖） */
  config: Record<string, unknown>;
  /** 当前有效、写了会进产物的 config 键 */
  activeKeys: string[];
  /** 当前被 hidden 屏蔽、写了也不会生效的 config 键 */
  inactiveKeys: string[];
  /** 每个被屏蔽字段依赖的开关键名（只给键名，不给函数体） */
  inactive: Array<{ key: string; requires: string[] }>;
  /** 该组件带 hidden 条件的字段总数 */
  conditionalFieldCount: number;
  /** hidden 求值抛错等无法判定的诚实记录 */
  unresolved: string[];
}

/** 宿主注入的执行面：真实宿主接 editorStore；测试给内存 fake */
export interface OpsCtx {
  /** 编辑器是否已加载场景（false → 执行器直接回 WC_CANVAS_NO_SCENE） */
  isReady(): boolean;
  /** 场景概览事实（名称/视图列表/画布尺寸等，原样进 overview 返回） */
  sceneMeta(): Record<string, unknown>;
  /**
   * 列组件。缺省 / 当前视图 → 活动视图实时组件；传 viewId → 该视图的组件
   * （跨视图读取，消除盲区）。视图不存在返回 []（存在性由调用方用 sceneMeta().views 校验）。
   */
  listComponents(viewId?: string): OpsComponent[];
  /** 单件读取（活动视图内）；不存在返回 undefined —— 写动作全部先过它做存在性与锁定判定 */
  getComponent(id: string): OpsComponent | undefined;
  /** 活动视图的图层/编组节点快照（第四十八轮 · 刀 47C：layer_tree 的原料，host 从 state.layers 现取） */
  layers(): OpsLayer[];
  registryGet(type: string): OpsRegistryDef | undefined;
  /**
   * Phase 9 · 用注册表真实的 `hidden` 条件对当前 config 求值。
   * 可选：fake ctx 不提供时 `field_state` 如实报 WC_CANVAS_NO_FIELD_STATE，不假装知道。
   */
  fieldStateOf?(type: string, config: Record<string, unknown>): FieldStateResult | undefined;
  /** 写操作：落 editorStore 既有 action（自带 history + dirty） */
  addComponent(
    type: string,
    opts: { position?: { x: number; y: number }; parentId?: string | null; layerId?: string },
  ): OpsComponent | null;
  /** 克隆一个组件（含子树），复用 store 原生 duplicateComponent（自动偏移 + 入撤销栈）。返回新组件；不存在返回 null */
  duplicateComponent(id: string): OpsComponent | null;
  /** 撤销上一步（快照级回退 components/layers/canvasConfig），与编辑器 Ctrl+Z 同形 */
  undo(): void;
  /** 重做被撤销的一步，与编辑器 Ctrl+Y 同形 */
  redo(): void;
  /** 是否还能撤销（historyIndex >= 0） */
  canUndo(): boolean;
  /** 是否还能重做（historyIndex < history.length - 1） */
  canRedo(): boolean;
  updateComponent(id: string, patch: Partial<OpsComponent>): void;
  /**
   * 组件重挂父级（component_reparent 专用手）。坐标换算由执行器算好，这里只忠实落盘：
   * parentId + layerId 继承 + 基线 x/y + 新旧父 children 双向维护，**一次调用 = 一格撤销账**。
   * 为什么不并入上方的 updateComponent：该入口刻意只受理 4 个标量（name/visible/locked/zIndex），
   * 混入 parentId/children/layerId 等于拆除"改父必须走语义化 action"的护栏。
   * 可选：老 fake ctx 未实现时执行器如实报 WC_CANVAS_NO_REPARENT，不假装写成功。
   * false = 组件不存在（零副作用）。
   */
  reparentComponent?(payload: {
    id: string;
    parentId: string | null;
    layerId?: string | null;
    x: number;
    y: number;
  }): boolean;
  mergeConfig(id: string, config: Record<string, unknown>): void;
  /**
   * config 的**增删**（层 2）：`set` 里的键写入，`remove` 里的键**删掉**。
   *
   * 为什么不能只靠 mergeConfig：它只有 merge 语义，删不掉键 ——
   * 而「删键」是外部 Agent 的真实需求（取消绑定、清遗留字段）。
   */
  patchConfig(id: string, patch: { set?: Record<string, unknown>; remove?: string[] }): void;
  /**
   * 写几何。`bp` 省略 = 落在编辑器**当前活动断点**（desktop 写基线 transform，
   * tablet/mobile 写 responsiveOverrides[bp].transform）；显式给 `bp` = 无视当前活动断点，
   * 强制写那个基准（2026-11-10 · P2-9：外部 Agent 要改桌面几何时，用户可能正停在 tablet 断点）。
   */
  mergeTransform(
    id: string,
    t: Partial<OpsRect & { rotation: number; scale?: { x: number; y: number } }>,
    bp?: "desktop" | "tablet" | "mobile",
  ): void;
  removeComponent(id: string): void;

  // —— 第六十七轮 · 刀 93：件级样式与件级数据绑定 ——
  /**
   * 写件级样式。`bp="desktop"` 落 `comp.style`；`tablet/mobile` 落
   * `comp.responsiveOverrides[bp].style`（只存与基线不同的键，由执行器算好后整包交来）。
   * `style=null` = 该落点已无内容 ⇒ host 负责清掉字段（不留空对象）。
   * **一次调用 = 一格撤销账**（走 store `updateComponent`，它先 pushHistory 再写，before 是真 before）。
   * false = 组件不存在。
   */
  patchComponentStyle(id: string, bp: "desktop" | "tablet" | "mobile", style: Record<string, unknown> | null): boolean;
  /** 写件级绑定整包（执行器已算好最终数组）；空数组 ⇒ host 清掉字段。false = 组件不存在 */
  patchComponentBindings(id: string, bindings: Record<string, unknown>[] | null): boolean;
  /**
   * 写件级断点 transform 覆盖（P0-3）。`bp` 只接受 tablet/mobile（desktop 几何走 mergeTransform）。
   * `transform` 为该断点的 transform 覆盖整包（与基线不同的值）；空对象 ⇒ 清掉该断点 transform 覆盖（保留 style 半边）。
   * 一次调用 = 一格撤销账（走 store `updateComponent`，先 pushHistory 再写）。false = 组件不存在。
   */
  patchComponentTransformOverride(id: string, bp: "tablet" | "mobile", transform: Record<string, number>): boolean;

  // —— 第四十四轮 · 刀 47A：画布与站点主题 ——
  /** 当前画布配置（只读快照，进 canvas_get / overview） */
  canvasConfig(): Record<string, unknown>;
  /** 落 editorStore.setCanvasConfig（store 侧深合并 background/padding/metadata，可只传子块） */
  setCanvasConfig(patch: Record<string, unknown>): void;
  /** 当前站点主题；null = 主题未开启 */
  theme(): Record<string, unknown> | null;
  /** 整包设主题（主题未开启时**必须**走这个口，见 executeCanvasOps 的 theme_set） */
  setSceneTheme(theme: Record<string, unknown> | null): void;
  /** 分组局部更新（仅在主题已开启时有效） */
  updateTheme(patch: Record<string, Record<string, unknown>>): void;

  // —— 第四十四轮 · 刀 47B：视图 / 全局 API / 数据源 ——
  views(): OpsView[];
  /**
   * Phase 7：实时整站全貌（含**所有**视图的全字段组件/图层/事件，不是活动视图摘要，
   * 也不是 SQLite 持久化快照）。刻意做成可选：老宿主与测试里的 fake ctx 没实现时，
   * scene_inspect 会如实标 degraded 而不是假装拿到了全貌。
   */
  inspectViews?(): OpsInspection;
  /** Phase 8：编辑器全量自描述（注册表 / 事件 / 链接 / 覆盖度 / 两端事实）。 */
  editorFacts?(): EditorFacts;
  /** 新建视图并切过去；返回新视图 id（store 侧 `addView` 会**清空历史栈**） */
  addView(name: string): string | null;
  removeView(viewId: string): void;
  /** false = 视图不存在（执行器先校验存在性，不让它静默失败） */
  switchView(viewId: string): boolean;
  renameView(viewId: string, name: string): void;
  setViewPath(viewId: string, path: string | null): void;
  apiConfig(): Record<string, unknown>;
  setApiConfig(patch: Record<string, unknown>): void;
  dataSources(): Record<string, unknown>[];
  addDataSource(cfg: Record<string, unknown>): Record<string, unknown> | null;
  updateDataSource(id: string, patch: Record<string, unknown>): boolean;
  removeDataSource(id: string): boolean;
  /**
   * 站点级事件定义（「先定义、再绑定」的定义侧，网站级资产，不跨网站）。
   * 绑定侧 `EventBinding.definitionId` 引用这里的 id；同一网站内可被多个
   * 组件实例 / 多个视图复用。
   */
  eventDefinitions(): Record<string, unknown>[];
  addEventDefinition(cfg: Record<string, unknown>): Record<string, unknown> | null;
  updateEventDefinition(id: string, patch: Record<string, unknown>): boolean;
  removeEventDefinition(id: string): boolean;
  /**
   * 全站范围的事件绑定（活动视图取 store 活态，其余视图取 views[i]）。
   * 定义 → 绑定的反查（event_definition_refs / 删定义前的引用检查）用它，
   * 绝不只看当前活动视图 —— 否则会漏掉其它视图里的引用并静默造出悬空绑定。
   */
  allEventBindings(): Array<{ viewId: string | null; viewName: string | null; binding: Record<string, unknown> }>;

  // —— 第四十四轮 · 刀 48：批量事务的回滚基座 ——
  /** 内存回滚点（不入库）：每次 plan.apply 创建一次，失败时整批回到该时刻 */
  captureRaw(): string;
  /** 回到 captureRaw 的那一瞬间；解析不了必须抛错，由 plan 如实上报"回滚失败" */
  rollback(raw: string): void;

  /** 组件目录（host 从注册表生成并缓存；AI 的可用组件清单视图） */
  catalog(): CatalogEntry[];

  // —— 第四十四轮 · 刀 50：事件绑定与组件 API 调用 ——
  /** 当前活动视图的事件绑定（含数据/阈值/定时触发配置） */
  eventBindings(): Record<string, unknown>[];
  addEventBinding(config: Record<string, unknown>): Record<string, unknown> | null;
  updateEventBinding(id: string, patch: Record<string, unknown>): void;
  removeEventBinding(id: string): void;

  // —— 第五十一轮 · 刀 47D：图层写侧（装配层级的写入入口，全部落 editorStore 既有 action）——
  /** 新建层/分组；parentId 已由执行器校验过存在性。返回 null = store 侧没建成（执行器如实报错） */
  addLayer(kind: LayerKind, name: string | null, parentId: string | null): OpsLayer | null;
  /** 局部改层（name/visible/locked/opacity）。false = 层不存在，执行器不猜"大概改成了" */
  updateLayer(id: string, patch: LayerPatch): boolean;
  /** 改父级与/或排序；order 省略 = 由 store 排到同层末尾。false = 层不存在 */
  moveLayer(id: string, parentId: string | null, order?: number): boolean;
  /** 删层（store 侧连带删掉子层及其组件；调用前的计数闸门是执行器的职责）。false = 不存在或被拒 */
  removeLayer(id: string): boolean;
  /** 把组件挪到另一个渲染层。false = 组件不存在 */
  moveComponentToLayer(componentId: string, layerId: string): boolean;

  // —— 第五十五轮 · 刀 64：批量几何的撤销边界 ——
  /**
   * 在**一批**写入执行之前建立撤销边界（host 落 editorStore 既有 pushHistory，不新增 store 动作）。
   *
   * 为什么必须有它（本轮实测结论，不得随意删除）：几何写入走 `mergeTransform` →
   * `updateComponentTransform`（components.ts:157-181）是**先写、去抖 400ms 后才 pushHistory**，
   * 而 pushHistory 把"当前态"同时写进 before/after（history.ts:65-80）——于是那格撤销栈存的是
   * **改完之后**的样子，Ctrl+Z 按下去什么也不会退（与台账已记的 updateComponentConfig「撤销丢步」同型）。
   * 先在这里显式建立边界，before 才是"执行之前"的几何；去抖那格空栈是编辑器既有行为，本动作不掩盖、如实写进 warnings。
   */
  pushHistoryBoundary(reason: string): void;

  /** 可编辑场景清单（= 编辑器所在账号下的站点场景，用于 scene_list 与切场前的对齐） */
  scenes(): OpsSceneBrief[];

  /** 调用组件自己声明的动作（registry `actionHandlers`）；动作不存在时返回可读错误 */
}

/** 场景摘要：AI 用它决定"该打开哪一个来装配" */
export interface OpsSceneBrief {
  id: string;
  name: string;
  status: string;
  viewCount: number;
  componentCount: number;
  boundSiteId: string | null;
  localWorkdir: string | null;
  active: boolean;
}

/** 视图摘要（path 一并回显：反推多页站靠它把产物链 slug 归一） */
export interface OpsView {
  id: string;
  name: string;
  path?: string | null;
  icon?: string | null;
  componentCount: number;
  active: boolean;
}

/**
 * Phase 7：外部智能体「完整掌握整个画布」的读侧形状。
 *
 * 与 scene_read（Rust 读 SQLite）分工：那个是**持久化真源**，这个读的是
 * 编辑器**内存态**——活动视图那份活的组件在 state.components，其余视图在
 * state.views[i]，两者在 switchView 时才互相回写，所以必须分叉取，不能只读一边。
 */
export interface OpsInspectionView {
  id: string;
  name: string;
  path: string | null;
  icon: string | null;
  active: boolean;
  components: OpsComponent[];
  layers: OpsLayer[];
  eventBindings: Record<string, unknown>[];
  canvasConfig: Record<string, unknown> | null;
  viewport: Record<string, unknown> | null;
}

export interface OpsInspection {
  views: OpsInspectionView[];
  globals: {
    theme: Record<string, unknown> | null;
    apiConfig: Record<string, unknown>;
    dataSources: Record<string, unknown>[];
    /** 站点级事件定义（与 dataSources 同构的网站级资产） */
    eventDefinitions: Record<string, unknown>[];
    canvasConfig: Record<string, unknown>;
    activeBreakpoint: string | null;
    /** 全局组件（SceneDSL.globalComponents）。站点性质推断要扫它 —— 漏了会让
     * api_get 与编辑器面板对同一场景给出不同的 static/dynamic 答案。可选：老宿主缺省。 */
    globalComponents?: Record<string, unknown>[];
  };
}

/**
 * Phase 8：编辑器全量自描述。`realCtx` 从组件注册表 + apiSpec 的
 * `serializeComponent()` + 事件/链接真源组装；执行器本身保持零编辑器依赖。
 * 组件定义刻意用 `Record<string, unknown>`：序列化形状由 apiSpec 单一真源决定，
 * 在这里再定义一遍接口就是第二事实源。
 */
export interface EditorFacts {
  components: Array<Record<string, unknown>>;
  fieldTypes: Array<Record<string, unknown>>;
  events: Record<string, unknown>;
  actions: Array<Record<string, unknown>>;
  links: Record<string, unknown>;
  coverage: ReadonlyArray<{ feature: string; api: readonly string[]; note: string }>;
  parity: {
    publishedModules: readonly string[];
    contracts: readonly string[];
    linkDataAttrs: readonly string[];
  };
  sources: Record<string, string>;
}

/**
 * 图层/编组节点的窄快照（刀 47C）。只带装配判断需要的字段：
 * expanded 这类纯 UI 态不进回包；metadata/blendMode 等**渲染端无消费点**的死键
 * 既不进回包也不接受写入（刀 61 起由闸门显式拒收并说明理由，不再静默丢）。
 */
export interface OpsLayer {
  id: string;
  name: string;
  type: "layer" | "group";
  /** 历史场景里存在**缺这个字段**的层（flattenLayerTree 的同类历史问题）：类型上如实可选，裁决按根层处理 */
  parentId?: string | null;
  children: string[];
  order: number;
  visible: boolean;
  locked: boolean;
  opacity: number;
  /** 图层面板的图标色（LayerItem.tsx:112 唯一消费点：面板显示，画布与产物不读）。刀 61 起可写可读回 */
  color?: string;
  isDefault?: boolean;
  isBackground?: boolean;
}

/**
 * 层的两种身份（刀 47D，取自编辑器事实，不是我的分类偏好）：
 * - `layer` 会进画布渲染（`useCanvasScene.ts:18` 把图层树摊平后 `filter(type === "layer")`）；
 * - `group` 只在图层面板里做组织，**组件挂进 group 等于挂进不渲染的容器 = 画布上消失**。
 * 因此挪组件的目标层只许 layer，见 component_move_to_layer 的闸门。
 */
export type LayerKind = "layer" | "group";

/** layer_update 能改的字段（刻意不含 type：层↔分组互转会连带动渲染筛选，不是"改个属性"）。
 *  color 是刀 61 实测后唯一放开的第 5 键：它有真实消费点（图层面板图标色）。
 *  blendMode/isBackground/background/metadata 是**死键**——面板存得下，但编辑器画布与发布产物零消费点，
 *  放开等于让 AI 写一个"回包 applied、屏幕不会变"的字段，闸门对它们显式拒收（见 DEAD_LAYER_KEYS）。 */
export type LayerPatch = Partial<Pick<OpsLayer, "name" | "visible" | "locked" | "opacity" | "color">>;

/** 存得下、但渲染端没人读的死键（第五十二轮全仓 grep 实测）：拒收理由必须说"写了画面不变"，而不是"不认识" */
export const DEAD_LAYER_KEYS: Record<string, string> = {
  blendMode: "图层面板有这个下拉，但画布渲染与发布产物都不读它 —— 写了屏幕与产物都不会变。这是拒绝死字段，不是遗漏",
  isBackground: "背景层目前只是图层面板徽标：编辑器画布与发布产物都不按它渲染（实测 engine.ts 层 div 只带 opacity）—— 写了画面不会变",
  background: "层上的 background 负载同样没有渲染消费点。要设**画布整体背景**用 canvas_set {canvas:{background}}，那条链两端都真实生效",
  metadata: "层的 metadata 全仓零消费点（面板不显示、画布与产物不读）—— 写了没有任何可见效果",
};

/** 产物链的路径唯一净化器（编辑期与发布期共用同一规则，杜绝"存得住、链不上"） */
import { normalizeViewPath } from "../shared/viewFile";
import { normalizeResponseMapping } from "../shared/responseMapping";
import { completeTheme, missingThemeTokens } from "../shared/themeComplete";
/** 刀 93：CSS 单位判据与件级样式闸门共用一把尺（写侧要按它判"覆盖是否与基线同值"） */
import { formatCSSValue } from "../shared/cssValue";
import { catalogCategories, FIELD_TYPE_DOCS, filterCatalog, type CatalogEntry } from "./registryCatalog";
/** 事件与动作的词表/参数 schema 直接取自编辑器注册表本体 —— 复制一份就是第二事实源，必然漂移 */
import { BUILTIN_ACTIONS, COMPONENT_ACTIONS, DEFAULT_EVENTS, DATA_DRIVEN_EVENTS, TRIGGER_SOURCE_IDS, IMPLEMENTED_TRIGGER_SOURCE_IDS, STATE_TRIGGER_UNIMPLEMENTED_NOTE, componentActionByName, componentActionsForType, componentTypesWithExtraEvents, eventMatrixForType, getAllActions, getEventsForComponent } from "../editor/utils/eventActionRegistry";
// 静态/动态判定与 codegen 同一个函数（第二事实源 = 零）：api_get 回 effectiveSiteMode，
// 外部 Agent 不必再问"静态站要不要 baseUrl"。
import { inferSiteMode } from "../codegen/shared/apiClient";
/** 视图完整性安全阀：scene_inspect 附带 viewIntegrity 对账（防多页压扁成一页） */
import { auditViewIntegrity } from "./viewIntegrity";
/** 层 3 V2：组件动作参数的实例级候选值（纯函数，枚举口径与发布端 codegen 同源） */
import { componentActionParamValues } from "../editor/data/componentActionValues";
/** 刀 93：件级样式与件级绑定的写侧闸门（纯函数，与 gateConfig/gateTransform 同一分工） */
import {
  STYLE_BREAKPOINTS,
  gateStyleWrite,
  applyStyleMerge,
  gateBindingWrite,
  upsertBinding,
  removeMatchingBindings,
  type StyleBreakpoint,
} from "./componentStyleGate";

/**
 * 动作词表 —— 由 Capability Registry 单一真源派生（architecture Phase 2）。
 * 顺序恒等于 `CAPABILITY_ORDER`；追加只能在末尾（Rust 端逐项同序比对 vocabParity）。
 * 以前这里、Rust 工具词表、actions.json、ACTION_META 各有一份，新增动作必然漂。
 */
export const CANVAS_OPS_ACTION_LIST = CAPABILITY_ORDER;

/** 组件动作实例的「参数 → 候选值」行（供外部黑盒 Agent 直接选用，无需猜测 id） */
export interface ComponentActionTargetRow {
  componentId: string;
  componentType: string;
  actions: Array<{
    name: string;
    params: Array<{ key: string; required: boolean; source: string | null; values: string[] | null }>;
  }>;
}

/**
 * 层 3 V2 · 组件动作参数从「人话说明」升级成「实例级可选值」。
 *
 * 只列当前场景里**真的带组件动作**的组件实例，按目标组件自己的 config 现算候选 id。
 * `values === null` 表示该参数没声明 `valuesFrom`（不可枚举），如实说明而不是给空数组
 * 冒充「没有可选值」—— 空数组和「不知道」是两件事。
 * 只列活动视图：`listComponents()` 与其余组件类动作的作用域一致（切页请用 view_switch）。
 */
export function componentActionTargetsOf(ctx: OpsCtx, componentType?: string): ComponentActionTargetRow[] {
  const comps = typeof ctx.listComponents === "function" ? ctx.listComponents() : [];
  const out: ComponentActionTargetRow[] = [];
  for (const c of comps) {
    if (componentType && c.type !== componentType) continue;
    const acts = componentActionsForType(c.type);
    if (acts.length === 0) continue;
    const config = (c.config ?? {}) as Record<string, unknown>;
    out.push({
      componentId: c.id,
      componentType: c.type,
      actions: acts.map((a) => ({
        name: a.name,
        params: (a.paramsSchema ?? []).map((p) => ({
          key: p.key,
          required: p.required === true,
          source: p.source ?? null,
          values: p.valuesFrom ? componentActionParamValues(p.valuesFrom, config) : null,
        })),
      })),
    });
  }
  return out;
}

// 刀 50b 已接：运行期直调组件动作 `action_invoke`。执行者（EventBindingEngine 实例）
// 住在 SceneEditorContext，host 经 `canvasops/invoker.ts` 的显式接缝拿到它 ——
// 本执行器依旧只有 store、依旧不在此实现第二套动作语义，下面的分支只是明确拒答。



/** plan_apply 的单批上限：足以承载一个真实页面的全部区块，并阻止单次调用写入过量数据占用内存 */
export const PLAN_MAX_OPS = 500;

/**
 * 不允许出现在批量清单里的动作：
 * - `plan_apply`：禁止自我嵌套（递归深度与部分回滚语义都会失控）；
 * - `checkpoint_*`：DB 往返是异步的，纯同步裁决器里做不了，且批内自查检查点只会制造歧义；
 * - `window_list`：由 Rust 侧应答，下发到前端本来就是错路；
 * - `action_invoke`：装配批处理不是发射运行期副作用的场所（刀 50b）——
 *   装配计划中混入一条"立即跳转/播放声音"的动作，会使批量结果无法通过"回读画布"复核。
 * - `layer_remove`（刀 47D 新增裁决）：删层是**连带删组件的破坏性动作**，而 plan 的权限卡
 *   只说得出"提交 N 条装配"这一件事，说不出"会删掉哪一层里的哪几个组件"。
 *   破坏性动作必须单独一次调用，让 describe_call 与 confirm 闸门都落在它自己身上。
 */
/**
 * 不允许出现在批量清单里的动作 —— 由 Registry 的 `planForbidden` 位派生。
 * 设计理由不变：plan_apply 禁自嵌套；checkpoint_* 是异步 DB 往返；window_list
 * 由 Rust 应答；action_invoke 是运行期副作用；layer_remove 是连带删组件的破坏性动作，
 * 破坏性动作必须单独一次调用，让 describe_call 与 confirm 闸门落在它自己身上。
 */
export const PLAN_FORBIDDEN = new Set<string>(PLAN_FORBIDDEN_ACTIONS);

export type CanvasOpsAction = (typeof CANVAS_OPS_ACTION_LIST)[number];

export interface CanvasOpsRequest {
  requestId?: string;
  action: string;
  args?: Record<string, unknown>;
  /** Rust 派发时写入的入口身份（http / mcp / in-app / probe）；旧构建可能没有。 */
  source?: string;
  /** 定向窗口 label（Rust 派发时按 windowLabel 写入）。写动作必须带它，否则前端拒收——P0-1。 */
  target?: string | null;
}

/** 回包形状（host → canvas_ops_reply 命令 → Rust 工具） */
export interface CanvasOpsReply {
  requestId?: string;
  ok: boolean;
  data?: unknown;
  error?: string;
}

/* ══════════════════════════════ 执行器实现（第四十四轮 · 刀 44） ══════════════════════════════
 * 本文件此前只有契约（91 行 interface），链路因此从未真正接通：Rust `canvas_ops` 发请求、
 * 前端无人应答 → 一律 25s 超时 `WC_CANVAS_NO_EDITOR`。以下补齐语义裁决，
 * host（`host.tsx`）只负责把 editorStore / componentRegistry 注入 OpsCtx。
 *
 * 三条不可让的纪律（与反推闸门 validateProposal 同一裁决思想）：
 * 1. **键闸门**：config 只认注册表 `defaultConfig ∪ configSchema[].key`，越界键
 *    一律丢弃并在 `droppedKeys` 里如实上报原因 —— 宁缺勿假，绝不静默接受；
 * 2. **值形状**：transform 只认 x/y/width/height/rotation 且必须有限数值；
 *    config 值必须是纯 JSON（深度 ≤ 12），函数/类实例/循环引用一律拒收；
 * 3. **锁定即拒写**：`locked` 是用户明确的不可改动指令，写与删均拒绝（store 层
 *    没有这个守卫，只能在这里补 —— 见 components.ts 的 updateComponent 无锁检查）。
 */

/** 写动作的公共告警载体：AI 必须能看到"哪些没生效、为什么" */
export interface OpsWarning {
  code: string;
  detail: string;
}

export interface ConfigGateResult {
  accepted: Record<string, unknown>;
  droppedKeys: Array<{ key: string; reason: string }>;
  warnings: OpsWarning[];
  /**
   * **未经白名单校验就被放行**的键（组件在注册表里没有可校验的键清单时）。
   * 空数组 = 每个 accepted 键都过了白名单。非空 = 这些键写进去了，
   * 但没人能保证它们真被该组件消费 —— 必须点名上报，不能让 AI 误以为"全部键都合法"。
   */
  unvalidatedKeys: string[];
}

const MAX_VALUE_DEPTH = 12;

/** 纯 JSON 判定（与 validateProposal.isPlainJsonValue 同规则，此处独立实现避免跨模块耦合） */
export function isPlainJsonValue(value: unknown, depth = 0): boolean {
  if (value === null || value === undefined) return true;
  const t = typeof value;
  if (t === "string" || t === "number" || t === "boolean") {
    // NaN/Infinity 无法序列化进 JSON —— 视同非法值
    return t !== "number" || Number.isFinite(value as number);
  }
  if (depth > MAX_VALUE_DEPTH) return false;
  if (Array.isArray(value)) return value.every((v) => isPlainJsonValue(v, depth + 1));
  if (t === "object") {
    const proto = getPrototypeOfSafe(value);
    if (proto !== null && proto !== Object.prototype) return false; // 类实例 / Map / Date…
    return Object.values(value as Record<string, unknown>).every((v) => isPlainJsonValue(v, depth + 1));
  }
  return false; // function / symbol / bigint
}

/**
 * 纯 JSON 结构的深拷贝（层 2 路径写入用）。
 *
 * 为什么必须拷贝：路径写入要在结构上「改完再写回」，
 * 若就地改 ctx 里的活对象，写前快照（before）就被污染了 ——
 * 失败回滚/撤销账会拿到已经被改过的值（假账）。
 */
function cloneJson<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

/** 原型探测单独包一层：原型本身可能是 getter，抛错就当非法值 */
function getPrototypeOfSafe(value: unknown): unknown {  try {
    return Object.getPrototypeOf(value);
  } catch {
    return undefined;
  }
}

/**
 * 注册表键白名单。
 *
 * 优先用宿主给的**展开键表** `configKeys`（层 1：`editor/data/configKeySurface` 算出的
 * defaultConfig ∪ schema ∪ 复合配对键 ∪ chartMap* 硬编码键）；
 * 宿主没给（fake ctx / 旧宿主）时回落到旧口径 `defaultConfig ∪ configSchema[].key`。
 *
 * ⚠️ 回落不是「更严格」而是「更漏」：旧口径漏掉复合配对键与图表映射键，
 *    表现是「面板能写、Agent 写不进」（闸门以 key-not-in-schema 丢弃）。
 *    所以真实宿主必须给 configKeys —— realCtx.registryDef 已接上。
 */
export function allowedConfigKeys(def: OpsRegistryDef | undefined): string[] {
  if (def?.configKeys && def.configKeys.length > 0) return Array.from(new Set(def.configKeys));
  const keys = new Set<string>();
  for (const k of Object.keys(def?.defaultConfig ?? {})) keys.add(k);
  for (const f of def?.configSchema ?? []) if (f && typeof f.key === "string") keys.add(f.key);
  return Array.from(keys);
}

/**
 * config 闸门。`def` 无键可依据时（既无 defaultConfig 又无 configSchema）不猜：
 * 全键放行 —— 但**逐键点名**记进 `unvalidatedKeys` 与 `schema-unknown` 告警。
 *
 * 为什么是"放行 + 点名"而不是"拒收"：有些组件类型（运行时/标识符类）本就没有声明式键表，
 * 拒收等于让这些组件**完全不可配**。但"放行"必须留痕到可核对的粒度 ——
 * 光说一句"没有键清单"不够，AI 需要知道**具体哪几个键**没经过裁决，才不会以为它们都被验过。
 */
export function gateConfig(config: unknown, def: OpsRegistryDef | undefined): ConfigGateResult {
  const accepted: Record<string, unknown> = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const warnings: OpsWarning[] = [];
  const unvalidatedKeys: string[] = [];

  if (config === undefined || config === null) return { accepted, droppedKeys, warnings, unvalidatedKeys };
  if (typeof config !== "object" || Array.isArray(config)) {
    return { accepted, droppedKeys, warnings: [{ code: "config-not-object", detail: "config 必须是对象，本次忽略" }], unvalidatedKeys };
  }

  const entries = Object.entries(config as Record<string, unknown>);
  const allowed = new Set(allowedConfigKeys(def));
  const schemaUnknown = allowed.size === 0;

  // 值级校验（2026-11-19）：键白名单只拦「键名不存在」，拦不住「键存在但值非法」。
  // 按字段类型裁决（judgeFieldValue 单一口径，与反推闸门共用）：number/toggle/color/select
  // 静态枚举出手，复合键/展开键表项不猜放行（宁漏报不误报）。
  // 只有「面板字段 key === config 键」的简单字段参与；复合字段（writes 数组）与
  // 展开键表项（configKeys 复合配对键 / chartMap*）没有逐键类型声明，不做值裁决。
  const fieldByKey = new Map<string, OpsConfigField>();
  for (const f of def?.configSchema ?? []) {
    if (!f || typeof f.key !== "string") continue;
    if (Array.isArray(f.writes) && !(f.writes.length === 1 && f.writes[0] === f.key)) continue;
    fieldByKey.set(f.key, f);
  }

  for (const [key, value] of entries) {
    if (!schemaUnknown && !allowed.has(key)) {
      droppedKeys.push({ key, reason: "key-not-in-schema" });
      continue;
    }
    if (!isPlainJsonValue(value)) {
      droppedKeys.push({ key, reason: "value-unserializable（需纯 JSON，深度≤12，禁函数/类实例/NaN）" });
      continue;
    }
    const verdict = judgeFieldValue(fieldByKey.get(key), value);
    if (verdict.action === "drop") {
      droppedKeys.push({ key, reason: `value-rejected：${verdict.reason}` });
      continue;
    }
    if (verdict.action === "coerce") {
      accepted[key] = verdict.value;
      warnings.push({
        code: "value-coerced",
        detail: `${key}：${verdict.reason} —— 实际写入 ${JSON.stringify(verdict.value)}`,
      });
      continue;
    }
    if (schemaUnknown) unvalidatedKeys.push(key);
    accepted[key] = value;
  }

  // 告警放在循环之后：只有真放行了键才需要点名（config 为空对象时没有任何未校验键可言）。
  if (schemaUnknown && unvalidatedKeys.length > 0) {
    warnings.push({
      code: "schema-unknown",
      detail: `该组件在注册表里没有可校验的键清单（defaultConfig 与 configSchema 均为空），下列 ${unvalidatedKeys.length} 个键**未经白名单校验**直接写入：${unvalidatedKeys.join(" / ")}。写入成功 ≠ 键名有效 —— 这些键可能根本不会被该组件消费（此为如实上报，不代表写入安全）`,
    });
  }
  return { accepted, droppedKeys, warnings, unvalidatedKeys };
}

/** transform 只认这 5 个键 + 有限数值（越界键丢弃并记名，不猜别名） */
const TRANSFORM_KEYS = ["x", "y", "width", "height", "rotation"] as const;
type TransformKey = (typeof TRANSFORM_KEYS)[number];

/**
 * 宽高边界：0/负数 = 坏几何（组件在画布上不可见或反向），必须拒收而不是夹值。
 * 上限只是 sanity（挡住 1e12 这种明显失控的值），不是设计约束。
 * x/y **不设下界** —— 组件部分出画布是合法的，负坐标不是错。
 */
const TRANSFORM_MIN_SIZE = 1;
const TRANSFORM_MAX_SIZE = 100000;

export function gateTransform(transform: unknown): {
  accepted: Partial<Record<TransformKey, number>> & { scale?: { x: number; y: number } };
  droppedKeys: Array<{ key: string; reason: string }>;
} {
  const accepted: Partial<Record<TransformKey, number>> & { scale?: { x: number; y: number } } = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  if (transform === undefined || transform === null) return { accepted, droppedKeys };
  if (typeof transform !== "object" || Array.isArray(transform)) {
    return { accepted, droppedKeys };
  }
  const obj = transform as Record<string, unknown>;
  // scale：整体作为一个 {x,y} 对象受理（与 Transform.scale 同形）；缺字段 / 非有限数 ⇒ 丢弃并记名
  if (obj.scale !== undefined && obj.scale !== null) {
    const s = obj.scale as Record<string, unknown>;
    const sx = typeof s.x === "number" ? s.x : Number(s.x);
    const sy = typeof s.y === "number" ? s.y : Number(s.y);
    if (Number.isFinite(sx) && Number.isFinite(sy)) {
      accepted.scale = { x: sx, y: sy };
    } else {
      droppedKeys.push({ key: "scale", reason: "scale 必须是 {x:number, y:number}（有限数值）" });
    }
  }
  for (const [key, value] of Object.entries(obj)) {
    if (key === "scale") continue;
    if (!(TRANSFORM_KEYS as readonly string[]).includes(key)) {
      droppedKeys.push({
        key,
        reason: `transform 只认 ${TRANSFORM_KEYS.join("/")} 与 scale，其余键（包括将 responsiveOverrides 写入 transform）本动作不受理 —— 断点几何请走 args.responsiveOverrides`,
      });
      continue;
    }
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    if (!Number.isFinite(n)) {
      droppedKeys.push({ key, reason: "值必须是有限数值" });
      continue;
    }
    if ((key === "width" || key === "height") && (n < TRANSFORM_MIN_SIZE || n > TRANSFORM_MAX_SIZE)) {
      droppedKeys.push({ key, reason: `宽高必须在 ${TRANSFORM_MIN_SIZE} ~ ${TRANSFORM_MAX_SIZE} 之间（收到 ${n}）—— 0 或负数宽高会让组件在画布上不可见` });
      continue;
    }
    accepted[key as TransformKey] = n;
  }
  return { accepted, droppedKeys };
}

/**
 * 断点 transform 覆盖闸门（P0-3）：agent 经 `args.responsiveOverrides` 显式写某断点的几何覆盖，
 * 不必先切编辑器断点。只接受 tablet / mobile（desktop 几何走 `args.transform`，不进 override）；
 * 每个值必须是 `{ transform?: {x,y,width,height,rotation 子集} }`，越界键丢弃并记名。
 */
const RESPONSIVE_OVERRIDE_BPS = ["tablet", "mobile"] as const;
export function gateResponsiveTransformOverrides(input: unknown): {
  accepted: Record<string, { transform: Record<string, number> }>;
  droppedKeys: Array<{ key: string; reason: string }>;
} {
  const accepted: Record<string, { transform: Record<string, number> }> = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  if (input === undefined || input === null || typeof input !== "object" || Array.isArray(input)) {
    return { accepted, droppedKeys };
  }
  for (const [bp, val] of Object.entries(input as Record<string, unknown>)) {
    if (!(RESPONSIVE_OVERRIDE_BPS as readonly string[]).includes(bp)) {
      droppedKeys.push({
        key: bp,
        reason: `responsiveOverrides 只接受断点 ${RESPONSIVE_OVERRIDE_BPS.join("/")}（desktop 几何走 args.transform，不进 override）`,
      });
      continue;
    }
    if (val === null || typeof val !== "object" || Array.isArray(val)) {
      droppedKeys.push({ key: bp, reason: `${bp} 的值必须是 { transform?: {...} }` });
      continue;
    }
    const t = (val as Record<string, unknown>).transform;
    if (t === undefined || t === null) {
      // 显式清掉该断点 transform 覆盖（保留 style 半边）
      accepted[bp] = { transform: {} };
      continue;
    }
    if (typeof t !== "object" || Array.isArray(t)) {
      droppedKeys.push({ key: bp, reason: `${bp}.transform 必须是 {x,y,width,height,rotation} 的有限数值子集` });
      continue;
    }
    const tAccepted: Record<string, number> = {};
    for (const [k, v] of Object.entries(t as Record<string, unknown>)) {
      if (!(TRANSFORM_KEYS as readonly string[]).includes(k)) {
        droppedKeys.push({ key: `${bp}.transform.${k}`, reason: `断点 transform 只认 ${TRANSFORM_KEYS.join("/")}` });
        continue;
      }
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
      if (!Number.isFinite(n)) {
        droppedKeys.push({ key: `${bp}.transform.${k}`, reason: "值必须是有限数值" });
        continue;
      }
      // 与桌面几何同一条边界（P1-6）：断点宽高为 0/负数一样会让组件在该断点不可见
      if ((k === "width" || k === "height") && (n < TRANSFORM_MIN_SIZE || n > TRANSFORM_MAX_SIZE)) {
        droppedKeys.push({ key: `${bp}.transform.${k}`, reason: `宽高必须在 ${TRANSFORM_MIN_SIZE} ~ ${TRANSFORM_MAX_SIZE} 之间（收到 ${n}）—— 0 或负数宽高会让组件在该断点不可见` });
        continue;
      }
      tAccepted[k] = n;
    }
    accepted[bp] = { transform: tAccepted };
  }
  return { accepted, droppedKeys };
}

// ───────────────── 画布 / 主题闸门（刀 47A） ─────────────────
// Whitelist / enums / bounds now come from canvasContract.ts — the SAME table
// that produces the static Agent API schema and the canvas_get read-back.
// Out-of-range keys are named and dropped, never aliased or silently clamped.
const THEME_GROUPS = ["brand", "surface", "text", "shape", "type"] as const;

function finite(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? (n as number) : null;
}

export function gateCanvas(input: unknown): {
  accepted: Record<string, unknown>;
  droppedKeys: Array<{ key: string; reason: string }>;
} {
  const accepted: Record<string, unknown> = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const drop = (key: string, reason: string) => droppedKeys.push({ key, reason });
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    if (input !== undefined && input !== null) drop("canvas", "canvas_set 的参数必须是对象");
    return { accepted, droppedKeys };
  }
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!(CANVAS_TOP_KEYS as readonly string[]).includes(key)) {
      drop(key, `画布只认 ${CANVAS_TOP_KEYS.join("/")}，其余键（如 backgroundOpacity）不受理`);
      continue;
    }
    if (!isPlainJsonValue(value)) {
      drop(key, "值必须是纯 JSON（禁函数/类实例/NaN）");
      continue;
    }
    if (key === "width" || key === "height") {
      const n = finite(value);
      if (n === null || n <= 0) drop(key, "必须是正数");
      else accepted[key] = n;
      continue;
    }
    if (key === "minHeight") {
      const n = finite(value);
      if (n === null) drop(key, "必须是数值");
      else if (n < CANVAS_MIN_H || n > CANVAS_MAX_H) drop(key, `区间 ${CANVAS_MIN_H}~${CANVAS_MAX_H}（越界时拒绝，不静默夹值）`);
      else accepted[key] = n;
      continue;
    }
    if (key === "maxWidth") {
      if (value === null) accepted[key] = null;
      else {
        const n = finite(value);
        if (n === null || n <= 0) drop(key, "maxWidth 只接受 null 或正数");
        else accepted[key] = n;
      }
      continue;
    }
    if (key === "fitMode") {
      if (!(FIT_MODES as readonly string[]).includes(String(value))) drop(key, `fitMode 只能是 ${FIT_MODES.join("/")}`);
      else accepted[key] = value;
      continue;
    }
    if (key === "background") {
      const bg = value as Record<string, unknown>;
      if (typeof bg !== "object") { drop(key, "background 必须是对象"); continue; }
      if (bg.type !== undefined && !(BG_TYPES as readonly string[]).includes(String(bg.type))) {
        drop(`${key}.type`, `背景类型只能是 ${BG_TYPES.join("/")}`);
        continue;
      }
      const g = bg.gradient as Record<string, unknown> | undefined;
      if (g && Array.isArray(g.colors) && g.colors.length !== 2) {
        drop(`${key}.gradient.colors`, "渐变必须恰好 2 个色值（渲染层限制）");
        continue;
      }
      accepted[key] = bg;
      continue;
    }
    if (key === "padding") {
      const p = value as Record<string, unknown>;
      const nums = ["top", "right", "bottom", "left"];
      const bad = nums.filter((k) => p[k] !== undefined && finite(p[k]) === null);
      if (bad.length > 0) { drop(`${key}.${bad.join("/")}`, "内边距必须是数值"); continue; }
      accepted[key] = p;
      continue;
    }
    accepted[key] = value; // fontFamily / metadata（纯 JSON 已校验）
  }
  return { accepted, droppedKeys };
}

/**
 * 整包写入前的补齐闸门（刀 72）。缺令牌的后果不是"少几枚变量"，而是**整套不生效**：
 * `isSceneTheme` 是全量校验，画布 `sceneThemeVarStyle`、产物 `buildSceneThemeCSS`、
 * 回读 `sceneApi.parseJsonOr(..., isSceneTheme)` 三处都是"不通过 = 当没有"，
 * 于是 AI 收到 `ok:true theme-opened`，画布没变化、产物没变量、重开场景连主题都读不出来。
 * 这里把缺的键用 `createStarterTheme` 基线补齐（与编辑器面板"从品牌色生成"同内核），
 * 并且**逐键记名**上报 —— 基线值绝不冒充目标站真值。
 */
function completeFullTheme(full: Record<string, unknown>, warnings: OpsWarning[]): Record<string, unknown> {
  const c = completeTheme(full);
  if (c.filled.length === 0) return c.theme;
  const sample = c.filled.slice(0, 8).join("、");
  const more = c.filled.length > 8 ? `…（共 ${c.filled.length} 项）` : "";
  const darkNote =
    full.scheme === "dark" && c.filled.some((k) => k.startsWith("surface.") || k.startsWith("text."))
      ? "；scheme=dark 但补入的基线是亮面深字，如需真实暗色请提供 surface/text 的完整真实值"
      : "";
  warnings.push({
    code: "theme-filled",
    detail: `本次缺 ${c.filled.length} 枚令牌（缺任何一枚都会让画布与产物都不注入主题），已用品牌色推导基线补齐：${sample}${more}${darkNote}`,
  });
  return c.theme;
}

/**
 * 防御式读视图清单（2026-11-16）：统筹提示只需要视图名/active，极简 mock ctx
 * （如 canvasContract.test.ts 的 canvasCtx）没实现 views 适配器 —— 读不到就降级为
 * 空清单，绝不能因提示逻辑导致写动作本身失败。
 */
function viewsSafely(ctx: OpsCtx): Array<{ id: string; name?: string; active?: boolean }> {
  try {
    return ((ctx.views() ?? []) as Array<{ id: string; name?: string; active?: boolean }>);
  } catch {
    return [];
  }
}

export function gateTheme(input: unknown, current: Record<string, unknown> | null): {
  mode: "full" | "patch" | "none";
  value: Record<string, unknown> | Record<string, Record<string, unknown>>;
  droppedKeys: Array<{ key: string; reason: string }>;
  warnings: OpsWarning[];
} {
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const warnings: OpsWarning[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { mode: "none", value: {}, droppedKeys: input === undefined ? [] : [{ key: "theme", reason: "theme_set 需要对象" }], warnings };
  }
  const raw = input as Record<string, unknown>;

  // 主题未开启 → updateTheme 会静默 no-op（config.ts:63 实证），所以整包走 setSceneTheme
  if (!current) {
    const scheme = raw.scheme === "light" || raw.scheme === "dark" ? raw.scheme : "light";
    if (raw.scheme !== undefined && scheme !== raw.scheme) {
      droppedKeys.push({ key: "scheme", reason: `scheme 只能是 light/dark，已按 light 处理（并如实记名）` });
    }
    const full: Record<string, unknown> = { scheme };
    let groups = 0;
    for (const [k, v] of Object.entries(raw)) {
      if (k === "scheme") continue;
      if (!(THEME_GROUPS as readonly string[]).includes(k)) { droppedKeys.push({ key: k, reason: `主题分组只认 ${THEME_GROUPS.join("/")}` }); continue; }
      if (!v || typeof v !== "object") { droppedKeys.push({ key: k, reason: "分组值必须是令牌对象" }); continue; }
      full[k] = v;
      groups += 1;
    }
    if (groups === 0) {
      return { mode: "none", value: {}, droppedKeys, warnings: [{ code: "theme-empty", detail: "没有任何合法令牌分组，未改动主题" }] };
    }
    warnings.push({ code: "theme-opened", detail: "该场景原本未开启主题，本次整包开启" });
    return { mode: "full", value: completeFullTheme(full, warnings), droppedKeys, warnings };
  }

  // 显式要求整包替换（例如要换 scheme：scheme 是顶层字段，updateTheme 只吃分组）
  if (raw.full === true) {
    const rest = { ...raw };
    delete rest.full;
    const scheme = rest.scheme === "light" || rest.scheme === "dark" ? rest.scheme : (current.scheme as string) ?? "light";
    const full: Record<string, unknown> = { scheme };
    for (const [k, v] of Object.entries(rest)) {
      if (k === "scheme") continue;
      if (!(THEME_GROUPS as readonly string[]).includes(k)) { droppedKeys.push({ key: k, reason: `主题分组只认 ${THEME_GROUPS.join("/")}` }); continue; }
      full[k] = v;
    }
    warnings.push({ code: "theme-replaced", detail: "full=true：整包替换主题，旧主题里未提及的令牌一律不沿用（缺的由品牌色基线补齐并在 theme-filled 里逐枚记名）" });
    return { mode: "full", value: completeFullTheme(full, warnings), droppedKeys, warnings };
  }

  // 已有主题 → 默认按分组局部更新（不覆盖未提到的令牌）
  const patch: Record<string, Record<string, unknown>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === "scheme") {
      droppedKeys.push({ key: k, reason: "scheme 是顶层字段，局部更新不受理 —— 需要换深浅色请带 full:true 整包替换" });
      continue;
    }
    if (k === "full") continue;
    if (!(THEME_GROUPS as readonly string[]).includes(k)) { droppedKeys.push({ key: k, reason: `主题分组只认 ${THEME_GROUPS.join("/")}` }); continue; }
    if (!v || typeof v !== "object") { droppedKeys.push({ key: k, reason: "分组值必须是令牌对象" }); continue; }
    patch[k] = v as Record<string, unknown>;
  }
  if (Object.keys(patch).length === 0) {
    return { mode: "none", value: {}, droppedKeys, warnings: [{ code: "theme-empty", detail: "没有合法令牌分组，未改动主题" }] };
  }
  // 刀 72：局部更新**没有**补齐义务（AI 仅要求修改一枚时，不应擅自写入整包），但残缺底座是真实事故：
  // 主题可能是本次修复之前落库的半成品，merge 之后依旧过不了 isSceneTheme ⇒ 画布与产物都不注入。
  // 此处不擅自更改语义，只如实说明"改完仍然不生效"并给出可行的下一步。
  const merged: Record<string, unknown> = { ...current };
  for (const [k, v] of Object.entries(patch)) {
    const prev = current[k];
    merged[k] = prev && typeof prev === "object" && !Array.isArray(prev) ? { ...(prev as Record<string, unknown>), ...v } : v;
  }
  const missing = missingThemeTokens(merged);
  if (missing.length > 0) {
    warnings.push({
      code: "theme-incomplete",
      detail: `本次局部更新已生效，但改完的主题仍缺 ${missing.length} 枚令牌（${missing.slice(0, 8).join("、")}${missing.length > 8 ? "…" : ""}）—— 缺任何一枚画布与产物都不注入主题、重开场景还会读不出来。修正方式：带 full:true 发完整包（缺的会由基线补齐）`,
    });
  }
  return { mode: "patch", value: patch, droppedKeys, warnings };
}

// ───────────────── 视图 / 全局 API / 数据源闸门（刀 47B） ─────────────────

/**
 * view.path 一律过产物链的**唯一净化器**（`shared/viewFile.ts:52`）：
 * 外链、协议相对、`..` 回溯、反斜杠与控制字符都会在那里被拒。
 * 这里绝不另立一套路径规则 —— 两套规则就等于"编辑器里存得住、发布出去是断链"。
 */
const PATH_REJECTED = "路径不合法（禁外链 / //开头 / .. 回溯 / 反斜杠 / 控制字符）；净化器 normalizeViewPath 拒绝采纳";

const API_KEYS = ["baseUrl", "authEnabled", "defaultHeaders", "timeout", "siteMode", "loadingFeedback", "cacheTtl", "credentials"] as const;
const SITE_MODES = ["static", "dynamic", "auto"] as const;
const CREDENTIAL_MODES = ["omit", "same-origin", "include"] as const;

export function gateApi(input: unknown): {
  accepted: Record<string, unknown>;
  droppedKeys: Array<{ key: string; reason: string }>;
} {
  const accepted: Record<string, unknown> = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    if (input !== undefined && input !== null) droppedKeys.push({ key: "api", reason: "api_set 的参数必须是对象" });
    return { accepted, droppedKeys };
  }
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!(API_KEYS as readonly string[]).includes(key)) {
      droppedKeys.push({ key, reason: `全局 API 只认 ${API_KEYS.join("/")}；组件级数据配置请改组件 config` });
      continue;
    }
    if (!isPlainJsonValue(value)) { droppedKeys.push({ key, reason: "值必须是纯 JSON" }); continue; }
    if (key === "baseUrl" && typeof value !== "string") { droppedKeys.push({ key, reason: "baseUrl 必须是字符串" }); continue; }
    if (key === "authEnabled" && typeof value !== "boolean") { droppedKeys.push({ key, reason: "authEnabled 必须是布尔" }); continue; }
    if (key === "timeout") {
      const n = finite(value);
      if (n === null || n <= 0) { droppedKeys.push({ key, reason: "timeout 必须是正数（ms）" }); continue; }
      accepted[key] = n;
      continue;
    }
    if (key === "cacheTtl") {
      const n = finite(value);
      if (n === null || n < 0) { droppedKeys.push({ key, reason: "cacheTtl 必须是非负数（秒，0=不缓存；仅 GET 生效）" }); continue; }
      accepted[key] = n;
      continue;
    }
    if (key === "credentials") {
      if (!(CREDENTIAL_MODES as readonly string[]).includes(String(value))) { droppedKeys.push({ key, reason: `credentials 只能是 ${CREDENTIAL_MODES.join("/")}` }); continue; }
      accepted[key] = value;
      continue;
    }
    if (key === "siteMode") {
      if (!(SITE_MODES as readonly string[]).includes(String(value))) { droppedKeys.push({ key, reason: `siteMode 只能是 ${SITE_MODES.join("/")}` }); continue; }
      accepted[key] = value;
      continue;
    }
    if (key === "defaultHeaders") {
      const bad = Object.entries((value ?? {}) as Record<string, unknown>).filter(([, v]) => typeof v !== "string");
      if (bad.length > 0) { droppedKeys.push({ key, reason: `请求头的值必须是字符串（${bad.map(([k]) => k).join("/")}）` }); continue; }
    }
    accepted[key] = value;
  }
  return { accepted, droppedKeys };
}

/** 数据源词表与 `SceneDataSource` 对齐（types/scene.ts:97-130）；未列键不猜语义 */
const DS_KEYS = ["name", "dataMode", "staticData", "apiUrl", "apiPath", "apiMethod", "apiBody", "apiHeaders", "apiDataPath", "apiInterval", "authEnabled", "responseMapping"] as const;
/**
 * 数据源**死键**：词表里有过、但 `SceneDataSource` 上根本没有、产物端也不消费。
 *
 * 写进去不报错、不进 droppedKeys，agent 以为配好了 —— 实际画面不变、产物不变，
 * 比「直接报错」更难查（这是「写了画面不变」那一类，与「不认识这个键」不是一回事）。
 *
 * 逐个查证（2026-11）：`editorStore.dataSources` 只被 `codegen/scaffold/data.ts:88`
 * 与 `codegen/engine.ts:119` 消费，两处都不读这三个键。
 * ⚠️ `datasourceStore`（老 IoT 体系，`types/dataSource.ts`）**有** `enabled`，
 * 但那是另一套嵌套 connection 的数据源，canvas_ops 走的是 `editorStore.dataSources`
 * —— 两套形状，不得将老体系的字段名当作这里的真源。
 */
const DS_DEAD_KEYS: Record<string, string> = {
  apiParams: "数据源没有独立的查询参数字段（SceneDataSource 上没有它，产物端也不读）：查询参数请写进 apiUrl（https://x/y?a=1&b=2），请求头走全局 API 配置的 defaultHeaders",
  enabled: "数据源没有启用开关（SceneDataSource 上没有它，产物端也不读）：要停用请删掉这个数据源，或把 dataMode 改成 static",
  description: "数据源没有描述字段（面板只展示 name）：要留说明请写进 name",
  sourceType: "sourceType 是老 IoT 数据源体系的键（http/iot 那种），网站编辑器的数据源没有这个维度：来源类型用 dataMode（static=内置静态数据 / api=接口取数）",
};
const DS_MODES = ["static", "api"] as const;

export function gateDataSource(input: unknown, partial: boolean): {
  accepted: Record<string, unknown>;
  droppedKeys: Array<{ key: string; reason: string }>;
  errors: string[];
} {
  const accepted: Record<string, unknown> = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    errors.push("数据源配置必须是对象");
    return { accepted, droppedKeys, errors };
  }
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key === "id") continue; // id 由 store 生成；更新走参数而非 payload
    // 死键先判：理由必须说「写了画面不变」并给出活键出口，不能说「不认识这个键」
    const dead = DS_DEAD_KEYS[key];
    if (dead !== undefined) {
      droppedKeys.push({ key, reason: dead });
      continue;
    }
    if (!(DS_KEYS as readonly string[]).includes(key)) {
      droppedKeys.push({ key, reason: `数据源只认 ${DS_KEYS.join("/")}` });
      continue;
    }
    if (!isPlainJsonValue(value)) { droppedKeys.push({ key, reason: "值必须是纯 JSON（staticData 不能是组件实例/函数）" }); continue; }
    if (key === "dataMode" && !(DS_MODES as readonly string[]).includes(String(value))) {
      droppedKeys.push({ key, reason: `dataMode 只能是 ${DS_MODES.join("/")}` });
      continue;
    }
    if (key === "apiMethod" && value !== "GET" && value !== "POST") {
      droppedKeys.push({ key, reason: "apiMethod 只能是 GET/POST" });
      continue;
    }
    // apiDataPath：响应取值路径（如 "data.metrics.cpu"），产物端 getNestedValue 用它；
    // apiInterval：轮询间隔（秒），0 = 仅拉取一次 —— 两端均真实消费，写入才会生效。
    if (key === "apiDataPath" && typeof value !== "string") {
      droppedKeys.push({ key, reason: "apiDataPath 必须是字符串（响应取值路径，如 \"data.metrics.cpu\"）" });
      continue;
    }
    // responseMapping：响应字段映射（sourcePath→targetKey 别名追加），编辑端 useApiDataFetch
    // 与发布端 dataLoader/scaffold 两端都真消费；条目形状不对整体丢弃（不留半截映射）。
    if (key === "responseMapping") {
      const norm = normalizeResponseMapping(value);
      if (!norm) {
        droppedKeys.push({ key, reason: 'responseMapping 必须是 [{sourcePath:"响应路径",targetKey:"组件字段名"}] 数组（至少一个有效条目）' });
        continue;
      }
      accepted[key] = norm;
      continue;
    }
    if (key === "apiInterval") {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n) || n < 0) {
        droppedKeys.push({ key, reason: "apiInterval 必须是非负数值（秒；0 = 只拉取一次）" });
        continue;
      }
      accepted[key] = n;
      continue;
    }
    accepted[key] = value;
  }
  if (!partial) {
    if (typeof accepted.name !== "string" || !accepted.name.trim()) errors.push("新建数据源必须有 name");
    if (accepted.dataMode !== undefined && accepted.dataMode === "api" && !accepted.apiUrl && !accepted.apiPath) {
      errors.push("dataMode=api 但 apiUrl / apiPath 都为空");
    }
  }
  return { accepted, droppedKeys, errors };
}

/** 刀 73 · 数据源终态是否为"api 但无地址"（回包当场点名，不等组件取数失败后再回溯排查） */
function dsIsApiWithoutEndpoint(d: Record<string, unknown>): boolean {
  return d.dataMode === "api" && !String(d.apiUrl ?? "").trim() && !String(d.apiPath ?? "").trim();
}

/**
 * 刀 73 · 数据源写入的撤销账（真 store 实测，同刀 72 的主题账）：
 * dataSources 不在 HistoryEntry 快照内（history.ts:65 只有组件/图层/画布），但增删改都照常
 * pushHistory ⇒ 占一格空快照 + 清 redo。与主题不同的一点：checkpoint_restore 对数据源是
 * **整包替换**（restore.ts:47 setDataSources），所以检查点确可恢复它 —— 说明必须完整，不得只写一半。
 */
/**
 * 2026-11（P1-2）：快照面补齐后，**数据源 / 主题 / apiConfig / 事件绑定都已经进撤销栈**，
 * Ctrl+Z 撤得回 —— 这条警告从「撤不回」变成了「还剩什么边界」。
 *
 * 仍然成立的边界只有两条（都不是「撤不回」）：
 * ① 这次调用会**占一格历史**并**截断 redo 段**（pushHistory 语义没变）；
 * ② 数据源是整包替换 ⇒ checkpoint_restore 也可恢复（强于请求头）。
 *
 * `code` 刻意**不改**（外部 Agent 可能按 code 解析），只将 detail 更正为事实陈述。
 */
function dsUndoWarning(verb: string): OpsWarning {
  return {
    code: "undo-uncovered",
    detail: `${verb}数据源**已进编辑器撤销快照**（2026-11 起快照覆盖主题/API/数据源/事件绑定四个面），本次${verb}可通过 Ctrl+Z 撤销。但这次调用仍会占用一格历史并**截断 redo 段**（用户此前撤销的内容从此无法重做）—— 需保留更稳妥的回退路径时使用 checkpoint_*（数据源为整包替换，检查点可恢复，与请求头不同）`,
  };
}

// ──────── 事件绑定闸门（刀 50） ────────
// 词表与参数形状**全部取自 eventActionRegistry**（不复制一份，避免第二事实源漂移）。
const EB_KEYS = [
  "definitionId",
  "sourceComponentId", "sourceEvent", "targetComponentId", "targetAction", "params", "condition",
  "actions", "enabled", "throttle", "debounce", "triggerSource", "dataTrigger", "thresholdTrigger", "timerTrigger",
] as const;

// ──────── 站点级事件定义（「先定义、再绑定」的定义侧） ────────
// 词表与绑定侧同口径：定义可写触发源/源事件/动作/触发配置，但不是组件实例，
// 因此没有 sourceComponentId / enabled（那两项属于绑定）。
const ED_KEYS = [
  "name", "description", "triggerSource", "sourceEvent", "targetComponentId", "targetAction",
  "params", "actions", "condition", "throttle", "debounce",
  "dataTrigger", "thresholdTrigger", "timerTrigger",
] as const;

/** 绑定缺省字段从定义继承的键（绑定显式给了值则以绑定为准）。 */
const DEF_INHERIT_KEYS = [
  "sourceEvent", "triggerSource", "targetComponentId", "targetAction", "params", "actions",
  "condition", "throttle", "debounce", "dataTrigger", "thresholdTrigger", "timerTrigger",
] as const;

interface BindingGate {
  accepted: Record<string, unknown>;
  droppedKeys: Array<{ key: string; reason: string }>;
  errors: string[];
  /** 不拦路但要摆上桌面的提示（如内联绑定未走定义通道的「先定义、再绑定」引导） */
  warnings?: OpsWarning[];
}

/**
 * 校验动作参数：required 缺失 / 越界参数键 / json 参数非纯 JSON —— 全部当场报，不留到运行期。
 * 刀 50b 起对 host 导出：`action_invoke` 的参数用同一个闸门（参数 schema 的唯一事实源
 * 是注册表 BUILTIN_ACTIONS，另写一份校验 = 第二事实源）。
 *
 * P1-10 甲：动作有两类，schema 也来自两张表 ——
 * - 内置动作 → `BUILTIN_ACTIONS`；
 * - 组件动作 → `COMPONENT_ACTIONS`，**且必须带上目标组件类型**（组件动作只对该类型成立）。
 *   传了组件类型却查不到 = 该组件不支持这个动作 = 报错，不得退回内置表混用。
 */
export function gateActionParams(action: string, params: unknown, componentType?: string): { value?: Record<string, unknown>; droppedKeys: Array<{ key: string; reason: string }>; errors: string[] } {
  const builtin = BUILTIN_ACTIONS.find((a) => a.name === action);
  // 组件动作未给目标类型 ⇒ 不退回按名称匹配（与 gateEventBinding / gateInvokeAction 同口径）
  const comp = builtin || !componentType ? undefined : componentActionByName(action, componentType);
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const errors: string[] = [];
  if (!builtin && !comp) {
    if (builtin === undefined && componentType) {
      const loose = componentActionByName(action);
      if (loose) {
        return { droppedKeys, errors: [`动作 "${action}" 只对 ${loose.componentTypes.join("/")} 成立，目标组件是 ${componentType}`] };
      }
    }
    if (componentActionByName(action)) {
      return { droppedKeys, errors: [`动作 "${action}" 是组件动作，校验参数必须带目标组件类型`] };
    }
    return { droppedKeys, errors: [`动作 "${action}" 不是内置动作`] };
  }
  const schema = (builtin?.paramsSchema ?? comp?.paramsSchema) ?? [];
  if (params === undefined || params === null) {
    const missing = schema.filter((p) => p.required).map((p) => p.key);
    if (missing.length > 0) errors.push(`动作 ${action} 缺必填参数 ${missing.join("/")}`);
    return { droppedKeys, errors };
  }
  if (typeof params !== "object" || Array.isArray(params)) {
    errors.push(`动作 ${action} 的 params 必须是对象`);
    return { droppedKeys, errors };
  }
  const out: Record<string, unknown> = {};
  const known = new Set(schema.map((p) => p.key));
  if (schema.length === 0) {
    // 该动作声明为无参数：多余参数一律丢弃并说明，避免"配了没用的参数还以为生效了"
    for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
      droppedKeys.push({ key: `params.${k}`, reason: `${action} 在注册表里没有参数定义，已忽略` });
      void v;
    }
    return { droppedKeys, errors };
  }
  for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
    if (!known.has(k)) {
      droppedKeys.push({ key: `params.${k}`, reason: `${action} 只认 ${[...known].join("/")}（其余会被忽略）` });
      continue;
    }
    const field = schema.find((p) => p.key === k)!;
    if (!isPlainJsonValue(v)) { droppedKeys.push({ key: `params.${k}`, reason: "值必须是纯 JSON" }); continue; }
    if (field.type === "number" && finite(v) === null) { droppedKeys.push({ key: `params.${k}`, reason: "该参数要求数值" }); continue; }
    if (field.type === "select" && Array.isArray(field.options) && !field.options.some((o) => o.value === v)) {
      droppedKeys.push({ key: `params.${k}`, reason: `只接受 ${field.options.map((o) => o.value).join("/")} 之一` });
      continue;
    }
    out[k] = v;
  }
  const missing = schema.filter((p) => p.required && out[p.key] === undefined).map((p) => p.key);
  if (missing.length > 0) errors.push(`动作 ${action} 缺必填参数 ${missing.join("/")}`);
  return { value: out, droppedKeys, errors };
}

/** event_update 要按"合并后的完整绑定"校验（否则改一半就把必填项判成缺失） */
function existingBindingForPatch(ctx: OpsCtx, id: string): Record<string, unknown> {
  return ctx.eventBindings().find((b) => b.id === id) ?? {};
}

/**
 * 站点性质闸门（数据源侧）：显式 static 的站点建/改成 api 数据源就是假数据通道
 *（发布端 `useApiDataFetch.isStaticBlocked` 会拦掉全部请求）。返回拒绝文案，null = 放行。
 * 只对显式 static 执法（auto 推断不硬拦，口径与 event 闸门一致）。
 * 宿主能力探测：最小 ctx（部分单测/轻宿主）可能没有 apiConfig() —— 缺了就放行，绝不抛错。
 */
function dsStaticBlocked(ctx: OpsCtx, ds: Record<string, unknown>): string | null {
  const apiCfg = typeof ctx.apiConfig === "function" ? ctx.apiConfig() : undefined;
  const declared = (apiCfg as Record<string, unknown> | undefined)?.siteMode;
  if (declared !== "static") return null;
  if (String(ds.dataMode ?? "static") !== "api") return null;
  return (
    "站点已声明为纯静态（siteMode=static）：没有后端可调，api 数据源创建后无数据通道。" +
    "需接接口时先改判动态：api_set {\"api\":{\"siteMode\":\"dynamic\"}} 并配 baseUrl（或组件 apiUrl 填绝对地址）；否则 dataMode 用 static（数据内联）"
  );
}

/**
 * 站点性质闸门（组件侧）：声明了 `backendRequirement` 的组件（认证 / 表单提交 / API 取数）
 * 在显式 static 站没有后端可联动 —— 拖进来就是"必然不生效"的死件。返回拒绝文案，null = 放行。
 * 只对显式 static 执法（auto 推断不硬拦，口径与数据源/事件闸门一致）。
 * 宿主能力探测：最小 ctx 可能没有 apiConfig() —— 缺了就放行，绝不抛错。
 */
function componentSiteModeBlocked(
  def: { backendRequirement?: string } | undefined,
  apiCfg: Record<string, unknown> | undefined,
): string | null {
  if (!def?.backendRequirement) return null;
  if ((apiCfg as Record<string, unknown> | undefined)?.siteMode !== "static") return null;
  return (
    "站点已声明为纯静态（siteMode=static）：组件依赖后端 API（backendRequirement=" + def.backendRequirement +
    "），静态站没有后端可联动，创建后不会生效。两条出路：" +
    "① api_set {\"api\":{\"siteMode\":\"dynamic\"}} 并配 baseUrl，把站点改判为动态站；" +
    "② 换用不依赖后端的组件（component_catalog 查看 types 清单）。"
  );
}

/**
 * 不需要目标组件的内置动作：语义只由 params 决定（跳转 / 变量 / 提示 / 脚本 / 取数）。
 * 这些动作绑定时 targetComponentId 可以缺省（switchView 跳到另一个视图根本没有"目标组件"），
 * 也允许与源组件同 id（占位）；其余动作仍必须给出**另一个**真实组件。
 */
const TARGETLESS_ACTIONS = new Set([
  "switchView",
  "navigate",
  "navigateToScene",
  "openDialog",
  "setVariable",
  "playSound",
  "executeScript",
  "showToast",
  "callApi",
]);

export function gateEventBinding(input: unknown, ctx: OpsCtx, partial: boolean): BindingGate {
  const accepted: Record<string, unknown> = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const errors: string[] = [];
  const gateWarnings: OpsWarning[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    errors.push("事件绑定配置必须是对象");
    return { accepted, droppedKeys, errors };
  }
  const raw: Record<string, unknown> = { ...(input as Record<string, unknown>) };
  for (const key of Object.keys(raw)) {
    if (!(EB_KEYS as readonly string[]).includes(key)) droppedKeys.push({ key, reason: `绑定只认 ${EB_KEYS.join("/")}` });
  }

  // definitionId：网站级定义引用（先定义、再绑定）。存在性先查；再把定义里
  // **没被绑定显式覆盖**的字段补进本次 input —— 定义提供默认值，绑定提供实例覆盖。
  // 这样 event_bind 只传 {definitionId, sourceComponentId} 也能过闸门，且动作仍按
  // 目标组件真实类型裁决（继承进来的 targetComponentId 会走下面的存在性/类型校验）。
  if (raw.definitionId !== undefined) {
    if (typeof raw.definitionId !== "string" || !raw.definitionId.trim()) {
      errors.push("definitionId 必须是非空字符串");
    } else {
      const def = ctx.eventDefinitions().find((d) => d.id === raw.definitionId);
      if (!def) {
        errors.push(`definitionId "${raw.definitionId}" 不在当前网站的事件定义里（先 event_definition_list / event_definition_add）`);
      } else {
        for (const key of DEF_INHERIT_KEYS) {
          if (raw[key] === undefined && def[key] !== undefined) raw[key] = def[key];
        }
        accepted.definitionId = raw.definitionId;
      }
    }
  }

  const sourceId = typeof raw.sourceComponentId === "string" ? raw.sourceComponentId : (partial ? undefined : "");
  const targetId = typeof raw.targetComponentId === "string" ? raw.targetComponentId : (partial ? undefined : "");
  const action = typeof raw.targetAction === "string" ? raw.targetAction : (partial ? undefined : "");

  const needsTarget = action ? !TARGETLESS_ACTIONS.has(action) : true;

  if (!partial && !sourceId) errors.push("缺 sourceComponentId");
  if (!partial && !targetId && needsTarget) errors.push("缺 targetComponentId");
  if (!partial && !action) errors.push("缺 targetAction（可先 event_actions_doc 查词表）");

  // 存在性 + 活动视图约束：绑定两端都必须是当前活动视图里的真实组件
  const source = sourceId ? ctx.getComponent(sourceId) : undefined;
  const target = targetId ? ctx.getComponent(targetId) : undefined;
  if (sourceId && !source) errors.push(`源组件 ${sourceId} 不在当前活动视图（本工具不能跨视图绑）`);
  if (targetId && !target) errors.push(`目标组件 ${targetId} 不在当前活动视图`);
  if (needsTarget && sourceId && targetId && sourceId === targetId) errors.push("源与目标不能是同一个组件");

  // 站点性质闸门（创建时声明 / api_set 可改）：显式 static 的站点没有 API 数据通道，
  // data/threshold 触发与 callApi 绑上就是"改了必然不生效"的假控件 —— 如实拒绝并给出
  // 改判路径（与 README「API 链接」章节、project.json siteMode 三件套同口径）。
  // 只对显式 static 执法；auto 推断出的静态走 api_get 的 siteModeHint 提示，不硬拦
  //（推断只扫当前可得数据，硬拦会误伤还没装配完的场景）。
  const apiCfg = typeof ctx.apiConfig === "function" ? ctx.apiConfig() : undefined;
  const declaredSiteMode = (apiCfg as Record<string, unknown> | undefined)?.siteMode;
  if (declaredSiteMode === "static") {
    const trig = typeof raw.triggerSource === "string" ? raw.triggerSource : "interaction";
    if (trig === "data" || trig === "threshold") {
      errors.push(
        `站点已声明为纯静态（siteMode=static）：没有 API 数据通道，${trig} 触发绑定后不会生效。` +
          `需取数时先改判动态：api_set {"api":{"siteMode":"dynamic"}} 并用 datasource_add 建 API 数据源；否则改绑交互触发（onClick 等）`,
      );
    }
    if (action === "callApi") {
      errors.push(
        `站点已声明为纯静态（siteMode=static）：callApi 没有可调的后端，绑定后不会生效。` +
          `需取数时先改判动态并配 baseUrl（api_set），或改用 navigate/switchView 等不依赖网络的动作`,
      );
    }
  }
  // state 触发源未实现（编辑端无订阅分支 / 发布端注释占位）—— 任何站点都拒绝，与
  // event_definition_add 闸门、UI 下拉（IMPLEMENTED_TRIGGER_SOURCE_IDS）同一口径。
  const bindTrig = typeof raw.triggerSource === "string" ? raw.triggerSource : "interaction";
  if (bindTrig === "state") {
    errors.push(STATE_TRIGGER_UNIMPLEMENTED_NOTE + "（绑定未创建/未改动）");
  }

  if (source) {
    const allowed = getEventsForComponent(source.type, typeof raw.triggerSource === "string" ? raw.triggerSource : "interaction");
    if (!partial && !raw.sourceEvent) errors.push(`缺 sourceEvent（${source.type} 可用：${allowed.map((e) => e.name).join("/")})`);
    if (raw.sourceEvent !== undefined && !allowed.some((e) => e.name === raw.sourceEvent)) {
      errors.push(`sourceEvent "${String(raw.sourceEvent)}" 不在 ${source.type} 的事件表里（可用：${allowed.map((e) => e.name).join("/")}）`);
    }
  }

  let paramsGate: { value?: Record<string, unknown>; droppedKeys: Array<{ key: string; reason: string }>; errors: string[] } | null = null;
  let actionRejected = false;
  if (action) {
    // P1-10 甲：动作分两类 —— 内置动作（与目标类型无关）与组件动作（只对该组件类型成立）。
    // 组件动作必须按**目标组件的真实类型**放行：给文本框绑「打开弹窗」是假控件。
    const targetType = target?.type;
    const isBuiltin = BUILTIN_ACTIONS.some((a) => a.name === action);
    // ⚠️ 目标组件不存在（前面已报错）⇒ 类型未知 ⇒ 组件动作必须一并拒绝，
    // 绝不能让 componentActionByName(name, undefined) 仅按名称退回命中。
    const compAction = isBuiltin || !target ? undefined : componentActionByName(action, targetType);
    if (!isBuiltin && !compAction) {
      actionRejected = true;
      const loose = componentActionByName(action);
      errors.push(
        loose
          ? `targetAction "${action}" 是组件动作，只对 ${loose.componentTypes.join("/")} 成立；目标组件是 ${targetType ?? "未知类型"}`
          : `targetAction "${action}" 不是内置动作，也不是任何组件动作（用 event_actions_doc 查词表）`,
      );
    } else {
      paramsGate = gateActionParams(action, raw.params, targetType);
      errors.push(...paramsGate.errors);
      droppedKeys.push(...paramsGate.droppedKeys);

      // callApi 联合校验（词表 schema 只声明"url 与 dataSourceId 二选一"，存在性要 ctx 才能裁决）：
      // 引用必须指向真实 API 数据源且已配地址 —— 否则绑定落库即死控件，与 siteMode=static 同口径拒绝
      if (action === "callApi" && paramsGate.errors.length === 0) {
        const p = (paramsGate.value ?? {}) as Record<string, unknown>;
        const refId = typeof p.dataSourceId === "string" ? p.dataSourceId.trim() : "";
        const hasUrl = typeof p.url === "string" && p.url.trim() !== "";
        if (!refId && !hasUrl) {
          errors.push(
            "callApi 需要 url 或 dataSourceId 至少其一：优先引用接口定义" +
              "（dataSourceId 取 datasource_list 中 dataMode=api 的 id，地址/方式随定义）",
          );
        } else if (refId) {
          const ds = (typeof ctx.dataSources === "function" ? ctx.dataSources() : []).find((d) => d.id === refId);
          if (!ds || ds.dataMode !== "api") {
            errors.push(`callApi 的 dataSourceId "${refId}" 不是有效的 API 数据源（用 datasource_list 查询真实 id）`);
          } else if (!ds.apiUrl && !ds.apiPath) {
            errors.push(`callApi 引用的数据源 "${refId}" 未配置地址（datasource_update 补 apiUrl 或 apiPath）`);
          }
        }
      }
    }
  }

  for (const key of ["condition", "dataTrigger", "thresholdTrigger", "timerTrigger"] as const) {
    if (raw[key] === undefined) continue;
    if (!isPlainJsonValue(raw[key]) && typeof raw[key] !== "string") { droppedKeys.push({ key, reason: "值必须是纯 JSON" }); continue; }
    accepted[key] = raw[key];
  }
  if (typeof raw.enabled === "boolean") accepted.enabled = raw.enabled;
  for (const key of ["throttle", "debounce"] as const) {
    if (raw[key] === undefined) continue;
    const n = finite(raw[key]);
    if (n === null || n < 0) droppedKeys.push({ key, reason: "必须是 ≥0 的毫秒数" });
    else accepted[key] = n;
  }
  if (typeof raw.triggerSource === "string") accepted.triggerSource = raw.triggerSource;
  // sourceEvent 必须显式落进 accepted：原实现只校验不落值，真实宿主靠 addEventBinding
  // 的默认值兜底 —— 定义里写的 input / node-click / onDataChange 会被静默换成 onClick。
  if (typeof raw.sourceEvent === "string") accepted.sourceEvent = raw.sourceEvent;
  // 「先定义、再绑定」引导：外部 Agent 新建绑定时不带 definitionId = 走 legacy 内联形态。
  // 内联绑定仍受支持（老场景兼容），但它脱离网站级定义池：不可复用、event_definition_remove
  // 看不见引用、语义散落在组件里 —— 对第三方 Agent 一律提示走定义通道（警告，不拒绝）。
  if (!partial && raw.definitionId === undefined) {
    gateWarnings.push({
      code: "inline-binding-without-definition",
      detail:
        "本次绑定没有引用网站级事件定义（内联形态）。规范通道是先 event_definition_add 定义事件（触发源/动作序列集中一处、可被多组件多视图复用），" +
        "再 event_bind 只带 {definitionId, sourceComponentId} 绑定实例。内联绑定建议仅用于一次性私有逻辑",
    });
  }
  if (sourceId) accepted.sourceComponentId = sourceId;
  if (targetId) accepted.targetComponentId = targetId;
  // 被拒的动作名绝不能进 accepted —— 闸门返回的是「可以落库的值」，不是「原始输入的副本」。
  // （event_bind/event_update 虽在 errors 时整体拒绝，但 accepted 里混着非法值等于闸门自己不干净。）
  if (action && !actionRejected) accepted.targetAction = action;
  if (paramsGate?.value && Object.keys(paramsGate.value).length > 0) accepted.params = paramsGate.value;
  else if (raw.params !== undefined && paramsGate && Object.keys(paramsGate.value ?? {}).length === 0 && paramsGate.errors.length === 0) {
    // 传了 params 但该动作无参数：键已在 droppedKeys 里上报，此处不再重复写入
  }

  if (raw.actions !== undefined) {
    if (!Array.isArray(raw.actions)) droppedKeys.push({ key: "actions", reason: "动作序列必须是数组" });
    else {
      const seqErrors: string[] = [];
      raw.actions.forEach((step, i) => {
        const s = step as Record<string, unknown>;
        const stepAction = typeof s?.targetAction === "string" ? s.targetAction : "";
        if (!stepAction) { seqErrors.push(`序列第 ${i + 1} 步缺 targetAction`); return; }
        // 序列步各有自己的目标组件 ⇒ 组件动作按**这一步**的目标类型校验。
        const stepTargetId = typeof s.targetComponentId === "string" ? s.targetComponentId : "";
        const stepTarget = stepTargetId ? ctx.getComponent(stepTargetId) : undefined;
        const stepType = stepTarget?.type;
        const stepBuiltin = BUILTIN_ACTIONS.some((a) => a.name === stepAction);
        // 目标组件不存在 ⇒ 无法裁决组件动作类型；此时按名字命中 = 闸门失守。
        const stepComp = stepBuiltin || !stepTarget ? undefined : componentActionByName(stepAction, stepType);
        if (!stepBuiltin && !stepComp) {
          const loose = componentActionByName(stepAction);
          seqErrors.push(
            loose
              ? `序列第 ${i + 1} 步动作 "${stepAction}" 是组件动作，只对 ${loose.componentTypes.join("/")} 成立；该步目标是 ${stepType ?? "未知类型"}`
              : `序列第 ${i + 1} 步动作 "${stepAction}" 不是内置动作`,
          );
          return;
        }
        const g = gateActionParams(stepAction, s.params, stepType);
        g.errors.forEach((e) => seqErrors.push(`序列第 ${i + 1} 步：${e}`));
      });
      if (seqErrors.length > 0) errors.push(...seqErrors);
      else accepted.actions = raw.actions;
    }
  }
  return { accepted, droppedKeys, errors, ...(gateWarnings.length > 0 ? { warnings: gateWarnings } : {}) };
}

/**
 * 站点级事件定义闸门（先定义、再绑定）。
 *
 * 与 gateEventBinding 的分工：
 * - 定义属**网站**，只描述「触发什么 + 做什么」，**不绑定具体源组件实例** ——
 *   所以这里没有 sourceComponentId（那是绑定侧的事）。
 * - 定义里的 targetComponentId / actions[].targetComponentId 允许暂时指向尚未
 *   创建/不在当前视图的组件（先定义、后装配也成立）；真正的动作类型裁决在
 *   绑定侧闸门用继承后的完整绑定做。
 */
export function gateEventDefinition(input: unknown, partial: boolean): BindingGate {
  const accepted: Record<string, unknown> = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    errors.push("事件定义必须是对象");
    return { accepted, droppedKeys, errors };
  }
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!(ED_KEYS as readonly string[]).includes(key)) droppedKeys.push({ key, reason: `事件定义只认 ${ED_KEYS.join("/")}` });
  }

  if (raw.name !== undefined) {
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) errors.push("name 必须是非空字符串");
    else accepted.name = name;
  } else if (!partial) {
    errors.push("缺 name（事件定义必须有展示名）");
  }

  if (raw.description !== undefined) {
    if (typeof raw.description !== "string") droppedKeys.push({ key: "description", reason: "必须是字符串" });
    else accepted.description = raw.description;
  }

  if (raw.triggerSource !== undefined) {
    if (typeof raw.triggerSource !== "string" || !(TRIGGER_SOURCE_IDS as readonly string[]).includes(raw.triggerSource)) {
      droppedKeys.push({ key: "triggerSource", reason: `只接受 ${TRIGGER_SOURCE_IDS.join("/")} 之一` });
    } else if (!(IMPLEMENTED_TRIGGER_SOURCE_IDS as readonly string[]).includes(raw.triggerSource)) {
      // state 在类型词表里但两端未实现 —— 收下就是造假定义，明确拒绝
      errors.push(STATE_TRIGGER_UNIMPLEMENTED_NOTE + "（定义未创建/未改动）");
    } else accepted.triggerSource = raw.triggerSource;
  }

  if (raw.sourceEvent !== undefined) {
    const sourceEvent = typeof raw.sourceEvent === "string" ? raw.sourceEvent.trim() : "";
    if (!sourceEvent) errors.push("sourceEvent 必须是非空字符串");
    else accepted.sourceEvent = sourceEvent;
  }

  if (raw.targetComponentId !== undefined) {
    const targetIdStr = typeof raw.targetComponentId === "string" ? raw.targetComponentId.trim() : "";
    if (!targetIdStr) droppedKeys.push({ key: "targetComponentId", reason: "必须是非空组件 id 字符串" });
    else accepted.targetComponentId = targetIdStr;
  }
  if (raw.targetAction !== undefined) {
    const actionStr = typeof raw.targetAction === "string" ? raw.targetAction.trim() : "";
    if (!actionStr) droppedKeys.push({ key: "targetAction", reason: "必须是非空动作名字符串" });
    else accepted.targetAction = actionStr;
  }

  if (raw.params !== undefined) {
    if (!isPlainJsonValue(raw.params)) droppedKeys.push({ key: "params", reason: "必须是纯 JSON" });
    else accepted.params = raw.params;
  }
  if (raw.condition !== undefined) {
    if (typeof raw.condition !== "string") droppedKeys.push({ key: "condition", reason: "必须是字符串" });
    else accepted.condition = raw.condition;
  }

  for (const key of ["dataTrigger", "thresholdTrigger", "timerTrigger"] as const) {
    if (raw[key] === undefined) continue;
    if (!isPlainJsonValue(raw[key])) { droppedKeys.push({ key, reason: "值必须是纯 JSON" }); continue; }
    accepted[key] = raw[key];
  }
  for (const key of ["throttle", "debounce"] as const) {
    if (raw[key] === undefined) continue;
    const n = finite(raw[key]);
    if (n === null || n < 0) droppedKeys.push({ key, reason: "必须是 ≥0 的毫秒数" });
    else accepted[key] = n;
  }

  if (raw.actions !== undefined) {
    if (!Array.isArray(raw.actions)) droppedKeys.push({ key: "actions", reason: "动作序列必须是数组" });
    else {
      const seqErrors: string[] = [];
      const steps: Record<string, unknown>[] = [];
      raw.actions.forEach((step, i) => {
        const s = step as Record<string, unknown>;
        const stepAction = typeof s?.targetAction === "string" ? s.targetAction.trim() : "";
        const stepTarget = typeof s?.targetComponentId === "string" ? s.targetComponentId.trim() : "";
        if (!stepAction) { seqErrors.push(`序列第 ${i + 1} 步缺 targetAction`); return; }
        if (!stepTarget) { seqErrors.push(`序列第 ${i + 1} 步缺 targetComponentId`); return; }
        if (s.params !== undefined && !isPlainJsonValue(s.params)) { seqErrors.push(`序列第 ${i + 1} 步 params 必须是纯 JSON`); return; }
        steps.push({ targetComponentId: stepTarget, targetAction: stepAction, ...(s.params !== undefined ? { params: s.params } : {}) });
      });
      if (seqErrors.length > 0) errors.push(...seqErrors);
      else accepted.actions = steps;
    }
  }
  return { accepted, droppedKeys, errors };
}

/** definitionId → 全站引用它的绑定（含所属视图），定义→绑定反查的唯一口径。 */
function refsByDefinition(
  ctx: OpsCtx,
): Map<string, Array<{ viewId: string | null; viewName: string | null; binding: Record<string, unknown> }>> {
  const map = new Map<string, Array<{ viewId: string | null; viewName: string | null; binding: Record<string, unknown> }>>();
  for (const row of ctx.allEventBindings()) {
    const id = row.binding.definitionId;
    if (typeof id !== "string" || !id) continue;
    const list = map.get(id) ?? [];
    list.push(row);
    map.set(id, list);
  }
  return map;
}

/** 组件的对外摘要（列表/回包共用；默认不带 config，防止上下文体积过大） */
function brief(c: OpsComponent, withConfig = false): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: c.id,
    type: c.type,
    name: c.name,
    transform: {
      x: c.transform.x,
      y: c.transform.y,
      width: c.transform.width,
      height: c.transform.height,
      ...(typeof c.transform.rotation === "number" ? { rotation: c.transform.rotation } : {}),
    },
    layerId: c.layerId,
    parentId: c.parentId ?? null,
    children: c.children ?? [],
    visible: c.visible !== false,
    locked: c.locked === true,
    zIndex: c.zIndex ?? 0,
  };
  // 刀 93（决策项 ㉑ 第③段）：件级样式/绑定/断点覆盖的**读侧**。以前可写不可见，
  // AI 只能凭记忆判断"我刚才那条样式写进去没有"，改稿时就会重复写或写错键。
  // 列表形态（component_list）只回"有哪些键"，全量留给 component_get —— 与 config 同一节制，
  // 200 个组件的站点若把每件的每条声明全部写入上下文，等于抵消刀 63 节省的体积。
  const styleKeys = Object.keys(c.style ?? {});
  if (styleKeys.length > 0) out.styleKeys = styleKeys;
  const bindingList = c.bindings ?? [];
  if (bindingList.length > 0) out.bindingCount = bindingList.length;
  const overrides = c.responsiveOverrides ?? {};
  const overrideShape: Record<string, unknown> = {};
  for (const bp of ["tablet", "mobile"] as const) {
    const o = overrides[bp];
    if (!o) continue;
    overrideShape[bp] = {
      styleKeys: Object.keys(o.style ?? {}),
      transformKeys: Object.keys(o.transform ?? {}),
    };
  }
  if (Object.keys(overrideShape).length > 0) out.responsiveOverrides = overrideShape;
  if (withConfig) {
    out.config = c.config ?? {};
    out.resolvedConfig = resolveComponentConfig(c.type, c.config ?? {});
    if (styleKeys.length > 0) out.style = c.style;
    if (bindingList.length > 0) out.bindings = bindingList;
    if (Object.keys(overrideShape).length > 0) {
      out.responsiveOverrides = { ...overrides } as Record<string, unknown>;
    }
  }
  return out;
}

/* ────────────── 刀 47C：图层树回读（layer_tree） ──────────────
 * 为什么单独立此动作：AI 用 plan_apply 一次装配数十个组件后，自审时只能逐件 component_get，
 * 看不见"整个视图的层级形状"（哪些层、层里装了什么、谁挂在谁身上、有没有组件没落进层）。
 * 本函数是**纯函数**（层表 + 组件表 → 回包载荷），断环、孤层、无归属组件全部如实上报，
 * 与 flattenLayerTree 同一条根判定口径：parentId 为 null **或缺失**都算根层（历史视图里
 * 存在缺字段的层时，=== null 会把整层组件误排除 —— 这是编辑器真实发生过的问题）。
 */

/** 单次回包每层/无归属清单的组件行数上限：计数永远是真值，只截列表（防上下文灌爆） */
export const LAYER_TREE_MAX_ITEMS = 200;

function compTreeRow(c: OpsComponent): Record<string, unknown> {
  return {
    id: c.id,
    name: c.name,
    type: c.type,
    zIndex: c.zIndex ?? 0,
    visible: c.visible !== false,
    locked: c.locked === true,
    transform: {
      x: c.transform.x,
      y: c.transform.y,
      width: c.transform.width,
      height: c.transform.height,
    },
  };
}

/** 层内组件表 → parentId 嵌套的行列表（环/断链守卫：宁可平铺上报也不许丢件） */
function nestComponents(rows: OpsComponent[]): { items: Array<Record<string, unknown>>; total: number; truncated: boolean } {
  const byId = new Map(rows.map((c) => [c.id, c]));
  const childIds = new Map<string, string[]>();
  for (const c of rows) {
    const p = c.parentId && byId.has(c.parentId) ? c.parentId : null;
    if (p) {
      const list = childIds.get(p) ?? [];
      list.push(c.id);
      childIds.set(p, list);
    }
  }
  const sortFn = (a: OpsComponent, b: OpsComponent) => (a.zIndex ?? 0) - (b.zIndex ?? 0) || (a.id < b.id ? -1 : 1);
  const roots = rows
    .filter((c) => !c.parentId || !byId.has(c.parentId))
    .sort(sortFn);
  const visited = new Set<string>();
  const items: Array<Record<string, unknown>> = [];
  const walk = (c: OpsComponent): Record<string, unknown> => {
    visited.add(c.id);
    const row = compTreeRow(c);
    if (c.parentId && !byId.has(c.parentId)) row.detachedParentId = c.parentId; // 父组件位于其他层或已删除：如实标断链
    const kids = (childIds.get(c.id) ?? [])
      .map((k) => byId.get(k))
      .filter((k): k is OpsComponent => Boolean(k))
      .sort(sortFn);
    if (kids.length > 0) row.children = kids.map((k) => (visited.has(k.id) ? { id: k.id, orphan: "parentCycle" } : walk(k)));
    return row;
  };
  for (const r of roots) items.push(walk(r));
  // 环里的件（从任何根都到不了）：平铺补报，绝不静默丢失
  for (const c of rows) {
    if (!visited.has(c.id)) {
      visited.add(c.id);
      const row = compTreeRow(c);
      row.orphan = "parentCycle";
      items.push(row);
    }
  }
  const truncated = items.length > LAYER_TREE_MAX_ITEMS;
  return { items: truncated ? items.slice(0, LAYER_TREE_MAX_ITEMS) : items, total: rows.length, truncated };
}

export function buildLayerTree(
  layers: OpsLayer[],
  components: OpsComponent[],
  opts: { rootLayerId?: string; includeComponents: boolean },
): Record<string, unknown> {
  const map = new Map(layers.map((l) => [l.id, l]));
  const visited = new Set<string>();
  const orphans: Array<Record<string, unknown>> = [];

  // 组件先按 layerId 分堆；落不进任何层的单列（装配期 layerId 写错 = 画布上看不见，这是事故信号）
  const byLayer = new Map<string, OpsComponent[]>();
  const unassigned: OpsComponent[] = [];
  for (const c of components) {
    if (!c.layerId || !map.has(c.layerId)) unassigned.push(c);
    else {
      const list = byLayer.get(c.layerId) ?? [];
      list.push(c);
      byLayer.set(c.layerId, list);
    }
  }

  const buildNode = (layer: OpsLayer): Record<string, unknown> => {
    visited.add(layer.id);
    const kids = (layer.children ?? [])
      .map((cid) => map.get(cid))
      .filter((k): k is OpsLayer => Boolean(k) && !visited.has(k!.id))
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
    const missing = (layer.children ?? []).filter((cid) => !map.has(cid));
    const node: Record<string, unknown> = {
      layerId: layer.id,
      name: layer.name,
      type: layer.type,
      order: layer.order,
      visible: layer.visible,
      locked: layer.locked,
      opacity: layer.opacity,
      ...(layer.color ? { color: layer.color } : {}),
      ...(layer.isDefault ? { isDefault: true } : {}),
      ...(layer.isBackground ? { isBackground: true } : {}),
      children: kids.map((k) => buildNode(k)),
    };
    if (missing.length > 0) node.missingChildren = missing; // children 里指不到实体的 id：照报
    if (opts.includeComponents) {
      const rows = nestComponents(byLayer.get(layer.id) ?? []);
      node.componentTotal = rows.total;
      node.components = { total: rows.total, returned: rows.items.length, truncated: rows.truncated, items: rows.items };
    } else {
      node.componentTotal = (byLayer.get(layer.id) ?? []).length;
    }
    return node;
  };

  const startNodes = opts.rootLayerId
    ? [map.get(opts.rootLayerId)!]
    : layers
        .filter((l) => {
          if (l.parentId === null || l.parentId === undefined) return true; // 根判定与 flattenLayerTree 同口径（缺字段也算根）
          const inCycleOrBroken = !map.has(l.parentId);
          if (inCycleOrBroken) orphans.push({ layerId: l.id, name: l.name, reason: "parent_missing", brokenParentId: l.parentId });
          return false;
        })
        .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  const tree = startNodes.map((l) => buildNode(l));
  // 父链成环导致从任何根都到不了的层：补报到孤层清单，绝不静默丢。
  // 只看全树模式 —— 子树模式下"没走到"是参数使然，不是缺陷，不许混进事故清单。
  if (!opts.rootLayerId) {
    for (const l of layers) {
      if (!visited.has(l.id) && !orphans.some((o) => o.layerId === l.id)) {
        orphans.push({ layerId: l.id, name: l.name, reason: "unreachable_parent_chain", brokenParentId: l.parentId ?? null });
      }
    }
  }

  const un = nestComponents(unassigned);
  return {
    layerTotal: layers.length,
    componentTotal: components.length,
    tree,
    orphanLayers: orphans,
    unassignedComponents: { total: un.total, returned: un.items.length, truncated: un.truncated, items: un.items },
  };
}

/* ────────────── 刀 62：装配摘要（plan_apply 回包里自动附赠的那一眼自检） ──────────────
 * 为什么补充本摘要：AI 用 plan_apply 装配完一页后，想了解"装配成什么形状"只能**再发一次 layer_tree** ——
 * 一次往返只为获取本可立即返回的事实。回包因此自带一份**精简**摘要：
 * 层级形状 + 落位对账 + 三类"装上了但画布上没有"的事故信号；不带组件行（逐件详情仍在 layer_tree，
 * 摘要不得使上下文体积过大）。
 *
 * 落地铁律：**判定口径照抄渲染端，不凭想象**（第五十三轮逐行核对 + 第五十四轮复核行号）：
 * - `useCanvasScene.ts:18` `flattenLayerTree(layers).filter(l => l.type === 'layer')`
 *   ⇒ 组件的 layerId 指向 group，等于根本不进画布的渲染集合；
 * - `useCanvasScene.ts:25` `.filter(layer => layer.visible)`
 *   ⇒ 只看节点**自己**的 visible：祖先分组被隐藏不会遮住子层。所以摘要**不报**"祖先隐藏"，
 *     报了就是让 AI 去修一个不存在的 bug（假信号比漏信号更费轮次）；
 * - `useCanvasScene.ts:28` `.filter(comp => comp.visible && !comp.parentId)` + `EditorCanvas/index.tsx:202` childrenMap
 *   ⇒ 只有**根组件**按 layerId 找层，子组件跟着父亲渲染、与自己在哪层无关。
 *   ⇒ 所以落位对账只对根组件计算。拿子组件计算 inGroup，等于向 AI 谎报一个"其实看得见"的事故。
 *   ⇒ 同一条 :28 还说明**组件自己 visible=false 就不渲染**。第五十三轮把它算进了 renderable，
 *     而本函数自己的 howToReview 却写着"renderable 不含 visible=false 的件" —— 第五十四轮查读端时抓到，
 *     改为单列 `selfHidden` 一桶（守则：**账与文案不许各说各话**）。
 *
 * 刀 63 另核了一处 **画布 ≠ 产物** 的事实（从此不许含糊写"画布与产物都不显示"）：
 * - 画布：`useCanvasScene.ts:18` 筛掉 group、`:25` 筛掉隐藏层、`:28` 筛掉隐藏件；
 * - 产物 codegen：`engine.ts:225` 只留 `visible !== false` 的根件；`engine.ts:228` 只在
 *   `layers.length > 1` 时才按层分组；`engine.ts:238-241` 对层节点**只筛 visible、不看 type**；
 *   `engine.ts:283-288` 单图层模式直接铺全部根件（连 layerId 都不看）。
 *   ⇒ 所以 inGroup / inOrphanLayer / unassigned 三类是**画布看不见、产物可能照发**；
 *     只有 selfHidden 是两端都不渲染。"编辑器里没有、发布出去却有"比"哪端都没有"更难被发现，
 *     摘要必须按此口径分开说明（已列 §5.5 决策项：codegen 是否与画布同口径筛层）。
 */

/** 摘要里最多列几层：足以呈现真实站点的层级形状，并阻止单次装配使回包体积过大 */
export const ASSEMBLY_DIGEST_MAX_LAYERS = 40;
/** 每类事故最多附几个样本 id（计数永远是真值，只截样本） */
export const ASSEMBLY_DIGEST_MAX_SAMPLES = 20;

/** 事故清单的一行：count 是真值，detail 里带样本与修法 */
interface AssemblyIssue {
  issue: string;
  count: number;
  detail: string;
}

function idSample(ids: string[]): string {
  const head = ids.slice(0, ASSEMBLY_DIGEST_MAX_SAMPLES);
  return head.join("/") + (ids.length > head.length ? `…等 ${ids.length} 个` : "");
}

export function buildAssemblyDigest(layers: OpsLayer[], components: OpsComponent[]): Record<string, unknown> {
  // 层级形状/孤层/断链一律复用 buildLayerTree：另写一份遍历就是第二事实源，迟早和 layer_tree 对不上账
  const full = buildLayerTree(layers, components, { includeComponents: false });
  const layerById = new Map(layers.map((l) => [l.id, l]));
  const orphans = Array.isArray(full.orphanLayers) ? (full.orphanLayers as Array<Record<string, unknown>>) : [];
  const orphanIds = new Set(orphans.map((o) => String(o.layerId)));

  const unassigned: string[] = [];
  const inGroup: string[] = [];
  const inHidden: string[] = [];
  const inOrphan: string[] = [];
  /** 组件自己 visible=false：画布与产物**两端**都不渲染（多为刻意的初始隐藏态，不当事故报） */
  const selfHidden: string[] = [];
  // 事故需定位到"哪一层"：只给组件 id 时，AI 还需再查一次才能确定目标层
  const groupKeys = new Set<string>();
  const hiddenKeys = new Set<string>();
  const orphanKeys = new Set<string>();
  let renderable = 0;

  // 只有根组件参与落位判定（子组件随父渲染 —— 见上方渲染端事实第 3 条）
  const rootComps = components.filter((c) => !c.parentId);
  for (const c of rootComps) {
    const l = c.layerId ? layerById.get(c.layerId) : undefined;
    if (!l) { unassigned.push(c.id); continue; }
    const key = `${l.id}（${l.name}）`;
    if (l.type !== "layer") { inGroup.push(c.id); groupKeys.add(key); continue; }
    if (orphanIds.has(l.id)) { inOrphan.push(c.id); orphanKeys.add(key); continue; }
    if (l.visible === false) { inHidden.push(c.id); hiddenKeys.add(key); continue; }
    // 落位没问题，才轮到组件自己的显隐（刀 63）：useCanvasScene.ts:28 与 engine.ts:225 都筛它。
    // 混进 renderable 就是"账上说渲染得了、屏幕上没有"；混进事故桶又是另一种谎（隐藏常是设计）。
    if (c.visible === false) { selfHidden.push(c.id); continue; }
    renderable += 1;
  }
  const keyList = (keys: Set<string>) => [...keys].slice(0, ASSEMBLY_DIGEST_MAX_SAMPLES).join("、");

  const rows: Array<Record<string, unknown>> = [];
  const walk = (nodes: unknown[], depth: number) => {
    for (const raw of nodes) {
      const n = raw as Record<string, unknown>;
      if (rows.length < ASSEMBLY_DIGEST_MAX_LAYERS) {
        rows.push({
          layerId: n.layerId,
          name: n.name,
          type: n.type,
          depth,
          order: n.order,
          visible: n.visible,
          locked: n.locked,
          componentTotal: typeof n.componentTotal === "number" ? n.componentTotal : 0,
          ...(Array.isArray(n.missingChildren) && n.missingChildren.length > 0 ? { missingChildren: n.missingChildren } : {}),
        });
      }
      walk(Array.isArray(n.children) ? n.children : [], depth + 1);
    }
  };
  walk(Array.isArray(full.tree) ? full.tree : [], 0);

  const needsAttention: AssemblyIssue[] = [];
  if (unassigned.length > 0) {
    needsAttention.push({
      issue: "unassigned-component",
      count: unassigned.length,
      detail: `${unassigned.length} 个根组件的 layerId 指不到任何层 = 画布上不存在（装配事故）。${idSample(unassigned)} —— 先 layer_tree 看有哪些层，再 component_move_to_layer {componentIds:[…], layerId} 一次性迁回（产物侧单图层模式连 layerId 都不看 engine.ts:283，所以它们可能仍被发布，不能以"产物里有"推断"画布上可见"）`,
    });
  }
  if (inGroup.length > 0) {
    needsAttention.push({
      issue: "component-in-group",
      count: inGroup.length,
      detail: `${inGroup.length} 个根组件挂在**分组**上：画布只渲染 type=layer 的节点（useCanvasScene.ts:18），画布上看不见它们；但产物侧 codegen 对层节点只筛 visible、不看 type（engine.ts:238-241），于是它们**可能仍被发布** = 编辑器里没有、线上却有。所在分组：${keyList(groupKeys)}；组件：${idSample(inGroup)} —— component_move_to_layer {componentIds:[…], layerId} 一次迁移到具体图层，分组仅用于组织`,
    });
  }
  if (inHidden.length > 0) {
    needsAttention.push({
      issue: "component-in-hidden-layer",
      count: inHidden.length,
      detail: `${inHidden.length} 个根组件所在的层当前 visible=false：画布一定不渲染（useCanvasScene.ts:25），产物只在多图层模式筛隐藏层（engine.ts:240，单图层模式不筛）。所在层：${keyList(hiddenKeys)}；件：${idSample(inHidden)}。若属刻意隐藏可忽略本条；否则执行 layer_update {layerId, visible:true}`,
    });
  }
  if (inOrphan.length > 0) {
    needsAttention.push({
      issue: "component-in-orphan-layer",
      count: inOrphan.length,
      detail: `${inOrphan.length} 个根组件在**孤层**里（父链断裂/成环，从任何根都到不了，flattenLayerTree 走不到 = 画布上不存在）。所在层：${keyList(orphanKeys)}；件：${idSample(inOrphan)} —— layer_tree 的 orphanLayers 会点名是哪一层，用 layer_move {layerId, parentId:null} 把它挂回根层（codegen 不摊平层树，这些件可能仍在产物里，先挂回再判断）`,
    });
  }
  if (orphans.length > 0) {
    needsAttention.push({
      issue: "orphan-layer",
      count: orphans.length,
      detail: `${orphans.length} 个层从任何根层都到不了（${orphans.slice(0, ASSEMBLY_DIGEST_MAX_SAMPLES).map((o) => `${o.layerId}:${o.reason}`).join(" / ")}）。层本身不出现在画布上，里面的东西画布上一律看不见`,
    });
  }
  // selfHidden 刻意**不进** needsAttention：那份清单的契约是"事故"，而组件自己隐藏多半是设计
  // （弹窗初始态、按需展开）。把它列进去 = 邀请 AI 去把用户刻意藏起来的东西点开。
  // 它仍在 placement.selfHidden / notRenderedRoots / howToReview 里可见，一个数都没藏。
  const notRenderedRoots =
    inGroup.length + inHidden.length + inOrphan.length + unassigned.length + selfHidden.length;
  return {
    layerTotal: layers.length,
    componentTotal: components.length,
    // 落位对账的口径固定在回包里：**六**桶之和 == rootComponentTotal（有测试锁定，AI 可自行验算）
    rootComponentTotal: rootComps.length,
    placement: {
      renderable,
      inGroup: inGroup.length,
      inHiddenLayer: inHidden.length,
      inOrphanLayer: inOrphan.length,
      unassigned: unassigned.length,
      selfHidden: selfHidden.length,
    },
    /** 一眼数：装上了但不会出现在画布上的根组件（明细在 placement 各桶，事故判定在 needsAttention） */
    notRenderedRoots,
    notRenderedRootsWhy:
      "其中 inGroup / inOrphanLayer / unassigned 是装配事故（画布看不见，产物可能照发）；" +
      "inHiddenLayer / selfHidden 常常是刻意隐藏。notRenderedRoots>0 不直接判为失败，按 needsAttention 逐条判定。",
    layers: rows,
    layersListed: rows.length,
    layersTruncated: rows.length < layers.length,
    needsAttention,
    howToReview:
      "placement 只对**根组件**计数：子组件随父渲染（useCanvasScene.ts:28 + EditorCanvas/index.tsx:202），单独算会把看得见的报成事故。" +
      "renderable = 落位正确且自己 visible!=false 的根件（画布真会画出来的那一集合）；selfHidden 单列，不混进 renderable 也不算事故。" +
      "画布口径与产物口径**不完全相同**：codegen 不看层的 type、不摊平层树，单图层模式还不筛隐藏层（engine.ts:225/238-241/283-288），" +
      "所以 inGroup/inOrphanLayer/unassigned 是『编辑器里看不见、发布出去可能有』—— 一律挪回可见图层，不依据产物行为反推画布状态。" +
      "逐件详情用 layer_tree {layerId?, includeComponents:true}；批量修复落位用 component_move_to_layer {componentIds, layerId}。",
  };
}

/* ────────────── 刀 63：装配摘要的唯一取用口 ──────────────
 * plan_apply 与 overview 共用这一份，**不许各写一份取数与降级逻辑**（两套迟早漂成两套事实）。
 * 为什么要包 try：摘要是纯回读，其自身计算失败时不得把已发生的事报成"未发生"，
 * 更不许让 AI 以为"结构我已经核对过了" —— 如实降级成 assembly.error 并把路指回 layer_tree。
 */
function safeAssemblyDigest(ctx: OpsCtx, why: string): Record<string, unknown> {
  try {
    return buildAssemblyDigest(ctx.layers(), ctx.listComponents());
  } catch (err) {
    return {
      error: `assembly-digest-failed: ${err instanceof Error ? err.message : String(err)}`,
      note: `${why} —— 请先发一次 layer_tree 复核，不得凭记忆声称结构已核对`,
    };
  }
}

/* ────────────── 刀 47D：图层写侧的公共件 ──────────────
 * 三条刻意的裁决（都有测试盯着，改前先读）：
 * 1. **父子关系取双向并集**：`children` 数组与 `parentId` 字段任一说了话就算父子。
 *    历史场景里两者会不一致（layer_tree 的 missingChildren 就是这个现象的回声），
 *    而本文件用这套关系做**破坏性判定**（删层会连带删多少组件、挪层会不会成环），
 *    少算一条边 = 少报一个被删的组件 = 谎报。宁可多算，不可漏算。
 * 2. **越界拒收，不静默夹值**：opacity 传 1.5 即为错误，静默改为 1 是最难发现的错误（同 gateCanvas 口径）。
 * 3. **锁定 = 用户明确的不可改动指令**：写、移动、删均拒绝；唯一例外是显式 `locked:false`（解锁本身是退路）。
 */

/** 图层名长度上限：足以容纳"导航栏/首屏 Hero"，阻止把整段文案写入层名（过长层名会挤占面板与回包） */
export const LAYER_NAME_MAX = 80;

const LAYER_KINDS = new Set<LayerKind>(["layer", "group"]);

/**
 * 锁定保护向上收口（修复 P0-2）：组件写/删动作不能只看组件自身 `locked`，
 * 还要沿两条祖先链查：① `parentId` 组件链；② `layerId` → 父层链。
 * 任一处祖先处于锁定态，该组件就拒绝被改/删——容器锁保护内部，与 `layer_*` 动作同口径。
 *
 * 返回拒绝原因字符串；无任何锁定返回 `null`。
 * 注意：祖先锁不可被"显式 `locked:false`"绕过——那是解容器锁的义务，不是改内部件的通道；
 * 自身锁亦维持现状（拒绝一切写入，含 `locked:false`，与既有的组件级语义一致）。
 */
/** 写动作落点回显：写动作只落在活动视图 —— 回包带 writtenViewId 让 Agent 每次可核对落点 */
function activeViewIdOf(ctx: OpsCtx): string | null {
  const meta = ctx.sceneMeta() as Record<string, unknown>;
  return (meta?.activeViewId as string | undefined) ?? null;
}

function lockedBlockReason(ctx: OpsCtx, comp: OpsComponent): string | null {
  if (comp.locked === true) {
    return `组件 ${comp.id}（${comp.name ?? comp.id}）自身被用户锁定，拒绝改动 —— 需要用户先在图层面板解锁`;
  }
  const compById = new Map(ctx.listComponents().map((c) => [c.id, c]));  let pid: string | null | undefined = comp.parentId ?? null;
  while (pid) {
    const p = compById.get(pid);
    if (!p) break;
    if (p.locked === true) {
      return `组件 ${comp.id}（${comp.name ?? comp.id}）的父组件 ${p.id}（${p.name ?? p.id}）被用户锁定，连带拒绝改动 —— 先解锁父组件 ${p.id}`;
    }
    pid = p.parentId ?? null;
  }
  const layers = ctx.layers();
  const layerById = new Map(layers.map((l) => [l.id, l]));
  let lid: string | null | undefined = comp.layerId ?? null;
  while (lid) {
    const l = layerById.get(lid);
    if (!l) break;
    if (l.locked === true) {
      return `组件 ${comp.id}（${comp.name ?? comp.id}）所在图层 ${l.id}（${l.name}）被用户锁定，连带拒绝改动 —— 先解锁该图层 ${l.id}`;
    }
    lid = l.parentId ?? null;
  }
  return null;
}

/** 双向父子表：children 登记 ∪ parentId 反查（见本节裁决 1） */
function layerChildrenMap(layers: OpsLayer[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const push = (parentId: string, childId: string) => {
    if (parentId === childId) return; // 自环：不算边
    const list = map.get(parentId) ?? [];
    if (!list.includes(childId)) list.push(childId);
    map.set(parentId, list);
  };
  for (const l of layers) {
    for (const cid of l.children ?? []) {
      if (map.has(cid) === false && !layers.some((x) => x.id === cid)) continue; // 指向不存在的实体：由 layer_tree 报 missingChildren，这里不造边
      push(l.id, cid);
    }
    if (l.parentId) push(l.parentId, l.id);
  }
  return map;
}

/**
 * **只认 `children` 登记**的子层集合（含自己）—— 与 `getLayerDescendants`（types/editor.ts:760）
 * 同一条口径，一字不改地照搬它的语义。
 *
 * 为什么必须单独有这一份：store 的级联删层与级联显隐**都只走 children 数组**。
 * 破坏性动作的账（"删这一层会带走几个组件"）必须按 store 真正会删的集合来报，
 * 按双向并集报会多报成"你以为删了、其实还挂着"，那是另一种谎报。
 */
export function layerChildSubtree(layers: OpsLayer[], rootId: string): string[] {
  const map = new Map(layers.map((l) => [l.id, l]));
  const node = map.get(rootId);
  if (!node) return [rootId];
  const ids: string[] = [rootId];
  const seen = new Set<string>([rootId]);
  const walk = (children: string[] | undefined) => {
    for (const cid of children ?? []) {
      if (seen.has(cid)) continue; // 环兜底：坏数据里 children 互指时本函数必须收敛，否则一次调用把前端线程卡死
      seen.add(cid);
      ids.push(cid);
      walk(map.get(cid)?.children);
    }
  };
  walk(node.children);
  return ids;
}

/**
 * 以 rootId 为根的整棵子层 id（含自己，双向并集）。visited 兜环：坏数据里父子互指时
 * 这个函数必须收敛（否则删除计数与级联会死循环 —— 那是把 AI 的调用变成前端卡死）。
 */
export function layerSubtreeIds(layers: OpsLayer[], rootId: string): string[] {
  const childrenOf = layerChildrenMap(layers);
  const out: string[] = [];
  const visited = new Set<string>();
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    out.push(id);
    for (const c of childrenOf.get(id) ?? []) stack.push(c);
  }
  return out;
}

/** 十六进制色（#RGB/#RGBA/#RRGGBB/#RRGGBBAA）。图层面板色板是 8 色（LAYER_COLORS），
 *  但不强制 AI 只会挑那 8 色 —— 渲染端（面板图标）吃什么，闸门就只校验什么。 */
const LAYER_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** layer_update 的参数闸门：只认 5 个键，形状不对一律进 droppedKeys（不猜、不夹值）。
 *  刀 61 起不再有"静默忽略"：死键给专属拒收理由，未知键也必须出现在 droppedKeys 里 ——
 *  droppedKeys 是 AI 唯一的自查面，看不见被丢的键 = 教它谎报成功。
 *  opts.exclude：调用方自己的控制键（如 layerId），不报未知。 */
export function gateLayerPatch(
  args: Record<string, unknown>,
  opts: { exclude?: string[] } = {},
): {
  accepted: LayerPatch;
  droppedKeys: Array<{ key: string; reason: string }>;
  warnings: OpsWarning[];
} {
  const accepted: LayerPatch = {};
  const droppedKeys: Array<{ key: string; reason: string }> = [];
  const warnings: OpsWarning[] = [];
  if (args.name !== undefined) {
    const raw = args.name;
    if (typeof raw !== "string" || raw.trim() === "") {
      droppedKeys.push({ key: "name", reason: "需要非空字符串" });
    } else if (raw.trim().length > LAYER_NAME_MAX) {
      droppedKeys.push({ key: "name", reason: `长度 ${raw.trim().length} 超过上限 ${LAYER_NAME_MAX}（层名是面板与回包里的标识，不是文案位）` });
    } else {
      accepted.name = raw.trim();
    }
  }
  for (const key of ["visible", "locked"] as const) {
    if (args[key] === undefined) continue;
    if (typeof args[key] !== "boolean") {
      droppedKeys.push({ key, reason: "需要布尔值" });
      continue;
    }
    accepted[key] = args[key] as boolean;
  }
  if (args.opacity !== undefined) {
    const n = typeof args.opacity === "number" ? args.opacity : Number(args.opacity);
    if (!Number.isFinite(n)) droppedKeys.push({ key: "opacity", reason: "需要有限数值" });
    else if (n < 0 || n > 1) droppedKeys.push({ key: "opacity", reason: `只在 0~1 之间，收到 ${n}（已拒收：不做静默夹值）` });
    else accepted.opacity = n;
  }
  if (args.color !== undefined) {
    const raw = typeof args.color === "string" ? args.color.trim() : "";
    if (typeof args.color !== "string" || !LAYER_COLOR_RE.test(raw)) {
      droppedKeys.push({ key: "color", reason: `需要十六进制色（#RGB/#RGBA/#RRGGBB/#RRGGBBAA），收到 ${JSON.stringify(args.color)}。色板参考：#2196F3 #4CAF50 #FF9800 #9C27B0 #F44336 #00BCD4 #E91E63 #8BC34A` });
    } else {
      accepted.color = raw;
    }
  }
  // 死键（刀 61 实测：存得下、渲染端零消费点）：给专属理由，让 AI 知道"不是名字打错了"
  for (const key of Object.keys(DEAD_LAYER_KEYS)) {
    if (args[key] !== undefined) droppedKeys.push({ key, reason: DEAD_LAYER_KEYS[key] });
  }
  // 未知键不再静默消失（第五十二轮补的诚实面）：layer_update 的 args 会全量进闸门，
  // 除控制键/特殊警告键/死键外，任何键都必须被点名 —— 静默丢 = droppedKeys 说谎。
  const knownKeys = new Set<string>(["name", "visible", "locked", "opacity", "color", "type", "order", ...Object.keys(DEAD_LAYER_KEYS), ...(opts.exclude ?? [])]);
  for (const key of Object.keys(args)) {
    if (!knownKeys.has(key)) droppedKeys.push({ key, reason: "layer 闸门不认识这个键（能写的只有 name/visible/locked/opacity/color；排序/换父级走 layer_move，层身份 type 不可改）—— 未应用" });
  }
  if (args.type !== undefined) warnings.push({ code: "layer-type-immutable", detail: "不支持改层身份（layer↔group）：它决定画布渲不渲染，改等于挪一整批组件的可见性 —— 如需更换：新建一层并把组件挪过去" });
  if (args.order !== undefined) warnings.push({ code: "use-layer-move", detail: "layer_update 不管排序：排序/换父级请用 layer_move" });
  return { accepted, droppedKeys, warnings };
}

/** 写动作回包里的层回读形状（与 layer_tree 的节点同字段名，AI 不必记两套形状） */
function layerBrief(l: OpsLayer, componentCount = -1): Record<string, unknown> {
  const out: Record<string, unknown> = {
    layerId: l.id,
    name: l.name,
    type: l.type,
    parentId: l.parentId ?? null,
    children: [...(l.children ?? [])],
    order: l.order,
    visible: l.visible,
    locked: l.locked,
    opacity: l.opacity,
  };
  if (l.color) out.color = l.color;
  if (l.isDefault) out.isDefault = true;
  if (l.isBackground) out.isBackground = true;
  if (componentCount >= 0) out.componentCount = componentCount;
  return out;
}

/** 刀 62：单次迁移图层的组件数量上限。足以搬移一整个区块（真实页面一个 section 约十件），
 *  并阻止单次提交上千个 id 导致回包与撤销栈超出承载上限。 */
export const MOVE_BATCH_MAX = 100;

/**
 * component_move_to_layer 的参数归一（刀 62）：`{componentId}` 与 `{componentIds:[…]}` 是同一语义的两种写法。
 * 两者都给就取并集去重（保首次出现顺序）；一个都不给 / 形状不对 → 交回错误文案由调用方拒收，
 * **不许"猜一个最像的"**（同 gateCanvas 的"越界不夹值"口径）。
 */
function normalizeMoveIds(args: Record<string, unknown>): { ids: string[]; dupes: number; error?: string } {
  const ids: string[] = [];
  const single = str(args, "componentId");
  if (single) ids.push(single);
  if (args.componentIds !== undefined) {
    if (!Array.isArray(args.componentIds)) {
      return { ids: [], dupes: 0, error: "componentIds 需要字符串数组（只挪一件请用 componentId）" };
    }
    for (const item of args.componentIds) {
      if (typeof item !== "string" || item.trim() === "") {
        return { ids: [], dupes: 0, error: `componentIds 里混进了非字符串/空项：${JSON.stringify(item)} —— 已整批拒收，不做猜测性修正` };
      }
      ids.push(item.trim());
    }
  }
  if (ids.length === 0) {
    return { ids: [], dupes: 0, error: "component_move_to_layer 需要 {componentId, layerId} 或 {componentIds:[…], layerId}" };
  }
  const deduped = [...new Set(ids)];
  return { ids: deduped, dupes: ids.length - deduped.length };
}

/* ─────────────────────── 刀 64 · 批量几何（第五十五轮） ───────────────────────
 *
 * 为什么几何算术必须由我们来算，而不是让 AI 逐件 component_update：
 * ① 真实页面的"对齐一排 / 等宽 / 等间距"是**关系**，不是 N 个独立事实。让模型做 N 件
 *    件的减法与均分，错一处就得重来（往返成本高，也是"视觉上齐、实际差 3px"的来源）；
 * ② 编辑器**根本没有对齐命令**（本轮全 src 实测：alignComponents / distributeX / equalWidth
 *    零命中，editorStore 零命中）⇒ 没有既有语义可接，只能在这里算，落笔仍只用既有原语
 *    `mergeTransform` 一条路（不在裁决器里另开一套写几何的路子）。
 * 纯函数、不碰 ctx：所有算术都能脱宿主单测，回包里的 from/to 是从这里来的真账。
 */

/** 一次最多对齐几件（与 MOVE_BATCH_MAX 同档：一次调用的规模要能让权限卡点清） */
export const ALIGN_BATCH_MAX = 100;

export type AlignEdge = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";
export type AlignSizeRef = "max" | "min" | "first";

export interface AlignOptions {
  align?: AlignEdge;
  distribute?: "x" | "y";
  equalSize?: "width" | "height" | "both";
  /** 配 distribute：给了就按固定间隙排（从最靠前那件的原位起）；不给则均分现有跨度 */
  gap?: number;
  /** 等宽/等高的基准件，默认 max（缩小可能挤掉内容，放大只会留白 —— 两害取其轻） */
  sizeRef?: AlignSizeRef;
}

export interface AlignIssue {
  code: string;
  detail: string;
}

export interface AlignComputation {
  /** 与入参 rects 同下标的目标矩形 */
  targets: OpsRect[];
  applied: {
    align: AlignEdge | null;
    distribute: "x" | "y" | null;
    equalSize: "width" | "height" | "both" | null;
    gap: number | null;
    sizeRef: AlignSizeRef | null;
  };
  issues: AlignIssue[];
}

const ALIGN_EDGES: readonly AlignEdge[] = ["left", "hcenter", "right", "top", "vcenter", "bottom"];
const ALIGN_SIZE_REFS: readonly AlignSizeRef[] = ["max", "min", "first"];

export function isAlignEdge(v: unknown): v is AlignEdge {
  return typeof v === "string" && (ALIGN_EDGES as readonly string[]).includes(v);
}

export function isAlignSizeRef(v: unknown): v is AlignSizeRef {
  return typeof v === "string" && (ALIGN_SIZE_REFS as readonly string[]).includes(v);
}

/** 画布坐标是浮点，均分极易写出 133.33333333333334 这种噪声；统一到 0.01px，稳定且肉眼无差 */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** 对齐边所属的轴（x 轴的边不能和 distribute:'x' 同时用，两个意图互相抵消） */
function alignAxis(edge: AlignEdge): "x" | "y" {
  return edge === "top" || edge === "vcenter" || edge === "bottom" ? "y" : "x";
}

/**
 * 断点画布宽度（tablet / mobile）。
 *
 * 与 `src/types/editor.ts` 的 `BREAKPOINTS` **同源但本地复制** —— 本文件刻意
 * 不 import 编辑器类型（零编辑器运行时依赖，便于进 node 直渲 harness）。
 * 同形由 `src/canvasops/__tests__/executor.test.ts` 的「两端同形」用例锁住：
 * 改 BREAKPOINTS 必须同步改这里，否则用例会红。
 */
export const BREAKPOINT_CANVAS_WIDTH = { tablet: 768, mobile: 393 } as const;

/** 同轴对齐时用的跨度与单件尺寸（x 轴看 width，y 轴看 height） */
function spanOf(rects: OpsRect[], axis: "x" | "y"): { start: number; end: number } {
  const pos = rects.map((r) => (axis === "x" ? r.x : r.y));
  const size = rects.map((r) => (axis === "x" ? r.width : r.height));
  return {
    start: Math.min(...pos),
    end: Math.max(...pos.map((p, i) => p + size[i])),
  };
}

/**
 * 计算目标矩形。**固定顺序 = 等尺寸 → 对齐 → 等间距**（写入回包 applied，不得更改顺序：
 * 先等间距再等尺寸会让间隙重新变不均，AI 第二次调用就永远收敛不到它想要的画面）。
 */
export function computeAlignTargets(rects: OpsRect[], opts: AlignOptions): AlignComputation {
  const issues: AlignIssue[] = [];
  const work: OpsRect[] = rects.map((r) => ({ ...r }));
  const applied: AlignComputation["applied"] = {
    align: opts.align ?? null,
    distribute: opts.distribute ?? null,
    equalSize: opts.equalSize ?? null,
    gap: null,
    sizeRef: null,
  };

  // ① 等尺寸
  if (opts.equalSize) {
    const sizeRef: AlignSizeRef = opts.sizeRef ?? "max";
    applied.sizeRef = sizeRef;
    const pick = (vals: number[]) =>
      sizeRef === "min" ? Math.min(...vals) : sizeRef === "first" ? vals[0] : Math.max(...vals);
    if (opts.equalSize === "width" || opts.equalSize === "both") {
      const ref = pick(work.map((r) => r.width));
      for (const r of work) r.width = ref;
    }
    if (opts.equalSize === "height" || opts.equalSize === "both") {
      const ref = pick(work.map((r) => r.height));
      for (const r of work) r.height = ref;
    }
  }

  // ② 对齐（跨轴：x 轴的边只动 x，y 轴的边只动 y）
  if (opts.align) {
    const axis = alignAxis(opts.align);
    const span = spanOf(work, axis);
    const mid = (span.start + span.end) / 2;
    for (const r of work) {
      if (axis === "x") {
        if (opts.align === "left") r.x = span.start;
        else if (opts.align === "right") r.x = span.end - r.width;
        else r.x = mid - r.width / 2;
      } else {
        if (opts.align === "top") r.y = span.start;
        else if (opts.align === "bottom") r.y = span.end - r.height;
        else r.y = mid - r.height / 2;
      }
    }
  }

  // ③ 等间距
  if (opts.distribute) {
    const axis = opts.distribute;
    const size = (r: OpsRect) => (axis === "x" ? r.width : r.height);
    const pos = (r: OpsRect) => (axis === "x" ? r.x : r.y);
    const setPos = (r: OpsRect, v: number) => {
      if (axis === "x") r.x = v;
      else r.y = v;
    };
    // 排序键 = 沿轴的位置；完全重合时按 id 无关的下标稳定排序（Math 不参与，顺序只取决于位置）
    const order = work.map((_r, i) => i).sort((a, b) => pos(work[a]) - pos(work[b]));
    const n = order.length;
    if (n < 3) {
      issues.push({
        code: "distribute-noop",
        detail: `等间距需要 ≥3 件才有意义（两件之间只有一个间隙，均分等于不动）。本次只执行了其余部分 —— 需拉开两件距离时用 component_align 的 align，或逐件 component_update 写坐标`,
      });
    } else if (opts.gap !== undefined) {
      applied.gap = opts.gap;
      let cursor = pos(work[order[0]]);
      for (const idx of order) {
        setPos(work[idx], cursor);
        cursor += size(work[idx]) + opts.gap;
      }
    } else {
      const totalSize = order.reduce((acc, idx) => acc + size(work[idx]), 0);
      const first = pos(work[order[0]]);
      const last = pos(work[order[n - 1]]);
      const lastSize = size(work[order[n - 1]]);
      const spanPx = last + lastSize - first;
      let gap = (spanPx - totalSize) / (n - 1);
      if (gap < 0) {
        // 空间不足：不猜测意图、不写入负间隙（否则组件将落入重叠更严重的状态），按零间隙紧排并如实上报
        issues.push({
          code: "distribute-overlap",
          detail: `现有跨度容纳不下这 ${n} 件（均分算出间隙 ${round2(gap)}px < 0）：已按 0 间隙从最靠前那件的原位紧排。若需真实等距，请先用 equalSize 收窄尺寸、或减少件数、或直接提供 gap`,
        });
        gap = 0;
        applied.gap = 0;
      } else {
        applied.gap = round2(gap);
      }
      let cursor = first;
      for (const idx of order) {
        setPos(work[idx], cursor);
        cursor += size(work[idx]) + gap;
      }
    }
  }

  for (const r of work) {
    r.x = round2(r.x);
    r.y = round2(r.y);
    r.width = round2(r.width);
    r.height = round2(r.height);
  }
  return { targets: work, applied, issues };
}

function fail(code: string, detail: string): CanvasOpsReply {
  return { requestId: undefined, ok: false, error: `${code}: ${detail}` };
}

// ───────── Architecture Phase 7：整站实时全貌 + 残留清理的共用读侧 ─────────

/** FNV-1a over the JSON form: deterministic across calls and processes. */
function stableDigest(value: unknown): string {
  const s = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `fnv1a-${h.toString(16).padStart(8, "0")}-${s.length}`;
}

/**
 * 每个视图的客观指纹。刻意**不**替外部 Agent 判断「哪个是残留」——
 * 那要拿参考项目比对才有答案；这里只把它判断所需的事实一次给全。
 */
function viewSignals(insp: OpsInspection | undefined, fallback: OpsView[]) {
  const textKey = /^(text|title|content|label|heading|subtitle|placeholder|alt|description|buttonText)$/i;
  if (!insp) {
    return fallback.map((v) => ({
      id: v.id, name: v.name, path: v.path ?? null, active: v.active,
      componentCount: v.componentCount,
      layerCount: null as number | null,
      eventBindingCount: null as number | null,
      sampleTexts: [] as string[],
      canvas: null,
    }));
  }
  return insp.views.map((v) => {
    const samples: string[] = [];
    for (const c of v.components) {
      for (const [k, val] of Object.entries(c.config ?? {})) {
        if (textKey.test(k) && typeof val === "string" && val.trim()) {
          const t = val.trim().replace(/\s+/g, " ").slice(0, 60);
          if (t && !samples.includes(t)) samples.push(t);
        }
      }
      if (samples.length >= 8) break;
    }
    return {
      id: v.id, name: v.name, path: v.path, active: v.active,
      componentCount: v.components.length,
      layerCount: v.layers.length,
      eventBindingCount: v.eventBindings.length,
      sampleTexts: samples.slice(0, 8),
      canvas: summarizeCanvasConfig(v.canvasConfig),
    };
  });
}

/** digest 的输入面：scene_inspect 与 scene_reset 的 before/after 必须是同一份东西。 */
function buildInspection(ctx: OpsCtx) {
  const insp = ctx.inspectViews?.();
  const globals = insp?.globals ?? {
    theme: ctx.theme(),
    apiConfig: ctx.apiConfig(),
    dataSources: ctx.dataSources(),
    canvasConfig: ctx.canvasConfig(),
    activeBreakpoint: null,
  };
  const payload = insp
    ? { views: insp.views, globals }
    : { views: [] as OpsInspectionView[], globals, activeViewComponents: ctx.listComponents() };
  return { insp, globals, payload, digest: stableDigest(payload) };
}

function inspectionSummary(ctx: OpsCtx) {
  const insp = ctx.inspectViews?.();
  const signals = viewSignals(insp, ctx.views());
  return {
    viewCount: signals.length,
    componentCount: signals.reduce((n, v) => n + v.componentCount, 0),
    views: signals.map((v) => ({
      id: v.id, name: v.name, path: v.path, active: v.active,
      componentCount: v.componentCount,
      layerCount: v.layerCount,
      eventBindingCount: v.eventBindingCount,
      canvas: v.canvas,
    })),
    degraded: !insp,
  };
}

/** Collect every `linkType` value buried in a component config (including JSON-string cells). */
function collectLinkTypes(config: Record<string, unknown>): string[] {
  const found = new Set<string>();
  const walk = (v: unknown, depth: number): void => {
    if (depth > 6 || v == null) return;
    if (typeof v === "string") {
      const t = v.trim();
      if (t.startsWith("[") || t.startsWith("{")) {
        try { walk(JSON.parse(t), depth + 1); } catch { /* plain text, not a JSON cell */ }
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v.slice(0, 300)) walk(x, depth + 1);
      return;
    }
    if (typeof v === "object") {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (k === "linkType" && typeof x === "string") found.add(x);
        else walk(x, depth + 1);
      }
    }
  };
  walk(config, 0);
  return [...found].sort();
}

/**
 * 把 `canvasConfig.background` 压成外部 AI 一眼能看懂的紧凑摘要。
 * 背景是「参考站有、我们反推没解析出来」的那一类细节之一（用户点名过的），
 * 必须进自检出口，让 Agent 看清每个视图到底是纯色 / 渐变 / 图片 / 视频背景。
 * 缺失或字段非法都如实落 null，不编造。
 */
function summarizeCanvasConfig(cc: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!cc) return null;
  const bg = (cc.background ?? null) as Record<string, unknown> | null;
  if (!bg) {
    return { backgroundType: null, backgroundColor: null, backgroundImage: null, backgroundGradient: null, fitMode: typeof cc.fitMode === "string" ? cc.fitMode : null };
  }
  const type = typeof bg.type === "string" ? bg.type : null;
  const color = typeof bg.color === "string" ? bg.color : null;
  const imageUrl = typeof bg.imageUrl === "string" ? bg.imageUrl : null;
  const grad = (bg.gradient ?? null) as Record<string, unknown> | null;
  const gradient = type === "gradient" && grad
    ? {
        direction: typeof grad.direction === "string" ? grad.direction : null,
        colors: Array.isArray(grad.colors) ? grad.colors : null,
      }
    : null;
  return {
    backgroundType: type,
    backgroundColor: color,
    backgroundImage: imageUrl || null,
    backgroundGradient: gradient,
    fitMode: typeof cc.fitMode === "string" ? cc.fitMode : null,
  };
}

/** 单条链接实例（裸结构，buildLinkSummary 再归一分类） */
interface RawLink {
  label: string | null;
  linkType: string | null;
  href: string | null;
  newTab: boolean | null;
  target: string | null;
}

/**
 * 从一个组件 config 里提取所有「真实跳转目标」。
 *
 * 口径对齐三真源（menuItems.ts / linkButton / tree 节点）：凡是**带 linkType 字段的对象**
 * 就是一条链接（menuItems 数组项、树节点 data 项都长这样）；link-button 没用 linkType，
 * 走顶层 `link`（`linkTarget` 表新窗口）。JSON 字符串单元格（menuItems 存的是 JSON 串）
 * 先 parse 再下钻 —— 与 collectLinkTypes 同款 JSON 感知。
 *
 * 返回的是「事实枚举」，不替 AI 判断好坏；broken / 分类交给 buildLinkSummary。
 */
function collectComponentLinks(config: Record<string, unknown>): RawLink[] {
  const out: RawLink[] = [];
  const walk = (v: unknown, depth: number): void => {
    if (depth > 8 || v == null) return;
    if (typeof v === "string") {
      const t = v.trim();
      if (t.startsWith("[") || t.startsWith("{")) {
        try { walk(JSON.parse(t), depth + 1); } catch { /* 纯文本，非 JSON 单元格 */ }
      }
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v.slice(0, 500)) walk(x, depth + 1);
      return;
    }
    if (typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof o.linkType === "string") {
        out.push({
          label: typeof o.label === "string" ? o.label : null,
          linkType: o.linkType,
          href: typeof o.href === "string" ? o.href : null,
          newTab: o.newTab === true ? true : o.newTab === false ? false : null,
          target: typeof o.target === "string" ? o.target : null,
        });
      }
      for (const [k, x] of Object.entries(o)) {
        // menuItems / 树节点 的嵌套 children 也下钻（否则父级链接收了、子级丢）
        if (k === "children") { for (const c of Array.isArray(x) ? x : []) walk(c, depth + 1); }
        else walk(x, depth + 1);
      }
    }
  };
  walk(config, 0);

  // link-button 风格：顶层 `link` 自由文本（无 linkType 字段，发布端直接渲染 `<a href>`）。
  // 注意：不得把裸路径（如 /about）冒领成 `page` —— 那是 menuItems/树节点「用视图 id 指代站内页」的
  // 契约；link-button 的 link 是任意 href，只有 # 锚点与 http(s) 外链能确定归类，其余标 `raw`
  // （诚实标记，避免误报「page 指向不存在的视图 id」）。
  if (typeof config.link === "string" && config.link.trim()) {
    const href = config.link.trim();
    const target = typeof config.linkTarget === "string" ? config.linkTarget : null;
    const inferred = href.startsWith("#")
      ? "anchor"
      : /^https?:\/\//i.test(href)
        ? "url"
        : "raw";
    out.push({
      label: null,
      linkType: inferred,
      href,
      newTab: target === "_blank" ? true : target === "_self" ? false : null,
      target,
    });
  }
  return out;
}

/**
 * 全站跳转总览：把每个视图里每个链接型组件的真实目标一次性枚举给外部 AI，
 * 并直接标出「page 链接指向不存在的视图 id」这种导航断裂（用户点名过的
 * 「跳转联动没做出来」就是这一类）。让外部 Agent 完全接管跳转修复。
 */
function buildLinkSummary(views: OpsInspectionView[]): Record<string, unknown> {
  const knownViewIds = new Set(views.map((v) => v.id));
  const byType: Record<string, number> = {};
  const entries: Array<Record<string, unknown>> = [];
  const unresolvedInternal: string[] = [];
  const suspicious: string[] = [];

  for (const v of views) {
    for (const c of v.components) {
      for (const l of collectComponentLinks(c.config ?? {})) {
        const lt = l.linkType ?? "unknown";
        byType[lt] = (byType[lt] ?? 0) + 1;
        let broken = false;
        if (lt === "page" && l.href) {
          if (!knownViewIds.has(l.href)) {
            broken = true;
            unresolvedInternal.push(`${v.name}/${c.name}(${c.type}): page→${l.href}`);
          }
        } else if (lt === "url" && l.href && isLoopbackUrl(l.href)) {
          // 反推采集会把参考站的资源投影成 loopback（127.0.0.1/localhost）绝对地址，
          // 服务一停即 404。外部 Agent 光看 url 类型发现不了这是死链，这里显式标出。
          broken = true;
          suspicious.push(`${v.name}/${c.name}(${c.type}): url→${l.href}（loopback 死链，服务停止后即 404）`);
        }
        entries.push({
          viewId: v.id,
          viewName: v.name,
          componentId: c.id,
          componentType: c.type,
          componentName: c.name,
          label: l.label,
          linkType: lt,
          target: l.href,
          newTab: l.newTab,
          broken,
        });
      }
    }
  }

  return {
    totalLinks: entries.length,
    byType,
    entries,
    unresolvedInternal,
    suspicious,
    note: "entries 枚举全站每个链接型组件实例的真实跳转目标；broken=true 表示该链接不可用（page 指向不存在的视图，或 url 为 loopback 死链）；suspicious 列出 loopback 死链，外部 AI 据此完全接管跳转。",
  };
}

/** 是否 loopback / 本机地址（反推采集投影用的 127.0.0.1 / localhost / 0.0.0.0） */
function isLoopbackUrl(href: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:|\/|$)/i.test(href.trim());
}

/**
 * 从组件注册表定义里探测「声明式跳转」能力。
 *
 * **薄包装**：真正的裁决在 `editor/data/navigationContract.ts`，与静态契约
 * `apiSpec.serializeComponent.navigation` 共用同一份，杜绝两端漂移。
 * 保留本函数名是为了不动 `component_schema` / `component_catalog` 两个调用点。
 *
 * 2026-11-14 黑盒复检：旧实现只扫 configSchema 顶层，把两个卡组的
 * `items[].link/linkType` 与导航栏 `menuItems[].href/linkType` 全标成
 * clickable:false —— 编辑器/codegen 明明支持，外部 Agent 却筛不到它们。
 */
function declarativeNavigationOf(def: { configSchema?: NavSchemaField[] }): NavigationFacet {
  return navigationOf(def);
}

const INTROSPECT_SECTIONS = ["components", "fields", "events", "links", "coverage", "parity"] as const;

function asObject(args: unknown): Record<string, unknown> {
  return args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
}

/**
 * canvasops 内部的「写侧默认断点」覆写。
 *
 * 历史：`editorBreakpoint` 只从 `ctx.sceneMeta().activeBreakpoint` 读 store 状态，
 * 但 store 的 setActiveBreakpoint 会做三件事 —— 改画布宽度 + 强制拉回超出基线的组件
 * x 坐标（写基线，不是 overrides）+ 自适应高度。对外部 Agent 来说，直接暴露这个
 * 函数太危险了（切 tablet 断点会把 desktop 布局的组件基线拉坏）。
 *
 * 解法：加一个纯 executor 侧的覆写层 —— breakpoint_switch 只改这个变量，不动 store，
 * 画布基线完全不变。所有几何写入（component_update / component_align /
 * component_style_set）在 "未显式传 breakpoint" 时，优先用这个覆写值，再 fallback
 * 到 store 的 activeBreakpoint。
 *
 * 重置：scene_open 时自动 reset 为 null（回到跟随 store 的默认行为）。
 */
let _writeSideBreakpointOverride: BreakpointId | null = null;

export function getWriteSideBreakpoint(): BreakpointId | null {
  return _writeSideBreakpointOverride;
}

export function setWriteSideBreakpoint(bp: BreakpointId | null): void {
  _writeSideBreakpointOverride = bp;
}

export function resetWriteSideBreakpoint(): void {
  _writeSideBreakpointOverride = null;
}

/**
 * 画布操作执行器最终判定：「未显式传 breakpoint 时几何写到哪里」。
 * 顺序：1) executor 覆写（breakpoint_switch 设的值） → 2) store 的 activeBreakpoint → 3) "desktop"。
 */
function editorBreakpoint(ctx: OpsCtx): string {
  if (_writeSideBreakpointOverride) return _writeSideBreakpointOverride;
  const raw = (ctx.sceneMeta() as Record<string, unknown>)?.activeBreakpoint;
  if (typeof raw === "string" && (raw === "desktop" || raw === "tablet" || raw === "mobile")) return raw;
  return "desktop";
}

function str(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  return typeof v === "string" ? v.trim() : "";
}

/**
 * 语义裁决主入口：一个请求 → 一个回包。**同步**函数（store 动作都是同步的），
 * 便于脱离 Tauri 直接单测；host 只负责收事件、调用它、再 invoke 回包。
 */
export function executeCanvasOps(req: CanvasOpsRequest, ctx: OpsCtx): CanvasOpsReply {
  const requestId = req?.requestId;
  const wrap = (r: CanvasOpsReply): CanvasOpsReply => ({ ...r, requestId });

  try {
    if (!CANVAS_OPS_ACTION_LIST.includes(req?.action as CanvasOpsAction)) {
      return wrap(fail("WC_CANVAS_BAD_ACTION", `未知动作 ${String(req?.action)}，词表 = ${CANVAS_OPS_ACTION_LIST.join("/")}`));
    }
    const action = req.action as CanvasOpsAction;
    const args = asObject(req.args);

    // 读侧 overview 允许空场景（AI 需要靠它判断"现在开的是哪个站"），其余写读都要有场景
    if (!ctx.isReady()) {
      return wrap(
        fail(
          "WC_CANVAS_NO_SCENE",
          "编辑器已连接但当前没有载入任何场景 —— 请到「我的网站」打开该站点的编辑器后重试（本工具只作用于编辑器当前打开的场景与活动视图）",
        ),
      );
    }

    switch (action) {
      case "overview": {
        const all = ctx.listComponents();
        const byType = new Map<string, number>();
        for (const c of all) byType.set(c.type, (byType.get(c.type) ?? 0) + 1);
        const counts = [...byType.entries()].sort((a, b) => b[1] - a[1]);
        return wrap({
          ok: true,
          data: {
            scene: ctx.sceneMeta(),
            componentCount: all.length,
            lockedCount: all.filter((c) => c.locked === true).length,
            hiddenCount: all.filter((c) => c.visible === false).length,
            types: counts.map(([type, n]) => ({ type, count: n })),
            // 刀 63：进门即带装配账。为什么值得占用这点上下文 ——
            // "这个站点有多少组件已装配但不可见"是 AI 执行前必须掌握的事实（不可见 = 修改后无反馈），
            // 等装完才发现就是拿整轮往返换一次本可以免费拿到的回读。
            assembly: safeAssemblyDigest(ctx, "overview 读到了场景，但装配摘要没算出来"),
            actions: CANVAS_OPS_ACTION_LIST,
            rules: [
              "写 config 前必须先 component_schema 取键白名单，越界键会被丢弃并记入 droppedKeys",
              "只作用于编辑器当前打开的场景与活动视图；多窗口并用时用 windowLabel 指定目标窗口",
              "写动作一律走 editorStore 既有 action：置脏 → 编辑器自动保存落库，写入即已落库，不应声称『没保存』",
              "可撤销范围 = 组件与画布；主题令牌不在 undo 快照内 → 修改前先 theme_get 留存当前值",
              "每次写都回读真值（canvasConfig/theme/component），以回读结果为准，不以你发出的参数为准",
              "层级可写：layer_add/layer_update/layer_move/layer_remove + component_move_to_layer；删层要 confirm 且不许进 plan_apply",
              "assembly.notRenderedRoots>0 = 存在已装配但画布不可见的组件：按 needsAttention 逐条自行修复（多数可通过一次 component_move_to_layer 批量迁移），修复完成后再向用户汇报",
            ],
          },
        });
      }

      // ───── Architecture Phase 7：整站实时全貌 / 原子清理 ─────
      case "scene_inspect": {
        const { insp, globals, digest } = buildInspection(ctx);
        const signals = viewSignals(insp, ctx.views());
        const meta = ctx.sceneMeta();
        const detail = str(args, "detail") === "ids" ? "ids" : "full";
        const totals: Record<string, number | boolean> = {
          viewCount: signals.length,
          componentCount: signals.reduce((n, v) => n + v.componentCount, 0),
          layerCount: signals.reduce((n, v) => n + (v.layerCount ?? 0), 0),
          eventBindingCount: signals.reduce((n, v) => n + (v.eventBindingCount ?? 0), 0),
        };
        if (insp) {
          totals.lockedComponentCount = insp.views.reduce((n, v) => n + v.components.filter((c) => c.locked === true).length, 0);
          totals.hiddenComponentCount = insp.views.reduce((n, v) => n + v.components.filter((c) => c.visible === false).length, 0);
          totals.dataSourceCount = insp.globals.dataSources.length;
          totals.themeOn = insp.globals.theme !== null;
        }
        const common = {
          source: insp ? "live" : "live-degraded",
          sceneId: (meta as { sceneId?: string }).sceneId ?? null,
          activeViewId: (meta as { activeViewId?: string }).activeViewId ?? null,
          digest,
          totals,
          viewSignals: signals,
          /** 全站跳转总览（用户点名：链接/跳转/视图背景必须完全暴露，让外部 AI 完全接管） */
          linkSummary: insp ? buildLinkSummary(insp.views) : null,
          /** 视图完整性安全阀（只读）：反推指纹与所在视图对账，抓「多页被压扁成一页 / 同组件冒充多页」 */
          viewIntegrity: insp ? auditViewIntegrity(insp.views as never) : null,
          degraded: !insp,
          ...(insp ? {} : {
            howToFix: "当前 host 未提供 inspectViews 适配器（旧版宿主或非真编辑器窗口）。先调 stage_editor 拉起场景编辑器；若仍不可用，用 scene_read {sceneId, detail:'full'} 读持久化全貌，并注意那不是实时内存态。",
          }),
          nextActions: [
            "复刻前先比对参考项目，挑出要保留的视图 id，再调 scene_reset {keepViewIds:[...], confirm:true}；想从零开始就不传 keepViewIds",
            "清理后再次 scene_inspect 比对 digest，确认残留已清且 digest 变了",
            "scene_read {sceneId, detail:'full'} 读持久化真源；preview_open + preview_screenshot 看发布产物像素",
          ],
        };
        if (detail === "ids") return wrap({ ok: true, data: { ...common, detail } });
        return wrap({
          ok: true,
          data: {
            ...common,
            detail: "full",
            views: insp?.views ?? [],
            globals,
            ...(insp ? {} : { viewsSummary: ctx.views(), activeViewComponents: ctx.listComponents() }),
          },
        });
      }

      case "scene_reset": {
        const rawKeep = args.keepViewIds;
        const keepIds = Array.isArray(rawKeep)
          ? rawKeep.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim())
          : [];
        const clearKept = args.clearKeptComponents === true;
        const clearGlobals = args.clearGlobals === true;
        const newViewName = str(args, "newViewName") || "首页";

        const allViews = ctx.views();
        if (allViews.length === 0) {
          return wrap(fail("WC_CANVAS_NO_SCENE", "当前没有任何视图，未做任何清理"));
        }
        const unknown = keepIds.filter((id) => !allViews.some((v) => v.id === id));
        if (unknown.length > 0) {
          return wrap(fail(
            "WC_CANVAS_NOT_FOUND",
            `keepViewIds 含不存在的视图 ${unknown.join(", ")}，未做任何改动；先用 scene_inspect 取真实 id`,
          ));
        }

        const before = inspectionSummary(ctx);
        const digestBefore = buildInspection(ctx).digest;
        const beforeIds = allViews.map((v) => v.id);

        // 不传 keepViewIds = 从零复刻。store 的 removeView 拒删最后一个视图，
        // 所以先建一个空白落点，再把所有旧视图（含原本的最后一页）一起删掉。
        let createdViewId: string | null = null;
        if (keepIds.length === 0) {
          createdViewId = ctx.addView(newViewName);
          if (!createdViewId) {
            return wrap(fail("WC_CANVAS_VIEW_ADD_FAILED", `无法新建空白视图「${newViewName}」，未删除任何东西`));
          }
          keepIds.push(createdViewId);
        }

        const toRemove = beforeIds.filter((id) => !keepIds.includes(id));
        for (const id of toRemove) ctx.removeView(id);

        const skippedLocked: string[] = [];
        let removedFromKept = 0;
        if (clearKept) {
          for (const vid of keepIds) {
            if (!ctx.switchView(vid)) continue;
            for (const c of ctx.listComponents()) {
              if (!ctx.getComponent(c.id)) continue; // 父件级联已带走
              if (c.locked === true) { skippedLocked.push(c.id); continue; }
              ctx.removeComponent(c.id);
              removedFromKept++;
            }
          }
          ctx.switchView(keepIds[0]);
        }

        const cleared: Record<string, unknown> = {};
        if (clearGlobals) {
          ctx.setSceneTheme(null);
          cleared.theme = true;
          let n = 0;
          for (const d of ctx.dataSources()) {
            if (ctx.removeDataSource(String(d.id))) n++;
          }
          cleared.dataSources = n;
        }

        const after = inspectionSummary(ctx);
        const digestAfter = buildInspection(ctx).digest;
        const warnings: OpsWarning[] = [
          {
            code: "history-wiped",
            detail: "新建/删除/切换视图会清空编辑器历史栈，Ctrl+Z 无法回到清理之前；需要恢复请使用 checkpoint_restore（本动作执行前已自动保存快照）。",
          },
          {
            code: "persisted",
            detail: "store 已置脏，编辑器自动保存会把清理结果写回 SQLite 与 {workDir}/.webcraft/scene.json；发布产物要下次 preview_open 才重建。",
          },
        ];
        if (skippedLocked.length > 0) {
          warnings.push({
            code: "locked-skipped",
            detail: `${skippedLocked.length} 个锁定组件被跳过（已由用户锁定，清理不越权）：${skippedLocked.join(", ")}`,
          });
        }

        // 响应式断点覆写层也跟着 reset —— 清完场景还挂着旧断点，
        // 下一次 component_add 会落到错误的断点 overrides 上。
        resetWriteSideBreakpoint();

        return wrap({
          ok: true,
          data: {
            before,
            after,
            digestBefore,
            digestAfter,
            removedViewIds: toRemove,
            removedViewCount: toRemove.length,
            removedComponentCount: Math.max(0, before.componentCount - after.componentCount),
            removedFromKept,
            keptViewIds: keepIds,
            createdViewId,
            skippedLocked,
            cleared,
            warnings,
            howToVerify: "scene_inspect 比对 digest；scene_read {sceneId, detail:'full'} 查持久化真源；preview_open + preview_screenshot 看发布产物是否还有旧视图内容。",
          },
        });
      }

      // ───── Architecture Phase 8：全量自描述 + 两端交互审计 ─────
      case "editor_introspect": {
        const facts = ctx.editorFacts?.();
        if (!facts) {
          return wrap(fail(
            "WC_CANVAS_NO_FACTS",
            "当前 host 未提供 editorFacts 适配器（旧版宿主或非真编辑器窗口）。先调 stage_editor 拉起场景编辑器；静态全量说明书仍可用 contract_sync 刷进工作目录后读 agent-api/component-api.json。",
          ));
        }
        const detail = str(args, "detail") || "overview";
        if (detail !== "overview" && detail !== "full" && !(INTROSPECT_SECTIONS as readonly string[]).includes(detail)) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `detail 只能是 overview/full/${INTROSPECT_SECTIONS.join("/")}，收到 "${detail}"`));
        }
        const configFieldCount = facts.components.reduce(
          (n, c) => n + (Array.isArray(c.configSchema) ? c.configSchema.length : 0), 0,
        );
        const gaps = facts.coverage.filter((f) => f.api.length === 0);
        const counts = {
          components: facts.components.length,
          configFields: configFieldCount,
          fieldTypes: facts.fieldTypes.length,
          builtinActions: facts.actions.length,
          componentActions: COMPONENT_ACTIONS.length,
          apiActions: CANVAS_OPS_ACTION_LIST.length,
          uiFeatures: facts.coverage.length,
          uiGaps: gaps.length,
          publishedInteractionModules: facts.parity.publishedModules.length,
          parityContracts: facts.parity.contracts.length,
        };
        const common = {
          source: "editor registry + apiSpec.serializeComponent (runtime)",
          detail,
          counts,
          sections: [...INTROSPECT_SECTIONS],
          uiGaps: gaps.map((g) => ({ feature: g.feature, note: g.note })),
          sources: facts.sources,
          howToUse: [
            "overview 只给计数与缺口；要某个组件的全量属性定义用 {detail:'components', type:'<type>'}",
            "写 config 前用 component_schema 取键白名单；条件显隐（hidden 是函数，静态契约只给 hasHiddenCondition 标记）必须用 field_state 在当前 config 上求值，否则会写出 ok:true 但预览不变的无效键",
            "parity_audit 对当前场景逐件核对编辑区与预览/发布端的交互（含 draggable）",
            "targetAction 有两类：内置动作（任意目标）+ 组件动作（只对特定组件类型成立）。{detail:'events'} 给全表 + componentActionTargets（当前场景每个实例的参数候选 id），{detail:'full'} 含 componentActions/allActions；逐动作参数定义用 event_actions_doc 查",
            "静态事实不等于运行时验证：最终用 preview_open + preview_screenshot 看真像素",
          ],
        };
        if (detail === "overview") return wrap({ ok: true, data: common });

        const wanted = detail === "full" ? [...INTROSPECT_SECTIONS] : [detail];
        const data: Record<string, unknown> = { ...common };
        for (const section of wanted) {
          switch (section) {
            case "components": {
              const typeFilter = str(args, "type");
              const categoryFilter = str(args, "category");
              let rows = facts.components;
              if (typeFilter) rows = rows.filter((c) => String(c.type) === typeFilter);
              if (categoryFilter) {
                rows = rows.filter((c) => String(c.category) === categoryFilter || String(c.categoryLabel) === categoryFilter);
              }
              const limit = Math.max(1, Math.min(200, Number.isFinite(Number(args.limit)) ? Number(args.limit) : 50));
              const offset = Math.max(0, Number.isFinite(Number(args.offset)) ? Number(args.offset) : 0);
              data.components = {
                total: rows.length, offset, returned: Math.min(limit, Math.max(0, rows.length - offset)),
                items: rows.slice(offset, offset + limit),
              };
              break;
            }
            case "fields": {
              const byKind: Record<string, number> = {};
              for (const c of facts.components) {
                for (const f of (Array.isArray(c.configSchema) ? c.configSchema : []) as Array<Record<string, unknown>>) {
                  const k = String(f.kind ?? f.type ?? "unknown");
                  byKind[k] = (byKind[k] ?? 0) + 1;
                }
              }
              data.fieldTypes = { total: facts.fieldTypes.length, docs: facts.fieldTypes, usageByKind: byKind };
              break;
            }
            // 组件动作与内置动作是 targetAction 的两类取值，一起给全 ——
            // 只回 builtinActions 会让黑盒 Agent 以为「组件自身没有可调用的动作」。
            case "events":
              data.events = facts.events;
              data.builtinActions = facts.actions;
              data.componentActions = COMPONENT_ACTIONS.map((a) => ({
                name: a.name,
                label: a.label,
                componentTypes: a.componentTypes,
                params: (a.paramsSchema ?? []).map((p) => ({ key: p.key, required: p.required === true, source: p.source ?? null })),
              }));
              data.allActions = getAllActions().map((a) => a.name);
              // 层 3 V2：词表说「要 modalId」，这里直接说「当前场景有哪几个 modalId」。
              data.componentActionTargets = componentActionTargetsOf(ctx);
              break;
            case "links":
              data.links = {
                ...facts.links,
                // Tier A（2026-11-14）：显式告诉外部 Agent「如何设置」跳转，
                // 把读侧（linkSummary 枚举真实目标）与写侧（设 link 字段）接起来。
                setHint:
                  "要让某组件点击跳转，优先用 component_schema 返回的 navigation.declarative.keys（如 link / linkType / linkTarget）经 component_update / component_config_set 直接设值；纯跳转不必绑 onClick→navigate 事件（会触发 link 与事件双导航去重）。linkType=page 填视图 id（如 view_home）、=url 填完整外链、=anchor 填元素 id；新窗口打开 url 时把 linkTarget 设 _blank。",
                instances: "实际跳转实例（每个菜单项 / 树节点 / 链接按钮的真实目标、是否断裂）见 scene_inspect.linkSummary —— 那是实时全站枚举，本处只给链接词汇与解析口径",
              };
              break;
            case "coverage": data.uiCoverage = facts.coverage; break;
            case "parity": data.parity = facts.parity; break;
          }
        }
        return wrap({ ok: true, data });
      }

      case "parity_audit": {
        const facts = ctx.editorFacts?.();
        if (!facts) {
          return wrap(fail("WC_CANVAS_NO_FACTS", "当前 host 未提供 editorFacts 适配器；先调 stage_editor 拉起场景编辑器"));
        }
        const insp = ctx.inspectViews?.();
        const viewFilter = str(args, "viewId");
        let views = insp?.views ?? [];
        if (viewFilter) views = views.filter((v) => v.id === viewFilter);
        if (viewFilter && views.length === 0) {
          return wrap(fail("WC_CANVAS_NOT_FOUND", `视图 ${viewFilter} 不存在，未审计`));
        }
        const defs = new Map(facts.components.map((c) => [String(c.type), c]));
        const norm = (s: string) => s.toLowerCase().replace(/[-_]/g, "");
        const moduleNames = facts.parity.publishedModules.map((p) => {
          const base = p.split("/").pop() ?? p;
          return base.replace(/\.ts$/, "");
        });
        const contractsNorm = facts.parity.contracts.map(norm).join(" ");
        // 组件动作也是合法的 targetAction；只用 facts.actions（内置）会让
        // 「绑了 openModal 的合法场景」被误报成 unknownEventActions gap。
        const knownActions = new Set([
          ...facts.actions.map((a) => String(a.name)),
          ...COMPONENT_ACTIONS.map((a) => a.name),
        ]);

        const rows: Array<Record<string, unknown>> = [];
        const viewOut: Array<Record<string, unknown>> = [];
        // Tier C（2026-11-14）：双导航冲突清单 —— 声明式 link 与 onClick→navigate 类事件
        // 并存的组件。codegen 已按「link 唯一真源」去重事件侧 navigate，这里如实标出，
        // 让外部 Agent 可主动清理事件侧冗余绑定。
        const dualNavRows: Array<Record<string, unknown>> = [];
        for (const v of views) {
          const bindings = v.eventBindings ?? [];
          const unknownEventActions = bindings
            .map((b) => String(b.targetAction ?? ""))
            .filter((a) => a && a !== "undefined" && !knownActions.has(a));
          const compRows: Array<Record<string, unknown>> = [];
          for (const c of v.components) {
            const def = defs.get(c.type) ?? {};
            const caps = (def.capabilities ?? {}) as Record<string, unknown>;
            const requiresInteraction = def.requiresInteraction === true;
            const draggable = caps.draggable === true;
            const defEvents = Array.isArray(def.events) ? def.events.length : 0;
            const defActions = Array.isArray(def.actions) ? def.actions.length : 0;
            const linkTypes = collectLinkTypes(c.config ?? {});
            // A published-end module or a parity contract must name this type.
            const tn = norm(c.type);
            const matchedModule = moduleNames.find((m) => {
              const mn = norm(m);
              return tn.length >= 4 && mn.length >= 4 && (mn === tn || tn.includes(mn) || mn.includes(tn));
            }) ?? null;
            const matchedContract = tn.length >= 4 && contractsNorm.includes(tn) ? c.type : null;
            // `draggable` 在此是**设计期画布拖拽排版**能力（编辑器内任意组件都能拖到画布上重新定位），
            // 不是发布端运行时交互，绝不可据它要求一个发布端交互模块——否则 169 个组件会因全 true 被误报成 gap。
            // 真正的发布端交互要求只来自：requiresInteraction、事件、动作、链接、事件绑定。
            const needsInteraction = requiresInteraction || defEvents > 0 || defActions > 0 || linkTypes.length > 0 || (c.bindings?.length ?? 0) > 0;
            const verdict = !needsInteraction
              ? "no-interaction-required"
              : (matchedModule || matchedContract) ? "covered" : "gap";
            // Tier C：双导航冲突检测。声明式 link（link+linkType 均非空）与 nav 类事件绑定
            // 并存 ⇒ 点击双触发；codegen 侧 link 优先去重事件侧，这里标出受影响组件。
            const navCfg = (c.config ?? {}) as Record<string, unknown>;
            const hasDeclarativeNav =
              typeof navCfg.link === "string" && navCfg.link.trim() !== "" &&
              typeof navCfg.linkType === "string" && navCfg.linkType.trim() !== "";
            const navBindingCount = [
              ...(c.bindings ?? []),
              ...bindings.filter((b) => b.sourceComponentId === c.id),
            ].filter((b) => ["navigate", "switchView", "navigateToScene"].includes(String(b.targetAction ?? ""))).length;
            const dualNavigation = hasDeclarativeNav && navBindingCount > 0;
            const row = {
              id: c.id, type: c.type, name: c.name,
              requiresInteraction, draggable,
              editorEvents: defEvents, editorActions: defActions,
              linkTypes, bindings: (c.bindings ?? []).length,
              navBindingCount, dualNavigation,
              publishedModule: matchedModule, parityContract: matchedContract,
              verdict,
            };
            compRows.push(row);
            rows.push({ ...row, viewId: v.id, viewName: v.name });
            if (dualNavigation) dualNavRows.push({ ...row, viewId: v.id, viewName: v.name });
          }
          viewOut.push({
            id: v.id, name: v.name, componentCount: compRows.length,
            eventBindingCount: bindings.length, unknownEventActions,
            components: compRows,
          });
        }
        const gapRows = rows.filter((r) => r.verdict === "gap");
        const meta = ctx.sceneMeta();
        return wrap({
          ok: true,
          data: {
            source: "editor registry + codegen module scan + parity contracts",
            method: "static-contract",
            sceneId: (meta as { sceneId?: string }).sceneId ?? null,
            activeViewId: (meta as { activeViewId?: string }).activeViewId ?? null,
            live: Boolean(insp),
            totals: {
              viewCount: viewOut.length,
              componentCount: rows.length,
              interactionRequired: rows.filter((r) => r.verdict !== "no-interaction-required").length,
              dragCapable: rows.filter((r) => r.draggable === true).length,
              covered: rows.filter((r) => r.verdict === "covered").length,
              gaps: gapRows.length,
              unverifiedEventActions: viewOut.reduce((n, v) => n + (v.unknownEventActions as string[]).length, 0),
            },
            published: {
              interactionModules: facts.parity.publishedModules.length,
              parityContracts: facts.parity.contracts.length,
              linkDataAttrs: facts.parity.linkDataAttrs,
            },
            views: viewOut,
            gaps: gapRows,
            dualNavigation: {
              total: dualNavRows.length,
              entries: dualNavRows,
              note: "声明式 link 与 onClick→navigate/switchView/navigateToScene 事件并存的组件：发布端 link 优先（<a href>），事件侧 navigate 被 codegen 去重；建议删除事件侧冗余绑定或清空 link 改用事件，二者不可并存。",
            },
            note: "静态事实审计：只读注册表与已存在的 codegen 模块/契约测试清单，不修改任何渲染、codegen 或拖动实现，也不能替代运行时行为验证。注意：组件 capability.draggable=true 表示「编辑器内可拖到画布重新定位」（设计期能力，169 个组件全 true），不属于发布端运行时交互，因此不据它要求发布端模块；发布端交互要求只来自 requiresInteraction / 事件 / 动作 / 链接 / 事件绑定。",
            howToVerify: [
              "preview_open {sceneId} 生成发布产物并打开 preview-* 窗口",
              "preview_screenshot 取真像素，与编辑区画布逐区块比对",
              "拖动类组件（tree-draggable / tree-table 排序等）在预览窗口里实测拖放，两端行为应一致",
              "发现 gap 时先补对应 codegen 模块 + parity 契约测试，再跑本动作复查",
            ],
          },
        });
      }

      case "preview_snapshot": {
        // G2（视觉回读第一段）：结构化快照。返回当前活动视图的组件树 + 几何 + 关键样式，
        // 让反推/搭建 AI 能"看"自己搭出的结构（核对布局/溢出/图裂）。非像素级 ——
        // 像素回读需原生截图插件，列为后续；本动作是只读、无副作用。
        const all = ctx.listComponents();
        const meta = ctx.sceneMeta();
        const visualKeys = /^(text|content|title|label|src|source|href|link|color|background|backgroundColor|image|url|placeholder|alt)$/i;
        const walk = (obj: Record<string, unknown> | undefined, into: Record<string, unknown>) => {
          if (!obj) return;
          for (const [k, v] of Object.entries(obj)) {
            if (visualKeys.test(k) && (typeof v === "string" || typeof v === "number") && v !== "") {
              into[k] = v;
            }
          }
        };
        const nodes = all.map((c) => {
          const visual: Record<string, unknown> = {};
          walk(c.config, visual);
          walk(c.style, visual);
          return {
            id: c.id,
            type: c.type,
            name: c.name,
            visible: c.visible !== false,
            locked: c.locked === true,
            zIndex: c.zIndex ?? 0,
            layerId: c.layerId,
            parentId: c.parentId ?? null,
            transform: {
              x: c.transform.x,
              y: c.transform.y,
              w: c.transform.width,
              h: c.transform.height,
              rotation: c.transform.rotation ?? 0,
            },
            responsiveOverrides: c.responsiveOverrides ? Object.keys(c.responsiveOverrides) : [],
            visual,
          };
        });
        const canvas = (meta.canvas as { width?: number; height?: number } | undefined) ?? {};
        const warnings = nodes
          .filter(
            (n) =>
              n.transform.w <= 0 ||
              n.transform.h <= 0 ||
              (canvas.width != null && n.transform.x + n.transform.w > canvas.width + 1) ||
              (canvas.height != null && n.transform.y + n.transform.h > canvas.height + 1),
          )
          .map((n) => ({ id: n.id, type: n.type, reason: "尺寸非正或超出画布" }));
        return wrap({
          ok: true,
          data: {
            note: "结构化快照（非像素）：组件树 + 几何 + 关键样式，供核对布局/溢出/图裂；像素级回读需原生截图插件（后续）",
            scene: meta,
            componentCount: all.length,
            hiddenCount: all.filter((c) => c.visible === false).length,
            nodes,
            warnings,
            actions: CANVAS_OPS_ACTION_LIST,
          },
        });
      }

      /**
       * Phase 9 · 黑盒字段有效性：`hidden` 是编辑器进程内的 TS 闭包，不能序列化进
       * component-api.json（apiSpec 的 FUNCTION_KEYS 会剥掉它）。这里在运行时求值，
       * 只把「结果」作为数据回给外部 Agent，函数体不对外导出。
       */
      case "field_state": {
        const id = str(args, "id");
        const typeArg = str(args, "type");
        const rawConfig = args.config;
        let type = typeArg ?? "";
        let config: Record<string, unknown> = {};
        if (id) {
          const found = ctx.getComponent(id);
          if (!found) {
            return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里（component_list 可查）`));
          }
          type = found.type;
          config = { ...(found.config ?? {}) };
        }
        if (rawConfig && typeof rawConfig === "object" && !Array.isArray(rawConfig)) {
          // 传入 config = 写前预演：Agent 可以先问「若我把开关打开，哪些键会生效」
          config = { ...(rawConfig as Record<string, unknown>) };
        }
        if (!type) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "field_state 需要 {id} 或 {type}；可选 {config} 覆盖当前值做写前预演"));
        }
        if (!ctx.fieldStateOf) {
          return wrap(fail(
            "WC_CANVAS_NO_FIELD_STATE",
            "当前宿主未提供 fieldStateOf 适配器（非真编辑器窗口）。静态契约的 hasHiddenCondition 只说明「该字段有条件」，不说明「当前是否生效」；先 stage_editor 拉起真实编辑器。",
          ));
        }
        const state = ctx.fieldStateOf(type, config);
        if (!state) return wrap(fail("WC_CANVAS_NO_TYPE", `组件类型 "${type}" 不在注册表里`));
        return wrap({ ok: true, data: state });
      }
      case "component_schema": {
        const type = str(args, "type");
        if (!type) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_schema 需要 {type}"));
        const def = ctx.registryGet(type);
        if (!def) {
          return wrap(fail("WC_CANVAS_NO_TYPE", `组件类型 "${type}" 不在注册表里（用 component_list 看现有类型，或让用户从组件面板拖入以确认名称）`));
        }
        // 全量可写键的显式化（2026-11-17）：fields 只登记 configSchema（按变体/能力裁剪），
        // 而 defaultConfig 是全组件共享的超集模板 —— 数据键走复合编辑器 writes 映射、
        // 惰性键随模板留存。键差若不点名，AI 会把「fields 里没有」误判成「不可写」。
        // 键差键全部在 allowedKeys 白名单内（= defaultConfig ∪ schema ∪ writes ∪ chartMap），可写。
        const declaredKeys = new Set<string>();
        for (const f of def.configSchema ?? []) {
          if (f && typeof f.key === "string") declaredKeys.add(f.key);
          for (const w of f?.writes ?? []) declaredKeys.add(w);
        }
        const defaults = def.defaultConfig ?? {};
        const extraWritableKeys = Object.keys(defaults).filter((k) => !declaredKeys.has(k));
        // 字段摘要（递归展开嵌套 itemFields，2026-11-20 补全）：list-editor 的嵌套行字段
        // 此前对外不可见 —— site-footer 列×行重构后，外部 Agent 拿不到 columns 行级形态
        // （text/icon/link/linkType/…），写值无从下手。registryCatalog「component_schema
        // 递归展开全部嵌套层级」的承诺在此兑现到任意嵌套深度；select 附 value 值域（闭合枚举），
        // 枚举外值会被闸门拒绝，Agent 不必再猜合法取值。
        const fieldSummary = (f: OpsConfigField): Record<string, unknown> => {
          const options = f.type === "select" && Array.isArray(f.options)
            ? (f.options as Array<{ value: unknown }>).map((o) => o.value)
            : undefined;
          return {
            key: f.key,
            label: f.label ?? f.key,
            type: f.type ?? "text",
            ...(options ? { options } : {}),
            ...(Array.isArray(f.itemFields) && f.itemFields.length > 0
              ? { itemFields: f.itemFields.map(fieldSummary) }
              : {}),
            // 复合字段：面板字段名 ≠ config 键 —— 显式点出它真正写哪几个键，
            // 并标明字段名是虚拟的（写它没有任何消费点）。
            ...(Array.isArray(f.writes) && f.writes.length > 0 ? { writes: f.writes } : {}),
            ...(f.virtual ? { virtual: true } : {}),
          };
        };
        return wrap({
          ok: true,
          data: {
            type: def.type,
            name: def.name ?? type,
            allowedKeys: allowedConfigKeys(def),
            navigation: declarativeNavigationOf(def),
            // 黑盒复检（2026-11-16）：此前外部 Agent 看不到 embeddable，也不知道
            // parentId 该配哪个动作 —— 于是把按钮挂到 card 上拿到 ok:true 却在产物里看不到。
            // 静态 component-api.json 的 nesting 与这里共用同一份裁决。
            capabilities: def.capabilities ?? null,
            nesting: nestingOf(def),
            fields: (def.configSchema ?? []).map((f) => fieldSummary(f)),
            // fields 未逐条说明、但同样可写的键（默认值见下方 defaultConfig 同名键）。
            // 写值前先 component_get 一个同类实例照抄形状（宁缺勿假）。
            extraWritableKeys: extraWritableKeys.length > 0
              ? {
                  note: "这些键在 fields 里没有逐条说明（数据键由复合编辑器写回 / 惰性默认键），但同样在 allowedKeys 白名单内、经 component_update/component_config_set 可写；值形状参照 defaultConfig 同名键的样例，不确定时先 component_get 同类实例。",
                  keys: extraWritableKeys,
                  samples: Object.fromEntries(extraWritableKeys.map((k) => [k, defaults[k]])),
                }
              : null,
            defaultConfig: defaults,
          },
        });
      }

      case "component_list": {
        const type = str(args, "type");
        const layerId = str(args, "layerId");
        const viewId = str(args, "viewId");
        const limit = Math.max(1, Math.min(200, Number.isFinite(Number(args.limit)) ? Number(args.limit) : 50));
        const offset = Math.max(0, Number.isFinite(Number(args.offset)) ? Number(args.offset) : 0);
        const detail = args.detail === true || args.detail === "breakpoints";
        const detailBreakpoints = args.detail === "breakpoints";
        // 跨视图读取（盲区消除）：显式 viewId 时先做存在性校验 —— 拼错的 viewId
        // 绝不能静默返回空列表，那会被误读成"这个视图没组件"。
        const viewsMeta = ctx.views() as Array<{ id: string; active?: boolean }>;
        const activeViewId = (ctx.sceneMeta() as { activeViewId?: string }).activeViewId;
        let listedViewId = activeViewId;
        let listedViewActive = true;
        if (viewId) {
          const target = viewsMeta.find((v) => v.id === viewId);
          if (!target) {
            return wrap(fail("WC_CANVAS_NOT_FOUND", `视图 ${viewId} 不存在（view_list 可查全部视图）`));
          }
          listedViewId = viewId;
          listedViewActive = target.active === true;
        }
        let rows = ctx.listComponents(listedViewId);
        if (type) rows = rows.filter((c) => c.type === type);
        if (layerId) rows = rows.filter((c) => c.layerId === layerId);
        const total = rows.length;

        // 响应式断点 context（和 P0 #3 breakpoint_switch 配套）
        const override = getWriteSideBreakpoint();
        const storeBp = (ctx.sceneMeta() as Record<string, unknown>)?.activeBreakpoint as string | undefined;
        const effectiveBp = editorBreakpoint(ctx);
        const effectiveBpIsOverride = effectiveBp === "tablet" || effectiveBp === "mobile";

        const items = rows.slice(offset, offset + limit).map((c) => {
          const base = brief(c, detail);
          if (!detail) return base;

          // 当前断点的 computedTransform（基线 transform + 该断点 overrides 合并后的值）
          const baseTransform = (c.transform ?? {}) as unknown as Record<string, unknown>;
          const bpOverrides = (c.responsiveOverrides?.[effectiveBp as "tablet" | "mobile"]?.transform ?? {}) as Record<string, unknown>;
          const computedTransform = { ...baseTransform, ...bpOverrides };

          const enriched: Record<string, unknown> = {
            ...base,
            breakpointContext: {
              writeSideOverride: override ?? null,
              storeBreakpoint: storeBp ?? null,
              effective: effectiveBp,
              note: override
                ? `由 breakpoint_switch "${override}" 覆写（不碰 store 画布宽度）`
                : `跟随编辑器 store.activeBreakpoint = ${effectiveBp}`,
            },
            computedTransform,
            isResponsiveEdit: effectiveBpIsOverride,
          };

          // "breakpoints" 模式：完整展开多断点 override 摘要
          if (detailBreakpoints) {
            const bpSummary: Record<string, Record<string, unknown>> = {};
            for (const bp of ["tablet", "mobile"] as const) {
              const o = c.responsiveOverrides?.[bp];
              if (!o) continue;
              const t = o.transform ?? {};
              const s = o.style ?? {};
              if (Object.keys(t).length > 0 || Object.keys(s).length > 0) {
                bpSummary[bp] = {
                  transformKeys: Object.keys(t),
                  styleKeys: Object.keys(s),
                };
              }
            }
            enriched.breakpointOverrides = bpSummary;
            if (effectiveBpIsOverride) {
              const merged = { ...baseTransform, ...((c.responsiveOverrides?.[effectiveBp as "tablet" | "mobile"]?.transform ?? {}) as Record<string, unknown>) };
              enriched.computedTransform = merged;
            }
          }
          return enriched;
        });

        return wrap({
          ok: true,
          data: {
            listedViewId: listedViewId ?? null,
            listedViewActive,
            total,
            offset,
            returned: items.length,
            items,
            ...(listedViewActive
              ? {}
              : {
                  crossViewNote: `列出的是视图 ${listedViewId} 的组件 —— **写动作仍落在当前活动视图**（AI 不能跨视图写），改这里之前先 view_switch`,
                }),
            breakpointContext: {
              writeSideOverride: override ?? null,
              storeBreakpoint: storeBp ?? null,
              effective: effectiveBp,
              ...(detail
                ? { note: override
                    ? `当前由 breakpoint_switch "${override}" 覆写。未显式传 breakpoint 参数的几何写入将落到这个断点`
                    : `跟随编辑器 store.activeBreakpoint = ${effectiveBp}` }
                : {}),
            },
            nextActionTip: effectiveBpIsOverride
              ? `当前在 ${effectiveBp} 断点覆写态 —— component_update.transform 会自动写到 responsiveOverrides.${effectiveBp}.transform`
              : "当前在 desktop 基线态 —— 几何写入改基线 transform。切断点用 breakpoint_switch",
          },
        });
      }

      case "component_get": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_get 需要 {id}"));
        const found = ctx.getComponent(id);
        if (!found) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里（AI 不能跨视图操作，请让用户在编辑器切到目标视图）`));
        return wrap({ ok: true, data: brief(found, true) });
      }

      case "layer_tree": {
        const rootLayerId = str(args, "layerId");
        const includeComponents = args.includeComponents !== false;
        const layers = ctx.layers();
        if (rootLayerId && !layers.some((l) => l.id === rootLayerId)) {
          return wrap(fail("WC_CANVAS_NOT_FOUND", `图层 ${rootLayerId} 不在当前活动视图里（layer_tree 不带 layerId 可看全树）`));
        }
        const active = ctx.views().find((v) => v.active);
        return wrap({
          ok: true,
          data: {
            view: active ? { id: active.id, name: active.name } : null,
            ...buildLayerTree(layers, ctx.listComponents(), {
              rootLayerId: rootLayerId || undefined,
              includeComponents,
            }),
            howToUse:
              "tree 里 children 按 order 升序（与图层面板同序）；components.items 按 zIndex 升序、用 parentId 嵌套。" +
              "unassignedComponents.total>0 = 有组件落不进任何层（画布上不可见，装配事故，必须处理）。" +
              "本动作不回 config —— 看内容用 component_get。层级现在是可写的：layer_add / layer_update / layer_move / layer_remove，" +
              "组件跨层迁移用 component_move_to_layer（刀 47D）—— **禁止以删除后重建的方式实现移动**；" +
              "一次迁移多件带 {componentIds:[…], layerId}（刀 62），逐件 from→to 的账目在回包 moved[] 中。",
          },
        });
      }

      case "component_add": {
        const type = str(args, "type");
        if (!type) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_add 需要 {type}"));
        const def = ctx.registryGet(type);
        if (!def) return wrap(fail("WC_CANVAS_NO_TYPE", `组件类型 "${type}" 不在注册表里，未创建任何东西（先 component_schema 核对，或 overview 看 types 清单）`));
        const siteModeBlock = componentSiteModeBlocked(def, typeof ctx.apiConfig === "function" ? (ctx.apiConfig() as Record<string, unknown> | undefined) : undefined);
        if (siteModeBlock) return wrap(fail("WC_SITE_MODE_COMPONENT_BLOCKED", siteModeBlock + "未创建任何东西"));
        const parentId = str(args, "parentId") || null;
        if (parentId && !ctx.getComponent(parentId)) {
          return wrap(fail("WC_CANVAS_NOT_FOUND", `父组件 ${parentId} 不存在，未创建任何东西`));
        }
        const tGate = gateTransform(args.transform);
        const position = typeof tGate.accepted.x === "number" && typeof tGate.accepted.y === "number"
          ? { x: tGate.accepted.x, y: tGate.accepted.y }
          : undefined;

        const layerId = str(args, "layerId") || undefined;
        if (layerId && !ctx.layers().some((l) => l.id === layerId)) {
          return wrap(fail("WC_CANVAS_NOT_FOUND", `图层 ${layerId} 不存在，未创建任何东西（先 layer_tree 查看现有图层 id —— 错误的 layerId 会被 store 静默改派到默认层，组件将落到错误位置）`));
        }
        const created = ctx.addComponent(type, { position, parentId, layerId });
        if (!created) return wrap(fail("WC_CANVAS_ADD_FAILED", `未创建 ${type}（图层不可用或注册表缺 defaultSize）—— 未做任何改动`));

        const cGate = gateConfig(args.config, def);
        const warnings: OpsWarning[] = [...cGate.warnings];
        // 诚实性：parentId 写得进去 ≠ 子件看得见。非容器类型的发布端 codegen 不读
        // childrenByParent，ok:true 会变成「编辑区有、产物没有」的假联动 —— 2026-11-16
        // 黑盒实测在 card 上撞到，card 已修成容器；其它非容器类型必须显式告知。
        if (parentId) {
          const parent = ctx.getComponent(parentId);
          if (parent && !nestingOf(ctx.registryGet(parent.type)).canNestChildren) {
            warnings.push({
              code: "parent-not-container",
              detail: `父组件 ${parentId}（${parent.type}）的发布端不渲染子件：该子件只在编辑区叠加，预览/发布产物里不会出现。请改用 embeddable=true 的容器（component_catalog 的 nestable / component_schema 的 nesting.canNestChildren 可筛）。`,
            });
          }
        }
        if (Object.keys(cGate.accepted).length > 0) ctx.mergeConfig(created.id, cGate.accepted);
        const patch: Partial<Record<TransformKey, number>> = { ...tGate.accepted };
        delete patch.x;
        delete patch.y; // 位置已在 add 时给定，避免二次写触发两次去抖入栈
        if (Object.keys(patch).length > 0) ctx.mergeTransform(created.id, patch);
        const droppedKeys = [...cGate.droppedKeys, ...tGate.droppedKeys];

        // name：空白名**不静默忽略** —— 传了 name 却没改成，AI 会以为改名成功了。
        // （str() 会 trim，所以这里必须直接看原始 args.name 才能分辨"没传"与"传了空白"）
        if (typeof args.name === "string") {
          const trimmed = (args.name as string).trim();
          if (trimmed) ctx.updateComponent(created.id, { name: trimmed });
          else droppedKeys.push({ key: "name", reason: "name 是纯空白（trim 后为空）—— 组件名不能是空白，本次未命名" });
        }

        if (droppedKeys.length > 0) {
          warnings.push({ code: "partial-apply", detail: `组件已创建，但 ${droppedKeys.length} 个键未生效（见 droppedKeys）` });
        }
        const after = ctx.getComponent(created.id) ?? created;
        return wrap({
          ok: true,
          data: {
            writtenViewId: activeViewIdOf(ctx),
            component: brief(after, true),
            droppedKeys,
            ...(cGate.unvalidatedKeys.length > 0 ? { unvalidatedKeys: cGate.unvalidatedKeys } : {}),
            warnings,
          },
        });
      }

      case "component_update": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_update 需要 {id}"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何改动`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));
        const def = ctx.registryGet(target.type);
        const cGate = gateConfig(args.config, def);
        const tGate = gateTransform(args.transform);
        const warnings: OpsWarning[] = [...cGate.warnings];

        // breakpoint：本次几何写入的**基准断点**（P2-9）。省略 = 跟随编辑器当前活动断点。
        // 没有它，外部 Agent 在用户停在 tablet 断点时**改不动桌面基线**（写入会落到断点覆盖上）。
        const bpArg = str(args, "breakpoint");
        if (bpArg && bpArg !== "desktop" && bpArg !== "tablet" && bpArg !== "mobile") {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `breakpoint="${bpArg}" 不在词表：desktop|tablet|mobile（未做任何改动）`));
        }
        // breakpoint 与 responsiveOverrides 是两套断点写法，并列会歧义（同一件的两个断点谁说了算？）
        // ⇒ 记名拒绝，让调用方选一个。
        if (bpArg && args.responsiveOverrides !== undefined) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "breakpoint 与 responsiveOverrides 不能同时给（两套断点写法并列会歧义）—— 选一个：整体切基准用 breakpoint，逐断点逐键用 responsiveOverrides（未做任何改动）"));
        }

        if (Object.keys(cGate.accepted).length > 0) ctx.mergeConfig(id, cGate.accepted);
        if (Object.keys(tGate.accepted).length > 0) {
          // 空串必须归一成 undefined —— `??` 不拦空串，漏了这一步会把"没传 breakpoint"
          // 当成"显式传了空基准"，几何就会落进一个不存在的断点覆盖里。
          const bpTarget = (bpArg || undefined) as "desktop" | "tablet" | "mobile" | undefined;
          ctx.mergeTransform(id, tGate.accepted, bpTarget);
        }

        // 诚实性：scale 在**发布产物**里生效（codegen/layout.ts → transform: scale），
        // 但编辑器画布按 x/y/width/height/rotation 摆放、不预览 scale（命中区同理）。
        // 这件事必须写进回包 —— 否则 AI 因画布无变化会误判写入未成功，产生无效重试。
        if (tGate.accepted.scale) {
          warnings.push({
            code: "scale-not-previewed",
            detail:
              "scale 已写入，发布产物会按 transform: scale(x, y) 生效；但**编辑器画布不预览 scale**（画布按 x/y/width/height/rotation 摆放，命中区也按未缩放几何算）—— 画布上看不出缩放是正常的，以发布产物为准。",
          });
        }

        // 诚实性：写到了哪个基准要说清 —— 外部 Agent 看不见编辑器当前断点，
        // 不知道自己的几何落在基线还是断点覆盖上，就会对着"没变"的画布反复重试。
        const editorBp = editorBreakpoint(ctx);
        if (bpArg && bpArg !== (editorBp ?? "desktop")) {
          warnings.push({
            code: "breakpoint-basis",
            detail: `本次几何写入落在 **${bpArg}** 基准（编辑器当前断点是 ${editorBp ?? "desktop"}）—— 这只是决定这一次写到哪里，并没有切换编辑器的断点`,
          });
        }

        // P0-3：显式断点 transform 覆盖（不必先切编辑器断点；desktop 几何仍走上面的 args.transform）
        const rGate = gateResponsiveTransformOverrides(args.responsiveOverrides);
        for (const [bp, ov] of Object.entries(rGate.accepted)) {
          if (Object.keys(ov.transform).length > 0) {
            ctx.patchComponentTransformOverride(id, bp as "tablet" | "mobile", ov.transform);
          }
        }

        // parentId：改父子关系不是"改一个字段"（子件坐标是相对父容器的，改父会连带改坐标系），
        // 注册表里也**没有**改父的动作（只有 component_move_to_layer 挪层、layer_move 挪层）。
        // 显式记名拒绝 —— 静默忽略会让 AI 以为父子关系已经改了。
        const structuralDrops: Array<{ key: string; reason: string }> = [];

        const patch: Partial<OpsComponent> = {};
        // name：空白名**不静默忽略** —— 传了 name 却没改成，AI 会以为改名成功了。
        if (typeof args.name === "string") {
          const trimmed = (args.name as string).trim();
          if (trimmed) patch.name = trimmed;
          else structuralDrops.push({ key: "name", reason: "name 是纯空白（trim 后为空）—— 组件名不能是空白，本次未改名" });
        }
        if (typeof args.visible === "boolean") patch.visible = args.visible;
        if (typeof args.locked === "boolean") patch.locked = args.locked;
        if (typeof args.zIndex === "number" && Number.isFinite(args.zIndex)) patch.zIndex = Math.round(args.zIndex);
        if (Object.keys(patch).length > 0) ctx.updateComponent(id, patch);

        if (args.parentId !== undefined) {
          structuralDrops.push({
            key: "parentId",
            reason: "component_update 不受理 parentId（改父子关系会连带改子件坐标系，不是单字段改动）—— 改父请用 component_reparent {id, parentId}（自动坐标换算 + children 双向维护 + 环检测）；挪层用 component_move_to_layer。父组件必须是 nestable=true 的容器（component_schema 的 nesting / component_catalog 的 nestable 可筛），否则子件不会进发布产物",
          });
        }

        const droppedKeys = [...cGate.droppedKeys, ...tGate.droppedKeys, ...rGate.droppedKeys, ...structuralDrops];
        if (droppedKeys.length > 0) {
          warnings.push({ code: "partial-apply", detail: `${droppedKeys.length} 个键未生效（见 droppedKeys），其余改动已生效` });
        }
        const after = ctx.getComponent(id) ?? target;
        return wrap({
          ok: true,
          data: {
            writtenViewId: activeViewIdOf(ctx),
            component: brief(after, true),
            droppedKeys,
            ...(cGate.unvalidatedKeys.length > 0 ? { unvalidatedKeys: cGate.unvalidatedKeys } : {}),
            warnings,
          },
        });
      }

      /* ── 组件重挂父级（reparent）：改父 + 坐标换算 + children 双向维护 ───────────── */
      case "component_reparent": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_reparent 需要 {id, parentId}（parentId=null 或 \"\" = 移回画布根级）"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何改动`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));

        // parentId 必须显式给：省略 = 歧义（"没传"与"想移回根"分不清，诚实拒绝不猜）
        if (args.parentId === undefined) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_reparent 需要 {id, parentId}；parentId 给 null / 空串 = 移回画布根级，给容器组件 id = 挂进去。省略 parentId 是歧义调用，未做任何改动"));
        }
        const parentIdRaw = args.parentId;
        const parentId = typeof parentIdRaw === "string" && parentIdRaw.trim() !== "" ? parentIdRaw.trim() : null;
        const oldParentId = target.parentId ?? null;
        if (parentId === oldParentId) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `组件 ${id} 已经在 ${parentId ?? "画布根级"} 下（parentId 未变），未做任何改动`));
        }

        let parent: OpsComponent | null = null;
        if (parentId) {
          parent = ctx.getComponent(parentId) ?? null;
          if (!parent) {
            return wrap(fail("WC_CANVAS_NOT_FOUND", `父组件 ${parentId} 不存在（同视图），未做任何改动 —— 先 layer_tree {includeComponents:true} 或 component_get 核对 id`));
          }
          // 环检测：沿新父的 parentId 链向上走，撞到 id ⇒ 新父是自己的子孙，挂上去成环。
          let walker: OpsComponent | null = parent ?? null;
          const chain: string[] = [];
          while (walker) {
            if (walker.id === id) {
              return wrap(fail("WC_CANVAS_BAD_ARGS", `环拒绝：新父 ${parentId} 是组件 ${id} 自己的子孙（${[...chain, parentId].join(" → ")}），挂上去会成环 —— 未做任何改动`));
            }
            chain.push(walker.id);
            walker = walker.parentId ? (ctx.getComponent(walker.parentId) ?? null) : null;
          }
          const parentLock = lockedBlockReason(ctx, parent);
          if (parentLock) return wrap(fail("WC_CANVAS_LOCKED", parentLock));
        }

        // 坐标换算（保持视觉位置不变）：编辑区/发布端子件 transform 都是**相对父组件盒**，
        // 绝对位置 = 自身 + 旧祖先链原点累加；新 x/y = 绝对 - 新父链累加。
        // 只换算桌面基线（与编辑区渲染、发布端 codegen 同尺）；断点覆盖不自动换算（回警告）。
        const chainOrigin = (startId: string | null): { x: number; y: number } => {
          let ox = 0;
          let oy = 0;
          let w = startId ? ctx.getComponent(startId) : null;
          while (w) {
            ox += w.transform?.x ?? 0;
            oy += w.transform?.y ?? 0;
            w = w.parentId ? ctx.getComponent(w.parentId) : null;
          }
          return { x: ox, y: oy };
        };
        const oldOrigin = chainOrigin(oldParentId);
        const newOrigin = parentId ? chainOrigin(parentId) : { x: 0, y: 0 };
        const absX = (target.transform?.x ?? 0) + oldOrigin.x;
        const absY = (target.transform?.y ?? 0) + oldOrigin.y;
        const newX = absX - newOrigin.x;
        const newY = absY - newOrigin.y;

        // 双向 children 登记（与 parentId 双向并集口径一致，见本文件 childrenByParent 裁决）：
        // 旧父 children[] 移除 id，新父 children[] 追加 id —— 只改 parentId 会留幽灵边。
        // （登记维护随主体一起走 reparentComponent 原子写，一次调用 = 一格撤销账。）

        // 主写：parentId + layerId 继承新父所在层（防父子跨层断链孤儿）+ 基线 x/y 换算。
        // 子孙件（若挂走的是容器）坐标系相对本件、跟随父移动，视觉不变，无需换算。
        if (typeof ctx.reparentComponent !== "function") {
          return wrap(fail("WC_CANVAS_NO_REPARENT", "当前宿主未提供 reparentComponent 适配（旧版宿主/测试 fake ctx）—— 未做任何改动"));
        }
        const wrote = ctx.reparentComponent({
          id,
          parentId,
          ...(parent ? { layerId: parent.layerId } : { layerId: null }),
          x: newX,
          y: newY,
        });
        if (wrote === false) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 在写入前消失（并发改动），未做任何改动`));

        const warnings: OpsWarning[] = [];
        if (parent && !nestingOf(ctx.registryGet(parent.type)).canNestChildren) {
          warnings.push({
            code: "parent-not-container",
            detail: `新父 ${parentId}（${parent.type}）非容器（nestable=false）：子件只在编辑区叠加，预览/发布产物不渲染。请改用 embeddable=true 的容器（component_catalog 的 nestable / component_schema 的 nesting.canNestChildren 可筛）。`,
          });
        }
        if (target.responsiveOverrides && Object.keys(target.responsiveOverrides).length > 0) {
          warnings.push({
            code: "bp-overrides-not-rebased",
            detail: "该组件带 tablet/mobile 断点覆盖（覆盖里的 transform 是按旧父坐标写的），本次只换算了桌面基线 —— 请重调各断点覆盖，否则断点下位置可能跳。",
          });
        }
        const after = ctx.getComponent(id) ?? target;
        return wrap({
          ok: true,
          data: {
            component: brief(after, true),
            from: oldParentId,
            to: parentId,
            rebased: { x: newX, y: newY },
            warnings,
          },
        });
      }

      /* ── 层 2：结构化写入（整键 patch + 删键 / 字段内路径写入） ───────────── */
      case "component_config_set": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_config_set 需要 {id}"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何改动`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));

        const patch = args.patch;
        if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_config_set 需要 {patch:{键:值}}（值为 null 表示删键）"));
        }
        const entries = Object.entries(patch as Record<string, unknown>);
        if (entries.length === 0) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_config_set 的 patch 是空的（至少要给一个键）"));
        }

        const def = ctx.registryGet(target.type);
        const allowed = new Set(allowedConfigKeys(def));
        const schemaUnknown = allowed.size === 0;

        // 值 null = **删键**（config 侧此前没有删除语义，只能整包重写）
        const setEntries: Record<string, unknown> = {};
        const removeKeys: string[] = [];
        const droppedKeys: Array<{ key: string; reason: string }> = [];
        for (const [k, v] of entries) {
          if (v === null) {
            if (!schemaUnknown && !allowed.has(k)) {
              droppedKeys.push({ key: k, reason: "key-not-in-schema（不在该组件的可写键表里，不予删除）" });
              continue;
            }
            removeKeys.push(k);
            continue;
          }
          setEntries[k] = v;
        }

        const cGate = gateConfig(setEntries, def);
        const warnings: OpsWarning[] = [...cGate.warnings];
        const allDropped = [...droppedKeys, ...cGate.droppedKeys];
        if (allDropped.length > 0) {
          warnings.push({ code: "partial-apply", detail: `${allDropped.length} 个键未生效（见 droppedKeys），其余改动已生效` });
        }

        // 站点性质闸门（组件旁路）：直接给组件写 dataMode:"api" 与创建 api 数据源性质相同 ——
        // 显式 static 站点上发布端 isStaticBlocked 会拦掉它的全部请求。按"合并后终态"判。
        {
          const merged: Record<string, unknown> = { ...(target.config ?? {}), ...cGate.accepted };
          for (const k of removeKeys) delete merged[k];
          const staticBlocked = dsStaticBlocked(ctx, merged);
          if (staticBlocked) return wrap(fail("WC_CANVAS_BAD_ARGS", `${staticBlocked}（本次改动未生效）`));
        }

        // 写前快照：ctx.getComponent 返回的 config 是**活对象**（真宿主 toOps 直接透传
        // c.config），写完再读它就看不到「写之前有没有这个键」了 —— 记账必须用快照。
        const beforeConfig: Record<string, unknown> = { ...(target.config ?? {}) };

        // 删的键如果本来就不在 config 里 → 无副作用，如实点名（不是错误）
        const notPresent = removeKeys.filter((k) => !(k in beforeConfig));

        if (Object.keys(cGate.accepted).length > 0 || removeKeys.length > 0) {
          ctx.patchConfig(id, { set: cGate.accepted, remove: removeKeys });
        }

        const after = ctx.getComponent(id) ?? target;
        return wrap({
          ok: true,
          data: {
            component: brief(after, true),
            written: Object.keys(cGate.accepted),
            removed: removeKeys.filter((k) => k in beforeConfig),
            ...(notPresent.length > 0 ? { removedAbsent: notPresent } : {}),
            droppedKeys: allDropped,
            ...(cGate.unvalidatedKeys.length > 0 ? { unvalidatedKeys: cGate.unvalidatedKeys } : {}),
            warnings,
          },
        });
      }

      case "component_field_set": {
        const id = str(args, "id");
        const fieldKey = str(args, "field");
        const pathRaw = str(args, "path");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_field_set 需要 {id}"));
        if (!fieldKey) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_field_set 需要 {field}（面板字段名）"));
        if (!pathRaw) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_field_set 需要 {path}（字段内路径，如 0.href）"));
        if (args.value === undefined || args.value === null) {
          // null 同样拒绝：setAtPath 对 null 无类型检查，放行会把 href:null 之类的脏值
          // 静默写进结构化字段（2026-11-19 审计 P1-C）。清空整键走 component_config_set。
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_field_set 需要 {value}（非 null 的值；清空整键用 component_config_set 把键写 null，未做任何改动）"));
        }

        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何改动`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));

        const def = ctx.registryGet(target.type);
        const field = (def?.configSchema ?? []).find((f) => f.key === fieldKey);
        if (!field) {
          return wrap(
            fail(
              "WC_CANVAS_BAD_ARGS",
              `组件类型「${target.type}」没有名为「${fieldKey}」的面板字段（先用 component_schema 看字段清单；未做任何改动）`,
            ),
          );
        }
        // 虚拟字段键：面板字段名 ≠ config 键，写它没有任何消费点
        if (field.virtual) {
          return wrap(
            fail(
              "WC_CANVAS_BAD_ARGS",
              `「${fieldKey}」是面板字段名、不是 config 键（面板写的是 ${(field.writes ?? []).join(" / ") || "其它键"}）—— 请对 ${(field.writes ?? []).join(" / ") || "真实键"} 用 component_config_set（未做任何改动）`,
            ),
          );
        }

        const parsedPath = parseFieldPath(pathRaw);
        if (!parsedPath.ok) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `path 非法：${parsedPath.error}（未做任何改动）`));
        }

        const raw = target.config[fieldKey];
        const struct = parseStructuredField(field, raw);
        if (!struct.ok) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `${struct.error}（未做任何改动）`));
        }

        // 深拷贝：路径写入要能改结构，但不能就地改 ctx 里的活对象（写前快照会被污染）
        const draft = cloneJson(struct.structure);
        const write = setAtPath(draft, parsedPath.segments, args.value);
        if (!write.ok) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `路径写入失败：${write.error}（未做任何改动）`));
        }

        const stored = serializeStructuredField(struct.codec, field, draft, raw);
        ctx.patchConfig(id, { set: { [fieldKey]: stored } });

        const after = ctx.getComponent(id) ?? target;
        return wrap({
          ok: true,
          data: {
            component: brief(after, true),
            field: fieldKey,
            path: pathRaw,
            value: args.value,
            note: "已按面板同一口径改写该结构化字段并整键写回（面板里改同一个字段得到同样的存储形态）",
          },
        });
      }

      /* ── 架构 Phase 5：布局（自动排布计算，两端同形） ──────────────────────
       * 编辑器画布与发布产物都用绝对坐标摆子件。若只在其中一端引入 CSS flex/grid，
       * 两端必然异形。因此布局 = 确定性的坐标计算：把 spec 存进容器 config 作元数据，
       * 同时把每个子件的 transform 真正改写。两端继续渲同样的 rect，零样式漂移。
       */
      case "layout_get": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "layout_get 需要 {id}"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里`));
        const children = ctx.listComponents().filter((c) => c.parentId === id);
        return wrap({
          ok: true,
          data: {
            id,
            layout: layoutFromConfig(target.config),
            container: { width: target.transform.width, height: target.transform.height },
            childCount: children.length,
            children: children.map((c) => ({ id: c.id, name: c.name, transform: c.transform })),
            note: "布局规格是元数据，不改变样式；真正生效的是子件的 transform。layout_set 可重排并重新落坐标。",
          },
        });
      }

      case "layout_set": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "layout_set 需要 {id, layout:{mode,...}}"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何改动`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));
        const g = normalizeLayout(args.layout ?? null);
        if (g.errors.length > 0) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `layout_set: ${g.errors.join("；")}`));
        }
        if (g.value === null) {
          const cleared: Record<string, unknown> = {};
          for (const k of LAYOUT_CONFIG_KEYS) cleared[k] = null;
          ctx.mergeConfig(id, cleared);
          return wrap({
            ok: true,
            data: { id, cleared: true, applied: [], droppedKeys: g.droppedKeys, note: "已清除布局规格；已排好的子件坐标保持不变。" },
          });
        }

        ctx.mergeConfig(id, g.config);
        const all = ctx.listComponents().filter((c) => c.parentId === id);
        const movable = all.filter((c) => c.locked !== true);
        const skippedLocked = all.filter((c) => c.locked === true).map((c) => c.id);
        const box = { width: target.transform.width, height: target.transform.height };
        const placements = computeLayout(
          g.value,
          box,
          movable.map((c) => ({ id: c.id, width: c.transform.width, height: c.transform.height })),
        );
        const applied: Array<{ id: string; from: { x: number; y: number }; to: { x: number; y: number } }> = [];
        if (args.apply !== false) {
          for (const p of placements) {
            const before = ctx.getComponent(p.id);
            const patch: Record<string, number> = { x: p.x, y: p.y };
            if (p.width !== undefined) patch.width = p.width;
            if (p.height !== undefined) patch.height = p.height;
            ctx.mergeTransform(p.id, patch);
            const after = ctx.getComponent(p.id);
            applied.push({
              id: p.id,
              from: { x: before?.transform.x ?? 0, y: before?.transform.y ?? 0 },
              to: { x: after?.transform.x ?? p.x, y: after?.transform.y ?? p.y },
            });
          }
        }
        const warnings: OpsWarning[] = [];
        if (skippedLocked.length > 0) {
          warnings.push({ code: "locked-child-skipped", detail: `${skippedLocked.length} 个锁定子件未参与排布` });
        }
        // Honesty guard: row/column never clamp the cursor, so a wide child set
        // can be planned outside the container. Report it instead of returning
        // an empty warnings array while the published page breaks.
        const overflowReport = detectLayoutOverflow(
          box,
          movable.map((c) => ({ id: c.id, width: c.transform.width, height: c.transform.height })),
          placements,
        );
        for (const w of overflowReport.warnings) warnings.push(w);
        return wrap({
          ok: true,
          data: {
            id,
            layout: g.value,
            mode: g.value.mode,
            childCount: all.length,
            applied,
            planned: placements,
            skippedLocked,
            droppedKeys: g.droppedKeys,
            overflow: overflowReport.overflow,
            warnings,
            note: args.apply === false
              ? "只存了布局规格，未改写子件坐标（apply:false）；再调一次 layout_set 或 layout_get 后手工应用。"
              : "已按布局计算并改写子件 transform；编辑器与发布产物同用这些坐标，无需 CSS flex/grid。",
          },
        });
      }

      /* ────────────── 刀 93（㉑ 第一段）：件级样式 / 件级数据绑定 ────────────── */

      case "component_style_set": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_style_set 需要 {id, style:{...}}；可选 bp=desktop/tablet/mobile（缺省 desktop）"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何改动`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));
        const bpRaw = str(args, "bp") || str(args, "breakpoint") || "desktop";
        if (!(STYLE_BREAKPOINTS as readonly string[]).includes(bpRaw)) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `bp 只认 ${STYLE_BREAKPOINTS.join("/")}，收到 "${bpRaw}"`));
        }
        const bp = bpRaw as StyleBreakpoint;
        const gate = gateStyleWrite(args.style);
        if (gate.errors.length > 0) return wrap(fail("WC_CANVAS_BAD_ARGS", gate.errors.join("；")));
        const warnings: OpsWarning[] = [];

        // 覆盖段里写"与基线同值"的键 = 白存一份 + 产物端多打一条 !important，直接丢弃并点名
        if (bp !== "desktop") {
          const redundantKeys: string[] = [];
          for (const [k, v] of Object.entries(gate.accepted)) {
            const baseVal = target.style?.[k];
            if (baseVal !== undefined && formatCSSValue(k, baseVal) === v) {
              delete gate.accepted[k];
              redundantKeys.push(k);
            }
          }
          if (redundantKeys.length > 0) {
            warnings.push({ code: "redundant-override", detail: `${redundantKeys.join("/")} 的值与该件桌面基线一致，不必写进 ${bp} 覆盖 ⇒ 本动作没存它（如需真实覆盖请给出与基线不同的值）` });
          }
        }

        if (Object.keys(gate.accepted).length === 0 && gate.removals.length === 0) {
          if (gate.droppedKeys.length > 0) {
            warnings.push({ code: "no-op", detail: "所有样式键都被拒收，组件未改动" });
          } else {
            warnings.push({ code: "no-op", detail: "style 里既没有新值也没有 null，组件未改动" });
          }
          return wrap({ ok: true, data: { component: brief(ctx.getComponent(id) ?? target, true), bp, applied: [], removedKeys: [], droppedKeys: gate.droppedKeys, warnings } });
        }

        const before = bp === "desktop" ? target.style : target.responsiveOverrides?.[bp]?.style;
        const merged = applyStyleMerge(before, gate);
        if (!ctx.patchComponentStyle(id, bp, merged.next)) {
          return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 在写入瞬间不在了，本次改动未完成（重新 overview 确认落点）`));
        }
        if (gate.droppedKeys.length > 0) {
          warnings.push({ code: "partial-apply", detail: `${gate.droppedKeys.length} 枚键被拒收（见 droppedKeys），其余改动已生效` });
        }
        if (bp !== "desktop" && gate.removals.length > 0) {
          warnings.push({ code: "override-cleared", detail: `${gate.removals.join("/")} 的 ${bp} 覆盖已取消 ⇒ 这些键在该断点**回到桌面基线值**，不是"这个断点没样式"（要在这个断点彻底不显示某声明，请给一个明确不同的值）` });
        }
        const after = ctx.getComponent(id) ?? target;
        return wrap({
          ok: true,
          data: {
            component: brief(after, true),
            bp,
            applied: Object.keys(merged.next ?? {}),
            removedKeys: gate.removals,
            droppedKeys: gate.droppedKeys,
            style: after.style ?? null,
            responsiveStyle: bp === "desktop" ? undefined : after.responsiveOverrides?.[bp]?.style ?? null,
            // 诚实记账：件级样式两端都真读（画布 componentCanvasStyle / 产物 componentWrapperStyle），
            // 所以这里可以也应该说"画布上现在就该看到"。
            note: "件级样式已落到组件：画布按当前断点实时渲染，产物端同一条判据输出 CSS。撤销 = 一次 Ctrl+Z",
            warnings,
          },
        });
      }

      case "component_bind": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_bind 需要 {id, sourceId, field, targetProperty, type?}（或以完整对象传入 binding）"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何改动`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));
        // 平包形态（sourceId/field/targetProperty 直接放在 args 上）必须把**组件 id** 摘掉再进闸门：
        // 早先写法 `args.binding ?? args` 会让闸门把组件 id（args.id）当成绑定 id，
        // 于是所有绑定都长得像组件、按 id 命中彼此 ⇒ 第二条绑定悄悄覆盖第一条（本轮实测撞出）。
        // 想按 id 定向替换，平包形态请显式给 bindingId。
        const flat = { ...args };
        delete flat.id;
        if (typeof args.bindingId === "string" && args.bindingId.trim()) flat.id = args.bindingId.trim();
        const gate = gateBindingWrite(args.binding ?? flat);
        if (gate.errors.length > 0) return wrap(fail("WC_CANVAS_BAD_ARGS", gate.errors.join("；")));
        const binding = gate.binding as NonNullable<typeof gate.binding>;

        // sourceId 必须真实存在。产物端对陌生 sourceId 有一条兜底（拿组件自己的 config 造静态源，
        // scaffold/data.ts:232 附近），于是"接口没接上"会在交付物里长成"接口返回了组件配置"——
        // 那比直接报错更难查，所以这里宁可不写。
        const knownIds = ctx.dataSources().map((d) => String(d.id ?? "")).filter(Boolean);
        const ownSourceId = String(target.config?.dataSourceId ?? "");
        if (!knownIds.includes(binding.sourceId) && binding.sourceId !== ownSourceId) {
          const head = knownIds.slice(0, 8).join(", ");
          return wrap(fail(
            "WC_CANVAS_NO_SOURCE",
            `数据源 "${binding.sourceId}" 不存在 ⇒ 未做任何改动（当前数据源：${head || "无"}${knownIds.length > 8 ? "…" : ""}${ownSourceId ? `；本件 config.dataSourceId=${ownSourceId}` : ""}）。先 datasource_list 看有什么、或 datasource_add 建一个，不得以虚构 id 占位`,
          ));
        }

        const res = upsertBinding(id, target.bindings, binding);
        if (!ctx.patchComponentBindings(id, res.next)) {
          return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 在写入瞬间不在了，本次绑定未完成`));
        }
        const after = ctx.getComponent(id) ?? target;
        const warnings: OpsWarning[] = gate.normalized.map((detail) => ({ code: "binding-normalized", detail }));
        warnings.push({
          code: "canvas-not-fetching",
          detail: "件级绑定写在场景里、由**产物端运行时**取数（发布/生成代码后生效）；编辑器画布不会因为这条绑定去请求接口，所以画布上看不见数据变化是正常的，不应视为失败而重复绑定",
        });
        return wrap({
          ok: true,
          data: {
            component: brief(after, true),
            bindingId: res.id,
            bindingMode: res.mode,
            bindings: after.bindings ?? [],
            droppedKeys: [],
            warnings,
            note: res.mode === "replaced"
              ? `已替换同属性上的旧绑定（一个 targetProperty 只留一条，换来源/换字段即替换），撤销 = 一次 Ctrl+Z`
              : `已新增绑定（现共 ${(after.bindings ?? []).length} 条），撤销 = 一次 Ctrl+Z；解绑用 component_unbind`,
          },
        });
      }

      case "component_unbind": {
        const id = str(args, "id");
        const bindingId = str(args, "bindingId");
        const targetProperty = str(args, "targetProperty");
        const typeFilter = str(args, "type");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_unbind 需要 {id, bindingId} 或 {id, targetProperty[, type]}"));
        if (!bindingId && !targetProperty) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_unbind 要说清删哪条：给 bindingId 精确删，或给 targetProperty（可再加 type 收窄）。未提供删除目标时不做猜测"));
        }
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何改动`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));
        const { next, removedIds } = removeMatchingBindings(target.bindings, { bindingId: bindingId || undefined, targetProperty: targetProperty || undefined, type: typeFilter || undefined });
        if (removedIds.length === 0) {
          return wrap({
            ok: true,
            data: {
              component: brief(target, true),
              removed: [],
              bindings: target.bindings ?? [],
              warnings: [{ code: "no-match", detail: `没找到匹配的绑定，组件未改动。它现在有的绑定见 bindings（比对 id/targetProperty/type 后再发一次）` }],
            },
          });
        }
        if (!ctx.patchComponentBindings(id, next.length > 0 ? next : null)) {
          return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 在写入瞬间不在了，本次解绑未完成`));
        }
        const after = ctx.getComponent(id) ?? target;
        return wrap({
          ok: true,
          data: {
            component: brief(after, true),
            removed: removedIds,
            bindings: after.bindings ?? [],
            warnings: [],
            note: `已删除 ${removedIds.length} 条绑定（撤销 = 一次 Ctrl+Z）`,
          },
        });
      }

      case "canvas_get":
        // Self-describing: an external agent learns the field set, background
        // recipes and width/height render semantics from ONE read, without
        // having to guess from a static contract it may not have downloaded.
        return wrap({ ok: true, data: buildCanvasGetPayload(ctx.canvasConfig()) });

      case "canvas_set": {
        const g = gateCanvas(args.canvas ?? args);
        const warnings: OpsWarning[] = [];
        if (Object.keys(g.accepted).length > 0) ctx.setCanvasConfig(g.accepted);
        else if (g.droppedKeys.length > 0) warnings.push({ code: "no-op", detail: "所有键都被拒绝，画布未改动" });
        // 视图级统筹提示（2026-11-16）：canvasConfig 挂在活动视图上；多视图站点改背景必须逐视图统筹，
        // 否则外部 Agent 以为改了"站点背景"实际只改了一个页面 —— 这里把视图清单如实告诉它。
        const allViews = viewsSafely(ctx);
        if (Object.keys(g.accepted).length > 0 && allViews.length > 1) {
          const active = allViews.find((v) => v.active);
          warnings.push({
            code: "view-scoped-canvas",
            detail: `canvasConfig 是**视图级**配置，本次只作用于活动视图「${active?.name ?? active?.id ?? "?"}」；该站点共 ${allViews.length} 个视图（${allViews.map((v) => v.name).join("、")}），统一背景/画布请逐视图 canvas_set 统筹`,
          });
        }
        return wrap({
          ok: true,
          data: {
            applied: Object.keys(g.accepted),
            droppedKeys: g.droppedKeys,
            warnings,
            canvasConfig: ctx.canvasConfig(), // 回读真值：AI 看到的是落库后的画布，不是它自己写的数
          },
        });
      }

      case "theme_get": {
        const t = ctx.theme();
        return wrap({
          ok: true,
          data: t
            ? { theme: t, on: true }
            : { theme: null, on: false, hint: "该场景未开启主题：theme_set 传完整令牌即可开启（brand/surface/text/shape/type）" },
        });
      }

      case "theme_set": {
        const g = gateTheme(args.theme ?? args, ctx.theme());
        if (g.mode === "none") {
          return wrap({ ok: true, data: { applied: [], droppedKeys: g.droppedKeys, warnings: g.warnings, theme: ctx.theme() } });
        }
        if (g.mode === "full") ctx.setSceneTheme(g.value as Record<string, unknown>);
        else ctx.updateTheme(g.value as Record<string, Record<string, unknown>>);
        // 场景级统筹提示（2026-11-16）：主题族是场景级令牌，一次设置联动全部视图；
        // 与 canvas_set 的视图级作用域形成对照，外部 Agent 才不会一页一页地重复配主题。
        // （此处 mode 必为 full|patch —— none 已在上面提前返回）
        const themeViews = viewsSafely(ctx);
        const warnings: OpsWarning[] = [
          ...g.warnings,
          ...(themeViews.length > 1
            ? [{
                code: "scene-wide-theme",
                detail: `主题族是**场景级**令牌，本次已联动该站点全部 ${themeViews.length} 个视图（${themeViews.map((v) => v.name).join("、")}）；但各视图画布背景 canvasConfig 是**视图级**的，统一背景需逐视图 canvas_set`,
              } as OpsWarning]
            : []),
          // 2026-11（P1-2）：主题**已进编辑器撤销快照**，Ctrl+Z 撤得回 ——
          // 这条从「撤不回」改成了「还剩什么边界」：
          // 仍然成立的是①这次调用占一格并截断 redo 段；②修改前先 theme_get 留存当前值仍是好习惯。
          {
            code: "undo-uncovered",
            // code 刻意不改（外部 Agent 可能按 code 解析），只将 detail 更正为事实陈述。
            detail:
              "主题**已进编辑器撤销快照**（2026-11 起快照覆盖主题/API/数据源/事件绑定四个面），本次主题可通过 Ctrl+Z 撤销。但这次调用仍会占用一格历史并**截断 redo 段**（用户此前撤销的内容从此无法重做）—— 需要保留更稳妥的回退路径时使用 checkpoint_restore（主题为整包替换，检查点可恢复）",
          },
        ];
        return wrap({
          ok: true,
          data: { applied: Object.keys(g.value), mode: g.mode, droppedKeys: g.droppedKeys, warnings, theme: ctx.theme() },
        });
      }

      // ─────── 刀 47B：视图 / 全局 API / 数据源 ───────
      case "view_list":
        return wrap({ ok: true, data: { views: ctx.views(), activeViewId: (ctx.sceneMeta() as { activeViewId?: string }).activeViewId ?? null } });

      case "view_add": {
        const name = str(args, "name");
        if (!name) return wrap(fail("WC_CANVAS_BAD_ARGS", "view_add 需要 {name}（不能是纯空白）"));
        // 重名拒收：两个同名视图在回包（views 列表）和产物文件名（slugify(name)）上都区分不开，
        // 而 view_set_path 的 path 冲突闸门只管 path、不管 name —— 放行重名必然导致冲突。
        const dup = ctx.views().find((v) => (v.name ?? "").trim() === name);
        if (dup) {
          return wrap(fail(
            "WC_CANVAS_VIEW_NAME_DUP",
            `已经有一个视图叫 "${dup.name}"（${dup.id}）—— 同名视图在回包和产物文件名上无法区分，本次未创建。请更换名称，或直接 view_switch 切换到 ${dup.id} 继续编辑`,
          ));
        }
        const createdId = ctx.addView(name);
        if (!createdId) return wrap(fail("WC_CANVAS_VIEW_ADD_FAILED", `视图 "${name}" 未创建`));
        return wrap({
          ok: true,
          data: {
            viewId: createdId,
            views: ctx.views(),
            warnings: [{ code: "history-wiped", detail: "新建视图会清空编辑器历史栈（Ctrl+Z 无法回到创建视图之前）；需要恢复请使用 checkpoint_restore" }],
          },
        });
      }

      case "view_remove": {
        const id = str(args, "viewId");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "view_remove 需要 {viewId}"));
        const all = ctx.views();
        if (!all.some((v) => v.id === id)) return wrap(fail("WC_CANVAS_NOT_FOUND", `视图 ${id} 不存在，未删除任何东西`));
        if (all.length <= 1) return wrap(fail("WC_CANVAS_LAST_VIEW", "站点仅剩一个视图，拒绝删除（站点至少需保留一个视图）"));
        // 刀 71：删的是活动页 ⇒ store 会连历史栈一起清（views.ts removeView），落点切换到另一页；
        // 删的是其他页 ⇒ 活动页未变，本页撤销账保持不动。两种情况分别说明，不再以一句"撤销请用
        // checkpoint_restore"含糊带过（AI 会据此决定是否重做整页）。回包形状不变。
        const wasActive = (ctx.sceneMeta() as { activeViewId?: string }).activeViewId === id;
        ctx.removeView(id);
        const landedViewId = (ctx.sceneMeta() as { activeViewId?: string }).activeViewId ?? null;
        return wrap({
          ok: true,
          data: {
            removed: id,
            views: ctx.views(),
            warnings: [
              {
                code: "history-wiped",
                detail: wasActive
                  ? `该视图及其组件已移除，活动视图已切换到视图 ${landedViewId}；换页同时清空了编辑器历史栈（Ctrl+Z 无法恢复），需要恢复请使用 checkpoint_restore`
                  : `该视图及其组件已移除；活动视图未变（${landedViewId}），本页撤销账保持原样，但已删视图的组件无法通过 Ctrl+Z 恢复，请改用 checkpoint_restore`,
              },
            ],
          },
        });
      }

      case "view_switch": {
        const id = str(args, "viewId");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "view_switch 需要 {viewId}"));
        if (!ctx.switchView(id)) return wrap(fail("WC_CANVAS_NOT_FOUND", `视图 ${id} 不存在，未切换`));
        return wrap({
          ok: true,
          data: {
            activeViewId: id,
            views: ctx.views(),
            warnings: [{ code: "view-switched", detail: "后续组件类动作都作用在切换后的活动视图上；本次切换同时清空了历史栈" }],
          },
        });
      }

      case "view_rename": {
        const id = str(args, "viewId");
        const name = str(args, "name");
        if (!id || !name) return wrap(fail("WC_CANVAS_BAD_ARGS", "view_rename 需要 {viewId, name}（name 不能是纯空白）"));
        if (!ctx.views().some((v) => v.id === id)) return wrap(fail("WC_CANVAS_NOT_FOUND", `视图 ${id} 不存在，未改名`));
        // 重名拒收（与 view_add 同口径）：改名撞上另一个视图的名字，等于制造两个同名视图。
        const dup = ctx.views().find((v) => v.id !== id && (v.name ?? "").trim() === name);
        if (dup) {
          return wrap(fail(
            "WC_CANVAS_VIEW_NAME_DUP",
            `视图 ${dup.name}（${dup.id}）已经使用该名称 —— 改成同名后两个视图在回包和产物文件名上无法区分，本次未改名。请更换名称，或将 ${dup.id} 改名后重试`,
          ));
        }
        ctx.renameView(id, name);
        return wrap({ ok: true, data: { views: ctx.views() } });
      }

      case "view_set_path": {
        const id = str(args, "viewId");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "view_set_path 需要 {viewId, path}；path 传空串 = 清除"));
        const view = ctx.views().find((v) => v.id === id);
        if (!view) return wrap(fail("WC_CANVAS_NOT_FOUND", `视图 ${id} 不存在，未设置路径`));
        const raw = args.path;
        if (raw === "" || raw === null || raw === undefined) {
          ctx.setViewPath(id, null);
          return wrap({ ok: true, data: { views: ctx.views(), notes: ["已清除 path：该页产物名回到既有命名规则（slugify(name)）"] } });
        }
        const clean = normalizeViewPath(raw);
        if (clean === null) return wrap(fail("WC_CANVAS_BAD_PATH", `${PATH_REJECTED}；本次未改动，收到的是 ${JSON.stringify(raw)}`));
        const clash = ctx.views().filter((v) => v.id !== id && normalizeViewPath(v.path) === clean);
        if (clash.length > 0 && args.confirm !== true) {
          return wrap(fail(
            "WC_CANVAS_PATH_CONFLICT",
            `视图 ${clash.map((v) => `${v.name}(${v.id})`).join("/")} 已经使用了 path ${clean}：两个视图使用同一 path，产物文件名会互相覆盖（发布时文件冲突）。` +
              `仅当用户明确要求改为该 path 时才带 confirm:true 重新提交；否则为该视图更换一个不冲突的 path。`,
          ));
        }
        ctx.setViewPath(id, clean);
        const vWarnings: OpsWarning[] = [];
        if (clean !== String(raw)) vWarnings.push({ code: "path-normalized", detail: `已按产物规则净化为 ${clean}` });
        if (clash.length > 0) {
          vWarnings.push({ code: "path-duplicated", detail: `视图 ${clash.map((v) => v.name).join("/")} 用了同一个 path，产物文件名会冲突` });
        }
        return wrap({ ok: true, data: { views: ctx.views(), normalized: clean, warnings: vWarnings } });
      }

      case "api_get": {
        // 静态站点不该被逼着填 baseUrl：siteMode=auto 时按场景内容自动判定（与 codegen 同一函数），
        // 外部 Agent 读 api_get 就能知道"这个站需不需要后端"，不必再问用户。
        const apiConfig = ctx.apiConfig();
        const configured = apiConfig.siteMode;
        const inspection = typeof ctx.inspectViews === "function" ? ctx.inspectViews() : null;
        // inferSiteMode 现在也扫 globalComponents（单源内含），这里把全量视图喂给它：
        // 活动视图在 inspection.views 里已含活组件，全局组件从 globals 补进一个伪视图组。
        const viewsForInfer = inspection
          ? [
              ...inspection.views.map((v) => ({ components: v.components })),
              ...(inspection.globals.globalComponents ? [{ components: inspection.globals.globalComponents }] : []),
            ]
          : [{ components: ctx.listComponents() }];
        const inferred = inferSiteMode({ dataSources: ctx.dataSources(), views: viewsForInfer });
        const explicit = configured === "static" || configured === "dynamic";
        return wrap({
          ok: true,
          data: {
            apiConfig,
            effectiveSiteMode: explicit ? configured : inferred,
            siteModeSource: explicit ? "explicit" : "inferred",
            siteModeHint: explicit
              ? "siteMode 由场景显式指定。"
              : inferred === "static"
                ? "场景没有任何 API 数据源/接口绑定 ⇒ 已自动判定为纯静态站点：baseUrl 可留空，不需要为静态产物配置后端地址。"
                : "场景存在 API 数据源或接口绑定 ⇒ 已自动判定为动态站点：请在全局配置填 baseUrl（或组件 apiUrl 填绝对地址）。",
          },
        });
      }

      case "api_set": {
        const g = gateApi(args.api ?? args);
        const warnings: OpsWarning[] = [];
        const wrote = Object.keys(g.accepted).length > 0;
        if (wrote) ctx.setApiConfig(g.accepted);
        else if (g.droppedKeys.length > 0) warnings.push({ code: "no-op", detail: "所有键都被拒绝，全局 API 配置未改动" });
        if (g.accepted.baseUrl !== undefined) warnings.push({ code: "affects-dynamic-mode", detail: "改 baseUrl 只影响 api 模式数据源/组件，静态数据不受影响" });
        // 改判成 static 的连带后果如实点名（不拒绝 —— 改判是用户的权利，但要知道代价）：
        // 已有的 api 数据源/组件接口绑定会被发布端 isStaticBlocked 全部停用。
        if (g.accepted.siteMode === "static") {
          const dsList = typeof ctx.dataSources === "function" ? ctx.dataSources() : [];
          const comps = typeof ctx.listComponents === "function" ? ctx.listComponents() : [];
          const apiDsCount = dsList.filter((d) => String(d.dataMode ?? "static") === "api").length;
          const apiCompCount = comps.filter((c) => String((c.config as Record<string, unknown> | undefined)?.dataMode ?? "static") === "api").length;
          if (apiDsCount + apiCompCount > 0) {
            warnings.push({
              code: "static-blocks-api",
              detail: `站点改判为纯静态：已有 ${apiDsCount} 个 api 数据源、${apiCompCount} 个 api 模式组件的请求将被发布端停用（页面拿不到数据）。要么把数据源/组件改回 static 内联，要么改回 dynamic 并配 baseUrl`,
            });
          }
        }
        if (g.accepted.defaultHeaders !== undefined) {
          // 刀 73 · 真 store 实测（editorStore/actions/config.ts:27）：defaultHeaders 落库逐键合并，
          // 只增不减 —— 面板删行提交的也是"不含该键的完整对象"，同样被旧值覆盖（共用层的账，§4⑰）。
          warnings.push({ code: "headers-merge-only", detail: "defaultHeaders 落库为逐键合并：未提交的键保留原值，**已写入的键无法删除** —— 再次提交不含该键的完整对象也会被旧值覆盖（面板删除行同样会恢复）；checkpoint_restore 也无法删除快照之后新增的请求头。当前可删除请求头键的途径只有两个：① 撤销（Ctrl+Z 为整包恢复，可将该格之前写入的请求头一并撤销）；② 直接编辑 apiConfig。修改前先 api_get 获取真值，不得以上次发送的请求包推断现状" });
        }
        if (wrote) {
          // 2026-11（P1-2）：apiConfig **已进编辑器撤销快照**，Ctrl+Z 可撤销。
          // 剩下的边界只有两条：占用一格 + 截断 redo 段。
          // ⚠️ defaultHeaders 的逐键合并仍然成立 —— 但 undo 是**整包恢复**，
          // 所以「写入后无法删除的残留键」Ctrl+Z 能一次性撤销（覆盖能力强于 checkpoint_restore）。
          warnings.push({ code: "undo-uncovered", detail: "apiConfig **已进编辑器撤销快照**（2026-11 起快照覆盖主题/API/数据源/事件绑定四个面），本次改动可通过 Ctrl+Z 撤销（包括写入 defaultHeaders 后无法删除的残留键 —— undo 为整包恢复，覆盖能力强于 checkpoint_restore）。但这次调用仍会占用一格历史并**截断 redo 段**（用户此前撤销的内容从此无法重做）—— 需保留更稳妥的回退路径时使用 checkpoint_*" });
        }
        return wrap({ ok: true, data: { applied: Object.keys(g.accepted), droppedKeys: g.droppedKeys, warnings, apiConfig: ctx.apiConfig() } });
      }

      case "datasource_list":
        return wrap({ ok: true, data: { dataSources: ctx.dataSources() } });

      case "datasource_add": {
        const g = gateDataSource(args.dataSource ?? args, false);
        if (g.errors.length > 0) return wrap(fail("WC_CANVAS_BAD_ARGS", g.errors.join("；") + "（未创建）"));
        // 站点性质闸门（数据源侧，与 event_bind 同口径）：显式 static 的站点建 api 数据源
        // = 假数据通道（发布端 isStaticBlocked 会拦掉所有请求），如实拒绝并给改判路。
        const staticBlocked = dsStaticBlocked(ctx, g.accepted);
        if (staticBlocked) return wrap(fail("WC_CANVAS_BAD_ARGS", `${staticBlocked}（未创建）`));
        const created = ctx.addDataSource(g.accepted);
        if (!created) return wrap(fail("WC_CANVAS_DS_FAILED", "数据源未创建"));
        const dsWarnings: OpsWarning[] = [];
        if (dsIsApiWithoutEndpoint(created)) {
          dsWarnings.push({ code: "api-endpoint-empty", detail: "数据源已创建，但 api 模式下 apiUrl/apiPath 均为空：绑定它的组件将取不到数据。请用 datasource_update 补充地址，或将 dataMode 改回 static" });
        }
        dsWarnings.push(dsUndoWarning("新建"));
        return wrap({
          ok: true,
          data: { dataSource: created, droppedKeys: g.droppedKeys, warnings: dsWarnings, dataSources: ctx.dataSources(), note: "组件用 config.dataSourceId 绑定它" },
        });
      }

      case "datasource_update": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "datasource_update 需要 {id, ...字段}"));
        if (!ctx.dataSources().some((d) => d.id === id)) return wrap(fail("WC_CANVAS_NOT_FOUND", `数据源 ${id} 不存在，未做任何改动`));
        const g = gateDataSource(args.dataSource ?? args, true);
        const warnings: OpsWarning[] = [];
        // 站点性质闸门（改侧）：把数据源改成/补成 api 模式在显式 static 站点同样拒绝
        //（按"合并后终态"判，与 event_update 同款：改一半不误伤）。
        const existingDs = ctx.dataSources().find((d) => d.id === id)!;
        const staticBlocked = dsStaticBlocked(ctx, { ...existingDs, ...g.accepted });
        if (staticBlocked) return wrap(fail("WC_CANVAS_BAD_ARGS", `${staticBlocked}（未改动）`));
        const wrote = Object.keys(g.accepted).length > 0;
        if (wrote) ctx.updateDataSource(id, g.accepted);
        else warnings.push({ code: "no-op", detail: "没有合法字段，数据源未改动" });
        const after = ctx.dataSources().find((d) => d.id === id);
        if (wrote && after && dsIsApiWithoutEndpoint(after)) {
          // 闸门的"api 必须有地址"仅约束新建（gateDataSource partial 分支不校验）；面板同样允许
          // 保存半成品，所以此处不改变拒绝语义，只把"绑定后无可用地址"当场说明，而不是等组件取数失败后再回溯排查。
          warnings.push({ code: "api-endpoint-empty", detail: "修改后终态是 api 模式但 apiUrl/apiPath 均为空：绑定它的组件取不到数据。请补充地址，或将 dataMode 改回 static。本次改动已生效，未回滚" });
        }
        if (wrote) warnings.push(dsUndoWarning("修改"));
        return wrap({ ok: true, data: { dataSource: after, droppedKeys: g.droppedKeys, warnings } });
      }

      case "datasource_remove": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "datasource_remove 需要 {id}"));
        if (!ctx.dataSources().some((d) => d.id === id)) return wrap(fail("WC_CANVAS_NOT_FOUND", `数据源 ${id} 不存在，未删除`));
        const bound = ctx.listComponents().filter((c) => (c.config as Record<string, unknown> | undefined)?.dataSourceId === id);
        if (bound.length > 0 && args.confirm !== true) {
          return wrap(fail(
            "WC_CANVAS_DATASOURCE_BOUNDED",
            `数据源 ${id} 仍被 ${bound.length} 个组件引用（${bound.map((c) => c.id).join("/")}），删掉它们就变成悬空引用（页面取不到数）。` +
              `仅当用户明确要求删除该数据源时才带 confirm:true 重新提交；否则先将组件改绑（component_update 修改 dataSourceId）或删除那些组件。`,
          ));
        }
        ctx.removeDataSource(id);
        const dWarnings: OpsWarning[] = [];
        if (bound.length > 0) {
          dWarnings.push({ code: "dangling-binding", detail: `${bound.length} 个组件仍指向该数据源（${bound.map((c) => c.id).join("/")}），请改绑或删除组件` });
        }
        dWarnings.push(dsUndoWarning("删除"));
        return wrap({ ok: true, data: { removed: id, dataSources: ctx.dataSources(), warnings: dWarnings } });
      }

      // ───── 刀 49：组件目录与字段类型说明书（AI 的可用组件清单与填写方式） ─────
      case "component_catalog": {
        const all = ctx.catalog();
        if (args.categories === true) {
          return wrap({ ok: true, data: { total: all.length, categories: catalogCategories(all) } });
        }
        const page = filterCatalog(all, {
          query: str(args, "query"),
          category: str(args, "category"),
          limit: typeof args.limit === "number" ? args.limit : undefined,
          offset: typeof args.offset === "number" ? args.offset : undefined,
        });
        /**
         * 默认只回"选件"所需的字段。实测（见 catalogCoverage.test.ts）：真实注册表 157 个组件、
         * 平均 20.6 个标量键、字段声明合计约 4900 个 —— 默认就带键名单的话，一页 40 条要吃掉几千
         * token，而选件阶段用不到它们。要看键请显式 `fields:true`（或直接 component_schema）。
         */
        const withFields = args.fields === true;
        // 一键标记「可点击跳转」类型：声明式 link 契约（同时含 link + linkType）的组件。
        const clickableTypes = new Set(
          all
            .filter((e) => declarativeNavigationOf(ctx.registryGet(e.type) ?? {}).clickable)
            .map((e) => e.type),
        );
        // 一键标记「可当父容器」类型：与 hitTestContainer / 发布端 childrenByParent 同真假。
        const nestableTypes = new Set(
          all
            .filter((e) => nestingOf(ctx.registryGet(e.type)).canNestChildren)
            .map((e) => e.type),
        );
        const items = withFields
          ? page.items.map((e) => ({ ...e, clickable: clickableTypes.has(e.type), nestable: nestableTypes.has(e.type) }))
          : page.items.map((e) => ({
              type: e.type,
              name: e.name,
              category: e.category,
              description: e.description,
              defaultSize: e.defaultSize,
              keyCount: e.keyCount,
              dataBindable: e.dataBindable,
              clickable: clickableTypes.has(e.type),
              nestable: nestableTypes.has(e.type),
            }));
        return wrap({
          ok: true,
          data: {
            ...page,
            items,
            fieldsIncluded: withFields,
            howToRead: [
              "scalarKeys 可以直接写值；trickyKeys 没有 JSON Schema，先 component_get 读一个同类实例照抄形状",
              "avoidKeys 的取值来自运行时（设备/库表/数据源/媒体库）—— 凭空写会造出坏组件，宁可不写",
              "description 为 null 表示注册表中未登记说明：请依据 category 与键名推断，或读取同类实例比对",
              "nestable=true 才能当父组件：用 component_add {parentId} 把按钮等挂进去，编辑区与发布产物都会渲染子件；nestable=false 的类型挂上去只会得到 parent-not-container 警告",
              "选定类型后再 component_schema 拿全量默认值与键白名单",
            ],
          },
        });
      }

      case "field_types": {
        const kindFilter = str(args, "kind");
        const entries = Object.entries(FIELD_TYPE_DOCS).map(([type, doc]) => ({ type, ...doc }));
        const docs = kindFilter ? entries.filter((e) => e.kind === kindFilter) : entries;
        return wrap({
          ok: true,
          data: {
            total: entries.length,
            returned: docs.length,
            kinds: {
              scalar: "可直接写值",
              json: "纯 JSON，结构由组件自己解释",
              structured: "属性面板专用编辑器产物，无 JSON Schema → 照抄同类实例",
              runtime: "取值来自运行时资源/接口/库表 → 不得凭空造值",
              identifier: "名称类，合法集合来自资源清单",
              action: "按钮动作，不是数据值",
            },
            docs,
          },
        });
      }

      case "plan_apply":
        return executePlan(req, ctx);

      case "checkpoint_save":
      case "checkpoint_list":
      case "checkpoint_restore":
        // 正常路径下 host 已拦走；落到这里说明编排漏了分支 —— 明确报错，绝不静默成功
        return wrap(
          fail("WC_CANVAS_ROUTED_IN_HOST", `${action} 属检查点编排（需异步读写检查点库），应由 host 处理而非进入同步裁决器`),
        );

      // ───── 刀 50：事件绑定与组件 API ─────
      case "event_actions_doc": {
        const sourceType = str(args, "componentType");
        const compActions = sourceType ? componentActionsForType(sourceType) : COMPONENT_ACTIONS;
        return wrap({
          ok: true,
          data: {
            actions: BUILTIN_ACTIONS.map((a) => ({
              name: a.name,
              label: a.label,
              description: a.description,
              scope: "builtin",
              params: (a.paramsSchema ?? []).map((p) => ({ key: p.key, label: p.label, type: p.type, required: p.required === true, options: p.options?.map((o) => o.value) })),
            })),
            // P1-10 甲：组件动作（只对特定组件类型成立）。
            // 传 componentType ⇒ 只给该类型支持的；不传 ⇒ 给全表 + 各自的适用类型。
            componentActions: compActions.map((a) => ({
              name: a.name,
              label: a.label,
              description: a.description,
              scope: "component",
              componentTypes: a.componentTypes,
              params: (a.paramsSchema ?? []).map((p) => ({ key: p.key, label: p.label, type: p.type, required: p.required === true, source: p.source ?? null, options: p.options?.map((o) => o.value) })),
            })),
            // 层 3 V2：按当前场景实例现算的「参数 → 候选 id」。黑盒 Agent 不该靠猜 modalId / tabId。
            // 传 componentType ⇒ 只列该类型实例；不传 ⇒ 列出所有带组件动作的实例。
            componentActionTargets: componentActionTargetsOf(ctx, sourceType || undefined),
            // 完整动作词表（内置 + 全部组件动作）= 序列步 `binding.actions[]` 的合法取值域。
            // 序列步每步各有自己的目标组件，这里不能按单个 type 过滤；闸门会逐步按目标类型裁决。
            allActions: getAllActions().map((a) => ({
              name: a.name,
              label: a.label,
              scope: a.scope ?? "builtin",
              componentTypes: a.componentTypes ?? null,
              params: (a.paramsSchema ?? []).map((p) => ({ key: p.key, type: p.type, required: p.required === true, source: p.source ?? null })),
            })),
            // 旧形状保留（不传 type ⇒ 两段式；传 type ⇒ 扁平数组）—— 不打断既有调用方。
            sourceEvents: sourceType ? getEventsForComponent(sourceType) : { interactionDefault: DEFAULT_EVENTS, dataDriven: DATA_DRIVEN_EVENTS },
            // P1-10 丙：完整矩阵（触发源 × 组件类型）。老 doc 有两个洞：
            //   传 componentType ⇒ 只给交互事件，数据驱动/阈值/定时触发源看不见；
            //   不传 componentType ⇒ 看不见表单输入类与树节点点击这些**特有**事件。
            // 两种查法都不完整 ⇒ 外部 Agent 会以为绑不上，直接放弃这条交互面。
            sourceEventsByTriggerSource: eventMatrixForType(sourceType),
            componentTypeExtras: componentTypesWithExtraEvents(),
            // 只列**已实现**的触发源：state 在类型词表里但两端未接线，列出来 Agent
            // 就会去绑，绑了永不触发（与 UI 下拉 / 闸门同一份 IMPLEMENTED 名单）。
            triggerSources: IMPLEMENTED_TRIGGER_SOURCE_IDS,
            unimplementedTriggerSources: [
              { id: "state", reason: STATE_TRIGGER_UNIMPLEMENTED_NOTE },
            ],
            // Tier A（2026-11-14）：把「声明式 link」与「命令式 onClick→navigate」的关系讲清，
            // 避免外部 Agent 为纯跳转重复绑定事件（会与 link 并存触发双导航）。
            navigationGuidance: {
              declarativeLink:
                "link-button / container / card 等组件已在属性 tab 提供 link/linkType 声明式跳转（发布与预览直接渲染 <a> 跳转），这是纯跳转的首选通道，无需绑事件 —— 用 component_schema 返回的 navigation.declarative.keys 经 component_update / component_config_set 直接设值即可。",
              eventNavigate:
                "BUILTIN_ACTIONS 的 navigate/switchView 是命令式跳转，仅用于需要『跳转 + 复合行为』（如跳转前先校验、跳转同时显隐其他组件、带条件 / 节流 / 数据触发）的场景。",
              conflictRule:
                "同一组件同时有声明式 link 与 onClick→navigate 事件时，link 为唯一真源，codegen 会去重事件侧的 navigate，避免 <a href> 与 addEventListener 双触发。纯跳转不绑事件；仅复合行为使用事件。",
            },
            actionScope: "targetAction 可以是上面的系统内置动作（任何组件都能当目标），也可以是 componentActions 里的组件动作 —— 组件动作**只对目标组件自己的类型成立**（如 openModal 只对 content-modal），绑错类型会被闸门拒绝。组件动作要填的条目 id 不得虚构：componentActionTargets 按当前场景实例给出了每个参数的真实候选值（values），直接从中选。",
            note: "sourceEvent 必须来自源组件类型在**同一 triggerSource** 下的事件表（见 sourceEventsByTriggerSource）；targetAction 必须是内置动作或目标组件类型支持的组件动作。占位符 {{value}} 可在 params 里引用触发事件载荷。componentActionTargets 只覆盖活动视图，切页后用 view_switch 再查一次；values 为 null 表示该参数不可枚举（需自行从目标组件 config 读取），空数组则表示当前实例确实没有条目。",
          },
        });
      }

      case "event_list": {
        const rows = ctx.eventBindings();
        return wrap({ ok: true, data: { total: rows.length, eventBindings: rows, scope: "只列当前活动视图的绑定" } });
      }

      case "event_bind": {
        const g = gateEventBinding(args.binding ?? args, ctx, false);
        if (g.errors.length > 0) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `未创建绑定：${g.errors.join("；")}（可先 event_actions_doc 查事件与动作词表）`));
        }
        const created = ctx.addEventBinding(g.accepted);
        if (!created) return wrap(fail("WC_CANVAS_BIND_FAILED", "事件绑定未创建"));
        const warnings: OpsWarning[] = [...(g.warnings ?? [])];
        if (g.droppedKeys.length > 0) warnings.push({ code: "partial-apply", detail: `${g.droppedKeys.length} 个键/参数未采纳（见 droppedKeys）` });
        return wrap({ ok: true, data: { eventBinding: created, droppedKeys: g.droppedKeys, warnings, total: ctx.eventBindings().length } });
      }

      case "event_update": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "event_update 需要 {id, ...改动}"));
        if (!ctx.eventBindings().some((b) => b.id === id)) return wrap(fail("WC_CANVAS_NOT_FOUND", `事件绑定 ${id} 不在当前活动视图，未做任何改动`));
        const patch = { ...(args.binding as Record<string, unknown> ?? args) };
        delete patch.id;
        const g = gateEventBinding({ ...existingBindingForPatch(ctx, id), ...patch }, ctx, true);
        if (g.errors.length > 0) return wrap(fail("WC_CANVAS_BAD_ARGS", `未改动：${g.errors.join("；")}`));
        ctx.updateEventBinding(id, g.accepted);
        const warnings: OpsWarning[] = [...(g.warnings ?? [])];
        if (g.droppedKeys.length > 0) warnings.push({ code: "partial-apply", detail: `${g.droppedKeys.length} 个键/参数未采纳（见 droppedKeys）` });
        return wrap({ ok: true, data: { eventBinding: ctx.eventBindings().find((b) => b.id === id), droppedKeys: g.droppedKeys, warnings } });
      }

      case "event_unbind": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "event_unbind 需要 {id}"));
        const hit = ctx.eventBindings().find((b) => b.id === id);
        if (!hit) return wrap(fail("WC_CANVAS_NOT_FOUND", `事件绑定 ${id} 不在当前活动视图，未删除`));
        ctx.removeEventBinding(id);
        return wrap({ ok: true, data: { removed: id, removedSummary: `${String(hit.sourceComponentId)}.${String(hit.sourceEvent)} → ${String(hit.targetComponentId)}.${String(hit.targetAction)}`, total: ctx.eventBindings().length } });
      }

      // ───── 2026-11-27：「先定义、再绑定」的站点级事件定义（事件链接） ─────
      case "event_definition_list": {
        const defs = ctx.eventDefinitions();
        const refs = refsByDefinition(ctx);
        return wrap({
          ok: true,
          data: {
            total: defs.length,
            eventDefinitions: defs.map((d) => ({ ...d, refCount: (refs.get(String(d.id)) ?? []).length })),
            scope: "网站级（当前场景）；同一网站内可被多个组件实例/视图通过 definitionId 复用，不跨网站",
          },
        });
      }

      case "event_definition_add": {
        const g = gateEventDefinition(args.definition ?? args, false);
        if (g.errors.length > 0) return wrap(fail("WC_CANVAS_BAD_ARGS", `未创建事件定义：${g.errors.join("；")}`));
        const created = ctx.addEventDefinition(g.accepted);
        if (!created) return wrap(fail("WC_CANVAS_EVENT_DEF_FAILED", "事件定义未创建"));
        const warnings: OpsWarning[] = [];
        if (g.droppedKeys.length > 0) warnings.push({ code: "partial-apply", detail: `${g.droppedKeys.length} 个键未采纳（见 droppedKeys）` });
        return wrap({
          ok: true,
          data: {
            eventDefinition: created,
            droppedKeys: g.droppedKeys,
            warnings,
            total: ctx.eventDefinitions().length,
            note: "用 event_bind 传 {definitionId, sourceComponentId} 把它绑定到组件实例（定义里的触发/动作字段作为默认值）",
          },
        });
      }

      case "event_definition_update": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "event_definition_update 需要 {id, ...改动}"));
        const existing = ctx.eventDefinitions().find((d) => d.id === id);
        if (!existing) return wrap(fail("WC_CANVAS_NOT_FOUND", `事件定义 ${id} 不存在，未做任何改动`));
        const patch = { ...((args.definition as Record<string, unknown> | undefined) ?? args) };
        delete patch.id;
        // 合并前剥掉 id：id 不在 ED_KEYS 里，留在 merged 里会被当成多余键记进 droppedKeys。
        const existingRest = { ...existing };
        delete existingRest.id;
        const g = gateEventDefinition({ ...existingRest, ...patch }, true);
        if (g.errors.length > 0) return wrap(fail("WC_CANVAS_BAD_ARGS", `未改动：${g.errors.join("；")}`));
        ctx.updateEventDefinition(id, g.accepted);
        const warnings: OpsWarning[] = [];
        if (g.droppedKeys.length > 0) warnings.push({ code: "partial-apply", detail: `${g.droppedKeys.length} 个键未采纳（见 droppedKeys）` });
        return wrap({ ok: true, data: { eventDefinition: ctx.eventDefinitions().find((d) => d.id === id), droppedKeys: g.droppedKeys, warnings } });
      }

      case "event_definition_remove": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "event_definition_remove 需要 {id}"));
        if (!ctx.eventDefinitions().some((d) => d.id === id)) return wrap(fail("WC_CANVAS_NOT_FOUND", `事件定义 ${id} 不存在，未删除`));
        const refs = refsByDefinition(ctx).get(id) ?? [];
        if (refs.length > 0 && args.confirm !== true) {
          const where = refs.map((r) => `${r.viewName ?? "未知视图"}:${String(r.binding.id)}`).join("/");
          return wrap(fail(
            "WC_CANVAS_EVENT_DEFINITION_BOUNDED",
            `事件定义 ${id} 仍被 ${refs.length} 条绑定引用（${where}），删掉会留下悬空 definitionId。` +
              `只有用户明确要求删除该事件定义时才带 confirm:true 重新提交；否则先 event_unbind 那些绑定或改绑到其他定义。`,
          ));
        }
        ctx.removeEventDefinition(id);
        const warnings: OpsWarning[] = [];
        if (refs.length > 0) {
          warnings.push({ code: "dangling-binding", detail: `${refs.length} 条绑定仍指向该定义（${refs.map((r) => String(r.binding.id)).join("/")}），请改绑或重建` });
        }
        return wrap({ ok: true, data: { removed: id, eventDefinitions: ctx.eventDefinitions(), warnings } });
      }

      case "event_definition_refs": {
        const definitionId = str(args, "definitionId");
        const bindingId = str(args, "bindingId");
        const all = ctx.allEventBindings();
        if (definitionId) {
          const def = ctx.eventDefinitions().find((d) => d.id === definitionId);
          if (!def) return wrap(fail("WC_CANVAS_NOT_FOUND", `事件定义 ${definitionId} 不存在（用 event_definition_list 看有哪些）`));
          const refs = all
            .filter((r) => r.binding.definitionId === definitionId)
            .map((r) => ({
              viewId: r.viewId,
              viewName: r.viewName,
              bindingId: r.binding.id,
              sourceComponentId: r.binding.sourceComponentId,
              sourceEvent: r.binding.sourceEvent,
            }));
          return wrap({ ok: true, data: { definition: def, total: refs.length, refs } });
        }
        if (bindingId) {
          const row = all.find((r) => r.binding.id === bindingId);
          if (!row) return wrap(fail("WC_CANVAS_NOT_FOUND", `事件绑定 ${bindingId} 不在任何视图（用 event_list 看活动视图绑定）`));
          const did = typeof row.binding.definitionId === "string" ? row.binding.definitionId : null;
          const def = did ? (ctx.eventDefinitions().find((d) => d.id === did) ?? null) : null;
          return wrap({ ok: true, data: { binding: row.binding, viewId: row.viewId, viewName: row.viewName, definition: def } });
        }
        const refs = refsByDefinition(ctx);
        const defs = ctx.eventDefinitions();
        return wrap({
          ok: true,
          data: {
            total: defs.length,
            eventDefinitions: defs.map((d) => ({ ...d, refCount: (refs.get(String(d.id)) ?? []).length })),
          },
        });
      }

      case "scene_list": {
        const rows = ctx.scenes();
        return wrap({
          ok: true,
          data: {
            total: rows.length,
            scenes: rows,
            howToUse: "scene_open {sceneId} 让编辑器切到那个场景（会先把当前场景的改动落库，再装载新场景）；切完必须重新 overview 确认落点。",
            boundary: "本工具不能创建场景、不能把反推草稿落库 —— 那是用户在向导里的确认动作（DB WRITE RULE）。",
          },
        });
      }

      case "scene_open":
        return wrap(fail("WC_CANVAS_ROUTED_IN_HOST", "scene_open 需要等待编辑器完成落库与装载（异步），由 host 编排，不进同步裁决器"));

      // ───── 第十九轮：视图与画布设计规范速查（纯只读，规范 + 场景现状）─────
      case "design_guide": {
        const insp = ctx.inspectViews?.();
        const canvasFacts = (insp?.views ?? []).map((v) => {
          const cc = (v.canvasConfig ?? {}) as Record<string, unknown>;
          const w = Number(cc.width);
          const h = Number(cc.height);
          const bg = cc.background;
          const bgKind = bg && typeof bg === "object"
            ? String((bg as Record<string, unknown>).type ?? "unknown")
            : typeof bg === "string" ? "solid" : "unset";
          return {
            viewId: v.id,
            viewName: v.name,
            path: v.path,
            active: v.active,
            componentCount: v.components.length,
            canvasWidth: Number.isFinite(w) && w > 0 ? w : null,
            canvasHeight: Number.isFinite(h) && h > 0 ? h : null,
            backgroundType: bgKind,
          };
        });
        return wrap({
          ok: true,
          data: {
            // ── 一、七阶段复刻流程：不按阶段走 = 盲目复刻，最终效果不可预期 ──
            // 阶段必须顺序推进：结构（①-⑤）全部完成之前严禁进入联动（⑥），
            // 联动没验收之前不交用户（⑦）。每阶段完成 memory_write 记进度。
            workflow: [
              "阶段① 绑定与记忆：参考项目与输出目录读 agent-api/project.json（workDir/outputDir/referenceDir），路径一律以此为准、不拼接猜测；先 memory_read {latestOnly:true} 读自己的上次进度，接续而不是重开",
              "阶段② 分析参考项目（先读源码全貌，再用 IR 骨架）：第一步直接读 referenceDir 源码目录——路由文件（src/routes 或 app/router）、数据模块（如 src/lib/projects.ts 的业务数据/外链）、组件模板——拿到页面清单、业务目标链接、每页该承载什么信息。referenceDir 是源码根，才是全貌真源；site.ir.json / source.json 里的 localPath 和 deployRoot 指向的 .svelte-kit/cloudflare 等是构建产物，仅供启动采集服务使用，绝不是参考项目本身，不应作为源码阅读。第二步 reverse_from_dir {referenceDir, waitSecs} 采集 + 管线（或 reverse_inspect 读已有作业），IR 只是**当时采集到的 DOM 骨架采样**，用来补实测坐标/尺寸/主题色/图片；它并不包含源码里的业务数据模块和全部链接，绝不能当全貌。交叉两者：源码给'应该有什么'，IR 给'实测长什么样'。产出：参考项目信息清单（源码事实 + IR 实测坐标）",
              "阶段③ 规划视图清单（先规划后实施）：由参考项目推导要创作哪几个视图——主导航每一项 → 一个视图；列表页跳转的详情页 → 各一个视图；对照 siteMap 逐个确定（reverse_inspect 的 viewPlan 字段直接给建议草案）。每个视图定三件事：名称（页面标题）、id（view_<slug>）、path（站内路由）。产出：视图清单表（名称/id/path/承载什么信息）。建视图：按表逐项 view_add {name}（建前 checkpoint_save——view_add/view_switch 清 undo 栈），再 view_set_path 设路由；完成判据：scene_inspect 的 viewCount = 清单行数",
              "阶段④ 定画布：逐视图 view_switch 过去再 canvas_get → canvas_set。宽全站统一 = 主视口 1440（画布宽度不统一 = 设计事故）；高按各视图内容自适应（高度由内容决定，不人为拉高或压矮）；背景色**取自参考项目**：reverse_inspect.backgrounds[视图].background（或从 ir.theme 取主题色）——不得自行发明配色；四配方见 canvas.backgroundRecipes。完成判据：design_guide.currentViews 里所有 canvasWidth=1440、背景与参考项目一致",
              "阶段⑤ 组件组合与布局（结构期，不做联动；写侧优先级链见 model.writePriority）：逐视图按参考项目信息块顺序施工——先顶层骨架（区块从上到下纵向堆叠，y 游标累加；navbar 顶部、footer 收底），再容器内细部（嵌套 + 相对坐标）。每块的实测尺寸从 reverse_inspect {detail:'full'} 的 IR 里 block.provenance.sourceRect 取（x/y/width/height 是源站真实坐标，不得在画布上目测猜测）；组合模式 / 图层组织 / 布局工序见本回包 components 段。完成判据：scene_inspect 各视图 componentCount>0、assembly.notRenderedRoots=0（装上的件都看得见）",
              "阶段⑥ 联动与跳转、数据接线（交互期，结构全部完成之后才开始）：页面间跳转——**一律走视图**：带链接组件写 linkType:'page' + href:'view_<slug>'（支持哪些组件见 views.navigation.supported，跳转不得写死在单视图内部）；组件间联动——event_bind（视图内绑定，动作口径先 event_actions_doc）。**数据与 API 接线——参考项目用到的接口/数据必须落进编辑器，先用既有再新建**：① 先查再建：datasource_list / event_list / event_definition_refs 查到现成的数据源、事件定义一律复用，不重建；② 参考项目的 fetch/axios 端点与业务数据模块（阶段②已分析）→ datasource_add 建全局数据源或 api_set 配置请求端点，组件数据绑定指向数据源 id（一处定义、多组件复用），不得把数据写死在组件 config 里；③ 接线落进编辑器的意义：数据源/绑定/事件在网站编辑界面全部可见、可调，写死在代码里就失去这层可调整能力。逐条补齐每个可交互件与数据件。完成判据：event_list 条数覆盖所有可交互件、数据组件绑定指向 datasource_list 中存在的源 id、发布产物无死链",
              "阶段⑦ 验收与修正回路：preview_open + preview_screenshot **逐视图**像素对照（每视图先 view_switch 再截图；preview_screenshot 回包直接挂图，非视觉能力退化为 preview_snapshot 文本）→ 提交用户确认效果 → 用户反馈问题（风格/大小/位置/颜色/联动/事件）→ 按本回包 review 段的映射表定位 → 修正 → preview_dom/computed 确认改动落进发布产物 → 再截图复核。循环直到用户确认",
            ],
            // ── 一·五、层级关系模型与操作优先级（先理清关系再实施）──
            model: {
              // 从属关系一句话版：谁包含谁、谁属于谁
              hierarchy: "场景(Scene) ⊃ 视图(View)[]；每个视图 = 一份画布(canvasConfig) + 一棵图层树(layers) + 一份组件清单(components)。组件各自带 layerId（挂哪一层，只定层级/可见/锁定）与 parentId（父子嵌套，子件坐标是相对父件的画布坐标）。theme / apiConfig / dataSources 是**场景级**，不属于任何视图、跨视图生效。发布产物 = 每个视图一个页面文件，视图清单就是站点地图",
              scoping: "动作作用域三级（写错作用域 = 最常见事故）：① view_* 管视图清单本身（建/删/切换/路由）；② component_* / layer_* / canvas_* 只作用于**当前活动视图**——改其他页面必须先 view_switch 过去，否则会改到其他视图的组件且误认为已生效；③ theme_* / api_* / datasource_* / scene_* 是场景级，一次改全站",
              readOrder: "每换一个视图的施工/排查读序：view_list（站点有哪些页）→ view_switch（切过去）→ canvas_get（尺寸/背景底值）→ layer_tree {includeComponents:true}（层次与件分布）→ component_list / component_get（读现值）→ component_schema（键白名单）→ 然后才写。写前读现值 = 防覆盖；schema 先查 = 防越界键被丢弃",
              writePriority: "写侧优先级链（上层决定下层，必须自上而下执行）：① canvas.width = 全站统一基准 1440（改宽 = 全站重排，摆放组件前定稿）→ ② transform 几何坐标（画布绝对定位）→ ③ 父子嵌套（component_reparent，子件坐标随父换算）→ ④ 图层归属（component_move_to_layer，只改层级不挪坐标）→ ⑤ config 内容 → ⑥ 件级 style → ⑦ event 联动（阶段⑥，结构齐了才绑）→ ⑧ theme 全局令牌（最后调整；theme 不在 undo 内，改前 theme_get 留存当前值）",
              conflict: "覆盖裁决（谁压谁）：断点覆盖 responsiveOverrides > 基线 transform（tablet/mobile 视口生效期）；件级 style > config 值 > 组件出厂默认；theme 令牌 > 组件内写死色值（写死色不随换主题——可落到 theme 变量的颜色不写死在组件里）",
            },
            // ── 二、画布规则 ──
            canvas: {
              widthRule: "全站统一 = 主视口 1440。读回包 currentViews 里任一视图 canvasWidth≠1440 都是偏差，先 canvas_set 修正再摆件（width 是所有组件绝对坐标的基准，摆完件再改宽 = 重排整站）",
              heightRule: "按各视图内容自适应：顶层区块纵向堆叠的底部游标 = 该视图内容高度；内容较少的视图不人为拉高",
              blockOrder: "顶层区块顺序 = 参考项目页面从上到下的顺序：navbar 固定在最顶、footer 永远收底（footer 组件是页面最后一个区块）；中间按信息块顺序排，y 由游标累加，不许重叠",
              colorSource: "每个视图画布的颜色**从参考项目取，不自创**：reverse_inspect.backgrounds[viewId].background 给逐视图背景配方；ir.theme.surface/brand 给全局色令牌；detail:'full' 的 blocks.map.json 提案里已有源站实测底色/描边/字色。canvas_set 逐视图 patch 写入",
              backgroundRecipes: [
                { type: "solid", rule: "单色 color" },
                { type: "gradient", rule: "direction + colors（恰 2 色）" },
                { type: "image", rule: "imageUrl（配 fitMode 口径）" },
                { type: "video", rule: "videoUrl" },
              ],
              howToOperate: "canvas_get 一次回包给全（schema + 字段语义 + 背景配方）；canvas_set {canvas:{background}} 是增量 patch、逐视图生效；写前先 canvas_get 留存真值",
            },
            // ── 三、视图规则 ──
            views: {
              derive: "视图清单推导法：① 列出参考项目主导航每一项 → 每项一个视图；② 站内链接落到导航之外的页面（列表→详情）→ 各补一个视图；③ 逐视图写一行「名称 / id / path / 承载什么信息」再开工——视图规划清单是阶段③的唯一产出，缺该清单不得摆放组件",
              rules: [
                "视图命名与 id：view_<slug>（view_home / view_en-about），name 用页面标题，path 用站内路由（/en/about）",
                "视图间关联：所有站内跳转用 linkType:'page' + href:'view_<slug>'（细则与支持组件见 views.navigation）",
                "view_add / view_switch 会清空 undo 历史栈（Ctrl+Z 不可恢复）——变更前先 checkpoint_save",
                "一个视图 = 一张画布；视图数 = 画布数，不存在一个视图多画布",
              ],
              // ── 视图导航契约（2026-11-19 收口）：站内跳转是一等公民，绝不写单视图内部死链 ──
              navigation: {
                why: "视图系统解决什么问题：① 多页发布产物里每个视图落**真实文件**（菜单/按钮/页脚/面包屑/图片链接全部互通）；② 预览态 data-view-link **无刷新切换视图**（与 SPA 站点交互体验一致）；③ navbar 路由高亮自动跟随。把站内跳转写成 url/相对路径 = 跳转困在单视图内部——预览（hash 单页）内不可用、发布产物需路径恰好命中文件名才可达、行为与导航栏不一致，这是设计事故不是小瑕疵",
                how: "目标页先建成视图（阶段③清单 view_add + view_set_path）→ 跳转源写 linkType:'page' + href:'view_<slug>'。目标视图未建/未采集时发布端**自动回退 sourceUrl**（源站真实 URL，data-wc-missing-view 标记），绝不静默产出 href='#' 死链；同一站内路径反推时会自动升级成 page（upgradeInternalNavLinks），手写 url 值会引入死链风险",
                supported: "带链接组件已全部接入同一四键契约（link/linkType/linkTarget/sourceUrl，逐字同词汇）：navbar-horizontal / sidebar-menu 菜单项、link-button、container / card 整卡链接、feature-cards / article-list-card / gallery-grid / logo-marquee 条目、site-footer 链接列与收起窄条、breadcrumb 面包屑、image / video / audio 整件链接、hero-band CTA 组（ctaItems）、float-button、icon / icon-button（href 作地址键）、iframe 外框。给这些组件写站内跳转时**永远用 page**，不得另造第二套链接写法",
                vocabulary: "linkType 三值：'page' = 站内切视图（href 填 view_<slug>）；'url' = 外部链接（href 填完整地址，linkTarget:'_blank' 时发布端自动带 rel=noopener noreferrer）；'anchor' = 锚点滚动（href 填锚点 id）。sourceUrl 是反推溯源键（面板恒隐藏），手工构建时不写",
              },
            },
            // ── 四、组件组合、图层与布局工序（阶段⑤的结构期方法）──
            components: {
              selection: "component_catalog 按类别/可嵌套筛组件（nestable 容器：container/grid/columns/tabs/form-container/auth-guard/card）；对照参考项目信息块选型，不得用 text 拼凑复杂块",
              compositionPatterns: [
                { block: "导航条", pattern: "navbar-horizontal 组件承载 menuItems（label/linkType/href 逐项写）；不做散件拼接" },
                { block: "主视觉 hero", pattern: "container 骨架 + text（标题/副标）+ link-button（CTA）+ image（配图），子件 component_reparent 挂进容器" },
                { block: "卡片列表/特性组", pattern: "优先用 items 型组件（feature-cards / article-list-card）：items 数组逐项写图文与链接，不逐卡手摆" },
                { block: "表单区", pattern: "form-container 骨架 + fields（submitMethod/submitUrl），字段展开成真实控件（text/select/radio…）" },
                { block: "页脚 footer", pattern: "site-footer 组件一次承载（品牌 + links 链接列按 group 自动分栏 + 版权 + 收起窄条，链接列同四键契约支持 page 切视图）；它是视图最后一个顶层区块，永远收底" },
                { block: "图文段落/FAQ", pattern: "text 直接落；问答组用 accordion（items 逐条）；纯图片用 image（先 asset_import 进媒体库）" },
              ],
              layering: "按区块建层，不逐件建层：典型三到五层（导航层 / 内容层 / 页脚层），每个顶层区块挂进对应层（component_move_to_layer）；容器子件不进图层顶层（随父渲染）",
              beforeWrite: "component_schema 取键白名单（越界键丢弃并记名）；写 config 前先 component_get 读现值",
              nesting: "父子用 component_reparent（自动坐标换算 + children 双向维护 + 环检测），component_update 不受理 parentId",
              layoutSteps: "布局两步走：① 顶层骨架——每区块 makeTransform(0, 游标y, 1440, 实测高)，宽铺满、y 累加、不重叠；② 容器细部——子件用相对父 rect 的坐标（源站实测 x/y − 父源 y），一个容器完成一个具体功能块/视觉效果（如一个 hero、一张卡）",
              events: "事件联动是阶段⑥：结构没齐不绑事件。event_bind（视图内绑定；跨视图绑定结构性不可为）；动作口径先 event_actions_doc / event_list",
              coordinateModel: "画布是绝对定位（Figma 式）：x/y/width/height 直接给；顶层区块纵向堆叠（width-fill 承载），容器子件用相对父 rect 的坐标",
            },
            // ── 五、验收与修正回路（阶段⑦）：用户反馈 → 定位 → 修正 → 再验证 ──
            review: {
              loop: "preview_screenshot 像素对照参考项目 → 交用户 → 用户反馈 → 按下表定位修正 → preview_dom/computed 确认改动落进发布产物 → preview_screenshot 复核 → 再交用户。每轮修正完成 memory_write 记录（反馈原文 / 定位结论 / 改了什么）",
              map: [
                { feedback: "颜色/风格不对", locate: "component_get 读现值（config + style）", fix: "件级 component_style_set 或 config 的 color 键（component_config_set）；全局色 theme_set（注意 theme 不在 undo 内，改前 theme_get 留存当前值）" },
                { feedback: "大小不对", locate: "component_get.transform 读当前宽高", fix: "component_update {transform:{width,height}}（断点覆盖另见 responsiveOverrides）" },
                { feedback: "位置不对", locate: "component_get.transform 读 x/y + layer_tree 看归属", fix: "component_update {transform:{x,y}}；挪容器 component_reparent；挪层 component_move_to_layer" },
                { feedback: "内容/文案不对", locate: "component_get 读 config 文本键", fix: "component_update / component_config_set 改文本键" },
                { feedback: "点击没反应/联动不对", locate: "event_list 列现有绑定 + event_actions_doc 对动作口径", fix: "event_update 改参 / event_unbind 后重绑；页面跳转检查 linkType 是否 'page' + href 是否 view_<slug>" },
                { feedback: "列表没内容/数据不对", locate: "datasource_list 查全局数据源 + component_get 看组件数据绑定指向", fix: "datasource_update 改数据 / api_set 调端点；绑定缺失时把组件数据绑定指向 datasource id（先复用既有源，不重建）" },
                { feedback: "不知道说的是哪个件", locate: "preview_screenshot 像素对照 + component_list / layer_tree 按区块查找", fix: "锁定组件 id 后按上面各行处理；未定位到的组件说明结构缺少区块，返回阶段⑤补齐" },
                { feedback: "整站风格不对", locate: "theme_get 读主题令牌", fix: "theme_set 换主题族 + 逐组件 component_config_set 清散落色；画布背景 canvas_set 逐视图 patch" },
              ],
            },
            // ── 六、推进记忆 ──
            memory: {
              dir: "{workDir}/agent-memory/（按日分档 YYYY-MM-DD.md，append-only）",
              rule: "记忆由你自己写、自己负责——平台只提供受约束的读写 API，绝不代写。每完成一个阶段（阶段①-⑦任一）必须自己 memory_write：做了什么、改了哪些视图/画布/组件、对照参考项目的结论、下一步。开工先 memory_read {latestOnly:true} 读自己的记忆接续进度",
            },
            // ── 当前场景现状（对照增量设计的事实底）──
            currentViews: canvasFacts,
            currentViewCount: canvasFacts.length,
            nextActions: [
              "memory_read {latestOnly:true} 先接续上次进度",
              "reverse_inspect {jobId, detail:'full'} 读参考项目反推产物（视图清单/链接/主题/图片）",
              "按阶段③先产出视图清单表，再逐视图走阶段④⑤；关系模型与优先级先读 model 段；结构齐了才进阶段⑥联动",
            ],
            boundary: "本动作纯只读，不改场景；反推/落库走 reverse_from_dir / reverse_apply（DB WRITE RULE）",
          },
        });
      }

      case "asset_import":
        return wrap(fail("WC_CANVAS_ROUTED_IN_HOST", "asset_import 要把素材文件拷进站点媒体库（异步 invoke media_upload），由 host 编排，不进同步裁决器"));

      // Architecture Phase 9 (P0-A): the reverse pipeline needs Tauri capture
      // commands + registry adapters + bounded async waits. The sync executor
      // must never pretend it ran them; host.tsx owns the orchestration.
      case "reverse_inspect":
      case "reverse_from_dir":
      case "reverse_remap":
      case "reverse_apply":
        return wrap(fail("WC_CANVAS_ROUTED_IN_HOST", `${action} 要经反推采集/确定性管线或草稿落库（异步 Tauri 命令 + store 写入），由 host 编排，不进同步裁决器`));

      // 第十九轮：推进记忆走文件 IO（Tauri 命令），由 host 编排；同步裁决器绝不假装写过文件。
      case "memory_write":
      case "memory_read":
        return wrap(fail("WC_CANVAS_ROUTED_IN_HOST", `${action} 要经 Tauri 记忆命令落/读 {workDir}/agent-memory/（异步文件 IO），由 host 编排，不进同步裁决器`));

      case "action_invoke":
        return wrap(fail("WC_CANVAS_ROUTED_IN_HOST", "action_invoke 要经编辑器运行期动作引擎（SceneEditorContext 注册的接缝）执行，由 host 编排；同步裁决器若在此假装成功就是第二事实源"));

      case "window_list":
        return wrap(fail("WC_CANVAS_ROUTED_IN_RUST", "window_list 由 Rust 侧直接应答（列窗口不需要进前端），不应下发到这里"));

      // 视觉回读第二段：preview_screenshot 由 Rust 侧原生截预览窗口像素图（xcap）并直接把图挂回包，
      // 整支都在 Rust 完成，不进前端同步裁决器。前端若收到它，说明路由漏了拦截。
      case "preview_screenshot":
        return wrap(fail("WC_CANVAS_ROUTED_IN_RUST", "preview_screenshot 由 Rust 侧原生截预览窗口像素图（视觉模型才真截，非视觉退化为 preview_snapshot 结构化文本），不应下发到前端"));

      case "component_remove": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_remove 需要 {id}"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何删除`));
        const lockWhy = lockedBlockReason(ctx, target);
        if (lockWhy) return wrap(fail("WC_CANVAS_LOCKED", lockWhy));
        ctx.removeComponent(id);
        return wrap({ ok: true, data: { writtenViewId: activeViewIdOf(ctx), removed: id, removedName: target.name, note: "子孙组件随父级联删除；撤销由用户在编辑器执行 Ctrl+Z" } });
      }

      case "component_batch_remove": {
        // 批量移除 —— 每个组件复用 component_remove 闸门；atomic=true 遇第一个失败就停。
        if (args.confirm !== true) {
          return wrap(fail("WC_GUARD_CONFIRM_REQUIRED", "component_batch_remove 是破坏性动作，必须带 confirm=true"));
        }
        const rawIds = args.ids;
        if (!Array.isArray(rawIds) || rawIds.length === 0) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_batch_remove 必填 {ids:[...]}（非空数组）"));
        }
        const ids: string[] = rawIds
          .map((v) => (typeof v === "string" ? v.trim() : ""))
          .filter((v) => v.length > 0);
        if (ids.length === 0) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_batch_remove ids 解析后为空（全部是空白字符串）"));
        }
        const atomic = args.atomic !== false; // 默认 true
        const removed: Array<{ id: string; name: string }> = [];
        const failures: Array<{ id: string; reason: string }> = [];

        for (const id of ids) {
          const target = ctx.getComponent(id);
          if (!target) {
            const err = `组件 ${id} 不在当前活动视图里`;
            if (atomic) {
              return wrap(fail("WC_CANVAS_NOT_FOUND", `${err}；已删除 ${removed.length} 件，其余 ${ids.length - removed.length} 件未处理（atomic=true）`));
            }
            failures.push({ id, reason: err });
            continue;
          }
          const lockWhy = lockedBlockReason(ctx, target);
          if (lockWhy) {
            const err = lockWhy;
            if (atomic) {
              return wrap(fail("WC_CANVAS_LOCKED", `组件 ${id}（${target.name}）${err}；已删除 ${removed.length} 件，其余 ${ids.length - removed.length} 件未处理（atomic=true）`));
            }
            failures.push({ id, reason: err });
            continue;
          }
          ctx.removeComponent(id);
          removed.push({ id, name: target.name });
        }

        return wrap({
          ok: true,
          data: {
            requestCount: ids.length,
            removedCount: removed.length,
            failureCount: failures.length,
            removed,
            failures,
            note: failures.length > 0
              ? `atomic=${atomic ? "true" : "false"}：${removed.length}/${ids.length} 成功，${failures.length} 件被拒或不存在`
              : `全部 ${removed.length} 件已删除（子孙组件随父级联删除）；撤销由用户 Ctrl+Z`,
          },
        });
      }

      case "component_duplicate": {
        const id = str(args, "id");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_duplicate 需要 {id}"));
        const target = ctx.getComponent(id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `组件 ${id} 不在当前活动视图里，未做任何克隆`));
        const cloned = ctx.duplicateComponent(id);
        if (!cloned) {
          return wrap(fail("WC_CANVAS_DUPLICATE_FAILED", `组件 ${id}（${target.name}）克隆失败（store 返回空）—— 未做任何改动`));
        }
        return wrap({
          ok: true,
          data: {
            sourceId: id,
            sourceName: target.name,
            cloned,
            note: "复用 store 原生 duplicateComponent：含全部子组件子树、根自动 +20/+20 偏移、入撤销栈，与编辑器右键「复制」完全同形；撤销由用户 Ctrl+Z",
          },
        });
      }

      case "editor_undo": {
        if (!ctx.isReady()) return wrap(fail("WC_CANVAS_NO_SCENE", "editor_undo 需要先加载场景"));
        if (!ctx.canUndo()) {
          return wrap({
            ok: true,
            data: { undone: false, reason: "history-bottom", canUndo: false, canRedo: ctx.canRedo(), note: "已到撤销栈底部，没有可撤销的操作（与编辑器 Ctrl+Z 在栈底时的行为一致）" },
          });
        }
        ctx.undo();
        return wrap({
          ok: true,
          data: { undone: true, canUndo: ctx.canUndo(), canRedo: ctx.canRedo(), note: "已撤销上一步（组件/图层/画布配置的快照级回退），与编辑器 Ctrl+Z 完全同形" },
        });
      }

      case "editor_redo": {
        if (!ctx.isReady()) return wrap(fail("WC_CANVAS_NO_SCENE", "editor_redo 需要先加载场景"));
        if (!ctx.canRedo()) {
          return wrap({
            ok: true,
            data: { redone: false, reason: "history-top", canUndo: ctx.canUndo(), canRedo: false, note: "已到重做栈顶，没有可重做的操作（与编辑器 Ctrl+Y 在栈顶时的行为一致）" },
          });
        }
        ctx.redo();
        return wrap({
          ok: true,
          data: { redone: true, canUndo: ctx.canUndo(), canRedo: ctx.canRedo(), note: "已重做被撤销的一步，与编辑器 Ctrl+Y 完全同形" },
        });
      }

      // ───── 刀 47D：图层写侧（AI 首次可自行搭建装配层级，无需删除重建） ─────
      case "layer_add": {
        const kindRaw = str(args, "kind") || "layer";
        if (!LAYER_KINDS.has(kindRaw as LayerKind)) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `layer_add 的 kind 只认 layer|group，收到 "${kindRaw}"（layer=参与渲染、可承载组件；group=仅用于图层面板组织，组件挂入后不参与渲染）—— 未创建任何东西`));
        }
        const kind = kindRaw as LayerKind;
        // 建层参数一次裁完（name/color 与 layer_update 同一把闸门，口径不许分叉）；带病不落笔
        for (const key of Object.keys(args)) {
          if (["kind", "name", "parentId", "color", "order"].includes(key)) continue;
          if (key === "type") {
            return wrap(fail("WC_CANVAS_BAD_ARGS", "layer_add 用 kind 选层身份（layer|group），不认 type —— 那个键是 layer_update 里的\"不可改身份\"警告位，未创建任何东西"));
          }
          if (DEAD_LAYER_KEYS[key]) {
            return wrap(fail("WC_CANVAS_BAD_ARGS", `layer_add 收到死键 ${key}：${DEAD_LAYER_KEYS[key]} —— 未创建任何东西`));
          }
          return wrap(fail("WC_CANVAS_BAD_ARGS", `layer_add 不认识参数 ${key}（只收 kind/name/parentId/color/order）—— 未创建任何东西`));
        }
        const gAdd = gateLayerPatch({
          ...(args.name !== undefined ? { name: args.name } : {}),
          ...(args.color !== undefined ? { color: args.color } : {}),
        });
        if (gAdd.droppedKeys.length > 0) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `layer_add 的 ${gAdd.droppedKeys[0].key} 不合格：${gAdd.droppedKeys[0].reason} —— 未创建任何东西`));
        }
        let addOrder: number | undefined;
        if (args.order !== undefined) {
          const n = typeof args.order === "number" ? args.order : Number(args.order);
          if (!Number.isFinite(n) || n < 0 || Math.round(n) !== n) {
            return wrap(fail("WC_CANVAS_BAD_ARGS", `layer_add 的 order 需要 ≥0 的整数，收到 ${JSON.stringify(args.order)} —— 未创建任何东西`));
          }
          addOrder = n;
        }
        const name = str(args, "name");
        const parentId = str(args, "parentId") || null;
        let parent: OpsLayer | undefined;
        if (parentId) {
          parent = ctx.layers().find((l) => l.id === parentId);
          if (!parent) return wrap(fail("WC_CANVAS_NOT_FOUND", `父层 ${parentId} 不在当前活动视图里 —— 未创建任何东西（layer_tree 不带参数可看全树）`));
          if (parent.locked) return wrap(fail("WC_CANVAS_LOCKED", `父层 ${parentId}（${parent.name}）被用户锁定，拒绝在其下创建子层`));
        }
        const created = ctx.addLayer(kind, name || null, parentId);
        if (!created) return wrap(fail("WC_CANVAS_LAYER_ADD_FAILED", "编辑器未创建该层（store 侧拒绝或返回空）—— 未做任何改动"));
        const warnings: OpsWarning[] = [];
        let writes = 1;
        // 建层即带 color / 落位 order：用已有 ctx 原语二次落笔（承载层零改动）。
        // 每一步都可能单独失败 —— 失败只许报"这半没写成"，不许把已建成的层说成整体失败或整体成功。
        if (gAdd.accepted.color) {
          if (ctx.updateLayer(created.id, { color: gAdd.accepted.color })) writes += 1;
          else warnings.push({ code: "color-not-applied", detail: `层已建成，但 color 二次写入未命中 —— 回包不含 color 即为事实，不应声称 color 写入成功` });
        }
        if (addOrder !== undefined) {
          if (ctx.moveLayer(created.id, parentId, addOrder)) writes += 1;
          else warnings.push({ code: "order-not-applied", detail: `层已建成，但落位 order=${addOrder} 未生效 —— 用 layer_move {layerId:"${created.id}", order:${addOrder}} 重试` });
        }
        if (parent && parent.type !== "group") {
          warnings.push({
            code: "parent-not-group",
            detail: `父节点「${parent.name}」是渲染层（type=layer）不是分组。画布仍会渲染它，但图层面板的组织语义以 group 为容器（面板的"新建分组/放入分组"都建 group）—— 请确认该组织形态符合预期后再继续`,
          });
        }
        if (writes > 1) {
          warnings.push({ code: "multi-write", detail: `本次是 ${writes} 次独立写入（建层/上色/落位各占一次撤销栈）—— 一次 Ctrl+Z 仅回退一步，整批回退使用 checkpoint_restore` });
        }
        const afterAdd = ctx.layers().find((l) => l.id === created.id) ?? created;
        return wrap({
          ok: true,
          data: {
            layer: layerBrief(afterAdd, 0),
            warnings,
            howToUse: addOrder !== undefined
              ? `新层按 order=${addOrder} 落位（同层其余成员由 store 重排）。往这层放组件：component_add {type, layerId:"${created.id}"}`
              : `新层已排在同层兄弟末尾（order 由 store 定）。要精确位置：layer_add/layer_move 都收 order（≥0 整数）。往这层放组件：component_add {type, layerId:"${created.id}"}`,
          },
        });
      }

      case "layer_update": {
        const id = str(args, "layerId");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "layer_update 需要 {layerId, name?, visible?, locked?, opacity?, color?(#hex)}（排序/换父级用 layer_move）"));
        const target = ctx.layers().find((l) => l.id === id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `图层 ${id} 不在当前活动视图里，未做任何改动`));
        const g = gateLayerPatch(args, { exclude: ["layerId"] });
        if (Object.keys(g.accepted).length === 0) {
          return wrap({
            ok: true,
            data: { layer: layerBrief(target), applied: [], droppedKeys: g.droppedKeys, warnings: [...g.warnings, { code: "no-op", detail: "没有可应用的改动，图层未变" }] },
          });
        }
        const unlocking = g.accepted.locked === false;
        if (target.locked && !unlocking) {
          return wrap(fail("WC_CANVAS_LOCKED", `图层 ${id}（${target.name}）被用户锁定，拒绝改动 —— 确需解锁请显式传 locked:false`));
        }
        if (!ctx.updateLayer(id, g.accepted)) return wrap(fail("WC_CANVAS_LAYER_UPDATE_FAILED", `图层 ${id} 更新失败（store 侧未命中）—— 本次未确认生效，请用 layer_tree 回读`));

        // 级联口径抄图层面板：面板的显隐/锁定对 group 会作用到整棵子树（layers.ts:142-149/162-169）。
        // 差别只在于面板是 toggle、这里是显式赋值 —— 显式赋值更稳定：AI 重试同一个值不会来回翻转。
        const cascadePatch: LayerPatch = {};
        if (typeof g.accepted.visible === "boolean") cascadePatch.visible = g.accepted.visible;
        if (typeof g.accepted.locked === "boolean") cascadePatch.locked = g.accepted.locked;
        const cascadedTo: string[] = [];
        if (target.type === "group" && Object.keys(cascadePatch).length > 0) {
          // 级联口径 = store 的 toggleLayerVisibility/Lock（只认 children 登记），一字不差地跟着它
          for (const did of layerChildSubtree(ctx.layers(), id)) {
            if (did === id) continue;
            if (ctx.updateLayer(did, cascadePatch)) cascadedTo.push(did);
          }
        }
        const after = ctx.layers().find((l) => l.id === id) ?? target;
        const count = ctx.listComponents().filter((c) => c.layerId === id).length;
        const warnings: OpsWarning[] = [...g.warnings];
        if (cascadedTo.length > 0) {
          warnings.push({
            code: "cascade",
            detail: `分组的显隐/锁定按图层面板同规则作用到 ${cascadedTo.length} 个子层（cascadedTo 是实际改到的 id）。注意：这里是逐层写入，每层各占一次撤销栈 —— 一次 Ctrl+Z 仅回退一层，整组回退请使用 checkpoint_restore`,
          });
        }
        if (after.visible === false) {
          warnings.push({ code: "layer-hidden", detail: `该层当前隐藏：层内 ${count} 个组件在画布与发布产物里都不可见。这是显隐设计，不是丢件` });
        }
        return wrap({ ok: true, data: { layer: layerBrief(after, count), applied: Object.keys(g.accepted), droppedKeys: g.droppedKeys, cascadedTo, warnings } });
      }

      case "layer_move": {
        const id = str(args, "layerId");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "layer_move 需要 {layerId, parentId?, order?}；parentId 传 null/空串 = 移到根层，省略 = 不动父级（纯排序）"));
        const layers = ctx.layers();
        const target = layers.find((l) => l.id === id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `图层 ${id} 不在当前活动视图里，未做任何移动`));
        if (target.locked) return wrap(fail("WC_CANVAS_LOCKED", `图层 ${id}（${target.name}）被用户锁定，拒绝移动`));
        const hasParentArg = args.parentId !== undefined;
        const parentRaw = hasParentArg ? (typeof args.parentId === "string" ? args.parentId.trim() : args.parentId) : target.parentId ?? null;
        const parentId: string | null = hasParentArg ? (parentRaw === null || parentRaw === "" ? null : String(parentRaw)) : (target.parentId ?? null);
        const reparent = parentId !== (target.parentId ?? null);

        if (hasParentArg && reparent && target.isDefault) {
          return wrap(fail("WC_CANVAS_DEFAULT_LAYER", `默认图层（${target.name}）不许换父级：编辑器在切视图/删层后靠它兜底 activeLayerId，挂进分组会让兜底逻辑找不到它。纯排序（只传 order）是允许的`));
        }
        if (parentId) {
          const parent = layers.find((l) => l.id === parentId);
          if (!parent) return wrap(fail("WC_CANVAS_NOT_FOUND", `目标父层 ${parentId} 不存在，未做任何移动`));
          if (parent.locked) return wrap(fail("WC_CANVAS_LOCKED", `目标父层 ${parentId}（${parent.name}）被锁定，拒绝向其内部移动`));
          if (layerSubtreeIds(layers, id).includes(parentId)) {
            return wrap(fail("WC_CANVAS_CYCLE", `不能把「${target.name}」放进它自己的子层 ${parentId}：会形成父子环，那棵子树从任何根都到不了（layer_tree 会把它报成 orphanLayers=unreachable_parent_chain）。整批未改动`));
          }
        }
        let order: number | undefined;
        if (args.order !== undefined) {
          const n = typeof args.order === "number" ? args.order : Number(args.order);
          if (!Number.isFinite(n) || n < 0) return wrap(fail("WC_CANVAS_BAD_ARGS", `layer_move 的 order 需要 ≥0 的整数，收到 ${JSON.stringify(args.order)} —— 未做任何移动`));
          order = Math.round(n);
        }
        // from* 必须在执行前复制为标量：若宿主把 store 里的活对象直接递出来（本仓库的 host 是拷贝，
        // 但契约不该依赖实现细节），写完再读 target 会读到"改动后"的值，回包就成了 from==to 的假账。
        const fromParentId = target.parentId ?? null;
        const fromOrder = target.order;
        const ok = ctx.moveLayer(id, parentId, order);
        if (!ok) return wrap(fail("WC_CANVAS_LAYER_MOVE_FAILED", `图层 ${id} 移动失败（store 侧未命中）—— 请用 layer_tree 回读现状`));
        const after = ctx.layers().find((l) => l.id === id);
        if (!after) return wrap(fail("WC_CANVAS_LAYER_MOVE_FAILED", `已发出移动，但回读时图层 ${id} 不见了 —— 立刻 layer_tree 复核，不应声称成功`));
        const warnings: OpsWarning[] = [];
        if (parentId) {
          const parentAfter = ctx.layers().find((l) => l.id === parentId);
          if (parentAfter && !(parentAfter.children ?? []).includes(id)) {
            warnings.push({ code: "children-not-registered", detail: `父层「${parentAfter.name}」的 children 里没登记本层（渲染按 parentId 仍正确，但图层面板可能不同步显示）—— 已如实上报，不应声称层级一致` });
          }
        }
        if (after.visible === false) warnings.push({ code: "layer-hidden", detail: "移动后该层仍是隐藏态：内容不会出现在画布与产物里" });
        return wrap({
          ok: true,
          data: {
            layer: layerBrief(after, ctx.listComponents().filter((c) => c.layerId === id).length),
            moved: { fromParentId, toParentId: parentId, fromOrder, toOrder: after.order },
            droppedKeys: [],
            warnings,
          },
        });
      }

      case "layer_remove": {
        const id = str(args, "layerId");
        if (!id) return wrap(fail("WC_CANVAS_BAD_ARGS", "layer_remove 需要 {layerId, confirm?}"));
        const layers = ctx.layers();
        const target = layers.find((l) => l.id === id);
        if (!target) return wrap(fail("WC_CANVAS_NOT_FOUND", `图层 ${id} 不在当前活动视图里，未删除任何东西`));
        // store 侧对默认层是静默 return（layers.ts:53）—— 静默失败 = 谎报成功，所以在这里挡并说清原因
        if (target.isDefault) return wrap(fail("WC_CANVAS_DEFAULT_LAYER", `默认图层（${target.name}）不许删除：它是 activeLayerId 的兜底，编辑器图层面板同样不给删。要清空内容请逐件 component_remove`));
        if (target.locked) return wrap(fail("WC_CANVAS_LOCKED", `图层 ${id}（${target.name}）被用户锁定，拒绝删除`));
        // 破坏性账目一律按 store 真正会删的集合算（children 登记口径），不按双向并集：
        // 多报一个"以为被删了"的组件，比少报更坏 —— 它会让 AI 向用户描述一个不存在的现场。
        const willDelete = layerChildSubtree(layers, id);
        const doomed = ctx.listComponents().filter((c) => willDelete.includes(c.layerId));
        // 只靠 parentId 挂上来、children 却没登记的层：store 不会删它们，它们会变成孤层。这是数据病，如实分账
        const detachedOnly = layerSubtreeIds(layers, id).filter((x) => !willDelete.includes(x));
        if (layers.length <= willDelete.length) {
          return wrap(fail("WC_CANVAS_LAST_LAYER", `这是当前视图的最后一层（连同其子层共 ${willDelete.length}/${layers.length} 个），删了就没有能放东西的地方了 —— 拒绝`));
        }
        if (doomed.length > 0 && args.confirm !== true) {
          return wrap(fail(
            "WC_CANVAS_LAYER_NOT_EMPTY",
            `图层「${target.name}」连同 ${willDelete.length - 1} 个子层里装着 ${doomed.length} 个组件，删除会连带删掉它们（store 的级联语义，撤不撤得回见下）。` +
              `只有用户明确要求删这一层时才带 confirm:true 重来一次；否则先把组件挪走（component_move_to_layer）`,
          ));
        }
        if (!ctx.removeLayer(id)) return wrap(fail("WC_CANVAS_LAYER_REMOVE_FAILED", `图层 ${id} 删除失败（store 侧未命中或被拒）—— 请用 layer_tree 回读现状`));
        const remaining = ctx.layers();
        const stranded = ctx.listComponents().filter((c) => !remaining.some((l) => l.id === c.layerId));
        const orphaned = remaining.filter((l) => l.parentId && !remaining.some((p) => p.id === l.parentId));
        const warnings: OpsWarning[] = [];
        if (stranded.length > 0) {
            warnings.push({ code: "stranded-components", detail: `删完回读：${stranded.length} 个组件的 layerId 指不到任何层（画布上不可见）—— 这些组件本来就已断链，不是本次删除导致（被连带删除的列在 removedComponentIds 里）。逐个 component_get 确认归属，再用 component_move_to_layer 恢复：${stranded.map((c) => c.id).join("/")}` });
        }
        if (detachedOnly.length > 0 || orphaned.length > 0) {
          warnings.push({ code: "broken-parent-links", detail: `有 ${orphaned.length} 个层只靠 parentId 挂在被删层上、children 里没登记（${orphaned.map((l) => l.id).join("/")}）：store 的级联不认它们，于是它们成了孤层。这是场景本身的层级数据病，layer_tree 会报 orphanLayers=parent_missing` });
        }
        warnings.push({ code: "cascade-deleted", detail: `已删 ${willDelete.length} 个层 / ${doomed.length} 个组件；图层与组件都在编辑器 undo 快照范围内，Ctrl+Z 可回，但整批装配里请改用 checkpoint_restore` });
        return wrap({
          ok: true,
          data: {
            removed: id,
            removedLayerIds: willDelete,
            removedComponentIds: doomed.map((c) => c.id),
            layerTotal: remaining.length,
            componentTotal: ctx.listComponents().length,
            warnings,
          },
        });
      }

      case "component_move_to_layer": {
        /* 刀 62：`{componentId}` 与 `{componentIds:[…]}` 走同一条裁决链 —— 单件只是 N=1 的特例，
         * 两套代码迟早漂成两套事实。目标层三条闸提到最前是本轮刻意的顺序调整：批量必须先证明
         * "目的地存在且能装东西"再做逐件预检。新旧顺序只在"组件锁了 + 目的地也是坏的"这种双错场景
         * 下报错先说哪一个，两条都是零副作用拒收，不改判据。 */
        const layerId = str(args, "layerId");
        const parsed = normalizeMoveIds(args);
        if (parsed.error) return wrap(fail("WC_CANVAS_BAD_ARGS", parsed.error));
        if (!layerId) return wrap(fail("WC_CANVAS_BAD_ARGS", "component_move_to_layer 需要 {componentId, layerId} 或 {componentIds:[…], layerId}"));
        if (parsed.ids.length > MOVE_BATCH_MAX) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `一次最多迁移 ${MOVE_BATCH_MAX} 件（去重后收到 ${parsed.ids.length} 件）—— 请分批执行，每批的逐件明细均可见`));
        }
        const layer = ctx.layers().find((l) => l.id === layerId);
        if (!layer) return wrap(fail("WC_CANVAS_NOT_FOUND", `图层 ${layerId} 不在当前活动视图里，未做任何移动（layer_tree 可看有哪些层）`));
        if (layer.type !== "layer") {
          return wrap(fail(
            "WC_CANVAS_NOT_RENDER_LAYER",
            `${layerId}（${layer.name}）是分组（type=group）：画布只渲染 type=layer 的节点（useCanvasScene 的筛选），组件挂入分组等同于从画布上消失。请迁移到具体图层`,
          ));
        }
        if (layer.locked) return wrap(fail("WC_CANVAS_LOCKED", `目标图层 ${layerId}（${layer.name}）被锁定，拒绝往它里面放组件`));

        // 预检：整批零副作用。批量挪层最坏的失败形态是"前 20 件挪完了才发现第 21 件不存在" ——
        // 那 20 件的回撤要靠 Ctrl+Z 按 20 次，所以宁可整批退回让 AI 把清单改对。
        const missing: string[] = [];
        const lockedComps: string[] = [];
        const beforeById = new Map<string, OpsComponent>();
        for (const id of parsed.ids) {
          const c = ctx.getComponent(id);
          if (!c) missing.push(id);
          else if (c.locked === true) lockedComps.push(`${id}（${c.name}）`);
          else beforeById.set(id, c);
        }
        if (missing.length > 0 || lockedComps.length > 0) {
          const bits: string[] = [];
          if (missing.length > 0) bits.push(`不在当前活动视图里：${missing.join("/")}`);
          if (lockedComps.length > 0) bits.push(`被用户锁定：${lockedComps.join("/")}`);
          return wrap(fail(
            missing.length > 0 ? "WC_CANVAS_NOT_FOUND" : "WC_CANVAS_LOCKED",
            `component_move_to_layer 整批未挪动任何一个组件（零改动）—— ${bits.join("；")}。把这几件从清单里去掉再发一次（component_list / layer_tree 可核对 id）`,
          ));
        }

        const rows: Array<{ componentId: string; name: string; fromLayerId: string | null; toLayerId: string | null; landed: boolean }> = [];
        const noopIds: string[] = [];
        const notApplied: string[] = [];
        for (const id of parsed.ids) {
          const before = beforeById.get(id)!;
          const fromLayerId = before.layerId ?? null;
          ctx.moveComponentToLayer(id, layerId);
          const after = ctx.getComponent(id);
          const landed = Boolean(after) && after!.layerId === layerId;
          if (!landed) notApplied.push(id);
          else if (fromLayerId === layerId) noopIds.push(id);
          rows.push({ componentId: id, name: before.name, fromLayerId, toLayerId: after ? after.layerId : null, landed });
        }
        // 子组件的落位账**必须等整批写完再算**：写在循环里会把"排在后面、马上也要被挪走"的子件
        // 误报成遗孤（第五十三轮第一版就撞了这个，是测试抓出来的）。
        // 2026-11 起 store 的 moveComponentToLayer 已改为**连带整棵子树**，所以这里
        // 期望是「零遗留」；真检出来说明 store 侧语义又变了，必须报出来而不是放过。
        const landedIds = new Set(rows.filter((r) => r.landed).map((r) => r.componentId));
        const leftBehind: string[] = [];
        const childrenMoved: string[] = [];
        const byId = new Map(ctx.listComponents().map((c) => [c.id, c]));
        for (const row of rows) {
          if (!row.landed) continue;
          const landedComp = ctx.getComponent(row.componentId);
          for (const cid of landedComp?.children ?? []) {
            const kid = ctx.getComponent(cid);
            if (!kid) continue;
            if (kid.layerId !== layerId) {
              if (!leftBehind.includes(cid)) leftBehind.push(cid);
            } else if (!landedIds.has(cid) && !childrenMoved.includes(cid)) {
              // 连带落位的子件：它自己不在本批清单里，是 store 跟着父件一起挪的
              childrenMoved.push(cid);
            }
          }
        }
        // 子孙（不止一层）也算连带：store 连带的是整棵子树，这里按祖先链补齐计数
        for (const c of ctx.listComponents()) {
          if (landedIds.has(c.id) || childrenMoved.includes(c.id)) continue;
          if (c.layerId !== layerId) continue;
          let pid = c.parentId ?? null;
          let hits = false;
          while (pid) {
            if (landedIds.has(pid)) { hits = true; break; }
            pid = byId.get(pid)?.parentId ?? null;
          }
          if (hits) childrenMoved.push(c.id);
        }
        const targetAfter = ctx.layers().find((l) => l.id === layerId) ?? layer;
        const landedCount = rows.filter((r) => r.landed).length;
        const warnings: OpsWarning[] = [];
        if (notApplied.length > 0) {
          warnings.push({ code: "readback-mismatch", detail: `${notApplied.length} 件已发出挪层但回读 layerId 仍不是 ${layerId}：${idSample(notApplied)} —— 以回读为准，不应声称成功` });
        }
        if (noopIds.length > 0) {
          warnings.push({ code: "no-op", detail: `${noopIds.length} 件本来就在「${targetAfter.name}」：${idSample(noopIds)}（写入仍照发，所以撤销栈各占一格，但画布未改动）` });
        }
        if (leftBehind.length > 0) {
          warnings.push({ code: "children-left-behind", detail: `store 的 moveComponentToLayer 已改为连带整棵子树（父子必须同层：子件随父渲染，且 removeLayer 是按 layerId 连带删组件的，子件留在旧层会被删层时一起删掉），但此处仍有 ${leftBehind.length} 个子组件未随之迁移：${idSample(leftBehind)} —— 说明 store 侧语义已变化。补救方式：将这些子组件 id 一并列进 componentIds` });
        }
        if (childrenMoved.length > 0) {
          warnings.push({ code: "children-moved-along", detail: `已连带迁移 ${childrenMoved.length} 个子组件至「${targetAfter.name}」（它们不在你给的清单里，是 store 随父组件一并迁移的）：${idSample(childrenMoved)}` });
        }
        if (targetAfter.visible === false) warnings.push({ code: "layer-hidden", detail: `目标层「${targetAfter.name}」当前隐藏：迁入的组件在画布与产物里均不可见` });
        if (landedCount > 1) {
          warnings.push({ code: "multi-write", detail: `本次共 ${landedCount} 次独立写入：每次各占一格编辑器撤销栈（Ctrl+Z 需按相同次数才能完整回退）。跨页装配请使用 checkpoint_save / checkpoint_restore 保障回退` });
        }
        if (parsed.dupes > 0) warnings.push({ code: "duplicate-ids", detail: `清单里有 ${parsed.dupes} 个重复 id，已去重后执行（不会重复写）` });

        // 回包形状跟着**调用形态**走，不跟着件数走：AI 发的是清单就去吃 moved[]，
        // 发的是单个 componentId 就吃刀 47D 那个形状（去重后只剩 1 件也不许换形状，
        // 换形会让它上一轮写的解析代码在下一轮突然读空）。
        if (args.componentIds === undefined) {
          // 单件回包形状与刀 47D 保持一字不动：AI 的历史缓存与既有语义锁都吃这个形状
          const one = rows[0];
          const readback = ctx.getComponent(one.componentId) ?? beforeById.get(one.componentId)!;
          if (!one.landed) {
            return wrap({
              ok: true,
              data: {
                component: brief(readback, false),
                moved: false,
                warnings: [{ code: "readback-mismatch", detail: `已发出挪层但回读 layerId=${readback.layerId ?? "?"} 不是 ${layerId} —— 以回读为准，不应声称成功` }],
              },
            });
          }
          return wrap({
            ok: true,
            data: {
              component: brief(readback, false),
              moved: { fromLayerId: one.fromLayerId, toLayerId: layerId, toLayerName: targetAfter.name },
              droppedKeys: [],
              warnings,
            },
          });
        }

        return wrap({
          ok: true,
          data: {
            movedCount: landedCount,
            requestedCount: rows.length,
            moved: rows,
            target: layerBrief(targetAfter, ctx.listComponents().filter((c) => c.layerId === layerId).length),
            droppedKeys: [],
            warnings,
          },
        });
      }

      case "component_align": {
        /* 刀 64（第五十五轮）· 批量几何：等宽 / 等间距 / 对齐一排。
         * 四条刻意的裁决，改之前先读：
         * ① 同轴的对齐与等间距**互斥**（align:left 与 distribute:x 两个意图互相抵消）→ 整批拒收，
         *    不猜哪个优先；② 落笔只用 mergeTransform（= updateComponentTransform，与用户拖动同一条链），
         *    不在裁决器里开第二条写几何的路；③ 全批预检不过 = 零改动，不出现"前 20 件齐了第 21 件不存在"；
         * ④ 写完逐件回读 —— applied 不是承诺，从 store 读回来的才是账。 */
        // str() 缺键回空串：必须归一成 undefined，否则 applied 里会回出 sizeRef:"" 这种
        // "我用了 max 但告诉你我用了空"的假账（第一版就是被 sizeRef 断言抓出来的）
        const align = str(args, "align") || undefined;
        const distribute = str(args, "distribute") || undefined;
        const equalSize = str(args, "equalSize") || undefined;
        const sizeRefRaw = str(args, "sizeRef") || undefined;

        const rawIds = args.componentIds;
        if (!Array.isArray(rawIds) || rawIds.length === 0) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_align 需要 {componentIds:[…], align?|distribute?|equalSize?}（对齐一件没有意义，至少 2 件）"));
        }
        const badItem = rawIds.find((x) => typeof x !== "string" || x.trim() === "");
        if (badItem !== undefined) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `componentIds 里混进了非字符串/空项：${JSON.stringify(badItem)} —— 已整批拒收，不做猜测性修正`));
        }
        const ids = [...new Set((rawIds as string[]).map((s) => s.trim()))];
        const dupes = rawIds.length - ids.length;
        if (ids.length < 2) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `component_align 至少 2 件（去重后只剩 ${ids.length} 件）—— 单件请直接 component_update 写坐标`));
        }
        if (ids.length > ALIGN_BATCH_MAX) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `一次最多对齐 ${ALIGN_BATCH_MAX} 件（去重后收到 ${ids.length} 件）—— 请分批执行，每批的逐件明细均可见`));
        }
        /* 值闸门先由谓词产出**窄类型**的局部量，再判"给了但不合法"。
         * 上一版是 `if (align && !isAlignEdge(align)) return` + 下游 `align as AlignEdge`：能编过，
         * 但闸门与类型各说一套 —— 以后谁把那条 return 删了，编译器一声不吭。改成下面这样，
         * 谓词就是类型的唯一来源（本轮 tsc 的 TS2345 即由此暴露，不得省略该谓词）。 */
        const edge = isAlignEdge(align) ? align : undefined;
        const axis = distribute === "x" || distribute === "y" ? distribute : undefined;
        const sizeMode = equalSize === "width" || equalSize === "height" || equalSize === "both" ? equalSize : undefined;
        const sizeRefOpt = isAlignSizeRef(sizeRefRaw) ? sizeRefRaw : undefined;
        // 先判"给了 gap 却没给轴向"：这比"三个关系都没给"更常见（AI 想等间距但忘了写 distribute），
        // 报在后面的"至少其一"会把人引到错方向 —— 错误信息的第一价值是让人少改一处
        if (args.gap !== undefined && !axis) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "gap 只在 distribute(x|y) 时有意义（请同时给 distribute，或去掉 gap）—— 未做任何改动"));
        }
        // 顺序即判据：**先判"给了但不合法"，再判"一个都没给"**。
        // 反过来写会把 align:"middle" 这种拼错的值报成"你没说要干什么"，AI 会补一个参数而不是改那个值
        // （本轮被自己的用例打回来第二次 —— 错误信息把模型往错方向引，比报错更贵）。
        if (align !== undefined && !edge) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `align="${align}" 不在词表：left|hcenter|right|top|vcenter|bottom（未做任何改动）`));
        }
        if (distribute !== undefined && !axis) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `distribute="${distribute}" 只认 x 或 y（未做任何改动）`));
        }
        if (equalSize !== undefined && !sizeMode) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `equalSize="${equalSize}" 只认 width|height|both（未做任何改动）`));
        }
        if (sizeRefRaw !== undefined && !sizeRefOpt) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `sizeRef="${sizeRefRaw}" 只认 max|min|first（未做任何改动）`));
        }
        if (!edge && !axis && !sizeMode) {
          return wrap(fail("WC_CANVAS_BAD_ARGS", "component_align 需要 align(left|hcenter|right|top|vcenter|bottom) / distribute(x|y) / equalSize(width|height|both) 至少其一（未做任何改动）"));
        }
        let gap: number | undefined;
        if (args.gap !== undefined) {
          const g = args.gap;
          if (typeof g !== "number" || !Number.isFinite(g) || g < 0) {
            return wrap(fail("WC_CANVAS_BAD_ARGS", `gap 需要 ≥0 的有限数值（收到 ${JSON.stringify(g)}）—— 未做任何改动`));
          }
          gap = g;
        }
        if (edge && axis && alignAxis(edge) === axis) {
          return wrap(fail(
            "WC_CANVAS_BAD_ARGS",
            `align:"${edge}" 与 distribute:"${axis}" 在 ${axis} 轴上互相抵消（对齐会使组件集中到同一位置，等间距又会将其分散）。分两次调用：先 align 再 distribute（未做任何改动）`,
          ));
        }

        // 预检：与批量挪层同一口径 —— 整批零副作用。两种病不混码，AI 才知道该删 id 还是该解锁。
        const missing: string[] = [];
        const lockedComps: string[] = [];
        const beforeById = new Map<string, OpsComponent>();
        for (const id of ids) {
          const c = ctx.getComponent(id);
          if (!c) missing.push(id);
          else if (c.locked === true) lockedComps.push(`${id}（${c.name}）`);
          else beforeById.set(id, c);
        }
        if (missing.length > 0 || lockedComps.length > 0) {
          const bits: string[] = [];
          if (missing.length > 0) bits.push(`不在当前活动视图里：${missing.join("/")}`);
          if (lockedComps.length > 0) bits.push(`被用户锁定：${lockedComps.join("/")}`);
          return wrap(fail(
            missing.length > 0 ? "WC_CANVAS_NOT_FOUND" : "WC_CANVAS_LOCKED",
            `component_align 整批未对齐任何一个组件（零改动）—— ${bits.join("；")}。把这几件从清单里去掉再发一次（component_list 可核对 id；锁定的组件是用户明确要求不可改动的，绕过锁定违背用户意图）`,
          ));
        }

        const ordered = ids.map((id) => beforeById.get(id)!);

        /* ── 断点基准（P2-4）────────────────────────────────────────────────
         * 编辑器停在 tablet/mobile 时，store 的 updateComponentTransform 写的是
         * responsiveOverrides[bp].transform，**桌面 transform 一字未动**。
         * 若还用**桌面几何**计算对齐目标，等于将"桌面对齐后的坐标"写入断点覆盖 ——
         * 断点布局被打乱（卡片跳到桌面位置），而回包 bounds 又从桌面 transform 读，
         * 于是 before===after，一本"什么都没动"的假账。
         *
         * 修法：断点非 desktop 时，按**该断点的有效几何**（基线 + 覆盖，与编辑器画布
         * 同规则）算目标，再把整份覆盖差异写回该断点。
         * 覆盖语义是"与基线不同的值" ⇒ 差异必须对比**基线**而不是对比有效值。
         *
         * P2-9：基准可以由 `breakpoint` 参数**显式指定**（缺省才跟随编辑器当前断点）。
         * 外部 Agent 看不见编辑器断点 —— 没有这个参数，它在用户停在 tablet 时
         * 既改不了桌面基线、也说不清自己写到了哪里。 */
        const bpArg = str(args, "breakpoint");
        if (bpArg && bpArg !== "desktop" && bpArg !== "tablet" && bpArg !== "mobile") {
          return wrap(fail("WC_CANVAS_BAD_ARGS", `breakpoint="${bpArg}" 不在词表：desktop|tablet|mobile（未做任何改动）`));
        }
        const editorBp = editorBreakpoint(ctx);
        const bp = (bpArg || (editorBp === "tablet" || editorBp === "mobile" ? editorBp : "desktop")) as
          | "desktop"
          | "tablet"
          | "mobile";
        /** 断点下的有效矩形（基线 + 该断点覆盖）。规则与 src/types/editor.ts 的 getEffectiveTransform 同源，
         *  但**故意不在本文件 import 编辑器类型**（本模块零编辑器运行时依赖）。
         *  同形由 src/canvasops/__tests__/executor.test.ts 的「两端同形」用例锁住。 */
        const effectiveOf = (c: OpsComponent): OpsRect => {
          const ov = bp !== "desktop" ? (c.responsiveOverrides?.[bp]?.transform as Record<string, unknown> | undefined) : undefined;
          const pick = (k: "x" | "y" | "width" | "height"): number =>
            typeof ov?.[k] === "number" ? (ov[k] as number) : c.transform[k];
          return { x: pick("x"), y: pick("y"), width: pick("width"), height: pick("height") };
        };
        const srcRects = ordered.map((c) => effectiveOf(c));

        const calc = computeAlignTargets(srcRects, {
          align: edge,
          distribute: axis,
          equalSize: sizeMode,
          sizeRef: sizeRefOpt,
          gap,
        });

        // 只写"真的变了"的键：只对齐一排时不得额外将 width 重写为同一个值（那会挤掉内容、
        // 还会让回包里的 changed 变成一堆无关键，AI 下一轮读不出到底改了什么）。
        const changedIdx: number[] = [];
        ordered.forEach((_c, i) => {
          const t = calc.targets[i];
          const diffs = (["x", "y", "width", "height"] as const).filter((k) => srcRects[i][k] !== t[k]);
          if (diffs.length > 0) changedIdx.push(i);
        });

        const warnings: OpsWarning[] = calc.issues.map((i) => ({ code: i.code, detail: i.detail }));
        if (dupes > 0) warnings.push({ code: "duplicate-ids", detail: `清单里有 ${dupes} 个重复 id，已去重后执行（不会重复写）` });

        if (bp !== "desktop") {
          warnings.push({
            code: "breakpoint-overrides",
            detail: `本次对齐按 **${bp}** 基准的有效几何（基线 + ${bp} 覆盖）算目标并写进 responsiveOverrides[${bp}]，**桌面坐标一字未动**（这是所见即所得，不是 bug）。要改桌面版请传 breakpoint:"desktop"`,
          });
        }
        const rotated = ordered.filter((c) => typeof c.transform.rotation === "number" && c.transform.rotation !== 0).map((c) => c.id);
        if (rotated.length > 0) {
          warnings.push({ code: "rotation-unaccounted", detail: `${rotated.length} 件带旋转：${idSample(rotated)}。本动作按**存储矩形**（x/y/width/height）计算，旋转件的视觉包围盒更大 —— 存储值一致、屏幕视觉可能仍不对齐。这是画布的渲染事实，并非未对齐` });
        }

        // 全批无任何变化 → 不建立撤销边界、不写入（否则会向用户撤销栈写入一格空记录）
        if (changedIdx.length === 0) {
          warnings.push({ code: "no-op", detail: `${ids.length} 件已经就是这个形状了：本次未写入任何东西，撤销栈也没动` });
          return wrap({
            ok: true,
            data: {
              requestedCount: ids.length,
              movedCount: 0,
              changedCount: 0,
              applied: calc.applied,
              moved: [],
              unchanged: ids,
              undo: { boundaryPushed: false, ctrlZPresses: 0, why: "零改动 → 没立撤销边界，用户的 Ctrl+Z 历史一字未动" },
              droppedKeys: [],
              warnings,
            },
          });
        }

        // 执行前建立撤销边界：此调用将 before 固定为"对齐之前"（理由见 OpsCtx.pushHistoryBoundary 注释）
        ctx.pushHistoryBoundary(`component_align ${changedIdx.length} 件`);

        const rows = changedIdx.map((i) => {
          const before = ordered[i];
          const to = calc.targets[i];
          const patch: Partial<OpsRect> = {};
          for (const k of ["x", "y", "width", "height"] as const) {
            if (srcRects[i][k] !== to[k]) patch[k] = to[k];
          }
          if (bp !== "desktop") {
            // 断点：整包写该断点的覆盖。覆盖语义是"与基线不同的值" ⇒ 差异对比**基线**。
            // 传空对象 = 该断点不再有 transform 覆盖（patchComponentTransformOverride 的整包语义）。
            const diff: Record<string, number> = {};
            for (const k of ["x", "y", "width", "height"] as const) {
              if (to[k] !== before.transform[k]) diff[k] = to[k];
            }
            ctx.patchComponentTransformOverride(before.id, bp, diff);
          } else {
            // 桌面基准：显式传 "desktop" ⇒ 无论编辑器当前停在哪个断点，都写基线 transform
            // （省略 bp 时 mergeTransform 的落点由 store 的 activeBreakpoint 决定，会写错地方）。
            ctx.mergeTransform(before.id, patch, "desktop");
          }
          const after = ctx.getComponent(before.id);
          const afterRect = after ? effectiveOf(after) : null;
          const landed = Boolean(afterRect) && (["x", "y", "width", "height"] as const).every((k) => afterRect![k] === to[k]);
          return {
            componentId: before.id,
            name: before.name,
            from: { ...srcRects[i] },
            to,
            changed: Object.keys(patch),
            landed,
          };
        });

        const notApplied = rows.filter((r) => !r.landed).map((r) => r.componentId);
        if (notApplied.length > 0) {
          warnings.push({ code: "readback-mismatch", detail: `${notApplied.length} 件已发出几何写入但回读与目标不符：${idSample(notApplied)} —— 以回读为准，不应声称对齐完成` });
        }
        const changedIds = new Set(changedIdx.map((i) => ids[i]));
        const unchangedIds = ids.filter((id) => !changedIds.has(id));
        if (unchangedIds.length > 0) {
          warnings.push({ code: "no-op", detail: `${unchangedIds.length} 件本来就在目标位置：${idSample(unchangedIds)}（未写入，撤销栈也没占格）` });
        }

        // 画布越界：AI 可从 overview 获知画布尺寸，但计算等间距后未必复核。此步骤代为复核。
        // 断点下画布宽度不同（tablet 768 / mobile 393）⇒ 用该断点的画布宽；断点画布高度按内容自适应，
        // 无固定值可判 ⇒ 断点下只判横向，纵向如实标注"未判"（不确定的数值不得写入告警）。
        if (bp !== "desktop") {
          const bpW = BREAKPOINT_CANVAS_WIDTH[bp];
          const outsideX = rows.filter((r) => r.to.x < 0 || r.to.x + r.to.width > bpW);
          if (outsideX.length > 0) {
            warnings.push({
              code: "beyond-canvas",
              detail: `${outsideX.length} 件在 ${bp} 断点下横向越出画布（该断点画布宽 ${bpW}）：${outsideX.map((r) => `${r.componentId}(${r.to.x},${r.to.y},${r.to.width}×${r.to.height})`).join(" ")} —— 画布外不报错但发布产物里可能看不见（断点画布高度按内容自适应，纵向越界本次未判）`,
            });
          }
        } else {
          const cw = (ctx.canvasConfig() as Record<string, unknown>)?.width;
          const chh = (ctx.canvasConfig() as Record<string, unknown>)?.height;
          if (typeof cw === "number" && typeof chh === "number") {
            const outside = rows.filter((r) => r.to.x < 0 || r.to.y < 0 || r.to.x + r.to.width > cw || r.to.y + r.to.height > chh);
            if (outside.length > 0) {
              warnings.push({ code: "beyond-canvas", detail: `${outside.length} 件对齐后越出画布（${cw}×${chh}）：${outside.map((r) => `${r.componentId}(${r.to.x},${r.to.y},${r.to.width}×${r.to.height})`).join(" ")} —— 画布外不报错但发布产物里可能看不见` });
            }
          }
        }

        // 撤销账目需说明"按压次数"：本动作建立 1 个真实边界，但编辑器的 transform 去抖 400ms 后
        // 还会再推一格 before==after 的空栈（components.ts:176-180 既有行为）⇒ 实际要按两次。
        warnings.push({ code: "undo-boundary", detail: `本批 ${changedIdx.length} 件的几何改动共用**一个**撤销边界：第 1 次 Ctrl+Z 无可见变化（那是 updateComponentTransform 去抖自带的空栈，既有行为、本动作不掩盖），第 2 次整批退回对齐之前。整页装配的回退仍首选 checkpoint_restore` });

        // 跨度账从**回读后的真态**算，不从 calc.targets 算：期望值不等于画布上的真值（真值才是要汇报的那个）。
        // 断点下读的是有效几何（基线 + 覆盖）—— 否则会报出 before===after 的假账。
        const afterRects = ids
          .map((id) => {
            const c = ctx.getComponent(id);
            return c ? effectiveOf(c) : undefined;
          })
          .filter((r): r is OpsRect => Boolean(r));
        const bounds = {
          before: { x: spanOf(srcRects, "x"), y: spanOf(srcRects, "y") },
          after: { x: spanOf(afterRects, "x"), y: spanOf(afterRects, "y") },
          /** 这组跨度是按哪个基准算的（desktop = 桌面基线几何；tablet/mobile = 该断点的有效几何） */
          basis: bp,
        };
        return wrap({
          ok: true,
          data: {
            requestedCount: ids.length,
            movedCount: rows.filter((r) => r.landed).length,
            changedCount: changedIdx.length,
            applied: calc.applied,
            moved: rows,
            unchanged: unchangedIds,
            bounds,
            /** 本次对齐采用的基准断点（"desktop" / "tablet" / "mobile"） */
            breakpoint: bp,
            undo: { boundaryPushed: true, ctrlZPresses: 2 },
            droppedKeys: [],
            warnings,
          },
        });
      }

      // ───── P0 响应式断点（安全覆写，不碰 store）─────
      case "breakpoint_list": {
        return wrap({
          ok: true,
          data: {
            breakpoints: BREAKPOINTS.map((b) => ({
              id: b.id,
              label: b.label,
              icon: b.icon,
              canvasWidth: b.canvasWidth,
              minWidth: b.minWidth,
              maxWidth: (b as { maxWidth?: number }).maxWidth ?? null,
            })),
            note: "canvasops 提供安全覆写层（breakpoint_switch 只改 executor 内部写侧默认断点），不触碰 editorStore.setActiveBreakpoint——后者会改画布宽度并拉回超出基线的组件 x 坐标。",
          },
        });
      }

      case "breakpoint_get": {
        const override = getWriteSideBreakpoint();
        const storeBp = (ctx.sceneMeta() as Record<string, unknown>)?.activeBreakpoint as string | undefined;
        const effective = editorBreakpoint(ctx);
        return wrap({
          ok: true,
          data: {
            override: override ?? null,
            storeBreakpoint: storeBp ?? null,
            effective,
            note: override
              ? `当前由 canvasops breakpoint_switch "${override}" 覆写中；scene_open 会自动 reset 为 null`
              : `跟随编辑器 store 的 activeBreakpoint = ${effective}`,
          },
        });
      }

      case "breakpoint_switch": {
        const rawBp = args.breakpoint;
        if (rawBp !== "desktop" && rawBp !== "tablet" && rawBp !== "mobile") {
          return wrap(fail(
            "WC_BREAKPOINT_BAD_ARGS",
            `breakpoint_switch 必填 breakpoint ∈ {desktop, tablet, mobile}，收到 ${JSON.stringify(rawBp)}`,
          ));
        }
        const before = getWriteSideBreakpoint();
        setWriteSideBreakpoint(rawBp);
        return wrap({
          ok: true,
          data: {
            setTo: rawBp,
            previous: before ?? null,
            resetSceneOnOpen: true,
            effect: "所有未显式传 breakpoint 参数的几何写入（component_update.transform / component_align / component_style_set）将默认落到这个断点",
            safety: "⚠️ 只改 canvasops executor 内部状态，不动 store.activeBreakpoint —— 画布宽度和组件基线坐标完全不变",
          },
        });
      }

      default:
        return wrap(fail("WC_CANVAS_BAD_ACTION", `动作 ${action} 未实现`));
    }
  } catch (err) {
    return { requestId, ok: false, error: `WC_CANVAS_EXEC_FAIL: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * plan_apply —— 一次提交整张装配清单（刀 48）。
 *
 * 为什么必须有它：引擎 `max_iterations` 缺省 **10**，而一个真实页面动辄几十个区块 ——
 * 逐件调用无法完成整站装配，AI 会在第 10 轮被中断，用户得到的是不完整的页面。
 *
 * 三条语义（均为刻意设计，后续改动不得使其偏移）：
 * 1. **预检后再执行**：词表、禁用项、args 形状一次性校验完毕。低级拼错在执行前全部报出，
 *    绝不出现"跑到第 7 条才发现动作名写错、前 6 条已经落库"。
 * 2. **整批一个回滚点**：`atomic`（缺省 true）时任一硬失败 → 用 `ctx.rollback()` 回到执行前那一瞬间，
 *    回滚能力复用检查点的回放器（不新造机制）。软性问题（droppedKeys / warnings）不算失败：
 *    闸门按设计就该丢越界键，把它们当失败会让 AI 永远提交不成功。
 * 3. **以回读为准**：结束时回 `after`（真实的组件数/视图数），而不是"我发了多少条"。
 *
 * 禁止嵌套：`plan_apply` 自身、`checkpoint_*`（异步 DB，纯同步裁决器做不了）、`window_list`（Rust 应答）。
 */
export function executePlan(req: CanvasOpsRequest, ctx: OpsCtx): CanvasOpsReply {
  const requestId = req?.requestId;
  const args = asObject(req?.args);
  const rawOps = args.ops;

  if (!Array.isArray(rawOps) || rawOps.length === 0) {
    return { requestId, ok: false, error: "WC_CANVAS_BAD_ARGS: plan_apply 需要 {ops:[{action, args?}, ...]}，至少一条" };
  }
  if (rawOps.length > PLAN_MAX_OPS) {
    return {
      requestId,
      ok: false,
      error: `WC_CANVAS_PLAN_TOO_LARGE: ${rawOps.length} 条超单批上限 ${PLAN_MAX_OPS}，请分批提交（每批一个页面/一个区块组）`,
    };
  }

  // —— 预检：整批任何一条不合格均不得进入执行 ——
  const preErrors: string[] = [];
  const vocab = CANVAS_OPS_ACTION_LIST as readonly string[];
  rawOps.forEach((entry, i) => {
    const no = i + 1;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      preErrors.push(`第 ${no} 条必须是对象`);
      return;
    }
    const op = entry as Record<string, unknown>;
    const action = typeof op.action === "string" ? op.action.trim() : "";
    if (!action) {
      preErrors.push(`第 ${no} 条缺 action`);
      return;
    }
    if (!vocab.includes(action)) {
      preErrors.push(`第 ${no} 条动作 "${action}" 不在词表`);
      return;
    }
    if (PLAN_FORBIDDEN.has(action)) {
      preErrors.push(`第 ${no} 条 "${action}" 不允许出现在批量清单里（检查点/窗口自省/嵌套 plan/删层均须单独调用 —— 删层需让权限卡点名删除哪一层，并通过 confirm 闸门）`);
      return;
    }
    if (op.args !== undefined && (typeof op.args !== "object" || op.args === null || Array.isArray(op.args))) {
      preErrors.push(`第 ${no} 条 args 必须是对象`);
    }
  });
  if (preErrors.length > 0) {
    return { requestId, ok: false, error: `WC_CANVAS_PLAN_PRECHECK 整批未执行（零改动）：${preErrors.join("；")}` };
  }

  const atomic = args.atomic !== false;
  const before = ctx.captureRaw();
  const applied: Array<{ index: number; action: string }> = [];
  const failed: Array<{ index: number; action: string; error: string }> = [];
  const soft: Array<{ index: number; action: string; droppedKeys: unknown[]; warnings: unknown[] }> = [];

  for (let i = 0; i < rawOps.length; i += 1) {
    const op = rawOps[i] as Record<string, unknown>;
    const action = (op.action as string).trim();
    const single = executeCanvasOps({ requestId, action, args: (op.args as Record<string, unknown>) ?? {} }, ctx);
    if (!single.ok) {
      const detail = single.error ?? "未知失败";
      failed.push({ index: i, action, error: detail });
      if (atomic) {
        // 硬失败 + 原子模式 → 整批退回执行前。回滚本身失败必须说出口，绝不假装回滚成功。
        try {
          ctx.rollback(before);
        } catch (err) {
          return {
            requestId,
            ok: false,
            error:
              `WC_CANVAS_PLAN_ROLLBACK_FAILED: 第 ${i + 1} 条 ${action} 失败（${detail}），` +
              `但回滚也失败了（${err instanceof Error ? err.message : String(err)}）—— 场景处于部分完成状态，` +
              "请立即用 checkpoint_restore 回到批量执行前那一版，并如实告知用户。",
          };
        }
        return {
          requestId,
          ok: false,
          error: `WC_CANVAS_PLAN_ROLLED_BACK: 第 ${i + 1} 条 ${action} 失败（${detail}），整批 ${rawOps.length} 条已退回执行前状态`,
          data: { rolledBack: true, failedAt: i, failed, checkpointNote: "批量执行前的检查点仍在，可随时回看" },
        };
      }
      continue; // 非原子：记下失败，继续把能做的做完
    }
    applied.push({ index: i, action });
    const data = (single.data ?? {}) as { droppedKeys?: unknown[]; warnings?: unknown[] };
    const droppedKeys = Array.isArray(data.droppedKeys) ? data.droppedKeys : [];
    const warnings = Array.isArray(data.warnings) ? data.warnings : [];
    if (droppedKeys.length > 0 || warnings.length > 0) {
      soft.push({ index: i, action, droppedKeys, warnings });
    }
  }

  const views = ctx.views();
  const summary = {
    componentCount: ctx.listComponents().length,
    viewCount: views.length,
    activeViewId: views.find((v) => v.active)?.id ?? null,
  };
  // 刀 62：装配摘要自动附赠 —— 把"AI 装完一页后还得再发一次 layer_tree 才敢说自己装对了"这一步省掉。
  // 刀 63 起取数与降级收进 safeAssemblyDigest（与 overview 同一份实现）。
  const assembly = safeAssemblyDigest(
    ctx,
    "上面这批写入已发生，只是自动摘要没算出来",
  );
  const ok = failed.length === 0;
  return {
    requestId,
    ok,
    data: {
      atomic,
      rolledBack: false,
      appliedCount: applied.length,
      failedCount: failed.length,
      softCount: soft.length,
      failed,
      soft,
      after: summary, // 以回读为准：这是场景的真实现状，不是"我发了多少条"
      assembly,
    },
    ...(ok
      ? {}
      : { error: `WC_CANVAS_PLAN_PARTIAL: ${failed.length}/${rawOps.length} 条失败（atomic=false，已尽力应用）；逐条见 failed[]` }),
  };
}
