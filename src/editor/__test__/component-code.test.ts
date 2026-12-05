import { describe, it, expect } from "vitest";
import { nextComponentCode, ensureComponentCodes } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

/**
 * 组件实例编号（纯数字 1、2、3 …）：用户在画布/属性面板/图层列表看到编号 →
 * 向外部 AI 报编号 → AI 用 component_get {id:"3"} 精确定位。这里锁三条契约：
 * ① 只增不复用（删件不回收号段，AI 引用过的编号永不指向别的组件）；
 * ② 懒迁移把历史 C-xx 归一为纯数字（编辑区/Agent/属性面板三处同形）；
 * ③ 分配跨列表取最大序号（全场景扫描的正确性基础）。
 */
describe("组件实例编号分配", () => {
  const comp = (code?: string): SceneComponent =>
    ({ id: `c_${Math.random()}`, code }) as SceneComponent;

  it("空场景从 1 起，按最大序号 +1 递增（纯数字）", () => {
    expect(nextComponentCode([])).toBe("1");
    expect(nextComponentCode([comp("1"), comp("2")])).toBe("3");
    // 乱序不影响：取最大而非最后
    expect(nextComponentCode([comp("9"), comp("3")])).toBe("10");
  });

  it("只增不复用：删掉 2 后新件拿 4 而不是回收 2", () => {
    const remaining = [comp("1"), comp("3")];
    expect(nextComponentCode(remaining)).toBe("4");
  });

  it("历史 C-xx 形态参与序号计算并归一为纯数字", () => {
    expect(nextComponentCode([comp("C-09"), comp("C-03")])).toBe("10");
    const legacy = comp("C-07");
    const fresh = comp();
    ensureComponentCodes([legacy, fresh]);
    expect(legacy.code).toBe("7"); // 归一：截数字部分，序号身份不变
    expect(fresh.code).toBe("8");
  });

  it("懒迁移归一 + 补号：已有纯数字不动，C-xx 归一，缺号按序补齐", () => {
    const a = comp("5"); // 已有纯数字，迁移不得改动
    const b = comp("C-07"); // 历史形态，归一
    const c = comp(); // 缺号
    const changed = ensureComponentCodes([a, b, c]);
    expect(changed).toBe(true);
    expect(a.code).toBe("5");
    expect(b.code).toBe("7");
    expect(c.code).toBe("8");
    // 幂等：再跑一次无变更
    expect(ensureComponentCodes([a, b, c])).toBe(false);
    expect(c.code).toBe("8");
  });

  it("全部是合规纯数字时返回 false（不产生无谓的脏标记）", () => {
    expect(ensureComponentCodes([comp("1"), comp("2")])).toBe(false);
  });

  it("杂散 code 不参与序号计算", () => {
    const weird = { id: "x", code: "legacy-foo" } as SceneComponent;
    expect(nextComponentCode([weird])).toBe("1");
  });
});
