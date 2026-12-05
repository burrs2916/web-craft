import i18n from "../core/i18n";
/**
 * canvas_ops 的入口身份 —— 纯模块，不依赖 React / Tauri，便于契约测试直接 import。
 *
 * Rust `canvas_ops::dispatch_canvas_op` 把入口传来的 `source` 原样写进
 * `canvas-ops-request` 的 payload。内置 AI 助手、外部 HTTP/MCP Agent、界面自检探针
 * 共用同一个执行器与同一份检查点表；缺少该字段时，出现问题时无法区分是哪一方修改了场景。
 */

/** Rust 侧会下发的值。放宽为 string 以兼容旧构建（旧 payload 没有 source 字段）。 */
export type CanvasOpsSource = "http" | "mcp" | "in-app" | "probe" | (string & {});

/**
 * 检查点表里落库的来源值，与 `scene_checkpoint_save` 的 Rust 白名单一一对应。
 *
 * `anchor` = 锚点（发布成功 / 用户显式保存 / `checkpoint_save {pin:true}`）：
 * 已知良好状态，分池裁剪中不被 agent/user 池挤占（见 checkpoint_repo.rs）。
 */
export type CheckpointSource = "agent" | "agent-api" | "in-app-ai" | "probe" | "user" | "anchor";

/**
 * 入口身份 → 检查点来源。
 *
 * 缺省 / 未知一律回落 `agent`：老构建没有 source 字段，回落老值才不会把
 * 「旧版本存的 AI 快照」误标成用户手动存版（零回归）。
 *
 * **纪律：本函数绝不映射任何入口到 `anchor`**。锚点只能经 host 的
 * `checkpoint_save {pin:true}` 显式打（host 是唯一裁决点）——否则外部调用方
 * 入口自行声明即可伪造"发布锚点"，污染恢复信任链。
 */
export function checkpointSourceOf(source?: string | null): CheckpointSource {
  switch (source) {
    case "http":
    case "mcp":
      return "agent-api";
    case "in-app":
      return "in-app-ai";
    case "probe":
      return "probe";
    default:
      return "agent";
  }
}

/** 检查点列表展示用的来源标签。未知值按既有口径归为 AI 自动存版，不误标为手动。 */
export function checkpointSourceLabel(source?: string | null): string {
  switch (source) {
    case "user":
      return i18n.t("canvasops:source.s_1");
    case "anchor":
      return i18n.t("canvasops:source.s_2");
    case "agent-api":
      return i18n.t("canvasops:source.s_3");
    case "in-app-ai":
      return i18n.t("canvasops:source.s_4");
    case "probe":
      return i18n.t("canvasops:source.s_5");
    case "agent":
    case "":
    case undefined:
    case null:
      return i18n.t("canvasops:source.s_6");
    default:
      return i18n.t("canvasops:source.s_7");
  }
}
