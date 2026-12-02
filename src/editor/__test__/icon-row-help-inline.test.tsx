/**
 * 图标行 help ⓘ 已全量下线（2026-11-16 用户定调）。
 *
 * 演进：2026-10-13 用户报「图标右侧展开箭头 + 上面信息按钮重叠」→ 先把 ⓘ 从右上角
 * 绝对定位改成行内元素（help prop），避开 ChevronRight；2026-11-16 用户进一步定调
 * 「属性栏每个输入框旁的这种小图标没用就全部清理掉」→ 行内 ⓘ 也删除，help prop 保留
 * 兼容既有调用方但不再渲染任何图标。
 *
 * 锁两级：
 * 1. 组件级：传不传 help 都不渲染 InfoOutlined，展开箭头仍在；
 * 2. 源码级：icon-picker 分支不出现绝对定位（防退回旧形态）、help 仍透传给 IconTriggerRow。
 */
import { describe, test, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

import { IconTriggerRow } from "../components/IconTriggerRow";

describe("图标行 help ⓘ：全量下线（2026-11-16），展开箭头保留", () => {
  test("传不传 help 都不渲染 ⓘ（零噪声）", () => {
    const withHelp = renderToStaticMarkup(
      <IconTriggerRow value="material:star" onChange={() => {}} help="留空 = 不显示图标" />,
    );
    const withoutHelp = renderToStaticMarkup(
      <IconTriggerRow value="material:star" onChange={() => {}} />,
    );
    expect(withHelp, "传了 help 也不该渲染信息图标").not.toContain("InfoOutlined");
    expect(withoutHelp, "没传 help 不该有信息图标").not.toContain("InfoOutlined");
  });

  test("展开箭头照常渲染，不被任何 ⓘ 挤占", () => {
    const html = renderToStaticMarkup(
      <IconTriggerRow value="material:star" onChange={() => {}} help="留空 = 不显示图标" />,
    );
    expect(html, "不该有 ⓘ").not.toContain("InfoOutlined");
    expect(html, "展开箭头仍在").toContain("ChevronRight");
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
    expect(branch, "help 仍透传给 IconTriggerRow（prop 保留兼容调用方）").toContain("help={f.help}");
  });
});
