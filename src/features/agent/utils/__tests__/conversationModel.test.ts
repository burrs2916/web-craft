/**
 * 刀 77a 锁：会话级模型覆盖的解析与生效判据。
 * 事故原型：反推跑到一半换模型 —— override 解析错 = 换模型"失忆"或错用已删模型。
 */
import { describe, expect, it } from 'vitest';
import { effectiveConversationModel, parseModelOverride } from '../conversationModel';

describe('parseModelOverride', () => {
  it('正常读出', () => {
    expect(parseModelOverride('{"lang":"zh","modelOverride":"m_b"}')).toBe('m_b');
  });
  it('缺失 / 空串 / 全空格 = null（回退助手模型）', () => {
    expect(parseModelOverride('{}')).toBeNull();
    expect(parseModelOverride('{"modelOverride":""}')).toBeNull();
    expect(parseModelOverride('{"modelOverride":"   "}')).toBeNull();
    expect(parseModelOverride(undefined)).toBeNull();
    expect(parseModelOverride(null)).toBeNull();
  });
  it('坏 JSON / 非对象 / 非字符串值都不炸', () => {
    expect(parseModelOverride('not-json{{{')).toBeNull();
    expect(parseModelOverride('[1,2]')).toBeNull();
    expect(parseModelOverride('{"modelOverride":42}')).toBeNull();
  });
});

describe('effectiveConversationModel', () => {
  const known = ['m_a', 'm_b'];
  it('override 在册 → 生效', () => {
    expect(effectiveConversationModel('{"modelOverride":"m_b"}', 'm_a', known)).toBe('m_b');
  });
  it('override 指向被删的模型 → 静默回退助手绑定（不许把幽灵 id 交给后端）', () => {
    expect(effectiveConversationModel('{"modelOverride":"m_gone"}', 'm_a', known)).toBe('m_a');
  });
  it('无 override → 助手绑定', () => {
    expect(effectiveConversationModel('{}', 'm_a', new Set(known))).toBe('m_a');
  });
  it('发送点用法：agentModelId 传 null 时只报 override 或 null（把回退裁决留给 Rust 链）', () => {
    expect(effectiveConversationModel('{"modelOverride":"m_b"}', null, known)).toBe('m_b');
    expect(effectiveConversationModel('{}', null, known)).toBeNull();
  });
});

/* ────────────── 刀 57：模型故障自动备用切换（纯函数面） ────────────── */
import { isModelFaultError, pickFallbackModel } from "../conversationModel";

describe("isModelFaultError（只救换模型大概率能救的错）", () => {
  it.each([
    "HTTP 401 Unauthorized: invalid api key",
    "quota exceeded for this account",
    "429 Too Many Requests: rate limit",
    "insufficient balance",
    "upstream 503 service unavailable / overloaded",
    "request timed out",
    "model not found: gpt-x",
  ])("模型类错误应命中: %s", (msg) => {
    expect(isModelFaultError(msg)).toBe(true);
  });
  it.each([
    "", null, undefined,
    "用户拒绝了权限请求",
    "Tool not available: foo",
    "WC_CANVAS_NO_SCENE: 编辑器没有载入场景",
  ])("非模型类错误不得命中（禁止乱切换掩盖真因）: %s", (msg) => {
    expect(isModelFaultError(msg as string)).toBe(false);
  });
});

describe("pickFallbackModel", () => {
  const ids = ["m1", "m2", "m3"];
  it("少于两个模型无从可切", () => {
    expect(pickFallbackModel(["m1"], "m1", new Set())).toBeNull();
  });
  it("从当前之后按列表序选，跳过已试过的", () => {
    expect(pickFallbackModel(ids, "m1", new Set())).toBe("m2");
    expect(pickFallbackModel(ids, "m1", new Set(["m2"]))).toBe("m3");
  });
  it("绕完一圈全试过 → null（绝不无限横跳）", () => {
    expect(pickFallbackModel(ids, "m1", new Set(["m1", "m2", "m3"]))).toBeNull();
  });
  it("当前模型不在列表（被删/未知）也能给出候选", () => {
    expect(pickFallbackModel(ids, null, new Set())).toBe("m1");
  });
});

/* ────── 刀 59：模型故障分型（顶部横幅说人话的根据） ────── */
import { describeModelFaultKind } from "../conversationModel";

describe("describeModelFaultKind", () => {
  it.each([
    ["403 Free quota exhausted, disable use free tier only", "quota"],
    ["insufficient balance, 请充值", "quota"],
    ["HTTP 401 invalid api key", "auth"],
    ["429 Too Many Requests rate limit", "rate"],
    ["upstream overloaded", "rate"],
    ["connection refused 127.0.0.1:11434", "unreachable"],
    ["request timed out", "unreachable"],
    ["完全不像模型故障的怪话", "other"],
  ] as const)("分型正确: %s", (msg, want) => {
    expect(describeModelFaultKind(msg)).toBe(want);
  });
});
