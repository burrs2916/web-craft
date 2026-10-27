import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ICON_CATEGORIES, IconPicker } from "../IconPicker";

/**
 * 图标字典 + emoji 判据（2026-10-06）
 *
 * 【起因】用户报「material 和 emoji 中有些图标没有显示出来」。
 *
 * 【emoji 部分的真根因】判据写成了 `&& value.length <= 2`，但 emoji 的 UTF-16 长度差异极大：
 *   `🔑` → 2｜`🛡️` `⏰` `☀️` → 3（**带变体选择符 U+FE0F**）｜`👨‍💼` `👩‍🚀` → 5（**ZWJ 序列**）
 * 全 106 个候选里 **28 个**长度 > 2，于是它们一律走不进 emoji 分支：
 * 预览区渲染出 `<img src="🛡️">` 这种垃圾 → **图标位置空白**，名称回落成原始字符串。
 *
 * 变异实证：把判据退回 `length <= 2` 后，真实 DOM 里只剩 `🔑`，
 * `🛡️` / `👨‍💼` **一个都不渲染**；修好后三个都在。
 *
 * ⚠️ 注意发布端（`iconPipeline.ts` 的 renderMenuIcon / RUNTIME_ICON_RENDERER_JS）
 * 用的是**不带长度限制**的 `\p{Emoji}` —— 所以这个 bug 只在编辑器面板显形，
 * 页面上的 emoji 其实一直是好的。别去"修"发布端。
 */

describe("emoji 判据：不能看长度（28/106 个 emoji 曾因此不显示）", () => {
  // 这三个分别代表三种长度形态，长度都 > 2
  const CASES: Array<[string, string]> = [
    ["🛡️", "带变体选择符 U+FE0F"],
    ["👨‍💼", "ZWJ 组合序列"],
    ["👩‍🚀", "ZWJ 组合序列"],
    ["🗝️", "带变体选择符 U+FE0F"],
  ];

  test("预览区：每种形态都要渲染出 emoji 字形（判据=预览区真的出现该字形）", () => {
    // 前提自检：这些 emoji 的 UTF-16 长度都 > 2，正是旧判据漏掉的那批
    for (const [emoji, why] of CASES) {
      expect(emoji.length, `${emoji}（${why}）长度应 > 2 —— 这正是旧判据漏掉的前提`).toBeGreaterThan(2);
      const html = renderToStaticMarkup(
        React.createElement(IconPicker, { value: emoji, onChange: () => {} }),
      );
      /**
       * ⚠️ 判据必须锁「**预览区**出现该字形」，且不能靠「不存在某个坏标签」来判。
       *
       * 我第一版写的是 `not.toMatch(/<img src="🛡/)`，实测**是假绿**：
       * 变异回旧判据后 DOM 锁一条没红。查真实输出才发现 bug 状态渲染的是
       * **一个 SVG 图标**（`resolveIcon("🛡️")` 把它当 material 名去查表，查不到 → 回退默认图标），
       * 压根没有 `<img>`。也就是说这个 bug 的真实表现是
       * **「显示成了错的图标」而不是「空白」** —— 比空白更隐蔽，用户很难归因。
       *
       * 可靠判据：预览区那个 Typography(body1) 里必须就是 emoji 本身。
       */
      expect(
        html,
        `${emoji}（${why}）预览区应直接渲染该 emoji 字形；否则说明它被当成 material 图标名去查表了`,
      ).toMatch(/MuiTypography-body1[^>]*>[\s\S]{0,12}?<\/p>/);
      // 预览区不能是 svg 图标（那是「当成 material 名」的特征）
      const preview = html.slice(html.indexOf("MuiTypography-body1"));
      expect(preview.slice(0, 80), `${emoji} 预览区不该渲染成 SVG 图标`).not.toContain("<svg");
    }
  });

  test("名称区：变体/ZWJ 的 emoji 也显示字形（不回落成原始字符串路径）", () => {
    for (const [emoji] of [...CASES, ["🔑", "单码点（对照组，本就正常）"] as [string, string]]) {
      const html = renderToStaticMarkup(
        React.createElement(IconPicker, { value: emoji, onChange: () => {} }),
      );
      // 名称至少出现一次（预览或名称区任一即可，但必须出现）
      expect(html, `${emoji} 应出现在面板上`).toContain(emoji);
    }
  });

  test("非 emoji 形态不被误判成 emoji（不能被当成裸 emoji 塞进预览区）", () => {
    // 判据看**预览区**：emoji 分支会渲染一个 <p>…</p>（Typography 包字形）。
    // 名称区出现该字符串是正常的（显示名字），所以不能拿它当判据。
    for (const v of ["material:star", "custom-abc", "https://x.com/a.png", "data:image/png;base64,AA", "abc"]) {
      const html = renderToStaticMarkup(
        React.createElement(IconPicker, { value: v, onChange: () => {} }),
      );
      expect(html, `${v} 不该被当成裸 emoji 渲染成字形`).not.toMatch(/<p[^>]*>[^<]*<\/p>/);
    }
  });

  test("源码里不再出现 `length <= 2` 这种长度判据", () => {
    const SRC = fs.readFileSync(path.resolve(__dirname, "../IconPicker.tsx"), "utf8");
    // 三处旧判据（getDisplayName / renderPreview / 最近使用网格）全部换成 isEmojiIcon
    expect(SRC, "不该再有 emoji 长度判据").not.toMatch(/\\p\{Emoji\}\}?\/u?\.test\([^)]*\)\s*&&\s*[^;]*length\s*<=/);
    expect(SRC, "应统一走 isEmojiIcon 判据").toContain("function isEmojiIcon(icon: string): boolean");
  });
});

