/**
 * 刀 70 · 多视图反推的整链 headless 锁（第六十八轮）
 *
 * 刀 69 接通了"装一座首页 → 发布成 HTML"那道缝，但真实站点不是一页：
 * 反推作业的标准动作是 **N 个页面各装各的、各绑各的、各发各的**。
 * 本文件按 AI 的真实作业顺序走这条多页链（真 store + 真注册表 + 真 codegen，
 * 中间仍然只经过 `executeCanvasOps(req, ctx)` 这张脸），锁三件事：
 *
 *   D 层（视图账）：view_add/view_switch 之后"件跟着视图走"——
 *     切页不串件、装配账按视图分列；
 *   E 层（交互账）：eventBindings 是**视图资产**。刀 69 时代的 store 里
 *     switchView 切走不存、切回不载（addView/removeView/loadSceneWithViews/
 *     exportSceneWithViews 四处都按视图处理，唯独这漏了），于是 A 页的绑定会
 *     跟着人跑到 B 页、A 页导出时反而丢绑定。本轮修缝，本文件就是那条缝的回归锁
 *     （没修之前，"E1 在 B 页列不到"这条测试必红）；
 *   F 层（产物账）：exportSceneWithViews → generateHTML 出 N 页产物，
 *     文件名按 view.path 派生（index/products/about），每页只带自己的文案与
 *     自己的交互脚本 —— 发布端与画布端同一份视图分账。
 *
 * 诚实边界不变：这里锁的是"通路"，不是真机（窗口通路 / 检查点 DB / 素材库仍欠）。
 */
import { beforeAll, describe, expect, it } from "vitest";

import { executeCanvasOps, type CanvasOpsReply } from "../executor";
import { buildCtx } from "../realCtx";
import { componentRegistry, registerBuiltinComponents } from "../../editor/registry";
import { useEditorStore } from "../../store/editorStore";
import { generateHTML } from "../../codegen/engine";
import type { LayerNode } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";

const SCENE_ID = "scene-reverse-multiview";

function run(action: string, args: Record<string, unknown> = {}): CanvasOpsReply {
  const res = executeCanvasOps({ requestId: `mv-${action}`, action, args }, buildCtx({ sceneId: SCENE_ID, sceneName: "反推多页 e2e" }));
  return res as unknown as CanvasOpsReply;
}

const data = (r: CanvasOpsReply) => (r.data ?? {}) as Record<string, any>;

const HOME_H1 = "首页 · 让每个站都能被运维";
const PROD_H1 = "产品页 · 组件即资产";
const ABOUT_H1 = "关于页 · 我们做工程不是拼图";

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
  const st = useEditorStore.getState();
  if (!(st.views ?? []).length) st.addView("首页");
}

beforeAll(() => {
  if (componentRegistry.getAll().length === 0) registerBuiltinComponents();
});

/** 每页装一个标题 + 一个按钮；按钮 id 记下来给交互账用 */
let homeBtnId = "";
let prodBtnId = "";
let aboutBtnId = "";
let prodViewId = "";
let aboutViewId = "";
let homeViewId = "";
let prodBindId = "";
let aboutBindId = "";

/** form-button 的首个可绑事件：从注册表本体取，不在测试里硬编码词表 */
function firstButtonEvent(): string {
  const doc = run("event_actions_doc", { componentType: "form-button" });
  expect(doc.ok, doc.error).toBe(true);
  const evRows: any[] = data(doc).sourceEvents;
  expect(Array.isArray(evRows), "传 componentType 时 sourceEvents 应为扁平数组（刀 69 实测形状）").toBe(true);
  const name = evRows.map((e) => e.name)[0];
  expect(name, "真注册表没给出按钮事件 = 无从绑定").toBeTruthy();
  return name;
}

/** 在当前活动视图里给 (按钮 → 本页标题) 绑一条 toggleVisible，返回绑定 id */
function bindOnActiveView(btnId: string): string {
  const comps = useEditorStore.getState().components ?? [];
  const title = comps.find((c) => /主标题$/.test(c.name));
  expect(title, "当前视图里没找到本页主标题").toBeTruthy();
  const bind = run("event_bind", { sourceComponentId: btnId, sourceEvent: firstButtonEvent(), targetComponentId: title!.id, targetAction: "toggleVisible" });
  expect(bind.ok, bind.error).toBe(true);
  return data(bind).eventBinding.id;
}

