import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * 刀 108 → 刀 109/110 · 模型故障与切换的**权属**锁。
 *
 * 演进过程（写在这里是为了下次别再走回头路）：
 *  · 刀 57 时代：前端捕获模型故障 → **自动**挑一枚备用 → **自动写** override → **自动**「重新生成」。
 *  · 刀 108：只掐掉"已落地工具时自动重发"（保守版）。
 *  · 刀 109（李先生："发现的问题先修掉"）：整层撤销自动动作。两条理由都是硬伤——
 *      ① `modelOverride` 是**用户数据**（`conversation.metadata`）。系统自动写它 = 应急态永久化：
 *         运行前健康轮转在 override 存在时**刻意跳过**，于是主模型额度恢复了这条会话也不回头。
 *         而"避免反复撞死模型"这件事服务端本来就在做（健康账 + 30min TTL），每轮临时裁决、
 *         有保质期、会自愈、不写用户数据 —— 用永久写库去重复一个有界机制，只换来棘轮。
 *      ② 「重新生成」第一步是 `deleteMessagesAfter`：**历史删得掉，那一轮已落地的画布/文件/命令
 *         效果删不掉** ⇒ 同一个站再写一遍。在 AI 直控画布的工作台里这是数据事故，不是体验问题。
 *  · 刀 110：换模新增"角色"维 —— `no_tools` 的枚在吃 tool_calls 的活儿里让位（零迁移，复用 health_status）。
 *
 * 所以这里锁的是**权属**：谁都不许再自动写 override / 自动重发；一键只能长在横幅上、由用户点。
 */
const read = (f: string) => readFileSync(f, 'utf8');
const CHAT = read('src/features/agent/components/AgentChat/useAgentChat.ts');
const BRIDGE = read('src/features/agent/components/ModelNoticeBridge.tsx');
const STORE = read('src/features/agent/store/agentStore.ts');
const HEADER = read('src/features/agent/components/AgentChat/AgentChatHeader.tsx');
const ROW = read('src/features/agent/components/ModelConfigPage/ModelRow.tsx');
const ASSEMBLY = read('src-tauri/src/interface/commands/agent/run.rs');

describe('刀 109 · override 只能由用户亲手写', () => {
  it('useAgentChat 不再写 override（刀 57 兜底与刀 58 上报两处自动写全部拆除）', () => {
    expect(CHAT, '系统自动写 override ⇒ 应急态棘轮复发').not.toContain('setConversationModel');
  });

  it('唯一剩余的自动写点不许转移到别的监听器里（合法入口只有顶栏下拉）', () => {
    expect(BRIDGE, '横幅只给一键，不许未经点击就写').toContain('notice.action');
    expect(BRIDGE, '一键必须真的落 override（否则是装饰）').toContain('setConversationModel');
    expect(BRIDGE.split('setConversationModel').length - 1, '横幅里应当只有点击处一次写入').toBe(1);
    expect(HEADER, '用户手选入口不许被顺手删掉（含「跟随助手」撤销）').toContain('setConversationModel');
  });

  it('模型故障不许再触发自动重发（deleteMessagesAfter 会重放已落地的写副作用）', () => {
    expect(CHAT, '故障自动重发通路不许回来').not.toContain('handleRegenerateRef.current(');
    expect(CHAT, '分型与改道已全部交给横幅，这里不许再起一套判据').not.toContain('isModelFaultError');
  });

  it('但显示联动与横幅不许被一起掐掉（收口不等于静默）', () => {
    expect(CHAT).toContain('setRuntimeModel');
    expect(CHAT).toContain('agent-model-switch');
    expect(BRIDGE).toContain('setModelNotice');
    // 会话侧唯一合法的横幅写点 = 未绑模型发送闸门（2026-12 口径：模型由用户自己
    // 绑，没绑就提示——只告知、不写 override、不重发）。故障分型仍归 Bridge 单写
    // （刀 109 红线不变：不许在会话侧再起一套故障判据/自动换模）。
    expect(CHAT.split('setModelNotice').length - 1, '会话侧只许两个发送点（dispatchRun/handleRegenerate）各自的未绑模型闸门').toBe(2);
    expect(CHAT, '闸门必须带口径标记（后来者不许把它扩成故障处理）').toContain('未绑模型闸门');
  });
});

describe('刀 109 · 横幅三段式：哪坏了 / 系统做了什么 / 用户做什么', () => {
  it('故障分型与一键候选仍在 Bridge（唯一出口不许退化）', () => {
    expect(BRIDGE).toContain('describeModelFaultKind');
    expect(BRIDGE).toContain('pickFallbackModel');
    expect(BRIDGE, '必须告诉用户"切完请自己点重新生成"，不许暗示自动续跑').toContain('重新生成');
  });

  it('store 的横幅状态必须容得下一键（否则前端把 action 传了也没地方放）', () => {
    expect(STORE, 'modelNotice 缺 action 字段 = 一键无处安放').toContain('action?: { modelId: string; label: string }');
  });
});

describe('刀 110 · 换模的"角色"维不许退成一维', () => {
  it('装配端必须按 needs_tools 判挡位（不许退回只看 unreachable）', () => {
    expect(ASSEMBLY).toContain('let needs_tools = !skip_tools;');
    expect(ASSEMBLY).toContain('health_blocks_role_now');
    expect(ASSEMBLY, '新鲜度只许一把尺').toContain('fn health_mark_is_fresh');
  });

  it('no_tools 必须在界面上看得见（只有日志知道的账等于没有账）', () => {
    expect(ROW).toContain("'no_tools'");
    expect(ROW).toContain("t('model.no_tools')");
  });

  it('新文案两语齐全（只加中文 = 英文界面露键名）', () => {
    for (const loc of ['zh-CN', 'en-US']) {
      const j = JSON.parse(readFileSync(`src/locales/${loc}/agent.json`, 'utf8'));
      for (const k of ['no_tools', 'no_tools_hint']) {
        expect(j.model, `${loc}/agent.json 缺 model.${k}`).toHaveProperty(k);
      }
    }
  });
});
