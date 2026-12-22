/**
 * 第四十四轮 · 刀 44：canvas_ops 执行器语义锁。
 *
 * 这一层是"AI 直接操作编辑器"的唯一裁决面，锁的就是三件不许漂的事：
 * 1. **键闸门**：注册表没有的键必须被丢弃并记名（AI 幻觉字段不许进画布）；
 * 2. **值闸门**：非纯 JSON / NaN / 函数不许进 config，transform 只认 5 个数值键；
 * 3. **拒写与不猜测**：不存在的类型/组件、被锁定的组件 → 整条拒绝且**零副作用**
 *    （宁可让 AI 重试，也不许"部分生效"却报告成功）。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ASSEMBLY_DIGEST_MAX_LAYERS,
  BREAKPOINT_CANVAS_WIDTH,
  buildAssemblyDigest,
  executeCanvasOps,
  gateConfig,
  gateResponsiveTransformOverrides,
  gateTransform,
  MOVE_BATCH_MAX,
  ALIGN_BATCH_MAX,
  type OpsComponent,
  type OpsCtx,
  type OpsLayer,
  type OpsRegistryDef,
} from "../executor";
import type { CatalogEntry } from "../registryCatalog";
import { CAPABILITY_REGISTRY, SCENE_WRITE_ACTIONS } from "../capabilities";
import { getEventsForComponent } from "../../editor/utils/eventActionRegistry";
import { BREAKPOINTS, getEffectiveTransform, type SceneComponent } from "../../types/editor";

const TEXT_DEF: OpsRegistryDef = {
  type: "text",
  name: "文本",
  defaultConfig: { content: "hello", color: "#000" },
  configSchema: [
    { key: "content", label: "内容", type: "text" },
    { key: "fontSize", label: "字号", type: "number" },
    { key: "color", label: "颜色", type: "color" },
  ],
};

const BARE_DEF: OpsRegistryDef = { type: "bare", name: "无 schema 件" };

function comp(over: Partial<OpsComponent> = {}): OpsComponent {
  return {
    id: over.id ?? "c1",
    type: over.type ?? "text",
    name: over.name ?? "文本",
    transform: { x: 0, y: 0, width: 100, height: 40, ...(over.transform ?? {}) },
    layerId: over.layerId ?? "L1",
    parentId: over.parentId ?? null,
    children: over.children ?? [],
    visible: over.visible ?? true,
    locked: over.locked ?? false,
    zIndex: over.zIndex ?? 1,
    config: over.config ?? { content: "hello" },
    // 刀 93：件级样式/绑定/断点覆盖也要能从用例里造出来 —— 早先这个 fake 不抄这三个字段，
    // 于是"基线已有样式"的用例其实测的是空基线（假阴性）。fake 少抄一个字段比少一个测试更坏。
    ...(over.style !== undefined ? { style: over.style } : {}),
    ...(over.bindings !== undefined ? { bindings: over.bindings } : {}),
    ...(over.responsiveOverrides !== undefined ? { responsiveOverrides: over.responsiveOverrides } : {}),
  };
}

/** 内存 fake：把写动作记进 calls，方便断言"拒绝时零副作用" */
type FakeView = { id: string; name: string; path?: string; components: Array<{ id: string }> };

function makeCtx(
  over: {
    ready?: boolean;
    comps?: OpsComponent[];
    theme?: Record<string, unknown> | null;
    canvas?: Record<string, unknown>;
    views?: FakeView[];
    api?: Record<string, unknown>;
    dataSources?: Array<Record<string, unknown>>;
    eventDefinitions?: Array<Record<string, unknown>>;
    catalog?: CatalogEntry[];
    bindings?: Array<Record<string, unknown>>;
    layers?: OpsLayer[];
    /** 刀 64：断点用例用（真宿主 sceneMeta 一定带 activeBreakpoint，缺了就测不到覆盖值那条警告） */
    breakpoint?: string;
    /** 层 1：额外的注册表定义（带 configKeys 的展开键表） */
    defs?: OpsRegistryDef[];
  } = {},
) {
  const comps = over.comps ?? [comp()];
  // 刀 47C：默认给一个含 L1 的层表（comp() 默认 layerId=L1），layer_tree 用例可整体覆盖
  const layers: OpsLayer[] = over.layers ?? [
    { id: "L1", name: "默认图层", type: "layer", parentId: null, children: [], order: 0, visible: true, locked: false, opacity: 1, isDefault: true },
  ];
  const calls: string[] = [];
  let theme: Record<string, unknown> | null = over.theme === undefined ? null : over.theme;
  let canvas: Record<string, unknown> = over.canvas ?? { width: 1920, height: 1080, fitMode: "width-fill", background: { type: "solid", color: "#fff" } };
  let views: FakeView[] = (over.views ?? [{ id: "v1", name: "首页", components: [{ id: "c1" }] }]).map((v) => ({ ...v, components: [...v.components] }));
  let activeView = views[0]?.id ?? "";
  let api: Record<string, unknown> = { ...(over.api ?? { baseUrl: "", authEnabled: false, siteMode: "auto" }) };
  let dataSources: Array<Record<string, unknown>> = (over.dataSources ?? []).map((d) => ({ ...d }));
  let eventDefinitions: Array<Record<string, unknown>> = (over.eventDefinitions ?? []).map((d) => ({ ...d }));
  const catalog = over.catalog ?? [];
  let bindings: Array<Record<string, unknown>> = (over.bindings ?? []).map((b) => ({ ...b }));
  let seq = 0;
  // 刀 64：撤销栈（pushHistoryBoundary 的替身，见下方注释）
  const history: OpsComponent[][] = [];
  const ctx: OpsCtx = {
    isReady: () => over.ready !== false,
    // 刀 64：activeBreakpoint 真宿主一定会带（host.tsx sceneMeta），fake 缺它就等于让
    // "非 desktop 断点写的是覆盖值"那条警告永远走不到 —— 断点用例要能自己造出来
    sceneMeta: () => ({ sceneId: "s1", activeViewId: "v1", activeBreakpoint: over.breakpoint ?? "desktop" }),
    // 跨视图读取与真宿主同形：缺省/当前视图回 comps，其他视图回该视图的 v.components
    listComponents: (viewId?: string) => {
      if (!viewId || viewId === activeView) return comps;
      const target = views.find((v) => v.id === viewId);
      return target ? ([...target.components] as unknown as OpsComponent[]) : [];
    },
    getComponent: (id) => comps.find((c) => c.id === id),
    // 真实 host 每次调用都 map 成新对象（host.tsx 的 layerToOps），不是把 store 里的活对象递出去。
    // fake 必须同样递拷贝：否则"写前抄的快照"与"写后的活对象"是同一个引用，执行器里那种
    // from==to 的假账会被无声吞掉（第五十一轮就是这么撞出来的）。
    layers: () => layers.map((l) => ({ ...l, children: [...(l.children ?? [])] })),
    registryGet: (t) => {
      const extra = over.defs?.find((d) => d.type === t);
      if (extra) return extra;
      return t === "text" ? TEXT_DEF : t === "bare" ? BARE_DEF : undefined;
    },
    addComponent: (type, opts) => {
      calls.push(`add:${type}`);
      const def = ctx.registryGet(type);
      if (!def) return null;
      const created = comp({
        id: `n${++seq}`,
        type,
        name: def.name ?? type,
        config: { ...(def.defaultConfig ?? {}) },
        transform: { x: opts?.position?.x ?? 0, y: opts?.position?.y ?? 0, width: 200, height: 60 },
        parentId: opts?.parentId ?? null,
        // 分家防线测试的前提：fake 与真 store 同形 —— 显式 layerId 必须真落到件上，
        // 否则 component_add 回包的 landedLayer 会把"传了 L2"报成"落在 L1"（假账）。
        ...(opts?.layerId ? { layerId: opts.layerId } : {}),
      });
      comps.push(created);
      return created;
    },
    updateComponent: (id, patch) => {
      calls.push(`update:${id}:${Object.keys(patch).sort().join("+")}`);
      const target = comps.find((c) => c.id === id);
      if (target) Object.assign(target, patch);
    },
    mergeConfig: (id, config) => {
      calls.push(`config:${id}:${Object.keys(config).sort().join("+")}`);
      const target = comps.find((c) => c.id === id);
      if (target) target.config = { ...target.config, ...config };
    },
    // 层 2：config 的增删一步到位。fake 必须与真 store 同形 ——
    // 真 store（updateComponentConfigPatch）是「先删后写、同键以写为准」，
    // fake 少抄这一条，测出来的删键语义就是假的。
    patchConfig: (id, patch) => {
      calls.push(`patchConfig:${id}:set=${Object.keys(patch.set ?? {}).sort().join("+")}:rm=${(patch.remove ?? []).sort().join("+")}`);
      const target = comps.find((c) => c.id === id);
      if (!target) return;
      const next: Record<string, unknown> = { ...target.config };
      for (const k of patch.remove ?? []) delete next[k];
      Object.assign(next, patch.set ?? {});
      target.config = next;
    },
    mergeTransform: (id, t, bp) => {
      // 落点与真 store 同形：bp 省略 = 跟随当前活动断点；显式给 = 强制那个基准
      // （store 的 updateComponentTransform 就是这么分流的 —— fake 少抄这一条，
      //  测出来的"写到了哪里"就是假的）。
      const targetBp = bp ?? (over.breakpoint === "tablet" || over.breakpoint === "mobile" ? over.breakpoint : "desktop");
      calls.push(`transform:${id}:${Object.keys(t).sort().join("+")}`);
      const target = comps.find((c) => c.id === id);
      if (!target) return;
      if (targetBp !== "desktop") {
        const overrides = { ...(target.responsiveOverrides ?? {}) };
        const cur = { ...(overrides[targetBp] ?? {}) };
        cur.transform = { ...(cur.transform ?? {}), ...t };
        overrides[targetBp] = cur;
        target.responsiveOverrides = overrides;
        return;
      }
      target.transform = { ...target.transform, ...t };
    },
    removeComponent: (id) => {
      calls.push(`remove:${id}`);
      const at = comps.findIndex((c) => c.id === id);
      if (at >= 0) comps.splice(at, 1);
    },
    duplicateComponent: (id) => {
      calls.push(`duplicate:${id}`);
      const src = comps.find((c) => c.id === id);
      if (!src) return null;
      const created = comp({
        id: `n${++seq}`,
        type: src.type,
        name: `${src.name} (副本)`,
        config: { ...(src.config ?? {}) },
        transform: {
          x: src.transform.x + 20, y: src.transform.y + 20,
          width: src.transform.width, height: src.transform.height,
        },
        parentId: src.parentId ?? null,
      });
      comps.push(created);
      return created;
    },
    undo: () => { calls.push("undo"); },
    redo: () => { calls.push("redo"); },
    canUndo: () => calls.includes("undo") === false,
    canRedo: () => false,
    // 刀 93：件级样式/绑定。fake 刻意照真宿主（realCtx）的语义写：
    // null = 清字段、非 desktop 只动覆盖段的 style 半边、一次调用记一格（撤销账的替身）
    patchComponentStyle: (id, bp, style) => {
      calls.push(`style:${id}:${bp}`);
      const target = comps.find((c) => c.id === id);
      if (!target) return false;
      if (bp === "desktop") {
        target.style = style ?? undefined;
        return true;
      }
      const overrides = { ...(target.responsiveOverrides ?? {}) };
      const current = overrides[bp] ?? {};
      if (style) overrides[bp] = { ...current, style };
      else if (current.transform) overrides[bp] = { transform: current.transform };
      else delete overrides[bp];
      target.responsiveOverrides = Object.keys(overrides).length > 0 ? overrides : undefined;
      return true;
    },
    patchComponentBindings: (id, bindings) => {
      calls.push(`bindings:${id}:${bindings?.length ?? "clear"}`);
      const target = comps.find((c) => c.id === id);
      if (!target) return false;
      target.bindings = bindings && bindings.length > 0 ? bindings : undefined;
      return true;
    },
    // P0-3：断点 transform 覆盖（与上面的 style 半边镜像：写 transform 半边、保留 style 半边）
    patchComponentTransformOverride: (id, bp, transform) => {
      calls.push(`transformOverride:${id}:${bp}`);
      const target = comps.find((c) => c.id === id);
      if (!target) return false;
      const overrides = { ...(target.responsiveOverrides ?? {}) };
      const current = overrides[bp] ?? {};
      if (transform && Object.keys(transform).length > 0) {
        overrides[bp] = { ...current, transform };
      } else if (current.style) {
        overrides[bp] = { style: current.style };
      } else {
        delete overrides[bp];
      }
      target.responsiveOverrides = Object.keys(overrides).length > 0 ? overrides : undefined;
      return true;
    },
    canvasConfig: () => ({ ...canvas }),
    setCanvasConfig: (patch) => {
      calls.push(`canvas:${Object.keys(patch).sort().join("+")}`);
      // 模仿 store 的深合并语义（config.ts:16-21）：background 子块可只传一部分
      const bg = patch.background ? { ...(canvas.background as object), ...(patch.background as object) } : canvas.background;
      canvas = { ...canvas, ...patch, ...(bg ? { background: bg } : {}) };
    },
    theme: () => theme,
    setSceneTheme: (t) => {
      calls.push(t ? "theme:full" : "theme:off");
      theme = t ? { ...t } : null;
    },
    updateTheme: (patch) => {
      calls.push(`theme:patch:${Object.keys(patch).sort().join("+")}`);
      if (!theme) return; // store 的真实语义：无主题时静默 no-op（config.ts:63）
      const next: Record<string, unknown> = { ...theme };
      for (const [g, v] of Object.entries(patch)) next[g] = { ...(next[g] as object), ...v };
      theme = next;
    },

    // —— 刀 47B：视图 / 全局 API / 数据源 ——
    views: () => views.map((v) => ({ id: v.id, name: v.name, path: v.path ?? null, icon: null, componentCount: v.components.length, active: v.id === activeView })),
    addView: (name) => {
      calls.push(`view:add:${name}`);
      const id = `v${++seq}`;
      views.push({ id, name, components: [] });
      activeView = id;
      return id;
    },
    removeView: (viewId) => {
      calls.push(`view:remove:${viewId}`);
      views = views.filter((v) => v.id !== viewId);
      if (activeView === viewId) activeView = views[0]?.id ?? "";
    },
    switchView: (viewId) => {
      if (!views.some((v) => v.id === viewId)) return false;
      calls.push(`view:switch:${viewId}`);
      activeView = viewId;
      return true;
    },
    renameView: (viewId, name) => {
      calls.push(`view:rename:${viewId}`);
      const target = views.find((v) => v.id === viewId);
      if (target) target.name = name;
    },
    setViewPath: (viewId, path) => {
      calls.push(`view:path:${viewId}:${path ?? ""}`);
      const target = views.find((v) => v.id === viewId);
      if (!target) return;
      if (path === null) delete target.path;
      else target.path = path;
    },
    apiConfig: () => ({ ...api }),
    setApiConfig: (patch) => {
      calls.push(`api:${Object.keys(patch).sort().join("+")}`);
      api = { ...api, ...patch };
    },
    dataSources: () => dataSources.map((d) => ({ ...d })),
    addDataSource: (cfg) => {
      calls.push(`ds:add:${String(cfg.name ?? "")}`);
      const created = { id: `ds${++seq}`, ...cfg };
      dataSources.push(created);
      return created;
    },
    updateDataSource: (id, patch) => {
      const at = dataSources.findIndex((d) => d.id === id);
      if (at === -1) return false;
      calls.push(`ds:update:${id}`);
      dataSources[at] = { ...dataSources[at], ...patch };
      return true;
    },
    removeDataSource: (id) => {
      const at = dataSources.findIndex((d) => d.id === id);
      if (at === -1) return false;
      calls.push(`ds:remove:${id}`);
      dataSources.splice(at, 1);
      return true;
    },

    // —— 刀 48：批量事务的回滚基座（fake 用同构 JSON 存/取，语义等价真实宿主的快照回放）——
    // 刀 47D：layers 必须进这张表。真实宿主的 captureSnapshot 走 exportSceneWithViews()，
    // 活动视图的 layers 是它的一部分（scene.ts:132）；fake 少了这一项，"plan 回滚能救回层级"就是假验证。
    captureRaw: () =>
      JSON.stringify({ comps, views, activeView, canvas, theme, api, dataSources, eventDefinitions, seq, layers }),
    rollback: (raw) => {
      const saved = JSON.parse(raw) as {
        comps: OpsComponent[];
        views: FakeView[];
        activeView: string;
        canvas: Record<string, unknown>;
        theme: Record<string, unknown> | null;
        api: Record<string, unknown>;
        dataSources: Array<Record<string, unknown>>;
        eventDefinitions?: Array<Record<string, unknown>>;
        seq: number;
        layers?: OpsLayer[];
      };
      comps.length = 0;
      comps.push(...saved.comps);
      views = saved.views;
      activeView = saved.activeView;
      canvas = saved.canvas;
      theme = saved.theme;
      api = saved.api;
      dataSources = saved.dataSources;
      eventDefinitions = saved.eventDefinitions ?? [];
      seq = saved.seq;
      layers.length = 0;
      layers.push(...(saved.layers ?? []));
      calls.push("rollback");
    },

    catalog: () => catalog,
    scenes: () => [
      { id: "s1", name: "主站", status: "draft", viewCount: views.length, componentCount: comps.length, boundSiteId: null, localWorkdir: null, active: true },
      { id: "s2", name: "活动页", status: "published", viewCount: 1, componentCount: 3, boundSiteId: "site-9", localWorkdir: "/tmp/s2", active: false },
    ],

    // —— 刀 50：事件绑定 fake ——
    eventBindings: () => bindings.map((b) => ({ ...b })),
    addEventBinding: (cfg) => {
      calls.push(`bind:${String(cfg.targetAction ?? "")}`);
      const created = { id: `evt${++seq}`, ...cfg };
      bindings.push(created);
      return created;
    },
    updateEventBinding: (id, patch) => {
      calls.push(`bind:update:${id}`);
      const at = bindings.findIndex((b) => b.id === id);
      if (at >= 0) bindings[at] = { ...bindings[at], ...patch };
    },
    removeEventBinding: (id) => {
      calls.push(`bind:remove:${id}`);
      const at = bindings.findIndex((b) => b.id === id);
      if (at >= 0) bindings.splice(at, 1);
    },

    // —— 2026-11-27：站点级事件定义（先定义、再绑定）fake ——
    eventDefinitions: () => eventDefinitions.map((d) => ({ ...d })),
    addEventDefinition: (cfg) => {
      calls.push(`evtdef:add:${String(cfg.name ?? "")}`);
      const created = { id: `evtdef${++seq}`, ...cfg };
      eventDefinitions.push(created);
      return created;
    },
    updateEventDefinition: (id, patch) => {
      calls.push(`evtdef:update:${id}`);
      const at = eventDefinitions.findIndex((d) => d.id === id);
      if (at < 0) return false;
      eventDefinitions[at] = { ...eventDefinitions[at], ...patch };
      return true;
    },
    removeEventDefinition: (id) => {
      calls.push(`evtdef:remove:${id}`);
      const at = eventDefinitions.findIndex((d) => d.id === id);
      if (at < 0) return false;
      eventDefinitions.splice(at, 1);
      return true;
    },
    allEventBindings: () =>
      bindings.map((b) => ({
        viewId: activeView,
        viewName: views.find((v) => v.id === activeView)?.name ?? null,
        binding: { ...b },
      })),

    /* ── 刀 47D：图层写侧 fake ──
     * 刻意**不 import** 执行器里的 layerChildSubtree/layerSubtreeIds：这里的级联用另一套写法
     * （parentId 反查 + children 数组各算一遍），这样"执行器报的删除账"与"fake 真删掉的集合"
     * 是两条独立实现，对不上就会红 —— 共用一个函数等于让被测对象自己批自己的卷子。
     */
    addLayer: (kind, name, parentId) => {
      calls.push(`layer:add:${kind}:${parentId ?? "root"}`);
      const created: OpsLayer = {
        // 前缀刻意区别于预置层的 L*：真实 store 出 uuid 不会撞名，fake 撞名会让"写后回读"
        // （刀 61 起 layer_add 按 id find 回读）命中旧层 —— 替身制造的重叠 id 是替身的病，不是执行器的
        id: `NL${++seq}`,
        name: name ?? (kind === "group" ? "新建分组" : "新建图层"),
        type: kind,
        parentId: parentId ?? null,
        children: [],
        order: layers.filter((l) => (l.parentId ?? null) === (parentId ?? null)).length,
        visible: true,
        locked: false,
        opacity: 1,
      };
      layers.push(created);
      if (parentId) layers.find((l) => l.id === parentId)?.children.push(created.id);
      return created;
    },
    updateLayer: (id, patch) => {
      const at = layers.find((l) => l.id === id);
      if (!at) return false;
      calls.push(`layer:update:${id}:${Object.keys(patch).sort().join("+")}`);
      Object.assign(at, patch);
      return true;
    },
    moveLayer: (id, parentId, order) => {
      const at = layers.find((l) => l.id === id);
      if (!at) return false;
      calls.push(`layer:move:${id}->${parentId ?? "root"}${order === undefined ? "" : `@${order}`}`);
      const oldParent = layers.find((l) => (l.children ?? []).includes(id));
      if (oldParent) oldParent.children = (oldParent.children ?? []).filter((c) => c !== id);
      at.parentId = parentId;
      if (parentId) layers.find((l) => l.id === parentId)?.children.push(id);
      // 与 store 同形：省略 order 就排到同层兄弟末尾
      at.order = order ?? Math.max(0, layers.filter((l) => (l.parentId ?? null) === (parentId ?? null)).length - 1);
      return true;
    },
    removeLayer: (id) => {
      const found = layers.find((l) => l.id === id);
      if (!found || found.isDefault) return false; // store：默认层静默不删（layers.ts:53）
      calls.push(`layer:remove:${id}`);
      // 独立实现（只认 children，与 getLayerDescendants 同口径）
      const doomed = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const l of layers) {
          if (!doomed.has(l.id)) continue;
          for (const c of l.children ?? []) {
            if (!doomed.has(c)) { doomed.add(c); grew = true; }
          }
        }
      }
      for (let i = layers.length - 1; i >= 0; i -= 1) if (doomed.has(layers[i].id)) layers.splice(i, 1);
      for (let i = comps.length - 1; i >= 0; i -= 1) if (doomed.has(comps[i].layerId)) comps.splice(i, 1);
      return true;
    },
    moveComponentToLayer: (componentId, layerId) => {
      const at = comps.find((c) => c.id === componentId);
      if (!at) return false;
      calls.push(`comp:layer:${componentId}->${layerId}`);
      // 照真宿主语义（editorStore 的 moveComponentToLayer，2026-11 起）：连带整棵子树一起挪。
      // fake 若只改自己，就测不出「子件留在旧层 → 日后删旧层把子件连带删掉」这颗雷。
      const subtree = new Set<string>([componentId]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const c of comps) {
          if (c.parentId && subtree.has(c.parentId) && !subtree.has(c.id)) {
            subtree.add(c.id);
            grew = true;
          }
        }
      }
      for (const c of comps) if (subtree.has(c.id)) c.layerId = layerId;
      return true;
    },

    /* 刀 64：撤销边界的替身 —— 必须照 history.ts 的口径建模，不许偷懒成"记个名字"。
     * 真宿主 pushHistory 把**当前态**同时写进 before/after（history.ts:74-75），undo 回到该格
     * before（:24）。所以"批次开始前 push 一次"才等于"Ctrl+Z 能退回动手之前"；
     * 如果 fake 只是在 calls 里记一笔，那条承诺就是没被验证过的空话（§8：替身缺一个字段比缺一个测试更坏）。*/
    pushHistoryBoundary: (reason: string) => {
      calls.push(`history:${reason}`);
      history.push(comps.map((c) => ({ ...c, transform: { ...c.transform } })));
    },
  };
  return {
    ctx,
    comps,
    calls,
    /** 真 Ctrl+Z 的替身：回到最近一格边界的 before；没有边界 = 无事发生 */
    undoOnce: () => {
      const snap = history.pop();
      if (!snap) return false;
      comps.length = 0;
      comps.push(...snap);
      return true;
    },
    historyDepth: () => history.length,
    bindingsOf: () => bindings,
    canvasOf: () => canvas,
    themeOf: () => theme,
    viewsOf: () => views,
    apiOf: () => api,
    dsOf: () => dataSources,
  };
}

const run = (ctx: OpsCtx, action: string, args: Record<string, unknown> = {}) =>
  executeCanvasOps({ requestId: "r1", action, args }, ctx);

