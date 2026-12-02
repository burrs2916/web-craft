/**
 * 【内部能力 · 不暴露 UI】2026-11-14 轻量窗口改造后，本窗口不再跑开工前置闸门；
 * 但「执行端就位的唯一判据 = 装 host 的窗口自己回的那声 pong」是外部 Agent 动手前的
 * 通用自检能力，纯函数层保留供其他入口 import。没有 UI 消费者 ≠ 死代码。
 *
 * 「AI 反推工作台」开工前置闸门 + 执行端就位（刀 59）。
 *
 * 这一刀补的是整条主线**唯一还没人管的一段**：工作台窗口里点「让 AI 开工」之后，
 * AI 的第一个 canvas_ops 动作到底有没有人接得住。
 *
 * 事实链（本轮实测核对，全部有位置）：
 * - `canvas_ops` 请求由 Rust 广播/定向投递，**唯一的应答方是 `CanvasOpsHost`**（src/canvasops/host.tsx）；
 * - `CanvasOpsHost` 只挂在 `SceneEditor`（src/editor/SceneEditor.tsx:696），SceneEditor 只在主窗口 `/editor` 路由里；
 * - 用户点反推入口时人站在「我的网站」页面上 —— 那一刻**没有任何窗口装着 host**；
 * - 于是 AI 的第一次 `scene_open` 只能等到 25s 超时（`WC_CANVAS_NO_EDITOR`），
 *   而 `scene_open` 恰恰是"把场景打开"的那个动作 —— **打开场景的手长在场景里面**，这是死锁。
 *
 * 本模块只解决三件事，且全部是**纯函数**（可在 node 里测，不碰 Tauri）：
 * ① 开工前把"必然失败"的条件拦下来（没目录 / 没助手 —— 2026-11-02 裁决后"助手没手"不再成立：
 *    工具默认全部开放，与 tools.rs / agentStore 同批改动、同一事实）；
 * ② 把"可能多问一句"的条件降级成警告（落点场景未知、场景没绑站点）；
 * ③ 定义"执行端就位"这件事的**唯一判据**：装了 host 的那个窗口自己回的一声 pong。
 *
 * 为什么不自己造第二套就绪判断：pong 由 CanvasOpsHost 发出 = "能接 canvas_ops 的那个组件亲口说它在"。
 * 换成在别处数窗口标题、看路由、猜 store，都是第二事实源，都会在真机上骗人。
 */

/** 线路协议归 canvasops（pong 的发出者在那一侧），这里原样转发，避免两处拼事件名 */
export {
  STAGE_EVENT,
  STAGE_ACK_EVENT,
  HOST_PING_EVENT,
  HOST_PONG_EVENT,
  type StageRequest,
  type StageAck,
  type HostPing,
  type HostPong,
} from "../../canvasops/presence";
import type { HostPong, StageAck, StageRequest } from "../../canvasops/presence";

/** 等待执行端就位的上限：AI 每次 canvas_ops 自己就要等 25s，这里比它短才有意义 */
export const STAGE_WAIT_MS = 12000;
/** ping 的补发间隔（首帧 pong 可能早于监听器挂好，靠重发兜住） */
export const PING_INTERVAL_MS = 500;

/** 硬闸门：这几条缺一个，AI 开工后必然撞墙，按钮不许放行 */
export type StudioHardGapCode =
  | "no_project_root"
  | "no_agent";

// 裁决（2026-11-02 李先生）：原 agent_no_canvas_ops / agent_no_file 两条硬闸门移除 ——
// 工具默认全部开放后，"助手没手"在运行层不可能发生，前置再拦就是骗人。

/** 软警告：不拦开工，但如实标出来（拦了就是把能跑的路也堵死） */
export type StudioWarningCode = "no_landing_scene" | "no_site_binding";

export interface StudioGap {
  code: StudioHardGapCode;
  /** 界面上那句人话 */
  label: string;
  /** 用户下一步点哪里 —— 不许出现"请联系开发者"这类无出口文案 */
  howToFix: string;
}

export interface StudioWarning {
  code: StudioWarningCode;
  label: string;
  note: string;
}

export interface StudioPreflightInput {
  projectRoot?: string | null;
  landingSceneId?: string | null;
  siteId?: string | null;
  /** 结构最小化：只吃判断需要的三个字段，测试可以塞裸对象 */
  agent?: { id: string; name?: string; toolIds?: string[] } | null;
}

export interface StudioPreflightResult {
  ok: boolean;
  gaps: StudioGap[];
  warnings: StudioWarning[];
  /** 顺手回显闸门看见的事实，界面直接显示，避免"界面说的和判的不是一套" */
  facts: {
    projectRoot: string;
    landingSceneId: string;
    siteId: string;
    agentName: string;
  };
}

