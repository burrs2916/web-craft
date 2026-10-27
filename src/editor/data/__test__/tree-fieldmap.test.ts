import { describe, test, expect } from "vitest";
import { normalizeTreePayload, buildTreeFieldMap } from "../tableData/tree";

/**
 * 树字段映射（apiLabelField / apiValueField / apiChildrenField / apiLeafField）契约锁：
 * 后端返回字段名 ≠ 规范键时按映射解映射，否则回落别名兼容（零影响）。
 */
describe("树字段映射 · normalizeTreePayload", () => {
  test("① 无映射 → 别名兼容（label|title|text|name、children|nodes|items）", () => {
    const out = normalizeTreePayload([{ title: "A", items: [{ name: "B" }] }]);
    expect(out[0].label).toBe("A");
    expect(out[0].children?.[0].label).toBe("B");
  });

  test("② 字段映射：后端返回 name/subItems/leaf → 规范键", () => {
    const data = [{ name: "根", subItems: [{ name: "子", leaf: true }] }];
    const fmap = buildTreeFieldMap({
      apiLabelField: "name",
      apiChildrenField: "subItems",
      apiLeafField: "leaf",
    });
    const out = normalizeTreePayload(data, fmap);
    expect(out[0].label).toBe("根");
    expect(out[0].children?.[0].label).toBe("子");
    expect(out[0].children?.[0].isLeaf).toBe(true);
  });

  test("③ 映射键优先于别名（同条数据同时存在 label 与映射键）", () => {
    const data = [{ label: "旧", name: "新" }];
    const fmap = buildTreeFieldMap({ apiLabelField: "name" });
    expect(normalizeTreePayload(data, fmap)[0].label).toBe("新");
  });

  test("④ 全空映射 → buildTreeFieldMap 返回 undefined，回落别名（零影响）", () => {
    const fmap = buildTreeFieldMap({});
    expect(fmap).toBeUndefined();
    expect(normalizeTreePayload([{ label: "X" }], fmap)[0].label).toBe("X");
  });

  test("⑤ value 字段映射：apiValueField 优先于 rec.value", () => {
    const data = [{ label: "A", id: "K1" }];
    const fmap = buildTreeFieldMap({ apiLabelField: "label", apiValueField: "id" });
    expect(normalizeTreePayload(data, fmap)[0].value).toBe("K1");
  });

  test("⑥ 业务字段原样保留（树形表格按任意列字段取值依赖此）", () => {
    const out = normalizeTreePayload([{ label: "A", size: 10, meta: { k: 1 } }]);
    expect(out[0].size).toBe(10);
    expect((out[0] as Record<string, unknown>).meta).toEqual({ k: 1 });
  });

  test("⑦ 无标签节点被丢弃（与旧双端实现一致）", () => {
    const out = normalizeTreePayload([{ foo: "bar" }]);
    expect(out.length).toBe(0);
  });
});
