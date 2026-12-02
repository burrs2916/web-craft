import type { CodegenFramework } from "../codegen/types";
import {
  hasSceneFramework,
  sceneFrameworkPatch,
} from "./frameworkPreference";
import type { SceneDSL } from "../types/scene";
import { useSceneStore } from "../store/sceneStore";
import { flushActiveSceneSave } from "../editor/sceneSave";
import logger from "../utils/logger";

/**
 * Persist a framework choice into the scene (the single source of truth), then
 * hand back a freshly loaded scene so codegen never builds from a stale React
 * snapshot.
 *
 * Order is deliberate:
 *  1. flush the editor's in-memory changes — otherwise `updateScene` would write
 *     a DB-derived scene back over unsaved canvas edits;
 *  2. reload the scene list (another window may have written, and workdir
 *     reconciliation runs here);
 *  3. patch only `metadata.codegenFramework`, preserving every other key.
 *
 * `flushActiveSceneSave` is guarded: it does nothing unless this scene is the
 * active one and the editor actually has dirty views. Failure is non-fatal —
 * the editor keeps its dirty flag and the next autosave reconciles.
 */
export async function applySceneFramework(
  sceneId: string,
  framework: CodegenFramework,
): Promise<SceneDSL | null> {
  try {
    await flushActiveSceneSave(sceneId);
  } catch (err) {
    logger.warn("SceneFramework", "flush before framework persist failed", {
      sceneId,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  await useSceneStore.getState().loadScenes().catch(() => undefined);
  const fresh = useSceneStore.getState().scenes.find((s) => s.id === sceneId);
  if (!fresh) return null;

  if (!hasSceneFramework(fresh, framework)) {
    await useSceneStore.getState().updateScene(sceneId, sceneFrameworkPatch(fresh, framework));
  }
  return useSceneStore.getState().scenes.find((s) => s.id === sceneId) ?? fresh;
}

/**
 * Studio-only variant: the reverse studio is a separate window and is not the
 * editor, so it must never flush editor state. It still reloads before patching
 * to avoid writing back a stale scene snapshot.
 */
export async function persistStudioFramework(
  sceneId: string,
  framework: CodegenFramework,
): Promise<boolean> {
  await useSceneStore.getState().loadScenes().catch(() => undefined);
  const fresh = useSceneStore.getState().scenes.find((s) => s.id === sceneId);
  if (!fresh || hasSceneFramework(fresh, framework)) return false;
  await useSceneStore.getState().updateScene(sceneId, sceneFrameworkPatch(fresh, framework));
  return true;
}
