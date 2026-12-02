/**
 * scaffold-structure.test.ts — 四个框架生成产物目录结构分析
 * vitest 环境下跑（vitest 已自动 setup import.meta.env）
 */
import { describe, it, expect } from "vitest";
import { generateProjectScaffold } from "../scaffold";
import { registerBuiltinComponents } from "../../editor/registry";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";

const scene: SceneDSL = {
  id: "test-scene",
  name: "监控仪表盘",
  status: "draft",
  tags: [],
  metadata: {},
  createdAt: 0,
  updatedAt: 0,
  canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1920, height: 1080 },
  views: [{
    id: "view_home",
    name: "首页",
    path: "/home",
    layers: [],
    components: [
      { id: "cpu_chart", name: "CPU 使用率", type: "line-chart",
        transform: createDefaultTransform({ x: 40, y: 60, width: 480, height: 280 }),
        layerId: "l1", zIndex: 0, locked: false, visible: true,
        config: { dataMode: "api", apiUrl: "/api/metrics/cpu", apiMethod: "GET", apiInterval: 3, authEnabled: true },
        children: [], parentId: null },
      { id: "mem_gauge", name: "内存使用率", type: "gauge",
        transform: createDefaultTransform({ x: 560, y: 60, width: 320, height: 280 }),
        layerId: "l1", zIndex: 0, locked: false, visible: true,
        config: { dataMode: "datasource", dataSourceId: "ds_mem", field: "usage", targetProperty: "value" },
        children: [], parentId: null },
      { id: "alarm_table", name: "告警列表", type: "data-table",
        transform: createDefaultTransform({ x: 40, y: 380, width: 840, height: 260 }),
        layerId: "l1", zIndex: 0, locked: false, visible: true,
        config: { dataMode: "api", apiUrl: "/api/alarms", apiMethod: "GET" },
        children: [], parentId: null },
      { id: "refresh_btn", name: "刷新按钮", type: "button",
        transform: createDefaultTransform({ x: 760, y: 40, width: 120, height: 36 }),
        layerId: "l1", zIndex: 0, locked: false, visible: true,
        config: { label: "刷新数据" },
        children: [], parentId: null },
    ],
  }],
  dataSources: [{ id: "ds_mem", name: "内存监控 API", dataMode: "api", apiUrl: "/api/metrics/memory", apiMethod: "GET", authEnabled: true, apiInterval: 5 }],
  apiConfig: { baseUrl: "https://monitor.example.com/v1", authEnabled: true, timeout: 10000, defaultHeaders: { "X-App": "web-craft" } },
  eventBindings: [{ id: "eb_001", sourceComponentId: "refresh_btn", sourceEvent: "onClick", triggerSource: "interaction", targetComponentId: "", targetAction: "callApi", params: { url: "/api/metrics/cpu", refreshSourceIds: ["cpu_chart"] } }],
};

type Result = Record<string, { files: { path: string; content: string }[]; fileCount: number }>;

function collect(): Result {
  registerBuiltinComponents();
  const out: Result = {};
  for (const fw of ["vue", "react", "angular", "svelte"] as const) {
    try {
      const files = generateProjectScaffold(scene, fw);
      out[fw] = { files: files.map((f) => ({ path: f.path, content: f.content })), fileCount: files.length };
    } catch (e: any) {
      out[fw] = { files: [], fileCount: -1 };
      console.error(`  ${fw} ERROR:`, e?.message);
    }
  }
  return out;
}

const results = collect();

// ─── dump 到 console ───
console.log("\n" + "=".repeat(70));
console.log("  脚手架生成产物结构分析");
console.log("=".repeat(70));

