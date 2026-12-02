/**
 * 事件代码生成 — 将 EventBinding[] 转为运行时 DOM 事件脚本
 *
 * 生成的脚本通过 data-component-id 属性定位 DOM 元素，
 * 使用原生 addEventListener 绑定事件，执行 show/hide/toggle/navigate 等动作。
 *
 * 该脚本是框架无关的纯 JavaScript，兼容所有 4 种框架输出。
 */

import type { EventBinding, ThresholdTriggerConfig } from "../../types/editor";
import type { SceneDataSource } from "../../types/scene";
import { DEFAULT_EVENT_BY_SOURCE } from "../../types/editor";
import { resolveEndpointRef, type EndpointRefLike } from "../../editor/data/endpointRef";

/**
 * 事件代码生成结果
 */
export interface EventScriptResult {
  /** 事件初始化函数体代码（不含 IIFE 包装和 export 声明） */
  script: string;
  /** 是否有任何事件被生成 */
  hasEvents: boolean;
  /**
   * 生成完整的事件初始化模块文件
   * - React/Vue/Angular: `export function initEvents() { ... }`
   */
  module: string;
  /**
   * 生成内联 <script> 标签内容（IIFE 格式）
   * - Static HTML: `(function(){ ... })();`
   */
  inlineScript: string;
}

/**
 * 生成事件初始化代码
 *
 * @param events 该视图的所有事件绑定
 * @param opts 站点性质（siteMode）：显式 static 时 callApi 案例降级为诚实告警
 *        （静态站没有后端可调，产出真实请求代码就是契约-产物不一致 —— 执行器
 *        `gateEventBinding` 只拦"创建时声明 static"的绑定，存量绑定靠这里兜底）。
 *        dataSources：本站「接口定义」，callApi 的 dataSourceId 引用在生成期解析为
 *        实体 url/method（产物无编辑器 store，活引用只在编辑器端成立）。
 * @returns 函数体代码 + 模块文件 + 内联脚本
 */
export function generateEventsScript(
  events: EventBinding[],
  opts?: { siteMode?: string; dataSources?: SceneDataSource[] },
): EventScriptResult {
  if (!events || events.length === 0) {
    return { script: "", hasEvents: false, module: "", inlineScript: "" };
  }

  // callApi 的接口定义引用在生成期物化：url/method 写进产物 params，与编辑器预览同一优先级
  //（引用失效 → 无实体地址，产物按"缺 url"跳过，不产出假请求）
  const dataSources = opts?.dataSources;
  const resolvedEvents = dataSources
    ? events.map((b): EventBinding => {
        if (b.targetAction !== "callApi" || !b.params || typeof b.params.dataSourceId !== "string") return b;
        const r = resolveEndpointRef(b.params as EndpointRefLike, dataSources);
        if (!r) return b;
        return { ...b, params: { ...b.params, url: r.path, method: r.method } };
      })
    : events;

  const body = generateEventBody(resolvedEvents, opts);
  const hasEvents = body.trim().length > 0;

  return {
    script: body,
    hasEvents,
    module: hasEvents
      ? `// web-craft 自动生成的事件模块\nexport function initEvents() {\n${body}\n}\n`
      : "",
    inlineScript: hasEvents
      ? `// web-craft 自动生成的事件脚本\n(function() {\n${body}\n})();`
      : "",
  };
}

/**
 * 生成事件初始化函数体（被 module 和 inlineScript 共用）
 */
/**
 * 场景变量持久化（缺口8 反组存储）：
 * 从事件绑定收集 onSuccessWriteVar + onSuccessVarPersist 声明，生成三段运行时——
 *  1. 持久化注册表 __wc_var_persist（任何写入口写同名变量都会被 setSceneVar 写穿透到存储）
 *  2. 启动回种：持久化变量的存储值优先写入 __wc_sceneVars（覆盖默认值语义），DOMContentLoaded
 *     时再广播一次，保证 bindVar 组件监听器就位后也能拿到值
 *  3. 跨标签页 storage 事件 → 实时广播 wc:sceneVar
 */
