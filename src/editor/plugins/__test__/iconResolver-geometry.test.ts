import { test, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { resolveIcon } from "../../../editor/plugins/IconResolver";
import { MATERIAL_ICON_PATHS } from "../../../codegen/materialIcons";

/**
 * 几何表兜底必须补 <svg> 外壳（2026-10-06）
 *
 * 【起因】用户贴 DOM 报「有些图标是空的」：白名单图标渲染成
 *   `<div class="MuiBox-root"><path d="..."/></div>`
 * —— **裸 path，没有 <svg> 外壳** → 没有 viewBox、没有尺寸 → 不显示。
 *
 * 【真根因】`MATERIAL_ICON_PATHS` 的每个值是**裸几何**（`<path d="…"/>`），
 * 它要能被 codegen 拼进 `<svg viewBox>` 里复用，所以**刻意不含外壳**。
 * 而 `renderSvgIcon` 服务的是「用户上传的完整 SVG 字符串」，**期待带外壳**，
 * 且样式里有 `"& svg": { width: "100%" ... }` —— 说明它本就在等一个 <svg>。
 * 两者语义错配 → 裸 path。
 *
 * 【影响面】几何表 191 个 − LIGATURE_MAP(MUI 组件) 141 个 = **50 个图标**，
 * 含日历白名单里的 celebration / cake / event / today / flag / favorite /
 * hotel / restaurant / coffee。
 */

test("几何表兜底的 50 个图标都有 <svg> 外壳（不再是裸 path）", () => {
  // 找出「只有几何、没有 MUI 组件」的那批 = 走兜底分支的
  const all = Object.keys(MATERIAL_ICON_PATHS);
  expect(all.length, "几何表不应为空").toBeGreaterThan(100);

  const bad: string[] = [];
  for (const name of all) {
    const html = renderToStaticMarkup(resolveIcon(`material:${name}`, "folder", 18));
    // 判据：必须是 <svg ...>…</svg> 结构，不能只有裸 <path>
    if (!/<svg[^>]*>/.test(html)) bad.push(name);
  }
  expect(bad, `这些图标渲染不出 <svg> 外壳（会显示为空白）: ${bad.join(", ")}`).toEqual([]);
});

test("兜底分支的 SVG 带 viewBox（没有 viewBox 浏览器无法定位）", () => {
  const html = renderToStaticMarkup(resolveIcon("material:celebration", "folder", 18));
  expect(html).toContain('viewBox="0 0 24 24"');
  // path 必须真的在里面
  expect(html).toMatch(/<svg[^>]*>\s*<path/);
});

test("上传的完整 SVG 字符串不被二次包裹（renderSvgIcon 语义不变）", () => {
  // 模拟「用户上传的 SVG」：已带 <svg> 外壳，走 svg 分支
  const uploaded = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/></svg>';
  const html = renderToStaticMarkup(resolveIcon(uploaded, "folder", 18));
  // 只能是 1 个 <svg>，不能变成 <svg><svg>
  const count = (html.match(/<svg/g) || []).length;
  expect(count, `不该重复包裹 <svg>（实际 ${count} 个）`).toBe(1);
});

test("有 MUI 组件的图标走组件分支（行为不变，不被兜底分支抢走）", () => {
  // star 在 LIGATURE_MAP 里 → 应渲染成 MUI svg（带 data-testid）
  const html = renderToStaticMarkup(resolveIcon("material:star", "folder", 18));
  expect(html).toContain("<svg");
  expect(html, "star 应仍走 MUI 组件分支").toContain('data-testid="StarIcon"');
});

test("未收录的名字仍降级到 widgets（永不空白）", () => {
  const html = renderToStaticMarkup(resolveIcon("material:no_such_icon_xyz", "folder", 18));
  expect(html).toContain("<svg");
  expect(html, "未收录应回退 widgets").toContain('data-testid="WidgetsIcon"');
});