describe("canvas_ops 执行器 · 闸门与拒绝", () => {
  it("没有场景 → WC_CANVAS_NO_SCENE，且一个写动作都不落", () => {
    const { ctx, calls } = makeCtx({ ready: false });
    const r = run(ctx, "component_add", { type: "text" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_NO_SCENE");
    expect(calls).toEqual([]);
  });

  it("词表外动作 → WC_CANVAS_BAD_ACTION（错误里带词表，模型可自纠）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "delete_everything");
    expect(r.error).toContain("WC_CANVAS_BAD_ACTION");
    expect(r.error).toContain("component_add");
  });

  it("未知组件类型 → 拒绝且不创建", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "component_add", { type: "nope", config: { content: "x" } });
    expect(r.error).toContain("WC_CANVAS_NO_TYPE");
    expect(calls).toEqual([]);
  });

  it("注册表没有的 config 键 → 丢弃并记名，合法键照常落", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "component_add", {
      type: "text",
      config: { content: "标题", fontSize: 28, onClickHack: "() => {}", nested: { a: 1 } },
    });
    expect(r.ok).toBe(true);
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys.map((d) => d.key);
    expect(dropped).toContain("onClickHack");
    expect(dropped).toContain("nested"); // 嵌套对象不在白名单里，同样是越界键
    expect(calls.some((c) => c === "config:n1:content+fontSize")).toBe(true);
    expect((r.data as { component: { config: Record<string, unknown> } }).component.config).toEqual({
      content: "标题",
      color: "#000",
      fontSize: 28,
    });
  });

  it("值不是纯 JSON（函数 / NaN）→ 记 value-unserializable 或 key-not-in-schema", () => {
    const gate = gateConfig(
      { content: () => 1, fontSize: Number.NaN, color: "#fff" },
      TEXT_DEF,
    );
    expect(Object.keys(gate.accepted)).toEqual(["color"]);
    expect(gate.droppedKeys.map((d) => d.key).sort()).toEqual(["content", "fontSize"]);
    // NaN 也是"非纯 JSON"（无法序列化），归 value-unserializable；有限数值那条在 transform 闸门里锁
    expect(gate.droppedKeys.find((d) => d.key === "fontSize")?.reason).toContain("value-unserializable");
  });

  it("无 schema 可依时不猜：放行但打 schema-unknown 告警（宽松要留痕）", () => {
    const gate = gateConfig({ whatever: 1 }, BARE_DEF);
    expect(gate.accepted).toEqual({ whatever: 1 });
    expect(gate.warnings.map((w) => w.code)).toContain("schema-unknown");
  });

  it("锁定组件：改与删都拒绝，且零副作用", () => {
    const locked = makeCtx({ comps: [comp({ id: "c9", locked: true })] });
    const r1 = run(locked.ctx, "component_update", { id: "c9", config: { content: "改你试试" } });
    expect(r1.error).toContain("WC_CANVAS_LOCKED");
    const r2 = run(locked.ctx, "component_remove", { id: "c9" });
    expect(r2.error).toContain("WC_CANVAS_LOCKED");
    expect(locked.calls).toEqual([]);
    expect(locked.comps.find((c) => c.id === "c9")?.config.content).toBe("hello");
  });

  it("P0-2 锁定绕过修复：组件在锁定图层 / 锁定父组件内，改与删同样被拒（容器锁保护内部）", () => {
    const ctx = makeCtx({
      layers: [
        { id: "LK", name: "锁定图层", type: "layer", parentId: null, children: [], order: 0, visible: true, locked: true, opacity: 1 },
        { id: "L1", name: "默认图层", type: "layer", parentId: null, children: [], order: 1, visible: true, locked: false, opacity: 1 },
      ],
      comps: [
        comp({ id: "c1", layerId: "LK" }),
        comp({ id: "parent", locked: true }),
        comp({ id: "child", parentId: "parent" }),
        comp({ id: "c2", layerId: "L1" }),
      ],
    });
    // 锁定图层内的组件、被锁定父组件包裹的子组件：改与删都应被拒
    for (const id of ["c1", "child"]) {
      const u = run(ctx.ctx, "component_update", { id, config: { content: "改你试试" } });
      expect(u.error).toContain("WC_CANVAS_LOCKED");
      const d = run(ctx.ctx, "component_remove", { id });
      expect(d.error).toContain("WC_CANVAS_LOCKED");
    }
    // 未锁的同层普通组件仍可改 —— 证明闸门是按"祖先链"精确判定，不是一刀切锁死整层
    const okUpd = run(ctx.ctx, "component_update", { id: "c2", name: "改名" });
    expect(okUpd.error).toBeUndefined();
    expect(ctx.calls.some((c) => c.startsWith("update:c2"))).toBe(true);
    // 零副作用：被拒的两条路径不应留下任何写动作
    expect(ctx.calls.filter((c) => c.startsWith("update:c1") || c.startsWith("remove:child"))).toEqual([]);
  });

  it("不存在的组件 id → NOT_FOUND 且不动任何状态（AI 不许跨视图盲改）", () => {
    const { ctx, calls } = makeCtx();
    expect(run(ctx, "component_get", { id: "ghost" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(run(ctx, "component_update", { id: "ghost", name: "x" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(run(ctx, "component_remove", { id: "ghost" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(run(ctx, "component_add", { type: "text", parentId: "ghost" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(calls).toEqual([]);
  });

  it("transform 只认 5 个几何键 + scale：其余键（含塞进 transform 的 responsiveOverrides）丢弃并写明原因", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_update", {
      id: "c1",
      transform: { width: "320", height: 88, top: 10, responsiveOverrides: { mobile: {} } },
    });
    expect(r.ok).toBe(true);
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped.map((d) => d.key).sort()).toEqual(["responsiveOverrides", "top"]);
    expect(dropped.find((d) => d.key === "top")?.reason).toContain("rotation");
    expect((r.data as { component: { transform: { width: number } } }).component.transform.width).toBe(320);
  });

  it("P0-3：transform.scale 可写（{x,y} 同形校验；非法值丢弃并记名，不写坏几何）", () => {
    const { ctx, comps } = makeCtx();
    const ok = run(ctx, "component_update", { id: "c1", transform: { scale: { x: 2, y: 1.5 } } });
    expect(ok.ok).toBe(true);
    const dropped = (ok.data as { droppedKeys: Array<{ key: string }> }).droppedKeys;
    expect(dropped.map((d) => d.key)).not.toContain("scale");
    // 诚实性：编辑器画布不预览 scale，必须在回包里点名，不能让 AI 以为没写成功
    const warnings = (ok.data as { warnings: Array<{ code: string }> }).warnings;
    expect(warnings.map((w) => w.code)).toContain("scale-not-previewed");
    const written = comps.find((c) => c.id === "c1")?.transform as { scale?: { x: number; y: number } };
    expect(written.scale).toEqual({ x: 2, y: 1.5 });

    // 缺 y ⇒ 丢弃并记名，不落半成品 scale
    const bad = run(ctx, "component_update", { id: "c1", transform: { scale: { x: 2 } } });
    const badDropped = (bad.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(badDropped.map((d) => d.key)).toContain("scale");
    expect(badDropped.find((d) => d.key === "scale")?.reason).toContain("有限数值");
  });

  it("P0-3：args.responsiveOverrides 可显式写断点 transform 覆盖（不必先切编辑器断点）", () => {
    const { ctx, comps, calls } = makeCtx();
    const r = run(ctx, "component_update", {
      id: "c1",
      responsiveOverrides: { mobile: { transform: { x: 12, y: 34, width: 320 } } },
    });
    expect(r.ok).toBe(true);
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys;
    expect(dropped).toEqual([]);
    expect(calls.some((c) => c === "transformOverride:c1:mobile")).toBe(true);
    const ov = comps.find((c) => c.id === "c1")?.responsiveOverrides as Record<string, { transform?: Record<string, number> }>;
    expect(ov.mobile.transform).toEqual({ x: 12, y: 34, width: 320 });
  });

  it("P0-3：responsiveOverrides 越界断点 / 越界子键一律丢弃并写明原因（不静默吞）", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "component_update", {
      id: "c1",
      responsiveOverrides: {
        desktop: { transform: { x: 1 } },       // desktop 几何走 args.transform，不进 override
        mobile: { transform: { top: 3, x: 5 } }, // top 越界
      },
    });
    expect(r.ok).toBe(true);
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped.map((d) => d.key).sort()).toEqual(["desktop", "mobile.transform.top"]);
    expect(dropped.find((d) => d.key === "desktop")?.reason).toContain("tablet/mobile");
    // mobile 仍只落合规键；desktop 一个字节都不许写
    expect(calls.some((c) => c === "transformOverride:c1:mobile")).toBe(true);
    expect(calls.some((c) => c.startsWith("transformOverride:c1:desktop"))).toBe(false);
  });

  it("transform 的数值必须有限：'abc' / NaN 一律拒收（不写坏几何）", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", transform: { width: "abc", height: Number.NaN } });
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped).toHaveLength(2);
    expect(dropped.every((d) => d.reason.includes("有限数值"))).toBe(true);
    expect(calls.filter((c) => c.startsWith("transform:"))).toEqual([]);
  });

  it("部分生效必须自报 partial-apply —— 不许让 AI 以为整条成功了", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", config: { content: "ok", bogus: 1 } });
    expect(r.ok).toBe(true);
    const warnings = (r.data as { warnings: Array<{ code: string }> }).warnings;
    expect(warnings.map((w) => w.code)).toContain("partial-apply");
  });

  it("缺参数 → WC_CANVAS_BAD_ARGS（不猜 id / 不默认删第一个）", () => {
    const { ctx, calls } = makeCtx();
    expect(run(ctx, "component_remove", {}).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "component_update", { config: { content: "没 id" } }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "component_schema", {}).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(calls).toEqual([]);
  });

  it("overview：报事实 + 报词表 + 报纪律（READ FIRST 的那一次调用）", () => {
    const { ctx } = makeCtx({ comps: [comp({ id: "a", locked: true }), comp({ id: "b", visible: false })] });
    const r = run(ctx, "overview");
    const d = r.data as { componentCount: number; lockedCount: number; hiddenCount: number; actions: string[]; rules: string[]; scene: Record<string, unknown> };
    expect(r.ok).toBe(true);
    expect(d.componentCount).toBe(2);
    expect(d.lockedCount).toBe(1);
    expect(d.hiddenCount).toBe(1);
    // 刀 64：fake 现在与真宿主同形（host.tsx 的 sceneMeta 一定带 activeBreakpoint）——
    // AI 动手前必须知道自己在哪个断点，否则它会以为一次对齐改了全站
    expect(d.scene).toEqual({ sceneId: "s1", activeViewId: "v1", activeBreakpoint: "desktop" });
    expect(d.actions).toContain("component_update");
    expect(d.rules.join()).toContain("droppedKeys");
  });

  it("component_list：过滤 + 分页 + 默认不带 config（防撑爆上下文）", () => {
    const { ctx } = makeCtx({
      comps: [comp({ id: "a" }), comp({ id: "b", type: "image" }), comp({ id: "c" }), comp({ id: "d" })],
    });
    const r = run(ctx, "component_list", { type: "text", limit: 2, offset: 1 }) as { data: { total: number; returned: number; items: Array<Record<string, unknown>> } };
    expect(r.data.total).toBe(3);
    expect(r.data.returned).toBe(2);
    expect(r.data.items.map((i) => i.id)).toEqual(["c", "d"]);
    expect(r.data.items[0].config).toBeUndefined();
    // 默认 = 活动视图，listedViewId/listedViewActive 回显
    const r2 = run(ctx, "component_list", {}) as { data: { listedViewId: string | null; listedViewActive: boolean } };
    expect(r2.data.listedViewId).toBe("v1");
    expect(r2.data.listedViewActive).toBe(true);
  });

  it("component_list viewId：可列非活动视图组件（盲区消除），并如实告知写动作仍落活动视图", () => {
    const { ctx } = makeCtx({
      views: [
        { id: "v1", name: "首页", components: [{ id: "c1" }] },
        { id: "v2", name: "关于", components: [comp({ id: "c9" })] },
      ],
    });
    const r = run(ctx, "component_list", { viewId: "v2" }) as { data: { listedViewId: string; listedViewActive: boolean; items: Array<Record<string, unknown>>; crossViewNote?: string } };
    expect(r.data.listedViewId).toBe("v2");
    expect(r.data.listedViewActive).toBe(false);
    expect(r.data.items.map((i) => i.id)).toEqual(["c9"]);
    expect(r.data.crossViewNote).toContain("写动作仍落在当前活动视图");
    // 活动视图自己显式传也行：listedViewActive=true 且无 crossViewNote
    const r2 = run(ctx, "component_list", { viewId: "v1" }) as { data: { listedViewActive: boolean; crossViewNote?: string } };
    expect(r2.data.listedViewActive).toBe(true);
    expect(r2.data.crossViewNote).toBeUndefined();
  });

  it("component_list viewId 不存在 → WC_CANVAS_NOT_FOUND（拼错的 viewId 绝不静默返回空列表）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_list", { viewId: "nope" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_NOT_FOUND");
  });

  it("写动作回包带 writtenViewId：add / update / remove 都回显落点视图", () => {
    const { ctx } = makeCtx();
    const added = run(ctx, "component_add", { type: "text" }).data as { writtenViewId: string; component: { id: string } };
    expect(added.writtenViewId).toBe("v1");
    const updated = run(ctx, "component_update", { id: added.component.id, config: { content: "x" } }).data as { writtenViewId: string };
    expect(updated.writtenViewId).toBe("v1");
    const removed = run(ctx, "component_remove", { id: added.component.id }).data as { writtenViewId: string; removed: string };
    expect(removed.writtenViewId).toBe("v1");
    expect(removed.removed).toBe(added.component.id);
  });
});

describe("canvas_ops 执行器 · 画布与主题闸门（刀 47A）", () => {
  it("canvas_set 只传子块：深合并后其余背景字段保留", () => {
    const { ctx, calls, canvasOf } = makeCtx();
    const r = run(ctx, "canvas_set", { canvas: { background: { color: "#0f172a" } } });
    expect((r.data as { applied: string[] }).applied).toEqual(["background"]);
    expect(calls.some((c) => c === "canvas:background")).toBe(true);
    const bg = canvasOf().background as Record<string, unknown>;
    expect(bg.color).toBe("#0f172a");
    expect(bg.type).toBe("solid"); // 没提的字段不能被抹掉
  });

  it("fitMode 越界值拒收（只认 contain/width-fill），画布不动", () => {
    const { ctx, calls, canvasOf } = makeCtx();
    const r = run(ctx, "canvas_set", { canvas: { fitMode: "stretch" } });
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped[0].key).toBe("fitMode");
    expect(dropped[0].reason).toContain("width-fill");
    expect(calls.filter((c) => c.startsWith("canvas:"))).toEqual([]);
    expect(canvasOf().fitMode).toBe("width-fill");
    expect((r.data as { warnings: Array<{ code: string }> }).warnings[0].code).toBe("no-op");
  });

  it("minHeight 越界不静默夹值：直接拒收并说明区间（AI 不能以为高度真是它写的数）", () => {
    const { ctx, canvasOf } = makeCtx();
    const r = run(ctx, "canvas_set", { canvas: { minHeight: 99999, width: 1440 } });
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped[0].key).toBe("minHeight");
    expect(dropped[0].reason).toContain("200~8640");
    expect(canvasOf().minHeight).toBeUndefined();
    expect(canvasOf().width).toBe(1440); // 合法键照常生效
  });

  it("画布词表外键不受理（backgroundOpacity 这类猜测键必被记名）", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "canvas_set", { canvas: { backgroundOpacity: 0.5 } });
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped[0].key).toBe("backgroundOpacity");
    expect(calls.filter((c) => c.startsWith("canvas:"))).toEqual([]);
  });

  it("渐变必须恰好 2 个色值（渲染层限制，不收半成品）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "canvas_set", { canvas: { background: { type: "gradient", gradient: { colors: ["#111"] } } } });
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys;
    expect(dropped[0].key).toBe("background.gradient.colors");
  });

  it("theme_set 在无主题场景 = 整包开启（updateTheme 会静默 no-op，所以必须走 setSceneTheme）", () => {
    const { ctx, calls, themeOf } = makeCtx({ theme: null });
    const r = run(ctx, "theme_set", { theme: { scheme: "dark", brand: { primary: "#6366F1" }, surface: { background: "#0B1020" } } });
    expect(calls).toContain("theme:full");
    expect((r.data as { warnings: Array<{ code: string }> }).warnings.map((w) => w.code)).toContain("theme-opened");
    expect(themeOf()).toMatchObject({ scheme: "dark", brand: { primary: "#6366F1" } });
  });

  it("theme_set 已有主题 = 分组局部更新，未提到的令牌必须保留", () => {
    const { ctx, calls, themeOf } = makeCtx({ theme: { scheme: "light", brand: { primary: "#111", accent: "#222" }, shape: { radiusMd: 8 } } });
    run(ctx, "theme_set", { theme: { brand: { primary: "#FF0000" } } });
    expect(calls.some((c) => c.startsWith("theme:patch"))).toBe(true);
    const t = themeOf()!;
    const brand = t.brand as Record<string, unknown>;
    expect(brand.primary).toBe("#FF0000");
    expect(brand.accent).toBe("#222"); // 未提到 → 保留
    expect((t.shape as Record<string, unknown>).radiusMd).toBe(8);
  });

  it("scheme 在局部更新里不受理，并告诉 AI 怎么才生效（full:true）", () => {
    const { ctx, calls, themeOf } = makeCtx({ theme: { scheme: "light", brand: { primary: "#111" } } });
    const r = run(ctx, "theme_set", { theme: { scheme: "dark" } });
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped[0].key).toBe("scheme");
    expect(dropped[0].reason).toContain("full:true");
    expect(calls.filter((c) => c.startsWith("theme:"))).toEqual([]);
    expect(themeOf()!.scheme).toBe("light");
  });

  it("full:true 整包替换会自报 theme-replaced（旧值一律不沿用；缺的由基线补齐并记名）", () => {
    // 刀 72 改写过这条：原断言"未提的令牌必须 undefined"锁的正是**事故本身** ——
    // 一份缺令牌的 theme 过不了 isSceneTheme，画布与产物都不注入、重开场景还会蒸发，
    // "不保留"在账上成立、在现场等于"这个 AI 白干了一次"。新语义：旧值不沿用（accent 不能还是 #222），
    // 缺位由 createStarterTheme 基线顶上，且在 theme-filled 里逐枚点名（基线不许冒充目标站真值）。
    const { ctx, themeOf } = makeCtx({ theme: { scheme: "light", brand: { primary: "#111", accent: "#222" } } });
    const r = run(ctx, "theme_set", { theme: { full: true, scheme: "dark", brand: { primary: "#F00" } } });
    const codes = (r.data as { warnings: Array<{ code: string }> }).warnings.map((w) => w.code);
    expect(codes).toContain("theme-replaced");
    expect(codes).toContain("theme-filled");
    const brand = themeOf()!.brand as Record<string, unknown>;
    expect(brand.primary).toBe("#F00");
    expect(brand.accent).not.toBe("#222"); // 旧主题的值绝不许偷偷留下
    expect(typeof brand.accent).toBe("string"); // 补进来的是可用的推导值，不是 undefined
  });

  it("非法令牌分组一律丢弃；全非法则零改动 + theme-empty", () => {
    const { ctx, calls, themeOf } = makeCtx({ theme: { scheme: "light", brand: { primary: "#111" } } });
    const r = run(ctx, "theme_set", { theme: { colors: { primary: "#111" }, palette: "blue" } });
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys.map((d) => d.key).sort();
    expect(dropped).toEqual(["colors", "palette"]);
    expect(calls.filter((c) => c.startsWith("theme:"))).toEqual([]);
    expect(themeOf()).toEqual({ scheme: "light", brand: { primary: "#111" } });
    expect((r.data as { warnings: Array<{ code: string }> }).warnings.map((w) => w.code)).toContain("theme-empty");
  });

  it("每一次主题写入都自带 undo-uncovered 警告（检查点落地前的诚实边界）", () => {
    const { ctx } = makeCtx({ theme: { scheme: "light", brand: { primary: "#111" } } });
    const r = run(ctx, "theme_set", { theme: { brand: { primary: "#0F0" } } });
    expect((r.data as { warnings: Array<{ code: string }> }).warnings.map((w) => w.code)).toContain("undo-uncovered");
  });

  it("window_list 由 Rust 应答；万一落到前端要明确报错而不是静默成功", () => {
    const { ctx } = makeCtx();
    expect(run(ctx, "window_list").error).toContain("WC_CANVAS_ROUTED_IN_RUST");
  });
});

describe("canvas_ops 执行器 · 视图与数据接入（刀 47B）", () => {
  it("view_add：建成即活动，且明确告知历史栈被清空（不能假装还能 Ctrl+Z）", () => {
    const { ctx, calls, viewsOf } = makeCtx();
    const r = run(ctx, "view_add", { name: "价格页" });
    expect(calls).toContain("view:add:价格页");
    const d = r.data as { viewId: string; warnings: Array<{ code: string }>; views: Array<{ id: string; active: boolean }> };
    expect(d.warnings.map((w) => w.code)).toContain("history-wiped");
    expect(d.views.find((v) => v.id === d.viewId)?.active).toBe(true);
    expect(viewsOf()).toHaveLength(2);
  });

  it("view_add 缺 name → BAD_ARGS 且不建视图", () => {
    const { ctx, calls, viewsOf } = makeCtx();
    expect(run(ctx, "view_add", {}).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(calls.filter((c) => c.startsWith("view:"))).toEqual([]);
    expect(viewsOf()).toHaveLength(1);
  });

  it("最后一个视图拒绝删除（删了站点就没有页面了）", () => {
    const { ctx, calls, viewsOf } = makeCtx();
    const r = run(ctx, "view_remove", { viewId: "v1" });
    expect(r.error).toContain("WC_CANVAS_LAST_VIEW");
    expect(calls).toEqual([]);
    expect(viewsOf()).toHaveLength(1);
  });

  it("多视图时可删；不存在的视图一律 NOT_FOUND 零改动", () => {
    const { ctx, calls, viewsOf } = makeCtx({ views: [{ id: "v1", name: "首页", components: [] }, { id: "v2", name: "关于", components: [] }] });
    expect(run(ctx, "view_remove", { viewId: "ghost" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(calls.filter((c) => c.startsWith("view:"))).toEqual([]);
    run(ctx, "view_remove", { viewId: "v2" });
    expect(viewsOf().map((v) => v.id)).toEqual(["v1"]);
  });

  it("view_switch：目标必须存在；成功时回 view-switched（后续写会落到新视图，必须让 AI 知道）", () => {
    const { ctx, calls } = makeCtx({ views: [{ id: "v1", name: "首页", components: [] }, { id: "v2", name: "关于", components: [] }] });
    expect(run(ctx, "view_switch", { viewId: "ghost" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(calls.filter((c) => c.startsWith("view:"))).toEqual([]);
    const r = run(ctx, "view_switch", { viewId: "v2" });
    expect((r.data as { warnings: Array<{ code: string }> }).warnings.map((w) => w.code)).toContain("view-switched");
    expect(calls).toContain("view:switch:v2");
  });

  it("path 走产物链同一个净化器：/pricing/ 收成 /pricing 并留痕", () => {
    const { ctx, viewsOf } = makeCtx({ views: [{ id: "v1", name: "首页", components: [] }, { id: "v2", name: "价格", components: [] }] });
    const r = run(ctx, "view_set_path", { viewId: "v2", path: "/pricing/" });
    expect((r.data as { normalized: string }).normalized).toBe("/pricing");
    expect((r.data as { warnings: Array<{ code: string }> }).warnings.map((w) => w.code)).toContain("path-normalized");
    expect(viewsOf()[1].path).toBe("/pricing");
  });

  it("外链 / 协议相对 / .. 回溯一律拒收且零改动（存得住但链不上，是最坏的结果）", () => {
    const { ctx, calls, viewsOf } = makeCtx({ views: [{ id: "v1", name: "首页", components: [] }, { id: "v2", name: "价格", components: [] }] });
    for (const bad of ["https://evil.com/x", "//evil.com", "/a/../../etc/passwd"]) {
      const r = run(ctx, "view_set_path", { viewId: "v2", path: bad });
      expect(r.error).toContain("WC_CANVAS_BAD_PATH");
    }
    expect(calls.filter((c) => c.startsWith("view:path"))).toEqual([]);
    expect(viewsOf()[1].path).toBeUndefined();
  });

  it("两个视图撞同一个 path → 默认拒绝（零改动），confirm:true 才放行并留 path-duplicated 痕", () => {
    const { ctx, calls, viewsOf } = makeCtx({ views: [{ id: "v1", name: "首页", components: [] }, { id: "v2", name: "价格", components: [] }, { id: "v3", name: "定价", components: [] }] });
    run(ctx, "view_set_path", { viewId: "v2", path: "/pricing" });
    // 撞 path 的第一次尝试：默认拒绝，且**一个字都不能写进去**（产物文件名会互相覆盖）
    const rejected = run(ctx, "view_set_path", { viewId: "v3", path: "/pricing" });
    expect(rejected.error).toContain("WC_CANVAS_PATH_CONFLICT");
    expect(viewsOf()[2].path).toBeUndefined();
    // 用户明确要求复用 → 带 confirm:true 才放行，且仍留痕
    const forced = run(ctx, "view_set_path", { viewId: "v3", path: "/pricing", confirm: true });
    expect(forced.ok).toBe(true);
    expect((forced.data as { warnings: Array<{ code: string }> }).warnings.map((w) => w.code)).toContain("path-duplicated");
    expect(viewsOf()[2].path).toBe("/pricing");
    expect(calls.filter((c) => c === "view:path:v3:/pricing")).toHaveLength(1); // 拒绝那次没落盘
  });

  it("path 传空串 = 清除，并说明产物名回落规则", () => {
    const { ctx, viewsOf } = makeCtx({ views: [{ id: "v1", name: "首页", path: "/home", components: [] }] });
    const r = run(ctx, "view_set_path", { viewId: "v1", path: "" });
    expect((r.data as { notes: string[] }).notes.join()).toContain("slugify");
    expect(viewsOf()[0].path).toBeUndefined();
  });

  it("api_set：词表外键不受理（组件级数据配置该改组件 config），siteMode 只收三值", () => {
    const { ctx, calls, apiOf } = makeCtx();
    const r = run(ctx, "api_set", { api: { baseUrl: "https://api.x.test", siteMode: "hybrid", apiKey: "secret" } });
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys.map((d) => d.key);
    expect(dropped).toContain("apiKey");
    expect(dropped).toContain("siteMode");
    expect(calls).toContain("api:baseUrl");
    expect(apiOf().baseUrl).toBe("https://api.x.test");
    expect(apiOf().siteMode).toBe("auto"); // 非法值没有覆盖掉原值
  });

  it("api_set 的 defaultHeaders 值必须是字符串（防止把对象塞进请求头）", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "api_set", { api: { defaultHeaders: { "X-A": { nested: 1 } } } });
    expect((r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys[0].key).toBe("defaultHeaders");
    expect(calls.filter((c) => c.startsWith("api:"))).toEqual([]);
  });

  it("api_set 全局配置扩展键：auth/environments/activeEnvironmentId/retry 合法值整包落账", () => {
    const { ctx, apiOf } = makeCtx();
    const r = run(ctx, "api_set", {
      api: {
        auth: { mode: "bearer", token: "t-1" },
        environments: [{ id: "env-dev", name: "开发", baseUrl: "http://127.0.0.1:8000" }],
        activeEnvironmentId: "env-dev",
        retry: { attempts: 2, backoffMs: 800 },
      },
    });
    expect(r.ok).toBe(true);
    expect((r.data as { droppedKeys: unknown[] }).droppedKeys).toEqual([]);
    const api = apiOf() as Record<string, unknown>;
    expect(api.auth).toEqual({ mode: "bearer", token: "t-1" });
    expect(api.activeEnvironmentId).toBe("env-dev");
    expect(api.retry).toEqual({ attempts: 2, backoffMs: 800 });
  });

  it("api_set 全局配置扩展键：非法形状逐键记名丢弃，不静默改派也不整包拒绝", () => {
    const { ctx, apiOf } = makeCtx();
    const r = run(ctx, "api_set", {
      api: {
        auth: { mode: "digest", token: 3 },           // mode 词表外 + token 非字符串
        environments: [{ id: 1, name: "x", baseUrl: "y" }], // id 非字符串
        activeEnvironmentId: 7,                        // 非字符串
        retry: { attempts: -1, backoffMs: "fast" },    // 负数 + 非数值
        baseUrl: "https://keep.test",                  // 合法键不受误伤
      },
    });
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys.map((d) => d.key).sort();
    expect(dropped).toEqual(["activeEnvironmentId", "auth", "environments", "retry"]);
    const api = apiOf() as Record<string, unknown>;
    expect(api.baseUrl).toBe("https://keep.test");
    expect(api.auth).toBeUndefined();
    expect(api.retry).toBeUndefined();
  });

  it("新建数据源：没名字不建；api 模式没有地址不建（两种都零副作用）", () => {
    const { ctx, calls, dsOf } = makeCtx();
    expect(run(ctx, "datasource_add", { dataMode: "static" }).error).toContain("必须有 name");
    expect(run(ctx, "datasource_add", { name: "商品", dataMode: "api" }).error).toContain("apiUrl");
    expect(calls.filter((c) => c.startsWith("ds:"))).toEqual([]);
    expect(dsOf()).toHaveLength(0);
  });

  it("站点性质闸门（数据源侧）：显式 static 的站点拒建/拒改 api 数据源（报错带改判路）；auto 不硬拦", () => {
    // 建侧：api 数据源被拒，static 数据源照常
    const a = makeCtx({ api: { baseUrl: "", authEnabled: false, siteMode: "static" } });
    expect(run(a.ctx, "datasource_add", { name: "接口源", dataMode: "api", apiUrl: "https://x.test/api" }).error).toContain("siteMode=static");
    expect(a.dsOf()).toHaveLength(0);
    expect(run(a.ctx, "datasource_add", { name: "内联源", dataMode: "static", staticData: [] }).ok).toBe(true);

    // 改侧：把已有 static 源改成 api → 按合并终态拒绝，零副作用
    const b = makeCtx({ api: { baseUrl: "", authEnabled: false, siteMode: "static" }, dataSources: [{ id: "ds1", name: "商品", dataMode: "static" }] });
    expect(run(b.ctx, "datasource_update", { id: "ds1", dataMode: "api", apiUrl: "https://x.test/api" }).error).toContain("siteMode=static");
    expect(b.dsOf()[0].dataMode).toBe("static");

    // auto 站点不硬拦（推断出的静态只提示不执法）
    const c = makeCtx({ api: { baseUrl: "", authEnabled: false, siteMode: "auto" } });
    expect(run(c.ctx, "datasource_add", { name: "接口源", dataMode: "api", apiUrl: "https://x.test/api" }).ok).toBe(true);
  });

  it("站点性质闸门（组件侧）：显式 static 站拒收 backendRequirement 组件（错误码记名 + 两条出路 + 零副作用）；auto/dynamic 放行", () => {
    const authDef: OpsRegistryDef = {
      type: "auth-guard",
      name: "路由守卫",
      defaultConfig: {},
      backendRequirement: "auth",
    };
    // static 站：拒收（报错带错误码与改判路），零副作用
    const a = makeCtx({ api: { baseUrl: "", authEnabled: false, siteMode: "static" }, defs: [authDef] });
    const blocked = run(a.ctx, "component_add", { type: "auth-guard" });
    expect(blocked.error).toContain("WC_SITE_MODE_COMPONENT_BLOCKED");
    expect(blocked.error).toContain("siteMode=static");
    expect(blocked.error).toContain("siteMode\":\"dynamic");
    expect(a.calls.filter((c) => c.startsWith("add:"))).toEqual([]);
    // 同站纯前端组件照常（闸门只对声明了 backendRequirement 的组件执法）
    expect(run(a.ctx, "component_add", { type: "text" }).ok).toBe(true);

    // dynamic / auto（缺省）站点：放行
    const b = makeCtx({ api: { baseUrl: "https://x.test", authEnabled: false, siteMode: "dynamic" }, defs: [authDef] });
    expect(run(b.ctx, "component_add", { type: "auth-guard" }).ok).toBe(true);
    const d = makeCtx({ defs: [authDef] });
    expect(run(d.ctx, "component_add", { type: "auth-guard" }).ok).toBe(true);
  });

  it("form-container 不在后端依赖声明表：静态站放行（收集/校验纯前端，写提交降级在产物端）", () => {
    const formDef: OpsRegistryDef = {
      type: "form-container",
      name: "表单容器",
      defaultConfig: {},
    };
    const { ctx } = makeCtx({ api: { baseUrl: "", authEnabled: false, siteMode: "static" }, defs: [formDef] });
    expect(run(ctx, "component_add", { type: "form-container" }).ok).toBe(true);
  });

  it("数据源合法创建 + 越界键记名 + 词表内键落库", () => {
    const { ctx, dsOf } = makeCtx();
    const r = run(ctx, "datasource_add", { name: "商品列表", dataMode: "static", staticData: [{ t: 1 }], cacheTtl: 60 });
    const d = r.data as { droppedKeys: Array<{ key: string }>; dataSource: Record<string, unknown> };
    expect(d.droppedKeys.map((k) => k.key)).toEqual(["cacheTtl"]);
    expect(d.dataSource.name).toBe("商品列表");
    expect(dsOf()).toHaveLength(1);
  });

  it("删数据源时若仍有组件指向它 → 默认拒绝（悬空引用），confirm:true 才删并留 dangling-binding 痕", () => {
    const bound = comp({ id: "cB", config: { dataSourceId: "ds1" } });
    const { ctx, dsOf } = makeCtx({ comps: [bound], dataSources: [{ id: "ds1", name: "商品" }] });
    // 默认：拒绝，一个数据源都不许少（删了绑它的组件就变成悬空引用，页面取不到数）
    const rejected = run(ctx, "datasource_remove", { id: "ds1" });
    expect(rejected.error).toContain("WC_CANVAS_DATASOURCE_BOUNDED");
    expect(rejected.error).toContain("cB");
    expect(dsOf()).toHaveLength(1);
    // 用户明确要删 → 带 confirm:true 才真删，并留痕谁还指着它
    const forced = run(ctx, "datasource_remove", { id: "ds1", confirm: true });
    expect(forced.ok).toBe(true);
    const w = (forced.data as { warnings: Array<{ code: string; detail: string }> }).warnings;
    expect(w.map((x) => x.code)).toContain("dangling-binding");
    expect(w.find((x) => x.code === "dangling-binding")!.detail).toContain("cB");
    expect(dsOf()).toHaveLength(0);
  });

  it("更新不存在的数据源 → NOT_FOUND 零改动（不许静默新建）", () => {
    const { ctx, calls } = makeCtx({ dataSources: [{ id: "ds1", name: "商品" }] });
    expect(run(ctx, "datasource_update", { id: "ghost", name: "x" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(calls.filter((c) => c.startsWith("ds:"))).toEqual([]);
  });
});

describe("canvas_ops 执行器 · plan_apply 批量事务（刀 48）", () => {
  it("整批成功：计数以回读为准，不看发了多少条", () => {
    const { ctx, comps } = makeCtx();
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text", config: { content: "标题" } } },
        { action: "component_add", args: { type: "text", config: { content: "副标" } } },
        { action: "canvas_set", args: { canvas: { width: 1440 } } },
      ],
    });
    expect(r.ok).toBe(true);
    const d = r.data as { appliedCount: number; failedCount: number; after: { componentCount: number } };
    expect(d.appliedCount).toBe(3);
    expect(d.after.componentCount).toBe(comps.length); // 回读真值
    expect(d.after.componentCount).toBe(3); // 原有 1 + 新建 2
  });

  it("缺省原子：中间一条硬失败 → 整批退回执行前，且明说 ROLLED_BACK", () => {
    const { ctx, calls, comps, canvasOf } = makeCtx();
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text" } },
        { action: "component_add", args: { type: "text" } },
        { action: "component_update", args: { id: "ghost" } }, // 硬失败
        { action: "canvas_set", args: { canvas: { width: 999 } } }, // 不该被执行
      ],
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_PLAN_ROLLED_BACK");
    expect((r.data as { rolledBack: boolean }).rolledBack).toBe(true);
    expect(calls).toContain("rollback");
    expect(comps).toHaveLength(1); // 前两条已建 → 回滚后必须只剩原始那一个
    expect(canvasOf().width).toBe(1920);
  });

  it("atomic=false 才允许部分成功，并且如实报 PARTIAL（不假装全成）", () => {
    const { ctx, comps } = makeCtx();
    const r = run(ctx, "plan_apply", {
      atomic: false,
      ops: [
        { action: "component_add", args: { type: "text" } },
        { action: "component_update", args: { id: "ghost" } },
        { action: "component_add", args: { type: "text" } },
      ],
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_PLAN_PARTIAL");
    const d = r.data as { appliedCount: number; failed: Array<{ index: number }> };
    expect(d.appliedCount).toBe(2);
    expect(d.failed[0].index).toBe(1);
    expect(comps).toHaveLength(3); // 部分成功确实留下了改动
  });

  it("预检：整批一条都不许带病进场，报错即零执行", () => {
    const { ctx, calls, comps } = makeCtx();
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text" } },
        { action: "component_delete", args: { id: "c1" } }, // 词表外
        { action: "plan_apply", args: {} }, // 禁嵌套
        { action: "canvas_set", args: "不是对象" }, // args 形状错
      ],
    });
    expect(r.error).toContain("WC_CANVAS_PLAN_PRECHECK");
    expect(r.error).toContain("零改动");
    for (const hint of ["component_delete", "plan_apply", "第 4 条"]) expect(r.error).toContain(hint);
    expect(calls).toEqual([]);
    expect(comps).toHaveLength(1);
  });

  it("软问题（越界键被闸门丢弃）不算失败：整批仍成功，但要如实上报 soft", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text", config: { content: "ok", bogusKey: 1 } } },
        { action: "canvas_set", args: { canvas: { fitMode: "stretch" } } }, // 唯一键被拒 → no-op 但 ok
      ],
    });
    expect(r.ok).toBe(true);
    const d = r.data as { appliedCount: number; softCount: number; soft: Array<{ index: number }> };
    expect(d.appliedCount).toBe(2);
    expect(d.softCount).toBe(2);
    expect(d.soft.map((x) => x.index)).toEqual([0, 1]);
  });

  it("跨页装配可用：批内先建视图再切过去，后续组件落在新视图", () => {
    const { ctx, viewsOf } = makeCtx();
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "view_add", args: { name: "价格页" } },
        { action: "component_add", args: { type: "text", config: { content: "价格表" } } },
      ],
    });
    expect(r.ok).toBe(true);
    const created = viewsOf().find((v) => v.name === "价格页");
    expect(created).toBeTruthy();
    expect((r.data as { after: { viewCount: number; activeViewId: string | null } }).after.viewCount).toBe(2);
  });

  it("超上限 / 空清单 / 非数组 → 一律零执行", () => {
    const { ctx, calls } = makeCtx();
    const tooMany = Array.from({ length: 501 }, () => ({ action: "overview" }));
    expect(run(ctx, "plan_apply", { ops: tooMany }).error).toContain("WC_CANVAS_PLAN_TOO_LARGE");
    expect(run(ctx, "plan_apply", { ops: [] }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "plan_apply", { ops: "not-a-list" }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "plan_apply", {}).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(calls).toEqual([]);
  });

  it("检查点类动作不得混进批量清单（异步 DB 动作在同步裁决器里做不了）", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "plan_apply", { ops: [{ action: "checkpoint_restore", args: { id: "cp1" } }] });
    expect(r.error).toContain("不允许出现在批量清单里");
    expect(calls).toEqual([]);
  });
});

