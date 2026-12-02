#!/usr/bin/env node
// i18n 模板串/裸字符串 codemod：处理 i18n-codemod.mjs 覆盖不到的形态
//   1) ident: "中文"        —— 任意标识符键的中文字符串值（协议文档/说明）
//   2) 裸 "中文" 字符串     —— 调用参数/数组项/三元分支等表达式位置的中文
//   3) `模板串${expr}`      —— 含中文的模板字面量：${expr} -> {{pN}} + i18n.t(key, {pN})
// 用法：node scripts/i18n-template.mjs [--apply] [--ns editor] <文件...>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const nsIdx = args.indexOf('--ns');
const explicitNs = nsIdx >= 0 ? args[nsIdx + 1] : null;
const files = args.filter(a => !a.startsWith('--') && a !== explicitNs);

const zhChar = '[\u4e00-\u9fff]';
const hasZh = (s) => new RegExp(zhChar).test(s);

function nsOf(file) {
  if (explicitNs) return explicitNs;
  const rel = path.relative(path.join(ROOT, 'src'), file);
  return rel.split(path.sep)[0] || 'common';
}

const wordbooks = {};
let total = 0;
const manual = [];

for (const relFile of files) {
  const file = path.resolve(ROOT, relFile);
  if (!fs.existsSync(file)) { console.error('skip missing', relFile); continue; }
  let src = fs.readFileSync(file, 'utf8');
  const ns = nsOf(file);
  const base = path.basename(file).replace(/\.[jt]sx?$/, '');
  wordbooks[ns] ??= {};
  const add = (key, zh) => { wordbooks[ns][key] = { zh }; };
  let seq = 0;
  let count = 0;
  const lines = src.split('\n');

  const isCommentLine = (l) => { const t = l.trim(); return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*'); };

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (!hasZh(line) || isCommentLine(line)) continue;

    // pass 3 先行：模板字面量（含 ${} 插值或纯中文）
    if ((line.match(/`/g) || []).length >= 2) {
      line = line.replace(/`((?:[^`\\]|\\.)*)`/g, (m, val) => {
        if (!hasZh(val)) return m; // 无中文模板（如 `${bp}.transform.${k}`）原样保留
        // 提取插值表达式；表达式含嵌套花括号或反引号 -> 交人工
        const exprs = [];
        let template = val.replace(/\$\{([^{}]*)\}/g, (_, expr) => {
          if (expr.includes('`') || expr.includes('${')) { manual.push(`${relFile}:${i + 1} 嵌套插值 ${expr}`); return m; }
          exprs.push(expr);
          return `{{p${exprs.length - 1}}}`;
        });
        if (template.includes('${')) { manual.push(`${relFile}:${i + 1} 复杂插值需人工：${val.slice(0, 80)}`); return m; }
        const key = `${ns}:${base}.t_${++seq}`;
        add(key, template);
        count++;
        const params = exprs.length ? `, { ${exprs.map((e, n) => `p${n}: ${e}`).join(', ')} }` : '';
        return `i18n.t(\`${key}\`${params})`;
      });
    }

    // 屏蔽既有 i18n.t(...) 调用（其 key 常含中文短名，防 pass1/2 二次包裹），行尾恢复
    const masked = [];
    line = line.replace(/i18n\.t\((?:"[^"]*"|'[^']*'|`[^`]*`)(?:\s*,\s*\{[^{}]*\})?\)/g, (m) => {
      masked.push(m);
      return `\x00${masked.length - 1}\x00`;
    });

    // pass 1：ident: "中文"（任意标识符键的中文值）
    line = line.replace(/(?<![\w$])([A-Za-z_][\w$]*)\s*:\s*"([^"]*[\u4e00-\u9fff][^"]*)"/g, (m, ident, val) => {
      const key = `${ns}:${base}.${ident}_${++seq}`;
      add(key, val);
      count++;
      return `${ident}: i18n.t("${key}")`;
    });

    // pass 2：裸 "中文"（调用参数/数组项/三元/返回值等表达式位置；不再有 "key:" 前缀）
    line = line.replace(/"([^"\n]*[\u4e00-\u9fff][^"\n]*)"/g, (m, val) => {
      const key = `${ns}:${base}.s_${++seq}`;
      add(key, val);
      count++;
      return `i18n.t("${key}")`;
    });

    line = line.replace(/\x00(\d+)\x00/g, (_, n) => masked[Number(n)]);
    masked.length = 0;

    if (count > 0 || line !== lines[i]) lines[i] = line;
  }

  const newSrc = lines.join('\n');
  if (newSrc !== src) {
    // 确保 i18n import（插到首个 import 行之前）
    if (!/from ["'].*core\/i18n["']/.test(newSrc)) {
      const dirDepth = relFile.split('/').slice(1, -1).length;
      const relImport = '../'.repeat(dirDepth) + 'core/i18n';
      src = newSrc.replace(/^import /m, `import i18n from "${relImport}";\nimport `);
    } else {
      src = newSrc;
    }
    if (apply) fs.writeFileSync(file, src);
  }
  total += count;
  console.log(`${count}\t${relFile}`);
}

if (apply) {
  for (const [ns, entries] of Object.entries(wordbooks)) {
    for (const lang of ['zh-CN', 'en-US']) {
      const p = path.join(ROOT, 'src', 'locales', lang, `${ns}.json`);
      const book = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
      for (const [key, { zh: v }] of Object.entries(entries)) {
        const rest = key.slice(key.indexOf(':') + 1);
        const dot = rest.indexOf('.');
        const fileKey = rest.slice(0, dot);
        const sub = rest.slice(dot + 1);
        (book[fileKey] ??= {})[sub] = lang === 'zh-CN' ? v : '';
      }
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify(book, null, 2) + '\n');
    }
  }
}
console.log(`apply=${apply} replaced=${total}`);
if (manual.length) console.log('MANUAL:\n' + manual.join('\n'));