function generateVarPersistBlock(events: EventBinding[]): string[] {
  const map: Record<string, string> = {};
  const consider = (params: unknown): void => {
    const p = (params ?? {}) as Record<string, unknown>;
    if (typeof p.onSuccessWriteVar === "string" && p.onSuccessWriteVar &&
      (p.onSuccessVarPersist === "localStorage" || p.onSuccessVarPersist === "sessionStorage")) {
      map[p.onSuccessWriteVar] = p.onSuccessVarPersist;
    }
  };
  for (const b of events) {
    consider(b.params);
    for (const a of b.actions ?? []) consider(a.params);
  }
  const names = Object.keys(map);
  if (names.length === 0) return [];
  return [
    `  // ── 场景变量持久化注册表（声明变量: ${names.join(", ")}）──`,
    `  var __wc_var_persist = ${JSON.stringify(map)};`,
    `  // 启动回种：存储值覆盖内存初值；先写对象，DOMContentLoaded 后再广播（bindVar 监听器此时已挂好）`,
    `  (function() {`,
    `    var __seeded = [];`,
    `    for (var n in __wc_var_persist) {`,
    `      try {`,
    `        var raw = (__wc_var_persist[n] === 'sessionStorage' ? window.sessionStorage : window.localStorage).getItem('wc_var_' + n);`,
    `        if (raw == null) continue;`,
    `        var v = raw; try { v = JSON.parse(raw); } catch(e1) {}`,
    `        if (!window.__wc_sceneVars) window.__wc_sceneVars = {};`,
    `        window.__wc_sceneVars[n] = v;`,
    `        __seeded.push(n);`,
    `      } catch(e2) {}`,
    `    }`,
    `    if (__seeded.length > 0) {`,
    `      document.addEventListener('DOMContentLoaded', function() {`,
    `        for (var i = 0; i < __seeded.length; i++) {`,
    `          try { window.dispatchEvent(new CustomEvent('wc:sceneVar', { detail: { name: __seeded[i], value: window.__wc_sceneVars[__seeded[i]] } })); } catch(e3) {}`,
    `        }`,
    `      });`,
    `    }`,
    `  })();`,
    `  // 跨标签页实时同步：storage 事件 → 广播 wc:sceneVar`,
    `  window.addEventListener('storage', function(e) {`,
    `    if (!e.key || e.key.indexOf('wc_var_') !== 0) return;`,
    `    var n = e.key.slice(7);`,
    `    if (!__wc_var_persist[n] || e.newValue == null) return;`,
    `    var v = e.newValue; try { v = JSON.parse(v); } catch(e4) {}`,
    `    setSceneVar(n, v);`,
    `  });`,
  ];
}

