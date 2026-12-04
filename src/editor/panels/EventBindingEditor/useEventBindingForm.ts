import i18n from "../../../core/i18n";
import { useEffect, useMemo, useState } from "react";
import type { EventBinding, EventActionStep, SceneComponent } from "../../../types/editor";
import type { SceneEventDefinition } from "../../../types/scene";
import { useEditorStore } from "../../../store/editorStore";
import { useSceneVariableStore } from "../../../store/sceneVariableStore";
import {
  getEventsForComponent,
  getActionsForTarget,
  getAllActions,
  BUILTIN_ACTIONS,
  type ActionInfo,
} from "../../utils/eventActionRegistry";

// 动作按类别分组，避免平铺难选。组件动作归「组件动作」一组（P1-10 甲）—
// 它们只对特定组件类型成立，混进「交互」会让人以为任何组件都能绑。
const ACTION_CATEGORY: Record<string, string> = {
  navigateToScene: i18n.t("editor:useEventBindingForm.navigateToScene_1"), navigate: i18n.t("editor:useEventBindingForm.navigate_2"),
  highlight: i18n.t("editor:useEventBindingForm.highlight_3"), hide: i18n.t("editor:useEventBindingForm.hide_4"), show: i18n.t("editor:useEventBindingForm.show_5"), toggleVisible: i18n.t("editor:useEventBindingForm.toggleVisible_6"),
  setData: i18n.t("editor:useEventBindingForm.setData_7"), toggleData: i18n.t("editor:useEventBindingForm.toggleData_8"), setVariable: i18n.t("editor:useEventBindingForm.setVariable_9"), callApi: i18n.t("editor:useEventBindingForm.callApi_10"),
  switchView: i18n.t("editor:useEventBindingForm.switchView_11"), playSound: i18n.t("editor:useEventBindingForm.playSound_12"), openDialog: i18n.t("editor:useEventBindingForm.openDialog_13"), closeDialog: i18n.t("editor:useEventBindingForm.closeDialog_14"),
  showToast: i18n.t("editor:useEventBindingForm.showToast_15"), executeScript: i18n.t("editor:useEventBindingForm.executeScript_16"),
  openModal: i18n.t("editor:useEventBindingForm.openModal_17"), closeModal: i18n.t("editor:useEventBindingForm.closeModal_18"),
  openDrawer: i18n.t("editor:useEventBindingForm.openDrawer_19"), closeDrawer: i18n.t("editor:useEventBindingForm.closeDrawer_20"),
  switchTab: i18n.t("editor:useEventBindingForm.switchTab_21"),
};

export interface EventBindingForm {
  components: SceneComponent[];
  sourceComponent: SceneComponent | undefined;
  sourceComp: SceneComponent | undefined;
  sourceCompApi: { url: string; method: string; interval: number } | null;
  events: ReturnType<typeof getEventsForComponent>;
  targetComponent: SceneComponent | undefined;
  allActions: ActionInfo[];
  groupedActions: [string, ActionInfo[]][];
  currentActionDef: ActionInfo | undefined;
  apiTargetComponents: SceneComponent[];
  sceneVarNames: string[];

  /** 站点级事件定义（先定义、再绑定） */
  definitions: SceneEventDefinition[];
  definitionId: string;
  setDefinitionId: (v: string) => void;
  /** 选定义后把定义里的触发/动作默认值带进表单（不覆盖已手填？这里按"选中即带入"处理） */
  applyDefinition: (id: string) => void;

  sourceEvent: string;
  setSourceEvent: (v: string) => void;
  targetComponentId: string;
  setTargetComponentId: (v: string) => void;
  targetAction: string;
  setTargetAction: (v: string) => void;
  params: Record<string, unknown>;
  setParams: (v: Record<string, unknown>) => void;
  condition: string;
  setCondition: (v: string) => void;
  triggerSource: string;
  setTriggerSource: (v: string) => void;
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  throttle: string;
  setThrottle: (v: string) => void;
  debounce: string;
  setDebounce: (v: string) => void;
  actionType: "target" | "callApi" | "sequence";
  setActionType: (v: "target" | "callApi" | "sequence") => void;
  steps: EventActionStep[];
  setSteps: (v: EventActionStep[]) => void;
  apiUrl: string;
  setApiUrl: (v: string) => void;
  apiMethod: string;
  setApiMethod: (v: string) => void;
  apiAuth: boolean;
  setApiAuth: (v: boolean) => void;
  apiBody: string;
  setApiBody: (v: string) => void;
  bindCompApi: boolean;
  setBindCompApi: (v: boolean) => void;
  /** 接口定义引用（空 = 不引用）：callApi 地址取 API Tab「接口定义」，随定义活引用刷新 */
  apiDataSourceId: string;
  setApiDataSourceId: (v: string) => void;
  apiHeadersText: string;
  setApiHeadersText: (v: string) => void;
  apiResponsePath: string;
  setApiResponsePath: (v: string) => void;
  apiWriteVar: string;
  setApiWriteVar: (v: string) => void;
  /** 写入变量的持久化区（""=不持久化 | localStorage | sessionStorage；发布端启动回种 + 跨标签页广播） */
  apiVarPersist: string;
  setApiVarPersist: (v: string) => void;
  apiRefreshSources: string[];
  setApiRefreshSources: (v: string[]) => void;

