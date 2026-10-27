/**
 * MapEditor 行状态机契约（2026-10-16 修「点击添加项无效」）
 *
 * bug 根因：旧 MapEditor 完全受控（rows 每 render 从 value 派生）+ emit 用 `if (r.key)`
 * 丢空键行 → 点添加项 emit `{}` → config 写回 → toRows({}) 回落一行空行 → 新行被
 * 自己的 round-trip 吃掉。本文件锁新状态机（本地行 + 回声抑制）的完整契约。
 *
 * 环境说明：vitest=node 无 jsdom → 交互用「状态机直测 + 端到端 round-trip 模拟」
 * （模拟组件的 value/onChange/useEffect 回环），组件本身用 renderToStaticMarkup 冒烟。
 */
import { describe, test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MapEditor } from "../components/MapEditor";
import {
  initMapEditorState,
  mapEditorReduce,
  normalizeToObject,
  rowsToObject,
  stableKey,
  syncExternalValue,
  toRows,
  type MapEditorState,
} from "../components/mapEditorRows";

describe("mapEditorRows 纯函数", () => {
  test("toRows：null/undefined/空对象/空串 → 一行空行（UI 恒有可编辑行）", () => {
    expect(toRows(undefined)).toEqual([{ key: "", value: "" }]);
    expect(toRows(null)).toEqual([{ key: "", value: "" }]);
    expect(toRows({})).toEqual([{ key: "", value: "" }]);
    expect(toRows("")).toEqual([{ key: "", value: "" }]);
    expect(toRows("   ")).toEqual([{ key: "", value: "" }]);
  });

  test("toRows：对象 / JSON 字符串 / 非法 JSON", () => {
    expect(toRows({ "X-Token": "abc", "X-Org": "demo" })).toEqual([
      { key: "X-Token", value: "abc" },
      { key: "X-Org", value: "demo" },
    ]);
    expect(toRows('{"A":"b"}')).toEqual([{ key: "A", value: "b" }]);
    expect(toRows("not-json")).toEqual([{ key: "", value: "" }]);
    expect(toRows({ a: null })).toEqual([{ key: "a", value: "" }]); // null 值 → 空串
  });

  test("rowsToObject：空键行丢弃、保序", () => {
    expect(rowsToObject([{ key: "X", value: "1" }, { key: "", value: "ignored" }])).toEqual({ X: "1" });
    expect(rowsToObject([{ key: "", value: "" }])).toEqual({});
  });

  test("stableKey：undefined 与 {} 归一后相等（回声判据的基石）", () => {
    expect(stableKey(undefined)).toBe(stableKey({}));
    expect(stableKey(null)).toBe(stableKey({}));
    expect(stableKey('{"A":"b"}')).toBe(stableKey({ A: "b" }));
    expect(stableKey("garbage")).toBe(stableKey({}));
    expect(stableKey({ a: 1, b: 2 })).not.toBe(stableKey({ b: 2, a: 1 })); // 排序敏感 → 外部换序能识别
  });

  test("normalizeToObject：值统一转字符串", () => {
    expect(normalizeToObject({ a: 1, b: null })).toEqual({ a: "1", b: "" });
    expect(normalizeToObject('{"a":"b"}')).toEqual({ a: "b" });
  });
});

describe("行操作状态机（修复核心：本地行不被 emit 过滤吃掉）", () => {
  test("回归：空态点添加项 → 2 行（旧受控实现 round-trip 后塌回 1 行 = 点击无效）", () => {
    const s0 = initMapEditorState(undefined);
    expect(s0.rows).toHaveLength(1);
    const s1 = mapEditorReduce(s0, { type: "add" });
    expect(s1.rows).toHaveLength(2);
    // 旧实现复现：emit 丢空行 → toRows 回落
    expect(toRows(rowsToObject(s1.rows))).toHaveLength(1);
  });

  test("有值行 + 添加项：emit 只带已填键，本地保留空行", () => {
    let s = initMapEditorState({ "X-Token": "abc" });
    s = mapEditorReduce(s, { type: "add" });
    expect(s.rows).toEqual([{ key: "X-Token", value: "abc" }, { key: "", value: "" }]);
    expect(rowsToObject(s.rows)).toEqual({ "X-Token": "abc" });
  });

  test("连续添加项累积多行", () => {
    let s = initMapEditorState(undefined);
    s = mapEditorReduce(s, { type: "add" });
    s = mapEditorReduce(s, { type: "add" });
    expect(s.rows).toHaveLength(3);
  });

  test("setRow 改键/改值", () => {
    let s = initMapEditorState(undefined);
    s = mapEditorReduce(s, { type: "setRow", index: 0, patch: { key: "X-Token" } });
    s = mapEditorReduce(s, { type: "setRow", index: 0, patch: { value: "abc" } });
    expect(s.rows).toEqual([{ key: "X-Token", value: "abc" }]);
    expect(rowsToObject(s.rows)).toEqual({ "X-Token": "abc" });
  });

  test("remove：删中间行；仅剩一行时清空而非消失", () => {
    let s = initMapEditorState({ a: "1", b: "2" });
    s = mapEditorReduce(s, { type: "remove", index: 0 });
    expect(s.rows).toEqual([{ key: "b", value: "2" }]);
    s = mapEditorReduce(s, { type: "remove", index: 0 });
    expect(s.rows).toEqual([{ key: "", value: "" }]);
  });
});

