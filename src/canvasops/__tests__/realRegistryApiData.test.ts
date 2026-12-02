/**
 * 刀 73 · 全局 API / 数据源在**真 store** 上的往返账（第七十一轮）
 *
 * 取刀理由（接手卡 §6.3 第一候选）：反推作业里 `api_set`+`datasource_add` 是"接口与数据联动"
 * 那一格的唯一入口（kickoffBrief 明写），而历轮锁的全是**假 ctx 上的语义**（executor.test.ts）。
 * 真世界上有四个人在消费这两份数据：画布解析唯一入口（editor/data/boundData.ts）、
 * 产物 codegen（codegen/engine.ts:119 把 scene.dataSources 铺成 ctx.globalDataSources、
 * scaffold/globalConfig.ts 把 apiConfig 注成 window.__WC_*）、自动保存拼法
 * （SceneEditor.tsx:173-174 与 theme 不同，apiConfig/dataSources 是**直接带**的）、
 * 检查点恢复（restore.ts:46-47）。本文件把这条链从"回包"一路锁到"重开"。
 *
 * 本轮改动（全部在 canvas_ops 回包面，共用层零改动）：
 *   ① api_set：写成功必带 undo-uncovered；写 defaultHeaders 必带 headers-merge-only；
 *   ② datasource_add/update/remove：写成功必带 undo-uncovered；update 后终态"api 无地址"
 *      当场点名 api-endpoint-empty（闸门只卡新建是既有语义，人手面板也允许半成品，不改拒绝面）。
 *
 * 分层：
 *   T1 往返同账：回包说的 apiConfig/dataSource 必须就是真 store 里的，且置脏；
 *   T2 生效面：真消费者（画布唯一解析入口 + generateHTML 产物）拿得到 AI 写的值；
 *   T3 重开账：按 SceneEditor 的保存拼法落库 → 回读 → 回放载入，账不许变；
 *   T4 【现状登记】撤销账与两处"假可撤"：请求头删不掉（幽灵）、检查点对请求头只撤得回一半。
 */
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../../services/tauri/invoke", () => ({ invoke: vi.fn() }));

import { executeCanvasOps, type CanvasOpsReply } from "../executor";
import { buildCtx } from "../realCtx";
import { captureSnapshot, applySnapshotToStore } from "../restore";
import { componentRegistry, registerBuiltinComponents } from "../../editor/registry";
import { useEditorStore } from "../../store/editorStore";
import { useDirtyStore } from "../../store/editorStore/dirtyStore";
import { boundSourceFromList, resolveIsApiActive } from "../../editor/data/boundData";
import { generateHTML } from "../../codegen/engine";
import { initBuiltinCodegens } from "../../codegen/components";
import { __test } from "../../services/tauri/sceneApi";
import type { LayerNode } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";

const SCENE_ID = "scene-reverse-apidata";
const BASE_URL = "https://api.reverse.test";

function run(action: string, args: Record<string, unknown> = {}): CanvasOpsReply {
  const res = executeCanvasOps(
    { requestId: `ad-${action}-${Math.random().toString(36).slice(2, 6)}`, action, args },
    buildCtx({ sceneId: SCENE_ID, sceneName: "API/数据源往返 e2e" }),
  );
  return res as unknown as CanvasOpsReply;
}

const data = (r: CanvasOpsReply) => (r.data ?? {}) as Record<string, any>;
const codes = (r: CanvasOpsReply) => ((data(r).warnings ?? []) as Array<{ code: string }>).map((w) => w.code);
const details = (r: CanvasOpsReply) => ((data(r).warnings ?? []) as Array<{ code: string; detail: string }>);
const st = () => useEditorStore.getState();