describe("ICON_CATEGORIES 字典完整性", () => {
  test("每个 item 都有 key / label / Icon 组件", () => {
    for (const cat of ICON_CATEGORIES) {
      for (const it of cat.items) {
        expect(it.key, `${cat.label} 里有 item 缺 key`).toBeTruthy();
        expect(it.label, `${cat.label}/${it.key} 缺 label`).toBeTruthy();
        // ⚠️ 不能断言 `typeof === "function"`：MUI 部分图标是 memo/forwardRef 对象，
        // typeof 是 "object"（如通用/folder）。合法判据是「函数 或 非空对象」。
        const t = typeof it.Icon;
        expect(
          t === "function" || (t === "object" && it.Icon !== null),
          `${cat.label}/${it.key} 的 Icon 既不是组件也不是合法对象（${t}）`,
        ).toBe(true);
      }
    }
  });

  test("每个 item 的 Icon 真能渲染出非空几何（防止选了却显示空白）", () => {
    const bad: string[] = [];
    for (const cat of ICON_CATEGORIES) {
      for (const it of cat.items) {
        const html = renderToStaticMarkup(React.createElement(it.Icon, { sx: { fontSize: 18 } }));
        // ⚠️ 判据不能只认 <path>：多形状图标（bubble_chart / scatter_plot）合法地
        //    用 <circle>，判成「渲染异常」是误报。
        //    也不能只认 d 以 M 开头 —— MUI 很多图标是**小写 m** 开头（m11.99 18.54…）。
        //    正确判据：svg 里有任何绘制元素（path/circle/rect/…）。
        const hasGeometry = /<(path|circle|rect|polygon|polyline|ellipse|line)\b/.test(html);
        if (!hasGeometry) bad.push(`${cat.label}/${it.key}`);
      }
    }
    expect(bad, `这些图标渲染不出任何几何: ${bad.join(", ")}`).toEqual([]);
  });

  test("面板里 Icon 组件的形态正确（memo/forwardRef 对象都算合法组件）", () => {
    // ⚠️ 不能断言 typeof === 'function'：MUI 部分图标是 memo/forwardRef 对象，
    // typeof 是 'object'。正确判据是「能当组件渲染出 svg」。
    for (const cat of ICON_CATEGORIES) {
      for (const it of cat.items) {
        const t = typeof it.Icon;
        expect(
          t === "function" || (t === "object" && it.Icon !== null),
          `${cat.label}/${it.key} 的 Icon 既不是组件也不是合法对象（${t}）`,
        ).toBe(true);
      }
    }
  });

  test("同分类内 key 不重复（重复会让搜索结果与选中态出歧义）", () => {
    for (const cat of ICON_CATEGORIES) {
      const keys = cat.items.map((i) => i.key);
      const dup = [...new Set(keys.filter((k) => keys.filter((x) => x === k).length > 1))];
      expect(dup, `分类「${cat.label}」内有重复 key: ${dup.join(", ")}`).toEqual([]);
    }
  });

  /**
   * 跨分类同名（当前已知 `layers` 同时在「通用」和「地图与空间」）**允许存在**：
   * 两者语义确实不同（通用 = 分层，地图 = 图层），删任一个都是功能损失。
   * 但它会让「搜索结果」里出现两张一样的卡片，所以这里把现状**显式锁住** ——
   * 将来若有人合并/改名，这条会提醒他同步另一处。
   */
  test("跨分类同名 key 已知的 layers：两处都在（改动需同步）", () => {
    const cats = ICON_CATEGORIES;
    const inGeneral = cats.find((c) => c.label === "通用")!.items.some((i) => i.key === "layers");
    const inMap = cats.find((c) => c.label === "地图与空间")!.items.some((i) => i.key === "layers");
    expect(inGeneral && inMap, "layers 若要改名/删除，两处都要一起改").toBe(true);
  });
});
