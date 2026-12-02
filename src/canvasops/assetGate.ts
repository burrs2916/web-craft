/**
 * asset_import 的闸门半段（第七十二轮 · 刀 74）。
 *
 * 为什么单独一层：刀 56 落地素材桥时，"参数怎么算合法 / 站点从哪来"这两条裁决和
 * `media_upload` 的异步拷贝一起长在 host.tsx 的 Tauri 编排里 ⇒ 测试要碰它就得假扮
 * 一个"文件进过库"的现场，那是台账反复点名的**假成功**形态（第六十九轮解耦 realCtx
 * 是同一个病）。本文件把裁决搬出来做成纯函数：
 * - 闸门（本文件）：只判"这包参数能不能进库、进哪个站点"，不碰 fs、不碰 invoke；
 * - 编排（host.tsx）：闸门放行后才逐个 `mediaUpload`，一个都不许在闸门之前发生。
 *
 * 铁律（不许漂）：
 * 1. **闸门拒绝 ⇒ 上传调用数必须为 0**。素材库是站点级资产，写错站点/写脏参数都是
 *    用户看得见的污染，"先试试再说"在这里不成立；
 * 2. **站点只认两个来源**：参数里的 `siteId`，或当前场景 `metadata.boundSiteId`。
 *    两个都没有就是 `WC_CANVAS_NO_SITE`，绝不允许 AI 拿本地绝对路径或编造 URL 绕过去
 *    （kickoffBrief §二 与 preflight 的 `no_site_binding` 都指着这个码）；
 * 3. **失败逐条回**，不静默换图、不把 partial 说成 ok。
 */

/** 单次上限：多了分批 —— 一次 200 个文件会把一次工具调用变成看不懂的长尾超时。 */
export const ASSET_IMPORT_MAX_FILES = 50;

/** 闸门通过后交给编排的合法输入（paths/urls 已 trim，顺序 = AI 提交的顺序） */
export type AssetImportDecision =
  | { ok: true; paths: string[]; urls: string[]; siteId: string }
  | { ok: false; error: string };

/** 场景的最小形状：闸门只读 id 与 metadata.boundSiteId，不依赖 SceneDSL 全量 */
export type AssetImportSceneLike = { id: string; metadata?: Record<string, unknown> | null };

export type AssetImportGateInput = {
  /** canvas_ops 的 args（已由 argsOf 归一成对象） */
  args: Record<string, unknown>;
  /** 编辑器当前场景（可为 null：素材桥刻意允许无场景，只要站点明确） */
  sceneId: string | null;
  /** 场景表：host 传 useSceneStore.getState().scenes */
  scenes: AssetImportSceneLike[] | null | undefined;
};

/** 上传内核的最小形状（media.service.ts 的 mediaUpload 结构上即可传入） */
export type AssetImportUploadResult = {
  id: string;
  storage_path: string;
  mime_type: string;
  width: number | null;
  height: number | null;
};

export type AssetImportUpload = (params: {
  siteId: string;
  sourcePath: string;
  filename: string;
}) => Promise<AssetImportUploadResult>;

/**
 * 远程导入内核的最小形状（media.service.ts 的 mediaImportRemote 结构上即可传入）。
 *
 * 为什么远程要走单独一条：外部 Agent 是**独立进程**，它手里只有 URL，
 * 没有本机文件 —— 只支持本机绝对路径时，「把远程图放进站点」这条路是断的。
 */
export type AssetImportRemoteImport = (params: {
  siteId: string;
  url: string;
}) => Promise<AssetImportUploadResult>;

/** 素材来源：本地文件 / 远程 URL */
export type AssetImportOrigin = "local" | "remote";

export type AssetImportRow = {
  /** 来源引用：本地绝对路径 或 远程 URL（回给 Agent 让他知道这条是哪来的） */
  path: string;
  origin: AssetImportOrigin;
  assetId: string;
  source: string;
  mime: string;
  width: number | null;
  height: number | null;
};

export type AssetImportOutcome =
  | { ok: true; data: { imported: AssetImportRow[]; failed: Array<{ path: string; error: string }>; howToUse: string } }
  | { ok: false; error: string };

/**
 * 回包自带的用法约束（AI 每轮都读得到）。锁它的理由：这句话是"素材只准从媒体库进画布"
 * 的唯一出口，删了它 AI 就可能把目标项目的本地绝对路径写进 config.source —— 那是
 * 发布产物里必挂的死链（本地路径在产物里不存在）。
 */
export const ASSET_IMPORT_HOW_TO_USE =
  "把 imported[].source（站点相对路径）写进 image/背景类组件的 config.source；绝对不要把目标项目的本地绝对路径或远程 URL 写进场景。failed 逐条带原因，如实向用户汇报，不要静默换图。";

function badArgs(detail: string): string {
  return `WC_CANVAS_BAD_ARGS: ${detail}`;
}

/** 目标文件在本机的显示名：POSIX 与 Windows 分隔符都要认（目标项目常在另一台机器/另一种路径风格） */
export function assetFilenameOf(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).pop() || "asset";
}

/**
 * 纯闸门：判合法 + 定站点。零副作用、零 IO —— 因此可以脱 Tauri 直接喂参数审。
 */
