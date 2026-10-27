import { describe, test, expect } from "vitest";
import { echartsCodegen } from "../components/echarts";
import { generateHTML } from "../engine";
import { withEchartsAsset, ECHARTS_LIB_MARKER, ECHARTS_ASSET_PATH } from "../echartsAsset";
import type { SceneDSL } from "../../types/scene";
import type { SceneComponent } from "../../types/editor";
import type { CodegenContext } from "../types";
import type { ProjectFile } from "../scaffold/types";
import { DEFAULT_CANVAS_CONFIG } from "../../store/editorStore";
import { createDefaultTransform } from "../../types/editor";

/**
 * echarts 库加载链路契约（2026-10-26 柱状图发布空白修复）：
 *  1. libScript 本地化：./assets/echarts.min.js + data-wc-echarts-lib 标记，
 *     组件 HTML 不再直接引用 jsdelivr CDN（CDN 只出现在 runtime 的 fallback 链里）
 *  2. runtime 含 CDN fallback 链（npmmirror → jsdelivr → unpkg）+ 加载中占位 + 全局链协调
 *  3. ResizeObserver（多视图 display:none 下 0 尺寸 init 空白修复）
 *  4. withEchartsAsset：有标记追加库文件（幂等）、无标记零改动
 */

const mkCtx = (): { ctx: CodegenContext; scene: SceneDSL } => {
  const comp: SceneComponent = {
    id: "c1", type: "echart-bar", name: "柱状图",
    transform: createDefaultTransform({ x: 0, y: 0, width: 400, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true,
    config: { categories: ["A", "B"], values: [1, 2] },
    children: [], parentId: null,
  };
  const scene: SceneDSL = {
    id: "s", name: "S", status: "draft", tags: [], metadata: {},
    createdAt: 0, updatedAt: 0,
    canvasConfig: { ...DEFAULT_CANVAS_CONFIG, width: 1024, height: 768 },
    views: [{ id: "v1", name: "D", components: [comp], layers: [] }],
  };
  const ctx: CodegenContext = {
    view: scene.views![0]!, canvasConfig: scene.canvasConfig!, scene, preview: true,
    componentMap: new Map(scene.views![0]!.components.map((c) => [c.id, c])),
    childrenByParent: new Map(), pageStyles: [], pageScripts: [], externalDeps: [], iconData: {},
  };
  return { ctx, scene };
};

describe("echarts 本地库加载链路", () => {
  test("① libScript 本地化 + defer：相对路径 + 标记 + defer 属性，组件 HTML 无 CDN 引用", () => {
    const { ctx } = mkCtx();
    const html = echartsCodegen(
      ctx.view.components![0] as SceneComponent, ctx,
    );
    expect(html).toContain(`src="./assets/echarts.min.js"`);
    expect(html).toContain(ECHARTS_LIB_MARKER);
    expect(html).toContain("defer");
    expect(html).not.toContain("cdn.jsdelivr.net");
    // runtime 的 fallback 链在 pageScripts 里，npmmirror 优先（大陆可达性）
    const runtime = ctx.pageScripts.join("\n");
    expect(runtime).toContain("registry.npmmirror.com/echarts/6.1.0/files/dist/echarts.min.js");
    expect(runtime).toContain("https://cdn.jsdelivr.net/npm/echarts@6/dist/echarts.min.js");
    expect(runtime).toContain("https://unpkg.com/echarts@6/dist/echarts.min.js");
  });

  test("② runtime 含加载中占位 + 全局链协调 + 终态提示", () => {
    const { ctx } = mkCtx();
    echartsCodegen(ctx.view.components![0] as SceneComponent, ctx);
    const runtime = ctx.pageScripts.join("\n");
    expect(runtime).toContain("图表加载中");
    expect(runtime).toContain("__wcEchartsChain");
    expect(runtime).toContain("assets/echarts.min.js 缺失且 CDN 不可达");
    // render 前 清占位 + init 后 ResizeObserver
    expect(runtime).toContain('container.innerHTML = "";');
    expect(runtime).toContain("new ResizeObserver");
  });

  test("②b 预览 HTML head 预加载 echarts 本地库（defer 配合，缩短首屏出图延迟）", () => {
    const { scene } = mkCtx();
    const pages = generateHTML(scene, { framework: "static-html", preview: true });
    const html = pages[0].html;
    // 预览合并单页恒用 ./assets，且 head 含 preload + 组件含 defer 的 libScript
    expect(html).toContain(`<link rel="preload" as="script" href="./${ECHARTS_ASSET_PATH}">`);
    expect(html).toContain(`<script defer src="./assets/echarts.min.js"`);
  });

  test("③ 全部 27 类型 runtime 语法校验（loader 链块不破坏语法）", () => {
    const types = [
      "echart-bar", "echart-line-stacked", "echart-line-polar", "echart-line-dataset",
      "echart-line-sparkline", "echart-pie", "echart-scatter", "echart-effectscatter",
      "echart-radar", "echart-gauge-basic", "echart-heatmap", "echart-treemap",
      "echart-sunburst", "echart-boxplot", "echart-candlestick", "echart-funnel",
      "echart-sankey", "echart-graph", "echart-tree", "echart-themeriver",
      "echart-parallel", "echart-map", "echart-lines", "echart-pictorialbar",
      "echart-custom",
    ];
    for (const type of types) {
      const { ctx } = mkCtx();
      const comp = { ...(ctx.view.components![0] as SceneComponent), type };
      echartsCodegen(comp, ctx);
      const runtime = ctx.pageScripts.join("\n");
      expect(() => new Function(runtime), `${type} runtime 语法错误`).not.toThrow();
    }
  });
});

describe("withEchartsAsset", () => {
  const mkFiles = (contents: string[]): ProjectFile[] =>
    contents.map((content, i) => ({ path: `f${i}.html`, description: "", content }));

  test("④ 含标记 → 追加本地库文件（内容非空、路径正确）", () => {
    const out = withEchartsAsset(mkFiles([`<script src="./assets/echarts.min.js" ${ECHARTS_LIB_MARKER}></script>`]));
    expect(out).toHaveLength(2);
    const asset = out.find((f) => f.path === ECHARTS_ASSET_PATH)!;
    expect(asset).toBeDefined();
    expect(asset.content.length).toBeGreaterThan(500000); // echarts.min.js ≈ 1.1MB
    expect(asset.content).toContain("echarts");
  });

  test("⑤ 无标记 → 原样返回（零改动、零体积）", () => {
    const files = mkFiles(["<div>plain</div>"]);
    expect(withEchartsAsset(files)).toBe(files);
  });

  test("⑥ 幂等：已有 asset 文件不重复追加", () => {
    const files: ProjectFile[] = [
      { path: "p.html", description: "", content: ECHARTS_LIB_MARKER },
      { path: ECHARTS_ASSET_PATH, description: "", content: "existing" },
    ];
    const out = withEchartsAsset(files);
    expect(out.filter((f) => f.path === ECHARTS_ASSET_PATH)).toHaveLength(1);
    expect(out.find((f) => f.path === ECHARTS_ASSET_PATH)!.content).toBe("existing");
  });
});
