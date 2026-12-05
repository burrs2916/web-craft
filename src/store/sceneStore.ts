import { create } from "zustand";
import type { SceneDSL, SceneCategory } from "../types/scene";
import { createDefaultScene } from "../types/scene";
import { sceneApi } from "../services/tauri";
import { logger } from "../utils/logger";
import { getSite, updateSite } from "../core/services/cms.service";
import { pickBindWorkDir } from "./bindWorkDir";
import { applyWorkdirReconcile, type WorkdirOutcome } from "./workdirReconcile";
import { useDirtyStore } from "./editorStore/dirtyStore";
import i18n from "../core/i18n";

const DEFAULT_CATEGORY_ID = "cat_default";

/** 防重入：并发 loadScenes 调用复用同一个 Promise */
let _loadScenesPromise: Promise<void> | null = null;

const DEFAULT_CATEGORY: SceneCategory = {
  id: DEFAULT_CATEGORY_ID,
  name: i18n.t("editor:sceneStore.s_2"),
  icon: "folder",
  color: "#757575",
  sortOrder: -1,
  description: i18n.t("editor:sceneStore.s_3"),
  createdAt: Math.floor(Date.now() / 1000),
  updatedAt: Math.floor(Date.now() / 1000),
};

interface SceneState {
  scenes: SceneDSL[];
  categories: SceneCategory[];
  activeSceneId: string | null;
  isLoading: boolean;
  initialized: boolean;
  error: string | null;

  loadScenes: () => Promise<void>;
  loadCategories: () => Promise<void>;
  init: () => Promise<void>;
  setActiveScene: (id: string) => void;
  getActiveScene: () => SceneDSL | null;

  createScene: (partial?: Partial<SceneDSL>) => Promise<SceneDSL>;
  updateScene: (id: string, updates: Partial<SceneDSL>) => Promise<void>;
  deleteScene: (id: string) => Promise<void>;
  duplicateScene: (id: string) => Promise<SceneDSL | null>;

  createCategory: (partial?: Partial<SceneCategory>) => Promise<SceneCategory>;
  updateCategory: (id: string, updates: Partial<SceneCategory>) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;

  publishScene: (id: string) => Promise<void>;
  unpublishScene: (id: string) => Promise<void>;
  bindSite: (sceneId: string, siteId: string | null, options?: { reinheritWorkDir?: boolean }) => Promise<void>;
  setLocalWorkDir: (sceneId: string, dir: string | null) => Promise<void>;
}