const trim = (v: string | null | undefined): string => (typeof v === "string" ? v.trim() : "");

/**
 * 开工闸门。
 *
 * 判据来自工具面的真实依赖，不是感觉：
 * - 没目录 → 任务书第一段就是"实地读目录"，没有目录整条主线无输入；
 * - 没助手 → AgentChat 无人回答，`handoffToAi` 的指令会一直躺在 pending 里不发；
 * （原"助手没有 canvas_ops / 没有 file"两条判据已于 2026-11-02 裁决移除：工具全开，见 tools.rs。）
 */
export function runStudioPreflight(input: StudioPreflightInput): StudioPreflightResult {
  const gaps: StudioGap[] = [];
  const warnings: StudioWarning[] = [];

  const projectRoot = trim(input.projectRoot);
  const landingSceneId = trim(input.landingSceneId);
  const siteId = trim(input.siteId);
  const agent = input.agent ?? null;

  if (!projectRoot) {
    gaps.push({
      code: "no_project_root",
      label: "目标项目目录是空的",
      howToFix: "在左边那个输入框里填目录，或点右侧文件夹图标选一个静态前端项目（可以是它的 dist/build 目录）",
    });
  }
  if (!agent) {
    gaps.push({
      code: "no_agent",
      label: "右侧对话面板还没绑定助手",
      howToFix: "在对话面板顶部选一个助手；一个都没有就去「AI 助手」新建",
    });
  }

  if (!landingSceneId) {
    warnings.push({
      code: "no_landing_scene",
      label: "落点场景没随入口带进来",
      note: "AI 会自己按站点反查、实在查不到才问你一句；正常入口（站点卡片 → 工作目录）不会走到这里",
    });
  }
  if (landingSceneId && !siteId) {
    warnings.push({
      code: "no_site_binding",
      label: "落点场景没绑定站点",
      note: "素材桥 asset_import 会被 WC_CANVAS_NO_SITE 拒掉 —— AI 只能把文字与布局搭出来，图片得先绑站点再补",
    });
  }

  return {
    ok: gaps.length === 0,
    gaps,
    warnings,
    facts: { projectRoot, landingSceneId, siteId, agentName: agent?.name || agent?.id || "" },
  };
}

/** 闸门文案：一条一行，每条都自带出口 */
export function preflightGapText(result: StudioPreflightResult): string {
  if (result.ok) return "";
  return result.gaps.map((g) => `· ${g.label} —— ${g.howToFix}`).join("\n");
}

export type StudioRowTone = "ok" | "warn" | "bad";

export interface StudioCheckRow {
  key: "project_root" | "agent" | "agent_tools" | "landing_scene" | "site_binding";
  label: string;
  /** bad = 硬闸门（拦开工）；warn = 只提醒（不拦）；ok = 这一项是好的 */
  tone: StudioRowTone;
  text: string;
  /**
   * 这一行**代表**的硬闸门码。界面上"助手的手"一行可以同时代表两条闸门（缺 canvas_ops 与缺 file），
   * 所以锁死关系不是"红行数 = gap 数"，而是：**每个 gap 都被某一行代表，且被代表的都是 gap**
   * （一条闸门在界面上没人说 = 用户看不见却拦着；界面红而闸门不拦 = 骗人）。
   */
  gapCodes: StudioHardGapCode[];
}

/**
 * 界面用的前置清单（与 `runStudioPreflight` 同一次判定，界面与闸门不许各说各话）。
 */
export function preflightRows(result: StudioPreflightResult): StudioCheckRow[] {
  const gapCodes = new Set(result.gaps.map((g) => g.code));
  const warnCodes = new Set(result.warnings.map((w) => w.code));
  const f = result.facts;
  return [
    {
      key: "project_root",
      label: "目标目录",
      tone: f.projectRoot ? "ok" : "bad",
      text: f.projectRoot || "未填 —— 这是本工作台唯一需要你提供的输入",
      gapCodes: gapCodes.has("no_project_root") ? ["no_project_root"] : [],
    },
    {
      key: "agent",
      label: "对话助手",
      tone: gapCodes.has("no_agent") ? "bad" : "ok",
      text: gapCodes.has("no_agent") ? "右侧面板未绑定助手" : f.agentName,
      gapCodes: gapCodes.has("no_agent") ? ["no_agent"] : [],
    },
    {
      key: "agent_tools",
      label: "助手的手",
      tone: "ok",
      text: "工具全部默认开放（2026-11-02 裁决：不再逐助手勾）",
      gapCodes: [],
    },
    {
      key: "landing_scene",
      label: "落点场景",
      tone: warnCodes.has("no_landing_scene") ? "warn" : "ok",
      text: f.landingSceneId || "未随入口带入 —— AI 自己反查，最多问你一句",
      gapCodes: [],
    },
    {
      key: "site_binding",
      label: "站点绑定",
      tone: warnCodes.has("no_site_binding") ? "warn" : "ok",
      text: f.siteId ? `siteId=${f.siteId}（素材可落库）` : "落点场景未绑站点 —— 素材桥会被拒，先绑站点",
      gapCodes: [],
    },
  ];
}

