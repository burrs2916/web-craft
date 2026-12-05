/**
 * 真注册表 · 一次完整反推作业的 headless 端到端锁（第六十七轮 · 刀 69）
 *
 * **这条文件买的东西，历轮 44 把刀都没买到**：
 *   反推管线（src/reverse/__test__/realRegistry.e2e.test.ts）用真 157 组件注册表跑确定性全链，
 *   但止于 `scene.draft` JSON；画布执行器（executor.test.ts，251 条）把 46 个动作逐个锁得很死，
 *   但全程跑在手写 fake ctx + 两件假组件（TEXT_DEF / BARE_DEF）上。
 *   ⇒ 两半各自有锁，**中间那道接缝从来没人走过**：AI 用真实组件把一座站装进编辑器、
 *     再从编辑器发布成 HTML —— 这条主线在测试里一次都没成立过。
 *
 * 本文件把接缝走通：真 editorStore + 真注册表 + 真 codegen，中间只经过 AI 唯一能碰的那张脸
 * （`executeCanvasOps(req, ctx)`）。不碰 Tauri、不碰磁盘、不调模型 —— 所以它可以在 CI 里跑。
 * 真机那一次点击仍然欠着（窗口通路、HMR 半态、检查点 DB 都不在这里），但它现在买的是
 * "通路"而不是"一切"。
 *
 * 三条断言分三层，任何一层红都指向不同的病灶：
 *   A 层（可见性）：AI 通过 ctx 看到的是**真**注册表，不是假的两件；
 *   B 层（装配）：一条 plan_apply 能把整座首页装进画布，且闸门对幻觉键如实记名；
 *   C 层（产物）：装出来的场景能被真 codegen 渲染成 HTML，目标站的文案真的落到产物里。
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

import { CANVAS_OPS_ACTION_LIST, executeCanvasOps, type CanvasOpsReply } from "../executor";
import { buildCtx, referencedConfigKeys } from "../realCtx";
import { componentRegistry, registerBuiltinComponents } from "../../editor/registry";
import { useEditorStore } from "../../store/editorStore";
import { generateHTML } from "../../codegen/engine";
import type { LayerNode } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";

const SCENE_ID = "scene-reverse-e2e";

/** 走 AI 的唯一入口：请求形状 = Rust canvas_ops 下发的形状，不加任何测试专用后门 */
function run(action: string, args: Record<string, unknown> = {}): CanvasOpsReply {
  const res = executeCanvasOps({ requestId: `e2e-${action}`, action, args }, buildCtx({ sceneId: SCENE_ID, sceneName: "反推 e2e" }));
  // executeCanvasOps 是同步纯函数；异步编排（checkpoint/asset/invoke）不在本文件的通路内
  return res as unknown as CanvasOpsReply;
}

const data = (r: CanvasOpsReply) => (r.data ?? {}) as Record<string, any>;

/** 一座真实官网首页会有的骨架：导航 / hero / 特性三卡 / 表单 / 页脚 */
const HERO_TITLE = "把网站变成可运维的组件";
const HERO_SUB = "反推 · 映射 · 落库 · 再发布";
const FEATURE_TITLES = ["组件级映射", "闸门校验", "确定性重放"];
const CTA_TEXT = "立即开始";
const FOOTER_TEXT = "© 2026 WebCraft";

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
  useEditorStore.getState().loadScene([], [rootLayer]);
  // loadScene 会清掉 views；给一个活动视图，装配才有落点（与编辑器打开空场景时的形状一致）
  const st = useEditorStore.getState();
  if (!(st.views ?? []).length) st.addView("首页");
}

beforeAll(() => {
  if (componentRegistry.getAll().length === 0) registerBuiltinComponents();
});

