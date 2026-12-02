/**
 * Architecture Phase 8 — the parity facts handed to an external agent must be
 * real. A stale "we support dragging on the published side" list is worse than
 * no list at all: the agent would trust it and stop verifying.
 */
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { CAPABILITY_ORDER } from "../capabilities";
import {
  LINK_DATA_ATTRS,
  PARITY_CONTRACTS,
  PUBLISHED_INTERACTION_MODULES,
  UI_FEATURE_COVERAGE,
} from "../parityFacts";

const ROOT = process.cwd();
// `resolveCardLink` is the shared whole-card link resolver: any codegen module
// calling it emits delegated links and must be visible to an external agent.
const INTERACTION = /addEventListener|onclick|onmousedown|dragstart|dragover|drop|pointerdown|resolveCardLink|data-(?:href|pane|modal|drawer|view|anchor)-link/;

function codegenFiles(dir = "src/codegen"): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(resolve(ROOT, dir))) {
    const rel = `${dir}/${entry}`;
    const abs = resolve(ROOT, rel);
    if (statSync(abs).isDirectory()) {
      if (entry !== "__test__") out.push(...codegenFiles(rel));
    } else if (entry.endsWith(".ts")) {
      out.push(rel);
    }
  }
  return out;
}

function contractsOnDisk(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) walk(p);
      else if (/parity/i.test(entry) && entry.endsWith(".ts")) out.push(entry);
    }
  };
  for (const base of ["src/codegen/__test__", "src/editor/__test__", "src/canvasops/__tests__", "src/services/__test__"]) {
    const abs = resolve(ROOT, base);
    if (existsSync(abs)) walk(abs);
  }
  return out;
}

describe("Phase 8 — published-end interaction facts", () => {
  it("every listed codegen module exists and still ships interaction wiring", () => {
    expect(PUBLISHED_INTERACTION_MODULES.length).toBeGreaterThan(50);
    for (const rel of PUBLISHED_INTERACTION_MODULES) {
      const abs = resolve(ROOT, rel);
      expect(existsSync(abs), `${rel} 不存在（清单过期）`).toBe(true);
      const src = readFileSync(abs, "utf8");
      expect(INTERACTION.test(src), `${rel} 已不含运行时交互接线`).toBe(true);
    }
  });

  it("the registry matches a fresh scan of src/codegen (no stale or missing entries)", () => {
    const real = new Set(codegenFiles());
    for (const rel of PUBLISHED_INTERACTION_MODULES) {
      expect(real.has(rel), `${rel} 不在真实 codegen 源文件集合`).toBe(true);
    }
    const unregistered = [...real].filter(
      (f) => INTERACTION.test(readFileSync(resolve(ROOT, f), "utf8"))
        && !PUBLISHED_INTERACTION_MODULES.includes(f),
    );
    expect(
      unregistered.map((f) => relative(ROOT, resolve(ROOT, f))),
      "新增的发布端交互模块必须登记到 parityFacts.ts，否则外部 Agent 看不到它",
    ).toEqual([]);
  });

  it("the list has no duplicates and every entry is a codegen source file", () => {
    expect(new Set(PUBLISHED_INTERACTION_MODULES).size).toBe(PUBLISHED_INTERACTION_MODULES.length);
    for (const rel of PUBLISHED_INTERACTION_MODULES) {
      expect(rel.startsWith("src/codegen/")).toBe(true);
      expect(rel.endsWith(".ts")).toBe(true);
    }
  });

  it("dragging and delegated links are actually implemented on the published side", () => {
    expect(PUBLISHED_INTERACTION_MODULES).toContain("src/codegen/components/tree-draggable.ts");
    expect(PUBLISHED_INTERACTION_MODULES).toContain("src/codegen/components/tree-table.ts");
    const drag = readFileSync(resolve(ROOT, "src/codegen/components/tree-draggable.ts"), "utf8");
    expect(drag).toMatch(/dragstart|dragover|drop/);
    const shared = readFileSync(resolve(ROOT, "src/codegen/components/layout/shared.ts"), "utf8");
    for (const attr of ["data-pane-link", "data-modal-link", "data-drawer-link", "data-view-link", "data-anchor"]) {
      expect(shared).toContain(attr);
    }
    for (const attr of LINK_DATA_ATTRS) expect(attr.startsWith("data-")).toBe(true);
  });

  it("every declared parity contract file exists on disk", () => {
    const disk = contractsOnDisk();
    for (const name of PARITY_CONTRACTS) {
      expect(disk, `契约 ${name} 不存在`).toContain(name);
    }
  });

  it("UI coverage map only names real API actions, and reports gaps honestly", () => {
    const known = new Set<string>(CAPABILITY_ORDER);
    for (const row of UI_FEATURE_COVERAGE) {
      for (const a of row.api) {
        expect(known, `覆盖矩阵里的动作 ${a} 不在能力表（${row.feature}）`).toBeTruthy();
      }
    }
    // These are real, known gaps. Locking them stops us from quietly claiming
    // the API drives the whole editor UI when it does not.
    const gapFeatures = UI_FEATURE_COVERAGE.filter((r) => r.api.length === 0).map((r) => r.feature);
    expect(gapFeatures).toContain("画布缩放/网格吸附");
    expect(gapFeatures).toContain("多选/框选/右键菜单");
    // Phase 9: the deployment loop is drivable end-to-end now. Lock the exact
    // action set and keep the residual site<->scene binding caveat honest.
    expect(gapFeatures).not.toContain("站点发现/就绪检查/部署历史/发布上线");
    const deployRow = UI_FEATURE_COVERAGE.find(
      (r) => r.feature === "站点发现/就绪检查/部署历史/发布上线",
    );
    expect(deployRow?.api).toEqual([
      "site_list", "site_deploy_check", "deployment_list", "site_deploy",
    ]);
    expect(deployRow?.note).toContain("缺口");
    // 复制/克隆已在 Phase 8.1 由 component_duplicate 覆盖，不再是缺口
    expect(gapFeatures).not.toContain("复制/粘贴/克隆组件");
    const cloneRow = UI_FEATURE_COVERAGE.find((r) => r.feature === "复制/粘贴/克隆组件");
    expect(cloneRow?.api).toContain("component_duplicate");
    // 撤销/重做已在 Phase 8.2 由 editor_undo/editor_redo 覆盖，不再是缺口
    expect(gapFeatures).not.toContain("撤销/重做");
    const undoRow = UI_FEATURE_COVERAGE.find((r) => r.feature === "撤销/重做");
    expect(undoRow?.api).toEqual(["editor_undo", "editor_redo"]);
  });
});
