/**
 * 换绑工作目录裁决锁（第二十七轮 · 刀 4 残项）。
 * 只锁纯函数面；原子性由"bindSite 单 action 单次 update"结构保证（代码审查项）。
 */
import { describe, expect, it } from "vitest";
import { pickBindWorkDir } from "../bindWorkDir";

describe("pickBindWorkDir", () => {
  it("旧语义（inherit-if-empty）：自设值优先，空才继承站点", () => {
    expect(pickBindWorkDir("/mine", "/site", "inherit-if-empty")).toBe("/mine");
    expect(pickBindWorkDir(undefined, "/site", "inherit-if-empty")).toBe("/site");
    expect(pickBindWorkDir("", "/site", "inherit-if-empty")).toBe("/site");
  });
  it("换绑语义（reinherit）：旧场景目录一律作废，以新站点为准", () => {
    expect(pickBindWorkDir("/old-site-dir", "/new-site-dir", "reinherit")).toBe("/new-site-dir");
    expect(pickBindWorkDir("/mine-self-set", undefined, "reinherit")).toBeUndefined();
    expect(pickBindWorkDir(undefined, undefined, "reinherit")).toBeUndefined();
  });
  it("缺省模式 = 旧语义，老调用零影响", () => {
    expect(pickBindWorkDir("/mine", "/site")).toBe("/mine");
    expect(pickBindWorkDir(undefined, "/site")).toBe("/site");
  });
});
