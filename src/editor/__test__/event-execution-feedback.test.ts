import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// callApi 内部动态拉取这两个 store —— mock 掉避免 node 环境加载真实 store 链
vi.mock("../../store/websiteAuthStore", () => ({
  getWebsiteAuthState: () => ({ isAuthenticated: false, buildAuthHeaders: () => ({}) }),
}));
vi.mock("../../store/editorStore", () => ({
  useEditorStore: { getState: () => editorStoreState() },
}));

// 编辑器 store 形状可按用例覆写（默认显式 dynamic —— 既有用例不关心站点性质，
// 显式声明不走推断，不受场景内容影响）
let editorStoreState: () => Record<string, unknown> = () => ({
  apiConfig: { baseUrl: "", siteMode: "dynamic" },
  components: [],
  dataSources: [],
  views: [],
  globalComponents: [],
});
function setEditorStoreState(state: Record<string, unknown>) {
  editorStoreState = () => state;
}

import { EventBindingEngine } from "../events/EventBindingEngine";
import {
  clearExecutions,
  getExecutions,
  recordExecution,
  subscribeExecutions,
} from "../events/eventExecutionLog";
import type { EventBinding } from "../../types/editor";

/**
 * 事件执行反馈（P1-3）+ 编辑态动作执行缺口修复（P0-3）契约锁。
 *
 * P0-3 根因回顾：runActionStep 有 actionHandler 即 return，而 SceneEditorContext 的
 * handler 只有 5 个视觉类 case，callApi 等落 default 被当成组件属性写进 config ——
 * 「事件配了没效果」。修法：引擎 switch 提为 public runBuiltinAction，handler default 委托之。
 * 本测试用「镜像生产 handler」验证委托链真的通，且每步都有执行记录可查。
 */

interface FakeCtx {
  engine: EventBindingEngine;
  handlers: Map<string, (p: unknown) => void>;
  bridge: { updateComponent: ReturnType<typeof vi.fn> };
  orchestrator: { refreshBindingsForSource: ReturnType<typeof vi.fn> };
  visual: ReturnType<typeof vi.fn>;
}

function makeEngine(): FakeCtx {
  const engine = new EventBindingEngine();
  const handlers = new Map<string, (p: unknown) => void>();
  const fakeDispatcher = {
    on: (key: string, cb: (p: unknown) => void) => {
      handlers.set(key, cb);
      return () => handlers.delete(key);
    },
  };
  engine.setEventDispatcher(fakeDispatcher as never);
  const bridge = { updateComponent: vi.fn() };
  const orchestrator = { refreshBindingsForSource: vi.fn(async () => {}) };
  engine.setDataOrchestrator({ getBridge: () => bridge, ...orchestrator } as never);
  // 镜像 SceneEditorContext 的生产 handler：5 个视觉类动作 spy，其余委托内置执行器
  const visual = vi.fn();
  engine.setActionHandler((targetComponentId, action, params, payload) => {
    if (["highlight", "hide", "show", "setData", "navigateToScene"].includes(action)) {
      visual(targetComponentId, action, params);
      return;
    }
    engine.runBuiltinAction(targetComponentId, action, params, payload);
  });
  return { engine, handlers, bridge: bridge as FakeCtx["bridge"], orchestrator: orchestrator as FakeCtx["orchestrator"], visual };
}

function binding(overrides: Partial<EventBinding>): EventBinding {
  return {
    id: "b1",
    sourceComponentId: "c1",
    sourceEvent: "onClick",
    triggerSource: "interaction",
    enabled: true,
    ...overrides,
  } as EventBinding;
}

