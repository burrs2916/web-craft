import { describe, it, expect } from "vitest";
import { buildApiIndexSource } from "../shared/apiClient";

describe("L2 index.ts 产物 tsc 严格模式安全性", () => {
  // 回归背景：无数据源场景曾生成 `type HttpFn = typeof http` 但无人引用，
  // 产物模板 build 跑 `tsc && vite build`（noUnusedLocals）→ TS6196 → 部署链"npm run build 失败"。
  // 无使用 import 同理触发 TS6133。本测试锁死两类产物形态。
  it("无数据源：不输出未使用的 import / HttpFn（否则 tsc TS6133/TS6196）", () => {
    const scene = { views: [{ id: "v1", name: "V", layers: [] }] };
    const out = buildApiIndexSource("ts", scene);
    // 真 import 语句（带分号）不能出现；注释里的提示文字无所谓
    expect(out).not.toContain("import http from './http';");
    expect(out).not.toContain("type HttpFn");
    expect(out).toContain("无 API 数据源");
  });

  it("有数据源：输出 import + HttpFn 声明 + 业务模块（HttpFn 被引用不算 unused）", () => {
    const scene = {
      views: [{
        id: "v1", name: "V", layers: [],
        components: [{
          id: "c1", type: "text", props: {},
          config: { apiPath: "/metrics/cpu", apiMethod: "GET" },
        }],
      }],
    };
    const out = buildApiIndexSource("ts", scene);
    expect(out).toContain("import http from './http';");
    expect(out).toContain("type HttpFn = typeof http;");
    expect(out).toContain("Api = {");
    // HttpFn 在函数签名里被引用（不算 unused）
    expect(out).toMatch(/Parameters<HttpFn\['get'\]>/);
  });

  it("JS 模板（Svelte）：不输出任何 TS 类型语法", () => {
    const scene = {
      views: [{
        id: "v1", name: "V", layers: [],
        components: [{
          id: "c1", type: "text", props: {},
          config: { apiPath: "/list", apiMethod: "GET" },
        }],
      }],
    };
    const out = buildApiIndexSource("js", scene);
    expect(out).toContain("import http from './http'");
    expect(out).not.toContain("type HttpFn");
    expect(out).not.toMatch(/:\s*Parameters</);
  });
});
