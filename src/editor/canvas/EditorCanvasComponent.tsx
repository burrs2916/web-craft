import i18n from "../../core/i18n";
import Box from "@mui/material/Box";
import { useCallback, useRef, useState, useEffect, memo, useMemo } from "react";
import Moveable from "react-moveable";
import type { SceneComponent, ComponentRendererProps, EventBinding } from "../../types/editor";
import { getEffectiveTransform } from "../../types/editor";
import { resolveInteractivity } from "../utils/resolveInteractivity";
import { componentCanvasStyle } from "../utils/componentCanvasStyle";
import { useEditorStore } from "../../store/editorStore";
import { componentRegistry } from "../registry";
import { rendererCache } from "../plugins/PluginLoader";
import { FallbackRenderer } from "../renderers/FallbackRenderer";
import { ComponentFrame } from "../renderers/ComponentFrame";
import { EditorContextMenu } from "../components/EditorContextMenu";
import { useComponentDataBinding } from "../hooks/useComponentDataBinding";
import { useSpatialRendererContext } from "../hooks/useSpatialRendererContext";
import { useEventDispatcher } from "../context/SceneEditorContext";
import { setDragInfo } from "../utils/alignmentGuides";
import { DataModeHint } from "../components/DataModeHint";
import { describeDataMode } from "../data/apiMode";
import { boundSourceFromList } from "../data/boundData";
import { dataSourceIdOf } from "../../shared/dataSourceId";
import { isStickyFooter } from "../renderers/siteFooterShared";
import { computeContentBottom } from "../utils/contentBounds";
import { resolveComponentConfig } from "../data/resolveComponentConfig";

interface EditorCanvasComponentProps {
  component: SceneComponent;
  layerLocked: boolean;
  isCanvasDragOver: boolean;
  previewMode: boolean;
  eventBindings?: EventBinding[];
  onSelect: (id: string, multi?: boolean) => void;
  onHover: (id: string | null) => void;
  childComponents: SceneComponent[];
  childrenMap: Map<string, SceneComponent[]>;
  /** 路线 C：父容器布局方式。grid = 父是 layout:"grid" 容器，子件按 CSS grid 流式排布
   * （position:relative，不套绝对 transform）；absolute = 默认绝对定位（既有行为）。 */
  parentLayout?: "absolute" | "grid";
}

