// @ts-nocheck
// @vitest-environment jsdom
import { describe, test } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { TreeMenuRenderer } from "../../editor/renderers/TreeMenuRenderer";

describe("diag: 编辑区 TreeMenuRenderer 行结构", () => {
  test("dump 编辑区行结构（同级别混合子节点）", () => {
    const config: any = {
      data: JSON.stringify([
        { label: "A有子节点", icon: "dashboard", children: [{ label: "A-子", icon: "person" }] },
        { label: "B无子节点", icon: "settings" },
      ]),
      showIcon: true,
      defaultExpandLevel: 99,
    };
    const html = renderToStaticMarkup(
      React.createElement(TreeMenuRenderer, { config, componentId: "c1", mode: "edit" } as any),
    );
    const rows = html.match(/<div[^>]*role="treeitem"[^>]*>([\s\S]*?)<\/div>/g) || [];
    console.log("=== EDIT ROW COUNT:", rows.length, "===");
    rows.forEach((r, i) => {
      const spans = [...r.matchAll(/<(span|svg)[^>]*class="([^"]*)"/g)].map((m) => m[2]);
      // 看每个 row 的前缀：是否含 arrow / 占位 / 图标
      const prefix = r.slice(0, 400).replace(/\s+/g, " ");
      console.log(`ROW ${i}: ${prefix}`);
    });
    // 统计出现 arrow svg 与空占位 span 的数量
    const arrowCount = (html.match(/viewBox="0 0 24 24"/g) || []).length;
    const spCount = (html.match(/width:14px/g) || []).length;
    console.log("=== arrow svg count:", arrowCount, " width:14px count:", spCount, " ===");
  });
});
