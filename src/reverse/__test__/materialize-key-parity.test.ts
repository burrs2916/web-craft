/**
 * P1-E 物化器闸门后硬编码键 ↔ 真实注册表契约（2026-11-19）回归锁。
 *
 * 锁的是什么：materialize 除了透传提案 config（已被 validateProposal 按注册表裁决），
 * 还会在闸门**之后**按识别规则硬编码写一部分键 —— navbar 品牌激活色、container
 * 流式栅格、empty-state 占位文案、卡片商店 CTA 承接。这些写入绕过了提案闸门，
 * 唯一安全网是「键必须真实存在于该组件注册表 schema」，否则属性面板看不见它、
 * 发布端不消费它 —— 假键进画布，违反"反推元素必须与编辑器组件对应"的铁律。
 *
 * 本测试用**真实注册表**（registerBuiltinComponents 全量 157 组件）对
 * MATERIALIZED_CONFIG_KEYS 逐键断言成员资格；键表新增/删除必须与组件 schema
 * 同步演进（两端任一漂移都会在这里红）。
 */
import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";

import { MATERIALIZED_CONFIG_KEYS } from "../mapper/materialize";
import { ensureComponentsRegistered } from "../pipeline/registryBridge";
import { componentRegistry } from "../../editor/registry";

/** 注册表键面：defaultConfig 键 ∪ configSchema 键（group 子字段递归，与闸门口径一致） */
function registryKeysOf(type: string): Set<string> | null {
  const def = componentRegistry.get(type);
  if (!def) return null;
  const keys = new Set(Object.keys(def.defaultConfig ?? {}));
  const walk = (fields: readonly unknown[]): void => {
    for (const f of fields ?? []) {
      if (!f || typeof f !== "object") continue;
      const field = f as { key?: unknown; fields?: unknown };
      if (typeof field.key === "string" && field.key) keys.add(field.key);
      if (Array.isArray(field.fields)) walk(field.fields);
    }
  };
  walk(def.configSchema ?? []);
  return keys;
}

describe("MATERIALIZED_CONFIG_KEYS ↔ 真实注册表成员资格", () => {
  beforeAll(() => {
    ensureComponentsRegistered();
  });

  it("契约表覆盖的组件 type 全部真实注册", () => {
    for (const type of Object.keys(MATERIALIZED_CONFIG_KEYS)) {
      expect(componentRegistry.has(type), `组件 ${type} 必须在注册表里`).toBe(true);
    }
  });

  it("契约表逐键 ∈ 注册表键面（假键进画布在这里拦下）", () => {
    const missing: string[] = [];
    for (const [type, keys] of Object.entries(MATERIALIZED_CONFIG_KEYS)) {
      const surface = registryKeysOf(type);
      expect(surface, `${type} 无 schema 可查`).not.toBeNull();
      for (const k of keys) {
        if (!surface!.has(k)) missing.push(`${type}.${k}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("回归锚点：各组件的关键写入键真实存在（防契约表被清空后测试空转）", () => {
    expect(registryKeysOf("navbar-horizontal")!.has("menuActiveColor")).toBe(true);
    for (const k of ["layout", "gridMinColWidth", "gridRowHeight", "gridGap"]) {
      expect(registryKeysOf("container")!.has(k), `container.${k}`).toBe(true);
    }
    for (const k of ["visibilityMode", "preset", "icon", "title", "description", "showButton"]) {
      expect(registryKeysOf("empty-state")!.has(k), `empty-state.${k}`).toBe(true);
    }
    for (const k of ["link", "linkType", "sourceUrl"]) {
      expect(registryKeysOf("card")!.has(k), `card.${k}`).toBe(true);
      expect(registryKeysOf("container")!.has(k), `container.${k}`).toBe(true);
      expect(registryKeysOf("link-button")!.has(k), `link-button.${k}`).toBe(true);
    }
  });

  it("契约表与 materialize.ts 源码逐字对齐（键表漂移于写入行为在这里拦下）", () => {
    const src = fs.readFileSync(path.join(__dirname, "../mapper/materialize.ts"), "utf8");
    for (const keys of Object.values(MATERIALIZED_CONFIG_KEYS)) {
      for (const k of keys) {
        expect(src).toContain(k);
      }
    }
    // 源码里的实际写入点必须至少覆盖契约表声明过的形态（抽样硬校验）
    expect(src).toContain('comp.config.layout = "grid"');
    expect(src).toContain('linkType: "url"');
    expect(src).toContain('visibilityMode: "always"');
  });
});
