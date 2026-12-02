/**
 * Contract: the codegen framework is a single persisted source of truth.
 * 2026-11-23: the product dir is {workDir}/{English project name}/ (one dir per
 * scene) — the obsolete "may I prune other framework dirs" gate and its args
 * helper were removed after they wiped a same-scene legacy product (实测回归).
 * cleanOutputDirArgs remains the single choke point for the ownership-carrying
 * clean call that precedes every write.
 */
import { describe, expect, test } from "vitest";
import {
  ALL_CODEGEN_FRAMEWORKS,
  CHAIN_LABEL,
  cleanOutputDirArgs,
  DEFAULT_CODEGEN_FRAMEWORK,
  hasSceneFramework,
  isCodegenFramework,
  readSceneFramework,
  resolveSceneFramework,
  SCENE_FRAMEWORK_KEY,
  sceneFrameworkPatch,
  USER_VISIBLE_FRAMEWORKS,
} from "../frameworkPreference";

function scene(meta: Record<string, unknown> = {}) {
  return { id: "scene-1", metadata: meta };
}

describe("framework truth source", () => {
  test("the registry covers the internal fallback + five templates (2026-11-21 third round: svelte joins)", () => {
    expect([...ALL_CODEGEN_FRAMEWORKS]).toEqual(["static-html", "vue", "react", "angular", "svelte"]);
    expect(isCodegenFramework("vue")).toBe(true);
    expect(isCodegenFramework("svelte")).toBe(true);
    expect(isCodegenFramework(undefined)).toBe(false);
    expect(DEFAULT_CODEGEN_FRAMEWORK).toBe("static-html");
  });

  test("USER_VISIBLE_FRAMEWORKS is the four-template picker without the native fallback", () => {
    expect([...USER_VISIBLE_FRAMEWORKS]).toEqual(["react", "vue", "angular", "svelte"]);
    expect(USER_VISIBLE_FRAMEWORKS).not.toContain("static-html");
    // every user-visible value must be a legal registry value
    for (const fw of USER_VISIBLE_FRAMEWORKS) {
      expect(isCodegenFramework(fw)).toBe(true);
    }
  });

  test("unset / corrupted metadata falls back to the factory default", () => {
    expect(readSceneFramework(scene())).toBeNull();
    expect(readSceneFramework(scene({ [SCENE_FRAMEWORK_KEY]: "not-a-fw" }))).toBeNull();
    expect(readSceneFramework(null)).toBeNull();
    expect(resolveSceneFramework(scene())).toBe("static-html");
    expect(resolveSceneFramework(scene({ [SCENE_FRAMEWORK_KEY]: "not-a-fw" }))).toBe("static-html");
  });

  test("persisted template wins over the default for every chain", () => {
    for (const fw of ALL_CODEGEN_FRAMEWORKS) {
      const s = scene({ [SCENE_FRAMEWORK_KEY]: fw });
      expect(readSceneFramework(s)).toBe(fw);
      expect(resolveSceneFramework(s)).toBe(fw);
      expect(hasSceneFramework(s, fw)).toBe(true);
    }
  });

  test("an explicit per-call override wins; empty string / whitespace must not override", () => {
    const s = scene({ [SCENE_FRAMEWORK_KEY]: "vue" });
    expect(resolveSceneFramework(s, "react")).toBe("react");
    expect(resolveSceneFramework(s, "")).toBe("vue");
    expect(resolveSceneFramework(s, "   ")).toBe("vue");
    expect(resolveSceneFramework(s, null)).toBe("vue");
    expect(resolveSceneFramework(s, undefined)).toBe("vue");
    // preview_open forwards framework:"" when the caller omitted it; an invalid
    // explicit value must never silently pick a template either.
    expect(resolveSceneFramework(s, "svelte")).toBe("svelte");
    expect(resolveSceneFramework(s, "not-a-fw")).toBe("static-html");
  });

  test("patch preserves every other metadata key", () => {
    const s = scene({ boundSiteId: "site-7", localWorkDir: "/tmp/site", reverse: { jobId: "j1" } });
    const patch = sceneFrameworkPatch(s, "angular");
    expect(patch.metadata).toEqual({
      boundSiteId: "site-7",
      localWorkDir: "/tmp/site",
      reverse: { jobId: "j1" },
      [SCENE_FRAMEWORK_KEY]: "angular",
    });
    expect(s.metadata[SCENE_FRAMEWORK_KEY]).toBeUndefined();
  });
});

describe("clean_output_dir ownership wire shape", () => {
  test("attaches sceneId / chain / allowOwnerChange and labels all three chains", () => {
    expect(CHAIN_LABEL.editor).toBe("发布预览");
    expect(CHAIN_LABEL.studio).toBe("AI 复刻工作台");
    expect(CHAIN_LABEL.agent).toBe("外部 Agent API");

    const args = cleanOutputDirArgs(scene(), "/tmp/site/vue", "vue", "agent", false);
    expect(args).toEqual({
      dir: "/tmp/site/vue",
      framework: "vue",
      sceneId: "scene-1",
      chain: "agent",
      allowOwnerChange: false,
    });
    expect(cleanOutputDirArgs(scene(), "/tmp/site", "react", "studio", true).allowOwnerChange).toBe(true);
  });

  test("force=true maps to allowFullClean; default/absent stays absent (写保护默认不破)", () => {
    // 测试态强势清空：只有显式 force=true 才带 allowFullClean，让 Rust 走 FullClean。
    const forced = cleanOutputDirArgs(scene(), "/tmp/site/react", "react", "agent", false, true);
    expect(forced.allowFullClean).toBe(true);

    // 默认与缺省都不带该字段 → Rust allow_full_clean.unwrap_or(false) → foreign 目录仍被拒。
    const normal = cleanOutputDirArgs(scene(), "/tmp/site/react", "react", "agent", false);
    expect(normal.allowFullClean).toBeUndefined();
    expect("allowFullClean" in normal).toBe(false);
    const explicitFalse = cleanOutputDirArgs(scene(), "/tmp/site/react", "react", "agent", false, false);
    expect("allowFullClean" in explicitFalse).toBe(false);
  });
});
