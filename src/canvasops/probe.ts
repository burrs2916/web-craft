/**
 * 执行端自检（刀 60）—— 不经过模型，用 AI 的**同一条链路**发一次只读请求，看有没有人真应答。
 *
 * ## 这一刀买的是什么
 * 四十多轮下来这条链路的人工证据是 0：`canvas_ops` 请求 → Rust 在途登记 → 前端
 * `CanvasOpsHost` 裁决执行 → `canvas_ops_reply` 回包 → Rust resolve → 返回调用方。
 * 每次问"到底通不通"，只能靠"发起一次 AI 对话然后干等 25s 超时"，于是要么没人去验，
 * 要么验一次花掉一次模型配额。**自检把验证成本从"一轮对话"降到"一次点击"**，
 * 之后每次开工作台都自动产生一次真机证据。
 *
 * ## 为什么必须由 Rust 侧的 `canvas_ops_probe` 命令走
 * 前端自己 `emit("canvas-ops-request")` 也能惊动 host，但那条路没有在途登记、没有超时口径、
 * 没有来源校验 —— 测出来的是"事件能广播"，不是"AI 的调用能拿到回包"。**假的绿灯比红灯更坏**，
 * 所以这里一个事件都不自己发，只调 Rust 命令，让链路一份、事实一份。
 *
 * ## 边界（刻意的，别为了"顺手"扩）
 * - 只跑读动作，且 Rust 侧连 `window_list` 都拒（它由 Rust 就地应答，不经过前端执行端）；
 * - 写动作一律 `WC_PROBE_WRITE_FORBIDDEN`：写必须留在 AI 工具面上过权限卡 + 首次写自动检查点；
 * - 本模块**不参与开工闸门**（刀 59 的硬闸门语义保持原样）。自检失败是重要事实，
 *   但把"能不能读画布"升级成拦开工的新闸门，属于改产品口径，未拍板不动。
 */
import i18n from "../core/i18n";
import type { HostPong } from "./presence";

/** 与 Rust `interface::commands::canvas_ops::canvas_ops_probe` 同名（注册见 lib.rs） */
export const CANVAS_OPS_PROBE_COMMAND = "canvas_ops_probe";

/** 自检默认动作：overview 是"最便宜且最能说明问题"的一次读 —— 它要真场景才答得出 */
export const PROBE_DEFAULT_ACTION = "overview";

/**
 * 探针留痕文件的**相对**位置（相对应用日志目录）。刀 67 起 Rust 侧每次自检都往这里追加一行，
 * 于是"上一次真机往返"第一次变成自动化轮能自己回读的事实。
 *
 * 这里是 Rust `PROBE_LOG_FILE`（`interface/commands/canvas_ops.rs`）的第二处出现，
 * 所以有源码级测试逐项比对（见 `__tests__/probe.test.ts` 的"留痕文件名双端同字"）——
 * 界面上指的路径若和 Rust 写的文件名不一致，比不指更坏：用户会去一个永远没有内容的文件里找证据。
 */
export const PROBE_LOG_FILE_NAME = "canvas-ops-probe.log";

/** invoke 可注入：单测塞假 invoke 跑真裁决，不碰 Tauri */
export type ProbeInvoke = (cmd: string, args: Record<string, unknown>) => Promise<unknown>;

export interface ProbeOptions {
  action?: string;
  args?: Record<string, unknown>;
  /** 定向窗口：填 pong 的 windowLabel = 指哪打哪，证的才是"说在的那个窗口真能应答" */
  windowLabel?: string | null;
  waitSecs?: number;
  invoke?: ProbeInvoke;
}

export interface ProbeAnswered {
  kind: "answered";
  action: string;
  elapsedMs: number;
  targetWindow: string;
  /** 执行端回包原文（overview 时含 scene/componentCount 等），界面只取要展示的字段 */
  data: unknown;
  /**
   * 刀 67b：这一条自检有没有真写进探针日志。**可选是刻意的** ——
   * `undefined`/`null` = 这一包压根没带留痕状态（跑的是没含刀 67 的构建），
   * 与 `logged:false`（带了、但 Rust 没写成）是两件事，界面必须分开说。
   */
  trace?: ProbeTrace | null;
}

/** Rust 侧留痕的回报（`probeLogged` / `probeLogPath` 两键的忠实形状，不加工） */
export interface ProbeTrace {
  /** true = 这一条已经落到探针日志里了 */
  logged: boolean;
  /** 写成功时 Rust 给的绝对路径；没给就是空串（不许拿相对名冒充路径） */
  path: string;
}

