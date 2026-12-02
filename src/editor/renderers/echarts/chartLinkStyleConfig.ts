/**
 * 「连线与节点配色」共享消费器 —— 编辑区唯一本体（2026-10-30 按柱状图规格基座化）。
 *
 * 为什么抽这一份：结构型 / 层级型 / 地理型图表（树图 / 桑基 / 关系图 / 平行坐标 / 航线图）
 * 此前是全家唯一**完全没有配色入口**的一族 —— 连线颜色、连线粗细、节点颜色、底图区域色
 * 全部写死在渲染器里，用户想让树图的枝干从青色改成灰色只能去写「自定义配置」JSON。
 * 而同一族里的饼图 / 散点 / 箱线 / 漏斗早就有 itemColor / borderColor / boxBorderColor 这类入口。
 * 同一个能力在各图各写各的，正是「面板加字段全靠手抄、抄漏就成假控件」的温床。
 *
 * 发布端 `codegen/components/echarts.ts` 运行时 `applyLinkStyleCfg` / `applyBorderStyleCfg`
 * 是这两个函数的孪生实现，判据逐 key 对齐（契约锁：editor/__test__/chart-link-style.test.ts）。
 *
 * 三条硬约束（与 chartLabelConfig / chartAxisConfig 同源）：
 *  1. **缺省 = 原行为**：声明在案的几个键一个都没写 → 对目标对象**一个键都不加**
 *     （连 lineStyle / itemStyle 都不建），老实例画面与发布产物字节零变化。
 *  2. **只改不建默认值**：各图原本构造的 lineStyle / itemStyle（含按主题分叉的暗亮双色、
 *     按 scale 缩放的线宽）仍由渲染器自己决定，这里只在用户写过时覆盖那一个属性。
 *  3. **形态门控**：`modes` 声明该图 ECharts 真认的取色档位（桑基有 gradient、关系图没有），
 *     面板给了档位外的值不上屏；`lineColor` 一旦写了就覆盖档位（用户显式选的色 > 取色方式）。
 *
 * 数值判据刻意用 parseFloat 与发布端同口径（与 chartLegacyPair.pairNum 同理）：
 * Number 与 parseFloat 对 "0.5px" 这类脏值结论不同，一旦分叉就是两端异形。
 */

export interface LinkStyleOptions {
  /**
   * 本图的「取色方式」当前值（桑基 config.linkColorMode / 关系图 config.edgeColorMode）。
   * 传**值**而不是键名：两端调用点因此都写成字面量 `config.<键>` / `cfg.<键>`，
   * echart-family-spec C 条的「面板每个键两端都真读」源码锁才抓得住（动态取键会绕过它）。
   * 不传 = 本图没有档位这一说。
   */
  mode?: string;
  /** 本图形态真认的档位值；档位外的值不写进 lineStyle.color（防把桑基的 gradient 塞给关系图） */
  modes?: string[];
  /** 是否消费 lineCurveness（树图此前曲率写死 0.5；桑基/关系/航线分支自己已读，不重复消费） */
  curveness?: boolean;
  /** 是否消费 nodeColor（树图节点着色；关系图节点色由「分类」决定 → 本图不产出该键） */
  nodeColor?: boolean;
  /**
   * 写节点色时是否连 itemStyle.borderColor 一起写（树图专属）。
   * 树图节点出厂 fill 与描边是同一个主题主色；只改 fill 会留下一圈青色描边 = 「改了但只改一半」，
   * 属于本项目禁止的半套控件。其它图（桑基节点描边另有主题色语义）不开这一档。
   */
  nodeColorBorder?: boolean;
}

/** 数值档：空串 / null / undefined / 非数字 → undefined（= 未写，不动画面） */
function styleNum(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  const n = parseFloat(String(v));
  return Number.isNaN(n) ? undefined : n;
}

/** 本组是否有任一键被写过 —— 全没写就该整体不动画面（缺省 = 原行为的唯一判据） */
export function hasLinkStyleCfg(cfg: Record<string, unknown>, opts: LinkStyleOptions = {}): boolean {
  if (cfg.lineColor || styleNum(cfg.lineWidth) != null || styleNum(cfg.lineOpacity) != null) return true;
  if (opts.curveness === true && styleNum(cfg.lineCurveness) != null) return true;
  if (opts.nodeColor === true && cfg.nodeColor) return true;
  if (Boolean(opts.mode)) return true;
  return false;
}

function plainObj(t: unknown): Record<string, unknown> | null {
  return t && typeof t === "object" && !Array.isArray(t) ? (t as Record<string, unknown>) : null;
}

