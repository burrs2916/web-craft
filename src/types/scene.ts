import i18n from "../core/i18n";
import type {
  SceneComponent,
  LayerNode,
  EventTriggerSource,
  DataTriggerConfig,
  ThresholdTriggerConfig,
  TimerTriggerConfig,
  EventActionStep,
} from "./editor";
import type { ThemeSpec } from "../reverse/types";
import type { ResponseMappingItem } from "../shared/responseMapping";

export type SceneStatus = "draft" | "published" | "archived";

/**
 * 站点主题令牌（S2 主题接线）：反推管线 extractTheme 产出的五族令牌子集。
 * - 缺省（不落键）= 站点主题关闭，场景序列化与全部产物字节零变；
 * - ThemeSpec 的 raw/provenance/changes/stats 审计字段留在作业目录
 *   site.ir.json，场景不重复落库（单一事实源在反推作业产物）。
 * 令牌 → CSS 变量的词表唯一定义在 `src/shared/themeVars.ts`。
 */
export type SceneTheme = Omit<ThemeSpec, "raw" | "provenance" | "changes" | "stats">;

export interface SceneCategory {
  id: string;
  name: string;
  icon?: string;
  color?: string;
  sortOrder: number;
  parentId?: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SceneView {
  id: string;
  name: string;
  /**
   * 站点内 URL 路径（S3）。反推导入时来自源站 pathname（`/pricing`），手工建站可不填。
   *
   * 缺省 = 该页沿用既有命名规则（engine 用 `slugify(name)`，scaffold 用 kebab/page-N），
   * 产物字节零变化；填写后全部产物链（静态文件名 / 脚手架文件名 / SPA 路由 /
   * 菜单 `data-href`）归一到同一个 ASCII slug，中文页名不再断链。
   * 派生单源：`src/shared/viewFile.ts`。
   */
  path?: string;
  icon?: string;
  components: SceneComponent[];
  layers: LayerNode[];
  canvasConfig?: import("../store/editorStore").CanvasConfig;
  viewport?: import("../types/editor").ViewportState;
  eventBindings?: import("../types/editor").EventBinding[];
}

/**
 * 全局 API 配置 — 统一数据接入层的项目级配置
 *
 * 所有组件的 API 模式数据获取共用此配置：
 *   - baseUrl:       API 基地址，如 "https://api.example.com/v1"，组件的 apiPath 会与之拼接
 *   - authEnabled:   全局认证开关，组件 authEnabled 为 null 时跟随此值
 *   - defaultHeaders: 全局默认请求头，所有 API 请求自动携带
 *   - timeout:       请求超时（ms），默认 10000
 */
/** 全局自动加载反馈配置 — 发布端在页面存在进行中的网络请求时，自动显示全屏加载覆盖层 */
export interface SceneLoadingFeedback {
  enabled: boolean;
  /** 动画主色 */
  color?: string;
  /** 动画尺寸（px） */
  size?: number;
  /** 动画转速（秒/圈） */
  speed?: number;
  /** 圆环粗细（px） */
  strokeWidth?: number;
  /** 是否显示半透明遮罩 */
  masked?: boolean;
}

/** 全局静态凭证 —— 无登录流时给数据请求统一注入的认证头（区别于 websiteAuthStore 登录会话） */
export interface SceneStaticAuth {
  /** bearer = Authorization: Bearer <token>；apiKey = 自定义 header */
  mode: "bearer" | "apiKey";
  /** apiKey 模式的 header 名（bearer 模式固定 Authorization） */
  headerName?: string;
  /** 凭证值（静态 token / API Key） */
  token: string;
}

/** 多环境条目：开发/生产等不同 baseUrl，一键切换激活环境 */
export interface SceneApiEnvironment {
  id: string;
  name: string;
  baseUrl: string;
}

/** 请求失败自动重试策略（attempts = 额外重试次数，0 = 不重试） */
export interface SceneRetryConfig {
  attempts: number;
  /** 两次重试间的退避间隔（ms） */
  backoffMs: number;
}

export interface SceneApiConfig {
  baseUrl: string;
  authEnabled: boolean;
  defaultHeaders?: Record<string, string>;
  timeout?: number;
  /** 站点运行模式：static=纯静态(离线内联数据)；dynamic=动态(依赖 API)；auto=按组件自动判定 */
  siteMode?: "static" | "dynamic" | "auto";
  /** 响应缓存 TTL（秒）：0=不缓存（默认）；仅对 GET 请求生效，TTL 内同 URL 直接复用上次响应 */
  cacheTtl?: number;
  /** 凭证模式（跨域 cookie 会话）：omit=不带凭证；same-origin=同源携带（默认）；include=跨域也携带 */
  credentials?: "omit" | "same-origin" | "include";
  /** 数据请求进行中自动显示的全屏加载覆盖层 */
  loadingFeedback?: SceneLoadingFeedback;
  /** 全局静态凭证（Bearer Token / API Key）：配置后数据请求按需注入认证头 */
  auth?: SceneStaticAuth;
  /** 多环境 baseUrl 列表；空 = 未配置多环境，回落 baseUrl（老场景兼容） */
  environments?: SceneApiEnvironment[];
  /** 当前激活环境 id；发布产物在 codegen 时锁定该环境的 baseUrl */
  activeEnvironmentId?: string;
  /** 请求失败自动重试（缺省 = 不重试，兼容老场景） */
  retry?: SceneRetryConfig;
}

/** 解析生效 baseUrl：激活环境优先，无环境配置回落 baseUrl（全链路唯一口径） */
export function resolveActiveBaseUrl(apiConfig?: Partial<SceneApiConfig> | null): string {
  if (!apiConfig) return "";
  const envs = apiConfig.environments;
  if (envs && envs.length > 0) {
    const active = envs.find((e) => e.id === apiConfig.activeEnvironmentId) ?? envs[0];
    if (active?.baseUrl) return active.baseUrl;
  }
  return apiConfig.baseUrl ?? "";
}

export function createDefaultApiConfig(): SceneApiConfig {
  return {
    baseUrl: "",
    authEnabled: false,
    defaultHeaders: {},
    timeout: 10000,
    siteMode: "auto",
    cacheTtl: 0,
    credentials: "same-origin",
    loadingFeedback: { enabled: true, color: "#0D9488", size: 36, speed: 1, strokeWidth: 4, masked: true },
    auth: { mode: "bearer", headerName: "X-API-Key", token: "" },
    environments: [],
    activeEnvironmentId: "",
    retry: { attempts: 0, backoffMs: 1000 },
  };
}

/**
 * 全局数据源 — 场景层统一定义的一处数据，多个组件通过 dataSourceId 绑定读取。
 * 字段与 useApiDataFetch 的 FetchConfig 兼容，静态/接口两种模式共用同一套拉取逻辑。
 */
export interface SceneDataSource {
  id: string;
  /** 展示名（供绑定下拉与面板展示） */
  name: string;
  dataMode: "static" | "api";
  /** 静态模式数据（编辑端由 StaticDataEditor 维护） */
  staticData?: unknown;
  /** 完整 URL（以 http 开头时跳过 baseUrl 拼接），优先级高于 apiPath */
  apiUrl?: string;
  /** 相对路径，与全局 baseUrl 拼接 */
  apiPath?: string;
  apiMethod?: "GET" | "POST";
  apiBody?: unknown;
  apiHeaders?: unknown;
  /** 响应取值路径，如 "data.metrics.cpu" */
  apiDataPath?: string;
  /** 轮询间隔（秒），0 = 只拉取一次 */
  apiInterval?: number;
  /** 认证：true=注入认证 header, false=不注入, null=跟随全局 */
  authEnabled?: boolean | null;
  /**
   * 响应字段映射（第三方字段名 → 组件约定字段名的别名追加，不删原始键）。
   * 绑定组件经 useApiDataFetch / 发布端 dataLoader 自动生效；无映射时两端零漂移。
   */
  responseMapping?: ResponseMappingItem[];
}

export function createDefaultDataSource(name = i18n.t("types:scene.s_1")): SceneDataSource {
  return {
    id: `ds_${Math.random().toString(36).slice(2, 8)}`,
    name,
    dataMode: "static",
    staticData: [],
    authEnabled: null,
  };
}

/**
 * 站点级事件定义 —「先定义、再绑定」的**定义侧**（事件链接）。
 *
 * 与 `SceneDataSource` 完全同构：
 * - 定义归属**当前网站**（`SceneDSL`），**绝不跨网站共享**；
 * - 同一网站内可被多个组件实例 / 多个视图通过 `EventBinding.definitionId` 绑定复用；
 * - 绑定归属**组件实例**（`EventBinding` 挂在拖进画布的那个 `SceneComponent` 上）；
 * - 关联只靠 id：绑定 → 定义正查 `eventDefinitions.find(d => d.id === binding.definitionId)`，
 *   定义 → 绑定反查需扫描全网站视图内绑定的 `definitionId`（删定义前必须查引用）。
 *
 * 旧数据（只有内联 `EventBinding`、无 `definitionId`）不需要该数组，照常工作。
 */
export interface SceneEventDefinition {
  /** 网站内唯一 id（如 `evt_def_xxx`） */
  id: string;
  /** 展示名（绑定下拉与面板展示） */
  name: string;
  description?: string;
  /** 触发源类型（缺省 `interaction`；与 `EventBinding.triggerSource` 同口径） */
  triggerSource?: EventTriggerSource;
  /** 源事件名（如 `onClick` / `input` / `node-click` / `onDataChange`）；缺省按 triggerSource 取默认 */
  sourceEvent?: string;
  /** 数据变化触发配置（`triggerSource='data'` 时生效） */
  dataTrigger?: DataTriggerConfig;
  /** 阈值触发配置（`triggerSource='threshold'` 时生效） */
  thresholdTrigger?: ThresholdTriggerConfig;
  /** 定时触发配置（`triggerSource='timer'` 时生效） */
  timerTrigger?: TimerTriggerConfig;
  /** 目标组件实例 id（本网站内；单动作形态的简化写法） */
  targetComponentId?: string;
  /** 目标动作名（与 `EventBinding.targetAction` 同口径） */
  targetAction?: string;
  /** 单动作参数 */
  params?: Record<string, unknown>;
  /** 动作序列（优先于单动作，与 `EventBinding.actions` 同口径） */
  actions?: EventActionStep[];
  /** 触发条件表达式 */
  condition?: string;
  /** 节流间隔（ms） */
  throttle?: number;
  /** 防抖延迟（ms） */
  debounce?: number;
}

export interface SceneDSL {
  id: string;
  name: string;
  /** 全局数据源（id → source），绑定组件的发布端数据来源 */
  dataSources?: SceneDataSource[];
  /** 全局事件定义（id → definition），`EventBinding.definitionId` 引用它；网站级，不跨网站 */
  eventDefinitions?: SceneEventDefinition[];
  description?: string;

