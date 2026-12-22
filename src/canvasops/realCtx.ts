/**
 * canvasops/realCtx —— **真编辑器**的 OpsCtx 适配层（第六十七轮 · 刀 69 从 host.tsx 提出）。
 *
 * 为什么要单独成文件（这不是"顺手重构"，是为了买一样东西）：
 * `buildCtx` 之前是 host.tsx 的私有函数，而 host.tsx 顶部为了回包通路 import 了
 * `@tauri-apps/api/{core,event,window}`。于是"**AI 的手**到底能不能用真注册表把一座站搭起来"
 * 这个问题在测试里无法回答 —— 历轮 executor.test.ts 全部跑在手写的 fake ctx + 两件假组件
 * （`TEXT_DEF` / `BARE_DEF`）上。两半各自的锁都在，中间那道接缝从来没人走过：
 *   - 反推管线（realRegistry.e2e.test.ts）用**真 157 组件注册表**，但止于 scene.draft JSON；
 *   - 画布执行器有 46 个动作，但只对着**假注册表**验证过。
 * 本文件把适配层与 Tauri 通路解绑（适配层本身一个 Tauri 符号都不用），于是同一条装配链
 * 可以在 vitest 里对**真 store + 真注册表**跑通；真机那一次点击仍然要用户在场，
 * 但它买的东西从"everything 未验证"缩小到"窗口通路未验证"。
 *
 * 铁律不变（照抄 host.tsx 原注释，一条不许松）：
 * - 写动作全部走 store **既有** action：`pushHistory` 让用户 Ctrl+Z 能撤、`markDirty` 让
 *   自动保存链路自然接管 —— 本模块因此**没有**第二条写库通路；
 * - 图层级联、defaultChildren 展开、zIndex 计算、断点响应式都在 store 里，自己实现一遍
 *   就是第二事实源；
 * - 本文件**不得** import 任何 `@tauri-apps/*`：这是它可脱 Tauri 驱动的唯一前提，
 *   有源码级测试锁着（见 __tests__/realRegistryOps.test.ts）。
 */
import i18n from "../core/i18n";
import { useEditorStore } from "../store/editorStore";
import { useSceneStore } from "../store/sceneStore";
import { componentRegistry } from "../editor/registry";
import { resolveComponentConfig } from "../editor/data/resolveComponentConfig";
import { buildStylePatch, buildTransformOverridePatch } from "../editor/utils/componentStyleWrite";
import { validateSnapshot } from "./snapshot";
import { buildCatalogEntry, type CatalogEntry } from "./registryCatalog";
import type { ConfigField, LayerNode, SceneComponent } from "../types/editor";
import type { EventBinding } from "../types/editor";
import { DEFAULT_EVENT_BY_SOURCE } from "../types/editor";
import type { CanvasConfig } from "../types/canvasConfig";
import type { SceneApiConfig, SceneTheme } from "../types/scene";
import { applySnapshotToStore, captureSnapshot } from "./restore";
import type { EditorFacts, FieldStateResult, OpsComponent, OpsCtx, OpsConfigField, OpsInspection, OpsLayer, OpsRegistryDef } from "./executor";
// Phase 8：全量自描述复用既有真源，绝不抄第二份定义。
import { serializeComponent } from "../editor/apiSpec";
import { FIELD_TYPE_DOCS } from "./registryCatalog";
import { HANDLED_FIELD_TYPES } from "../editor/panels/EditorPropertyPanel/fieldTypes";
import {
  BUILTIN_ACTIONS,
  DATA_DRIVEN_EVENTS,
  DEFAULT_EVENTS,
  FORM_INPUT_EVENTS,
  TREE_NODE_EVENTS,
  getEventsForComponent,
} from "../editor/utils/eventActionRegistry";
import { LINK_TYPE_LABELS } from "../editor/utils/menuItems";
import { configKeySurfaceOf, fieldWritesOf, isVirtualFieldKey } from "../editor/data/configKeySurface";
import {
  LINK_DATA_ATTRS,
  PARITY_CONTRACTS,
  PUBLISHED_INTERACTION_MODULES,
  UI_FEATURE_COVERAGE,
} from "./parityFacts";

export interface CanvasOpsHostProps {
  /** 当前打开的场景 id（null = 无场景，执行器据此回 WC_CANVAS_NO_SCENE） */
  sceneId: string | null;
  sceneName?: string;
  /** 关掉本宿主（联调用）：非编辑器窗口不要挂 */
  disabled?: boolean;
}