beforeEach(() => {
  clearExecutions();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("eventExecutionLog：环形日志", () => {
  test("record → 快照可读、序号单调", () => {
    recordExecution({ kind: "event", componentId: "c1", event: "onClick", status: "info" });
    recordExecution({ kind: "action", componentId: "c1", action: "hide", status: "ok" });
    const list = getExecutions();
    expect(list).toHaveLength(2);
    expect(list[0].kind).toBe("event");
    expect(list[1].action).toBe("hide");
    expect(list[1].seq).toBeGreaterThan(list[0].seq);
  });

  test("订阅即推快照；退订后不再收到", () => {
    const seen: number[] = [];
    const unsub = subscribeExecutions((l) => seen.push(l.length));
    expect(seen).toEqual([0]); // 订阅时立即推一份当前快照
    recordExecution({ kind: "action", componentId: "c1", action: "hide", status: "ok" });
    expect(seen).toEqual([0, 1]);
    unsub();
    recordExecution({ kind: "action", componentId: "c1", action: "hide", status: "ok" });
    expect(seen).toEqual([0, 1]);
  });

  test("容量上限 50，超出丢最旧（长时间编辑不无界增长）", () => {
    // seq 是模块级单调计数器（不清零），断言按相对值，不受同文件前序测试影响
    recordExecution({ kind: "action", componentId: "c1", action: "probe", status: "ok" });
    const probe = getExecutions()[getExecutions().length - 1];
    for (let i = 0; i < 60; i++) {
      recordExecution({ kind: "action", componentId: "c1", action: "hide", status: "ok" });
    }
    const list = getExecutions();
    expect(list).toHaveLength(50);
    expect(list[49].seq).toBe(probe.seq + 60);
    expect(list[0].seq).toBe(probe.seq + 11); // 最旧的 10 条已被挤出
  });

  test("clear 清空并通知订阅者", () => {
    recordExecution({ kind: "action", componentId: "c1", action: "hide", status: "ok" });
    let notified = -1;
    subscribeExecutions((l) => { notified = l.length; });
    clearExecutions();
    expect(getExecutions()).toHaveLength(0);
    expect(notified).toBe(0);
  });
});

describe("EventBindingEngine：事件到达即记录（哪怕没有绑定匹配）", () => {
  test("交互事件入引擎 → event 记录（回答「我点了到底有没有反应」）", () => {
    const { engine, handlers } = makeEngine();
    engine.registerBinding(binding({ actions: [] }));
    handlers.get("c1:onClick")!({ value: 1 });
    const first = getExecutions()[0];
    expect(first.kind).toBe("event");
    expect(first.componentId).toBe("c1");
    expect(first.event).toBe("onClick");
    expect(first.status).toBe("info");
  });

  test("通配符源事件同样记录", () => {
    const { engine, handlers } = makeEngine();
    engine.registerBinding(binding({ sourceComponentId: "*", actions: [] }));
    handlers.get("*:onClick")!({});
    expect(getExecutions()[0].kind).toBe("event");
  });
});

describe("P0-3：编辑态动作委托链（callApi 不再落 default 被写进 config）", () => {
  test("视觉类动作走 handler（画布实时效果），其余委托内置执行器", () => {
    const { engine, handlers, visual, bridge } = makeEngine();
    engine.registerBinding(
      binding({
        actions: [
          { targetComponentId: "c2", targetAction: "hide" },
          { targetComponentId: "c3", targetAction: "callApi", params: { url: "/api/x" } },
        ],
      }),
    );
    handlers.get("c1:onClick")!({});
    // hide 是 handler 自己的 case → visual spy 命中，不碰 bridge
    expect(visual).toHaveBeenCalledWith("c2", "hide", undefined);
    // callApi 被委托 → 不是 bridge.updateComponent（旧事故形态）
    expect(bridge.updateComponent).not.toHaveBeenCalledWith("c3", "callApi", expect.anything());
  });

  test("callApi 成功：真发请求 + 记 api ok（HTTP 200）", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => ({ ok: 1 }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const { engine, handlers } = makeEngine();
    engine.registerBinding(
      binding({ actions: [{ targetComponentId: "c2", targetAction: "callApi", params: { url: "/api/x" } }] }),
    );
    handlers.get("c1:onClick")!({});
    await vi.waitFor(() => {
      expect(getExecutions().some((e) => e.kind === "api" && e.status === "ok")).toBe(true);
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/x", expect.objectContaining({ method: "GET" }));
    const api = getExecutions().find((e) => e.kind === "api")!;
    expect(api.message).toBe("HTTP 200");
  });

  test("callApi 失败：记 api error（HTTP 状态）", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 500, statusText: "ERR", headers: { get: () => "" }, json: async () => ({}) })),
    );
    const { engine, handlers } = makeEngine();
    engine.registerBinding(
      binding({ actions: [{ targetComponentId: "c2", targetAction: "callApi", params: { url: "/api/x" } }] }),
    );
    handlers.get("c1:onClick")!({});
    await vi.waitFor(() => {
      expect(getExecutions().some((e) => e.kind === "api" && e.status === "error")).toBe(true);
    });
    expect(getExecutions().find((e) => e.kind === "api")!.message).toBe("HTTP 500");
  });

  test("callApi 缺 url：同步记 error 且不发请求（不再静默 break）", () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => "" }, json: async () => ({}) }));
    vi.stubGlobal("fetch", fetchMock);
    const { engine, handlers } = makeEngine();
    engine.registerBinding(
      binding({ actions: [{ targetComponentId: "c2", targetAction: "callApi", params: {} }] }),
    );
    handlers.get("c1:onClick")!({});
    const api = getExecutions().find((e) => e.kind === "api")!;
    expect(api.status).toBe("error");
    expect(api.message).toContain("url");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("callApi × 静态站：不发请求，降级告警与发布产物同口径（三端同步锁）", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, headers: { get: () => "" }, json: async () => ({}) }));
    vi.stubGlobal("fetch", fetchMock);
    setEditorStoreState({
      apiConfig: { baseUrl: "", siteMode: "static" },
      components: [],
      dataSources: [],
      views: [],
      globalComponents: [],
    });
    const { engine, handlers } = makeEngine();
    engine.registerBinding(
      binding({ actions: [{ targetComponentId: "c2", targetAction: "callApi", params: { url: "/api/x" } }] }),
    );
    handlers.get("c1:onClick")!({});
    // 站点性质闸门在 callApi 的异步分支内（authStore/editorStore 动态 import 之后）
    await vi.waitFor(() => {
      expect(getExecutions().some((e) => e.kind === "api")).toBe(true);
    });
    const api = getExecutions().find((e) => e.kind === "api")!;
    // 与产物 events.ts 降级告警同一句式（parity 锚点）
    expect(api.message).toContain("callApi skipped: siteMode=static");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("callApi × auto 推断：场景含 API 数据源 → 推断 dynamic，照常发请求（不误伤）", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      json: async () => ({ ok: 1 }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    setEditorStoreState({
      apiConfig: { baseUrl: "" },
      components: [{ id: "m1", type: "metric", config: { dataMode: "api", dataSourceId: "ds1" } }],
      dataSources: [{ id: "ds1", dataMode: "api", apiPath: "/x" }],
      views: [],
      globalComponents: [],
    });
    const { engine, handlers } = makeEngine();
    engine.registerBinding(
      binding({ actions: [{ targetComponentId: "c2", targetAction: "callApi", params: { url: "/api/x" } }] }),
    );
    handlers.get("c1:onClick")!({});
    await vi.waitFor(() => {
      expect(getExecutions().some((e) => e.kind === "api" && e.status === "ok")).toBe(true);
    });
    expect(fetchMock).toHaveBeenCalled();
  });

  test("executeScript 抛错：记 action error（脚本错误不再只进 console）", () => {
    const { engine, handlers } = makeEngine();
    engine.registerBinding(
      binding({
        actions: [{ targetComponentId: "c2", targetAction: "executeScript", params: { script: "throw new Error('boom')" } }],
      }),
    );
    handlers.get("c1:onClick")!({});
    const rec = getExecutions().find((e) => e.action === "executeScript")!;
    expect(rec.status).toBe("error");
    expect(rec.message).toBe("boom");
  });

  test("未知自定义动作：仍走 bridge 属性通道（发布端同口径兜底）+ 记 ok", () => {
    const { engine, handlers, bridge } = makeEngine();
    engine.registerBinding(
      binding({ actions: [{ targetComponentId: "c2", targetAction: "someCustom", params: { v: 1 } }] }),
    );
    handlers.get("c1:onClick")!({});
    expect(bridge.updateComponent).toHaveBeenCalledWith("c2", "someCustom", { v: 1 });
    expect(getExecutions().some((e) => e.action === "someCustom" && e.status === "ok")).toBe(true);
  });
});

describe("契约锁：SceneEditorContext handler default 委托内置执行器", () => {
  test("default 分支调 runBuiltinAction（带上 payload，executeScript 要用）", () => {
    const src = readFileSync(join(process.cwd(), "src/editor/context/SceneEditorContext.tsx"), "utf8");
    expect(src).toContain("runBuiltinAction(targetComponentId, action, params, payload)");
    // 旧事故形态：default 直接把动作名当组件属性写进 config —— 不许回来
    expect(src).not.toContain("updateComponent(targetComponentId, action, params ?? true)");
  });
});
