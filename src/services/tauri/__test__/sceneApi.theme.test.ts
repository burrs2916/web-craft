import { describe, it, expect, vi } from "vitest";

// sceneApi 的 invoke 依赖 Tauri 运行时，纯函数往返测试只需隔离模块加载
vi.mock("../invoke", () => ({ invoke: vi.fn() }));

import { __test } from "../sceneApi";
import { createDefaultApiConfig } from "../../../types/scene";

/**
 * v20 场景全局字段持久化往返锁（账本第二十六轮）
 *
 * 锁三件事：
 * 1. theme/apiConfig/dataSources 写入 → JSON 列 → 回读深等于原值（诉求 3 的
 *    "绑定项目→反推导入"要把主题带进库、下次会话原样拿回来）；
 * 2. 老行（无三列）回读 = undefined，SceneDSL 不落键 → 序列化/产物字节零变；
 * 3. 脏列容错：坏 JSON / 残破 theme 结构 → undefined，绝不抛异常拖垮整个列表。
 */

function basePersisted(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1",
    name: "S",
    coordinateSystem: "",
    camera: "{}",
    layers: "[]",
    bindings: "[]",
    layout: "[]",
    tags: "[]",
    status: "draft",
    metadata: "{}",
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  } as any;
}

const THEME = {
  scheme: "light",
  brand: { primary: "#2f6bf6", primaryHover: "#4a80f8", primaryActive: "#2557c9", onPrimary: "#fff", secondary: "#f5f7fb", accent: "#f59e0b", link: "#2f6bf6" },
  surface: { background: "#fff", surface: "#fff", surfaceAlt: "#f6f8fb", border: "#e5e9f0", borderStrong: "#c9d2e0" },
  text: { heading: "#101828", body: "#344054", muted: "#667085", inverse: "#fff" },
  shape: { radiusSm: 4, radiusMd: 8, radiusLg: 12, radiusPill: 999, shadow1: "0 1px 2px rgba(0,0,0,.06)", shadow2: "0 2px 8px rgba(0,0,0,.08)", shadow3: "0 8px 24px rgba(0,0,0,.12)", space: [4, 8] },
  type: { fontSans: "'Inter', sans-serif", fontDisplay: "'Inter', sans-serif", fontSize: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36, "5xl": 48 }, lineHeightTight: 1.2, lineHeightNormal: 1.5, lineHeightRelaxed: 1.7 },
};

describe("v20 持久化往返", () => {
  it("theme/apiConfig/dataSources 写入列为 JSON、回读深等于原值", () => {
    const scene = {
      id: "s1", name: "S", tags: [], status: "draft" as const, metadata: {},
      createdAt: 1, updatedAt: 1,
      theme: THEME as any,
      apiConfig: createDefaultApiConfig(),
      dataSources: [{ id: "ds1", name: "来源", dataMode: "static" as const, staticData: [], authEnabled: null }],
    };
    const persisted = __test.toPersistedScene(scene as any);
    expect(typeof persisted.theme).toBe("string");
    expect(typeof persisted.apiConfig).toBe("string");
    expect(typeof persisted.dataSources).toBe("string");
    const back = __test.toSceneDSL(persisted as any);
    expect(back.theme).toEqual(THEME);
    expect(back.apiConfig).toEqual(createDefaultApiConfig());
    expect(back.dataSources).toHaveLength(1);
  });

  it("无主题场景：三列不落（undefined），老行回读全缺省不落键", () => {
    const persisted = __test.toPersistedScene({
      id: "s1", name: "S", tags: [], status: "draft", metadata: {}, createdAt: 1, updatedAt: 1,
    } as any);
    expect(persisted.theme).toBeUndefined();
    const legacy = __test.toSceneDSL(basePersisted());
    expect(legacy.theme).toBeUndefined();
    expect(legacy.apiConfig).toBeUndefined();
    expect(legacy.dataSources).toBeUndefined();
    expect("theme" in legacy).toBe(true); // 显式 undefined 键存在但 JSON.stringify 落盘时自然丢弃
  });

  it("脏列容错：坏 JSON 与残破 theme 结构都回落缺省，不抛异常", () => {
    const broken = __test.toSceneDSL(basePersisted({ theme: "{not json", apiConfig: "{bad", dataSources: "[oops" }));
    expect(broken.theme).toBeUndefined();
    expect(broken.apiConfig).toBeUndefined();
    expect(broken.dataSources).toBeUndefined();
    // 合法 JSON 但结构残破（scheme 脏值）→ isSceneTheme 拦截
    const evil = __test.toSceneDSL(basePersisted({ theme: JSON.stringify({ ...THEME, scheme: "neon" }) }));
    expect(evil.theme).toBeUndefined();
  });
});

/**
 * v24 站点级事件定义持久化往返：
 * 「先定义、再绑定」——定义（SceneDSL.eventDefinitions，网站级）经 JSON 列落库回读，
 * 组件实例上的绑定（EventBinding.definitionId）必须原样保留，关联不断；
 * 老场景（无定义/无列/坏 JSON）一律回落缺省，不抛异常。
 */
describe("v24 事件定义持久化往返", () => {
  const DEFS = [
    {
      id: "evt_def_1",
      name: "打开详情",
      triggerSource: "interaction" as const,
      sourceEvent: "onClick",
      actions: [
        { targetComponentId: "c2", targetAction: "openModal", params: { modalId: "m1" } },
      ],
    },
  ];

  it("eventDefinitions 写入 JSON 列、回读深等于原值", () => {
    const scene = {
      id: "s1", name: "S", tags: [], status: "draft" as const, metadata: {},
      createdAt: 1, updatedAt: 1,
      eventDefinitions: DEFS,
    };
    const persisted = __test.toPersistedScene(scene as any);
    expect(typeof persisted.eventDefinitions).toBe("string");
    const back = __test.toSceneDSL(persisted as any);
    expect(back.eventDefinitions).toEqual(DEFS);
  });

  it("无事件定义：不落列；老行回读缺省；坏 JSON 容错", () => {
    const persisted = __test.toPersistedScene({
      id: "s1", name: "S", tags: [], status: "draft", metadata: {}, createdAt: 1, updatedAt: 1,
    } as any);
    expect(persisted.eventDefinitions).toBeUndefined();
    expect(__test.toSceneDSL(basePersisted()).eventDefinitions).toBeUndefined();
    expect(__test.toSceneDSL(basePersisted({ eventDefinitions: "[oops" })).eventDefinitions).toBeUndefined();
  });

  it("定义与实例绑定的 definitionId 同程往返，关联不断", () => {
    const binding = {
      id: "b1",
      definitionId: "evt_def_1",
      sourceComponentId: "c1",
      sourceEvent: "onClick",
      targetComponentId: "c2",
      targetAction: "openModal",
    };
    const views = [
      { id: "v1", name: "首页", components: [], layers: [], eventBindings: [binding] },
    ];
    const persisted = __test.toPersistedScene({
      id: "s1", name: "S", tags: [], status: "draft", metadata: {},
      createdAt: 1, updatedAt: 1,
      views,
      eventDefinitions: [{ id: "evt_def_1", name: "打开详情" }],
    } as any);
    const back = __test.toSceneDSL(persisted as any);
    expect(back.views?.[0]?.eventBindings?.[0]?.definitionId).toBe("evt_def_1");
    expect(back.eventDefinitions?.[0]?.id).toBe("evt_def_1");
  });
});
