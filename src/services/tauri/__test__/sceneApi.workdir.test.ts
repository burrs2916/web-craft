import { describe, it, expect, vi, beforeEach } from "vitest";

// sceneApi calls invoke() from the Tauri runtime; isolate that boundary.
vi.mock("../invoke", () => ({ invoke: vi.fn() }));

import { invoke } from "../invoke";
import { sceneApi } from "../sceneApi";

/**
 * Wire contract for the workdir source-of-truth bridge.
 * Locks: command names, argument names (Rust side is camelCase), and that a
 * returned persisted row is mapped back to SceneDSL (views as an array, not a
 * JSON string) before the editor ever sees it.
 */

const mockedInvoke = vi.mocked(invoke);

function persistedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1",
    name: "Site",
    coordinateSystem: "",
    camera: "{}",
    layers: "[]",
    bindings: "[]",
    layout: "[]",
    tags: "[]",
    status: "draft",
    metadata: JSON.stringify({ localWorkDir: "/tmp/wc" }),
    views: JSON.stringify([
      {
        id: "v1",
        name: "首页",
        components: [{ id: "c1", type: "text" }],
        layers: [],
        canvasConfig: { width: 1920 },
        eventBindings: [],
        path: "/",
      },
    ]),
    activeViewId: "v1",
    createdAt: 1,
    updatedAt: 100,
    ...overrides,
  } as any;
}

function diskSnapshot(row = persistedRow()) {
  return {
    schema: "webcraft.scene",
    version: 1,
    sceneId: row.id,
    updatedAt: row.updatedAt,
    contentHash: "abc",
    scene: row,
  };
}

beforeEach(() => {
  mockedInvoke.mockReset();
});

describe("sceneApi.reconcileWorkdir", () => {
  it("calls the right command and forwards dirty", async () => {
    mockedInvoke.mockResolvedValue({
      action: "inSync",
      scene: null,
      path: "/tmp/wc/.webcraft/scene.json",
      detail: "ok",
    });
    const r = await sceneApi.reconcileWorkdir("s1", true);
    expect(mockedInvoke).toHaveBeenCalledWith("reconcile_workdir_scene", {
      id: "s1",
      dirty: true,
    });
    expect(r.action).toBe("inSync");
    expect(r.scene).toBeNull();
    expect(r.path).toContain(".webcraft/scene.json");
  });

  it("maps a useDisk persisted row into a SceneDSL", async () => {
    mockedInvoke.mockResolvedValue({
      action: "useDisk",
      scene: persistedRow(),
      path: "/tmp/wc/.webcraft/scene.json",
      detail: "newer",
    });
    const r = await sceneApi.reconcileWorkdir("s1");
    expect(mockedInvoke).toHaveBeenCalledWith("reconcile_workdir_scene", {
      id: "s1",
      dirty: false,
    });
    expect(r.scene).not.toBeNull();
    expect(Array.isArray(r.scene!.views)).toBe(true);
    expect(r.scene!.views![0].components).toHaveLength(1);
    expect(r.scene!.metadata.localWorkDir).toBe("/tmp/wc");
    expect(r.scene!.activeViewId).toBe("v1");
  });
});

describe("sceneApi.readWorkdirScene", () => {
  it("returns null for a directory without a snapshot", async () => {
    mockedInvoke.mockResolvedValue(null);
    expect(await sceneApi.readWorkdirScene("/tmp/empty")).toBeNull();
    expect(mockedInvoke).toHaveBeenCalledWith("read_workdir_scene", {
      workdir: "/tmp/empty",
    });
  });

  it("maps the snapshot scene into a SceneDSL", async () => {
    const snap = diskSnapshot();
    mockedInvoke.mockResolvedValue(snap);
    const r = await sceneApi.readWorkdirScene("/tmp/wc");
    expect(r!.sceneId).toBe("s1");
    expect(r!.updatedAt).toBe(100);
    expect(Array.isArray(r!.scene.views)).toBe(true);
    expect(r!.scene.views![0].path).toBe("/");
  });
});

describe("sceneApi.adoptWorkdir", () => {
  it("calls the atomic adopt command and returns a SceneDSL", async () => {
    mockedInvoke.mockResolvedValue(persistedRow());
    const r = await sceneApi.adoptWorkdir("s1", "/tmp/wc");
    expect(mockedInvoke).toHaveBeenCalledWith("adopt_workdir_scene", {
      id: "s1",
      workdir: "/tmp/wc",
    });
    expect(Array.isArray(r.views)).toBe(true);
    expect(r.metadata.localWorkDir).toBe("/tmp/wc");
  });
});
