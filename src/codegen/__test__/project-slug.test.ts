/**
 * 项目名（projectName）取值契约锁：
 * - metadata.projectSlug（用户在新建/编辑对话框里自定义的英文标识）优先；
 * - 无 slug 时回退 scene.name 归一化；纯中文名 → 机器默认 web-craft-project；
 * - 项目名与代码模板/框架名（react/vue/...）彻底解耦——项目名是用户资产标识，
 *   绝不被技术栈名污染（2026-11-23 用户实测反馈）。
 */
import { describe, expect, test } from "vitest";
import { buildContext, resolveProjectDirName } from "../scaffold/utils";
import type { SceneDSL } from "../../types/scene";

function makeScene(overrides: Partial<SceneDSL>): SceneDSL {
  return {
    id: "scene-1",
    name: "",
    views: [],
    components: [],
    layers: [],
    metadata: {},
    ...overrides,
  } as unknown as SceneDSL;
}

describe("buildContext projectName 取值契约", () => {
  test("metadata.projectSlug 存在 → 优先作为 projectName（并归一化为合法 npm 包名）", () => {
    const ctx = buildContext(
      makeScene({ name: "我的官网", metadata: { projectSlug: "My Website 2026" } }),
      "react",
    );
    expect(ctx.projectName).toBe("my-website-2026");
  });

  test("slug 与框架名同时存在 → 仍是用户 slug，绝不被技术栈名覆盖", () => {
    const ctx = buildContext(
      makeScene({ metadata: { projectSlug: "acme-portal", codegenFramework: "react" } }),
      "react",
    );
    expect(ctx.projectName).toBe("acme-portal");
    expect(ctx.projectName).not.toBe("react");
  });

  test("无 slug → 回退 scene.name 归一化；纯中文名 → 机器默认 web-craft-project", () => {
    const cn = buildContext(makeScene({ name: "企业官网" }), "vue");
    expect(cn.projectName).toBe("web-craft-project");

    const en = buildContext(makeScene({ name: "My Shop" }), "vue");
    expect(en.projectName).toBe("my-shop");
  });

  test("空串/非字符串 slug 视为未设置，不产出脏包名", () => {
    const blank = buildContext(makeScene({ name: "X", metadata: { projectSlug: "   " } }), "react");
    expect(blank.projectName).toBe("x");

    const bad = buildContext(
      makeScene({ name: "X", metadata: { projectSlug: 42 as unknown as string } }),
      "react",
    );
    expect(bad.projectName).toBe("x");
  });
});

describe("resolveProjectDirName 产物目录名契约（2026-11-23 目录=英文工程名）", () => {
  test("产物目录名与 buildContext.projectName 严格同口径（slug 优先）", () => {
    const scene = makeScene({ name: "我的官网", metadata: { projectSlug: "burrs-web" } });
    expect(resolveProjectDirName(scene)).toBe("burrs-web");
    expect(resolveProjectDirName(scene)).toBe(
      buildContext(scene, "react").projectName,
    );
  });

  test("产物目录名绝不取代码模板名 —— slug=burrs-web + react 模板 → burrs-web", () => {
    const dirName = resolveProjectDirName(
      makeScene({ metadata: { projectSlug: "burrs-web", codegenFramework: "react" } }),
    );
    expect(dirName).toBe("burrs-web");
    expect(dirName).not.toBe("react");
  });

  test("无 slug → 回退 scene.name 归一化；纯中文名 → 默认 web-craft-project", () => {
    expect(resolveProjectDirName(makeScene({ name: "My Shop" }))).toBe("my-shop");
    expect(resolveProjectDirName(makeScene({ name: "企业官网" }))).toBe("web-craft-project");
  });

  test("空 slug/脏值防御：空白 slug 不产出空目录名", () => {
    expect(resolveProjectDirName(makeScene({ name: "X", metadata: { projectSlug: "  " } }))).toBe("x");
    expect(
      resolveProjectDirName(makeScene({ name: "X", metadata: { projectSlug: 42 as unknown as string } })),
    ).toBe("x");
  });

  test("buildContext 与 resolveProjectDirName 在中文名场景同样一致（默认值兜底）", () => {
    const scene = makeScene({ name: "企业官网" });
    expect(resolveProjectDirName(scene)).toBe(buildContext(scene, "vue").projectName);
    expect(resolveProjectDirName(scene)).toBe("web-craft-project");
  });
});
