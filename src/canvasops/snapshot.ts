import i18n from "../core/i18n";
/**
 * canvasops/snapshot —— 场景检查点的"快照内容与回放校验"纯逻辑（刀 46）。
 *
 * 为什么整份切片而不是 diff：恢复必须是**确定性一步**。增量重放要处理顺序、幂等、
 * 半失败（第 7 条应用失败怎么办），风险远大于收益；而场景切片实测几百 KB 量级，
 * 存 20 版也才十 MB 级，换来的是"回到 AI 执行前"这条承诺可以无条件兑现。
 *
 * 快照覆盖面必须包含 undo 无法覆盖的类别，否则该表没有存在意义：
 *   undo 覆盖 = components / layers / canvasConfig（history.ts:65）
 *   undo 不覆盖 = views / theme / apiConfig / dataSources / eventBindings ← 全靠本快照
 *
 * 本文件零运行时依赖（不 import store / 不 import Tauri），因此可进 node 直渲单测。
 */

export const SNAPSHOT_VERSION = 1 as const;

export interface SceneSnapshot {
  version: number;
  takenAt: number;
  /** 触发原因（进 label，用户在 UI 里看的就是它） */
  reason: string;
  views: unknown[];
  globalComponents: unknown[];
  activeViewId: string;
  canvasConfig: unknown;
  theme: unknown | null;
  apiConfig: unknown;
  dataSources: unknown[];
  /** 事件绑定：undo 无法恢复它，必须单独快照（可能在 view 内，也可能是顶层） */
  eventBindings: unknown[];
}

/** 可快照源：editorStore 的结构子集（避免 import 编辑器类型造成耦合） */
export interface SnapshotSource {
  views?: unknown[];
  globalComponents?: unknown[];
  activeViewId?: string;
  canvasConfig?: unknown;
  theme?: unknown | null;
  apiConfig?: unknown;
  dataSources?: unknown[];
  eventBindings?: unknown[];
  components?: unknown[];
  layers?: unknown[];
}

/**
 * 深拷贝一份"纯数据"快照：store 是 immer 态，直接引用会把 draft 对象带出去，
 * 后续用户编辑就会污染已存档内容（那是最坏的一种"假存档"）。
 */
function plain<T>(value: T): T {
  return value === undefined || value === null ? value : (JSON.parse(JSON.stringify(value)) as T);
}

export function buildSnapshot(source: SnapshotSource, reason: string, takenAt = Date.now()): SceneSnapshot {
  const views = Array.isArray(source.views) ? plain(source.views) : [];
  return {
    version: SNAPSHOT_VERSION,
    takenAt,
    reason,
    views,
    globalComponents: Array.isArray(source.globalComponents) ? plain(source.globalComponents) : [],
    activeViewId: typeof source.activeViewId === "string" ? source.activeViewId : String((views[0] as { id?: unknown } | undefined)?.id ?? ""),
    canvasConfig: plain(source.canvasConfig ?? null),
    theme: source.theme === undefined ? null : plain(source.theme),
    apiConfig: plain(source.apiConfig ?? null),
    dataSources: Array.isArray(source.dataSources) ? plain(source.dataSources) : [],
    eventBindings: Array.isArray(source.eventBindings) ? plain(source.eventBindings) : [],
  };
}

export interface SnapshotSummary {
  viewCount: number;
  componentCount: number;
  hasTheme: boolean;
  dataSourceCount: number;
  eventBindingCount: number;
}

/** 视图/组件计数（恢复前向用户展示该版本的规模概要，不展开全量 JSON） */
export function summarizeSnapshot(snap: SceneSnapshot): SnapshotSummary {
  let componentCount = snap.globalComponents.length;
  let eventBindingCount = snap.eventBindings.length;
  for (const v of snap.views) {
    const view = v as { components?: unknown[]; eventBindings?: unknown[] };
    componentCount += Array.isArray(view?.components) ? view.components.length : 0;
    eventBindingCount += Array.isArray(view?.eventBindings) ? view.eventBindings.length : 0;
  }
  return {
    viewCount: snap.views.length,
    componentCount,
    hasTheme: Boolean(snap.theme),
    dataSourceCount: snap.dataSources.length,
    eventBindingCount,
  };
}

export type SnapshotValidation =
  | { ok: true; snapshot: SceneSnapshot; notes: string[] }
  | { ok: false; error: string };

/**
 * 回放宽进严出：坏 JSON / 版本不符 / 没有可用视图 → 一律拒绝恢复。
 * 恢复是破坏性动作，宁可返回"该版本无法读取"，也不能将半成品写入编辑器再自动保存落库。
 */
export function validateSnapshot(raw: string | unknown): SnapshotValidation {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: i18n.t(`canvasops:snapshot.t_1`, { p0: e instanceof Error ? e.message : String(e) }) };
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, error: i18n.t("canvasops:snapshot.error_2") };
  }
  const s = data as Partial<SceneSnapshot>;
  if (s.version !== SNAPSHOT_VERSION) {
    return { ok: false, error: i18n.t(`canvasops:snapshot.t_3`, { p0: String(s.version), p1: SNAPSHOT_VERSION }) };
  }
  if (!Array.isArray(s.views) || s.views.length === 0) {
    return { ok: false, error: i18n.t("canvasops:snapshot.error_4") };
  }
  const badView = s.views.findIndex((v) => !v || typeof (v as { id?: unknown }).id !== "string" || !Array.isArray((v as { components?: unknown }).components));
  if (badView >= 0) {
    return { ok: false, error: i18n.t(`canvasops:snapshot.t_5`, { p0: badView + 1 }) };
  }

  const notes: string[] = [];
  const snapshot: SceneSnapshot = {
    version: SNAPSHOT_VERSION,
    takenAt: typeof s.takenAt === "number" ? s.takenAt : 0,
    reason: typeof s.reason === "string" ? s.reason : "",
    views: s.views,
    globalComponents: Array.isArray(s.globalComponents) ? s.globalComponents : [],
    activeViewId: typeof s.activeViewId === "string" && s.views.some((v) => (v as { id: string }).id === s.activeViewId)
      ? s.activeViewId
      : (s.views[0] as { id: string }).id,
    canvasConfig: s.canvasConfig ?? null,
    theme: s.theme ?? null,
    apiConfig: s.apiConfig ?? null,
    dataSources: Array.isArray(s.dataSources) ? s.dataSources : [],
    eventBindings: Array.isArray(s.eventBindings) ? s.eventBindings : [],
  };
  if (snapshot.activeViewId !== s.activeViewId) {
    notes.push(i18n.t("canvasops:snapshot.s_6"));
  }
  if (!Array.isArray(s.dataSources)) notes.push(i18n.t("canvasops:snapshot.s_7"));
  return { ok: true, snapshot, notes };
}

/** AI 自动快照的 label（UI 中需直观区分「这是 AI 编辑前的自动存档」） */
export function agentSnapshotLabel(action: string): string {
  return i18n.t(`canvasops:snapshot.t_8`, { p0: action });
}