/** SceneComponent → 执行器视角（只暴露工具需要的字段，避免把 style/绑定细节灌进回包） */
function toOps(c: SceneComponent): OpsComponent {
  return {
    id: c.id,
    code: c.code,
    type: c.type,
    name: c.name,
    transform: {
      x: c.transform.x,
      y: c.transform.y,
      width: c.transform.width,
      height: c.transform.height,
      ...(typeof c.transform.rotation === "number" ? { rotation: c.transform.rotation } : {}),
    },
    layerId: c.layerId,
    parentId: c.parentId ?? null,
    children: c.children ?? [],
    visible: c.visible,
    locked: c.locked,
    zIndex: c.zIndex,
    config: c.config ?? {},
    resolvedConfig: resolveComponentConfig(c.type, c.config ?? {}),
    // 刀 93：件级样式/绑定/断点覆盖进执行器视野（读侧 brief() 与写侧闸门都要看它们）
    style: c.style,
    bindings: c.bindings as unknown as Record<string, unknown>[] | undefined,
    responsiveOverrides: c.responsiveOverrides as unknown as OpsComponent["responsiveOverrides"],
  };
}

/**
 * 组件目录：注册表在应用启动时一次性注册完毕、之后是静态的，
 * 所以做一次构建并缓存（157 个定义 × 键分类，每次请求重算纯属浪费）。
 * 注册表若有热更新需求，重置这个缓存即可 —— 这里不做失效逻辑是不想引入隐性陈旧。
 */
let catalogCache: CatalogEntry[] | null = null;
function registryCatalog(): CatalogEntry[] {
  if (catalogCache) return catalogCache;
  catalogCache = componentRegistry.getAll().map(buildCatalogEntry);
  return catalogCache;
}

/**
 * 展开后的可写 config 键表（层 1）按类型缓存 —— 与 catalogCache 同理：
 * 注册表在启动后是静态的，键表每次重算纯属浪费。
 */
const configKeyCache = new Map<string, string[]>();
function configKeysOf(def: NonNullable<ReturnType<typeof componentRegistry.get>>): string[] {
  const cached = configKeyCache.get(def.type);
  if (cached) return cached;
  const keys = configKeySurfaceOf(def.type, def.configSchema, def.defaultConfig).keys;
  configKeyCache.set(def.type, keys);
  return keys;
}

/**
 * Phase 9 · `hidden` 条件的运行时求值。
 *
 * 为什么不把 hidden 塞进静态契约：它是 TS 函数，序列化要么泄漏源码要么崩
 * （apiSpec.ts 的 FUNCTION_KEYS 明确剥离）。但外部 Agent 必须知道「这个键现在
 * 写了到底生效没有」，否则会拿到 ok:true 却看不到任何像素变化。
 * 解法：在编辑器进程内求值，只回结果。函数体不进回包；`requires` 只给从
 * 函数体里提取到的 config 键名，绝不给函数源码。
 */
/**
 * 从 hidden 函数源码里**动态读出形参名**。
 *
 * 为什么不能写死形参名：压缩构建（vite build / esbuild）会把
 * `(c) => !c.indicatorEnabled` 改写成 `(e) => !e.indicatorEnabled`，
 * 写死匹配 `c|cfg|config|v` 在生产包里必然失配 → `requires` 恒空，
 * 外部 Agent 拿不到"这个键依赖哪个开关键"这条关键信息。
 * 属性名（`indicatorEnabled`）不会被压缩，只有形参名会 —— 所以形参名必须读出来。
 */
function hiddenParamNames(src: string): string[] {
  const names: string[] = [];
  const push = (group: string | undefined) => {
    for (const part of (group ?? "").split(",")) {
      const n = part.trim().replace(/^\.\.\./, "").replace(/\s*=.*$/, "");
      if (/^[A-Za-z_$][\w$]*$/.test(n)) names.push(n);
    }
  };
  // 箭头函数：`(a, b) =>` / `a =>` / `async (a) =>`
  const arrow = /^\s*(?:async\s*)?(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s*=>/.exec(src);
  if (arrow) {
    push(arrow[1] ?? arrow[2]);
    return names;
  }
  // 普通函数：`function (a, b) {` / `function name(a, b) {`
  const fn = /^\s*(?:async\s*)?function(?:\s+[A-Za-z_$][\w$]*)?\s*\(([^)]*)\)/.exec(src);
  if (fn) push(fn[1]);
  return names;
}