  // IoT/GIS 遗留字段 — 全部可选，网站编辑器不使用
  coordinateSystem?: string;
  camera?: Record<string, any>;
  bounds?: unknown;
  layers?: SceneLayer[];
  bindings?: SceneBinding[];
  variables?: SceneVariable[];
  viewportSyncRules?: unknown[];
  layout?: unknown[];

  // 网站编辑器核心字段
  globalComponents?: SceneComponent[];
  views?: SceneView[];
  activeViewId?: string;
  /**
   * 组件实例编号高水位（只增不减，随场景持久化）。
   * 解决"删最大号被回收"：仅扫现存组件会把已删除组件的编号再次发出去，
   * 外部 AI 早先报过的"5 号组件"就会静默指向新组件。持久化本字段后，
   * 删除/撤销/跨会话都不会让编号回退 —— AI 引用过的编号永不指向别的组件。
   * 缺省（老场景）= 0，由 ensureComponentCodes 按现存组件校准。
   */
  codeSeq?: number;

  editorComponents?: SceneComponent[];
  editorLayers?: LayerNode[];
  canvasConfig?: import("../store/editorStore").CanvasConfig;

  // ── 全局 API 配置 — 统一数据接入层的全局入口 ──
  apiConfig?: SceneApiConfig;

  // ── 全局事件绑定（editorStore.eventBindings 发布时注入，作用于所有视图） ──
  eventBindings?: import("../types/editor").EventBinding[];

