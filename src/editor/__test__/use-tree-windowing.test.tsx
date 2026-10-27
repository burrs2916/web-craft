// @ts-nocheck
// @vitest-environment jsdom
/**
 * useTreeWindowing 内核契约测试（2026-10-19 虚拟化下沉第一步）
 *
 * 锁共享 hook 四条行为（与 TreeVirtualRenderer 原内联实现同口径）：
 * ① 视口未测出（clientHeight=0）时回落 rowH*fallbackRows 行，仍有可见行；
 * ② 滚动后切片重算，占位高度守恒（padTop + 窗口行高 + padBottom = totalH）；
 * ③ 视口测出后（clientHeight>0）按真实视口算可见行数；
 * ④ ensureVisible 把指定行滚进视口（键盘导航跟随）。
 *
 * 环境说明：jsdom 无布局，clientHeight 恒 0、scrollTop 读写被钳 —— 两者都在
 * beforeAll 用 defineProperty 打桩（与 tree-draggable-edit-drag-isolation 的
 * getBoundingClientRect 桩同惯例），使「测量路径」与「滚动路径」都可确定性验证。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useTreeWindowing } from "../hooks/useTreeWindowing";

/** clientHeight 桩值（测试③ 改成 100 模拟真实视口） */
let CLIENT_H = 0;
/** scrollTop 桩存储（jsdom 无布局，原 setter 会把值钳回 0） */
const scrollTopStore = new WeakMap();

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(window.HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() { return CLIENT_H; },
  });
  Object.defineProperty(window.HTMLElement.prototype, "scrollTop", {
    configurable: true,
    get() { return scrollTopStore.get(this) ?? 0; },
    set(v) { scrollTopStore.set(this, v); },
  });
}, 30_000);

afterEach(() => {
  document.body.innerHTML = "";
  CLIENT_H = 0;
});

/** 探针组件：滚动容器 + 切片信息写到 data-* + ensureVisible(50) 按钮 */
function WindowingProbe({ rowCount, rowH, overscan, fallbackRows }: any) {
  const rows = Array.from({ length: rowCount }, (_, i) => ({ key: String(i), i }));
  const { scrollRef, onScroll, slice, visible, ensureVisible } = useTreeWindowing({
    rows, rowH, overscan, fallbackRows,
  });
  return (
    <div
      ref={scrollRef}
      onScroll={onScroll}
      data-testid="scroll"
      data-visible={visible.length}
      data-start={slice.start}
      data-end={slice.end}
      data-padtop={slice.padTop}
      data-padbottom={slice.padBottom}
      data-totalh={slice.totalH}
    >
      <div style={{ height: `${slice.totalH}px` }}>
        <div style={{ height: `${slice.padTop}px` }} />
        {visible.map((r: any) => (
          <div key={r.key} data-row={r.i} style={{ height: `${rowH}px` }} />
        ))}
        <div style={{ height: `${slice.padBottom}px` }} />
      </div>
      <button data-testid="ensure" onClick={() => ensureVisible(50)}>ensure</button>
    </div>
  );
}

function mount(props: any) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => { root.render(<WindowingProbe {...props} />); });
  return {
    root,
    el: () => host.querySelector('[data-testid="scroll"]') as HTMLElement,
  };
}

function num(el: HTMLElement, attr: string) {
  return Number(el.getAttribute(attr));
}

describe("useTreeWindowing（虚拟滚动窗口化共享内核）", () => {
  test("① 视口未测出 → 回落 fallbackRows 行，仍有可见行", () => {
    // clientHeight=0（jsdom 默认）→ viewportH 回落 rowH*6=120
    // visibleCount = ceil(120/20) + 2*2 = 10
    const { el, root } = mount({ rowCount: 100, rowH: 20, overscan: 2, fallbackRows: 6 });
    const e = el();
    expect(num(e, "data-visible")).toBe(10);
    expect(num(e, "data-start")).toBe(0);
    expect(num(e, "data-end")).toBe(10);
    expect(num(e, "data-totalh")).toBe(2000);
    expect(num(e, "data-padtop")).toBe(0);
    expect(num(e, "data-padbottom")).toBe(1800);
    // 渲染出来的行 = 0..9
    expect(e.querySelectorAll("[data-row]").length).toBe(10);
    expect(e.querySelector('[data-row="0"]')).not.toBeNull();
    expect(e.querySelector('[data-row="9"]')).not.toBeNull();
    expect(e.querySelector('[data-row="10"]')).toBeNull();
    act(() => root.unmount());
  });

  test("② 滚动后切片重算 + 占位高度守恒", () => {
    const { el, root } = mount({ rowCount: 100, rowH: 20, overscan: 2, fallbackRows: 6 });
    const e = el();
    // scrollTop=400 → firstVisible=20 → first=18（overscan 2）→ end=28
    act(() => {
      e.scrollTop = 400;
      e.dispatchEvent(new window.Event("scroll", { bubbles: true }));
    });
    expect(num(e, "data-start")).toBe(18);
    expect(num(e, "data-end")).toBe(28);
    expect(num(e, "data-padtop")).toBe(360);
    expect(num(e, "data-padbottom")).toBe((100 - 28) * 20);
    // 守恒：padTop + 窗口行高 + padBottom = totalH
    expect(num(e, "data-padtop") + num(e, "data-visible") * 20 + num(e, "data-padbottom")).toBe(
      num(e, "data-totalh"),
    );
    expect(e.querySelector('[data-row="18"]')).not.toBeNull();
    expect(e.querySelector('[data-row="27"]')).not.toBeNull();
    act(() => root.unmount());
  });

  test("③ 视口测出后按真实视口算可见行数", () => {
    CLIENT_H = 100; // mount 时 measure() 读到 100
    // visibleCount = ceil(100/20) + 2*2 = 9
    const { el, root } = mount({ rowCount: 100, rowH: 20, overscan: 2, fallbackRows: 6 });
    const e = el();
    expect(num(e, "data-visible")).toBe(9);
    expect(num(e, "data-end")).toBe(9);
    expect(num(e, "data-totalh")).toBe(2000);
    act(() => root.unmount());
  });

  test("④ ensureVisible 把指定行滚进视口", () => {
    CLIENT_H = 100;
    const { el, root } = mount({ rowCount: 100, rowH: 20, overscan: 2, fallbackRows: 6 });
    const e = el();
    // ensureVisible(50)：off=1000；1000+20 > scrollTop(0)+100 → scrollTop = 1020-100 = 920
    act(() => {
      e.querySelector('[data-testid="ensure"]').click();
    });
    expect(e.scrollTop).toBe(920);
    act(() => root.unmount());
  });

  test("⑤ 空行集不炸（slice 全零）", () => {
    const { el, root } = mount({ rowCount: 0, rowH: 20, overscan: 2, fallbackRows: 6 });
    const e = el();
    expect(num(e, "data-visible")).toBe(0);
    expect(num(e, "data-totalh")).toBe(0);
    expect(num(e, "data-padtop")).toBe(0);
    expect(num(e, "data-padbottom")).toBe(0);
    act(() => root.unmount());
  });
});
