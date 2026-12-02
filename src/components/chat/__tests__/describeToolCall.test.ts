/**
 * 刀 79 锁：工具卡标题的"人话"判据（真机反馈：反推流里刷的是裸工具名 + JSON 墙，
 * 用户读不懂进度 ⇒ 以为死机 ⇒ 点停 ⇒ "它干到一半自己停了"）。
 */
import { describe, expect, it } from 'vitest';
import { describeToolCall, isReadOnlyToolCall, summarizeReadCalls } from '../chatTypes';

describe('describeToolCall', () => {
  it('file：动词 + 尾两段路径（长路径不再糊一屏）', () => {
    expect(describeToolCall('file', { action: 'read', path: '/a/b/proj/src/lib/components/ProjectCard.svelte' }))
      .toBe('读 components/ProjectCard.svelte');
    expect(describeToolCall('file', { action: 'list', path: '/a/b/static/projects' })).toBe('列目录 static/projects');
  });
  it('canvas_ops：装配/素材/场景都是中文动词，未知动作回退原名（词表演进不炸卡片）', () => {
    expect(describeToolCall('canvas_ops', { action: 'plan_apply' })).toBe('批量装配');
    expect(describeToolCall('canvas_ops', { action: 'asset_import', paths: ['x', 'y', 'z'] })).toBe('拷素材进媒体库 3 个文件');
    expect(describeToolCall('canvas_ops', { action: 'scene_open', sceneId: 'scene_42' })).toBe('打开场景 scene_42');
    expect(describeToolCall('canvas_ops', { action: 'brand_new_action' })).toBe('brand_new_action');
  });
  it('terminal：命令截 40 字符；无参数/未知工具回退工具名', () => {
    expect(describeToolCall('terminal', { command: `ls ${'x'.repeat(60)}` })).toContain('…');
    expect(describeToolCall('memory', { q: 'x' })).toBe('memory');
    expect(describeToolCall('file', null)).toBe('file');
  });
});

describe("isReadOnlyToolCall（刀 80：读类聚合的判据）", () => {
  it("file 的读/列/搜 = 读类；写/改 = 动作类（卡片保留）", () => {
    expect(isReadOnlyToolCall('file', { action: 'read', path: '/a/x.ts' })).toBe(true);
    expect(isReadOnlyToolCall('file', { action: 'list', path: '/a' })).toBe(true);
    expect(isReadOnlyToolCall('file', { action: 'write', path: '/a/x.ts' })).toBe(false);
    expect(isReadOnlyToolCall('file', { action: 'edit', path: '/a' })).toBe(false);
  });
  it("canvas_ops：摸底/查规格 = 读类；plan_apply/asset_import/scene_open = 动作类", () => {
    expect(isReadOnlyToolCall('canvas_ops', { action: 'overview' })).toBe(true);
    expect(isReadOnlyToolCall('canvas_ops', { action: 'component_schema' })).toBe(true);
    expect(isReadOnlyToolCall('canvas_ops', { action: 'plan_apply' })).toBe(false);
    expect(isReadOnlyToolCall('canvas_ops', { action: 'asset_import' })).toBe(false);
    expect(isReadOnlyToolCall('canvas_ops', { action: 'scene_open' })).toBe(false);
  });
  it("未知工具/未知动作/无参数 ⇒ 一律动作类（宁可多显示，不可藏动作）", () => {
    expect(isReadOnlyToolCall('brand_new_tool', { action: 'whatever' })).toBe(false);
    expect(isReadOnlyToolCall('canvas_ops', { action: 'next_round_action' })).toBe(false);
    expect(isReadOnlyToolCall('file', null)).toBe(false);
    expect(isReadOnlyToolCall('memory', { action: 'save' })).toBe(false);
    expect(isReadOnlyToolCall('memory', { query: 'q' })).toBe(true);
  });
});

describe("summarizeReadCalls 文案拼装", () => {
  it("0/1/3/5 档", () => {
    expect(summarizeReadCalls([])).toBe('');
    expect(summarizeReadCalls(['读 a/b.ts'])).toBe('查看了：读 a/b.ts');
    expect(summarizeReadCalls(['x', 'y', 'z'])).toBe('查看了 3 项：x、y、z');
    const got = summarizeReadCalls(['a', 'b', 'c', 'd', 'e']);
    expect(got).toContain('查看了 5 项');
    expect(got).toContain('等');
    expect(got).toContain('a、b、c');
    expect(got.includes('e')).toBe(false);
  });
});
