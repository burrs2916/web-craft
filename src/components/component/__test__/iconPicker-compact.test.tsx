import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { IconPicker } from "../IconPicker";

/**
 * IconPicker 窄栏布局（2026-10-06）
 *
 * 【起因】用户实测反馈「卡空间的布局太局促了没有展开」，并贴了真实 DOM：
 * 展开后的 IconPicker 里，Material 网格是 `repeat(6, 1fr)` + `maxHeight: 150`。
 *
 * 【量出来的约束】属性面板 `PanelWrapper width={280}`（EditorPropertyPanel/index.tsx:226），
 * 减去缩放，可用宽约 260px。而网格高度写死 150px —— 上面还有搜索框 + 「最近使用」
 * + 三档页签，真正留给图标的可视高度被压到 **4 行左右**，找 `cake` 要滚很久。
 *
 * 【修法】加 `compact` prop：窄栏 4 列 + 260px 高（每格更大更好认、一屏更多行）；
 * 宽栏（普通表单）保持 6 列/150px 不变 —— **零回归**。
 *
 * ⚠️ 判据必须解析产物里的 **emotion 类 → CSS**，不能只查字符串：
 * 列数/高度是运行时算出来的（`gridCols(compact)`），源码里查不到具体数字。
 */

function emotionCss(html: string): string {
  // emotion 会把样式内联成 <style data-emotion="css ...">…</style>
  return (html.match(/<style data-emotion="css[^"]*">([\s\S]*?)<\/style>/g) || [])
    .map((s) => s.replace(/<[^>]+>/g, ""))
    .join("\n");
}

describe("IconPicker compact：窄栏不该被压成 4 行", () => {
  test("compact 打开时列数更少、高度更大（窄栏体感）", () => {
    const compact = renderToStaticMarkup(
      // 传一个空 search 无关；这里只验 Material 档默认 DOM
      <IconPicker hideCaption compact value="" onChange={() => {}} />,
    );
    const wide = renderToStaticMarkup(<IconPicker hideCaption value="" onChange={() => {}} />);

    const pick = (html: string) => {
      const css = emotionCss(html);
      const cols = [...css.matchAll(/grid-template-columns:\s*repeat\((\d+),\s*1fr\)/g)].map((m) => Number(m[1]));
      const heights = [...css.matchAll(/max-height:\s*(\d+)px/g)].map((m) => Number(m[1]));
      return { cols, heights };
    };
    const c = pick(compact);
    const w = pick(wide);
    // 窄栏：列数更少、存在更高的网格（>200）
    expect(c.cols.length, "应渲染出网格").toBeGreaterThan(0);
    expect(Math.min(...c.cols), "compact 列数应比宽栏少").toBeLessThan(Math.min(...w.cols));
    expect(Math.max(...c.heights), "compact 应有更高的网格").toBeGreaterThan(200);
  });

  test("不传 compact 时行为不变（6 列 / 150px —— 零回归）", () => {
    const html = renderToStaticMarkup(<IconPicker hideCaption value="" onChange={() => {}} />);
    const css = emotionCss(html);
    const cols = [...css.matchAll(/grid-template-columns:\s*repeat\((\d+),\s*1fr\)/g)].map((m) => Number(m[1]));
    const heights = [...css.matchAll(/max-height:\s*(\d+)px/g)].map((m) => Number(m[1]));
    // 宽栏保持原样
    expect(cols).toContain(6);
    expect(heights).toContain(150);
    expect(Math.max(...heights), "宽栏不该被一起放大").toBeLessThan(200);
  });

  test("源码里网格列数/高度不再是写死数字（跟着 compact 走）", () => {
    const SRC = fs.readFileSync(path.resolve(__dirname, "../IconPicker.tsx"), "utf8");
    // 不该再有写死的 repeat(6, 1fr) / repeat(8, 1fr)
    expect(SRC, "列数不该写死").not.toMatch(/gridTemplateColumns:\s*"repeat\(\d+, 1fr\)"/);
    expect(SRC, "应有 compact 开关").toContain("const gridCols = (compact: boolean)");
    expect(SRC, "应有高度开关").toContain("const gridMaxH = (compact: boolean)");
  });

  test("IconTriggerRow 展开时传了 compact（不然窄栏优化等于没做）", () => {
    const SRC = fs.readFileSync(
      path.resolve(__dirname, "../../../editor/components/IconTriggerRow.tsx"),
      "utf8",
    );
    /**
     * ⚠️ 不能只 `toContain("compact")` —— 文件里的**注释**就写了 compact，
     * 变异删掉 JSX 上的属性后测试照样绿（实测踩过，又一个假绿）。
     * 正解：只看传参那一行本身，且要求它是**独立的 JSX 属性**（前面是换行/空白）。
     */
    const jsxAttr = /<IconPicker[\s\S]{0,400}?\n\s+compact\b/;
    expect(
      SRC,
      "IconTriggerRow 应给 IconPicker 传 compact 属性（否则 280px 属性栏里还是 6 列/150px）",
    ).toMatch(jsxAttr);
  });
});
