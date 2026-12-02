import { describe, it, expect } from "vitest";
import { generateHTML } from "../engine";
import { inferSiteMode } from "../shared/apiClient";
import type { SceneDSL } from "../../types/scene";

/**
 * siteMode=static × 后端依赖组件的产物降级 parity 测试（编辑器预览与发布产物同走
 * generateHTML 一条链，本文件锁住两端一致）：
 * 1. auth-guard → 渲染 fallback 内容，不产出认证脚本；
 * 2. auth-login-form → 渲染静态壳 + 说明条 + 提交按钮禁用，不产出登录脚本；
 * 3. 事件 callApi → 降级为诚实告警，不发请求（契约-产物一致：static 本就声明
 *    callApi 不可用，执行器只拦"创建时声明"的绑定，这里兜底存量绑定）。
 * 4. form-container → **不**整组件降级（收集/校验/GET 跳转纯前端），仅写提交
 *    （method≠GET）降级为诚实告警 —— 组件级闸门与行为级降级分开执法。
 */

function staticScene(): SceneDSL {
  return {
    id: "scene_static",
    name: "静态站降级测试",
    views: [
      {
        id: "view_main",
        name: "主页",
        eventBindings: [
          {
            id: "e1",
            sourceComponentId: "btn1",
            sourceEvent: "onClick",
            targetComponentId: "btn1",
            targetAction: "callApi",
            params: { url: "https://api.example.com/submit", method: "POST" },
            enabled: true,
          },
        ],
        components: [
          {
            id: "guard1", type: "auth-guard", name: "路由守卫",
            transform: { x: 0, y: 0, width: 400, height: 300, rotation: 0, scale: { x: 1, y: 1 } },
            layerId: "l1", zIndex: 0, locked: false, visible: true,
            config: { fallbackText: "静态站守卫提示", fallbackButtonText: "去登录" },
          },
          {
            id: "login1", type: "auth-login-form", name: "登录表单",
            transform: { x: 420, y: 0, width: 380, height: 420, rotation: 0, scale: { x: 1, y: 1 } },
            layerId: "l1", zIndex: 1, locked: false, visible: true,
            config: { apiUrl: "https://api.example.com/login" },
          },
          {
            id: "btn1", type: "text", name: "触发按钮",
            transform: { x: 840, y: 0, width: 120, height: 40, rotation: 0, scale: { x: 1, y: 1 } },
            layerId: "l1", zIndex: 2, locked: false, visible: true,
            config: { content: "按钮" },
          },
          {
            id: "form1", type: "form-container", name: "表单容器",
            transform: { x: 840, y: 60, width: 320, height: 360, rotation: 0, scale: { x: 1, y: 1 } },
            layerId: "l1", zIndex: 3, locked: false, visible: true,
            config: { submitUrl: "https://api.example.com/submit", submitMethod: "POST", afterAction: "message" },
          },
          // 认证组件组其余成员（整组降级用例）：最小配置，验证静态站一律停用
          { id: "reg1", type: "auth-register-form", name: "注册表单", transform: { x: 0, y: 500, width: 320, height: 420, rotation: 0, scale: { x: 1, y: 1 } }, layerId: "l1", zIndex: 4, locked: false, visible: true, config: {} },
          { id: "lo1", type: "auth-logout-button", name: "退出登录", transform: { x: 340, y: 500, width: 140, height: 40, rotation: 0, scale: { x: 1, y: 1 } }, layerId: "l1", zIndex: 5, locked: false, visible: true, config: {} },
          { id: "oa1", type: "auth-oauth-button", name: "OAuth", transform: { x: 500, y: 500, width: 160, height: 40, rotation: 0, scale: { x: 1, y: 1 } }, layerId: "l1", zIndex: 6, locked: false, visible: true, config: {} },
          { id: "sso1", type: "auth-sso-button", name: "SSO", transform: { x: 680, y: 500, width: 160, height: 40, rotation: 0, scale: { x: 1, y: 1 } }, layerId: "l1", zIndex: 7, locked: false, visible: true, config: {} },
          { id: "up1", type: "auth-user-profile", name: "用户信息", transform: { x: 860, y: 500, width: 220, height: 60, rotation: 0, scale: { x: 1, y: 1 } }, layerId: "l1", zIndex: 8, locked: false, visible: true, config: {} },
          { id: "ak1", type: "auth-api-key-config", name: "API Key", transform: { x: 0, y: 940, width: 360, height: 48, rotation: 0, scale: { x: 1, y: 1 } }, layerId: "l1", zIndex: 9, locked: false, visible: true, config: {} },
        ],
      },
    ],
    activeViewId: "view_main",
    dataSources: [],
    apiConfig: { siteMode: "static" },
    canvasConfig: { width: 1280, height: 800 },
  } as unknown as SceneDSL;
}

