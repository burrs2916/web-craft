/**
 * 【内部能力 · 不暴露 UI】2026-11-14 轻量窗口改造后不再由该窗口发起跨窗就位探测；
 * 但 ping/pong 编排与场景落点校验是外部 Agent 链路的通用能力，纯编排层保留供别处 import。
 * 没有 UI 消费者 ≠ 死代码。
 *
 * 开工前的「执行端就位」编排（刀 59）。
 *
 * 为什么单独一个文件：这段是**异步 + 跨窗**的，塞进页面组件里就测不到（本仓库的可测纪律
 * 是纯函数 / 可注入依赖）。这里把 Tauri 的 emit/listen/时钟全部当参数收进来，页面只负责
 * 传真实实现，测试传假的 —— 裁决逻辑一份，不存在"测的是一套、跑的是另一套"。
 *
 * 一次开工探测做三件事，顺序有讲究：
 * ① 有落点就先请主窗口把那个场景打开（`STAGE_EVENT`）；
 * ② 持续 ping（`HOST_PING_EVENT`），直到装着 CanvasOpsHost 的窗口回 pong；
 * ③ pong 里的场景必须是落点场景 —— 编辑器开着但停在别人家不算就位（`judgePong`）。
 *
 * 探测**不改变任何状态**：它只回答"现在动手会不会有人接住"。真正的装载仍然走
 * setActiveScene → SceneEditor 效应这条既有路径，这里没有第二条。
 */
import i18n from "../../core/i18n";
import {
  HOST_PING_EVENT,
  HOST_PONG_EVENT,
  STAGE_ACK_EVENT,
  STAGE_EVENT,
  type HostPing,
  type HostPong,
  type StageAck,
  type StageRequest,
} from "../../canvasops/presence";
import { PING_INTERVAL_MS, STAGE_WAIT_MS, buildStageRequest, judgePong, stageAckText } from "./preflight";

export interface StageProbeDeps {
  emit: (event: string, payload: unknown) => Promise<void>;
  listen: <T>(event: string, handler: (payload: T) => void) => Promise<() => void>;
  now: () => number;
  setIntervalFn: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalFn: (handle: ReturnType<typeof setInterval>) => void;
}

export interface StageProbeInput {
  requestId: string;
  /** 空串 = 落点未知：不请主窗口开场景，只探现场（编辑器可能本来就开着） */
  landingSceneId: string;
  waitMs?: number;
  /** 只给单测压缩用；运行时一律用 PING_INTERVAL_MS */
  pingIntervalMs?: number;
}

export interface StageProbeResult {
  ready: boolean;
  /** 给人看的那一句：就位说清是哪个窗哪个场景，没就位说清卡在哪 */
  detail: string;
  /**
   * pong 里那个窗口的 label（刀 60）。
   *
   * 为什么要把机器可读的身份带出来，而不是让调用方去解析 `detail`：自检要**指哪打哪** ——
   * pong 说"窗口 main 在"，探针就必须打给 main，这样"说在的窗口"与"真应答的窗口"才是同一个。
   * 靠解析中文文案拿 label，是把自己的正确性押在标点符号上。未就位时为空串（不猜窗口）。
   */
  windowLabel: string;
  /** pong 报出的落点场景 id；未就位为空串 */
  sceneId: string;
  /** pong 报出的场景名（仅用于展示）；未就位为空串 */
  sceneName: string;
}

/** 一次性对账 id：pong/ack 都要认这个，避免把上一轮的应答当成本轮的 */
export function newStageRequestId(nowMs: number): string {
  return `stage-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function stageAndProbe(input: StageProbeInput, deps: StageProbeDeps): Promise<StageProbeResult> {
  const waitMs = input.waitMs ?? STAGE_WAIT_MS;
  const stageReq: StageRequest | null = buildStageRequest(input.landingSceneId, input.requestId);

  return new Promise<StageProbeResult>((resolve) => {
    let settled = false;
    let wrongScene = "";
    let ackNote = "";
    const cleanups: Array<() => void> = [];

    const finish = (r: StageProbeResult) => {
      if (settled) return;
      settled = true;
      for (const f of cleanups) {
        try {
          f();
        } catch {
          /* 清理失败不该改变结论 */
        }
      }
      resolve(r);
    };

    const ping = () => {
      const payload: HostPing = { requestId: input.requestId };
      void Promise.resolve(deps.emit(HOST_PING_EVENT, payload)).catch(() => undefined);
    };

    void deps
      .listen<HostPong>(HOST_PONG_EVENT, (payload) => {
        const v = judgePong(payload, input.requestId, stageReq?.sceneId ?? "");
        if (v.kind === "ready") {
          finish({
            ready: true,
            detail: i18n.t(`reverse:staging.t_2`, { p0: v.windowLabel || i18n.t("reverse:staging.s_1"), p1: v.sceneName || v.sceneId }),
            windowLabel: v.windowLabel || "",
            sceneId: v.sceneId,
            sceneName: v.sceneName || "",
          });
        } else if (v.kind === "wrong_scene") {
          // 不算就位，但这是很有用的事实：差一次场景切换，不是差一个编辑器
          wrongScene = i18n.t(`reverse:staging.t_3`, { p0: v.got });
        }
      })
      .then((un) => {
        if (settled) un();
        else cleanups.push(un);
      })
      .catch(() => undefined);

    void deps
      .listen<StageAck>(STAGE_ACK_EVENT, (payload) => {
        if (!payload || payload.requestId !== input.requestId) return;
        ackNote = stageAckText(payload);
        // 主窗口刚把场景切过去：立刻补一次探针，不等下一个间隔
        if (payload.ok) ping();
      })
      .then((un) => {
        if (settled) un();
        else cleanups.push(un);
      })
      .catch(() => undefined);

    if (stageReq) void Promise.resolve(deps.emit(STAGE_EVENT, stageReq)).catch(() => undefined);
    ping();

    const startedAt = deps.now();
    const timer = deps.setIntervalFn(() => {
      if (deps.now() - startedAt >= waitMs) {
        finish({
          ready: false,
          detail:
            wrongScene ||
            (ackNote ? i18n.t(`reverse:staging.t_4`, { p0: ackNote }) : i18n.t("reverse:staging.s_5")),
          // 未就位就不带窗口身份：拿一个没验过的 label 去打探针，打中了也是巧合
          windowLabel: "",
          sceneId: "",
          sceneName: "",
        });
        return;
      }
      ping();
    }, input.pingIntervalMs ?? PING_INTERVAL_MS);
    cleanups.push(() => deps.clearIntervalFn(timer));
  });
}