describe("外部同步（回声抑制）", () => {
  test("回声不重同步：自己 emit 的 value 回来 → 本地行原样保留（空行存活）", () => {
    let s = initMapEditorState(undefined);
    s = mapEditorReduce(s, { type: "add" }); // emit {} → lastEmitted="{}"
    const after = syncExternalValue(s, {}); // config 回显 {}
    expect(after).toBe(s); // 同引用 → React bail out，行数不掉
    expect(after.rows).toHaveLength(2);
  });

  test("外部真变化才重同步：别处改 config → 行重置为新值", () => {
    let s = initMapEditorState(undefined);
    s = mapEditorReduce(s, { type: "add" });
    const after = syncExternalValue(s, { "X-Token": "abc" });
    expect(after.rows).toEqual([{ key: "X-Token", value: "abc" }]);
  });

  test("外部清空 → 回落一行空行", () => {
    const s = initMapEditorState({ a: "1" });
    const after = syncExternalValue(s, undefined);
    expect(after.rows).toEqual([{ key: "", value: "" }]);
  });

  test("外部 JSON 字符串 → 正常解析同步", () => {
    const s = initMapEditorState(undefined);
    const after = syncExternalValue(s, '{"A":"b"}');
    expect(after.rows).toEqual([{ key: "A", value: "b" }]);
  });
});

describe("端到端 round-trip 模拟（复刻组件 value/onChange/useEffect 回环）", () => {
  /** 模拟受控组件：onChange 写 config，effect 跑 syncExternalValue */
  const mount = (initial: unknown) => {
    let value: unknown = initial;
    let state: MapEditorState = initMapEditorState(value);
    const onChange = (v: Record<string, string>) => { value = v; };
    const commit = (action: Parameters<typeof mapEditorReduce>[1]) => {
      state = mapEditorReduce(state, action);
      onChange(rowsToObject(state.rows));
    };
    const rerender = () => { state = syncExternalValue(state, value); };
    return { commit, rerender, get rows() { return state.rows; }, get value() { return value; } };
  };

  test("完整流程：添加项 → 逐行填写 → 回显不掉行 → 外部重置", () => {
    const ed = mount(undefined);
    ed.commit({ type: "add" });                    // 首行空态点添加项
    ed.rerender();
    expect(ed.rows).toHaveLength(2);               // 关键断言：旧实现此处塌回 1

    ed.commit({ type: "setRow", index: 0, patch: { key: "X-Token" } });
    ed.commit({ type: "setRow", index: 0, patch: { value: "abc" } });
    ed.rerender();
    expect(ed.value).toEqual({ "X-Token": "abc" });
    expect(ed.rows).toHaveLength(2);               // 第二空行仍在

    ed.commit({ type: "setRow", index: 1, patch: { key: "X-Org" } });
    ed.commit({ type: "setRow", index: 1, patch: { value: "demo" } });
    ed.rerender();
    expect(ed.value).toEqual({ "X-Token": "abc", "X-Org": "demo" });

    ed.commit({ type: "add" });                    // 再点添加项（第三行空）
    ed.rerender();
    expect(ed.rows).toHaveLength(3);               // 旧实现此处塌回 2
    expect(ed.value).toEqual({ "X-Token": "abc", "X-Org": "demo" }); // 空行不进 config

    ed.commit({ type: "remove", index: 2 });       // 删掉空行
    ed.rerender();
    expect(ed.rows).toHaveLength(2);
  });

  test("值先行（空键行先打值）不回被清：回声抑制保护本地输入", () => {
    const ed = mount(undefined);
    ed.commit({ type: "setRow", index: 0, patch: { value: "abc" } }); // key 还空着
    ed.rerender();
    expect(ed.rows).toEqual([{ key: "", value: "abc" }]);            // 输入不丢
    expect(ed.value).toEqual({});                                    // 空键不进 config
    ed.commit({ type: "setRow", index: 0, patch: { key: "X-Token" } });
    ed.rerender();
    expect(ed.value).toEqual({ "X-Token": "abc" });
  });
});

describe("MapEditor 组件 SSR 冒烟（renderToStaticMarkup）", () => {
  test("对象值渲染出对应输入框（键+值）", () => {
    const html = renderToStaticMarkup(
      <MapEditor value={{ "X-Token": "abc" }} onChange={() => {}} />,
    );
    expect(html).toContain('value="X-Token"');
    expect(html).toContain('value="abc"');
    expect(html).toContain("添加项");
  });

  test("空值渲染一行空框 + 占位符", () => {
    const html = renderToStaticMarkup(<MapEditor value={undefined} onChange={() => {}} />);
    expect(html).toContain('placeholder="字段名"');
    expect(html).toContain("添加项");
  });

  test("label / 自定义占位符透传", () => {
    const html = renderToStaticMarkup(
      <MapEditor value={{}} onChange={() => {}} label="请求头（键值对）" keyPlaceholder="Header 名" />,
    );
    expect(html).toContain("请求头（键值对）");
    expect(html).toContain('placeholder="Header 名"');
  });
});