function subOf(host: Record<string, unknown>, name: string): Record<string, unknown> {
  const cur = host[name];
  if (cur && typeof cur === "object" && !Array.isArray(cur)) return cur as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  host[name] = next;
  return next;
}

/**
 * 把面板「连线与节点配色」施加到已构造好的 series / 宿主对象上（就地突变，与 applySeriesLabel 同款用法）。
 * 调用顺序固定在「该图 series 构造之后、通用组 useEchartOptions 之前」。
 *
 * `silent: true` 的装饰系列跳过（与标签同口径）：它们本就不该被用户当成可调对象。
 */
export function applyLinkStyle(
  cfg: Record<string, unknown>,
  target: unknown,
  opts: LinkStyleOptions = {},
): void {
  if (!hasLinkStyleCfg(cfg, opts)) return;
  const list = Array.isArray(target) ? target : [target];
  for (const raw of list) {
    const s = plainObj(raw);
    if (!s || s.silent === true) continue;
    const modeVal = opts.mode ? String(opts.mode) : "";
    const colorVal = cfg.lineColor ? String(cfg.lineColor) : "";
    if (colorVal) subOf(s, "lineStyle").color = colorVal;
    else if (modeVal && (!opts.modes || opts.modes.indexOf(modeVal) >= 0)) subOf(s, "lineStyle").color = modeVal;
    const w = styleNum(cfg.lineWidth);
    if (w != null) subOf(s, "lineStyle").width = w;
    const op = styleNum(cfg.lineOpacity);
    if (op != null) subOf(s, "lineStyle").opacity = op;
    if (opts.curveness === true) {
      const cv = styleNum(cfg.lineCurveness);
      if (cv != null) subOf(s, "lineStyle").curveness = cv;
    }
    if (opts.nodeColor === true && cfg.nodeColor) {
      const it = subOf(s, "itemStyle");
      it.color = String(cfg.nodeColor);
      if (opts.nodeColorBorder === true) it.borderColor = String(cfg.nodeColor);
    }
  }
}

/**
 * 「维度轴样式三键」→ parallelAxisDefault（平行坐标专属，2026-10-30）。
 *
 * 平行坐标的轴既不是 xAxis 也不是 yAxis，而是 N 根共用一套样式的 parallelAxisDefault，
 * 因此不吃「坐标系」组那十项（那套门控只认 opt.xAxis/opt.yAxis）。三键同样「没写就不动」，
 * 缺省仍走各端按主题分叉的写死色。发布端孪生：codegen 运行时 applyAxisStyleColors。
 */
export function applyAxisStyleColors(cfg: Record<string, unknown>, axisDefault: unknown): void {
  const t = plainObj(axisDefault);
  if (!t) return;
  if (cfg.axisLineColor) subOf(subOf(t, "axisLine"), "lineStyle").color = String(cfg.axisLineColor);
  if (cfg.axisLabelColor) subOf(t, "axisLabel").color = String(cfg.axisLabelColor);
  if (cfg.axisNameColor) subOf(subOf(t, "name"), "textStyle").color = String(cfg.axisNameColor);
}

export interface BorderStyleOptions {
  /** 描边宿主键名（默认 itemStyle；旭日图写在 levels[n].itemStyle 上，同一函数够用） */
  host?: string;
}

/** 描边两键是否被写过（同上：全没写 = 一个键都不加） */
export function hasBorderStyleCfg(cfg: Record<string, unknown>): boolean {
  return styleNum(cfg.borderWidth) != null || Boolean(cfg.borderColor);
}

/**
 * 把面板「描边两键」（borderWidth / borderColor，沿用饼图定稿的键名）施加到目标对象上。
 * 漏斗 / 旭日图此前描边颜色与宽度完全写死，扇形与扇形粘成一片时只能靠「自定义配置」分开。
 */
export function applyBorderStyle(
  cfg: Record<string, unknown>,
  target: unknown,
  opts: BorderStyleOptions = {},
): void {
  if (!hasBorderStyleCfg(cfg)) return;
  const host = opts.host ?? "itemStyle";
  const list = Array.isArray(target) ? target : [target];
  for (const raw of list) {
    const s = plainObj(raw);
    if (!s || s.silent === true) continue;
    const w = styleNum(cfg.borderWidth);
    if (w != null) subOf(s, host).borderWidth = w;
    if (cfg.borderColor) subOf(s, host).borderColor = String(cfg.borderColor);
  }
}
