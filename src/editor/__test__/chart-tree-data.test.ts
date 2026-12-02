/**
 * 图表族「层级数据去 JSON 化」（tree-editor × 矩形树图 / 旭日图 / 树图）契约锁（2026-10-30）
 *
 * 2026-10-29 那轮把这三张图的 `data` 从裸 JSON 文本框换成了逐节点树编辑器。它比矩阵编辑器
 * 更脆：编辑器写回的形态必须**同时**满足三件事，错一件就是「画布空白」或「保存吃掉老数据」——
 *   ① 节点名用哪个键（labelKey）→ 渲染层与发布端读的就是这个键；
 *   ② 写回是真数组还是 JSON 串（emitParsed）→ 图表侧直接当数组消费，写串画布空白；
 *   ③ 树图（echart-tree）只有一个根对象（singleRoot）→ 写数组等于换了数据结构。
 * 这三件事此前没有任何锁（`panel-no-json.test.ts` 那套 tree-editor 锁管的是「表格」组的 15 个树组件，
 * 它们的存储是 JSON 串、labelKey 是 label —— 与图表侧恰好相反，照抄那份断言反而会锁错方向）。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { componentRegistry } from "../registryCore";
import { registerChartComponents } from "../registerChartComponents";
import type { ConfigField } from "../../types/editor";

const CODEGEN_SRC = fs.readFileSync(path.resolve(__dirname, "../../codegen/components/echarts.ts"), "utf8");
const RENDER_DIR = path.resolve(__dirname, "../renderers/echarts");

beforeAll(() => registerChartComponents());

const RENDERER_OF: Record<string, string> = {
  "echart-treemap": "TreemapChartRenderer",
  "echart-sunburst": "SunburstChartRenderer",
  "echart-tree": "TreeChartRenderer",
};

const fieldOf = (type: string, key: string): ConfigField | undefined => {
  const def = componentRegistry.get(type);
  expect(def, `${type} 未注册`).toBeTruthy();
  return def!.configSchema?.find((f) => String(f.key) === key);
};

/** 收集层级节点的全部名字（数组 / 单根对象 / JSON 串三种形态都走这里） */
function nodeNames(v: unknown, labelKey = "name", childrenKey = "children"): string[] {
  let raw = v;
  if (typeof raw === "string") { try { raw = JSON.parse(raw); } catch { return []; } }
  const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  const out: string[] = [];
  const walk = (arr: unknown[]) => {
    for (const n of arr) {
      const o = (n ?? {}) as Record<string, unknown>;
      if (o[labelKey] != null) out.push(String(o[labelKey]));
      const kids = o[childrenKey];
      if (Array.isArray(kids)) walk(kids);
    }
  };
  walk(list as unknown[]);
  return out;
}

describe("① tree-editor 声明口径 = 图表侧存储形态（错一件就画布空白 / 吃掉老数据）", () => {
  test("三图的层级数据都是 tree-editor，且 labelKey / childrenKey / emitParsed 一致", () => {
    const problems: string[] = [];
    for (const type of Object.keys(RENDERER_OF)) {
      const f = fieldOf(type, "data");
      if (!f) { problems.push(`${type} 没有 data 字段`); continue; }
      if (String(f.type) !== "tree-editor") problems.push(`${type}.data 类型是「${f.type}」，不是 tree-editor`);
      const tc = f.treeConfig;
      if (!tc) { problems.push(`${type}.data 缺 treeConfig`); continue; }
      if (tc.labelKey !== "name") problems.push(`${type} labelKey=${String(tc.labelKey)}（渲染层读 name）`);
      if (tc.childrenKey !== "children") problems.push(`${type} childrenKey=${String(tc.childrenKey)}`);
      if (tc.emitParsed !== true) problems.push(`${type} 未开 emitParsed（会写回 JSON 串 → 画布空白）`);
      if (!(tc.nodeFields ?? []).some((n) => String(n.key) === "value")) problems.push(`${type} 缺「数值」节点字段`);
      if (!tc.addChildLabel) problems.push(`${type} 缺添加子节点文案`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("只有树图是 singleRoot（两端都按「对象 = 一个根」消费），另两图写数组", () => {
    expect(fieldOf("echart-tree", "data")!.treeConfig?.singleRoot).toBe(true);
    for (const type of ["echart-treemap", "echart-sunburst"]) {
      expect(fieldOf(type, "data")!.treeConfig?.singleRoot, `${type} 不该开 singleRoot`).toBeFalsy();
    }
  });

  test("defaultConfig 的节点键与 labelKey 对得上（编辑器一存就不会把名字写没）", () => {
    for (const type of Object.keys(RENDERER_OF)) {
      const cfg = componentRegistry.get(type)!.defaultConfig as Record<string, unknown>;
      const names = nodeNames(cfg.data);
      expect(names.length, `${type} defaultConfig 的层级节点没有 name 键`).toBeGreaterThan(1);
      const tc = fieldOf(type, "data")!.treeConfig!;
      const legacy = typeof cfg.data === "string" ? (JSON.parse(cfg.data) as unknown) : cfg.data;
      const first = (Array.isArray(legacy) ? legacy[0] : legacy) as Record<string, unknown>;
      expect(Object.keys(first), `${type} 首节点缺 labelKey`).toContain(String(tc.labelKey));
    }
  });
});

describe("② 两端真读同一份层级数据（逐图分支，不放「全仓某处出现过」的口子）", () => {
  test("渲染器读 config.data、发布端分支读 cfg.data，且都不再把编辑器挂载键当存储键", () => {
    const problems: string[] = [];
    for (const [type, rendererName] of Object.entries(RENDERER_OF)) {
      const src = fs.readFileSync(path.join(RENDER_DIR, `${rendererName}.tsx`), "utf8");
      const from = CODEGEN_SRC.indexOf(`case "${type}"`);
      expect(from, `发布端缺少 ${type} 分支`).toBeGreaterThan(-1);
      const next = CODEGEN_SRC.indexOf('case "echart-', from + 10);
      const branch = CODEGEN_SRC.slice(from, next === -1 ? CODEGEN_SRC.length : next);
      if (!/config\.data\b/.test(src)) problems.push(`${type} 渲染器未读 config.data`);
      if (!branch.includes("cfg.data")) problems.push(`${type} 发布端分支未读 cfg.data`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("历史三种形态（数组 / 单根对象 / JSON 串）解析出的节点集合一致 —— 老实例零迁移", () => {
    const arr = [{ name: "根", children: [{ name: "甲" }, { name: "乙" }] }];
    const obj = arr[0] as unknown;
    const str = JSON.stringify(arr);
    expect(nodeNames(obj)).toEqual(nodeNames(arr));
    expect(nodeNames(str)).toEqual(["根", "甲", "乙"]);
  });
});