/** 与主题账同一个干净场景夹具：apiConfig 回缺省、数据源清空、历史栈归零 */
function freshScene() {
  const rootLayer: LayerNode = {
    id: "L-default",
    name: "默认层",
    type: "default",
    parentId: null,
    children: [],
    order: 0,
    visible: true,
    locked: false,
    opacity: 1,
    isDefault: true,
  } as unknown as LayerNode;
  st().clearScene();
  st().loadScene([], [rootLayer]);
  if (!(st().views ?? []).length) st().addView("首页");
  st().clearScene();
  st().loadScene([], [rootLayer]);
}

/** 与 SceneEditor 保存时同一份拼法（SceneEditor.tsx:164-176）—— 拼错一步就是自造场景 */
function assembleSceneDSL(): SceneDSL {
  const s = st();
  const { views, globalComponents } = s.exportSceneWithViews();
  return {
    id: SCENE_ID,
    name: "API/数据源往返 e2e",
    status: "draft",
    views,
    globalComponents,
    canvasConfig: s.canvasConfig,
    theme: s.theme ?? undefined,
    apiConfig: s.apiConfig,
    dataSources: s.dataSources,
  } as unknown as SceneDSL;
}

beforeAll(() => {
  if (componentRegistry.getAll().length === 0) registerBuiltinComponents();
  initBuiltinCodegens();
});

describe("刀 73 · T1 往返同账 —— 回包说的必须就是真 store 里的", () => {
  it("api_set 整包：data.apiConfig 深等于 store，AI 真值不被缺省顶掉，且置脏（自动保存会带走）", () => {
    freshScene();
    const r = run("api_set", { api: { baseUrl: BASE_URL, timeout: 7000, authEnabled: true } });
    expect(r.ok, r.error).toBe(true);
    const stored = st().apiConfig as unknown as Record<string, any>;
    expect(data(r).apiConfig).toEqual(stored); // 回包与真 store 逐键同值
    expect(stored.baseUrl).toBe(BASE_URL);
    expect(stored.timeout).toBe(7000);
    expect(stored.authEnabled).toBe(true);
    expect(stored.siteMode, "没提的键保留缺省（合并语义对本家键是逐键写）").toBe("auto");
    expect(useDirtyStore.getState().isDirty, "apiConfig 写入没置脏 = 落不了库").toBe(true);
  });

  it("全被拒的包 = 零写入 + 不占历史格 + no-op 点名；api_get/overview 回读与 store 同账", () => {
    freshScene();
    const histBefore = st().history.length;
    const r = run("api_set", { api: { apiKey: "secret", timeout: -1 } });
    expect(r.ok, r.error).toBe(true);
    expect(codes(r)).toContain("no-op");
    expect(st().history.length, "什么都没改还推了一格历史 ⇒ 用户 Ctrl+Z 空按").toBe(histBefore);
    run("api_set", { api: { baseUrl: BASE_URL } });
    const g = run("api_get");
    expect(data(g).apiConfig).toEqual(st().apiConfig);
    const ov = run("overview");
    expect(data(ov).scene.apiBaseUrl).toBe(BASE_URL);
    expect(data(ov).scene.dataSourceCount).toBe((st().dataSources ?? []).length);
  });

  it("datasource_add：data.dataSource 深等于 store 行（含缺省补全），列表同账，置脏", () => {
    freshScene();
    const r = run("datasource_add", { name: "商品列表", dataMode: "static", staticData: [{ t: 1 }, { t: 2 }] });
    expect(r.ok, r.error).toBe(true);
    const row = (st().dataSources ?? []).find((d) => d.id === data(r).dataSource.id);
    expect(data(r).dataSource, "回包与真 store 行不同账 = 第二本假账").toEqual(row);
    expect(data(r).dataSources).toEqual(st().dataSources);
    expect(row!.staticData).toEqual([{ t: 1 }, { t: 2 }]);
    expect(row!.authEnabled, "缺省字段由 store 补齐并原样出现在回包里").toBeNull();
    expect(useDirtyStore.getState().isDirty).toBe(true);
  });
});

