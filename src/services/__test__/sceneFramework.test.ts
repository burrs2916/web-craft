/**
 * Contract: persisting a template choice must never write back a stale scene
 * over unsaved editor changes, and the studio (a separate window) must never
 * flush editor state. Order = flush -> reload -> patch -> return fresh scene.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const m = vi.hoisted(() => ({
  scenes: [] as Array<Record<string, unknown>>,
  loadScenes: vi.fn(async () => undefined),
  updateScene: vi.fn(async (_id?: string, _patch?: Record<string, unknown>) => undefined),
  flush: vi.fn(async (_id?: string) => true),
}));

vi.mock("../../store/sceneStore", () => ({
  useSceneStore: {
    getState: () => ({
      scenes: m.scenes,
      loadScenes: m.loadScenes,
      updateScene: m.updateScene,
    }),
  },
}));

vi.mock("../../editor/sceneSave", () => ({
  flushActiveSceneSave: (id: string) => m.flush(id),
}));

import { applySceneFramework, persistStudioFramework } from "../sceneFramework";
import { SCENE_FRAMEWORK_KEY } from "../frameworkPreference";

beforeEach(() => {
  vi.clearAllMocks();
  m.scenes = [{ id: "s1", name: "site", metadata: { boundSiteId: "site-7" } }];
  m.loadScenes.mockResolvedValue(undefined);
  m.updateScene.mockImplementation(async (id?: string, patch?: Record<string, unknown>) => {
    const target = m.scenes.find((s) => s.id === id) as Record<string, unknown> | undefined;
    if (target && patch) Object.assign(target, patch);
  });
  m.flush.mockResolvedValue(true);
});

describe("applySceneFramework", () => {
  test("flushes, reloads, patches only metadata, and returns the fresh scene", async () => {
    const out = await applySceneFramework("s1", "vue");
    expect(m.flush).toHaveBeenCalledWith("s1");
    expect(m.loadScenes).toHaveBeenCalledTimes(1);
    expect(m.updateScene).toHaveBeenCalledTimes(1);

    const [id, patch] = m.updateScene.mock.calls[0] as unknown as [
      string,
      { metadata: Record<string, unknown> },
    ];
    expect(id).toBe("s1");
    expect(patch.metadata).toEqual({
      boundSiteId: "site-7",
      [SCENE_FRAMEWORK_KEY]: "vue",
    });
    expect(out).toMatchObject({ id: "s1", metadata: { [SCENE_FRAMEWORK_KEY]: "vue" } });
  });

  test("call order: flush before reload before patch", async () => {
    await applySceneFramework("s1", "react");
    const flushAt = m.flush.mock.invocationCallOrder[0];
    const reloadAt = m.loadScenes.mock.invocationCallOrder[0];
    const patchAt = m.updateScene.mock.invocationCallOrder[0];
    expect(flushAt).toBeLessThan(reloadAt);
    expect(reloadAt).toBeLessThan(patchAt);
  });

  test("no DB write when the preference is already persisted", async () => {
    m.scenes = [{ id: "s1", metadata: { [SCENE_FRAMEWORK_KEY]: "vue" } }];
    const out = await applySceneFramework("s1", "vue");
    expect(m.updateScene).not.toHaveBeenCalled();
    expect(out?.metadata[SCENE_FRAMEWORK_KEY]).toBe("vue");
  });

  test("missing scene writes nothing and returns null", async () => {
    expect(await applySceneFramework("missing", "vue")).toBeNull();
    expect(m.updateScene).not.toHaveBeenCalled();
  });

  test("flush failure does not abort; dirty state is preserved by sceneSave", async () => {
    m.flush.mockRejectedValueOnce(new Error("db busy"));
    const out = await applySceneFramework("s1", "angular");
    expect(m.loadScenes).toHaveBeenCalledTimes(1);
    expect(out?.metadata[SCENE_FRAMEWORK_KEY]).toBe("angular");
  });
});

describe("persistStudioFramework", () => {
  test("never flushes editor state (studio is a separate window)", async () => {
    await persistStudioFramework("s1", "react");
    expect(m.flush).not.toHaveBeenCalled();
    expect(m.loadScenes).toHaveBeenCalledTimes(1);
    expect(m.scenes[0].metadata).toMatchObject({ [SCENE_FRAMEWORK_KEY]: "react" });
  });

  test("idempotent and refuses unknown scene", async () => {
    m.scenes = [{ id: "s1", metadata: { [SCENE_FRAMEWORK_KEY]: "react" } }];
    expect(await persistStudioFramework("s1", "react")).toBe(false);
    expect(await persistStudioFramework("missing", "vue")).toBe(false);
    expect(m.updateScene).not.toHaveBeenCalled();
  });
});
