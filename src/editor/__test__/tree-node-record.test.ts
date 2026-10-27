import { describe, expect, test, vi } from "vitest";

// callApi 内部动态拉取这两个 store —— mock 掉避免 node 环境加载真实 store 链
vi.mock("../../store/websiteAuthStore", () => ({
  getWebsiteAuthState: () => ({ isAuthenticated: false, buildAuthHeaders: () => ({}) }),
}));
vi.mock("../../store/editorStore", () => ({
  useEditorStore: { getState: () => ({ apiConfig: { baseUrl: "" } }) },
}));

import { EventBindingEngine } from "../events/EventBindingEngine";
import { nodeClickRecord, type TreeNodeModel } from "../data/tableData";
import type { EventBinding } from "../../types/editor";

/**
 * P3（2026-10-21）契约锁：node-click 载荷补 record + 事件占位符 {{label}}/{{key}} 通道。
 *
 *  - nodeClickRecord：节点业务字段浅拷贝（剔除 children）—— 编辑端 detail.record 与
 *    发布端 data-record 烘焙的唯一语义真源；
 *  - 引擎占位符：node-click detail 携带 label/key → params 里 {{label}}/{{key}} 替换
 *    （与发布端 scaffold/events.ts#execAction 同口径，两侧必须同步）；
 *  - 零回归：无 label/key 的载荷 params 原样透传；{{value}} 老通道行为不变。
 */

describe("nodeClickRecord（数据层唯一语义真源）", () => {
  test("保留业务字段与元字段、剔除 children（浅拷贝不递归）", () => {
    const node: TreeNodeModel = {
      label: "src", value: "v1", href: "#sec", linkType: "anchor", size: 1024,
      children: [{ label: "a.ts" }],
    } as TreeNodeModel;
    const rec = nodeClickRecord(node);
    expect(rec).toEqual({ label: "src", value: "v1", href: "#sec", linkType: "anchor", size: 1024 });
    expect("children" in rec, "children 不进 record（结构不是数据）").toBe(false);
    // 浅拷贝：改 record 不影响原节点
    rec.size = 0;
    expect(node.size).toBe(1024);
  });
});

/* ── 引擎 {{label}}/{{key}} 通道（镜像 event-execution-feedback 测试的 harness）── */

function makeEngine() {
  const engine = new EventBindingEngine();
  const handlers = new Map<string, (p: unknown) => void>();
  engine.setEventDispatcher({
    on: (key: string, cb: (p: unknown) => void) => {
      handlers.set(key, cb);
      return () => handlers.delete(key);
    },
  } as never);
  engine.setDataOrchestrator({
    getBridge: () => ({ updateComponent: vi.fn() }),
    refreshBindingsForSource: vi.fn(async () => {}),
  } as never);
  const seen: Array<{ action: string; params: Record<string, unknown> }> = [];
  engine.setActionHandler((_cid: string, action: string, params: Record<string, unknown> | undefined) => {
    seen.push({ action, params: params ?? {} });
  });
  return { engine, handlers, seen };
}

function binding(overrides: Partial<EventBinding>): EventBinding {
  return {
    id: "b1", sourceComponentId: "c1", sourceEvent: "node-click",
    triggerSource: "interaction", enabled: true,
    ...overrides,
  } as EventBinding;
}

const NODE_BINDING = binding({
  actions: [{
    targetComponentId: "c2", targetAction: "setData",
    params: { text: "{{label}}#{{key}}", size: "{{value}}" },
  }],
});

describe("EventBindingEngine：{{label}}/{{key}} 占位符通道（P3）", () => {
  test("node-click detail 携带 label/key/value → 三通道各自替换", () => {
    const { engine, handlers, seen } = makeEngine();
    engine.registerBinding(NODE_BINDING);
    handlers.get("c1:node-click")!({
      detail: { label: "节点A", key: "0-1", value: "v1", record: { size: 10 } },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0].params.text, "{{label}}/{{key}} 应替换").toBe("节点A#0-1");
    expect(seen[0].params.size, "{{value}} 老通道行为不变").toBe("v1");
  });

  test("payload 即 detail（无 .detail 包裹）时同样注入", () => {
    const { engine, handlers, seen } = makeEngine();
    engine.registerBinding(binding({
      actions: [{ targetComponentId: "c2", targetAction: "setData", params: { text: "{{label}}/{{key}}" } }],
    }));
    handlers.get("c1:node-click")!({ label: "直接载荷", key: "2" });
    expect(seen[0].params.text).toBe("直接载荷/2");
  });

  test("零回归：无 label/key 的载荷 → params 原样透传（占位符保留字面量）", () => {
    const { engine, handlers, seen } = makeEngine();
    engine.registerBinding(NODE_BINDING);
    handlers.get("c1:node-click")!({ detail: { value: 5 } });
    expect(seen[0].params.text, "无 label/key 不注入").toBe("{{label}}#{{key}}");
    expect(seen[0].params.size, "{{value}} 照常注入").toBe(5);
  });

  test("record 在载荷上原样透传（条件表达式/callApi body 自行取用）", () => {
    const { engine, handlers } = makeEngine();
    engine.registerBinding(NODE_BINDING);
    const payload = { detail: { label: "L", key: "K", record: { size: 42 } } };
    handlers.get("c1:node-click")!(payload);
    expect((payload as { detail: { record: unknown } }).detail.record).toEqual({ size: 42 });
  });
});
