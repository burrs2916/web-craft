/**
 * 窗口 label ↔ Tauri capability 白名单对拍锁（刀 75 伴生锁）。
 *
 * 活体缺陷来源：reverse-studio 窗创建正常，但 `src-tauri/capabilities/default.json`
 * 的 windows 数组没登记它 ⇒ 窗口内 `dialog.open` 被拒（"dialog.open not allowed on
 * window reverse-studio"）。这个错只有真机点目录选择才暴露，55 轮 headless 全部看不见。
 *
 * 判据：window.service.ts 里每个 `const key = …` 解析出的窗口 label
 *   · 整串字面量（'reverse-studio'）⇒ 必须在 windows 里有同名条目；
 *   · 模板头（`site-ops-${…}` ⇒ 合成探针 label `site-ops-probe`）⇒ 必须被某个
 *     精确条目或以 `- *` 结尾的前缀通配覆盖（与 Tauri v2 capability glob 语义一致）。
 * 比较字面量（`=== 'srvEnv'` 这类）先剔除，避免把场景名当窗口名。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { previewWindowLabel } from "../../core/services/previewWindowLabel";

const SERVICE = resolve(__dirname, "../../core/services/window.service.ts");
const CAPABILITY = resolve(__dirname, "../../../src-tauri/capabilities/default.json");

/** 从 window.service.ts 源码提取所有 `const key = …;` 产出的窗口 label（模板头合成探针）。 */
export function extractWindowLabels(src: string): string[] {
  const labels: string[] = [];
  const re = /const key = ([\s\S]*?);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    const expr = m[1].replace(/===\s*'[^']*'/g, "");
    for (const lm of expr.matchAll(/'([^']+)'/g)) labels.push(lm[1]);
    for (const tm of expr.matchAll(/`([^`$]*)\$\{/g)) labels.push(tm[1] + "probe");
  }
  return labels;
}

/** Tauri capability windows 匹配语义：精确相等，或 `prefix-*` 前缀通配。 */
function covered(label: string, windows: string[]): boolean {
  return windows.some((w) => w === label || (w.endsWith("-*") && label.startsWith(w.slice(0, -1))));
}

describe("window label ↔ capability 白名单对拍", () => {
  it("window.service.ts 的每个窗口 label 都在 default capability 的 windows 里", () => {
    const src = readFileSync(SERVICE, "utf8");
    const cap = JSON.parse(readFileSync(CAPABILITY, "utf8")) as { windows: string[] };
    const labels = extractWindowLabels(src);
    // preview 的 label 已抽成纯函数（不再有 `const key = \`preview-…\``），
    // 用真实函数返回值补齐，判定比正则提取更强。
    labels.push(previewWindowLabel("scene-probe", "探针"));
    // 提取器失守防线：其余 6 个 `const key` 窗口 + 1 个函数生成的 preview label。
    expect(labels.length).toBeGreaterThanOrEqual(7);
    const uncovered = labels.filter((l) => !covered(l, cap.windows));
    expect(uncovered).toEqual([]);
  });

  it("回归锁：reverse-studio（AI 反推工作台单实例窗）必须在白名单里", () => {
    const parsed = JSON.parse(readFileSync(CAPABILITY, "utf8")) as { windows: string[] };
    expect(parsed.windows).toContain("reverse-studio");
  });
});

describe("preview window label：一个场景一个窗口", () => {
  it("同场景复用、不同场景隔离（同名场景不再互相抢窗口）", () => {
    const a = previewWindowLabel("scene_1", "生态站");
    const sameSceneOtherName = previewWindowLabel("scene_1", "生态站（改）");
    const b = previewWindowLabel("scene_2", "生态站");
    expect(a).toBe(sameSceneOtherName);
    expect(a).not.toBe(b);
    expect(previewWindowLabel("scene_3", "生态站")).not.toBe(b);
  });

  it("恒以 preview- 开头（Rust 自动挑窗口 + capability 白名单判据）", () => {
    for (const label of [
      previewWindowLabel("scene_1", "生态站"),
      previewWindowLabel(undefined, "生态站"),
      previewWindowLabel(),
      previewWindowLabel("场 景 / 1", "站"),
    ]) {
      expect(label.startsWith("preview-")).toBe(true);
      expect(label).toMatch(/^preview-[a-zA-Z0-9_-]+$/);
    }
  });

  it("无 sceneId 时回落老行为（按名称生成），零回归", () => {
    expect(previewWindowLabel(undefined, "生态站")).toBe(previewWindowLabel(undefined, "生态站"));
    expect(previewWindowLabel()).toBe("preview-window");
    expect(previewWindowLabel(undefined, "My Site")).toBe("preview-My-Site");
  });

  it("三个调用点都传 sceneId，且 window.service.ts 消费纯函数（定义 + 调用点）", () => {
    const service = readFileSync(SERVICE, "utf8");
    expect(service).toContain("const key = previewWindowLabel(opts.sceneId, opts.sceneName);");
    for (const f of [
      resolve(__dirname, "../../editor/SceneEditor.tsx"),
      resolve(__dirname, "../../pages/WebsitesPage.tsx"),
      resolve(__dirname, "../../components/ReverseStagingHost.tsx"),
    ]) {
      const src = readFileSync(f, "utf8");
      const block = src.match(/openPreviewWindow\(\{[\s\S]*?\}\)/);
      expect(block?.[0], `${f} 的 openPreviewWindow 调用`).toContain("sceneId:");
    }
  });
});