export interface ProbeProblem {
  kind: "refused" | "failed" | "unavailable";
  code: string;
  message: string;
  /**
   * 刀 67c：新构建的失败包（`ok:false`）与应答包同形，也带留痕回执。
   * `undefined`/`null` = 这一包没有回执可谈 —— 旧构建（失败走 reject）、命令不存在、
   * 或看不懂的包。界面在有回执时照常说三种实话，没回执时只许指路，绝不声称。
   */
  trace?: ProbeTrace | null;
}

export type ProbeOutcome = ProbeAnswered | ProbeProblem;

/** 错误串口径与工具侧一致：`WC_XXX: 说明`。取不到前缀就整串当消息 */
export function probeErrorCode(raw: unknown): { code: string; message: string } {
  const msg =
    typeof raw === "string"
      ? raw
      : raw && typeof raw === "object"
        ? String((raw as { message?: unknown }).message ?? JSON.stringify(raw))
        : String(raw ?? "");
  const idx = msg.indexOf(":");
  const head = idx > 0 ? msg.slice(0, idx).trim() : "";
  if (/^WC_[A-Z_]+$/.test(head)) return { code: head, message: msg.slice(idx + 1).trim() };
  return { code: msg ? "WC_PROBE_UNKNOWN" : "WC_PROBE_EMPTY", message: msg };
}

/** 命令不存在 = 跑的是没带自检的旧构建，别把它报成"执行端不应答"（那会把人引向错误的排查方向） */
function isMissingCommand(msg: string): boolean {
  return /not found/i.test(msg) && /canvas_ops_probe/.test(msg);
}

const defaultInvoke: ProbeInvoke = async (cmd, args) => {
  // 动态 import：node 单测走注入的假 invoke，永远不该在导入期碰 Tauri
  const mod = await import("@tauri-apps/api/core");
  return mod.invoke(cmd, args);
};

/**
 * 取留痕回报（刀 67b）。判据只有三条，且**宁缺毋滥**：
 * `probeLogged` 不是布尔 → `null`（这一包没带状态，可能是没含刀 67 的构建，不许替它声称写过）；
 * 是布尔 → 照搬，路径只认非空字符串（缺键/空串一律 `""`，界面据此改口）。
 */
export function readProbeTrace(reply: Record<string, unknown>): ProbeTrace | null {
  const logged = reply.probeLogged;
  if (typeof logged !== "boolean") return null;
  const raw = reply.probeLogPath;
  return { logged, path: typeof raw === "string" ? raw.trim() : "" };
}

/**
 * 跑一次自检。**不抛异常**：任何失败都折成 outcome，界面负责如实说，调用方不需要 try。
 */
export async function probeCanvasOps(opts: ProbeOptions = {}): Promise<ProbeOutcome> {
  const action = (opts.action ?? PROBE_DEFAULT_ACTION).trim() || PROBE_DEFAULT_ACTION;
  const invoke = opts.invoke ?? defaultInvoke;
  const windowLabel = typeof opts.windowLabel === "string" ? opts.windowLabel.trim() : "";
  try {
    const reply = (await invoke(CANVAS_OPS_PROBE_COMMAND, {
      input: {
        action,
        args: opts.args ?? {},
        ...(windowLabel ? { windowLabel } : {}),
        ...(typeof opts.waitSecs === "number" ? { waitSecs: opts.waitSecs } : {}),
      },
    })) as {
      ok?: unknown;
      action?: unknown;
      elapsedMs?: unknown;
      targetWindow?: unknown;
      data?: unknown;
      error?: unknown;
      probeLogged?: unknown;
      probeLogPath?: unknown;
    } | null;
    if (!reply || typeof reply !== "object") {
      return {
        kind: "failed",
        code: "WC_PROBE_BAD_REPLY",
        message: i18n.t(`canvasops:probe.t_1`, { p0: JSON.stringify(reply ?? null) }),
      };
    }
    if (reply.ok === false) {
      // 刀 67c：Rust 的失败出口回结构化包（error 原文 + 回执），分类规则与旧 Err 通道
      // 一字不差 —— WC_PROBE_* 是设计拒绝，其余是真故障。本刀只买回执，不改判定。
      // error 键不是字符串就不是我们认识的失败包：照旧报"看不懂"，不猜。
      if (typeof reply.error !== "string") {
        return {
          kind: "failed",
          code: "WC_PROBE_BAD_REPLY",
          message: i18n.t(`canvasops:probe.t_2`, { p0: JSON.stringify(reply) }),
        };
      }
      const parsed = probeErrorCode(reply.error);
      return {
        kind: parsed.code.startsWith("WC_PROBE_") ? "refused" : "failed",
        code: parsed.code,
        message: parsed.message,
        trace: readProbeTrace(reply),
      };
    }
    if (reply.ok !== true) {
      return {
        kind: "failed",
        code: "WC_PROBE_BAD_REPLY",
        message: i18n.t(`canvasops:probe.t_3`, { p0: JSON.stringify(reply) }),
      };
    }
    return {
      kind: "answered",
      action: typeof reply.action === "string" ? reply.action : action,
      elapsedMs: typeof reply.elapsedMs === "number" ? reply.elapsedMs : 0,
      // targetWindow 是 Rust 侧实际投递的窗口（null = 广播）；界面不许拿它冒充 pong 的窗口
      targetWindow: typeof reply.targetWindow === "string" ? reply.targetWindow : "",
      data: reply.data,
      // 刀 67b：留痕状态跟着结果走 —— 界面说"已留痕"的唯一依据就是这里的 true
      trace: readProbeTrace(reply),
    };
  } catch (err) {
    const { code, message } = probeErrorCode(err instanceof Error ? err.message : err);
    if (isMissingCommand(message) || code === "WC_PROBE_UNKNOWN" && isMissingCommand(String(err))) {
      return {
        kind: "unavailable",
        code: "WC_PROBE_NO_COMMAND",
        message: i18n.t("canvasops:probe.message_4"),
      };
    }
    // 探针自己不许（WC_PROBE_*）与真链路失败（WC_CANVAS_*）是两种性质：前者是设计，后者是故障
    return { kind: code.startsWith("WC_PROBE_") ? "refused" : "failed", code, message };
  }
}

