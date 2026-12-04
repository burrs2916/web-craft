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

const zhChar = '[\\u4e00-\\u9fff\\u3000-\\u303f\\uff00-\\uffef]';
const hasZh = (s) => new RegExp(zhChar).test(s);
const CJK_G = new RegExp(zhChar);

// JSX 属性位置判定（仅 .tsx）：attr="..." / attr=`...` 的 = 两侧无空格且前一字符为
// 标识符字符 —— prettier 格式下赋值语句必带空格（a = "x"），故该形态基本只出现在
// JSX 属性。替换结果必须包 {}，否则 JSX 语法错误（placeholder=i18n.t(...) 非法）。
const isJsxAttrPos = (str, off, isTsx) => {
  if (!isTsx || off < 2) return false;
  if (str[off - 1] !== '=') return false;
  const prev = str[off - 2];
  if (prev === '=' || prev === '!' || prev === '>' || prev === '<' || prev === ' ') return false;
  return /[\w$]/.test(prev);
};
// 模块标识符/资源路径：import/export from、require()、动态 import()、url() —— 不可翻译
const isModuleSpecifier = (str, off) =>
  /\bfrom\s*$|\bimport\s*\(?\s*$|\brequire\s*\(\s*$|\burl\s*\(\s*$/.test(str.slice(0, off));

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

    // pass 0：行内 // 注释屏蔽 —— 注释里的引号会让 pass2 跨界匹配（把注释中文
    // 与前面字符串的闭引号拼成一个"字符串"），先摘出注释、行尾原样恢复
    const comments = [];
    line = line.replace(/(^|[^:])\/\/.*$/g, (m, pre) => {
      if (m.includes('"') || m.includes("'") || hasZh(m)) {
        comments.push(m.slice(pre.length)); // 剔除 pre：恢复时 pre 已留在行内，重复会导致双逗号/双分号
        return `${pre}\x02${comments.length - 1}\x02`;
      }
      return m;
    });

    // pass 0.5：JSX 文本节点 `>中文...<` 提取 —— 裸文本不在引号内，pass1/2 覆盖不到，
    // 必须包 {i18n.t(...)} 才能在 JSX 中求值（英文态泄漏主通道之一）
    line = line.replace(/>([^<>{}]*[\u4e00-\u9fff][^<>{}]*)</g, (m, text) => {
      const t = text.trim();
      if (!t || /[{}=]/.test(text)) return m; // 含 {} 或 = 的多是表达式/属性，交后续 pass
      const key = `${ns}:${base}.s_${++seq}`;
      add(key, text);
      count++;
      return `>{i18n.t("${key}")}<`;
    });

    // pass 3 先行：模板字面量（含 ${} 插值或纯中文）
    if ((line.match(/`/g) || []).length >= 2) {
      const isTsx = relFile.endsWith('.tsx');
      line = line.replace(/`((?:[^`\\]|\\.)*)`/g, (m, val, off) => {
        if (!hasZh(val)) return m; // 无中文模板（如 `${bp}.transform.${k}`）原样保留
        if (isModuleSpecifier(line, off)) return m;
        // 提取插值表达式；表达式含嵌套花括号或反引号 -> 交人工
        const exprs = [];
        // expr 内的中文字符串字面量递归提取（否则作为参数透传，英文态泄漏中文）
        const dezh = (s) => s
          .replace(/"([^"\n]*[\u4e00-\u9fff][^"\n]*)"/g, (_, sv) => {
            const k = `${ns}:${base}.s_${++seq}`; add(k, sv); count++;
            return `i18n.t("${k}")`;
          })
          .replace(/'([^'\n]*[\u4e00-\u9fff][^'\n]*)'/g, (_, sv) => {
            const k = `${ns}:${base}.s_${++seq}`; add(k, sv); count++;
            return `i18n.t('${k}')`;
          });
        let template = val.replace(/\$\{([^{}]*)\}/g, (_, expr) => {
          if (expr.includes('`') || expr.includes('${')) { manual.push(`${relFile}:${i + 1} 嵌套插值 ${expr}`); return m; }
          exprs.push(dezh(expr));
          return `{{p${exprs.length - 1}}}`;
        });
        if (template.includes('${')) { manual.push(`${relFile}:${i + 1} 复杂插值需人工：${val.slice(0, 80)}`); return m; }
        const key = `${ns}:${base}.t_${++seq}`;
        add(key, template);
        count++;
        const params = exprs.length ? `, { ${exprs.map((e, n) => `p${n}: ${e}`).join(', ')} }` : '';
        const call = `i18n.t(\`${key}\`${params})`;
        return isJsxAttrPos(line, off, isTsx) ? `{${call}}` : call;
      });
    }

    // 屏蔽既有 i18n.t(...) 调用（其 key 常含中文短名，防 pass1/2 二次包裹），行尾恢复
    const masked = [];
    line = line.replace(/i18n\.t\((?:"[^"]*"|'[^']*'|`[^`]*`)(?:\s*,\s*\{[^{}]*\})?\)/g, (m) => {
      masked.push(m);
      return `\x00${masked.length - 1}\x00`;
    });

    // pass 1：ident: "中文" / ident: '中文'（任意标识符键的中文值）
    const pass1 = (q) => new RegExp(`(?<![\\w$])([A-Za-z_][\\w$]*)\\s*:\\s*${q}([^${q}\\n]*[\\u4e00-\\u9fff][^${q}\\n]*)${q}`, 'g');
    for (const q of ['"', "'"]) {
      line = line.replace(pass1(q), (m, ident, val) => {
        const key = `${ns}:${base}.${ident}_${++seq}`;
        add(key, val);
        count++;
        return `${ident}: i18n.t("${key}")`;
      });
    }

    // pass 2：裸 "中文" / '中文'（调用参数/数组项/三元/返回值等表达式位置）
    const pass2 = (q) => new RegExp(`${q}([^${q}\\n]*[\\u4e00-\\u9fff][^${q}\\n]*)${q}`, 'g');
    for (const q of ['"', "'"]) {
      line = line.replace(pass2(q), (m, val, off) => {
        if (isModuleSpecifier(line, off)) return m;
        const key = `${ns}:${base}.s_${++seq}`;
        add(key, val);
        count++;
        const call = `i18n.t("${key}")`;
        return isJsxAttrPos(line, off, relFile.endsWith('.tsx')) ? `{${call}}` : call;
      });
    }

    line = line.replace(/\x00(\d+)\x00/g, (_, n) => masked[Number(n)]);
    masked.length = 0;
    // 恢复 pass0 摘出的行内注释（\x02 标记），否则控制字符泄漏进源码（TS1127）
    line = line.replace(/\x02(\d+)\x02/g, (_, n) => comments[Number(n)] ?? '');
    comments.length = 0;

    if (count > 0 || line !== lines[i]) lines[i] = line;
  }

  let newSrc = lines.join('\n');

  // pass 0.7：跨行 JSX 文本节点 —— `>` 与 `<` 不在同一行时行级 pass0.5 覆盖不到。
  // 形态：>\n  中文文本\n  <   或含 {expr} 插值的中文文本；注释块内文本跳过。
  if (relFile.endsWith('.tsx')) {
    const jsxText = />(\s*)\n(\s*)([^<>]*[\u4e00-\u9fff][^<>]*?)\n(\s*)</g;
    newSrc = newSrc.replace(jsxText, (m, sp, ind1, text, ind2) => {
      if (text.includes('/*') || text.includes('*/')) return m; // 注释块
      if (text.split('\n').length > 4 || /=>|;|\bconst\s|\blet\s|\breturn\s|\bfunction\s/.test(text)) return m; // 代码结构非 JSX 文本
      const exprs = [];
      const tpl = text.replace(/\{([^{}]*)\}/g, (_, e) => { exprs.push(e.trim()); return `{{p${exprs.length - 1}}}`; });
      if (text.replace(/\{[^{}]*\}/g, '').includes('{')) { manual.push(`${relFile} 嵌套插值需人工: ${text.trim().slice(0, 80)}`); return m; }
      const key = `${ns}:${base}.t_${++seq}`;
      add(key, tpl.trim());
      count++;
      const params = exprs.length ? `, { ${exprs.map((e, n) => `p${n}: ${e}`).join(', ')} }` : '';
      return `>\n${ind1}{i18n.t(\`${key}\`${params})}\n${ind2}<`;
    });
  }

  let finalSrc = newSrc;
  // 确保 i18n import（独立于替换计数：文件此前已替换但 import 缺失时也能补）
  if (/\bi18n\.t\(/.test(finalSrc) && !/from ["'].*core\/i18n["']/.test(finalSrc) && !/\bimport i18n\b/.test(finalSrc)) {
    const dirDepth = relFile.split('/').slice(1, -1).length;
    const relImport = '../'.repeat(dirDepth) + 'core/i18n';
    if (/^import /m.test(finalSrc)) {
      finalSrc = finalSrc.replace(/^import /m, `import i18n from "${relImport}";\nimport `);
    } else {
      finalSrc = `import i18n from "${relImport}";\n` + finalSrc;
    }
  }
  if (finalSrc !== src) {
    if (apply) fs.writeFileSync(file, finalSrc);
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
