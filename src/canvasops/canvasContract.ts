/**
 * Canvas contract — the ONE source of truth for what the canvas is and how an
 * external agent may configure it.
 *
 * This module is a LEAF (type-only imports, no editor/store/runtime deps). Its
 * consumers are deliberately diverse so the documentation can never drift away
 * from the runtime:
 *   - executor.ts::gateCanvas          → whitelist / enums / bounds
 *   - executor.ts::canvas_get          → self-describing read-back payload
 *   - editor/actionArgs.ts::argsSchemaOf("canvas_set") → static JSON Schema
 *   - agent-api/{actions,openapi,component-api}.json + README → gen:api output
 *
 * The contract describes CURRENT behaviour only: `height` is a growable editor
 * work-area floor, and in `width-fill` it no longer drives the browser page
 * height. Never document an intended fix as if it were shipped.
 */

import type { CanvasConfig } from "../types/canvasConfig";

// ───────────────── Runtime whitelist (gateCanvas consumes these) ─────────────────

export const CANVAS_TOP_KEYS = [
  "width", "height", "minHeight", "background", "padding",
  "fontFamily", "maxWidth", "metadata", "fitMode",
] as const;

export const FIT_MODES = ["contain", "width-fill"] as const;
export const BG_TYPES = ["solid", "gradient", "image", "video"] as const;
export const GRADIENT_DIRECTIONS = [
  "to-right", "to-left", "to-bottom", "to-top",
  "to-bottom-right", "to-bottom-left", "to-top-right", "to-top-left", "radial",
] as const;
export const IMAGE_FITS = ["cover", "contain", "fill", "none"] as const;

/** Same clamp window as normalizeCanvasConfig::minHeight. Out-of-range is REJECTED, never silently clamped. */
export const CANVAS_MIN_H = 200;
export const CANVAS_MAX_H = 8640;

// ───────────────── Field semantics ─────────────────

export const CANVAS_FIELD_SEMANTICS: Record<(typeof CANVAS_TOP_KEYS)[number], string> = {
  width:
    "设计稿宽度（px），不是浏览器窗口宽度。预览/发布时 .page 带 data-design-width=width，" +
    "viewport fit 脚本以 window.innerWidth / width 计算缩放；组件坐标按这个宽度绝对定位。" +
    "反推导入时会取采集视口宽度（常见 1440）。改它会整体改变所有组件的横向比例基准。",
  height:
    "编辑区设计稿高度（px），可自由增加：编辑区实际画布高 = max(height, 最底组件 bottom) + 底部留白，" +
    "再乘 zoom 显示，它是可增长的工作区底板，不是浏览器视口高度。" +
    "2026-11-14 起两端口径已分开：contain 下它仍是 .page 的固定 min-height（等比塞进视口，存量场景零变化）；" +
    "width-fill 下 codegen 只写 min-height:0，实际页面高由 buildViewportFitScript 按 scrollHeight + 视口/scale 复算，" +
    "data-design-height 退化为元数据 —— 在编辑区加高 height 不再撑长浏览器文档，也不再产生底部空白。",
  minHeight:
    `内容不足时编辑区画布保持的最小高度（px，区间 ${CANVAS_MIN_H}~${CANVAS_MAX_H}）。` +
    "属性面板文案「模拟真实网页的首屏高度」；它只在编辑区生效，不参与发布端 .page 的 min-height。" +
    "越界值会被 gateCanvas 逐名拒收，不会静默夹值。",
  background:
    "画布背景对象。type 决定渲染分支：solid 用 color；gradient 用 gradient.direction + gradient.colors（必须恰好 2 色）；" +
    "image 用 imageUrl + imageFit；video 用 videoUrl + videoAutoplay/videoMuted/videoLoop。" +
    "背景 CSS 同时落到 body（buildViewportFitScript 的 bodyBackground），因此视口比例与画布不同时外露区域同色。" +
    "完整配方见 canvas_get 回包的 backgroundGuide。",
  padding:
    "画布内边距 {top,right,bottom,left}（px）。发布端写成 .page 的 padding；" +
    "反推导入站点一律置 0，因为采集到的绝对坐标已经含了外边距。",
  fontFamily:
    "全局默认字体栈字符串，发布端落到 body/CSS 变量。反推导入时取源站 theme.type.fontSans。",
  maxWidth:
    "内容区最大宽度约束（px），null = 跟随画布宽度。用于宽屏限宽，不改变 width 这个坐标基准。",
  metadata:
    "页面 SEO 元数据 {title, description, keywords: string[], favicon}。" +
    "反推导入时从被采集页的 meta 取真值；空串/空数组表示源站没写，不要编造。",
  fitMode:
    "站点呈现模式。contain（缺省/undefined）= 等比塞进视口、居中、禁滚动，老场景字节级零变化；" +
    "width-fill = 按宽铺满 + 纵向滚动的长页文档流，反推导入站点由 materialize 显式设置。" +
    "contain 用 scale=min(vw/dw, vh/dh)，width-fill 用 scale=vw/dw 并复算页面高。" +
    "fitMode 只认这两个字面量，脏值不落键。",
};

