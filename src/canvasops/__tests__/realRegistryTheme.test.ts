/**
 * 刀 72 · 主题在**真 store** 上的往返账：回包说"主题开了"，画布/产物/重开是不是真的认（第七十轮）
 *
 * 这本账的来源是实测而不是猜：AI 反推作业里 `theme_set` 是"主题风格"那一格的唯一入口
 * （kickoffBrief 明写"配色用你从 CSS 抄到的真值走 theme_set"），而目标站 CSS 能抄到的通常只有
 * brand/surface 的几枚真值。历轮 executor.test.ts 锁的是**假 ctx 上的语义**（"整包替换 ⇒ 未提的
 * 令牌应为 undefined"），而真世界对这份返回有另一套判据：
 *   - `shared/themeVars.ts:isSceneTheme` 全量校验：brand 七键 / surface 五键 / text 四键 /
 *     shape 四数值 + space 数组 / type.fontSize 九档，缺一即否；
 *   - 画布 `sceneThemeVarStyle`、产物 `buildSceneThemeCSS`、回读 `sceneApi.parseJsonOr(..., isSceneTheme)`
 *     三处一律"不通过 = 当没有"。
 * ⇒ 旧行为下 AI 拿到 `ok:true theme-opened`，**画布没变化、产物没变量、重开场景主题直接蒸发**，
 *   而库里已经躺着一份永远读不出来的 JSON。人手那条路（面板"从品牌色生成" = createStarterTheme）
 *   从来不产生这种包 —— 差的就是"AI 借不到同一个内核"。
 *
 * 本轮改动（只动 canvas_ops 这一面，编辑区一行未碰）：
 *   ① `gateTheme` 的两个整包分支在写入前用 `createStarterTheme` 基线补齐缺键，并在回包里加
 *      `theme-filled` 逐枚点名（基线值不许冒充目标站真值）；
 *   ② 局部更新不偷补（AI 只让改一枚就不该写整包），但改完仍残缺时报 `theme-incomplete`；
 *   ③ `undo-uncovered` 文案补全三件实测事实（撤不回 / 第一次 Ctrl+Z 空按 / redo 栈被清）。
 *
 * 因此本文件分四层：
 *   T1 往返同账：回包 data.theme 必须深等于真 store 的 theme，且真的过得了 isSceneTheme；
 *   T2 生效面：同一份主题在画布 style 与发布产物里都真的注入（且不被 undefined 污染）；
 *   T3 记账：补了要点名、补过的空请求不许占历史格、残破底座只提醒不偷改；
 *   T4 撤销账【现状登记】：主题撤不回、且这次调用吃掉一格 + 清 redo（对照 canvas_set 撤得动）。
 */
import { beforeAll, describe, expect, it } from "vitest";

import { executeCanvasOps, type CanvasOpsReply } from "../executor";
import { buildCtx } from "../realCtx";
import { componentRegistry, registerBuiltinComponents } from "../../editor/registry";
import { useEditorStore } from "../../store/editorStore";
import { useDirtyStore } from "../../store/editorStore/dirtyStore";
import { buildSceneThemeCSS, isSceneTheme, sceneThemeVarStyle } from "../../shared/themeVars";
import { generateHTML } from "../../codegen/engine";
import type { LayerNode } from "../../types/editor";
import type { SceneDSL } from "../../types/scene";

const SCENE_ID = "scene-reverse-theme";

/** 目标站真值：AI 从 CSS 里抄得到的就这几枚（故意只给半包，事故就是这么来的） */
const AI_BRAND = "#2f6bf6";
const AI_BG = "#f7f9fc";

function run(action: string, args: Record<string, unknown> = {}): CanvasOpsReply {
  const res = executeCanvasOps({ requestId: `th-${action}-${Math.random().toString(36).slice(2, 6)}`, action, args }, buildCtx({ sceneId: SCENE_ID, sceneName: "主题往返 e2e" }));
  return res as unknown as CanvasOpsReply;
}

const data = (r: CanvasOpsReply) => (r.data ?? {}) as Record<string, any>;
const codes = (r: CanvasOpsReply) => ((data(r).warnings ?? []) as Array<{ code: string }>).map((w) => w.code);
const details = (r: CanvasOpsReply) => ((data(r).warnings ?? []) as Array<{ code: string; detail: string }>);
const st = () => useEditorStore.getState();

/** 干净场景：清掉上一个 describe 的主题/件，历史栈归零（真机切场景就是这个前置） */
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

/** 装一件，产物才有正文可看 */
function addTitle(name: string) {
  const r = run("component_add", { type: "text", name, transform: { x: 80, y: 80, width: 640, height: 56 }, config: { content: name, fontSize: 40 } });
  expect(r.ok, r.error).toBe(true);
}

beforeAll(() => {
  if (componentRegistry.getAll().length === 0) registerBuiltinComponents();
});

