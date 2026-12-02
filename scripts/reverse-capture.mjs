#!/usr/bin/env node
/**
 * headless-capture.mjs — 暗盒反推采集适配器（沙箱/CI 版，无 Tauri WKWebView）
 *
 * 复刻 Rust collector_script.rs 的产物契约：对给定 URL 用本机 Chrome（headless）
 * 加载，抽取 DOM 树 + computed style + 主题证据 + :root 变量，写成
 *   {out}/capture/{slug}/{viewport}/dom.json      （CapturedDomJson）
 *   {out}/capture/{slug}/{viewport}/computed.json （CapturedComputedJson）
 * 供 runDeterministicPipeline 直接消费（与真实反推同一份管线）。
 *
 * 用法：
 *   node scripts/reverse-capture.mjs --url http://127.0.0.1:8137/en/ --slug home --out /tmp/reverse-job
 *
 * 契约字段见 src/reverse/structure/buildSiteIr.ts（CapturedDomNode / CapturedMeta /
 * CapturedDomJson / CapturedComputedJson）与 src/reverse/siteIr.ts（IrStyleSummary）。
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const CHROME =
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function parseArgs(argv) {
  const a = { port: 9222, viewport: 1440, out: "/tmp/reverse-job" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--url") a.url = argv[++i];
    else if (k === "--slug") a.slug = argv[++i];
    else if (k === "--out") a.out = argv[++i];
    else if (k === "--port") a.port = Number(argv[++i]);
    else if (k === "--viewport") a.viewport = Number(argv[++i]);
  }
  if (!a.url || !a.slug) {
    console.error("用法: --url <url> --slug <slug> [--out dir] [--port 9222] [--viewport 1440]");
    process.exit(2);
  }
  return a;
}

/** 等待 DevTools 端点可用 */
async function waitForDevTools(port, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return await r.json();
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`DevTools 端口 ${port} 未就绪`);
}

function cdpSend(ws, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const onMsg = (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id === id) {
        ws.removeEventListener("message", onMsg);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    };
    ws.addEventListener("message", onMsg);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function connect(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = list.find((t) => t.type === "page") ?? list[0];
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res);
    ws.addEventListener("error", (e) => rej(new Error(e.message || "ws error")));
  });
  let nextId = 1;
  const send = (m, p) => cdpSend(ws, nextId++, m, p);
  await send("Page.enable");
  await send("Runtime.enable");
  return { ws, send };
}

