/**
 * 契约锁：openNewTab 字段族暴露 + treeLazyFields 共享文案/async 改写（2026-10-16）
 *
 * 背景：openNewTab 此前全树族未暴露（仅 tree-menu 的 defaultConfig 预置了 false，无字段）——
 * 发布端 10+3 个树变体的 codegen 一直在消费 `c.openNewTab === true`（linkCtx →
 * treeRuntime `var OPEN_NEW_TAB`），编辑器却让用户配不了。
 *
 * 暴露判据（两条必须同时满足，缺一不可）：
 *  1. 发布端 codegen 消费 openNewTab（`c.openNewTab === true`）——否则是假控件，
 *     panel-honesty-scan 全量回归锁会直接挂（字段换值产物必变）；
 *  2. 树编辑器开了 nodeLink（节点能配 href）——否则链接都没有，开关无处发力。
 *
 * tree-editable / tree-select / tree-transfer 两条都不满足 → 禁止暴露（本锁反向锁定）。
 * tree-async 另锁 lazyUrl help 的 async 语义改写（共享文案「留空则整棵树一次性取完」对 async 不准）。
 */
import { describe, expect, it, beforeAll } from "vitest";
import { componentRegistry, registerBuiltinComponents } from "../registry";

// 组件是 lazy 注册的，不先 registerBuiltinComponents() 读到的 configSchema 是空的
beforeAll(() => {
  registerBuiltinComponents();
});

/** 发布端消费 openNewTab 且树编辑器开了 nodeLink → 必须暴露 */
const EXPOSED = [
  "tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-async",
  "tree-draggable", "tree-table", "tree-menu",
  "tree-icon", "tree-badge", "tree-rich",
];

/** 发布端不消费 openNewTab → 禁止暴露（加了就是 dishonesty，honesty scan 会挂） */
const NOT_EXPOSED = ["tree-editable", "tree-select", "tree-transfer"];

const fieldOf = (type: string, key: string) =>
  (componentRegistry.get(type)?.configSchema ?? []).find((f) => f.key === key);

describe("openNewTab 字段族暴露契约", () => {
  for (const type of EXPOSED) {
    it(`${type}：schema 暴露 openNewTab toggle（发布端消费 + 节点可配链接）`, () => {
      const f = fieldOf(type, "openNewTab");
      expect(f, `${type} 缺少 openNewTab 字段`).toBeTruthy();
      expect(f!.type).toBe("toggle");
      expect(f!.label).toContain("新窗口");
      expect(f!.group, "字段必须归入某个组（否则面板不渲染）").toBeTruthy();
      expect(f!.help).toContain("节点自己声明了打开方式时以节点为准");
    });
  }

  for (const type of NOT_EXPOSED) {
    it(`${type}：不得暴露 openNewTab（发布端不消费，暴露即假控件）`, () => {
      expect(fieldOf(type, "openNewTab"), `${type} 不应有 openNewTab 字段`).toBeUndefined();
    });
  }
});

describe("treeLazyFields 共享文案 / async 改写契约", () => {
  it("tree-async 的 lazyUrl help 是 async 语义（自动复用根层地址 / 展开为空）", () => {
    const f = fieldOf("tree-async", "lazyUrl");
    expect(f?.help).toContain("自动复用同一地址拉子层");
    expect(f?.help).toContain("纯静态数据则展开为空");
    expect(f?.help).not.toContain("整棵树一次性取完");
  });

  it("其余变体保留共享文案（map 改写没有波及）", () => {
    for (const type of ["tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-icon"]) {
      const f = fieldOf(type, "lazyUrl");
      expect(f?.help, `${type} 的 lazyUrl help 应保持共享文案`).toContain("整棵树一次性取完");
    }
  });

  it("async 改写只动 lazyUrl 一个字段（lazyMethod/lazyHeaders 与共享版一致）", () => {
    const asyncFields = (componentRegistry.get("tree-async")?.configSchema ?? [])
      .filter((f) => ["lazyUrl", "lazyMethod", "lazyHeaders"].includes(f.key));
    expect(asyncFields.map((f) => f.key)).toEqual(["lazyUrl", "lazyMethod", "lazyHeaders"]);
    expect(fieldOf("tree-async", "lazyHeaders")?.type).toBe("map-editor");
    expect(fieldOf("tree-async", "lazyMethod")?.type).toBe("select");
  });
});