describe("canvas_ops 执行器 · 组件目录与字段说明书（刀 49）", () => {
  const FAKE_CATALOG: CatalogEntry[] = [
    {
      type: "carousel",
      name: "轮播图",
      category: "media",
      description: "首页大图轮播",
      defaultSize: { width: 800, height: 460 },
      keyCount: 4,
      scalarKeys: ["autoPlay", "interval"],
      trickyKeys: ["slides"],
      avoidKeys: ["dataSourceId"],
      dataBindable: true,
    },
    {
      type: "navbar-horizontal",
      name: "水平导航",
      category: "navigation",
      description: null,
      defaultSize: null,
      keyCount: 1,
      scalarKeys: [],
      trickyKeys: ["items"],
      avoidKeys: [],
      dataBindable: false,
    },
  ];

  it("目录分页 + 读法说明一起给（AI 拿到就要会用）", () => {
    const { ctx } = makeCtx({ catalog: FAKE_CATALOG });
    const r = run(ctx, "component_catalog", { limit: 1 });
    const d = r.data as { total: number; items: CatalogEntry[]; howToRead: string[] };
    expect(d.total).toBe(2);
    expect(d.items).toHaveLength(1);
    expect(d.items[0].type).toBe("carousel");
    expect(d.howToRead.join()).toContain("avoidKeys");
  });

  it("按分类过滤与聚合都可用", () => {
    const { ctx } = makeCtx({ catalog: FAKE_CATALOG });
    const one = run(ctx, "component_catalog", { category: "navigation" });
    expect((one.data as { items: CatalogEntry[] }).items.map((e) => e.type)).toEqual(["navbar-horizontal"]);
    const cats = run(ctx, "component_catalog", { categories: true });
    expect((cats.data as { categories: Array<{ category: string; count: number }> }).categories).toEqual([
      { category: "media", count: 1 },
      { category: "navigation", count: 1 },
    ]);
  });

  it("字段说明书可按档位过滤（runtime 档就是明确告诉 AI 别造值的那些）", () => {
    const { ctx } = makeCtx();
    const all = run(ctx, "field_types", {});
    const d = all.data as { total: number; returned: number; docs: Array<{ type: string; kind: string; hint?: string }>; kinds: Record<string, string> };
    expect(d.returned).toBe(d.total);
    expect(d.total).toBeGreaterThan(40);
    expect(d.kinds.runtime).toContain("运行时");

    const runtimeOnly = run(ctx, "field_types", { kind: "runtime" });
    const rows = (runtimeOnly.data as { docs: Array<{ type: string; kind: string; hint?: string }> }).docs;
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.every((x) => x.kind === "runtime" && !!x.hint)).toBe(true);
    expect(rows.map((x) => x.type)).toContain("dbTable");
  });
});

describe("canvas_ops 执行器 · 目录默认精简（刀 49 实测后的收敛）", () => {
  const BIG: CatalogEntry[] = [
    {
      type: "carousel", name: "轮播图", category: "media", description: "首页大图轮播",
      defaultSize: { width: 800, height: 460 }, keyCount: 30,
      scalarKeys: ["autoPlay", "interval"], trickyKeys: ["slides"], avoidKeys: ["dataSourceId"],
      dataBindable: true,
    },
  ];

  it("默认不带键名单（省 token），fields:true 才展开", () => {
    const { ctx } = makeCtx({ catalog: BIG });
    const brief = run(ctx, "component_catalog", {}) as { data: { items: Array<Record<string, unknown>>; fieldsIncluded: boolean } };
    expect(brief.data.fieldsIncluded).toBe(false);
    expect(brief.data.items[0].scalarKeys).toBeUndefined();
    expect(brief.data.items[0].description).toBe("首页大图轮播"); // 选件要用的信息仍在

    const full = run(ctx, "component_catalog", { fields: true }) as { data: { items: Array<Record<string, unknown>>; fieldsIncluded: boolean } };
    expect(full.data.fieldsIncluded).toBe(true);
    expect(full.data.items[0].scalarKeys).toEqual(["autoPlay", "interval"]);
  });
});

describe("canvas_ops 执行器 · 事件绑定（刀 50）", () => {
  const SRC = comp({ id: "btn1", type: "button-primary", name: "提交按钮" });
  const DST = comp({ id: "card1", type: "card", name: "结果卡片" });

  it("正常绑定：两端存在 + 事件合法 + 内置动作 → 落库并回读总数", () => {
    const { ctx, calls, bindingsOf } = makeCtx({ comps: [SRC, DST] });
    const r = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" },
    });
    expect(r.ok).toBe(true);
    expect(calls).toContain("bind:hide");
    expect(bindingsOf()).toHaveLength(1);
    expect((r.data as { total: number }).total).toBe(1);
  });

  it("缺必填字段一律不建（不建半成品绑定）", () => {
    const { ctx, calls, bindingsOf } = makeCtx({ comps: [SRC, DST] });
    expect(run(ctx, "event_bind", { binding: { targetComponentId: "card1", targetAction: "hide" } }).error).toContain("缺 sourceComponentId");
    expect(run(ctx, "event_bind", { binding: { sourceComponentId: "btn1", sourceEvent: "onClick" } }).error).toContain("缺 targetAction");
    expect(calls.filter((c) => c.startsWith("bind:"))).toEqual([]);
    expect(bindingsOf()).toHaveLength(0);
  });

  it("sourceEvent 必须来自源组件类型的事件表（点击之外的名字会被拒并列出可用）", () => {
    const { ctx, calls } = makeCtx({ comps: [SRC, DST] });
    const r = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onHover", targetComponentId: "card1", targetAction: "hide" },
    });
    expect(r.error).toContain("不在 button-primary 的事件表里");
    expect(r.error).toContain("onClick");
    expect(calls.filter((c) => c.startsWith("bind:"))).toEqual([]);
  });

  it("跨视图 / 自绑自：拒绝且零副作用", () => {
    const { ctx, calls } = makeCtx({ comps: [SRC, DST] });
    expect(run(ctx, "event_bind", { binding: { sourceComponentId: "ghost", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" } }).error).toContain("不在当前活动视图");
    expect(run(ctx, "event_bind", { binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "btn1", targetAction: "hide" } }).error).toContain("不能是同一个组件");
    expect(calls.filter((c) => c.startsWith("bind:"))).toEqual([]);
  });

  it("站点性质闸门：显式 static 的站点拒绝 data/threshold 触发与 callApi（改判路径写进报错）；交互触发不受影响", () => {
    const { ctx, bindingsOf } = makeCtx({ comps: [SRC, DST], api: { baseUrl: "", authEnabled: false, siteMode: "static" } });

    const dataTrig = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onDataChange", triggerSource: "data", targetComponentId: "card1", targetAction: "show" },
    });
    expect(dataTrig.error).toContain("siteMode=static");
    expect(dataTrig.error).toContain("api_set");

    const callApi = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "callApi", params: { url: "/api/x" } },
    });
    expect(callApi.error).toContain("callApi 没有可调的后端");

    // 不依赖网络的交互绑定照常通过
    const ok = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" },
    });
    expect(ok.ok).toBe(true);
    expect(bindingsOf()).toHaveLength(1);
  });

  it("站点性质闸门只对显式 static 执法：auto（哪怕推断为静态）不硬拦", () => {
    const { ctx } = makeCtx({ comps: [SRC, DST], api: { baseUrl: "", authEnabled: false, siteMode: "auto" } });
    const r = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onDataChange", triggerSource: "data", targetComponentId: "card1", targetAction: "show" },
    });
    expect(r.ok).toBe(true);
  });

  it("callApi 引用闸门：url/dataSourceId 二选一；引用必须是已配地址的 API 数据源", () => {
    const { ctx } = makeCtx({
      comps: [SRC, DST],
      dataSources: [
        { id: "ds_ok", name: "登录", dataMode: "api", apiPath: "/auth/login", apiMethod: "POST" },
        { id: "ds_static", name: "静态", dataMode: "static", apiPath: "/ignored" },
        { id: "ds_nopath", name: "未填地址", dataMode: "api" },
      ],
    });

    // ① 有效引用：存在、API 模式、已配地址 → 通过
    const ok = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetAction: "callApi", params: { dataSourceId: "ds_ok" } },
    });
    expect(ok.ok).toBe(true);

    // ② 引用不存在 → 拒绝并指路 datasource_list
    const gone = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetAction: "callApi", params: { dataSourceId: "ds_gone" } },
    });
    expect(gone.error).toContain("不是有效的 API 数据源");
    expect(gone.error).toContain("datasource_list");

    // ③ 引用指向静态数据源 → 不是合法目标
    const stat = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetAction: "callApi", params: { dataSourceId: "ds_static" } },
    });
    expect(stat.error).toContain("不是有效的 API 数据源");

    // ④ 引用指向未配地址的数据源 → 指路 datasource_update
    const nopath = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetAction: "callApi", params: { dataSourceId: "ds_nopath" } },
    });
    expect(nopath.error).toContain("未配置地址");
    expect(nopath.error).toContain("datasource_update");

    // ⑤ url 与 dataSourceId 都缺 → 联合校验拒绝（词表 schema 已放开 url 必填）
    const empty = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetAction: "callApi", params: { method: "GET" } },
    });
    expect(empty.error).toContain("url 或 dataSourceId 至少其一");

    // ⑥ 手填 url（旧写法）照常通过
    const legacy = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetAction: "callApi", params: { url: "/api/x" } },
    });
    expect(legacy.ok).toBe(true);
  });

  it("内联绑定（无 definitionId）被创建但带「先定义、再绑定」引导警告", () => {
    const { ctx } = makeCtx({ comps: [SRC, DST] });
    const r = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" },
    });
    expect(r.ok).toBe(true);
    const warnings = (r.data as { warnings: Array<{ code: string; detail: string }> }).warnings;
    expect(warnings.some((w) => w.code === "inline-binding-without-definition")).toBe(true);
    expect(warnings.find((w) => w.code === "inline-binding-without-definition")!.detail).toContain("event_definition_add");

    // 带 definitionId 的规范通道：无引导警告
    const d = run(ctx, "event_definition_add", {
      definition: { name: "跳产品页", triggerSource: "interaction", sourceEvent: "onClick", targetAction: "switchView", params: { viewId: "v2" } },
    });
    const defId = (d.data as { eventDefinition: { id: string } }).eventDefinition.id;
    const r2 = run(ctx, "event_bind", { binding: { definitionId: defId, sourceComponentId: "btn1" } });
    expect(r2.ok).toBe(true);
    const w2 = (r2.data as { warnings: Array<{ code: string }> }).warnings;
    expect(w2.some((w) => w.code === "inline-binding-without-definition")).toBe(false);
  });

  it("state 触发源未实现：绑定与定义都明确拒绝（不造假控件），交互触发不受影响", () => {
    const { ctx } = makeCtx({ comps: [SRC, DST] });
    const bind = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onStateChange", triggerSource: "state", targetComponentId: "card1", targetAction: "show" },
    });
    expect(bind.error).toContain("state");
    expect(bind.error).toContain("尚未实现");

    const def = run(ctx, "event_definition_add", {
      definition: { name: "状态切换跳转", triggerSource: "state", sourceEvent: "onStateChange", targetAction: "switchView", params: { viewId: "v2" } },
    });
    expect(def.error).toContain("尚未实现");

    // 交互绑定照常通过
    const ok = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" },
    });
    expect(ok.ok).toBe(true);
  });

  it("动作参数按注册表 schema 校验：navigate 少 url 不建，给了就通过", () => {
    const { ctx, bindingsOf } = makeCtx({ comps: [SRC, DST] });
    const missing = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "navigate" },
    });
    expect(missing.error).toContain("缺必填参数 url");
    expect(bindingsOf()).toHaveLength(0);

    const ok = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "navigate", params: { url: "https://example.com" } },
    });
    expect(ok.ok).toBe(true);
    expect((bindingsOf()[0].params as Record<string, unknown>).url).toBe("https://example.com");
  });

  it("越界动作参数被丢弃并记名（不许配了没用的参数还以为生效）", () => {
    const { ctx } = makeCtx({ comps: [SRC, DST] });
    const r = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "navigate", params: { url: "https://a.test", method: "POST" } },
    });
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys;
    expect(dropped.map((d) => d.key)).toContain("params.method");
    expect(r.ok).toBe(true); // 软问题：绑定仍建成，但要如实上报
  });

  it("词表外动作 / 非法 throttle 值：一个拒建、一个丢弃记名", () => {
    const { ctx } = makeCtx({ comps: [SRC, DST] });
    expect(run(ctx, "event_bind", { binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "teleport" } }).error).toContain("不是内置动作");

    const r = run(ctx, "event_bind", {
      binding: { sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide", throttle: -5, bogusField: 1 },
    });
    const keys = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys.map((d) => d.key);
    expect(keys).toContain("throttle");
    expect(keys).toContain("bogusField");
  });

  it("event_update 只改 enabled 不该被必填项卡住（按合并后的完整绑定校验）", () => {
    const existing = { id: "e1", sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "navigate", params: { url: "https://a.test" } };
    const { ctx, bindingsOf } = makeCtx({ comps: [SRC, DST], bindings: [existing] });
    const r = run(ctx, "event_update", { id: "e1", enabled: false });
    expect(r.ok).toBe(true);
    expect(bindingsOf()[0].enabled).toBe(false);
    expect(bindingsOf()[0].targetAction).toBe("navigate"); // 没提的字段必须留着
  });

  it("event_unbind 只删真实存在的；不存在的 id 零改动", () => {
    const existing = { id: "e1", sourceComponentId: "btn1", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" };
    const { ctx, calls, bindingsOf } = makeCtx({ comps: [SRC, DST], bindings: [existing] });
    expect(run(ctx, "event_unbind", { id: "ghost" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(calls.filter((c) => c.startsWith("bind:"))).toEqual([]);
    const r = run(ctx, "event_unbind", { id: "e1" });
    expect((r.data as { removedSummary: string }).removedSummary).toContain("btn1.onClick");
    expect(bindingsOf()).toHaveLength(0);
  });

  it("event_actions_doc：动作与参数 schema 直接来自注册表（本工具不复制一份）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "event_actions_doc", { componentType: "form-input" }) as {
      data: { actions: Array<{ name: string; params: unknown[] }>; sourceEvents: Array<{ name: string }>; note: string };
    };
    expect(r.data.actions.length).toBeGreaterThanOrEqual(15);
    expect(r.data.actions.map((a) => a.name)).toContain("navigateToScene");
    const nav = r.data.actions.find((a) => a.name === "navigate")!;
    expect((nav.params as Array<{ key: string; required: boolean }>).some((p) => p.key === "url" && p.required)).toBe(true);
    // 输入类组件多一套 input/change/focus/blur/keyup
    expect(r.data.sourceEvents.map((e) => e.name)).toContain("change");
  });
});

describe("canvas_ops 执行器 · 站点级事件定义（先定义、再绑定）", () => {
  const SRC = comp({ id: "btn1", type: "button-primary", name: "提交按钮" });
  const DST = comp({ id: "card1", type: "card", name: "结果卡片" });

  it("event_definition_add：name 必填；建好后 list 可见且引用计数为 0", () => {
    const { ctx, calls } = makeCtx({ comps: [SRC, DST] });
    expect(run(ctx, "event_definition_add", { name: "" }).error).toContain("name");
    expect(calls.filter((c) => c.startsWith("evtdef:"))).toEqual([]);

    const created = run(ctx, "event_definition_add", {
      name: "隐藏卡片",
      sourceEvent: "onClick",
      targetComponentId: "card1",
      targetAction: "hide",
    }) as { ok: boolean; data: { eventDefinition: { id: string } } };
    expect(created.ok).toBe(true);
    expect(created.data.eventDefinition.id).toBeTruthy();

    const list = run(ctx, "event_definition_list", {}) as {
      data: { total: number; eventDefinitions: Array<{ refCount: number }> };
    };
    expect(list.data.total).toBe(1);
    expect(list.data.eventDefinitions[0].refCount).toBe(0);
  });

  it("先定义、再绑定：只传 {definitionId, sourceComponentId} 也建成，并继承定义的触发/动作", () => {
    const { ctx, bindingsOf } = makeCtx({
      comps: [SRC, DST],
      eventDefinitions: [
        { id: "evt_def_1", name: "隐藏卡片", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" },
      ],
    });
    const r = run(ctx, "event_bind", { binding: { definitionId: "evt_def_1", sourceComponentId: "btn1" } });
    expect(r.ok).toBe(true);
    const saved = bindingsOf()[0];
    expect(saved.definitionId).toBe("evt_def_1");
    expect(saved.sourceEvent).toBe("onClick");
    expect(saved.targetComponentId).toBe("card1");
    expect(saved.targetAction).toBe("hide");
  });

  it("definitionId 不存在：拒绝且零副作用（绝不建悬空绑定）", () => {
    const { ctx, calls, bindingsOf } = makeCtx({ comps: [SRC, DST] });
    const r = run(ctx, "event_bind", { binding: { definitionId: "ghost", sourceComponentId: "btn1" } });
    expect(r.error).toContain("不在当前网站的事件定义");
    expect(calls.filter((c) => c.startsWith("bind:"))).toEqual([]);
    expect(bindingsOf()).toHaveLength(0);
  });

  it("event_definition_refs：definitionId 反查绑定、bindingId 正查定义", () => {
    const existing = {
      id: "e1", definitionId: "evt_def_1", sourceComponentId: "btn1",
      sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide",
    };
    const { ctx } = makeCtx({
      comps: [SRC, DST],
      bindings: [existing],
      eventDefinitions: [{ id: "evt_def_1", name: "隐藏卡片", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" }],
    });
    const fwd = run(ctx, "event_definition_refs", { definitionId: "evt_def_1" }) as {
      data: { total: number; refs: Array<{ bindingId: string; viewName: string | null }> };
    };
    expect(fwd.data.total).toBe(1);
    expect(fwd.data.refs[0].bindingId).toBe("e1");
    expect(fwd.data.refs[0].viewName).toBe("首页");

    const back = run(ctx, "event_definition_refs", { bindingId: "e1" }) as {
      data: { definition: { id: string } };
    };
    expect(back.data.definition.id).toBe("evt_def_1");
  });

  it("event_definition_remove：有引用默认拒删，confirm:true 才删并报悬空警告", () => {
    const existing = {
      id: "e1", definitionId: "evt_def_1", sourceComponentId: "btn1",
      sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide",
    };
    const { ctx, calls } = makeCtx({
      comps: [SRC, DST],
      bindings: [existing],
      eventDefinitions: [{ id: "evt_def_1", name: "隐藏卡片" }],
    });
    expect(run(ctx, "event_definition_remove", { id: "evt_def_1" }).error).toContain("WC_CANVAS_EVENT_DEFINITION_BOUNDED");
    expect(calls.filter((c) => c.startsWith("evtdef:remove"))).toEqual([]);

    const r = run(ctx, "event_definition_remove", { id: "evt_def_1", confirm: true }) as {
      ok: boolean;
      data: { warnings: Array<{ code: string }> };
    };
    expect(r.ok).toBe(true);
    expect(r.data.warnings.some((w) => w.code === "dangling-binding")).toBe(true);
  });

  it("event_definition_update：局部改，未提字段保留", () => {
    const { ctx } = makeCtx({
      comps: [SRC, DST],
      eventDefinitions: [
        { id: "evt_def_1", name: "旧名", sourceEvent: "onClick", targetComponentId: "card1", targetAction: "hide" },
      ],
    });
    const r = run(ctx, "event_definition_update", { id: "evt_def_1", name: "新名" }) as {
      ok: boolean;
      data: { eventDefinition: { name: string; sourceEvent: string } };
    };
    expect(r.ok).toBe(true);
    expect(r.data.eventDefinition.name).toBe("新名");
    expect(r.data.eventDefinition.sourceEvent).toBe("onClick");
  });
});

describe("canvas_ops 执行器 · 场景清单与切场边界（刀 52 连接件）", () => {
  it("scene_list：给出可编辑场景与边界（不能建场景、不能替用户落库）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "scene_list", {}) as {
      data: { total: number; scenes: Array<{ id: string; active: boolean; viewCount: number; componentCount: number }>; howToUse: string; boundary: string };
    };
    expect(r.data.total).toBe(2);
    expect(r.data.scenes.find((sc) => sc.active)?.id).toBe("s1");
    expect(r.data.scenes[1].componentCount).toBe(3);
    expect(r.data.howToUse).toContain("scene_open");
    expect(r.data.boundary).toContain("DB WRITE RULE");
  });

  it("scene_open 不在同步裁决器里假装成功（必须走 host 的有界等待）", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "scene_open", { sceneId: "s2" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_ROUTED_IN_HOST");
    expect(calls).toEqual([]);
  });
});

describe("canvas_ops 执行器 · action_invoke 边界（刀 50b）", () => {
  it("同步裁决器里明确拒答：执行者必须经 host 从编辑器引擎接缝拿", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "action_invoke", { componentId: "c1", action: "hide" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_ROUTED_IN_HOST");
    expect(calls).toEqual([]);
  });

  it("plan_apply 禁列 action_invoke：装配批不是发射运行期副作用的地方", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "plan_apply", {
      ops: [{ action: "action_invoke", args: { componentId: "c1", action: "hide" } }],
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_PLAN_PRECHECK");
    expect(r.error).toContain("action_invoke");
    expect(calls).toEqual([]);
  });
});

/* ────────────── 刀 47C：layer_tree 图层树回读 ────────────── */

function layer(over: Partial<OpsLayer> & { id: string }): OpsLayer {
  return {
    name: over.id,
    type: "layer",
    parentId: null,
    children: [],
    order: 0,
    visible: true,
    locked: false,
    opacity: 1,
    ...over,
  };
}

describe("canvas_ops 执行器 · layer_tree（刀 47C）", () => {
  it("基础形状：层按 order 升序、组件带几何摘要、默认含组件清单", () => {
    const { ctx } = makeCtx({
      comps: [
        comp({ id: "c1", layerId: "L2", zIndex: 2 }),
        comp({ id: "c2", layerId: "L1", zIndex: 1 }),
      ],
      layers: [
        layer({ id: "L2", name: "上层", order: 2 }),
        layer({ id: "L1", name: "底层", order: 1, isDefault: true }),
      ],
    });
    const r = run(ctx, "layer_tree");
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(d.layerTotal).toBe(2);
    expect(d.componentTotal).toBe(2);
    const tree = d.tree as Array<Record<string, unknown>>;
    expect(tree.map((n) => n.layerId)).toEqual(["L1", "L2"]);
    expect(tree[0].isDefault).toBe(true);
    const items = (tree[0].components as Record<string, unknown>).items as Array<Record<string, unknown>>;
    expect(items[0].id).toBe("c2");
    expect(items[0].transform).toMatchObject({ width: 100, height: 40 });
    // config 不进图层树回包（防灌爆），这是本动作与 component_get 的分工
    expect(items[0].config).toBeUndefined();
  });

  it("children 缺失 parentId 的层仍算根层（flattenLayerTree 同口径的历史坑）", () => {
    const legacy = { id: "LX", name: "老视图层", type: "layer" as const, children: [], order: 0, visible: true, locked: false, opacity: 1 };
    const { ctx } = makeCtx({ layers: [legacy], comps: [comp({ id: "cx", layerId: "LX" })] });
    const r = run(ctx, "layer_tree");
    const d = r.data as Record<string, unknown>;
    expect((d.tree as Array<Record<string, unknown>>).map((n) => n.layerId)).toEqual(["LX"]);
    expect(d.orphanLayers).toEqual([]);
  });

  it("parentId 指向不存在的层 → orphanLayers 如实上报，不静默丢层", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1" }), layer({ id: "L9", name: "断链层", parentId: "GONE" })],
    });
    const d = run(ctx, "layer_tree").data as Record<string, unknown>;
    expect(d.orphanLayers).toMatchObject([{ layerId: "L9", reason: "parent_missing", brokenParentId: "GONE" }]);
    expect((d.tree as unknown[]).length).toBe(1);
  });

  it("parentId 成环的层：既不丢也不假装正常，补报 unreachable_parent_chain", () => {
    const { ctx } = makeCtx({
      layers: [
        layer({ id: "L1" }),
        layer({ id: "LA", parentId: "LB", children: ["LB"] }),
        layer({ id: "LB", parentId: "LA", children: ["LA"] }),
      ],
    });
    const d = run(ctx, "layer_tree").data as Record<string, unknown>;
    const orphans = d.orphanLayers as Array<Record<string, unknown>>;
    expect(orphans.map((o) => o.layerId).sort()).toEqual(["LA", "LB"]);
    expect(orphans.every((o) => o.reason === "unreachable_parent_chain")).toBe(true);
  });

  it("组件 layerId 缺失或指向不存在的层 → unassignedComponents（画布不可见的事故信号）", () => {
    const { ctx } = makeCtx({
      comps: [comp({ id: "c1", layerId: "L1" }), comp({ id: "c2", layerId: "" }), comp({ id: "c3", layerId: "GHOST" })],
      layers: [layer({ id: "L1" })],
    });
    const d = run(ctx, "layer_tree").data as Record<string, unknown>;
    const un = d.unassignedComponents as Record<string, unknown>;
    expect(un.total).toBe(2);
    const ids = (un.items as Array<Record<string, unknown>>).map((i) => i.id);
    expect(ids).toEqual(["c2", "c3"]);
  });

  it("层内组件按 parentId 嵌套；父断链标 detachedParentId、环平铺补报不丢件", () => {
    const { ctx } = makeCtx({
      comps: [
        comp({ id: "box", layerId: "L1", parentId: null, zIndex: 1 }),
        comp({ id: "inner", layerId: "L1", parentId: "box", zIndex: 2 }),
        comp({ id: "detached", layerId: "L1", parentId: "NOPE" }),
        comp({ id: "pa", layerId: "L1", parentId: "pb" }),
        comp({ id: "pb", layerId: "L1", parentId: "pa" }),
      ],
      layers: [layer({ id: "L1" })],
    });
    const d = run(ctx, "layer_tree").data as Record<string, unknown>;
    const node = (d.tree as Array<Record<string, unknown>>)[0];
    const items = (node.components as Record<string, unknown>).items as Array<Record<string, unknown>>;
    const box = items.find((i) => i.id === "box")!;
    expect((box.children as Array<Record<string, unknown>>).map((c) => c.id)).toEqual(["inner"]);
    expect(items.find((i) => i.id === "detached")!.detachedParentId).toBe("NOPE");
    // pa/pb 互为父：从任何根到不了 → 以 parentCycle 平铺补报
    expect(items.filter((i) => i.orphan === "parentCycle").map((i) => i.id).sort()).toEqual(["pa", "pb"]);
    // 顶层 4 行 = box / detached / pa / pb（inner 嵌在 box 下），total 才是全量 5：一件都不许丢
    expect(items.length).toBe(4);
    expect((node.components as Record<string, unknown>).total).toBe(5);
  });

  it("layerId 参数取子树；未知层报 WC_CANVAS_NOT_FOUND；子树模式不把未走的层冒充孤层", () => {
    const { ctx } = makeCtx({
      layers: [
        layer({ id: "G1", type: "group", children: ["L1"], order: 1 }),
        layer({ id: "L1", parentId: "G1", order: 1 }),
        layer({ id: "OTHER", order: 2 }),
      ],
      comps: [comp({ id: "c1", layerId: "L1" }), comp({ id: "c2", layerId: "OTHER" })],
    });
    const sub = run(ctx, "layer_tree", { layerId: "G1" }).data as Record<string, unknown>;
    const tree = sub.tree as Array<Record<string, unknown>>;
    expect(tree.length).toBe(1);
    expect(tree[0].layerId).toBe("G1");
    const child = (tree[0].children as Array<Record<string, unknown>>)[0];
    expect((child.components as Record<string, unknown>).items).toMatchObject([{ id: "c1" }]);
    // OTHER 不在子树里但不是孤层：子树模式不许把它混进事故清单
    expect(sub.orphanLayers).toEqual([]);

    const bad = run(ctx, "layer_tree", { layerId: "NOPE" });
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain("WC_CANVAS_NOT_FOUND");
  });

  it("includeComponents:false → 只给骨架与计数，省上下文", () => {
    const { ctx } = makeCtx({ comps: [comp({ id: "c1", layerId: "L1" })], layers: [layer({ id: "L1" })] });
    const d = run(ctx, "layer_tree", { includeComponents: false }).data as Record<string, unknown>;
    const node = (d.tree as Array<Record<string, unknown>>)[0];
    expect(node.componentTotal).toBe(1);
    expect(node.components).toBeUndefined();
  });

  it("layer_tree 是读动作：plan_apply 可以列它，但它不落任何写", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "plan_apply", { ops: [{ action: "layer_tree" }] });
    expect(r.ok).toBe(true);
    expect(calls).toEqual([]);
  });
});

