/**
 * 换绑工作目录裁决（第二十七轮 · 刀 4 残项：换绑原子化）。
 *
 * 背景：`site_bind_project` 成功后，若当前场景绑的是**别的站点**，前端旧实现走两步
 * （setLocalWorkDir(null) → bindSite），两次持久化之间存在崩溃/半程窗口。
 * bindSite 本身单次 `sceneApi.update` 即原子写整行 metadata，两步合一后窗口消失。
 *
 * 单独成模块（零 import）：store 文件带 Tauri 依赖不便进 node 测试，裁决逻辑在此可独立锁。
 */

export type BindWorkDirMode =
  /** 旧语义：场景自设目录优先；为空才从站点继承 */
  | 'inherit-if-empty'
  /** 换绑语义：旧场景目录一律作废（多半是上个站点的遗产），以新站点目录为准 */
  | 'reinherit';

/**
 * @param existingDir 场景现值 metadata.localWorkDir（可能来自旧站点继承，也可能是自设）
 * @param siteDir     目标站点 local_workdir（未绑定/读取失败传 undefined）
 * @param mode        裁决模式
 * @returns 写入场景 metadata.localWorkDir 的值；undefined = 不设（JSON 序列化时不留键）
 */
export function pickBindWorkDir(
  existingDir: string | undefined,
  siteDir: string | undefined,
  mode: BindWorkDirMode = 'inherit-if-empty',
): string | undefined {
  if (mode === 'reinherit') return siteDir;
  return existingDir || siteDir;
}