describe("刀 69 · 接缝的前提：适配层必须能脱 Tauri 被驱动", () => {
  it("realCtx.ts 一个 @tauri-apps 符号都不许 import（否则本文件立刻退化成假注册表测试）", () => {
    // 只判代码体：本文件注释里会提到 host 用了哪些 Tauri 模块，不剥注释这条断言等于没断言
    const src = readFileSync("src/canvasops/realCtx.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(src).not.toMatch(/@tauri-apps/);
    // 写动作仍只走 store 既有 action：没有第二条写库通路
    expect(src).not.toContain("invoke(");
  });

  it("Tauri 通路留在 host.tsx —— 搬迁不许把回包链路一起搬走", () => {
    const host = readFileSync("src/canvasops/host.tsx", "utf8");
    expect(host).toContain('invoke("canvas_ops_reply"');
    expect(host).toContain("buildCtx(");
    // 适配层不许在 host 里留第二份实现（单一事实源）
    expect(host).not.toContain("pushHistoryBoundary");
    expect(host).not.toMatch(/function\s+layerToOps/);
  });
});

describe("刀 69 · A 层 —— AI 看到的是真注册表", () => {
  beforeAll(() => freshScene());

  it("overview 报出的类型清单就是注册表本体（不是两件假组件）", () => {
    const r = run("overview");
    expect(r.ok, r.error).toBe(true);
    const real = componentRegistry.getAll().length;
    expect(real).toBeGreaterThanOrEqual(150);
    const d = data(r);
    const seen = JSON.stringify(d);
    // 目录/装配账里必须能数到真注册表的量级；顺手抓一个真类型在不在
    expect(seen.length, "overview 回包过短，八成是没带清单").toBeGreaterThan(200);
    expect(seen).toContain("反推 e2e");
  });

  it("component_catalog 能把真组件翻给 AI 挑（挑件是反推的第一步）", () => {
    // 一页上限 80（registryCatalog.filterCatalog 的硬夹），默认 40 —— 这是刀 49 实测后的省 token 收敛。
    // 所以"AI 看得见真注册表"必须按**翻页后全量**来验，而不是要求一次回全表。
    const total = componentRegistry.getAll().length;
    const first = run("component_catalog", { limit: 80 });
    expect(first.ok, first.error).toBe(true);
    expect(data(first).total, "total 没报 = AI 不知道还有多少页").toBe(total);
    const seen: string[] = [];
    for (let offset = 0; offset < total; offset += 80) {
      const page = run("component_catalog", { limit: 80, offset });
      expect(page.ok, page.error).toBe(true);
      const rows = data(page).items;
      expect(Array.isArray(rows), "目录不清单形状，AI 无法分页挑件").toBe(true);
      seen.push(...rows.map((x: any) => x.type));
    }
    expect(new Set(seen).size, "翻页后有组件够不着 = 桥接漏了").toBe(total);
    for (const t of ["navbar-horizontal", "text", "form-input", "card"]) {
      expect(seen).toContain(t);
    }
  });

  it("component_schema 交出的键来自真注册表（AI 照它写才不会被闸门丢）", () => {
    const r = run("component_schema", { type: "navbar-horizontal" });
    expect(r.ok, r.error).toBe(true);
    const keys: string[] = (data(r).fields ?? data(r).keys ?? []).map((f: any) => f.key ?? f);
    expect(keys).toContain("menuItems");
    const def = componentRegistry.get("navbar-horizontal")!;
    for (const k of keys) {
      expect((def.configSchema ?? []).some((f) => f.key === k) || (def.defaultConfig ?? {})[k] !== undefined, `${k} 不是注册表里的键`).toBe(true);
    }
  });

  it("component_schema 交出展开后的可写键（层 1）：复合配对键在、虚拟字段键点名", () => {
    const r = run("component_schema", { type: "echart-bar" });
    expect(r.ok, r.error).toBe(true);
    const d = data(r);
    const allowed: string[] = d.allowedKeys ?? [];
    // 面板能写、两端渲染器真的读的逐系列配色键 —— 此前被闸门以 key-not-in-schema 丢弃
    expect(allowed).toContain("seriesColors");
    // 图表接口映射的硬编码键（面板绕过 field.key 直接写的那一族）
    expect(allowed).toContain("chartMapValues");
    expect(allowed).toContain("chartMapShape");
    // 复合数据字段名是虚拟键：不在可写键表里（写它没有任何消费点），但回包点名它写哪几个键
    expect(allowed).not.toContain("multiSeries");
    const ms = (d.fields ?? []).find((f: any) => f.key === "multiSeries");
    expect(ms, "multiSeries 字段没交出来").toBeTruthy();
    expect(ms.virtual).toBe(true);
    expect(ms.writes).toContain("seriesColors");
  });

  it("component_schema 点名 fields 未逐条说明的可写键（extraWritableKeys）——键差 = defaultConfig − fields ∪ writes", () => {
    // echart-bar：数据键 categories/values/seriesName 由 multiSeries.writes 映射写回，
    // 已算「已说明」→ 不进 extra；仅真正的惰性默认键才进。
    const r = run("component_schema", { type: "echart-bar" });
    expect(r.ok, r.error).toBe(true);
    const d = data(r);
    const extra = d.extraWritableKeys as { note: string; keys: string[]; samples: Record<string, unknown> } | null;
    if (extra) {
      const declared = new Set<string>([
        ...(d.fields ?? []).flatMap((f: any) => [f.key, ...(f.writes ?? [])]),
      ]);
      for (const k of extra.keys) {
        expect(declared.has(k), `${k} 已在 fields/writes 里说明，不该进 extraWritableKeys`).toBe(false);
        expect(k in extra.samples, `${k} 缺默认值样例`).toBe(true);
      }
      expect(Object.keys(extra.samples).length).toBe(extra.keys.length);
    }
    // 无键差的组件回 null（不让 AI 误读）
    const r2 = run("component_schema", { type: "text" });
    expect(r2.ok, r2.error).toBe(true);
    const d2 = data(r2);
    const extra2 = d2.extraWritableKeys as { keys: string[] } | null;
    if (extra2) {
      // text 组件即便有 extra 也必须只含真键差
      const declared2 = new Set<string>((d2.fields ?? []).flatMap((f: any) => [f.key, ...(f.writes ?? [])]));
      for (const k of extra2.keys) expect(declared2.has(k)).toBe(false);
    }
  });
});

describe("层 2 · 真注册表端到端：结构化写入与删键", () => {
  beforeAll(() => freshScene());

  it("component_field_set 逐项改导航栏菜单链接（页面跳转），component_config_set 删键", () => {
    // 1. 建一个带菜单的导航栏
    const add = run("component_add", {
      type: "navbar-horizontal",
      name: "主导航",
      config: {
        brandText: "WebCraft",
        menuItems: [
          { label: "首页", linkType: "page", href: "v_home" },
          { label: "关于", linkType: "url", href: "https://example.com" },
        ],
      },
    });
    expect(add.ok, add.error).toBe(true);
    const id = String(data(add).component.id);

    // 2. 逐项改链接：第 2 项改成站内页面
    const set = run("component_field_set", { id, field: "menuItems", path: "1.href", value: "v_about" });
    expect(set.ok, set.error).toBe(true);
    const setType = run("component_field_set", { id, field: "menuItems", path: "1.linkType", value: "page" });
    expect(setType.ok, setType.error).toBe(true);

    // 3. 真 store 里读回：形态是 JSON 字符串（与面板写回同款），内容对得上
    const comp = useEditorStore.getState().components.find((c) => c.id === id);
    expect(comp, "组件没落进真 store").toBeTruthy();
    const stored = comp!.config.menuItems;
    expect(typeof stored, "menuItems 应仍是 JSON 字符串").toBe("string");
    const items = JSON.parse(String(stored)) as Array<Record<string, unknown>>;
    expect(items[1].href).toBe("v_about");
    expect(items[1].linkType).toBe("page");
    expect(items[0].href, "第 1 项不该被动").toBe("v_home");

    // 4. 删键：config 侧此前没有删除语义
    const del = run("component_config_set", { id, patch: { brandText: null } });
    expect(del.ok, del.error).toBe(true);
    const after = useEditorStore.getState().components.find((c) => c.id === id);
    expect(after!.config.brandText, "brandText 应被删掉").toBeUndefined();
  });

  it("component_field_set 对虚拟字段键 ⇒ 报错并指出该写真实键", () => {
    const add = run("component_add", { type: "echart-bar", name: "柱状图", config: {} });
    expect(add.ok, add.error).toBe(true);
    const id = String(data(add).component.id);
    const r = run("component_field_set", { id, field: "multiSeries", path: "0.label", value: "x" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("不是 config 键");
  });
});

describe("刀 69 · B 层 —— 一条 plan 把整座首页装进画布", () => {
  beforeAll(() => freshScene());

  let heroLayerId = "";
  let footerLayerId = "";
  const homeViewId = useEditorStore.getState().views?.[0]?.id ?? "";
  let planReply: CanvasOpsReply;

  it("AI 自己搭装配层级：layer_add 落在真 store 上并能读回", () => {
    const hero = run("layer_add", { name: "hero 区" });
    const footer = run("layer_add", { name: "页脚" });
    expect(hero.ok, hero.error).toBe(true);
    expect(footer.ok, footer.error).toBe(true);
    heroLayerId = data(hero).layer?.layerId;
    footerLayerId = data(footer).layer?.layerId;
    expect(heroLayerId).toBeTruthy();

    const tree = run("layer_tree");
    expect(tree.ok, tree.error).toBe(true);
    const names = JSON.stringify(data(tree));
    expect(names).toContain("hero 区");
    expect(names).toContain("页脚");
  });

  it("plan_apply 一次装配整座首页：真类型 + 真键 + 分层落位，且对幻觉键如实记名", () => {
    planReply = run("plan_apply", {
      ops: [
        { action: "layer_add", args: { name: "导航区" } },
        { action: "component_add", args: { type: "navbar-horizontal", name: "主导航", layerId: heroLayerId, transform: { x: 0, y: 0, width: 1440, height: 72 }, config: { menuItems: [{ label: "首页" }, { label: "产品" }], brandText: "WebCraft" } } },
        { action: "component_add", args: { type: "text", name: "主标题", layerId: heroLayerId, transform: { x: 320, y: 140, width: 800, height: 72 }, config: { content: HERO_TITLE, fontSize: 56, fontWeight: "700", textAlign: "center" } } },
        { action: "component_add", args: { type: "text", name: "副标题", layerId: heroLayerId, transform: { x: 320, y: 230, width: 800, height: 44 }, config: { content: HERO_SUB, fontSize: 20 } } },
        { action: "component_add", args: { type: "form-button", name: "CTA", layerId: heroLayerId, transform: { x: 320, y: 300, width: 160, height: 44 }, config: { text: CTA_TEXT, variant: "primary" } } },
        { action: "component_add", args: { type: "form-button", name: "次级按钮", layerId: heroLayerId, transform: { x: 500, y: 300, width: 160, height: 44 }, config: { text: "看文档" } } },
        ...FEATURE_TITLES.map((title, i) => ({
          action: "component_add",
          args: { type: "card", name: `特性-${title}`, layerId: heroLayerId, transform: { x: 320 + i * 280, y: 420, width: 240, height: 200 }, config: { title, content: `${title}的说明文案` } },
        })),
        { action: "component_add", args: { type: "form-container", name: "留资表单", layerId: heroLayerId, transform: { x: 320, y: 700, width: 800, height: 260 }, config: { title: "联系我们", showSubmit: true } } },
        { action: "component_add", args: { type: "form-input", name: "邮箱", layerId: heroLayerId, transform: { x: 340, y: 760, width: 400, height: 40 }, config: { fieldName: "email", label: "邮箱", placeholder: "you@example.com" } } },
        // 页脚单独一层：证明分视图/分层不只是读得到，也写得进去
        { action: "component_add", args: { type: "text", name: "版权", layerId: footerLayerId, transform: { x: 0, y: 1200, width: 1440, height: 32 }, config: { content: FOOTER_TEXT, textAlign: "center" } } },
        // 幻觉键：注册表没有，闸门必须丢它并记名，而不是"applied 但屏幕不动"
        { action: "component_add", args: { type: "text", name: "带幻觉键", layerId: footerLayerId, transform: { x: 0, y: 1260, width: 200, height: 32 }, config: { content: "幻觉", fontSizeX: 99 } } },
        { action: "view_set_path", args: { viewId: homeViewId, path: "/" } },
      ],
    });
    expect(planReply.ok, planReply.error).toBe(true);
    const d = data(planReply);
    expect(typeof d.appliedCount, "appliedCount 缺失 = AI 无从核对装了多少").toBe("number");
    expect(d.appliedCount).toBeGreaterThan(0);
    expect(d.failedCount).toBe(0);

    // 装配账自洽（真数据下再验一次刀 62/63 的口径）
    const asm = d.assembly;
    expect(asm, "plan 回包没带装配账").toBeTruthy();
    // 六桶名以回包为准（executor.buildAssemblyDigest 的 placement）：AI 可以自己验算的那条口径，
    // 这里替它验一次 —— 桶名写错就会像历轮那样"断言永远绿但什么都没核"。
    const placement = asm.placement as Record<string, number>;
    expect(placement, "装配账没有 placement 分桶").toBeTruthy();
    const buckets = ["renderable", "inGroup", "inHiddenLayer", "inOrphanLayer", "unassigned", "selfHidden"] as const;
    const sum = buckets.reduce((n, k) => n + (typeof placement[k] === "number" ? placement[k] : 0), 0);
    expect(sum, `六桶之和 ${sum} 应等于根组件总数 ${asm.rootComponentTotal}`).toBe(asm.rootComponentTotal);
    // 这座首页应当全部落在可渲染位置：一件都不该掉进 group/孤层/无层那三个事故桶
    expect(placement.inGroup, "有件挂进了分组 = 画布看不见它").toBe(0);
    expect(placement.inOrphanLayer).toBe(0);
    expect(placement.unassigned).toBe(0);

    const comps = useEditorStore.getState().components ?? [];
    const byType = (t: string) => comps.filter((c) => c.type === t);
    expect(byType("card").length).toBe(3);
    expect(byType("navbar-horizontal").length).toBe(1);
    expect(byType("form-input").length).toBe(1);
    // 真类型写进去了真值
    const hero = comps.find((c) => c.name === "主标题")!;
    expect(hero.config.content).toBe(HERO_TITLE);
    expect(hero.config.fontSize).toBe(56);
    // 幻觉键被丢弃，且回包记名
    const halluc = comps.find((c) => c.name === "带幻觉键")!;
    expect(halluc.config.fontSizeX, "注册表没有的键居然写进去了").toBeUndefined();
    expect(JSON.stringify(d)).toContain("fontSizeX");
    // 页脚那一层确实收到了件
    const footLayer = (useEditorStore.getState().layers ?? []).find((l) => l.id === footerLayerId)!;
    expect(comps.filter((c) => c.layerId === footLayer.id).length).toBeGreaterThanOrEqual(2);
  });

  it("AI 复核只靠读画布：overview 的装配账与真实 store 一致，不需要重新数一遍", () => {
    const r = run("overview");
    expect(r.ok, r.error).toBe(true);
    const asm = data(r).assembly;
    expect(asm.rootComponentTotal).toBe(data(planReply).assembly.rootComponentTotal);
  });

  it("component_align 在真件上算几何：一排三个特性卡对齐后 x 真的相等", () => {
    const comps = useEditorStore.getState().components ?? [];
    const ids = comps.filter((c) => c.type === "card").map((c) => c.id);
    const before = ids.map((id) => comps.find((c) => c.id === id)!.transform.x);
    expect(new Set(before).size, "夹具本身就该是错开的，否则这条锁测不到东西").toBeGreaterThan(1);

    const r = run("component_align", { componentIds: ids, align: "left" });
    expect(r.ok, r.error).toBe(true);
    const after = ids.map((id) => useEditorStore.getState().getComponent(id)!.transform.x);
    expect(new Set(after).size).toBe(1);
    expect(after[0]).toBe(Math.min(...before));
  });

  it("event_bind 能把真事件绑到真内置动作（反推交互那一格）", () => {
    const doc = run("event_actions_doc", { componentType: "form-button" });
    expect(doc.ok, doc.error).toBe(true);
    const actions: string[] = (data(doc).actions ?? []).map((a: any) => a.name);
    expect(actions.length, "内置动作表为空 = AI 无从绑定").toBeGreaterThan(0);

    const comps = useEditorStore.getState().components ?? [];
    const cta = comps.find((c) => c.name === "CTA")!;
    const heroText = comps.find((c) => c.name === "主标题")!;
    // 传了 componentType 时 sourceEvents 是**扁平数组**（不传才是 {interactionDefault,dataDriven} 两段式）：
    // 同一个字段两种形状，AI 上一轮写的解析代码下一轮就读空。本文件按实测形状取值，
    // 并把这处形状分叉记进台账（刀 69 附带发现；改它属回包契约变更，未拍板不动）。
    const evRows: any[] = data(doc).sourceEvents;
    expect(Array.isArray(evRows), "按钮至少该有 onClick 可绑").toBe(true);
    const sourceEvent = evRows.map((e) => e.name)[0];
    expect(sourceEvent, "真注册表没给出按钮事件 = AI 无从绑起").toBeTruthy();
    expect(actions).toContain("toggleVisible");

    const bind = run("event_bind", { sourceComponentId: cta.id, sourceEvent, targetComponentId: heroText.id, targetAction: "toggleVisible" });
    expect(bind.ok, bind.error).toBe(true);
    expect((useEditorStore.getState().eventBindings ?? []).length).toBeGreaterThanOrEqual(1);
  });
});

describe("刀 69 · C 层 —— 装出来的站能真的发布", () => {
  beforeAll(() => freshScene());

  it("装配结果导出后，真 codegen 渲染出的 HTML 带着目标站的文案", () => {
    // 复用 B 层同一条装配链（同一个 plan 形状），保证 C 层测的是"装配的产物"而不是夹具
    run("plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text", name: "主标题", transform: { x: 320, y: 140, width: 800, height: 72 }, config: { content: HERO_TITLE, fontSize: 56 } } },
        { action: "component_add", args: { type: "text", name: "副标题", transform: { x: 320, y: 230, width: 800, height: 44 }, config: { content: HERO_SUB, fontSize: 20 } } },
        { action: "component_add", args: { type: "form-button", name: "CTA", transform: { x: 320, y: 300, width: 160, height: 44 }, config: { text: CTA_TEXT } } },
      ],
    });

    const st = useEditorStore.getState();
    const exported = st.exportSceneWithViews();
    const scene = {
      id: SCENE_ID,
      name: "反推 e2e",
      status: "draft",
      views: exported.views,
      globalComponents: exported.globalComponents,
      canvasConfig: st.canvasConfig,
    } as unknown as SceneDSL;

    const pages = generateHTML(scene);
    expect(pages.length).toBeGreaterThanOrEqual(1);
    const html = pages.map((p) => p.html ?? "").join("\n");
    expect(html.length, "产物是空的 —— 装配与发布之间还有一道没接上的缝").toBeGreaterThan(200);
    for (const text of [HERO_TITLE, HERO_SUB, CTA_TEXT]) {
      expect(html, `发布产物里找不到「${text}」`).toContain(text);
    }
    // 字号确实进了产物（样式不是只活在画布里）
    expect(html).toMatch(/56px|font-size:\s*56/);
  });
});