for (const [fw, r] of Object.entries(results)) {
  if (r.fileCount < 0) {
    console.log(`\n❌ ${fw}: generation FAILED`);
    continue;
  }
  console.log(`\n📦 ${fw} — ${r.fileCount} 个文件`);
  // tree
  const byDir: Record<string, string[]> = {};
  for (const f of r.files) {
    const parts = f.path.split("/");
    const dir = parts.slice(0, -1).join("/") || "(根)";
    if (!byDir[dir]) byDir[dir] = [];
    byDir[dir].push(parts[parts.length - 1]);
  }
  for (const dir of Object.keys(byDir).sort()) {
    console.log(`  📁 ${dir}/`);
    for (const name of byDir[dir].sort()) console.log(`     └─ ${name}`);
  }
  // L1 + L2 内容
  const find = (p: string) => r.files.find((f) => f.path === p);
  const http = find("src/api/http.ts") || find("src/api/http.js");
  if (http) {
    console.log(`\n  🔹 L1 ${http.path} (前 20 行):`);
    console.log(http.content.split("\n").slice(0, 20).map((l) => "    " + l).join("\n"));
    console.log(`    ... (共 ${http.content.split("\n").length} 行)`);
  }
  const apiIdx = find("src/api/index.ts") || find("src/api/index.js");
  if (apiIdx) {
    console.log(`\n  🔹 L2 ${apiIdx.path} (完整):`);
    console.log(apiIdx.content.split("\n").map((l) => "    " + l).join("\n"));
  }
  const dataScript = r.files.find((f) => f.path.includes("data-"));
  if (dataScript) {
    console.log(`\n  🔹 data script fetch 核心:`);
    const lines = dataScript.content.split("\n");
    const fetchIdx = lines.findIndex((l) => l.includes("__wc_http"));
    console.log(lines.slice(Math.max(0, fetchIdx - 4), fetchIdx + 6).map((l) => "    " + l).join("\n"));
  }
  const evtScript = r.files.find((f) => f.path.includes("events-"));
  if (evtScript) {
    console.log(`\n  🔹 events script callApi 核心:`);
    const lines = evtScript.content.split("\n");
    const fetchIdx = lines.findIndex((l) => l.includes("__wc_http") || l.includes("callApi"));
    console.log(lines.slice(Math.max(0, fetchIdx - 4), fetchIdx + 6).map((l) => "    " + l).join("\n"));
  }
}

// ─── 测试断言 ───
describe("脚手架产物结构分析", () => {
  for (const [fw, r] of Object.entries(results)) {
    describe(fw, () => {
      it("生成成功", () => { expect(r.fileCount).toBeGreaterThan(0); });

      it("有 src/api/http.* (L1 传输层)", () => {
        const ext = fw === "svelte" ? "js" : "ts";
        const http = r.files.find((f) => f.path === `src/api/http.${ext}`);
        expect(http).toBeDefined();
        expect(http!.content).toContain("__wc_http");
        expect(http!.content).toContain("request");
      });

      it("有 src/api/index.* (L2 业务 API)", () => {
        const ext = fw === "svelte" ? "js" : "ts";
        const idx = r.files.find((f) => f.path === `src/api/index.${ext}`);
        expect(idx).toBeDefined();
      });

      it("有 src/scripts/data-*.js (数据脚本走 L1)", () => {
        const data = r.files.find((f) => f.path.includes("data-"));
        expect(data).toBeDefined();
        expect(data!.content).toContain("__wc_http.request");
      });

      it("有 src/scripts/events-*.js (事件脚本走 L1)", () => {
        const evt = r.files.find((f) => f.path.includes("events-"));
        expect(evt).toBeDefined();
        expect(evt!.content).toContain("__wc_http.request");
      });

      it("有 src/pages (页面组件目录)", () => {
        const page = r.files.find((f) =>
          f.path.includes("pages/") && f.path !== "pages/" &&
          (f.path.endsWith(".vue") || f.path.endsWith(".tsx") || f.path.endsWith(".svelte") || f.path.includes(".component.ts"))
        );
        expect(page).toBeDefined();
      });
    });
  }
});
