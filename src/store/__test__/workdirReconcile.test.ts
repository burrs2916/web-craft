import { describe, it, expect } from "vitest";
import { applyWorkdirReconcile } from "../workdirReconcile";

/**
 * Contract for applying workdir reconcile outcomes.
 * The DB row is the safe default: only an explicit `useDisk` with a usable
 * scene may replace it. Anything else (conflict, dirty editor, corrupt disk,
 * reconcile throwing before it could record an outcome) must keep the row.
 */

type Row = { id: string; v: number };

const a: Row = { id: "a", v: 1 };
const b: Row = { id: "b", v: 2 };
const fromDisk: Row = { id: "a", v: 99 };

describe("applyWorkdirReconcile", () => {
  it("keeps every row (order and identity) when there is no outcome", () => {
    const r = applyWorkdirReconcile([a, b], new Map());
    expect(r.scenes).toEqual([a, b]);
    expect(r.scenes[0]).toBe(a);
    expect(r.adoptedIds).toEqual([]);
  });

  it("adopts only on useDisk with a non-null scene", () => {
    const r = applyWorkdirReconcile(
      [a, b],
      new Map([["a", { action: "useDisk", scene: fromDisk }]]),
    );
    expect(r.scenes).toEqual([fromDisk, b]);
    expect(r.adoptedIds).toEqual(["a"]);
  });

  it("refuses a useDisk whose scene id differs from the row being replaced（异主快照身份闸 2026-11-20）", () => {
    // 磁盘快照按目录存、不按身份存：异主行（典型 = 已删卡片的残留快照）即使
    // 被 Rust 侧漏成 useDisk，也绝不允许顶掉活卡片的身份 —— 删除复活的 UI 半边。
    const foreign: Row = { id: "deleted-card", v: 999 };
    const r = applyWorkdirReconcile(
      [a, b],
      new Map([["a", { action: "useDisk", scene: foreign }]]),
    );
    expect(r.scenes).toEqual([a, b]);
    expect(r.scenes[0]).toBe(a);
    expect(r.adoptedIds).toEqual([]);
  });

  it("does not adopt useDisk when the scene is missing", () => {
    const r = applyWorkdirReconcile(
      [a, b],
      new Map([["a", { action: "useDisk", scene: null }]]),
    );
    expect(r.scenes).toEqual([a, b]);
    expect(r.adoptedIds).toEqual([]);
  });

  it("keeps the DB row for every non-adopting action", () => {
    const actions = [
      "noWorkdir",
      "inSync",
      "projected",
      "conflict",
      "keepDirty",
      "diskInvalid",
      // 2026-11-20 异主快照身份闸门：磁盘快照属于别的（可能已删的）场景，
      // 只能保 DB 行 —— 整张采纳就是删除卡片重启复活的复活通道
      "foreignSnapshot",
    ];
    for (const action of actions) {
      const r = applyWorkdirReconcile(
        [a, b],
        new Map([["a", { action, scene: fromDisk }]]),
      );
      expect(r.scenes, action).toEqual([a, b]);
      expect(r.adoptedIds, action).toEqual([]);
    }
  });

  it("ignores outcomes for scenes that are not in the list", () => {
    const r = applyWorkdirReconcile(
      [a],
      new Map([["ghost", { action: "useDisk", scene: fromDisk }]]),
    );
    expect(r.scenes).toEqual([a]);
    expect(r.adoptedIds).toEqual([]);
  });
});