describe("刀 70 · D 层 —— 视图账：件跟着视图走", () => {
  beforeAll(() => freshScene());

  it("装配首页（活动视图 = 第 0 页）", () => {
    const r = run("plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text", name: "首页主标题", transform: { x: 120, y: 80, width: 900, height: 64 }, config: { content: HOME_H1, fontSize: 48 } } },
        { action: "component_add", args: { type: "form-button", name: "首页CTA", transform: { x: 120, y: 180, width: 160, height: 44 }, config: { text: "免费试用" } } },
      ],
    });
    expect(r.ok, r.error).toBe(true);
    homeBtnId = (useEditorStore.getState().components ?? []).find((c) => c.name === "首页CTA")!.id;
    homeViewId = useEditorStore.getState().activeViewId;
    expect((useEditorStore.getState().components ?? []).length).toBe(2);
  });

  it("view_add 第二页：新页是空场，第一页的件留在第一页", () => {
    const r = run("view_add", { name: "产品" });
    expect(r.ok, r.error).toBe(true);
    prodViewId = data(r).viewId;
    expect(prodViewId, "view_add 不回 viewId = AI 没法切回去").toBeTruthy();
    expect(useEditorStore.getState().activeViewId).toBe(prodViewId);
    expect(useEditorStore.getState().components ?? [], "新视图不该带着上一页的件").toHaveLength(0);
    const list = run("view_list");
    expect(list.ok, list.error).toBe(true);
    const views = data(list).views as any[];
    expect(views.length).toBe(2);
    const home = views.find((v) => v.id === homeViewId)!;
    expect(home.componentCount, "addView 没把活动件存进视图账").toBe(2);
    // 新视图必须有自己的默认层：装配没有落点等于 AI 上来就撞墙
    const layers = run("layer_tree");
    expect(layers.ok, layers.error).toBe(true);
    expect(JSON.stringify(data(layers))).toContain("默认图层");
  });

  it("逐页装配：产品页、关于页各装各的，画布只见当前页", () => {
    expect(run("plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text", name: "产品主标题", transform: { x: 120, y: 80, width: 900, height: 64 }, config: { content: PROD_H1, fontSize: 44 } } },
        { action: "component_add", args: { type: "form-button", name: "产品CTA", transform: { x: 120, y: 180, width: 160, height: 44 }, config: { text: "看价格" } } },
      ],
    }).ok).toBe(true);
    prodBtnId = (useEditorStore.getState().components ?? []).find((c) => c.name === "产品CTA")!.id;

    const addAbout = run("view_add", { name: "关于" });
    expect(addAbout.ok, addAbout.error).toBe(true);
    aboutViewId = data(addAbout).viewId;

    expect(run("plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text", name: "关于主标题", transform: { x: 120, y: 80, width: 900, height: 64 }, config: { content: ABOUT_H1, fontSize: 44 } } },
        { action: "component_add", args: { type: "form-button", name: "关于CTA", transform: { x: 120, y: 180, width: 160, height: 44 }, config: { text: "联系我们" } } },
      ],
    }).ok).toBe(true);
    aboutBtnId = (useEditorStore.getState().components ?? []).find((c) => c.name === "关于CTA")!.id;

    const names = (useEditorStore.getState().components ?? []).map((c) => c.name);
    expect(names, "画布混进了别的页的件").toEqual(["关于主标题", "关于CTA"]);
  });

  it("view_switch 往返：件按视图归位，来回切不重不漏", () => {
    const toHome = run("view_switch", { viewId: homeViewId });
    expect(toHome.ok, toHome.error).toBe(true);
    expect((useEditorStore.getState().components ?? []).map((c) => c.name)).toEqual(["首页主标题", "首页CTA"]);
    const toProd = run("view_switch", { viewId: prodViewId });
    expect(toProd.ok, toProd.error).toBe(true);
    expect((useEditorStore.getState().components ?? []).map((c) => c.name)).toEqual(["产品主标题", "产品CTA"]);
    // 不存在的路径必须诚实拒绝，而不是"ok 但屏幕不动"
    const ghost = run("view_switch", { viewId: "view-不存在" });
    expect(ghost.ok).toBe(false);
    expect(String(ghost.error)).toContain("不存在");
  });
});

