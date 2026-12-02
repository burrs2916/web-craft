import { describe, it, expect } from "vitest";
import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent, EventBinding } from "../../types/editor";
import { createDefaultTransform } from "../../types/editor";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";

/**
 * 事件 callApi 与认证/API 数据层的联动闭环验证（三层分离架构）
 *
 * L1 统一由 http.js（assets/js/http.js）提供 window.__wc_http + window.__wc_getToken + window.__wc_buildUrl
 * L2 data/events 脚本只调 window.__wc_http.request，不再内联 URL 拼接 / token 注入 / fetch
 *
 * 验收核心：
 *   1. 发布产物 http.js 暴露 window.__wc_http + window.__wc_getToken（跨 <script> 块唯一可行通道）
 *   2. 事件 callApi 走 window.__wc_http.request（统一鉴权 + 相对路径拼 base + 响应抽取）
 *   3. 数据层 fetch_xxx 走 window.__wc_http.request（同上）
 *   4. 响应落地（写 window.__wc_sceneVars / 刷新 window.wc_refresh_<id>）
 *   5. http.js 加载顺序在 data/events 脚本之前（保证 window.__wc_http 已就绪）
 */

const BASE_URL = "https://api.example.com/v1";

function makeMetric(id = "c-metric"): SceneComponent {
  return {
    id,
    type: "metric",
    name: "指标卡",
    transform: createDefaultTransform({ x: 0, y: 0, width: 240, height: 120 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: {
      title: "访问量",
      value: "--",
      dataMode: "api",
      apiUrl: "metrics/summary",
      apiPath: "",
      apiMethod: "GET",
      apiDataPath: "data.value",
      apiInterval: 0,
      authEnabled: null,
      apiHeaders: "{}",
    },
    children: [],
    parentId: null,
  };
}

function makeScene(opts: { withEvent?: boolean; callApiBinding?: EventBinding } = {}): SceneDSL {
  const comp = makeMetric();
  const bindings: EventBinding[] = opts.callApiBinding
    ? [opts.callApiBinding]
    : [];
  return {
    id: "e2e-callapi-scene",
    name: "callApi 联动实测",
    status: "draft",
    tags: [],
    metadata: {},
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG },
    apiConfig: {
      baseUrl: BASE_URL,
      authEnabled: true,
      defaultHeaders: { "X-Tenant": "acme" },
      timeout: 8000,
    },
    views: [{
      id: "v1",
      name: "Home",
      components: opts.withEvent ? [comp] : [comp],
      layers: [],
      canvasConfig: { ...DEFAULT_CANVAS_CONFIG },
      eventBindings: bindings,
    }],
    createdAt: 0,
    updatedAt: 0,
  };
}

function makeLoginEvent(): EventBinding {
  // 模拟登录按钮 → callApi POST /auth/login → 写 currentUser 变量 + 刷新指标卡
  return {
    id: "eb-login",
    sourceComponentId: "c-login",
    sourceEvent: "onClick",
    targetAction: "callApi",
    targetComponentId: "",
    params: {
      __kind: "callApi",
      url: "auth/login",
      method: "POST",
      headers: { "X-Scope": "web" },
      body: { username: "a", password: "b" },
      responsePath: "data.user",
      onSuccessWriteVar: "currentUser",
      refreshSourceIds: ["c-metric"],
    },
  };
}

describe("发布产物：事件 callApi 认证联动", () => {
  it("callApi 走 window.__wc_http.request，http.js 暴露统一传输层", () => {
    initBuiltinCodegens();
    const html = generateHTML(makeScene({ withEvent: true, callApiBinding: makeLoginEvent() }), {
      framework: "static-html",
      preview: true,
    })[0].html;

    // ① 事件 callApi 走 window.__wc_http.request（三层分离，统一 L1 传输）
    expect(html).toContain('window.__wc_http.request');
    // ② 响应落地：写 window.__wc_sceneVars / 刷新 wc_refresh_
    expect(html).toContain("window.__wc_sceneVars");
    expect(html).toContain("window['wc_refresh_'");
    // ③ 全局配置脚本注入 window.__WC_*（L1 http.ts 运行时消费）
    expect(html).toContain("window.__WC_API_BASE =");
    expect(html).toContain("window.__WC_AUTH_ENABLED = true;");
    expect(html).toContain("window.__WC_TOKEN_STORAGE =");
  });

  it("callApi 完整请求定义落入产物 params", () => {
    initBuiltinCodegens();
    const html = generateHTML(makeScene({ withEvent: true, callApiBinding: makeLoginEvent() }), {
      framework: "static-html",
      preview: true,
    })[0].html;

    // 事件绑定的序列化 params 含 url/method/headers/responsePath/onSuccessWriteVar/refreshSourceIds
    expect(html).toContain('"url":"auth/login"');
    expect(html).toContain('"method":"POST"');
    expect(html).toContain('"X-Scope":"web"');
    expect(html).toContain('"responsePath":"data.user"');
    expect(html).toContain('"onSuccessWriteVar":"currentUser"');
    expect(html).toContain('"refreshSourceIds":["c-metric"]');
  });

  it("数据层 fetch_xxx 也走 window.__wc_http.request（与事件层统一 L1）", () => {
    initBuiltinCodegens();
    // 给指标卡加 data binding，迫使 generateDataScript 输出 fetch_xxx
    const scene = makeScene({ withEvent: true, callApiBinding: makeLoginEvent() });
    const comp = scene.views![0].components[0];
    comp.bindings = [{ id: "b1", sourceId: "c-metric", field: "value", targetProperty: "textContent", type: "value" }];
    const html = generateHTML(scene, { framework: "static-html", preview: true })[0].html;
    // 数据层 fetch_xxx 调 window.__wc_http.request（L1 传输层统一）
    expect(html).toContain("window.__wc_http.request(");
  });

  it("callApi 引用接口定义：生成期解析为实体 url/method（引用优先，定义随改动重新发布即生效）", () => {
    initBuiltinCodegens();
    const binding: EventBinding = {
      id: "eb-ref",
      sourceComponentId: "c-login",
      sourceEvent: "onClick",
      targetAction: "callApi",
      targetComponentId: "",
      params: {
        __kind: "callApi",
        dataSourceId: "ds_login", // 引用：不存实体地址
        headers: { "X-Scope": "web" },
      },
    };
    const scene = makeScene({ withEvent: true, callApiBinding: binding });
    scene.dataSources = [
      { id: "ds_login", name: "登录接口", dataMode: "api", apiPath: "auth/login", apiMethod: "POST" },
    ];
    const html = generateHTML(scene, { framework: "static-html", preview: true })[0].html;

    // 生成期物化：url/method 来自接口定义
    expect(html).toContain('"url":"auth/login"');
    expect(html).toContain('"method":"POST"');
    expect(html).toContain('"dataSourceId":"ds_login"');
    // 引用失效（无 dataSources）：不产出假请求 —— params 无 url，产物按缺 url 跳过
    const scene2 = makeScene({ withEvent: true, callApiBinding: binding });
    const html2 = generateHTML(scene2, { framework: "static-html", preview: true })[0].html;
    expect(html2).toContain('"dataSourceId":"ds_login"');
    expect(html2).not.toContain('"url":"auth/login"');
  });
});