/* ══════════════════ 第五十一轮 · 刀 47D：图层写侧（AI 第一次能自己搭装配层级） ══════════════════
 * 这一层的验收重点不是"能不能改"，而是三件事：
 * ① 拒绝时**零副作用**（AI 拼错参数不该留下半个层）；
 * ② 破坏性动作（删层连带删组件）必须**先算账再动手**，账目与 fake 真删的集合一字不差；
 * ③ 每次写都**回读真值**，回包说的 layerId/order/children 是 store 落完之后的形状。
 */
describe("canvas_ops 执行器 · 图层写侧（刀 47D）", () => {
  // ─────── layer_add ───────
  it("layer_add：默认建渲染层、排到同层末尾，回包把新层 id 直接递到 howToUse 里", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1", isDefault: true })] });
    const r = run(ctx, "layer_add", { name: "首屏 Hero" });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    const node = d.layer as Record<string, unknown>;
    expect(node.name).toBe("首屏 Hero");
    expect(node.type).toBe("layer");
    expect(node.parentId).toBeNull();
    expect(d.howToUse).toContain(String(node.layerId));
    expect(calls).toEqual([`layer:add:layer:root`]);
  });

  it("layer_add：kind=group 建分组，挂到指定父层的 children 里", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1" })] });
    const d = run(ctx, "layer_add", { kind: "group", name: "导航组", parentId: "L1" }).data as Record<string, unknown>;
    const node = d.layer as Record<string, unknown>;
    expect(node.type).toBe("group");
    expect(node.parentId).toBe("L1");
    expect((ctx.layers().find((l) => l.id === "L1")!.children)).toContain(node.layerId);
    // 父是渲染层而不是分组：给告警但不拦（渲染仍然可见，是组织语义的问题）
    expect((d.warnings as Array<Record<string, unknown>>).some((w) => w.code === "parent-not-group")).toBe(true);
  });

  it("layer_add：kind 不认识 / 名字超长 → 报错且零副作用（不留半个层）", () => {
    const { ctx, calls } = makeCtx();
    const badKind = run(ctx, "layer_add", { kind: "folder" });
    expect(badKind.error).toContain("WC_CANVAS_BAD_ARGS");
    const badName = run(ctx, "layer_add", { name: "x".repeat(81) });
    expect(badName.error).toContain("WC_CANVAS_BAD_ARGS");
    expect(calls).toEqual([]);
  });

  it("layer_add：父层不存在或被锁 → 一律 NOT_FOUND / LOCKED，且零副作用", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1", name: "底", locked: true })] });
    expect(run(ctx, "layer_add", { parentId: "NOPE" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(run(ctx, "layer_add", { parentId: "L1" }).error).toContain("WC_CANVAS_LOCKED");
    expect(calls).toEqual([]);
    expect(ctx.layers().length).toBe(1);
  });

  // ─────── 分家防线（2026-12-22）：建层即激活 ───────
  it("分家防线：layer_add 建层即激活 —— ctx 有 setActiveLayer 时调用新层 id，howToUse 多带激活说明", () => {
    const plain = makeCtx({ layers: [layer({ id: "L1", isDefault: true })] });
    const withAct = makeCtx({ layers: [layer({ id: "L1", isDefault: true })] });
    const activated: string[] = [];
    (withAct.ctx as { setActiveLayer?: (id: string) => void }).setActiveLayer = (id) => {
      activated.push(id);
    };
    const rPlain = run(plain.ctx, "layer_add", { name: "Hero 区" });
    const rAct = run(withAct.ctx, "layer_add", { name: "Hero 区" });
    expect(rAct.ok).toBe(true);
    const node = (rAct.data as Record<string, unknown>).layer as Record<string, unknown>;
    expect(activated).toEqual([String(node.layerId)]);
    // 老 fake ctx（没实现 setActiveLayer）照常工作：不激活、不假装
    expect(rPlain.ok).toBe(true);
    // 激活版 howToUse = 基础文案 + 激活说明（locale 无关的长度断言）
    expect(String((rAct.data as Record<string, unknown>).howToUse).length)
      .toBeGreaterThan(String((rPlain.data as Record<string, unknown>).howToUse).length);
    // 激活走独立原语，不进写入账（calls 与无激活版相同）
    expect(withAct.calls).toEqual(["layer:add:layer:root"]);
  });

  it("分家防线：kind=group 建分组不激活，howToUse 引导组内继续建渲染层（组件不直接挂分组）", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1", isDefault: true })] });
    const activated: string[] = [];
    (ctx as { setActiveLayer?: (id: string) => void }).setActiveLayer = (id) => {
      activated.push(id);
    };
    const r = run(ctx, "layer_add", { kind: "group", name: "页面结构" });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    const node = d.layer as Record<string, unknown>;
    // 分组不激活：组件落点不跟着分组走
    expect(activated).toEqual([]);
    // howToUse 必须把"组内建渲染层"的下一步递到 AI 手上（含组 id），且不再是"往这层放组件"
    const howToUse = String(d.howToUse);
    expect(howToUse).toContain(String(node.layerId));
    expect(howToUse).toContain("parentId");
    expect(howToUse).toContain("渲染层");
  });

  // ─────── layer_update ───────
  it("layer_update：改名 + 隐藏都落，回包是回读后的真值（含层内组件数）", () => {
    const { ctx, calls } = makeCtx({
      layers: [layer({ id: "L1", name: "旧名" }), layer({ id: "L2" })],
      comps: [comp({ id: "c1", layerId: "L1" })],
    });
    const d = run(ctx, "layer_update", { layerId: "L1", name: "头部", visible: false }).data as Record<string, unknown>;
    const node = d.layer as Record<string, unknown>;
    expect(d.applied).toEqual(["name", "visible"]);
    expect([node.name, node.visible, node.componentCount]).toEqual(["头部", false, 1]);
    expect(calls).toEqual(["layer:update:L1:name+visible"]);
    expect((d.warnings as Array<Record<string, unknown>>).some((w) => w.code === "layer-hidden")).toBe(true);
  });

  it("layer_update：opacity 越界拒收不夹值（1.5 不许被「好心」改成 1）", () => {
    const { ctx, calls } = makeCtx();
    const d = run(ctx, "layer_update", { layerId: "L1", opacity: 1.5 }).data as Record<string, unknown>;
    expect(d.applied).toEqual([]);
    expect((d.droppedKeys as Array<Record<string, unknown>>).map((k) => k.key)).toEqual(["opacity"]);
    expect(ctx.layers()[0].opacity).toBe(1);
    expect(calls).toEqual([]);
    const ok = run(ctx, "layer_update", { layerId: "L1", opacity: 0.4 }).data as Record<string, unknown>;
    expect((ok.layer as Record<string, unknown>).opacity).toBe(0.4);
  });

  it("layer_update：想直接改 type / order → 明确引到正确通道，不偷偷做", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1", name: "底" })] });
    const d = run(ctx, "layer_update", { layerId: "L1", type: "group", order: 3 }).data as Record<string, unknown>;
    expect(d.applied).toEqual([]);
    const codes = (d.warnings as Array<Record<string, unknown>>).map((w) => w.code);
    expect(codes).toContain("layer-type-immutable");
    expect(codes).toContain("use-layer-move");
    expect(ctx.layers()[0].type).toBe("layer");
  });

  it("layer_update：锁定层拒绝一切改动，唯独显式 locked:false 放行（解锁是退路）", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1", locked: true })] });
    expect(run(ctx, "layer_update", { layerId: "L1", name: "改名试试" }).error).toContain("WC_CANVAS_LOCKED");
    expect(run(ctx, "layer_update", { layerId: "L1", visible: false }).error).toContain("WC_CANVAS_LOCKED");
    expect(calls).toEqual([]);
    const unlock = run(ctx, "layer_update", { layerId: "L1", locked: false });
    expect(unlock.ok).toBe(true);
    expect(ctx.layers()[0].locked).toBe(false);
  });

  it("layer_update：分组显隐按面板同规则级联到 children 子层，cascadedTo 点名改过谁", () => {
    const { ctx, calls } = makeCtx({
      layers: [
        layer({ id: "G1", type: "group", children: ["L1"] }),
        layer({ id: "L1", parentId: "G1" }),
        layer({ id: "OTHER" }),
      ],
    });
    const d = run(ctx, "layer_update", { layerId: "G1", visible: false }).data as Record<string, unknown>;
    expect(d.cascadedTo).toEqual(["L1"]);
    expect(ctx.layers().find((l) => l.id === "L1")!.visible).toBe(false);
    expect(ctx.layers().find((l) => l.id === "OTHER")!.visible).toBe(true);
    expect(calls.filter((c) => c.startsWith("layer:update"))).toEqual(["layer:update:G1:visible", "layer:update:L1:visible"]);
    const cascade = (d.warnings as Array<Record<string, unknown>>).find((w) => w.code === "cascade");
    expect(String(cascade?.detail)).toContain("Ctrl+Z 仅回退一层");
  });

  // ─────── layer_move ───────
  it("layer_move：挪进自己的子层 = 父子环 → 拒绝且零副作用", () => {
    const { ctx, calls } = makeCtx({
      layers: [layer({ id: "G1", type: "group", children: ["G2"] }), layer({ id: "G2", type: "group", parentId: "G1", children: ["L1"] }), layer({ id: "L1", parentId: "G2" })],
    });
    const r = run(ctx, "layer_move", { layerId: "G1", parentId: "L1" });
    expect(r.error).toContain("WC_CANVAS_CYCLE");
    expect(r.error).toContain("unreachable_parent_chain");
    expect(calls).toEqual([]);
    expect(ctx.layers().find((l) => l.id === "G1")!.parentId).toBeNull();
  });

  it("layer_move：parentId:null 移到根、children 两处账都跟着改；省略 parentId 是纯排序", () => {
    const { ctx, calls } = makeCtx({
      layers: [layer({ id: "G1", type: "group", children: ["L1"] }), layer({ id: "L1", parentId: "G1", order: 0 }), layer({ id: "L2", order: 1 })],
    });
    const toRoot = run(ctx, "layer_move", { layerId: "L1", parentId: null }).data as Record<string, unknown>;
    expect(toRoot.moved).toMatchObject({ fromParentId: "G1", toParentId: null });
    expect(ctx.layers().find((l) => l.id === "L1")!.parentId).toBeNull();
    expect(ctx.layers().find((l) => l.id === "G1")!.children).toEqual([]);

    run(ctx, "layer_move", { layerId: "L1", order: 7 });
    expect(calls[calls.length - 1]).toBe("layer:move:L1->root@7");
    expect(ctx.layers().find((l) => l.id === "L1")!.order).toBe(7);
    expect(ctx.layers().find((l) => l.id === "L1")!.parentId).toBeNull();
  });

  it("layer_move：order 非有限数或负数、父层不存在、层被锁 → 全部拒绝且零副作用", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1" }), layer({ id: "LOCK", locked: true })] });
    expect(run(ctx, "layer_move", { layerId: "L1", order: -2 }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "layer_move", { layerId: "L1", order: "abc" }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "layer_move", { layerId: "L1", parentId: "NOPE" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(run(ctx, "layer_move", { layerId: "NOPE" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(run(ctx, "layer_move", { layerId: "LOCK", order: 1 }).error).toContain("WC_CANVAS_LOCKED");
    expect(calls).toEqual([]);
  });

  it("layer_move：默认图层不许换父级，但允许纯排序（它是 activeLayerId 的兜底）", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "DEF", isDefault: true }), layer({ id: "G1", type: "group" })] });
    expect(run(ctx, "layer_move", { layerId: "DEF", parentId: "G1" }).error).toContain("WC_CANVAS_DEFAULT_LAYER");
    expect(run(ctx, "layer_move", { layerId: "DEF", order: 3 }).ok).toBe(true);
    expect(calls).toEqual(["layer:move:DEF->root@3"]);
  });

  // ─────── layer_remove ───────
  it("layer_remove：默认图层明确拒绝（store 是静默 return，这里不许谎报成功）", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "DEF", isDefault: true }), layer({ id: "L2" })] });
    const r = run(ctx, "layer_remove", { layerId: "DEF", confirm: true });
    expect(r.error).toContain("WC_CANVAS_DEFAULT_LAYER");
    expect(calls).toEqual([]);
  });

  it("layer_remove：层里还有组件 → 先报账本并拒绝；confirm:true 才动手，账本与真删集合一字不差", () => {
    const { ctx, calls, comps } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group", children: ["G2"] }), layer({ id: "G2", type: "group", parentId: "G1", children: ["L3"] }), layer({ id: "L3", parentId: "G2" })],
      comps: [comp({ id: "c1", layerId: "L3" }), comp({ id: "c2", layerId: "L1" })],
    });
    const refused = run(ctx, "layer_remove", { layerId: "G1" });
    expect(refused.error).toContain("WC_CANVAS_LAYER_NOT_EMPTY");
    expect(refused.error).toContain("2 个子层"); // G1 → G2 → L3：连带两个子层，账目必须等于 store 真正会删的集合
    expect(refused.error).toContain("1 个组件");
    expect(calls).toEqual([]);
    expect(comps.length).toBe(2);

    const d = run(ctx, "layer_remove", { layerId: "G1", confirm: true }).data as Record<string, unknown>;
    expect(d.removedLayerIds).toEqual(["G1", "G2", "L3"]);
    expect(d.removedComponentIds).toEqual(["c1"]);
    expect(d.layerTotal).toBe(1);
    expect(d.componentTotal).toBe(1);
    // fake 真删的与回包报的必须一致（两套独立实现，不许对不上）
    expect(ctx.layers().map((l) => l.id)).toEqual(["L1"]);
    expect(comps.map((c) => c.id)).toEqual(["c2"]);
  });

  it("layer_remove：children 没登记、只靠 parentId 挂着的子层不许被冒充「已删」，报成断链孤层", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group", children: [] }), layer({ id: "L9", parentId: "G1" })],
      comps: [comp({ id: "c9", layerId: "L9" })],
    });
    const d = run(ctx, "layer_remove", { layerId: "G1" }).data as Record<string, unknown>;
    expect(d.removedLayerIds).toEqual(["G1"]); // store 只认 children：L9 没被删，报成删了就是谎
    const codes = (d.warnings as Array<Record<string, unknown>>).map((w) => w.code);
    expect(codes).toContain("broken-parent-links");
    expect(ctx.layers().map((l) => l.id)).toEqual(["L1", "L9"]);
  });

  it("layer_remove：只剩这一层 → 拒绝（删了就没有能放东西的地方）", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "ONLY" })], comps: [] });
    expect(run(ctx, "layer_remove", { layerId: "ONLY", confirm: true }).error).toContain("WC_CANVAS_LAST_LAYER");
    expect(calls).toEqual([]);
  });

  it("layer_remove：本来就断链的组件与本次删掉的件分开报（stranded ≠ removed）", () => {
    const { ctx, comps } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1" })],
      // cA 真在 G1 里（会被连带删）；cX 的 layerId 早就是坏的（本次没碰它，但它在画布上看不见）
      comps: [comp({ id: "cA", layerId: "G1" }), comp({ id: "cX", layerId: "NOPE" })],
    });
    const d = run(ctx, "layer_remove", { layerId: "G1", confirm: true }).data as Record<string, unknown>;
    expect(d.removedComponentIds).toEqual(["cA"]);
    expect(d.componentTotal).toBe(1);
    const stranded = (d.warnings as Array<Record<string, unknown>>).find((w) => w.code === "stranded-components");
    expect(String(stranded?.detail)).toContain("cX");
    expect(String(stranded?.detail)).toContain("本来就已断链");
    expect(comps.map((c) => c.id)).toEqual(["cX"]);
  });

  it("layer_remove：空层不给 confirm 也放行（没有东西被连带删掉，就不该拦用户）", () => {
    const { ctx, comps } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "EMPTY" })],
      comps: [comp({ id: "c1", layerId: "L1" })],
    });
    const d = run(ctx, "layer_remove", { layerId: "EMPTY" }).data as Record<string, unknown>;
    expect(d.removedLayerIds).toEqual(["EMPTY"]);
    expect(d.removedComponentIds).toEqual([]);
    expect(comps.length).toBe(1);
    expect((d.warnings as Array<Record<string, unknown>>).some((w) => w.code === "stranded-components")).toBe(false);
  });

  // ─────── component_move_to_layer ───────
  it("component_move_to_layer：目标是分组 → 拒绝并说清「画布只渲染 layer」，零副作用", () => {
    const { ctx, calls, comps } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group" })],
      comps: [comp({ id: "c1", layerId: "L1" })],
    });
    const r = run(ctx, "component_move_to_layer", { componentId: "c1", layerId: "G1" });
    expect(r.error).toContain("WC_CANVAS_NOT_RENDER_LAYER");
    expect(r.error).toContain("消失");
    expect(calls).toEqual([]);
    expect(comps[0].layerId).toBe("L1");
  });

  it("component_move_to_layer：连带整棵子树一起挪（父子必须同层），并如实报「连带了几件」", () => {
    const { ctx, comps } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "L2" })],
      comps: [comp({ id: "c1", layerId: "L1", children: ["c2"] }), comp({ id: "c2", layerId: "L1", parentId: "c1", children: ["c3"] }), comp({ id: "c3", layerId: "L1", parentId: "c2" })],
    });
    const d = run(ctx, "component_move_to_layer", { componentId: "c1", layerId: "L2" }).data as Record<string, unknown>;
    expect(d.moved).toMatchObject({ fromLayerId: "L1", toLayerId: "L2", toLayerName: "L2" });
    expect((d.component as Record<string, unknown>).layerId).toBe("L2");
    // 子件必须跟着走 —— 否则子件留在旧层，日后 removeLayer 按 layerId 连带删组件时会把它们删掉
    expect(comps.find((c) => c.id === "c2")!.layerId).toBe("L2");
    expect(comps.find((c) => c.id === "c3")!.layerId).toBe("L2");
    const warns = d.warnings as Array<Record<string, unknown>>;
    expect(warns.some((w) => w.code === "children-left-behind")).toBe(false);
    const moved = warns.find((w) => w.code === "children-moved-along");
    expect(String(moved?.detail)).toContain("c2");
    expect(String(moved?.detail)).toContain("c3");
  });

  it("component_move_to_layer：组件锁定 / 层锁定 / 层或组件不存在 → 拒绝且零副作用", () => {
    const { ctx, calls } = makeCtx({
      layers: [layer({ id: "L1" }), layer({ id: "L2", locked: true })],
      comps: [comp({ id: "c1", locked: true }), comp({ id: "c2" })],
    });
    expect(run(ctx, "component_move_to_layer", { componentId: "c1", layerId: "L2" }).error).toContain("WC_CANVAS_LOCKED");
    expect(run(ctx, "component_move_to_layer", { componentId: "c2", layerId: "L2" }).error).toContain("WC_CANVAS_LOCKED");
    expect(run(ctx, "component_move_to_layer", { componentId: "NOPE", layerId: "L1" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(run(ctx, "component_move_to_layer", { componentId: "c2", layerId: "NOPE" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(run(ctx, "component_move_to_layer", { componentId: "c2" }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(calls).toEqual([]);
  });

  it("component_move_to_layer：挪进隐藏层给 layer-hidden 警告（看不见是显隐设计，不是丢件）", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1" }), layer({ id: "L2", visible: false })],
      comps: [comp({ id: "c1", layerId: "L1" })],
    });
    const d = run(ctx, "component_move_to_layer", { componentId: "c1", layerId: "L2" }).data as Record<string, unknown>;
    expect((d.warnings as Array<Record<string, unknown>>).some((w) => w.code === "layer-hidden")).toBe(true);
  });

  // ─────── 与 plan_apply / layer_tree 的接缝 ───────
  it("plan_apply：图层写侧可以编进装配批（建层 → 放组件 → 挪层，一次做完）", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1", isDefault: true })], comps: [] });
    const created = run(ctx, "layer_add", { name: "内容层" }).data as Record<string, unknown>;
    const newLayerId = (created.layer as Record<string, unknown>).layerId as string;
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text", layerId: newLayerId } },
        { action: "layer_update", args: { layerId: newLayerId, name: "主内容" } },
        { action: "layer_tree" },
      ],
    });
    expect(r.ok).toBe(true);
    expect(ctx.layers().find((l) => l.id === newLayerId)!.name).toBe("主内容");
  });

  it("plan_apply：layer_remove 禁列 —— 破坏性动作不许藏在装配批里", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1", isDefault: true }), layer({ id: "L2" })] });
    const r = run(ctx, "plan_apply", { ops: [{ action: "layer_remove", args: { layerId: "L2", confirm: true } }] });
    expect(r.error).toContain("不允许出现在批量清单里");
    expect(calls).toEqual([]);
  });

  it("plan_apply：整批失败时层级改动一起回滚（回滚点必须含 layers）", () => {
    const { ctx, comps } = makeCtx({ layers: [layer({ id: "L1", isDefault: true })], comps: [comp({ id: "c1", layerId: "L1" })] });
    const before = ctx.layers().length;
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "layer_add", args: { name: "临时层" } },
        { action: "component_move_to_layer", args: { componentId: "c1", layerId: "不存在的层" } },
      ],
    });
    expect(r.error).toContain("WC_CANVAS_PLAN_ROLLED_BACK");
    expect(ctx.layers().length).toBe(before);
    expect(comps[0].layerId).toBe("L1");
  });

  it("layer_tree 的回包不再说「没有直调挪层动作」（写了就要改口，说明书不许停在上一轮）", () => {
    const { ctx } = makeCtx();
    const d = run(ctx, "layer_tree").data as Record<string, unknown>;
    expect(String(d.howToUse)).toContain("component_move_to_layer");
    expect(String(d.howToUse)).not.toContain("目前没有直调动作");
  });
});

/* ──────────────────────────────────────────────────────────────────────
 * 第五十二轮 · 刀 61：LayerPatch 的 color 放开与"死键诚实闸门"
 * 实测依据（本轮 grep 全仓）：layer.color 唯一消费点是图层面板图标色
 * （LayerItem.tsx:112）；blendMode/isBackground/background/metadata 面板存得下、
 * 画布与发布产物零读取 —— 对 AI 放开死键 = 教它写一个 applied 却画面不变的成功谎。
 * ────────────────────────────────────────────────────────────────────── */