// ─────────────── 界面文案（纯函数，与判定同源） ───────────────

export interface ProbeRow {
  tone: "ok" | "warn" | "bad";
  text: string;
}

/** overview 回包里取场景名与件数；取不到就照实说"应答了但没读出场景" */
function readOverview(data: unknown): { sceneName: string; sceneId: string; count: number | null } {
  const d = (data ?? {}) as Record<string, unknown>;
  const scene = (d.scene ?? {}) as Record<string, unknown>;
  const count = typeof d.componentCount === "number" ? d.componentCount : null;
  return {
    sceneName: typeof scene.name === "string" ? scene.name : "",
    sceneId: typeof scene.id === "string" ? scene.id : typeof scene.sceneId === "string" ? scene.sceneId : "",
    count,
  };
}

/**
 * 自检结果 → 一行话。
 *
 * 口径纪律：**"就位"这个词只属于 pong**。这一行说的是"工具面应答了没有"，
 * 不许写成"执行端已就位"，否则两处事实源将来对不上账时没人知道该信谁。
 */
export function probeRowText(outcome: ProbeOutcome | null, windowLabelHint = ""): ProbeRow {
  if (!outcome) return { tone: "warn", text: i18n.t("canvasops:probe.text_5") };
  if (outcome.kind === "answered") {
    const o = readOverview(outcome.data);
    const where = outcome.targetWindow || windowLabelHint || i18n.t("canvasops:probe.s_6");
    const what = o.count === null ? i18n.t("canvasops:probe.s_8") : i18n.t(`canvasops:probe.t_7`, { p0: o.count });
    const scene = o.sceneName || o.sceneId || i18n.t("canvasops:probe.s_9");
    return {
      tone: "ok",
      text: i18n.t(`canvasops:probe.t_10`, { p0: where, p1: outcome.action, p2: scene, p3: what, p4: outcome.elapsedMs }),
    };
  }
  if (outcome.kind === "refused") {
    return { tone: "warn", text: i18n.t(`canvasops:probe.t_11`, { p0: outcome.code, p1: outcome.message }) };
  }
  if (outcome.kind === "unavailable") {
    return { tone: "warn", text: outcome.message };
  }
  return { tone: "bad", text: i18n.t(`canvasops:probe.t_12`, { p0: outcome.code, p1: outcome.message }) };
}

/**
 * 刀 63：自检顺带把**装配账**说一句。
 *
 * 为什么挂在这里：overview 现在自带 `assembly`（刀 63），于是"这个站有多少件装上了但画布上看不见"
 * 第一次有了一个**不花模型配额、不发起对话**就能看到的位置 —— 用户点一下自检就知道了。
 *
 * 口径纪律：这一句只报**场景健康**，不去改 `probeRowText` 的 tone。
 * tone 说的是"链路通不通"，这一句说的是"装得对不对"，两件事混在一起，
 * 将来对不上账时没人知道该信谁（与 pong/自检 分家同理）。
 */
