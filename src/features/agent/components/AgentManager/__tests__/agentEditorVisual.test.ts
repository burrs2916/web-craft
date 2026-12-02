import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SURFACE } from '../constants';

/**
 * 刀 101 · 视觉判据源级锁（李先生真机点名：「输入框颜色和边框的颜色都一样，我怎么区分？
 * 要有设计感、有层次」）。
 *
 * 为什么锁源码而不是快照：这三条都是**配色关系**，jsdom 不渲染、快照也只比字符串自洽，
 * 管不住"某天有人把凹槽底色改回 background.paper"。把关系写死在源码级（先例：
 * fallbackChain 位次锁 / kickoffBrief 扫描），改坏即红灯。
 */
const DIR = 'src/features/agent/components/AgentManager';
const read = (f: string) => readFileSync(`${DIR}/${f}`, 'utf8');

describe('刀 101 · 两级面判据（层次感不许回潮）', () => {
  it('三级面必须是三个不同的确定色（弹窗底 / 卡片 / 输入凹槽）', () => {
    for (const mode of ['dark', 'light'] as const) {
      const s = SURFACE[mode];
      expect(s.field, `${mode}: 输入凹槽与卡片同色 = 输入框隐身（本轮病根本体）`).not.toBe(s.card);
      expect(s.fieldBorder, `${mode}: 边框与凹槽同色 = 分不清框在哪`).not.toBe(s.field);
      expect(s.cardBorder, `${mode}: 卡面没有自己的边界`).not.toBe(s.card);
    }
    // 暗色：凹槽要比卡片更**深**（#0A1322 < #111A2C）；亮色反过来更**灰**
    expect(SURFACE.dark.field < SURFACE.dark.card, '暗色凹槽必须比卡面深一档').toBe(true);
    expect(SURFACE.light.field < SURFACE.light.card, '亮色凹槽必须比卡面灰一档').toBe(true);
  });

  it('OutlinedField 不许再用 background.paper 当底（同底回潮 = 红灯）', () => {
    const src = read('OutlinedField.tsx');
    expect(src).not.toContain("bgcolor: 'background.paper'");
    expect(src).toContain('surfaceOf(isDark)');
    // label 浮在框上方，不再用色块压边框做 notch
    expect(src).not.toContain("transform: 'translateY(-50%)'");
  });

  it('弹窗不许再混进第三色（旧青色 rgba(45,212,191) 与主色蓝打架 = "粗糙"的成因）', () => {
    // 判据取"用法形态"（带引号的 'rgba(45,212,191…'），constants 里那句历史注释是**记录病灶**，放行
    for (const f of ['AgentEditorDialog.tsx', 'OutlinedField.tsx', 'constants.ts', 'index.tsx', 'AgentListPanel.tsx', 'AgentEmptyState.tsx']) {
      expect(read(f), `${f} 里青色又回潮了`).not.toContain("'rgba(45,212,191");
    }
  });

  /**
   * 两条"只有真机看得见"的判据（r213 渲染取证抓出来的）：
   * ① 全局主题给所有弹窗刷了青边，普通 sx 压不过 styleOverrides ⇒ 漏 !important 就等于没改；
   * ② MUI Slider 的 rail 默认与 track 同色 ⇒ 整条一个色，看不出取到哪。
   * 这两条 jsdom 与肉眼 review 都发现不了，只能锁源码。
   */
  it('真机才看得见的两条：弹窗青边必须被压掉、滑杆 rail 必须降透明', () => {
    const src = read('AgentEditorDialog.tsx');
    expect(src, '漏了 !important ⇒ 全局青色弹窗边又赢回来（只有真机看得见，故在此设卡）').toMatch(
      /border: `1px solid \$\{isDark \? 'rgba\(96,165,250,0\.22\)' : 'rgba\(37,99,235,0\.16\)'\} !important`/,
    );
    expect(src, 'rail 不降透明 ⇒ 滑杆全长实心蓝、读数不可辨').toContain("'& .MuiSlider-rail': { opacity: 0.26 }");
    expect(src, 'mx:0.25 是实测那 4px 横向溢出的来源').not.toContain('mx: 0.25');
  });

  it('弹窗底色与卡片不同源（三层里最底那一层不许等于卡片）', () => {
    const src = read('AgentEditorDialog.tsx');
    expect(src, '弹窗 paper 没走自定底色 ⇒ 卡片抬不起来').toMatch(/bgcolor: isDark \? '#0B1220' : '#F4F7FB'/);
    expect(src).toContain('surfaceOf');
  });
});