describe("刀 72 · T1 往返同账 —— 回包说的主题必须就是真 store 里的主题", () => {
  beforeAll(freshScene);

  it("半包 theme_set：data.theme 深等于 store.theme，且这份主题过得了全量校验（不是「假开了」）", () => {
    expect(st().theme, "夹具不干净：起点就该没有主题").toBeNull();
    const r = run("theme_set", { theme: { scheme: "dark", brand: { primary: AI_BRAND }, surface: { background: AI_BG } } });
    expect(r.ok, r.error).toBe(true);
    const stored = st().theme as unknown as Record<string, any>;
    expect(stored, "回包 ok 而 store 没主题 = 第二本假账").toBeTruthy();
    expect(data(r).theme).toEqual(stored); // 回包与真 store 逐键同值
    expect(isSceneTheme(stored), "AI 收到的主题过不了 isSceneTheme ⇒ 画布/产物/回读三处都不认").toBe(true);
    expect(stored.scheme).toBe("dark");
    expect(stored.brand.primary).toBe(AI_BRAND); // AI 的真值绝不许被基线顶掉
    expect(stored.surface.background).toBe(AI_BG);
    expect(useDirtyStore.getState().isDirty, "主题写入没置脏 = 自动保存链路不会带走它").toBe(true);
  });

  it("AI 的「看一眼」入口：theme_get 报真状态；overview 只报开关不报令牌（现状，值得 AI 知道）", () => {
    const g = run("theme_get");
    expect(g.ok, g.error).toBe(true);
    expect(data(g).on).toBe(true);
    expect(data(g).theme).toEqual(st().theme);
    const ov = run("overview");
    expect(ov.ok, ov.error).toBe(true);
    expect(data(ov).scene.themeOn).toBe(true);
    // 现状登记：overview 只带 themeOn 布尔，不带令牌值 —— AI 想看当前配色必须再调 theme_get
    expect(JSON.stringify(data(ov))).not.toContain(AI_BRAND);
  });
});

describe("刀 72 · T2 生效面 —— 「开了」不够，画布与产物都得真的注入", () => {
  beforeAll(() => {
    freshScene();
    addTitle("主标题");
    const r = run("theme_set", { theme: { scheme: "light", brand: { primary: AI_BRAND }, surface: { background: AI_BG } } });
    expect(r.ok, r.error).toBe(true);
  });

  it("编辑区画布拿得到整套 --wc-* 变量（用户当场看得见 AI 干的事）", () => {
    const style = sceneThemeVarStyle(st().theme);
    expect(Object.keys(style).length, "画布一个变量都没注入 = 用户看到的还是默认皮肤").toBeGreaterThan(20);
    expect(style["--wc-primary"]).toBe(AI_BRAND);
    expect(style["--wc-bg"]).toBe(AI_BG);
    expect(Object.values(style).some((v) => v.includes("undefined")), `画布变量里混进了 undefined：${JSON.stringify(style)}`).toBe(false);
  });

  it("真 codegen 的产物里有 :root 主题块，且没有一枚令牌是 undefined", () => {
    const s = st();
    const exported = s.exportSceneWithViews();
    const scene = {
      id: SCENE_ID,
      name: "主题往返 e2e",
      status: "draft",
      views: exported.views,
      globalComponents: exported.globalComponents,
      canvasConfig: s.canvasConfig,
      theme: s.theme ?? undefined, // 与 SceneEditor 保存时同一份拼法（exportSceneWithViews 不含 theme）
    } as unknown as SceneDSL;

    const pages = generateHTML(scene);
    const html = pages.map((p) => p.html ?? "").join("\n");
    expect(html).toContain("--wc-primary");
    expect(html).toContain(`--wc-primary: ${AI_BRAND}`);
    expect(html, "产物被 undefined 污染（sceneThemeVarEntries 读到了空键）").not.toMatch(/--wc-[a-z0-9-]+:\s*undefined/);
    expect(buildSceneThemeCSS(s.theme)).toContain("--wc-fs-2xl"); // 基线补齐后九档字号是齐的
  });

  it("补齐必须点名：theme-filled 报出补了哪些键，不许让基线冒充目标站真值", () => {
    const r = run("theme_set", { theme: { full: true, scheme: "light", brand: { primary: "#111111" } } });
    expect(codes(r)).toContain("theme-filled");
    const w = details(r).find((x) => x.code === "theme-filled")!;
    expect(w.detail).toMatch(/缺 \d+ 枚令牌/);
    expect(w.detail).toContain("brand.primaryHover"); // 补的东西逐个报得出
  });

  it("全量包不该无病呻吟：完整的整包不产生 theme-filled", () => {
    expect(Object.keys(sceneThemeVarStyle(st().theme)).length, "先确认手上已是一份合法主题").toBeGreaterThan(20);
    const r = run("theme_set", { theme: { ...(st().theme as unknown as Record<string, unknown>), full: true } });
    expect(r.ok, r.error).toBe(true);
    expect(codes(r)).toContain("theme-replaced");
    expect(codes(r)).not.toContain("theme-filled");
    expect(isSceneTheme(st().theme)).toBe(true);
  });
});

