/**
 * viewport 适配脚本孪生锁测（S1 承载层）
 *
 * 铁律：fitMode 缺省（undefined / 'contain'）的产物必须与 2026-10-26 contain
 * 定案的字节完全一致 —— inline snapshot 冻结改动前的输出，任何漂移直接红。
 * width-fill 是新场景（反推导入的文档流长页）的显式选择，不影响存量。
 */
import { describe, expect, test } from "vitest";
import { buildViewportFitScript } from "../viewport";

describe("viewport fit：contain 路径字节冻结（2026-10-26 定案）", () => {
  test("无参调用 = 定案字节（孪生锁）", () => {
    expect(buildViewportFitScript()).toMatchInlineSnapshot(`
      "(function(){
        var html=document.documentElement;
        var bb=false;
        function fit(){
          if(html){ html.style.overflow='hidden'; }
          var b=document.body;
          if(b){
            b.style.margin='0';b.style.padding='0';
            b.style.width='100%';b.style.height='100vh';
            b.style.display='flex';b.style.alignItems='center';b.style.justifyContent='center';
            b.style.overflow='hidden';
            if(bb){ /* 无画布背景配置，body 保持页面默认 */ }
          }
          var pages=document.querySelectorAll('.page');
          for(var i=0;i<pages.length;i++){
            var p=pages[i];
            // 隐藏视图（display:none）跳过，避免 scrollHeight=0 污染几何
            if(!p.offsetWidth&&!p.offsetHeight&&!p.getClientRects().length) continue;
            var dw=parseInt(p.getAttribute('data-design-width')||'1920',10)||1920;
            var dh=parseInt(p.getAttribute('data-design-height')||'1080',10)||1080;
            var vw=window.innerWidth||1; var vh=window.innerHeight||1;
            var s=Math.min(vw/dw, vh/dh);
            if (p.style && typeof p.style.zoom !== 'undefined') { p.style.zoom=String(s); }
            else { p.style.transformOrigin='center center'; p.style.transform='scale('+s+')'; }
            p.style.margin='0';
            // 烙给图表 runtime：zoom 后 clientWidth/rect = 设计×s，除回该值还原设计尺寸算字体缩放
            window.__wcFitScale=s;
          }
        }
        var rafId=0;
        function schedule(){ if(rafId)return; rafId=requestAnimationFrame(function(){ rafId=0; fit(); }); }
        var tries=0;
        function boot(){
          fit();
          if(!document.querySelector('.page')&&tries<60){ tries++; setTimeout(boot,120); return; }
          tries=0;
        }
        window.addEventListener('resize',schedule);
        if(typeof MutationObserver==='function'&&document.body){
          new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});
        }
        if(document.readyState==='loading'){ document.addEventListener('DOMContentLoaded',boot); } else { boot(); }
      })();"
    `);
  });

  test("带画布背景 = 定案字节（含单引号转义）", () => {
    expect(buildViewportFitScript("background-color:#0f'172a")).toMatchInlineSnapshot(`
      "(function(){
        var html=document.documentElement;
        var bb=true;
        function fit(){
          if(html){ html.style.overflow='hidden'; }
          var b=document.body;
          if(b){
            b.style.margin='0';b.style.padding='0';
            b.style.width='100%';b.style.height='100vh';
            b.style.display='flex';b.style.alignItems='center';b.style.justifyContent='center';
            b.style.overflow='hidden';
            if(bb){ b.style.background='background-color:#0f\\'172a'; }
          }
          var pages=document.querySelectorAll('.page');
          for(var i=0;i<pages.length;i++){
            var p=pages[i];
            // 隐藏视图（display:none）跳过，避免 scrollHeight=0 污染几何
            if(!p.offsetWidth&&!p.offsetHeight&&!p.getClientRects().length) continue;
            var dw=parseInt(p.getAttribute('data-design-width')||'1920',10)||1920;
            var dh=parseInt(p.getAttribute('data-design-height')||'1080',10)||1080;
            var vw=window.innerWidth||1; var vh=window.innerHeight||1;
            var s=Math.min(vw/dw, vh/dh);
            if (p.style && typeof p.style.zoom !== 'undefined') { p.style.zoom=String(s); }
            else { p.style.transformOrigin='center center'; p.style.transform='scale('+s+')'; }
            p.style.margin='0';
            // 烙给图表 runtime：zoom 后 clientWidth/rect = 设计×s，除回该值还原设计尺寸算字体缩放
            window.__wcFitScale=s;
          }
        }
        var rafId=0;
        function schedule(){ if(rafId)return; rafId=requestAnimationFrame(function(){ rafId=0; fit(); }); }
        var tries=0;
        function boot(){
          fit();
          if(!document.querySelector('.page')&&tries<60){ tries++; setTimeout(boot,120); return; }
          tries=0;
        }
        window.addEventListener('resize',schedule);
        if(typeof MutationObserver==='function'&&document.body){
          new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});
        }
        if(document.readyState==='loading'){ document.addEventListener('DOMContentLoaded',boot); } else { boot(); }
      })();"
    `);
  });

  test("fitMode 显式 'contain' 与无参逐字节相等", () => {
    expect(buildViewportFitScript(undefined, "contain")).toBe(buildViewportFitScript());
    expect(buildViewportFitScript("background-color:#123", "contain")).toBe(
      buildViewportFitScript("background-color:#123"),
    );
  });

  test("fitMode 脏值（未知字符串）按 contain 兜底", () => {
    expect(buildViewportFitScript(undefined, "everything" as "contain")).toBe(
      buildViewportFitScript(),
    );
  });

  test("width-fill 的高度解耦代码绝不漏进 contain 路径", () => {
    const c = buildViewportFitScript("background-color:#123");
    for (const token of ["fvw", "fvh", "fs=fvw/dw", "minH=Math.ceil", "p.scrollHeight", "p.style.height=''"]) {
      expect(c, `contain 不应出现 ${token}`).not.toContain(token);
    }
  });
});

