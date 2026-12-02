import { invoke } from '@tauri-apps/api/core';
import type { ProjectProbeDto, SiteBindingDto } from '../../proto';

/// 站点项目绑定服务 —— 与 interface/commands/site_binding.rs 一一对应（M5）。
///
/// wire 契约为 camelCase（与 reverse/automation 命令族同族；不走 cms 主体的
/// snake_case 约定）。绑定语义：
/// - managed：目录归工具全权托管（含 manifest 化清理）；
/// - adopted：接管用户已有项目，源码区只读、永不清理，写策略固定 manifest_only。

/// 纯探测目录形态（无副作用）：框架判定 + 外来文件标记。绑定向导的预览步骤。
export async function detectProject(path: string): Promise<ProjectProbeDto> {
  return invoke<ProjectProbeDto>('site_detect_project', { path });
}

/// 绑定项目到站点：校验 → 探测 → 一目录一站点 → 写 local_workdir + 绑定列。
/// mode 缺省为 adopted（"接管已有项目"是本命令主场景）。
///
/// 副作用：绑定成功后，Rust 侧会**顺带把 Agent API 契约**
/// （`actions.json` + `openapi.json` + `README.md`）写入项目根的 `agent-api/`
/// 目录，供外部 AI Agent 在反推 / 优化该项目时直接读取接口，无需联网找文档。
/// 该写入 best-effort（失败仅告警），不影响绑定结果。
export async function bindProject(input: {
  siteId: string;
  projectRoot: string;
  mode?: 'managed' | 'adopted';
}): Promise<SiteBindingDto> {
  return invoke<SiteBindingDto>('site_bind_project', { input });
}

/// 解绑：绑定列回到 managed 缺省。
/// `clearWorkdir=true` 时连同站点 local_workdir 与**场景侧继承值**一并清除
/// （adopted 解绑的语义是"项目还给你"，留着项目根当托管输出目录才是事故源；
/// 场景自设的独立目录不受影响，规则见 Rust 侧 sync_scenes_workdir）。
/// 缺省 false：目录保留（解绑不是删目录）。
export async function unbindProject(siteId: string, clearWorkdir = false): Promise<SiteBindingDto> {
  return invoke<SiteBindingDto>('site_unbind_project', { siteId, clearWorkdir });
}

/// 读取站点绑定（站点不存在返回 null）。codegenService 的 adopted 门禁与
/// 卡片 mode 徽标共同消费。
export async function getBinding(siteId: string): Promise<SiteBindingDto | null> {
  return invoke<SiteBindingDto | null>('site_get_binding', { siteId });
}

/// 发布前框架一致性守卫视（第三十二轮）：adopted 接管项目的框架 ≠ 所选发布框架
/// 时 mismatch=true。**只报事实不拦截**——发布按 `{framework}/` 子目录分离输出，
/// 硬覆盖保护另有 manifest + diff 确认闸门；这里管的是"别让用户误以为发布产物
/// 就是自己工程的运行版本"。managed / 无绑定 / 框架未知一律 mismatch=false。
export interface PublishGuardDto {
  mismatch: boolean;
  detected: string;
  bindingMode: string;
}
export async function getPublishGuard(siteId: string, framework: string): Promise<PublishGuardDto> {
  return invoke<PublishGuardDto>('site_publish_guard', { siteId, framework });
}

/// 把 Agent API 契约（`actions.json` + `openapi.json` + `README.md`）落进指定目录。
/// 与 `bindProject` 触发的同一份契约 —— 但这里不绑站点，只是给某个目录（如反推台的输出目录）
/// 放一把「外部本地 AI 客户端调我们的钥匙」：一进该目录就能知道怎么打 127.0.0.1:18755、
/// 以及生成的代码 ↔ 编辑器面板如何映射。
///
/// best-effort：失败仅服务端告警并向上抛，调用方应 catch 后只提示不阻断主流程。
/// 参考项目（只读源）绝不能传这里 —— 那是用户源码，契约只能落可写的工作目录。
export async function writeAgentApiContract(outputDir: string): Promise<void> {
  return invoke<void>('write_agent_api_contract_command', { outputDir });
}

/// 绑定「参考项目（只读源）」到某个工作目录：写 `{outputDir}/.webcraft/reverse/source.json`
/// 并重刷 `agent-api/project.json`，让外部 Agent 读到的 referenceDir 带
/// `referenceDirConfidence=explicit`（而不是靠历史反推作业或 adopted 目标项目根兜底）。
///
/// 只写可写的工作目录；referenceDir 参数本身只读，平台不会往它里面写任何文件。
/// 与 writeAgentApiContract 严格串行调用（先契约后绑定），保证 project.json 是绑定后的版本。
export async function writeReferenceBinding(outputDir: string, referenceDir: string): Promise<void> {
  return invoke<void>('write_reference_binding_command', { outputDir, referenceDir });
}
