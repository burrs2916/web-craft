import i18n from "../../core/i18n";
import type { ComponentCodegenFn } from "../types";
import { escapeHTML, escapeStyleAttr } from "../layout";
import { resolveCardLink } from "./cardLinkCodegen";

/**
 * text 组件 → HTML
 *
 * 完整对齐 TextRenderer 的所有功能：
 * - 基础排版、颜色、渐变、阴影、背景、边框、内边距、溢出
 * - 入场动画（fadeIn/slideUp/slideDown/slideLeft/slideRight/bounceIn/zoomIn/blurIn/flipIn/charFadeIn/lineSlideUp/typewriter）
 * - 循环动画（breathing/blink/pulse/flowingGradient/shineSweep/marquee/fadeCarousel）
 * - hover 效果（scale/glow/highlight）
 * - marquee 跑马灯（left/right/up/down）
 * - fadeCarousel 淡入淡出轮播
 * - 声明式跳转（四键契约）：resolveCardLink 可解析时整块包 <a>；link 留空/不可解析
 *   诚实落 <div>（不造假 href），历史无链接产物逐字节不变。
 */
export const textCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;
  const content = String(c.content ?? i18n.t("codegen:cg.s_61"));
  const escapedContent = escapeHTML(content);
  // 多色片段：可选，缺键/空数组时逐字走老路径（历史产物零漂移）。
  // 与编辑态 TextRenderer 同口径：每段独立 inline-block pill，有值时覆盖 content，
  // 并跳过文字级动画（打字机/逐字/逐行/跑马灯/轮播），容器级动画照常。
  const rawSegments = Array.isArray(c.segments)
    ? (c.segments as Array<Record<string, unknown>>).filter(
        (s) => s && typeof s === "object" && typeof s.text === "string",
      )
    : [];
  const hasSegments = rawSegments.length > 0;

  // ── 场景变量直读 ──
  // bindVar 有值：运行时订阅 wc:sceneVar 广播，变量有值即整体替换文本内容（与编辑端
  // TextRenderer 的 boundText 覆盖同语义）；文字级动画/segments/跑马灯/轮播都让位。
  // 编译期不知道变量值：首屏回落 content 原文（可写占位文案），变量到达后替换。
  const bindVar = String(c.bindVar ?? "").trim();
  const bindVarPath = String(c.bindVarPath ?? "").trim();
  const hasVarBinding = bindVar !== "";

  // ── 排版 ──
  const fontFamily = String(c.fontFamily ?? "inherit");
  const fontSize = Number(c.fontSize ?? 16);
  const fontWeight = String(c.fontWeight ?? "normal");
  const fontStyle = String(c.fontStyle ?? "normal");
  const lineHeight = Number(c.lineHeight ?? 1.5);
  const letterSpacing = Number(c.letterSpacing ?? 0);
  const textAlign = String(c.textAlign ?? "center");
  const verticalAlign = String(c.verticalAlign ?? "middle");
  const color = String(c.color ?? "#ffffff");
  const overflow = String(c.overflow ?? "hidden");
  const cursor = String(c.cursor ?? "default");
  const textDecoration = String(c.textDecoration ?? "none");

  // ── 渐变 ──
  const gradientEnabled = Boolean(c.gradientEnabled);
  const gradientFrom = String(c.gradientFrom ?? "#2196F3");
  const gradientTo = String(c.gradientTo ?? "#FF9800");
  // 第三停点（中间色）：留空 = 两色渐变，产物与历史逐字一致；
  // 填值 = 三色渐变（起点 → 中间 → 终点），承接源站三色渐变字（如 hero 标题）。
  const gradientMid = String(c.gradientMid ?? "").trim();
  const gradientDirection = gradientDirCSS(String(c.gradientDirection ?? "to-right"));

  // ── 阴影 ──
  const textShadowEnabled = Boolean(c.textShadowEnabled);
  const textShadowColor = String(c.textShadowColor ?? "rgba(0,0,0,0.5)");
  const textShadowBlur = Number(c.textShadowBlur ?? 4);
  const textShadowOffsetX = Number(c.textShadowOffsetX ?? 1);
  const textShadowOffsetY = Number(c.textShadowOffsetY ?? 1);

  // ── 背景 ──
  const backgroundEnabled = Boolean(c.backgroundEnabled);
  const backgroundColor = String(c.backgroundColor ?? "#1a1a2e");
  const backgroundOpacity = Number(c.backgroundOpacity ?? 80);

  // ── 边框 ──
  const borderEnabled = Boolean(c.borderEnabled);
  const borderColor = String(c.borderColor ?? "#ffffff");
  const borderWidth = Number(c.borderWidth ?? 1);
  const borderRadius = Number(c.borderRadius ?? 4);
  const padding = Number(c.padding ?? 8);
  // 分轴内边距：留空沿用 padding 单值（老组件产物逐字不变）；填值则 X/Y 优先，
  // 承接源站上下/左右不等的胶囊文字块（text-padding-axis-flattened 降级修复）。
  const paddingX = c.paddingX === undefined || c.paddingX === "" ? padding : Number(c.paddingX);
  const paddingY = c.paddingY === undefined || c.paddingY === "" ? padding : Number(c.paddingY);
  const paddingCss = paddingX === paddingY ? `padding: ${paddingX}px` : `padding: ${paddingY}px ${paddingX}px`;

  // ── 动画 ──
  const enterAnimation = String(c.animation ?? "none");
  const animationDuration = Number(c.animationDuration ?? 500);
  const loopAnimation = String(c.loopAnimation ?? "none");
  const loopAnimationDuration = Number(c.loopAnimationDuration ?? 2000);
  const hoverEffect = String(c.hoverEffect ?? "none");
  const marqueeDirection = String(c.marqueeDirection ?? "left");
  const marqueeSpeed = Number(c.marqueeSpeed ?? 5000);

  // ── 唯一 ID ──
  const uid = `txt-${Math.random().toString(36).slice(2, 9)}`;

  // ── 容器样式 ──
  const containerStyles: string[] = [
    "width: 100%",
    "height: 100%",
    "display: flex",
    "flex-direction: column",
    `font-family: ${fontFamily}`,
    `font-size: ${fontSize}px`,
    `font-weight: ${fontWeight}`,
    `font-style: ${fontStyle}`,
    `text-align: ${textAlign}`,
    `line-height: ${lineHeight}`,
    `letter-spacing: ${letterSpacing}px`,
    `text-decoration: ${textDecoration}`,
    `cursor: ${cursor}`,
    paddingCss,
    `border-radius: ${borderRadius}px`,
    "box-sizing: border-box",
    "transition: transform 0.2s ease, filter 0.2s ease",
  ];

  // 对齐：编辑区 TextRenderer 是 display:flex（默认 row）——
  //   justifyContent = 水平（textAlign）、alignItems = 垂直（verticalAlign）。
  // 发布端容器是 flex-direction:column，两根轴正好互换：
  //   align-items = 水平、justify-content = 垂直。
  // 旧口径把编辑区的映射原样搬进 column 容器，导致「居中文字在发布产物里靠左、
  // 顶部对齐变成水平靠左」——两端视觉不一致。这里按发布端自身的轴取值，
  // 与编辑区**视觉**对齐（方向恒发布端跟编辑区），flex 结构不动以免波及跑马灯/动画。
  const alignMap: Record<string, string> = { top: "flex-start", middle: "center", bottom: "flex-end" };
  const justifyMap: Record<string, string> = { left: "flex-start", center: "center", right: "flex-end", justify: "flex-start" };
  containerStyles.push(`align-items: ${justifyMap[textAlign] ?? "center"}`);
  containerStyles.push(`justify-content: ${alignMap[verticalAlign] ?? "center"}`);

  // background
  if (backgroundEnabled) {
    const opacity = backgroundOpacity / 100;
    containerStyles.push(`background-color: ${applyOpacity(backgroundColor, opacity)}`);
  }

  // border
  if (borderEnabled && borderWidth > 0) {
    containerStyles.push(`border: ${borderWidth}px solid ${borderColor}`);
  }

  // overflow
  const isMarquee = loopAnimation === "marquee";
  const isFadeCarousel = loopAnimation === "fadeCarousel";
  const isPulse = loopAnimation === "pulse";
  if (isMarquee || isFadeCarousel) {
    containerStyles.push("overflow: hidden");
  } else if (isPulse) {
    containerStyles.push("overflow: visible");
  } else {
    containerStyles.push(`overflow: ${overflow}`);
    if (overflow === "ellipsis") {
      containerStyles.push("white-space: nowrap", "text-overflow: ellipsis");
    }
  }

  // ── 内容样式 ──
  const contentStyles: string[] = [];
  const isHorizontalMarquee = isMarquee && (marqueeDirection === "left" || marqueeDirection === "right");

  // color / gradient
  const usesBackgroundClipText = !hasSegments && (gradientEnabled
    || (loopAnimation === "flowingGradient" && enterAnimation === "none")
    || (loopAnimation === "shineSweep" && enterAnimation === "none")
    || ((loopAnimation === "breathing" || loopAnimation === "blink" || loopAnimation === "pulse") && gradientEnabled));

  if (usesBackgroundClipText && !isMarquee && !isFadeCarousel) {
    const gradientStops = gradientMid
      ? `${gradientFrom}, ${gradientMid}, ${gradientTo}`
      : `${gradientFrom}, ${gradientTo}`;
    contentStyles.push(`background: linear-gradient(${gradientDirection}, ${gradientStops})`);
    contentStyles.push("-webkit-background-clip: text");
    contentStyles.push("-webkit-text-fill-color: transparent");
    contentStyles.push("background-clip: text");
  } else {
    contentStyles.push(`color: ${color}`);
  }

  // text shadow (suppressed when using background-clip text)
  if (textShadowEnabled && !usesBackgroundClipText) {
    contentStyles.push(`text-shadow: ${textShadowOffsetX}px ${textShadowOffsetY}px ${textShadowBlur}px ${textShadowColor}`);
  }

  if (isHorizontalMarquee) {
    contentStyles.push("white-space: nowrap");
  } else if (overflow !== "ellipsis") {
    contentStyles.push("word-break: break-word");
  }

  // ── hover 效果 ──
  let hoverCss = "";
  if (hoverEffect === "scale") {
    hoverCss = `#${uid}:hover { transform: scale(1.05); }`;
  } else if (hoverEffect === "glow" && !gradientEnabled) {
    hoverCss = `#${uid}:hover { filter: drop-shadow(0 0 8px ${color}); }`;
  } else if (hoverEffect === "highlight") {
    hoverCss = `#${uid}:hover { filter: brightness(1.3); }`;
  }

  // ── 入场动画 keyframes ──
  const enterKeyframes = getEnterKeyframes(enterAnimation);
  const enterAnimStyle = getEnterAnimStyle(enterAnimation, animationDuration);

  // ── 循环动画 keyframes + style ──
  const loopResult = getLoopAnimStyle(loopAnimation, loopAnimationDuration);

  // ── 构建 keyframes <style> ──
  const allKeyframes: string[] = [];
  if (enterKeyframes) allKeyframes.push(enterKeyframes);
  if (loopResult.keyframes) allKeyframes.push(loopResult.keyframes);
  if (hoverCss) allKeyframes.push(hoverCss);

  // fadeCarousel keyframes
  if (isFadeCarousel) {
    allKeyframes.push(`@keyframes ${uid}-carouselIn { from { opacity:0; transform:translateY(8px) } to { opacity:1; transform:translateY(0) } }`);
    allKeyframes.push(`@keyframes ${uid}-carouselOut { from { opacity:1; transform:translateY(0) } to { opacity:0; transform:translateY(-8px) } }`);
  }

  const styleTag = allKeyframes.length > 0 ? `<style>${allKeyframes.join("\n")}</style>` : "";

  // ── 构建内容 HTML ──
  let contentHtml = "";
  let needsJs = false;

  if (hasSegments) {
    // 段间一个普通空格；颜色 escape 防 Agent 直写带引号的脏值破属性。
    contentHtml = rawSegments.map((s) => {
      const segColor = typeof s.color === "string" && s.color ? s.color : color;
      const segBg = typeof s.backgroundColor === "string" && s.backgroundColor ? s.backgroundColor : "transparent";
      const segRadius = typeof s.borderRadius === "number" ? s.borderRadius : 0;
      const segPX = typeof s.paddingX === "number" ? s.paddingX : 0;
      const segPY = typeof s.paddingY === "number" ? s.paddingY : 0;
      return `<span style="display:inline-block;color:${escapeHTML(segColor)};background-color:${escapeHTML(segBg)};border-radius:${segRadius}px;padding:${segPY}px ${segPX}px;">${escapeHTML(String(s.text))}</span>`;
    }).join(" ");
  } else if (enterAnimation === "typewriter" && !hasVarBinding) {
    contentHtml = `<span class="${uid}-typewriter">${escapeHTML("")}</span>`;
    needsJs = true;
  } else if (enterAnimation === "charFadeIn" && !hasVarBinding) {
    const chars = content.split("");
    const maxStagger = Math.min(40, animationDuration / Math.max(chars.length, 1));
    contentHtml = chars.map((char, i) =>
      `<span style="display:inline-block;opacity:0;animation:textCharFadeIn ${animationDuration}ms ease-out ${i * maxStagger}ms forwards;">${char === " " ? "&nbsp;" : escapeHTML(char)}</span>`
    ).join("");
  } else if (enterAnimation === "lineSlideUp" && !hasVarBinding) {
    const lines = content.split("\n");
    const maxStagger = Math.min(120, animationDuration / Math.max(lines.length, 1));
    contentHtml = lines.map((line, i) =>
      `<div style="opacity:0;animation:textLineSlideUp ${animationDuration}ms ease-out ${i * maxStagger}ms forwards;">${escapeHTML(line) || "&nbsp;"}</div>`
    ).join("");
  } else if (isFadeCarousel && !hasVarBinding) {
    const lines = content.split("\n").filter((l) => l.length > 0);
    if (lines.length > 1) {
      contentHtml = `<span class="${uid}-carousel">${escapeHTML(lines[0])}</span>`;
      needsJs = true;
    } else {
      contentHtml = escapedContent;
    }
  } else if (isMarquee && !hasVarBinding) {
    contentHtml = `<span class="${uid}-marquee-content" style="display:inline-block;">${escapedContent}</span>`;
    needsJs = true;
  } else {
    contentHtml = escapedContent;
  }

  // Apply loop animation to content if needed
  if (loopResult.animation && !isMarquee && !isFadeCarousel) {
    contentStyles.push(`animation: ${loopResult.animation}`);
  }

  // Apply enter animation to container
  if (enterAnimStyle) {
    containerStyles.push(enterAnimStyle);
  }

  // ── 构建 JS ──
  let jsCode = "";
  if (needsJs) {
    const scripts: string[] = [];

    // Typewriter
    if (enterAnimation === "typewriter") {
      scripts.push(`(function(){
        var el = document.querySelector(".${uid}-typewriter");
        if (!el) return;
        var text = ${JSON.stringify(content)};
        var dur = ${animationDuration};
        var i = 0;
        var interval = dur / Math.max(text.length, 1);
        var timer = setInterval(function() {
          if (i >= text.length) { clearInterval(timer); return; }
          i++;
          el.textContent = text.slice(0, i);
        }, interval);
      })();`);
    }

    // Marquee
    if (isMarquee) {
      const isHorizontal = marqueeDirection === "left" || marqueeDirection === "right";
      scripts.push(`(function(){
        var container = document.getElementById("${uid}");
        var content = container.querySelector(".${uid}-marquee-content");
        if (!container || !content) return;
        var isHorizontal = ${isHorizontal};
        var dir = ${JSON.stringify(marqueeDirection)};
        var speed = ${marqueeSpeed};
        var kfName = "${uid}-marquee";
        function update() {
          var existing = document.getElementById(kfName + "-style");
          if (existing) existing.remove();
          var style = document.createElement("style");
          style.id = kfName + "-style";
          var contentW = content.scrollWidth;
          var containerW = container.clientWidth;
          var contentH = content.scrollHeight;
          var containerH = container.clientHeight;
          if (isHorizontal) {
            if (dir === "left") {
              style.textContent = "@keyframes " + kfName + " { from { transform:translateX(" + containerW + "px) } to { transform:translateX(-" + contentW + "px) } }";
            } else {
              style.textContent = "@keyframes " + kfName + " { from { transform:translateX(-" + contentW + "px) } to { transform:translateX(" + containerW + "px) } }";
            }
          } else {
            if (dir === "up") {
              style.textContent = "@keyframes " + kfName + " { from { transform:translateY(" + containerH + "px) } to { transform:translateY(-" + contentH + "px) } }";
            } else {
              style.textContent = "@keyframes " + kfName + " { from { transform:translateY(-" + contentH + "px) } to { transform:translateY(" + containerH + "px) } }";
            }
          }
          document.head.appendChild(style);
          content.style.display = "inline-block";
          content.style.whiteSpace = isHorizontal ? "nowrap" : "normal";
          content.style.animation = kfName + " " + Math.max(2000, speed) + "ms linear infinite";
        }
        requestAnimationFrame(update);
        var ro;
        if (window.ResizeObserver) { ro = new ResizeObserver(update); ro.observe(container); }
      })();`);
    }

    // FadeCarousel
    if (isFadeCarousel) {
      scripts.push(`(function(){
        var container = document.getElementById("${uid}");
        if (!container) return;
        var el = container.querySelector(".${uid}-carousel");
        if (!el) return;
        var lines = ${JSON.stringify(content.split("\n").filter((l) => l.length > 0))};
        if (lines.length <= 1) return;
        var duration = ${loopAnimationDuration};
        var fadeMs = Math.max(150, duration * 0.3);
        var showDuration = Math.max(300, duration - fadeMs);
        var idx = 0;
        var phase = "in";
        function step() {
          if (phase === "in") {
            el.style.animation = "${uid}-carouselIn " + fadeMs + "ms ease-out forwards";
            setTimeout(function() {
              phase = "out";
              el.style.animation = "${uid}-carouselOut " + fadeMs + "ms ease-in forwards";
              setTimeout(function() {
                idx = (idx + 1) % lines.length;
                el.textContent = lines[idx];
                phase = "in";
                step();
              }, fadeMs);
            }, showDuration);
          }
        }
        el.textContent = lines[0];
        step();
      })();`);
    }

    jsCode = `<script>${scripts.join("\n")}</script>`;
  }

  // ── 场景变量订阅 ──
  // 变量有值即整体替换文本内容（含首屏已落 window.__wc_sceneVars 的初始值）；
  // 编辑端 TextRenderer 走 useSceneVariableStore 订阅，两端同语义。
  const varScript = !hasVarBinding
    ? ""
    : `<script>
(function(){
  var el = document.querySelector(".${uid}-content");
  if (!el) return;
  var VAR = ${JSON.stringify(bindVar)};
  var PATH = ${JSON.stringify(bindVarPath)};
  function applyVar(v) {
    if (v == null) return;
    if (PATH) {
      var parts = PATH.split(".");
      for (var i = 0; i < parts.length; i++) {
        if (v == null || typeof v !== "object") { v = undefined; break; }
        v = v[parts[i]];
      }
      if (v == null) return;
    }
    el.textContent = String(v);
  }
  try { if (window.__wc_sceneVars) applyVar(window.__wc_sceneVars[VAR]); } catch(e) {}
  window.addEventListener("wc:sceneVar", function(e) {
    try { var d = e.detail || {}; if (d.name === VAR) applyVar(d.value); } catch(e2) {}
  });
})();
</script>`;

  // ── 组装 ──
  // 整段 CSS 经 escapeStyleAttr：任何配置值里的双引号（典型为带引号的 font-family）
  // 都必须转义，否则会提前闭合 style 属性，令其后的 font-size/渐变等声明全部失效。
  // 无双引号的历史样式串逐字节不变。
  const containerStyleStr = escapeStyleAttr(containerStyles.join("; "));
  const contentStyleStr = contentStyles.length > 0 ? ` style="${escapeStyleAttr(contentStyles.join("; "))}"` : "";

  const html = `${styleTag}<div id="${uid}" style="${containerStyleStr}"><span class="${uid}-content"${contentStyleStr}>${contentHtml}</span></div>${jsCode}${varScript}`;

  // 声明式跳转：与 card / link-button / icon 同一发布裁决（page/anchor 由 resolveMenuLink
  // 解析成真实视图文件，url 走 safeCardHref 白名单）；不可解析 → 原样返回 <div>。
  const resolvedLink = resolveCardLink(c, ctx.scene?.views ?? [], !!ctx.preview);
  if (!resolvedLink.clickable) return html;
  return `<a href="${resolvedLink.href}"${resolvedLink.attrs} style="display:contents;text-decoration:none;color:inherit">${html}</a>`;
};

