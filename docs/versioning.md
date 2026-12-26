# WebCraft 版本规则

> 生效基准：**1.0.0 = 正式上线的第一个版本**。此前 `0.x` 为开发期版本号，不作为对外口径。

---

## 一、为什么要有这份规范

本项目同时存在四条版本相关轨道，历史上版本号散落在 4 个文件里手工同步，已经错过一次：

| 轨道 | 载体 | 用途 | 谁看 |
|---|---|---|---|
| A 语义版本 | `package.json` `version` | 源码唯一真源 | 开发者 / Git tag |
| B 打包版本 | `tauri.conf.json` `version` | 安装包文件名、CFBundleVersion | 打包器 / macOS |
| C crate 版本 | `src-tauri/Cargo.toml` `version` | Rust crate 元数据 | cargo / crates.io |
| D 商店版本 | MSIX `Identity/Version` | Microsoft Store 提交 | Partner Center / 用户 |

**规则：版本号只有一个真源（`package.json`），其余全部派生，禁止手改。**

---

## 二、单一真源如何落地

### 1. `package.json` —— 唯一真源

```json
{ "version": "1.0.0" }
```

### 2. `src-tauri/tauri.conf.json` —— 指向 package.json

Tauri v2 官方支持 `version` 字段填**文件路径**，构建时读取该文件的 `version`：

```json
{ "version": "../package.json" }
```

> 依据：Tauri v2 Configuration 文档 —— "App version. It is a semver version number **or a path to a `package.json` file containing the `version` field**."
> 实测 `tauri-windows-bundle@0.2.0` 的 `resolveVersion()` 同样实现了该逻辑（把 `version` 当路径 resolve，读取 JSON 的 `version` 字段），因此 **MSIX 打包链也一并自动跟随**，无需额外注入。

### 3. `src-tauri/Cargo.toml` —— 手工同步 + CI 闸门

Cargo 不支持从外部文件读版本，只能手改。**这是唯一允许手改的地方**，由 `scripts/check-version.mjs` 在 CI 中校验一致性，不一致直接红。

### 4. 词表里的 `app.version` —— 删除

`src/locales/{zh-CN,en-US}/common.json` 各有一份硬编码 `"version": "0.6.2"`，经全仓检索确认**无任何代码读取**（死数据），且必然与真源漂移。已删除。

运行时版本号统一从 `src/constants/appInfo.ts` 的 `APP_VERSION` 取（该常量已是 `pkg.version`，无 drift 风险）。

---

## 三、语义版本规则（轨道 A/B/C）

