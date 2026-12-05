import i18n from "../core/i18n";
/**
 * logDecoder — 日志监控视图「协议语义翻译层」
 *
 * 把 GreptimeDB 里存储的原始字段翻译成「巷道里发生了什么」的可读中文，
 * 让日志从"一堆看不懂的码"变成"设备运行状态反馈"。
 *
 * 翻译真源（守铁律②：必须协议能采集到才显示）：
 * - 命令码 → 中文指令名：rustpro/edge-conductor/doc/协议相关/命令码映射.json
 * - 事件/动作语义：协议.txt + 设备事件常见类型（online/offline/fault/alarm）
 *
 * 设计：纯前端翻译，不改后端契约；命令码存为 "0619"（无 0x 前缀，见
 * edge-conductor/common/src/models/log_models.rs:97 注释），也兼容 "0x0619"。
 */

// ─────────────────────────────────────────────────────────────────────────────
// 命令码 → 中文指令名（完整映射，来自 命令码映射.json）
// ─────────────────────────────────────────────────────────────────────────────
const COMMAND_CODE_NAMES: Record<string, string> = {
  "0030": i18n.t("services:logDecoder.s_1"),
  "0031": i18n.t("services:logDecoder.s_2"),
  "0032": i18n.t("services:logDecoder.s_3"),
  "0035": i18n.t("services:logDecoder.s_4"),
  "0036": i18n.t("services:logDecoder.s_5"),
  "0037": i18n.t("services:logDecoder.s_6"),
  "0038": i18n.t("services:logDecoder.s_7"),
  "0060": i18n.t("services:logDecoder.s_8"),
  "0061": i18n.t("services:logDecoder.s_9"),
  "0122": i18n.t("services:logDecoder.s_10"),
  "0123": i18n.t("services:logDecoder.s_11"),
  "0124": i18n.t("services:logDecoder.s_12"),
  "0125": i18n.t("services:logDecoder.s_13"),
  "0126": i18n.t("services:logDecoder.s_14"),
  "0127": i18n.t("services:logDecoder.s_15"),
  "0280": i18n.t("services:logDecoder.s_16"),
  "0605": i18n.t("services:logDecoder.s_17"),
  "0606": i18n.t("services:logDecoder.s_18"),
  "0607": i18n.t("services:logDecoder.s_19"),
  "0608": i18n.t("services:logDecoder.s_20"),
  "0609": i18n.t("services:logDecoder.s_21"),
  "060a": i18n.t("services:logDecoder.s_22"),
  "060b": i18n.t("services:logDecoder.s_23"),
  "060e": i18n.t("services:logDecoder.s_24"),
  "060f": i18n.t("services:logDecoder.s_25"),
  "0610": i18n.t("services:logDecoder.s_26"),
  "0611": i18n.t("services:logDecoder.s_27"),
  "0612": i18n.t("services:logDecoder.s_28"),
  "0613": i18n.t("services:logDecoder.s_29"),
  "0614": i18n.t("services:logDecoder.s_30"),
  "0615": i18n.t("services:logDecoder.s_31"),
  "0616": i18n.t("services:logDecoder.s_32"),
  "0617": i18n.t("services:logDecoder.s_33"),
  "0618": i18n.t("services:logDecoder.s_34"),
  "0619": i18n.t("services:logDecoder.s_35"),
  "061a": i18n.t("services:logDecoder.s_36"),
  "061b": i18n.t("services:logDecoder.s_37"),
  "061c": i18n.t("services:logDecoder.s_38"),
  "061d": i18n.t("services:logDecoder.s_39"),
  "061e": i18n.t("services:logDecoder.s_40"),
  "061f": i18n.t("services:logDecoder.s_41"),
  "0620": i18n.t("services:logDecoder.s_42"),
  "0621": i18n.t("services:logDecoder.s_43"),
  "0622": i18n.t("services:logDecoder.s_44"),
  "0623": i18n.t("services:logDecoder.s_45"),
  "0624": i18n.t("services:logDecoder.s_46"),
  "0625": i18n.t("services:logDecoder.s_47"),
  "0626": i18n.t("services:logDecoder.s_48"),
  "0627": i18n.t("services:logDecoder.s_49"),
  "0628": i18n.t("services:logDecoder.s_50"),
  "0629": i18n.t("services:logDecoder.s_51"),
  "062a": i18n.t("services:logDecoder.s_52"),
  "062b": i18n.t("services:logDecoder.s_53"),
  "062c": i18n.t("services:logDecoder.s_54"),
  "062d": i18n.t("services:logDecoder.s_55"),
  "062e": i18n.t("services:logDecoder.s_56"),
  "062f": i18n.t("services:logDecoder.s_57"),
};