describe("viewport fit：width-fill 分支（S1/决策1A，仅新场景显式选择）", () => {
  const fill = () => buildViewportFitScript("background-color:#2f6bf6", "width-fill");

  test("scale 只取宽度项，不再 min 高度（长页不缩条）", () => {
    const s = fill();
    expect(s).toContain("var s=vw/dw;");
    expect(s).not.toContain("Math.min(vw/dw, vh/dh)");
  });

  test("放开滚动：html/body overflow visible + body 顶部对齐、minHeight 100vh", () => {
    const s = fill();
    expect(s).toContain("html.style.overflow='visible'");
    expect(s).toContain("b.style.overflow='visible'");
    expect(s).toContain("b.style.alignItems='flex-start'");
    expect(s).toContain("b.style.minHeight='100vh'");
    expect(s).not.toContain("b.style.height='100vh'");
  });

  test("页面高按浏览器内容与视口复算，不再取编辑区设计稿高", () => {
    const s = fill();
    // The editor's growable design height is no longer a browser-document floor.
    expect(s).not.toContain("var h=dh;");
    expect(s).not.toContain("if(p.scrollHeight>h)");
    // Clear the previous height before measuring, otherwise shrinking content
    // can never shrink the page back.
    expect(s).toContain("if(p.style){p.style.height='';}");
    expect(s).toContain("var h=p.scrollHeight||0;");
    // At least one viewport after zoom: CSS height * scale >= viewport height.
    expect(s).toContain("var minH=Math.ceil(fvh/(fs||1));");
    expect(s).toContain("if(h<minH){h=minH;}");
    expect(s).toContain("if(p.style){p.style.height=h+'px';}");
  });

  test("transform 兜底路径顶部对齐（与 flex-start 语义一致）", () => {
    expect(fill()).toContain("transformOrigin='top center'");
  });

  test("共同契约保持：__wcFitScale 仍烙、背景转义仍生效、隐藏页仍跳过", () => {
    const s = fill();
    expect(s).toContain("window.__wcFitScale=s");
    expect(s).toContain("b.style.background='background-color:#2f6bf6'");
    expect(s).toContain("if(!p.offsetWidth&&!p.offsetHeight&&!p.getClientRects().length) continue;");
  });
});
