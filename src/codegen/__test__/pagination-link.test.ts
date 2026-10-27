/**
 * 分页口径锁（编辑区 / 发布端同源）。
 *
 * ── 背景 ──
 * 分页在本仓库曾经有两条**从不接线**的轨道：
 *   1. 表格内建分页（`table.showPagination`）—— 会真切行；
 *   2. 独立 `pagination` 分页器组件 —— 能自由摆位、外观更全，但翻页只改自己 `.is-active`，
 *      表格根本收不到通知，用户点上去就是"页码动、表格不动"。
 * 两条并存 = 分页器只是「好看的摆设」→ 产品定性：**分页不是独立组件，是表格的启动项**，
 * 独立分页器组件已删除，`wc:page-change` 那条发/收链路（emitPageChange / 订阅器 / 认领）
 * 随之整体作废。剩下还活着的口径只有两份：
 *   ① 分页来源解析（`readPaginationSource`）  ② 翻页取数 + 分页参数名（`page`/`pageSize`）
 *
 * 本锁只锁活着的这两份，外加一条「external 老配置必须降级」的兜底 ——
 * 分页器没了还留着 external 判据，老页面会变成「表格没页码、也没人翻页」的死配置；
 * 降级后翻页与否只看表格自己的 `showPagination`（分页是表格的启动项，开关只此一处）。
 */
import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import {
  readPaginationSource,
  readPagingFetchMode,
  readPageParamKeys,
  appendPagingQuery,
  appendPagingQueryRuntime,
  PAGE_QUERY_KEY,
  PAGE_SIZE_QUERY_KEY,
} from "../../editor/data/paginationLink";
import { resolveServerTotal } from "../../editor/data/tableData";

initBuiltinCodegens();

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "c1",
    type: "table",
    name: "t",
    transform: createDefaultTransform({ x: 0, y: 0, width: 600, height: 300 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config,
    children: [],
    parentId: null,
  };
}

function render(type: string, config: Record<string, unknown>): string {
  const fn = getCodegen(type);
  expect(fn, `缺少 ${type} 的 codegen`).toBeTruthy();
  const ctx = {
    pageScripts: [] as string[],
    pageStyles: [] as string[],
  } as unknown as CodegenContext;
  return fn!(comp(config), ctx) + (ctx.pageScripts as unknown as string[]).join("\n");
}

const TABLE_DATA = { columns: [{ field: "a", header: "A" }], data: [{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }, { a: 5 }] };

describe("分页口径：来源解析（两端同源）", () => {
  test("未预置 paginationMode 时按 showPagination 推导（老页面行为一字不动）", () => {
    expect(readPaginationSource({ showPagination: true })).toBe("builtin");
    expect(readPaginationSource({ showPagination: false })).toBe("off");
    expect(readPaginationSource({})).toBe("off");
    expect(readPaginationSource(null)).toBe("off");
  });

  test("external 档随独立分页器一起作废：分页与否只由表格自己的开关决定", () => {
    // 分页器组件已删除，external 指不到任何东西。降级后「能不能翻页」不再看 external，
    // 只看表格的 showPagination —— 这才是「分页是表格启动项」的口径：
    //   开了开关 → 降级成内置分页，照旧能翻（不是死配置）；
    //   没开开关 → 本来就不画分页栏，还是 off（分页器没了也不该凭空冒出页码）。
    expect(readPaginationSource({ paginationMode: "external", showPagination: true })).toBe("builtin");
    expect(readPaginationSource({ paginationMode: "external", paginationTargetId: "pg-1", showPagination: true })).toBe("builtin");
    expect(readPaginationSource({ paginationMode: "external" })).toBe("off");
    expect(readPaginationSource({ paginationMode: "external", paginationTargetId: "pg-1" })).toBe("off");
  });

  test("只有 off 与 showPagination=false 才真的不分页；脏值不掉进静默分支", () => {
    expect(readPaginationSource({ paginationMode: "off" })).toBe("off");
    expect(readPaginationSource({ showPagination: false, paginationMode: "builtin" })).toBe("off");
    expect(readPaginationSource({ paginationMode: "wat", showPagination: true })).toBe("builtin");
  });
});

