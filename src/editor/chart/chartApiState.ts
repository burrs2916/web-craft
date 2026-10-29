/**
 * 图表 API 模式状态判定 —— 编辑区 / 发布端**唯一同源口径**
 *
 * ── 为什么必须是共享的一份 ──
 * 图表组件切到「接口读取」后，若还没取到真实数据，编辑区会清空数据并显示居中提示，
 * 但发布端此前完全没有这个概念：runtime 照旧渲染写死的示例数据（Mon/Tue… / A/B/C…）。
 * 于是「编辑区图表消失、发布出去还是那根假柱子」—— 用户报障的根因。
 *
 * 本模块把「该显示什么状态」收成一份纯函数：
 *   - 编辑区：chartApiEmptyState.tsx 调它 → 渲染居中提示层；
 *   - 发布端：codegen/components/echarts.ts 内联它的孪生 JS → 渲染同样的提示。
 * 两端由契约测试锁死（见 src/codegen/__test__/echarts-api-state.test.ts）。
 *
 * 判定顺序（与编辑区既有行为逐条对齐，不可调换）：
 *   1. 非 API 模式            → null（静态模式一切正常，绝不打扰）
 *   2. 站点静态模式停用接口    → warn
 *   3. 正在拉取               → loading
 *   4. 拉取失败               → error
 *   5. 接口意图但地址没配齐    → info「请配置接口获取动态数据」
 *   6. 拉到了但没有数据        → info「暂无数据」
 *   7. 其余                   → null（正常渲染图表）
 */

/** 空态类型（与编辑区 overlay 的 type 语义一一对应） */
export type ChartApiStateType = "loading" | "error" | "warn" | "info";

export interface ChartApiState {
  type: ChartApiStateType;
  text: string;
}

export interface ChartApiStateInput {
  /** 数据模式（缺省 "static"） */
  dataMode: string;
  /** 是否真的走接口取数（意图 + 地址/数据源已配齐） */
  isApi: boolean;
  /** 接口取数进行中 */
  loading: boolean;
  /** 接口取数失败原因 */
  error: string | null;
  /** 站点静态模式导致动态接口被停用 */
  blocked: boolean;
  /** 接口原始返回（null = 尚未取到任何接口数据） */
  apiData: unknown;
  /** 组件自带 staticData 是否非空（有则视为有真实静态数据可画） */
  hasStaticData: boolean;
}

/**
 * 判定图表当前应显示哪种居中空态；返回 null 表示有真实数据、正常渲染。
 *
 * 与编辑区既有实现（chartApiEmptyState.resolveChartApiOverlay）逐条等价，
 * 发布端孪生 JS 亦逐条等价 —— 三者由契约测试锁死。
 */
export function resolveChartApiState(input: ChartApiStateInput): ChartApiState | null {
  if (input.dataMode !== "api") return null; // 静态模式：永不覆盖
  if (input.blocked) return { type: "warn", text: "站点为静态模式，动态接口已停用" };
  if (input.loading) return { type: "loading", text: "数据加载中…" };
  if (input.error) return { type: "error", text: `接口错误：${input.error}` };
  // 意图是接口，但地址没配齐（isApi=false）→ 引导去配地址
  if (!input.isApi) return { type: "info", text: "请配置接口获取动态数据" };
  // 地址齐了、拉取完成、却没数据回来
  if (input.apiData == null && !input.hasStaticData) return { type: "info", text: "暂无数据" };
  return null; // 有真实数据，正常渲染图表
}

/**
 * 发布端内联 JS 孪生（与上方 TS 函数行为严格一致，由契约测试锁死）。
 *
 * codegen 仅在「组件走接口」时把本段注入运行时 —— 静态模式组件产物零字节变化
 * （沿用既有 applyingMap ? ... : "" 范式）。
 *
 * 注意：ES5 风格、无箭头函数、无模板字符串（产物要兼容旧浏览器，且源码禁反引号/${）。
 */
export const CHART_API_STATE_JS = `
  function resolveChartApiState(dataMode, isApi, loading, error, blocked, apiData, hasStaticData) {
    if (dataMode !== "api") return null;
    if (blocked) return { type: "warn", text: "站点为静态模式，动态接口已停用" };
    if (loading) return { type: "loading", text: "数据加载中…" };
    if (error) return { type: "error", text: "接口错误：" + error };
    if (!isApi) return { type: "info", text: "请配置接口获取动态数据" };
    if (apiData == null && !hasStaticData) return { type: "info", text: "暂无数据" };
    return null;
  }
`;

/**
 * 支持「API 空态」的图表类型 —— 唯一清单，两端同源：
 *   - 编辑区：这些渲染器调 resolveChartApiOverlay（A 批：柱状图/堆叠折线图）；
 *   - 发布端：codegen 仅对这些类型且组件 dataMode==="api" 时注入判定/叠加层代码
 *     （其余类型、静态模式产物零字节变化）。
 * 扩批（B 批饼图/云柱/热力/箱线/自定义等）时：编辑区渲染器接 overlay + 本表加类型，同一批落地。
 */
export const CHART_API_STATE_TYPES = ["echart-bar", "echart-line-stacked"];

/**
 * 空态叠加层（发布端内联孪生；编辑区是 ChartApiOverlay 绝对定位盖在图表上，
 * 发布端同款：叠加层 append 进图表容器，不销毁图表、不挡交互）。
 * 依赖作用域内的 container / uid；ES5、无反引号、无 ${（产物约束）。
 */
export const CHART_API_STATE_STYLE_JS = `
  function showChartApiState(state) {
    if (!state) { clearChartApiState(); return; }
    var color = state.type === "error" ? "#d32f2f" : (state.type === "warn" ? "#ed6c02" : (state.type === "loading" ? "#2196f3" : "#9e9e9e"));
    var el = document.getElementById(uid + "-apistate");
    if (!el) {
      el = document.createElement("div");
      el.id = uid + "-apistate";
      el.setAttribute("style", "position:absolute;left:0;top:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;font-size:13px;font-weight:600;text-align:center;padding:8px;box-sizing:border-box;pointer-events:none;z-index:3;");
      var spinSlot = document.createElement("div");
      spinSlot.setAttribute("data-role", "spin");
      var txt = document.createElement("div");
      txt.setAttribute("data-role", "txt");
      el.appendChild(spinSlot);
      el.appendChild(txt);
      container.appendChild(el);
    }
    var spinEl = el.querySelector("[data-role=spin]");
    var txtEl = el.querySelector("[data-role=txt]");
    if (state.type === "loading") {
      spinEl.innerHTML = '<div style="width:26px;height:26px;margin:0 auto;border:3px solid rgba(33,150,243,0.25);border-top-color:#2196f3;border-radius:50%;animation:wcChartSpin 0.9s linear infinite"></div><style>@keyframes wcChartSpin{to{transform:rotate(360deg)}}</style>';
    } else {
      spinEl.innerHTML = "";
    }
    txtEl.textContent = state.text;
    txtEl.style.color = color;
  }
  function clearChartApiState() {
    var el = document.getElementById(uid + "-apistate");
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }
`;
