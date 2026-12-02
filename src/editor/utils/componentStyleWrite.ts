/**
 * 件级样式的分层写入（刀 94 · ㉑ 第二段）。
 *
 * 为什么存在：这段"desktop 写 style / tablet、mobile 只动该断点覆盖的 style 半边
 * （transform 半边原样保留 —— 那是拍板项 ⑳ 的地盘）/ 写空即删键"的语义，原先只长在
 * `canvasops/realCtx.ts` 的 patchComponentStyle 里。人手面板（件级样式折叠区）要写
 * 同一层、同一半边，如果再抄一遍，就是第二事实源 —— 刀 93 把单位判据"三份并一份"，
 * 这里对写入半边做同一件事。
 *
 * 纯函数：只算 patch，不碰 store。调用方把结果交给 `updateComponent(id, patch)`
 * （store 的 updateComponent 先 pushHistory 再写 ⇒ 一次调用 = 一格撤销账）。
 */

import type { SceneComponent } from "../../types/editor";
import type { StyleBreakpoint } from "../../canvasops/componentStyleGate";

/**
 * 按断点分层，把"该层件级样式的新整包"翻成 `updateComponent` 的 patch。
 * `next = null` 表示这一层的样式已经没有内容 ⇒ 字段整个清掉，不留空对象
 * （与 realCtx 原实现逐字同语义：覆盖段只剩 transform 就只留 transform，
 * 两边都空就把该断点键从 responsiveOverrides 里删掉）。
 */
export function buildStylePatch(
  comp: SceneComponent,
  bp: StyleBreakpoint,
  next: Record<string, unknown> | null,
): Partial<SceneComponent> {
  if (bp === "desktop") {
    return { style: next ?? undefined };
  }
  const overrides: Record<string, { transform?: Record<string, unknown>; style?: Record<string, unknown> }> = {
    ...((comp.responsiveOverrides ?? {}) as unknown as Record<string, { transform?: Record<string, unknown>; style?: Record<string, unknown> }>),
  };
  const current = overrides[bp] ?? {};
  if (next) {
    overrides[bp] = { ...current, style: next };
  } else if (current.transform) {
    overrides[bp] = { transform: current.transform };
  } else {
    delete overrides[bp];
  }
  return {
    responsiveOverrides: Object.keys(overrides).length > 0
      ? (overrides as unknown as SceneComponent["responsiveOverrides"])
      : undefined,
  };
}

/**
 * 按断点分层，把"该层件级 transform 覆盖的新整包"翻成 `updateComponent` 的 patch（P0-3）。
 *
 * 与 `buildStylePatch` 严格镜像：那边写 style 半边、保留 transform 半边；这边写 transform 半边、
 * 保留 style 半边。两个半边各写各的、互不吞掉 —— 这是"同一层、两个半边"能同时存在的前提。
 * `next` 为空对象 ⇒ 该断点的 transform 覆盖已无内容 ⇒ 只剩 style 就只留 style，
 * 两边都空就把该断点键从 responsiveOverrides 里删掉（不留空对象）。
 */
export function buildTransformOverridePatch(
  comp: SceneComponent,
  bp: Exclude<StyleBreakpoint, "desktop">,
  next: Record<string, number> | null,
): Partial<SceneComponent> {
  const overrides: Record<string, { transform?: Record<string, unknown>; style?: Record<string, unknown> }> = {
    ...((comp.responsiveOverrides ?? {}) as unknown as Record<string, { transform?: Record<string, unknown>; style?: Record<string, unknown> }>),
  };
  const current = overrides[bp] ?? {};
  if (next && Object.keys(next).length > 0) {
    overrides[bp] = { ...current, transform: next };
  } else if (current.style) {
    overrides[bp] = { style: current.style };
  } else {
    delete overrides[bp];
  }
  return {
    responsiveOverrides: Object.keys(overrides).length > 0
      ? (overrides as unknown as SceneComponent["responsiveOverrides"])
      : undefined,
  };
}