describe("翻页取数：默认前端切页，不偷偷改老页面的请求语义", () => {
  test("档位解析", () => {
    expect(readPagingFetchMode({})).toBe("client");
    expect(readPagingFetchMode({ pagingFetch: "server" })).toBe("server");
    expect(readPagingFetchMode({ pagingFetch: "wat" })).toBe("client");
  });

  test("URL 拼接口径两端同源：注入的运行时函数与编辑区纯函数逐字同结果", () => {
    const src = appendPagingQueryRuntime();
    const injected = new Function(src + "return wcAppendPagingQuery;")() as (
      u: string,
      p?: number,
      s?: number,
    ) => string;
    const cases: Array<[string, number | undefined, number | undefined]> = [
      ["https://a.example/list", 2, 20],
      ["https://a.example/list?page=1", 3, 20], // 已有参数 → 补 &
      ["", 1, 10],
      ["https://a.example/list", 0, 5], // 非法页码夹到 1
    ];
    for (const [url, page, size] of cases) {
      expect(injected(url, page, size)).toBe(appendPagingQuery(url, page, size));
    }
    expect(PAGE_QUERY_KEY).toBe("page");
    expect(PAGE_SIZE_QUERY_KEY).toBe("pageSize");
  });

  test("表格（默认前端切页）：产物不带分页参数、不暴露重取入口（老页面行为一字不改）", () => {
    const html = render("table", {
      dataMode: "api",
      apiUrl: "https://x.example/l",
      showPagination: true,
      tableData: TABLE_DATA,
    });
    expect(html).not.toContain("wcAppendPagingQuery");
    expect(html).not.toContain("__wcTblFetch_");
    expect(html).toContain("SERVER_PAGING = false");
  });

  test("表格（接口分页档）：翻页带 page/pageSize 重新请求", () => {
    const html = render("table", {
      dataMode: "api",
      apiUrl: "https://x.example/l",
      showPagination: true,
      pagingFetch: "server",
      tableData: TABLE_DATA,
    });
    expect(html).toContain("SERVER_PAGING = true");
    expect(html).toContain("wcAppendPagingQuery");
    // 只断言「名字出现过」是假绿：定义被抽掉、只剩调用点，跑起来是 ReferenceError，
    // loader 整个 IIFE 静默不执行。定义与调用点必须同时在。
    expect(html).toContain("function wcAppendPagingQuery");
    expect(html).toContain("wcAppendPagingQuery(fullUrl");
    expect(html).toContain('"__wcTblPager_');
    expect(html).toContain("__wcTblFetch_");
    expect(html).toContain("window[REFETCH_KEY]");
  });
});

describe("分页是表格自己的启动项：产物契约", () => {
  test("表格内置分页：照旧画分页栏，且分页栏 div 不带任何隐藏类", () => {
    const html = render("table", { showPagination: true, tableData: TABLE_DATA });
    expect(html).toMatch(/<div id="[^"]*-pager"/);
    expect(html).not.toContain("pager-hidden");
  });

  test("老 external 配置：降级为内置分页（有页码可翻），不认领任何东西", () => {
    const html = render("table", {
      showPagination: true,
      paginationMode: "external",
      paginationTargetId: "pg-1",
      tableData: TABLE_DATA,
    });
    expect(html).toMatch(/<div id="[^"]*-pager"/);
    expect(html).not.toContain("pager-hidden");
    // 事件链路跟 PaginitionRenderer 一起删了，产物里不该再出现
    expect(html).not.toContain("wc:page-change");
    expect(html).not.toContain("HIDE_PAGER_UI");
  });

  test("不分页档：产物不画分页栏", () => {
    const html = render("table", { showPagination: false, paginationMode: "off", tableData: TABLE_DATA });
    expect(html).not.toContain("-pager");
  });

  test("产物里每段 <script> 都能通过语法解析（注入代码写错是整段静默失效，不是报错）", () => {
    const html = render("table", {
      dataMode: "api",
      apiUrl: "https://x.example/l",
      showPagination: true,
      pagingFetch: "server",
      paginationMode: "external", // 顺带覆盖降级路径：降级后这些分支都被编译掉
      paginationTargetId: "pg-1",
      tableData: TABLE_DATA,
    });
    const blocks = html.match(/<script>[\s\S]*?<\/script>/g) ?? [];
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      const body = block.replace(/^<script>/, "").replace(/<\/script>$/, "");
      expect(() => new Function(body), `产物里有一段脚本语法不合法：${body.slice(0, 80)}`).not.toThrow();
    }
  });
});

