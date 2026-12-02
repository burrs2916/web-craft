#!/usr/bin/env node
// i18n codemod：把生产代码里 schema 形态的中文字符串字面量提取为 i18n key。
//
// 用法：node scripts/i18n-codemod.mjs <文件...>
//   --apply          实际写回（缺省 dry-run 只统计）
//   --ns <name>      词表命名空间（缺省按文件首级目录推断）
//
// 处理形态（限定 schema key 名，避免误伤逻辑字符串）：
//   label/placeholder/group/title/description/text/tooltip/unit/hint/msg:
//     "中文"      ->  i18n.t("<ns>.<key>")
// 处理后的 key 写入 src/locales/{zh-CN,en-US}/<ns>.json
// 英文值：--en 参数不可用时写入中文原稿（后续人工补译清单见 stdout）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const nsIdx = args.indexOf('--ns');
const explicitNs = nsIdx >= 0 ? args[nsIdx + 1] : null;
const files = args.filter(a => !a.startsWith('--') && a !== explicitNs);

// schema 文案字段名（只动这些 key 的 value，防误伤逻辑字符串/正则/路径）
// name/help：组件名、事件/动作名、字段帮助文案；labelsLabel/valuesLabel：多系列编辑器列头
const SCHEMA_KEYS = ['label', 'placeholder', 'group', 'title', 'description', 'text', 'tooltip', 'unit', 'hint', 'msg', 'name', 'help', 'labelsLabel', 'valuesLabel', 'addItemLabel', 'matrixLabelHeader', 'seriesName', 'msgFallback', 'titleText', 'subtitleText', 'usernameLabel', 'usernamePlaceholder', 'passwordLabel', 'passwordPlaceholder', 'buttonText', 'rememberLabel', 'forgotText', 'tenantLabel', 'tenantPlaceholder', 'captchaLabel', 'captchaPlaceholder', 'smsLabel', 'smsPlaceholder', 'smsCodeLabel', 'smsCodePlaceholder', 'smsButtonText', 'socialLoginTitle', 'buttonLabel', 'okText', 'cancelText', 'content', 'brand', 'copyright', 'purpose', 'category', 'detail', 'reason'];
const zh = /[\u4e00-\u9fff]/;
// key 名必须整词匹配：防止 filename:/domain 之类含 "name:"/"label:" 子串的标识符被误改
const keyPat = (k) => `(?<![\\w$])${k}\\s*:`;

// 命名空间推断：src/<first>/... -> <first>（editor/canvasops/components/pages/...）
function nsOf(file) {
  if (explicitNs) return explicitNs;
  const rel = path.relative(path.join(ROOT, 'src'), file);
  return rel.split(path.sep)[0] || 'common';
}

const wordbooks = {}; // ns -> { key: {zh, en} }
let totalReplaced = 0;
const untranslated = [];

for (const relFile of files) {
  const file = path.resolve(ROOT, relFile);
  if (!fs.existsSync(file)) { console.error('skip missing', relFile); continue; }
  let src = fs.readFileSync(file, 'utf8');
  const ns = nsOf(file);
  wordbooks[ns] ??= {};
  let count = 0;
  let seq = 0;

  for (const k of SCHEMA_KEYS) {
    // 匹配 key: "中文..."（含转义引号安全：[^"]* 不跨引号）
    src = src.replace(new RegExp(`(${keyPat(k)})\\s*"([^"]*[\\u4e00-\\u9fff][^"]*)"`, 'g'), (m, prefix, val) => {
      const short = val.replace(/[^\u4e00-\u9fff\w]+/g, '_').slice(0, 18).replace(/^_+|_+$/g, '') || 'text';
      const key = `${ns}:${path.basename(file).replace(/\.[jt]sx?$/, '')}.${k}_${short}_${++seq}`;
      wordbooks[ns][key] = { zh: val };
      count++;
      return `${prefix} i18n.t("${key}")`;
    });
    // label: '中文'（单引号）
    src = src.replace(new RegExp(`(${keyPat(k)})\\s*'([^']*[\u4e00-\u9fff][^']*)'`, 'g'), (m, prefix, val) => {
      const short = val.replace(/[^\u4e00-\u9fff\w]+/g, '_').slice(0, 18).replace(/^_+|_+$/g, '') || 'text';
      const key = `${ns}:${path.basename(file).replace(/\.[jt]sx?$/, '')}.${k}_${short}_${++seq}`;
      wordbooks[ns][key] = { zh: val };
      count++;
      return `${prefix} i18n.t('${key}')`;
    });
  }

  if (count > 0) {
    // 每个改动文件确保有 i18n import（无则插入到首行 import 之后）
    if (!/from ["'].*core\/i18n["']/.test(src)) {
      const dirDepth = relFile.split('/').slice(1, -1).length; // 去掉 src 前缀与文件名
      const relImport = '../'.repeat(dirDepth) + 'core/i18n';
      // 文件头可能是块注释而非 import，插到首个 import 行之前
      src = src.replace(/^import /m, `import i18n from "${relImport}";\nimport `);
    }
    totalReplaced += count;
    untranslated.push({ file: relFile, count });
    if (apply) fs.writeFileSync(file, src);
  }
}

// 词表落盘（嵌套结构：<file>: { <subkey>: value }——扁平键里的 '.'/':' 会被
// i18next 当分隔符解析导致查不到，键名两段必须分层存放）
if (apply) {
  for (const [ns, entries] of Object.entries(wordbooks)) {
    for (const lang of ['zh-CN', 'en-US']) {
      const p = path.join(ROOT, 'src', 'locales', lang, `${ns}.json`);
      const book = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {};
      for (const [key, { zh: v }] of Object.entries(entries)) {
        // key 形如 "editor:chartCommonFields.label_x_1"
        const rest = key.slice(key.indexOf(':') + 1);
        const dot = rest.indexOf('.');
        const fileKey = rest.slice(0, dot);
        const sub = rest.slice(dot + 1);
        (book[fileKey] ??= {})[sub] = lang === 'zh-CN' ? v : ''; // 英文占位待译
      }
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, JSON.stringify(book, null, 2) + '\n');
    }
  }
}

console.log(`apply=${apply} replaced=${totalReplaced} files=${untranslated.length}`);
for (const u of untranslated) console.log(`  ${u.count}\t${u.file}`);
