#!/usr/bin/env node
// 按 zh 值去重批量翻译 en 词表；缺失映射的值回退中文并列出（保证零遗漏）。
// 词表为嵌套结构 {file:{sub:value}}（见 i18n-codemod.mjs / i18n-nest.mjs）。
// 翻译映射外置在 scripts/i18n-map/<ns>.json（扁平 zh->en），逐批累加。
// 用法：node scripts/i18n-translate.mjs editor
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ns = process.argv[2];
const mapPath = path.join(ROOT, 'scripts/i18n-map', `${ns}.json`);
const MAP = fs.existsSync(mapPath) ? JSON.parse(fs.readFileSync(mapPath, 'utf8')) : {};
const zhPath = path.join(ROOT, 'src/locales/zh-CN', `${ns}.json`);
const enPath = path.join(ROOT, 'src/locales/en-US', `${ns}.json`);
const zh = JSON.parse(fs.readFileSync(zhPath, 'utf8'));
const enPrev = fs.existsSync(enPath) ? JSON.parse(fs.readFileSync(enPath, 'utf8')) : {};

// 深遍历 zh 词表：en 叶值 = 既有非空译文优先，否则查 MAP，仍缺回退中文并记录
const missing = new Set();
let filled = 0, total = 0;
function walk(zNode, eNode) {
  const out = {};
  for (const [k, v] of Object.entries(zNode)) {
    if (typeof v === 'string') {
      total++;
      const prev = typeof eNode?.[k] === 'string' ? eNode[k] : '';
      if (prev && prev !== v) { out[k] = prev; filled++; continue; }
      const t = MAP[v.trim()];
      if (t === undefined) missing.add(v);
      out[k] = t ?? v;
      if (t !== undefined) filled++;
    } else {
      out[k] = walk(v, eNode?.[k]);
    }
  }
  return out;
}
const en = walk(zh, enPrev);
fs.writeFileSync(enPath, JSON.stringify(en, null, 2) + '\n');
console.log(`translated=${filled}/${total}`);
if (missing.size) console.log('MISSING:', [...missing].join(' | '));
