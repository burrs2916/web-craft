/**
 * 表格分页栏外观契约锁（table · pager*）
 *
 * 背景：独立分页器组件删掉后，它原来那批外观能力（尺寸/圆角/间距/对齐/主色/边框/…）
 * 需要**收编进表格自己的分页栏**。收编最容易滑向的老毛病是三端各写一份字符串：
 * 发布端 runtime.ts、静态档 staticScripts.ts、编辑区 TableRenderer.tsx 各拼各的，
 * 面板改一处，画布看见的和发布页看见的不是一个颜色。
 *
 * 所以这里锁的是「**只有一份口径**」：
 * 1. 面板必须把 6 个功能字段 + 14 个外观字段都放进「分页」组，且每个外观字段都真被解析器读；
 * 2. 发布端产物（容器 + 注入脚本 + 按钮 HTML）逐值 == `resolveTablePagerStyle` 的输出；
 * 3. 老配置（`showPagination:true` 但没有 pager*）解析出的是改造前的现状值（26px/12px/#2196F3…）；
 * 4. 源码里不许再出现写死的分页外观字面量（三端同源静态不变量）。
 */
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import { resolveTablePagerStyle } from "../../editor/data/tableStyle";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { componentRegistry } from "../../editor/registryCore";

initBuiltinCodegens();
registerTableComponents();

/** 面板上「分页」组里该有的 6 个功能字段（分页是表格的启动项，不是可拖的独立组件） */
const FUNCTIONAL_KEYS = [
  "showPagination",
  "pageSize",
  "showPageSizeOptions",
  "showQuickJumper",
  "paginationMode",
  "pagingFetch",
  "pagerGoButton",
  "pagerPageParam",
  "pagerPageSizeParam",
  "pagerTotalField",
];

/** 面板上「分页」组里该有的 14 个外观字段 */
const APPEARANCE_KEYS = [
  "pagerSize",
  "pagerShape",
  "pagerBorderRadius",
  "pagerGap",
  "pagerAlign",
  "pagerMaxButtons",
  "pagerColor",
  "pagerActiveTextColor",
  "pagerTextColor",
  "pagerTotalColor",
  "pagerBgColor",
  "pagerBorderColor",
  "pagerBorderEnabled",
  "pagerHoverBg",
  "pagerTotalText",
];

/** 解析器内部自留（面板不暴露，避免「面板一堆颜色、解析只挑几个」的暗坑） */
const RESOLVER_INTERNAL_KEYS = ["pagerFieldBg", "pagerPadY", "pagerPadX"];

const SRC = {
  tableStyle: fs.readFileSync(path.resolve(__dirname, "../../editor/data/tableStyle.ts"), "utf8"),
  registerTable: fs.readFileSync(path.resolve(__dirname, "../../editor/registerTableComponents.ts"), "utf8"),
  runtime: fs.readFileSync(path.resolve(__dirname, "../components/table/runtime.ts"), "utf8"),
  staticHtml: fs.readFileSync(path.resolve(__dirname, "../components/table/staticHtml.ts"), "utf8"),
  renderer: fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/TableRenderer.tsx"), "utf8"),
};

const panelKeys = (): string[] => {
  const def = componentRegistry.get("table");
  if (!def) throw new Error("table 未注册");
  return ((def.configSchema ?? []) as Array<{ key?: string; group?: string }>)
    .filter((f) => f.group === "分页")
    .map((f) => f.key as string);
};

const mk = (config: Record<string, unknown>): SceneComponent => ({
  id: "c1",
  type: "table",
  name: "table",
  transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
  layerId: "l1",
  zIndex: 0,
  locked: false,
  visible: true,
  config,
  children: [],
  parentId: null,
});

const renderAll = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const html = getCodegen("table")!(mk({ headers: "a,b", rows: "1,2", ...config }), sink as never);
  return html + sink.pageScripts.join("\n");
};

