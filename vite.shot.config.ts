/**
 * Store-screenshot harness config (dev only).
 *
 * Purpose: boot the WebCraft frontend in a chosen UI language and at a chosen
 * in-app route, so Microsoft Store screenshots can be captured for both
 * zh-CN and en-US listings.
 *
 * It does NOT change product code:
 *   - `SHOT_LANG`  seeds localStorage (webcraft-locale / webcraft-settings.language)
 *     before the app boots.
 *   - `SHOT_ROUTE` redirects "/" to "/?shot=<route>#<route>" so the HashRouter
 *     opens the wanted page (the query string breaks the redirect loop, the
 *     fragment is never sent to the server).
 *
 * Usage:
 *   SHOT_LANG=zh-CN SHOT_ROUTE=/editor npx vite --config vite.shot.config.ts
 */
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';
import * as fs from 'node:fs';

const STATE_DIR = '/tmp/wc-shot';
const readState = (key: string, fallback: string) => {
  try {
    const v = fs.readFileSync(`${STATE_DIR}/${key}.txt`, 'utf8').trim();
    return v || fallback;
  } catch {
    return fallback;
  }
};
/** 窗口尺寸：/tmp/wc-shot/win.txt 形如 "1920x1080"；文件不存在 = 不动窗口（保持默认 1200×800） */
const readWindowSize = (): { width: number; height: number } | null => {
  const raw = readState('win', '');
  const m = /^(\d+)\s*[x×,]\s*(\d+)$/.exec(raw);
  if (!m) return null;
  return { width: Number(m[1]), height: Number(m[2]) };
};
// Route/language are read per request from /tmp/wc-shot/*.txt so a single
// running Vite instance can serve every screenshot (no restart per capture).
const state = () => ({
  lang: readState('lang', process.env.SHOT_LANG || 'zh-CN'),
  route: readState('route', process.env.SHOT_ROUTE || '/editor'),
  /** 额外的 query（可选）：/tmp/wc-shot/query.txt 内容会拼在 shot= 之后 */
  query: readState('query', process.env.SHOT_QUERY || ''),
});

function shotHarness() {
  return {
    name: 'wc-store-shot-harness',
    configureServer(server: any) {
      // Runs before Vite's internal middlewares → redirect happens first.
      server.middlewares.use((req: any, res: any, next: any) => {
        const url = req.url || '';
        if (url === '/' || url === '/index.html') {
          // 只重定向**首次**导航：302 会把 hash 路由覆盖掉，
          // 之后在应用内新开的窗口（如「使用手册」独立窗口，url=/#/help）
          // 就会拿到当前 route 而不是自己的路由 —— 与生产行为不符。
          // 用一次性 cookie 标记「已重定向过」，后续请求直接吐 index.html。
          const cookie = String(req.headers?.cookie || '');
          if (cookie.includes('wc-shot=1')) {
            next();
            return;
          }
          const { route, query } = state();
          const extra = query ? `&${query}` : '';
          res.statusCode = 302;
          res.setHeader('Set-Cookie', 'wc-shot=1; Path=/; SameSite=Lax');
          res.setHeader('Location', `/?shot=${encodeURIComponent(route)}${extra}#${route}`);
          res.end();
          return;
        }
        next();
      });
    },
    transformIndexHtml(html: string) {
      const { lang } = state();
      const win = readWindowSize();
      const seed = `<script>
(function () {
  try {
    var lang = ${JSON.stringify(lang)};
    localStorage.setItem('webcraft-locale', lang);
    var raw = localStorage.getItem('webcraft-settings');
    var settings = {};
    if (raw) { try { settings = JSON.parse(raw) || {}; } catch (e) { settings = {}; } }
    settings.language = lang;
    settings.theme = 'dark';
    localStorage.setItem('webcraft-settings', JSON.stringify(settings));
    window.__WC_SHOT__ = ${JSON.stringify({ ...(win ?? {}), click: readState('click', '') })};
  } catch (e) { /* screenshot only — ignore */ }
})();
</script>`;
      // 可选的 localStorage 覆盖（/tmp/wc-shot/localstorage.json）：
      // 截图前把「记忆型」状态换成合成值，避免真实路径/站点名出现在图里。
      let extra = '';
      try {
        const p = `${STATE_DIR}/localstorage.json`;
        if (fs.existsSync(p)) {
          const raw = fs.readFileSync(p, 'utf8').trim();
          if (raw) {
            const obj = JSON.parse(raw);
            extra = `<script>
(function () {
  try {
    var overrides = ${JSON.stringify(obj)};
    Object.keys(overrides).forEach(function (k) {
      localStorage.setItem(k, typeof overrides[k] === 'string' ? overrides[k] : JSON.stringify(overrides[k]));
    });
  } catch (e) { /* screenshot only — ignore */ }
})();
</script>`;
          }
        }
      } catch (e) { /* ignore */ }
      return html.replace(/<head([^>]*)>/i, `<head$1>${seed}${extra}${resizeTag}`);
    },
  };
}

/**
 * 窗口尺寸调整脚本（仅截图用）。放在项目内，Vite 会做 import 解析，
 * 所以里面可以直接 `import ... from '@tauri-apps/api/window'`。
 */
const resizeTag = `<script type="module" src="/docs/store-listing/tools/shot-window.js"></script>`;


export default mergeConfig(
  // The project config may be a callback-style config → resolve it first.
  (typeof base === 'function'
    ? await (base as any)({ command: 'serve', mode: 'development', ssrBuild: false })
    : base) as any,
  defineConfig({
    plugins: [shotHarness() as any],
    server: { port: 1521, strictPort: true },
  })
);
