/**
 * @vitest-environment jsdom
 *
 * 2026-11-20 回归锁：多视图合并预览切页后必须驱动内容自适应高度重算。
 *
 * bug 根因：非首页视图 div 初始 display:none → viewport fit 的隐藏守卫跳过，
 * 该页 .page 高度从未按内容撑开、贴底 footer 占位也从未累加。切页原先只改
 * display（style 属性变更，非 childList/subtree、非 resize）→ fit 不重跑 →
 * .page 高度塌陷 → 贴底 footer 不可见（编辑区有、预览无）。
 *
 * 通用修法：切页后派发 resize，复用 fit 已挂的 resize→schedule→rAF 链路重算当前页。
 * 本测试验证整条链路：真实 combinePreviewPages 产出的切换脚本，在切页时确实派发
 * resize、被 fit 的 resize 监听器收到 —— 一切依赖内容自适应高度的组件都受益，
 * 而不是只给某一个组件打补丁。
 */
import { describe, expect, it } from "vitest";

import { generateHTML } from "../engine";
import { initBuiltinCodegens } from "../components";
import { combinePreviewPages } from "../../services/codegenService";
import { registerBuiltinComponents } from "../../editor/registry";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform, type SceneComponent } from "../../types/editor";
import type { SceneDSL, SceneView } from "../../types/scene";

initBuiltinCodegens();

function comp(id: string): SceneComponent {
  return {
    id,
    type: "text",
    name: id,
    transform: createDefaultTransform({ x: 0, y: 0, width: 320, height: 120 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config: { content: "x" },
    children: [],
    parentId: null,
  } as SceneComponent;
}

function buildScene(): SceneDSL {
  const layer = {
    id: "l1", name: "L", type: "layer" as const, parentId: null, isDefault: true,
    children: [], visible: true, locked: false, opacity: 1, order: 0, expanded: true,
  };
  const view = (id: string): SceneView => ({ id, name: id, layers: [layer], components: [comp(`${id}_c`)] } as SceneView);
  return {
    id: "view-switch-fit", name: "VS", status: "draft", tags: [], metadata: {},
    createdAt: 0, updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1440, height: 900 },
    views: [view("view_a"), view("view_b"), view("view_c")],
    activeViewId: "view_a",
  } as SceneDSL;
}

/** 从真实 combinePreviewPages 产物里抽出切换脚本的 JS 体 */
function switcherCodeFromProduct(): string {
  registerBuiltinComponents();
  const html = combinePreviewPages(generateHTML(buildScene(), { framework: "static-html", preview: true })).html;
  const start = html.indexOf("<script>(function(){function init(){var views=document.querySelectorAll('[data-view-id]')");
  if (start < 0) throw new Error("未从产物中定位到视图切换脚本");
  const jsStart = start + "<script>".length;
  const jsEnd = html.indexOf("</script>", jsStart);
  return html.slice(jsStart, jsEnd);
}

describe("合并预览 · 切页驱动 fit 重算（编辑区/预览一致性）", () => {
  it("切到隐藏视图时派发 resize，display 正确切换，fit 的 resize 监听到", () => {
    const doc = document;
    doc.body.innerHTML = `
      <a data-view-link="view_b" href="#view_b">go</a>
      <div data-view-id="view_a" style=""><div class="page" data-design-width="1440" data-design-height="900"></div></div>
      <div data-view-id="view_b" style="display:none"><div class="page" data-design-width="1440" data-design-height="900"></div></div>
      <div data-view-id="view_c" style="display:none"><div class="page" data-design-width="1440" data-design-height="900"></div></div>
    `;
    let resizeCount = 0;
    const onResize = () => { resizeCount++; };
    window.addEventListener("resize", onResize);

    // 执行真实产物脚本（document.readyState=complete → 立即 init）
    // eslint-disable-next-line no-eval
    (0, eval)(switcherCodeFromProduct());

    expect(resizeCount).toBe(0); // 初始化不派发
    doc.querySelector('[data-view-link="view_b"]')!.dispatchEvent(
      new window.MouseEvent("click", { bubbles: true, cancelable: true }),
    );

    expect((doc.querySelector('[data-view-id="view_b"]') as HTMLElement).style.display).toBe("");
    expect((doc.querySelector('[data-view-id="view_a"]') as HTMLElement).style.display).toBe("none");
    expect(resizeCount).toBe(1); // ← 切页派发 resize，fit 据此重算当前页高度

    window.removeEventListener("resize", onResize);
  });
});