describe("刀 73 · T2 生效面 —— 回包之外，画布入口与产物都得认这份账", () => {
  it("画布唯一解析入口认得 AI 建的源：绑定即接管（api 源 ⇒ isApi=true，未绑定 ⇒ false）", () => {
    freshScene();
    const api = run("datasource_add", { name: "接口源", dataMode: "api", apiUrl: `${BASE_URL}/goods`, apiMethod: "GET" });
    expect(api.ok, api.error).toBe(true);
    const apiId = data(api).dataSource.id as string;
    const list = st().dataSources;
    expect(boundSourceFromList(list, apiId)?.apiUrl).toBe(`${BASE_URL}/goods`);
    expect(resolveIsApiActive({ dataSourceId: apiId }, list)).toBe(true);
    expect(resolveIsApiActive({}, list), "没绑源的组件不许被误判走接口").toBe(false);
    // 绑一个不存在的源 ⇒ 不得假装可取数（GlobalDataSourceSelect 的 orphaned 判据同源）
    expect(boundSourceFromList(list, "ds_ghost")).toBeUndefined();
    expect(resolveIsApiActive({ dataSourceId: "ds_ghost" }, list)).toBe(false);
  });

  it("产物注入：SceneEditor 拼法下 apiConfig 真进 __WC_* 全局配置（AI 写的不是自嗨）", () => {
    freshScene();
    run("api_set", { api: { baseUrl: BASE_URL, timeout: 7000, authEnabled: true, defaultHeaders: { "X-Tenant": "reverse" } } });
    const pages = generateHTML(assembleSceneDSL(), { framework: "static-html", preview: true });
    const html = pages.map((p) => p.html ?? "").join("\n");
    expect(html).toContain(`window.__WC_API_BASE = ${JSON.stringify(BASE_URL)};`);
    expect(html).toContain('window.__WC_DEFAULT_HEADERS = {"X-Tenant":"reverse"};');
    expect(html).toContain("window.__WC_AUTH_ENABLED = true;");
    expect(html).toContain("window.__WC_TIMEOUT = 7000;");
  });

  it("产物注入：组件 config.dataSourceId 绑定 AI 建的静态源 ⇒ 烘的是源里的条目，不是组件旧数据", () => {
    freshScene();
    const ds = run("datasource_add", { name: "榜单", dataMode: "static", staticData: [{ text: "反推条目甲" }, { text: "反推条目乙", subtext: "副标题" }] });
    expect(ds.ok, ds.error).toBe(true);
    const add = run("component_add", {
      type: "list",
      name: "榜单列表",
      transform: { x: 40, y: 40, width: 480, height: 240 },
      config: { dataSourceId: data(ds).dataSource.id, items: [{ text: "旧数据" }] },
    });
    expect(add.ok, add.error).toBe(true);
    const html = generateHTML(assembleSceneDSL(), { framework: "static-html", preview: true }).map((p) => p.html ?? "").join("\n");
    expect(html).toContain("反推条目甲");
    expect(html).toContain("反推条目乙");
    expect(html, "绑定源没接管 = 面板说一套产物做另一套").not.toContain("旧数据");
  });

  it("datasource_update：回包 dataSource 就是改后的真 store 行；改成 api 却没地址 ⇒ api-endpoint-empty 当场点名", () => {
    freshScene();
    const ds = run("datasource_add", { name: "半成品", dataMode: "static", staticData: [] });
    const id = data(ds).dataSource.id as string;
    const u = run("datasource_update", { id, dataMode: "api" }); // partial 闸门不卡新建式校验（人手也允许半成品）——但必须说
    expect(u.ok, u.error).toBe(true);
    expect(codes(u)).toContain("api-endpoint-empty");
    const w = details(u).find((x) => x.code === "api-endpoint-empty")!;
    expect(w.detail).toContain("apiUrl/apiPath");
    expect(data(u).dataSource).toEqual((st().dataSources ?? []).find((d) => d.id === id));
    const fix = run("datasource_update", { id, apiUrl: `${BASE_URL}/x` });
    expect(codes(fix)).not.toContain("api-endpoint-empty");
  });
});

