// @vitest-environment jsdom
/**
 * 树形表格 tree-table 富渲染列（P2-c）：link 可点 / image 缩略图 / status 徽标。
 * 范式：eval 真实产物 + 派发真实 click；静态断言查「接线」，
 * 运行时值（链接/徽标/格式化混排）查 DOM。
 *
 * 关键契约：
 *  ① 老实例/纯文本列 → richOn=false → 不注入 cellRich/CSS，buildRow 走原路径（逐字节不变）；
 *  ② link 列点链接只导航，不连带选中/展开（行级 closest('a') 守卫）；
 *  ③ URL 过协议白名单（http/https/data）：link 非法协议 → #unsafe；image 非法协议 → 不渲染；
 *  ④ **富类型列不得绕过 P0 格式化**：richOn 开启后 date/number 等列仍走 cellDisp
 *     （此前 cellRich 对非富类型直接 esc(String(v))，配了 format 不生效）。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: "[]", defaultExpandLevel: 0, virtual: false, ...config },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; }, 30_000);
afterEach(() => { document.documentElement.innerHTML = ""; });

function boot(html: string) {
  document.documentElement.innerHTML = html;
  for (const s of Array.from(document.querySelectorAll("script"))) eval(s.textContent || "");
}

const RICH_DATA = JSON.stringify([
  { label: "src", size: 1280, url: "https://example.com/src", status: "active", children: [
    { label: "a.ts", size: 512, url: "https://example.com/a", status: "error" },
  ] },
  { label: "docs", size: 64, url: "https://example.com/docs", status: "done" },
]);

const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];
// 数据列单元格。⚠️ 树格是 `-cell -tree` 双类 → [class*="-cell"] 会误抓树格，
// 必须用 class$="-cell"（结尾匹配）排除树格（表头是 -hd、复选框是 -box，均不匹配）
const dataCells = (row: HTMLElement) => Array.from(row.querySelectorAll('[class$="-cell"]')) as HTMLElement[];

describe("tree-table 富渲染列（P2-c）", () => {
  test("① 老实例/纯文本列 → 无富渲染注入（门控零泄漏）", () => {
    const html = render({ data: RICH_DATA, columns: JSON.stringify([{ field: "size", header: "大小" }]) });
    expect(html, "纯文本列不应注入 cellRich").not.toContain("cellRich");
    expect(html, "纯文本列不应注入富渲染 CSS").not.toContain("-clink");
    expect(html, "纯文本列不应注入富渲染 CSS").not.toContain("-cimg");
    expect(html, "纯文本列不应注入富渲染 CSS").not.toContain("-cstatus");
    boot(html);
    // 富渲染未开 → size 列按纯文本渲染（无 <a>/<img>/徽标）
    const cells = dataCells(rowEls()[0]);
    expect(cells[0].querySelector("a"), "不应有链接").toBeNull();
    expect(cells[0].querySelector("img"), "不应有图片").toBeNull();
    expect(cells[0].textContent).toBe("1280");
  });

  test("② link 列 → 渲染 <a>；点链接不选中/不展开行", () => {
    // hash 链接：jsdom 可实现 hash 变更（外部 URL 会触发未实现的 navigation 噪音）
    const data = JSON.stringify([
      { label: "src", url: "#sec", children: [{ label: "a.ts", url: "#a" }] },
      { label: "docs", url: "#d" },
    ]);
    const html = render({ data, columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]) });
    expect(html, "link 列应注入 cellRich").toContain("function cellRich");
    expect(html, "link 列应注入 clink CSS").toContain("-clink");
    boot(html);
    // 初始折叠（defaultExpandLevel 0）：src / docs 两行
    expect(rowEls().length, "初始折叠 2 行").toBe(2);
    const link = () => rowEls()[0].querySelector("a") as HTMLElement;
    expect(link().getAttribute("href")).toBe("#sec");
    expect(link().textContent).toBe("#sec");
    // 点链接：不连带选中/展开（发布端行级 closest('a') 守卫）
    link().click();
    expect(rowEls()[0].getAttribute("aria-selected"), "点链接不应选中行").toBe("false");
    expect(rowEls()[0].getAttribute("aria-expanded"), "点链接不应展开行").toBe("false");
    expect(rowEls().length, "点链接不应展开出子行").toBe(2);
    // 点行本身（树格，非链接区）照常选中 + 展开
    (rowEls()[0].querySelector('[class*="-tree"]') as HTMLElement).click();
    expect(rowEls()[0].getAttribute("aria-selected"), "点行应选中").toBe("true");
    expect(rowEls()[0].getAttribute("aria-expanded"), "点分支行应展开").toBe("true");
    expect(rowEls().length, "点行后应展开出子行").toBe(3);
  });

  test("③ openNewTab → 链接带 target=_blank rel=noopener", () => {
    const html = render({ data: RICH_DATA, openNewTab: true, columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]) });
    expect(html, "openNewTab 应烘 target=_blank").toContain('target="_blank"');
    boot(html);
    const link = rowEls()[0].querySelector("a") as HTMLElement;
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener");
  });

  test("④ image 列 → 渲染 <img>；非白名单协议 → 不渲染", () => {
    const html = render({ data: RICH_DATA, columns: JSON.stringify([{ field: "url", header: "图", type: "image" }]) });
    boot(html);
    const img = rowEls()[0].querySelector("img") as HTMLElement;
    expect(img, "https 图片应渲染").not.toBeNull();
    expect(img.getAttribute("src")).toBe("https://example.com/src");
    // javascript: 协议 → 白名单外 → 不渲染 img
    boot(render({
      data: JSON.stringify([{ label: "x", url: "javascript:alert(1)" }]),
      columns: JSON.stringify([{ field: "url", header: "图", type: "image" }]),
    }));
    expect(rowEls()[0].querySelector("img"), "javascript: 不应渲染图片").toBeNull();
  });

  test("⑤ status 列 → 渲染徽标 <span>", () => {
    const html = render({ data: RICH_DATA, columns: JSON.stringify([{ field: "status", header: "状态", type: "status" }]) });
    expect(html, "status 列应注入 cstatus CSS").toContain("-cstatus");
    boot(html);
    const badge = rowEls()[0].querySelector('[class*="-cstatus"]') as HTMLElement;
    expect(badge, "status 列应渲染徽标").not.toBeNull();
    expect(badge.textContent).toBe("active");
  });

  test("⑥ link 非白名单协议 → href=#unsafe 占位", () => {
    boot(render({
      data: JSON.stringify([{ label: "x", url: "javascript:alert(1)" }]),
      columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]),
    }));
    const link = rowEls()[0].querySelector("a") as HTMLElement;
    expect(link, "非法协议仍渲染 <a>（占位）").not.toBeNull();
    expect(link.getAttribute("href")).toBe("#unsafe");
  });

  test("⑦ 富类型列 + number 格式列混排 → 格式列仍走 cellDisp（不得绕过 P0 格式化）", () => {
    // 回归锁：richOn 曾对非富类型列直接 esc(String(v)) → 1280 不显示 1280.00
    const html = render({
      data: RICH_DATA,
      columns: JSON.stringify([
        { field: "size", header: "大小", type: "number", format: "2" },
        { field: "url", header: "链接", type: "link" },
      ]),
    });
    boot(html);
    const cells = dataCells(rowEls()[0]);
    expect(cells[0].textContent, "number 格式列应显示 1280.00（cellDisp 未被绕过）").toBe("1280.00");
    expect(cells[1].querySelector("a"), "link 列仍富渲染").not.toBeNull();
    expect(cells[1].querySelector("a")!.textContent).toBe("https://example.com/src");
  });
});
