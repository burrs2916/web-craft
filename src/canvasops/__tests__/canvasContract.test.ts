/**
 * Canvas contract locks (2026-11-14).
 *
 * An external black-box agent has to learn how to configure the canvas — most
 * importantly the background and the width/height semantics — BEFORE it lays
 * out a single component. These assertions pin the three places that must say
 * the same thing: the runtime gate, the canvas_get read-back and the static
 * contract that gets copied into every work directory.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  BG_TYPES,
  CANVAS_ARG_SCHEMA,
  CANVAS_BG_GUIDE,
  CANVAS_FIELD_SEMANTICS,
  CANVAS_MAX_H,
  CANVAS_MIN_H,
  CANVAS_RENDER_SEMANTICS,
  CANVAS_TOP_KEYS,
  FIT_MODES,
  GRADIENT_DIRECTIONS,
  IMAGE_FITS,
  buildCanvasGetPayload,
} from "../canvasContract";
import { argsSchemaOf } from "../../editor/actionArgs";
import { gateCanvas, executeCanvasOps, type OpsCtx } from "../executor";
import { CAPABILITY_BY_NAME } from "../capabilities";
import { DEFAULT_CANVAS_CONFIG, type CanvasConfig } from "../../types/canvasConfig";

function src(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

/** Minimal ctx: canvas_get / canvas_set only need these three adapters. */
function canvasCtx(initial: CanvasConfig = { ...DEFAULT_CANVAS_CONFIG }) {
  let current: Record<string, unknown> = { ...initial };
  const ctx = {
    isReady: () => true,
    canvasConfig: () => current,
    setCanvasConfig: (patch: Record<string, unknown>) => {
      current = { ...current, ...patch };
    },
  } as unknown as OpsCtx;
  return { ctx, read: () => current };
}

const schemaProps = CANVAS_ARG_SCHEMA.properties as Record<string, Record<string, unknown>>;
const bgProps = schemaProps.background.properties as Record<string, Record<string, unknown>>;

