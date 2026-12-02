import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * 刀 102 · 「智能体管理」页版式源码级锁。
 *
 * 李先生原话：「这个页面非常粗糙，整个布局也不合理。」真机取证给出的实测病灶：
 * 旧版是「左 280px 列表 + 右 flex:1 静态说明」，右栏 880×687 里**可交互元素 = 0**
 * （约 70% 屏宽陪跑），而左栏里名称只够 13 个汉字、模型行没有 ellipsis，
 * 长模型名一换行卡片从 121px 撑到 145px（高矮不齐）。
 *
 * 所以这里锁的不是"好不好看"，而是**四个可判伪的事实**：
 * 尸块没回来 / 布局是全宽网格 / 长文本走裁切不换行撑高 / 覆盖面计数条在位。
 */
const DIR = 'src/features/agent/components/AgentManager';
const read = (f: string) => readFileSync(`${DIR}/${f}`, 'utf8');

describe('刀 102 · 智能体管理页版式判据', () => {
  it('右栏占位尸块不许复活（指向不存在的交互 = 布局不合理的本体）', () => {
    const index = read('index.tsx');
    const empty = read('AgentEmptyState.tsx');
    expect(index, '右栏那块静态说明又挂回来了').not.toContain('hasAgents');
    expect(index).not.toContain('empty_hint');
    expect(empty, '「选择一个智能体」静态分支不许复活').not.toContain('empty_hint');
    expect(empty).not.toContain('hasAgents');
    // 旧的两栏骨架也不许回来
    expect(index, '「左栏 + 右栏」两列骨架不许回来').not.toMatch(/flex: 1[^}]*\n[^}]*AgentEmptyState/);
  });

  it('列表必须是全宽响应式网格（不许退回 280px 侧栏）', () => {
    const panel = read('AgentListPanel.tsx');
    expect(panel, '网格判据丢了 ⇒ 又变回固定窄栏').toContain('repeat(auto-fill, minmax(');
    // 判据要锁"形态"而不是数字本身：旧侧栏是 width: { xs: '100%', md: 280 }
    expect(panel, '固定侧栏宽度不许复活（本注释里出现的 280 字样不算）').not.toMatch(/width:\s*\{[^}]*280/);
  });

  it('长文本走裁切而不是换行撑高（卡高一致的地基）', () => {
    const panel = read('AgentListPanel.tsx');
    expect(panel, '名称/描述要有两行裁切，否则卡片高矮不齐').toContain('WebkitLineClamp');
    expect(panel, '模型行必须 nowrap+ellipsis（实测长模型名会把卡片撑高 24px）').toContain('noWrap');
    expect(panel).toContain('clamp2');
  });

  it('覆盖面计数条在位（列表类页面第一行必须先报"共有多少"）', () => {
    const index = read('index.tsx');
    expect(index).toContain('agent.manager_summary');
    expect(index, '搜索时必须改口"匹配几个"').toContain('agent.manager_summary_filtered');
  });

  it('配色沿用两级面判据，不许另起一套（刀 101 的续命）', () => {
    for (const f of ['index.tsx', 'AgentListPanel.tsx', 'AgentEmptyState.tsx']) {
      const src = read(f);
      expect(src, `${f} 没走 surfaceOf ⇒ 又回到"输入框与卡片同底"那一套`).toContain('surfaceOf');
      expect(src, `${f} 里青色回潮`).not.toContain("'rgba(45,212,191");
    }
  });

  it('悬浮抬起留了上边距 + header 有独立底面（r215 · 上边框裁切修复）', () => {
    const panel = read('AgentListPanel.tsx');
    const index = read('index.tsx');
    // 卡 hover translateY(-1px)：网格在 overflow:auto 容器里必须留顶部余量，
    // 否则首行卡的上边框被容器上缘裁掉（李先生肉眼报的 bug）。
    expect(panel, '网格上内边距没了 ⇒ 悬浮抬起又要裁上边框').toMatch(/pt:\s*1\.5/);
    // header 不许回潮成裸底文字条：必须走 surfaceOf 的抬起面并与内容区分层
    expect(index, 'header 没有独立底面 ⇒ 又与内容区糊成一片').toContain('bgcolor: s.card');
    expect(index, 'header 描边丢了').toContain('1px solid ${s.cardBorder}');
  });

  it('新文案两语齐全（只加中文 = 英文界面直接露键名）', () => {
    const need = [
      'manager_summary', 'manager_summary_filtered', 'edit', 'badge_tools', 'badge_fallback',
      'badge_fallback_hint', 'clear_search', 'last_updated', 'no_description', 'tool_canvas_ops',
    ];
    for (const loc of ['zh-CN', 'en-US']) {
      const j = JSON.parse(readFileSync(`src/locales/${loc}/agent.json`, 'utf8')).agent;
      for (const k of need) expect(j, `${loc}/agent.json 缺键 ${k}`).toHaveProperty(k);
    }
  });
});