// ── 辅助函数 ──

function gradientDirCSS(dir: string): string {
  const map: Record<string, string> = {
    "to-right": "to right",
    "to-left": "to left",
    "to-bottom": "to bottom",
    "to-top": "to top",
    "to-right-bottom": "to bottom right",
    "to-left-bottom": "to bottom left",
  };
  return map[dir] ?? "to right";
}

function applyOpacity(color: string, opacity: number): string {
  if (color.startsWith("rgba")) return color;
  if (color.startsWith("#") && color.length === 7) {
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${opacity})`;
  }
  return color;
}

function getEnterKeyframes(anim: string): string {
  const keyframes: Record<string, string> = {
    fadeIn: "@keyframes textFadeIn { from { opacity:0 } to { opacity:1 } }",
    slideUp: "@keyframes textSlideUp { from { opacity:0; transform:translateY(30px) } to { opacity:1; transform:translateY(0) } }",
    slideDown: "@keyframes textSlideDown { from { opacity:0; transform:translateY(-30px) } to { opacity:1; transform:translateY(0) } }",
    slideLeft: "@keyframes textSlideLeft { from { opacity:0; transform:translateX(30px) } to { opacity:1; transform:translateX(0) } }",
    slideRight: "@keyframes textSlideRight { from { opacity:0; transform:translateX(-30px) } to { opacity:1; transform:translateX(0) } }",
    bounceIn: "@keyframes textBounceIn { 0% { opacity:0; transform:scale(0.3) } 50% { opacity:1; transform:scale(1.1) } 70% { transform:scale(0.92) } 100% { opacity:1; transform:scale(1) } }",
    zoomIn: "@keyframes textZoomIn { from { opacity:0; transform:scale(0.3) } to { opacity:1; transform:scale(1) } }",
    blurIn: "@keyframes textBlurIn { from { opacity:0; filter:blur(16px) } to { opacity:1; filter:blur(0) } }",
    flipIn: "@keyframes textFlipIn { from { opacity:0; transform:perspective(400px) rotateX(90deg) } to { opacity:1; transform:perspective(400px) rotateX(0) } }",
    charFadeIn: "@keyframes textCharFadeIn { from { opacity:0; transform:translateY(12px) } to { opacity:1; transform:translateY(0) } }",
    lineSlideUp: "@keyframes textLineSlideUp { from { opacity:0; transform:translateY(24px) } to { opacity:1; transform:translateY(0) } }",
  };
  return keyframes[anim] ?? "";
}

function getEnterAnimStyle(anim: string, duration: number): string {
  const mapping: Record<string, { initial: string; kf: string; easing: string }> = {
    fadeIn: { initial: "opacity:0", kf: "textFadeIn", easing: "ease-out" },
    slideUp: { initial: "opacity:0; transform:translateY(30px)", kf: "textSlideUp", easing: "ease-out" },
    slideDown: { initial: "opacity:0; transform:translateY(-30px)", kf: "textSlideDown", easing: "ease-out" },
    slideLeft: { initial: "opacity:0; transform:translateX(30px)", kf: "textSlideLeft", easing: "ease-out" },
    slideRight: { initial: "opacity:0; transform:translateX(-30px)", kf: "textSlideRight", easing: "ease-out" },
    bounceIn: { initial: "opacity:0; transform:scale(0.3)", kf: "textBounceIn", easing: "cubic-bezier(0.215,0.61,0.355,1)" },
    zoomIn: { initial: "opacity:0; transform:scale(0.3)", kf: "textZoomIn", easing: "ease-out" },
    blurIn: { initial: "opacity:0; filter:blur(16px)", kf: "textBlurIn", easing: "ease-out" },
    flipIn: { initial: "opacity:0; transform:perspective(400px) rotateX(90deg)", kf: "textFlipIn", easing: "ease-out" },
  };
  const cfg = mapping[anim];
  if (!cfg) return "";
  return `${cfg.initial}; animation: ${cfg.kf} ${duration}ms ${cfg.easing} forwards`;
}

function getLoopAnimStyle(
  anim: string,
  duration: number,
): { keyframes: string; animation: string } {
  const kfMap: Record<string, string> = {
    breathing: "@keyframes textBreathing { 0%,100% { opacity:1 } 50% { opacity:0.25 } }",
    blink: "@keyframes textBlink { 0%,49% { opacity:1 } 50%,100% { opacity:0 } }",
    pulse: "@keyframes textPulse { 0%,100% { transform:scale(1) } 50% { transform:scale(1.15) } }",
    flowingGradient: "@keyframes textFlowingGradient { 0% { background-position:0% 50% } 50% { background-position:100% 50% } 100% { background-position:0% 50% } }",
    shineSweep: "@keyframes textShineSweep { 0% { background-position:-200% center } 100% { background-position:200% center } }",
  };

  switch (anim) {
    case "breathing":
      return { keyframes: kfMap.breathing, animation: `textBreathing ${duration}ms ease-in-out infinite` };
    case "blink":
      return { keyframes: kfMap.blink, animation: `textBlink ${duration}ms step-end infinite` };
    case "pulse":
      return { keyframes: kfMap.pulse, animation: `textPulse ${duration}ms ease-in-out infinite` };
    case "flowingGradient": {
      return {
        keyframes: kfMap.flowingGradient,
        animation: `textFlowingGradient ${duration}ms linear infinite`,
      };
    }
    case "shineSweep": {
      return {
        keyframes: kfMap.shineSweep,
        animation: `textShineSweep ${duration}ms linear infinite`,
      };
    }
    default:
      return { keyframes: "", animation: "" };
  }
}
