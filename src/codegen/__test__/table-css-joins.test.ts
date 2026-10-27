import { describe, expect, test } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

initBuiltinCodegens();

/**
 * 表格发布产物 **CSS 声明粘连** 契约锁。
 *
 * 背景：`cssText()` 的序列化结果**末尾不带分号**（`a:1;b:2` —— 作为 style 属性整体时是正确的），
 * 但产物里有若干处把它当"还能继续往下拼的片段"来用，于是在交界处粘成
 * `white-space:nowraptext-align:right` / `white-space:nowrapwidth:36px` ——
 * **整条声明作废**（浏览器解析到非法字符就丢弃该声明），单元格的对齐/宽高/白空格全部失效。
 *
 * 契约：凡是 `cssText(...)` 结果后面还要接其它声明的位置，交界处必须补一个完整分号。
 * 本文件直接检查**产物文本**，所以漏补一处都会被抓到（源码里查字符串会漏掉运行时拼接）。
 */

const mk = (config: Record<string, unknown>): SceneComponent => ({
  id: "c1",
  type: "table",
  name: "table",
  transform: createDefaultTransform({ x: 0, y: 0, width: 600, height: 320 }),
  layerId: "l1",
  zIndex: 0,
  locked: false,
  visible: true,
  config,
  children: [],
  parentId: null,
});

const render = (config: Record<string, unknown>) => getCodegen("table")!(mk(config), { pageScripts: [] } as never);

/** 产物里所有 style 属性值 */
const stylesOf = (html: string) => [...html.matchAll(/style="([^"]*)"/g)].map((m) => m[1]);

/**
 * 逐条检查：把 style 内容切段，除最后一段外每段都必须是「一条完整声明」。
 * 判据 = 段内只能有一个 `:`，且冒号前是合法 CSS 属性名（小写字母/连字符），
 * 值部分不允许再出现 `prop:` 这种粘连（属性名后紧跟冒号且前一段没以分号收尾）。
 */
function findBadJoins(html: string): string[] {
  const bad: string[] = [];
  for (const style of stylesOf(html)) {
    // 只做「紧邻两条声明之间没有分号」的检查：段内冒号数 > 1 且冒号之间不含分号 → 粘连
    const parts = style.split(";");
    for (const part of parts) {
      if ((part.match(/:/g) ?? []).length > 1) bad.push(part);
    }
  }
  return bad;
}

describe("表格产物：CSS 声明不得粘连", () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["缺省（无列对齐/无行选择/无展开）", {}],
    [
      "列对齐 + 行选择 + 展开（三条拼接路径全开）",
      {
        columnDefs: [
          { field: "name", header: "名称", type: "text", align: "left" },
          { field: "price", header: "价格", type: "number", align: "right", width: 120 },
        ],
        data: [
          { name: "苹果", price: 5.5 },
          { name: "香蕉", price: 3.2 },
        ],
        showRowSelection: true,
        showRowExpand: true,
        stripeEnabled: true,
        resizableColumns: true,
      },
    ],
    [
      "列差异化样式（align/width/minWidth/fontSize/color/padding 全配齐）",
      {
        tableData: {
          columns: [
            { field: "a", header: "A", align: "left" },
            { field: "b", header: "B", align: "right", width: "160px", minWidth: "80px", fontSize: 15, color: "#f00" },
          ],
          data: [{ a: 1, b: 2 }],
        },
        showHeader: true,
        showRowExpand: true,
      },
    ],
  ];

  for (const [name, cfg] of cases) {
    test(`产物无粘连：${name}`, () => {
      const html = render(cfg);
      const bad = findBadJoins(html);
      expect(bad, `发现粘连声明：${bad.join(" | ")}\nstyle 样例：${stylesOf(html).slice(0, 4).join("\n")}`).toEqual([]);
    });
  }

  test("常见粘连形态被抓（nowrap 后面直接接属性名）", () => {
    // 反向自检：故意造一条粘连，确认上面的判据不是摆设
    const badStyle = "color:#fff;white-space:nowrapwidth:36px;text-align:center";
    expect([...badStyle.split(";")].filter((p) => (p.match(/:/g) ?? []).length > 1)).toEqual(["white-space:nowrapwidth:36px"]);
  });

  test("源码层：交界处有显式分号（防再犯）", () => {
    const read = (p: string) => require("node:fs").readFileSync(p, "utf8") as string;
    const mountScript = read("src/codegen/components/table/mountScript.ts");
    const staticHtml = read("src/codegen/components/table/staticHtml.ts");
    const index = read("src/codegen/components/table/index.ts");
    // 运行时 th/td 拼接点（模板字符串内的字面量是单引号）
    expect(mountScript).toContain('TH_STYLE + ";" + extra + cursorStyle');
    // 模板字符串里的 JS 单引号写法，用正则比对更稳
    expect(mountScript).toMatch(/TH_STYLE \+ ';width:36px/);
    // td 走 tdStyle() 运行时函数（结尾自带分号），拼接处无需补 ";"；锁住别把它也改成裸拼接
    expect(mountScript).toMatch(/tdStyle\(ri, -1\) \+ 'width:36px/);
    expect(staticHtml).toContain('${cssText(baseStyle)};${extra}');
    expect(staticHtml).toContain('${cssText(s.td(ri))};width:36px');
    expect(index).toContain('${thStyle};width:36px');
    expect(index).toContain('${cssText(s.td(ri))};width:36px');
  });
});