/** 从 hidden 函数体里提取它依赖的 config 键名（不给函数体，只给键名）。 */
export function referencedConfigKeys(fn: (c: Record<string, unknown>) => boolean): string[] {
  let src = "";
  try { src = Function.prototype.toString.call(fn); } catch { return []; }
  const out = new Set<string>();
  // 首选：按**实际形参名**匹配（压缩构建下依然有效）
  const params = hiddenParamNames(src);
  if (params.length > 0) {
    const alt = params.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const dot = new RegExp(`\\b(?:${alt})\\.([A-Za-z_$][\\w$]*)`, "g");
    const bracket = new RegExp(`\\b(?:${alt})\\[\\s*['"]([^'"]+)['"]\\s*\\]`, "g");
    let m: RegExpExecArray | null;
    while ((m = dot.exec(src))) out.add(m[1]);
    while ((m = bracket.exec(src))) out.add(m[1]);
  }
  // 兜底：形参名读不出（解构参数 / 捕获外部变量）→ 退回常见别名
  if (out.size === 0) {
    const dot = /\b(?:c|cfg|config|v)\.([A-Za-z_$][\w$]*)/g;
    const bracket = /\b(?:c|cfg|config|v)\[\s*['"]([^'"]+)['"]\s*\]/g;
    let m: RegExpExecArray | null;
    while ((m = dot.exec(src))) out.add(m[1]);
    while ((m = bracket.exec(src))) out.add(m[1]);
  }
  return Array.from(out);
}

function fieldStateOf(type: string, config: Record<string, unknown>): FieldStateResult | undefined {
  const def = componentRegistry.get(type);
  if (!def) return undefined;
  // Same read-side resolver as panel/canvas/codegen: hidden conditions must be
  // evaluated against effective values, not against a sparse raw config.
  const merged = resolveComponentConfig(type, config);
  const inactiveKeys: string[] = [];
  const inactive: FieldStateResult["inactive"] = [];
  const unresolved: string[] = [];
  let conditionalFieldCount = 0;
  for (const f of def.configSchema ?? []) {
    const hidden = (f as { hidden?: (c: Record<string, unknown>) => boolean }).hidden;
    if (typeof hidden !== "function") continue;
    conditionalFieldCount += 1;
    let isHidden = false;
    try {
      isHidden = Boolean(hidden(merged));
    } catch (e) {
      unresolved.push(i18n.t(`canvasops:realCtx.t_1`, { p0: f.key, p1: e instanceof Error ? e.message : String(e) }));
      continue;
    }
    if (!isHidden) continue;
    const writes = fieldWritesOf(f);
    const keys = writes.length > 0 ? writes : [f.key];
    for (const k of keys) if (!inactiveKeys.includes(k)) inactiveKeys.push(k);
    const requires = referencedConfigKeys(hidden);
    inactive.push({ key: f.key, requires });
    // 诚实性：字段确实被屏蔽（这是确定事实），但依赖键名提不出时如实说明，不假装"无依赖"
    if (requires.length === 0) {
      unresolved.push(i18n.t(`canvasops:realCtx.t_2`, { p0: f.key }));
    }
  }
  const activeKeys = configKeysOf(def).filter((k) => !inactiveKeys.includes(k));
  return { type, config: merged, activeKeys, inactiveKeys, inactive, conditionalFieldCount, unresolved };
}

/**
 * ConfigField → 执行器视角（2026-11-20 递归化）：list-editor 的嵌套 itemFields
 * 完整透传（label/type/options/再嵌套），函数不序列化。此前只带 {key}，
 * site-footer 列×行 + 行级 icon 后外部 Agent 拿不到行级形态 —— component_schema
 * 回包必须能展开任意深度，与静态 component-api.json 的 facet 同口径。
 */
function opsConfigFieldOf(f: ConfigField, defaults?: Record<string, unknown>): OpsConfigField {
  const writes = fieldWritesOf(f);
  const virtual = isVirtualFieldKey(f, defaults);
  return {
    key: f.key,
    label: f.label,
    type: f.type,
    ...(writes.length > 0 && (writes.length > 1 || writes[0] !== f.key) ? { writes } : {}),
    ...(virtual ? { virtual: true } : {}),
    // 嵌套条目字段递归透传（不带 defaults —— 虚拟键判定是顶层 config 键语义，
    // 行级字段不套用；形态本身即外部 Agent 构造嵌套值所需的全部事实）。
    ...(Array.isArray(f.itemFields) && f.itemFields.length > 0
      ? { itemFields: f.itemFields.map((it) => opsConfigFieldOf(it as ConfigField)) }
      : {}),
    // 值级校验（2026-11-19）：select 静态候选 / 数值边界 / 自由输入语义位透传，
    // gateConfig 据此做 number/toggle/color/select 枚举裁决（judgeFieldValue 单一口径）。
    ...(f.type === "select" && Array.isArray(f.options) && f.options.length > 0
      ? { options: f.options.map((o) => ({ value: o.value, label: o.label })) }
      : {}),
    ...(typeof f.min === "number" ? { min: f.min } : {}),
    ...(typeof f.max === "number" ? { max: f.max } : {}),
    ...(f.editable ? { editable: true } : {}),
    ...(typeof f.dynamicOptions === "function" ? { dynamicOptions: true } : {}),
    // 树字段的写回形态（串 / 真数组 / 单根对象）—— 结构化路径写入要照它保持原形态
    ...(f.treeConfig
      ? {
          treeConfig: {
            labelKey: f.treeConfig.labelKey,
            childrenKey: f.treeConfig.childrenKey,
            emitParsed: f.treeConfig.emitParsed,
            singleRoot: f.treeConfig.singleRoot,
          },
        }
      : {}),
  };
}

