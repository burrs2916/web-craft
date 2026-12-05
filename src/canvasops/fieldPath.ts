import i18n from "../core/i18n";
/**
 * 结构化字段的路径读写原语（2026-11-10 · 全量打通 · 层 2）
 *
 * ## 为什么需要它
 *
 * 结构化配置（导航栏菜单、树节点、表格数据…）在 config 里是**一整个值**：
 * `config.menuItems` 是一段 JSON 字符串，里面是菜单项数组。外部智能体想改
 * 「第二个菜单项的链接指向站内页面 X」，只能整包重写 `menuItems` ——
 * 它得先把整段 JSON 读出来、自己在脑子里解析、改、再序列化回去。
 * 面板不需要这样（它有专门的编辑器），但 Agent 没有。
 *
 * 本模块提供**最小但够用**的路径读写：
 *  - 路径语法：`a.b[0].c` / `0.href` / `1.children.0.label`；
 *  - 只认**已存在**的中间层（越界即报错，不猜、不自动创建中间层）；
 *  - 末段在对象上可以新建键；在数组上，下标 == 长度时追加，更大则报错。
 *
 * 路径是「逐层定位」，不是「逐层创建」：想给数组加一项，路径就是那个下标本身
 * （`path:"2", value:{...}`），value 是**整个新元素**，而不是元素的某个字段。
 *
 * ## 纪律
 *
 * 本模块**只管结构**，不懂任何字段类型的语义 —— 解析/序列化由
 * `editor/data/structuredFieldCodec.ts` 按字段类型提供（复用面板同一把尺）。
 * 两层分开的理由：路径语义是通用的（与字段无关），编解码口径是逐类型的
 * （menu-items 与 tree-editor 完全不同，抄一份必然漂移）。
 */

export type PathSegment = string;

export interface PathParseResult {
  ok: boolean;
  segments: PathSegment[];
  error?: string;
}

/**
 * 解析路径字符串。
 *
 * 接受：`a.b[0].c`、`0.href`、`a[0][1]`、`children.0.label`。
 * 不接受：空路径、以点开头/结尾、空段（`a..b`）、非整数下标（`a[x]`）。
 */
export function parseFieldPath(path: string): PathParseResult {
  const raw = String(path ?? "").trim();
  if (!raw) return { ok: false, segments: [], error: i18n.t("canvasops:fieldPath.error_1") };

  const segments: PathSegment[] = [];
  // 先把 [n] 换成 .n，随后按点切
  const dotted = raw.replace(/\[(\d+)\]/g, ".$1");
  if (dotted.includes("[")) return { ok: false, segments: [], error: i18n.t(`canvasops:fieldPath.t_2`, { p0: raw }) };

  for (const part of dotted.split(".")) {
    if (part === "") return { ok: false, segments: [], error: i18n.t(`canvasops:fieldPath.t_3`, { p0: raw }) };
    if (/^\d+$/.test(part)) {
      segments.push(String(Number(part)));
      continue;
    }
    if (!/^[A-Za-z_$][\w$-]*$/.test(part)) {
      return { ok: false, segments: [], error: i18n.t(`canvasops:fieldPath.t_4`, { p0: raw, p1: part }) };
    }
    segments.push(part);
  }
  return { ok: true, segments };
}