export const EditorCanvasComponent = memo(function EditorCanvasComponent({
  component,
  layerLocked,
  isCanvasDragOver,
  previewMode,
  eventBindings,
  onSelect,
  onHover,
  childComponents,
  childrenMap,
  parentLayout = "absolute",
}: EditorCanvasComponentProps) {
  // 路线 C：若父容器是 layout:"grid"，本件作为栅格单元流式排布（不绝对定位）。
  const flowLayout = parentLayout === "grid";

  // 路线 C：本件若是 layout:"grid" 容器 ⇒ 子件走 CSS grid 流式（与发布端同形），
  // 并把 parentLayout="grid" 传给子件 ⇒ 子件外层改用 position:relative 填满栅格单元。
  const cfg = component.config as Record<string, unknown>;
  const isGridContainer = component.type === "container" && cfg.layout === "grid";
  const gridTemplateColumns = isGridContainer
    ? `repeat(auto-fit, minmax(${Math.max(20, Number(cfg.gridMinColWidth ?? 240))}px, 1fr))`
    : "";
  const gridAutoRows = isGridContainer ? `${Math.max(20, Number(cfg.gridRowHeight ?? 200))}px` : "";
  const gridGap = isGridContainer ? `${Math.max(0, Number(cfg.gridGap ?? 16))}px` : "";
  const gridPaddingX = isGridContainer ? Number(cfg.paddingX ?? 0) : 0;
  const gridPaddingY = isGridContainer ? Number(cfg.paddingY ?? 0) : 0;
  const updateComponentConfig = useEditorStore((s) => s.updateComponentConfig);
  const selectTreeNode = useEditorStore((s) => s.selectTreeNode);
  const updateComponentTransform = useEditorStore((s) => s.updateComponentTransform);
  const activeBreakpoint = useEditorStore((s) => s.activeBreakpoint);
  const zoom = useEditorStore((s) => s.zoom);
  const isSelectedFromStore = useEditorStore((s) => s.selection.selectedIds.includes(component.id));
  const isHoveredFromStore = useEditorStore((s) => s.selection.hoveredId === component.id);
  const isSelected = !previewMode && isSelectedFromStore;
  const isHovered = !previewMode && isHoveredFromStore;

  // ─── 数据源可达性提示（P0-1）───
  // 组件配了「接口读取」却够不着（没地址/绑了空壳源）时，旧行为是静默按静态渲染，
  // 用户在画布上零感知。这里把 describeDataMode（与属性栏 diagnose 同一口径）的提示
  // 铺到**每个**数据型组件的设计盒下方 —— 包裹层统一渲染，树 15 变体/列表/表格/
  // 指标全覆盖，不逐渲染器接线（逐个接必漏，漏一个就是「配了没提示」）。
  // 静态模式 describeDataMode 返回 null → 不渲染；预览态不渲染（保持发布观感）。
  const dataSources = useEditorStore((s) => s.dataSources);
  const dataHint = useMemo(() => {
    const cfg = component.config as Record<string, unknown>;
    const dsId = dataSourceIdOf(cfg);
    const boundSource = dsId ? boundSourceFromList(dataSources, dsId) : undefined;
    return describeDataMode(cfg, boundSource);
  }, [component.config, dataSources]);

  useComponentDataBinding(component.id);

  const definition = componentRegistry.get(component.type);
  // Canvas must read the same effective config as panel / codegen / Agent API.
  // Raw config stays untouched; this is the read-side resolved view only.
  const resolvedConfig = useMemo(
    () => resolveComponentConfig(component.type, component.config),
    [component.type, component.config],
  );

  const { isInteractive } = useMemo(
    () => resolveInteractivity(component.id, eventBindings ?? []),
    [component.id, eventBindings],
  );
  const effectiveInteractive = isInteractive || !!definition?.requiresInteraction;

  const spatialContext = useSpatialRendererContext(component.config.crs as import("../../types/spatial").CRSType | undefined);

  const handleConfigChange = useCallback(
    (key: string, value: unknown) => {
      updateComponentConfig(component.id, { [key]: value });
    },
    [component.id, updateComponentConfig],
  );

  const targetRef = useRef<HTMLDivElement>(null);
  const moveableRef = useRef<Moveable>(null);
  const [contextMenu, setContextMenu] = useState<{ mouseX: number; mouseY: number } | null>(null);
  // frame 状态：Moveable 的本地镜像，拖拽/缩放过程中先更新本地，结束时提交 store
  const [frame, setFrame] = useState({
    translate: [component.transform.x, component.transform.y] as [number, number],
    size: [component.transform.width, component.transform.height] as [number, number],
  });
  // 拖拽/缩放过程同步写入的镜像，避免 onDragEnd/onResizeEnd 读到 React 异步滞后一帧的闭包值
  const frameRef = useRef({
    translate: [component.transform.x, component.transform.y] as [number, number],
    size: [component.transform.width, component.transform.height] as [number, number],
  });

  const { x, y, width, height, rotation } = getEffectiveTransform(component, activeBreakpoint);
  // 贴底页脚：流式排在内容之后（2026-11-17），不再覆盖式贴底。
  // 锚点 = max(画布设计高, 其它内容底)（computeContentBottom 已排除贴底件），
  // footer top = 锚点 → 与发布端「footer 顶 = max(内容底, 一屏)」同尺。
  const stickyFooter = !flowLayout && isStickyFooter(component);
  const stickyAnchorY = useMemo(() => {
    if (!stickyFooter) return 0;
    const siblings = useEditorStore.getState().components;
    const contentBottom = computeContentBottom(siblings, activeBreakpoint);
    return Math.max(useEditorStore.getState().canvasConfig.height, contentBottom);
  }, [stickyFooter, component.id, activeBreakpoint]);
  const isLocked = layerLocked || component.locked;
  const showBorder = isSelected || isHovered;
  // isInteractable：综合判断组件是否可被 Moveable 操作
  const isInteractable = !isLocked && isSelected && !isCanvasDragOver;

  const eventDispatcher = useEventDispatcher();

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onSelect(component.id, e.shiftKey);
      // Alt+点击 = 编辑态事件试跑（P0-2）：不切预览就能验证「事件」tab 绑的组件级
      // onClick，与预览态 handlePreviewClick 同口径补派发。
      // ⚠️ 刻意不按 effectiveInteractive 设闸 —— 试跑模式下「点了没反应」本身就是
      // 要查看的信息（无绑定/被节流/条件不满足），交由画布执行反馈浮层呈现。
      if (e.altKey) {
        eventDispatcher?.emitComponentEvent(component.id, "onClick", {
          componentId: component.id,
          type: "click",
          screenX: e.clientX,
          screenY: e.clientY,
        });
      }
    },
    [component.id, onSelect, eventDispatcher],
  );

  // ─── 树节点联动（画布 → 属性面板） ───
  // 捕获阶段拦截：点在带 data-node-path 的元素上 = 点了树组件的某个节点。
  // 编辑态阻断后续传播（renderer onClick 的跳转/事件派发 + 组件级 handleClick），
  // 改为「选中组件 + 记录节点路径」，属性面板的树编辑器据此定位/展开/高亮该节点。
  // 预览态直接放行 —— 预览里节点的行为（跳转等）与发布端保持一致。
  // ⚠️ Alt+点击同样放行（P0-2 事件试跑）：renderer 的 fireNodeAction 会派发
  // node-click 源事件，「事件」tab 里绑的节点动作不切预览即可验证。
  // ⚠️ 带自身富交互的树变体（tree-editable 的行内输入等）加 data-node-path 前先想清楚，
  //    一旦标记该属性，编辑态点击就会被这里接管。
  const handleNodeClickCapture = useCallback(
    (e: React.MouseEvent) => {
      if (previewMode || e.altKey) return;
      const nodeEl = (e.target as HTMLElement).closest?.("[data-node-path]");
      if (!nodeEl) return;
      const path = nodeEl.getAttribute("data-node-path");
      if (!path) return;
      e.preventDefault();
      e.stopPropagation();
      onSelect(component.id);
      selectTreeNode(component.id, path);
    },
    [previewMode, component.id, onSelect, selectTreeNode],
  );

  const handlePreviewClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (eventDispatcher) {
        eventDispatcher.emitComponentEvent(component.id, "onClick", {
          componentId: component.id,
          type: "click",
          screenX: e.clientX,
          screenY: e.clientY,
        });
      }
    },
    [component.id, eventDispatcher],
  );

  const handlePreviewDblClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (eventDispatcher) {
        eventDispatcher.emitComponentEvent(component.id, "onDblClick", {
          componentId: component.id,
          type: "dblclick",
          screenX: e.clientX,
          screenY: e.clientY,
        });
      }
    },
    [component.id, eventDispatcher],
  );

  // 编辑态 Alt+双击 = 试跑 onDblClick（与预览态 handlePreviewDblClick 同口径）
  const handleEditDblClick = useCallback(
    (e: React.MouseEvent) => {
      if (!e.altKey) return;
      eventDispatcher?.emitComponentEvent(component.id, "onDblClick", {
        componentId: component.id,
        type: "dblclick",
        screenX: e.clientX,
        screenY: e.clientY,
      });
    },
    [component.id, eventDispatcher],
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onSelect(component.id);
      setContextMenu({ mouseX: e.clientX, mouseY: e.clientY });
    },
    [component.id, onSelect],
  );

  // ─── Renderer 动态加载 ───
  const [Renderer, setRenderer] = useState<React.ComponentType<ComponentRendererProps> | null>(
    () => rendererCache.get(component.type) || definition?.renderer.cached || null,
  );
  // 记录加载失败原因，用于兜底提示给出可诊断信息
  const [loadError, setLoadError] = useState<string | null>(() => rendererCache.getError(component.type));

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const maxRegistryRetries = 25; // 注册表就绪等待：25 × 200ms = 5s
    // 渲染器加载失败后的自愈重试：覆盖构建/HMR 期间浏览器持有旧 chunk 导致的瞬态失败
    const maxLoadFailRetries = 12;
    let registryRetryCount = 0;
    let failRetryCount = 0;

    const attemptLoad = () => {
      if (cancelled) return;

      const cached = rendererCache.get(component.type);
      if (cached) {
        setRenderer(() => cached);
        setLoadError(null);
        return;
      }

      const currentDefinition = componentRegistry.get(component.type);
      if (currentDefinition?.renderer.loader) {
        rendererCache.load(component.type).then((loaded) => {
          if (cancelled) return;
          if (loaded) {
            setRenderer(() => loaded);
            setLoadError(null);
          } else if (failRetryCount < maxLoadFailRetries) {
            // 瞬态失败（多为 stale chunk / 构建未就绪）：清除错误缓存并延时重试，避免钉死在兜底框
            failRetryCount++;
            retryTimer = setTimeout(attemptLoad, 500);
          } else {
            setRenderer(() => FallbackRenderer);
            setLoadError(rendererCache.getError(component.type));
          }
        });
        return;
      }

      // 注册表尚未就绪（definition 为 undefined）——重试而非立即放弃
      if (registryRetryCount < maxRegistryRetries) {
        registryRetryCount++;
        retryTimer = setTimeout(attemptLoad, 200);
        return;
      }

      // 超过最大重试次数，放弃
      setRenderer(() => FallbackRenderer);
      setLoadError(
        currentDefinition
          ? null
          : i18n.t(`editor:EditorCanvasComponent.t_1`, { p0: component.type }),
      );
    };

    attemptLoad();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [component.type, component.id, definition?.type]);

  // ─── react-moveable 拖拽/缩放/旋转 ───

  // store 值变化时同步 frame 并刷新 Moveable 内部矩形
  useEffect(() => {
    setFrame({
      translate: [x, y],
      size: [width, height],
    });
    frameRef.current = { translate: [x, y], size: [width, height] };
    if (moveableRef.current) {
      moveableRef.current.updateRect();
    }
  }, [x, y, width, height, rotation]);

  const handleDragStart = useCallback(
    ({ set }: any) => {
      set?.(frame.translate);
    },
    [frame.translate],
  );

  const handleDrag = useCallback(
    ({ target, beforeTranslate }: any) => {
      const newX = beforeTranslate[0];
      const newY = beforeTranslate[1];
      target.style.transform = `translate(${newX}px, ${newY}px) rotate(${rotation}deg)`;
      // 注意：拖拽过程中【不】调用 setFrame。frame 状态仅用于 store 值变化时的同步，
      // 此处若触发重渲染，外层 Box 的 sx 会用旧 store 值把 Moveable 刚写的 inline transform 覆盖回去，
      // 造成「拖动框走、组件不动」。实时位置只写 frameRef，结束再提交 store。
      frameRef.current = { ...frameRef.current, translate: [newX, newY] };
      // 上报拖拽位置用于智能对齐参考线（仅根级组件，嵌套组件坐标是相对父容器的）
      if (!component.parentId) {
        setDragInfo({
          id: component.id,
          x: newX,
          y: newY,
          w: width,
          h: height,
        });
      }
    },
    [rotation, component.id, width, height, component.parentId],
  );

  const handleDragEnd = useCallback(() => {
    setDragInfo(null);
    const t = frameRef.current.translate;
    updateComponentTransform(component.id, {
      x: Math.round(t[0]),
      y: Math.round(t[1]),
    });
  }, [component.id, updateComponentTransform]);

  const handleResizeStart = useCallback(
    ({ setOrigin, dragStart }: any) => {
      setOrigin?.(["%", "%"]);
      dragStart?.set(frame.translate);
    },
    [frame.translate],
  );

  const handleResize = useCallback(
    ({ target, width: newW, height: newH, drag }: any) => {
      const beforeTranslate = drag.beforeTranslate;
      const newX = beforeTranslate[0];
      const newY = beforeTranslate[1];
      const minW = definition?.minSize?.width ?? 20;
      const minH = definition?.minSize?.height ?? 20;
      const finalW = Math.max(newW, minW);
      const finalH = Math.max(newH, minH);
      target.style.width = `${finalW}px`;
      target.style.height = `${finalH}px`;
      target.style.transform = `translate(${newX}px, ${newY}px) rotate(${rotation}deg)`;
      const next: { translate: [number, number]; size: [number, number] } = { translate: [newX, newY], size: [finalW, finalH] };
      // 同拖拽：缩放过程中不调用 setFrame，避免重渲染把 width/height/transform 覆盖回旧 store 值
      // （表现为「高度/宽度不跟随缩放手柄」）。实时值只写 frameRef，结束再提交 store。
      frameRef.current = next;
    },
    [rotation, definition?.minSize],
  );

  const handleResizeEnd = useCallback(() => {
    const minW = definition?.minSize?.width ?? 20;
    const minH = definition?.minSize?.height ?? 20;
    const cur = frameRef.current;
    const finalW = Math.max(cur.size[0], minW);
    const finalH = Math.max(cur.size[1], minH);
    updateComponentTransform(component.id, {
      x: Math.round(cur.translate[0]),
      y: Math.round(cur.translate[1]),
      width: Math.round(finalW),
      height: Math.round(finalH),
    });
  }, [component.id, definition?.minSize, updateComponentTransform]);

  const handleRotateStart = useCallback(
    ({ set }: any) => {
      set?.(rotation);
    },
    [rotation],
  );

  const handleRotate = useCallback(
    ({ target, rotation: newRot }: any) => {
      const t = frameRef.current.translate;
      target.style.transform = `translate(${t[0]}px, ${t[1]}px) rotate(${newRot}deg)`;
    },
    [],
  );

  const handleRotateEnd = useCallback(
    ({ lastEvent }: any) => {
      if (lastEvent) {
        updateComponentTransform(component.id, {
          rotation: Math.round(lastEvent.rotation * 100) / 100,
        });
      }
    },
    [component.id, updateComponentTransform],
  );

  const canEdit = !previewMode && !isLocked;

  return (
    <>
      <Box
        ref={targetRef}
        data-comp-id={component.id}
        sx={{
          // 路线 C：栅格子件流式排布（position:relative，填满栅格单元），不套绝对 transform；
          // 其余件（含栅格容器自身，以及非栅格子件）保持绝对定位（既有行为）。
          ...(flowLayout
            ? { position: "relative", width: "100%", height: "100%" }
            : stickyFooter
              ? {
                  position: "absolute",
                  left: x,
                  top: stickyAnchorY,
                  width,
                  height,
                }
              : {
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width,
                  height,
                  transform: `translate(${x}px, ${y}px) rotate(${rotation}deg)`,
                }),
          // 刀 93：件级样式（AI 经 component_style_set 写的 style / 当前断点的响应式覆盖）。
          // 位置刻意紧跟布局段 = 与发布端 `codegen/layout.ts componentWrapperStyle` 同一条顺序
          // （布局 → 件级样式），两端渲染结果必然一致。
          // 下面那几行是**编辑器 chrome**（选择框/指针形态/可选中文本/拖拽期间穿透）：刻意排在件级
          // 样式之后 ⇒ 它们始终压过件级样式。写侧闸门同时拒收这几枚键（见 CHROME_OWNED_STYLE_KEYS），
          // 所以"画布看不到 AI 写的样式"这件事不会发生，能发生的只有"编辑器的框不被 AI 抹掉"。
          ...componentCanvasStyle(component, activeBreakpoint),
          outline: previewMode
            ? "none"
            : showBorder
              ? isSelected
                ? "2px solid #1976d2"
                : "1px dashed rgba(25,118,210,0.4)"
              : "none",
          outlineOffset: previewMode ? 0 : 0,
          userSelect: "none",
          pointerEvents: isCanvasDragOver
            ? "none"
            : previewMode
              ? "auto" // P0-3：预览态恒 auto（对齐发布端 layout.ts 恒 auto）；内部按钮/输入才能接收事件
              : "auto",
          cursor: previewMode
            ? (effectiveInteractive ? "pointer" : "default")
            : flowLayout ? "default" : canEdit ? "move" : "default",
          "&:hover": previewMode
            ? (effectiveInteractive ? { filter: "brightness(1.08)", transition: "filter 0.15s" } : {})
            : canEdit ? {
                outline: "1px dashed rgba(25,118,210,0.4)",
              } : {},
        }}
        onClick={previewMode ? (effectiveInteractive ? handlePreviewClick : undefined) : handleClick}
        onClickCapture={handleNodeClickCapture}
        onDoubleClick={previewMode ? (effectiveInteractive ? handlePreviewDblClick : undefined) : handleEditDblClick}
        onContextMenu={previewMode ? undefined : handleContextMenu}
        onMouseEnter={previewMode ? undefined : () => onHover(component.id)}
        onMouseLeave={previewMode ? undefined : () => onHover(null)}
      >
        {/* 表单族控件的帮助文字 / 校验错误提示落在设计盒**下方**，必须允许溢出，否则被
            overflow:hidden 裁掉；发布端没有这层裁剪 → 不放开就会出现「编辑区看不到提示、
            发布页却有」的两端不一致。新增带 helperText 的表单控件时务必同步加入此白名单。 */}
        <Box sx={{ position: "relative", width: "100%", height: "100%", overflow: [
          "navbar-horizontal",
          "form-input", "form-textarea", "form-select",
          "form-checkbox", "form-radio", "form-switch", "form-slider",
          "form-date", "form-time", "form-number", "form-file",
          // 评分：星条按自然尺寸排布，星数/图标调大后可超出设计盒宽度（缩放系数恒 1 时尤其明显），
          // 且键盘聚焦环画在缩放内层上；发布端没有这层裁剪 → 必须放开，否则"编辑区被裁、发布页完整" ← P2-4
          "form-rate",
          // 级联选择的展开面板挂在字段层内（与发布端 .cas-panel-* 同构），必须在设计盒下沿可见
          "form-cascader", "form-label",
        ].includes(component.type) ? "visible" : "hidden" }}>
          {Renderer ? (
            <Renderer
              config={resolvedConfig}
              componentId={component.id}
              mode={previewMode ? "preview" : "edit"}
              width={width}
              height={height}
              onConfigChange={handleConfigChange}
              spatialContext={spatialContext}
              editorSelected={isSelected}
              childComponents={childComponents}
            />
          ) : (
            <FallbackRenderer
              config={resolvedConfig}
              componentId={component.id}
              componentType={component.type}
              error={loadError}
            />
          )}

          {/* 嵌套子组件：栅格容器按 CSS grid 流式排布（发布端=编辑区）；其余容器绝对定位 */}
          {isGridContainer ? (
            <Box
              sx={{
                position: "relative",
                width: "100%",
                height: "100%",
                boxSizing: "border-box",
                display: "grid",
                gridTemplateColumns,
                gridAutoRows,
                gap: gridGap,
                padding: `${gridPaddingY}px ${gridPaddingX}px`,
                overflow: "visible",
              }}
            >
              {childComponents.filter((child) => child.visible).map((child) => (
                <EditorCanvasComponent
                  key={child.id}
                  component={child}
                  layerLocked={layerLocked}
                  isCanvasDragOver={isCanvasDragOver}
                  previewMode={previewMode}
                  eventBindings={eventBindings}
                  onSelect={onSelect}
                  onHover={onHover}
                  childComponents={childrenMap.get(child.id) || []}
                  childrenMap={childrenMap}
                  parentLayout="grid"
                />
              ))}
            </Box>
          ) : (
            childComponents.filter((child) => child.visible).map((child) => (
              <EditorCanvasComponent
                key={child.id}
                component={child}
                layerLocked={layerLocked}
                isCanvasDragOver={isCanvasDragOver}
                previewMode={previewMode}
                eventBindings={eventBindings}
                onSelect={onSelect}
                onHover={onHover}
                childComponents={childrenMap.get(child.id) || []}
                childrenMap={childrenMap}
              />
            ))
          )}
        </Box>

        {/* 数据源可达性提示条：设计盒**下方**（不占组件内容、不挤发布布局）；
            指针事件关闭不挡画布操作；预览态不显示（dataHint 计算见上方注释）。
            嵌套子组件的提示同样在此渲染 —— 包裹层无 overflow 裁剪，不会被父级裁掉。 */}
        {!previewMode && dataHint && (
          <Box
            sx={{
              position: "absolute",
              top: "100%",
              left: 0,
              width: "100%",
              mt: 0.5,
              display: "flex",
              justifyContent: "center",
              pointerEvents: "none",
              zIndex: 5,
            }}
          >
            <DataModeHint hint={dataHint} />
          </Box>
        )}

        {/* 组件级边框装饰覆盖层 */}
        <Box
          sx={{
            position: "absolute",
            left: 0,
            top: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            zIndex: 2,
          }}
        >
          <ComponentFrame frameConfig={component.config?.frame as Record<string, unknown> | undefined} componentId={component.id} width={width} height={height} />
        </Box>

        {/* 组件专属代号常驻徽标（编辑态始终可见，卡片正下方）——
            用户无需悬浮就能看到编号（如 C-01），直接向第三方 AI 描述"C-01 出了什么问题"，
            AI 用 canvas_ops component_get {id:"C-01"} 精确定位（id/code 双解析）。
            悬浮浮层仍显示 名称+类型 的完整信息。 */}
        {!previewMode && component.code && (
          <Box
            sx={{
              position: "absolute",
              top: "100%",
              left: 0,
              // 数据源提示条同样挂在卡片下方（top:100%），有它时把代号徽标再往下让一格
              mt: dataHint ? 3.5 : 0.5,
              fontSize: 10,
              lineHeight: 1.4,
              fontWeight: 700,
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
              color: "#ffd54f",
              backgroundColor: "rgba(33,33,33,0.85)",
              px: 0.5,
              py: 0.1,
              borderRadius: 0.5,
              whiteSpace: "nowrap",
              pointerEvents: "none",
              zIndex: 5,
            }}
          >
            {component.code}
          </Box>
        )}

        {/* 悬浮时显示组件信息（专属代号 + 名称 + 类型）——
            用户悬浮看到编号（如 C-01）后，可直接向第三方 AI 描述"C-01 出了什么问题"，
            AI 用 canvas_ops component_get {id:"C-01"} 精确定位（id/code 双解析）。
            选中标签仍在下方（top -22），本浮层在选中态上移到 -44 避免重叠。 */}
        {!previewMode && isHovered && (
          <Box
            sx={{
              position: "absolute",
              top: isSelected ? -44 : -22,
              left: 0,
              display: "flex",
              alignItems: "center",
              gap: 0.75,
              fontSize: 11,
              color: "#fff",
              backgroundColor: "rgba(33,33,33,0.92)",
              px: 0.75,
              py: 0.25,
              borderRadius: 0.5,
              whiteSpace: "nowrap",
              maxWidth: width,
              overflow: "hidden",
              textOverflow: "ellipsis",
              pointerEvents: "none",
              zIndex: 6,
            }}
          >
            {component.code && (
              <Box
                component="span"
                sx={{
                  fontWeight: 700,
                  color: "#ffd54f",
                  fontFamily: "ui-monospace, monospace",
                }}
              >
                {component.code}
              </Box>
            )}
            <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {component.name}
            </Box>
            <Box component="span" sx={{ color: "rgba(255,255,255,0.55)", fontSize: 10 }}>
              {component.type}
            </Box>
          </Box>
        )}

        {/* 选中时显示组件名称 */}
        {!previewMode && isSelected && (
          <Box
            sx={{
              position: "absolute",
              top: -22,
              left: 0,
              fontSize: 11,
              color: "#fff",
              backgroundColor: "#1976d2",
              px: 0.75,
              py: 0.25,
              borderRadius: 0.5,
              whiteSpace: "nowrap",
              maxWidth: width,
              overflow: "hidden",
              textOverflow: "ellipsis",
              pointerEvents: "none",
            }}
          >
            {component.name}
          </Box>
        )}
      </Box>

      {/* react-moveable 拖拽/缩放/旋转手柄（栅格子件流式排布，禁用拖拽/缩放避免与 grid 冲突） */}
      {canEdit && isSelected && targetRef.current && !flowLayout && (
        <Moveable
          ref={moveableRef as any}
          target={targetRef.current}
          draggable={!stickyFooter && definition?.capabilities?.draggable !== false && isInteractable}
          resizable={definition?.capabilities?.resizable !== false && isInteractable}
          rotatable={definition?.capabilities?.rotatable === true && isInteractable}
          throttleDrag={0}
          throttleResize={0}
          throttleRotate={0}
          zoom={zoom}
          keepRatio={false}
          origin={false}
          edge={false}
          minWidth={definition?.minSize?.width ?? 20}
          minHeight={definition?.minSize?.height ?? 20}
          onDragStart={handleDragStart}
          onDrag={handleDrag}
          onDragEnd={handleDragEnd}
          onResizeStart={handleResizeStart}
          onResize={handleResize}
          onResizeEnd={handleResizeEnd}
          onRotateStart={handleRotateStart}
          onRotate={handleRotate}
          onRotateEnd={handleRotateEnd}
        />
      )}

      {!previewMode && (
        <EditorContextMenu
          position={contextMenu}
          componentId={component.id}
          onClose={() => setContextMenu(null)}
        />
      )}
    </>
  );
});