describe("canvas_ops 执行器 · 图层 color 与死键闸门（刀 61）", () => {
  it("layer_update：color 收十六进制（长短/大小写都认，落库的是 trim 后的原值）", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1" })] });
    const d = run(ctx, "layer_update", { layerId: "L1", color: " #2196F3 " }).data as Record<string, unknown>;
    expect(d.applied).toContain("color");
    expect((d.layer as Record<string, unknown>).color).toBe("#2196F3");
    expect(d.droppedKeys).toEqual([]);
    const short = run(ctx, "layer_update", { layerId: "L1", color: "#abc" }).data as Record<string, unknown>;
    expect((short.layer as Record<string, unknown>).color).toBe("#abc");
  });

  it("layer_update：color 形状不对一律拒收（不猜命名色、不夹不截），且零副作用", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1" })] });
    for (const bad of ["red", "#12", "#12345", 3, true, "#gggggg"]) {
      const d = run(ctx, "layer_update", { layerId: "L1", color: bad }).data as Record<string, unknown>;
      expect((d.droppedKeys as Array<{ key: string }>).some((k) => k.key === "color")).toBe(true);
      expect(d.applied).toEqual([]);
    }
    expect(calls).toEqual([]);
  });

  it("死键四件套：拒收理由是「写了画面不变」，不是「不认识这个键」", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1" })] });
    for (const key of ["blendMode", "isBackground", "background", "metadata"]) {
      const d = run(ctx, "layer_update", { layerId: "L1", [key]: key === "isBackground" ? true : "x" }).data as Record<string, unknown>;
      const dropped = (d.droppedKeys as Array<{ key: string; reason: string }>).find((k) => k.key === key);
      expect(dropped, `${key} 必须被点名`).toBeTruthy();
      // 专属理由：会说清"屏幕/产物不会变"，而不是滑到通用未知键文案上
      expect(dropped!.reason + key).toMatch(/画面|渲染|产物|不变/);
      expect(dropped!.reason).not.toContain("不认识这个键");
    }
    expect(calls).toEqual([]);
  });

  it("背景诉求的指路要落在活键上：isBackground/background 的拒收理由必须给出 canvas_set 出口", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1" })] });
    const d = run(ctx, "layer_update", { layerId: "L1", background: { type: "solid" } }).data as Record<string, unknown>;
    const dropped = (d.droppedKeys as Array<{ key: string; reason: string }>).find((k) => k.key === "background");
    expect(dropped!.reason).toContain("canvas_set");
  });

  it("未知键不再静默消失：layer_update 的 droppedKeys 要如实报「不认识」，layerId 自己不算未知", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1" })] });
    const d = run(ctx, "layer_update", { layerId: "L1", wiggle: 1 }).data as Record<string, unknown>;
    const dropped = (d.droppedKeys as Array<{ key: string; reason: string }>).find((k) => k.key === "wiggle");
    expect(dropped).toBeTruthy();
    expect(dropped!.reason).toContain("不认识这个键");
    expect((d.droppedKeys as Array<{ key: string }>).some((k) => k.key === "layerId")).toBe(false);
  });

  it("混合键账目分得清：能写的照常写，死键单独进 droppedKeys（partial 账不互相吞）", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1" })] });
    const d = run(ctx, "layer_update", { layerId: "L1", name: "导航", blendMode: "multiply" }).data as Record<string, unknown>;
    expect(d.applied).toEqual(["name"]);
    expect((d.droppedKeys as Array<{ key: string }>).some((k) => k.key === "blendMode")).toBe(true);
  });

  it("layer_add：建层即带 color（二次落笔走 updateLayer，multi-write 警告如实交代撤销代价）", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1", isDefault: true })] });
    const d = run(ctx, "layer_add", { name: "Hero", color: "#F44336" }).data as Record<string, unknown>;
    const created = d.layer as Record<string, unknown>;
    expect(created.color).toBe("#F44336");
    expect(calls).toContain(`layer:update:${created.layerId}:color`);
    expect((d.warnings as Array<{ code: string }>).some((w) => w.code === "multi-write")).toBe(true);
  });

  it("layer_add：order 落位复用 moveLayer 原语，howToUse 说清排在第几", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1", isDefault: true }), layer({ id: "L2", order: 1 }), layer({ id: "L3", order: 2 })] });
    const d = run(ctx, "layer_add", { name: "插队层", order: 0 }).data as Record<string, unknown>;
    const created = d.layer as Record<string, unknown>;
    expect(created.order).toBe(0);
    expect(calls).toContain(`layer:move:${created.layerId}->root@0`);
    expect(String(d.howToUse)).toContain("order=0");
  });

  it("layer_add：order 带病 / color 带病 / 死键 / 不认识的参数 —— 全部报错且零副作用", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1", isDefault: true })] });
    for (const bad of [
      { order: -1 },
      { order: 1.5 },
      { color: "red" },
      { blendMode: "multiply" },
      { metadata: { a: 1 } },
      { zzz: true },
      { type: "layer" },
    ]) {
      const r = run(ctx, "layer_add", { name: "不该存在", ...bad });
      expect(r.ok, JSON.stringify(bad)).toBe(false);
      expect(r.error).toContain("未创建任何东西");
    }
    expect(calls).toEqual([]);
  });

  it("锁定层对 color 同样关门（锁定=用户说过别动它），唯一退路仍是显式 locked:false", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1", locked: true })] });
    const r = run(ctx, "layer_update", { layerId: "L1", color: "#2196F3" });
    expect(r.error).toContain("WC_CANVAS_LOCKED");
    expect(calls).toEqual([]);
  });

  it("读侧回读同键同形：layer_tree 节点带 color，没设过的层不带这个键（不给 AI 造 undefined）", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1", color: "#4CAF50" }), layer({ id: "L2" })] });
    const d = run(ctx, "layer_tree", { includeComponents: false }).data as Record<string, unknown>;
    const nodes = (d.tree as Array<Record<string, unknown>>);
    const l1 = nodes.find((n) => n.layerId === "L1")!;
    const l2 = nodes.find((n) => n.layerId === "L2")!;
    expect(l1.color).toBe("#4CAF50");
    expect("color" in l2).toBe(false);
  });
});

/* ══════════════════════════════════════════════════════════════════════
 * 第五十三轮 · 刀 62：批量挪层 + 装配摘要 + 失败回包不再丢证据
 *
 * 这一层锁的三件事：
 * 1. **批量必须整批预检**：一件不合格 = 一个都不挪（部分完成会把回滚成本转嫁给用户的 Ctrl+Z）；
 * 2. **摘要只对根组件算落位**：渲染端只按根组件的 layerId 找层，子组件随父渲染，
 *    拿子组件报"看不见"就是假信号（假信号比漏信号更费轮次：AI 会去修一个不存在的 bug）；
 * 3. **plan_apply 的落位账必须自证**：六桶之和 == rootComponentTotal，对不上就是摘要自己撒了谎
 *    （第六桶 selfHidden 是第五十四轮刀 63 补的：账与文案此前对不上，见该轮用例）。
 * ══════════════════════════════════════════════════════════════════════ */

type MoveRow = { componentId: string; name: string; fromLayerId: string | null; toLayerId: string | null; landed: boolean };
type Warn = { code: string; detail: string };
type PlacementKey = "renderable" | "inGroup" | "inHiddenLayer" | "inOrphanLayer" | "unassigned" | "selfHidden";
type Digest = {
  layerTotal: number;
  componentTotal: number;
  rootComponentTotal: number;
  placement: Record<PlacementKey, number>;
  notRenderedRoots: number;
  notRenderedRootsWhy?: string;
  layers: Array<Record<string, unknown>>;
  layersListed: number;
  layersTruncated: boolean;
  needsAttention: Array<{ issue: string; count: number; detail: string }>;
  howToReview?: string;
  error?: string;
  note?: string;
};

const digestOf = (data: unknown): Digest => (data as { assembly: Digest }).assembly;
const warnsOf = (data: unknown): Warn[] => (data as { warnings: Warn[] }).warnings;
const placementSum = (p: Record<PlacementKey, number>) =>
  p.renderable + p.inGroup + p.inHiddenLayer + p.inOrphanLayer + p.unassigned + p.selfHidden;

describe("canvas_ops 执行器 · 批量挪层与装配摘要（刀 62）", () => {
  // ─────── component_move_to_layer 的批量形态 ───────
  it("一次挪多件：逐件 from→to 的账齐、目标层计数是回读真值、multi-write 把撤销栈的账说出口", () => {
    const { ctx, comps, calls } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "L2" })],
      comps: [comp({ id: "c1", layerId: "L1" }), comp({ id: "c2", layerId: "L1" }), comp({ id: "c3", layerId: "L2" })],
    });
    const r = run(ctx, "component_move_to_layer", { componentIds: ["c1", "c2", "c3"], layerId: "L2" });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(d.movedCount).toBe(3);
    expect(d.requestedCount).toBe(3);
    expect((d.moved as MoveRow[]).map((x) => x.componentId)).toEqual(["c1", "c2", "c3"]);
    expect((d.moved as MoveRow[]).find((x) => x.componentId === "c1")!.fromLayerId).toBe("L1");
    expect((d.target as Record<string, unknown>).componentCount).toBe(3); // 回读：L2 里现在真有 3 件
    expect(comps.every((c) => c.layerId === "L2")).toBe(true);
    const codes = warnsOf(d).map((w) => w.code);
    expect(codes).toContain("multi-write"); // 三次写入各占一格撤销栈 —— 这笔账必须说出口
    expect(codes).toContain("no-op"); // c3 本来就在 L2
    expect(calls.filter((c) => c.startsWith("comp:layer:"))).toHaveLength(3);
  });

  it("预检零副作用：混进一件不存在 + 一件锁定 → 整批不动，且两个罪名都点名", () => {
    const { ctx, comps, calls } = makeCtx({
      layers: [layer({ id: "L1" }), layer({ id: "L2" })],
      comps: [comp({ id: "ok1", layerId: "L1" }), comp({ id: "lock", layerId: "L1", locked: true })],
    });
    const r = run(ctx, "component_move_to_layer", { componentIds: ["ok1", "ghost", "lock"], layerId: "L2" });
    expect(r.error).toContain("WC_CANVAS_NOT_FOUND");
    expect(r.error).toContain("ghost");
    expect(r.error).toContain("lock");
    expect(r.error).toContain("零改动");
    expect(calls).toEqual([]);
    expect(comps.map((c) => c.layerId)).toEqual(["L1", "L1"]);
  });

  it("只有锁定没有失踪 → 报 LOCKED，不与 NOT_FOUND 混成同一个码", () => {
    const { ctx, calls } = makeCtx({
      layers: [layer({ id: "L1" }), layer({ id: "L2" })],
      comps: [comp({ id: "a", layerId: "L1" }), comp({ id: "b", layerId: "L1", locked: true })],
    });
    const r = run(ctx, "component_move_to_layer", { componentIds: ["a", "b"], layerId: "L2" });
    expect(r.error).toContain("WC_CANVAS_LOCKED");
    expect(r.error).not.toContain("NOT_FOUND");
    expect(calls).toEqual([]);
  });

  it("重复 id 去重后执行，并如实报 duplicate-ids（不悄悄写两次）", () => {
    const { ctx, calls } = makeCtx({
      layers: [layer({ id: "L1" }), layer({ id: "L2" })],
      comps: [comp({ id: "c1", layerId: "L1" })],
    });
    const d = run(ctx, "component_move_to_layer", { componentId: "c1", componentIds: ["c1", "c1"], layerId: "L2" }).data as Record<string, unknown>;
    expect(d.requestedCount).toBe(1);
    expect(calls.filter((c) => c.startsWith("comp:layer:"))).toHaveLength(1);
    expect(warnsOf(d).map((w) => w.code)).toContain("duplicate-ids");
  });

  it("批量与单件共用目的地那三道闸：分组 / 锁定 / 不存在 → 一律零副作用拒收", () => {
    const { ctx, comps, calls } = makeCtx({
      layers: [layer({ id: "L1" }), layer({ id: "G1", type: "group" }), layer({ id: "LK", locked: true })],
      comps: [comp({ id: "c1", layerId: "L1" })],
    });
    expect(run(ctx, "component_move_to_layer", { componentIds: ["c1"], layerId: "G1" }).error).toContain("WC_CANVAS_NOT_RENDER_LAYER");
    expect(run(ctx, "component_move_to_layer", { componentIds: ["c1"], layerId: "LK" }).error).toContain("WC_CANVAS_LOCKED");
    expect(run(ctx, "component_move_to_layer", { componentIds: ["c1"], layerId: "NOPE" }).error).toContain("WC_CANVAS_NOT_FOUND");
    expect(calls).toEqual([]);
    expect(comps[0].layerId).toBe("L1");
  });

  it("超过 MOVE_BATCH_MAX → 拒收且零改动（分批的代价由 AI 付，不转嫁给撤销栈）", () => {
    const comps = Array.from({ length: MOVE_BATCH_MAX + 1 }, (_, i) => comp({ id: `c${i}`, layerId: "L1" }));
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1" }), layer({ id: "L2" })], comps });
    const r = run(ctx, "component_move_to_layer", { componentIds: comps.map((c) => c.id), layerId: "L2" });
    expect(r.error).toContain("WC_CANVAS_BAD_ARGS");
    expect(r.error).toContain(`最多迁移 ${MOVE_BATCH_MAX}`);
    expect(calls).toEqual([]);
  });

  it("参数形状闸门：非数组 / 空数组 / 混空串 / 两个都不给 → BAD_ARGS 且零副作用", () => {
    const { ctx, calls } = makeCtx({ layers: [layer({ id: "L1" })], comps: [comp({ id: "c1" })] });
    expect(run(ctx, "component_move_to_layer", { componentIds: "c1", layerId: "L1" }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "component_move_to_layer", { componentIds: [], layerId: "L1" }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "component_move_to_layer", { componentIds: ["c1", ""], layerId: "L1" }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(run(ctx, "component_move_to_layer", { layerId: "L1" }).error).toContain("WC_CANVAS_BAD_ARGS");
    expect(calls).toEqual([]);
  });

  it("整棵一起挪：只列父件也够（store 连带子树），子件不会再被留成遗孤", () => {
    const mk = () =>
      makeCtx({
        layers: [layer({ id: "L1", isDefault: true }), layer({ id: "L2" })],
        comps: [comp({ id: "p", layerId: "L1", children: ["kid"] }), comp({ id: "kid", layerId: "L1", parentId: "p" })],
      });
    // 只列父件：子件也必须落到新层（否则日后删旧层会把它按 layerId 连带删掉）
    const partial = mk();
    const r1 = run(partial.ctx, "component_move_to_layer", { componentIds: ["p"], layerId: "L2" });
    expect(warnsOf(r1.data!).map((w) => w.code)).not.toContain("children-left-behind");
    expect(partial.comps.find((c) => c.id === "kid")!.layerId).toBe("L2");
    expect(warnsOf(r1.data!).find((w) => w.code === "children-moved-along")!.detail).toContain("kid");

    // 父与子都列进清单：结果一致，且子件不再被算成「连带」
    const whole = mk();
    const r2 = run(whole.ctx, "component_move_to_layer", { componentIds: ["p", "kid"], layerId: "L2" });
    expect(warnsOf(r2.data!).map((w) => w.code)).not.toContain("children-left-behind");
    expect(whole.comps.every((c) => c.layerId === "L2")).toBe(true);
  });

  it("单件形态的回包形状与刀 47D 一致（这是契约，不是巧合）", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "L2" })],
      comps: [comp({ id: "c1", layerId: "L1" })],
    });
    const d = run(ctx, "component_move_to_layer", { componentId: "c1", layerId: "L2" }).data as Record<string, unknown>;
    expect(Object.keys(d).sort()).toEqual(["component", "droppedKeys", "moved", "warnings"]);
    expect(d.moved).toMatchObject({ fromLayerId: "L1", toLayerId: "L2", toLayerName: "L2" });
  });

  // ──────── plan_apply 的装配摘要 ────────
  it("plan_apply 成功回包自带 assembly：落位五桶之和 == rootComponentTotal（摘要不许自己撒账）", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1", isDefault: true })], comps: [] });
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "component_add", args: { type: "text" } },
        { action: "component_add", args: { type: "text", layerId: "L1" } },
      ],
    });
    expect(r.ok).toBe(true);
    const a = digestOf(r.data);
    expect(a.layerTotal).toBe(1);
    expect(a.rootComponentTotal).toBe(2);
    expect(placementSum(a.placement)).toBe(a.rootComponentTotal);
    expect(a.placement.renderable).toBe(2);
    expect((a.layers[0] as Record<string, unknown>).componentTotal).toBe(2);
    expect(a.needsAttention).toEqual([]); // 干净的装配不该制造噪音
    expect(String(a.howToReview)).toContain("根组件");
  });

  it("组件装进分组 → needsAttention 点名 component-in-group，并把批量救法写进理由", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group" })],
      comps: [comp({ id: "c1", layerId: "G1" })],
    });
    const a = digestOf(run(ctx, "plan_apply", { ops: [{ action: "layer_update", args: { layerId: "L1", name: "底层" } }] }).data);
    expect(a.placement.inGroup).toBe(1);
    const issue = a.needsAttention.find((x) => x.issue === "component-in-group");
    expect(issue).toBeTruthy();
    expect(issue!.detail).toContain("c1");
    expect(issue!.detail).toContain("componentIds");
  });

  it("子组件不进落位账：它随父渲染，拿它报 inGroup 就是让 AI 去修一个不存在的 bug", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group" })],
      comps: [comp({ id: "p", layerId: "L1" }), comp({ id: "kid", layerId: "G1", parentId: "p" })],
    });
    const a = digestOf(run(ctx, "plan_apply", { ops: [{ action: "canvas_set", args: { canvas: { width: 1000 } } }] }).data);
    expect(a.componentTotal).toBe(2); // 全量组件数照实报
    expect(a.rootComponentTotal).toBe(1); // 参与落位判定的只有根组件
    expect(a.placement.inGroup).toBe(0);
    expect(a.placement.renderable).toBe(1);
    expect(placementSum(a.placement)).toBe(a.rootComponentTotal);
  });

  it("祖先分组隐藏不算事故：渲染端只筛节点自己的 visible（useCanvasScene.ts:22）", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group", visible: false, children: ["L2"] }), layer({ id: "L2", parentId: "G1" })],
      comps: [comp({ id: "c2", layerId: "L2" })],
    });
    const a = digestOf(run(ctx, "plan_apply", { ops: [{ action: "canvas_set", args: { canvas: { width: 1000 } } }] }).data);
    expect(a.placement.inHiddenLayer).toBe(0);
    expect(a.placement.renderable).toBe(1);
  });

  it("层自己隐藏才算：component-in-hidden-layer 点名层名与件", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "L9", visible: false })],
      comps: [comp({ id: "c9", layerId: "L9" })],
    });
    const a = digestOf(run(ctx, "plan_apply", { ops: [{ action: "canvas_set", args: { canvas: { width: 1000 } } }] }).data);
    expect(a.placement.inHiddenLayer).toBe(1);
    expect(a.needsAttention.find((x) => x.issue === "component-in-hidden-layer")!.detail).toContain("L9");
  });

  it("孤层与层里的件一起报（从任何根都到不了的层，画布上根本没有）", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "LX", parentId: "NOTHERE" })],
      comps: [comp({ id: "cx", layerId: "LX" })],
    });
    const a = digestOf(run(ctx, "plan_apply", { ops: [{ action: "canvas_set", args: { canvas: { width: 1000 } } }] }).data);
    expect(a.placement.inOrphanLayer).toBe(1);
    const issues = a.needsAttention.map((x) => x.issue);
    expect(issues).toContain("orphan-layer");
    expect(issues).toContain("component-in-orphan-layer");
    expect(placementSum(a.placement)).toBe(a.rootComponentTotal);
  });

  it("layerId 指向不存在的层 → unassigned-component 点名 id 并指路一次救回", () => {
    const { ctx } = makeCtx({ layers: [layer({ id: "L1", isDefault: true })], comps: [comp({ id: "ghosted", layerId: "GONE" })] });
    const a = digestOf(run(ctx, "plan_apply", { ops: [{ action: "canvas_set", args: { canvas: { width: 1000 } } }] }).data);
    expect(a.placement.unassigned).toBe(1);
    expect(a.needsAttention.find((x) => x.issue === "unassigned-component")!.detail).toContain("ghosted");
  });

  it("层太多只截列表不截真值：layersTruncated / layerTotal 都是实话", () => {
    const layers: OpsLayer[] = [layer({ id: "L1", isDefault: true })];
    for (let i = 0; i < ASSEMBLY_DIGEST_MAX_LAYERS + 6; i += 1) layers.push(layer({ id: `X${i}`, order: i }));
    const a = buildAssemblyDigest(layers, []) as unknown as Digest;
    expect(a.layers.length).toBe(ASSEMBLY_DIGEST_MAX_LAYERS);
    expect(a.layersListed).toBe(ASSEMBLY_DIGEST_MAX_LAYERS);
    expect(a.layersTruncated).toBe(true);
    expect(a.layerTotal).toBe(layers.length);
  });

  it("摘要算崩了不许吞掉已完成的一批：降级成 assembly.error 并把路指回 layer_tree", () => {
    const { ctx, canvasOf, calls } = makeCtx();
    let digestCalls = 0;
    ctx.layers = () => {
      digestCalls += 1;
      throw new Error("宿主炸了");
    };
    const r = run(ctx, "plan_apply", { ops: [{ action: "canvas_set", args: { canvas: { width: 1234 } } }] });
    expect(r.ok).toBe(true); // 写入真的发生了，摘要的失败不许把它翻成"整批没做"
    expect(canvasOf().width).toBe(1234);
    expect(digestCalls).toBe(1); // 前提锁死：这个动作只有摘要会去读层表
    const a = digestOf(r.data);
    expect(String(a.error)).toContain("assembly-digest-failed");
    expect(String(a.note)).toContain("layer_tree");
    expect(calls.some((c) => c.startsWith("canvas:"))).toBe(true);
  });
});

/* ══════════════════════════════════════════════════════════════════════
 * 第五十四轮 · 刀 63：overview 也带装配账
 *
 * 这一层锁四件事：
 * 1. **进门第一口就有落位账**：AI 在动手之前就该知道"这个站有多少件装上了但看不见"，
 *    而不是装完才发现（看不见 = 改了没反应，是最烧轮次的一类事故）；
 * 2. **同一份摘要只许有一个实现**：overview 与 plan_apply 的 assembly 必须同形同值，
 *    两套实现迟早和 layer_tree 对不上账；
 * 3. **selfHidden 这一桶**：组件自己 visible=false 时画布与产物都不渲染，
 *    第五十三轮把它算进 renderable 却在下文写"不含"，那是账与文案各说各话；
 * 4. **画布 ≠ 产物的口径不许含糊**：codegen 不看层的 type、不摊平层树、单图层模式不筛隐藏层，
 *    所以"编辑器里看不见"绝不能写成"发布出去也没有"。
 * ══════════════════════════════════════════════════════════════════════ */

