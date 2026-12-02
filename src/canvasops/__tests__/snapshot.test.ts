/**
 * 第四十四轮 · 刀 46：检查点取景/校验/回放的逻辑锁。
 *
 * 检查点是"AI 操作失误后一键还原"的唯一落点，所以这里锁的都是**最坏情况**：
 * - 取景必须把 undo 无法覆盖的几类一并纳入快照（theme/api/dataSources/eventBindings）；
 * - 必须是深拷贝隔离（否则"存档"会被后续编辑改写，那是假存档）；
 * - 回放前必须硬校验（坏数据宁可拒绝，也不得将半成品写入编辑器再自动保存落库）。
 */
import { describe, expect, it } from "vitest";
import {
  agentSnapshotLabel,
  buildSnapshot,
  summarizeSnapshot,
  validateSnapshot,
  SNAPSHOT_VERSION,
  type SnapshotSource,
} from "../snapshot";

function source(over: Partial<SnapshotSource> = {}): SnapshotSource {
  return {
    views: [
      { id: "v1", name: "首页", components: [{ id: "c1" }, { id: "c2" }], layers: [], eventBindings: [{ id: "e1" }] },
      { id: "v2", name: "关于", components: [{ id: "c3" }], layers: [] },
    ],
    globalComponents: [{ id: "g1" }],
    activeViewId: "v1",
    canvasConfig: { width: 1920, height: 1080, background: { type: "solid", color: "#fff" } },
    theme: { scheme: "dark", brand: { primary: "#6366F1" } },
    apiConfig: { baseUrl: "https://x.test", enabled: true },
    dataSources: [{ id: "ds1" }],
    eventBindings: [],
    ...over,
  };
}

describe("检查点取景（buildSnapshot）", () => {
  it("undo 够不着的几类必须一起进快照：theme / apiConfig / dataSources / eventBindings", () => {
    const snap = buildSnapshot(source(), "手动存版", 123);
    expect(snap.version).toBe(SNAPSHOT_VERSION);
    expect(snap.takenAt).toBe(123);
    expect(snap.reason).toBe("手动存版");
    expect(snap.theme).toEqual({ scheme: "dark", brand: { primary: "#6366F1" } });
    expect(snap.apiConfig).toEqual({ baseUrl: "https://x.test", enabled: true });
    expect(snap.dataSources).toHaveLength(1);
    // 视图自己带的事件绑定也在（跟着 views 走）
    expect(JSON.stringify(snap.views)).toContain("e1");
  });

  it("深拷贝隔离：存完之后源对象再怎么改，快照都不动（假存档是最坏的 bug）", () => {
    const src = source();
    const snap = buildSnapshot(src, "AI 编辑前", 1);
    const views = src.views as Array<{ components: Array<{ id: string }> }>;
    views[0].components.push({ id: "cHACK" });
    (src.theme as { brand: { primary: string } }).brand.primary = "#000";
    expect(snap.views[0]).toHaveProperty("components.length", 2);
    expect((snap.theme as { brand: { primary: string } }).brand.primary).toBe("#6366F1");
  });

  it("残缺源给安全缺省，不抛异常（AI 通道里抛异常 = 请求超时，比空快照更糟）", () => {
    const snap = buildSnapshot({}, "空场景", 7);
    expect(snap.views).toEqual([]);
    expect(snap.theme).toBeNull();
    expect(snap.dataSources).toEqual([]);
    expect(snap.globalComponents).toEqual([]);
  });

  it("activeViewId 缺失时回落首个视图 id", () => {
    const snap = buildSnapshot({ views: [{ id: "vA" }] }, "r", 1);
    expect(snap.activeViewId).toBe("vA");
  });

  it("AI 自动版标签一眼能看出是谁的手", () => {
    expect(agentSnapshotLabel("canvas_set")).toBe("AI 编辑前 · canvas_set");
  });
});

/** 判别联合不能裸读 error —— 取错因统一走这里（拒绝路径的断言专用） */
function errorOf(result: ReturnType<typeof validateSnapshot>): string {
  return result.ok ? "" : result.error;
}

describe("检查点回放的宽进严出（validateSnapshot）", () => {
  it("坏 JSON / 非对象 / 版本不符 → 一律拒绝", () => {
    expect(validateSnapshot("{ 这不是 json").ok).toBe(false);
    expect(errorOf(validateSnapshot("[1,2]"))).toContain("根节点必须是对象");
    const bad = { ...buildSnapshot(source(), "r", 1), version: 99 };
    expect(errorOf(validateSnapshot(JSON.stringify(bad)))).toContain("WC_CP_VERSION");
  });

  it("空视图 / 视图形态不完整 → 拒绝（恢复等于清空站点，绝不能放行）", () => {
    const empty = { ...buildSnapshot(source(), "r", 1), views: [] };
    expect(errorOf(validateSnapshot(empty))).toContain("WC_CP_NO_VIEWS");

    const broken = { ...buildSnapshot(source(), "r", 1), views: [{ id: "v1" }] }; // 缺 components
    expect(errorOf(validateSnapshot(broken))).toContain("WC_CP_BAD_VIEW");
  });

  it("activeViewId 指向不存在的视图：修正并留痕，而不是静默", () => {
    const snap = buildSnapshot(source(), "r", 1);
    const v = validateSnapshot(JSON.stringify({ ...snap, activeViewId: "ghost" }));
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.snapshot.activeViewId).toBe("v1");
      expect(v.notes.join()).toContain("回落首个视图");
    }
  });

  it("字符串与对象两种入参等价（DB 里是字符串，内存测试给对象）", () => {
    const snap = buildSnapshot(source(), "r", 1);
    const a = validateSnapshot(JSON.stringify(snap));
    const b = validateSnapshot(snap);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.snapshot).toEqual(b.snapshot);
  });

  it("summarizeSnapshot：视图内 + 全局 + 视图级事件绑定都数到（UI 靠它显示体积）", () => {
    const v = validateSnapshot(buildSnapshot(source(), "r", 1));
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const sum = summarizeSnapshot(v.snapshot);
    expect(sum.viewCount).toBe(2);
    expect(sum.componentCount).toBe(4); // c1 c2 + c3 + g1
    expect(sum.hasTheme).toBe(true);
    expect(sum.dataSourceCount).toBe(1);
    expect(sum.eventBindingCount).toBe(1); // v1.eventBindings
  });
});