/**
 * 默认助手：工具全开（2026-11-02 裁决）后，"有没有手"不再是挑人条件 ——
 * 任何助手都能装整站。这里只为"还没绑助手"的现场给一个确定性的默认（第一个）。
 * 专属助手（安装/运维）的**系统提示词**是否适合反推对话是另一回事，
 * 已挂接手卡 §4（工作台专属助手 / kickoff 覆盖人设），不在本刀自选。
 */
export function pickStudioAgent<T extends { id: string; toolIds?: string[] }>(
  agents: readonly T[] | null | undefined,
): T | null {
  if (!agents || agents.length === 0) return null;
  return agents[0];
}

// ─────────────── 跨窗暂存 / 就位（事件形状的纯裁决部分） ───────────────
// 线路名字与 payload 形状在 canvasops/presence.ts；这里只放**判断**。

/** 没有落点场景就不发暂存请求 —— 让主窗口"打开一个不知道是哪个的站"等于让它猜 */
export function buildStageRequest(sceneId: string | null | undefined, requestId: string): StageRequest | null {
  const id = trim(sceneId);
  return id ? { requestId, sceneId: id } : null;
}

export type PongVerdict =
  | { kind: "ignore" }
  | { kind: "ready"; sceneId: string; sceneName: string; windowLabel: string }
  | { kind: "wrong_scene"; expected: string; got: string; windowLabel: string };

/**
 * pong 裁决：只认**本次请求**的、而且必须是**落点场景**的就位。
 *
 * wrong_scene 不算就绪：编辑器开着但停在别的场景上，此刻任何写动作都会改到别人的站 ——
 * 这正是刀 45 花力气做窗口定向要防的事故，就绪判定没资格比它松。
 */
export function judgePong(
  pong: HostPong | null | undefined,
  requestId: string,
  expectedSceneId: string | null | undefined,
): PongVerdict {
  if (!pong || trim(pong.requestId) !== trim(requestId) || !trim(pong.sceneId)) return { kind: "ignore" };
  const expected = trim(expectedSceneId);
  if (expected && pong.sceneId !== expected) {
    return { kind: "wrong_scene", expected, got: pong.sceneId, windowLabel: pong.windowLabel ?? "" };
  }
  return {
    kind: "ready",
    sceneId: pong.sceneId,
    sceneName: pong.sceneName ?? "",
    windowLabel: pong.windowLabel ?? "",
  };
}

/** 暂存被拒时给用户的那句话（受理 ≠ 就位，文案不许假装就位） */
export function stageAckText(ack: StageAck): string {
  if (ack.ok) return `主窗口已收到打开场景 ${ack.sceneId} 的指令，等执行端确认…`;
  if (ack.error === "WC_STAGING_SCENE_NOT_FOUND") {
    return `主窗口里找不到场景 ${ack.sceneId}（可能已删除或本窗口场景列表还没刷出来）`;
  }
  return ack.error ? `主窗口受理失败：${ack.error}` : "主窗口没有受理这次暂存请求";
}

/**
 * 开工结果文案。
 * 就绪与不就位都必须说清"接下来看什么"：用户第一次真机联调时，这句就是他判断
 * "AI 到底动没动手"的唯一线索。
 */
export function kickoffNoticeText(ready: boolean, detail: string): string {
  return ready
    ? `开工指令已发出，执行端已就位（${detail}）—— 现在看主窗口画布，它应当开始变化`
    : `开工指令已发出，但执行端未确认就位（${detail}）—— AI 读目录这段照常跑；第一次动画布会超时，请把主窗口停在目标站点的编辑器上，然后在对话里说「继续」`;
}

/** 就位超时（没开工）的文案：把选择权交回用户，不自动放行也不静默失败 */
export function stageTimeoutText(detail: string, canForce: boolean): string {
  const base = `执行端 ${STAGE_WAIT_MS / 1000}s 内没就位（${detail}）。`;
  return canForce
    ? `${base}可以再等等或直接「强行开工」：强行开工后 AI 只读目录不动画布，你把编辑器打开后说「继续」即可`
    : `${base}请先在「我的网站」打开该站点的编辑器，再点一次开工`;
}