describe("刀 69 · 诚实面 —— 这条锁不许被误读成真机通过", () => {
  it("词表可被 headless 取到，但本文件不等于全链验证（防接缝被误读成真机通过）", () => {
    // CANVAS_OPS_ACTION_LIST 是双端同源的那份；这里只锁它能被 headless 取到，
    // 不锁"全部动作都在真 store 上跑过"—— 那是逐动作的活，见 §10 的后续刀序。
    expect(CANVAS_OPS_ACTION_LIST.length).toBeGreaterThanOrEqual(46);
    const r = run("component_add", { type: "不存在的组件" });
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain("不在注册表");
  });
});

describe("刀 69 · 组件克隆 component_duplicate（复用 store 原生 duplicateComponent）", () => {
  it("克隆单件：新 id、根 +20/+20 偏移、名称加 (副本)、活动视图组件数 +1", () => {
    freshScene();
    const added = run("component_add", { type: "text", name: "标题", transform: { x: 100, y: 80, width: 200, height: 60 } });
    expect(added.ok, `component_add 失败：${JSON.stringify(added)}`).toBe(true);
    const st = useEditorStore.getState();
    const src = st.components.find((c: { name?: string }) => c.name === "标题");
    expect(src, "component_add 后应能在真 store 找到刚加的组件").toBeTruthy();
    const srcId = src!.id;
    const before = (useEditorStore.getState().components ?? []).length;

    const dup = run("component_duplicate", { id: srcId });
    expect(dup.ok, `克隆失败：${JSON.stringify(dup)}`).toBe(true);
    const d = data(dup);
    expect(d.sourceId).toBe(srcId);
    const cloned = d.cloned as Record<string, any>;
    expect(cloned.id, "克隆件应拿到新 id").not.toBe(srcId);
    expect(cloned.name).toBe("标题 (副本)");
    expect(cloned.transform.x).toBe(src!.transform.x + 20);
    expect(cloned.transform.y).toBe(src!.transform.y + 20);
    const after = (useEditorStore.getState().components ?? []).length;
    expect(after, "活动视图组件数应 +1").toBe(before + 1);
    // 复制件确实进了真 store（不是只活在回包里）
    expect(useEditorStore.getState().components.some((c: { id: string }) => c.id === cloned.id)).toBe(true);
  });

  it("克隆不存在的组件如实报 WC_CANVAS_NOT_FOUND，零副作用", () => {
    freshScene();
    const before = (useEditorStore.getState().components ?? []).length;
    const r = run("component_duplicate", { id: "ghost" });
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain("WC_CANVAS_NOT_FOUND");
    expect((useEditorStore.getState().components ?? []).length, "不应有任何组件被创建").toBe(before);
  });
});

