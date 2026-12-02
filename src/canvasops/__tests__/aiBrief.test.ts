/**
 * 「AI 搭建」任务书守门测试（刀 53）。
 *
 * 守的是两件事：
 * ① 任务书里点名的动作必须真的在 canvas_ops 词表里 —— 教 AI 用一个不存在的
 *    动作，比不教更糟（它会撞超时然后向用户道歉）。
 * ② 关键约束不许在文案里丢失：目标目录只读、一次批量装配、不许谎报、
 *    检查点才是视图/数据层的后悔药。这些是这套工具面能用而不失控的前提。
 */
import { describe, it, expect } from "vitest";
import { buildSiteBuildBrief, siteBuildRequiredActions } from "../aiBrief";
import { CANVAS_OPS_ACTION_LIST } from "../executor";

describe("buildSiteBuildBrief", () => {
  it("任务书点名的动作必须全部在词表里", () => {
    const vocab = new Set<string>(CANVAS_OPS_ACTION_LIST);
    const missing = siteBuildRequiredActions().filter((a) => !vocab.has(a));
    expect(missing).toEqual([]);
  });

  it("带目录时：目录原样出现，且写明只读", () => {
    const text = buildSiteBuildBrief({
      sceneId: "sc-1",
      sceneName: "生态站",
      sourceDir: "/Users/x/proj/dist",
      viewCount: 2,
      componentCount: 7,
    });
    expect(text).toContain("/Users/x/proj/dist");
    expect(text).toContain("**只读**");
    expect(text).toContain("sc-1");
    expect(text).toContain("生态站");
    expect(text).toContain("当前组件数：7");
  });

  it("没给目录时：只允许问一句路径，不许反问网站长什么样", () => {
    const text = buildSiteBuildBrief({ sceneId: "sc-2" });
    expect(text).toContain("唯一");
    expect(text).toContain("绝对路径");
    expect(text).not.toContain("undefined");
  });

  it("装配口径必须是批量，且写清不许谎报", () => {
    const text = buildSiteBuildBrief({ sceneId: "sc-3", sourceDir: "/tmp/p" });
    expect(text).toContain("plan_apply");
    expect(text).toContain("droppedKeys");
    expect(text).toContain("checkpoint_restore");
    // 发布/落库归用户，AI 不代点
    expect(text).toContain("不代点");
  });
});