describe("刀 73 · T3 重开账 —— 按 SceneEditor 的拼法落库，重开还读不读得出来", () => {
  it("AI 写的 apiConfig/dataSources：落库 → 回读深等于原值（含 staticData 嵌套结构）", () => {
    freshScene();
    run("api_set", { api: { baseUrl: BASE_URL, defaultHeaders: { "X-Tenant": "reverse" } } });
    run("datasource_add", { name: "订单", dataMode: "api", apiPath: "/orders", apiMethod: "POST", apiBody: { page: 1 }, authEnabled: true });
    const before = assembleSceneDSL();
    const persisted = __test.toPersistedScene(before as never);
    expect(typeof persisted.apiConfig).toBe("string");
    expect(typeof persisted.dataSources).toBe("string");
    const back = __test.toSceneDSL(persisted as never);
    expect(back.apiConfig).toEqual(before.apiConfig);
    expect(back.dataSources).toEqual(before.dataSources);
    expect((back.dataSources as any[])[0].apiBody).toEqual({ page: 1 });
  });

  it("重开回放（载入语义）：api_get/datasource_list 与关掉前同账；删空后的 [] 不蒸发也不复活", () => {
    freshScene();
    run("api_set", { api: { baseUrl: BASE_URL, timeout: 7000 } });
    const ds = run("datasource_add", { name: "临时", dataMode: "static", staticData: [{ a: 1 }] });
    const persisted = __test.toPersistedScene(assembleSceneDSL() as never);
    const del = run("datasource_remove", { id: data(ds).dataSource.id });
    expect(del.ok, del.error).toBe(true);
    expect(st().dataSources).toHaveLength(0);
    const persistedEmpty = __test.toPersistedScene(assembleSceneDSL() as never);
    expect(persistedEmpty.dataSources).toBe("[]"); // 空集也落列 —— 重开不许把删掉的源放回
    // 回放第一次关闭前的版本（用户手动存版再重开的等价路径）
    const back = __test.toSceneDSL(persisted as never);
    freshScene();
    st().setApiConfig(back.apiConfig as never);
    st().setDataSources(back.dataSources as never);
    expect(data(run("api_get")).apiConfig).toEqual(back.apiConfig);
    const rows = data(run("datasource_list")).dataSources as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("临时");
    expect(rows[0].staticData).toEqual([{ a: 1 }]); // 嵌套数据原样回来，不是空壳
  });
});

