import i18n from "../core/i18n";
import type { CodegenFramework } from "../codegen/types";
import type { SceneDSL } from "../types/scene";

/**
 * Codegen framework preference — the single source of truth for which template
 * a scene is built with.
 *
 * The selected framework used to live only in a React dialog state (or in
 * studioPrefs for the reverse studio), so the editor, the reverse studio and
 * the external Agent API each fell back to "static-html" independently.
 * Three chains could therefore emit three different frameworks for the same
 * scene into the same workdir. The persisted value now lives in
 * `scene.metadata.codegenFramework`; every chain resolves through
 * `resolveSceneFramework` with the same precedence.
 */

export const SCENE_FRAMEWORK_KEY = "codegenFramework";

/**
 * 存量兜底：从未选过模板的老场景（metadata 无 codegenFramework）与内部
 * preview.html 合并单页（engine.ts CDN 生成）仍走 static-html。
 * 用户可见模板列表见 USER_VISIBLE_FRAMEWORKS —— 原生模板已从新建/预览/发布
 * 的选择面移除（2026-11-21 第三十三轮：模板在新建网站时一次定死，不再变更）。
 */
export const DEFAULT_CODEGEN_FRAMEWORK: CodegenFramework = "static-html";

/** 全量合法值（含内部兜底 static-html）。 */
export const ALL_CODEGEN_FRAMEWORKS: readonly CodegenFramework[] = [
  "static-html",
  "vue",
  "react",
  "angular",
  "svelte",
] as const;

/**
 * 用户可选模板（新建网站 / 存量场景首次使用）：四选一，一次定死后不再变更。
 * static-html 是存量兜底与内部单页引擎，不对用户暴露。
 */
export const USER_VISIBLE_FRAMEWORKS: readonly CodegenFramework[] = [
  "react",
  "vue",
  "angular",
  "svelte",
] as const;

/** Who is writing into the output directory. Recorded in the manifest for provenance. */
export type CodegenChain = "editor" | "studio" | "agent";

export const CHAIN_LABEL: Record<CodegenChain, string> = {
  editor: i18n.t("services:frameworkPreference.editor_1"),
  studio: i18n.t("services:frameworkPreference.studio_2"),
  agent: i18n.t("services:frameworkPreference.agent_3"),
};

export function isCodegenFramework(value: unknown): value is CodegenFramework {
  return typeof value === "string" && (ALL_CODEGEN_FRAMEWORKS as readonly string[]).includes(value);
}

/** Read the persisted preference. Returns null when unset or corrupted. */
export function readSceneFramework(
  scene: Pick<SceneDSL, "metadata"> | null | undefined,
): CodegenFramework | null {
  const raw = scene?.metadata?.[SCENE_FRAMEWORK_KEY];
  return isCodegenFramework(raw) ? raw : null;
}

/**
 * Resolution precedence: explicit per-call override > persisted preference >
 * factory default. An empty/whitespace string or an invalid override is treated
 * as "not provided" so `preview_open` forwarding `framework: ""` cannot force
 * a wrong template.
 */
export function resolveSceneFramework(
  scene: Pick<SceneDSL, "metadata"> | null | undefined,
  explicit?: CodegenFramework | string | null,
): CodegenFramework {
  if (typeof explicit === "string") {
    const trimmed = explicit.trim();
    if (trimmed) {
      return isCodegenFramework(trimmed) ? trimmed : DEFAULT_CODEGEN_FRAMEWORK;
    }
  }
  return readSceneFramework(scene) ?? DEFAULT_CODEGEN_FRAMEWORK;
}

/** Partial update for `sceneStore.updateScene`; never drops other metadata keys. */
export function sceneFrameworkPatch(
  scene: Pick<SceneDSL, "metadata">,
  framework: CodegenFramework,
): { metadata: Record<string, unknown> } {
  return { metadata: { ...(scene.metadata ?? {}), [SCENE_FRAMEWORK_KEY]: framework } };
}

/** True when the scene already carries exactly this preference (avoids a DB write). */
export function hasSceneFramework(
  scene: Pick<SceneDSL, "metadata"> | null | undefined,
  framework: CodegenFramework,
): boolean {
  return readSceneFramework(scene) === framework;
}

/**
 * Canonical output directory for a scene/framework pair. Used to decide whether
 * an explicit `outputDir` is the canonical one. Trailing separators are
 * normalised for comparison.
 */
export function normalizeOutputDir(dir: string): string {
  return dir.trim().replace(/\\/g, "/").replace(/\/+$/, "");
}

/** Wire shape of the `clean_output_dir` invoke (ownership facts attached). */
export type CleanOutputDirArgs = {
  dir: string;
  framework: CodegenFramework;
  sceneId: string;
  chain: CodegenChain;
  allowOwnerChange: boolean;
  /**
   * 测试态强势清空：foreign 目录（非空 + 无 manifest + 不在 app_data）默认被
   * Rust 拒绝（WC_FOREIGN_DIR），只有显式 true 才走 FullClean。默认 false——
   * 编辑器手动发布仍走用户弹窗确认，绝不因这个参数静默删用户目录。
   * 仅 Agent API preview_open {force:true} 会透传到这里。
   */
  allowFullClean?: boolean;
};

export function cleanOutputDirArgs(
  scene: Pick<SceneDSL, "id">,
  dir: string,
  framework: CodegenFramework,
  chain: CodegenChain,
  allowOwnerChange: boolean,
  force?: boolean,
): CleanOutputDirArgs {
  return {
    dir,
    framework,
    sceneId: scene.id,
    chain,
    allowOwnerChange,
    ...(force === true ? { allowFullClean: true } : {}),
  };
}
