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
 * 2026-10-30 S1 定案（账本第二十四节，决策 1A）：新增 **fitMode 双模式**，contain
 * 仍是缺省与全局定案，老场景字节级零变化；`width-fill` 仅由新场景（反推导入的
 * 文档流长页）显式选择 —— 按宽铺满 + 纵向滚动 + 内容高画布：
 *
 *   scale = 视口宽/设计宽（不再取高度项；高 = max(scrollHeight, 视口高/scale) 复算）
 *
 * 关键点：
 *  - zoom（参与布局）缩放，原生弹层坐标跟随；不支持 zoom 的老浏览器回退 transform。
 *  - 多视图合并预览：display:none 的隐藏 .page 跳过（scrollHeight=0 会污染几何）。
 *  - contain：html/body 锁 100% + overflow hidden，滚动条从机制上不存在；
 *    width-fill：overflow visible + body 顶部对齐，长页纵向滚动。
 *  - width-fill 高度解耦（2026-11-14）：编辑区 canvasConfig.height 是可增长的设计稿
 *    工作区底板，不再当浏览器文档固定高。产物 .page 的 CSS 只留 min-height:0 兜底，
 *    实际高由本脚本按 scrollHeight 与视口/scale 复算；`data-design-height` 退化为元数据，
 *    contain 分支仍按设计高等比缩放（存量场景逐字节零变化）。
 *  - 触发时机：DOMContentLoaded / 立即 / resize；对 SPA（vue/react/angular 路由懒挂载）
 *    另用 MutationObserver 观察 body 子树，路由切换后自动重新适配。
 *
 * 约定：每个页面容器元素 .page 需带 `data-design-width` 与 `data-design-height`。
 */

/** 站点呈现模式（scene.canvasConfig.fitMode）：缺省 contain = 2026-10-26 定案 */
export type ViewportFitMode = "contain" | "width-fill";

/**
 * @param bodyBackground 画布背景 CSS（如 "background-color: #0f172a"），fit 时落到 body ——
 *                       视口比例 ≠ 画布比例时外露区域与画布同色。空/undefined 不设置。
 * @param fitMode        'width-fill' 仅显式传入时生效；undefined/其它值一律按 contain
 *                       （产物与定案字节一致）。
 */
export function buildViewportFitScript(
  bodyBackground?: string,
  fitMode?: ViewportFitMode,
): string {
  const fill = fitMode === "width-fill";
  const bgLine = bodyBackground
    ? `      if(bb){ b.style.background='${bodyBackground.replace(/'/g, "\\'")}'; }`
    : `      if(bb){ /* 无画布背景配置，body 保持页面默认 */ }`;
  return [
    `(function(){`,
    `  var html=document.documentElement;`,
    `  var bb=${bodyBackground ? "true" : "false"};`,
    `  function fit(){`,
    fill
      ? `    if(html){ html.style.overflow='visible'; }`
      : `    if(html){ html.style.overflow='hidden'; }`,
    `    var b=document.body;`,
    `    if(b){`,
    `      b.style.margin='0';b.style.padding='0';`,
    fill
      ? `      b.style.width='100%';b.style.minHeight='100vh';`
      : `      b.style.width='100%';b.style.height='100vh';`,
    fill
      ? `      b.style.display='flex';b.style.alignItems='flex-start';b.style.justifyContent='center';`
      : `      b.style.display='flex';b.style.alignItems='center';b.style.justifyContent='center';`,
    fill ? `      b.style.overflow='visible';` : `      b.style.overflow='hidden';`,
    bgLine,
    `    }`,
    `    var pages=document.querySelectorAll('.page');`,
    `    for(var i=0;i<pages.length;i++){`,
    `      var p=pages[i];`,
    `      // 隐藏视图（display:none）跳过，避免 scrollHeight=0 污染几何`,
    `      if(!p.offsetWidth&&!p.offsetHeight&&!p.getClientRects().length) continue;`,
    `      var dw=parseInt(p.getAttribute('data-design-width')||'1920',10)||1920;`,
    `      var dh=parseInt(p.getAttribute('data-design-height')||'1080',10)||1080;`,
    ...(fill
      ? [
          `      // width-fill：页面高由浏览器真实内容与视口决定，不取编辑区可增长的设计稿高。`,
          `      // 先清空上一轮写下的 height 再读 scrollHeight，否则内容变少时页面缩不回去；`,
          `      // 绝对定位子件不撑开 auto 高，scrollHeight 是它们的真实底边。`,
          `      // 再保证至少一屏：zoom 后布局高 = CSS 高 * s，故 CSS 高下限 = 视口高 / s。`,
          `      // MutationObserver 重跑 fit → 增删内容自动跟随。`,
          `      var fvw=window.innerWidth||1; var fvh=window.innerHeight||1;`,
          `      var fs=fvw/dw;`,
          `      if(p.style){p.style.height='';}`,
          `      var h=p.scrollHeight||0;`,
          `      var minH=Math.ceil(fvh/(fs||1));`,
          `      if(h<minH){h=minH;}`,
          `      // 流式贴底页脚（2026-11-17）：页脚排在内容之后而非覆盖层 —— 占位高度累进页面总高，`,
          `      // 页脚 wrapper（bottom:0）自动贴到新底 = max(内容底,一屏)，永不遮内容。`,
          `      // 占位口径：收起态页脚（shell 带 [data-wc-footer]，即 hover/on-scroll）占 44px 窄条，`,
          `      // 常驻页脚占完整 wrapper 高；悬停/滚到底展开时向上弹出（弹出层语义）。`,
          `      var sticks=p.querySelectorAll('[data-component-type="site-footer"]');`,
          `      for(var k=0;k<sticks.length;k++){`,
          `        var st=sticks[k]; if(!st.offsetWidth&&!st.offsetHeight&&!st.getClientRects().length) continue;`,
          `        var ph=(st.querySelector('[data-wc-footer]'))?44:(st.offsetHeight||parseInt(st.style.height,10)||0);`,
          `        h+=ph;`,
          `      }`,
          `      if(p.style){p.style.height=h+'px';}`,
        ]
      : []),
    `      var vw=window.innerWidth||1; var vh=window.innerHeight||1;`,
    fill ? `      var s=vw/dw;` : `      var s=Math.min(vw/dw, vh/dh);`,
      `      if (p.style && typeof p.style.zoom !== 'undefined') { p.style.zoom=String(s); }`,
      fill
        ? `      else { p.style.transformOrigin='top center'; p.style.transform='scale('+s+')'; }`
        : `      else { p.style.transformOrigin='center center'; p.style.transform='scale('+s+')'; }`,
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
