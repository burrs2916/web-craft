import type { ComponentCodegenFn } from "../types";
import { resolveCardLink } from "./cardLinkCodegen";
import { escapeHTML } from "../layout";
import {
  resolveFloatButtonLook,
  floatButtonFaceCss,
  floatButtonShellCss,
  floatButtonScale,
} from "../../editor/renderers/floatButtonShared";
import { linkButtonHoverCss } from "../../editor/renderers/linkButtonShared";

/**
 * 悬浮按钮 → HTML（刀 L · 三处同构的第三处，与画布渲染共用 floatButtonShared）。
 * - 外观裁决双端单源：钮面 = resolveLinkButtonLook 复用、面形/阴影/收框缩放 =
 *   floatButtonShared 常量与 backtopScale（零第二把尺）。
 * - 位置语义 = 发布产物里组件的版面坐标（外壳与 backtop 同口径：框内居中、静态可见，
 *   **不出 fixed/sticky、零 <script>** —— 滚动跟随属运行时行为，走 event_bind 修复通道）。
 * - 诚实出码：有链 ⇒ <a href target rel>（_blank 必带 rel=noopener）；无链 ⇒ <span>
 *   不造假 href；text 空 ⇒ 不出内文；文字全量 escapeHTML。
 * - 悬停走 linkButtonHoverCss 类规则（hoverEffect=none ⇒ 零 <style>，词表单源禁第二套）。
 */
export const floatButtonCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config ?? {};
  const look = resolveFloatButtonLook(c);
  const tf = component.transform as { width?: number; height?: number } | undefined;
  const scale = floatButtonScale(
    typeof tf?.width === "number" ? tf.width : undefined,
    typeof tf?.height === "number" ? tf.height : undefined,
    look.size,
  );

  const uid = "fbtn-" + Math.random().toString(36).slice(2, 9);
  const face = floatButtonFaceCss(look, scale);
  const inner = look.text !== "" ? escapeHTML(look.text) : "";

  // 站内页面/锚点走 resolveCardLink 单源（四键契约同 card/link-button）；
  // url 链接与历史逐字节一致；不可解析的 page 链接诚实落 <span>（纯外观钮）。
  const resolved =
    c.linkType === "page" || c.linkType === "anchor"
      ? resolveCardLink(c, ctx?.scene?.views ?? [], !!ctx?.preview)
      : null;
  const href = resolved ? (resolved.clickable ? resolved.href : "") : escapeHTML(look.link);
  const attrs = resolved
    ? resolved.attrs
    : look.linkTarget === "_blank"
      ? ' target="_blank" rel="noopener noreferrer"'
      : "";
  const body = href !== ""
    ? `<a class="${uid}" href="${href}"${attrs} style="${face}">${inner}</a>`
    : `<span class="${uid}" style="${face}">${inner}</span>`;

  const shell = `<div style="${floatButtonShellCss()}">${body}</div>`;
  const hoverCss = linkButtonHoverCss(uid, look.hoverEffect);
  return shell + (hoverCss ? `<style>${hoverCss}</style>` : "");
};