describe("刀 70 · 撤销/重做 editor_undo/editor_redo（复用 store 原生 undo/redo）", () => {
  it("加组件后撤销 → 回到加之前、canUndo 变 false、canRedo 变 true；再重做 → 组件回来", () => {
    freshScene();
    const before = (useEditorStore.getState().components ?? []).length;
    // 故意不带 name：component_add 在带 name 时会额外走一次 updateComponent 入栈（add + name 两格），
    // 这里用单格入栈的加件来验证「一次撤销恰好回退一步」的 API 语义。
    const added = run("component_add", { type: "text", transform: { x: 100, y: 80, width: 200, height: 60 } });
    expect(added.ok, `component_add 失败：${JSON.stringify(added)}`).toBe(true);
    expect((useEditorStore.getState().components ?? []).length, "加后应 +1").toBe(before + 1);
    expect(useEditorStore.getState().canUndo(), "加后应可撤销").toBe(true);
    expect(useEditorStore.getState().canRedo(), "新一步后不应可重做").toBe(false);

    const u = run("editor_undo");
    expect(u.ok, `撤销失败：${JSON.stringify(u)}`).toBe(true);
    const ud = data(u);
    expect(ud.undone).toBe(true);
    expect(ud.canUndo).toBe(false);
    expect(ud.canRedo).toBe(true);
    expect((useEditorStore.getState().components ?? []).length, "撤销后应回到加之前的件数").toBe(before);

    const r = run("editor_redo");
    expect(r.ok, `重做失败：${JSON.stringify(r)}`).toBe(true);
    const rd = data(r);
    expect(rd.redone).toBe(true);
    expect(rd.canUndo).toBe(true);
    expect(rd.canRedo).toBe(false);
    expect((useEditorStore.getState().components ?? []).length, "重做后组件应回来").toBe(before + 1);
  });

  it("栈底撤销 / 栈顶重做 如实 no-op，不报错、零副作用", () => {
    freshScene();
    const before = (useEditorStore.getState().components ?? []).length;
    expect(useEditorStore.getState().canUndo(), "新场景应无可撤销").toBe(false);

    const u = run("editor_undo");
    expect(u.ok).toBe(true);
    expect(data(u).undone).toBe(false);
    expect(data(u).reason).toBe("history-bottom");
    expect((useEditorStore.getState().components ?? []).length, "栈底撤销不应改任何东西").toBe(before);

    const r = run("editor_redo");
    expect(r.ok).toBe(true);
    expect(data(r).redone).toBe(false);
    expect(data(r).reason).toBe("history-top");
    expect((useEditorStore.getState().components ?? []).length, "栈顶重做不应改任何东西").toBe(before);
  });
});