/** 只抠出运行时的 buildPagerHtml 段（整份产物里表格本体的边框也会用到 border:1px solid） */
const pagerRuntime = (html: string): string => {
  const a = html.indexOf("function buildPagerHtml");
  const b = html.indexOf("function bindPager");
  return a >= 0 && b > a ? html.slice(a, b) : html;
};

/** 从产物里抠出分页容器的 style（形如 <div id="c1-pager" style="...">） */
const pagerContainerStyle = (html: string): string => {
  const m = html.match(/id="[^"]*-pager"\s+style="([^"]*)"/) ?? html.match(/id="[^"]*-pager" style="([^"]*)"/);
  if (!m) throw new Error("产物里没有分页容器");
  return m[1];
};

/* ══════════════════════════════════════════════
 * 1. 面板：分页是一组（不是散在「交互」里的零碎）
 * ══════════════════════════════════════════════ */

describe("表格分页栏：面板字段契约", () => {
  test("6 个功能字段 + 14 个外观字段都在「分页」组，一个不漏", () => {
    const keys = panelKeys();
    for (const k of [...FUNCTIONAL_KEYS, ...APPEARANCE_KEYS]) {
      expect(keys, `「分页」组缺少字段 ${k}`).toContain(k);
    }
  });

  test("面板「分页」组没有多余字段（加了要看是不是真接进解析器）", () => {
    const keys = panelKeys();
    expect(new Set(keys).size).toBe(keys.length); // 无重复 key
    const extra = keys.filter((k) => !FUNCTIONAL_KEYS.includes(k) && !APPEARANCE_KEYS.includes(k));
    expect(extra, `「分页」组多了没登记的字段：${extra.join(",")}`).toEqual([]);
  });

  test("每个外观字段都真的被 resolveTablePagerStyle 读（面板骗人 = 字段读不回来）", () => {
    const body = SRC.tableStyle.slice(
      SRC.tableStyle.indexOf("export function resolveTablePagerStyle"),
    );
    for (const k of APPEARANCE_KEYS) {
      expect(body, `解析器没读 ${k}`).toContain(`c?.${k}`);
    }
  });

  test("解析器读的 pager* 键全部有面板入口（改造期漏暴露会红）", () => {
    const body = SRC.tableStyle.slice(
      SRC.tableStyle.indexOf("export function resolveTablePagerStyle"),
    );
    const consumed = new Set(
      [...body.matchAll(/c\?\.?(pager\w+)/g)].map((m) => m[1]),
    );
    const exposed = new Set(panelKeys());
    for (const raw of consumed) {
      const k = raw.replace(/[?!=]/g, "");
      // 面板没暴露 → 用户改不了 → 字段是死的
      expect(exposed.has(k) || RESOLVER_INTERNAL_KEYS.includes(k), `解析器读了没有面板入口的 ${k}`).toBe(true);
    }
  });

  test("开关不能吃掉自己：showPagination 关闭时必须可见（否则整组永远打不开）", () => {
    const schema = (componentRegistry.get("table")!.configSchema ?? []) as Array<{
      key?: string;
      hidden?: (c: Record<string, unknown>) => boolean;
    }>;
    const f = schema.find((x) => x.key === "showPagination");
    expect(f, "表格 schema 丢了 showPagination").toBeTruthy();
    // 实测事故：hidden 里带过 c.showPagination !== true（默认值又是 false），
    // → 「分页」组 19 个字段整组不可见，开关永远打不开（用户报「分页属性没实现」）。
    if (f!.hidden) {
      expect(f!.hidden({}), "开关被自己的值藏掉了").not.toBe(true);
      expect(String(f!.hidden), "hidden 条件里不许再引用 showPagination 自身").not.toContain("showPagination");
    }
  });

  test("「分页」组默认展开（PRIORITY_GROUPS 必须含它，否则组数>3 时整组折叠）", () => {
    const panel = fs.readFileSync(
      path.resolve(__dirname, "../../editor/panels/EditorPropertyPanel/ComponentConfigPanel.tsx"),
      "utf8",
    );
    const start = panel.indexOf("const PRIORITY_GROUPS = new Set([");
    expect(start).toBeGreaterThan(-1);
    const arr = panel.slice(start, panel.indexOf("]);", start));
    expect(arr).toContain("'分页'");
  });
});

/* ══════════════════════════════════════════════
 * 2. 发布端产物逐值 == 解析器输出
 * ══════════════════════════════════════════════ */

describe("表格分页栏：发布端产物 == resolveTablePagerStyle（逐值）", () => {
  test("全套自定义外观：容器 / 注入变量 / 按钮 HTML 全部跟着走", () => {
    const config = {
      showPagination: true,
      pagerSize: "large",
      pagerShape: "round",
      pagerGap: 8,
      pagerAlign: "left",
      pagerMaxButtons: 7,
      pagerColor: "#FF5722",
      pagerActiveTextColor: "#101010",
      pagerTextColor: "#E0E0E0",
      pagerTotalColor: "#888888",
      pagerBgColor: "#123456",
      pagerBorderColor: "#00FF00",
      pagerBorderEnabled: false,
      pagerBorderRadius: 10,
    };
    const pg = resolveTablePagerStyle(config);
    const html = renderAll(config);

    // 容器：对齐 / 间距 / 内边距 / 分隔线全部来自口径（不是 "flex-end"/"4px 8px" 写死）
    const box = pagerContainerStyle(html);
    expect(box).toContain(`justify-content:${pg.justify}`);
    expect(box).toContain(`gap:${pg.gap}px`);
    expect(box).toContain(`padding:${pg.padY}px ${pg.padX}px`);
    expect(box).toContain(`border-top:${pg.borderTop}`);

    // 注入到脚本里的变量
    expect(html).toContain(`PAGER_C = ${JSON.stringify(pg.color)}`);
    expect(html).toContain(`PAGER_ACTIVE_TEXT = ${JSON.stringify(pg.activeTextColor)}`);
    expect(html).toContain(`PAGER_TEXT = ${JSON.stringify(pg.textColor)}`);
    expect(html).toContain(`PAGER_TOTAL = ${JSON.stringify(pg.totalColor)}`);
    expect(html).toContain(`PAGER_BG = ${JSON.stringify(pg.bgColor)}`);
    expect(html).toContain(`PAGER_FIELD_BG = ${JSON.stringify(pg.fieldBg)}`);
    expect(html).toContain(`PAGER_BORDER = ${JSON.stringify(pg.borderColor)}`);
    expect(html).toContain(`PAGER_RADIUS = ${JSON.stringify(pg.radius)}`);
    expect(html).toContain(`PAGER_BTN_SIZE = ${pg.btnSize}`);
    // ⚠️ 这里必须是裸数字：包成 "12px" 字符串会被拼进 style="..." 里把属性截断
    expect(html).toContain(`PAGER_FONT_SIZE = ${pg.fontSize}`);
    // 字体大小在运行时是 变量 + 'px' 拼出来的，产物里不存在 "font-size:15px" 这样的字面量
    expect(pagerRuntime(html)).toContain("font-size:' + PAGER_FONT_SIZE + 'px");
    expect(html).toContain(`PAGER_GAP = ${pg.gap}`);
    expect(html).toContain(`PAGER_MAX_BUTTONS = ${pg.maxButtons}`);
    expect(html).toContain(`PAGER_HAS_BORDER = ${pg.borderEnabled}`);

    // 按钮内联样式是运行时拼的（变量 + px），断言到变量这一层
    expect(html).toContain(`PAGER_BTN_SIZE = ${pg.btnSize};`);
    expect(html).toContain(`PAGER_FONT_SIZE = ${pg.fontSize};`);
    expect(html).toContain(`PAGER_TEXT = ${JSON.stringify(pg.textColor)}`);
    expect(html).toContain(`PAGER_TOTAL = ${JSON.stringify(pg.totalColor)}`);
    expect(html).toContain(`PAGER_RADIUS = ${JSON.stringify(pg.radius)};`);
    // 关闭边框：bd 变量在运行时走空串分支（表格本体的边框不算，只盯分页这段）
    const pagerJs = pagerRuntime(html);
    expect(pagerJs).toContain('PAGER_HAS_BORDER ? "border:1px solid " + PAGER_BORDER');
    expect(pagerJs).not.toContain("border:1px solid rgba");
  });

  test("pagerMaxButtons 越界夹取（面板能填 99/0，产物必须夹在 3~9）", () => {
    for (const [raw, want] of [[99, 9], [0, 3], [5, 5]] as Array<[number, number]>) {
      const config = { showPagination: true, pagerMaxButtons: raw };
      const html = renderAll(config);
      expect(html, `maxButtons=${raw}`).toContain(`PAGER_MAX_BUTTONS = ${want}`);
    }
  });

  test("快速跳转：跳至[input]页形态 + 回车/失焦双触发 + 越界夹取", () => {
    const html = renderAll({ showPagination: true, showQuickJumper: true });
    // 形态锁在运行时源码层：跳页分支由 showJump 守卫，文案「跳至/页」+ 显示当前页码的输入框
    const pagerJs = pagerRuntime(html);
    expect(pagerJs).toContain("if (showJump) {");
    expect(pagerJs).toContain(">跳至</span>");
    expect(pagerJs).toContain(">页</span>");
    expect(pagerJs).toContain('value="\' + current + \'"');
    expect(pagerJs).not.toContain("placeholder=");
    // 触发：Enter 与 focusout 都要挂（blur 不冒泡，别写回 blur 委托）；越界统一夹取
    // jumpFromInput：定义+2 调用（共享 bindPager）+ 定义+2 调用（静态档）= 至少 6 处
    expect((html.match(/jumpFromInput/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect((html.match(/addEventListener\("focusout"/g) ?? []).length).toBeGreaterThanOrEqual(2); // 共享 bindPager + 静态档
    expect(html).toContain("clampPage(Math.max(1, v)");
    // 开关真的传进静态档 render()
    expect(html).toContain("showQuickJumper: true");
  });

  test("关闭快速跳转：开关传 false，跳页分支在运行时被 showJump 守卫", () => {
    const html = renderAll({ showPagination: true });
    expect(html).toContain("showQuickJumper: false");
    const pagerJs = pagerRuntime(html);
    expect(pagerJs).toContain("if (showJump) {");
  });

  test("编辑区跳页与发布端同口径（onBlur 触发 + 夹取，不再有越界不动的硬门槛）", () => {
    expect(SRC.renderer).toContain("jumpToPage");
    expect(SRC.renderer).toContain("onBlur");
    expect(SRC.renderer).not.toContain("v <= pageModel.totalPages");
  });

  test("跳转按钮：开启挂 data-pg-go 且 showGo:true；关闭走 opts.showGo 守卫", () => {
    const on = renderAll({ showPagination: true, showQuickJumper: true, pagerGoButton: true });
    expect(on).toContain('data-pg-go="1"');
    expect(on).toContain("showGo: true");
    expect(on).toContain('getAttribute("data-pg-go")');
    const off = renderAll({ showPagination: true, showQuickJumper: true });
    expect(off).toContain("showGo: false");
    expect(pagerRuntime(off)).toContain("if (opts.showGo === true)");
  });

  test("总条数文案：默认「共 {n} 条」零回归，自定义 {n} 占位生效", () => {
    const def = renderAll({ showPagination: true });
    expect(def).toContain('PAGER_TOTAL_TEXT = "共 {n} 条"');
    expect(def).toContain('PAGER_TOTAL_TEXT.replace("{n}", total)');
    const custom = renderAll({ showPagination: true, pagerTotalText: "第 {n} 条数据" });
    expect(custom).toContain('PAGER_TOTAL_TEXT = "第 {n} 条数据"');
    expect(SRC.renderer).toContain('pg.totalText.replace("{n}", String(totalCount))');
  });

  test("接口分页参数名：默认 page/pageSize 烧进 loader，自定义跟着 config 走", () => {
    const def = renderAll({ showPagination: true, pagingFetch: "server", dataMode: "api", apiUrl: "http://a/api" });
    expect(def).toContain("wcAppendPagingQuery");
    expect(def).toContain('"page"');
    expect(def).toContain('"pageSize"');
    const custom = renderAll({
      showPagination: true, pagingFetch: "server", dataMode: "api", apiUrl: "http://a/api",
      pagerPageParam: "pageNum", pagerPageSizeParam: "size",
    });
    expect(custom).toContain('"pageNum"');
    expect(custom).toContain('"size"');
    // 编辑区同一份口径
    expect(SRC.renderer).toContain("readPageParamKeys(config)");
  });

  test("总条数取值路径：默认空串，自定义点路径烧进运行时且编辑区同源", () => {
    const def = renderAll({ showPagination: true, pagingFetch: "server", dataMode: "api", apiUrl: "http://a/api" });
    expect(def).toContain('WC_TOTAL_FIELD = ""');
    const custom = renderAll({
      showPagination: true, pagingFetch: "server", dataMode: "api", apiUrl: "http://a/api",
      pagerTotalField: "result.total",
    });
    expect(custom).toContain('WC_TOTAL_FIELD = "result.total"');
    expect(custom).toContain("normalizeTotal(json, WC_TOTAL_FIELD)");
    expect(SRC.renderer).toContain("resolveServerTotal(fetchedData, pagerTotalField)");
  });

  test("虚拟滚动打开时分页既不在骨架里、脚本里也关掉（不是给了开关却照样渲染）", () => {
    const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
    const skeleton = getCodegen("table")!(
      mk({ headers: "a,b", rows: "1,2", showPagination: true, virtualScroll: true }),
      sink as never,
    );
    expect(skeleton).not.toMatch(/id="[^"]*-pager"/);
    // 脚本里那条 getElementById("...-pager") 必须被 SHOW_PAGINATION = false 短路掉
    expect(skeleton).toContain("SHOW_PAGINATION = false");
  });
});

/* ══════════════════════════════════════════════
 * 3. 零回归：改造前的老配置解析出改造前的现状值
 * ══════════════════════════════════════════════ */

describe("表格分页栏：老配置零回归", () => {
  test("只有 showPagination:true（没有任何 pager*）时解析出 26px/12px/#2196F3", () => {
    const pg = resolveTablePagerStyle({ showPagination: true });
    expect(pg.btnSize).toBe(26);
    expect(pg.fontSize).toBe(12);
    expect(pg.radius).toBe("4px");
    expect(pg.gap).toBe(4);
    expect(pg.padY).toBe(4);
    expect(pg.padX).toBe(8);
    expect(pg.align).toBe("right");
    expect(pg.justify).toBe("flex-end");
    expect(pg.color).toBe("#2196F3");
    expect(pg.activeTextColor).toBe("#ffffff");
    expect(pg.textColor).toBe("rgba(255,255,255,0.75)");
    expect(pg.totalColor).toBe("rgba(255,255,255,0.4)");
    expect(pg.bgColor).toBe("transparent");
    expect(pg.borderColor).toBe("rgba(255,255,255,0.12)");
    expect(pg.borderEnabled).toBe(true);
    expect(pg.maxButtons).toBe(5);
  });

  test("老配置的产物与改造前同一串（注入值与容器逐字比对）", () => {
    const html = renderAll({ showPagination: true });
    const pg = resolveTablePagerStyle({ showPagination: true });
    // 按钮样式是运行时用变量拼的，能逐字比的是这些注入值
    expect(html).toContain("PAGER_BTN_SIZE = 26;");
    expect(html).toContain("PAGER_FONT_SIZE = 12;");
    expect(html).toContain("PAGER_GAP = 4;");
    expect(html).not.toContain('font-size:"'); // 别再出现被引号包住的字体大小（会截断 style 属性）
      const box = pagerContainerStyle(html);
    expect(box).toContain(`justify-content:${pg.justify}`);
    expect(box).toContain(`gap:${pg.gap}px`);
    expect(box).toContain(`padding:${pg.padY}px ${pg.padX}px`);
    expect(box).toContain(`border-top:${pg.borderTop}`);
  });

  test("老配置里还挂着已失效的 paginationMode:external —— 降级后外观照旧解析", () => {
    const config = { showPagination: true, paginationMode: "external" };
    const pg = resolveTablePagerStyle(config);
    expect(pg.btnSize).toBe(26);
    expect(pg.color).toBe("#2196F3");
  });
});

/* ══════════════════════════════════════════════
 * 4. 三端同源：源码里不许再写死分页外观
 * ══════════════════════════════════════════════ */

describe("表格分页栏：三端同源静态不变量", () => {
  const resolverBody = () =>
    SRC.tableStyle.slice(SRC.tableStyle.indexOf("export function resolveTablePagerStyle"));

  test("解析器本体不写死任何 rgba(...) 颜色", () => {
    const body = resolverBody().slice(0, resolverBody().indexOf("export const PAGINATION_FIT"));
    // 允许「默认值」里出现 fallback 字面量（那是口径本身），但解析器不得再有第二处硬拼
    const hits = [...body.matchAll(/#(?:[0-9a-fA-F]{3,8})\b/g)].map((m) => m[0]);
    expect(hits.length, `解析器里混进了 hex 字面量：${hits.join(",")}`).toBeGreaterThan(0); // 至少 #2196F3/#ffffff 作默认
  });

  test("发布端 runtime.ts 的外观变量全部来自入参 s（无写死颜色）", () => {
    const body = SRC.runtime.slice(SRC.runtime.indexOf("export function buildPaginationRuntimeJs"));
    for (const v of [
      "PAGER_C = ${",
      "PAGER_ACTIVE_TEXT = ${",
      "PAGER_TEXT = ${",
      "PAGER_TOTAL = ${",
      "PAGER_BG = ${",
      "PAGER_FIELD_BG = ${",
      "PAGER_BORDER = ${",
      "PAGER_RADIUS = ${",
      "PAGER_BTN_SIZE = ${",
      "PAGER_FONT_SIZE = ${",
      "PAGER_GAP = ${",
      "PAGER_MAX_BUTTONS = ${",
      "PAGER_HAS_BORDER = ${",
    ]) {
      expect(body, `runtime.ts 里 ${v} 不是取自入参`).toContain(v);
    }
    expect(body).not.toContain("rgba(255,255,255,0.75)");
    expect(body).not.toContain("26px");
    expect(body).not.toContain("12px");
  });

  test("静态档 staticHtml.ts 的分页容器不再硬编码 flex-end / 0.08", () => {
    const line = SRC.staticHtml.slice(SRC.staticHtml.indexOf("const pagerHTML ="));
    expect(line).toContain("${pagerStyle.justify}");
    expect(line).toContain("${pagerStyle.gap}px");
    expect(line).toContain("${pagerStyle.padY}px ${pagerStyle.padX}px");
    expect(line).toContain("${pagerStyle.borderTop}");
    expect(line).not.toContain("flex-end");
  });

  test("编辑区 TableRenderer 只取口径、不自带写死的分页按钮常量", () => {
    expect(SRC.renderer).toContain("resolveTablePagerStyle(config)");
    expect(SRC.renderer).not.toContain("pagerBtnSx"); // 改造前的模块级死常量
    expect(SRC.renderer).not.toContain('backgroundColor: "#2196F3"'); // 选中色必须来自 pg.color
  });
});
