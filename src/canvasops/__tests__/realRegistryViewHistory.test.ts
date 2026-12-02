/**
 * 刀 71 · 视图动作的**撤销账**：回包说"历史栈清了"，真 store 上到底清没清（第六十九轮）
 *
 * 刀 70 锁住了"件按视图走、绑定按视图分账、产物按视图分页"，但 AI 批量作业里还有一本账没锁：
 * **用户按下 Ctrl+Z 的那一刻，能撤回来的是什么**。这不是洁癖 —— 反推作业的典型形态就是
 * "AI 在 A 页装完 → 切 B 页 → 装 → 删掉重来"，用户的第一个反悔动作永远是 Ctrl+Z。
 *
 * 执行器的回包早就替这件事立了话：
 *   - view_add  → warnings: history-wiped「新建视图会清空编辑器历史栈」
 *   - view_switch → warnings: view-switched「本次切换同时清空了历史栈」
 *   - view_remove → warnings: history-wiped「该视图及其组件已移除；撤销请用 checkpoint_restore」
 * 前两条在 store 里有对应实现（addView views.ts:32-33、switchView views.ts:97-98、
 * loadScene/loadSceneWithViews scene.ts:21/117）。**第三条没有**：`removeView` 删掉活动视图后
 * 把落点视图的件装上（views.ts:45-56），历史栈一格没清 —— 于是
 * **已删页的组件快照还躺在栈里**，用户按一次 Ctrl+Z 就把"已经删掉的那一页的件"吐到
 * 现在这页的画布上（跨页污染，且导出会把它们烘进这页的产物）。回包是假的，账也是错的。
 *
 * 本文件因此做三件事（顺序即作业顺序）：
 *   G1 把"视图动作 ⇒ 历史栈状态"逐条锁成回包说的那样（view_add / view_switch 为回归锁）；
 *   G2 红锁那条真缝：删**活动**视图后 canUndo 必须为假，且 undo() 不得把已删页的件落到现存页；
 *   G3 防过度修复：删**非活动**视图时活动页没换，历史栈必须一格不少、Ctrl+Z 仍撤得动本页改动。
 *
 * 末尾【现状登记】一节锁的是本轮**不改**的东西（交互绑定不进撤销快照），
 * 已作为 §4-⑨ 交给用户定性 —— 锁现状是为了改动时被测试拦住，不代表验收。
 */
import { beforeAll, describe, expect, it } from "vitest";

import { executeCanvasOps, type CanvasOpsReply } from "../executor";
import { buildCtx } from "../realCtx";
import { componentRegistry, registerBuiltinComponents } from "../../editor/registry";
import { useEditorStore } from "../../store/editorStore";
import type { LayerNode } from "../../types/editor";

const SCENE_ID = "scene-reverse-viewhistory";

function run(action: string, args: Record<string, unknown> = {}): CanvasOpsReply {
  const res = executeCanvasOps({ requestId: `vh-${action}-${Math.random().toString(36).slice(2, 6)}`, action, args }, buildCtx({ sceneId: SCENE_ID, sceneName: "反推撤销账 e2e" }));
  return res as unknown as CanvasOpsReply;
}

const data = (r: CanvasOpsReply) => (r.data ?? {}) as Record<string, any>;
const st = () => useEditorStore.getState();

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
  st().loadScene([], [rootLayer]);
  if (!(st().views ?? []).length) st().addView("首页");
}

/** 在当前活动视图装 n 个标题件（每装一件 = 历史栈推一格，见 components.ts 的写前 pushHistory） */
function fill(title: string, n: number) {
  const ops = Array.from({ length: n }, (_, i) => ({
    action: "component_add",
    args: { type: "text", name: `${title}${i + 1}`, transform: { x: 100, y: 80 + i * 80, width: 600, height: 48 }, config: { content: `${title}${i + 1}` } },
  }));
  const r = run("plan_apply", { ops });
  expect(r.ok, r.error).toBe(true);
}

/** 活动视图里的件名（顺序即画布顺序） */
const names = () => (st().components ?? []).map((c) => c.name);

/** form-button 的首个可绑事件：从真注册表取，不在测试里硬编码词表（同刀 70） */
function firstButtonEvent(): string {
  const doc = run("event_actions_doc", { componentType: "form-button" });
  expect(doc.ok, doc.error).toBe(true);
  const evRows: any[] = data(doc).sourceEvents;
  const name = evRows.map((e) => e.name)[0];
  expect(name, "真注册表没给出按钮事件 = 无从绑定").toBeTruthy();
  return name;
}

beforeAll(() => {
  if (componentRegistry.getAll().length === 0) registerBuiltinComponents();
});

