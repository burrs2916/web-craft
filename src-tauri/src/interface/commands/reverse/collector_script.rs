//! 采集脚本生成器（反推 Stage 1 · capture）
//!
//! 通过 `WebviewWindowBuilder::initialization_script` 注入隐藏窗口，
//! 在 documentStart 运行：等待 load + DOM 静默后遍历整页，产出两份 JSON：
//! - `dom`    ：轻量节点树（tag/选择器/绝对坐标 rect/可见性/关键 attrs/直接文本）+ meta + links + assets
//! - `styles` ：每节点 IrStyleSummary 子集 + StyleSample[]（role/weight 语义与
//!              `src/reverse/types.ts` 一致，可直接喂 `theme/deriveTheme.ts`）
//!
//! 回传通道：POST `http://127.0.0.1:<port>/ingest`（见 sink.rs）。
//! 不走 Tauri IPC —— 外部站点 origin 不会被注入 `__TAURI_INTERNALS__`，
//! 放开 remote capability 属安全反模式；loopback fetch + CORS 是确定可行的通道。

use serde::Serialize;

/// 注入配置（序列化后替换模板里的 `__WC_REV_CFG__` 占位符）
/// camelCase：与采集 JS 内 CFG.jobId / CFG.pageSlug 读取名一致
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CollectorConfig<'a> {
    sink: &'a str,
    token: &'a str,
    job_id: &'a str,
    page_slug: &'a str,
    viewport: u32,
}

