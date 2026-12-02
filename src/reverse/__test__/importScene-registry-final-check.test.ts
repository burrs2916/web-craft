/**
 * P1-D 注册表终检（importScene.ts · surveySceneComponents）回归锁（2026-11-19）。
 *
 * 锁的是什么：反推产物落库前对全部组件做一次类型普查 —— **编辑器里不允许出现
 * 注册表不认识的组件 type**（未知 type 连属性面板 / codegen / 发布端都是未定义行为，
 * 违反"反推元素必须与编辑器组件对应"的铁律）。未知 type 原地降级 container +
 * metadata.reverse.importNotes 留痕；未传 registryHas 时行为与历史逐字节一致。
 *
 * Stage 3→4 的 validateProposal 已用 registrySpecSource 做过同口径裁决；这里是
 * 落库前最后一道兜底（注册表可能在提案校验后变化，或物化器被绕过）。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

import { prepareImportedScene, surveySceneComponents, parseSceneDraftJson } from "../pipeline/importScene";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent } from "../../types/editor";

const KNOWN = new Set(["container", "text", "heading", "button"]);

function comp(id: string, type: string, over: Partial<SceneComponent> = {}): SceneComponent {
  return {
    id,
    type,
    name: id,
    transform: { x: 0, y: 0, width: 100, height: 40, rotation: 0, scale: { x: 1, y: 1 } },
    layerId: "L1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: {},
    ...over,
  };
}

function draft(over: Partial<SceneDSL> = {}): SceneDSL {
  return {
    id: "draft_1",
    name: "复刻草稿",
    tags: [],
    status: "draft",
    metadata: { reverse: { jobId: "job-1" } },
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

describe("surveySceneComponents：类型普查", () => {
  it("views 内未知 type 原地降级 container，留痕含 viewId#id", () => {
    const d = draft({
      views: [
        {
          id: "view_home",
          name: "Home",
          layers: [],
          components: [comp("c1", "text"), comp("c2", "pricing-table-pro", { config: { price: 9 } })],
        },
      ],
    });
    const { next, notes } = surveySceneComponents(d, (t) => KNOWN.has(t));
    const comps = next.views![0].components;
    expect(comps[0].type).toBe("text");
    expect(comps[1].type).toBe("container");
    // 降级不动 config / id —— 物料保留，待人工在面板里重配
    expect(comps[1].id).toBe("c2");
    expect(comps[1].config).toEqual({ price: 9 });
    expect(notes).toEqual(["unknown-type:pricing-table-pro → container（view_home#c2）"]);
  });

  it("globalComponents / editorComponents 三处全覆盖", () => {
    const d = draft({
      views: [{ id: "v", name: "V", layers: [], components: [comp("a", "navbar-mystery")] }],
      globalComponents: [comp("g", "ghost-widget")],
      editorComponents: [comp("e", "phantom-block")],
    });
    const { notes } = surveySceneComponents(d, (t) => KNOWN.has(t));
    expect(notes).toHaveLength(3);
    expect(notes.join("|")).toContain("v#a");
    expect(notes.join("|")).toContain("global#g");
    expect(notes.join("|")).toContain("editor#e");
  });

  it("全认识时零留痕；入参不被修改（可重放前提）", () => {
    const d = draft({
      views: [{ id: "v", name: "V", layers: [], components: [comp("a", "text")] }],
    });
    const copy = JSON.parse(JSON.stringify(d));
    const { next, notes } = surveySceneComponents(d, (t) => KNOWN.has(t));
    expect(notes).toEqual([]);
    expect(next.views![0].components[0].type).toBe("text");
    expect(d).toEqual(copy);
  });
});

describe("prepareImportedScene：registryHas 终检接线", () => {
  const base = {
    existingIds: new Set<string>(),
    now: () => 1000,
    nonce: () => "abc123",
  };

  it("未知 type 落库前被降级，importNotes 写进 metadata.reverse", () => {
    const d = draft({
      views: [{ id: "v", name: "V", layers: [], components: [comp("c1", "mystery")] }],
    });
    const out = prepareImportedScene(d, { ...base, registryHas: (t) => KNOWN.has(t) });
    expect(out.views![0].components[0].type).toBe("container");
    const reverse = out.metadata.reverse as Record<string, unknown>;
    expect(reverse.importNotes).toEqual(["unknown-type:mystery → container（v#c1）"]);
    // 原有 reverse 审计字段保留
    expect(reverse.jobId).toBe("job-1");
  });

  it("全认识时不新增 importNotes 键（产物字节零变化）；未传 registryHas 同样不普查", () => {
    const d = draft({
      views: [{ id: "v", name: "V", layers: [], components: [comp("c1", "mystery")] }],
    });
    const clean = prepareImportedScene(d, { ...base, registryHas: () => true });
    expect((clean.metadata.reverse as Record<string, unknown>).importNotes).toBeUndefined();
    expect(clean.views![0].components[0].type).toBe("mystery");

    const legacy = prepareImportedScene(d, base);
    expect(legacy.views![0].components[0].type).toBe("mystery");
    expect((legacy.metadata.reverse as Record<string, unknown>).importNotes).toBeUndefined();
  });

  it("id/name/metadata 归位行为不受普查影响（回归）", () => {
    const d = draft({
      views: [{ id: "v", name: "V", layers: [], components: [comp("c1", "mystery")] }],
    });
    const out = prepareImportedScene(d, {
      ...base,
      name: "我的复刻",
      boundSiteId: "site-1",
      localWorkDir: "/work",
      registryHas: (t) => KNOWN.has(t),
    });
    expect(out.id).toBe("scene_1000_abc123");
    expect(out.name).toBe("我的复刻");
    expect(out.metadata.boundSiteId).toBe("site-1");
    expect(out.metadata.localWorkDir).toBe("/work");
  });
});

describe("源码级接线锁", () => {
  it("host.tsx 的 reverse_apply 通道必须传入 registryHas（componentRegistry.has）", () => {
    const host = fs.readFileSync(path.join(__dirname, "../../canvasops/host.tsx"), "utf8");
    expect(host).toContain("registryHas: (t) => componentRegistry.has(t)");
  });

  it("parseSceneDraftJson 仍要求 reverse 审计字段（终检不放宽入口契约）", () => {
    expect(parseSceneDraftJson(JSON.stringify({ views: [{}], metadata: {} }))).toBeNull();
    expect(
      parseSceneDraftJson(JSON.stringify({ views: [{}], metadata: { reverse: { jobId: "j" } } })),
    ).not.toBeNull();
  });
});
