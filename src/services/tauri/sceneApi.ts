import { invoke } from "./invoke";
import { logger } from "../../utils/logger";
import type { SceneDSL, SceneCategory } from "../../types/scene";
import { isSceneTheme } from "../../shared/themeVars";

/**
 * v20 新列回读的统一容错：坏 JSON / 空列 → 缺省值，绝不因单列脏数据让
 * 整个场景列表抛异常（老列的 JSON.parse 裸调用维持现状，不回改）。
 * theme 额外过结构校验（isSceneTheme）：结构残破 = 主题关闭，宁缺勿破。
 */
function parseJsonOr<T>(raw: string | undefined | null, fallback: T, validate?: (v: unknown) => boolean): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (validate && !validate(parsed)) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

interface PersistedScene {
  id: string;
  name: string;
  description?: string;
  coordinateSystem: string;
  camera: string;
  bounds?: string;
  layers: string;
  bindings: string;
  variables?: string;
  layout: string;
  editorComponents?: string;
  editorLayers?: string;
  canvasConfig?: string;
  globalComponents?: string;
  views?: string;
  activeViewId?: string;
  viewportSyncRules?: string;
  categoryId?: string;
  tags: string;
  thumbnail?: string;
  status: string;
  publishedAt?: number;
  metadata: string;
  /** v20：站点主题令牌 JSON（NULL/缺省 = 主题关闭，序列化与产物字节零变） */
  theme?: string;
  /** v20：全局 API 配置 JSON（此前无列可落，apiConfig 重启即丢；本轮补持久化面） */
  apiConfig?: string;
  /** v20：全局数据源 JSON 数组 */
  dataSources?: string;
  /** v24：站点级事件定义 JSON 数组（先定义、再绑定；NULL/缺省 = 老场景无定义） */
  eventDefinitions?: string;
  createdAt: number;
  updatedAt: number;
}

function toPersistedScene(scene: SceneDSL): PersistedScene {
  return {
    id: scene.id,
    name: scene.name,
    description: scene.description,
    coordinateSystem: scene.coordinateSystem ?? "",
    camera: JSON.stringify(scene.camera ?? {}),
    bounds: scene.bounds ? JSON.stringify(scene.bounds) : undefined,
    layers: JSON.stringify(scene.layers ?? []),
    bindings: JSON.stringify(scene.bindings ?? []),
    variables: scene.variables ? JSON.stringify(scene.variables) : undefined,
    layout: JSON.stringify(scene.layout ?? []),
    editorComponents: scene.editorComponents ? JSON.stringify(scene.editorComponents) : undefined,
    editorLayers: scene.editorLayers ? JSON.stringify(scene.editorLayers) : undefined,
    canvasConfig: scene.canvasConfig ? JSON.stringify(scene.canvasConfig) : undefined,
    globalComponents: scene.globalComponents ? JSON.stringify(scene.globalComponents) : undefined,
    views: scene.views ? JSON.stringify(scene.views) : undefined,
    activeViewId: scene.activeViewId || undefined,
    viewportSyncRules: scene.viewportSyncRules ? JSON.stringify(scene.viewportSyncRules) : undefined,
    categoryId: scene.categoryId,
    tags: JSON.stringify(scene.tags ?? []),
    thumbnail: scene.thumbnail,
    status: scene.status,
    publishedAt: scene.publishedAt,
    metadata: JSON.stringify(scene.metadata ?? {}),
    theme: scene.theme ? JSON.stringify(scene.theme) : undefined,
    apiConfig: scene.apiConfig ? JSON.stringify(scene.apiConfig) : undefined,
    dataSources: scene.dataSources ? JSON.stringify(scene.dataSources) : undefined,
    eventDefinitions: scene.eventDefinitions ? JSON.stringify(scene.eventDefinitions) : undefined,
    createdAt: scene.createdAt,
    updatedAt: scene.updatedAt,
  };
}

function toSceneDSL(persisted: PersistedScene): SceneDSL {
  return {
    id: persisted.id,
    name: persisted.name,
    description: persisted.description,
    coordinateSystem: persisted.coordinateSystem as SceneDSL["coordinateSystem"],
    camera: JSON.parse(persisted.camera || "{}"),
    bounds: persisted.bounds ? JSON.parse(persisted.bounds) : undefined,
    layers: JSON.parse(persisted.layers || "[]"),
    bindings: JSON.parse(persisted.bindings || "[]"),
    variables: persisted.variables ? JSON.parse(persisted.variables) : undefined,
    layout: JSON.parse(persisted.layout || "[]"),
    editorComponents: persisted.editorComponents ? JSON.parse(persisted.editorComponents) : undefined,
    editorLayers: persisted.editorLayers ? JSON.parse(persisted.editorLayers) : undefined,
    canvasConfig: persisted.canvasConfig ? JSON.parse(persisted.canvasConfig) : undefined,
    globalComponents: persisted.globalComponents ? JSON.parse(persisted.globalComponents) : undefined,
    views: persisted.views ? JSON.parse(persisted.views) : undefined,
    activeViewId: persisted.activeViewId || undefined,
    viewportSyncRules: persisted.viewportSyncRules ? JSON.parse(persisted.viewportSyncRules) : undefined,
    categoryId: persisted.categoryId,
    tags: JSON.parse(persisted.tags || "[]"),
    thumbnail: persisted.thumbnail,
    status: (persisted.status || "draft") as SceneDSL["status"],
    publishedAt: persisted.publishedAt,
    metadata: JSON.parse(persisted.metadata || "{}"),
    theme: parseJsonOr<SceneDSL["theme"]>(persisted.theme, undefined, isSceneTheme),
    apiConfig: parseJsonOr<SceneDSL["apiConfig"]>(persisted.apiConfig, undefined),
    dataSources: parseJsonOr<SceneDSL["dataSources"]>(persisted.dataSources, undefined),
    eventDefinitions: parseJsonOr<SceneDSL["eventDefinitions"]>(persisted.eventDefinitions, undefined),
    createdAt: persisted.createdAt,
    updatedAt: persisted.updatedAt,
  };
}

