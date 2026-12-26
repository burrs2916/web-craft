#!/usr/bin/env node
/**
 * 版本一致性闸门 —— CI 与本地发版前都会跑。
 *
 * 校验项（任一失败退出码 1）：
 *   1. package.json 的 version 严格匹配 MAJOR.MINOR.PATCH（无预发布后缀、无 v 前缀、无前导零）
 *   2. Cargo.toml 的 version 与 package.json 一致
 *   3. tauri.conf.json 的 version 解析后与 package.json 一致
 *      （允许写成字面量，也允许写成 ../package.json 路径形式）
 *   4. 词表里不得再出现硬编码的 app.version（会与真源漂移）
 *   5. tag 事件时，GITHUB_REF 里的 vX.Y.Z 必须等于 package.json 的 version
 *
 * 背景：docs/versioning.md 定义了「版本号只有一个真源（package.json）」。
 * 本脚本是这条规则的执行者 —— 手工改了别处而忘了改真源，这里直接拦住。
 *
 * 用法：
 *   node scripts/check-version.mjs
 *   CI=true node scripts/check-version.mjs   # tag 校验在 CI 里自动启用
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const errors = [];
const fail = (msg) => errors.push(msg);

// ---------------------------------------------------------------- 1. 真源
let pkgVersion = '';
try {
  pkgVersion = JSON.parse(read('package.json')).version ?? '';
} catch (e) {
  fail(`package.json 解析失败: ${e.message}`);
}

// ---------------------------------------------------------------- 2. 格式
// 必须严格是三段纯数字。
// 关键原因：MSIX 的 Identity/Version 必须是纯数字四段（Major.Minor.Build.Revision），
// tauri-windows-bundle 的 toFourPartVersion() 是纯字符串分割 ——
// "1.0.0-beta.1" 会变成 "1.0.0-beta.1.0"，不是合法 MSIX 版本，Partner Center 会拒收。
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
if (!SEMVER_RE.test(pkgVersion)) {
  fail(
    `package.json 的 version "${pkgVersion}" 不是合法的 MAJOR.MINOR.PATCH。\n` +
      `  · 不允许预发布后缀（1.0.0-beta.1 无法表达为 MSIX 四段版本）\n` +
      `  · 不允许 v 前缀（tag 才有 v 前缀）\n` +
      `  · 不允许前导零（01.2.3）`,
  );
}

// ---------------------------------------------------------------- 3. Cargo.toml
try {
  const cargo = read('src-tauri/Cargo.toml');
  const m = cargo.match(/^\s*version\s*=\s*"([^"]+)"/m);
  if (!m) {
    fail('src-tauri/Cargo.toml 里找不到 [package] 的 version 字段');
  } else if (m[1] !== pkgVersion) {
    fail(
      `版本不一致：Cargo.toml = "${m[1]}"，package.json = "${pkgVersion}"。\n` +
        `  Cargo 不支持从外部文件读版本，请手工把 Cargo.toml 改成与 package.json 相同。`,
    );
  }
} catch (e) {
  fail(`读取 src-tauri/Cargo.toml 失败: ${e.message}`);
}

// ---------------------------------------------------------------- 4. tauri.conf.json
// Tauri v2 支持 version 写成「指向 package.json 的路径」（见 docs/versioning.md）。
// 两种写法都要能解析出与真源一致的版本号。
try {
  const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
  const raw = conf.version;
  if (typeof raw !== 'string') {
    fail('src-tauri/tauri.conf.json 的 version 字段缺失或不是字符串');
  } else {
    let resolved = raw;
    // 路径形式：相对 src-tauri/ 解析（Tauri CLI 与 tauri-windows-bundle 的基准一致）
    const asPath = resolve(ROOT, 'src-tauri', raw);
    if (existsSync(asPath)) {
      try {
        resolved = JSON.parse(readFileSync(asPath, 'utf8')).version ?? '';
      } catch (e) {
        fail(`tauri.conf.json 的 version 指向的文件解析失败 (${raw}): ${e.message}`);
      }
    }
    if (resolved !== pkgVersion) {
      fail(
        `版本不一致：tauri.conf.json 解析出 "${resolved}"，package.json = "${pkgVersion}"。\n` +
          `  要改版本请只改 package.json；tauri.conf.json 应写成 "../package.json" 以自动跟随。`,
      );
    }
  }
} catch (e) {
  fail(`解析 src-tauri/tauri.conf.json 失败: ${e.message}`);
}

// ---------------------------------------------------------------- 5. 词表死数据
for (const lang of ['zh-CN', 'en-US']) {
  const p = `src/locales/${lang}/common.json`;
  try {
    const app = JSON.parse(read(p)).app ?? {};
    if ('version' in app) {
      fail(
        `${p} 里仍有硬编码的 app.version = "${app.version}"。\n` +
          `  运行时版本号请用 src/constants/appInfo.ts 的 APP_VERSION（从 package.json 读取），` +
          `词表里这份会与真源漂移。`,
      );
    }
  } catch (e) {
    fail(`解析 ${p} 失败: ${e.message}`);
  }
}

// ---------------------------------------------------------------- 6. tag 校验
// GITHUB_REF 在 tag 事件下形如 refs/tags/v1.0.0
const ref = process.env.GITHUB_REF ?? '';
if (ref.startsWith('refs/tags/')) {
  const tag = ref.slice('refs/tags/'.length);
  const expect = `v${pkgVersion}`;
  if (tag !== expect) {
    fail(
      `tag "${tag}" 与 package.json 的 version "${pkgVersion}" 不匹配。\n` +
        `  tag 必须是 "v${pkgVersion}"。发版前请先改 package.json 再打 tag。`,
    );
  }
}

// ---------------------------------------------------------------- 输出
if (errors.length) {
  console.error('\n✗ 版本校验未通过：\n');
  errors.forEach((e, i) => console.error(`  ${i + 1}. ${e}\n`));
  console.error('规范见 docs/versioning.md\n');
  process.exit(1);
}

console.log(`✓ 版本校验通过`);
console.log(`  package.json   : ${pkgVersion}`);
console.log(`  Cargo.toml     : ${pkgVersion}`);
console.log(`  tauri.conf.json: 已跟随 package.json`);
console.log(`  MSIX 四段版本  : ${pkgVersion}.0`);
if (ref.startsWith('refs/tags/')) {
  console.log(`  tag            : ${ref.slice('refs/tags/'.length)} ✓`);
}
