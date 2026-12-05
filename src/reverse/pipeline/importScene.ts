/**
 * 复刻草稿 → 可运维场景的落库准备（M4-B · Stage 6 接盘的纯函数半）。
 *
 * 物化器产出的 scene.draft.json 是"作业目录里的草稿"；落库前必须做三件事：
 * 1. **换全局唯一 id**（重复导入同一作业不能互相覆盖，也不能撞已有场景）；
 * 2. **name / metadata 归位**（boundSiteId / localWorkDir 与所选站点联动，
 *    双向同步铁律：两份副本一次写齐，不留"站点有目录场景没有"的半状态）；
 * 3. **保留复刻审计**（metadata.reverse 原样带入库，编辑器与修复回路靠它回源）。
 *
 * 纯函数：落库动作（sceneApi/store）由向导执行，本层可测。
 */
import i18n from "../../core/i18n";
import type { SceneDSL } from "../../types/scene";
import { ensureComponentCodes, maxComponentCode } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

export interface PrepareImportOptions {
  /** 现有场景 id 集合（含所有网站），用于唯一化 */
  existingIds: ReadonlySet<string>;
  /** 用户确认的站点名（缺省 = 草稿名） */
  name?: string;
  /** 目标站点（可空 = 不绑定站点，仅本地运维） */
  boundSiteId?: string | null;
  /** 联动写入的场景侧工作目录（= 站点 localWorkDir 或项目根） */
  localWorkDir?: string | null;
  /** 时间注入点（epoch 秒），确定性测试用 */
  now?: () => number;
  /** id 随机段注入点（测试确定性） */
  nonce?: () => string;
  /**
   * 注册表终检（2026-11-19 · P1-D）：宿主传入 `componentRegistry.has`。
   * 落库前对全部组件做一次类型普查 —— 反推产物里不允许出现编辑器不认识的组件类型
   * （未知 type 连属性面板/codegen/发布端都是未定义行为）。未知 type 原地降级为
   * `container`（与 validateProposal 的兜底承接位同一语义），并写
   * `metadata.reverse.importNotes` 留痕供修复回路消费。缺省（未传）= 不普查，
   * 行为与历史逐字节一致。
   */
  registryHas?: (type: string) => boolean;
}

function safeName(raw: string | undefined, fallback: string): string {
  const v = (raw ?? "").trim();
  return v.length > 0 ? v.slice(0, 80) : fallback;
}

/**
 * 未知 type 的兜底承接位。与 validateProposal.fallbackTypeForRole 的 container 分支同语义：
 * 不猜"这大概是个什么卡"，一律落容器级无假设组件，留 needs-review 比猜错省人。
 */
const IMPORT_FALLBACK_TYPE = "container";

/** 组件普查：返回（可能已降级的）组件数组与本次留痕条目。只读入参，产出新数组。 */
function surveyComponents(
  comps: SceneComponent[],
  registryHas: (type: string) => boolean,
  where: string,
  notes: string[],
): SceneComponent[] {
  return comps.map((c) => {
    if (!c || typeof c.type !== "string" || registryHas(c.type)) return c;
    notes.push(i18n.t(`reverse:importScene.t_1`, { p0: c.type, p1: IMPORT_FALLBACK_TYPE, p2: where, p3: c.id }));
    return { ...c, type: IMPORT_FALLBACK_TYPE };
  });
}

/**
 * 注册表终检：views / globalComponents / editorComponents 三处全量普查。
 * 组件树是扁平 id 引用结构（children 存 id），逐数组平铺检查即全覆盖。
 */
export function surveySceneComponents(draft: SceneDSL, registryHas: (type: string) => boolean): {
  next: SceneDSL;
  notes: string[];
} {
  const notes: string[] = [];
  const views = Array.isArray(draft.views)
    ? draft.views.map((v) => ({
        ...v,
        components: Array.isArray(v?.components)
          ? surveyComponents(v.components, registryHas, v.id ?? "view", notes)
          : v.components,
      }))
    : draft.views;
  const globalComponents = Array.isArray(draft.globalComponents)
    ? surveyComponents(draft.globalComponents, registryHas, "global", notes)
    : draft.globalComponents;
  const editorComponents = Array.isArray(draft.editorComponents)
    ? surveyComponents(draft.editorComponents, registryHas, "editor", notes)
    : draft.editorComponents;
  return { next: { ...draft, views, globalComponents, editorComponents }, notes };
}

/**
 * 由草稿场景构造落库场景。除 id/name/metadata（及 registryHas 终检降级）外原样透传
 * （views / theme / canvasConfig / apiConfig 等全部来自确定性物化，本层不加不减）。
 */
export function prepareImportedScene(draft: SceneDSL, opts: PrepareImportOptions): SceneDSL {
  const now = (opts.now ?? (() => Math.floor(Date.now() / 1000)))();
  const nonce = opts.nonce ?? (() => Math.random().toString(36).slice(2, 8));

  // 注册表终检（P1-D）：未传 registryHas 时不普查，行为与历史逐字节一致
  let working = draft;
  let importNotes: string[] = [];
  if (typeof opts.registryHas === "function") {
    const surveyed = surveySceneComponents(draft, opts.registryHas);
    working = surveyed.next;
    importNotes = surveyed.notes;
  }

  let id = "";
  for (let guard = 0; guard < 64; guard++) {
    id = `scene_${now}_${nonce()}`;
    if (!opts.existingIds.has(id)) break;
  }
  if (!id || opts.existingIds.has(id)) {
    throw new Error(i18n.t("reverse:importScene.s_2"));
  }

  const metadata: Record<string, unknown> = { ...(working.metadata ?? {}) };
  if (opts.boundSiteId) metadata.boundSiteId = opts.boundSiteId;
  else delete metadata.boundSiteId;
  if (opts.localWorkDir) metadata.localWorkDir = opts.localWorkDir;
  else delete metadata.localWorkDir;
  if (importNotes.length > 0) {
    const reverse = { ...(metadata.reverse as Record<string, unknown> ?? {}) };
    reverse.importNotes = importNotes;
    metadata.reverse = reverse;
  }

  // 组件编号在**落库时**就分配（而非等编辑器打开再懒迁移）：
  // 反推场景落库后 AI 可能先走 scene_read 读持久化真相 —— 此时若无编号，
  // AI 拿不到用户在面板上将看到的编号，两处口径分叉。views + globalComponents 合扫
  // 保证跨视图不重号；codeSeq 记高水位随场景持久化（删最大号后不回收）。
  const allComps = (working.views ?? []).flatMap((v) => v.components ?? []).concat(working.globalComponents ?? []);
  ensureComponentCodes(allComps);
  const codeSeq = maxComponentCode(allComps);

  return {
    ...working,
    id,
    name: safeName(opts.name, draft.name || i18n.t("reverse:importScene.s_3")),
    status: "draft",
    codeSeq,
    metadata,
    createdAt: now,
    updatedAt: now,
  };
}

/** 从磁盘 scene.draft.json 文本安全解析（结构校验：至少要有 views 数组与 reverse 审计） */
export function parseSceneDraftJson(text: string): SceneDSL | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  const s = v as SceneDSL | null;
  if (!s || typeof s !== "object") return null;
  if (!Array.isArray(s.views) || s.views.length === 0) return null;
  if (!s.metadata || typeof s.metadata !== "object" || !s.metadata.reverse) return null;
  return s;
}
