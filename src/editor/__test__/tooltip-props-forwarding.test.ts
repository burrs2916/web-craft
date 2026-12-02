import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 回归锁：MUI Tooltip 会给 children 注入 onMouseEnter/onFocus/aria-describedby 等 props，
 * 自定义 children 必须把 **ref 和这些 props spread 到同一个 DOM 元素**，否则 dev 报
 * 「The `children` component of the Tooltip is not forwarding its props correctly...」
 * 且 hover 失效。
 *
 * 与 `tooltip-ref-children.test.ts` 的分工：那个只钉「能否持有 ref」（旧 SettingRow 虽
 * forwardRef 但漏 spread，仍会通过）；这个钉「props 是否与 ref 同元素 spread」，补上本次
 * 警告的真正根因。
 *
 * 本项目踩坑点：`apiPanelShared.tsx` / `EditorCanvasPanel.tsx` 的 `SettingRow` 虽然 forwardRef，
 * 但早期只挂了 ref、漏了 `{...other}`。这里从源码钉死「挂 ref 的根 Box 必须同时 spread props」。
 */

const PANELS = join(process.cwd(), "src/editor/panels");

/** 找所有含 `ref={ref}` 的 <Box ...> 开标签，统计其中同时含 `{...other}` 的个数 */
function rootBoxForwarding(src: string): { refBoxes: number; spreadBoxes: number } {
  const re = /<Box\b[^>]*>/g;
  let m: RegExpExecArray | null;
  let refBoxes = 0;
  let spreadBoxes = 0;
  while ((m = re.exec(src))) {
    const tag = m[0];
    if (tag.includes("ref={ref}")) {
      refBoxes += 1;
      if (tag.includes("{...other}")) spreadBoxes += 1;
    }
  }
  return { refBoxes, spreadBoxes };
}

describe.each([
  ["apiPanelShared.tsx", "公共 SettingRow"],
  ["EditorCanvasPanel.tsx", "Canvas 面板本地 SettingRow"],
])("%s 的 %s 必须把 ref 与 Tooltip props spread 到同一元素", (file) => {
  const { refBoxes, spreadBoxes } = rootBoxForwarding(
    readFileSync(join(PANELS, file), "utf8"),
  );

  test("存在挂 ref 的根 Box（防目录漂移导致空跑假绿）", () => {
    expect(refBoxes).toBeGreaterThan(0);
  });

  test("所有挂 ref 的根 Box 都同时 spread 了 {...other}", () => {
    expect(spreadBoxes).toBe(refBoxes);
  });
});
