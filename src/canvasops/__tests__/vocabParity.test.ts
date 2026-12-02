/**
 * 词表双端一致性（刀 48 补的防线，Architecture Phase 2 升级判据）。
 *
 * 来历：刀 46 把 `checkpoint_*` 加进 Rust 词表却漏了 TS 词表，隔了一轮才由一条
 * plan 测试暴露 —— 批量预检把合法动作误报成"不在词表"，AI 只会往错方向重试。
 *
 * Phase 2 之后四端同源：src/canvasops/capabilities.ts（唯一真源）
 *   → executor.ts / host.tsx（直接派生）
 *   → agent-api/actions.json（生成器落盘）
 *   → build.rs → Rust 编译期 ActionEntry 表。
 * 所以这里不再扫 Rust 源码里的手抄数组（那份已删除），改为比对**编译期真源**
 * `actions.json`，并按 Registry 的 executor 位检查每个动作是否真有人接住。
 * 判据强度不降：少一个 case / 多一个假动作 / Rust 又手抄一份，都会红。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { CANVAS_OPS_ACTION_LIST } from "../executor";
import {
  CAPABILITY_BY_NAME,
  ORCHESTRATED_ACTIONS,
  RUST_NATIVE_ACTIONS,
} from "../capabilities";
import { checkpointSourceOf, checkpointSourceLabel } from "../source";

const ACTIONS_MANIFEST = "agent-api/actions.json";
const RUST_API = "src-tauri/src/interface/agent_api/mod.rs";
const RUST_TOOL = "src-tauri/src/plugins/ai_agent/canvas_ops_tool.rs";
const RUST_KERNEL = "src-tauri/src/canvas_ops/mod.rs";
const RUST_AUDIT = "src-tauri/src/canvas_ops/audit.rs";
const RUST_GUARD = "src-tauri/src/interface/agent_api/guardrails.rs";
const RUST_CHECKPOINT = "src-tauri/src/interface/commands/scene_checkpoint.rs";
const RUST_GENERATED_BRIDGE = "src-tauri/src/interface/agent_api/capabilities.rs";
const HOST_PATH = "src/canvasops/host.tsx";
const EXECUTOR_PATH = "src/canvasops/executor.ts";
const SOURCE_PATH = "src/canvasops/source.ts";
const RUST_NATIVE_SRC = "src-tauri/src/interface/agent_api/native.rs";

describe("全局配置 gate：TS 与 Rust 键集合对拍", () => {
  // api_set 双轨后（外部入口 Rust 原生 / 应用内走前端执行器），gateApi 语义
  // 存在两份实现：executor.ts API_KEYS 与 native.rs API_KEYS。键集合漂移 =
  // 「外部 Agent 能写的键」与「应用内 AI 能写的键」不一致，写配置结果不可预期。
  // 本测试锁死两端的白名单键集合一致（顺序也一致，便于人读比对）。
  it("native.rs API_KEYS 与 executor.ts gateApi API_KEYS 逐键相等", () => {
    const rust = readFileSync(RUST_NATIVE_SRC, "utf8");
    const rustMatch = rust.match(/const API_KEYS: &\[&str\] = &\[(.*?)\];/s);
    expect(rustMatch, "native.rs 必须声明 API_KEYS 常量（api_set 校验真源）").toBeTruthy();
    const rustKeys = [...rustMatch![1].matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);

    const exec = readFileSync(EXECUTOR_PATH, "utf8");
    const execMatch = exec.match(/const API_KEYS = \[(.*?)\] as const;/s);
    expect(execMatch, "executor.ts gateApi 必须声明 API_KEYS 常量").toBeTruthy();
    const tsKeys = [...execMatch![1].matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);

    expect(rustKeys.length).toBeGreaterThanOrEqual(8);
    expect(rustKeys).toEqual(tsKeys);
  });

  // gateApi 的 TS 词表再对一层 SceneApiConfig 类型（配置真源）：少键 = AI 写不了
  // 某个全局配置项；多键 = 写进去没人消费。键集合必须与类型字段严格一致。
  it("gateApi API_KEYS 与 SceneApiConfig 类型字段一致", () => {
    const exec = readFileSync(EXECUTOR_PATH, "utf8");
    const execMatch = exec.match(/const API_KEYS = \[(.*?)\] as const;/s);
    expect(execMatch).toBeTruthy();
    const tsKeys = [...execMatch![1].matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]);

    const sceneTypes = readFileSync("src/types/scene.ts", "utf8");
    const iface = sceneTypes.match(/export interface SceneApiConfig \{(.*?)\n\}/s);
    expect(iface, "types/scene.ts 必须声明 SceneApiConfig").toBeTruthy();
    const typeKeys = [...iface![1].matchAll(/^\s{2}(\w+)[??:]/gm)].map((m) => m[1]);

    expect(tsKeys.sort()).toEqual(typeKeys.sort());
  });
});

describe("canvas_ops 词表：Rust 与 TS 必须同源同序", () => {
  it("编译期真源 actions.json 与 TS 词表逐项相等", () => {
    const manifest = JSON.parse(readFileSync(ACTIONS_MANIFEST, "utf8")) as {
      actions: Array<{ action: string }>;
    };
    const generated = manifest.actions.map((a) => a.action);
    expect(generated.length, "词表条目数异常（少于 30 说明解析跑偏了）").toBeGreaterThanOrEqual(30);
    expect(generated).toEqual([...CANVAS_OPS_ACTION_LIST]);
    // Rust must consume that generated table, never restate the vocabulary.
    // 共享内核已从 ai_agent 插件搬到 crate::canvas_ops（解耦后词表断言跟着走）。
    const kernel = readFileSync(RUST_KERNEL, "utf8");
    const tool = readFileSync(RUST_TOOL, "utf8");
    const bridge = readFileSync(RUST_GENERATED_BRIDGE, "utf8");
    expect(kernel).toContain("CANVAS_OPS_ACTION_NAMES as CANVAS_OPS_ACTIONS");
    expect(kernel).toContain("is_read_action");
    expect(bridge).toContain('include!(concat!(env!("OUT_DIR"), "/canvas_ops_actions.rs"))');
    expect(kernel).not.toContain("pub const CANVAS_OPS_ACTIONS: &[&str] = &[");
    expect(tool).not.toContain("pub struct PendingCanvasOps");
  });

  it("每个动作都要有人接住：Rust 原生、host 编排，或同步裁决器里有分支", () => {
    const host = readFileSync(HOST_PATH, "utf8");
    const executor = readFileSync(EXECUTOR_PATH, "utf8");
    const rustApi = readFileSync(RUST_API, "utf8");
    const rustTool = readFileSync(RUST_KERNEL, "utf8");
    const missing: string[] = [];

    for (const action of CANVAS_OPS_ACTION_LIST) {
      const cap = CAPABILITY_BY_NAME[action];
      if (!cap) {
        missing.push(`${action}: Registry 缺项`);
        continue;
      }
      switch (cap.executor) {
        case "rust": {
          const native = rustApi.includes(`"${action}"`) || rustTool.includes(`"${action}"`);
          if (!native) missing.push(`${action}: Rust 原生路由里没有分支`);
          if (!RUST_NATIVE_ACTIONS.includes(action)) missing.push(`${action}: 未登记为 rust 原生`);
          break;
        }
        case "orchestrated": {
          // host derives the list now; assert both the derivation and membership.
          if (!ORCHESTRATED_ACTIONS.includes(action)) missing.push(`${action}: 未登记为 host 编排`);
          if (!host.includes("new Set<string>(ORCHESTRATED_NAMES)")) {
            missing.push(`${action}: host 不再从 Registry 派生编排名单`);
          }
          break;
        }
        case "frontend": {
          if (!executor.includes(`case "${action}"`)) {
            missing.push(`${action}: 同步裁决器里没有分支`);
          }
          break;
        }
      }
    }
    expect(missing, `无人接住的动作：\n${missing.join("\n")}`).toEqual([]);
  });
});

/**
 * 内置 AI 助手 ↔ 外部 Agent API 的解耦契约。
 *
 * 背景：外部端点运行时从不读内置 AI 的 provider / api_key / 模型配置，
 * 但共享内核原先寄在 `plugins/ai_agent/` 下，结构上把两条路绑在一起；
 * 而且护栏只在外部入口生效、payload 写死 source:"agent"，出事分不清谁改的画布。
 */