describe("刀 71 · G1 —— 回包说清了历史栈，真 store 就得真清", () => {
  beforeAll(() => freshScene());

  let homeViewId = "";
  let prodViewId = "";

  it("装配首页 ⇒ 历史栈非空、canUndo 为真（撤销账的基准）", () => {
    homeViewId = st().activeViewId;
    expect(st().historyIndex, "刚 loadScene 完历史栈就该是空的").toBe(-1);
    fill("首页标题", 2);
    expect(names()).toEqual(["首页标题1", "首页标题2"]);
    expect(st().history.length, "写动作没推历史栈 = 用户 Ctrl+Z 无从谈起").toBeGreaterThan(0);
    expect(st().canUndo()).toBe(true);
  });

  it("view_add 回包 history-wiped ⇒ 真 store 的栈确实清了", () => {
    const r = run("view_add", { name: "产品" });
    expect(r.ok, r.error).toBe(true);
    prodViewId = data(r).viewId;
    expect((data(r).warnings as any[]).map((w) => w.code), "回包不再声明 history-wiped，本锁就该跟着改").toContain("history-wiped");
    expect(st().historyIndex, "addView 清了件却留着历史栈 = 回包说谎").toBe(-1);
    expect(st().canUndo()).toBe(false);
  });

  it("view_switch 回包说清栈 ⇒ 来回切都不留上页的撤销账", () => {
    fill("产品标题", 2);
    expect(st().canUndo()).toBe(true);
    const toHome = run("view_switch", { viewId: homeViewId });
    expect(toHome.ok, toHome.error).toBe(true);
    expect((data(toHome).warnings as any[]).map((w) => w.code)).toContain("view-switched");
    expect(st().canUndo(), "switchView 没清栈：Ctrl+Z 会把产品页的件撤到首页画布上").toBe(false);
    // 再切回去同样是零起点
    expect(run("view_switch", { viewId: prodViewId }).ok).toBe(true);
    expect(st().canUndo()).toBe(false);
  });

  it("撤销只作用于当前视图：首页 Ctrl+Z 永远碰不到产品页的件名", () => {
    // 注意本条锁的是"跨页不串"，不是"一次 Ctrl+Z 撤掉一次装配"（后者见文末【现状登记】）
    expect(run("view_switch", { viewId: homeViewId }).ok).toBe(true);
    fill("首页补充", 1);
    for (let i = 0; i < 12 && st().canUndo(); i++) st().undo();
    expect(
      names().filter((n) => n.startsWith("产品标题")),
      "撤销把产品页的件写进了首页画布",
    ).toEqual([]);
  });
});

describe("刀 71 · G2 —— 删活动视图必须连历史栈一起清（本轮真缝的红锁）", () => {
  let homeViewId = "";
  let prodViewId = "";
  let aboutViewId = "";

  beforeAll(() => {
    freshScene();
    homeViewId = st().activeViewId;
    fill("首页件", 1);
    expect(run("view_add", { name: "产品" }).ok).toBe(true);
    prodViewId = (data(run("view_list")).views as any[]).find((v) => v.name === "产品").id;
    fill("产品件", 2);
    expect(st().canUndo(), "前置条件：产品页此刻历史栈非空，否则这条锁不住东西").toBe(true);
  });

  it("view_remove 删的是活动视图 ⇒ canUndo 必须为假", () => {
    expect(st().activeViewId).toBe(prodViewId);
    const del = run("view_remove", { viewId: prodViewId });
    expect(del.ok, del.error).toBe(true);
    expect(st().activeViewId, "删完应落到剩下的首页").toBe(homeViewId);
    // 回包的话：「撤销请用 checkpoint_restore」—— 说这话的前提是历史栈确实不可用
    expect((data(del).warnings as any[]).map((w) => w.code), "回包不再声明 history-wiped，本锁就该跟着改").toContain("history-wiped");
    expect(st().canUndo(), "删活动视图后历史栈仍可用 = 回包与 store 不一致").toBe(false);
    const detail = String((data(del).warnings as any[]).find((w) => w.code === "history-wiped")?.detail ?? "");
    expect(detail, "删活动页必须把\"换页同时清空历史栈\"讲明白，AI 才知道要不要重做整页").toContain("清空了编辑器历史栈");
  });

  it("紧接着按 Ctrl+Z ⇒ 已删页的件不得出现在现存页的画布上", () => {
    const before = names();
    st().undo();
    expect(names(), "跨页污染：撤销把已删视图的组件快照吐到了当前视图").toEqual(before);
    expect(names()).toEqual(["首页件1"]);
  });

  it("删完再导出 ⇒ 产物里不许有已删页的件（撤销污染会烘进 HTML）", () => {
    const exported = st().exportSceneWithViews();
    const home = (exported.views ?? []).find((v) => v.id === homeViewId)!;
    expect((home.components ?? []).map((c: any) => c.name)).toEqual(["首页件1"]);
    expect(JSON.stringify(exported), "已删视图仍在导出账里").not.toContain("产品件");
  });

  it("删非活动视图：活动页没换 ⇒ 历史栈一格不许少（防过度修复）", () => {
    freshScene();
    homeViewId = st().activeViewId;
    fill("首页件", 3);
    expect(run("view_add", { name: "关于" }).ok).toBe(true);
    aboutViewId = (data(run("view_list")).views as any[]).find((v) => v.name === "关于").id;
    // 回到首页干活，再删"关于"（非活动页）
    expect(run("view_switch", { viewId: homeViewId }).ok).toBe(true);
    fill("首页追加", 1);
    const depthBefore = st().history.length;
    const idxBefore = st().historyIndex;
    expect(st().activeViewId).toBe(homeViewId);
    const del = run("view_remove", { viewId: aboutViewId });
    expect(del.ok, del.error).toBe(true);
    expect(st().activeViewId, "删非活动页不该把用户从当前页带走").toBe(homeViewId);
    expect(st().history.length, "删非活动页却清了活动页的撤销账 = 过度修复").toBe(depthBefore);
    expect(st().historyIndex).toBe(idxBefore);
    expect(st().canUndo()).toBe(true);
    // 撤销账没被误伤 ⇒ 切换之后在本页做的改动照样撤得干净。
    // 终点是"切页前的页账"而不是空场：view_add / view_switch 本身就会清栈（G1 锁过），
    // 所以栈里只有切回来之后做的那一次装配 —— 撤到底就该回到 [首页件1..3]。
    for (let i = 0; i < 12 && st().canUndo(); i++) st().undo();
    expect(names(), "删非活动页之后，活动页切页后的装配应能全部撤掉").toEqual(["首页件1", "首页件2", "首页件3"]);
    // 回包分两种话术：删活动页说"清空了历史栈"，删非活动页说"本页撤销账保持原样"
    const detail = String((data(del).warnings as any[]).find((w) => w.code === "history-wiped")?.detail ?? "");
    expect(detail, "删非活动页却告知已清空历史栈 —— 话与账不符").toContain("撤销账保持原样");
  });
});