  // ── 站点主题令牌（S2）— 反推导入/手工配置的品牌·表面·文字·形状·字族五族令牌 ──
  theme?: SceneTheme;

  categoryId?: string;
  tags: string[];
  thumbnail?: string;

  status: SceneStatus;
  publishedAt?: number;

  metadata: Record<string, unknown>;

  createdAt: number;
  updatedAt: number;
}

export interface SceneTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  preview?: string;
  defaults: Partial<SceneDSL>;
}

export const SCENE_TEMPLATES: SceneTemplate[] = [
  {
    id: "blank",
    name: i18n.t("types:scene.name_2"),
    description: i18n.t("types:scene.description_3"),
    icon: "note_add",
    defaults: {},
  },
  {
    id: "landing-page",
    name: i18n.t("types:scene.name_4"),
    description: i18n.t("types:scene.description_5"),
    icon: "web",
    defaults: {
      tags: ["landing", i18n.t("types:scene.s_6")],
    },
  },
  {
    id: "blog",
    name: i18n.t("types:scene.name_7"),
    description: i18n.t("types:scene.description_8"),
    icon: "article",
    defaults: {
      tags: ["blog", i18n.t("types:scene.s_9")],
    },
  },
  {
    id: "dashboard",
    name: i18n.t("types:scene.name_10"),
    description: i18n.t("types:scene.description_11"),
    icon: "dashboard",
    defaults: {
      tags: ["dashboard", i18n.t("types:scene.s_12")],
    },
  },
];

