import { describe, it, expect } from "vitest";
import { nextComponentCode, ensureComponentCodes } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

/**
 * 组件专属代号（C-01 …）：用户悬浮画布看到编号 → 向外部 AI 报编号 →
 * AI 用 component_get {id:"C-01"} 精确定位。这里锁三条契约：
 * ① 只增不复用（删件不回收号段，AI 引用过的代号永不指向别的组件）；
 * ② 懒迁移只补不改（旧场景已有 code 保持稳定）；
 * ③ 分配跨列表取最大序号（全场景扫描的正确性基础）。
 */
describe("组件代号分配", () => {
  const comp = (code?: string): SceneComponent =>
    ({ id: `c_${Math.random()}`, code }) as SceneComponent;

  it("空场景从 C-01 起，按最大序号 +1 递增", () => {
    expect(nextComponentCode([])).toBe("C-01");
    expect(nextComponentCode([comp("C-01"), comp("C-02")])).toBe("C-03");
    // 乱序不影响：取最大而非最后
    expect(nextComponentCode([comp("C-09"), comp("C-03")])).toBe("C-10");
  });

  it("只增不复用：删掉 C-02 后新件拿 C-04 而不是回收 C-02", () => {
    const remaining = [comp("C-01"), comp("C-03")];
    expect(nextComponentCode(remaining)).toBe("C-04");
  });

  it("序号跨两位补零（C-100 不回绕）", () => {
    expect(nextComponentCode([comp("C-99")])).toBe("C-100");
  });

  it("懒迁移只补不改：已有 code 原样保留，缺号的按序补齐", () => {
    const a = comp("C-07"); // 已有号，迁移不得改动
    const b = comp(); // 缺号
    const c = comp(); // 缺号
    const changed = ensureComponentCodes([a, b, c]);
    expect(changed).toBe(true);
    expect(a.code).toBe("C-07");
    expect(b.code).toBe("C-08");
    expect(c.code).toBe("C-09");
    // 幂等：再跑一次无变更
    expect(ensureComponentCodes([a, b, c])).toBe(false);
    expect(b.code).toBe("C-08");
  });

  it("全部有号时返回 false（不产生无谓的脏标记）", () => {
    expect(ensureComponentCodes([comp("C-01"), comp("C-02")])).toBe(false);
  });

  it("非 C-N 形态的杂散 code 不参与序号计算", () => {
    const weird = { id: "x", code: "legacy-foo" } as SceneComponent;
    expect(nextComponentCode([weird])).toBe("C-01");
  });
});
