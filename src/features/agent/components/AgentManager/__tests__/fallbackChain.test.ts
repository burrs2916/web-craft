import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addManyToChain,
  addToChain,
  chainCandidateIds,
  chainForSave,
  chainFromAgentDto,
  defaultFormData,
  moveInChain,
  removeFromChain,
} from '../types';

/**
 * r209 · 李先生真机反馈：＋号沉底「找都找不到」⇒ 挪到链上方（贴标签、加完往下排号）。
 * 界面次序这种事实产物断言管不住，把源码当被测对象才管得住（先例：kickoffBrief 源级扫描）。
 */
describe('刀 98/98补 · ＋号必须在链上方（源级次序锁）', () => {
  const dialogSource = readFileSync(
    'src/features/agent/components/AgentManager/AgentEditorDialog.tsx',
    'utf8',
  );

  it('「＋添加备用模型」渲染在链行 map 之前（沉底 = 红灯）', () => {
    const addButton = dialogSource.indexOf("t('agent.fallback_add')");
    const chainRow = dialogSource.indexOf('fbc-row-');
    expect(addButton).toBeGreaterThan(-1);
    expect(chainRow).toBeGreaterThan(-1);
    expect(addButton, '＋号又沉到链底了 —— 李先生点名的布局回潮').toBeLessThan(chainRow);
  });

  it('＋号只许有一枚（不许新旧两个入口并存）', () => {
    const occurrences = dialogSource.split("t('agent.fallback_add')").length - 1;
    expect(occurrences).toBe(1);
  });

  it('r210 · 备用链整块在「模型」正下方（模型之后、说明之前 —— 设置完模型紧接着设备用）', () => {
    const iModel = dialogSource.indexOf("t('agent.model_label')");
    const iChain = dialogSource.indexOf("t('agent.fallback_chain_label')");
    const iDesc = dialogSource.indexOf("t('agent.description_label')");
    expect(iModel).toBeGreaterThan(-1);
    expect(iChain, '备用链又搬离模型字段了').toBeGreaterThan(iModel);
    expect(iChain, '备用链不该压到说明之后').toBeLessThan(iDesc);
  });
});

/**
 * 刀 98 · 备用模型无上限有序链 —— 前端侧判据锁。
 * 后端同款规则锁在 Rust（effective_fallback_chain_ids / AiAgentRepo::save 归一化 /
 * v23 迁移）；这里锁的是**UI 与 DTO 之间**的转换，错一环用户看到的链和跑起来的链就不一致。
 */

describe('刀 98 · 链回显（老配置零迁移）', () => {
  it('新列优先：有链用链，影子列靠边站', () => {
    expect(chainFromAgentDto({ fallbackModelIds: ['m2', 'm1'], fallbackModelId: 'm9' })).toEqual(['m2', 'm1']);
  });

  it('旧单枚列升格为单元素链；两头都空 ⇒ 空链', () => {
    expect(chainFromAgentDto({ fallbackModelIds: [], fallbackModelId: 'm1' })).toEqual(['m1']);
    expect(chainFromAgentDto({})).toEqual([]);
    expect(chainFromAgentDto({ fallbackModelIds: null, fallbackModelId: null })).toEqual([]);
  });

  it('回显数组是拷贝，UI 改动不污染 store 里的 DTO', () => {
    const agent = { fallbackModelIds: ['m1'] };
    const chain = chainFromAgentDto(agent);
    chain.push('m2');
    expect(agent.fallbackModelIds).toEqual(['m1']);
  });
});

describe('刀 98 · 保存影子同步（只读旧列的老代码零感知）', () => {
  it('链首 = 旧列的值', () => {
    expect(chainForSave(['m3', 'm1'])).toEqual({ fallbackModelIds: ['m3', 'm1'], fallbackModelId: 'm3' });
  });

  it('空链 ⇒ 影子是 null 而不是空串', () => {
    expect(chainForSave([])).toEqual({ fallbackModelIds: [], fallbackModelId: null });
  });

  it('空白行不许落库', () => {
    expect(chainForSave([' ', 'm1', '']).fallbackModelIds).toEqual(['m1']);
    expect(chainForSave([' ', '']).fallbackModelId).toBeNull();
  });
});

describe('刀 98 · 行操作（顺序 = 接班顺序）', () => {
  it('上移 / 下移保持其余相对次序', () => {
    expect(moveInChain(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveInChain(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c']);
  });

  it('越界操作原样返回，不炸编辑弹窗', () => {
    expect(moveInChain(['a'], 0, -1)).toEqual(['a']);
    expect(moveInChain(['a'], 0, 1)).toEqual(['a']);
    expect(moveInChain(['a', 'b'], 9, -1)).toEqual(['a', 'b']);
  });

  it('＋ 号取第一个未在册候选；候选占满 ⇒ 原样（与按钮 disabled 同判据）', () => {
    expect(addToChain(['b'], ['a', 'b', 'c'])).toEqual(['b', 'a']);
    expect(addToChain(['a', 'b'], ['a', 'b'])).toEqual(['a', 'b']);
    expect(addToChain([], ['a'])).toEqual(['a']);
    // 空 id 候选不算数
    expect(addToChain(['a'], ['', 'b'])).toEqual(['a', 'b']);
  });

  it('删除按行位不按值（两行同值不该一起消失）', () => {
    expect(removeFromChain(['a', 'a', 'b'], 0)).toEqual(['a', 'b']);
  });

  it('默认表单自带空链（新增字段不许是 undefined 落进保存流）', () => {
    expect(defaultFormData().fallbackModelIds).toEqual([]);
  });

  it('addToChain（单枚旧入口）仍守 dedup —— r210 起弹窗改走批量，此函数只兜底', () => {
    expect(addToChain(['b'], ['a', 'b'])).toEqual(['b', 'a']);
  });
});

/**
 * r210 · 李先生真机口径：「添加备用模型」= 扫描已配置模型、**只列可联通的**、批量勾选。
 * 联通性判据 = 刀 98 落库的健康账（不是打开弹窗就现场 ping 全家）。
 */
describe('r210 · 批量勾选面板（扫描 → 过滤 → 一次入链）', () => {
  const models = [
    { id: 'm1', enabled: true, healthStatus: '' },
    { id: 'm2', enabled: true, healthStatus: 'unreachable' },
    { id: 'm3', enabled: false, healthStatus: '' },
    { id: 'm4', enabled: true, healthStatus: '' },
    { id: 'm5', enabled: true },
  ];

  it('候选过滤：去主模型、去已在链、去禁用、去不可达；未测（无字段/空串）视为可列', () => {
    expect(chainCandidateIds(models, 'm1', [])).toEqual(['m4', 'm5']);
    expect(chainCandidateIds(models, null, ['m4'])).toEqual(['m1', 'm5']);
    expect(chainCandidateIds(models, 'm1', ['m4', 'm5'])).toEqual([]);
  });

  it('一次入链按候选列表次序追加（勾选乱序不改接班次序），重复与空 id 不进链', () => {
    expect(addManyToChain(['a'], ['c', 'b'])).toEqual(['a', 'c', 'b']);
    expect(addManyToChain(['a', 'b'], ['b', '', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('源级：弹窗必须走批量面板入口（chainCandidateIds + 确认键），单枚直加旧入口不许复活', () => {
    const src = readFileSync(
      'src/features/agent/components/AgentManager/AgentEditorDialog.tsx',
      'utf8',
    );
    expect(src).toContain('chainCandidateIds');
    expect(src).toContain("t('agent.fallback_picker_confirm')");
    expect(src).not.toContain('addToChain');
  });
});