function registryDef(type: string): OpsRegistryDef | undefined {
  const def = componentRegistry.get(type);
  if (!def) return undefined;
  const fields = def.configSchema ?? [];
  return {
    type: def.type,
    ...(typeof def.typeNo === "number" ? { typeNo: def.typeNo } : {}),
    name: def.name,
    defaultConfig: def.defaultConfig ?? {},
    configSchema: fields.map((f) => opsConfigFieldOf(f, def.defaultConfig)),
    // 层 1（2026-11-10）：展开后的可写键表 —— 含复合字段配对键与 chartMap* 硬编码键，
    // 不含虚拟字段键（面板不写、渲染器也不读 ⇒ 放行就是造假控件）。
    // 少了它，面板能写的那些键外部 Agent 写不进（闸门以 key-not-in-schema 丢弃）。
    configKeys: configKeysOf(def),
    // 2026-11-16 黑盒复检：embeddable 必须透传，否则运行期 component_schema /
    // component_catalog 会把所有容器都标成「不能嵌套」，与静态契约和真注册表漂移。
    capabilities: def.capabilities ?? null,
    // 后端依赖声明透传（siteMode=static 的 component_add 闸门真源）。
    // 不透传 = 执行器永远看到"纯前端组件"，static 站的拒收闸门就成了摆设。
    ...(def.backendRequirement ? { backendRequirement: def.backendRequirement } : {}),
  };
}

/**
 * LayerNode → 执行器视角（刀 47C 起被读写两侧共用：读=layer_tree，写=layer_* 的回读）。
 * 缺省字段按编辑器渲染语义补默认，不给 AI 看 undefined 让它猜形状。
 */
function layerToOps(l: LayerNode): OpsLayer {
  return {
    id: l.id,
    name: l.name,
    type: l.type,
    parentId: l.parentId ?? null,
    children: [...(l.children ?? [])],
    order: l.order ?? 0,
    visible: l.visible !== false,
    locked: l.locked === true,
    opacity: typeof l.opacity === "number" ? l.opacity : 1,
    ...(l.color ? { color: l.color } : {}),
    ...(l.isDefault ? { isDefault: true } : {}),
    ...(l.isBackground ? { isBackground: true } : {}),
  };
}