describe("canvas_ops 执行器 · 批量几何 component_align（刀 64）", () => {
  // 三件错落的一排：这是"反推一个静态站后 AI 想把卡片排齐"的真实形状
  const trio = () => [
    comp({ id: "a", name: "卡片A", transform: { x: 0, y: 0, width: 100, height: 40 } }),
    comp({ id: "b", name: "卡片B", transform: { x: 120, y: 10, width: 100, height: 40 } }),
    comp({ id: "c", name: "卡片C", transform: { x: 300, y: 20, width: 100, height: 40 } }),
  ];
  const mk = (comps = trio(), over: Parameters<typeof makeCtx>[0] = {}) => makeCtx({ comps, ...over });
  const data = (r: { data?: unknown }) => r.data as Record<string, any>;
  const codes = (r: { data?: unknown }): string[] => ((data(r).warnings ?? []) as Array<{ code: string }>).map((w) => w.code);
  const rectOf = (comps: OpsComponent[], id: string) => comps.find((c) => c.id === id)!.transform;

  it("左对齐：x 全等于最左件的 x，且只写 x 这一个键", () => {
    const { ctx, comps, calls } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], align: "left" });
    expect(r.ok).toBe(true);
    expect(rectOf(comps, "b").x).toBe(0);
    expect(rectOf(comps, "c").x).toBe(0);
    expect(rectOf(comps, "a").x).toBe(0);
    // a 本来就在 x=0 → 不该被写一笔（写了就是多占一格撤销栈 + 回包 changed 说谎）
    expect(calls.filter((c) => c.startsWith("transform:"))).toEqual(["transform:b:x", "transform:c:x"]);
    expect(data(r).unchanged).toEqual(["a"]);
    expect(data(r).moved[0].changed).toEqual(["x"]);
    expect(data(r).movedCount).toBe(2);
  });

  it("右对齐用跨度右缘、水平居中用跨度中心（不是画布中心）", () => {
    const { ctx, comps } = mk();
    run(ctx, "component_align", { componentIds: ["a", "b", "c"], align: "right" });
    // 跨度右缘 = max(x+width) = 300+100 = 400 → 每件 x = 400-100
    expect(rectOf(comps, "a").x).toBe(300);
    expect(rectOf(comps, "c").x).toBe(300);

    const second = mk();
    run(second.ctx, "component_align", { componentIds: ["a", "b", "c"], align: "hcenter" });
    // 跨度 0..400 → 中心 200 → x = 200 - 100/2
    expect(rectOf(second.comps, "a").x).toBe(150);
  });

  it("垂直三边：top 取最小 y、bottom 取跨度下缘、vcenter 取跨度中心", () => {
    const top = mk();
    run(top.ctx, "component_align", { componentIds: ["a", "b", "c"], align: "top" });
    expect([rectOf(top.comps, "a").y, rectOf(top.comps, "b").y, rectOf(top.comps, "c").y]).toEqual([0, 0, 0]);

    const bottom = mk();
    run(bottom.ctx, "component_align", { componentIds: ["a", "b", "c"], align: "bottom" });
    // 跨度下缘 = max(y+height) = 20+40 = 60 → y = 60-40
    expect(rectOf(bottom.comps, "a").y).toBe(20);

    const mid = mk();
    run(mid.ctx, "component_align", { componentIds: ["a", "b", "c"], align: "vcenter" });
    // 跨度 0..60 → 中心 30 → y = 30-20
    expect(rectOf(mid.comps, "a").y).toBe(10);
  });

  it("等宽默认以最宽为基准（缩小可能挤掉内容，放大只留白 —— 两害取其轻）", () => {
    const { ctx, comps } = mk([
      comp({ id: "a", transform: { x: 0, y: 0, width: 40, height: 40 } }),
      comp({ id: "b", transform: { x: 60, y: 0, width: 100, height: 40 } }),
      comp({ id: "c", transform: { x: 200, y: 0, width: 60, height: 40 } }),
    ]);
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], equalSize: "width" });
    expect([rectOf(comps, "a").width, rectOf(comps, "b").width, rectOf(comps, "c").width]).toEqual([100, 100, 100]);
    expect(data(r).applied.sizeRef).toBe("max");
    // b 本来就是 100 → 一件没变，不进 moved
    expect(data(r).unchanged).toEqual(["b"]);
  });

  it("sizeRef=min / first 各自改基准；height 与 both 各管各的轴", () => {
    const comps = () => [
      comp({ id: "a", transform: { x: 0, y: 0, width: 40, height: 30 } }),
      comp({ id: "b", transform: { x: 60, y: 0, width: 100, height: 50 } }),
    ];
    const mn = mk(comps());
    run(mn.ctx, "component_align", { componentIds: ["a", "b"], equalSize: "width", sizeRef: "min" });
    expect([rectOf(mn.comps, "a").width, rectOf(mn.comps, "b").width]).toEqual([40, 40]);

    const first = mk(comps());
    run(first.ctx, "component_align", { componentIds: ["a", "b"], equalSize: "height", sizeRef: "first" });
    expect([rectOf(first.comps, "a").height, rectOf(first.comps, "b").height]).toEqual([30, 30]);
    expect(rectOf(first.comps, "b").width).toBe(100); // 只等高，宽度一个都不许动

    const both = mk(comps());
    run(both.ctx, "component_align", { componentIds: ["a", "b"], equalSize: "both", sizeRef: "max" });
    expect(rectOf(both.comps, "a").width).toBe(100);
    expect(rectOf(both.comps, "a").height).toBe(50);
  });

  it("等间距 = 首尾钉住、中间间隙均分（只动那个动了的中间件）", () => {
    const { ctx, comps, calls } = mk([
      comp({ id: "a", transform: { x: 0, y: 0, width: 100, height: 40 } }),
      comp({ id: "b", transform: { x: 150, y: 0, width: 100, height: 40 } }),
      comp({ id: "c", transform: { x: 400, y: 0, width: 100, height: 40 } }),
    ]);
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], distribute: "x" });
    // 跨度 0..500，总宽 300 → 间隙 (500-300)/2 = 100 → 0 / 200 / 400
    expect([rectOf(comps, "a").x, rectOf(comps, "b").x, rectOf(comps, "c").x]).toEqual([0, 200, 400]);
    expect(data(r).applied.gap).toBe(100);
    expect(calls.filter((c) => c.startsWith("transform:"))).toEqual(["transform:b:x"]);
  });

  it("显式 gap 优先于均分（AI 说 20 就是 20，不再猜跨度）", () => {
    const { ctx, comps } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], distribute: "x", gap: 20 });
    expect([rectOf(comps, "a").x, rectOf(comps, "b").x, rectOf(comps, "c").x]).toEqual([0, 120, 240]);
    expect(data(r).applied.gap).toBe(20);
  });

  it("gap 只能配 distribute（单独给是说不清的意图，整批拒收）", () => {
    const { ctx, calls } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], gap: 20 });
    expect(r.error).toContain("gap 只在 distribute");
    expect(calls).toEqual([]);
  });

  it("装不下时不硬塞负间隙：按 0 紧排并如实报 distribute-overlap", () => {
    const { ctx, comps } = mk([
      comp({ id: "a", transform: { x: 0, y: 0, width: 100, height: 40 } }),
      comp({ id: "b", transform: { x: 10, y: 0, width: 100, height: 40 } }),
      comp({ id: "c", transform: { x: 20, y: 0, width: 100, height: 40 } }),
    ]);
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], distribute: "x" });
    expect(codes(r)).toContain("distribute-overlap");
    expect([rectOf(comps, "a").x, rectOf(comps, "b").x, rectOf(comps, "c").x]).toEqual([0, 100, 200]);
    expect(data(r).applied.gap).toBe(0);
  });

  it("两件等间距在数学上是空操作：如实报 distribute-noop，一笔都不写", () => {
    const { ctx, calls, historyDepth } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], distribute: "x" });
    expect(r.ok).toBe(true);
    expect(codes(r)).toContain("distribute-noop");
    expect(codes(r)).toContain("no-op");
    expect(calls.filter((c) => c.startsWith("transform:"))).toEqual([]);
    expect(historyDepth()).toBe(0); // 零改动不许污染用户的撤销栈
  });

  it("同轴的对齐与等间距互相抵消 → 整批拒收、零改动", () => {
    const { ctx, calls } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], align: "left", distribute: "x" });
    expect(r.error).toContain("互相抵消");
    expect(calls).toEqual([]);
    // 跨轴是合法的（对齐 x + 摊开 y 各管一件事）
    const ok = run(ctx, "component_align", { componentIds: ["a", "b", "c"], align: "left", distribute: "y" });
    expect(ok.ok).toBe(true);
  });

  it("顺序固定是 等尺寸 → 对齐 → 等间距：同参二次调用必须收敛（第二次零改动）", () => {
    const { ctx, historyDepth } = mk();
    const args = { componentIds: ["a", "b", "c"], equalSize: "width", align: "top", distribute: "x" };
    expect(run(ctx, "component_align", args).ok).toBe(true);
    const depthAfterFirst = historyDepth();
    const again = run(ctx, "component_align", args);
    expect(data(again).movedCount).toBe(0);
    expect(codes(again)).toContain("no-op");
    expect(historyDepth()).toBe(depthAfterFirst); // 没收敛就会再占一格撤销栈
  });

  it("整批预检：有一个 id 不存在 → 零改动且不立撤销边界", () => {
    const { ctx, comps, calls, historyDepth } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", "ghost", "c"], align: "left" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_NOT_FOUND");
    expect(r.error).toContain("零改动");
    expect(calls).toEqual([]);
    expect(historyDepth()).toBe(0);
    expect(rectOf(comps, "b").x).toBe(120); // 一件都没挪
  });

  it("锁定的组件是用户说过\"别动它\"：整批拒收，且不与\"不存在\"混成一个错误码", () => {
    const { ctx, calls, comps } = mk([
      comp({ id: "a", transform: { x: 0, y: 0, width: 100, height: 40 } }),
      comp({ id: "b", locked: true, transform: { x: 60, y: 0, width: 100, height: 40 } }),
    ]);
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "left" });
    expect(r.error).toContain("WC_CANVAS_LOCKED");
    expect(r.error).not.toContain("WC_CANVAS_NOT_FOUND");
    expect(calls).toEqual([]);
    expect(rectOf(comps, "a").x).toBe(0);
  });

  it("件数闸门：<2 件与 >上限都是参数错，不是执行失败", () => {
    const { ctx, calls } = mk();
    expect(run(ctx, "component_align", { componentIds: ["a"], align: "left" }).error).toContain("至少 2 件");
    const tooMany = Array.from({ length: ALIGN_BATCH_MAX + 1 }, (_, i) => `c${i}`);
    const r = run(ctx, "component_align", { componentIds: tooMany, align: "left" });
    expect(r.error).toContain(`一次最多对齐 ${ALIGN_BATCH_MAX} 件`);
    expect(calls).toEqual([]);
  });

  it("词表外的关系值一律拒收并点名合法值（不许把错值当成\"没填\"默默跳过）", () => {
    const { ctx, calls } = mk();
    expect(run(ctx, "component_align", { componentIds: ["a", "b"] }).error).toContain("至少其一");
    expect(run(ctx, "component_align", { componentIds: ["a", "b"], align: "middle" }).error).toContain("不在词表");
    expect(run(ctx, "component_align", { componentIds: ["a", "b"], distribute: "z" }).error).toContain("只认 x 或 y");
    expect(run(ctx, "component_align", { componentIds: ["a", "b"], equalSize: "size" }).error).toContain("只认 width|height|both");
    expect(run(ctx, "component_align", { componentIds: ["a", "b"], equalSize: "width", sizeRef: "avg" }).error).toContain("只认 max|min|first");
    // gap 的数值校验要在"配了 distribute"的语境里测：没配时先被"gap 只在 distribute 有意义"
    // 拦住（那条更该先说 —— 就算给个合法数值，这里也一样什么都不做）
    expect(run(ctx, "component_align", { componentIds: ["a", "b"], distribute: "x", gap: -5 }).error).toContain("≥0");
    expect(run(ctx, "component_align", { componentIds: ["a", "b"], distribute: "x", gap: "wide" }).error).toContain("≥0");
    expect(calls).toEqual([]);
  });

  it("清单里的非字符串/空项整批拒收（不替 AI 猜它想说的是谁）", () => {
    const { ctx, calls } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", 42, "b"], align: "left" });
    expect(r.error).toContain("非字符串/空项");
    expect(calls).toEqual([]);
  });

  it("重复 id 去重后执行，并如实报 duplicate-ids", () => {
    const { ctx, calls, comps } = mk();
    const r = run(ctx, "component_align", { componentIds: ["b", "b", "c"], align: "left" });
    expect(codes(r)).toContain("duplicate-ids");
    expect(data(r).requestedCount).toBe(2); // 清单三条 → 去重后两件，绝不写三笔
    expect(calls.filter((c) => c.startsWith("transform:"))).toEqual(["transform:c:x"]);
    expect(rectOf(comps, "c").x).toBe(120);
  });

  it("跨度只算**清单内**的件：没列进来的件不该被拽去当基准", () => {
    // 本轮第一版被自己的断言打脸后补的语义锁。a 在 x=0，但清单只有 b/c ⇒ "左对齐"的基准
    // 是 b 的 120 而不是 a 的 0。AI 想把谁当基准就得把谁列进来；moved[].to 会如实写明落点，
    // 它一看就知道自己漏列了件（而不是被我们偷偷改判据）。
    const { ctx, comps } = mk();
    const r = run(ctx, "component_align", { componentIds: ["b", "c"], align: "left" });
    expect(rectOf(comps, "a").x).toBe(0); // 没列它，一笔都不许动它
    expect(rectOf(comps, "c").x).toBe(120);
    expect(data(r).bounds.before.x.start).toBe(120);
    expect(data(r).moved.find((m: { componentId: string }) => m.componentId === "c").to.x).toBe(120);
  });

  it("跨度只算**清单内**的件：没列进来的件不该被拽去当基准", () => {
    // 这条是本轮第一版被自己的断言打脸后补的语义锁：a 在 x=0，但清单里只有 b/c，
    // 那么"左对齐"的基准就是 b 的 120，不是 a 的 0。AI 想把谁当基准就得把谁列进来，
    // 回包 moved[].to 会如实写明落点，它一看就知道自己漏列了件。
    const { ctx, comps } = mk();
    const r = run(ctx, "component_align", { componentIds: ["b", "c"], align: "left" });
    expect(rectOf(comps, "a").x).toBe(0); // 没列它，一笔都不许动它
    expect(rectOf(comps, "c").x).toBe(120);
    expect(data(r).bounds.before.x.start).toBe(120);
    expect(data(r).moved.find((m: { componentId: string }) => m.componentId === "c").to.x).toBe(120);
  });

  it("一批几何只立**一个**撤销边界，且 Ctrl+Z 真能退回对齐之前", () => {
    const { ctx, comps, undoOnce, historyDepth } = mk();
    const beforeB = { ...rectOf(comps, "b") };
    const beforeC = { ...rectOf(comps, "c") };
    run(ctx, "component_align", { componentIds: ["a", "b", "c"], align: "left", equalSize: "width" });
    expect(historyDepth()).toBe(1); // 三件两次写 = 一格边界，不是三格
    expect(undoOnce()).toBe(true);
    expect(rectOf(comps, "b")).toEqual(beforeB);
    expect(rectOf(comps, "c")).toEqual(beforeC);
  });

  it("回包必须诚实交代\"要按两次 Ctrl+Z\"：去抖空栈是编辑器既有行为，不掩盖", () => {
    const { ctx } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], align: "left" });
    expect(codes(r)).toContain("undo-boundary");
    expect(data(r).undo).toMatchObject({ boundaryPushed: true, ctrlZPresses: 2 });
    const detail = (data(r).warnings as Array<{ code: string; detail: string }>).find((w) => w.code === "undo-boundary")!.detail;
    expect(detail).toContain("第 1 次 Ctrl+Z 无可见变化");
  });

  it("带旋转的件按存储矩形算，视觉包围盒不齐这件事必须说出来", () => {
    const { ctx } = mk([
      comp({ id: "a", transform: { x: 0, y: 0, width: 100, height: 40 } }),
      comp({ id: "b", transform: { x: 60, y: 0, width: 100, height: 40, rotation: 15 } }),
    ]);
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "left" });
    expect(codes(r)).toContain("rotation-unaccounted");
  });

  it("非 desktop 断点对的是覆盖值，桌面坐标未动 —— 不许让 AI 以为改了全站", () => {
    const { ctx } = mk(trio(), { breakpoint: "mobile" });
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], align: "left" });
    expect(codes(r)).toContain("breakpoint-overrides");
    expect(data(r).breakpoint).toBe("mobile");
  });

  it("等间距推到画布外要报警（画布外不报错，但发布产物里可能看不见）", () => {
    const { ctx } = mk();
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], distribute: "x", gap: 3000 });
    expect(codes(r)).toContain("beyond-canvas");
  });

  it("写不进 store 时不许报成功：回读不符 → readback-mismatch，movedCount 归零", () => {
    const { ctx, calls } = mk();
    ctx.mergeTransform = (id) => {
      calls.push(`transform-broken:${id}`);
    };
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], align: "left" });
    expect(codes(r)).toContain("readback-mismatch");
    expect(data(r).movedCount).toBe(0);
    expect(data(r).changedCount).toBe(2); // 发了两笔是真的，落没落是另一件事
  });

  it("等分栅格一次到位：等宽 + 顶对齐 + x 轴等间距", () => {
    const { ctx, comps } = mk([
      comp({ id: "a", transform: { x: 0, y: 0, width: 100, height: 40 } }),
      comp({ id: "b", transform: { x: 60, y: 30, width: 160, height: 40 } }),
      comp({ id: "c", transform: { x: 300, y: 90, width: 120, height: 40 } }),
    ]);
    const r = run(ctx, "component_align", { componentIds: ["a", "b", "c"], equalSize: "width", sizeRef: "max", align: "top", distribute: "x" });
    expect(r.ok).toBe(true);
    const xs = [rectOf(comps, "a").x, rectOf(comps, "b").x, rectOf(comps, "c").x];
    expect(new Set(xs).size).toBe(3); // 没有两件重叠在一处
    expect(rectOf(comps, "a").y).toBe(0);
    expect(data(r).bounds.after.x.end).toBeGreaterThan(0);
  });

  it("component_align 可以进 plan_apply（不是破坏性动作，plan 的回滚基座覆盖它）", () => {
    const { ctx, comps } = mk();
    const r = run(ctx, "plan_apply", {
      ops: [
        { action: "component_update", args: { id: "a", name: "改名" } },
        { action: "component_align", args: { componentIds: ["a", "b", "c"], align: "left" } },
      ],
    });
    expect(r.ok).toBe(true);
    expect(rectOf(comps, "b").x).toBe(0);
    expect(comps.find((c) => c.id === "a")!.name).toBe("改名");
  });

  it("撤销边界必须落到 editorStore 既有 pushHistory（不许在执行器里自建撤销栈）", () => {
    // 刀 69：适配层从 host.tsx 移到 realCtx.ts（为的是能脱 Tauri 驱动真 store），
    // 所以这条锁现在读两个文件：边界实现看 realCtx，写动作名单仍在 host。
    // 断言强度不降 —— 同时锁住"pushHistoryBoundary 全仓只有一个实现处"，防止搬完留下第二份。
    const ctxSrc = readFileSync("src/canvasops/realCtx.ts", "utf8");
    const host = readFileSync("src/canvasops/host.tsx", "utf8");
    expect((host.match(/pushHistoryBoundary/g) ?? []).length, "host 不该还留着一份边界实现").toBe(0);
    const wiring = ctxSrc.slice(ctxSrc.indexOf("pushHistoryBoundary"), ctxSrc.indexOf("pushHistoryBoundary") + 320);
    expect(wiring).toContain("st().pushHistory(");
    // 写动作名单也必须带上它：首次写某场景前要自动存检查点，一次改几十件更是如此
    // Architecture Phase 2: the write list is derived from the capability
    // registry instead of a hand-maintained array in host.tsx. The assertion
    // keeps its strength (the action must really be checkpointed) but no
    // longer depends on a source-text spelling.
    expect(host).toContain("new Set<string>(SCENE_WRITE_ACTIONS)");
    expect(SCENE_WRITE_ACTIONS).toContain("component_align");
  });
});

describe("canvas_ops 执行器 · overview 自带装配账（刀 63）", () => {
  it("overview 回包带 assembly：六桶之和 == rootComponentTotal，干净的站不制造噪音", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true })],
      comps: [comp({ id: "a" }), comp({ id: "b" })],
    });
    const r = run(ctx, "overview");
    expect(r.ok).toBe(true);
    const a = digestOf(r.data);
    expect(a.rootComponentTotal).toBe(2);
    expect(placementSum(a.placement)).toBe(a.rootComponentTotal);
    expect(a.placement.renderable).toBe(2);
    expect(a.notRenderedRoots).toBe(0);
    expect(a.needsAttention).toEqual([]);
  });

  it("overview 与 plan_apply 的 assembly 同形同值（同一份实现，不许两套形状）", () => {
    const build = () =>
      makeCtx({
        layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group" })],
        comps: [comp({ id: "ok" }), comp({ id: "g", layerId: "G1" }), comp({ id: "h", visible: false })],
      }).ctx;
    const fromOverview = digestOf(run(build(), "overview").data);
    const fromPlan = digestOf(
      run(build(), "plan_apply", { ops: [{ action: "canvas_get", args: {} }] }).data,
    );
    expect(Object.keys(fromOverview).sort()).toEqual(Object.keys(fromPlan).sort());
    expect(JSON.stringify(fromOverview)).toBe(JSON.stringify(fromPlan));
  });

  it("组件自己 visible=false：进 selfHidden、不进 renderable、也不算事故", () => {
    const { ctx } = makeCtx({ comps: [comp({ id: "shown" }), comp({ id: "hidden", visible: false })] });
    const r = run(ctx, "overview");
    const d = r.data as { hiddenCount: number };
    const a = digestOf(r.data);
    expect(d.hiddenCount).toBe(1); // 旧口径（全量组件的隐藏数）一字未改，新桶是加法不是替代
    expect(a.placement.selfHidden).toBe(1);
    expect(a.placement.renderable).toBe(1);
    expect(placementSum(a.placement)).toBe(a.rootComponentTotal);
    // needsAttention 的契约是"事故"。把刻意隐藏列进去 = 邀请 AI 去点开用户故意藏起来的东西
    expect(a.needsAttention.map((x) => x.issue)).not.toContain("component-hidden-by-self");
    expect(String(a.howToReview)).toContain("selfHidden");
  });

  it("落位事故优先于自身显隐：一件只进一桶（隐藏 + 分组 = 报分组，不重复计数）", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group" })],
      comps: [comp({ id: "gh", layerId: "G1", visible: false })],
    });
    const a = digestOf(run(ctx, "overview").data);
    expect(a.placement.inGroup).toBe(1);
    expect(a.placement.selfHidden).toBe(0);
    expect(placementSum(a.placement)).toBe(a.rootComponentTotal);
  });

  it("一眼数自洽：notRenderedRoots == rootComponentTotal - renderable（六类一件不多不少）", () => {
    const { ctx } = makeCtx({
      layers: [
        layer({ id: "L1", isDefault: true }),
        layer({ id: "G1", type: "group" }),
        layer({ id: "L9", visible: false }),
        layer({ id: "LX", parentId: "NOTHERE" }),
      ],
      comps: [
        comp({ id: "good" }),
        comp({ id: "inGroup", layerId: "G1" }),
        comp({ id: "inHidden", layerId: "L9" }),
        comp({ id: "inOrphan", layerId: "LX" }),
        comp({ id: "noLayer", layerId: "GONE" }),
        comp({ id: "selfOff", visible: false }),
      ],
    });
    const a = digestOf(run(ctx, "overview").data);
    expect(a.rootComponentTotal).toBe(6);
    expect(a.placement).toMatchObject({ renderable: 1, inGroup: 1, inHiddenLayer: 1, inOrphanLayer: 1, unassigned: 1, selfHidden: 1 });
    expect(placementSum(a.placement)).toBe(6);
    expect(a.notRenderedRoots).toBe(a.rootComponentTotal - a.placement.renderable);
    expect(String(a.notRenderedRootsWhy)).toContain("刻意");
  });

  it("分组事故不许再说成『画布与产物都没有』：codegen 不看层的 type，这是所见非所得", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "G1", type: "group" })],
      comps: [comp({ id: "g", layerId: "G1" })],
    });
    const a = digestOf(run(ctx, "overview").data);
    const detail = a.needsAttention.find((x) => x.issue === "component-in-group")!.detail;
    expect(detail).toContain("engine.ts");
    expect(detail).toContain("可能仍被发布");
    expect(String(a.howToReview)).toContain("engine.ts");
  });

  it("隐藏层的说法按渲染端与 codegen 的真实分工收敛（画布必不渲染，产物只在多图层模式筛）", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", isDefault: true }), layer({ id: "L9", visible: false })],
      comps: [comp({ id: "c9", layerId: "L9" })],
    });
    const a = digestOf(run(ctx, "overview").data);
    const detail = a.needsAttention.find((x) => x.issue === "component-in-hidden-layer")!.detail;
    expect(detail).toContain("useCanvasScene.ts:25");
    expect(detail).toContain("单图层模式不筛");
  });

  it("overview 的纪律里写着『看不见先自己修』，且指回 needsAttention 而不是让用户背锅", () => {
    const { ctx } = makeCtx();
    const d = run(ctx, "overview").data as { rules: string[] };
    const joined = d.rules.join("\n");
    expect(joined).toContain("notRenderedRoots");
    expect(joined).toContain("needsAttention");
    expect(joined).toContain("component_move_to_layer");
  });

  it("摘要算崩不许把 overview 变成失败：其余事实照给，路指回 layer_tree", () => {
    const { ctx } = makeCtx({ comps: [comp({ id: "a" })] });
    let digestCalls = 0;
    ctx.layers = () => {
      digestCalls += 1;
      throw new Error("宿主炸了");
    };
    const r = run(ctx, "overview");
    expect(r.ok).toBe(true);
    expect((r.data as { componentCount: number }).componentCount).toBe(1);
    expect(digestCalls).toBe(1);
    const a = digestOf(r.data);
    expect(String(a.error)).toContain("assembly-digest-failed");
    expect(String(a.note)).toContain("layer_tree");
  });

  it("plan_apply 同样带上 selfHidden / notRenderedRoots（同一份摘要，两处都受益）", () => {
    const { ctx } = makeCtx({ comps: [comp({ id: "off", visible: false })] });
    const a = digestOf(run(ctx, "plan_apply", { ops: [{ action: "canvas_get", args: {} }] }).data);
    expect(a.placement.selfHidden).toBe(1);
    expect(a.notRenderedRoots).toBe(1);
  });

  // 摘要的全部判定都挂在这三条渲染端事实上。它们一旦改动而摘要没跟上，这条测试先红 ——
  // 比"AI 照着过期注释去修一个不存在的 bug"便宜得多（守则：判定口径照抄渲染端，也要盯住渲染端）。
  it("渲染端与产物端的三条事实不许漂：摘要引用的行号所指的代码必须还在那儿", () => {
    const canvas = readFileSync("src/editor/canvas/EditorCanvas/useCanvasScene.ts", "utf8");
    const engine = readFileSync("src/codegen/engine.ts", "utf8");
    expect(canvas).toContain(`.filter((layer) => layer.visible)`);
    expect(canvas).toContain(`comp.layerId === layer.id && comp.visible && !comp.parentId`);
    expect(canvas).toContain(`flattenLayerTree(layers).filter((l) => l.type === 'layer')`);
    // codegen：根件筛 visible；层节点只筛 visible（不看 type）
    expect(engine).toContain(`c.visible !== false && !c.parentId`);
    expect(engine).toContain(`.filter((l) => l.visible)`);
    expect(engine).not.toContain(`filter((l) => l.visible && l.type`);
  });
});

describe("canvas_ops 执行器 · 件级样式与件级绑定（刀 93 · ㉑ 第一段）", () => {
  const data = (r: { data?: unknown }) => r.data as Record<string, any>;
  const codes = (r: { data?: unknown }): string[] => ((data(r).warnings ?? []) as Array<{ code: string }>).map((w) => w.code);
  const styleOf = (comps: OpsComponent[], id: string) => comps.find((c) => c.id === id)?.style;

  it("写件级样式：落 style、回包带写后真值、一次调用只占一格撤销边界的手", () => {
    const { ctx, comps, calls } = makeCtx({ comps: [comp({ id: "c1" })] });
    const r = run(ctx, "component_style_set", { id: "c1", style: { "background-color": "#f0f0f0", opacity: 0.5 } });
    expect(r.ok).toBe(true);
    expect(styleOf(comps, "c1")).toEqual({ backgroundColor: "#f0f0f0", opacity: "0.5" });
    expect(data(r).applied).toEqual(["backgroundColor", "opacity"]);
    expect(data(r).note).toContain("画布");
    // 一次动作 = 一次写入（不许像 component_add 那样散成好几格，那是拍板项 ⑩）
    expect(calls.filter((c) => c.startsWith("style:"))).toEqual(["style:c1:desktop"]);
    expect(calls.filter((c) => c.startsWith("update:"))).toEqual([]);
  });

  it("位置/尺寸类键不在这只手裡：整包被拒时组件一字未动", () => {
    const { ctx, comps, calls } = makeCtx({ comps: [comp({ id: "c1" })] });
    const r = run(ctx, "component_style_set", { id: "c1", style: { width: 300, position: "absolute" } });
    expect(r.ok).toBe(true);
    expect(data(r).applied).toEqual([]);
    expect(codes(r)).toContain("no-op");
    expect(data(r).droppedKeys).toHaveLength(2);
    expect(styleOf(comps, "c1")).toBeUndefined();
    expect(calls.filter((c) => c.startsWith("style:"))).toEqual([]);
  });

  it("bp=mobile 只写覆盖段的 style 半边，已有 transform 覆盖一字不动", () => {
    const c = comp({ id: "c1", style: { fontSize: "16px" } });
    c.responsiveOverrides = { mobile: { transform: { width: 320 } } };
    const { ctx, comps } = makeCtx({ comps: [c] });
    const r = run(ctx, "component_style_set", { id: "c1", bp: "mobile", style: { fontSize: "12px" } });
    expect(r.ok).toBe(true);
    expect(comps[0].responsiveOverrides?.mobile).toEqual({ transform: { width: 320 }, style: { fontSize: "12px" } });
    // 基线没被污染：desktop 仍是 16px
    expect(styleOf(comps, "c1")).toEqual({ fontSize: "16px" });
    expect(data(r).responsiveStyle).toEqual({ fontSize: "12px" });
  });

  it("覆盖值与该件基线同值 ⇒ redundant-override 点名且不落库（不留假覆盖）", () => {
    const c = comp({ id: "c1", style: { fontSize: "16px" } });
    const { ctx, comps } = makeCtx({ comps: [c] });
    const r = run(ctx, "component_style_set", { id: "c1", bp: "tablet", style: { fontSize: 16 } });
    expect(codes(r)).toContain("redundant-override");
    expect(data(r).applied).toEqual([]);
    expect(comps[0].responsiveOverrides).toBeUndefined();
  });

  it("非基线断点上的删除 = 取消覆盖：回包必须说清「回到桌面基线值」", () => {
    const c = comp({ id: "c1", style: { fontSize: "16px" } });
    c.responsiveOverrides = { mobile: { style: { fontSize: "12px", color: "#999" } } };
    const { ctx, comps } = makeCtx({ comps: [c] });
    const r = run(ctx, "component_style_set", { id: "c1", bp: "mobile", style: { fontSize: null } });
    expect(r.ok).toBe(true);
    expect(comps[0].responsiveOverrides?.mobile?.style).toEqual({ color: "#999" });
    expect(codes(r)).toContain("override-cleared");
    expect(codes(r) && data(r).warnings.some((w: { detail: string }) => w.detail.includes("回到"))).toBe(true);
  });

  it("覆盖删空 ⇒ 不留空对象；基线 style 删空 ⇒ 字段清掉", () => {
    const c = comp({ id: "c1", style: { color: "#000" } });
    c.responsiveOverrides = { mobile: { style: { color: "#f00" } } };
    const { ctx, comps } = makeCtx({ comps: [c] });
    run(ctx, "component_style_set", { id: "c1", bp: "mobile", style: { color: null } });
    expect(comps[0].responsiveOverrides).toBeUndefined();
    run(ctx, "component_style_set", { id: "c1", style: { color: null } });
    expect(comps[0].style).toBeUndefined();
  });

  it("锁定件 / 不存在的件 / 非法 bp ⇒ 拒绝且零副作用", () => {
    const { ctx, comps, calls } = makeCtx({ comps: [comp({ id: "lock", locked: true })] });
    expect(run(ctx, "component_style_set", { id: "lock", style: { color: "#000" } }).error).toContain("WC_CANVAS_LOCKED");
    expect(run(ctx, "component_bind", { id: "lock", sourceId: "ds1", field: "", targetProperty: "text" }).error).toContain("WC_CANVAS_LOCKED");
    expect(run(ctx, "component_unbind", { id: "lock", bindingId: "b1" }).error).toContain("WC_CANVAS_LOCKED");
    expect(run(ctx, "component_style_set", { id: "ghost", style: { color: "#000" } }).error).toContain("WC_CANVAS_NOT_FOUND");
    // bp 非法 ⇒ BAD_ARGS。注意用**没锁定**的件：锁定检查在参数校验之前（与 component_update 同一裁决顺序）
    const open2 = makeCtx({ comps: [comp({ id: "free" })] });
    const badBp = run(open2.ctx, "component_style_set", { id: "free", bp: "watch", style: { color: "#000" } });
    expect(badBp.error).toContain("WC_CANVAS_BAD_ARGS");
    expect(calls.filter((c) => c.startsWith("style:") || c.startsWith("bindings:"))).toEqual([]);
    expect(comps[0].style).toBeUndefined();
  });

  it("component_bind：假 sourceId 一律拒写（产物端会拿组件 config 造静态源，那比报错更难查）", () => {
    const { ctx, comps } = makeCtx({ comps: [comp({ id: "c1" })], dataSources: [{ id: "ds_orders" }] });
    const r = run(ctx, "component_bind", { id: "c1", sourceId: "ds_ghost", field: "name", targetProperty: "textContent" });
    expect(r.error).toContain("WC_CANVAS_NO_SOURCE");
    expect(r.error).toContain("ds_orders");
    expect(comps[0].bindings).toBeUndefined();
  });

  it("component_bind：真 sourceId 落库 + 同形状只留一条 + 恒带「画布不取数」的诚实声明", () => {
    // 注：本例只断言 own 那个 fake 的 calls（共用 calls 会因 fake 不同而少一笔，r159 实测踩过）
    const { ctx, comps } = makeCtx({ comps: [comp({ id: "c1" })], dataSources: [{ id: "ds_orders" }] });
    const first = run(ctx, "component_bind", { id: "c1", sourceId: "ds_orders", field: "name", targetProperty: "textContent" });
    expect(first.ok).toBe(true);
    expect(data(first).bindingMode).toBe("appended");
    expect(data(first).bindingId).toBe("c1-bind-1");
    expect(codes(first)).toContain("canvas-not-fetching");
    const again = run(ctx, "component_bind", { id: "c1", sourceId: "ds_orders", field: "title", targetProperty: "textContent" });
    expect(data(again).bindingMode).toBe("replaced");
    expect(comps[0].bindings).toHaveLength(1);
    expect((comps[0].bindings as Array<Record<string, unknown>>)[0].field).toBe("title");
    // 本件自己的 config.dataSourceId 也是合法来源（产物端隐式绑定就走它）
    // 本件自己的 config.dataSourceId 也是合法来源（产物端隐式绑定就走它）
    // 注意 own 是**另一个 fake**，它的写入记在它自己的 calls 里 —— 断言错 fake 的 calls 会永远少一笔
    const own = makeCtx({ comps: [comp({ id: "c2", config: { dataSourceId: "ds_own" } })] });
    expect(run(own.ctx, "component_bind", { id: "c2", sourceId: "ds_own", field: "v", targetProperty: "text" }).ok).toBe(true);
    expect(own.calls.filter((c) => c.startsWith("bindings:"))).toEqual(["bindings:c2:1"]);
    // 组件 id 不许漏进绑定 id（刀 93 实测撞过：平包形态下 args.id 被当成绑定 id）
    expect(data(first).bindingId).toBe("c1-bind-1");
    expect((comps[0].bindings as Array<Record<string, unknown>>)[0].id).toBe("c1-bind-1");
  });

  it("component_unbind：不指名就不删；没匹配上就零改动并回显现有绑定", () => {
    const c = comp({ id: "c1" });
    const { ctx, comps } = makeCtx({ comps: [c], dataSources: [{ id: "ds_orders" }] });
    run(ctx, "component_bind", { id: "c1", sourceId: "ds_orders", field: "name", targetProperty: "textContent" });
    expect(run(ctx, "component_unbind", { id: "c1" }).error).toContain("WC_CANVAS_BAD_ARGS");
    const miss = run(ctx, "component_unbind", { id: "c1", bindingId: "nope" });
    expect(codes(miss)).toContain("no-match");
    expect(comps[0].bindings).toHaveLength(1);
    const hit = run(ctx, "component_unbind", { id: "c1", targetProperty: "textContent" });
    expect(data(hit).removed).toEqual(["c1-bind-1"]);
    expect(comps[0].bindings).toBeUndefined();
  });

  it("读侧补齐：列表形态只回键名与计数，component_get 才回全量（上下文节制与 config 同判据）", () => {
    const c = comp({ id: "c1", style: { color: "#111" } });
    c.responsiveOverrides = { mobile: { style: { color: "#222" } } };
    const { ctx } = makeCtx({ comps: [c], dataSources: [{ id: "ds1" }] });
    run(ctx, "component_bind", { id: "c1", sourceId: "ds1", field: "n", targetProperty: "text" });
    const listed = data(run(ctx, "component_list", {})).items as Array<Record<string, unknown>>;
    expect(listed[0].styleKeys).toEqual(["color"]);
    expect(listed[0].bindingCount).toBe(1);
    expect((listed[0].responsiveOverrides as Record<string, unknown>).mobile).toEqual({ styleKeys: ["color"], transformKeys: [] });
    expect(listed[0].style).toBeUndefined();
    expect(listed[0].bindings).toBeUndefined();
    // component_get 的回包 data 就是 brief 本体（不是 data.component）—— 顺手把这条也锁住
    const got = data(run(ctx, "component_get", { id: "c1" }));
    expect(got.style).toEqual({ color: "#111" });
    expect((got.bindings as Array<Record<string, unknown>>)[0].sourceId).toBe("ds1");
    expect((got.responsiveOverrides as Record<string, unknown>).mobile).toEqual({ style: { color: "#222" } });
  });
});

