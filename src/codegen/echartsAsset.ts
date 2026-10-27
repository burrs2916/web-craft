import type { ProjectFile } from "./scaffold/types";
// echarts 库源码（Vite ?raw 编译期内联）：发布/预览产物不再依赖 jsdelivr CDN，
// 与编辑器端 node_modules 同版本（echarts@6）—— 两端同源（2026-10-26 柱状图发布空白修复）。
// 打包后无 node_modules 可读，只能编译期烘入（bundle 约 +1.1MB，echarts 本就在编辑器依赖内）。
import echartsLibSource from "echarts/dist/echarts.min.js?raw";

/** echartsCodegen 写在本地库 <script src> 上的标记属性 */
export const ECHARTS_LIB_MARKER = "data-wc-echarts-lib";
export const ECHARTS_ASSET_PATH = "assets/echarts.min.js";

/**
 * 场景产物含 echarts 组件时，把本地 echarts.min.js 追加为产物文件（幂等）。
 * 检测依据：echartsCodegen 注入的 data-wc-echarts-lib 标记出现在任一生成文件中。
 * 纯函数：无 Tauri/IO 依赖，可直接单测。
 */
export function withEchartsAsset(files: ProjectFile[]): ProjectFile[] {
  const needs = files.some((f) => f.content.includes(ECHARTS_LIB_MARKER));
  if (!needs) return files;
  if (files.some((f) => f.path === ECHARTS_ASSET_PATH)) return files;
  return [
    ...files,
    {
      path: ECHARTS_ASSET_PATH,
      description: "ECharts 本地库（echarts@6，与编辑器 node_modules 同版本；缺失时运行时走 CDN fallback 链）",
      content: echartsLibSource,
    },
  ];
}