export function gateAssetImport(input: AssetImportGateInput): AssetImportDecision {
  const { args, sceneId, scenes } = input;

  const raw = Array.isArray(args.paths) ? args.paths : [];
  const paths = raw.filter((p): p is string => typeof p === "string" && (p as string).trim().length > 0).map((p) => p.trim());

  // 远程来源（P1-14b）：urls 与 paths 是同一语义的两个来源，至少给一个。
  // 前端只做**形态**校验 —— 真正的 SSRF 防线在 Rust（内网地址 / scheme 白名单 /
  // 解析后钉 IP / 重定向逐跳复检），前端挡不住伪造。
  const rawUrls = Array.isArray(args.urls) ? args.urls : [];
  const urls: string[] = [];
  for (const u of rawUrls) {
    if (typeof u !== "string" || u.trim().length === 0) continue;
    const t = u.trim();
    if (!isHttpUrl(t)) {
      return {
        ok: false,
        error: badArgs(`asset_import 的 urls 只收 http/https 的完整地址，收到的是 ${JSON.stringify(t)}`),
      };
    }
    urls.push(t);
  }

  if (paths.length === 0 && urls.length === 0) {
    // 旧契约让外部 Agent 必填 kind / source —— 但这两个键**从来没被实现读过**，
    // 于是按旧契约调过来必然走到这里。给出「键名已改」的具体出路，别只说「缺参数」。
    const legacyHint =
      args.kind !== undefined || args.source !== undefined
        ? "（你传的 kind / source 是旧契约的键，当前动作不受理 —— 素材文件路径请放 paths: [\"绝对路径1\", …]，远程素材请放 urls: [\"https://…\"]）"
        : "";
    return {
      ok: false,
      error: badArgs(`asset_import 需要 {paths:[绝对路径…]}（来自目标项目目录的真实文件，不许编造）或 {urls:["https://…"]}（远程素材）${legacyHint}`),
    };
  }
  if (paths.length + urls.length > ASSET_IMPORT_MAX_FILES) {
    return {
      ok: false,
      error: badArgs(`单次最多 ${ASSET_IMPORT_MAX_FILES} 个文件（paths + urls 合计，多了分批，失败逐条可见）`),
    };
  }

  let siteId = typeof args.siteId === "string" ? args.siteId.trim() : "";
  if (!siteId) {
    const current = (scenes ?? []).find((sc) => sc && sc.id === sceneId);
    const bound = current?.metadata?.boundSiteId;
    if (typeof bound === "string") siteId = bound.trim();
    else if (bound !== undefined && bound !== null) {
      // 数据脏（历史上 metadata 是 Record<string, unknown>，没有类型护栏）：
      // 不能拿它当站点用，也不能假装"没绑"—— 说清楚是被忽略的脏值。
      return {
        ok: false,
        error:
          "WC_CANVAS_NO_SITE: 场景 metadata.boundSiteId 不是字符串（当前是 " +
          typeof bound +
          "），已拒绝写入 —— 媒体库是站点级资产，请在参数里给正确的 siteId，或让用户重新绑定站点",
      };
    }
  }
  if (!siteId) {
    return {
      ok: false,
      error:
        "WC_CANVAS_NO_SITE: 媒体库是站点级资产，当前场景没有绑定站点 —— 请让用户从「我的网站」该站点卡片打开编辑器/工作台，或在参数里给 siteId",
    };
  }

  return { ok: true, paths, urls, siteId };
}

/** 是不是 http/https 的完整 URL（形态校验；真正的 SSRF 防线在 Rust） */
function isHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * 闸门 + 编排的合体（host 只留这一句调用）。
 *
 * 注意：**上传只在闸门之后发生**。这里刻意不 catch 闸门错误、也不在闸门失败时调用 upload，
 * 于是"拒绝 ⇒ 零次上传"是一条可被测试直接数出来的性质，而不是一句注释。
 */
export async function runAssetImport(
  input: AssetImportGateInput,
  upload: AssetImportUpload,
  /** 远程导入内核（可选）：没给就等于「本环境不支持远程素材」 */
  importRemote?: AssetImportRemoteImport,
): Promise<AssetImportOutcome> {
  const gate = gateAssetImport(input);
  if (!gate.ok) return gate;

  const imported: AssetImportRow[] = [];
  const failed: Array<{ path: string; error: string }> = [];

  // 远程来源（P1-14b）：先跑远程（慢），失败逐条回，不中断本地那批。
  for (const url of gate.urls) {
    if (!importRemote) {
      failed.push({ path: url, error: "当前环境没有远程素材导入能力（未接入远程导入内核）" });
      continue;
    }
    try {
      const asset = await importRemote({ siteId: gate.siteId, url });
      imported.push({ path: url, origin: "remote", assetId: asset.id, source: asset.storage_path, mime: asset.mime_type, width: asset.width, height: asset.height });
    } catch (err) {
      failed.push({ path: url, error: err instanceof Error ? err.message : String(err) });
    }
  }

  for (const p of gate.paths) {
    try {
      const asset = await upload({ siteId: gate.siteId, sourcePath: p, filename: assetFilenameOf(p) });
      imported.push({ path: p, origin: "local", assetId: asset.id, source: asset.storage_path, mime: asset.mime_type, width: asset.width, height: asset.height });
    } catch (err) {
      failed.push({ path: p, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { ok: true, data: { imported, failed, howToUse: ASSET_IMPORT_HOW_TO_USE } };
}
