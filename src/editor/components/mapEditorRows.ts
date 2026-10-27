/**
 * MapEditor 行状态机（纯函数，node 环境可测）
 *
 * 背景（2026-10-16 bug）：MapEditor 原是**完全受控**组件——rows 每次 render 从 value 经
 * `toRows` 派生，而 `emit` 用 `if (r.key)` 把空键行丢掉。点「添加项」emit 出去的是 `{}`
 * （空行全被过滤）→ config 写回 → 重渲染 `toRows({})` 又回落成一行空行 → **新行被自己的
 * round-trip 吃掉，表现为「点击添加项无效」**（apiHeaders / lazyHeaders / 全局数据源同款中招）。
 *
 * 修法：行状态本地化（useState），外部 value 变化才重同步，且**回声抑制**——
 * 自己 emit 出去的 value 回来时不重同步（否则本地刚加的空行又会被 toRows 收掉）。
 * 本文件把状态机抽成纯函数，交互逻辑（添加/删除/改行/外部同步）可在 node 环境直测。
 */

export interface Row {
  key: string;
  value: string;
}

/** 把对象/JSON字符串解析成可编辑的键值对行（空值 → 一行空行，保证 UI 上永远有可编辑行） */
export function toRows(value: unknown): Row[] {
  if (value == null) return [{ key: "", value: "" }];
  let obj: Record<string, unknown> = {};
  if (typeof value === "object") {
    obj = value as Record<string, unknown>;
  } else if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) obj = parsed;
    } catch {
      // 非 JSON 文本，忽略
    }
  }
  const keys = Object.keys(obj);
  return keys.length > 0
    ? keys.map((k) => ({ key: k, value: obj[k] == null ? "" : String(obj[k]) }))
    : [{ key: "", value: "" }];
}

/** 行 → 对象（空键行丢弃：对象模型无法承载空键名；本地行状态负责保留这些空行） */
export function rowsToObject(rows: Row[]): Record<string, string> {
  const obj: Record<string, string> = {};
  for (const r of rows) {
    if (r.key) obj[r.key] = r.value;
  }
  return obj;
}

/** value（对象或 JSON 字符串）→ 归一化对象；用于稳定比对（插入序 JSON.stringify） */
export function normalizeToObject(value: unknown): Record<string, string> {
  if (value == null) return {};
  if (typeof value === "object") {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = v == null ? "" : String(v);
    }
    return out;
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return normalizeToObject(parsed);
    } catch {
      // 非 JSON 文本 → 空对象
    }
  }
  return {};
}

/** 稳定键：归一化对象的 JSON（key 序 = 插入序，往返稳定）→ 用于「是不是同一次 emit 的回声」 */
export function stableKey(value: unknown): string {
  return JSON.stringify(normalizeToObject(value));
}

export interface MapEditorState {
  /** 本地行状态：保留空键行（受控 round-trip 会吃掉它） */
  rows: Row[];
  /** 最近一次 commit 出去的对象 stableKey —— 外部同步时的回声判据 */
  lastEmitted: string;
}

export function initMapEditorState(value: unknown): MapEditorState {
  return { rows: toRows(value), lastEmitted: stableKey(value) };
}

export type MapEditorAction =
  | { type: "add" }
  | { type: "remove"; index: number }
  | { type: "setRow"; index: number; patch: Partial<Row> };

function commitRows(rows: Row[]): MapEditorState {
  return { rows, lastEmitted: stableKey(rowsToObject(rows)) };
}

/** 行操作状态机（纯函数）：add / remove / setRow 全部走本地状态，空行不被过滤 */
export function mapEditorReduce(state: MapEditorState, action: MapEditorAction): MapEditorState {
  switch (action.type) {
    case "add":
      return commitRows([...state.rows, { key: "", value: "" }]);
    case "remove":
      // 仅剩一行时清空而非消失：UI 上永远保留一个可编辑空行
      return commitRows(
        state.rows.length <= 1 ? [{ key: "", value: "" }] : state.rows.filter((_, i) => i !== action.index),
      );
    case "setRow":
      return commitRows(state.rows.map((r, i) => (i === action.index ? { ...r, ...action.patch } : r)));
  }
}

/**
 * 外部 value 变化同步：仅当**不是自己 emit 的回声**才重同步。
 * 回声判据 = 传入 value 的 stableKey 与 lastEmitted 相等（含 undefined↔{} 归一后相等）。
 */
export function syncExternalValue(state: MapEditorState, value: unknown): MapEditorState {
  const incoming = stableKey(value);
  if (incoming === state.lastEmitted) return state; // 回声 → 保持本地行（刚添加的空行存活）
  return { rows: toRows(value), lastEmitted: incoming };
}
