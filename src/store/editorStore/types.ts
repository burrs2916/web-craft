import type {
  SceneComponent,
  LayerNode,
  ViewportState,
  SelectionState,
  FocusedCellState,
  HistoryEntry,
  Point,
  Transform,
  EventBinding,
  BreakpointId,
} from "../../types/editor";
import type { CanvasConfig } from "../../types/canvasConfig";

interface DirtyState {
  isDirty: boolean;
  markDirty: () => void;
  markClean: () => void;
}

export type EditorTool = "select";

export interface EditorState {
  components: SceneComponent[];
  layers: LayerNode[];

  viewport: ViewportState;
  selection: SelectionState;
  /** 树组件节点联动：componentId → 当前选中的节点路径（label 路径，如 "父/子/孙"）；纯 UI 态，不进历史 */
  selectedTreeNodes: Record<string, string>;
  /** 格内焦点（当前正在配置某个组件的某一格，如日历的某一天）；纯 UI 态，不进历史 */
  focusedCell: FocusedCellState | null;
  activeTool: EditorTool;

  zoom: number;
  activeLayerId: string | null;
  draggedComponentType: string | null;
  canvasConfig: CanvasConfig;

  apiConfig: import("../../types/scene").SceneApiConfig;

  /** 站点主题令牌（S2）：null = 主题关闭（序列化不落键，产物零变） */
  theme: import("../../types/scene").SceneTheme | null;

  dataSources: import("../../types/scene").SceneDataSource[];
  /** 站点级事件定义（网站级，id → definition；绑定侧 EventBinding.definitionId 引用） */
  eventDefinitions: import("../../types/scene").SceneEventDefinition[];
  containerSize: { width: number; height: number };
  history: HistoryEntry[];
  historyIndex: number;
  maxHistory: number;
  clipboard: SceneComponent[];
  eventBindings: EventBinding[];
  previewMode: boolean;
  views: import("../../types/scene").SceneView[];
  activeViewId: string;
  globalComponents: SceneComponent[];
  /**
   * 组件实例编号高水位（只增不减；随场景持久化为 SceneDSL.codeSeq）。
   * 分配编号时作为 floor 传给 nextComponentCode —— 防"删最大号后新组件回收旧号"
   * 导致外部 AI 的旧引用错位。undo 不回退它（单调计数器不进历史快照）。
   */
  codeSeq: number;

  activeBreakpoint: BreakpointId;

  actionHandlers: Record<string, (cfg: Record<string, unknown>, onCh: (k: string, v: unknown) => void) => void>;
}

export interface EditorActions {
  addComponent: (type: string, layerId?: string, position?: Partial<Point>, parentId?: string | null) => SceneComponent | null;
  removeComponent: (id: string) => void;
  updateComponent: (id: string, updates: Partial<SceneComponent>) => void;
  /**
   * 组件重挂父级（reparent，原子一步）：改 parentId + 继承新父 layerId + 基线 x/y 换算
   * + 新旧父 children 登记双向维护（防幽灵边）。一次调用 = 一格撤销账（pushHistory 一次、
   * set 一次写完三处 —— 拆成多次 updateComponent 会是三格撤销）。
   * 坐标换算由调用方（canvasops 执行器）算好，store 只忠实落盘。
   * false = 组件不存在（零副作用）。
   */
  reparentComponent: (payload: { id: string; parentId: string | null; layerId?: string | null; x: number; y: number }) => boolean;
  /**
   * 写几何。`bp` 省略 = 落在**当前活动断点**（desktop 写基线 transform，tablet/mobile 写
   * responsiveOverrides[bp].transform）；显式给 `bp` = 无视当前活动断点，强制写那个基准。
   *
   * 为什么要有显式 bp：外部 Agent 经常需要「改桌面几何」，而用户可能正停在 tablet 断点 ——
   * 此时省略 bp 的写入会落到断点覆盖上，改不动基线（2026-11-10 · P2-9）。
   */
  updateComponentTransform: (id: string, transform: Partial<Transform>, bp?: BreakpointId) => void;
  updateComponentConfig: (id: string, config: Record<string, unknown>) => void;
  /**
   * config 的**增删**一步到位（2026-11-10 · 层 2）。
   *
   * 为什么要有它：`updateComponentConfig` 是 merge 语义 —— 只能加键/改值，
   * **删不掉键**。外部 Agent 需要「把某个键删掉」（例如取消接口绑定、
   * 清掉遗留字段），没有删除语义就只能把整份 config 重写一遍，
   * 既容易漏键又容易误删别人的键。
   *
   * 与 `updateComponentConfig` 同款历史账（去抖 300ms 一次 pushHistory）。
   */
  updateComponentConfigPatch: (
    id: string,
    patch: { set?: Record<string, unknown>; remove?: string[] },
  ) => void;

  applyRealtimeData: (id: string, data: Record<string, unknown>) => void;
  batchUpdateComponent: (id: string, updates: { config?: Record<string, unknown>; transform?: Partial<Transform> }) => void;

  setActiveBreakpoint: (bp: BreakpointId) => void;
  moveComponentToLayer: (id: string, layerId: string) => void;
  reorderComponent: (id: string, zIndex: number) => void;
  duplicateComponent: (id: string) => SceneComponent | null;
  getComponentsByLayer: (layerId: string) => SceneComponent[];
  getComponent: (id: string) => SceneComponent | undefined;