/// JS 模板。约束：
/// - 全部字符串用单引号，禁止出现 `"#` 序列（会截断 Rust raw string）；
/// - 只用 ES2017 内的语法（WKWebView documentStart 时页面 polyfill 尚未运行）；
/// - 幂等 + 仅主帧（initialization_script 对每个 frame 都会执行）。
const COLLECTOR_JS: &str = r#"(function () {
  try { if (window !== window.top) return; } catch (e) { return; }
  var CFG = __WC_REV_CFG__;
  if (!CFG || !CFG.sink || !CFG.token) return;
  if (window.__wcRevStarted) return;
  window.__wcRevStarted = true;

  var MAX_NODES = 15000;
  var MAX_SAMPLES = 4000;
  var TXT_CAP = 300;

  // 注入即上报 probe：脚本一执行就发一条轻量事件（不等 load/idle）。
  // 采集窗口「静默」时用它区分「WebView 没加载/脚本没执行」与「加载了但时序卡住」。
  try {
    post('probe', {
      href: String(location.href).slice(0, 300),
      readyState: document.readyState,
      ts: Date.now()
    });
  } catch (e0) {}

  function r1(n) { return Math.round(n * 10) / 10; }
  function px(v) { var n = parseFloat(v); return isFinite(n) ? r1(n) : null; }

  function absRect(el) {
    var b = el.getBoundingClientRect();
    var sx = window.scrollX || window.pageXOffset || 0;
    var sy = window.scrollY || window.pageYOffset || 0;
    return [r1(b.left + sx), r1(b.top + sy), r1(b.width), r1(b.height)];
  }

  function nthChildIndex(el) {
    var i = 1, s = el;
    while ((s = s.previousElementSibling)) i++;
    return i;
  }

  function selectorOf(el) {
    var parts = [], node = el, guard = 0;
    while (node && node.nodeType === 1 && node.tagName !== 'BODY' && guard++ < 40) {
      if (!node.parentElement) break;
      parts.unshift(node.tagName.toLowerCase() + ':nth-child(' + nthChildIndex(node) + ')');
      node = node.parentElement;
    }
    return 'body > ' + parts.join(' > ');
  }

  function contextBg(el) {
    var node = el, guard = 0;
    while (node && guard++ < 30) {
      var bg;
      try { bg = getComputedStyle(node).backgroundColor; } catch (e) { return null; }
      if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') return bg;
      node = node.parentElement;
    }
    return null;
  }

  function isNonNeutral(color) {
    // rgb()/rgba() 快速饱和度判定：max-min 明显即为彩色
    var m = String(color || '').match(/rgba?\(([^)]+)\)/);
    if (!m) return false;
    var p = m[1].split(',').map(function (x) { return parseFloat(x); });
    var mx = Math.max(p[0], p[1], p[2]), mn = Math.min(p[0], p[1], p[2]);
    if (p.length > 3 && (p[3] === 0 || isNaN(p[3]))) return false;
    return (mx - mn) / 255 > 0.15;
  }

  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, LINK: 1, META: 1, TITLE: 1 };
  var SECTION_HINT = /(hero|banner|section|feature|pricing|gallery|testimonial|faq|cta)/i;
  var BTN_HINT = /(btn|button)/i;

  function directText(el) {
    var t = '', n = el.firstChild;
    while (n) {
      if (n.nodeType === 3) { t += n.data; if (t.length > TXT_CAP) break; }
      n = n.nextSibling;
    }
    t = t.replace(/\s+/g, ' ').trim();
    return t ? t.slice(0, TXT_CAP) : '';
  }

  function attrsOf(el, tag) {
    var a = {};
    if (tag === 'a' && el.getAttribute('href') !== null) a.href = el.href;
    if (tag === 'img') {
      if (el.getAttribute('src')) a.src = el.src;
      var alt = el.getAttribute('alt'); if (alt) a.alt = alt.slice(0, 160);
      if (el.getAttribute('srcset')) a.hasSrcset = true;
      if (el.naturalWidth) { a.nw = el.naturalWidth; a.nh = el.naturalHeight; }
    }
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      var ty = el.getAttribute('type'); if (ty) a.type = ty;
      var nm = el.getAttribute('name'); if (nm) a.name = nm;
      var ph = el.getAttribute('placeholder'); if (ph) a.placeholder = String(ph).slice(0, 120);
      if (el.required) a.required = true;
      if (tag === 'select') {
        a.options = [];
        for (var i = 0; i < el.options.length && a.options.length < 50; i++) {
          a.options.push(String(el.options[i].textContent || '').trim().slice(0, 80));
        }
        // 默认态：选中索引与当前值（还原 select 初始显示项用）
        a.selectedIndex = typeof el.selectedIndex === 'number' ? el.selectedIndex : -1;
        if (el.value) a.value = String(el.value).slice(0, 120);
      }
    }
    if (tag === 'button') { var tp = el.getAttribute('type'); if (tp) a.type = tp; }
    if (tag === 'form') {
      if (el.getAttribute('action')) a.action = el.getAttribute('action');
      if (el.getAttribute('method')) a.method = el.getAttribute('method');
    }
    if (tag === 'iframe' || tag === 'video' || tag === 'audio' || tag === 'source') {
      if (el.getAttribute('src')) a.src = el.src;
      var po = el.getAttribute && el.getAttribute('poster'); if (po) a.poster = po;
    }
    var role = el.getAttribute && el.getAttribute('role'); if (role) a.ariaRole = role;
    var lab = el.getAttribute && el.getAttribute('aria-label'); if (lab) a.ariaLabel = String(lab).slice(0, 120);
    return a;
  }

  function styleSummaryOf(cs, el) {
    var pad = cs.paddingLeft ? [px(cs.paddingTop), px(cs.paddingRight), px(cs.paddingBottom), px(cs.paddingLeft)] : null;
    var s = {
      color: cs.color || undefined,
      backgroundColor: cs.backgroundColor || undefined,
      backgroundImage: (cs.backgroundImage && cs.backgroundImage !== 'none') ? String(cs.backgroundImage).slice(0, 300) : undefined,
      fontSize: px(cs.fontSize),
      fontWeight: cs.fontWeight || undefined,
      lineHeightPx: px(cs.lineHeight),
      borderRadiusPx: px(cs.borderTopLeftRadius),
      borderTopWidthPx: px(cs.borderTopWidth),
      borderColor: cs.borderTopColor || undefined,
      boxShadow: (cs.boxShadow && cs.boxShadow !== 'none') ? String(cs.boxShadow).slice(0, 240) : undefined,
      fontFamily: cs.fontFamily ? String(cs.fontFamily).slice(0, 160) : undefined,
      display: cs.display || undefined,
      flexDirection: cs.flexDirection || undefined,
      gapPx: cs.rowGap && cs.rowGap !== 'normal' ? px(cs.rowGap) : null,
      paddingPx: pad,
      opacity: parseFloat(cs.opacity),
      // 图片填充模式（只有 img 有意义）：logo 常是 contain，组件默认是 cover
      objectFit: (el && el.tagName === 'IMG' && cs.objectFit) ? cs.objectFit : undefined,
      // 文字填充色：渐变文字的判据（背景是渐变 + 填充色透明 = background-clip:text）
      textFillColor: cs.webkitTextFillColor || undefined,
      // background-clip 计算值：渐变文字的第二判据（'text'）——
      // 与 textFillColor 互为备份（任一成立即判渐变文字），单信号缺失不至于整段漏判
      backgroundClip: (cs.backgroundClip && cs.backgroundClip !== 'none') ? String(cs.backgroundClip).slice(0, 40) : undefined,
      // 文字对齐：居中构图（hero 标题/副标题/描述）不能全按 left 承接，否则整屏重心偏左
      textAlign: cs.textAlign || undefined,
      after: pseudoAfterOf(el),
      // :hover 换色声明：与 headless reverse-capture.mjs 同算法，拿不到就留空
      hover: hoverStyleOf(el)
    };
    return s;
  }

  // ::after 伪元素摘要（导航下划线指示等装饰信号）。
  // 只对 a / button 取样：伪元素计算样式比普通样式贵，而装饰性指示条几乎只挂在链接上。
  function pseudoAfterOf(el) {
    if (!el || !el.tagName) return undefined;
    var tag = el.tagName;
    if (tag !== 'A' && tag !== 'BUTTON') return undefined;
    var ps;
    try { ps = getComputedStyle(el, '::after'); } catch (e) { return undefined; }
    if (!ps) return undefined;
    var content = ps.content;
    if (!content || content === 'none' || content === 'normal') return undefined;
    var bgImage = (ps.backgroundImage && ps.backgroundImage !== 'none') ? String(ps.backgroundImage).slice(0, 300) : undefined;
    var bgColor = (ps.backgroundColor && ps.backgroundColor !== 'transparent' && ps.backgroundColor !== 'rgba(0, 0, 0, 0)') ? ps.backgroundColor : undefined;
    if (!bgImage && !bgColor) return undefined;
    return {
      content: String(content).slice(0, 40),
      backgroundImage: bgImage,
      backgroundColor: bgColor,
      heightPx: px(ps.height),
      widthPx: px(ps.width),
      borderRadiusPx: px(ps.borderTopLeftRadius),
      bottomPx: px(ps.bottom),
      transform: (ps.transform && ps.transform !== 'none') ? String(ps.transform).slice(0, 120) : undefined,
      transition: (ps.transition && ps.transition !== 'all 0s ease 0s') ? String(ps.transition).slice(0, 160) : undefined
    };
  }

  // :hover 换色声明（CSSOM 规则读取）。
  // WKWebView 注入脚本没有 CDP CSS.forcePseudoState，无法强制伪类后取 computed；
  // 只能读样式表里显式声明的 :hover 规则（声明值是原样事实）。headless 侧
  // reverse-capture.mjs 用同一算法，保证两端产物契约一致。
  // 约束：ES2017、单引号、模板体内不出现引号紧接井号的序列（r# 字符串安全）。
  function hoverStyleOf(el) {
    if (!el || !el.tagName) return undefined;
    var tag = el.tagName;
    if (tag !== 'A' && tag !== 'BUTTON') return undefined;
    var out = {};
    try {
      var sheets = document.styleSheets;
      for (var i = 0; i < sheets.length; i++) {
        var rules;
        try { rules = sheets[i].cssRules; } catch (e) { continue; }
        if (!rules) continue;
        for (var j = 0; j < rules.length; j++) {
          var rule = rules[j];
          var selText = rule.selectorText;
          if (!selText || selText.indexOf(':hover') < 0) continue;
          var plain = selText.replace(/:hover/g, '');
          var parts = plain.split(',');
          var matched = false;
          for (var k = 0; k < parts.length; k++) {
            var one = parts[k].trim();
            if (!one) continue;
            try { if (el.matches(one)) { matched = true; break; } } catch (e2) {}
          }
          if (!matched || !rule.style) continue;
          var st = rule.style;
          var c = st.color;
          var b = st.backgroundColor;
          var bd = st.borderTopColor || st.borderColor;
          // var(--x) 声明值不解析（猜色比留空更糟）；其余原样透传给 Mapper 归一。
          if (c && c.indexOf('var(') < 0) out.color = String(c).slice(0, 120);
          if (b && b.indexOf('var(') < 0) out.backgroundColor = String(b).slice(0, 120);
          if (bd && bd.indexOf('var(') < 0) out.borderColor = String(bd).slice(0, 120);
        }
      }
    } catch (e) {}
    return Object.keys(out).length ? out : undefined;
  }

  function pushSample(samples, s) {
    if (samples.length >= MAX_SAMPLES) return;
    samples.push(s);
  }

  // :root 自定义属性直采 —— 原站自己声明的设计令牌就是最权威的事实源。
  // 颜色数学只能猜（品牌色可能只以 rgba/渐变停点出现），声明值是原样事实。
  function cssVarsOf() {
    var out = {};
    try {
      var cs = getComputedStyle(document.documentElement);
      var n = cs.length;
      for (var i = 0; i < n; i++) {
        var name = cs[i];
        if (!name || name.indexOf('--') !== 0) continue;
        var v = cs.getPropertyValue(name);
        if (!v) continue;
        var s = String(v).trim();
        if (!s) continue;
        out[name] = s.slice(0, 160);
        if (Object.keys(out).length >= 240) break;
      }
    } catch (e) {}
    return out;
  }

  function collect() {
    var nodes = [], nodeStyles = [], samples = [];
    var body = document.body;
    if (!body) return { nodes: nodes, nodeStyles: nodeStyles, samples: samples, cssVars: {} };

    var queue = [[body, -1]];
    var count = 0;
    while (queue.length && count < MAX_NODES) {
      var item = queue.shift();
      var el = item[0], parentIdx = item[1];
      var tagRaw = el.tagName.toLowerCase();
      if (SKIP_TAGS[tagRaw]) continue;

      var cs;
      try { cs = getComputedStyle(el); } catch (e) { continue; }
      var disp = cs.display, vis = cs.visibility, op = parseFloat(cs.opacity);
      var rect = absRect(el);
      var area = Math.max(0, rect[2] * rect[3]);
      var rendered = disp !== 'none' && vis !== 'hidden' && !(op <= 0.01) && area > 0;

      var idx = count++;
      var sel = selectorOf(el);
      var cls = typeof el.className === 'string' ? el.className.slice(0, 200) : '';
      var txt = directText(el);
      nodes.push({
        i: idx, p: parentIdx, tag: tagRaw, sel: sel, rect: rect,
        id: el.id || undefined, cls: cls || undefined,
        disp: disp, vis: vis !== 'visible' ? vis : undefined,
        op: op < 1 ? op : undefined,
        attrs: attrsOf(el, tagRaw),
        txt: txt || undefined
      });

      if (tagRaw !== 'svg' && tagRaw !== 'canvas' && tagRaw !== 'img') {
        var kids = el.children;
        for (var k = 0; k < kids.length; k++) queue.push([kids[k], idx]);
      }

      nodeStyles.push({ sel: sel, viewport: CFG.viewport, style: styleSummaryOf(cs, el) });

      if (!rendered) continue;
      var weight = Math.max(1, Math.round(area));
      var bg = cs.backgroundColor;
      if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
        var bgRole = 'background';
        if (/^(section|main|footer|header|aside)$/.test(tagRaw) || SECTION_HINT.test(cls)) bgRole = 'sectionBackground';
        else if (parseFloat(cs.borderTopLeftRadius) > 0 && (cs.boxShadow !== 'none' || parseFloat(cs.borderTopWidth) > 0)) bgRole = 'cardBackground';
        pushSample(samples, { weight: weight, role: bgRole, color: bg, contextBg: contextBg(el.parentElement), source: { viewUrl: location.href, selector: sel } });
      }
      var bw = parseFloat(cs.borderTopWidth);
      if (bw > 0 && cs.borderTopStyle !== 'none') {
        pushSample(samples, { weight: Math.max(1, Math.round(rect[2] + rect[3])), role: 'border', color: cs.borderTopColor, contextBg: contextBg(el), source: { viewUrl: location.href, selector: sel } });
      }
      var heading = /^h[1-6]$/.test(tagRaw);
      if (txt || heading) {
        var tRole = heading ? 'heading' : 'text';
        if (tagRaw === 'a') tRole = 'link';
        else if (tagRaw === 'button' || (tagRaw === 'input' && /submit|button/.test(el.getAttribute('type') || '')) || BTN_HINT.test(cls)) tRole = 'button';
        pushSample(samples, {
          weight: weight, role: tRole, color: cs.color, contextBg: contextBg(el),
          fontSize: px(cs.fontSize), lineHeightPx: px(cs.lineHeight), fontFamily: cs.fontFamily ? String(cs.fontFamily).slice(0, 160) : undefined,
          source: { viewUrl: location.href, selector: sel }
        });
      }
      if (cs.boxShadow && cs.boxShadow !== 'none') {
        pushSample(samples, { weight: weight, role: 'shadow', color: cs.boxShadow.slice(0, 240), source: { viewUrl: location.href, selector: sel } });
      }
    }
    return { nodes: nodes, nodeStyles: nodeStyles, samples: samples, cssVars: cssVarsOf() };
  }

  function metaInfo() {
    var de = document.documentElement;
    var desc = '';
    var md = document.querySelector('meta[name="description"]');
    if (md) desc = String(md.getAttribute('content') || '').slice(0, 400);
    var icon = '';
    var li = document.querySelector('link[rel~="icon"]');
    if (li && li.href) icon = li.href;
    var links = [], imgs = [], sheets = [];
    var as = document.querySelectorAll('a[href]');
    for (var i = 0; i < as.length && links.length < 500; i++) {
      var href = as[i].href || '';
      if (/^(javascript|mailto|tel):/i.test(href)) continue;
      var text = String(as[i].textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      links.push({
        href: href, text: text,
        sameOrigin: href.indexOf(location.origin) === 0,
        anchor: String(as[i].getAttribute('href') || '').charAt(0) === '#'
      });
    }
    var is = document.querySelectorAll('img[src]');
    for (var j = 0; j < is.length && imgs.length < 300; j++) {
      imgs.push({ src: is[j].src, alt: String(is[j].getAttribute('alt') || '').slice(0, 160) });
    }
    var ls = document.querySelectorAll('link[rel="stylesheet"]');
    for (var s = 0; s < ls.length; s++) sheets.push(ls[s].href);
    return {
      title: document.title || '',
      description: desc,
      favicon: icon,
      url: location.href,
      contentWidth: Math.max(de.scrollWidth, document.body ? document.body.scrollWidth : 0, window.innerWidth),
      contentHeight: Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0),
      dpr: window.devicePixelRatio || 1,
      viewport: CFG.viewport,
      links: links,
      images: imgs,
      stylesheets: sheets
    };
  }

  function post(kind, payload) {
    var body;
    try {
      body = JSON.stringify({
        token: CFG.token, jobId: CFG.jobId, pageSlug: CFG.pageSlug,
        viewport: CFG.viewport, kind: kind, payload: payload
      });
    } catch (e) { return; }
    // keepalive 仅限小 body：WKWebView/Chromium keepalive 配额约 64KB，
    // styles 大包超限会被静默拒绝——连接不建立、服务端无痕迹、重试同样失败。
    // 大包走普通 fetch：dom/styles 上报发生在采集回调内，此时窗口尚未被
    // 服务端关闭（dom+styles 落盘配齐才关窗），页面存活足以完成普通 fetch。
    var useKeepalive = body.length < 60000;
    function attempt(n) {
      fetch(CFG.sink, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body, mode: 'cors', keepalive: useKeepalive
      }).then(function (res) {
        if (!res.ok) throw new Error('http ' + res.status);
      }).catch(function (err) {
        if (n > 0) setTimeout(function () { attempt(n - 1); }, 1500);
        else { try { console.warn('[wc-reverse] ingest post failed', kind, err); } catch (e2) {} }
      });
    }
    attempt(2);
  }

  function run() {
    // 节点探针：run() 被调（load 或 22s 兜底）即上报——区分「run() 没被调（load 挂起）」
    // 与「run() 内部等待链卡住」。小 payload 走 keepalive，恒在配额内。
    try {
      post('run-started', { readyState: document.readyState, ts: Date.now() });
    } catch (e4) {}
    // load 后等 DOM 静默（SPA 渲染落地），再采集。
    // 静默窗 10s；**独立硬上限 15s 不受 mutation 清除**——持续动画页（打字机终端/轮播）
    // 会每 <1200ms 一次 mutation，若静默窗可被无限重置则 idle 永不 resolve（实测根因）。
    var idle = new Promise(function (resolve) {
      var settled = false;
      function done() {
        if (settled) return;
        settled = true;
        try { mo.disconnect(); } catch (e3) {}
        clearTimeout(timer); clearTimeout(hard);
        try { post('idle-done', { via: via, ts: Date.now() }); } catch (e5) {}
        resolve();
      }
      var via = 'silence';
      var mo = new MutationObserver(function () {
        clearTimeout(timer);
        timer = setTimeout(done, 1200);
      });
      var timer = setTimeout(done, 10000);
      var hard = setTimeout(function () { via = 'hard-limit'; done(); }, 15000);
      try { mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); }
      catch (e) { via = 'observer-error'; done(); }
    });
    // 字体就绪（3s 兜底）：慢字体落地会整体改变度量，过早采样会偏。
    var fontsReady = new Promise(function (resolve) {
      var done = false;
      function finish() { if (!done) { done = true; resolve(); } }
      setTimeout(finish, 3000);
      try {
        if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
          document.fonts.ready.then(finish, finish);
        } else { finish(); }
      } catch (e) { finish(); }
    });
    // 背景双采样稳定检测：连续两次背景一致才认为渲染稳定（防采到加载态/骨架屏）。
    // 上限 5 轮 x 800ms，超出强制放行（不能无限等）。
    function bodyBg() {
      try {
        var root = getComputedStyle(document.documentElement).backgroundColor;
        var body = document.body ? getComputedStyle(document.body).backgroundColor : '';
        return root + '/' + body;
      } catch (e) { return 'unknown'; }
    }
    function bgStable(resolve) {
      var prev = bodyBg(), rounds = 0;
      var iv = setInterval(function () {
        rounds++;
        var cur = bodyBg();
        if (cur === prev) { clearInterval(iv); resolve(); return; }
        prev = cur;
        if (rounds >= 5) { clearInterval(iv); resolve(); }
      }, 800);
    }
    idle.then(function () {
      fontsReady.then(function () {
        bgStable(function () {
          setTimeout(function () {
            try {
              var data = collect();
              var meta = metaInfo();
              post('dom', { meta: meta, nodes: data.nodes });
              post('styles', { nodeStyles: data.nodeStyles, samples: data.samples, cssVars: data.cssVars });
            } catch (e) {
              post('error', { message: String((e && e.stack) || e) });
            }
          }, 200);
        });
      });
    });
  }

  if (document.readyState === 'complete') run();
  else window.addEventListener('load', run, { once: true });
  // 兜底：load 因慢资源迟迟不触发时，22s 后强制采一次（readyState 保护幂等）
  setTimeout(function () { if (!window.__wcRevFired2) { window.__wcRevFired2 = true; if (document.readyState !== 'complete') run(); } }, 22000);

  // Rust watchdog 入口：隐藏 WKWebView 的 page 可能被系统整体挂起（timer 冻结），
  // 等待链永不 resolve、22s 兜底同样冻结。窗口超时无数据时 Rust 侧 evaluate_script
  // 调本函数——evaluate 本身会唤醒页面，直接跳过等待链采集上报。
  window.__wcRevForce = function () {
    if (window.__wcRevForceFired) return 'already';
    window.__wcRevForceFired = true;
    try {
      var data = collect();
      var meta = metaInfo();
      post('dom', { meta: meta, nodes: data.nodes });
      post('styles', { nodeStyles: data.nodeStyles, samples: data.samples, cssVars: data.cssVars });
      return 'forced';
    } catch (e) { return 'err:' + String((e && e.message) || e); }
  };
})();
"#;