/** 页面内抽取脚本（返回 JSON 字符串，避免大对象 CDP 直传）。*/
const EXTRACT_FN = `(async () => {
  const norm = (v) => (v === undefined || v === null || v === "" || v === "none") ? undefined : v;
  const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : undefined; };
  const r1 = (n) => Math.round(n * 10) / 10;
  function sameOrigin(href) {
    try { return new URL(href, location.href).origin === location.origin; } catch { return false; }
  }
  // 与生产 collector_script.rs 的 hoverStyleOf 同算法：读 CSSOM :hover 声明值，
  // 不依赖 CDP 强制伪类，保证两端产物契约一致。var(--x) 不解析（猜色比留空更糟）。
  function hoverStyleOf(el) {
    const tag = el && el.tagName;
    if (!tag || (tag !== "A" && tag !== "BUTTON")) return undefined;
    const out = {};
    try {
      const sheets = document.styleSheets;
      for (let i = 0; i < sheets.length; i++) {
        let rules;
        try { rules = sheets[i].cssRules; } catch { continue; }
        if (!rules) continue;
        for (let j = 0; j < rules.length; j++) {
          const rule = rules[j];
          const selText = rule.selectorText;
          if (!selText || selText.indexOf(":hover") < 0) continue;
          const parts = selText.replace(/:hover/g, "").split(",");
          let matched = false;
          for (let k = 0; k < parts.length; k++) {
            const one = parts[k].trim();
            if (!one) continue;
            try { if (el.matches(one)) { matched = true; break; } } catch {}
          }
          if (!matched || !rule.style) continue;
          const st = rule.style;
          const c = st.color, b = st.backgroundColor, bd = st.borderTopColor || st.borderColor;
          if (c && c.indexOf("var(") < 0) out.color = norm(String(c).slice(0, 120));
          if (b && b.indexOf("var(") < 0) out.backgroundColor = norm(String(b).slice(0, 120));
          if (bd && bd.indexOf("var(") < 0) out.borderColor = norm(String(bd).slice(0, 120));
        }
      }
    } catch {}
    return Object.keys(out).length ? out : undefined;
  }
  function extractStyle(el, cs) {
    const s = {};
    s.color = norm(cs.color);
    s.backgroundColor = norm(cs.backgroundColor);
    s.backgroundImage = norm(cs.backgroundImage);
    if (cs.fontSize) s.fontSize = num(cs.fontSize);
    s.fontWeight = norm(cs.fontWeight);
    if (cs.lineHeight && cs.lineHeight !== "normal") {
      const lh = num(cs.lineHeight);
      s.lineHeightPx = lh && /px$/.test(cs.lineHeight) ? lh : (lh ? lh * (num(cs.fontSize) || 16) : undefined);
    } else if (cs.lineHeight === "normal") {
      s.lineHeightPx = (num(cs.fontSize) || 16) * 1.4;
    }
    if (cs.borderRadius && cs.borderRadius !== "0px") s.borderRadiusPx = num(cs.borderRadius);
    if (cs.borderTopWidth && cs.borderTopWidth !== "0px") s.borderTopWidthPx = num(cs.borderTopWidth);
    s.borderColor = (cs.borderTopColor && cs.borderTopColor !== "rgba(0, 0, 0, 0)" && cs.borderTopColor !== "transparent") ? norm(cs.borderTopColor) : undefined;
    if (cs.boxShadow && cs.boxShadow !== "none") s.boxShadow = norm(cs.boxShadow);
    s.fontFamily = norm(cs.fontFamily);
    s.display = norm(cs.display);
    s.flexDirection = norm(cs.flexDirection);
    if (cs.gap && cs.gap !== "normal") s.gapPx = num(cs.gap);
    const padT = num(cs.paddingTop), padR = num(cs.paddingRight), padB = num(cs.paddingBottom), padL = num(cs.paddingLeft);
    if ([padT, padR, padB, padL].some((x) => x)) s.paddingPx = [padT || 0, padR || 0, padB || 0, padL || 0];
    s.opacity = num(cs.opacity);
    if (el.tagName.toLowerCase() === "img") s.objectFit = norm(cs.objectFit);
    const tfc = cs.webkitTextFillColor || cs.color;
    if (tfc && tfc !== cs.color) s.textFillColor = norm(tfc);
    const bclip = cs.webkitBackgroundClip || cs.backgroundClip;
    if (bclip && /text/.test(bclip)) s.backgroundClip = "text";
    s.textAlign = (cs.textAlign === "start" || cs.textAlign === "end") ? (cs.textAlign === "start" ? "left" : "right") : norm(cs.textAlign);
    const ap = getComputedStyle(el, "::after");
    if (ap && ap.content && ap.content !== "none") {
      s.after = {};
      if (ap.content) s.after.content = norm(ap.content);
      if (ap.backgroundImage && ap.backgroundImage !== "none") s.after.backgroundImage = norm(ap.backgroundImage);
      if (ap.backgroundColor && ap.backgroundColor !== "rgba(0, 0, 0, 0)" && ap.backgroundColor !== "transparent") s.after.backgroundColor = norm(ap.backgroundColor);
      if (ap.height && ap.height !== "auto") s.after.heightPx = num(ap.height);
      if (ap.width && ap.width !== "auto") s.after.widthPx = num(ap.width);
      if (ap.borderRadius && ap.borderRadius !== "0px") s.after.borderRadiusPx = num(ap.borderRadius);
      s.after.bottomPx = norm(ap.bottom);
      if (ap.transform && ap.transform !== "none") s.after.transform = norm(ap.transform);
      if (ap.transition && ap.transition !== "all 0s ease 0s" && ap.transition !== "none") s.after.transition = norm(ap.transition);
      if (Object.keys(s.after).length === 0) delete s.after;
    }
    const hover = hoverStyleOf(el);
    if (hover) s.hover = hover;
    return s;
  }
  function makeSample(el, cs, area) {
    const tag = el.tagName.toLowerCase();
    let role = "text";
    const bg = cs.backgroundColor;
    const bgOk = bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent";
    if (bgOk) role = (tag === "body" || tag === "section" || tag === "main" || tag === "html") ? "sectionBackground" : "cardBackground";
    if (tag === "a" || tag === "button") role = "link";
    if (tag === "button" || (tag === "a" && (cs.backgroundColor && cs.backgroundColor !== "rgba(0, 0, 0, 0)"))) role = "button";
    if (cs.boxShadow && cs.boxShadow !== "none") role = "shadow";
    const col = cs.color;
    const sat = (() => { try { const m = col.match(/rgba?\\(([^)]+)\\)/); if (!m) return 0; const [r,g,b] = m[1].split(",").map(Number); const mx = Math.max(r,g,b), mn = Math.min(r,g,b); return (mx-mn)/255; } catch { return 0; } })();
    if (sat > 0.15 && !bgOk) role = "accent";
    const sample = {
      weight: Math.max(1, Math.round(area)),
      role,
      color: norm(col),
      fontSize: num(cs.fontSize),
      lineHeightPx: (norm(cs.lineHeight) && /px$/.test(cs.lineHeight)) ? num(cs.lineHeight) : undefined,
      borderRadiusPx: (cs.borderRadius && cs.borderRadius !== "0px") ? num(cs.borderRadius) : undefined,
      paddingPx: (() => { const t=num(cs.paddingTop),r=num(cs.paddingRight),b=num(cs.paddingBottom),l=num(cs.paddingLeft); return [t||0,r||0,b||0,l||0]; })(),
      gapPx: (cs.gap && cs.gap !== "normal") ? [num(cs.gap)] : undefined,
      boxShadow: (cs.boxShadow && cs.boxShadow !== "none") ? norm(cs.boxShadow) : undefined,
      fontFamily: norm(cs.fontFamily),
      source: { viewUrl: location.href, selector: el.tagName.toLowerCase() },
    };
    return sample;
  }
  function makeSel(el, parentSel) {
    const tag = el.tagName.toLowerCase();
    let nth = 0;
    let sib = el.previousElementSibling;
    while (sib) { if (sib.tagName.toLowerCase() === tag) nth++; sib = sib.previousElementSibling; }
    nth += 1;
    return parentSel ? parentSel + " > " + tag + ":nth-of-type(" + nth + ")" : tag;
  }
  const SKIP = new Set(["script", "style", "noscript", "template", "svg", "head", "meta", "link", "title", "br"]);
  const ATTRS = ["href","src","alt","type","name","placeholder","value","action","method","role","aria-label","title","target","id","class"];
  const nodes = [];
  const nodeStyles = [];
  const samples = [];
  let seq = 0;
  function walk(el, parentI, parentSel) {
    const i = seq++;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const sel = makeSel(el, parentSel);
    const attrs = {};
    for (const a of el.attributes) if (ATTRS.includes(a.name)) attrs[a.name] = a.value;
    let txt = "";
    for (const ch of el.childNodes) if (ch.nodeType === 3) txt += ch.textContent;
    txt = txt.replace(/\\s+/g, " ").trim().slice(0, 300) || undefined;
    const tag = el.tagName.toLowerCase();
    const node = { i, p: parentI, tag, sel, rect: [r1(rect.left + window.scrollX), r1(rect.top + window.scrollY), r1(rect.width), r1(rect.height)], disp: cs.display || "block", vis: norm(cs.visibility), op: num(cs.opacity), attrs: attrs, txt };
    if (el.id) node.id = el.id;
    if (typeof el.className === "string" && el.className) node.cls = el.className;
    nodes.push(node);
    nodeStyles.push({ sel, style: extractStyle(el, cs) });
    const area = rect.width * rect.height;
    if (area > 0 && cs.visibility !== "hidden" && cs.display !== "none" && (num(cs.opacity) || 1) > 0.05) samples.push(makeSample(el, cs, area));
    for (const child of el.children) if (!SKIP.has(child.tagName.toLowerCase())) walk(child, i, sel);
  }
  walk(document.body, -1, "");
  const meta = {
    title: document.title || "",
    description: (document.querySelector("meta[name=description]") || {}).content || "",
    favicon: (document.querySelector("link[rel~=icon]") || {}).href || "",
    url: location.href,
    contentWidth: document.documentElement.scrollWidth,
    contentHeight: document.documentElement.scrollHeight,
    dpr: window.devicePixelRatio || 1,
    viewport: window.innerWidth,
    links: Array.from(document.querySelectorAll("a[href]")).map((a) => ({ href: a.href, text: (a.textContent || "").trim().slice(0, 160), sameOrigin: sameOrigin(a.href), anchor: a.hash.length > 0 && (new URL(a.href, location.href).pathname === location.pathname) })),
    images: Array.from(document.querySelectorAll("img[src]")).map((im) => ({ src: im.src, alt: im.alt || "" })),
    stylesheets: Array.from(document.querySelectorAll("link[rel=stylesheet]")).map((s) => s.href),
  };
  const csRoot = getComputedStyle(document.documentElement);
  const cssVars = {};
  for (const v of csRoot) if (v.startsWith("--")) cssVars[v] = csRoot.getPropertyValue(v).trim();
  const dom = { meta, nodes };
  const computed = { nodeStyles, samples, cssVars: Object.keys(cssVars).length ? cssVars : undefined };
  return JSON.stringify({ dom, computed });
})()`;

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const w = a.viewport;
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    // 系统代理会拦 loopback（ERR_CONNECTION_REFUSED，采到 Chrome 错误页）——暗盒采集直连
    "--no-proxy-server",
    `--remote-debugging-port=${a.port}`, `--user-data-dir=/tmp/cdp-rev-profile`,
    `--window-size=${w},900`,
  ], { stdio: "ignore" });
  let exitCode = 0;
  try {
    await waitForDevTools(a.port);
    const { ws, send } = await connect(a.port);
    await send("Page.navigate", { url: a.url });
    // 等加载 + SvelteKit 水合
    await send("Runtime.evaluate", { expression: `new Promise((res) => { const t = setInterval(() => { if (document.readyState === 'complete') { clearInterval(t); setTimeout(res, 1800); } }, 100); })` , awaitPromise: true });
    const { result } = await send("Runtime.evaluate", {
      expression: EXTRACT_FN,
      returnByValue: true,
      awaitPromise: true,
    });
    const payload = result.value;
    const { dom, computed } = JSON.parse(payload);
    const dir = resolve(a.out, "capture", a.slug, String(w));
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, "dom.json"), JSON.stringify(dom));
    writeFileSync(resolve(dir, "computed.json"), JSON.stringify(computed));
    console.log(`OK ${a.slug}@${w}: ${dom.nodes.length} 节点, ${computed.nodeStyles.length} 样式, ${computed.samples.length} 样本 → ${dir}`);
  } catch (e) {
    console.error("采集失败:", e.message);
    exitCode = 1;
  } finally {
    try { chrome.kill("SIGKILL"); } catch {}
  }
  process.exit(exitCode);
}

main();
