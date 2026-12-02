/**
 * 刀 82 锁：工作台记忆恢复的优先级 —— 「工作是有记忆的」的机器判据。
 */
import { describe, expect, it } from "vitest";
import { resolveStudioContext } from "../studioPrefs";

describe("resolveStudioContext · 记忆优先级", () => {
  it("逐字段合并：query > 站点记忆 > 最后记忆", () => {
    const got = resolveStudioContext(
      { projectRoot: "/q" },
      { siteId: "s1", projectRoot: "/site", siteName: "站点一" },
      { siteId: "zz", siteName: "别站", domain: "d" },
    );
    expect(got.projectRoot).toBe("/q");
    expect(got.siteId).toBe("s1");
    expect(got.siteName).toBe("站点一");
    expect(got.domain).toBe("d");
  });
  it("query 全空 ⇒ 站点记忆接管；无站点 ⇒ 最后记忆", () => {
    expect(resolveStudioContext({}, { projectRoot: "/site" }, { projectRoot: "/last" }).projectRoot).toBe("/site");
    expect(resolveStudioContext({}, null, { projectRoot: "/last" }).projectRoot).toBe("/last");
    expect(resolveStudioContext({}, null, null)).toEqual({});
  });
  it("空串/null 字段不参与覆盖（残缺 query 不得擦掉记忆）", () => {
    const got = resolveStudioContext({ siteId: "", siteName: null as unknown as string }, { siteId: "s1", siteName: "记" }, null);
    expect(got.siteId).toBe("s1");
    expect(got.siteName).toBe("记");
  });
  it("刀 91：targetStack（㉗ 扫栈上报）与目录字段同规则参与记忆合并", () => {
    const got = resolveStudioContext({ targetStack: "vue" }, { targetStack: "svelte", projectRoot: "/p" }, { targetStack: "react" });
    expect(got.targetStack).toBe("vue");
    expect(got.projectRoot).toBe("/p");
    const kept = resolveStudioContext({ targetStack: "" }, { targetStack: "angular" }, null);
    expect(kept.targetStack).toBe("angular"); // 空串是残缺，不是清除令 —— 不许擦掉记忆
  });
});