describe("刀 72 · T3 记账边界 —— 空包不占格、局部不偷补、残破只提醒", () => {
  beforeAll(freshScene);

  it("非法分组 = 零改动，而且**不许在历史栈里占一格**（空请求不该吃掉用户的 Ctrl+Z）", () => {
    const histBefore = st().history.length;
    const r = run("theme_set", { theme: { colors: { primary: "#111" } } });
    expect(r.ok, r.error).toBe(true);
    expect(codes(r)).toContain("theme-empty");
    expect(st().theme).toBeNull();
    expect(st().history.length, "什么都没改还推了一格历史 ⇒ 用户按一次 Ctrl+Z 空按").toBe(histBefore);
  });

  it("局部更新只改给的那一枚：不补别的键、不动 scheme", () => {
    run("theme_set", { theme: { scheme: "light", brand: { primary: AI_BRAND } } });
    const before = st().theme as unknown as Record<string, any>;
    const r = run("theme_set", { theme: { brand: { primary: "#abcdef" } } });
    expect(data(r).mode).toBe("patch");
    const after = st().theme as unknown as Record<string, any>;
    expect(after.brand.primary).toBe("#abcdef");
    expect(after.brand.accent).toBe(before.brand.accent); // 没提的令牌原样保留（局部语义不许变成整包）
    expect(after.scheme).toBe("light");
    expect(codes(r)).not.toContain("theme-filled");
  });

  it("残破底座（修复前落库的半成品）：局部更新后仍不生效，回包必须说 theme-incomplete", () => {
    // 直接写一份缺 text/shape/type 的"历史遗留"主题：本轮之前 theme_set 自己就会造成这种状态
    st().setSceneTheme({ scheme: "light", brand: { primary: "#123456" } } as never);
    expect(isSceneTheme(st().theme), "夹具就该是残破的").toBe(false);
    expect(sceneThemeVarStyle(st().theme)).toEqual({}); // 现场：画布确实看不见
    const r = run("theme_set", { theme: { brand: { primary: "#654321" } } });
    expect(r.ok, r.error).toBe(true);
    expect(codes(r)).toContain("theme-incomplete");
    const w = details(r).find((x) => x.code === "theme-incomplete")!;
    expect(w.detail).toContain("full:true"); // 得把出路告诉 AI，而不是只报个警
    expect(isSceneTheme(st().theme), "局部更新不许偷偷把底座补全").toBe(false);
  });
});

describe("刀 72 · T4【现状登记】主题的撤销账 —— 本轮不改承载层，锁住并说出口", () => {
  beforeAll(freshScene);

  it("theme_set 之后：Ctrl+Z 撤得回主题了（P1-2 把主题补进了撤销快照）", () => {
    freshScene();
    addTitle("可撤的件");
    const histLen = st().history.length;
    const idx = st().historyIndex;
    run("theme_set", { theme: { scheme: "dark", brand: { primary: AI_BRAND } } });
    expect(st().history.length, "整包写入仍会 pushHistory ⇒ 栈里多一格（§4 待拍板）").toBe(histLen + 1);
    expect(st().historyIndex).toBe(idx + 1);
    const before = JSON.stringify(st().theme);
    st().undo();
    expect(st().components.map((c) => c.name)).toEqual(["可撤的件"]);
    // 2026-11（P1-2）：主题进快照了 ⇒ 撤得回，不再是「空按：主题纹丝不动」
    expect(JSON.stringify(st().theme), "主题已进撤销快照，Ctrl+Z 撤得回").not.toBe(before);
  });

  it("它还会清空 redo 栈 —— 用户先前撤销掉的东西被这次主题写入永久抹掉", () => {
    freshScene();
    addTitle("第一件");
    addTitle("第二件");
    st().undo();
    expect(st().canRedo(), "夹具：撤销后应当可 redo").toBe(true);
    run("theme_set", { theme: { brand: { primary: "#0f0" } } });
    expect(st().canRedo(), "pushHistory 截断了 redo 段（现状如此，回包必须说）").toBe(false);
  });

  it("对照锁：canvas_set 改的画布背景撤得动 —— 与主题同属「已进快照」的一类", () => {
    freshScene();
    run("canvas_set", { background: { type: "solid", color: "#123456" } });
    expect((st().canvasConfig.background as { color?: string }).color).toBe("#123456");
    st().undo();
    expect((st().canvasConfig.background as { color?: string }).color).not.toBe("#123456");
  });

  it("回包把仍成立的边界一次说全（可撤销 / 占一格 / redo 被截断），不许只说一句", () => {
    const r = run("theme_set", { theme: { brand: { primary: "#abcabc" } } });
    const w = details(r).find((x) => x.code === "undo-uncovered");
    expect(w, "每次主题写入都必须带这本账").toBeTruthy();
    // 2026-11（P1-2）：「撤不回 / 空按」已不成立 ⇒ 警告必须换成真话
    expect(w!.detail).toContain("可通过 Ctrl+Z 撤销");
    expect(w!.detail).not.toContain("撤不回");
    expect(w!.detail).not.toContain("空按");
    expect(w!.detail).toContain("redo");
    expect(w!.detail).toContain("checkpoint_restore");
  });
});