describe("刀 70 · E 层 —— 交互账：eventBindings 是视图资产（本轮修复的回归锁）", () => {
  // 依赖上一 describe 的活动视图（当前 = 产品页）
  it("在关于页绑一条：只在关于页可见", () => {
    expect(run("view_switch", { viewId: aboutViewId }).ok).toBe(true);
    aboutBindId = bindOnActiveView(aboutBtnId);
    const list = run("event_list");
    expect(list.ok, list.error).toBe(true);
    expect(data(list).total).toBe(1);
  });

  it("切到产品页：关于页的绑定不许跟过来（修缝前这条必红）", () => {
    expect(run("view_switch", { viewId: prodViewId }).ok).toBe(true);
    const list = run("event_list");
    expect(data(list).total, "A 页的绑定跑到 B 页 —— switchView 漏载视图绑定").toBe(0);
    prodBindId = bindOnActiveView(prodBtnId);
    expect(data(run("event_list")).total).toBe(1);
  });

  it("跨页解绑被闸门拒绝：在首页解产品页的绑定 = 不在当前活动视图", () => {
    expect(run("view_switch", { viewId: homeViewId }).ok).toBe(true);
    expect(data(run("event_list")).total, "首页没绑过交互，列表必须为空").toBe(0);
    const del = run("event_unbind", { id: prodBindId });
    expect(del.ok).toBe(false);
    expect(String(del.error)).toContain("不在当前活动视图");
    // 顺手把"看不见 ≠ 摸得着"钉死：活动视图是首页时，别人的绑定列不到也删不掉
    const delAboutToo = run("event_unbind", { id: aboutBindId });
    expect(delAboutToo.ok).toBe(false);
    expect(String(delAboutToo.error)).toContain("不在当前活动视图");
    // 拒绝之后产品页的账不许被动过
    expect(run("view_switch", { viewId: prodViewId }).ok).toBe(true);
    const rows = data(run("event_list")).eventBindings as any[];
    expect(rows.map((b) => b.id)).toEqual([prodBindId]);
  });

  it("绑定的两端也必须是本页的件：跨页目标件同样过不了闸门", () => {
    // 当前 = 产品页；拿关于页的按钮当源件（不在本视图组件表里）
    const cross = run("event_bind", { sourceComponentId: aboutBtnId, sourceEvent: firstButtonEvent(), targetComponentId: prodBtnId, targetAction: "toggleVisible" });
    expect(cross.ok, "跨页源件居然绑上了 —— 闸门没按活动视图校验").toBe(false);
  });
});