function generateEventBody(events: EventBinding[], opts?: { siteMode?: string }): string {
  // callApi 案例按站点性质分叉（siteMode=static 降级为诚实告警，不发请求）
  const staticSite = opts?.siteMode === "static";
  const callApiCase: string[] = staticSite
    ? [
    "      case 'callApi': {",
    "        // 站点已声明为纯静态（siteMode=static）：没有后端可调，请求降级为告警（契约-产物一致）",
    "        console.warn('[web-craft] callApi skipped: siteMode=static，站点无后端可调');",
    "        break;",
    "      }",
    ]
    : [
    "      case 'callApi': {",
    "        var u = params.url || '';",
    "        if (!u) break;",
    "        if (!window.__wc_http) { console.warn('[web-craft] __wc_http not available'); break; }",
    "        window.__wc_http.request(u, {",
    "          method: String(params.method || 'GET').toUpperCase(),",
    "          data: params.body,",
    "          headers: params.headers,",
    "          auth: params.auth !== false,",
    "          responsePath: params.responsePath,",
    "        }).then(function(res) {",
    "          // 落地1: 写全局场景变量（统一入口：写对象 + 广播 wc:sceneVar + 持久化写穿透）",
    "          if (params.onSuccessWriteVar && res.data !== undefined) { setSceneVar(params.onSuccessWriteVar, res.data, params.onSuccessVarPersist); }",
    "          // 落地2: 刷新目标组件接口数据（调用数据层暴露的 wc_refresh_<id>）",
    "          if (params.refreshSourceIds) {",
    "            for (var ri = 0; ri < params.refreshSourceIds.length; ri++) {",
    "              var fn = window['wc_refresh_' + String(params.refreshSourceIds[ri]).replace(/[^\\w]/g, '_')];",
    "              if (typeof fn === 'function') { try { fn(); } catch(e){} }",
    "            }",
    "          }",
    "        }).catch(function(e){ console.warn('[web-craft] callApi failed', e); });",
    "        break;",
    "      }",
    ];
  const lines: string[] = [
    "  function $(id) { return document.querySelector('[data-component-id=\"' + id + '\"]'); }",
    "",
    "  // 动作工具函数",
    "  function show(el) { if (el) el.style.display = ''; }",
    "  function hide(el) { if (el) el.style.display = 'none'; }",
    "  function toggle(el) { if (!el) return; el.style.display = el.style.display === 'none' ? '' : 'none'; }",
    "  function navigate(route) { if (route) window.location.href = route; }",
    "  // 视图跳转统一出口（三端同源）：",
    "  //   1) 单文件预览 preview.html —— 同页已有 [data-view-id] 分节，走 hash 交给内置切换脚本，",
    "  //      绝不再 navigation 到并不存在的 per-view 文件名（旧缺陷：switchView 在预览里必然 404）；",
    "  //   2) SPA / 多页发布 —— 查 __WC_NAV_MAP 拿真实路由或产物文件名；",
    "  //   3) 都查不到 → 返回 false，由调用方 console.warn 诚实降级。",
    "  function navToView(viewId) {",
    "    if (!viewId) return false;",
    "    if (document.querySelector('[data-view-id=\"' + viewId + '\"]')) {",
    "      if (location.hash !== '#' + viewId) location.hash = viewId;",
    "      return true;",
    "    }",
    "    var nv = window.__WC_NAV_MAP || {};",
    "    var target = (nv.views || {})[viewId];",
    "    if (target) { window.location.href = target; return true; }",
    "    return false;",
    "  }",
    "  function scrollToEl(el) { if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }",
    "  function setValue(el, prop, val) { if (el) el[prop] = val; }",
    "",
    "  // 节流/防抖",
    "  function throttle(fn, ms) {",
    "    var last = 0;",
    "    return function() {",
    "      var now = Date.now();",
    "      if (now - last >= ms) { last = now; fn.apply(this, arguments); }",
    "    };",
    "  }",
    "  function debounce(fn, ms) {",
    "    var timer;",
    "    return function() {",
    "      var args = arguments, ctx = this;",
    "      clearTimeout(timer);",
    "      timer = setTimeout(function() { fn.apply(ctx, args); }, ms);",
    "    };",
    "  }",
    "",
    "  // 执行动作",
    "  // ⚠️ 事件占位符通道（第 12 轮 {{value}} / P3 2026-10-21 {{label}}/{{key}}）：",
    "  // injectToken 通用替换：params 里所有 token 占位符换成事件上下文值；无上下文原样透传（零回归）。",
    "  // {{value}} ← detail.value / target.value（滑块/开关等）；{{label}}/{{key}} ← 树节点 node-click detail。",
    "  function injectToken(x, token, val) {",
    "    if (x === token) return val;",
    "    if (typeof x === 'string') return x.split(token).join(String(val));",
    "    if (Array.isArray(x)) return x.map(function(v){ return injectToken(v, token, val); });",
    "    if (x && typeof x === 'object') { var o = {}; for (var k in x) o[k] = injectToken(x[k], token, val); return o; }",
    "    return x;",
    "  }",
    "  function injectEventValue(x, val) { return injectToken(x, '{{value}}', val); }",
    "",
    "  // 字段路径抽取（data/threshold 触发用）：空路径返回整个数据对象",
    "  function getFieldPath(obj, path) {",
    "    if (!path) return obj;",
    "    var cur = obj;",
    "    var segs = String(path).split('.');",
    "    for (var i = 0; i < segs.length; i++) { if (cur == null) return undefined; cur = cur[segs[i]]; }",
    "    return cur;",
    "  }",
    "",
    "  // 数据触发条件评估：以监听到的 value 为上下文（区别于交互 condition 的 ctx.target）",
    "  function checkValueCondition(expr, value) {",
    "    if (!expr) return true;",
    "    try { return new Function('value', 'return (' + expr + ')')(value); }",
    "    catch (e) { console.warn('[web-craft] Value condition eval failed:', e); return false; }",
    "  }",
    "",
    "  // 声音提示（与编辑区 EventBindingEngine.playSound 同算法）",
    "  function playSound(type) {",
    "    try {",
    "      var AC = window.AudioContext || window.webkitAudioContext;",
    "      if (!AC) return;",
    "      var ac = new AC();",
    "      var osc = ac.createOscillator();",
    "      var gain = ac.createGain();",
    "      osc.connect(gain); gain.connect(ac.destination);",
    "      var t = type || 'alarm';",
    "      if (t === 'alarm') {",
    "        osc.frequency.value = 880; gain.gain.value = 0.3; osc.start();",
    "        setTimeout(function() { osc.frequency.value = 660; }, 200);",
    "        setTimeout(function() { osc.stop(); ac.close(); }, 600);",
    "      } else if (t === 'beep') {",
    "        osc.frequency.value = 1000; gain.gain.value = 0.2; osc.start();",
    "        setTimeout(function() { osc.stop(); ac.close(); }, 150);",
    "      } else if (t === 'success') {",
    "        osc.frequency.value = 523; gain.gain.value = 0.2; osc.start();",
    "        setTimeout(function() { osc.frequency.value = 659; }, 100);",
    "        setTimeout(function() { osc.frequency.value = 784; }, 200);",
    "        setTimeout(function() { osc.stop(); ac.close(); }, 400);",
    "      } else if (t === 'error') {",
    "        osc.frequency.value = 200; gain.gain.value = 0.3; osc.start();",
    "        setTimeout(function() { osc.stop(); ac.close(); }, 300);",
    "      } else { try { osc.stop(); ac.close(); } catch(e) {} }",
    "    } catch (e) {}",
    "  }",
    "",
    "  // 场景变量统一写入口（A2）：写 __wc_sceneVars + 广播 wc:sceneVar，",
    "  // 供 sceneVar: 前缀的 data/threshold 触发订阅；暴露到 window 供表单/数据层脚本复用",
    "  function setSceneVar(name, value, persistArea) {",
    "    if (!window.__wc_sceneVars) window.__wc_sceneVars = {};",
    "    window.__wc_sceneVars[name] = value;",
    "    try { window.dispatchEvent(new CustomEvent('wc:sceneVar', { detail: { name: name, value: value } })); } catch(e) {}",
    "    // 变量持久化写穿透：显式 area 或持久化注册表命中时同步本地/会话存储（缺口8）",
    "    var __pa = persistArea || __wc_var_persist[name];",
    "    if (__pa) { try { (__pa === 'sessionStorage' ? window.sessionStorage : window.localStorage).setItem('wc_var_' + name, typeof value === 'string' ? value : JSON.stringify(value)); } catch(e2) {} }",
    "  }",
    "  window.__wc_setSceneVar = setSceneVar;",
    "",
    ...generateVarPersistBlock(events),
    "",
    "  // Toast 提示：纯 DOM 实现，不依赖任何框架 UI 库。堆叠时逐个向下偏移。",
    "  function showToast(message, type, duration) {",
    "    var colors = { info: { bg: '#1890ff', icon: 'ℹ️' }, success: { bg: '#52c41a', icon: '✅' }, warning: { bg: '#faad14', icon: '⚠️' }, error: { bg: '#ff4d4f', icon: '❌' } };",
    "    var t = colors[type] || colors.info;",
    "    var dur = parseInt(duration, 10) || 3000;",
    "    var container = document.getElementById('__wc_toast_container');",
    "    if (!container) { container = document.createElement('div'); container.id = '__wc_toast_container'; container.style.cssText = 'position:fixed;top:16px;right:16px;z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none;'; document.body.appendChild(container); }",
    "    var el = document.createElement('div');",
    "    el.style.cssText = 'pointer-events:auto;min-width:200px;max-width:360px;padding:10px 14px;border-radius:6px;background:' + t.bg + ';color:#fff;font-size:13px;font-family:-apple-system,BlinkMacSystemFont,sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.15);opacity:0;transform:translateY(-8px);transition:opacity .2s,transform .2s;display:flex;align-items:center;gap:8px;';",
    "    el.innerHTML = '<span style=\"font-size:14px;\">' + t.icon + '</span><span>' + String(message).replace(/[<>]/g, function(c){ return c === '<' ? '&lt;' : '&gt;'; }) + '</span>';",
    "    container.appendChild(el);",
    "    requestAnimationFrame(function() { el.style.opacity = '1'; el.style.transform = 'translateY(0)'; });",
    "    setTimeout(function() { el.style.opacity = '0'; el.style.transform = 'translateY(-8px)'; setTimeout(function() { if (el.parentNode) el.parentNode.removeChild(el); }, 200); }, dur);",
    "  }",
    "",
    "  // 组件级动作入口（P1-10 甲）：各 switcher 脚本把实现挂到 window 上，",
    "  // 场景里没有对应组件时脚本根本不注入 ⇒ 这里如实 warn，绝不伪造成功。",
    "  function componentAction(globalName, args) {",
    "    var fn = window[globalName];",
    "    if (typeof fn !== 'function') {",
    "      console.warn('[web-craft] 组件动作不可用（场景里没有对应组件或其 switcher 脚本未注入）:', globalName);",
    "      return;",
    "    }",
    "    for (var ci = 0; ci < args.length; ci++) {",
    "      if (args[ci] === undefined || args[ci] === null || args[ci] === '') {",
    "        console.warn('[web-craft] 组件动作缺参数（条目 id / 组件 id）:', globalName);",
    "        return;",
    "      }",
    "    }",
    "    try { fn.apply(null, args); } catch(e) { console.warn('[web-craft] component action failed', e); }",
    "  }",
    "",
    "  function execAction(targetId, action, params, evt) {",
    "    var target = $(targetId);",
    "    params = params || {};",
    "    if (evt) {",
    "      var evVal;",
    "      if (evt.detail && evt.detail.value !== undefined) evVal = evt.detail.value;",
    "      else if (evt.target && evt.target.value !== undefined) evVal = evt.target.value;",
    "      if (evVal !== undefined) params = injectEventValue(params, evVal);",
    "      // P3：树节点 node-click detail 携带 label/key → {{label}}/{{key}} 占位符",
    "      //（record 也在 detail 上，条件表达式/callApi body 可取 detail.record.<列>）",
    "      if (evt.detail) {",
    "        if (evt.detail.label !== undefined && evt.detail.label !== '') params = injectToken(params, '{{label}}', evt.detail.label);",
    "        if (evt.detail.key !== undefined && evt.detail.key !== '') params = injectToken(params, '{{key}}', evt.detail.key);",
    "      }",
    "    }",
    "    switch (action) {",
    "      case 'show': show(target); break;",
    "      case 'hide': hide(target); break;",
    "      case 'toggle': toggle(target); break;",
    "      case 'navigate': navigate(params.route || params.url || '#'); break;",
    "      case 'scrollTo': scrollToEl(target); break;",
    "      case 'setValue': setValue(target, params.prop || 'textContent', params.value || ''); break;",
    "      case 'addCssClass': if (target) target.classList.add(params.className || ''); break;",
    "      case 'removeCssClass': if (target) target.classList.remove(params.className || ''); break;",
    "      case 'toggleCssClass': if (target) target.classList.toggle(params.className || ''); break;",
    "      // ── 以下动作与编辑区 EventBindingEngine.executeAction 对齐（A1） ──",
    "      case 'toggleVisible': toggle(target); break;",
    "      case 'setData': setValue(target, params.property || params.prop || 'textContent', params.value !== undefined ? params.value : ''); break;",
    "      case 'toggleData': {",
    "        if (target) {",
    "          var __tdProp = params.property || params.prop;",
    "          if (__tdProp && params.valueA !== undefined && params.valueB !== undefined) {",
    "            var __tdCur = target[__tdProp];",
    "            target[__tdProp] = (String(__tdCur) === String(params.valueA)) ? params.valueB : params.valueA;",
    "          }",
    "        }",
    "        break;",
    "      }",
    "      case 'setVariable':",
    "        if (params.variableName) setSceneVar(params.variableName, params.value);",
    "        break;",
    "      case 'playSound': playSound(params.sound); break;",
    "      case 'executeScript': {",
    "        if (params.script) { try { new Function('payload', '\"use strict\";' + params.script)(evt); } catch(e) { console.warn('[web-craft] executeScript failed', e); } }",
    "        break;",
    "      }",
    "      case 'closeDialog': try { window.dispatchEvent(new CustomEvent('webcraft:closeDialog')); } catch(e) {} break;",
    "      case 'highlight': {",
    "        if (target) {",
    "          if (params.value === false) target.style.outline = '';",
    "          else target.style.outline = params.color || '2px solid #60a5fa';",
    "        }",
    "        break;",
    "      }",
    "      // ── 导航动作（A1b）：navToView 统一出口（预览 hash 分节 / SPA·多页查 __WC_NAV_MAP）；查不到则诚实降级 ──",
    "      case 'switchView': {",
    "        if (!navToView(params.viewId)) console.warn('[web-craft] switchView: 视图不在导航映射中:', params.viewId);",
    "        break;",
    "      }",
    "      case 'navigateToScene': {",
    "        // 同网站内带 viewId 时先交给 navToView（单文件预览只有这一条路能到达目标视图）",
    "        if (params.viewId && params.openMode !== 'newWindow' && navToView(params.viewId)) break;",
    "        var __nv2 = window.__WC_NAV_MAP || {};",
    "        var __sf = (__nv2.scenes || {})[params.sceneId] || (params.viewId ? (__nv2.views || {})[params.viewId] : null);",
    "        if (__sf) {",
    "          if (params.openMode === 'newWindow') window.open(__sf, '_blank', 'noopener,noreferrer');",
    "          else window.location.href = __sf;",
    "        } else {",
    "          console.warn('[web-craft] navigateToScene: 场景不在发布导航映射中（跨场景导航需多场景产物关联）:', params.sceneId);",
    "        }",
    "        break;",
    "      }",
    "      case 'openDialog': {",
    "        // 发布端无 dialog 运行时，降级为跳转到目标场景页",
    "        if (params.viewId && navToView(params.viewId)) break;",
    "        var __nv3 = window.__WC_NAV_MAP || {};",
    "        var __df = (__nv3.scenes || {})[params.sceneId] || (params.viewId ? (__nv3.views || {})[params.viewId] : null);",
    "        if (__df) window.location.href = __df;",
    "        else console.warn('[web-craft] openDialog: 场景不在发布导航映射中:', params.sceneId);",
    "        break;",
    "      }",
    "      case 'showToast': {",
    "        if (!params.message) break;",
    "        showToast(String(params.message), String(params.type || 'info'), params.duration);",
    "        break;",
    "      }",
    ...callApiCase,
    "      // ── 组件级动作（P1-10 甲）：只对特定组件类型成立，闸门已按目标类型放行 ──",
    "      case 'openModal': componentAction('__wcOpenModal', [params.modalId]); break;",
    "      case 'closeModal': componentAction('__wcCloseModal', [params.modalId]); break;",
    "      case 'openDrawer': componentAction('__wcOpenDrawer', [params.drawerId]); break;",
    "      case 'closeDrawer': componentAction('__wcCloseDrawer', [params.drawerId]); break;",
    "      case 'switchTab': componentAction('__wcSwitchTab', [targetId, params.tabId]); break;",
    "      default: console.warn('[web-craft] Unknown action:', action);",
    "    }",
    "  }",
    "",
    "  // 动作序列执行（A3 IR）：steps 由生成期从 binding.actions 编译（单动作绑定不生成此路径）",
    "  function execSteps(steps, evt) {",
    "    for (var i = 0; i < steps.length; i++) {",
    "      execAction(steps[i].targetId, steps[i].action, steps[i].params, evt);",
    "    }",
    "  }",
    "",
    "  // 条件评估",
    "  function checkCondition(condition, targetId, params) {",
    "    if (!condition) return true;",
    "    try {",
    "      var target = $(targetId);",
    "      var ctx = { target: target, params: params || {} };",
    "      return new Function('ctx', 'return (' + condition + ')')(ctx);",
    "    } catch (e) {",
    "      console.warn('[web-craft] Condition eval failed:', e);",
    "      return false;",
    "    }",
    "  }",
    "",

    "  // DOM 就绪",
    "  function onReady(fn) {",
    "    if (document.readyState !== 'loading') fn();",
    "    else document.addEventListener('DOMContentLoaded', fn);",
    "  }",
    "",
    "  // 绑定事件",
    "  onReady(function() {",
  ];

  let bindingCount = 0;

  // A3：动作序列编译（binding.actions 非空时生成 steps 数组；null = 单动作兼容路径，产物零变化）
  const stepsJsonOf = (b: EventBinding): string =>
    b.actions && b.actions.length > 0
      ? JSON.stringify(
          b.actions.map((a) => ({
            targetId: a.targetComponentId,
            action: a.targetAction,
            params: a.params ?? {},
          })),
        )
      : "null";

  for (const binding of events) {
    if (binding.enabled === false) continue;
    const trigger = binding.triggerSource ?? "interaction";

    if (trigger === "interaction") {
      bindingCount++;
      // 防御：sourceEvent 可能缺失（老场景数据 / 外部 Agent 未补），按 triggerSource 回退
      const sourceEvent = binding.sourceEvent ?? DEFAULT_EVENT_BY_SOURCE[trigger] ?? "click";
      const eventType = mapEventName(sourceEvent);
      const paramsStr = JSON.stringify(binding.params ?? {});
      const conditionStr = binding.condition ? JSON.stringify(binding.condition) : "null";
      const throttleVal = binding.throttle ?? "null";
      const debounceVal = binding.debounce ?? "null";

      lines.push(
        `    // ${sourceEvent} → ${binding.targetAction}: ${binding.sourceComponentId} → ${binding.targetComponentId ?? "(无目标)"}`,
        `    (function() {`,
        `      var src = $('${binding.sourceComponentId}');`,
        `      if (!src) return;`,
        `      var targetId = '${binding.targetComponentId ?? ""}';`,
        `      var action = '${binding.targetAction}';`,
        `      var params = ${paramsStr};`,
        `      var condition = ${conditionStr};`,
        `      var steps = ${stepsJsonOf(binding)};`,
        `      var handler = function(e) {`,
        `        if (checkCondition(condition, targetId, params)) {`,
        `          if (steps) { execSteps(steps, e); } else { execAction(targetId, action, params, e); }`,
        `        }`,
        `      };`,
        `      if (${throttleVal}) handler = throttle(handler, ${throttleVal});`,
        `      if (${debounceVal}) handler = debounce(handler, ${debounceVal});`,
        `      src.addEventListener('${eventType}', handler);`,
        `    })();`,
        "",
      );
    } else if (trigger === "timer") {
      bindingCount++;
      const interval = binding.timerTrigger?.interval ?? 5000;
      const once = binding.timerTrigger?.once ?? false;
      const delay = binding.timerTrigger?.delay ?? 0;
      const paramsStr = JSON.stringify(binding.params ?? {});

      lines.push(
        `    // Timer → ${binding.targetAction}: ${binding.targetComponentId ?? "(无目标)"} (interval=${interval}ms, once=${once})`,
        `    (function() {`,
        `      var targetId = '${binding.targetComponentId ?? ""}';`,
        `      var action = '${binding.targetAction}';`,
        `      var params = ${paramsStr};`,
        `      var steps = ${stepsJsonOf(binding)};`,
        `      function fire() { if (steps) { execSteps(steps, undefined); } else { execAction(targetId, action, params); } }`,
        `      function start() {`,
        `        if (${once}) { setTimeout(fire, ${interval}); }`,
        `        else { setInterval(fire, ${interval}); }`,
        `      }`,
        `      if (${delay} > 0) { setTimeout(start, ${delay}); }`,
        `      else { start(); }`,
        `    })();`,
        "",
      );
    } else if (trigger === "data") {
      const dt = binding.dataTrigger ?? {};
      if (dt.dataSourceId && dt.dataSourceId.startsWith("sceneVar:")) {
        // A2：场景变量触发的 data 绑定——变量值直接作为 value（与编辑区 subscribeSceneVariable 一致，不抽 field）
        bindingCount++;
        const varName = dt.dataSourceId.slice("sceneVar:".length);
        const paramsStr = JSON.stringify(binding.params ?? {});
        const conditionStr = binding.condition ? JSON.stringify(binding.condition) : "null";

        lines.push(
          `    // Data trigger (sceneVar:${varName}) → ${binding.targetAction}: ${binding.targetComponentId}`,
          `    (function() {`,
          `      var params = ${paramsStr};`,
          `      var steps = ${stepsJsonOf(binding)};`,
          `      var last;`,
          `      function handle(value) {`,
          `        var snapshot = JSON.stringify(value);`,
          `        if (snapshot === last) return;`,
          `        last = snapshot;`,
          `        if (!checkValueCondition(${conditionStr}, value)) return;`,
          `        var __evt = { detail: { value: value } };`,
          `        if (steps) { execSteps(steps, __evt); } else { execAction('${binding.targetComponentId}', '${binding.targetAction}', params, __evt); }`,
          `      }`,
          `      window.addEventListener('wc:sceneVar', function(e) {`,
          `        if (e.detail && e.detail.name === ${JSON.stringify(varName)}) handle(e.detail.value);`,
          `      });`,
          `      // 补拉当前值（变量可能已被更早执行的脚本写入）`,
          `      var cur = (window.__wc_sceneVars || {})[${JSON.stringify(varName)}];`,
          `      if (cur !== undefined) { try { handle(cur); } catch(__e) {} }`,
          `    })();`,
          "",
        );
      } else if (dt.dataSourceId) {
        bindingCount++;
        const paramsStr = JSON.stringify(binding.params ?? {});
        const conditionStr = binding.condition ? JSON.stringify(binding.condition) : "null";
        const fieldStr = JSON.stringify(dt.field ?? "");
        const throttleVal = binding.throttle ?? "null";
        const debounceVal = binding.debounce ?? "null";

        lines.push(
          `    // Data trigger → ${binding.targetAction}: source=${dt.dataSourceId} field=${dt.field ?? ""} → ${binding.targetComponentId}`,
          `    // 数据到达（含首次）且值有变化时触发；condition 以 value 为上下文评估`,
          `    (function() {`,
          `      if (!window.__wc_dataSubs) window.__wc_dataSubs = [];`,
          `      var params = ${paramsStr};`,
          `      var steps = ${stepsJsonOf(binding)};`,
          `      var last;`,
          `      function handle(data) {`,
          `        var value = getFieldPath(data, ${fieldStr});`,
          `        var snapshot = JSON.stringify(value);`,
          `        if (snapshot === last) return;`,
          `        last = snapshot;`,
          `        if (!checkValueCondition(${conditionStr}, value)) return;`,
          `        var __evt = { detail: { value: value } };`,
          `        if (steps) { execSteps(steps, __evt); } else { execAction('${binding.targetComponentId}', '${binding.targetAction}', params, __evt); }`,
          `      }`,
          `      var handler = handle;`,
          `      if (${throttleVal}) handler = throttle(handler, ${throttleVal});`,
          `      if (${debounceVal}) handler = debounce(handler, ${debounceVal});`,
          `      window.__wc_dataSubs.push({ sourceId: '${dt.dataSourceId}', fn: handler });`,
          `      // 补拉当前数据快照：若数据层脚本先于本脚本执行，其初始通知发生在订阅注册前`,
          `      if (typeof window.__wc_getSourceData === 'function') {`,
          `        var __snap = window.__wc_getSourceData('${dt.dataSourceId}');`,
          `        if (__snap !== undefined) { try { handler(__snap); } catch(e) {} }`,
          `      }`,
          `    })();`,
          "",
        );
      } else {
        bindingCount++;
        lines.push(
          `    // Data trigger (componentId=${dt.componentId ?? ""}) → ${binding.targetAction}: ${binding.targetComponentId}`,
          `    // 组件级数据监听需要运行时组件状态，静态发布暂不支持（仅 dataSourceId 形式可发布）`,
          "",
        );
      }
    } else if (trigger === "threshold") {
      const tt: Partial<ThresholdTriggerConfig> = binding.thresholdTrigger ?? {};
      const SAFE_OPS = [">", ">=", "<", "<=", "==", "!="];
      if (tt.dataSourceId && tt.dataSourceId.startsWith("sceneVar:") && tt.operator && SAFE_OPS.includes(tt.operator)) {
        // A2：场景变量触发的阈值绑定——变量值直接作为被比较值
        bindingCount++;
        const varName = tt.dataSourceId.slice("sceneVar:".length);
        const paramsStr = JSON.stringify(binding.params ?? {});
        const edgeStr = JSON.stringify(tt.edge ?? "rising");

        lines.push(
          `    // Threshold trigger (sceneVar:${varName}) → ${binding.targetAction}: ${binding.targetComponentId} ${tt.operator} ${tt.threshold} (${tt.edge ?? "rising"})`,
          `    (function() {`,
          `      var params = ${paramsStr};`,
          `      var steps = ${stepsJsonOf(binding)};`,
          `      var prevHit = false;`,
          `      function handle(value) {`,
          `        var num = typeof value === 'number' ? value : parseFloat(value);`,
          `        if (num === null || isNaN(num)) return;`,
          `        var hit = (num ${tt.operator} ${JSON.stringify(tt.threshold)});`,
          `        var edge = ${edgeStr};`,
          `        var should = (edge === 'both') ? (hit !== prevHit) : (edge === 'falling') ? (prevHit && !hit) : (hit && !prevHit);`,
          `        prevHit = hit;`,
          `        if (!should) return;`,
          `        var __evt = { detail: { value: num } };`,
          `        if (steps) { execSteps(steps, __evt); } else { execAction('${binding.targetComponentId}', '${binding.targetAction}', params, __evt); }`,
          `      }`,
          `      window.addEventListener('wc:sceneVar', function(e) {`,
          `        if (e.detail && e.detail.name === ${JSON.stringify(varName)}) handle(e.detail.value);`,
          `      });`,
          `      var cur = (window.__wc_sceneVars || {})[${JSON.stringify(varName)}];`,
          `      if (cur !== undefined) { try { handle(cur); } catch(__e) {} }`,
          `    })();`,
          "",
        );
      } else if (tt.dataSourceId && tt.operator && SAFE_OPS.includes(tt.operator)) {
        bindingCount++;
        const paramsStr = JSON.stringify(binding.params ?? {});
        const fieldStr = JSON.stringify(tt.field ?? "");
        const edgeStr = JSON.stringify(tt.edge ?? "rising");

        lines.push(
          `    // Threshold trigger → ${binding.targetAction}: source=${tt.dataSourceId} field=${tt.field ?? ""} ${tt.operator} ${tt.threshold} (${tt.edge ?? "rising"}) → ${binding.targetComponentId}`,
          `    // 边沿检测：rising=首次越限/恢复后再越限触发，falling=恢复沿触发，both=状态翻转即触发`,
          `    (function() {`,
          `      if (!window.__wc_dataSubs) window.__wc_dataSubs = [];`,
          `      var params = ${paramsStr};`,
          `      var steps = ${stepsJsonOf(binding)};`,
          `      var prevHit = false;`,
          `      function handle(data) {`,
          `        var raw = getFieldPath(data, ${fieldStr});`,
          `        var num = typeof raw === 'number' ? raw : parseFloat(raw);`,
          `        if (num === null || isNaN(num)) return;`,
          `        var hit = (num ${tt.operator} ${JSON.stringify(tt.threshold)});`,
          `        var edge = ${edgeStr};`,
          `        var should = (edge === 'both') ? (hit !== prevHit) : (edge === 'falling') ? (prevHit && !hit) : (hit && !prevHit);`,
          `        prevHit = hit;`,
          `        if (!should) return;`,
          `        var __evt = { detail: { value: num } };`,
          `        if (steps) { execSteps(steps, __evt); } else { execAction('${binding.targetComponentId}', '${binding.targetAction}', params, __evt); }`,
          `      }`,
          `      window.__wc_dataSubs.push({ sourceId: '${tt.dataSourceId}', fn: handle });`,
          `      // 补拉当前数据快照：若数据层脚本先于本脚本执行，其初始通知发生在订阅注册前`,
          `      if (typeof window.__wc_getSourceData === 'function') {`,
          `        var __snap = window.__wc_getSourceData('${tt.dataSourceId}');`,
          `        if (__snap !== undefined) { try { handle(__snap); } catch(e) {} }`,
          `      }`,
          `    })();`,
          "",
        );
      } else {
        bindingCount++;
        lines.push(
          `    // Threshold trigger (source=${tt.dataSourceId ?? ""}, componentId=${tt.componentId ?? ""}, op=${tt.operator}) → ${binding.targetAction}: ${binding.targetComponentId}`,
          `    // ${tt.dataSourceId ? "非法比较运算符" : "组件级阈值监听需要运行时组件状态，静态发布暂不支持（仅 dataSourceId 形式可发布）"}`,
          "",
        );
      }
    } else {
      bindingCount++;
      lines.push(
        `    // State trigger → ${binding.targetAction}: ${binding.targetComponentId}`,
        `    // state 触发源编辑区与发布端均未实现（两端一致的已知缺口，见 A3 待办）`,
        "",
      );
    }
  }

  lines.push("  });");

  return bindingCount > 0 ? lines.join("\n") : "";
}

