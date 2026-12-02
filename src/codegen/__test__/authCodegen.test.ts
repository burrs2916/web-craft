import { describe, test, expect } from "vitest";
import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import type { SceneDSL } from "../../types/scene";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

describe("auth codegen universalization", () => {
  test("content-type config, oauth/sso response fields, and emitted JS parses", () => {
    initBuiltinCodegens();

    const mkComp = (type: string, config: Record<string, unknown>, id: string) => ({
      id,
      type,
      name: type,
      transform: createDefaultTransform({ x: 10, y: 10, width: 360, height: 120 }),
      layerId: "l1",
      zIndex: 0,
      locked: false,
      visible: true,
      config,
    });

    const scene: SceneDSL = {
      id: "t",
      name: "t",
      status: "draft",
      tags: [],
      metadata: {},
      createdAt: 0,
      updatedAt: 0,
      canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 800, height: 600 },
      views: [
        {
          id: "v1",
          name: "Home",
          layers: [],
          components: [
            mkComp("auth-login-form", {
              authMode: "jwt",
              apiUrl: "/api/login",
              showAdvanced: true,
              endpoints: [
                { id: "ep_login", name: "login", endpointType: "login", path: "/api/login", method: "POST", contentType: "form" },
              ],
              authParams: [
                { id: "p1", key: "username", label: "用户名", value: "admin", location: "body", required: true },
                { id: "p2", key: "password", label: "密码", value: "x", location: "body", required: true, isSecret: true },
              ],
              tokenField: "token",
              tokenKey: "auth_token",
            }, "login1"),
            mkComp("auth-oauth-button", {
              tokenEndpoint: "https://example.com/token?client=web",
              redirectUri: "https://example.com/callback",
              tokenField: "data.access_token",
              refreshTokenField: "data.refresh_token",
              expiresInField: "data.expires_in",
              tokenKey: "auth_token",
              tokenStorage: "localStorage",
            }, "oauth1"),
            mkComp("auth-sso-button", {
              tokenEndpoint: "https://sso.example.com/token",
              redirectUri: "https://example.com/cb",
              tokenField: "credential",
              refreshTokenField: "data.refresh",
              expiresInField: "data.exp",
              protocol: "oidc",
              tokenKey: "auth_token",
              tokenStorage: "localStorage",
            }, "sso1"),
          ],
        },
      ],
    };

    const pages = generateHTML(scene, { framework: "static-html", preview: true });
    const html = (Array.isArray(pages) ? pages.map((f) => f.html ?? "").join("\n") : String(pages)) as string;

    // v7 请求内容类型
    expect(html).toContain("encodeAuthBody");
    expect(html).toContain("application/x-www-form-urlencoded");
    // v7 OAuth 回调字段（配置驱动，内联 JS 用真实引号而非 &quot;）
    expect(html).toContain("oauthResolveToken");
    expect(html).toContain('var TOKEN_FIELD = "data.access_token"');
    expect(html).not.toContain("&quot;");
    // v7 SSO 回调字段
    expect(html).toContain("ssoResolveToken");
    expect(html).toContain('var REFRESH_FIELD = "data.refresh"');

    // 关键：生成的每个内联 <script> 都必须能通过 JS 语法解析
    // （回归：getNested 函数头丢失、toJsString 错误使用 escapeHTML 都会在此失败）
    const scriptRe = /<script[^>]*>([\s\S]*?)<\/script>/g;
    let parsed = 0;
    let m: RegExpExecArray | null;
    while ((m = scriptRe.exec(html)) !== null) {
      const body = m[1];
      if (body.trim()) {
        new Function(body);
        parsed += 1;
      }
    }
    expect(parsed).toBeGreaterThan(0);

    // ─── URL 同步（三端一致）：认证脚本相对路径必须经 __wc_buildUrl 拼全局根地址，
    // 与事件层 callApi / 数据层同一拼装函数 —— 否则引用「接口定义」的相对路径
    // 会打到当前域名，发布产物行为分叉。
    expect(html).toContain("function authUrl(p)");
    expect(html).toContain("__wc_buildUrl");
    expect(html).toContain("fetch(authUrl(apiUrl)");
  });

  test("sms/captcha 端点引用接口定义：地址随定义解析，手填回退；scene.dataSources 为引用真源", () => {
    initBuiltinCodegens();

    const scene: SceneDSL = {
      id: "t2",
      name: "t2",
      status: "draft",
      tags: [],
      metadata: {},
      createdAt: 0,
      updatedAt: 0,
      canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 800, height: 600 },
      dataSources: [
        { id: "ds_sms", name: "短信接口", dataMode: "api", apiPath: "/api/sms/send", apiMethod: "POST" },
        { id: "ds_captcha", name: "验证码接口", dataMode: "api", apiUrl: "https://api.example.com/captcha", apiMethod: "GET" },
      ],
      views: [
        {
          id: "v1",
          name: "Home",
          layers: [],
          components: [
            {
              id: "login2",
              type: "auth-login-form",
              name: "登录表单",
              transform: createDefaultTransform({ x: 10, y: 10, width: 360, height: 520 }),
              layerId: "l1",
              zIndex: 0,
              locked: false,
              visible: true,
              config: {
                authMode: "jwt",
                apiUrl: "/api/login",
                showCaptcha: true,
                captchaType: "image",
                captchaDataSourceId: "ds_captcha",
                captchaEndpoint: "/stale/captcha",
                loginType: "sms",
                smsDataSourceId: "ds_sms",
                smsEndpoint: "/stale/sms",
              },
            } as never,
          ],
        },
      ],
    };

    const pages = generateHTML(scene, { framework: "static-html", preview: true });
    const html = (Array.isArray(pages) ? pages.map((f) => f.html ?? "").join("\n") : String(pages)) as string;
    // 引用优先：随定义解析（完整 URL 的 captcha 定义原样、相对路径的 sms 定义原样），手填旧值被忽略
    expect(html).toContain('var SMS_ENDPOINT = "/api/sms/send"');
    expect(html).toContain('var CAPTCHA_ENDPOINT = "https://api.example.com/captcha"');
    expect(html).not.toContain("/stale/sms");
    expect(html).not.toContain("/stale/captcha");
  });

  test("端点引用接口定义：path/method 在产物中随定义物化（引用优先，手填兜底）", () => {
    initBuiltinCodegens();

    const scene: SceneDSL = {
      id: "t2",
      name: "t2",
      status: "draft",
      tags: [],
      metadata: {},
      createdAt: 0,
      updatedAt: 0,
      canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 800, height: 600 },
      dataSources: [
        { id: "ds_login", name: "登录接口", dataMode: "api", apiPath: "/auth/login", apiMethod: "POST" },
        { id: "ds_refresh", name: "刷新接口", dataMode: "api", apiPath: "/auth/refresh", apiMethod: "POST" },
      ],
      views: [
        {
          id: "v1",
          name: "Home",
          layers: [],
          components: [
            {
              id: "login2",
              type: "auth-login-form",
              name: "登录表单",
              transform: createDefaultTransform({ x: 10, y: 10, width: 360, height: 120 }),
              layerId: "l1",
              zIndex: 0,
              locked: false,
              visible: true,
              config: {
                authMode: "jwt",
                apiUrl: "/legacy/fallback",
                endpoints: [
                  // 引用：path/method 留空，随接口定义物化
                  { id: "ep_login", name: "登录", endpointType: "login", path: "", method: "", dataSourceId: "ds_login" },
                  // 引用失效：定义被删 → 回落手填 path（存量场景不丢端点）
                  { id: "ep_refresh", name: "刷新", endpointType: "refresh", path: "/manual/refresh", method: "POST", dataSourceId: "ds_gone" },
                ],
                tokenField: "token",
                tokenKey: "auth_token",
              },
            },
          ],
        },
      ],
    };

    const pages = generateHTML(scene, { framework: "static-html", preview: true });
    const html = (Array.isArray(pages) ? pages.map((f) => f.html ?? "").join("\n") : String(pages)) as string;

    // 登录端点 = 接口定义的 path/method；刷新端点 = 引用失效回落手填
    expect(html).toContain('"path":"/auth/login"');
    expect(html).toContain('"path":"/manual/refresh"');
    expect(html).not.toContain('"path":""');
  });
});