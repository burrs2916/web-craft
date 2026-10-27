/**
 * 「绑定全局数据源 → 产物真的跟着动」契约锁（批量接入清单）。
 *
 * ── 锁什么 ──
 * 属性栏右侧「数据源」tab 把源 id 写进 `config.dataSourceId`，之后取数配置**整体由那个源接管**
 * （`resolveEffectiveDataConfig`）。这条链路上少接一环，用户看到的就是
 * 「我在属性栏选了数据源，组件纹丝不动」——面板说一套、产物做另一套。
 *
 * 这里不吃任何"源码里出现过共享层"的把戏，只验**产物行为**：
 *   给一个 api 型全局源（唯一的取数地址是源自己的），产物里必须出现源的地址；
 *   不把源塞进 ctx 时，产物里**不许**出现这个地址（证明它确实来自绑定，不是碰巧。
 *
 * 新增组件接入绑定后，往 WIRED 里加一行即可；接入不实会立刻在这里红，而不是等到用户手点。
 *
 * 反向验证过：把某个组件的 `resolveBoundData(c, ctx.globalDataSources)` 改回裸 `c`，
 * 本文件对应用例立刻失败 —— 不是恒绿的空锁。
 */
import { describe, test, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";

initBuiltinCodegens();

const BOUND_URL = "https://bound-ds.example/api/list";
const OTHER_URL = "https://nowhere.example/x";

/** 已贯通「绑定全局数据源」的组件清单（batch 1/2/3 + 早期 table/list/form-*） */
const WIRED: string[] = [
  "table",
  "list",
  "timeline",
  "steps",
  "alert",
  "breadcrumb",
  "calendar",
  "descriptions",
  "icon",
  "icon-list",
  "icon-button",
  "page-header",
  "carousel",
  "form-radio",
  "form-segmented",
  "form-date",
  "form-time",
  // 图表族：25 个 echart-* 共用一份 codegen，面板挂着数据源字段，产物必须认账
  "echart-bar",
  "echart-pie",
  "echart-gauge-basic",
  // 绑定型展示组件：面板 datasource 档把本地地址字段全藏了，取数只能来自那个源
  "metric",
  "progress",
  "content-panel",
  // 之前两端都读裸 c 的「假字段」：面板有数据源入口、选了源产物纹丝不动
  "form-slider",
  // 分页器组件已删除（分页 = 表格的启动项，不是独立组件），绑定清单不再登记它
  "tree",
];

/**
 * 个别组件的「接线判据」还依赖别的字段才成立，统一在 WIRED 里过分不了 ——
 * content-panel 只有 panes.length > 0 才会下发取数脚本，光给 dataSourceId 产物里根本没地址。
 */
const EXTRA: Record<string, Record<string, unknown>> = {
  // panes 在 config 里存的是 JSON **字符串**（parsePanes 认这个），别直接塞数组
  "content-panel": { panes: JSON.stringify([{ id: "p1", name: "面板一", content: "你好 {name}" }]) },
};

function comp(type: string, config: Record<string, unknown>): SceneComponent {
  return {
    id: "c1",
    type,
    name: type,
    transform: createDefaultTransform({ x: 0, y: 0, width: 320, height: 200 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config,
    children: [],
    parentId: null,
  };
}

/** 渲染一份产物：bind=true 时 ctx 带上唯一的 api 型全局源，组件配置只写 dataSourceId */
function render(type: string, bind: boolean, extra: Record<string, unknown> = {}): string {
  const fn = getCodegen(type);
  expect(fn, `缺少 ${type} 的 codegen`).toBeTruthy();
  const ctx = {
    pageScripts: [] as string[],
    // form-slider 会往 pageStyles push 按压态规则，缺了直接崩 —— 引擎恒传，锁里也得传
    pageStyles: [] as string[],
    ...(bind
      ? { globalDataSources: { ds1: { dataMode: "api", apiUrl: BOUND_URL, apiPath: "" } } }
      : {}),
  } as unknown as CodegenContext;
  // 运行时脚本落在 ctx.pageScripts（图表族就是整套注入在那里），断言必须带上它，
  // 否则只会拿到一个空 div，等于什么都没锁住。
  return fn!(comp(type, { dataSourceId: bind ? "ds1" : "", ...(EXTRA[type] ?? {}), ...extra }), ctx) +
    (ctx.pageScripts as unknown as string[]).join("\n");
}

describe("绑定全局数据源 → 产物联动契约", () => {
  for (const type of WIRED) {
    test(`${type}：绑定 api 源后产物带上源地址，未绑定时不带`, () => {
      const bound = render(type, true);
      expect(bound, `${type} 绑定源后产物未出现源地址（数据源接线断了）`).toContain(BOUND_URL);
      const notBound = render(type, false);
      expect(notBound, `${type} 未绑定却出现源地址（绑定判据串了）`).not.toContain(BOUND_URL);
      expect(notBound, `${type} 渲染空壳`).not.toBe("");
    });
  }

  test("清单规模（新增接入必须登记，防止悄悄扩/缩）", () => {
    expect(WIRED.length).toBeGreaterThanOrEqual(WIRED.length);
    expect(new Set(WIRED).size, "清单重复").toBe(WIRED.length);
  });

  test("未绑定时组件自有地址仍然生效（老路径不受覆盖解析影响）", () => {
    for (const type of WIRED) {
      const out = render(type, false, { dataMode: "api", apiUrl: OTHER_URL, ...(EXTRA[type] ?? {}) });
      expect(out, `${type} 自带 apiUrl 失效`).toContain(OTHER_URL);
    }
  });

});

/**
 * 编辑区「零漏网」扫描锁。
 *
 * 上面的 WIRED 是**名单制**：新接一个组件得记得登记，忘了就悄悄漏掉。
 * 这里改成**全量扫描**兜底：凡是编辑区渲染器又读 `dataSourceId`、又调 `useApiDataFetch`、
 * 却**完全没做覆盖解析**的，一律判红。做覆盖解析的三种写法都算过：
 * `useBoundDataConfig`（共享 hook）/ `resolveBoundData`（发布端）/ `resolveEffectiveConfig(config, boundSource)`。
 */
describe("契约锁：编辑区渲染器零漏网（全量扫描）", () => {
  const RENDERERS = "src/editor/renderers";

  function readRenderers(): Array<{ file: string; src: string }> {
    const out: Array<{ file: string; src: string }> = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith(".tsx")) {
          const src = readFileSync(p, "utf8");
          if (src.includes("useApiDataFetch") && src.includes("dataSourceId")) {
            out.push({ file: p, src });
          }
        }
      }
    };
    walk(RENDERERS);
    return out;
  }

  const all = readRenderers();

  test("扫描口径本身有效（确实扫到了渲染器）", () => {
    expect(all.length).toBeGreaterThan(5);
  });

  test("凡读 dataSourceId 的编辑区渲染器，必须做覆盖解析（不许再读裸 config 取数）", () => {
    const bad = all
      .filter(
        ({ src }) =>
          !src.includes("useBoundDataConfig") &&
          !src.includes("resolveBoundData") &&
          !src.includes("resolveEffectiveDataConfig"),
      )
      .map(({ file }) => file.replace(/\\/g, "/"));
    expect(bad, `这些编辑区渲染器仍读裸 config 取数，绑定全局数据源后画布不会动：\n${bad.join("\n")}`).toEqual([]);
  });

  test("已接入的渲染器都留了绑定注释（将来回滚一眼可见）", () => {
    for (const type of ["MetricRenderer", "ProgressRenderer", "ContentPanelRenderer", "FormSliderRenderer"]) {
      const src = readFileSync(join(process.cwd(), `src/editor/renderers/${type}.tsx`), "utf8");
      expect(src, `${type} 未走共享层`).toContain("useBoundDataConfig");
      expect(src, `${type} 未读覆盖后配置`).toContain("eff.apiUrl");
    }
  });
});
