/**
 * Acceptance criterion for "an external AI Agent fully takes over the editor":
 * one closed loop, only via canvas-ops, zero manual clicks:
 *   scene_read (read) -> write actions -> preview_open (publish) -> preview_screenshot (read back)
 *
 * This is a contract-level lock on the loop's action surface and on the facts
 * that keep the three chains consistent. A live pixel E2E additionally needs a
 * rebuilt binary (the ownership lock lives in Rust), which is out of scope for
 * a unit test.
 */
import { describe, expect, test } from "vitest";
import { CAPABILITY_ORDER, CAPABILITY_REGISTRY } from "../../canvasops/capabilities";
import {
  SCENE_FRAMEWORK_KEY,
  cleanOutputDirArgs,
  resolveSceneFramework,
} from "../frameworkPreference";

const byName = (name: string) => CAPABILITY_REGISTRY.find((c) => c.name === name);

describe("Agent API closed loop", () => {
  test("every stage of read -> write -> publish -> read-back exists", () => {
    for (const action of [
      "scene_read",
      "scene_inspect",
      "component_update",
      "plan_apply",
      "preview_open",
      "preview_screenshot",
      "contract_sync",
    ]) {
      expect(CAPABILITY_ORDER, `缺少闭环动作 ${action}`).toContain(action);
      expect(byName(action), `${action} 未登记到能力注册表`).toBeTruthy();
    }
  });

  test("preview_open.framework is optional so an Agent can inherit the scene template", () => {
    const open = byName("preview_open")!;
    expect(open.argsRequired).toEqual([]);
    expect(open.argsKeys).toContain("framework");
    expect(open.argsKeys).toContain("sceneId");
  });

  test("an Agent preview with no explicit framework resolves the persisted template", () => {
    const scene = { id: "s1", metadata: { [SCENE_FRAMEWORK_KEY]: "vue" } };
    // reverse/host forwards framework: "" when the arg was omitted
    expect(resolveSceneFramework(scene, "")).toBe("vue");
    expect(resolveSceneFramework(scene, undefined)).toBe("vue");
    const args = cleanOutputDirArgs(scene, "/work/vue", "vue", "agent", false);
    expect(args).toMatchObject({ sceneId: "s1", chain: "agent", framework: "vue" });
    // and a manual editor preview on the same scene resolves identically
    expect(resolveSceneFramework(scene)).toBe("vue");
  });
});
