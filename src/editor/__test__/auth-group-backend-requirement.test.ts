/**
 * 认证组件组 × 静态站闸门契约（防漂移锁）。
 *
 * 锁的是什么：ccat_auth 组**整组**声明 backendRequirement —— 登录/注册/守卫/登出/
 * 会话/令牌的语义离了后端都不成立，静态站整组禁用，没有例外。
 * 有人往认证组新增组件而忘写声明时，这里红灯（比手抄清单强：清单会漏，扫描不会）。
 */
import { describe, test, expect } from "vitest";
import { componentRegistry } from "../registry";
import { registerAuthComponents } from "../registerAuthComponents";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";

describe("认证组件组 × 静态站闸门契约", () => {
  registerAuthComponents();

  const authDefs = componentRegistry.getAll().filter((d) => d.category === "ccat_auth");

  test("认证组所有组件必须声明 backendRequirement=auth（新增组件漏声明即红灯）", () => {
    expect(authDefs.length).toBeGreaterThanOrEqual(8);
    const missing = authDefs.filter((d) => d.backendRequirement !== "auth");
    expect(missing.map((d) => `${d.type}（${d.name}）`)).toEqual([]);
  });

  test("声明表与注册表声明一致（单一真源，两表不得漂移）", () => {
    const declared = authDefs.filter((d) => d.backendRequirement === "auth").map((d) => d.type).sort();
    const inTable = Object.keys(BUILTIN_BACKEND_DEPENDENT_TYPES)
      .filter((t) => t.startsWith("auth-"))
      .sort();
    expect(inTable).toEqual(declared);
    // 认证组件一律 "auth"（submit-endpoint 仅历史上曾用于 form-container，现已移除）
    expect(Object.values(BUILTIN_BACKEND_DEPENDENT_TYPES).filter((v) => v === "submit-endpoint")).toEqual([]);
  });
});
