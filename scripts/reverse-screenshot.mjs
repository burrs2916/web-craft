#!/usr/bin/env node
/**
 * reverse-screenshot.mjs — 全页截图（headless Chrome + CDP）
 *
 * 对给定 URL 用本机 Chrome 加载，等待渲染后做全页截图（captureBeyondViewport），
 * 写成 PNG。用于暗盒审计：参考站 vs 反推产物 同视口截图，肉眼/视觉找保真度缺口。
 *
 * 用法（可重复 --job）：
 *   node scripts/reverse-screenshot.mjs --job "http://127.0.0.1:8137/en/|/tmp/ref-home.png" \
 *                                      --job "file:///tmp/reverse-job/dist/index.html|/tmp/rev-home.png"
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function parseArgs(argv) {
  const a = { port: 9233, viewport: 1440, jobs: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--job") {
      const [url, out] = argv[++i].split("|");
      a.jobs.push({ url, out });
    } else if (k === "--port") a.port = Number(argv[++i]);
    else if (k === "--viewport") a.viewport = Number(argv[++i]);
  }
  if (!a.jobs.length) {
    console.error("用法: --job <url>|<outpng> [--job ...] [--port 9233] [--viewport 1440]");
    process.exit(2);
  }
  return a;
}

async function waitForDevTools(port, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return await r.json();
    } catch {}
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

async function screenshot(url, out, port, viewport) {
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    `--remote-debugging-port=${port}`, `--user-data-dir=/tmp/cdp-shot-profile-${port}`,
    `--window-size=${viewport},2000`,
  ], { stdio: "ignore" });
  try {
    await waitForDevTools(port);
    const { ws, send } = await connect(port);
    await send("Page.navigate", { url });
    await send("Runtime.evaluate", {
      expression: `new Promise((res) => { const t = setInterval(() => { if (document.readyState === 'complete') { clearInterval(t); setTimeout(res, 1500); } }, 100); })`,
      awaitPromise: true,
    });
    const shot = await send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      fromSurface: true,
    });
    console.error("DEBUG shot:", JSON.stringify(Object.keys(shot || {})), "data?", !!(shot && shot.data));
    const result = shot;
    const dir = out.slice(0, out.lastIndexOf("/"));
    if (dir) mkdirSync(dir, { recursive: true });
    writeFileSync(out, Buffer.from(result.data, "base64"));
    console.log(`OK ${url} → ${out} (${Math.round(Buffer.byteLength(result.data, "base64") * 3 / 4 / 1024)}KB)`);
  } finally {
    try { chrome.kill("SIGKILL"); } catch {}
  }
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  let idx = 0;
  for (const j of a.jobs) {
    await screenshot(j.url, j.out, a.port + idx, a.viewport);
    idx++;
  }
}
main().catch((e) => { console.error("截图失败:", e.message); process.exit(1); });
