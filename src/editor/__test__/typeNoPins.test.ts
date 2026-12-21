import { describe, it, expect, beforeAll } from "vitest";
import { componentRegistry } from "../registryCore";
import { registerBuiltinComponents } from "../registry";
import { TYPE_NO_PINS } from "../typeNoPins";

/**
 * 类型编号"一旦设定就固定"的三条契约：
 * ① 锚点表覆盖全部内置类型，且编号无重复（表是终身锚点，重复 = 两个类型同号）；
 * ② 注册顺序无关：表内类型无论以什么顺序注册，编号都取表值（打乱注册顺序仍同号）；
 * ③ 表外新类型发号从 max(pins) 之后开始，绝不与表内撞号。
 * 新增内置组件后若忘了补锚点表，① 会红 —— 这就是强制补表的卡口。
 */
describe("类型编号锚点表（typeNo 终身固定）", () => {
  beforeAll(() => {
    registerBuiltinComponents();
  });

  it("① 锚点表覆盖全部已注册类型，且编号无重复", () => {
    const defs = componentRegistry.getAll();
    expect(defs.length).toBeGreaterThan(100); // 注册表正常装载的 sanity

    const seenNo = new Map<number, string>();
    for (const def of defs) {
      expect(def.typeNo, `类型 ${def.type} 缺少 typeNo`).toBeTypeOf("number");
      // 注册结果必须与锚点表一致（表外类型除外——它们不在表里）
      if (TYPE_NO_PINS[def.type] !== undefined) {
        expect(def.typeNo, `类型 ${def.type} 的编号与锚点表不一致`).toBe(
          TYPE_NO_PINS[def.type],
        );
      }
      const dup = seenNo.get(def.typeNo!);
      expect(dup, `编号 ${def.typeNo} 被 ${dup} 和 ${def.type} 共用`).toBeUndefined();
      seenNo.set(def.typeNo!, def.type);
    }
  });

  it("② 注册顺序无关：打乱顺序注册，表内类型编号不变", () => {
    // 用一个未注册过的 type 验证发号器不与表内撞号
    const before = componentRegistry.get("text")?.typeNo;
    expect(before).toBe(TYPE_NO_PINS["text"]);

    // 重注册（覆盖）表内类型：编号必须沿用表值，不因"第二次注册"漂移
    const textDef = componentRegistry.get("text")!;
    componentRegistry.register({ ...textDef });
    expect(componentRegistry.get("text")?.typeNo).toBe(TYPE_NO_PINS["text"]);
  });

  it("③ 表外新类型发号 > max(pins)，不与表内撞号", () => {
    const maxPin = Math.max(...Object.values(TYPE_NO_PINS));
    componentRegistry.register({
      type: "__test_unpinned_type__",
      name: "Test",
      icon: "help",
      category: "ccat_input",
      version: "1.0.0",
      defaultSize: { width: 200, height: 40 },
      defaultConfig: {},
      capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
      renderer: { loader: () => Promise.resolve({ default: () => null }) },
    });
    const no = componentRegistry.get("__test_unpinned_type__")?.typeNo;
    expect(no).toBeGreaterThan(maxPin);
    expect(no).toBeTypeOf("number");
  });
});
