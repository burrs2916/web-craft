/**
 * 「组件配置里的绑定源 id」的唯一读取口径 —— 编辑区与发布端共用。
 *
 * ── 为什么要单独一层 ──
 * `dataSourceId` 这个值被三条链路读：覆盖解析（`boundData`）、取数判据（`apiMode`）、
 * 编辑区渲染器。各读各的写法（有人 `String(x ?? "")`、有人 `.trim()`、有人不 trim）
 * 迟早分叉，而它的错法都很沉默：多 trim 一次 = 一个只有空格的 id 从"没绑定"变"绑了个不存在的源"，
 * 少 trim 一次 = 绑定通道静默失效（画布与属性栏一起失灵）。
 *
 * 放在 `shared/` 是为了打破 `editor/data/boundData.ts ↔ editor/data/apiMode.ts`
 * 的循环依赖：`apiMode` 判接口需要这个 id，`boundData` 又 import `apiMode`。
 */
export function dataSourceIdOf(c: unknown): string {
  if (c == null || typeof c !== "object") return "";
  const v = (c as Record<string, unknown>).dataSourceId;
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}