describe("刀 71 · 交互绑定进撤销快照（2026-11 · P1-2 已定性）", () => {
  beforeAll(() => freshScene());

  it("event_bind 推一格历史栈，undo 会把绑定一起撤回（不再留野绑定）", () => {
    fill("标题件", 1);
    const comps = st().components ?? [];
    const btn = run("plan_apply", { ops: [{ action: "component_add", args: { type: "form-button", name: "CTA件", transform: { x: 100, y: 300, width: 160, height: 44 }, config: { text: "点我" } } }] });
    expect(btn.ok, btn.error).toBe(true);
    const btnId = (st().components ?? []).find((c) => c.name === "CTA件")!.id;

    const depthBeforeBind = st().history.length;
    const bind = run("event_bind", { sourceComponentId: btnId, sourceEvent: firstButtonEvent(), targetComponentId: comps[0].id, targetAction: "toggleVisible" });
    expect(bind.ok, bind.error).toBe(true);
    expect(data(run("event_list")).total).toBe(1);
    expect(st().history.length, "addEventBinding 仍推栈（eventBindings.ts:9）").toBe(depthBeforeBind + 1);

    // 把整页装回来的件全撤掉：组件没了，**绑定也跟着撤了**
    while (st().canUndo()) st().undo();
    expect((st().components ?? []).length, "撤销账自己得是通的：全撤应回到空场").toBe(0);
    const rows = data(run("event_list")).eventBindings as any[];
    // 2026-11（P1-2）：HistoryEntry 加了 eventBindings 快照面 ⇒ 绑定随组件一起撤，
    // 不再留下"指向已删组件"的野绑定（接手卡 §4-⑨ 走的就是这条修法）。
    expect(rows).toHaveLength(0);
    expect(rows.find((r) => r.targetComponentId === comps[0].id), "野绑定：目标件已被撤掉，绑定还活着").toBeUndefined();
  });

  it("【现状登记】AI 装一件 ≠ 用户按一次 Ctrl+Z：一次撤销只退回中间态", () => {
    // component_add 在执行器里是"add → mergeConfig → mergeTransform → updateComponent(name)"
    // 四次 store 写入（executor.ts:1751-1762），每次写入各自推栈 ⇒ 栈顶那格的 before 是
    // "件已存在但还叫注册表默认名"。用户按一次 Ctrl+Z 看到的不是"件消失"，而是"件改了名"。
    // 与接手卡 §4-④（去抖 push 让第一次空按）同族，但**量级更硬**：AI 一次装配 = 4 次按压。
    freshScene();
    const n0 = (st().components ?? []).length;
    const add = run("component_add", { type: "text", name: "反推标题", transform: { x: 100, y: 90, width: 600, height: 48 }, config: { content: "反推标题", fontSize: 40 } });
    expect(add.ok, add.error).toBe(true);
    expect((st().components ?? []).length).toBe(n0 + 1);

    st().undo();
    const afterOne = st().components ?? [];
    expect(afterOne.length, "若哪天一次撤销就能撤掉整件，这条现状锁就该删掉并把 §4-⑩ 划掉").toBe(n0 + 1);
    expect(afterOne.some((c) => c.name === "反推标题"), "现状：件没消失，只是名字退回默认名").toBe(false);

    let presses = 1;
    while (st().canUndo() && (st().components ?? []).length > n0 && presses < 20) {
      st().undo();
      presses++;
    }
    expect((st().components ?? []).length, "撤到底应当回到装配前").toBe(n0);
    expect(presses, "撤掉一件所需的按压次数（>1 即撤销粒度不是一次动作）").toBeGreaterThan(1);
  });
});
