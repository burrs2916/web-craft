/**
 * 图标行 help ⓘ：行内渲染，不压展开箭头（2026-10-13 用户实测反馈）。
 *
 * 【起因】用户：「已经可以设置图标了，然后图标右侧有一个展开的按钮，然后上面还有一个小按钮，
 * 好像是一个信息提示的按钮，这两个按钮好像重复了，位置调整一下让它不要冲突。」
 *
 * 【根因】`ObjectListEditor` 的 icon-picker 分支把字段帮助 ⓘ 用
 * `position:absolute; top:2; right:0` 摆在行尾右上角；而 `IconTriggerRow` 行尾正是
 * 展开箭头（ChevronRight）。`TreeListEditor` 渲染节点属性字段时传 `hideLabel`
 * （无标签行）→ wrapper 顶部就是行首 → ⓘ 精准压住展开箭头，两个小按钮叠同一个角。
 * 命中面：树类组件节点图标字段（registerTableComponents 多处 icon nodeField 带 help）、
 * 日历 cellOverrides 的 icon 字段。
 *
 * 【修法】ⓘ 改为 IconTriggerRow 行内元素（help prop），排在描述文字与清除按钮之间 ——
 * 与箭头同处一行但各有其位，结构上不可能重叠。
 *
 * 锁三级：
 * 1. 组件级：传 help 才渲染 ⓘ、ⓘ 在文档序里位于展开箭头之前（行内同排）；
 * 2. 源码级：icon-picker 分支不再出现绝对定位（防退回旧形态）、help 必须透传。
 */
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

import { IconTriggerRow } from "../components/IconTriggerRow";

describe("图标行 help ⓘ：行内渲染，不与展开箭头冲突", () => {
  test("传 help 才渲染 ⓘ；不传不渲染（零噪声）", () => {
    const withHelp = renderToStaticMarkup(
      <IconTriggerRow value="material:star" onChange={() => {}} help="留空 = 不显示图标" />,
    );
    const withoutHelp = renderToStaticMarkup(
      <IconTriggerRow value="material:star" onChange={() => {}} />,
    );
    expect(withHelp, "传了 help 必须渲染信息图标").toContain("InfoOutlined");
    expect(withoutHelp, "没传 help 不该有信息图标").not.toContain("InfoOutlined");
  });

  test("ⓘ 在行内且排在展开箭头之前（同处一行各有其位）", () => {
    const html = renderToStaticMarkup(
      <IconTriggerRow value="material:star" onChange={() => {}} help="留空 = 不显示图标" />,
    );
    const infoIdx = html.indexOf("InfoOutlined");
    const chevronIdx = html.indexOf("ChevronRight");
    expect(infoIdx, "应渲染 ⓘ").toBeGreaterThan(-1);
    expect(chevronIdx, "应渲染展开箭头").toBeGreaterThan(-1);
    expect(infoIdx, "ⓘ 是行内元素，文档序必须排在展开箭头前").toBeLessThan(chevronIdx);
  });

  test("源码锁：icon-picker 分支不得再用绝对定位压角标", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../components/ObjectListEditor.tsx"),
      "utf8",
    );
    const branch = src.slice(
      src.indexOf('if (f.type === "icon-picker")'),
      src.indexOf('if (f.type === "color")'),
    );
    expect(branch, "旧 bug 根因：绝对定位 ⓘ 压住行尾展开箭头，不得恢复").not.toContain(
      'position: "absolute"',
    );
    expect(branch, "help 必须透传给 IconTriggerRow 行内渲染").toContain("help={f.help}");
  });
});
