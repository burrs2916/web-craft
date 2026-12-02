/**
 * TextRenderer autoFit 写回防重入（真实挂载，2026-11-19 rev_en-about_n2 线上崩溃回归）
 *
 * 事故：用户打开反推站点报 "Maximum update depth exceeded"，栈落在
 *   useAutoFit.ts → onConfigChange → updateComponentConfig → store → 重渲染 → useAutoFit。
 * 根因：segments 每次渲染被 filter 成新数组、塞进 useAutoFit 的 deps，
 *   useAutoFit 的 deps effect 反复把 fittedRef 重置为 false → 反复写 _autoFitSize。
 *
 * 本测试挂载真实 TextRenderer，并用真实 React state 模拟 zustand 写回链：
 *   onConfigChange(_autoFitSize) → setState({...config, _autoFitSize}) → 重渲染。
 * 用 state 驱动而非手动 root.render，才能真实触发 React 的更新深度检测。
 * 断言写入次数收敛；若 deps 用了不稳定引用，这里会因无限更新而红。
 */
// @vitest-environment jsdom
import { describe, test, expect, beforeAll, afterEach, vi } from "vitest";
import React, { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { componentRegistry } from "../registryCore";
import { registerText } from "../registerBasicComponents/text";
import { TextRenderer } from "../renderers/TextRenderer/TextRenderer";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => registerText());

let roots: Root[] = [];
let hosts: HTMLElement[] = [];
afterEach(() => {
  for (const r of roots) {
    try { act(() => r.unmount()); } catch { /* 已卸载 */ }
  }
  for (const h of hosts) h.remove();
  roots = [];
  hosts = [];
  vi.restoreAllMocks();
});

/** 用真实 state 驱动写回链；shakeSegments=true 时每次回灌克隆 segments 引用（模拟 store 侧重建对象） */
function mountWithWriteback(config: Record<string, unknown>, shakeSegments = false): { writes: () => number } {
  let writeCount = 0;

  function Harness() {
    const [current, setCurrent] = useState(config);
    const onConfigChange = useCallback((key: string, value: unknown) => {
      if (key !== "_autoFitSize") return;
      writeCount += 1;
      if (writeCount > 100) return; // 熔断：防测试自身卡死；正常实现远到不了
      // 每次造新 config 对象（= zustand updateComponentConfig 的 {...config, ...update}）
      setCurrent((prev) => {
        const next: Record<string, unknown> = { ...prev, _autoFitSize: value };
        // 引用抖动模拟：segments 内容相同但每次都是新数组 —— useAutoFit 的
        // 同值不写防御必须在此场景下仍然收敛（否则就是 rev_en-about_n2 事故重演）
        if (shakeSegments && Array.isArray(next.segments)) {
          next.segments = (next.segments as Array<Record<string, unknown>>).map((s) => ({ ...s }));
        }
        return next;
      });
    }, []);
    return React.createElement(TextRenderer, { config: current, onConfigChange } as never);
  }

  const host = document.createElement("div");
  document.body.appendChild(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(React.createElement(Harness)));
  return { writes: () => writeCount };
}

function textConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const base = componentRegistry.get("text")!.defaultConfig as Record<string, unknown>;
  return { ...base, autoFit: true, content: "Available", ...overrides };
}

describe("TextRenderer autoFit 写回收敛（Maximum update depth 回归）", () => {
  test("带单段 segments 的 text：config 每次换新对象时写入收敛，不无限循环", () => {
    // jsdom 无真实排版，scrollWidth/Height 恒 0 → spy 出正尺寸以走真实写回路径
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(120);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(40);
    const { writes } = mountWithWriteback(textConfig({
      segments: [
        { text: "Available", color: "#4ade80", backgroundColor: "rgba(0,0,0,0.4)", borderRadius: 12, paddingX: 10, paddingY: 4 },
      ],
    }));
    // 首次写入后 fittedRef 应保持 true；config 换对象但 segments 内容未变 → 不再写
    expect(writes()).toBeLessThanOrEqual(1);
  });

  test("多段 segments 同样收敛", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(40);
    const { writes } = mountWithWriteback(textConfig({
      segments: [
        { text: "A", color: "#ffffff" },
        { text: "B", color: "#4ade80" },
      ],
    }));
    expect(writes()).toBeLessThanOrEqual(1);
  });

  test("纵深防御：segments 引用每次抖动（内容相同）时同值不写，循环仍断", () => {
    // 模拟 store 侧重建对象树：segments 内容不变但引用每次都新 —— deps 必然抖动。
    // useAutoFit 的 lastWritten 同值不写闸必须独立打断循环（不依赖调用方 useMemo）。
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(120);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(40);
    const { writes } = mountWithWriteback(textConfig({
      segments: [
        { text: "Available", color: "#4ade80", backgroundColor: "rgba(0,0,0,0.4)", borderRadius: 12, paddingX: 10, paddingY: 4 },
      ],
    }), true);
    expect(writes()).toBeLessThanOrEqual(1);
  });
});
