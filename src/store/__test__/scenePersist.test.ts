/**
 * P1-8 契约锁：切场前落库必须是**可等待、可失败**的一条路。
 *
 * 缺陷形态：切场落库原先写在 `SceneEditor` 的 effect 里，是一段
 * fire-and-forget 的 `updateScene(...).then(...)` —— **没人等它**。于是外部
 * Agent 调 `scene_open` 时，回包说「切好了」，旧场景可能还没落库；紧接着
 * `scene_read`（读持久化真相）会读到旧数据，切回旧场景会丢掉改动。落库失败
 * 也只进 logger，调用方一无所知。
 *
 * 现在这段逻辑抽到 `persistEditorStateToScene`：
 *   - `SceneEditor` 的切场 effect 与外部 `scene_open` 走**同一条路**（唯一真源）；
 *   - 外部通道在切场**前** await 它，落库失败 ⇒ **不切**（fail-closed）。
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";

import { useEditorStore } from "../editorStore";
import { createInitialState } from "../editorStore/initialState";
import { useDirtyStore } from "../editorStore/dirtyStore";
import { useSceneStore } from "../sceneStore";
import { persistEditorStateToScene } from "../scenePersist";

/** 场景表 + 假 updateScene（只记调用，不碰 Tauri） */
function setupSceneStore(sceneIds: string[], updateImpl?: (id: string, updates: unknown) => Promise<void>) {
  const calls: Array<{ id: string; updates: Record<string, unknown> }> = [];
  useSceneStore.setState({
    scenes: sceneIds.map((id) => ({ id, name: id })) as never,
    updateScene: (async (id: string, updates: Record<string, unknown>) => {
      calls.push({ id, updates });
      if (updateImpl) await updateImpl(id, updates);
    }) as never,
  });
  return calls;
}

beforeEach(() => {
  useEditorStore.setState(createInitialState() as never);
  useDirtyStore.setState({ isDirty: false });
});

describe("persistEditorStateToScene · 落库是唯一入口且结果可信", () => {
  it("不脏 ⇒ 不写库（切场不产生无谓的写）", async () => {
    const calls = setupSceneStore(["s1"]);
    useDirtyStore.setState({ isDirty: false });

    const r = await persistEditorStateToScene("s1");
    expect(r.ok).toBe(true);
    expect(r.ok && r.saved).toBe(false);
    expect(r.ok && r.skipped).toBe("not-dirty");
    expect(calls).toHaveLength(0);
  });

  it("脏 ⇒ 真落库且落定后清脏标记", async () => {
    const calls = setupSceneStore(["s1"]);
    useDirtyStore.setState({ isDirty: true });

    const r = await persistEditorStateToScene("s1");
    expect(r.ok).toBe(true);
    expect(r.ok && r.saved).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].id).toBe("s1");
    // 落库内容要带上导出面的全部要素（视图 / 全局组件 / API 配置 / 数据源 / 主题）
    const u = calls[0].updates;
    expect(u).toHaveProperty("views");
    expect(u).toHaveProperty("globalComponents");
    expect(u).toHaveProperty("activeViewId");
    expect(u).toHaveProperty("apiConfig");
    expect(u).toHaveProperty("dataSources");
    expect(useDirtyStore.getState().isDirty).toBe(false);
  });

  it("落库失败 ⇒ 如实报错**且保持脏**（用户的改动还在内存里，不能被当成已存）", async () => {
    setupSceneStore(["s1"], async () => {
      throw new Error("disk full");
    });
    useDirtyStore.setState({ isDirty: true });

    const r = await persistEditorStateToScene("s1");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("disk full");
    expect(useDirtyStore.getState().isDirty).toBe(true);
  });

  it("场景不在表里 ⇒ 明确 skipped，不去写一个不存在的场景", async () => {
    const calls = setupSceneStore(["s1"]);
    useDirtyStore.setState({ isDirty: true });

    const r = await persistEditorStateToScene("s_ghost");
    expect(r.ok).toBe(true);
    expect(r.ok && r.skipped).toBe("unknown-scene");
    expect(calls).toHaveLength(0);
  });

  it("空场景 id ⇒ 直接失败，不静默当无事发生", async () => {
    const r = await persistEditorStateToScene("");
    expect(r.ok).toBe(false);
  });
});

describe("scene_open 的落库顺序（源码级锁 · 防回归）", () => {
  const branch = (() => {
    const host = readFileSync("src/canvasops/host.tsx", "utf8");
    const start = host.indexOf('req.action === "scene_open"');
    const end = host.indexOf('req.action === "checkpoint_list"');
    expect(start, "host.tsx 里找不到 scene_open 分支").toBeGreaterThan(-1);
    expect(end, "host.tsx 里找不到 checkpoint_list 分支").toBeGreaterThan(-1);
    return host.slice(start, end);
  })();

  it("落库必须排在 setActiveScene 之前（先存后切，反了就来不及了）", () => {
    const iPersist = branch.indexOf("persistEditorStateToScene");
    const iSet = branch.indexOf("setActiveScene");
    expect(iPersist, "scene_open 分支里没有落库调用").toBeGreaterThan(-1);
    expect(iSet, "scene_open 分支里没有切场调用").toBeGreaterThan(-1);
    expect(iPersist, "落库必须排在切场之前").toBeLessThan(iSet);
  });

  it("落库失败必须 fail-closed（不切场 + 明确错误码）", () => {
    const failIdx = branch.indexOf("WC_CANVAS_SCENE_SAVE_FAILED");
    const setIdx = branch.indexOf("setActiveScene");
    expect(failIdx, "失败分支没有明确错误码").toBeGreaterThan(-1);
    expect(setIdx).toBeGreaterThan(failIdx);
    // 失败分支的 return 必须在切场之前（错误码写在 return 的 error 字段里，
    // 所以失败分支的 `return {` 出现在错误码**之前**）
    const failReturnIdx = branch.lastIndexOf("return {", failIdx);
    expect(failReturnIdx, "找不到失败分支的 return").toBeGreaterThan(-1);
    expect(failReturnIdx, "失败分支必须先 return，不能继续往下切场").toBeLessThan(setIdx);
  });

  it("回包要如实说清上一个场景有没有落库", () => {
    expect(branch).toContain("previousSceneSaved");
    expect(branch).toContain("previousSceneId");
  });
});
