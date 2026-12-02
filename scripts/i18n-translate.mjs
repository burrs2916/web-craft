#!/usr/bin/env node
// 按 zh 值去重批量翻译 en 词表；缺失映射的值回退中文并列出（保证零遗漏）。
// 用法：node scripts/i18n-translate.mjs editor
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ns = process.argv[2];
const MAP = {
  '顶部居中': 'Top Center', '顶部居左': 'Top Left', '顶部居右': 'Top Right',
  '底部居中': 'Bottom Center', '底部居左': 'Bottom Left', '底部居右': 'Bottom Right',
  '坐标轴': 'Axes', '数据项': 'Data Items', '标题': 'Title', '显示标题': 'Show Title',
  '标题位置': 'Title Position', '标题颜色': 'Title Color', '标题字号': 'Title Font Size',
  '显示图例': 'Show Legend', '图例位置': 'Legend Position', '图例颜色': 'Legend Color',
  '图例字号': 'Legend Font Size', '显示提示框': 'Show Tooltip', '触发方式': 'Trigger Mode',
  '数据缩放': 'Data Zoom', '缩放方式': 'Zoom Mode', '滑块': 'Slider', '拖拽缩放': 'Drag Zoom',
  'X 轴名称': 'X Axis Name', 'X 轴最小值': 'X Axis Min', 'X 轴最大值': 'X Axis Max',
  'X 轴标签颜色': 'X Axis Label Color', 'Y 轴名称': 'Y Axis Name', 'Y 轴最小值': 'Y Axis Min',
  'Y 轴最大值': 'Y Axis Max', 'Y 轴标签颜色': 'Y Axis Label Color',
  '显示分隔线（网格）': 'Show Split Lines (Grid)', '显示分隔线（单元格网格）': 'Show Split Lines (Cell Grid)',
  '数值轴最小值': 'Value Axis Min', '数值轴最大值': 'Value Axis Max',
  '显示分隔线（数值轴网格）': 'Show Split Lines (Value Axis Grid)', '数值轴标签颜色': 'Value Axis Label Color',
  '上': 'Top', '下': 'Bottom', '左': 'Left', '右': 'Right',
  '点内': 'Inside Point', '箱内': 'Inside Box', '箱上': 'Above Box', '箱下': 'Below Box',
  '实体内': 'Inside Body', '实体上方': 'Above Body', '实体下方': 'Below Body',
  '节点右侧': 'Right of Node', '节点左侧': 'Left of Node', '上方': 'Above', '带内': 'Inside Band', '下方': 'Below',
  '纵坐标数值': 'Y Value', '横坐标数值': 'X Value', '点位名称': 'Point Name',
  '数值（半径方向）': 'Value (Radial)', '角度': 'Angle', '本列数值': 'Column Value',
  '行名称': 'Row Name', '区域名': 'Region Name', '区域数值': 'Region Value',
  '区域名 + 数值': 'Region Name + Value', '中位数': 'Median', '下四分位': 'Lower Quartile',
  '上四分位': 'Upper Quartile', '最小值': 'Min', '最大值': 'Max', '收盘价': 'Close', '开盘价': 'Open',
  '最低价': 'Low', '最高价': 'High', '标注位置': 'Label Position', '标注颜色': 'Label Color',
  '标注字号': 'Label Font Size', '继承（缺省切向）': 'Inherit (Tangent)', '沿半径方向': 'Along Radius',
  '沿切线方向': 'Along Tangent', '标签位置': 'Label Position', '文字走向': 'Text Orientation',
  '主题': 'Theme', '暗色': 'Dark', '亮色': 'Light', '背景色': 'Background Color',
  '开启动画': 'Enable Animation', '动画时长(ms)': 'Animation Duration (ms)',
  '自定义配置': 'Custom Config', '接口数据映射': 'API Data Mapping',
  '渐变（起点→终点）': 'Gradient (Start → End)', '起点节点色': 'Start Node Color',
  '终点节点色': 'End Node Color', '连线粗细': 'Link Width', '连线透明度': 'Link Opacity',
  '连线弯曲度': 'Link Curvature', '辅助元素': 'Auxiliary Elements', '主题与动效': 'Theme & Motion',
  '高级': 'Advanced', '数据源': 'Data Source',
};
const zhPath = path.join(ROOT, 'src/locales/zh-CN', `${ns}.json`);
const enPath = path.join(ROOT, 'src/locales/en-US', `${ns}.json`);
const zh = JSON.parse(fs.readFileSync(zhPath, 'utf8'));
const en = {};
const missing = new Set();
for (const [k, v] of Object.entries(zh)) {
  const t = MAP[v.trim()];
  if (t === undefined) missing.add(v);
  en[k] = t ?? v;
}
fs.writeFileSync(enPath, JSON.stringify(en, null, 2) + '\n');
console.log(`translated=${Object.keys(en).length - missing.size}/${Object.keys(en).length}`);
if (missing.size) console.log('MISSING:', [...missing].join(' | '));