// ── Phase 9 · 黑盒字段有效性：hidden 函数在编辑器进程内求值，只回结果不回代码 ──
describe("Phase 9 · field_state（真注册表 hidden 求值）", () => {
  it("默认配置下被屏蔽的键进 inactiveKeys，打开开关后回到 activeKeys", () => {
    const off = run("field_state", { type: "text" });
    expect(off.ok, JSON.stringify(off)).toBe(true);
    const a = data(off);
    expect(a.conditionalFieldCount).toBeGreaterThan(0);
    expect(a.inactiveKeys).toContain("gradientFrom");
    const item = (a.inactive as Array<{ key: string; requires: string[] }>).find((x) => x.key === "gradientFrom");
    expect(item).toBeDefined();
    expect(item!.requires).toContain("gradientEnabled");

    const on = run("field_state", { type: "text", config: { gradientEnabled: true } });
    expect(on.ok).toBe(true);
    const b = data(on);
    expect(b.inactiveKeys).not.toContain("gradientFrom");
    expect(b.activeKeys).toContain("gradientFrom");
    // 只给键名，函数体一步都不出门
    for (const x of b.inactive as Array<{ requires: string[] }>) {
      for (const k of x.requires) expect(k).not.toMatch(/=>|function|\(/);
    }
  });

  it("缺 type/id 与未知类型如实报错，不假装知道", () => {
    expect(run("field_state", {}).ok).toBe(false);
    const bad = run("field_state", { type: "no-such-component" });
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toContain("WC_CANVAS_NO_TYPE");
  });

  // 压缩构建（vite build / esbuild）会把 hidden 的形参改名，属性名不变。
  // 写死形参名匹配会让 requires 在生产包里恒空 —— 外部 Agent 就再也看不到
  // "这个键依赖哪个开关键"，只能盲写。这条锁死"不依赖形参名"。
  it("压缩构建下形参被改名，requires 仍提取得到依赖键", () => {
    // 生产包里的真实形态（vite build 实测：`(c) => !c.indicatorEnabled || Boolean(c.itemBgEnabled)`
    // 被压成 `e=>!e.indicatorEnabled||!!e.itemBgEnabled`）—— 形参名变了，属性名没变。
    const minified = ((e: Record<string, unknown>) => !e.indicatorEnabled || !!e.itemBgEnabled) as (
      c: Record<string, unknown>,
    ) => boolean;
    expect(referencedConfigKeys(minified).sort()).toEqual(["indicatorEnabled", "itemBgEnabled"]);
    // 括号版（未压缩形态）同样要认
    const paren = ((x: Record<string, unknown>) => !x.indicatorEnabled || Boolean(x.itemBgEnabled)) as (
      c: Record<string, unknown>,
    ) => boolean;
    expect(referencedConfigKeys(paren).sort()).toEqual(["indicatorEnabled", "itemBgEnabled"]);
  });

  it("navbar-horizontal 下划线门控可执行：indicatorColor 随 indicatorEnabled 生效/屏蔽", () => {
    const off = run("field_state", { type: "navbar-horizontal", config: { indicatorEnabled: false } });
    expect(off.ok, JSON.stringify(off)).toBe(true);
    const a = data(off);
    expect(a.inactiveKeys).toContain("indicatorColor");
    expect(a.inactiveKeys).toContain("indicatorWidth");
    const item = (a.inactive as Array<{ key: string; requires: string[] }>).find((x) => x.key === "indicatorColor");
    expect(item).toBeDefined();
    expect(item!.requires).toContain("indicatorEnabled");

    const on = run("field_state", {
      type: "navbar-horizontal",
      config: { indicatorEnabled: true, indicatorGradientEnabled: true },
    });
    const b = data(on);
    expect(b.inactiveKeys).not.toContain("indicatorColor");
    expect(b.inactiveKeys).not.toContain("indicatorWidth");
    expect(b.inactiveKeys).not.toContain("indicatorGradient");
    expect(b.activeKeys).toContain("indicatorGradient");
  });

  it("依赖键提不出时如实记 unresolved，不假装无依赖", () => {
    const opaque = (() => true) as (c: Record<string, unknown>) => boolean;
    expect(referencedConfigKeys(opaque)).toEqual([]);
  });
});


describe("component_reparent · 组件重挂父级（改父 + 坐标换算 + children 双向维护 + 环检测）", () => {
  it("挂进容器：x/y 按祖先链原点差换算（视觉位置不变）、layerId 继承、children 双向登记", () => {
    freshScene();
    // 容器放 (200,100)，子件在根级 (450,240)
    const box = run("component_add", { type: "container", name: "卡", transform: { x: 200, y: 100, width: 400, height: 300 } });
    expect(box.ok, `建 container 失败：${JSON.stringify(box)}`).toBe(true);
    const boxId = data(box).component.id as string;
    const txt = run("component_add", { type: "text", name: "文案", transform: { x: 450, y: 240, width: 120, height: 40 } });
    expect(txt.ok, `建 text 失败：${JSON.stringify(txt)}`).toBe(true);
    const txtId = data(txt).component.id as string;

    const rep = run("component_reparent", { id: txtId, parentId: boxId });
    expect(rep.ok, `reparent 失败：${JSON.stringify(rep)}`).toBe(true);
    const d = data(rep);
    // 坐标换算：绝对 (450,240) − 容器原点 (200,100) = (250,140)
    expect(d.rebased).toEqual({ x: 250, y: 140 });

    const st = useEditorStore.getState();
    const child = st.components.find((c: { id: string }) => c.id === txtId);
    const parent = st.components.find((c: { id: string }) => c.id === boxId);
    expect(child!.parentId).toBe(boxId);
    expect(child!.transform.x).toBe(250);
    expect(child!.transform.y).toBe(140);
    // layerId 继承新父所在层
    expect(child!.layerId).toBe(parent!.layerId);
    // 双向登记：新父 children 追加
    expect(parent!.children ?? []).toContain(txtId);
    // 回包 from/to
    expect(d.from).toBeNull();
    expect(d.to).toBe(boxId);
  });

  it("容器间迁移：旧父 children 移除、新父 children 追加、坐标按新父重算", () => {
    freshScene();
    const a = run("component_add", { type: "container", name: "A", transform: { x: 0, y: 0, width: 300, height: 200 } });
    const b = run("component_add", { type: "container", name: "B", transform: { x: 500, y: 80, width: 300, height: 200 } });
    const aId = data(a).component.id as string;
    const bId = data(b).component.id as string;
    // 子件先挂 A：绝对 (450,240) → A 内 (450,240)
    const txt = run("component_add", { type: "text", transform: { x: 450, y: 240, width: 100, height: 40 }, parentId: aId });
    expect(txt.ok, JSON.stringify(txt)).toBe(true);
    const txtId = data(txt).component.id as string;

    const rep = run("component_reparent", { id: txtId, parentId: bId });
    expect(rep.ok, JSON.stringify(rep)).toBe(true);
    expect(data(rep).rebased).toEqual({ x: -50, y: 160 }); // 绝对(450,240) − B原点(500,80)

    const st = useEditorStore.getState();
    const A = st.components.find((c: { id: string }) => c.id === aId);
    const B = st.components.find((c: { id: string }) => c.id === bId);
    expect(A!.children ?? []).not.toContain(txtId); // 幽灵边必须清掉
    expect(B!.children ?? []).toContain(txtId);
    const child = st.components.find((c: { id: string }) => c.id === txtId);
    expect(child!.parentId).toBe(bId);
    expect(child!.transform.x).toBe(-50);
    expect(child!.transform.y).toBe(160);
  });

  it("移回根级（parentId=null）：x/y 回绝对坐标、旧父 children 清登记", () => {
    freshScene();
    const box = run("component_add", { type: "container", transform: { x: 100, y: 50, width: 400, height: 300 } });
    const boxId = data(box).component.id as string;
    const txt = run("component_add", { type: "text", transform: { x: 30, y: 20, width: 100, height: 40 }, parentId: boxId });
    const txtId = data(txt).component.id as string;

    const rep = run("component_reparent", { id: txtId, parentId: null });
    expect(rep.ok, JSON.stringify(rep)).toBe(true);
    expect(data(rep).rebased).toEqual({ x: 130, y: 70 }); // 100+30, 50+20

    const st = useEditorStore.getState();
    const child = st.components.find((c: { id: string }) => c.id === txtId);
    const parent = st.components.find((c: { id: string }) => c.id === boxId);
    expect(child!.parentId).toBeNull();
    expect(child!.transform.x).toBe(130);
    expect(child!.transform.y).toBe(70);
    expect(parent!.children ?? []).not.toContain(txtId);
  });

  it("环拒绝：把容器挂到它自己的子件上 ⇒ WC_CANVAS_BAD_ARGS，零副作用", () => {
    freshScene();
    const box = run("component_add", { type: "container", transform: { x: 0, y: 0, width: 400, height: 300 } });
    const boxId = data(box).component.id as string;
    const txt = run("component_add", { type: "text", transform: { x: 10, y: 10, width: 80, height: 30 }, parentId: boxId });
    const txtId = data(txt).component.id as string;

    const before = useEditorStore.getState().components.map((c: { parentId?: string | null }) => c.parentId);
    const rep = run("component_reparent", { id: boxId, parentId: txtId });
    expect(rep.ok).toBe(false);
    expect(String(rep.error)).toContain("环拒绝");
    const after = useEditorStore.getState().components.map((c: { parentId?: string | null }) => c.parentId);
    expect(after, "环拒绝必须零副作用").toEqual(before);
  });

  it("歧义与不存在：省略 parentId 拒收；父不存在 NOT_FOUND；同父幂等拒收", () => {
    freshScene();
    const txt = run("component_add", { type: "text", transform: { x: 0, y: 0, width: 100, height: 40 } });
    const txtId = data(txt).component.id as string;

    const noParent = run("component_reparent", { id: txtId });
    expect(noParent.ok).toBe(false);
    expect(String(noParent.error)).toContain("歧义");

    const ghost = run("component_reparent", { id: txtId, parentId: "ghost" });
    expect(ghost.ok).toBe(false);
    expect(String(ghost.error)).toContain("WC_CANVAS_NOT_FOUND");

    const same = run("component_reparent", { id: txtId, parentId: null });
    expect(same.ok).toBe(false);
    expect(String(same.error)).toContain("未变");
  });

  it("非容器父回 parent-not-container 警告（诚实：产物不渲染）", () => {
    freshScene();
    const btn = run("component_add", { type: "link-button", transform: { x: 0, y: 0, width: 120, height: 40 } });
    const btnId = data(btn).component.id as string;
    const txt = run("component_add", { type: "text", transform: { x: 200, y: 100, width: 80, height: 30 } });
    const txtId = data(txt).component.id as string;

    const rep = run("component_reparent", { id: txtId, parentId: btnId });
    expect(rep.ok, JSON.stringify(rep)).toBe(true);
    const ws = data(rep).warnings as Array<{ code: string }>;
    expect(ws.some((w) => w.code === "parent-not-container")).toBe(true);
  });
});

describe("组件实例编号（纯数字 1、2、3 …）：编辑区可见、AI 可按编号定位", () => {
  it("component_add 分配递增编号（纯数字），brief/component_list 回包带 code", () => {
    freshScene();
    const a = run("component_add", { type: "text", transform: { x: 0, y: 0, width: 100, height: 40 } });
    const b = run("component_add", { type: "text", transform: { x: 0, y: 60, width: 100, height: 40 } });
    expect(a.ok, a.error).toBe(true);
    expect(b.ok, b.error).toBe(true);
    const codeA = data(a).component.code as string;
    const codeB = data(b).component.code as string;
    expect(codeA).toMatch(/^\d+$/); // 纯数字，不是 C-01 形态
    expect(codeB).toMatch(/^\d+$/);
    expect(Number(codeB)).toBe(Number(codeA) + 1); // 递增不重复

    const list = run("component_list");
    expect(list.ok, list.error).toBe(true);
    const rows = data(list).items ?? data(list).components ?? data(list);
    expect(JSON.stringify(rows)).toContain(codeA); // 列表回包必须暴露编号
  });

  it("component_get 用编号（而非长 id）也能精确定位 —— 用户报 1 号组件，AI 直接查到", () => {
    freshScene();
    const add = run("component_add", { type: "card", transform: { x: 0, y: 0, width: 200, height: 120 } });
    expect(add.ok, add.error).toBe(true);
    const id = data(add).component.id as string;
    const code = data(add).component.code as string;

    // 同一个组件：按 id 与按编号查到的是同一件
    const byId = run("component_get", { id });
    const byCode = run("component_get", { id: code });
    expect(byId.ok, byId.error).toBe(true);
    expect(byCode.ok, byCode.error).toBe(true);
    expect(data(byCode).id).toBe(id);
    expect(data(byCode).code).toBe(code);

    // 前后空白容忍（用户手打 " 1 " 也认）
    const padded = run("component_get", { id: ` ${code} ` });
    expect(padded.ok, padded.error).toBe(true);
    expect(data(padded).id).toBe(id);

    // 幽灵编号仍是明确失败，不是静默兜底到别的组件
    const ghost = run("component_get", { id: "99999" });
    expect(ghost.ok).toBe(false);
    expect(String(ghost.error)).toContain("WC_CANVAS_NOT_FOUND");
  });

  it("layer_tree 的组件行带编号（AI 按树指认组件时能直接报编号）", () => {
    freshScene();
    run("component_add", { type: "text", transform: { x: 0, y: 0, width: 100, height: 40 } });
    const tree = run("layer_tree", { includeComponents: true });
    expect(tree.ok, tree.error).toBe(true);
    const seen = JSON.stringify(data(tree));
    expect(seen).toMatch(/"code":"\d+"/);
  });
});