  addLayer: (name?: string, parentId?: string | null) => LayerNode;
  addLayerGroup: (name?: string, parentId?: string | null) => LayerNode;
  removeLayer: (id: string) => void;
  updateLayer: (id: string, updates: Partial<LayerNode>) => void;
  moveLayerToParent: (id: string, parentId: string | null, order?: number) => void;
  reorderLayer: (id: string, order: number) => void;
  toggleLayerVisibility: (id: string) => void;
  toggleLayerLock: (id: string) => void;
  toggleLayerExpanded: (id: string) => void;
  getLayer: (id: string) => LayerNode | undefined;
  getRootLayers: () => LayerNode[];
  getLayerTree: () => LayerNode[];

  addEventBinding: (binding: EventBinding) => void;
  removeEventBinding: (id: string) => void;
  updateEventBinding: (id: string, updates: Partial<EventBinding>) => void;

  selectComponent: (id: string, multi?: boolean) => void;
  /** 设置树组件当前选中的节点路径（label 路径）；传 null 清除。属性面板↔画布节点互选的桥梁 */
  selectTreeNode: (componentId: string, path: string | null) => void;
  deselectAll: () => void;
  selectAll: () => void;
  setHoveredComponent: (id: string | null) => void;
  getSelectedComponents: () => SceneComponent[];
  /** 设置格内焦点（componentId + date）；传 null 清除。属性栏据此显示"正在配置哪一格" */
  setFocusedCell: (cell: { componentId: string; date: string } | null) => void;

  setContainerSize: (width: number, height: number) => void;

  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomToFit: () => void;
  resetZoom: () => void;

  setActiveTool: (tool: EditorTool) => void;
  setDraggedComponentType: (type: string | null) => void;
  setActiveLayer: (layerId: string | null) => void;
  setCanvasConfig: (updates: Partial<CanvasConfig>) => void;
  /** 更新全局 API 配置（base URL / 认证开关 / 默认 headers / 超时） */
  setApiConfig: (updates: Partial<import("../../types/scene").SceneApiConfig>) => void;
  /** 整包设置/清空站点主题（场景加载与面板"清空主题"用；null = 关闭主题） */
  setSceneTheme: (theme: import("../../types/scene").SceneTheme | null) => void;
  /** 分组局部更新站点主题（面板逐令牌编辑；仅在主题已开启时生效） */
  updateTheme: (patch: Partial<Record<keyof import("../../types/scene").SceneTheme, Record<string, unknown>>>) => void;
  /** 整包载入全局数据源（场景加载用，语义=替换） */
  setDataSources: (sources: import("../../types/scene").SceneDataSource[]) => void;
  /** 新增全局数据源，返回创建的完整对象 */
  addDataSource: (source?: Partial<import("../../types/scene").SceneDataSource>) => import("../../types/scene").SceneDataSource;
  /** 更新全局数据源 */
  updateDataSource: (id: string, updates: Partial<import("../../types/scene").SceneDataSource>, opts?: { silent?: boolean }) => void;
  /** 删除全局数据源 */
  removeDataSource: (id: string) => void;
  /** 读取全部全局数据源 */
  getDataSources: () => import("../../types/scene").SceneDataSource[];
  /** 整包载入站点事件定义（场景加载用，语义=替换；编辑期增删改走后续专用动作） */
  setEventDefinitions: (definitions: import("../../types/scene").SceneEventDefinition[]) => void;
  /** 读取全部站点事件定义（网站级；绑定侧 EventBinding.definitionId 引用） */
  getEventDefinitions: () => import("../../types/scene").SceneEventDefinition[];
  /** 新增站点事件定义（网站级，返回创建的完整对象） */
  addEventDefinition: (definition?: Partial<import("../../types/scene").SceneEventDefinition>) => import("../../types/scene").SceneEventDefinition;
  /** 局部修改站点事件定义 */
  updateEventDefinition: (id: string, updates: Partial<import("../../types/scene").SceneEventDefinition>) => void;
  /** 删除站点事件定义（调用方负责先查绑定引用，防悬空） */
  removeEventDefinition: (id: string) => void;
  fitCanvasHeightToContent: () => void;

  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  pushHistory: (type: HistoryEntry["type"]) => void;

  copySelected: () => void;
  pasteClipboard: () => void;

  loadScene: (components: SceneComponent[], layers: LayerNode[]) => void;
  loadSceneWithViews: (
    views: import("../../types/scene").SceneView[],
    globalComponents: SceneComponent[],
    activeViewId: string,
    /** 场景持久化的编号高水位（缺省 0 = 按现存组件校准） */
    codeSeq?: number,
  ) => void;
  exportScene: () => { components: SceneComponent[]; layers: LayerNode[] };
  exportSceneWithViews: () => { views: import("../../types/scene").SceneView[]; globalComponents: SceneComponent[]; activeViewId: string; codeSeq: number };
  /** 生成当前场景所有组件的响应式 @media 查询 CSS */
  getResponsiveCSS: () => string;
  clearScene: () => void;
  setPreviewMode: (preview: boolean) => void;

  addView: (name: string) => string;
  removeView: (viewId: string) => void;
  switchView: (viewId: string) => void;
  renameView: (viewId: string, name: string) => void;
  /** 设置/清除视图站内路径（刀 47B 新增；净化由调用方共用 shared/viewFile.normalizeViewPath） */
  setViewPath: (viewId: string, path: string | null) => void;
  getActiveView: () => import("../../types/scene").SceneView | undefined;
}

export type EditorStore = EditorState & EditorActions;

export type { DirtyState };