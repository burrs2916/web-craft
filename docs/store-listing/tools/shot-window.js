/**
 * 截图专用（仅在 store-shot harness 开发态被注入，不进入产品构建路径）。
 *
 * 作用：
 *   1. 在主窗口旁边开一个 **1920×1080 的无边框子窗口**，承载当前路由的同一套界面，
 *      供截图脚本抓取。为什么不直接改主窗口：
 *        - 主窗口尺寸来自 tauri.conf.json（1200×800），运行期改不了；
 *        - 改窗口尺寸需要额外 ACL 权限（core:window:allow-set-size），那是产品安全配置改动；
 *        - 而 core:window:allow-create / core:webview:allow-create-webview-window 本来就有，
 *          所以「开一个指定尺寸的新窗口」既不改产品配置，也不用重新编译。
 *   2. cfg.click = 'help' 时自动点一下顶栏的「使用手册」按钮（端到端验证独立窗口）。
 *
 * 尺寸与动作通过 window.__WC_SHOT__ 传入（由 vite.shot.config.ts 注入）。
 * 子窗口 label 用 'editor-shot'（命中 capability 白名单 editor-*，否则窗口无 ACL），
 * 脚本只在主窗口（label === 'main'）里创建一次，避免递归。
 */
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';

const cfg = window.__WC_SHOT__ || {};

function currentLabel() {
  try {
    return window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label || '';
  } catch {
    return '';
  }
}

/** 点顶栏的「使用手册 / User Manual」按钮 */
function clickHelpButton() {
  const needles = ['使用手册', 'User Manual'];
  const buttons = Array.from(document.querySelectorAll('button'));
  const hit = buttons.find((b) => {
    const text = (b.textContent || '').trim();
    return needles.some((n) => text.includes(n));
  });
  if (hit) {
    hit.click();
    return true;
  }
  return false;
}

async function main() {
  if (currentLabel() !== 'main') return; // 子窗口不再继续开子窗口

  if (cfg.click === 'help') {
    // 顶栏是 React 渲染的，等它出现再点
    for (let i = 0; i < 40; i += 1) {
      if (clickHelpButton()) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  if (!cfg.width || !cfg.height) return;

  try {
    const w = new WebviewWindow('editor-shot', {
      url: location.href,
      title: 'WebCraft',
      width: cfg.width,
      height: cfg.height,
      x: typeof cfg.x === 'number' ? cfg.x : 0,
      y: typeof cfg.y === 'number' ? cfg.y : 0,
      decorations: false, // 无标题栏 → 截图即纯内容，和商店素材观感一致
      resizable: false,
      alwaysOnTop: true,
      skipTaskbar: false,
      focus: false,
    });

    w.onerror?.((e) => console.warn('[shot-window] failed:', e));
    // 必须持有强引用：JS 侧对象被 GC 后 Tauri 会连带关掉窗口
    window.__WC_SHOT_WINDOW__ = w;
  } catch (e) {
    console.warn('[shot-window] failed:', e);
  }
}

main();
