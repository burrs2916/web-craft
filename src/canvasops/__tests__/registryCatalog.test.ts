/**
 * 刀 49：组件目录与字段类型说明书的逻辑锁。
 *
 * 最有价值的一条是**第三方的对账**：`FIELD_TYPE_DOCS` 必须覆盖
 * `types/editor.ts` 里 `ConfigField["type"]` 联合的全部取值。
 * 以后谁加了新字段类型而忘了补文档，这条测试会直接红 ——
 * 而不是等 AI 拿着半份说明书去猜（猜出来的 config 会静默变成坏组件）。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  buildCatalogEntry,
  catalogCategories,
  FIELD_TYPE_DOCS,
  filterCatalog,
  type CatalogEntry,
} from "../registryCatalog";

const EDITOR_TYPES_PATH = "src/types/editor.ts";

/** 造一个最小注册表定义（只带目录会用到的字段） */
function def(over: Record<string, unknown> = {}) {
  return {
    type: over.type ?? "carousel",
    name: over.name ?? "轮播图",
    category: over.category ?? "media",
    description: over.description,
    defaultSize: over.defaultSize ?? { width: 800, height: 450 },
    defaultConfig: over.defaultConfig ?? {},
    configSchema: over.configSchema ?? [],
    dataConfigMixin: over.dataConfigMixin,
  } as never;
}

describe("字段类型说明书（FIELD_TYPE_DOCS）", () => {
  it("必须覆盖 editor.ts 里 ConfigField['type'] 的全部取值", () => {
    const src = readFileSync(EDITOR_TYPES_PATH, "utf8");
    const block = src.match(/type\?:\s*((?:"[a-zA-Z-]+"\s*\|?\s*)+)/);
    if (!block) throw new Error("在 types/editor.ts 找不到 ConfigField['type'] 联合 —— 结构变了就同步补说明书，别删这条测试");
    const union = Array.from(block[1].matchAll(/"([^"]+)"/g), (m) => m[1]);
    expect(union.length, "联合类型读出来空了").toBeGreaterThan(30);

    const missing = union.filter((t) => !FIELD_TYPE_DOCS[t as string]);
    expect(missing, `这些字段类型没有说明书：${missing.join("/")}`).toEqual([]);
  });

  it("每条说明书都要有档位与值形状；非标量必须带操作提示", () => {
    const VALID_KINDS = new Set(["scalar", "json", "structured", "runtime", "identifier", "action"]);
    for (const [type, doc] of Object.entries(FIELD_TYPE_DOCS)) {
      expect(VALID_KINDS.has(doc.kind), `${type} 档位非法`).toBe(true);
      expect(doc.valueShape?.length, `${type} 缺值形状`).toBeGreaterThan(0);
      if (doc.kind !== "scalar") {
        expect(doc.hint?.length, `${type} 是 ${doc.kind}，必须告诉 AI 别猜/别造值`).toBeGreaterThan(0);
      }
    }
  });
});

describe("组件目录（buildCatalogEntry / filterCatalog）", () => {
  const entries: CatalogEntry[] = [
    buildCatalogEntry(
      def({
        type: "carousel",
        name: "轮播图",
        category: "media",
        description: "首页大图轮播",
        configSchema: [
          { key: "autoPlay", label: "自动播放", type: "toggle" },
          { key: "interval", label: "间隔", type: "number" },
          { key: "slides", label: "幻灯片", type: "list-editor" },
          { key: "dataSourceId", label: "数据源", type: "datasource" },
          { key: "effect", label: "切换效果", type: "select", options: [] },
        ],
      }),
    ),
    buildCatalogEntry(def({ type: "navbar", name: "导航栏", category: "navigation", configSchema: [{ key: "items", label: "菜单", type: "menu-items" }] })),
    buildCatalogEntry(def({ type: "image", name: "图片", category: "media", configSchema: [{ key: "src", label: "图片", type: "file" }] })),
  ];

  it("键按可写性分档：标量可直写、结构化要照抄、运行时别造值", () => {
    const carousel = entries[0];
    expect(carousel.scalarKeys.sort()).toEqual(["autoPlay", "effect", "interval"]);
    expect(carousel.trickyKeys).toEqual(["slides"]);
    expect(carousel.avoidKeys).toEqual(["dataSourceId"]);
    expect(carousel.keyCount).toBe(5);
    expect(carousel.defaultSize).toEqual({ width: 800, height: 450 });
  });

  it("description 缺失就是 null —— 不编造用途", () => {
    expect(entries[0].description).toBe("首页大图轮播");
    expect(entries[1].description).toBeNull();
  });

  it("过滤：分类 + 关键词 + 分页都带 total（AI 才知道还有多少）", () => {
    const byCat = filterCatalog(entries, { category: "media" });
    expect(byCat.total).toBe(2);
    const byQuery = filterCatalog(entries, { query: "导航" });
    expect(byQuery.items.map((e) => e.type)).toEqual(["navbar"]);
    const paged = filterCatalog(entries, { limit: 2, offset: 2 });
    expect(paged.total).toBe(3);
    expect(paged.items.map((e) => e.type)).toEqual(["image"]);
  });

  it("分类聚合按数量降序", () => {
    expect(catalogCategories(entries)).toEqual([
      { category: "media", count: 2 },
      { category: "navigation", count: 1 },
    ]);
  });

  it("defaultConfig 有键但 schema 没声明时，键数取并集口径（白名单也收它们）", () => {
    const e = buildCatalogEntry(def({ type: "x", configSchema: [], defaultConfig: { a: 1, b: 2 } }));
    expect(e.keyCount).toBe(2);
    expect(e.scalarKeys).toEqual([]); // 没 schema 就无从判档，目录不谎报可写性
  });
});
