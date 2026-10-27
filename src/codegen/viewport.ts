/**
 * 页面适配脚本生成器 —— 全端唯一适配逻辑（预览 / 发布 / 全框架脚手架共用）。
 *
 * 2026-10-26 用户定案：预览效果与真实发布网页必须一致，宽高一致 —— 因此适配不再分
 * 「预览 contain / 发布宽度铺满」两套（那本身就是两端不一致），统一为 contain：
 *
 *   scale = min(视口宽/设计宽, 视口高/设计高)
 *
 * 画布（data-design-width × data-design-height，来自用户的画布设置）**完整可见**、
 * 水平垂直居中，任何视口比例下都不产生滚动条、不裁切；视口与画布同比例时 scale=1
 * 与真实网站 1:1 像素对应。视口比例与画布不同时，画布外露区域由 body 背景兜底
 * （bodyBackground 参数 = 用户配置的画布背景 CSS，与画布同色 → 视觉上画布延伸铺满）。
 *
 * 关键点：
 *  - zoom（参与布局）缩放，原生弹层坐标跟随；不支持 zoom 的老浏览器回退 transform。
 *  - 多视图合并预览：display:none 的隐藏 .page 跳过（scrollHeight=0 会污染几何）。
 *  - html/body 锁 100% + overflow hidden，滚动条从机制上不存在。
 *  - 触发时机：DOMContentLoaded / 立即 / resize；对 SPA（vue/react/angular 路由懒挂载）
 *    另用 MutationObserver 观察 body 子树，路由切换后自动重新适配。
 *
 * 约定：每个页面容器元素 .page 需带 `data-design-width` 与 `data-design-height`。
 */

/**
 * @param bodyBackground 画布背景 CSS（如 "background-color: #0f172a"），fit 时落到 body ——
 *                       视口比例 ≠ 画布比例时外露区域与画布同色。空/undefined 不设置。
 */
export function buildViewportFitScript(bodyBackground?: string): string {
  const bgLine = bodyBackground
    ? `      if(bb){ b.style.background='${bodyBackground.replace(/'/g, "\\'")}'; }`
    : `      if(bb){ /* 无画布背景配置，body 保持页面默认 */ }`;
  return [
    `(function(){`,
    `  var html=document.documentElement;`,
    `  var bb=${bodyBackground ? "true" : "false"};`,
    `  function fit(){`,
    `    if(html){ html.style.overflow='hidden'; }`,
    `    var b=document.body;`,
    `    if(b){`,
    `      b.style.margin='0';b.style.padding='0';`,
    `      b.style.width='100%';b.style.height='100vh';`,
    `      b.style.display='flex';b.style.alignItems='center';b.style.justifyContent='center';`,
    `      b.style.overflow='hidden';`,
    bgLine,
    `    }`,
    `    var pages=document.querySelectorAll('.page');`,
    `    for(var i=0;i<pages.length;i++){`,
    `      var p=pages[i];`,
    `      // 隐藏视图（display:none）跳过，避免 scrollHeight=0 污染几何`,
    `      if(!p.offsetWidth&&!p.offsetHeight&&!p.getClientRects().length) continue;`,
    `      var dw=parseInt(p.getAttribute('data-design-width')||'1920',10)||1920;`,
    `      var dh=parseInt(p.getAttribute('data-design-height')||'1080',10)||1080;`,
    `      var vw=window.innerWidth||1; var vh=window.innerHeight||1;`,
    `      var s=Math.min(vw/dw, vh/dh);`,
      `      if (p.style && typeof p.style.zoom !== 'undefined') { p.style.zoom=String(s); }`,
      `      else { p.style.transformOrigin='center center'; p.style.transform='scale('+s+')'; }`,
      `      p.style.margin='0';`,
      `      // 烙给图表 runtime：zoom 后 clientWidth/rect = 设计×s，除回该值还原设计尺寸算字体缩放`,
      `      window.__wcFitScale=s;`,
    `    }`,
    `  }`,
    `  var rafId=0;`,
    `  function schedule(){ if(rafId)return; rafId=requestAnimationFrame(function(){ rafId=0; fit(); }); }`,
    `  var tries=0;`,
    `  function boot(){`,
    `    fit();`,
    `    if(!document.querySelector('.page')&&tries<60){ tries++; setTimeout(boot,120); return; }`,
    `    tries=0;`,
    `  }`,
    `  window.addEventListener('resize',schedule);`,
    `  if(typeof MutationObserver==='function'&&document.body){`,
    `    new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});`,
    `  }`,
    `  if(document.readyState==='loading'){ document.addEventListener('DOMContentLoaded',boot); } else { boot(); }`,
    `})();`,
  ].join("\n");
}