// ───────────────── Background recipes ─────────────────

export interface CanvasBackgroundRecipe {
  type: (typeof BG_TYPES)[number];
  required: string[];
  example: Record<string, unknown>;
  note: string;
}

export const CANVAS_BG_GUIDE: CanvasBackgroundRecipe[] = [
  {
    type: "solid",
    required: ["color"],
    example: { type: "solid", color: "#100c06" },
    note: "纯色。color 接受 #rgb/#rrggbb/rgb()/rgba()/hsl() 等 CSS 颜色；不要传 backgroundOpacity 这种不存在的键。",
  },
  {
    type: "gradient",
    required: ["gradient.direction", "gradient.colors (恰好 2 色)"],
    example: { type: "gradient", gradient: { direction: "to-bottom", colors: ["#1a1a2e", "#16213e"] } },
    note: "线性/径向渐变。colors 必须恰好 2 个色值（渲染层限制，gateCanvas 会拒收其它长度）；direction 见 GRADIENT_DIRECTIONS。",
  },
  {
    type: "image",
    required: ["imageUrl"],
    example: { type: "image", imageUrl: "https://example.com/bg.jpg", imageFit: "cover", color: "#000000" },
    note: "图片背景。imageFit 只认 cover/contain/fill/none；color 是图片加载失败前的兜底底色。素材可先用 asset_import 落库再取 URL。",
  },
  {
    type: "video",
    required: ["videoUrl"],
    example: { type: "video", videoUrl: "https://example.com/bg.mp4", videoAutoplay: true, videoMuted: true, videoLoop: true },
    note: "视频背景。codegen 会额外包一层 overflow:hidden 容器并把内容提到 z-index:1；自动播放通常必须 videoMuted:true。",
  },
];

// ───────────────── Render / viewport semantics ─────────────────

export const CANVAS_RENDER_SEMANTICS = {
  editorCanvas:
    "编辑区是设计工作区：canvasContentHeight = max(canvasConfig.height, 组件最底边) + CANVAS_BOTTOM_PADDING(0)，" +
    "再按 zoom 缩放显示（src/editor/canvas/EditorCanvas/useCanvasScene.ts）。它可以随内容增长，与浏览器视口高度无关。",
  publishedPage:
    "发布端 .page 固定 width=canvasConfig.width，并带 data-design-width / data-design-height" +
    "（src/codegen/engine.ts）。min-height 按 fitMode 分流：contain = canvasConfig.height（历史行为），" +
    "width-fill = 0（由脚本按真实内容复算）。预览与发布共用同一份 HTML，" +
    "适配逻辑只有 buildViewportFitScript（src/codegen/viewport.ts），不存在「预览一套、发布一套」。",
  contain:
    "scale = min(视口宽/设计宽, 视口高/设计高)；html/body 锁 100% + overflow:hidden，画布完整居中不滚动。" +
    "视口比例 ≠ 画布比例时，画布外露区域由 body 背景兜底（与画布同色），视觉上表现为四周留白。",
  widthFill:
    "scale = 视口宽/设计宽；先清空上一轮 style.height，页面高 = max(.page.scrollHeight, 视口高/scale) 后写回，长页纵向滚动。" +
    "至少保证一屏（zoom 后布局高 = CSS 高 × scale）。反推导入站点走这个模式" +
    "（src/reverse/mapper/materialize.ts 把内容累加高度写进 canvasConfig.height，并置 fitMode=width-fill，但 height 只作编辑区底板）。",
  previewWindow:
    "点击编辑器「预览」时窗口尺寸取 firstView.canvasConfig.width/height（src/editor/SceneEditor.tsx），" +
    "再由 window.service.ts cap 到 1920×1080。窗口有标题栏，实际 innerHeight 小于传入的 height，" +
    "所以「画布设计高」与「浏览器可见高」永远不相等，这是设计使然而非渲染 bug。",
  heightDecoupling:
    "曾有「一个 height 两种语义」冲突：编辑区可增长工作区底板 vs 浏览器文档固定 min-height，" +
    "导致编辑区加高画布连带撑长发布页、底部出现无内容背景空白。2026-11-14 方案 B 已在 width-fill 落地解耦：" +
    "产物 .page 只留 min-height:0，页面高由 buildViewportFitScript 按 scrollHeight 与视口/scale 复算；" +
    "contain 仍按设计稿等比缩放（等比居中的明确设计，不是缺陷）。契约锁见 canvas-height-parity.test.ts。",
} as const;

export const CANVAS_NOTES = [
  "canvas_set 是增量 patch：只写要改的键，未写的键保持原值；传 {} 等于 no-op。",
  "参数既可写成 { canvas: {...} }，也可把字段直接摊在动作参数顶层（gateCanvas(args.canvas ?? args)）。",
  "未知顶层键、非纯 JSON 值、越界 minHeight、非法 fitMode/background.type、非 2 色渐变都会被逐名拒收在 droppedKeys，不会静默改写。",
  "回包 canvasConfig 是 setCanvasConfig 之后的落库真值，applied 列出真正生效的键；不要拿自己写入的值当结果。",
  "布局前建议先 canvas_get 拿当前画布 + schema + backgroundGuide，再决定 width/height/background；宽度决定所有组件的坐标基准，改宽度前先想清楚。",
  "width-fill 长页的浏览器页面高 = max(.page.scrollHeight, 视口高/scale)，由 fit 脚本复算，与编辑区 height 无关；在编辑区加高画布只是给自己留排版余量。contain 仍按设计稿等比缩放。",
  "源站没有的背景/元数据必须显式置空或关闭，不要编造品牌色、标题或 favicon。",
] as const;