function pageHTML(preview: boolean): string {
  const pages = generateHTML(staticScene(), { framework: "static-html", preview });
  return pages.map((p) => p.html).join("\n");
}

describe("siteMode=static × 后端依赖组件降级（预览与发布 parity）", () => {
  for (const preview of [true, false]) {
    const mode = preview ? "预览" : "发布";

    it(`${mode}：auth-guard 渲染 fallback 内容，不产出认证脚本`, () => {
      const html = pageHTML(preview);
      expect(html).toContain("静态站守卫提示");
      // 认证校验脚本（checkAuth / updateGuard / auth-state-change 监听）不得出现
      expect(html).not.toContain("function checkAuth");
      expect(html).not.toContain("updateGuard");
    });

    it(`${mode}：auth-login-form 渲染静态壳 + 说明条 + 提交按钮禁用，不产出登录脚本`, () => {
      const html = pageHTML(preview);
      expect(html).toContain("此组件需要后端 API，当前站点为静态站，登录功能已停用");
      // 提交按钮禁用（title 锚点 + disabled）
      expect(html).toContain('disabled title="此组件需要后端 API，当前站点为静态站"');
      // 登录脚本（setup 段 var form = ...）不得出现
      expect(html).not.toContain('var form = document.getElementById("login-form-');
    });

    it(`${mode}：callApi 绑定降级为诚实告警，不产出真实请求代码`, () => {
      const html = pageHTML(preview);
      expect(html).toContain("callApi skipped: siteMode=static");
      expect(html).not.toContain("window.__wc_http.request(u,");
    });

    it(`${mode}：form-container 正常渲染（不整组件降级），写提交降级为诚实告警（GET 跳转保留）`, () => {
      const html = pageHTML(preview);
      // 组件本体照常渲染：提交脚本与表单结构都在（收集/校验/GET 语义纯前端）
      expect(html).toContain("WCFORM_SUBMIT");
      expect(html).toContain('data-opts');
      // 静态站拦截只对写提交（method≠GET），GET 跳转（导航语义）保留
      expect(html).toContain("window.__WC_SITE_MODE==='static'&&o.method!=='GET'");
      expect(html).toContain("表单提交不可用");
    });

    it(`${mode}：认证组件组整组停用（注册/登出/OAuth/SSO/用户信息/API Key），不产出认证脚本`, () => {
      const html = pageHTML(preview);
      // 六组件统一降级说明条（同一文案常量，一字不差）
      expect(html).toContain("认证功能已停用");
      // 注册表单按钮禁用、API Key 输入禁用、登出按钮禁用
      expect(html).toContain('id="reg-btn-reg1" disabled');
      expect(html).toContain('id="apikey-config-ak1-input" disabled');
      expect(html).toContain('id="logout-btn-lo1" disabled');
      // 认证事件派发脚本不得出现（login-form/guard 之外新增组件的脚本也全停）
      expect(html).not.toContain("auth-state-change");
    });
  }

  it("两端降级逐字节一致（preview 与 publish 的降级标记同源）", () => {
    const previewHtml = pageHTML(true);
    const publishHtml = pageHTML(false);
    for (const marker of [
      "静态站守卫提示",
      "此组件需要后端 API，当前站点为静态站，登录功能已停用",
      "callApi skipped: siteMode=static",
      "表单提交不可用",
    ]) {
      expect(previewHtml).toContain(marker);
      expect(publishHtml).toContain(marker);
    }
    expect(previewHtml).not.toContain("function checkAuth");
    expect(publishHtml).not.toContain("function checkAuth");
  });
});

describe("inferSiteMode：表单提交配置是可选的后端依赖", () => {
  const formComp = (submitUrl?: string) => ({
    views: [
      {
        components: [
          {
            id: "f1",
            type: "form-container",
            config: submitUrl ? { submitUrl, submitMethod: "POST" } : {},
          },
        ],
      },
    ],
  });

  it("配置了 submitUrl 的 form-container → dynamic（提交动作需要后端）", () => {
    expect(inferSiteMode(formComp("https://api.example.com/submit"))).toBe("dynamic");
    expect(inferSiteMode(formComp("  /api/submit  "))).toBe("dynamic");
  });

  it("未配置 submitUrl 的 form-container（纯收集/校验）不据此推断 → static", () => {
    expect(inferSiteMode(formComp())).toBe("static");
    expect(inferSiteMode(formComp("   "))).toBe("static");
  });
});
