/**
 * i18n 占位符 / 撞键防回归锁。
 *
 * 背景（2026-12-04 P1-8 codemod 事故）：WebsitesPage 的 32 个调用点被换成了
 * 词条 key，但这些 key 已被另一批 JSX 文本占用 —— JSON 一键一值，后写覆盖先写，
 * snackbar 原文案整批丢失，且传入的 p0/p1 因值里没有 {{pN}} 占位符被 i18next 静默丢弃。
 * 用户可见症状：设置工作目录后提示变成「换个关键词，或清除当前筛选条件。」，
 * 本该追加的「已自动写入 Agent API 契约…」彻底消失。
 *
 * 两条硬校验：
 *   1. 代码传了 pN，词表值必须含 {{pN}}（缺占位符 ⇒ 插值被静默丢弃，内容必丢）
 *   2. 同一文件内同一 key 不得既做 showSnack 文案又做 JSX 文本（撞键 ⇒ 必有一侧显示错文案）
 *
 * 注：core.json 的扁平键（window 下的 'service.t_1'，键名内含点）走 i18next
 * ignoreJSONStructure 兜底，按路径切分查不到是扫描器局限，非缺陷，故豁免该 ns。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const LANGS = ['zh-CN', 'en-US'];
/** 豁免：扁平键（键名内含点）由 i18next ignoreJSONStructure 解析，路径切分查不到 */
const FLAT_KEY_NS = new Set(['core']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'locales' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    // 只扫生产代码：测试文件里的正则字面量（如 SNACK_RE 自身）会误报成调用点
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !/__test__|__tests__/.test(p)) out.push(p);
  }
  return out;
}

type Table = Record<string, unknown>;
function loadNs(lang: string, ns: string): Table | undefined {
  try {
    return JSON.parse(readFileSync(resolve(ROOT, 'src/locales', lang, `${ns}.json`), 'utf8'));
  } catch {
    return undefined;
  }
}

function lookup(table: Table, dottedKey: string): unknown {
  // 先按路径逐级下钻；找不到再把剩余段拼回扁平键试一次（对齐 i18next ignoreJSONStructure）
  const parts = dottedKey.split('.');
  let cur: unknown = table;
  for (let i = 0; i < parts.length; i++) {
    if (cur === null || typeof cur !== 'object') return undefined;
    const seg = parts[i];
    const obj = cur as Record<string, unknown>;
    if (seg in obj) {
      cur = obj[seg];
    } else {
      const rest = parts.slice(i).join('.');
      return rest in obj ? obj[rest] : undefined;
    }
  }
  return cur;
}

/** i18n.t('ns:key', { p0... }) 的所有调用点 */
const CALL_RE = /i18n\.t\(\s*[`'"](\w+):([\w.\-]+)[`'"]\s*,\s*\{([^}]*)\}/g;
/** showSnack(i18n.t(`ns:key`...)  —— snackbar 文案位 */
const SNACK_RE = /showSnack\(\s*i18n\.t\(\s*[`'"]([\w:.\-]+)/g;
/** {i18n.t(`ns:key`)}  —— JSX 文本位 */
const JSX_RE = /\{i18n\.t\(\s*[`'"]([\w:.\-]+)/g;

const SOURCES = walk(resolve(ROOT, 'src'));

describe('i18n 占位符一致（传了 pN 必须有 {{pN}}）', () => {
  it.each(LANGS)('%s：插值参数在词表值中都有落点', (lang) => {
    const failures: string[] = [];
    for (const file of SOURCES) {
      const src = readFileSync(file, 'utf8');
      CALL_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = CALL_RE.exec(src)) !== null) {
        const [, ns, key, args] = m;
        if (FLAT_KEY_NS.has(ns)) continue;
        const table = loadNs(lang, ns);
        if (!table) continue; // 不存在的 ns 由 i18n 缺失键测试兜底
        const val = lookup(table, key);
        if (typeof val !== 'string') {
          failures.push(`${file.replace(ROOT + '/', '')} → ${lang}/${ns}:${key} 词表缺失`);
          continue;
        }
        for (const p of ['p0', 'p1', 'p2', 'p3']) {
          if (new RegExp(`\\b${p}\\b`).test(args) && !val.includes(`{{${p}}}`)) {
            failures.push(
              `${file.replace(ROOT + '/', '')} → ${lang}/${ns}:${key} 传了 ${p} 但值无 {{${p}}} ⇒ 插值被丢弃（值: ${val.slice(0, 60)}）`,
            );
          }
        }
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});

describe('i18n 撞键防线（同 key 不得跨语义位复用）', () => {
  it('同一文件内，同一 key 不得既做 showSnack 文案又做 JSX 文本', () => {
    const failures: string[] = [];
    for (const file of SOURCES) {
      const src = readFileSync(file, 'utf8');
      const snackKeys = new Set([...src.matchAll(SNACK_RE)].map((m) => m[1]));
      if (snackKeys.size === 0) continue;
      const jsxKeys = new Set([...src.matchAll(JSX_RE)].map((m) => m[1]));
      const both = [...snackKeys].filter((k) => jsxKeys.has(k));
      if (both.length > 0) {
        failures.push(`${file.replace(ROOT + '/', '')} → 撞键: ${both.join(', ')}`);
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
