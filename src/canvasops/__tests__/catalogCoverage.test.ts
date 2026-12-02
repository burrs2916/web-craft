/**
 * 真实注册表 × 组件目录 的不变量锁（刀 49 的量化收尾）。
 *
 * 这一刀做完我先量了一遍真实注册表（而不是凭感觉继续写代码），实测结果：
 *   组件 157 个 · description 覆盖 **157/157 = 100%** · defaultSize 100%
 *   用到的字段类型 39 种，全部有说明书（缺档 0）
 *   平均标量键 20.6 / tricky 1.9 / avoid 0.8；avoidKeys≥3 的只有 5 个组件
 * 两条直接结论落进了实现：① 不需要额外人工词表（说明书写得比预期好）；
 * ② 目录默认必须精简（一页 40 条全带键名单要吃掉几千 token）→ `fields:true` 才展开。
 *
 * 本文件把这些事实**钉成断言**：以后新组件忘了写 description、或加了没说明书的字段类型，
 * 这里会红，而不是等到 AI 拿着残缺说明书去猜。
 */
import { describe, expect, it } from "vitest";

import { buildCatalogEntry, FIELD_TYPE_DOCS } from "../registryCatalog";
import type { ConfigField } from "../../types/editor";

async function loadRealRegistry() {
  // 注册不是 import 副作用：与生产同一个入口函数显式点火（幂等，重复调用安全）
  const { registerBuiltinComponents, componentRegistry } = await import("../../editor/registry");
  registerBuiltinComponents();
  return componentRegistry.getAll();
}

function collectFieldTypes(defs: Array<{ configSchema?: ConfigField[] }>): Map<string, number> {
  const used = new Map<string, number>();
  const walk = (fields: ConfigField[] | undefined) => {
    for (const f of fields ?? []) {
      const t = typeof f?.type === "string" && f.type ? f.type : "text";
      used.set(t, (used.get(t) ?? 0) + 1);
      const kids = (f as { fields?: ConfigField[] }).fields;
      if (Array.isArray(kids)) walk(kids);
    }
  };
  for (const d of defs) walk(d.configSchema);
  return used;
}

describe("真实注册表的目录不变量", () => {
  it("规模与元数据覆盖率保持在门槛之上（目录的可信度依赖这两项）", async () => {
    const defs = await loadRealRegistry();
    const entries = defs.map(buildCatalogEntry);

    expect(defs.length).toBeGreaterThan(100);

    const withDesc = entries.filter((e) => e.description).length;
    const withSize = entries.filter((e) => e.defaultSize).length;
    const descRate = withDesc / entries.length;
    const sizeRate = withSize / entries.length;
    expect(descRate, `description 覆盖率跌到 ${(descRate * 100).toFixed(1)}%：新组件请补 description，AI 靠它选件`).toBeGreaterThan(0.95);
    expect(sizeRate, `defaultSize 覆盖率 ${(sizeRate * 100).toFixed(1)}%：缺默认尺寸的组件会让 AI 无法排版`).toBeGreaterThan(0.95);
  });

  it("注册表里用到的每一种字段类型都必须有说明书", async () => {
    const defs = await loadRealRegistry();
    const used = collectFieldTypes(defs as Array<{ configSchema?: ConfigField[] }>);
    const missing = [...used.keys()].filter((t) => !FIELD_TYPE_DOCS[t]);
    expect(missing, `这些字段类型在注册表里被用到但没有说明书：${missing.join("/")} —— 补 FIELD_TYPE_DOCS，别删本测试`).toEqual([]);
  });

  it("每个组件都能建出目录条目，且三档键互不重叠", async () => {
    const defs = await loadRealRegistry();
    for (const d of defs) {
      const e = buildCatalogEntry(d);
      expect(e.type, "目录条目必须带 type").toBeTruthy();
      expect(e.category, `${e.type} 缺分类`).toBeTruthy();
      const all = [...e.scalarKeys, ...e.trickyKeys, ...e.avoidKeys];
      expect(new Set(all).size, `${e.type} 的键在多个档位里重复出现`).toBe(all.length);
    }
  });

  it("绝大多数组件至少有一个可直接写的标量键（否则目录对 AI 没有意义）", async () => {
    const defs = await loadRealRegistry();
    const entries = defs.map(buildCatalogEntry);
    const usable = entries.filter((e) => e.scalarKeys.length > 0).length;
    expect(usable / entries.length).toBeGreaterThan(0.9);
  });
});