describe("canvasContract — one table feeds gate, read-back and static contract", () => {
  it("schema top-level keys are exactly the runtime whitelist", () => {
    expect(Object.keys(schemaProps).sort()).toEqual([...CANVAS_TOP_KEYS].sort());
    expect(CANVAS_ARG_SCHEMA.additionalProperties).toBe(false);
    expect(Object.keys(CANVAS_FIELD_SEMANTICS).sort()).toEqual([...CANVAS_TOP_KEYS].sort());
    for (const key of CANVAS_TOP_KEYS) {
      expect(CANVAS_FIELD_SEMANTICS[key].length, `${key} needs real semantics`).toBeGreaterThan(20);
    }
  });

  it("enums in the schema are the SAME arrays the gate uses", () => {
    expect(bgProps.type.enum).toEqual([...BG_TYPES]);
    expect(schemaProps.fitMode.enum).toEqual([...FIT_MODES]);
    expect((bgProps.gradient.properties as Record<string, Record<string, unknown>>).direction.enum)
      .toEqual([...GRADIENT_DIRECTIONS]);
    expect(bgProps.imageFit.enum).toEqual([...IMAGE_FITS]);
    expect(schemaProps.minHeight.minimum).toBe(CANVAS_MIN_H);
    expect(schemaProps.minHeight.maximum).toBe(CANVAS_MAX_H);
    // gradient colors: exactly two, enforced both by schema and by gateCanvas
    const colors = (bgProps.gradient.properties as Record<string, Record<string, unknown>>).colors;
    expect(colors.minItems).toBe(2);
    expect(colors.maxItems).toBe(2);
  });

  it("documents the shipped width-fill height decoupling, not an intended fix", () => {
    expect(CANVAS_FIELD_SEMANTICS.height).toContain("min-height:0");
    expect(CANVAS_FIELD_SEMANTICS.height).toContain("不再撑长浏览器文档");
    expect(CANVAS_FIELD_SEMANTICS.minHeight).toContain("不参与发布端");
    expect(CANVAS_RENDER_SEMANTICS.heightDecoupling).toContain("已在 width-fill 落地解耦");
    expect(CANVAS_RENDER_SEMANTICS.heightDecoupling).toContain("canvas-height-parity.test.ts");
    expect(CANVAS_RENDER_SEMANTICS.editorCanvas).toContain("canvasContentHeight");
    expect(CANVAS_RENDER_SEMANTICS.previewWindow).toContain("1920×1080");
    expect(CANVAS_RENDER_SEMANTICS.widthFill).toContain("scrollHeight");
    expect(CANVAS_RENDER_SEMANTICS.widthFill).toContain("视口高/scale");
  });

  it("four background recipes are complete and every example passes the real gate", () => {
    expect(CANVAS_BG_GUIDE.map((r) => r.type)).toEqual([...BG_TYPES]);
    for (const recipe of CANVAS_BG_GUIDE) {
      expect(recipe.required.length).toBeGreaterThan(0);
      expect(recipe.note.length).toBeGreaterThan(20);
      const g = gateCanvas({ background: recipe.example });
      expect(g.droppedKeys, `${recipe.type} recipe must be accepted as-is`).toEqual([]);
      expect(g.accepted.background).toEqual(recipe.example);
    }
  });

  it("gate rejects the exact mistakes the contract warns about", () => {
    expect(gateCanvas({ backgroundOpacity: 0.5 }).droppedKeys[0]).toMatchObject({ key: "backgroundOpacity" });
    expect(gateCanvas({ fitMode: "auto" }).droppedKeys[0].reason).toContain("contain/width-fill");
    expect(gateCanvas({ minHeight: CANVAS_MAX_H + 1 }).droppedKeys[0].reason).toMatch(/不静默夹值|not silently clamped/);
    expect(gateCanvas({ background: { type: "solid", gradient: { colors: ["#a", "#b", "#c"] } } })
      .droppedKeys[0].key).toBe("background.gradient.colors");
    expect(gateCanvas({ background: { type: "pattern" } }).droppedKeys[0].key).toBe("background.type");
  });

  it("canvas_set static argsSchema exposes the full nested canvas schema; other actions are lightweight but no longer placeholders", () => {
    expect(argsSchemaOf("canvas_set")).toEqual({
      type: "object",
      properties: { canvas: CANVAS_ARG_SCHEMA },
      required: [],
      additionalProperties: false,
    });
    // 2026-11-14 黑盒复检：占位描述已被真语义替换，但 canvas_set 仍是唯一带富嵌套 schema 的动作。
    const plain = argsSchemaOf("component_remove") as {
      properties: Record<string, { type?: string; description?: string }>;
      required: string[];
      additionalProperties: boolean;
    };
    expect(Object.keys(plain.properties).sort()).toEqual(["confirm", "id"]);
    expect(plain.required).toEqual(["id"]);
    expect(plain.additionalProperties).toBe(false);
    for (const k of ["confirm", "id"]) {
      expect(plain.properties[k].type).toBeTruthy();
      expect(plain.properties[k].description).not.toMatch(/^运行期闸门消费的键/);
    }
  });

  it("canvas_get read-back is self-describing", () => {
    const payload = buildCanvasGetPayload(DEFAULT_CANVAS_CONFIG);
    expect(payload.canvasConfig).toBe(DEFAULT_CANVAS_CONFIG);
    expect(payload.setAction).toBe("canvas_set");
    expect(payload.schema).toBe(CANVAS_ARG_SCHEMA);
    expect(payload.fieldSemantics).toBe(CANVAS_FIELD_SEMANTICS);
    expect(payload.backgroundGuide).toBe(CANVAS_BG_GUIDE);
    expect(payload.renderSemantics).toBe(CANVAS_RENDER_SEMANTICS);
    expect((payload.notes as string[]).length).toBeGreaterThan(4);
    expect(String(payload.hint)).toContain("布局前");
  });

  it("real executor: canvas_get returns the contract, canvas_set applies a background and reads back truth", () => {
    const { ctx, read } = canvasCtx();
    const got = executeCanvasOps({ action: "canvas_get" }, ctx);
    expect(got.ok).toBe(true);
    const data = got.data as Record<string, unknown>;
    expect(data.schema).toBe(CANVAS_ARG_SCHEMA);
    expect(data.backgroundGuide).toBe(CANVAS_BG_GUIDE);
    expect((data.canvasConfig as CanvasConfig).width).toBe(DEFAULT_CANVAS_CONFIG.width);

    const set = executeCanvasOps(
      { action: "canvas_set", args: { canvas: { width: 1440, background: { type: "gradient", gradient: { direction: "to-bottom", colors: ["#100c06", "#241a0e"] } }, fitMode: "width-fill" } } },
      ctx,
    );
    expect(set.ok).toBe(true);
    const setData = set.data as Record<string, unknown>;
    expect((setData.applied as string[]).sort()).toEqual(["background", "fitMode", "width"]);
    expect(setData.droppedKeys).toEqual([]);
    // Read-back is the stored truth, not the agent's own input.
    expect((setData.canvasConfig as CanvasConfig).width).toBe(1440);
    expect((setData.canvasConfig as CanvasConfig).fitMode).toBe("width-fill");
    expect(read().background).toMatchObject({ type: "gradient" });
  });

  it("executor no longer keeps a second copy of the gate vocabulary", () => {
    const exec = src("src/canvasops/executor.ts");
    expect(exec).toContain('from "./canvasContract"');
    expect(exec).toContain("buildCanvasGetPayload(ctx.canvasConfig())");
    expect(exec).not.toContain('const CANVAS_TOP_KEYS = [');
    expect(exec).not.toContain('const BG_TYPES = [');
    expect(exec).not.toContain('const FIT_MODES = [');
  });

  it("capability purposes tell an external agent where the canvas details are", () => {
    expect(CAPABILITY_BY_NAME.canvas_get.purpose).toMatch(/布局前第一动作|first action before layout/);
    expect(CAPABILITY_BY_NAME.canvas_get.purpose).toMatch(/背景设置配方|background setting recipes/);
    expect(CAPABILITY_BY_NAME.canvas_set.purpose).toContain("solid/gradient/image/video");
    expect(CAPABILITY_BY_NAME.canvas_set.purpose).toContain("droppedKeys");
  });

  it("cold-start capabilities workflow orders canvas BEFORE layout", () => {
    const native = src("src-tauri/src/interface/agent_api/native.rs");
    expect(native).toContain('"11 canvas_get —— 布局前的首个动作');
    expect(native).toContain('"12 结构完成后 preview_open');
    // 阶段②铁律（第二十七轮）：冷启动第一入口就要讲清"先读源码、IR 仅作骨架"
    expect(native).toContain("6b 【阶段②铁律：先读源码全貌，IR 仅作骨架】");
    expect(native).toContain("localPath");
    // An agent that only ever calls `capabilities` must still be told to set
    // the canvas first; the handbook repeats the very same step number.
    const readmeFile = resolve(process.cwd(), "agent-api/README.md");
    if (existsSync(readmeFile)) {
      const readme = readFileSync(readmeFile, "utf8");
      expect(readme).toContain("8  canvas_get → canvas_set");
      expect(readme).toContain("## 布局前必读：画布怎么设");
    }
  });

  // agent-api/ is a generated, untracked directory. Never make CI depend on it.
  const actionsFile = resolve(process.cwd(), "agent-api/actions.json");
  it.skipIf(!existsSync(actionsFile))("generated actions.json carries the same rich canvas schema", () => {
    const manifest = JSON.parse(readFileSync(actionsFile, "utf8")) as {
      actions: Array<{ action: string; purpose: string; argsSchema: Record<string, unknown> }>;
    };
    const set = manifest.actions.find((a) => a.action === "canvas_set")!;
    expect(set.argsSchema).toEqual(argsSchemaOf("canvas_set"));
    expect((set.argsSchema.properties as Record<string, unknown>).canvas).toBeTruthy();
    const get = manifest.actions.find((a) => a.action === "canvas_get")!;
    // 磁盘 actions.json 可能以任一语言生成（GEN_LANG），两种语言的 purpose 都算过。
    expect(get.purpose).toMatch(/布局前第一动作|The first action before layout/);
  });
});