// ───────────────── Static JSON Schema (canvas_set.args.canvas) ─────────────────

const colorProp = (description: string) => ({
  type: "string",
  description,
});

export const CANVAS_ARG_SCHEMA: Record<string, unknown> = {
  type: "object",
  description:
    "画布配置增量 patch。仅写要改的键；顶层不认识的键会被 gateCanvas 拒收并记入 droppedKeys。" +
    "完整字段语义、背景配方与预览/发布宽高口径见 canvas_get 回包。",
  additionalProperties: false,
  properties: {
    width: {
      type: "number",
      exclusiveMinimum: 0,
      description: CANVAS_FIELD_SEMANTICS.width,
    },
    height: {
      type: "number",
      exclusiveMinimum: 0,
      description: CANVAS_FIELD_SEMANTICS.height,
    },
    minHeight: {
      type: "number",
      minimum: CANVAS_MIN_H,
      maximum: CANVAS_MAX_H,
      description: CANVAS_FIELD_SEMANTICS.minHeight,
    },
    background: {
      type: "object",
      description: CANVAS_FIELD_SEMANTICS.background,
      properties: {
        type: {
          type: "string",
          enum: [...BG_TYPES],
          description: "背景类型。solid / gradient / image / video；其它字面量会被拒收。",
        },
        color: colorProp("纯色值，也是图片/视频背景的兜底底色。例：#100c06 / rgba(16,12,6,0.8)。"),
        gradient: {
          type: "object",
          description: "type=gradient 时生效。colors 必须恰好 2 个色值。",
          properties: {
            direction: {
              type: "string",
              enum: [...GRADIENT_DIRECTIONS],
              description: "渐变方向；radial 为径向渐变。",
            },
            colors: {
              type: "array",
              minItems: 2,
              maxItems: 2,
              items: { type: "string" },
              description: "恰好 2 个 CSS 色值，如 [\"#1a1a2e\",\"#16213e\"]。",
            },
          },
        },
        imageUrl: colorProp("type=image 时的图片地址（http/https/data: 或 asset_import 落库后的 URL）。"),
        imageFit: {
          type: "string",
          enum: [...IMAGE_FITS],
          description: "图片填充方式 cover / contain / fill / none。",
        },
        videoUrl: colorProp("type=video 时的视频地址。"),
        videoAutoplay: { type: "boolean", description: "视频自动播放。" },
        videoMuted: { type: "boolean", description: "视频静音；自动播放通常需要 true。" },
        videoLoop: { type: "boolean", description: "视频循环。" },
      },
    },
    padding: {
      type: "object",
      description: CANVAS_FIELD_SEMANTICS.padding,
      properties: {
        top: { type: "number", description: "上内边距 px" },
        right: { type: "number", description: "右内边距 px" },
        bottom: { type: "number", description: "下内边距 px" },
        left: { type: "number", description: "左内边距 px" },
      },
    },
    fontFamily: {
      type: "string",
      description: CANVAS_FIELD_SEMANTICS.fontFamily,
    },
    maxWidth: {
      type: ["number", "null"],
      exclusiveMinimum: 0,
      description: CANVAS_FIELD_SEMANTICS.maxWidth,
    },
    metadata: {
      type: "object",
      description: CANVAS_FIELD_SEMANTICS.metadata,
      properties: {
        title: { type: "string", description: "页面标题" },
        description: { type: "string", description: "meta description" },
        keywords: { type: "array", items: { type: "string" }, description: "meta keywords" },
        favicon: { type: "string", description: "favicon URL" },
      },
    },
    fitMode: {
      type: "string",
      enum: [...FIT_MODES],
      description: CANVAS_FIELD_SEMANTICS.fitMode,
    },
  },
};

/**
 * Self-describing payload for canvas_get. `canvasConfig` is passed through
 * untouched: OpsCtx.canvasConfig() is an injected adapter typed as a plain
 * record, so claiming a stricter shape here would be a lie.
 */
export function buildCanvasGetPayload(
  canvasConfig: CanvasConfig | Record<string, unknown>,
): Record<string, unknown> {
  return {
    canvasConfig,
    setAction: "canvas_set",
    schema: CANVAS_ARG_SCHEMA,
    fieldSemantics: CANVAS_FIELD_SEMANTICS,
    backgroundGuide: CANVAS_BG_GUIDE,
    renderSemantics: CANVAS_RENDER_SEMANTICS,
    notes: [...CANVAS_NOTES],
    hint: "布局前先读本回包：width 定坐标基准，background 按 backgroundGuide 选 type 配方，" +
      "fitMode 决定预览/页面高度口径；只把要改的键交给 canvas_set。",
  };
}