/// 采集回传参数（与前端 `captureWindowParams` 对齐）
pub struct CollectorParams<'a> {
    /// 形如 `http://127.0.0.1:{port}/ingest`
    pub sink_url: &'a str,
    pub token: &'a str,
    pub job_id: &'a str,
    pub page_slug: &'a str,
    pub viewport: u32,
}

/// 生成注入脚本：把配置 JSON 替换进模板占位符。
/// token/job_id/page_slug 已由调用方做标识符白名单校验，且经 serde 转义，无注入面。
pub fn build_collector_script(p: &CollectorParams<'_>) -> String {
    let cfg = CollectorConfig {
        sink: p.sink_url,
        token: p.token,
        job_id: p.job_id,
        page_slug: p.page_slug,
        viewport: p.viewport,
    };
    let json = match serde_json::to_string(&cfg) {
        Ok(j) => j,
        Err(_) => "{}".to_string(),
    };
    COLLECTOR_JS.replace("__WC_REV_CFG__", &json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placeholder_is_replaced_with_valid_json() {
        let js = build_collector_script(&CollectorParams {
            sink_url: "http://127.0.0.1:45123/ingest",
            token: "abc123",
            job_id: "job-1",
            page_slug: "home",
            viewport: 1440,
        });
        assert!(!js.contains("__WC_REV_CFG__"), "占位符必须被替换");
        assert!(js.contains("\"token\":\"abc123\""));
        assert!(js.contains("\"viewport\":1440"));
        assert!(js.contains("\"pageSlug\":\"home\""));
    }

    #[test]
    fn special_chars_are_json_escaped_not_injected() {
        // 即使调用方校验被绕过，serde_json 转义也必须防住提前闭合对象
        let js = build_collector_script(&CollectorParams {
            sink_url: "http://127.0.0.1:1/ingest",
            token: "a\"};alert(1);//",
            job_id: "j",
            page_slug: "p",
            viewport: 1,
        });
        assert!(js.contains("\\\"};alert(1);//"), "双引号必须被转义为 \\\"");
        assert_eq_single_occurrence(&js, "var CFG = {");
    }

    #[test]
    fn template_contains_no_raw_string_breaker() {
        // r#"..."# 安全：模板体内不允许出现 "# 序列
        assert!(!COLLECTOR_JS.contains("\"#"));
    }

    #[test]
    fn template_waits_for_fonts_and_bg_stability() {
        // P0-1：静默窗 10s + 字体就绪 + 背景双采样稳定检测，防采到加载态白屏
        assert!(COLLECTOR_JS.contains("document.fonts.ready"), "必须等待字体就绪");
        assert!(COLLECTOR_JS.contains("bgStable"), "必须有背景稳定检测");
        assert!(COLLECTOR_JS.contains("setTimeout(done, 10000)"), "静默窗必须是 10s（5s 会截断慢水合）");
        // idle 硬上限：持续 mutation（打字机/轮播动画）会不断重置静默窗，
        // 若无独立硬上限则 idle 永不 resolve、dom/styles 永不上报（实测 terminal/snap-craft 根因）
        assert!(COLLECTOR_JS.contains("}, 15000)"), "idle 必须有独立硬上限 15s");
        assert!(COLLECTOR_JS.contains("rounds >= 5"), "背景稳定检测必须有轮数上限（防无限等）");
    }

    #[test]
    fn template_reports_probe_before_wait_chain() {
        // probe 必须在等待链之前发出：注入即上报，用于「采集窗口静默」判读
        let probe_pos = COLLECTOR_JS.find("post('probe'").expect("必须有 probe 上报");
        let run_pos = COLLECTOR_JS.find("function run()").expect("必须有 run()");
        assert!(probe_pos < run_pos, "probe 必须先于 run() 等待链（不等 load/idle）");
    }

    #[test]
    fn template_post_uses_conditional_keepalive() {
        // P0 styles 丢失根因锁：keepalive 配额（WKWebView/Chromium ~64KB）会静默拒绝
        // styles 大包——连接不建立、服务端无痕迹、重试同拒。大 body 必须走普通 fetch。
        assert!(
            COLLECTOR_JS.contains("var useKeepalive = body.length < 60000"),
            "keepalive 必须按 body 大小条件化（60KB 阈值）"
        );
        assert!(
            COLLECTOR_JS.contains("keepalive: useKeepalive"),
            "fetch 必须使用条件化的 useKeepalive，禁止写死 true"
        );
        assert!(
            !COLLECTOR_JS.contains("keepalive: true"),
            "禁止无条件 keepalive: true（会静默丢弃 >64KB 的 styles 大包）"
        );
    }

    #[test]
    fn template_has_watchdog_force_entry() {
        // page 挂起兜底锁：Rust watchdog 45s 无数据 → evaluate 调 __wcRevForce 强制采集。
        // 幂等挡（__wcRevForceFired）防止与正常等待链双发（dom/styles 重复上报）。
        assert!(COLLECTOR_JS.contains("window.__wcRevForce = function"), "必须有 watchdog 强制采集入口");
        assert!(COLLECTOR_JS.contains("__wcRevForceFired"), "强制采集必须幂等（防与正常链双发）");
        assert!(COLLECTOR_JS.contains("post('dom', { meta: meta, nodes: data.nodes })"), "强制采集必须复用 collect 产物通道");
    }

    #[test]
    fn template_captures_select_default_state() {
        // P1-2：select 必须采默认选中项（selectedIndex/value），否则还原错默认值
        assert!(COLLECTOR_JS.contains("a.selectedIndex = typeof el.selectedIndex === 'number' ? el.selectedIndex : -1"));
        assert!(COLLECTOR_JS.contains("a.value = String(el.value).slice(0, 120)"));
    }

    #[test]
    fn template_captures_hover_color_declarations() {
        // :hover 换色采集：两端同算法（CSSOM 声明值，不依赖 CDP 强制伪类）。
        assert!(COLLECTOR_JS.contains("function hoverStyleOf(el)"), "必须有 :hover 采集函数");
        assert!(COLLECTOR_JS.contains("hover: hoverStyleOf(el)"), "styleSummaryOf 必须挂 hover");
        assert!(COLLECTOR_JS.contains("selText.indexOf(':hover')"), "必须识别 :hover 规则");
        assert!(COLLECTOR_JS.contains("out.backgroundColor"), "必须采悬停底色");
        assert!(COLLECTOR_JS.contains("out.borderColor"), "必须采悬停描边色");
        assert!(COLLECTOR_JS.contains("c.indexOf('var(') < 0"), "var(--x) 必须跳过而非猜色");
    }

    fn assert_eq_single_occurrence(hay: &str, needle: &str) {
        assert_eq!(hay.matches(needle).count(), 1);
    }
}
