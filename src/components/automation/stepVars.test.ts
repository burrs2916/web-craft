// 步骤间数据流纯函数层单测（与 Rust core/automation.rs 的 wire 契约对齐验证）。
import { describe, expect, it } from 'vitest';
import type { TaskStep } from '../../proto/automation';
import {
  BUILTIN_OUTPUT_KEYS,
  emptyOutputDraft,
  inputKeyOptions,
  isSafeVarToken,
  toWireInputs,
  toWireOutputs,
  upstreamVars,
  validateStepVars,
} from './stepVars';

function step(partial: Partial<TaskStep> & { id: string; name: string }): TaskStep {
  return { type: 'local_shell', continueOnFail: false, ...partial };
}

describe('isSafeVarToken', () => {
  it('接受常规标识符（含中划线/下划线/数字）', () => {
    expect(isSafeVarToken('build_url')).toBe(true);
    expect(isSafeVarToken('version-2')).toBe(true);
  });
  it('拒绝空白、点号与花括号（破坏 {{step_id.name}} 键约定）', () => {
    expect(isSafeVarToken('a.b')).toBe(false);
    expect(isSafeVarToken('a b')).toBe(false);
    expect(isSafeVarToken('a{b')).toBe(false);
    expect(isSafeVarToken('')).toBe(false);
    expect(isSafeVarToken('   ')).toBe(false);
  });
});

describe('toWireOutputs / toWireInputs', () => {
  it('空名条目丢弃；json 源保留点分路径，非 json 源剥离路径', () => {
    const wire = toWireOutputs([
      { name: ' url ', type: 'json', path: 'data.url', lenient: true },
      { name: '', type: 'stdout', path: 'ignored', lenient: true },
      { name: 'log', type: 'stdout', path: 'ignored', lenient: false },
    ]);
    expect(wire).toHaveLength(2);
    expect(wire[0]).toEqual({ name: 'url', type: 'json', path: 'data.url', lenient: true });
    expect(wire[1]).toEqual({ name: 'log', type: 'stdout', lenient: false });
    expect(wire[1].path).toBeUndefined();
  });
  it('缺来源或缺键的输入丢弃；空别名不落 asName 键', () => {
    const wire = toWireInputs([
      { fromStep: 's1', key: 'stdout', asName: ' first ' },
      { fromStep: '', key: 'stdout', asName: '' },
      { fromStep: 's2', key: '', asName: '' },
      { fromStep: 's3', key: 'build_id', asName: '  ' },
    ]);
    expect(wire).toHaveLength(2);
    expect(wire[0]).toEqual({ fromStep: 's1', key: 'stdout', asName: 'first' });
    expect(wire[1]).toEqual({ fromStep: 's3', key: 'build_id' });
    expect('asName' in wire[1]).toBe(false);
  });
  it('老任务无 inputs/outputs 字段时草稿初始化不炸（proto 全可选）', () => {
    const legacy = step({ id: 's1', name: '旧步骤' });
    expect(legacy.inputs ?? []).toEqual([]);
    expect(legacy.outputs ?? []).toEqual([]);
    expect(upstreamVars([legacy].map(() => legacy))).toHaveLength(3);
  });
});

describe('validateStepVars', () => {
  const okIn = { fromStep: 's1', key: 'stdout', asName: '' };

  it('全空草稿合法（不配置数据流 = 老行为）', () => {
    expect(validateStepVars([], [], [])).toBeNull();
  });
  it('产物名：必填 / 非法字符 / 内置键占用 / 重名（大小写不敏感）', () => {
    expect(validateStepVars([emptyOutputDraft()], [], [])).toBe('editor.requireOutputName');
    expect(validateStepVars([{ ...emptyOutputDraft(), name: 'a.b' }], [], [])).toBe('editor.badOutputName');
    expect(validateStepVars([{ ...emptyOutputDraft(), name: 'stdout' }], [], [])).toBe('editor.reservedOutputName');
    expect(
      validateStepVars(
        [{ ...emptyOutputDraft(), name: 'dist' }, { ...emptyOutputDraft(), name: 'DIST' }],
        [],
        [],
      ),
    ).toBe('editor.dupOutputName');
  });
  it('输入：缺来源 / 缺键 / 非法别名 / 悬空引用', () => {
    expect(validateStepVars([], [{ ...okIn, fromStep: '' }], ['s1'])).toBe('editor.requireInputFrom');
    expect(validateStepVars([], [{ ...okIn, key: '' }], ['s1'])).toBe('editor.requireInputKey');
    expect(validateStepVars([], [{ ...okIn, asName: 'a b' }], ['s1'])).toBe('editor.badInputAlias');
    expect(validateStepVars([], [{ ...okIn, fromStep: 'ghost' }], ['s1'])).toBe('editor.inputFromUnknown');
  });
});

describe('upstreamVars / inputKeyOptions', () => {
  const s1 = step({
    id: 'id-111',
    name: '构建',
    outputs: [{ name: 'dist_hash', type: 'stdout' }, { name: '', type: 'json' }],
  });
  const s2 = step({ id: 'id-222', name: '探针' });

  it('内置三件 + 具名产物；无名产物条目跳过', () => {
    const vars = upstreamVars([s1, s2]);
    expect(vars).toHaveLength(3 + 1 + 3);
    const named = vars.find((v) => v.key === 'dist_hash');
    expect(named?.token).toBe('{{id-111.dist_hash}}');
    expect(named?.builtin).toBe(false);
    expect(vars[0].token).toBe('{{id-111.stdout}}');
  });
  it('输入候选键 = 内置 + 所选上游具名（去重，空名跳过）', () => {
    expect(inputKeyOptions(s1)).toEqual([...BUILTIN_OUTPUT_KEYS, 'dist_hash']);
    expect(inputKeyOptions(s2)).toEqual(BUILTIN_OUTPUT_KEYS);
    expect(inputKeyOptions(undefined)).toEqual(BUILTIN_OUTPUT_KEYS);
  });
});