/**
 * 将编辑器事件名映射为 DOM 事件名
 *
 * 编辑器事件名有两套风格（见 eventActionRegistry.ts）：
 * - 组件通用事件：React 风格 onXxx（onClick / onDblClick / onMouseEnter ...）
 * - 输入类事件：原生小写（input / change / focus ...）
 * onXxx 必须显式映射，否则 ?? sourceEvent 会把 'onClick' 原样塞进
 * addEventListener —— DOM 只认 'click'，点击/tabs 切换全部静默失效
 * （2026-11-26 线上事故根因）。
 */
function mapEventName(sourceEvent: string): string {
  const map: Record<string, string> = {
    // 原生小写风格（输入类组件事件）
    click: "click",
    dblclick: "dblclick",
    "double-click": "dblclick",
    mouseenter: "mouseenter",
    "mouse-enter": "mouseenter",
    hover: "mouseenter",
    mouseleave: "mouseleave",
    "mouse-leave": "mouseleave",
    mousemove: "mousemove",
    mousedown: "mousedown",
    mouseup: "mouseup",
    focus: "focus",
    blur: "blur",
    change: "change",
    input: "input",
    submit: "submit",
    keydown: "keydown",
    keyup: "keyup",
    keypress: "keypress",
    scroll: "scroll",
    resize: "resize",
    // React 风格 onXxx（组件通用事件，DEFAULT_EVENTS / DEFAULT_EVENT_BY_SOURCE）
    onClick: "click",
    onDblClick: "dblclick",
    onDoubleclick: "dblclick",
    onMouseEnter: "mouseenter",
    onMouseleave: "mouseleave",
    onMouseLeave: "mouseleave",
    onMouseMove: "mousemove",
    onMouseDown: "mousedown",
    onMouseUp: "mouseup",
    onFocus: "focus",
    onBlur: "blur",
    onChange: "change",
    onInput: "input",
    onSubmit: "submit",
    onKeydown: "keydown",
    onKeyDown: "keydown",
    onKeyup: "keyup",
    onKeyUp: "keyup",
    onKeypress: "keypress",
    onScroll: "scroll",
    onResize: "resize",
  };
  return map[sourceEvent] ?? sourceEvent;
}
