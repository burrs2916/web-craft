/**
 * 复选框树 tree-checkbox 优化契约（2026-10-13，以 tree-multiple 为参照的家族对齐）。
 *
 * 锁五件事（编辑端源码级 + 注册面）：
 *  1. P0-1 props 传递：useTreeNodeAction(props) 传完整 props（componentId 可达，
 *     否则 emitComponentEvent(undefined,…) → 事件 tab 的 node-click 绑定静默失效）；
 *     附全族扫描：任何 Tree* 渲染器都不该传 { config }；
 *  2. P1-1 勾选行视觉：全勾行 activeBg 底色 + 文字 activeColor + hover 不掉底色；
 *  3. P1-2 懒加载行内提示：解构 isLoading/isFailed 并渲染「加载中…/加载失败」；
 *  4. P1-3c 节点联动自报通道：接 useLinkedNodePath/linkedNodeRing + selectTreeNode 自报，
 *     且刻意不标 data-node-path（画布捕获会 preventDefault+stopPropagation 封死编辑态勾选）；
 *  5. P2-1 面板暴露半选专用色（checkIndeterminate/halfBg，checkActive 与 activeColor 重复不暴露）。
 *
 * 发布端契约（类规则 / API 模式 / 色键生效）在 codegen/__test__/tree-checkbox-parity.test.ts 同批扩充。
 */
import { describe, test, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const RENDERERS_DIR = join(__dirname, "../renderers");
const src = (f: string) => readFileSync(join(RENDERERS_DIR, f), "utf8");

describe("tree-checkbox 优化契约（2026-10-13）", () => {
  test("① P0-1：useTreeNodeAction 传完整 props（componentId 可达）", () => {
    const cb = src("TreeCheckboxRenderer.tsx");
    expect(cb, "应传完整 props").toContain("useTreeNodeAction(props)");
    expect(cb, "不该再传 { config }（丢 componentId → node-click 静默失效）").not.toMatch(
      /useTreeNodeAction\(\{\s*config/,
    );
    expect(cb, "函数签名应收 props 而非解构 config").toContain(
      "export function TreeCheckboxRenderer(props: ComponentRendererProps)",
    );
  });

  test("② P0-1 家族扫描：任何 Tree* 渲染器都不该传 { config } 给共享 hook", () => {
    const offenders: string[] = [];
    for (const f of readdirSync(RENDERERS_DIR)) {
      if (!f.startsWith("Tree") || !f.endsWith(".tsx")) continue;
      if (/useTreeNodeAction\(\{/.test(src(f))) offenders.push(f);
    }
    expect(offenders, "传 { config } 会丢 componentId").toEqual([]);
  });

  test("③ P1-1：勾选行视觉（activeBg 底色 + activeColor 文字 + hover 不掉）", () => {
    const cb = src("TreeCheckboxRenderer.tsx");
    expect(cb, "全勾行底色 / 半选行 halfBg").toContain(
      'backgroundColor: isChecked ? s.activeBg : isHalf ? s.halfBg : "transparent"',
    );
    expect(cb, "hover 不掉底色").toContain("isChecked ? s.activeBg : isHalf ? s.halfBg : s.hoverBg");
    expect(cb, "勾选行文字变色").toContain("color: isChecked ? s.activeColor : s.textColor");
  });

  test("④ P1-2：懒加载行内提示（与 tree-multiple 同文案）", () => {
    const cb = src("TreeCheckboxRenderer.tsx");
    expect(cb, "应解构 isLoading/isFailed").toContain("isLoading, isFailed, lazyEnabled");
    expect(cb, "加载中提示").toContain("加载中…");
    expect(cb, "失败提示").toContain("加载失败");
  });

  test("⑤ P1-3c：节点联动自报通道（不拦点击、不走 capture）", () => {
    const cb = src("TreeCheckboxRenderer.tsx");
    expect(cb, "应接联动 hook").toContain("useLinkedNodePath");
    expect(cb, "应画高亮环").toContain("linkedNodeRing(s.activeColor)");
    expect(cb, "编辑态自报路径").toContain("selectTreeNode(componentId, path)");
    // 注释里会出现 data-node-path 字样（解释为何不走该通道），故锁 JSX 属性而非裸词
    expect(cb, "刻意不标 data-node-path 属性（捕获会封死编辑态勾选）").not.toMatch(/data-node-path=/);
  });

  test("⑥ P2-1：面板暴露半选专用色（schema + defaultValue = 实际生效值）", async () => {
    const { componentRegistry } = await import("../registryCore");
    const { registerTableComponents } = await import("../registerTableComponents");
    registerTableComponents();
    const def = componentRegistry.get("tree-checkbox");
    const schema = def?.configSchema ?? [];
    const keys = schema.map((f) => f.key);
    expect(keys, "半选对勾色应暴露").toContain("checkIndeterminate");
    expect(keys, "半选行底色应暴露").toContain("halfBg");
    expect(keys, "checkActive 与 activeColor 重复，不暴露").not.toContain("checkActive");
    const half = schema.find((f) => f.key === "halfBg");
    expect(half?.defaultValue, "面板显示值须等于实际生效值（老实例缺键时）").toBe("rgba(33,150,243,0.09)");
    const cfg = (def?.defaultConfig ?? {}) as Record<string, unknown>;
    expect(cfg.halfBg, "defaultConfig 预置半选行底色").toBe("rgba(33,150,243,0.09)");
    expect(cfg.checkIndeterminate, "defaultConfig 预置半选对勾色").toBe("#2196F3");
  });

  test("⑦ P2-2：tree-editable 删死键 activeColor（编辑端/发布端均无消费点）", async () => {
    const { componentRegistry } = await import("../registryCore");
    const { registerTableComponents } = await import("../registerTableComponents");
    registerTableComponents();
    const cfg = (componentRegistry.get("tree-editable")?.defaultConfig ?? {}) as Record<string, unknown>;
    expect("activeColor" in cfg, "死键应删（resolveTreeStyle 回落 #2196F3，产物逐字节不变）").toBe(false);
  });
});