/** 每次调用现取 store.getState()：宿主不订阅，AI 改动画布不会让宿主自身重渲染 */
export function buildCtx(props: CanvasOpsHostProps): OpsCtx {
  const st = () => useEditorStore.getState();
  return {
    isReady: () => Boolean(props.sceneId),
    sceneMeta: () => {
      const s = st();
      return {
        sceneId: props.sceneId,
        sceneName: props.sceneName ?? null,
        activeViewId: s.activeViewId,
        views: (s.views ?? []).map((v) => ({
          id: v.id,
          name: v.name,
          path: v.path ?? null,
          active: v.id === s.activeViewId,
          componentCount: (v.components ?? []).length,
        })),
        canvasConfig: {
          width: s.canvasConfig?.width ?? null,
          height: s.canvasConfig?.height ?? null,
          fitMode: s.canvasConfig?.fitMode ?? null,
          background: s.canvasConfig?.background?.type === "solid"
            ? s.canvasConfig?.background?.color ?? null
            : s.canvasConfig?.background?.type ?? null,
          fontFamily: s.canvasConfig?.fontFamily ?? null,
        },
        activeBreakpoint: s.activeBreakpoint ?? null,
        themeOn: Boolean(s.theme),
        layerCount: (s.layers ?? []).length,
        apiBaseUrl: s.apiConfig?.baseUrl ?? null,
        dataSourceCount: (s.dataSources ?? []).length,
        eventBindingCount: (s.eventBindings ?? []).length,
      };
    },
    /**
     * 列视图组件。缺省 / 当前视图 → state.components（活动视图实时真源）；
     * 其他视图 → 切页回写在 v.components（与 inspectViews 同款分叉，两份都是真的）。
     * 这是消除"跨视图盲区"的读取口：外部 Agent 执行写入前，可先查看其他视图的实际内容。
     * 视图不存在返回 []（存在性校验由 executor 用 ctx.views() 负责）。
     */
    listComponents: (viewId?: string) => {
      const s = st();
      if (!viewId || viewId === s.activeViewId) return (s.components ?? []).map(toOps);
      const target = (s.views ?? []).find((v) => v.id === viewId);
      return target ? (target.components ?? []).map(toOps) : [];
    },
    getComponent: (id) => {
      const found = st().getComponent(id);
      if (found) return toOps(found);
      // id/code 双解析：外部 AI 报组件纯数字编号（用户在画布/属性/图层看到的 "3"）
      // 也能精确定位。优先精确 id，再按 code 匹配 —— component_get/update/remove 等
      // 所有走 ctx.getComponent 的 action 都因此同时接受编号。
      const needle = id.trim().toUpperCase();
      const byCode = (st().components ?? []).find((c) => c.code?.toUpperCase() === needle);
      return byCode ? toOps(byCode) : undefined;
    },
    // 刀 47C：活动视图的图层树原料。state.layers 就是活动视图的层（switchView 时从视图装载，
    // scene.ts:141），这里只做窄映射 —— 形状见 layerToOps。
    layers: () => (st().layers ?? []).map(layerToOps),
    registryGet: registryDef,
    fieldStateOf,
    addComponent: (type, opts) => {
      const created = st().addComponent(type, opts?.layerId, opts?.position, opts?.parentId);
      return created ? toOps(created) : null;
    },
    duplicateComponent: (id) => {
      const created = st().duplicateComponent(id);
      return created ? toOps(created) : null;
    },
    undo: () => st().undo(),
    redo: () => st().redo(),
    canUndo: () => st().canUndo(),
    canRedo: () => st().canRedo(),
    updateComponent: (id, patch) => {
      // 执行器的 patch 只会是这 4 个标量（transform 走 mergeTransform、config 走 mergeConfig）。
      // 这里逐字段挑出来传给 store：SceneComponent.transform 是含 scale 的完整形状，
      // 不能用 OpsComponent 的窄 transform 直接顶替，否则会写出缺 scale 的半成品几何。
      const narrow: Partial<SceneComponent> = {};
      if (typeof patch.name === "string") narrow.name = patch.name;
      if (typeof patch.visible === "boolean") narrow.visible = patch.visible;
      if (typeof patch.locked === "boolean") narrow.locked = patch.locked;
      if (typeof patch.zIndex === "number") narrow.zIndex = patch.zIndex;
      if (Object.keys(narrow).length > 0) st().updateComponent(id, narrow);
    },
    // component_reparent 专用手：落 store 原生 reparentComponent（原子一步：parentId +
    // layerId 继承 + 基线 x/y + 新旧父 children 双向维护，一次调用 = 一格撤销账）。
    // 坐标换算已由执行器算好，这里只忠实转交 —— 不在适配层抄第二份换算逻辑。
    reparentComponent: (payload) => {
      const s = st() as unknown as {
        reparentComponent?: (p: { id: string; parentId: string | null; layerId?: string | null; x: number; y: number }) => boolean;
      };
      // store 未实现（旧快照/异常态）时如实失败，不假装写成功
      if (typeof s.reparentComponent !== "function") return false;
      return s.reparentComponent(payload);
    },
    mergeConfig: (id, config) => st().updateComponentConfig(id, config),
    patchConfig: (id, patch) => st().updateComponentConfigPatch(id, patch),
    mergeTransform: (id, t, bp) => st().updateComponentTransform(id, t, bp),
    removeComponent: (id) => st().removeComponent(id),

    // —— 刀 93：件级样式与件级绑定（拍板项 ㉑ 第一段）——
    // 为什么单开两只手、不塞进上面那个 updateComponent：那只手刻意只认 4 枚标量，
    // 混进来就等于把"窄 patch"的护栏拆了。为什么能承诺"一次调用一格撤销账"：
    // store 的 updateComponent 是**先 pushHistory 再写**（components.ts:146-155），
    // 不像 transform/config 那两条先去抖后补栈（⑩⑪ 那两本账），所以 before 是真 before。
    patchComponentStyle: (id, bp, style) => {
      const found = st().getComponent(id);
      if (!found) return false;
      // 刀 94：分层写入语义抽到 editor/utils/componentStyleWrite（人手面板写同一层、同一半边，
      // 不再抄第二份）。desktop 写 style；tablet/mobile 只动覆盖里的 style 半边，
      // transform 半边原样保留（那是 ⑳ 的地盘）；两边都空 ⇒ 键整个删掉。
      st().updateComponent(id, buildStylePatch(found, bp, style));
      return true;
    },
    patchComponentBindings: (id, bindings) => {
      if (!st().getComponent(id)) return false;
      st().updateComponent(id, {
        bindings: bindings && bindings.length > 0
          ? (bindings as unknown as SceneComponent["bindings"])
          : undefined,
      });
      return true;
    },
    // P0-3：断点 transform 覆盖写入（与 patchComponentStyle 镜像，写 transform 半边、保留 style 半边）。
    // 一次调用 = 一格撤销账（走 store updateComponent，先 pushHistory 再写）。
    patchComponentTransformOverride: (id, bp, transform) => {
      const found = st().getComponent(id);
      if (!found) return false;
      st().updateComponent(id, buildTransformOverridePatch(found, bp, transform));
      return true;
    },

    // —— 刀 47A：画布与站点主题（同样只走 store 既有 action）——
    canvasConfig: () => ({ ...(st().canvasConfig as unknown as Record<string, unknown>) }),
    setCanvasConfig: (patch) => {
      // store 侧深合并 background/padding/metadata（config.ts:16-21），所以可以只传子块
      st().setCanvasConfig(patch as unknown as CanvasConfig);
    },
    theme: () => {
      const t = st().theme;
      return t ? (t as unknown as Record<string, unknown>) : null;
    },
    setSceneTheme: (theme) => st().setSceneTheme((theme ?? null) as unknown as SceneTheme | null),
    updateTheme: (patch) => {
      // 主题未开启时 store 会静默 no-op；执行器已保证只在有主题时走这条（gateTheme 的 patch 分支）
      st().updateTheme(patch as unknown as Partial<Record<keyof SceneTheme, Record<string, unknown>>>);
    },

    // —— 刀 47B：视图 / 全局 API / 数据源 ——
    views: () => {
      const s = st();
      return (s.views ?? []).map((v) => ({
        id: v.id,
        name: v.name,
        path: v.path ?? null,
        icon: v.icon ?? null,
        // 活动视图的实时组件在 state.components（v.components 要等切页才回写），这里取真的那份
        componentCount: v.id === s.activeViewId ? (s.components ?? []).length : (v.components ?? []).length,
        active: v.id === s.activeViewId,
      }));
    },
    /**
     * Phase 7：整站实时全貌。活动视图那份活的资产在 state.*，其余视图在
     * state.views[i]（切页时才互相回写），所以必须分叉取 —— 只读任意一边都会
     * 让外部智能体拿到过期快照，正是「残留没被分析出来」的根因。
     */
    inspectViews: (): OpsInspection => {
      const s = st();
      const toRec = (v: unknown): Record<string, unknown> =>
        v && typeof v === "object" ? { ...(v as Record<string, unknown>) } : {};
      const views = (s.views ?? []).map((v) => {
        const active = v.id === s.activeViewId;
        const comps: SceneComponent[] = active ? (s.components ?? []) : (v.components ?? []);
        const layers: LayerNode[] = active ? (s.layers ?? []) : (v.layers ?? []);
        const events = active ? (s.eventBindings ?? []) : (v.eventBindings ?? []);
        return {
          id: v.id,
          name: v.name,
          path: v.path ?? null,
          icon: v.icon ?? null,
          active,
          components: comps.map(toOps),
          layers: layers.map(layerToOps),
          eventBindings: events.map((b) => ({ ...b }) as unknown as Record<string, unknown>),
          canvasConfig: active
            ? toRec(s.canvasConfig)
            : (v.canvasConfig ? toRec(v.canvasConfig) : null),
          viewport: active
            ? toRec(s.viewport)
            : (v.viewport ? toRec(v.viewport) : null),
        };
      });
      return {
        views,
        globals: {
          theme: s.theme ? toRec(s.theme) : null,
          apiConfig: toRec(s.apiConfig),
          dataSources: (s.dataSources ?? []).map((d) => toRec(d)),
          eventDefinitions: (s.eventDefinitions ?? []).map((d) => toRec(d)),
          canvasConfig: toRec(s.canvasConfig),
          activeBreakpoint: s.activeBreakpoint ?? null,
          // 站点性质推断（api_get → inferSiteMode）要扫全局组件，缺了会漏判
          globalComponents: (s.globalComponents ?? []).map((c) => toRec(c)),
        },
      };
    },
    /**
     * Phase 8：把静态说明书里的全量定义搬到运行时 API 出口。
     * `serializeComponent` 已是「外部操控说明书」的单一真源（剥函数/代码加载器），
     * 这里只做组装，不再定义一遍 schema —— 两端口径因此不可能漂。
     */
    editorFacts: (): EditorFacts => ({
      components: componentRegistry.getAll().map(serializeComponent),
      fieldTypes: Object.entries(FIELD_TYPE_DOCS).map(([type, doc]) => ({
        type,
        ...doc,
        // fieldTypes.ts 的编译期守卫：面板 switch 是否真的有这个 case
        handled: (HANDLED_FIELD_TYPES as readonly string[]).includes(type),
      })),
      events: {
        interactionDefault: DEFAULT_EVENTS,
        dataDriven: DATA_DRIVEN_EVENTS,
        formInput: FORM_INPUT_EVENTS,
        treeNode: TREE_NODE_EVENTS,
        triggerSources: ["interaction", "data", "threshold", "timer", "state"],
        byComponentType: {
          note: i18n.t("canvasops:realCtx.note_3"),
          text: getEventsForComponent("text"),
          "form-button": getEventsForComponent("form-button"),
          "tree-checkbox": getEventsForComponent("tree-checkbox"),
        },
      },
      actions: BUILTIN_ACTIONS.map((a) => ({
        name: a.name,
        label: a.label,
        description: a.description ?? null,
        params: (a.paramsSchema ?? []).map((p) => ({
          key: p.key,
          label: p.label,
          type: p.type,
          required: p.required === true,
          ...(p.options ? { options: p.options.map((o) => o.value) } : {}),
        })),
      })),
      links: {
        types: Object.keys(LINK_TYPE_LABELS),
        labels: LINK_TYPE_LABELS,
        dataAttrs: LINK_DATA_ATTRS,
        note: i18n.t("canvasops:realCtx.note_4"),
      },
      coverage: UI_FEATURE_COVERAGE,
      parity: {
        publishedModules: PUBLISHED_INTERACTION_MODULES,
        contracts: PARITY_CONTRACTS,
        linkDataAttrs: LINK_DATA_ATTRS,
      },
      sources: {
        components: "src/editor/registry.ts -> src/editor/apiSpec.ts::serializeComponent",
        fieldTypes: "src/editor/panels/EditorPropertyPanel/fieldTypes.ts + src/canvasops/registryCatalog.ts::FIELD_TYPE_DOCS",
        events: "src/editor/utils/eventActionRegistry.ts",
        links: "src/editor/utils/menuItems.ts + src/codegen/components/layout/shared.ts + treeRuntime.ts",
        coverage: "src/canvasops/parityFacts.ts::UI_FEATURE_COVERAGE",
        parity: i18n.t("canvasops:realCtx.parity_5"),
      },
    }),
    addView: (name) => st().addView(name) || null,
    removeView: (viewId) => st().removeView(viewId),
    switchView: (viewId) => {
      const s = st();
      if (!(s.views ?? []).some((v) => v.id === viewId)) return false;
      s.switchView(viewId);
      return true;
    },
    renameView: (viewId, name) => st().renameView(viewId, name),
    setViewPath: (viewId, path) => st().setViewPath(viewId, path),
    apiConfig: () => ({ ...(st().apiConfig as unknown as Record<string, unknown>) }),
    setApiConfig: (patch) => st().setApiConfig(patch as unknown as SceneApiConfig),
    dataSources: () => (st().dataSources ?? []).map((d) => ({ ...d }) as unknown as Record<string, unknown>),
    addDataSource: (cfg) => {
      const created = st().addDataSource(cfg as unknown as Parameters<ReturnType<typeof useEditorStore.getState>["addDataSource"]>[0]);
      return created ? ({ ...created } as unknown as Record<string, unknown>) : null;
    },
    updateDataSource: (id, patch) => {
      const s = st();
      if (!(s.dataSources ?? []).some((d) => d.id === id)) return false;
      s.updateDataSource(id, patch as never);
      return true;
    },
    removeDataSource: (id) => {
      const s = st();
      if (!(s.dataSources ?? []).some((d) => d.id === id)) return false;
      s.removeDataSource(id);
      return true;
    },
    eventDefinitions: () => (st().eventDefinitions ?? []).map((d) => ({ ...d }) as unknown as Record<string, unknown>),
    addEventDefinition: (cfg) => {
      const created = st().addEventDefinition(
        cfg as unknown as Parameters<ReturnType<typeof useEditorStore.getState>["addEventDefinition"]>[0],
      );
      return created ? ({ ...created } as unknown as Record<string, unknown>) : null;
    },
    updateEventDefinition: (id, patch) => {
      const s = st();
      if (!(s.eventDefinitions ?? []).some((d) => d.id === id)) return false;
      s.updateEventDefinition(id, patch as never);
      return true;
    },
    removeEventDefinition: (id) => {
      const s = st();
      if (!(s.eventDefinitions ?? []).some((d) => d.id === id)) return false;
      s.removeEventDefinition(id);
      return true;
    },
    allEventBindings: () => {
      const s = st();
      const out: Array<{ viewId: string | null; viewName: string | null; binding: Record<string, unknown> }> = [];
      let activeSeen = false;
      for (const v of s.views ?? []) {
        const active = v.id === s.activeViewId;
        if (active) activeSeen = true;
        const list = active ? (s.eventBindings ?? []) : (v.eventBindings ?? []);
        for (const b of list) {
          out.push({
            viewId: v.id,
            viewName: v.name,
            binding: { ...b } as unknown as Record<string, unknown>,
          });
        }
      }
      // 兜底：视图表里没有活动视图（还没装载完）时，顶层活态绑定也必须计入，
      // 否则删定义前的引用检查会漏掉它。
      if (!activeSeen) {
        for (const b of s.eventBindings ?? []) {
          out.push({
            viewId: s.activeViewId ?? null,
            viewName: null,
            binding: { ...b } as unknown as Record<string, unknown>,
          });
        }
      }
      return out;
    },

    // —— 刀 48：批量事务的回滚基座（复用检查点取景器与回放器，不新造机制）——
    captureRaw: () => captureSnapshot(i18n.t("canvasops:realCtx.s_6")),
    rollback: (raw) => {
      const v = validateSnapshot(raw);
      // 解析不了就抛：plan 会把它升级成 WC_CANVAS_PLAN_ROLLBACK_FAILED 并让 AI 如实报给用户
      if (!v.ok) throw new Error(v.error);
      applySnapshotToStore(v.snapshot);
    },

    scenes: () => {
      const current = props.sceneId;
      return (useSceneStore.getState().scenes ?? []).map((sc) => ({
        id: sc.id,
        name: sc.name,
        status: sc.status ?? "draft",
        viewCount: (sc.views ?? []).length,
        componentCount: (sc.views ?? []).reduce((n, v) => n + ((v.components ?? []).length), 0) + (sc.globalComponents ?? []).length,
        boundSiteId: (sc.metadata?.boundSiteId as string | undefined) ?? null,
        localWorkdir: (sc.metadata?.localWorkDir as string | undefined) ?? null,
        active: sc.id === current,
      }));
    },

    catalog: registryCatalog,

    // —— 刀 50：事件绑定与组件 API ——
    eventBindings: () => (st().eventBindings ?? []).map((b) => ({ ...b }) as unknown as Record<string, unknown>),
    addEventBinding: (cfg) => {
      const id = `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      // 防御性补全：外部调用（Agent/执行器）可能缺 triggerSource / sourceEvent
      const triggerSource = (cfg.triggerSource as keyof typeof DEFAULT_EVENT_BY_SOURCE) ?? "interaction";
      const sourceEvent = (cfg.sourceEvent as string) ?? DEFAULT_EVENT_BY_SOURCE[triggerSource];
      st().addEventBinding({ id, triggerSource, sourceEvent, ...cfg } as unknown as EventBinding);
      const saved = (useEditorStore.getState().eventBindings ?? []).find((b) => b.id === id);
      return (saved ?? { id, triggerSource, sourceEvent, ...cfg }) as unknown as Record<string, unknown>;
    },
    updateEventBinding: (id, patch) => st().updateEventBinding(id, patch as unknown as Partial<EventBinding>),
    removeEventBinding: (id) => st().removeEventBinding(id),

    /* ── 刀 47D：图层写侧 ──
     * 与读侧同源（layerToOps），与用户点击同路（store 既有 action：入撤销栈、置脏、级联都在 store）。
     * 本文件因此**没有**第二条层级写入逻辑 —— 存在性判定返回 false 由执行器如实报错，
     * 这里绝不"看起来改成功了"。
     */
    addLayer: (kind, name, parentId) => {
      const created = kind === "group" ? st().addLayerGroup(name ?? undefined, parentId) : st().addLayer(name ?? undefined, parentId);
      return created ? layerToOps(created) : null;
    },
    // 分家防线（2026-12-22）：建层即激活的原语。落 editorStore.setActiveLayer（viewport.ts:59），
    // 与图层面板 handleAddLayer 的"新建即激活"同一条 store action，不进撤销栈。
    setActiveLayer: (layerId) => {
      st().setActiveLayer(layerId);
    },
    updateLayer: (id, patch) => {
      const s = st();
      if (!(s.layers ?? []).some((l) => l.id === id)) return false;
      s.updateLayer(id, patch as Partial<LayerNode>);
      return true;
    },
    moveLayer: (id, parentId, order) => {
      const s = st();
      if (!(s.layers ?? []).some((l) => l.id === id)) return false;
      s.moveLayerToParent(id, parentId, order);
      return true;
    },
    removeLayer: (id) => {
      const s = st();
      const found = (s.layers ?? []).find((l) => l.id === id);
      // store 对默认层是静默 return（layers.ts:53）：在这里判掉，执行器才能把"没删"说出口
      if (!found || found.isDefault) return false;
      s.removeLayer(id);
      return true;
    },
    moveComponentToLayer: (componentId, layerId) => {
      const comp = st().getComponent(componentId);
      if (!comp) return false;
      st().moveComponentToLayer(componentId, layerId);
      return true;
    },

    // 刀 64：批量几何的撤销边界。落的是 editorStore **既有** pushHistory（history.ts:65），
    // 承载层一字未动 —— 但因为 updateComponentTransform 是"先写后去抖 push"（components.ts:157-181），
    // 批次开始前必须由这里补拍一下，before 才是"对齐之前"的几何。代价与"要按两次 Ctrl+Z"
    // 全写在执行器回包的 undo-boundary 警告里，不藏。
    pushHistoryBoundary: (_reason: string) => {
      st().pushHistory("update");
    },
  };
}
