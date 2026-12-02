/**
 * 回包通路锁（第五十六轮 · 刀 66）—— 刀 62-C 那条链的延续。
 *
 * 主线口径是"回包不许骗模型"。要做到这一点，一个字段必须活着走完四跳：
 *   执行器 executor.ts → 编辑器 host.tsx → Rust reply_to_result → 模型真正读到的那行代码
 * 第四跳在 `engine/run/tool_phase.rs`。刀 62-C 修的是第三跳（ok=false 时整份 data 被丢掉）；
 * 本轮沿同一手法走到第四跳，抓到的不是"丢数据"而是**另一件事**：
 * `Err` 分支会被引擎按**错误文案里的英文关键词**自动重试（默认 3 次），
 * 而 canvas_ops 的失败文案带 "timeout" 是常态（闸门理由、场景切换码名、API 配置键）。
 * 画布写动作被悄悄重放 = 同一次改动跑两遍，而且模型只看见最后一次的文案。
 *
 * 所以本文件锁的是"通路形状"，不是行为：行为锁在 Rust 侧（canvas_ops_tool.rs 的 tests，
 * 那边能直接调 non_retryable_failure）。**这里全绿不代表真机上有人应答** ——
 * 运行时证据仍然欠着，见 docs/衔接记忆 §5.6。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const EXECUTOR = "src/canvasops/executor.ts";
const HOST = "src/canvasops/host.tsx";
const TOOL = "src-tauri/src/plugins/ai_agent/canvas_ops_tool.rs";
const PHASE = "src-tauri/src/plugins/ai_agent/engine/run/tool_phase.rs";
const RETRY_JUDGE = "src-tauri/src/plugins/ai_agent/engine/util.rs";

/** 只留代码体：这些文件里"timeout/重试"这类词大量出现在注释里，不剥注释的断言等于没断言 */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const slice = (src: string, from: string, to: string) => {
  const start = src.indexOf(from);
  expect(start, `源码里找不到「${from}」—— 结构变了就重新对表，别把锁删掉`).toBeGreaterThanOrEqual(0);
  const end = src.indexOf(to, start);
  return src.slice(start, end === -1 ? src.length : end);
};

describe("通路 · 执行器到模型眼前的四跳", () => {
  it("第一跳：执行器把现场写进失败回包（data 与 error 平级，不是塞在文案里）", () => {
    const src = readFileSync(EXECUTOR, "utf8");
    // CanvasOpsReply 的形状定义必须还承认失败也能带 data
    expect(src).toMatch(/ok:\s*boolean/);
    expect(src).toMatch(/data\??:\s*/);
    // plan_apply 的失败账是结构化字段，不是错误文案的拼接物
    expect(src).toContain("failed");
  });

  it("第二跳：host 发整包，失败时的 data 不在被摘之列", () => {
    const src = code(readFileSync(HOST, "utf8"));
    expect(src).toContain("await reply({ ...res, requestId: req.requestId })");
    // 只搬 error 的写法（刀 62-C 在 Rust 侧抓到的同款）一旦出现就是回潮
    expect(src).not.toMatch(/invoke\(\s*"canvas_ops_reply"\s*,\s*\{\s*payload:\s*\{\s*requestId[^}]*error\s*\}/);
  });

  it("第三跳：Rust 不许在 ok=false 时删证据，也不许让它冒泡成 Err", () => {
    const src = readFileSync(TOOL, "utf8");
    expect(src).toContain("前端同时附回了现场数据");
    const exec = slice(src, "async fn execute", "#[cfg(test)]");
    expect(exec).not.toContain(".await?");
    expect(exec.match(/non_retryable_failure\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("第四跳前提：引擎的重试判据仍是关键词法 —— 所以 canvas_ops 必须自己走终局", () => {
    const judge = readFileSync(RETRY_JUDGE, "utf8");
    expect(judge).toContain('lower.contains("timeout")');
    const phase = code(readFileSync(PHASE, "utf8"));
    expect(phase).toContain("is_retryable_error(&err_msg)");
    /*
     * 这三条同时绿 = 关键词法还活着，画布动作仍靠 non_retryable_failure 自保。
     * 若哪天引擎改成结构化的"可重试"标记（工具自己声明），本用例会红：
     * 那时要重读 docs/衔接记忆 §3.13 决定刀 66 是否退役，而不是顺手把断言删了。
     */
  });
});

describe("诚实面 · 模型要知道没有隐形重试", () => {
  it("终局文案里带着错误码、原样现场、以及「不会被自动重放」这句话", () => {
    const src = readFileSync(TOOL, "utf8");
    const fn = slice(src, "pub fn non_retryable_failure", "/// 探针（自检）可用动作");
    expect(fn).toContain("success: false");
    expect(fn).toContain("这次失败不会被自动重放");
    // 原文必须整段保留：截断与改写都是刀 62-C 明令禁止的
    expect(fn).toContain("[canvas_ops:{}] {}");
    expect(fn).toContain("action, err");
    expect(fn).toContain('"retryable": false');
  });
});
