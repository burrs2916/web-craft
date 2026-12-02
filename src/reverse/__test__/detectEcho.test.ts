/**
 * 第三十四轮：探测结果回显话术 —— 纯逻辑锁。
 *
 * 锁两件事：
 * 1. static-html 对用户一律叫「原生」——显示词表与编辑器发布选项同一口径，
 *    但只译显示名，wire/DB 值（static-html/vue/...）绝不参与本次改动；
 * 2. 包管理器回显不装懂：原生站（无 package.json）绝不报 npm；
 *    老探测数据缺字段才打「旧数据」标注兜底。
 */
import { describe, expect, it } from "vitest";
import { frameworkDisplayLabel, packageManagerDisplayLabel } from "../pipeline/wizardModel";

describe("frameworkDisplayLabel", () => {
  it("static-html → 原生；三大框架首字母大写；未知/空 → 未识别", () => {
    expect(frameworkDisplayLabel("static-html")).toContain("原生");
    expect(frameworkDisplayLabel("vue")).toBe("Vue");
    expect(frameworkDisplayLabel("react")).toBe("React");
    expect(frameworkDisplayLabel("angular")).toBe("Angular");
    expect(frameworkDisplayLabel("")).toBe("未识别");
    expect(frameworkDisplayLabel("svelte")).toBe("未识别"); // 词表外不瞎认
    expect(frameworkDisplayLabel(" VUE ")).toBe("Vue"); // 大小写/空格宽容
  });
});

describe("packageManagerDisplayLabel", () => {
  it("原生站不装懂：没有 package.json 就没有包管理器", () => {
    expect(packageManagerDisplayLabel({ hasPackageJson: false })).toContain("无");
    // 即便脏数据带了字段，无 package.json 也判"无"
    expect(packageManagerDisplayLabel({ hasPackageJson: false, packageManager: "npm" })).toContain("无");
  });

  it("有 package.json：报探测值；老数据缺字段按 npm 兜底并如实标注", () => {
    expect(packageManagerDisplayLabel({ hasPackageJson: true, packageManager: "pnpm" })).toBe("pnpm");
    expect(packageManagerDisplayLabel({ hasPackageJson: true, packageManager: "yarn" })).toBe("yarn");
    const legacy = packageManagerDisplayLabel({ hasPackageJson: true });
    expect(legacy).toContain("npm");
    expect(legacy).toContain("旧探测数据");
  });
});
