/**
 * 端点 → 接口定义 引用体系回归锁（第二步：认证端点/callApi 并入 L2 接口定义）。
 *
 * 锁的是什么：
 * 1. **解析优先级** —— dataSourceId 引用优先（活引用，随定义刷新），手填 path 兜底
 *    （向后兼容存量场景）；引用失效回落手填，两者皆空 = 未配置。
 * 2. **选项真源** —— 引用下拉的选项来自本站「接口定义」（dataMode=api），不手抄。
 * 3. **schema 契约** —— auth-login-form 端点编排的每条端点带 dataSourceId 引用字段。
 */
import { describe, test, expect } from "vitest";
import { componentRegistry } from "../registry";
import { registerAuthComponents } from "../registerAuthComponents";
import {
  resolveEndpointRef,
  endpointOfDataSource,
  apiDataSourceOptions,
  findResolvedEndpoint,
  withApiBase,
} from "../data/endpointRef";
import type { SceneDataSource } from "../../types/scene";

const DEFS: SceneDataSource[] = [
  { id: "ds_login", name: "登录接口", dataMode: "api", apiPath: "/auth/login", apiMethod: "POST" },
  { id: "ds_full", name: "外部接口", dataMode: "api", apiUrl: "https://api.example.com/x", apiMethod: "GET" },
  { id: "ds_static", name: "静态数据", dataMode: "static", apiPath: "/should/ignore" },
  { id: "ds_nopath", name: "未填地址", dataMode: "api" },
];

describe("withApiBase：预览端相对路径拼全局根地址（与产物 __wc_buildUrl 同语义）", () => {
  test("相对路径拼 baseUrl（去尾斜杠/补斜杠）；完整 URL 豁免；无 baseUrl 原样", () => {
    expect(withApiBase("/auth/login", "https://api.example.com")).toBe("https://api.example.com/auth/login");
    expect(withApiBase("auth/login", "https://api.example.com/")).toBe("https://api.example.com/auth/login");
    expect(withApiBase("https://other.com/x", "https://api.example.com")).toBe("https://other.com/x");
    expect(withApiBase("//cdn.example.com/x", "https://api.example.com")).toBe("//cdn.example.com/x");
    expect(withApiBase("/auth/login", "")).toBe("/auth/login");
    expect(withApiBase("", "https://api.example.com")).toBe("");
  });
});

describe("resolveEndpointRef：解析优先级", () => {
  test("引用优先：path/method 跟随接口定义，手填被忽略", () => {
    const r = resolveEndpointRef(
      { dataSourceId: "ds_login", path: "/stale/filled", method: "GET" },
      DEFS,
    );
    expect(r).toEqual({ path: "/auth/login", method: "POST" });
  });

  test("完整 URL 定义原样返回（apiUrl 优先于 apiPath）", () => {
    expect(endpointOfDataSource(DEFS[1])).toEqual({ path: "https://api.example.com/x", method: "GET" });
  });

  test("引用失效（定义被删）回落手填 path —— 存量场景不丢端点", () => {
    const r = resolveEndpointRef({ dataSourceId: "ds_gone", path: "/manual", method: "PUT" }, DEFS);
    expect(r).toEqual({ path: "/manual", method: "PUT" });
  });

  test("引用指向未填地址的定义 → 回落手填；两者皆空 = 未配置", () => {
    expect(resolveEndpointRef({ dataSourceId: "ds_nopath" }, DEFS)).toBeUndefined();
    expect(resolveEndpointRef({ path: "  " }, DEFS)).toBeUndefined();
    expect(resolveEndpointRef(undefined, DEFS)).toBeUndefined();
  });

  test("手填 method 未填时回空串（消费方按各自缺省回退，不冒认 GET）", () => {
    expect(resolveEndpointRef({ path: "/p" }, DEFS)).toEqual({ path: "/p", method: "" });
  });

  test("静态数据源不是合法引用目标；按 endpointType 查找与 codegen findEndpoint 同语义", () => {
    expect(resolveEndpointRef({ dataSourceId: "ds_static", path: "/fb" }, DEFS)).toEqual({ path: "/fb", method: "" });
    expect(
      findResolvedEndpoint(
        [
          { endpointType: "login", path: "/a" },
          { endpointType: "refresh", dataSourceId: "ds_login" },
        ],
        "refresh",
        DEFS,
      ),
    ).toEqual({ path: "/auth/login", method: "POST" });
  });
});

describe("apiDataSourceOptions：选项真源", () => {
  test("只列 API 模式定义，label 带 method+地址预览", () => {
    const opts = apiDataSourceOptions(DEFS);
    expect(opts.map((o) => o.value)).toEqual(["ds_login", "ds_full", "ds_nopath"]);
    expect(opts[0].label).toBe("登录接口（POST /auth/login）");
    expect(opts[1].label).toBe("外部接口（GET https://api.example.com/x）");
  });
});

describe("auth-login-form 端点编排 schema 契约", () => {
  registerAuthComponents();

  test("每条端点带 dataSourceId 引用字段（optionsSource=apiDataSources）", () => {
    const f = componentRegistry.get("auth-login-form")?.configSchema?.find((x) => x.key === "endpoints");
    const ref = f?.itemFields?.find((x) => x.key === "dataSourceId");
    expect(ref?.type).toBe("select");
    expect(ref?.optionsSource).toBe("apiDataSources");
    expect(ref?.defaultValue).toBe("");
    // 引用与手填并列：path 仍在（引用时留空兜底语义）
    expect(f?.itemFields?.some((x) => x.key === "path")).toBe(true);
  });
});
