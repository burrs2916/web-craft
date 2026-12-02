/**
 * 预览前强制落库的诚实性契约。
 *
 * 锁的是「什么时候绝不许写」比「写成功」更重要：编辑器空态覆盖 DB、
 * 把内存态写到别的场景、落库失败却清脏标记，三种都会造成静默数据丢失。
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const m = vi.hoisted(() => ({
  editorState: {
    exportSceneWithViews: vi.fn(),
    apiConfig: { baseUrl: "" },
    dataSources: [] as unknown[],
    eventDefinitions: [] as unknown[],
    theme: null as unknown,
  },
  dirtyState: {
    isDirty: false,
    markClean: vi.fn(),
    markDirty: vi.fn(),
  },
  sceneState: {
    activeSceneId: "s1",
    updateScene: vi.fn(async () => undefined),
  },
}));

vi.mock("../../store/editorStore", () => ({
  useEditorStore: { getState: () => m.editorState },
  useDirtyStore: { getState: () => m.dirtyState },
}));
vi.mock("../../store/sceneStore", () => ({
  useSceneStore: { getState: () => m.sceneState },
}));

import { flushActiveSceneSave } from "../sceneSave";

function loadedViews() {
  return {
    views: [{ id: "v1", canvasConfig: { width: 1920 } }],
    globalComponents: [],
    activeViewId: "v1",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.dirtyState.isDirty = true;
  m.sceneState.activeSceneId = "s1";
  m.sceneState.updateScene.mockResolvedValue(undefined);
  m.editorState.exportSceneWithViews.mockReturnValue(loadedViews());
});

describe("flushActiveSceneSave", () => {
  test("置脏时把编辑器内存态完整落库并清脏标记", async () => {
    const ok = await flushActiveSceneSave("s1");
    expect(ok).toBe(true);
    expect(m.sceneState.updateScene).toHaveBeenCalledTimes(1);
    const [id, patch] = m.sceneState.updateScene.mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(id).toBe("s1");
    expect(patch.views).toEqual(loadedViews().views);
    expect(patch.canvasConfig).toEqual({ width: 1920 });
    expect(patch.activeViewId).toBe("v1");
    expect(patch.theme).toBeUndefined();
    expect(m.dirtyState.markClean).toHaveBeenCalledTimes(1);
  });

  test("未置脏时零写入（预览不该凭空触发一次 DB 写）", async () => {
    m.dirtyState.isDirty = false;
    const ok = await flushActiveSceneSave("s1");
    expect(ok).toBe(false);
    expect(m.sceneState.updateScene).not.toHaveBeenCalled();
    expect(m.dirtyState.markClean).not.toHaveBeenCalled();
  });

  test("force 保留手动保存「没脏也写」的老行为", async () => {
    m.dirtyState.isDirty = false;
    const ok = await flushActiveSceneSave("s1", { force: true });
    expect(ok).toBe(true);
    expect(m.sceneState.updateScene).toHaveBeenCalledTimes(1);
  });

  test("目标场景不是当前活动场景：拒绝写入，绝不串台", async () => {
    const ok = await flushActiveSceneSave("s2");
    expect(ok).toBe(false);
    expect(m.sceneState.updateScene).not.toHaveBeenCalled();
    expect(m.dirtyState.markClean).not.toHaveBeenCalled();
  });

  test("编辑器尚未装载视图：拒绝写入，空数组绝不覆盖 DB", async () => {
    m.editorState.exportSceneWithViews.mockReturnValue({
      views: [],
      globalComponents: [],
      activeViewId: "v1",
    });
    const ok = await flushActiveSceneSave("s1");
    expect(ok).toBe(false);
    expect(m.sceneState.updateScene).not.toHaveBeenCalled();
    expect(m.dirtyState.markClean).not.toHaveBeenCalled();
  });

  test("落库失败：异常原样上抛且脏标记保留（下次自动保存仍会重试）", async () => {
    m.sceneState.updateScene.mockRejectedValueOnce(new Error("db down"));
    await expect(flushActiveSceneSave("s1")).rejects.toThrow("db down");
    expect(m.dirtyState.markClean).not.toHaveBeenCalled();
  });
});