export function createDefaultScene(partial?: Partial<SceneDSL>): SceneDSL {
  const now = Math.floor(Date.now() / 1000);
  return {
    id: `scene_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
    name: i18n.t("types:scene.name_13"),
    tags: [],
    status: "draft",
    metadata: {},
    apiConfig: createDefaultApiConfig(),
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

export function createSceneFromTemplate(template: SceneTemplate, partial?: Partial<SceneDSL>): SceneDSL {
  return createDefaultScene({
    ...template.defaults,
    name: template.name,
    ...partial,
  });
}

// ─── IoT/GIS 遗留类型存根（仅满足 dead code 导入，网站编辑器不使用） ───
export type SceneLayerType = string;
export type SpatialLayerType = string;
export type DataOverlayLayerType = string;
export type WidgetOverlayLayerType = string;

export interface SceneLayer {
  id: string;
  name: string;
  type: SceneLayerType;
  dimension: "2d" | "3d";
  source: Record<string, any>;
  visible: boolean;
  zIndex: number;
  opacity?: number;
  minZoom?: number;
  maxZoom?: number;
  style?: Record<string, any>;
  metadata?: Record<string, any>;
  [key: string]: any;
}

export interface SceneBinding {
  id: string;
  sourceId: string;
  targetId: string;
  property: string;
  transform?: SceneTransformConfig;
  [key: string]: any;
}

export interface SceneVariable {
  id: string;
  name: string;
  type: string;
  value: any;
  [key: string]: any;
}

export interface SceneConfig {
  id: string;
  name: string;
  layers: SceneLayer[];
  bindings: SceneBinding[];
  variables: SceneVariable[];
  [key: string]: any;
}

export interface SceneTransformConfig {
  type: string;
  expression?: string;
  params?: Record<string, any>;
  [key: string]: any;
}

export function createDefaultSceneLayer(partial?: Partial<SceneLayer>): SceneLayer {
  return {
    id: `layer_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
    name: i18n.t("types:scene.name_14"),
    type: "geojson",
    dimension: "2d",
    source: {},
    visible: true,
    zIndex: 0,
    ...partial,
  };
}
