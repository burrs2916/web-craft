/**
 * 刀 91 锁 · ㉗ 同栈映射表。
 *
 * 锁什么：
 *  1. 映射表 = r144 提案终稿逐字生效（vue→vue、react/vite-react→react、angular→angular、其余→static-html），
 *     **表不许被悄悄扩** —— nuxt/next/svelte 都不是/vue/react（它们进"其余"桶）。
 *  2. 判据对大小写/首尾空格免疫（AI 报告是人话，可能写 "Vue"、" vite-react "）。
 *  3. 返回值恒在 CodegenFramework 四栈枚举内 —— 映射函数永远不可能把孪生出口带出平台能力面。
 *  4. 空报告 ⇒ static-html（V1 缺省不被破坏：AI 没扫完栈，出码不许被拦）。
 */
import { describe, expect, it } from "vitest";
import type { CodegenFramework } from "../../../codegen/types";
import { mapStackToCodegenFramework, stackMappingNote, STACK_REPORT_CHIPS } from "../stackMapping";

const FOUR_STACKS: readonly CodegenFramework[] = ["static-html", "vue", "react", "angular"];

describe("㉗ 同栈映射表 · 表体（r144 终稿逐字）", () => {
  it("命中项：vue→vue、react→react、vite-react→react、angular→angular", () => {
    expect(mapStackToCodegenFramework("vue")).toBe("vue");
    expect(mapStackToCodegenFramework("react")).toBe("react");
    expect(mapStackToCodegenFramework("vite-react")).toBe("react");
    expect(mapStackToCodegenFramework("angular")).toBe("angular");
  });
  it("表外一律落 static-html（含未拍板的近邻栈：nuxt/next/svelte/astro 不许被顺手归类）", () => {
    for (const raw of ["svelte", "next", "astro", "nuxt", "remix", "solid", "static-html", "unknown"]) {
      expect(mapStackToCodegenFramework(raw)).toBe("static-html");
    }
  });
  it("空/缺省 ⇒ static-html（V1 缺省不破，AI 未报栈不拦出码）", () => {
    expect(mapStackToCodegenFramework("")).toBe("static-html");
    expect(mapStackToCodegenFramework("   ")).toBe("static-html");
    expect(mapStackToCodegenFramework(null)).toBe("static-html");
    expect(mapStackToCodegenFramework(undefined)).toBe("static-html");
  });
  it("大小写与首尾空格免疫（AI 报告是人话）", () => {
    expect(mapStackToCodegenFramework(" Vue ")).toBe("vue");
    expect(mapStackToCodegenFramework("VITE-REACT")).toBe("react");
    expect(mapStackToCodegenFramework("Angular\n")).toBe("angular");
  });
  it("返回值恒在平台四栈枚举内（映射不可能把出口带出平台能力面）", () => {
    const samples = [...STACK_REPORT_CHIPS, "vue", "", "SVELTE", "vite_react", "angularjs", "react-native"];
    for (const s of samples) expect(FOUR_STACKS).toContain(mapStackToCodegenFramework(s));
  });
});

describe("㉗ 同栈映射 · 人话回显", () => {
  it("同名命中说「同栈复现」；别名命中点名两边；表外点名 1:1 口径；空报点名 V1", () => {
    expect(stackMappingNote("vue")).toContain("同栈复现");
    expect(stackMappingNote("vue")).toContain("vue");
    expect(stackMappingNote("vite-react")).toContain("react");
    expect(stackMappingNote("vite-react")).toContain("同栈复现");
    expect(stackMappingNote("svelte")).toContain("1:1");
    expect(stackMappingNote("svelte")).toContain("static-html");
    expect(stackMappingNote("")).toContain("V1");
  });
});
