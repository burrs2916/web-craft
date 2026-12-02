/**
 * Contract lock for the argument single-source-of-truth (architecture Phase 1).
 *
 * The failure mode this test exists for: COMPONENT_API.md said
 * `{componentId}` while the runtime gate read `args.id`; said `type` for
 * layer_add while the gate read `kind`; said `view_add {path}` while the gate
 * ignored path. External agents followed the docs and got rejected.
 *
 * Instead of trusting hand-written docs, this test re-scans the executor on
 * every run and asserts every key the runtime gate consumes is registered in
 * ACTION_ARGS. A new argument without registration fails CI, not production.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { ACTION_ARGS, argsHintOf, argsSchemaOf } from "../actionArgs";
import { ACTION_META, buildActionsManifest, buildComponentApiSpec } from "../apiSpec";
import { CANVAS_OPS_ACTION_LIST } from "../../canvasops/executor";

/** Extract the argument keys lexically consumed inside each `case "action"` block. */
function scanExecutorArgKeys(): Record<string, string[]> {
  const src = readFileSync(resolve(process.cwd(), "src/canvasops/executor.ts"), "utf8");
  const lines = src.split("\n");
  const starts: Array<{ line: number; name: string }> = [];
  lines.forEach((line, i) => {
    const m = /^\s{6}case\s+"([^"]+)"/.exec(line);
    if (m) starts.push({ line: i, name: m[1] });
  });
  const defaults = lines
    .map((l, i) => (/^\s{6}default\s*:/.test(l) ? i : -1))
    .filter((i) => i >= 0);

  const out: Record<string, string[]> = {};
  starts.forEach((start, k) => {
    const boundaries = [starts[k + 1]?.line, ...defaults.filter((d) => d > start.line)]
      .filter((n): n is number => typeof n === "number");
    const end = boundaries.length ? Math.min(...boundaries) : lines.length;
    const block = lines.slice(start.line, end).join("\n");
    const keys = new Set<string>();
    for (const m of block.matchAll(/\bstr\(\s*args\s*,\s*"([^"]+)"/g)) keys.add(m[1]);
    for (const m of block.matchAll(/\bargs\.([A-Za-z_]\w*)/g)) keys.add(m[1]);
    for (const m of block.matchAll(/\bargs\[\s*"([^"]+)"\s*\]/g)) keys.add(m[1]);
    out[start.name] = [...keys].sort();
  });
  return out;
}

describe("ACTION_ARGS — argument contract is the single source of truth", () => {
  it("covers exactly the canvas_ops vocabulary (no missing, no phantom action)", () => {
    const registered = Object.keys(ACTION_ARGS).sort();
    const vocabulary = [...CANVAS_OPS_ACTION_LIST].sort();
    expect(registered).toEqual(vocabulary);
    const meta = Object.keys(ACTION_META).sort();
    expect(meta).toEqual(vocabulary);
  });

  it("every key consumed by the runtime gate is registered", () => {
    const scanned = scanExecutorArgKeys();
    const missing: string[] = [];
    for (const [action, keys] of Object.entries(scanned)) {
      const declared = new Set(ACTION_ARGS[action]?.keys ?? []);
      for (const key of keys) {
        if (!declared.has(key)) missing.push(`${action}.${key}`);
      }
    }
    expect(missing, `unregistered runtime args: ${missing.join(", ")}`).toEqual([]);
  });

  it("every required key is also declared in keys", () => {
    const bad: string[] = [];
    for (const [action, c] of Object.entries(ACTION_ARGS)) {
      const keys = new Set(c.keys);
      for (const key of c.required) if (!keys.has(key)) bad.push(`${action}.${key}`);
    }
    expect(bad).toEqual([]);
  });

  it("locks the five drifts found in the real agent-API test", () => {
    expect(ACTION_ARGS.component_get.keys).toContain("id");
    expect(ACTION_ARGS.component_get.keys).not.toContain("componentId");
    expect(ACTION_ARGS.layer_add.keys).toContain("kind");
    expect(ACTION_ARGS.layer_add.keys).not.toContain("type");
    // view_add ignores path; setting a path requires view_set_path.
    expect(ACTION_ARGS.view_add.keys).not.toContain("path");
    expect(ACTION_ARGS.view_set_path.keys).toContain("path");
    // event_bind consumes a nested binding object (or its flattened equivalent).
    expect(ACTION_ARGS.event_bind.keys).toContain("binding");
    // component_add positions via transform, not the documented `position`.
    expect(ACTION_ARGS.component_add.keys).toContain("transform");
  });

  it("generated hint and JSON Schema agree with the contract", () => {
    for (const [action, c] of Object.entries(ACTION_ARGS)) {
      const hint = argsHintOf(action);
      for (const key of c.keys) expect(hint).toContain(key);
      const schema = argsSchemaOf(action) as {
        properties: Record<string, unknown>;
        required: string[];
        additionalProperties: boolean;
      };
      expect(Object.keys(schema.properties).sort()).toEqual([...c.keys].sort());
      expect(schema.required.sort()).toEqual([...c.required].sort());
      expect(schema.additionalProperties).toBe(false);
    }
  });

  it("all four external contracts carry the generated schema", () => {
    const spec = buildComponentApiSpec(
      // component definitions are irrelevant to action contracts; an empty list
      // keeps this test independent from registry load order.
      [],
      { generatedAt: "FIXED-FOR-TEST" },
    );
    for (const a of spec.actions) {
      expect(a.argsSchema, `${a.action} missing argsSchema`).toBeDefined();
      expect(a.argsHint).toBe(argsHintOf(a.action));
    }
    const manifest = buildActionsManifest(spec);
    for (const a of manifest.actions) {
      expect(a.argsSchema, `${a.action} missing manifest schema`).toBeDefined();
    }
    const byName = new Map(spec.actions.map((a) => [a.action, a]));
    for (const action of CANVAS_OPS_ACTION_LIST) {
      expect(byName.has(action), `spec missing ${action}`).toBe(true);
    }
  });
});

/**
 * Blind-spot lock for gates that do NOT live in `executor.ts`.
 *
 * `scanExecutorArgKeys` above only walks `case "<action>"` blocks inside
 * executor.ts. Several actions are routed out of the sync executor and their
 * gates live elsewhere — `asset_import` in `assetGate.ts`, the reverse
 * pipeline in `reverseOps.ts`, the async orchestration in `host.tsx` — so the
 * general scan never saw them, and the contract drifted into a state where
 * **an agent following the docs was guaranteed to fail**: the contract
 * declared `kind`/`source` (required!) while the gate only ever read
 * `paths`/`siteId`.
 *
 * Every action whose gate lives outside executor.ts must be covered here.
 */

/** 扫 host.tsx 的编排分支：每个分支消费了哪些 args 键。 */
function scanHostArgKeys(): { byAction: Record<string, string[]>; branched: string[] } {
  const src = readFileSync(resolve(process.cwd(), "src/canvasops/host.tsx"), "utf8");
  const lines = src.split("\n");
  const starts: Array<{ line: number; name: string }> = [];
  const branched: string[] = [];
  lines.forEach((line, i) => {
    const eq = /req\.action\s*===\s*"([a-z_]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = eq.exec(line))) {
      starts.push({ line: i, name: m[1] });
      if (!branched.includes(m[1])) branched.push(m[1]);
    }
    // `// checkpoint_restore` 形态的分支（它没有 if 包裹）—— 只认契约里存在的动作名，
    // 否则普通注释会被误当成分支。
    const c = /^\s*\/\/\s*([a-z_]+)\s*$/.exec(line);
    if (c && ACTION_ARGS[c[1]]) starts.push({ line: i, name: c[1] });
  });
  starts.sort((a, b) => a.line - b.line);
  const byAction: Record<string, string[]> = {};
  starts.forEach((s) => {
    // 同一行可能有多个分支（`a === "x" || a === "y"`）⇒ 结束行必须是**更晚**的行
    const next = starts.find((n) => n.line > s.line);
    const end = next ? next.line : lines.length;
    const block = lines.slice(s.line, end).join("\n");
    const keys = new Set<string>(byAction[s.name] ?? []);
    for (const m of block.matchAll(/\bargs\.([A-Za-z_]\w*)/g)) keys.add(m[1]);
    for (const m of block.matchAll(/\bargs\[\s*"([^"]+)"\s*\]/g)) keys.add(m[1]);
    for (const m of block.matchAll(/\bstr\(\s*args\s*,\s*"([^"]+)"/g)) keys.add(m[1]);
    byAction[s.name] = [...keys].sort();
  });
  return { byAction, branched };
}

/** 扫 reverseOps.ts 的闸门函数（每个函数对应一个动作）。 */
function scanReverseGateArgKeys(): Record<string, string[]> {
  const src = readFileSync(resolve(process.cwd(), "src/canvasops/reverseOps.ts"), "utf8");
  const gates: Array<{ fn: string; action: string }> = [
    { fn: "gateReverseInspectArgs", action: "reverse_inspect" },
    { fn: "gateReverseFromDirArgs", action: "reverse_from_dir" },
    { fn: "gateReverseRemapArgs", action: "reverse_remap" },
    { fn: "gateReverseApplyArgs", action: "reverse_apply" },
  ];
  const out: Record<string, string[]> = {};
  for (const g of gates) {
    const start = src.indexOf(`export function ${g.fn}(`);
    if (start < 0) continue;
    const next = src.indexOf("\nexport ", start + 1);
    const block = src.slice(start, next < 0 ? src.length : next);
    const keys = new Set<string>();
    for (const m of block.matchAll(/\bargs\.([A-Za-z_]\w*)/g)) keys.add(m[1]);
    for (const m of block.matchAll(/\bargs\[\s*"([^"]+)"\s*\]/g)) keys.add(m[1]);
    out[g.action] = [...keys].sort();
  }
  return out;
}

describe("ACTION_ARGS — 闸门在 executor 之外", () => {
  it("host.tsx 编排的动作都在契约里（漏注册 = 外部 Agent 根本调不到）", () => {
    const { branched } = scanHostArgKeys();
    const known = new Set(Object.keys(ACTION_ARGS));
    const missing = branched.filter((a) => !known.has(a));
    expect(missing, `host.tsx 编排了这些动作，但契约里没有：${missing.join(", ")}`).toEqual([]);
  });

  it("host.tsx 各分支消费的 args 键都在契约里", () => {
    const { byAction } = scanHostArgKeys();
    const problems: string[] = [];
    for (const [action, keys] of Object.entries(byAction)) {
      const declared = new Set(ACTION_ARGS[action]?.keys ?? []);
      for (const k of keys) {
        if (!declared.has(k)) problems.push(`${action}.${k}`);
      }
    }
    expect(problems, `未注册的运行时参数：${problems.join(", ")}`).toEqual([]);
  });

  it("reverseOps.ts 各闸门消费的 args 键都在契约里", () => {
    const byAction = scanReverseGateArgKeys();
    const problems: string[] = [];
    for (const [action, keys] of Object.entries(byAction)) {
      const declared = new Set(ACTION_ARGS[action]?.keys ?? []);
      for (const k of keys) {
        if (!declared.has(k)) problems.push(`${action}.${k}`);
      }
    }
    expect(problems, `未注册的运行时参数：${problems.join(", ")}`).toEqual([]);
  });

  // assetGate 走手写表：它对 kind/source 做的是「**探测式读取**」（只为在错误文案里
  // 点名旧键），自动扫描会把这两个键算成有效入参 ⇒ 误报。
  const OUTSIDE_EXECUTOR_GATES: Array<{ action: string; file: string; consumed: string[] }> = [
    {
      action: "asset_import",
      file: "src/canvasops/assetGate.ts",
      consumed: ["paths", "siteId", "urls"],
    },
  ];

  it.each(OUTSIDE_EXECUTOR_GATES)(
    "$action 的闸门消费键都在契约里",
    ({ action, file, consumed }) => {
      const declared = new Set(ACTION_ARGS[action]?.keys ?? []);
      const missing = consumed.filter((k) => !declared.has(k));
      expect(missing, `${action} 在 ${file} 里读了未注册的键：${missing.join(", ")}`).toEqual([]);
    },
  );

  it("asset_import 的契约键精确等于闸门实际消费的那几个", () => {
    // 精确断言（不是包含）：多出来的键就是「没人读的死键」，写进画面也不生效。
    // kind / source 不在其中 —— 它们只在错误提示里被探测，不是有效入参。
    expect(ACTION_ARGS.asset_import.keys.sort()).toEqual(["paths", "siteId", "urls"]);
    // paths 与 urls 至少给一个，但「二选一」没法用 required 表达 ⇒ required 为空，
    // 「至少一个」由闸门判（少给会回 BAD_ARGS 并说清两个出口）。
    expect(ACTION_ARGS.asset_import.required).toEqual([]);
  });
});