export const sceneApi = {
  async list(): Promise<SceneDSL[]> {
    const result = await invoke<PersistedScene[]>("get_all_scenes");
    return result.map(toSceneDSL);
  },

  async get(id: string): Promise<SceneDSL | null> {
    const result = await invoke<PersistedScene | null>("get_scene", { id });
    if (!result) return null;
    return toSceneDSL(result);
  },

  async listByCategory(categoryId: string): Promise<SceneDSL[]> {
    const result = await invoke<PersistedScene[]>("get_scenes_by_category", { categoryId });
    return result.map(toSceneDSL);
  },

  async create(scene: SceneDSL): Promise<void> {
    const persisted = toPersistedScene(scene);
    logger.info("SceneApi", "Invoking create_scene", { id: persisted.id, name: persisted.name, thumbnail: persisted.thumbnail });
    return invoke("create_scene", { scene: persisted });
  },

  async update(scene: SceneDSL): Promise<void> {
    const persisted = toPersistedScene(scene);
    logger.info("SceneApi", "Invoking update_scene", { id: persisted.id, name: persisted.name, thumbnail: persisted.thumbnail });
    return invoke("update_scene", { scene: persisted });
  },

  /**
   * Rename the scene's bound workdir directory on disk (name-linkage).
   * Same-parent `mv` only; never overwrites an existing target.
   */
  async renameWorkdir(oldPath: string, newPath: string): Promise<string> {
    return invoke("rename_scene_workdir", { oldPath, newPath });
  },

  /**
   * Sync the generated product's package.json name / README title after a
   * rename, so the bound directory reflects the new name without re-publish.
   * `productDir` is the full path of the generated product directory
   * ({workDir}/{projectDirName}/, dir name = English project name).
   */
  async syncProjectName(productDir: string, projectName: string): Promise<string[]> {
    return invoke("sync_project_name", { productDir, projectName });
  },

  async delete(id: string): Promise<void> {
    logger.info("SceneApi", "Invoking delete_scene", { id });
    return invoke("delete_scene", { id });
  },

  async listCategories(): Promise<SceneCategory[]> {
    return invoke("get_all_categories");
  },

  async getCategory(id: string): Promise<SceneCategory | null> {
    return invoke("get_category", { id });
  },

  async saveCategory(category: SceneCategory): Promise<void> {
    return invoke("save_category", { category });
  },

  async deleteCategory(id: string): Promise<void> {
    return invoke("delete_category", { id });
  },

  async readFileAsDataUrl(filePath: string): Promise<string> {
    return invoke<string>("read_file_as_data_url", { filePath });
  },

  /** Reconcile one scene against `{workDir}/.webcraft/scene.json`. */
  async reconcileWorkdir(id: string, dirty = false): Promise<WorkdirReconcileResult> {
    const raw = await invoke<{
      action: WorkdirReconcileAction;
      scene: PersistedScene | null;
      path: string;
      detail: string;
    }>("reconcile_workdir_scene", { id, dirty });
    return {
      action: raw.action,
      scene: raw.scene ? toSceneDSL(raw.scene) : null,
      path: raw.path,
      detail: raw.detail,
    };
  },

  /** Atomically adopt an existing workdir snapshot as this scene's content. */
  async adoptWorkdir(id: string, workdir: string): Promise<SceneDSL> {
    const row = await invoke<PersistedScene>("adopt_workdir_scene", { id, workdir });
    return toSceneDSL(row);
  },

  /** Read-only peek used before switching a workdir (never writes anything). */
  async readWorkdirScene(workdir: string): Promise<WorkdirSnapshotInfo | null> {
    const raw = await invoke<{
      sceneId: string;
      updatedAt: number;
      scene: PersistedScene;
    } | null>("read_workdir_scene", { workdir });
    if (!raw) return null;
    return {
      sceneId: raw.sceneId,
      updatedAt: raw.updatedAt,
      scene: toSceneDSL(raw.scene),
    };
  },
};

export type WorkdirReconcileAction =
  | "noWorkdir"
  | "inSync"
  | "projected"
  | "useDisk"
  | "conflict"
  | "keepDirty"
  | "diskInvalid"
  | "foreignSnapshot";

export interface WorkdirReconcileResult {
  action: WorkdirReconcileAction;
  /** Present only for `useDisk`; already mapped to a frontend SceneDSL. */
  scene: SceneDSL | null;
  path: string;
  detail: string;
}

export interface WorkdirSnapshotInfo {
  sceneId: string;
  updatedAt: number;
  scene: SceneDSL;
}
// v20 往返纯函数导出（仅测试消费：toPersistedScene/toSceneDSL 的列映射与容错语义锁测）
export const __test = { toPersistedScene, toSceneDSL };
