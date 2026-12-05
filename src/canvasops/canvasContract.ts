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

import i18n from "../core/i18n";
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
    i18n.t("canvasops:canvasContract.s_1") +
    i18n.t("canvasops:canvasContract.s_2") +
    i18n.t("canvasops:canvasContract.s_3"),
  height:
    i18n.t("canvasops:canvasContract.s_4") +
    i18n.t("canvasops:canvasContract.s_5") +
    i18n.t("canvasops:canvasContract.s_6") +
    i18n.t("canvasops:canvasContract.s_7") +
    i18n.t("canvasops:canvasContract.s_8"),
  minHeight:
    i18n.t(`canvasops:canvasContract.t_9`, { p0: CANVAS_MIN_H, p1: CANVAS_MAX_H }) +
    i18n.t("canvasops:canvasContract.s_10") +
    i18n.t("canvasops:canvasContract.s_11"),
  background:
    i18n.t("canvasops:canvasContract.s_12") +
    i18n.t("canvasops:canvasContract.s_13") +
    i18n.t("canvasops:canvasContract.s_14") +
    i18n.t("canvasops:canvasContract.s_15"),
  padding:
    i18n.t("canvasops:canvasContract.s_16") +
    i18n.t("canvasops:canvasContract.s_17"),
  fontFamily:
    i18n.t("canvasops:canvasContract.s_18"),
  maxWidth:
    i18n.t("canvasops:canvasContract.s_19"),
  metadata:
    i18n.t("canvasops:canvasContract.s_20") +
    i18n.t("canvasops:canvasContract.s_21"),
  fitMode:
    i18n.t("canvasops:canvasContract.s_22") +
    i18n.t("canvasops:canvasContract.s_23") +
    i18n.t("canvasops:canvasContract.s_24") +
    i18n.t("canvasops:canvasContract.s_25"),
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
    note: i18n.t("canvasops:canvasContract.note_26"),
  },
  {
    type: "gradient",
    required: ["gradient.direction", i18n.t("canvasops:canvasContract.s_27")],
    example: { type: "gradient", gradient: { direction: "to-bottom", colors: ["#1a1a2e", "#16213e"] } },
    note: i18n.t("canvasops:canvasContract.note_28"),
  },
  {
    type: "image",
    required: ["imageUrl"],
    example: { type: "image", imageUrl: "https://example.com/bg.jpg", imageFit: "cover", color: "#000000" },
    note: i18n.t("canvasops:canvasContract.note_29"),
  },
  {
    type: "video",
    required: ["videoUrl"],
    example: { type: "video", videoUrl: "https://example.com/bg.mp4", videoAutoplay: true, videoMuted: true, videoLoop: true },
    note: i18n.t("canvasops:canvasContract.note_30"),
  },
];

// ───────────────── Render / viewport semantics ─────────────────

export const CANVAS_RENDER_SEMANTICS = {
  editorCanvas:
    i18n.t("canvasops:canvasContract.s_31") +
    i18n.t("canvasops:canvasContract.s_32"),
  publishedPage:
    i18n.t("canvasops:canvasContract.s_33") +
    i18n.t("canvasops:canvasContract.s_34") +
    i18n.t("canvasops:canvasContract.s_35") +
    i18n.t("canvasops:canvasContract.s_36"),
  contain:
    i18n.t("canvasops:canvasContract.s_37") +
    i18n.t("canvasops:canvasContract.s_38"),
  widthFill:
    i18n.t("canvasops:canvasContract.s_39") +
    i18n.t("canvasops:canvasContract.s_40") +
    i18n.t("canvasops:canvasContract.s_41"),
  previewWindow:
    i18n.t("canvasops:canvasContract.s_42") +
    i18n.t("canvasops:canvasContract.s_43") +
    i18n.t("canvasops:canvasContract.s_44"),
  heightDecoupling:
    i18n.t("canvasops:canvasContract.s_45") +
    i18n.t("canvasops:canvasContract.s_46") +
    i18n.t("canvasops:canvasContract.s_47") +
    i18n.t("canvasops:canvasContract.s_48"),
} as const;

export const CANVAS_NOTES = [
  i18n.t("canvasops:canvasContract.s_49"),
  i18n.t("canvasops:canvasContract.s_50"),
  i18n.t("canvasops:canvasContract.s_51"),
  i18n.t("canvasops:canvasContract.s_52"),
  i18n.t("canvasops:canvasContract.s_53"),
  i18n.t("canvasops:canvasContract.s_54"),
  i18n.t("canvasops:canvasContract.s_55"),
] as const;

// ───────────────── Static JSON Schema (canvas_set.args.canvas) ─────────────────

const colorProp = (description: string) => ({
  type: "string",
  description,
});

export const CANVAS_ARG_SCHEMA: Record<string, unknown> = {
  type: "object",
  description:
    i18n.t("canvasops:canvasContract.s_56") +
    i18n.t("canvasops:canvasContract.s_57"),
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
          description: i18n.t("canvasops:canvasContract.description_58"),
        },
        color: colorProp(i18n.t("canvasops:canvasContract.s_59")),
        gradient: {
          type: "object",
          description: i18n.t("canvasops:canvasContract.description_60"),
          properties: {
            direction: {
              type: "string",
              enum: [...GRADIENT_DIRECTIONS],
              description: i18n.t("canvasops:canvasContract.description_61"),
            },
            colors: {
              type: "array",
              minItems: 2,
              maxItems: 2,
              items: { type: "string" },
              description: i18n.t("canvasops:canvasContract.description_62"),
            },
          },
        },
        imageUrl: colorProp(i18n.t("canvasops:canvasContract.s_63")),
        imageFit: {
          type: "string",
          enum: [...IMAGE_FITS],
          description: i18n.t("canvasops:canvasContract.description_64"),
        },
        videoUrl: colorProp(i18n.t("canvasops:canvasContract.s_65")),
        videoAutoplay: { type: "boolean", description: i18n.t("canvasops:canvasContract.description_66") },
        videoMuted: { type: "boolean", description: i18n.t("canvasops:canvasContract.description_67") },
        videoLoop: { type: "boolean", description: i18n.t("canvasops:canvasContract.description_68") },
      },
    },
    padding: {
      type: "object",
      description: CANVAS_FIELD_SEMANTICS.padding,
      properties: {
        top: { type: "number", description: i18n.t("canvasops:canvasContract.description_69") },
        right: { type: "number", description: i18n.t("canvasops:canvasContract.description_70") },
        bottom: { type: "number", description: i18n.t("canvasops:canvasContract.description_71") },
        left: { type: "number", description: i18n.t("canvasops:canvasContract.description_72") },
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
        title: { type: "string", description: i18n.t("canvasops:canvasContract.description_73") },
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
    hint: i18n.t("canvasops:canvasContract.hint_74") +
      i18n.t("canvasops:canvasContract.s_75"),
  };
}