export function probeAssemblyNote(outcome: ProbeOutcome | null): string {
  if (!outcome || outcome.kind !== "answered") return "";
  const d = (outcome.data ?? {}) as Record<string, unknown>;
  const raw = d.assembly;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return ""; // 没带账（旧构建）就闭嘴，不猜
  const asm = raw as Record<string, unknown>;
  if (typeof asm.error === "string") {
    return i18n.t(`canvasops:probe.t_13`, { p0: asm.error });
  }
  const invisible = typeof asm.notRenderedRoots === "number" ? asm.notRenderedRoots : null;
  const roots = typeof asm.rootComponentTotal === "number" ? asm.rootComponentTotal : null;
  if (invisible === null) return "";
  if (invisible === 0) {
    return roots === 0
      ? i18n.t("canvasops:probe.s_14")
      : i18n.t(`canvasops:probe.t_15`, { p0: roots });
  }
  const issues = Array.isArray(asm.needsAttention)
    ? (asm.needsAttention as Array<{ issue?: unknown; count?: unknown }>)
    : [];
  const brief = issues.map((x) => `${String(x.issue)}×${String(x.count)}`).join(" / ");
  return (
    i18n.t(`canvasops:probe.t_25`, { p0: invisible, p1: brief ? `(${brief})` : "" }) +
    i18n.t("canvasops:probe.s_16")
  );
}

/**
 * pong 与自检会不会打架？会 —— 而且这一架很有价值。
 * pong 说"我这有个执行端"，自检说"我发了请求没人回"：说明那个窗口的 host 挂着但接不住请求
 * （多半是 HMR 把组件改坏了/窗口停在半装载状态）。这种情况必须直说，别让用户去猜。
 */
export function probeVsPongNote(pong: Pick<HostPong, "sceneId" | "windowLabel"> | null, outcome: ProbeOutcome | null): string {
  if (!pong || !outcome) return "";
  if (outcome.kind === "answered") return "";
  if (outcome.kind === "refused" || outcome.kind === "unavailable") return "";
  return (
    i18n.t("canvasops:probe.s_17") +
    i18n.t("canvasops:probe.s_18")
  );
}

/**
 * 刀 67b：**留痕在哪、这次写没写成**上屏。
 *
 * 为什么值得单独一行（不是把上一行的话再说一遍）：刀 67 把证据写进了文件，但文件在应用日志目录里，
 * 界面上没有任何一处告诉用户"这一条到底落没落盘、落在哪"。留痕没人知道在哪 = 半个交付 ——
 * 而这条线现在完全靠那个文件续命：自动化轮看不见屏幕，它唯一能读到的真机事实就是里面的行。
 *
 * 口径纪律（有回执时三种情形分开说，一种都不许冒充另一种；没回执时只许指路）：
 * - `logged=true` + 有路径 → 报绝对路径，这句可以直接拿去核对；
 * - `logged=true` + 无路径 → 只说"写过"，**不拿相对名冒充路径**；
 * - `logged=false` → Rust 明确说没写成（日志目录没就绪 / 写盘失败），此时去翻文件是白费功夫，得说清；
 * - 应答包没带状态 → 这一包早于刀 67，界面上的结论关掉就没了，照实说；
 * - 非应答包没带状态 → 旧构建（失败走 reject）或看不懂的包 ⇒ 只指路（`以文件为准`），
 *   绝不写"已留痕"；命令都不存在的旧构建连留痕代码都没有 ⇒ 闭嘴。
 *
 * 刀 67c 改的是后两条的**前提**：新构建的失败包也带回执，于是红灯那一格（没人应答 /
 * 被设计拒掉）第一次能像绿灯一样报出"证据落在哪个文件"。判定与 tone 一字未改 ——
 * 证据在不在，永远不许把"链路通不通"那行的颜色带偏。
 */
export function probeTraceNote(outcome: ProbeOutcome | null): string {
  if (!outcome) return "";
  if (outcome.kind === "unavailable") return "";
  const trace = outcome.trace ?? null;
  if (trace) {
    if (!trace.logged) {
      return i18n.t(`canvasops:probe.t_19`, { p0: PROBE_LOG_FILE_NAME });
    }
    if (!trace.path) {
      return i18n.t(`canvasops:probe.t_20`, { p0: PROBE_LOG_FILE_NAME });
    }
    return outcome.kind === "answered"
      ? i18n.t(`canvasops:probe.t_21`, { p0: trace.path })
      : i18n.t(`canvasops:probe.t_22`, { p0: trace.path });
  }
  if (outcome.kind === "answered") {
    return i18n.t(`canvasops:probe.t_23`);
  }
  return (
    i18n.t(`canvasops:probe.t_24`, { p0: PROBE_LOG_FILE_NAME }) +
    i18n.t("canvasops:probe.s_25")
  );
}
