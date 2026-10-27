/**
 * 面板拖拽调宽：nextPanelWidth 增量算法回归锁。
 *
 * 锁的是什么：
 * 1. **方向语义** —— edge="right"（左栏把手贴右缘）向右拖变宽；edge="left"（右栏把手贴左缘）向左拖变宽。
 * 2. **增量而非绝对坐标** —— 以起拖基准宽 + (clientX - startX) 计算，面板在视口中的绝对位置怎么变都不漂。
 * 3. **钳制** —— 任何方向拖飞都夹在 [min, max]，不会把面板拖没或把画布挤没。
 */
import { describe, test, expect } from "vitest";

import { nextPanelWidth } from "../components/PanelResizeHandle";

describe("nextPanelWidth：拖拽增量 → 目标宽度", () => {
  test("右缘把手（左栏）：向右拖线性变宽", () => {
    expect(nextPanelWidth("right", 260, 500, 560, 200, 480)).toBe(320);
    expect(nextPanelWidth("right", 260, 500, 500, 200, 480)).toBe(260);
  });

  test("左缘把手（右栏）：向左拖线性变宽", () => {
    expect(nextPanelWidth("left", 300, 800, 740, 280, 600)).toBe(360);
    expect(nextPanelWidth("left", 300, 800, 800, 280, 600)).toBe(300);
  });

  test("反向拖动收窄，但不穿透下限", () => {
    expect(nextPanelWidth("right", 260, 500, 460, 200, 480)).toBe(220);
    expect(nextPanelWidth("right", 260, 500, 0, 200, 480)).toBe(200);
    expect(nextPanelWidth("left", 400, 800, 860, 280, 600)).toBe(340);
    expect(nextPanelWidth("left", 400, 800, 2000, 280, 600)).toBe(280);
  });

  test("拖飞不穿透上限（画布不被挤没）", () => {
    expect(nextPanelWidth("right", 260, 500, 5000, 200, 480)).toBe(480);
    expect(nextPanelWidth("left", 300, 800, 0, 280, 600)).toBe(600);
  });
});