describe("两条入口的解耦与同源契约", () => {
  it("外部入口不再依赖 ai_agent 插件命名空间", () => {
    const api = readFileSync(RUST_API, "utf8");
    const guard = readFileSync(RUST_GUARD, "utf8");
    expect(api).not.toContain("plugins::ai_agent::canvas_ops_tool");
    expect(guard).not.toContain("plugins::ai_agent::canvas_ops_tool");
    expect(api).toContain("use crate::canvas_ops::{");
  });

  it("共享内核带真实来源，两条入口共用同一份审计流水", () => {
    const kernel = readFileSync(RUST_KERNEL, "utf8");
    const audit = readFileSync(RUST_AUDIT, "utf8");
    const tool = readFileSync(RUST_TOOL, "utf8");
    const executor = readFileSync(EXECUTOR_PATH, "utf8");
    const host = readFileSync(HOST_PATH, "utf8");
    expect(kernel).toContain("pub mod audit;");
    expect(kernel).toContain('"source": source');
    expect(kernel).toContain("source: &str");
    expect(audit).toContain("pub fn record_action");
    expect(tool).toContain("record_action(");
    expect(tool).toContain('"in-app"');
    expect(executor).toContain("source?: string");
    expect(host).toContain("checkpointSourceOf(req.source)");
    expect(host).not.toContain('source: "agent"');
  });

  it("confirm 不得被 Rust 护栏剥掉 —— 前端删非空层还要读它", () => {
    const guard = readFileSync(RUST_GUARD, "utf8");
    const executor = readFileSync(EXECUTOR_PATH, "utf8");
    expect(guard).not.toContain('obj.remove("confirm")');
    expect(guard).toContain("prepare_editor_args");
    expect(executor).toContain("args.confirm !== true");
    expect(executor).toContain("WC_CANVAS_LAYER_NOT_EMPTY");
  });

  it("来源映射：四条入口各归其位，旧构建回落老值不误标；锚点绝不入口直映", () => {
    expect(checkpointSourceOf("http")).toBe("agent-api");
    expect(checkpointSourceOf("mcp")).toBe("agent-api");
    expect(checkpointSourceOf("in-app")).toBe("in-app-ai");
    expect(checkpointSourceOf("probe")).toBe("probe");
    expect(checkpointSourceOf(undefined)).toBe("agent");
    expect(checkpointSourceOf(" alien ")).toBe("agent");
    // 锚点伪造防线：任何入口身份都不得直映 anchor —— 打锚只能走 host 的 pin:true
    for (const entry of ["http", "mcp", "in-app", "probe", undefined, " alien ", "anchor"]) {
      expect(checkpointSourceOf(entry), `入口 ${String(entry)} 不得直映 anchor`).not.toBe("anchor");
    }
    expect(checkpointSourceLabel("agent-api")).toBe("外部 Agent");
    expect(checkpointSourceLabel("in-app-ai")).toBe("内置 AI");
    expect(checkpointSourceLabel("user")).toBe("手动");
    expect(checkpointSourceLabel("anchor")).toBe("锚点");
    expect(checkpointSourceLabel("agent")).toBe("AI 自动");
  });

  it("检查点来源白名单在 TS 与 Rust 两端一一对应", () => {
    const rust = readFileSync(RUST_CHECKPOINT, "utf8");
    const ts = readFileSync(SOURCE_PATH, "utf8");
    const service = readFileSync("src/core/services/checkpoint.service.ts", "utf8");
    for (const s of ["agent-api", "in-app-ai", "probe", "anchor"]) {
      expect(rust, `Rust 白名单缺 ${s}`).toContain(`"${s}"`);
      expect(ts, `TS 映射缺 ${s}`).toContain(`"${s}"`);
      expect(service, `服务注释缺 ${s}`).toContain(`'${s}'`);
    }
  });
});