/**
 * P1 批次契约锁：把「运行时条件闸门」与「写坏值闸门」钉成显式契约。
 *
 * 这一批全是**同一类缺陷的不同面**：外部 Agent 能塞进来的参数，要么指向
 * 不存在的东西（layerId / path 冲突 / 被引用的数据源），要么是能把画布写坏的
 * 值（0 宽高 / 非法父 id / 非法 API 字段）。以前这些要么静默改派、要么照单全收。
 *
 * 统一判据：
 * - 运行时条件闸门 → **默认拒绝 + 零副作用**，带 confirm:true 才放行；
 * - 值闸门 → **丢弃该键并记名**，其余合法键照常落（partial 账不许互相吞）。
 */
describe("canvas_ops 执行器 · P1 批次：参数指向与坏值闸门", () => {
  /* ── P1-1：component_add 的 layerId 必须真实存在 ────────────────────────── */
  it("P1-1 component_add：layerId 不存在 → 零副作用拒绝（不许静默改派到默认层）", () => {
    const { ctx, calls, comps } = makeCtx();
    const before = comps.length;
    const r = run(ctx, "component_add", { type: "text", layerId: "L-not-exist" });
    expect(r.error).toContain("WC_CANVAS_NOT_FOUND");
    expect(r.error).toContain("L-not-exist");
    expect(comps).toHaveLength(before);
    expect(calls.filter((c) => c.startsWith("add:"))).toEqual([]);
  });

  it("P1-1 component_add：layerId 存在 → 正常创建（闸门不许误伤）", () => {
    const { ctx, comps } = makeCtx();
    const r = run(ctx, "component_add", { type: "text", layerId: "L1" });
    expect(r.ok).toBe(true);
    expect(comps).toHaveLength(2);
  });

  /* ── 分家防线（2026-12-22）：component_add 落点诚实性 ───────────────────── */
  it("分家防线：不带 layerId 落进默认图层且视图有其他层 → 回包 landedLayer + landed-in-default-layer 警告", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", name: "默认图层", isDefault: true }), layer({ id: "L2", name: "Hero 区" })],
    });
    const r = run(ctx, "component_add", { type: "text" });
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(d.landedLayer).toEqual({ id: "L1", name: "默认图层", isDefault: true });
    expect((d.warnings as Array<Record<string, unknown>>).some((w) => w.code === "landed-in-default-layer")).toBe(true);
  });

  it("分家防线：显式 layerId → landedLayer 如实回报且无落点警告；只挂 parentId（随父落层）同样不误报", () => {
    const { ctx } = makeCtx({
      layers: [layer({ id: "L1", name: "默认图层", isDefault: true }), layer({ id: "L2", name: "Hero 区" })],
    });
    const explicit = run(ctx, "component_add", { type: "text", layerId: "L2" });
    expect(explicit.ok).toBe(true);
    expect((explicit.data as Record<string, unknown>).landedLayer).toEqual({ id: "L2", name: "Hero 区", isDefault: false });
    expect((explicit.data as Record<string, unknown>).warnings as Array<Record<string, unknown>>)
      .toEqual(expect.not.arrayContaining([expect.objectContaining({ code: "landed-in-default-layer" })]));

    const nested = run(ctx, "component_add", { type: "text", parentId: "c1" });
    expect(nested.ok).toBe(true);
    expect((nested.data as Record<string, unknown>).warnings as Array<Record<string, unknown>>)
      .toEqual(expect.not.arrayContaining([expect.objectContaining({ code: "landed-in-default-layer" })]));
  });

  it("分家防线：视图只有默认图层时隐式落层不警告（没有'别的层'可去，警告只会制造噪音）", () => {
    const { ctx } = makeCtx(); // 默认层表：只有 L1（isDefault）
    const r = run(ctx, "component_add", { type: "text" });
    expect(r.ok).toBe(true);
    expect((r.data as Record<string, unknown>).warnings as Array<Record<string, unknown>>)
      .toEqual(expect.not.arrayContaining([expect.objectContaining({ code: "landed-in-default-layer" })]));
  });

  /* ── P1-6：宽高边界（桌面几何 + 断点几何同一条） ───────────────────────── */
  it("P1-6 gateTransform：宽高为 0 / 负数 / 超上限 → 丢弃并记名，x/y 负值合法", () => {
    const g = gateTransform({ x: -50, y: -20, width: 0, height: -10, rotation: 45 });
    expect(g.accepted.x).toBe(-50);
    expect(g.accepted.y).toBe(-20);
    expect(g.accepted.rotation).toBe(45);
    expect(g.accepted.width).toBeUndefined();
    expect(g.accepted.height).toBeUndefined();
    const keys = g.droppedKeys.map((d) => d.key);
    expect(keys).toContain("width");
    expect(keys).toContain("height");
    expect(g.droppedKeys.find((d) => d.key === "width")!.reason).toContain("不可见");
  });

  it("P1-6 宽高超上限（1e12）同样拒收（挡住失控值，不夹值）", () => {
    const g = gateTransform({ width: 1e12, height: 200 });
    expect(g.accepted.width).toBeUndefined();
    expect(g.accepted.height).toBe(200);
    expect(g.droppedKeys.map((d) => d.key)).toContain("width");
  });

  it("P1-6 断点 transform 的宽高同样受边界约束（否则换个断点就能把件写坏）", () => {
    const g = gateResponsiveTransformOverrides({ mobile: { transform: { width: 0, height: 40, x: 10 } } });
    const t = g.accepted.mobile.transform;
    expect(t.width).toBeUndefined();
    expect(t.height).toBe(40);
    expect(t.x).toBe(10);
    expect(g.droppedKeys.map((d) => d.key)).toContain("mobile.transform.width");
  });

  /* ── P1-11：component_update 显式拒绝 parentId ────────────────────────── */
  it("P1-11 component_update：带 parentId → 显式记名拒绝（改父子关系得走别的通道）", () => {
    const { ctx, calls } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", parentId: "cX" });
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped.map((d) => d.key)).toContain("parentId");
    expect(dropped.find((d) => d.key === "parentId")!.reason).toContain("parentId");
    // 关键：不能悄悄把 parentId 写进去
    expect(calls.filter((c) => c.startsWith("update:c1"))).toEqual([]);
  });

  it("P1-11 component_update：parentId 只被拒，其余合法键照常落（partial 账不互相吞）", () => {
    const { ctx, comps } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", name: "改过的名", parentId: "cX" });
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys;
    expect(dropped.map((d) => d.key)).toContain("parentId");
    expect(comps[0].name).toBe("改过的名");
  });

  /* ── P1-13：数据源的 apiDataPath / apiInterval 真能写进去 ─────────────── */
  it("P1-13 datasource_update：apiDataPath + apiInterval 可写（两端都真消费的字段）", () => {
    const { ctx, dsOf } = makeCtx({ dataSources: [{ id: "ds1", name: "指标" }] });
    const r = run(ctx, "datasource_update", {
      id: "ds1",
      apiDataPath: "data.metrics.cpu",
      apiInterval: 30,
    });
    expect(r.ok).toBe(true);
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys;
    expect(dropped).toEqual([]);
    const ds = dsOf()[0] as Record<string, unknown>;
    expect(ds.apiDataPath).toBe("data.metrics.cpu");
    expect(ds.apiInterval).toBe(30);
  });

  it("P1-13 datasource_update：apiDataPath 非字符串 / apiInterval 负数 → 丢弃记名，其余键照落", () => {
    const { ctx, dsOf } = makeCtx({ dataSources: [{ id: "ds1", name: "指标" }] });
    const r = run(ctx, "datasource_update", {
      id: "ds1",
      apiDataPath: { nested: true },
      apiInterval: -5,
      name: "改名了",
    });
    const dropped = (r.data as { droppedKeys: Array<{ key: string }> }).droppedKeys;
    expect(dropped.map((d) => d.key)).toContain("apiDataPath");
    expect(dropped.map((d) => d.key)).toContain("apiInterval");
    const ds = dsOf()[0] as Record<string, unknown>;
    expect(ds.apiDataPath).toBeUndefined();
    expect(ds.apiInterval).toBeUndefined();
    expect(ds.name).toBe("改名了");
  });

  it("P1-13 datasource_update：apiInterval=0 合法（只拉一次），且必须是数字形态落库", () => {
    const { ctx, dsOf } = makeCtx({ dataSources: [{ id: "ds1", name: "指标" }] });
    run(ctx, "datasource_update", { id: "ds1", apiInterval: 0 });
    expect((dsOf()[0] as Record<string, unknown>).apiInterval).toBe(0);
  });

  /* ── P1-5：数据源死键（写了画面不变，必须记名并给出口） ──────────────── */
  it("P1-5 datasource_update：enabled / description / apiParams 是死键 → 记名拒绝并给出活键出口", () => {
    const { ctx, dsOf } = makeCtx({ dataSources: [{ id: "ds1", name: "指标" }] });
    const r = run(ctx, "datasource_update", {
      id: "ds1",
      enabled: false,
      description: "这个数据源用来取指标",
      apiParams: { q: 1 },
      name: "改名了",
    });
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    const keys = dropped.map((d) => d.key);
    expect(keys).toContain("enabled");
    expect(keys).toContain("description");
    expect(keys).toContain("apiParams");
    // 理由必须是「写了画面不变」并指路，不是「不认识这个键」
    expect(dropped.find((d) => d.key === "enabled")!.reason).toContain("没有启用开关");
    expect(dropped.find((d) => d.key === "description")!.reason).toContain("没有描述字段");
    expect(dropped.find((d) => d.key === "apiParams")!.reason).toContain("apiUrl");
    // 死键不许落库（画面不变 = 白写），其余合法键照落
    const ds = dsOf()[0] as Record<string, unknown>;
    expect(ds.enabled).toBeUndefined();
    expect(ds.description).toBeUndefined();
    expect(ds.apiParams).toBeUndefined();
    expect(ds.name).toBe("改名了");
  });

  it("P1-5 datasource_add：sourceType 是老 IoT 体系的键 → 记名拒绝，dataMode 才是来源类型", () => {
    const { ctx, dsOf } = makeCtx();
    const r = run(ctx, "datasource_add", { name: "指标", sourceType: "http", dataMode: "static" });
    expect(r.ok).toBe(true);
    const dropped = (r.data as { droppedKeys: Array<{ key: string; reason: string }> }).droppedKeys;
    expect(dropped.map((d) => d.key)).toContain("sourceType");
    expect(dropped.find((d) => d.key === "sourceType")!.reason).toContain("dataMode");
    const ds = dsOf()[0] as Record<string, unknown>;
    expect(ds.sourceType).toBeUndefined();
    expect(ds.dataMode).toBe("static");
  });

  it("P1-5 契约：datasource_add 的必填键只有 name（sourceType 已从契约里撤掉）", () => {
    const add = CAPABILITY_REGISTRY.find((c) => c.name === "datasource_add");
    expect(add?.argsRequired).toEqual(["name"]);
    expect(add?.argsKeys).not.toContain("sourceType");
  });

  /* ── 契约面：外部 Agent 能在 capabilities 里看到 confirm 这个参数 ─────── */
  it("P1-3/P1-4 契约：datasource_remove 与 view_set_path 都声明了 confirm 参数", () => {
    const ds = CAPABILITY_REGISTRY.find((c) => c.name === "datasource_remove");
    const vp = CAPABILITY_REGISTRY.find((c) => c.name === "view_set_path");
    expect(ds?.argsKeys).toContain("confirm");
    expect(vp?.argsKeys).toContain("confirm");
  });
});

/* ── P1-10 丙：event_actions_doc 的事件矩阵必须完整（老 doc 两种查法都有洞） ── */
describe("P1-10 丙 · event_actions_doc 的源事件矩阵", () => {
  it("不传 componentType ⇒ 给出全部触发源，且每段都带事件", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "event_actions_doc", {});
    expect(r.ok).toBe(true);
    const d = r.data as {
      triggerSources: string[];
      unimplementedTriggerSources?: Array<{ id: string; reason: string }>;
      sourceEventsByTriggerSource: Array<{ triggerSource: string; events: Array<{ name: string }> }>;
      componentTypeExtras: Array<{ type: string; scope: string; events: Array<{ name: string }> }>;
    };
    expect(d.triggerSources).toContain("interaction");
    expect(d.triggerSources).toContain("data");
    expect(d.triggerSources).toContain("threshold");
    expect(d.triggerSources).toContain("timer");
    // state 两端未实现：不进词表、单独列在 unimplementedTriggerSources（绑了会被闸门拒）
    expect(d.triggerSources).not.toContain("state");
    expect(d.unimplementedTriggerSources?.some((u) => u.id === "state")).toBe(true);
    for (const seg of d.sourceEventsByTriggerSource) {
      expect(seg.events.length, `${seg.triggerSource} 段不该是空的`).toBeGreaterThan(0);
    }
    const interaction = d.sourceEventsByTriggerSource.find((s) => s.triggerSource === "interaction")!;
    expect(interaction.events.map((e) => e.name)).toContain("onClick");
    const data = d.sourceEventsByTriggerSource.find((s) => s.triggerSource === "data")!;
    expect(data.events.map((e) => e.name)).toContain("onDataChange");
  });

  it("不传 componentType ⇒ 也要说清哪些组件类型有**特有**事件（老 doc 完全没提）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "event_actions_doc", {});
    const d = r.data as {
      componentTypeExtras: Array<{ type: string; scope: string; events: Array<{ name: string }> }>;
    };
    const input = d.componentTypeExtras.find((e) => e.type === "form-input");
    expect(input, "form-input 的特有事件（input/change/focus…）必须在 doc 里").toBeTruthy();
    expect(input!.events.map((e) => e.name)).toContain("change");
    const tree = d.componentTypeExtras.find((e) => e.type === "tree-*");
    expect(tree, "树形的 node-click 事件必须在 doc 里").toBeTruthy();
    expect(tree!.events.map((e) => e.name)).toContain("node-click");
  });

  it("传 componentType ⇒ 该类型在每种触发源下的事件都给出（老 doc 只给交互事件）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "event_actions_doc", { componentType: "form-input" });
    const d = r.data as {
      sourceEventsByTriggerSource: Array<{ triggerSource: string; events: Array<{ name: string }> }>;
    };
    const interaction = d.sourceEventsByTriggerSource.find((s) => s.triggerSource === "interaction")!;
    expect(interaction.events.map((e) => e.name)).toContain("input");
    expect(interaction.events.map((e) => e.name)).toContain("onClick");
    const data = d.sourceEventsByTriggerSource.find((s) => s.triggerSource === "data")!;
    expect(data.events.map((e) => e.name)).toContain("onDataChange");
  });

  it("矩阵与闸门同源：doc 里列的每个事件名，event_bind 都认", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "event_actions_doc", { componentType: "form-input" });
    const d = r.data as {
      sourceEventsByTriggerSource: Array<{ triggerSource: string; events: Array<{ name: string }> }>;
    };
    // 闸门用的是 getEventsForComponent(type, triggerSource) —— 矩阵必须逐段相等，
    // 否则 doc 会列出实际绑不上的事件（那比少列更坏）。
    for (const seg of d.sourceEventsByTriggerSource) {
      expect(seg.events.map((e) => e.name)).toEqual(
        getEventsForComponent("form-input", seg.triggerSource).map((e) => e.name),
      );
    }
  });

  it("如实说明：组件动作按目标组件类型放行，且完整词表与闸门同源", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "event_actions_doc", {});
    const d = r.data as {
      actionScope: string;
      actions: Array<{ name: string; scope: string }>;
      componentActions: Array<{ name: string; scope: string; componentTypes: string[] }>;
      allActions: Array<{ name: string; scope: string }>;
    };
    // 旧断言锁的是「组件自身没有可被调用的动作」这个**旧缺口**；组件级动作机制上线后
    // 它就是过期断言 —— 继续锁着等于把已修好的能力又写回「没有」。
    expect(d.actionScope).toContain("组件动作");
    expect(d.actionScope).toContain("只对目标组件自己的类型成立");
    expect(d.actionScope).not.toContain("组件自身没有可被调用的动作");
    // 内置动作清单必须在
    expect(d.actions.length).toBeGreaterThan(0);
    expect(d.actions.map((a) => a.name)).toContain("toggleVisible");
    expect(d.actions.every((a) => a.scope === "builtin")).toBe(true);
    // 组件动作必须带适用类型（否则闸门没法按目标类型裁决 = 假控件）
    expect(d.componentActions.length).toBeGreaterThan(0);
    expect(d.componentActions.every((a) => a.scope === "component" && a.componentTypes.length > 0)).toBe(true);
    // 完整词表 = 内置 + 全部组件动作，逐项同序（序列步的合法取值域）
    expect(d.allActions.map((a) => a.name)).toEqual([
      ...d.actions.map((a) => a.name),
      ...d.componentActions.map((a) => a.name),
    ]);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * P2 批次 · 诚实性与拒收（2026-11-10）
 *
 * 这四条锁的是同一类病：**"看起来成功、实际没生效"** 或 **"造出会互相打架的数据"**。
 * 每一条在修之前都是静默的 —— 回包 ok:true，AI 于是以为事情办成了。
 * ══════════════════════════════════════════════════════════════════════════ */

describe("P2-1 · schemaUnknown 的未校验键必须逐键点名", () => {
  it("注册表无键清单 → 键放行，但 unvalidatedKeys 点名 + 告警里能读到键名", () => {
    const { ctx } = makeCtx();
    // "bare" 没有 defaultConfig 也没有 configSchema ⇒ 走 schemaUnknown 宽松分支
    const r = run(ctx, "component_add", { type: "bare", config: { foo: 1, bar: "x" } });
    expect(r.ok).toBe(true);
    const d = r.data as { unvalidatedKeys?: string[]; warnings: Array<{ code: string; detail: string }> };
    expect(d.unvalidatedKeys).toEqual(["foo", "bar"]);
    const w = d.warnings.find((x) => x.code === "schema-unknown");
    expect(w).toBeTruthy();
    // 光说"没有键清单"不够 —— 必须能点名到具体键，否则 AI 仍然以为它们都被验过
    expect(w!.detail).toContain("foo");
    expect(w!.detail).toContain("bar");
  });

  it("有键清单时 → 不产生 unvalidatedKeys（老回包形状保持不变）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_add", { type: "text", config: { content: "hi" } });
    expect(r.ok).toBe(true);
    const d = r.data as { unvalidatedKeys?: string[] };
    expect(d.unvalidatedKeys).toBeUndefined();
  });

  it("schemaUnknown 且 config 为空对象 → 没有未校验键，也不报 schema-unknown（没放行任何键就不该有告警）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_add", { type: "bare", config: {} });
    expect(r.ok).toBe(true);
    const d = r.data as { unvalidatedKeys?: string[]; warnings: Array<{ code: string }> };
    expect(d.unvalidatedKeys).toBeUndefined();
    expect(d.warnings.find((x) => x.code === "schema-unknown")).toBeFalsy();
  });

  it("component_update 同口径：未校验键也要点名", () => {
    const { ctx } = makeCtx({ comps: [comp({ id: "cb", type: "bare", name: "裸件", config: {} })] });
    const r = run(ctx, "component_update", { id: "cb", config: { zap: 1 } });
    expect(r.ok).toBe(true);
    const d = r.data as { unvalidatedKeys?: string[] };
    expect(d.unvalidatedKeys).toEqual(["zap"]);
  });
});

describe("P2-6 · 空白 name 不静默忽略", () => {
  it("component_update 传空白 name → 记进 droppedKeys + partial-apply 告警，名字不变", () => {
    const { ctx, comps } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", name: "   " });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string; reason: string }>; warnings: Array<{ code: string }> };
    expect(d.droppedKeys.some((x) => x.key === "name")).toBe(true);
    expect(d.warnings.some((x) => x.code === "partial-apply")).toBe(true);
    expect(comps[0].name).toBe("文本");
  });

  it("component_update 传合法 name → 正常改名，且不进 droppedKeys", () => {
    const { ctx, comps } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", name: "  新名字  " });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string }> };
    expect(d.droppedKeys.some((x) => x.key === "name")).toBe(false);
    expect(comps[0].name).toBe("新名字");
  });

  it("component_add 传空白 name → 组件建了但记进 droppedKeys（不许静默吞掉）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_add", { type: "text", name: "   " });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string }>; warnings: Array<{ code: string }> };
    expect(d.droppedKeys.some((x) => x.key === "name")).toBe(true);
    expect(d.warnings.some((x) => x.code === "partial-apply")).toBe(true);
  });

  it("component_add 不传 name → 不进 droppedKeys（没传 ≠ 传了空白）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_add", { type: "text" });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string }> };
    expect(d.droppedKeys.some((x) => x.key === "name")).toBe(false);
  });
});

describe("P2-5 · 视图重名拒收", () => {
  it("view_add 撞上同名视图 → 拒收，且零副作用（没建视图）", () => {
    const { ctx, calls, viewsOf } = makeCtx({ views: [{ id: "v1", name: "首页", components: [] }] });
    const r = run(ctx, "view_add", { name: "首页" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_VIEW_NAME_DUP");
    expect(calls).not.toContain("view:add:首页");
    expect(viewsOf()).toHaveLength(1);
  });

  it("view_add 撞上**带首尾空白**的同名也算重名（比较前先 trim）", () => {
    const { ctx, calls } = makeCtx({ views: [{ id: "v1", name: "  首页  ", components: [] }] });
    const r = run(ctx, "view_add", { name: "首页" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_VIEW_NAME_DUP");
    expect(calls.some((c) => c.startsWith("view:add:"))).toBe(false);
  });

  it("view_rename 撞上另一个视图的名字 → 拒收，原名不变", () => {
    const { ctx, calls, viewsOf } = makeCtx({
      views: [
        { id: "v1", name: "首页", components: [] },
        { id: "v2", name: "关于", components: [] },
      ],
    });
    const r = run(ctx, "view_rename", { viewId: "v2", name: "首页" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_VIEW_NAME_DUP");
    expect(calls).not.toContain("view:rename:v2");
    expect(viewsOf().find((v) => v.id === "v2")!.name).toBe("关于");
  });

  it("view_rename 改成自己的名字 → 允许（不与自己撞）", () => {
    const { ctx, viewsOf } = makeCtx({ views: [{ id: "v1", name: "首页", components: [] }] });
    const r = run(ctx, "view_rename", { viewId: "v1", name: "首页" });
    expect(r.ok).toBe(true);
    expect(viewsOf()[0].name).toBe("首页");
  });

  it("view_rename 改成不同名 → 允许", () => {
    const { ctx, viewsOf } = makeCtx({
      views: [
        { id: "v1", name: "首页", components: [] },
        { id: "v2", name: "关于", components: [] },
      ],
    });
    const r = run(ctx, "view_rename", { viewId: "v2", name: "价格" });
    expect(r.ok).toBe(true);
    expect(viewsOf().find((v) => v.id === "v2")!.name).toBe("价格");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * P2-4 · component_align 的断点基准
 *
 * 修之前的病：编辑器停在 tablet/mobile 时，store 的 updateComponentTransform
 * 写的是 responsiveOverrides[bp].transform，**桌面 transform 一字未动**；
 * 而对齐目标却是按**桌面几何**算的 ⇒ 桌面对齐后的坐标被塞进断点覆盖，
 * 断点布局被打乱；回包 bounds 又从桌面 transform 读 ⇒ before===after 的假账。
 * ══════════════════════════════════════════════════════════════════════════ */

describe("P2-4 · component_align 的断点基准", () => {
  it("tablet 断点下按该断点的有效几何算目标，桌面坐标一字不动", () => {
    const { ctx, comps } = makeCtx({
      breakpoint: "tablet",
      comps: [
        comp({ id: "a", name: "A", transform: { x: 0, y: 100, width: 200, height: 50 }, responsiveOverrides: { tablet: { transform: { y: 50 } } } }),
        comp({ id: "b", name: "B", transform: { x: 0, y: 300, width: 200, height: 50 }, responsiveOverrides: { tablet: { transform: { y: 250 } } } }),
      ],
    });
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "top" });
    expect(r.ok).toBe(true);
    const a = comps.find((c) => c.id === "a")!;
    const b = comps.find((c) => c.id === "b")!;
    // 桌面坐标：一个字节都没动（对齐写的是断点覆盖，不是桌面 transform）
    expect(a.transform.y).toBe(100);
    expect(b.transform.y).toBe(300);
    // 断点覆盖：b 的 tablet y 从 250 被拉齐到 50（= tablet 有效 y 的最小值）
    expect(b.responsiveOverrides!.tablet!.transform).toEqual({ y: 50 });
    // a 的 tablet y 本来就是 50（已是目标）⇒ 不该被写
    expect(a.responsiveOverrides!.tablet!.transform).toEqual({ y: 50 });
  });

  it("断点下 bounds 按该断点的有效几何算，且标出 basis（不再 before===after 的假账）", () => {
    const { ctx } = makeCtx({
      breakpoint: "tablet",
      comps: [
        comp({ id: "a", name: "A", transform: { x: 0, y: 100, width: 200, height: 50 }, responsiveOverrides: { tablet: { transform: { y: 50 } } } }),
        comp({ id: "b", name: "B", transform: { x: 0, y: 300, width: 200, height: 50 }, responsiveOverrides: { tablet: { transform: { y: 250 } } } }),
      ],
    });
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "top" });
    const d = r.data as { bounds: { before: { y: { start: number; end: number } }; after: { y: { start: number; end: number } }; basis: string } };
    expect(d.bounds.basis).toBe("tablet");
    // before 是 tablet 有效几何的跨度（50..300），不是桌面跨度（100..350）
    expect(d.bounds.before.y.start).toBe(50);
    expect(d.bounds.before.y.end).toBe(300);
    // after 真的变了（对齐后两件都到 y=50）
    expect(d.bounds.after.y.start).toBe(50);
    expect(d.bounds.after.y.end).toBe(100);
  });

  it("desktop 断点下 basis=desktop，行为与旧账同形（回归锁）", () => {
    const { ctx, comps } = makeCtx({
      comps: [
        comp({ id: "a", name: "A", transform: { x: 0, y: 100, width: 200, height: 50 } }),
        comp({ id: "b", name: "B", transform: { x: 0, y: 300, width: 200, height: 50 } }),
      ],
    });
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "top" });
    const d = r.data as { bounds: { basis: string; before: { y: { start: number } } } };
    expect(d.bounds.basis).toBe("desktop");
    expect(d.bounds.before.y.start).toBe(100);
    expect(comps.find((c) => c.id === "b")!.transform.y).toBe(100);
  });

  it("断点下横向越界按该断点画布宽判（tablet 768），不按桌面 1920", () => {
    const { ctx } = makeCtx({
      breakpoint: "tablet",
      comps: [
        comp({ id: "a", name: "A", transform: { x: 700, y: 0, width: 200, height: 50 } }),
        comp({ id: "b", name: "B", transform: { x: 700, y: 100, width: 200, height: 50 } }),
      ],
    });
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "top" });
    const d = r.data as { warnings: Array<{ code: string; detail: string }> };
    const w = d.warnings.find((x) => x.code === "beyond-canvas");
    expect(w).toBeTruthy();
    // 桌面宽 1920 ⇒ x=700 不越界；tablet 宽 768 ⇒ x+width=900 越界 ⇒ 必须用断点宽度
    expect(w!.detail).toContain("768");
  });

  it("断点画布宽度与编辑器 BREAKPOINTS 同形（改 BREAKPOINTS 必须同步改执行器）", () => {
    for (const bp of BREAKPOINTS) {
      if (bp.id === "desktop") continue;
      expect(BREAKPOINT_CANVAS_WIDTH[bp.id as "tablet" | "mobile"]).toBe(bp.canvasWidth);
    }
  });

  it("断点下的有效几何与编辑器 getEffectiveTransform 同规则", () => {
    const raw = comp({
      id: "a",
      name: "A",
      transform: { x: 10, y: 20, width: 200, height: 50 },
      responsiveOverrides: { tablet: { transform: { y: 5, width: 300 } } },
    }) as unknown as SceneComponent;
    // 编辑器画布看到的是基线 + 覆盖合并后的几何
    const editor = getEffectiveTransform(raw, "tablet");
    const { ctx } = makeCtx({
      breakpoint: "tablet",
      comps: [
        raw as unknown as OpsComponent,
        comp({ id: "b", name: "B", transform: { x: 10, y: 300, width: 200, height: 50 }, responsiveOverrides: { tablet: { transform: { y: 100 } } } }),
      ],
    });
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "top" });
    expect(r.ok).toBe(true);
    const d = r.data as { moved: Array<{ componentId: string; from: { y: number; width: number } }>; unchanged: string[] };
    // a 的 tablet 有效 y = 5（覆盖值），已是这批的最小值 ⇒ 不该被动
    expect(d.unchanged).toContain("a");
    const movedB = d.moved.find((m) => m.componentId === "b");
    expect(movedB).toBeTruthy();
    // b 的 from 必须是**该断点的有效几何**（y=100 来自覆盖），不是桌面值 300
    expect(movedB!.from.y).toBe(100);
    // 宽度：b 没有 width 覆盖 ⇒ 有效宽度 = 桌面宽度
    const editorB = { ...editor, y: 100, width: 200 };
    expect(movedB!.from.width).toBe(editorB.width);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * P2-9 · 几何写入的基准断点可控
 *
 * 背景：编辑器停在 tablet/mobile 时，store 的 updateComponentTransform 会把几何
 * 写进 responsiveOverrides[bp] —— 桌面基线一字不动。于是外部 Agent 有两个问题：
 *   ① 在用户停在 tablet 时**改不动桌面基线**（省略基准的写入全落到断点覆盖上）；
 *   ② 看不见编辑器当前断点 ⇒ 不知道自己写到了哪里。
 * 修法：给几何动作加 `breakpoint` 参数（desktop|tablet|mobile），显式决定这一次写到哪里。
 * 刻意**不**暴露「切换编辑器断点」—— store 的 setActiveBreakpoint 会改画布宽度并把
 * 超宽组件的桌面 x 拉回边界，那是对场景数据的破坏性改写。
 * ══════════════════════════════════════════════════════════════════════════ */

describe("P2-9 · 几何写入的基准断点可控", () => {
  it("component_update 传 breakpoint:tablet ⇒ 几何写进 tablet 覆盖，桌面基线不动", () => {
    const { ctx, comps } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", breakpoint: "tablet", transform: { x: 40, width: 300 } });
    expect(r.ok).toBe(true);
    const c = comps.find((x) => x.id === "c1")!;
    expect(c.transform.x).toBe(0);
    expect(c.transform.width).toBe(100);
    expect(c.responsiveOverrides!.tablet!.transform).toMatchObject({ x: 40, width: 300 });
  });

  it("component_update 传 breakpoint:desktop 且编辑器停在 tablet ⇒ 写桌面基线（不是覆盖）", () => {
    const { ctx, comps } = makeCtx({ breakpoint: "tablet" });
    const r = run(ctx, "component_update", { id: "c1", breakpoint: "desktop", transform: { width: 320 } });
    expect(r.ok).toBe(true);
    const c = comps.find((x) => x.id === "c1")!;
    expect(c.transform.width).toBe(320);
    expect(c.responsiveOverrides?.tablet).toBeUndefined();
  });

  it("component_update 省略 breakpoint ⇒ 跟随编辑器当前断点（既有行为不变）", () => {
    const { ctx, comps } = makeCtx({ breakpoint: "tablet" });
    const r = run(ctx, "component_update", { id: "c1", transform: { width: 320 } });
    expect(r.ok).toBe(true);
    const c = comps.find((x) => x.id === "c1")!;
    expect(c.responsiveOverrides!.tablet!.transform).toMatchObject({ width: 320 });
    expect(c.transform.width).toBe(100);
  });

  it("component_update 传非法 breakpoint ⇒ BAD_ARGS 且零副作用", () => {
    const { ctx, comps } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", breakpoint: "phone", transform: { width: 320 } });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_BAD_ARGS");
    expect(comps.find((x) => x.id === "c1")!.transform.width).toBe(100);
  });

  it("component_update 同时给 breakpoint 与 responsiveOverrides ⇒ 记名拒绝（两套断点写法并列会歧义）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_update", {
      id: "c1",
      breakpoint: "tablet",
      responsiveOverrides: { mobile: { transform: { width: 200 } } },
    });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("不能同时给");
  });

  it("component_update 回包点名落点基准（显式指定与编辑器当前不同才提示）", () => {
    const { ctx } = makeCtx();
    const r = run(ctx, "component_update", { id: "c1", breakpoint: "tablet", transform: { width: 300 } });
    const d = r.data as { warnings: Array<{ code: string; detail: string }> };
    const w = d.warnings.find((x) => x.code === "breakpoint-basis");
    expect(w).toBeTruthy();
    expect(w!.detail).toContain("tablet");
    // 与编辑器当前一致时不啰嗦
    const same = run(ctx, "component_update", { id: "c1", breakpoint: "desktop", transform: { width: 300 } });
    const d2 = same.data as { warnings: Array<{ code: string }> };
    expect(d2.warnings.some((x) => x.code === "breakpoint-basis")).toBe(false);
  });

  it("component_align 传 breakpoint:tablet 且编辑器在 desktop ⇒ 按 tablet 几何算 + 写 tablet 覆盖", () => {
    const { ctx, comps } = makeCtx({
      comps: [
        comp({ id: "a", name: "A", transform: { x: 0, y: 100, width: 200, height: 50 } }),
        comp({ id: "b", name: "B", transform: { x: 0, y: 300, width: 200, height: 50 } }),
      ],
    });
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "top", breakpoint: "tablet" });
    expect(r.ok).toBe(true);
    const d = r.data as { bounds: { basis: string }; breakpoint: string };
    expect(d.bounds.basis).toBe("tablet");
    expect(d.breakpoint).toBe("tablet");
    // 桌面基线一个字节都没动
    expect(comps.find((c) => c.id === "b")!.transform.y).toBe(300);
    // 断点覆盖写到了 tablet
    expect(comps.find((c) => c.id === "b")!.responsiveOverrides!.tablet!.transform).toEqual({ y: 100 });
  });

  it("component_align 传 breakpoint:desktop 且编辑器停在 tablet ⇒ 写桌面基线", () => {
    const { ctx, comps } = makeCtx({
      breakpoint: "tablet",
      comps: [
        comp({ id: "a", name: "A", transform: { x: 0, y: 100, width: 200, height: 50 } }),
        comp({ id: "b", name: "B", transform: { x: 0, y: 300, width: 200, height: 50 } }),
      ],
    });
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "top", breakpoint: "desktop" });
    expect(r.ok).toBe(true);
    const d = r.data as { bounds: { basis: string } };
    expect(d.bounds.basis).toBe("desktop");
    expect(comps.find((c) => c.id === "b")!.transform.y).toBe(100);
    expect(comps.find((c) => c.id === "b")!.responsiveOverrides?.tablet).toBeUndefined();
  });

  it("component_align 传非法 breakpoint ⇒ BAD_ARGS 且零副作用", () => {
    const { ctx, comps } = makeCtx({
      comps: [
        comp({ id: "a", name: "A", transform: { x: 0, y: 100, width: 200, height: 50 } }),
        comp({ id: "b", name: "B", transform: { x: 0, y: 300, width: 200, height: 50 } }),
      ],
    });
    const r = run(ctx, "component_align", { componentIds: ["a", "b"], align: "top", breakpoint: "watch" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_BAD_ARGS");
    expect(comps.find((c) => c.id === "b")!.transform.y).toBe(300);
  });
});