遵循 [SemVer 2.0.0](https://semver.org/)。**只允许数字三段 `MAJOR.MINOR.PATCH`，不允许预发布后缀。**

> 原因见第五节：MSIX 版本号必须是纯数字四段，`1.0.0-beta.1` 无法表达。

### MAJOR —— 不兼容变更

判定标准（满足任一即升 MAJOR）：

- **数据格式版本变更**：`src-tauri/src/infra/storage/migrations.rs` 的 `SCHEMA_VERSION` 递增且旧库无法无损升级
- **画布快照格式变更**：`src/canvasops/snapshot.ts` 的 `SNAPSHOT_VERSION` 递增
- **站点 IR 版本变更**：`src/reverse/siteIr.ts` 的 `SITE_IR_VERSION` 递增
- **标识符变更**：`tauri.conf.json` 的 `identifier`（当前 `BURRS.AI-WebCraft`）
- 破坏性 API 变更：Agent API / 插件接口移除或改签名

> 这三个内部格式版本是 **MAJOR 判定的硬依据**。它们各自独立递增，但只要任一递增，对外版本必须同步升 MAJOR，并保证老数据能被读取（升级而非丢弃）。

### MINOR —— 向后兼容的新功能

- 新增页面 / 新增工具 / 新增 Agent 能力
- 新增可选配置项，有默认值，老配置仍可加载
- 新增 Pro 功能门控维度（付费墙扩容）

### PATCH —— 修复与优化

- Bug 修复
- 文案 / 样式 / 性能优化
- 依赖升级、内部重构（无行为变更）

### 起步约定

| 版本 | 含义 |
|---|---|
| `1.0.0` | **正式上线第一个版本**。三条数据格式轨道（DB schema / snapshot / site IR）此时必须处于稳定状态，不再变更结构 |

---

## 四、递增规则速查

```
修 bug / 优化 / 文案          →  PATCH   1.0.0 → 1.0.1
加功能（兼容）                →  MINOR   1.0.1 → 1.1.0
数据格式或接口不兼容          →  MAJOR   1.1.0 → 2.0.0
```

---

## 五、Microsoft Store 版本（轨道 D）

### 硬约束（官方规则）

- MSIX `Identity/Version` 格式为 **`Major.Minor.Build.Revision`**，四段纯数字
- 每段取值 `0–65535`，**第一段不能为 0**
- **第四段（Revision）保留给 Store 使用，构建时必须填 0**
- 每次向 Store 提交，版本必须**高于**此前已提交的版本
- 同一版本号可提交多个包，但**架构不能重复**（完整 Identity 必须唯一）

### 版本号映射

`tauri-windows-bundle` 的 `toFourPartVersion()` 会把三段补齐成四段：

```
1.0.0  →  1.0.0.0
1.0.1  →  1.0.1.0
1.1.0  →  1.1.0.0
```

> 该函数是**纯字符串分割**：`1.0.0-beta.1` 会变成 `1.0.0-beta.1.0`，不是合法 MSIX 版本。
> **这就是本项目禁止预发布后缀的硬性原因。**

### Build 段单调递增

Store 要求每次提交版本更高。若同一语义版本需要多次提交（如修包后重传），可递增 Build 段：

```
1.0.0.0   首次提交
1.0.0.1   修包重传
1.0.0.2   再修包
1.0.1.0   下一次语义版本
```

实现：MSIX 打包时由 CI 把 `Major.Minor.0.0` 写入 `bundle.config.json` 的 `version`，覆盖 `Identity/Version`。**首次发布成功前 Build 段恒为 0（`1.0.0.0`）**，不随 CI run number 递增；发布成功后若同一语义版本需要重传修好的包，再手动把 Build 段改为 1、2...（对应 `1.0.0.1`、`1.0.0.2`），确保每次提交版本高于已提交版本。

---

## 六、Git tag 与 Release

| 场景 | tag | Release |
|---|---|---|
| 正式发布 | `v1.0.0` | draft release，产物齐全后转正式 |
| 日常开发 | 无 tag | 仅 Actions artifacts |

- tag 名必须是 `v` + `package.json` 的 `version`，**CI 强制校验**（`scripts/check-version.mjs`）
- tag 推送会同时触发 build 矩阵与版本闸门；tag 与 package.json 不一致 → 直接失败
- 远端已有历史 tag `v0.6.2`（开发期版本），不回溯修改

---

## 七、CI 闸门

`scripts/check-version.mjs` 在每次 CI 运行时校验，任一失败即红：

1. `package.json` / `Cargo.toml` / `tauri.conf.json`（解析后）三者版本一致
2. 版本严格匹配 `^\d+\.\d+\.\d+$`（无预发布后缀、无 v 前缀）
3. 三段均为合法数字，且不出现前导零
4. tag 事件时，`v<version>` == `package.json` 的 `version`

---

## 八、常见错误

| 错误 | 后果 |
|---|---|
| 手改 `tauri.conf.json` 的版本号 | 覆盖成字面量后与真源漂移，CI 拦截。**要改就改 package.json** |
| 改了 `Cargo.toml` 忘了改 `package.json` | CI 拦截 |
| 用 `1.0.0-beta.1` 这类带后缀的版本 | MSIX 打包产出非法版本，Store 拒收 |
| 数据格式升级了但版本号只升 PATCH | 老用户数据无法读取 —— 见第三节 MAJOR 判据 |
| 保留词表里的 `app.version` | 与真源漂移的第二个来源 |
