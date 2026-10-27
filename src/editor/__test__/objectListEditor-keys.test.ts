import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { componentRegistry } from "../registryCore";
import { registerTableComponents } from "../registerTableComponents";
import type { ConfigField } from "../../types/editor";

registerTableComponents();

/**
 * ObjectListEditor 的分组 key 唯一性（2026-10-06）
 *
 * 【起因】用户报 React 警告：
 *   `Encountered two children with the same key, ""`（key 是**空字符串**）
 *   堆栈指向 `ObjectListEditor.tsx:46`。
 *
 * 【真根因】原来这行是：
 *   `<Box key={g.name ?? "__default"}>`
 * 而 `groupItemFields` 对「没写 group 的字段」产出的是 `name: ""`（**空字符串**）：
 *   `const g = String(f.group ?? "")`
 * `??` 只兜 `null` / `undefined`，**空串不会被兜底** → 整条记录里
 * 多个无名分组全部拿到 `key=""` → key 冲突。
 *
 * 真实触发面：日历「每格自定义」有 10 个子字段，其中 8 个**没写 group**
 * （只有 `bgColor` 有）→ 展开一条就产生多个 `key=""`。
 *
 * 【为什么这类 bug 极难被发现】
 * - `??` 看起来完全合理（"没有就用默认值"）；
 * - tsc / vitest / vite build **三关全过** —— 重复 key 是运行时警告，不是编译错误；
 * - `renderToStaticMarkup`（SSR）**不 reconcile**，所以连渲染测试都抓不到。
 * → 只能靠「直接验 key 生成逻辑」来锁。
 */

/** 复制 ObjectListEditor 里的分组算法（改那边时这边会提醒同步） */
function groupItemFields(fields: ConfigField[]): Array<{ name: string; fields: ConfigField[] }> {
  const out: Array<{ name: string; fields: ConfigField[] }> = [];
  for (const f of fields) {
    const g = String(f.group ?? "");
    if (g && out.length > 0 && out[out.length - 1].name === g) {
      out[out.length - 1].fields.push(f);
      continue;
    }
    out.push({ name: g, fields: [f] });
  }
  return out;
}

/** 复现 ObjectListEditor 里真实使用的 key 表达式 */
function keyOf(name: string, index: number): string {
  return name || `__g${index}`;
}

describe("ObjectListEditor：无名分组的 key 必须唯一", () => {
  const fields = componentRegistry.get("calendar")!.configSchema!.find((f) => f.key === "cellOverrides")!.itemFields!;

  test("日历 cellOverrides 确实存在多个无名分组（这是 bug 的前提）", () => {
    const groups = groupItemFields(fields);
    const emptyNamed = groups.filter((g) => g.name === "");
    // 无 group 的字段各自成组 → 组数 > 1 就会有多个 key=""
    expect(
      emptyNamed.length,
      `预期有多个无名分组（实际 ${emptyNamed.length}）—— 若为 1 说明前提变了，本锁需要重估`,
    ).toBeGreaterThan(1);
  });

  test("所有分组算出的 key 都唯一（不能有空串或重复）", () => {
    const groups = groupItemFields(fields);
    const keys = groups.map((g, i) => keyOf(g.name, i));
    // 核心断言：无一个 key 是空字符串
    expect(keys.filter((k) => k === ""), "不该有空字符串 key").toEqual([]);
    // 全局唯一
    expect(new Set(keys).size, `key 有重复: ${JSON.stringify(keys)}`).toBe(keys.length);
  });

  test("全仓所有 list-editor 的 itemFields 都过这一关（不只是日历）", () => {
    const offenders: string[] = [];
    for (const def of componentRegistry.getAll()) {
      for (const f of def.configSchema ?? []) {
        if (f.type !== "list-editor") continue;
        const itemFields = f.itemFields ?? [];
        if (itemFields.length === 0) continue;
        const groups = groupItemFields(itemFields);
        const keys = groups.map((g, i) => keyOf(g.name, i));
        if (keys.some((k) => k === "") || new Set(keys).size !== keys.length) {
          offenders.push(`${def.type}/${f.key}: ${JSON.stringify(keys)}`);
        }
      }
    }
    expect(offenders, `这些 list-editor 会产生重复/空 key: ${offenders.join(" | ")}`).toEqual([]);
  });

  test("源码里不再用 `g.name ?? \"__default\"` 这种兜不住空串的写法", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../components/ObjectListEditor.tsx"),
      "utf8",
    );
    // ⚠️ 只查**代码行**，不能整段 `not.toContain` —— 修复说明的注释里故意引用了
    // 那个错误写法（`g.name ?? "__default"`）来解释坑点，整段匹配会误报。
    const codeLines = SRC.split("\n").filter((l) => !l.trim().startsWith("*") && !l.trim().startsWith("//"));
    expect(
      codeLines.filter((l) => l.includes("__default")),
      "代码里不该再有 __default 兜底 key",
    ).toEqual([]);
    expect(SRC, "应改成「有名字用名字、无名用下标」").toContain("g.name || `__g");
  });
});
