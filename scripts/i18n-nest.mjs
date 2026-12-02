#!/usr/bin/env node
// 把 codemod 产出的扁平键词表（键含 ':'/'.') 转换为嵌套结构：
// { "editor:file.sub": v }  ->  { file: { sub: v } }
// 用法：node scripts/i18n-nest.mjs editor
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ns = process.argv[2];
for (const lang of ['zh-CN', 'en-US']) {
  const p = path.join(ROOT, 'src/locales', lang, `${ns}.json`);
  const flat = JSON.parse(fs.readFileSync(p, 'utf8'));
  const nested = {};
  for (const [k, v] of Object.entries(flat)) {
    const rest = k.includes(':') ? k.slice(k.indexOf(':') + 1) : k;
    const dot = rest.indexOf('.');
    const fileKey = rest.slice(0, dot);
    const sub = rest.slice(dot + 1);
    (nested[fileKey] ??= {})[sub] = v;
  }
  fs.writeFileSync(p, JSON.stringify(nested, null, 2) + '\n');
  console.log(lang, Object.keys(nested).length, 'files');
}