/**
 * 层 1 · 属性键展开（2026-11-10 · 全量打通）
 *
 * 缺口本体：闸门的白名单只看 `defaultConfig ∪ configSchema[].key`，
 * 而面板上有两类键**在注册表里没有任何声明** ——
 *  ① 复合字段的配对键（`pairKeys` / `seriesKeys` / `matrixKeys` 展开出来的键）；
 *  ② 图表接口映射的 `chartMapShape` 与 `chartMap<Role>` 硬编码键。
 * 于是「面板能写、Agent 写不进」—— 写入被闸门以 `key-not-in-schema` 丢弃。
 *
 * 本锁钉三件事：
 *  1. 宿主给了展开键表 `configKeys` ⇒ 这些键**真的写得进去**（不是只进白名单而是真落 config）；
 *  2. 没给（fake ctx / 旧宿主）⇒ 回落到旧口径，这些键被丢 —— 回落是「更漏」不是「更严」；
 *  3. 展开键表里的键写入时**不算**未校验键（有键表就有白名单，不是 schemaUnknown 分支）。
 */
describe("层 1 · 属性键展开：面板能写的键 Agent 也要能写", () => {
  /** 模拟柱状图：defaultConfig 只有 categories/values/seriesName，配对键 seriesColors 不在其中 */
  const BAR_DEF: OpsRegistryDef = {
    type: "bar",
    name: "柱状图",
    defaultConfig: { categories: [], values: [], seriesName: [] },
    configSchema: [{ key: "categories", label: "类目", type: "json" }],
    configKeys: ["categories", "values", "seriesName", "seriesColors", "chartMapShape", "chartMapValues"],
  };

  it("给了 configKeys ⇒ 复合配对键（seriesColors）写得进去，不再被 key-not-in-schema 丢掉", () => {
    const { ctx, comps } = makeCtx({
      comps: [comp({ id: "c1", type: "bar", name: "柱状图", config: {} })],
      defs: [BAR_DEF],
    });
    const r = run(ctx, "component_update", { id: "c1", config: { seriesColors: ["#ff0000", "#00ff00"] } });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string; reason: string }> };
    expect(d.droppedKeys.some((x) => x.key === "seriesColors")).toBe(false);
    expect(comps[0].config.seriesColors).toEqual(["#ff0000", "#00ff00"]);
  });

  it("给了 configKeys ⇒ chartMap* 硬编码键写得进去", () => {
    const { ctx, comps } = makeCtx({
      comps: [comp({ id: "c1", type: "bar", name: "柱状图", config: {} })],
      defs: [BAR_DEF],
    });
    const r = run(ctx, "component_update", { id: "c1", config: { chartMapValues: "amount", chartMapShape: "name-value" } });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string }> };
    expect(d.droppedKeys.some((x) => x.key === "chartMapValues")).toBe(false);
    expect(comps[0].config.chartMapValues).toBe("amount");
  });

  it("没给 configKeys（回落旧口径）⇒ 同一个键被丢 —— 回落是「更漏」不是「更严」", () => {
    const { ctx, comps } = makeCtx({
      comps: [comp({ id: "c1", type: "bar", name: "柱状图", config: {} })],
      defs: [{ type: "bar", name: "柱状图", defaultConfig: BAR_DEF.defaultConfig, configSchema: BAR_DEF.configSchema }],
    });
    const r = run(ctx, "component_update", { id: "c1", config: { seriesColors: ["#ff0000"] } });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string; reason: string }> };
    const dropped = d.droppedKeys.find((x) => x.key === "seriesColors");
    expect(dropped).toBeTruthy();
    expect(dropped!.reason).toBe("key-not-in-schema");
    expect(comps[0].config.seriesColors).toBeUndefined();
  });

  it("展开键表里的键写入时不算「未校验键」（有键表就有白名单）", () => {
    const { ctx } = makeCtx({
      comps: [comp({ id: "c1", type: "bar", name: "柱状图", config: {} })],
      defs: [BAR_DEF],
    });
    const r = run(ctx, "component_update", { id: "c1", config: { seriesColors: ["#ff0000"] } });
    expect(r.ok).toBe(true);
    const d = r.data as { unvalidatedKeys?: string[]; warnings: Array<{ code: string }> };
    expect(d.unvalidatedKeys).toBeUndefined();
    expect(d.warnings.find((x) => x.code === "schema-unknown")).toBeFalsy();
  });

  it("configKeys 之外的键照旧被丢（展开不是放行一切）", () => {
    const { ctx, comps } = makeCtx({
      comps: [comp({ id: "c1", type: "bar", name: "柱状图", config: {} })],
      defs: [BAR_DEF],
    });
    const r = run(ctx, "component_update", { id: "c1", config: { totallyBogus: 1 } });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string; reason: string }> };
    expect(d.droppedKeys.find((x) => x.key === "totallyBogus")?.reason).toBe("key-not-in-schema");
    expect(comps[0].config.totallyBogus).toBeUndefined();
  });
});

/**
 * 层 2 · 结构化写入（整键 patch + 删键 / 字段内路径写入）
 *
 * 两个缺口：
 *  ① config 侧此前**没有删除语义** —— mergeConfig 只能加/改键，删键只能整包重写。
 *  ② 结构化配置（导航栏菜单、树节点…）在 config 里是**一整个值**，
 *     外部 Agent 想改「第二个菜单项的链接」只能自己解析 JSON 再整包重写。
 */
describe("层 2 · component_config_set：整键写 + 删键语义", () => {
  const NAV_DEF: OpsRegistryDef = {
    type: "nav",
    name: "导航栏",
    defaultConfig: { brandText: "WebCraft", menuItems: "[]" },
    configSchema: [
      { key: "brandText", label: "品牌名", type: "text" },
      { key: "menuItems", label: "菜单项", type: "menu-items" },
    ],
    configKeys: ["brandText", "menuItems"],
  };

  function navCtx() {
    return makeCtx({
      comps: [comp({ id: "c1", type: "nav", name: "导航栏", config: { brandText: "旧品牌", menuItems: "[]" } })],
      defs: [NAV_DEF],
    });
  }

  it("写键：值落进 config", () => {
    const { ctx, comps } = navCtx();
    const r = run(ctx, "component_config_set", { id: "c1", patch: { brandText: "新品牌" } });
    expect(r.ok).toBe(true);
    expect(comps[0].config.brandText).toBe("新品牌");
    const d = r.data as { written: string[] };
    expect(d.written).toEqual(["brandText"]);
  });

  it("值为 null ⇒ 删键（config 侧此前没有删除语义）", () => {
    const { ctx, comps } = navCtx();
    const r = run(ctx, "component_config_set", { id: "c1", patch: { brandText: null } });
    expect(r.ok).toBe(true);
    expect(comps[0].config.brandText).toBeUndefined();
    const d = r.data as { removed: string[] };
    expect(d.removed).toEqual(["brandText"]);
  });

  it("删一个本来就不存在的键 ⇒ 无副作用，如实点名（不是错误）", () => {
    const { ctx, comps } = makeCtx({
      comps: [comp({ id: "c1", type: "nav", name: "导航栏", config: { brandText: "旧品牌" } })],
      defs: [NAV_DEF],
    });
    const r = run(ctx, "component_config_set", { id: "c1", patch: { menuItems: null } });
    expect(r.ok).toBe(true);
    expect(comps[0].config.menuItems).toBeUndefined();
    const d = r.data as { removedAbsent: string[] };
    expect(d.removedAbsent).toEqual(["menuItems"]);
  });

  it("越界键照旧被丢并记名（删键也守同一道闸门）", () => {
    const { ctx, comps } = navCtx();
    const r = run(ctx, "component_config_set", { id: "c1", patch: { bogusKey: 1, bogusDel: null } });
    expect(r.ok).toBe(true);
    const d = r.data as { droppedKeys: Array<{ key: string; reason: string }> };
    expect(d.droppedKeys.find((x) => x.key === "bogusKey")?.reason).toBe("key-not-in-schema");
    expect(d.droppedKeys.find((x) => x.key === "bogusDel")?.reason).toContain("不予删除");
    expect(comps[0].config.bogusKey).toBeUndefined();
  });

  it("组件不存在 / 被锁定 ⇒ 拒收且零副作用", () => {
    const { ctx } = navCtx();
    const missing = run(ctx, "component_config_set", { id: "nope", patch: { brandText: "x" } });
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain("WC_CANVAS_NOT_FOUND");
    const locked = makeCtx({
      comps: [comp({ id: "c1", type: "nav", name: "导航栏", locked: true, config: { brandText: "旧品牌" } })],
      defs: [NAV_DEF],
    });
    const r = run(locked.ctx, "component_config_set", { id: "c1", patch: { brandText: "x" } });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_LOCKED");
    expect(locked.comps[0].config.brandText).toBe("旧品牌");
  });
});

describe("层 2 · component_field_set：结构化字段的字段内路径写入", () => {
  const NAV_DEF: OpsRegistryDef = {
    type: "nav",
    name: "导航栏",
    defaultConfig: { brandText: "WebCraft", menuItems: "[]" },
    configSchema: [
      { key: "brandText", label: "品牌名", type: "text" },
      { key: "menuItems", label: "菜单项", type: "menu-items" },
    ],
    configKeys: ["brandText", "menuItems"],
  };

  const MENU = [
    { label: "首页", linkType: "page", href: "v_home" },
    { label: "关于", linkType: "url", href: "https://example.com" },
  ];

  function navCtx() {
    return makeCtx({
      comps: [
        comp({
          id: "c1",
          type: "nav",
          name: "导航栏",
          config: { brandText: "WebCraft", menuItems: JSON.stringify(MENU) },
        }),
      ],
      defs: [NAV_DEF],
    });
  }

  it("改菜单项的链接目标 ⇒ 结构化字段整键写回，形态仍是 JSON 字符串", () => {
    const { ctx, comps } = navCtx();
    const r = run(ctx, "component_field_set", { id: "c1", field: "menuItems", path: "1.href", value: "https://acme.com" });
    expect(r.ok, r.error).toBe(true);
    const stored = comps[0].config.menuItems;
    expect(typeof stored).toBe("string");
    const parsed = JSON.parse(String(stored)) as Array<Record<string, unknown>>;
    expect(parsed[1].href).toBe("https://acme.com");
    expect(parsed[0].href).toBe("v_home");
  });

  it("改链接类型（页面跳转）⇒ linkType 落到位", () => {
    const { ctx, comps } = navCtx();
    const r = run(ctx, "component_field_set", { id: "c1", field: "menuItems", path: "1.linkType", value: "page" });
    expect(r.ok, r.error).toBe(true);
    const parsed = JSON.parse(String(comps[0].config.menuItems)) as Array<Record<string, unknown>>;
    expect(parsed[1].linkType).toBe("page");
  });

  it("嵌套子项路径（1.children.0.label）也能改", () => {
    const nested = JSON.stringify([{ label: "产品", children: [{ label: "子项" }] }]);
    const { ctx: c2, comps: cs } = makeCtx({
      comps: [comp({ id: "c1", type: "nav", name: "导航栏", config: { menuItems: nested } })],
      defs: [NAV_DEF],
    });
    const r = run(c2, "component_field_set", { id: "c1", field: "menuItems", path: "0.children.0.label", value: "改过的子项" });
    expect(r.ok, r.error).toBe(true);
    const parsed = JSON.parse(String(cs[0].config.menuItems)) as Array<Record<string, unknown>>;
    expect((parsed[0].children as Array<Record<string, unknown>>)[0].label).toBe("改过的子项");
  });

  it("路径越界 ⇒ 报错且零副作用（不覆盖原值）", () => {
    const { ctx, comps } = navCtx();
    const before = comps[0].config.menuItems;
    const r = run(ctx, "component_field_set", { id: "c1", field: "menuItems", path: "9.href", value: "x" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("WC_CANVAS_BAD_ARGS");
    expect(comps[0].config.menuItems).toBe(before);
  });

  it("字段不存在 ⇒ 报错（提示先用 component_schema 看字段清单）", () => {
    const { ctx } = navCtx();
    const r = run(ctx, "component_field_set", { id: "c1", field: "noSuchField", path: "0.href", value: "x" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("component_schema");
  });

  it("虚拟字段键 ⇒ 报错并指出该写哪个真实键", () => {
    const VIRTUAL_DEF: OpsRegistryDef = {
      type: "bar",
      name: "柱状图",
      defaultConfig: { categories: [], values: [] },
      configSchema: [{ key: "multiSeries", label: "图表数据", type: "series-values", writes: ["categories", "values"], virtual: true }],
      configKeys: ["categories", "values"],
    };
    const { ctx } = makeCtx({
      comps: [comp({ id: "c1", type: "bar", name: "柱状图", config: {} })],
      defs: [VIRTUAL_DEF],
    });
    const r = run(ctx, "component_field_set", { id: "c1", field: "multiSeries", path: "0.label", value: "x" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("不是 config 键");
    expect(r.error).toContain("categories");
  });
});


// ───── 第十九轮：design_guide —— 设计规范速查（纯只读，规范 + 场景现状）─────
describe("canvas_ops 执行器 · design_guide（第十九轮）", () => {
  function guideCtx(views: Array<Record<string, unknown>>) {
    const base = makeCtx({});
    return {
      ...base.ctx,
      inspectViews: () => ({
        views: views as never,
        globals: { theme: null, apiConfig: {}, dataSources: [], canvasConfig: {}, activeBreakpoint: null },
      }),
    } as unknown as OpsCtx;
  }

  it("回包带七阶段流程（结构期/交互期/验收期分离）+ 画布统一宽规则 + 记忆机制", () => {
    const { ctx } = { ctx: guideCtx([]) };
    const r = run(ctx, "design_guide");
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    const workflow = d.workflow as string[];
    expect(workflow).toHaveLength(7);
    expect(workflow[0]).toContain("project.json");
    // 阶段② = 先读 referenceDir 源码全貌，IR 只是 DOM 骨架（第二十七轮 P0-1 纠偏）
    expect(workflow[1]).toContain("referenceDir");
    expect(workflow[1]).toContain("源码");
    expect(workflow[1]).toContain("localPath");
    expect(workflow[1]).toContain("骨架");
    // 阶段③ = 规划视图清单（先想清楚再动手）
    expect(workflow[2]).toContain("规划视图清单");
    // 阶段⑤结构期明确「不做联动」；阶段⑥才是联动/跳转
    expect(workflow[4]).toContain("不做联动");
    expect(workflow[5]).toContain("联动与跳转");
    // 阶段⑦ = 验收与修正回路
    expect(workflow[6]).toContain("验收与修正回路");
    // 施工细节：view_add 建视图、sourceRect 实测坐标、背景色取自参考项目、逐视图截图
    expect(workflow[2]).toContain("view_add");
    expect(workflow[3]).toContain("backgrounds");
    expect(workflow[4]).toContain("sourceRect");
    expect(workflow[6]).toContain("view_switch");
    // 每阶段完成判据
    expect(workflow[2]).toContain("完成判据");
    expect(workflow[4]).toContain("完成判据");
    const canvas = d.canvas as Record<string, unknown>;
    expect(String(canvas.widthRule)).toContain("1440");
    expect(String(canvas.widthRule)).toContain("全站统一");
    expect(String(canvas.heightRule)).toContain("自适应");
    expect((canvas.backgroundRecipes as unknown[])).toHaveLength(4);
    // 区块顺序规范：navbar 顶、footer 收底
    expect(String(canvas.blockOrder)).toContain("footer");
    expect(String(canvas.colorSource)).toContain("reverse_inspect.backgrounds");
    // 组合模式 / 图层组织 / 布局工序（阶段⑤方法）
    const comps = d.components as Record<string, unknown>;
    const patterns = comps.compositionPatterns as Array<Record<string, unknown>>;
    expect(patterns.length).toBeGreaterThanOrEqual(5);
    expect(patterns.some((x) => String(x.block).includes("导航")));
    expect(patterns.some((x) => String(x.block).includes("footer")));
    expect(String(comps.layering)).toContain("按区块建层");
    expect(String(comps.layoutSteps)).toContain("两步走");
    // 验收与修正回路映射表
    const review = d.review as Record<string, unknown>;
    const map = review.map as Array<Record<string, unknown>>;
    expect(map.length).toBeGreaterThanOrEqual(7);
    for (const key of ["颜色", "大小", "位置", "联动"]) {
      expect(map.some((x) => String(x.feedback).includes(key)));
    }
    const memory = d.memory as Record<string, unknown>;
    expect(String(memory.dir)).toContain("agent-memory");
    expect(String(memory.rule)).toContain("memory_write");
    expect(String(memory.rule)).toContain("绝不代写");
  });

  it("currentViews 带每视图画布事实（宽/高/背景类型），供对照增量设计", () => {
    const ctx = guideCtx([
      { id: "view_home", name: "Home", path: "/", active: true, components: [], canvasConfig: { width: 1440, height: 1671, background: { type: "solid", color: "#100c06" } } },
      { id: "view_en-about", name: "About", path: "/en/about", active: false, components: [], canvasConfig: { width: 768, height: 1798, background: "#0b0b12" } },
    ]);
    const r = run(ctx, "design_guide");
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    expect(d.currentViewCount).toBe(2);
    const facts = d.currentViews as Array<Record<string, unknown>>;
    expect(facts[0]).toMatchObject({ viewId: "view_home", canvasWidth: 1440, canvasHeight: 1671, backgroundType: "solid" });
    // 次视口退化画布（768）会如实暴露 —— agent 据 widthRule 自纠
    expect(facts[1]).toMatchObject({ viewId: "view_en-about", canvasWidth: 768, backgroundType: "solid" });
  });


  it("层级关系模型与操作优先级段（model）必须完整暴露（2026-11-19 视图收口配套）", () => {
    const base = makeCtx({});
    const r = run(base.ctx as unknown as OpsCtx, "design_guide");
    expect(r.ok).toBe(true);
    const d = r.data as Record<string, unknown>;
    const model = d.model as Record<string, string> | undefined;
    expect(model, "design_guide 缺 model 段").toBeTruthy();
    // 从属关系：场景 ⊃ 视图 ⊃ 画布+图层+组件；theme/api/datasource 场景级
    expect(model!.hierarchy).toContain("场景");
    expect(model!.hierarchy).toContain("视图");
    expect(model!.hierarchy).toContain("layerId");
    expect(model!.hierarchy).toContain("场景级");
    // 作用域三级 + 优先级链 + 覆盖裁决
    expect(model!.scoping).toContain("当前活动视图");
    expect(model!.writePriority).toContain("1440");
    expect(model!.conflict).toContain("responsiveOverrides");
    expect(model!.conflict).toContain("theme");
    // workflow 七阶段每阶段都点名了关键约束
    const wf = (d.workflow as unknown[]).map(String);
    expect(wf[4]).toContain("model.writePriority"); // 阶段⑤
  });
});


describe("gateConfig 值级校验（2026-11-19 · 与反推闸门共用 judgeFieldValue 口径）", () => {
  const GATE_DEF: OpsRegistryDef = {
    type: "gate-sample",
    name: "值闸门样例",
    defaultConfig: {},
    configSchema: [
      { key: "fontSize", label: "字号", type: "number", min: 10, max: 30 },
      { key: "bold", label: "加粗", type: "toggle" },
      { key: "color", label: "颜色", type: "color" },
      { key: "variant", label: "变体", type: "select", options: [{ value: "solid" }, { value: "outline" }] },
      { key: "path", label: "路径", type: "select", editable: true, options: [{ value: "a" }, { value: "b" }] },
    ],
  };

  it("合法值全部放行（含可解析数值串与枚举成员）", () => {
    const gate = gateConfig(
      { fontSize: 16, bold: false, color: "#ffaa00", variant: "solid", path: "anything" },
      GATE_DEF,
    );
    expect(gate.droppedKeys).toEqual([]);
    expect(gate.warnings).toEqual([]);
    expect(gate.accepted).toEqual({ fontSize: 16, bold: false, color: "#ffaa00", variant: "solid", path: "anything" });
  });

  it("number 写 abc / toggle 写字符串 → value-rejected 丢弃并记名（不再静默入库）", () => {
    const gate = gateConfig({ fontSize: "abc", bold: "true" }, GATE_DEF);
    const dropped = Object.fromEntries(gate.droppedKeys.map((d) => [d.key, d.reason]));
    expect(dropped.fontSize).toContain("value-rejected");
    expect(dropped.bold).toContain("value-rejected");
    expect(gate.accepted).toEqual({});
  });

  it("number 越界夹取进 [min,max] 并打 value-coerced 告警（与面板失焦行为一致）", () => {
    const gate = gateConfig({ fontSize: 99 }, GATE_DEF);
    expect(gate.accepted).toEqual({ fontSize: 30 });
    expect(gate.warnings).toEqual([
      expect.objectContaining({ code: "value-coerced" }),
    ]);
    expect(gate.warnings[0].detail).toContain("fontSize");
  });

  it("select 越出静态枚举丢弃；等值不同型归一为选项原值", () => {
    const gate = gateConfig({ variant: "dashed", fontSize: "16" }, GATE_DEF);
    expect(gate.droppedKeys.map((d) => d.key)).toEqual(["variant"]);
    expect(gate.accepted).toEqual({ fontSize: 16 });
  });

  it("editable select 是自由输入语义：越出候选放行；color 命名色/渐变放行、非法 hex 丢弃", () => {
    const ok = gateConfig({ path: "anything", color: "linear-gradient(90deg,#a,#b)" }, GATE_DEF);
    expect(ok.droppedKeys).toEqual([]);
    const bad = gateConfig({ color: "#zz" }, GATE_DEF);
    expect(bad.accepted).toEqual({});
    expect(bad.droppedKeys[0].reason).toContain("value-rejected");
  });

  it("复合字段（writes ≠ 单键）不做值裁决：值原样透传，宁漏报不误报", () => {
    const def: OpsRegistryDef = {
      type: "pair",
      name: "配对键",
      defaultConfig: {},
      // 真实宿主 realCtx.registryDef 会把复合配对键展开进 configKeys；此处模拟同一形态
      configKeys: ["a", "b"],
      configSchema: [{ key: "pairField", label: "配对", type: "number", writes: ["a", "b"] }],
    };
    const gate = gateConfig({ a: 1, b: "not-a-number" }, def);
    // 配对键不进 fieldByKey 逐键裁决（无逐键类型声明）—— 值原样透传、不审计
    expect(gate.accepted).toEqual({ a: 1, b: "not-a-number" });
    expect(gate.droppedKeys).toEqual([]);
    expect(gate.warnings).toEqual([]);
  });
});
