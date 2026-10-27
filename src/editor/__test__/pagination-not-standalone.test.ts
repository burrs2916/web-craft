/**
 * 契约锁：分页**不是一个能独立使用的组件**，它是表格的启动项。
 *
 * ── 为什么锁 ──
 * 「分页」曾经注册成一个可拖组件（`type: "pagination"`），能自由摆位、外观字段更全，
 * 但它翻页只改自己的 `.is-active`、从不与表格通信 —— 用户拖出来点页码，表格纹丝不动，
 * 等于一个"好看的摆设"。真正自洽的那条路是表格自己画分页栏（`table.showPagination`），
 * 翻页也真的切行，还自带「每页条数 / 快速跳转 / 前端切页 or 接口分页」。
 *
 * 本锁把「独立分页器不存在」这件事钉死，同时保证两件事不被顺手改坏：
 *   1. 老场景里拖过分页器的页面**还能渲染、还能发布**（组件与 codegen 都已删除，
 *      缺 codegen 时引擎出占位符而不是整页崩）；
 *   2. 老 config 里的 `paginationMode: "external"` **降级为表格内置分页**（开没开
 *      `showPagination` 就照旧翻不翻页），并且面板给 warn 说清楚，不许静默。
 */
import { describe, expect, it, beforeAll } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { componentRegistry, registerBuiltinComponents } from "../registry";
import { initBuiltinCodegens, getCodegen } from "../../codegen/components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../../codegen/types";
import { readPaginationSource } from "../data/paginationLink";

// 组件是 lazy 注册的，不先 registerBuiltinComponents() 读到的是空表
beforeAll(() => {
  registerBuiltinComponents();
  initBuiltinCodegens();
});

const TABLE = "src/editor/registerTableComponents.ts";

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
  const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as unknown as CodegenContext;
  return fn!(comp(config), ctx) + (ctx.pageScripts as unknown as string[]).join("\n");
}

/** 表格 schema 里按 key 取字段 */
function tableField(key: string) {
  return (componentRegistry.get("table")?.configSchema ?? []).find((f) => f.key === key);
}

const TABLE_DATA = { columns: [{ field: "a", header: "A" }], data: [{ a: 1 }, { a: 2 }, { a: 3 }, { a: 4 }, { a: 5 }] };

describe("契约锁：独立分页组件已彻底删除", () => {
  it("注册表里没有 pagination 组件（不是 enabled:false，是根本没注册）", () => {
    expect(componentRegistry.get("pagination"), "分页器组件又长回来了").toBeUndefined();
    expect(componentRegistry.getEnabled().every((d) => d.type !== "pagination")).toBe(true);
  });

  it("发布端也没有 pagination 的 codegen（老页面缺失处引擎出占位符，不崩整页）", () => {
    expect(getCodegen("pagination"), "分页器 codegen 被注册回来了").toBeFalsy();
    expect(existsSync(join(process.cwd(), "src/codegen/components/pagination.ts"))).toBe(false);
    expect(existsSync(join(process.cwd(), "src/editor/renderers/PaginationRenderer.tsx"))).toBe(false);
  });

  it("分页链路的事件与认领代码全部清干净（留着就是死代码 + 误导）", () => {
    const files = [
      "src/editor/data/paginationLink.ts",
      "src/editor/renderers/TableRenderer.tsx",
      "src/codegen/components/table/index.ts",
      "src/codegen/components/table/mountScript.ts",
      "src/codegen/components/table/staticScripts.ts",
      "src/codegen/components/table/staticHtml.ts",
    ];
    for (const f of files) {
      const s = readFileSync(join(process.cwd(), f), "utf8");
      expect(s, `${f} 还留着 external 分页器的残留`).not.toContain("externalPagerSubscriberRuntime");
      expect(s, `${f} 还留着分页事件名`).not.toContain("wc:page-change");
      expect(s, `${f} 还留着隐藏分页栏的开关`).not.toContain("HIDE_PAGER_UI");
      expect(s, `${f} 还留着隐藏类`).not.toContain("pager-hidden");
    }
  });
});

describe("契约锁：分页入口只剩表格的启动项", () => {
  it("表格 schema 有「显示分页」这个 toggle，且和外观字段一起归到「分页」组", () => {
    const f = tableField("showPagination");
    expect(f, "表格 schema 丢了 showPagination").toBeTruthy();
    expect(f!.type).toBe("toggle");
    // 分页能力整组收编进表格后，开关与外观字段同组（此前开关混在「交互」里，
    // 外观字段压根不存在 —— 独立分页器删掉后它们一起消失了）。
    expect(f!.group).toBe("分页");
  });

  it("面板不再给出指不到东西的 external 档位与 targetId 字段", () => {
    const schema = componentRegistry.get("table")?.configSchema ?? [];
    const mode = tableField("paginationMode");
    expect(mode, "表格 schema 丢了 paginationMode").toBeTruthy();
    const values = (mode!.options ?? []).map((o) => o.value);
    expect(values).toContain("builtin");
    expect(values).toContain("off");
    expect(values).not.toContain("external");
    expect(schema.some((f) => f.key === "paginationTargetId")).toBe(false);
  });

  it("翻页取数两个档位都在（前端切页 / 接口分页）", () => {
    const values = (tableField("pagingFetch")!.options ?? []).map((o) => o.value);
    expect(values).toContain("client");
    expect(values).toContain("server");
  });
});

describe("契约锁：老 external 配置降级为内置分页，且必须说出来", () => {
  it("readPaginationSource：external 降级后看的是表格自己的开关（能翻页，不是死配置）", () => {
    // 分页器组件删了，external 指不到任何东西；降级后翻页与否只看 showPagination：
    //   开了开关 → 内置分页照旧能翻；没开 → 本来就没页码，也不该凭空冒出来。
    expect(readPaginationSource({ paginationMode: "external", paginationTargetId: "pg-1", showPagination: true })).toBe("builtin");
    expect(readPaginationSource({ showPagination: true })).toBe("builtin");
    expect(readPaginationSource({ paginationMode: "external", paginationTargetId: "pg-1" })).toBe("off");
    expect(readPaginationSource({ showPagination: false })).toBe("off");
  });

  it("面板上挂了 diagnose：external 老配置给 warn，不许静默降级", () => {
    const s = readFileSync(join(process.cwd(), TABLE), "utf8");
    const i = s.indexOf('key: "showPagination"');
    expect(i).toBeGreaterThan(-1);
    const block = s.slice(i, i + 1600);
    expect(block).toContain('c.paginationMode === "external"');
    expect(block).toContain('level: "warn"');
  });

  it("产物：老 external 配置照样画分页栏（不是「表格没页码也没人翻页」）", () => {
    const html = render("table", {
      showPagination: true,
      paginationMode: "external",
      paginationTargetId: "pg-1",
      tableData: TABLE_DATA,
    });
    expect(html).toMatch(/<div id="[^"]*-pager"/);
    expect(html).not.toContain("pager-hidden");
    expect(html).not.toContain("wc:page-change");
  });
});