export const useSceneStore = create<SceneState>((set, get) => ({
  scenes: [],
  categories: [],
  activeSceneId: null,
  isLoading: false,
  initialized: false,
  error: null,

  /** 一次性初始化：加载分类 + 加载场景(含缩略图迁移) + 如果无场景则自动创建默认场景 */
  init: async () => {
    if (get().initialized) return;
    set({ isLoading: true, error: null });

    try {
      // 1. 加载分类
      let categories: SceneCategory[] = [];
      try {
        categories = await sceneApi.listCategories();
        const hasDefault = categories.some((c) => c.id === DEFAULT_CATEGORY_ID);
        if (!hasDefault) {
          try {
            await sceneApi.saveCategory(DEFAULT_CATEGORY);
            categories = [DEFAULT_CATEGORY, ...categories];
          } catch {
            categories = [DEFAULT_CATEGORY, ...categories];
          }
        }
      } catch {
        categories = [DEFAULT_CATEGORY];
      }
      set({ categories });

      // 2. 加载场景（含缩略图迁移，复用 loadScenes）
      await get().loadScenes();
      const scenes = get().scenes;

      // 3. 如果无场景，自动创建默认场景
      if (scenes.length === 0) {
        logger.info("SceneStore", "No scenes found, creating default scene");
        const defaultScene = createDefaultScene({
          name: i18n.t("store:sceneStore.name_1"),
          categoryId: DEFAULT_CATEGORY_ID,
        });
        try {
          await sceneApi.create(defaultScene);
          set({
            scenes: [defaultScene],
            activeSceneId: defaultScene.id,
          });
        } catch (err) {
          logger.error("SceneStore", "Failed to create default scene", { error: String(err) });
        }
      } else if (!get().activeSceneId) {
        // 4. 如果有场景但无 active scene，选中第一个
        set({ activeSceneId: scenes[0].id });
      }

      set({ initialized: true, isLoading: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("SceneStore", "init failed", { error: msg });
      set({ error: msg, isLoading: false, initialized: true });
    }
  },

  loadScenes: async () => {
    // 防重入：如果已有 loadScenes 在进行中，复用同一个 Promise
    if (_loadScenesPromise) return _loadScenesPromise;

    _loadScenesPromise = (async () => {
      set({ isLoading: true, error: null });
      try {
        const scenes = await sceneApi.list();
        // Workdir is the persisted source of truth. Reconcile every bound scene
        // before the editor sees it; unsaved editor changes always win.
        const dirty = useDirtyStore.getState().isDirty;
        const outcomes = new Map<string, WorkdirOutcome<SceneDSL>>();
        await Promise.all(
          scenes.map(async (scene) => {
            if (!scene.metadata?.localWorkDir) return;
            try {
              const r = await sceneApi.reconcileWorkdir(scene.id, dirty);
              outcomes.set(scene.id, { action: r.action, scene: r.scene });
              if (r.action === "useDisk" && r.scene) {
                // Persist the adopted row so DB and workdir converge; the
                // triggered projection rewrites the same bytes (idempotent).
                await sceneApi.update(r.scene);
                logger.info("SceneStore", "Workdir snapshot adopted", { sceneId: scene.id, path: r.path });
              } else if (
                r.action === "conflict" ||
                r.action === "diskInvalid" ||
                r.action === "keepDirty" ||
                r.action === "foreignSnapshot"
              ) {
                logger.warn("SceneStore", "Workdir reconcile kept DB", {
                  sceneId: scene.id, action: r.action, detail: r.detail,
                });
              }
            } catch (err) {
              logger.warn("SceneStore", "Workdir reconcile failed (DB kept)", {
                sceneId: scene.id, error: String(err),
              });
            }
          }),
        );
        const reconciled = applyWorkdirReconcile(scenes, outcomes).scenes;
        // 缩略图迁移：本地路径 → data URL（使用守卫版 invoke）
        const migrated = await Promise.all(
          reconciled.map(async (scene) => {
            if (
              scene.thumbnail &&
              !scene.thumbnail.startsWith("data:") &&
              !scene.thumbnail.startsWith("linear-gradient(") &&
              (scene.thumbnail.startsWith("/") || scene.thumbnail.startsWith("file://"))
            ) {
              try {
                const dataUrl = await sceneApi.readFileAsDataUrl(scene.thumbnail);
                return { ...scene, thumbnail: dataUrl };
              } catch {
                // 忽略，保留原值
              }
            }
            return scene;
          })
        );
        logger.info("SceneStore", "Scenes loaded", { count: migrated.length });
        set({ scenes: migrated, isLoading: false });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("SceneStore", "Failed to load scenes", { error: msg });
        set({ error: msg, isLoading: false });
      } finally {
        _loadScenesPromise = null;
      }
    })();

    return _loadScenesPromise;
  },

  loadCategories: async () => {
    try {
      let categories = await sceneApi.listCategories();
      const hasDefault = categories.some((c) => c.id === DEFAULT_CATEGORY_ID);
      if (!hasDefault) {
        try {
          await sceneApi.saveCategory(DEFAULT_CATEGORY);
          categories = [DEFAULT_CATEGORY, ...categories];
        } catch {
          categories = [DEFAULT_CATEGORY, ...categories];
        }
      }
      set({ categories });
    } catch (err) {
      set({ categories: [DEFAULT_CATEGORY], error: err instanceof Error ? err.message : String(err) });
    }
  },

  setActiveScene: (id: string) => {
    set({ activeSceneId: id });
  },

  getActiveScene: () => {
    const { scenes, activeSceneId } = get();
    if (!activeSceneId) return null;
    return scenes.find((s) => s.id === activeSceneId) ?? null;
  },

  createScene: async (partial?: Partial<SceneDSL>) => {
    const scene = createDefaultScene(partial);
    if (!scene.categoryId) {
      scene.categoryId = DEFAULT_CATEGORY_ID;
    }

    try {
      await sceneApi.create(scene);
      logger.info("SceneStore", "Scene created", { sceneId: scene.id, name: scene.name });
      set((state) => ({
        scenes: [scene, ...state.scenes],
        activeSceneId: scene.id,
      }));
      return scene;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  },

  updateScene: async (id: string, updates: Partial<SceneDSL>) => {
    const { scenes } = get();
    const index = scenes.findIndex((s) => s.id === id);
    if (index === -1) return;

    const originalScene = scenes[index];
    const updatedScene: SceneDSL = {
      ...originalScene,
      ...updates,
      updatedAt: Math.floor(Date.now() / 1000),
    };

    set((state) => ({
      scenes: state.scenes.map((s) => (s.id === id ? updatedScene : s)),
    }));

    try {
      await sceneApi.update(updatedScene);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("SceneStore", "Failed to update scene", { sceneId: id, error: msg });
      // 回滚
      set((state) => ({
        scenes: state.scenes.map((s) => (s.id === id ? originalScene : s)),
        error: msg,
      }));
      throw err;
    }
  },

  deleteScene: async (id: string) => {
    const { scenes, activeSceneId } = get();
    const sceneToDelete = scenes.find((s) => s.id === id);
    if (!sceneToDelete) return;

    const remainingScenes = scenes.filter((s) => s.id !== id);
    set({
      scenes: remainingScenes,
      activeSceneId: activeSceneId === id ? (remainingScenes[0]?.id ?? null) : activeSceneId,
    });

    try {
      await sceneApi.delete(id);
      // 防复活第二道闸（2026-11-20）：删除的是活动场景时清掉脏标记 —— 否则卸载
      // 冲刷可能持着旧编辑态快照走 update 通道把已删的行写回 DB。回滚路径不清理，
      // 未保存标记原样保留。
      if (activeSceneId === id) useDirtyStore.getState().markClean();
    } catch (err) {
      // 回滚
      set({
        scenes: [sceneToDelete, ...remainingScenes].sort((a, b) => b.updatedAt - a.updatedAt),
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  duplicateScene: async (id: string) => {
    const { scenes } = get();
    const source = scenes.find((s) => s.id === id);
    if (!source) return null;
    // 口径（2026-11-20）：绑定不随复制传播。复制出的卡是未绑定态 ——
    // 两张卡指向同一目录/站点 = 脏卡片温床（一目录一活场景，见 SceneRepo 口径）。
    const { localWorkDir: _localWorkDir, boundSiteId: _boundSiteId, ...restMetadata } =
      source.metadata as Record<string, unknown>;

    const now = Date.now();
    const duplicated: SceneDSL = {
      ...source,
      id: `scene_${now}_${Math.random().toString(36).substring(2, 8)}`,
      name: i18n.t(`store:sceneStore.t_2`, { p0: source.name }),
      status: "draft",
      publishedAt: undefined,
      createdAt: Math.floor(now / 1000),
      updatedAt: Math.floor(now / 1000),
      views: source.views ? JSON.parse(JSON.stringify(source.views)) : undefined,
      globalComponents: source.globalComponents ? JSON.parse(JSON.stringify(source.globalComponents)) : undefined,
      editorComponents: source.editorComponents ? JSON.parse(JSON.stringify(source.editorComponents)) : undefined,
      editorLayers: source.editorLayers ? JSON.parse(JSON.stringify(source.editorLayers)) : undefined,
      canvasConfig: source.canvasConfig ? JSON.parse(JSON.stringify(source.canvasConfig)) : undefined,
      metadata: { ...restMetadata },
    };

    try {
      await sceneApi.create(duplicated);
      set((state) => ({
        scenes: [duplicated, ...state.scenes],
      }));
      return duplicated;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  },

  createCategory: async (partial?: Partial<SceneCategory>) => {
    const now = Math.floor(Date.now() / 1000);
    const category: SceneCategory = {
      id: `cat_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
      name: i18n.t("editor:sceneStore.s_1"),
      icon: "folder",
      sortOrder: get().categories.length,
      createdAt: now,
      updatedAt: now,
      ...partial,
    };

    try {
      await sceneApi.saveCategory(category);
      set((state) => ({
        categories: [...state.categories, category],
      }));
      return category;
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  },

  updateCategory: async (id: string, updates: Partial<SceneCategory>) => {
    const { categories } = get();
    const index = categories.findIndex((c) => c.id === id);
    if (index === -1) return;

    const updatedCategory = {
      ...categories[index],
      ...updates,
      updatedAt: Math.floor(Date.now() / 1000),
    };

    set((state) => ({
      categories: state.categories.map((c) => (c.id === id ? updatedCategory : c)),
    }));

    try {
      await sceneApi.saveCategory(updatedCategory);
    } catch (err) {
      set((state) => ({
        categories: state.categories.map((c) => (c.id === id ? categories[index] : c)),
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  },

  deleteCategory: async (id: string) => {
    if (id === DEFAULT_CATEGORY_ID) return;

    const { categories, scenes } = get();
    const categoryToDelete = categories.find((c) => c.id === id);
    if (!categoryToDelete) return;

    const affectedScenes = scenes.filter((s) => s.categoryId === id);
    const updatedScenes = affectedScenes.map((s) => ({
      ...s,
      categoryId: DEFAULT_CATEGORY_ID,
    }));

    set((state) => ({
      categories: state.categories.filter((c) => c.id !== id),
      scenes: state.scenes.map((s) => {
        const updated = updatedScenes.find((u) => u.id === s.id);
        return updated || s;
      }),
    }));

    try {
      await sceneApi.deleteCategory(id);
      for (const scene of updatedScenes) {
        await sceneApi.update(scene);
      }
    } catch (err) {
      set((state) => ({
        categories: [categoryToDelete, ...state.categories].sort((a, b) => a.sortOrder - b.sortOrder),
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  },

  publishScene: async (id: string) => {
    const { scenes } = get();
    const scene = scenes.find((s) => s.id === id);
    if (!scene) return;

    const now = Math.floor(Date.now() / 1000);
    const updatedScene: SceneDSL = {
      ...scene,
      status: "published",
      publishedAt: now,
      updatedAt: now,
    };

    set((state) => ({
      scenes: state.scenes.map((s) => (s.id === id ? updatedScene : s)),
    }));

    try {
      await sceneApi.update(updatedScene);
      logger.info("SceneStore", "Scene published", { sceneId: id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("SceneStore", "Failed to publish scene", { sceneId: id, error: msg });
      set((state) => ({
        scenes: state.scenes.map((s) => (s.id === id ? scene : s)),
        error: msg,
      }));
    }
  },

  unpublishScene: async (id: string) => {
    const { scenes } = get();
    const scene = scenes.find((s) => s.id === id);
    if (!scene) return;

    const updatedScene: SceneDSL = {
      ...scene,
      status: "draft",
      updatedAt: Math.floor(Date.now() / 1000),
    };

    set((state) => ({
      scenes: state.scenes.map((s) => (s.id === id ? updatedScene : s)),
    }));

    try {
      await sceneApi.update(updatedScene);
      logger.info("SceneStore", "Scene unpublished", { sceneId: id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("SceneStore", "Failed to unpublish scene", { sceneId: id, error: msg });
      set((state) => ({
        scenes: state.scenes.map((s) => (s.id === id ? scene : s)),
        error: msg,
      }));
    }
  },

  bindSite: async (sceneId: string, siteId: string | null, options?: { reinheritWorkDir?: boolean }) => {
    const { scenes } = get();
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;

    // 换绑语义（reinheritWorkDir，第二十七轮刀4残项）：场景现值多半是**上个站点**的继承
    // 遗产，一律作废、以新站点为准；与旧语义合入本单 action 后只落一次库（原子写），
    // 消灭"setLocalWorkDir(null)+bindSite 两步"之间的崩溃半程窗口。
    const reinherit = options?.reinheritWorkDir === true;
    let targetWorkDir = scene.metadata?.localWorkDir as string | undefined;

    // 双向同步：若场景自身未设工作目录，但绑定的站点已配置了 local_workdir，则反向继承
    if (siteId && (reinherit || !targetWorkDir)) {
      try {
        const site = await getSite(siteId);
        const next = pickBindWorkDir(
          targetWorkDir,
          site?.local_workdir || undefined,
          reinherit ? "reinherit" : "inherit-if-empty",
        );
        if (next !== targetWorkDir) {
          targetWorkDir = next;
          logger.info("SceneStore", "Site local_workdir resolved on bind", { sceneId, siteId, dir: next, reinherit });
        }
      } catch (err) {
        logger.warn("SceneStore", "Failed to inspect site local_workdir on bind", { error: String(err) });
        // 换绑时读不到新站点目录 → 必须清旧值：留着上个站点的目录会把发布指向错误位置，
        // 指向空目录只是被门禁明确拦下（fail-closed）。旧语义维持现值不动。
        if (reinherit) targetWorkDir = undefined;
      }
    }

    const updated: SceneDSL = {
      ...scene,
      metadata: {
        ...scene.metadata,
        boundSiteId: siteId ?? undefined,
        localWorkDir: targetWorkDir ?? undefined,
      },
      updatedAt: Math.floor(Date.now() / 1000),
    };

    set((state) => ({
      scenes: state.scenes.map((s) => (s.id === sceneId ? updated : s)),
    }));

    try {
      await sceneApi.update(updated);

      // 正向同步：若场景已有 localWorkDir，确保站点也同步更新
      if (siteId && targetWorkDir) {
        try {
          const site = await getSite(siteId);
          if (site && site.local_workdir !== targetWorkDir) {
            await updateSite({ ...site, local_workdir: targetWorkDir });
            logger.info("SceneStore", "Site local_workdir synced on bind", { sceneId, siteId, sceneWorkDir: targetWorkDir });
          }
        } catch (err) {
          logger.warn("SceneStore", "Failed to sync site local_workdir on bind", { error: String(err) });
        }
      }

      logger.info("SceneStore", "Site bound", { sceneId, siteId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set((state) => ({
        scenes: state.scenes.map((s) => (s.id === sceneId ? scene : s)),
        error: msg,
      }));
    }
  },

  setLocalWorkDir: async (sceneId: string, dir: string | null) => {
    const { scenes } = get();
    const scene = scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const updated: SceneDSL = {
      ...scene,
      metadata: { ...scene.metadata, localWorkDir: dir ?? undefined },
      updatedAt: Math.floor(Date.now() / 1000),
    };
    set((state) => ({
      scenes: state.scenes.map((s) => (s.id === sceneId ? updated : s)),
    }));
    try {
      await sceneApi.update(updated);

      // 联动：同步更新已绑定站点的 local_workdir
      const boundSiteId = updated.metadata?.boundSiteId as string | undefined;
      if (boundSiteId && dir) {
        try {
          const site = await getSite(boundSiteId);
          if (site && site.local_workdir !== dir) {
            await updateSite({ ...site, local_workdir: dir });
            logger.info("SceneStore", "Site local_workdir synced", { sceneId, boundSiteId, dir });
          }
        } catch (err) {
          logger.warn("SceneStore", "Failed to sync site local_workdir", { error: String(err) });
        }
      }

      logger.info("SceneStore", "Local work dir set", { sceneId, dir });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set((state) => ({
        scenes: state.scenes.map((s) => (s.id === sceneId ? scene : s)),
        error: msg,
      }));
    }
  },
}));
