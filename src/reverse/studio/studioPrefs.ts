/**
 * 刀 82（2026-11-02 李先生：「目标项目目录一旦设定就持久化，不要每次重选；工作要有记忆」）
 *
 * 工作台偏好的落点：localStorage `webcraft-reverse-studio-prefs`（照 connectionPrefs.ts 惯例，
 * 非关键 UX 状态不进库）。存两份：
 *   · bySite —— 站点 → 目标目录（同站点下次直接恢复）；
 *   · last   —— 最后一次用的完整上下文（通用入口无 siteId 时的恢复源）。
 * 恢复优先级（resolveStudioContext）：本次 URL query > 该站点记忆 > 最后一次记忆。
 * 全部函数纯、可测；storage 异常静默（隐私模式/配额）。
 */
export interface StudioRemembered {
  siteId?: string;
  siteName?: string;
  domain?: string;
  sceneId?: string;
  /** 参考项目（源）目录 —— 只读蓝图。 */
  projectRoot?: string;
  /** 刀 90 两目录制：代码输出目录（= 站点的"工作目录"），publishScene 写这里。 */
  outputDir?: string;
  /** 刀 91 · ㉗：AI 扫栈报告的栈名（喂 stackMapping 决定孪生出口 framework；空 = V1 static-html）。 */
  targetStack?: string;
}
export interface StudioPrefs {
  last?: StudioRemembered;
  bySite?: Record<string, StudioRemembered>;
}

const KEY = "webcraft-reverse-studio-prefs";

function readPrefs(): StudioPrefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as StudioPrefs) : {};
  } catch {
    return {};
  }
}

function writePrefs(p: StudioPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* 隐私模式 / 配额超限：记忆丢失可接受，功能不炸 */
  }
}

/** 记住本次工作台上下文（只记非空字段；无 projectRoot 的半截上下文不覆盖已有记忆）。 */
export function rememberStudioContext(ctx: StudioRemembered): void {
  const cleaned: StudioRemembered = {
    siteId: ctx.siteId?.trim() || undefined,
    siteName: ctx.siteName?.trim() || undefined,
    domain: ctx.domain?.trim() || undefined,
    sceneId: ctx.sceneId?.trim() || undefined,
    projectRoot: ctx.projectRoot?.trim() || undefined,
    outputDir: ctx.outputDir?.trim() || undefined,
    targetStack: ctx.targetStack?.trim() || undefined,
  };
  const p = readPrefs();
  p.last = { ...(p.last ?? {}), ...stripUndefined(cleaned) };
  if (cleaned.siteId && (cleaned.projectRoot || cleaned.outputDir)) {
    p.bySite = { ...(p.bySite ?? {}), [cleaned.siteId]: stripUndefined(cleaned) };
  }
  writePrefs(p);
}

/** 读某站点记忆（无 siteId 或未记过 ⇒ null）。 */
export function recallSiteContext(siteId: string | undefined | null): StudioRemembered | null {
  if (!siteId) return null;
  return readPrefs().bySite?.[siteId] ?? null;
}

/** 读最后一次记忆（通用入口用）。 */
export function recallLastContext(): StudioRemembered | null {
  return readPrefs().last ?? null;
}

/** 纯函数：合并优先级 —— 本次(query) > 该站点记忆 > 最后一次记忆。逐字段合，不整包覆盖。 */
export function resolveStudioContext(
  fromQuery: StudioRemembered,
  siteMemory: StudioRemembered | null,
  lastMemory: StudioRemembered | null,
): StudioRemembered {
  return {
    ...stripUndefined(lastMemory ?? {}),
    ...stripUndefined(siteMemory ?? {}),
    ...stripUndefined(fromQuery),
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") out[k] = v;
  return out as Partial<T>;
}