// ─────────────────────────────────────────────────────────────────────────────
// 操作动作 → 中文（operation_logs.action 字段）
// ─────────────────────────────────────────────────────────────────────────────
const ACTION_LABELS: Record<string, string> = {
  forceSpray: i18n.t("services:logDecoder.forceSpray_58"),
  forceStop: i18n.t("services:logDecoder.forceStop_59"),
  autoMode: i18n.t("services:logDecoder.autoMode_60"),
  manualMode: i18n.t("services:logDecoder.manualMode_61"),
  cycleSpray: i18n.t("services:logDecoder.cycleSpray_62"),
  stopCycle: i18n.t("services:logDecoder.stopCycle_63"),
  fetch: i18n.t("services:logDecoder.fetch_64"),
  set: i18n.t("services:logDecoder.set_65"),
  clear: i18n.t("services:logDecoder.clear_66"),
  dry_run: i18n.t("services:logDecoder.dry_run_67"),
  trigger: i18n.t("services:logDecoder.trigger_68"),
  reset: i18n.t("services:logDecoder.reset_69"),
  start: i18n.t("services:logDecoder.start_70"),
  stop: i18n.t("services:logDecoder.stop_71"),
};

// ─────────────────────────────────────────────────────────────────────────────
// 设备事件类型 → 中文（device_events.event_type）
// ─────────────────────────────────────────────────────────────────────────────
const EVENT_TYPE_LABELS: Record<string, string> = {
  online: i18n.t("services:logDecoder.online_72"),
  offline: i18n.t("services:logDecoder.offline_73"),
  fault: i18n.t("services:logDecoder.fault_74"),
  alarm: i18n.t("services:logDecoder.alarm_75"),
  alarmClear: i18n.t("services:logDecoder.alarmClear_76"),
  dust: i18n.t("services:logDecoder.dust_77"),
  waterLow: i18n.t("services:logDecoder.waterLow_78"),
  commLost: i18n.t("services:logDecoder.commLost_79"),
  commRecover: i18n.t("services:logDecoder.commRecover_80"),
  spray: i18n.t("services:logDecoder.spray_81"),
  linkage: i18n.t("services:logDecoder.linkage_82"),
  configChanged: i18n.t("services:logDecoder.configChanged_83"),
};

// ─────────────────────────────────────────────────────────────────────────────
// 结果 → 中文标签（与表格 getResultLabel 保持一致，集中管理）
// ─────────────────────────────────────────────────────────────────────────────
export function resultLabel(result?: string): string {
  const r = String(result ?? "").toLowerCase();
  if (r === "ok" || r === "success" || r === "0") return i18n.t("services:logDecoder.s_84");
  if (r === "fail" || r === "error" || r === "failed") return i18n.t("services:logDecoder.s_85");
  if (r === "partial") return i18n.t("services:logDecoder.s_86");
  return result || "-";
}

/** 结果是否为异常（用于高亮置顶） */
export function isResultFailure(result?: string): boolean {
  const r = String(result ?? "").toLowerCase();
  return r === "fail" || r === "error" || r === "failed";
}

// ─────────────────────────────────────────────────────────────────────────────
// 归一化命令码：去掉 0x 前缀、统一小写 4 位
// ─────────────────────────────────────────────────────────────────────────────
function normalizeCommandCode(code?: string): string {
  if (!code) return "";
  let s = code.trim().toLowerCase();
  if (s.startsWith("0x")) s = s.slice(2);
  return s;
}

/**
 * 命令码 → 中文指令名（带回退）。
 * 返回 `{ name, code }`，表格可显示「喷洒控制 (0x0619)」。
 */
export function decodeCommandCode(code?: string): { name: string; raw: string } {
  const raw = code ?? "";
  const norm = normalizeCommandCode(raw);
  const name = COMMAND_CODE_NAMES[norm] ?? (raw ? i18n.t(`services:logDecoder.t_87`, { p0: raw }) : "-");
  return { name, raw: norm ? `0x${norm}` : "" };
}

/** 操作动作 → 中文（未知则原样返回） */
export function decodeAction(action?: string): string {
  if (!action) return "-";
  return ACTION_LABELS[action] ?? action;
}

/** 设备事件类型 → 中文（未知则原样返回） */
export function decodeEventType(type?: string): string {
  if (!type) return "-";
  return EVENT_TYPE_LABELS[type] ?? type;
}

/** 解析 target_mains / target_subs（JSON array 字符串）为可读设备角色列表 */
export function decodeTargetList(
  jsonStr?: string | null,
): string {
  if (!jsonStr) return "-";
  try {
    const arr = JSON.parse(jsonStr);
    if (Array.isArray(arr) && arr.length > 0) {
      return arr.join("、");
    }
    return "-";
  } catch {
    return jsonStr;
  }
}