describe("刀 70 · F 层 —— 产物账：导出与发布按视图分页", () => {
  it("三页各挂源站路径：view_set_path 归一后写进视图账", () => {
    for (const [id, path] of [[homeViewId, "/"], [prodViewId, "/products/"], [aboutViewId, "/about"]] as const) {
      const r = run("view_set_path", { viewId: id, path });
      expect(r.ok, r.error).toBe(true);
    }
    const norm = run("view_set_path", { viewId: prodViewId, path: "/products/" });
    expect(norm.ok, norm.error).toBe(true);
    const prod = (data(norm).views as any[]).find((v) => v.id === prodViewId)!;
    expect(prod.path, "尾部斜杠没裁：/products/ 与 /products 会产出两个名字").toBe("/products");
  });

  it("导出 → generateHTML：三页产物，文件名按 path 派生", () => {
    expect(run("view_switch", { viewId: homeViewId }).ok).toBe(true);
    const st = useEditorStore.getState();
    const exported = st.exportSceneWithViews();
    expect((exported.views ?? []).length).toBe(3);
    const scene = {
      id: SCENE_ID,
      name: "反推多页 e2e",
      status: "draft",
      views: exported.views,
      globalComponents: exported.globalComponents,
      canvasConfig: st.canvasConfig,
      activeViewId: exported.activeViewId,
    } as unknown as SceneDSL;

    const pages = generateHTML(scene);
    const byName = new Map(pages.map((p) => [p.filename, p.html ?? ""]));
    expect([...byName.keys()], `产物文件名不对：${[...byName.keys()].join(",")}`).toEqual(["index.html", "products.html", "about.html"]);

    // 每页只带自己的文案与自己的件
    expect(byName.get("index.html")).toContain(HOME_H1);
    expect(byName.get("index.html"), "首页产物连自己的按钮都没烘出来").toContain(homeBtnId);
    expect(byName.get("index.html")).not.toContain(PROD_H1);
    expect(byName.get("products.html")).toContain(PROD_H1);
    expect(byName.get("products.html")).not.toContain(ABOUT_H1);
    expect(byName.get("about.html")).toContain(ABOUT_H1);
    expect(byName.get("about.html")).not.toContain(HOME_H1);

    // 交互按视图分账：脚本里有 `// click → toggleVisible: src → tgt` 行，没绑的页不许出现动作名
    expect(byName.get("products.html")).toContain(prodBtnId);
    expect(byName.get("products.html"), "产品页产物丢了交互脚本").toContain("toggleVisible");
    expect(byName.get("about.html")).toContain(aboutBtnId);
    expect(byName.get("about.html")).toContain("toggleVisible");
    expect(byName.get("index.html"), "首页产物里混进了别的页的交互脚本").not.toContain("toggleVisible");
    expect(byName.get("index.html")).not.toContain(prodBtnId);
    expect(byName.get("index.html")).not.toContain(aboutBtnId);
    expect(byName.get("about.html")).not.toContain(prodBtnId);

    // 导航映射齐全：运行时 switchView 查表要能查到全部三页的产物文件名
    const homeHtml = byName.get("index.html")!;
    expect(homeHtml).toContain("__WC_NAV_MAP");
    expect(homeHtml).toContain("products.html");
    expect(homeHtml).toContain("about.html");
  });

  it("视图删除按真 store 走：删一页不伤另一页的账，最后一页拒删", () => {
    const del = run("view_remove", { viewId: aboutViewId });
    expect(del.ok, del.error).toBe(true);
    const toProd = run("view_switch", { viewId: prodViewId });
    expect(toProd.ok, toProd.error).toBe(true);
    expect((useEditorStore.getState().components ?? []).map((c) => c.name)).toEqual(["产品主标题", "产品CTA"]);
    expect(data(run("event_list")).total, "删视图不该顺手清掉另一页的绑定").toBe(1);
    const homeLeft = run("view_switch", { viewId: homeViewId });
    expect(homeLeft.ok).toBe(true);
    const delHome = run("view_remove", { viewId: homeViewId });
    expect(delHome.ok).toBe(true);
    const lastOne = run("view_remove", { viewId: prodViewId });
    expect(lastOne.ok).toBe(false);
    expect(String(lastOne.error)).toContain("拒绝删除");
    // 最后一页的件与绑定仍在活动视图上
    expect((useEditorStore.getState().components ?? []).length).toBe(2);
  });
});

describe("component_list 跨视图读取（盲区消除 · 安全机制强化）", () => {
  it("显式 viewId 可列非活动视图；listedViewId 如实回显；拼错的 viewId 报 NOT_FOUND 不静默", () => {
    freshScene();
    const firstViewId = data(run("view_list")).views[0].id as string;
    const added = run("view_add", { name: "关于" });
    expect(added.ok, added.error).toBe(true);
    const aboutId = data(added).viewId as string;

    // 各页各装一件
    expect(run("view_switch", { viewId: aboutId }).ok).toBe(true);
    const mkAbout = run("component_add", {
      type: "text",
      config: { content: "关于页文本" },
      transform: { x: 10, y: 10, width: 200, height: 40 },
    });
    expect(mkAbout.ok, mkAbout.error).toBe(true);
    expect(run("view_switch", { viewId: firstViewId }).ok).toBe(true);
    const mkHome = run("component_add", {
      type: "text",
      config: { content: "首页文本" },
      transform: { x: 10, y: 10, width: 200, height: 40 },
    });
    expect(mkHome.ok, mkHome.error).toBe(true);

    // 跨视图列：人站在首页，也能看清关于页有什么 —— 盲区消除的核心断言
    const cross = run("component_list", { viewId: aboutId });
    expect(cross.ok, cross.error).toBe(true);
    const cd = data(cross);
    expect(cd.listedViewId).toBe(aboutId);
    expect(cd.listedViewActive).toBe(false);
    expect((cd.items as Array<{ name: string; id: string }>).length).toBe(1);
    // 组件 name 是注册表默认名（"文本"），不是 config.content —— 别在这里断言文案
    expect((cd.items as Array<{ name: string }>)[0].name).toContain("文本");
    expect(String(cd.crossViewNote)).toContain("写动作仍落在当前活动视图");

    // 活动视图照旧 + 拼错的 viewId 绝不静默返回空列表
    const self = run("component_list", {});
    expect(data(self).listedViewActive).toBe(true);
    const bad = run("component_list", { viewId: "nope" });
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toContain("WC_CANVAS_NOT_FOUND");
  });
});