  handleSave: () => void;
  isValid: boolean;
}

/** 事件绑定编辑表单的状态与业务逻辑（供 EventBindingEditor 及其分区组件共用）。 */
export function useEventBindingForm(
  binding: EventBinding,
  onSave: (binding: EventBinding) => void,
): EventBindingForm {
  const components = useEditorStore((s) => s.components);
  const eventDefinitions = useEditorStore((s) => s.eventDefinitions);
  const sourceComponent = components.find((c) => c.id === binding.sourceComponentId);

  const [definitionId, setDefinitionId] = useState<string>(binding.definitionId ?? "");
  const [sourceEvent, setSourceEvent] = useState<string>(binding.sourceEvent);
  const [targetComponentId, setTargetComponentId] = useState<string>(binding.targetComponentId);
  const [targetAction, setTargetAction] = useState<string>(binding.targetAction);
  const [params, setParams] = useState<Record<string, unknown>>(binding.params ?? {});
  const [condition, setCondition] = useState<string>(binding.condition ?? "");
  const [triggerSource, setTriggerSource] = useState<string>(binding.triggerSource ?? 'interaction');
  const [enabled, setEnabled] = useState<boolean>(binding.enabled !== false);
  const [throttle, setThrottle] = useState<string>(binding.throttle ? String(binding.throttle) : '');
  const [debounce, setDebounce] = useState<string>(binding.debounce ? String(binding.debounce) : '');

  // 动作类型：目标组件动作 / 调用接口 / 动作序列（A3）
  const isCallApi = binding.targetAction === "callApi";
  const [actionType, setActionType] = useState<"target" | "callApi" | "sequence">(
    binding.actions && binding.actions.length > 0 ? "sequence" : isCallApi ? "callApi" : "target"
  );
  const [steps, setSteps] = useState<EventActionStep[]>(binding.actions ?? []);
  const [apiUrl, setApiUrl] = useState<string>((binding.params?.url as string) ?? "");
  const [apiMethod, setApiMethod] = useState<string>(String(binding.params?.method ?? "GET"));
  const [apiAuth, setApiAuth] = useState<boolean>((binding.params?.authEnabled as boolean) ?? false);
  const [apiBody, setApiBody] = useState<string>((binding.params?.body as string) ?? "");
  // 是否绑定"事件源组件的接口"（true 时接口地址/方式跟随源组件配置）
  const [bindCompApi, setBindCompApi] = useState<boolean>(Boolean(binding.params?.boundCompApi));
  // 接口定义引用（与 boundCompApi 互斥）：dataSourceId 优先级高于手填 url/method
  const [apiDataSourceId, setApiDataSourceId] = useState<string>(String(binding.params?.dataSourceId ?? ""));

  // ── callApi 请求定义扩展 ──
  // headers：以 "key: value" 多行文本暂存
  const [apiHeadersText, setApiHeadersText] = useState<string>(() => {
    const h = binding.params?.headers;
    if (h && typeof h === "object") {
      return Object.entries(h as Record<string, string>)
        .map(([k, v]) => `${k}: ${v}`)
        .join("\n");
    }
    return "";
  });
  const [apiResponsePath, setApiResponsePath] = useState<string>(String(binding.params?.responsePath ?? ""));
  const [apiWriteVar, setApiWriteVar] = useState<string>(String(binding.params?.onSuccessWriteVar ?? ""));
  const [apiVarPersist, setApiVarPersist] = useState<string>(String(binding.params?.onSuccessVarPersist ?? ""));
  const [apiRefreshSources, setApiRefreshSources] = useState<string[]>(
    Array.isArray(binding.params?.refreshSourceIds) ? (binding.params?.refreshSourceIds as string[]) : []
  );

  // 场景变量列表（供"成功写入变量"下拉 + 新建）
  const [sceneVarNames, setSceneVarNames] = useState<string[]>([]);
  useEffect(() => {
    const refresh = () => setSceneVarNames(Object.keys(useSceneVariableStore.getState().variables));
    refresh();
    const unsub = useSceneVariableStore.subscribe(() => refresh());
    return unsub;
  }, []);

  // 可被刷新重拉的 API 组件（dataMode === 'api'），用于"成功后刷新组件接口"多选
  const apiTargetComponents = useMemo(
    () => components.filter((c) => (c.config?.dataMode ?? "static") === "api"),
    [components]
  );

  // 事件源组件及其接口配置（作为 callApi 绑定的来源）
  const sourceComp = components.find((c) => c.id === binding.sourceComponentId);
  const sourceCompApi = useMemo(() => {
    if (!sourceComp) return null;
    const cfg = sourceComp.config ?? {};
    const dm = (cfg.dataMode ?? "static") === "api";
    const url = String(cfg.apiUrl ?? "");
    if (!dm || !url) return null;
    return { url: url.trim(), method: String(cfg.apiMethod ?? "GET"), interval: Number(cfg.apiInterval ?? 0) };
  }, [sourceComp]);

  const events = useMemo(
    () => getEventsForComponent(sourceComponent?.type, triggerSource),
    [sourceComponent?.type, triggerSource]
  );

  const targetComponent = components.find((c) => c.id === targetComponentId);

  const actions = useMemo(
    () => getActionsForTarget(targetComponent?.type),
    [targetComponent?.type]
  );

  // A3：序列步动作查找 —— 每步各有自己的目标组件，所以这里给**完整词表**
  // （内置 + 全部组件动作）；类型是否匹配由写侧闸门逐步裁决（doc 与闸门同源）。
  const allActions = useMemo(() => getAllActions(), []);

  const currentActionDef: ActionInfo | undefined = actions.find((a) => a.name === targetAction);

  const groupedActions = useMemo(() => {
    const map = new Map<string, ActionInfo[]>();
    actions.forEach((a) => {
      const cat = ACTION_CATEGORY[a.name] ?? i18n.t("editor:useEventBindingForm.s_22");
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(a);
    });
    return Array.from(map.entries());
  }, [actions]);

  /** 选中定义 → 把定义里的触发/动作/参数作为表单初始值带入（绑定侧仍可再改） */
  const applyDefinition = (id: string) => {
    setDefinitionId(id);
    if (!id) return;
    const def = eventDefinitions.find((d) => d.id === id);
    if (!def) return;
    if (def.triggerSource) setTriggerSource(def.triggerSource);
    if (def.sourceEvent) setSourceEvent(def.sourceEvent);
    if (def.targetComponentId) setTargetComponentId(def.targetComponentId);
    if (def.targetAction) setTargetAction(def.targetAction);
    if (def.params) setParams({ ...def.params });
    if (def.condition !== undefined) setCondition(def.condition);
    if (def.throttle !== undefined) setThrottle(String(def.throttle));
    if (def.debounce !== undefined) setDebounce(String(def.debounce));
  };

  const handleSave = () => {
    if (actionType === "sequence") {
      if (!sourceEvent) return;
      // A3：清洗序列（json 字段字符串 → 对象；丢弃未完成的步骤）
      const clean = steps
        .filter((s) => s.targetComponentId && s.targetAction)
        .map((s) => {
          const def = BUILTIN_ACTIONS.find((a) => a.name === s.targetAction);
          const out: Record<string, unknown> = { ...(s.params ?? {}) };
          (def?.paramsSchema ?? []).forEach((f) => {
            if (f.type === "json" && typeof out[f.key] === "string") {
              const t = (out[f.key] as string).trim();
              if (t) {
                try { out[f.key] = JSON.parse(t); } catch { /* 保留原字符串 */ }
              } else {
                delete out[f.key];
              }
            }
          });
          return {
            targetComponentId: s.targetComponentId,
            targetAction: s.targetAction,
            params: Object.keys(out).length > 0 ? out : undefined,
          };
        });
      if (clean.length === 0) return;
      onSave({
        ...binding,
        definitionId: definitionId || undefined,
        sourceEvent,
        actions: clean,
        condition: condition.trim() || undefined,
        triggerSource: triggerSource as 'interaction' | 'data' | 'threshold' | 'timer' | 'state',
        enabled,
        throttle: throttle ? parseInt(throttle, 10) : undefined,
        debounce: debounce ? parseInt(debounce, 10) : undefined,
      });
      return;
    }
    if (actionType === "callApi") {
      if (!sourceEvent) return;
      // 三种请求来源互斥（boundCompApi / dataSourceId / 手填 url）：绑定组件接口时引用残留不落参，
      // 否则运行时引用优先级更高，会让"绑定本组件接口"静默失效
      const useDef = !bindCompApi && Boolean(apiDataSourceId);
      if (bindCompApi && !sourceCompApi) return;
      const finalUrl = bindCompApi ? (sourceCompApi?.url ?? "") : apiUrl.trim();
      if (!finalUrl && !useDef) return;
      let bodyVal: unknown = apiBody.trim() ? apiBody.trim() : undefined;
      if (bodyVal) {
        try { bodyVal = JSON.parse(apiBody); } catch { /* 保留原文当字符串 */ }
      }
      const finalMethod = bindCompApi ? (sourceCompApi?.method ?? "GET") : apiMethod;
      // 引用接口定义：只存引用 id（url/method 运行时随定义解析，编辑器与发布端同一优先级）；
      // 自定义/绑定组件：存实体地址（既有行为，向后兼容）
      const p: Record<string, unknown> = useDef
        ? { __kind: "callApi", dataSourceId: apiDataSourceId }
        : { __kind: "callApi", url: finalUrl, method: finalMethod };
      if (bindCompApi) p.boundCompApi = true;
      if (bodyVal !== undefined) p.body = bodyVal;
      if (apiAuth) p.authEnabled = true;
      // ── 请求定义扩展（headers / 响应路径 / 落地）──
      const parsedHeaders: Record<string, string> = {};
      apiHeadersText.split("\n").forEach((line) => {
        const idx = line.indexOf(":");
        if (idx > 0) {
          const k = line.slice(0, idx).trim();
          const v = line.slice(idx + 1).trim();
          if (k) parsedHeaders[k] = v;
        }
      });
      if (Object.keys(parsedHeaders).length > 0) p.headers = parsedHeaders;
      if (apiResponsePath.trim()) p.responsePath = apiResponsePath.trim();
      if (apiWriteVar.trim()) p.onSuccessWriteVar = apiWriteVar.trim();
      // 变量持久化：仅显式选择存储区时落参（发布端据此写穿透 + 启动回种）
      if (apiWriteVar.trim() && (apiVarPersist === "localStorage" || apiVarPersist === "sessionStorage")) {
        p.onSuccessVarPersist = apiVarPersist;
      }
      if (apiRefreshSources.length > 0) p.refreshSourceIds = apiRefreshSources;
      onSave({
        ...binding,
        definitionId: definitionId || undefined,
        sourceEvent,
        targetAction: "callApi",
        targetComponentId: "",
        params: p,
        condition: condition.trim() || undefined,
        triggerSource: triggerSource as 'interaction' | 'data' | 'threshold' | 'timer' | 'state',
        enabled,
        throttle: throttle ? parseInt(throttle, 10) : undefined,
        debounce: debounce ? parseInt(debounce, 10) : undefined,
      });
      return;
    }
    if (!sourceEvent || !targetComponentId || !targetAction) return;
    onSave({
      ...binding,
      definitionId: definitionId || undefined,
      sourceEvent,
      targetComponentId,
      targetAction,
      params: Object.keys(params).length > 0 ? params : undefined,
      actions: undefined, // 切回单动作时清空序列
      condition: condition.trim() || undefined,
      triggerSource: triggerSource as 'interaction' | 'data' | 'threshold' | 'timer' | 'state',
      enabled,
      throttle: throttle ? parseInt(throttle, 10) : undefined,
      debounce: debounce ? parseInt(debounce, 10) : undefined,
    });
  };

  const validStepCount = steps.filter((s) => s.targetComponentId && s.targetAction).length;
  const isValid = actionType === "callApi"
    ? Boolean(sourceEvent && (bindCompApi ? !!sourceCompApi : apiDataSourceId ? true : apiUrl.trim()))
    : actionType === "sequence"
      ? Boolean(sourceEvent && validStepCount > 0)
      : Boolean(sourceEvent && targetComponentId && targetAction);

  return {
    components,
    sourceComponent,
    sourceComp,
    sourceCompApi,
    events,
    targetComponent,
    allActions,
    groupedActions,
    currentActionDef,
    apiTargetComponents,
    sceneVarNames,
    definitions: eventDefinitions,
    definitionId, setDefinitionId, applyDefinition,
    sourceEvent, setSourceEvent,
    targetComponentId, setTargetComponentId,
    targetAction, setTargetAction,
    params, setParams,
    condition, setCondition,
    triggerSource, setTriggerSource,
    enabled, setEnabled,
    throttle, setThrottle,
    debounce, setDebounce,
    actionType, setActionType,
    steps, setSteps,
    apiUrl, setApiUrl,
    apiMethod, setApiMethod,
    apiAuth, setApiAuth,
    apiBody, setApiBody,
    bindCompApi, setBindCompApi,
    apiDataSourceId, setApiDataSourceId,
    apiHeadersText, setApiHeadersText,
    apiResponsePath, setApiResponsePath,
    apiWriteVar, setApiWriteVar,
    apiVarPersist, setApiVarPersist,
    apiRefreshSources, setApiRefreshSources,
    handleSave,
    isValid,
  };
}