/** 读路径上的值；路径不存在返回 undefined（不抛） */
export function getAtPath(root: unknown, segments: PathSegment[]): unknown {
  let cur: unknown = root;
  for (const seg of segments) {
    if (cur == null) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
      continue;
    }
    if (typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

export interface PathWriteResult {
  ok: boolean;
  error?: string;
}

/**
 * 在路径上写值（原地改 root）。
 *
 * 中间层必须**已存在**且是对象/数组 —— 不自动创建中间层：
 * 自动创建等于替 Agent 猜结构（造出「看起来对其实没人读」的层级）。
 * 末段：对象可新建键；数组下标 == length 时追加（等价 push），> length 报错。
 */
export function setAtPath(root: unknown, segments: PathSegment[], value: unknown): PathWriteResult {
  if (segments.length === 0) return { ok: false, error: i18n.t("canvasops:fieldPath.error_5") };
  let cur: unknown = root;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (cur == null) return { ok: false, error: i18n.t(`canvasops:fieldPath.t_6`, { p0: i + 1, p1: seg }) };
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
        return { ok: false, error: i18n.t(`canvasops:fieldPath.t_7`, { p0: i + 1, p1: seg, p2: cur.length }) };
      }
      cur = cur[idx];
      continue;
    }
    if (typeof cur !== "object") return { ok: false, error: i18n.t(`canvasops:fieldPath.t_8`, { p0: i + 1, p1: seg }) };
    const next = (cur as Record<string, unknown>)[seg];
    if (next == null) return { ok: false, error: i18n.t(`canvasops:fieldPath.t_9`, { p0: i + 1, p1: seg }) };
    cur = next;
  }

  const last = segments[segments.length - 1];
  if (Array.isArray(cur)) {
    const idx = Number(last);
    if (!Number.isInteger(idx) || idx < 0) return { ok: false, error: i18n.t(`canvasops:fieldPath.t_10`, { p0: last }) };
    if (idx > cur.length) return { ok: false, error: i18n.t(`canvasops:fieldPath.t_11`, { p0: idx, p1: cur.length }) };
    if (idx === cur.length) cur.push(value);
    else cur[idx] = value;
    return { ok: true };
  }
  if (cur == null || typeof cur !== "object") {
    return { ok: false, error: i18n.t(`canvasops:fieldPath.t_12`, { p0: last }) };
  }
  (cur as Record<string, unknown>)[last] = value;
  return { ok: true };
}

/**
 * 删路径上的值（原地改 root）。
 *
 * 对象：删键（键必须存在）；数组：splice 掉该元素（后续下标整体前移）。
 */
export function deleteAtPath(root: unknown, segments: PathSegment[]): PathWriteResult {
  if (segments.length === 0) return { ok: false, error: i18n.t("canvasops:fieldPath.error_13") };
  let cur: unknown = root;
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (cur == null) return { ok: false, error: i18n.t(`canvasops:fieldPath.t_14`, { p0: i + 1, p1: seg }) };
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
        return { ok: false, error: i18n.t(`canvasops:fieldPath.t_15`, { p0: i + 1, p1: seg, p2: cur.length }) };
      }
      cur = cur[idx];
      continue;
    }
    if (typeof cur !== "object") return { ok: false, error: i18n.t(`canvasops:fieldPath.t_16`, { p0: i + 1, p1: seg }) };
    const next = (cur as Record<string, unknown>)[seg];
    if (next == null) return { ok: false, error: i18n.t(`canvasops:fieldPath.t_17`, { p0: i + 1, p1: seg }) };
    cur = next;
  }

  const last = segments[segments.length - 1];
  if (Array.isArray(cur)) {
    const idx = Number(last);
    if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
      return { ok: false, error: i18n.t(`canvasops:fieldPath.t_18`, { p0: last, p1: cur.length }) };
    }
    cur.splice(idx, 1);
    return { ok: true };
  }
  if (cur == null || typeof cur !== "object") {
    return { ok: false, error: i18n.t(`canvasops:fieldPath.t_19`, { p0: last }) };
  }
  const obj = cur as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(obj, last)) {
    return { ok: false, error: i18n.t(`canvasops:fieldPath.t_20`, { p0: last }) };
  }
  delete obj[last];
  return { ok: true };
}

/** 路径是否存在（用于「删一个不存在的键」这类前置判定） */
export function hasAtPath(root: unknown, segments: PathSegment[]): boolean {
  if (segments.length === 0) return false;
  const parent = getAtPath(root, segments.slice(0, -1));
  const last = segments[segments.length - 1];
  if (Array.isArray(parent)) {
    const idx = Number(last);
    return Number.isInteger(idx) && idx >= 0 && idx < parent.length;
  }
  if (parent == null || typeof parent !== "object") return false;
  return Object.prototype.hasOwnProperty.call(parent, last);
}
