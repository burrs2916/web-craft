/**
 * 执行端"在场"协议的线路形状（刀 59）。
 *
 * 归属为什么在 canvasops 这一侧：pong 的**发出者**是 CanvasOpsHost —— 它是 `canvas_ops`
 * 唯一的应答方，"我在不在"这句话只能由它自己说。工作台只是问话的人。
 *
 * 边界（写在这里是为了以后有人想顺手加功能时别越线）：
 * pong 是**纯存活探针**，不是第二个工具面。它只回答"这个窗口装着 host、且当前停在某场景"，
 * 不读画布内容、不代替 `overview`、更不接受任何写请求。要事实请让 AI 调 canvas_ops。
 */

/** 工作台 → 主窗口：请把落点场景打开（带 requestId，对账不靠时序） */
export const STAGE_EVENT = "reverse-studio:stage-editor";
/** 主窗口 → 广播：暂存请求受理结果（受理 ≠ 就位，就位只认 pong） */
export const STAGE_ACK_EVENT = "reverse-studio:stage-ack";
/** Agent API → 主窗口：生成预览产物并打开 preview-* 窗口（带 requestId 对账） */
export const PREVIEW_OPEN_EVENT = "reverse-studio:preview-open";
/** 主窗口 → 广播：预览产物受理结果（携带真实 windowLabel / previewUrl） */
export const PREVIEW_OPEN_ACK_EVENT = "reverse-studio:preview-ack";
/** 工作台 → 广播：执行端在吗 */
export const HOST_PING_EVENT = "canvasops:ping";
/** CanvasOpsHost → 广播：在，当前停在这个场景 */
export const HOST_PONG_EVENT = "canvasops:pong";

export interface StageRequest {
  requestId: string;
  sceneId: string;
}

export interface StageAck {
  requestId: string;
  ok: boolean;
  sceneId: string;
  /** WC_STAGING_* 原因码；ok=true 时没有 */
  error?: string;
}

export interface PreviewOpenRequest {
  requestId: string;
  /** 省略时前端用当前活动场景 */
  sceneId?: string;
  viewId?: string;
  framework?: string;
  /** 测试态强势清空 foreign 模板目录；默认 false，编辑器手点预览不带 */
  force?: boolean;
}

export interface PreviewOpenAck {
  requestId: string;
  ok: boolean;
  sceneId: string;
  /** 本次实际采用的模板（= 场景锁定模板；存量未锁定场景才走首次选择或兜底） */
  framework?: string;
  /** 真窗口 label，可直接交给 preview_screenshot 的 target */
  windowLabel?: string;
  previewUrl?: string;
  /** WC_PREVIEW_* 原因码；ok=true 时没有 */
  error?: string;
}

export interface HostPing {
  requestId: string;
}

export interface HostPong {
  requestId: string;
  sceneId: string;
  sceneName?: string;
  windowLabel?: string;
}