describe("刀 73 · T4【现状登记】撤销账 —— 本轮不改承载层，锁住并说出口", () => {
  it("四种写动作每次都必须带 undo-uncovered（一条不许漏）", () => {
    freshScene();
    expect(codes(run("api_set", { api: { baseUrl: BASE_URL } }))).toContain("undo-uncovered");
    const ds = run("datasource_add", { name: "账本", dataMode: "static", staticData: [] });
    expect(codes(ds)).toContain("undo-uncovered");
    const id = data(ds).dataSource.id as string;
    expect(codes(run("datasource_update", { id, name: "账本2" }))).toContain("undo-uncovered");
    expect(codes(run("datasource_remove", { id }))).toContain("undo-uncovered");
  });

  it("写入各占一格；Ctrl+Z 现在连 apiConfig/数据源一起撤得回（P1-2 修掉了「空按」）", () => {
    freshScene();
    const add = run("component_add", { type: "text", name: "可撤的件", transform: { x: 10, y: 10, width: 200, height: 30 }, config: { content: "撤得回" } });
    expect(add.ok, add.error).toBe(true);
    const ds = run("datasource_add", { name: "撤得回的源", dataMode: "static", staticData: [] });
    expect(ds.ok, ds.error).toBe(true);
    const histLen = st().history.length;
    const idx = st().historyIndex;
    run("api_set", { api: { baseUrl: BASE_URL } });
    expect(st().history.length, "pushHistory 仍照推 ⇒ 多一格（§4⑪ 同族账）").toBe(histLen + 1);
    expect(st().historyIndex).toBe(idx + 1);
    st().undo(); // 撤掉 api_set 那格
    expect(st().components.map((c) => c.name)).toEqual(["可撤的件"]);
    // 2026-11（P1-2）：快照面补齐后，apiConfig 与数据源**一起撤得回** —— 不再是空按
    expect(st().apiConfig.baseUrl, "apiConfig 已进快照，撤得回").not.toBe(BASE_URL);
    expect((st().dataSources ?? []).length, "数据源同样撤得回").toBe(1);
    expect(useDirtyStore.getState().isDirty).toBe(true);
  });

  it("redo 账：数据源写入会清空用户此前撤销掉的东西", () => {
    freshScene();
    run("component_add", { type: "text", name: "第一件", transform: { x: 0, y: 0, width: 100, height: 30 }, config: { content: "一" } });
    run("component_add", { type: "text", name: "第二件", transform: { x: 0, y: 40, width: 100, height: 30 }, config: { content: "二" } });
    st().undo();
    expect(st().canRedo(), "夹具：撤销后应当可 redo").toBe(true);
    run("datasource_add", { name: "吃掉 redo 的源", dataMode: "static", staticData: [] });
    expect(st().canRedo(), "pushHistory 截断 redo 段（与主题同病，回包已说）").toBe(false);
  });

  it("请求头幽灵【现状】：写进去的键删不掉 —— 再交一份不含该键的整包也会被顶回来（面板删行同病）", () => {
    freshScene();
    run("api_set", { api: { baseUrl: BASE_URL, defaultHeaders: { "X-Tenant": "reverse" } } });
    const r = run("api_set", { api: { defaultHeaders: { "X-Debug": "1" } } });
    expect(codes(r)).toContain("headers-merge-only"); // 先声明，再让 AI 撞上
    expect((st().apiConfig.defaultHeaders ?? {})).toEqual({ "X-Tenant": "reverse", "X-Debug": "1" });
    // 交一份"不含 X-Debug 的整包"——直觉上是替换，实际是合并：幽灵键活着
    run("api_set", { api: { defaultHeaders: { "X-Tenant": "reverse2" } } });
    const headers = st().apiConfig.defaultHeaders as Record<string, string>;
    expect(headers["X-Tenant"]).toBe("reverse2");
    expect(headers["X-Debug"], "幽灵键（共用层合并语义，§4⑰ 待拍板改整包替换）").toBe("1");
  });

  it("检查点恢复对这份账只算『半真』【现状】：标量与数据源整包撤得回，快照后新增的请求头是去不掉的幽灵", () => {
    freshScene();
    run("api_set", { api: { baseUrl: "https://v1.reverse.test", defaultHeaders: { "X-Tenant": "keep" } } });
    run("datasource_add", { name: "快照里有的源", dataMode: "static", staticData: [] });
    const snap = JSON.parse(captureSnapshot("刀 73 对照")) as any;
    run("api_set", { api: { baseUrl: "https://v2.reverse.test", defaultHeaders: { "X-Sneak": "ghost" } } });
    run("datasource_add", { name: "快照后加的源", dataMode: "static", staticData: [] });
    const notes = applySnapshotToStore(snap);
    expect(st().apiConfig.baseUrl, "标量恢复是真话").toBe("https://v1.reverse.test");
    expect((st().dataSources ?? []).map((d) => d.name)).toEqual(["快照里有的源"]); // 整包替换 ⇒ 撤得回
    expect((st().apiConfig.defaultHeaders as Record<string, string>)["X-Sneak"], "请求头键去不掉 = 恢复只完成一半（与面板删行同一个根）").toBe("ghost");
    expect(notes.some((n) => n.includes("数据源")), "恢复说明要提到数据源这本账").toBe(true);
  });
});