describe("面板：口径不另写字面量，失效档位要能说出来", () => {
  test("面板引用的是口径函数与参数名常量，不是硬编码 page/pageSize", () => {
    const panel = readFileSync(join(process.cwd(), "src/editor/registerTableComponents.ts"), "utf8");
    expect(panel).toContain('from "./data/paginationLink"');
    expect(panel).toContain("PAGE_QUERY_KEY");
    expect(panel).toContain('key: "pagingFetch"');
    // 选了接口分页却不是接口模式 = 静默失效，必须有 diagnose 说出来
    expect(panel).toContain("diagnose:");
  });

  test("老 external 配置在面板上要给出 warn（降级了就得说清楚，不能让人继续找那个分页器）", () => {
    const panel = readFileSync(join(process.cwd(), "src/editor/registerTableComponents.ts"), "utf8");
    // 挂在 showPagination 上：external 档位本身已从 options 里撤掉，只剩老 config 能读到它
    const i = panel.indexOf('key: "showPagination"');
    expect(i).toBeGreaterThan(-1);
    expect(panel.slice(i, i + 1200)).toContain('c.paginationMode === "external"');
  });
});

/* ══════════════════════════════════════════════
 * 服务端分页参数名（pagerPageParam / pagerPageSizeParam）
 * ══════════════════════════════════════════════ */

describe("服务端分页参数名", () => {
  test("缺省零回归：page/pageSize 老口径", () => {
    expect(appendPagingQuery("http://a/api", 2, 20)).toBe("http://a/api?page=2&pageSize=20");
    expect(readPageParamKeys({})).toEqual({ page: PAGE_QUERY_KEY, size: PAGE_SIZE_QUERY_KEY });
    // 已有 ? 时补 &
    expect(appendPagingQuery("http://a/api?x=1", 2, 20)).toBe("http://a/api?x=1&page=2&pageSize=20");
  });

  test("自定义参数名（pageNum/size 等真实接口写法）", () => {
    expect(appendPagingQuery("http://a/api", 2, 20, { page: "pageNum", size: "size" })).toBe(
      "http://a/api?pageNum=2&size=20",
    );
    expect(readPageParamKeys({ pagerPageParam: "pageNum", pagerPageSizeParam: "size" })).toEqual({
      page: "pageNum",
      size: "size",
    });
    // 面板清空 → 回落老口径（不许把参数名清没）
    expect(readPageParamKeys({ pagerPageParam: "", pagerPageSizeParam: "" })).toEqual({
      page: PAGE_QUERY_KEY,
      size: PAGE_SIZE_QUERY_KEY,
    });
  });

  test("runtime 源码版把参数名在生成期烧进函数（调用点不再传）", () => {
    expect(appendPagingQueryRuntime()).toContain(JSON.stringify(PAGE_QUERY_KEY));
    const js = appendPagingQueryRuntime("pageNum", "size");
    expect(js).toContain(JSON.stringify("pageNum"));
    expect(js).toContain(JSON.stringify("size"));
  });
});

describe("服务端分页总条数取值（pagerTotalField）", () => {
  const resp = { code: 0, result: { total: 123, records: [1, 2, 3] } };

  test("自定义点路径优先", () => {
    expect(resolveServerTotal(resp, "result.total")).toBe(123);
    expect(resolveServerTotal({ data: { totalCount: 7 } }, "data.totalCount")).toBe(7);
  });

  test("没配/取不到回落顶层兜底键（老行为零回归）", () => {
    expect(resolveServerTotal(resp)).toBeNull(); // 顶层没有 total* 键
    expect(resolveServerTotal({ total: 55 }, "result.total")).toBe(55); // 路径取不到 → 兜底
    expect(resolveServerTotal({ totalCount: 9 }, undefined)).toBe(9);
    expect(resolveServerTotal([1, 2, 3], "")).toBe(3);
  });
});
