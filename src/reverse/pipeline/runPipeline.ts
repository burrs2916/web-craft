/**
 * 反推确定性管线编排器（M4-B · Stage 2→5 一键推进）。
 *
 * 把散件串成一条链：capture 产物 → buildSiteIr（结构化）→ Mapper 提案
 * （磁盘 blocks.map.json 优先，缺则规则版生成）→ validateBlocksMap（闸门）
 * → assembleSceneDraft（物化）→ report.md（保真度报告）→ LEDGER 推进。
 *
 * 设计定案（与账本一致）：
 * - **注册表注入**：spec/defaults 由调用方传入（向导与 host 传真实注册表适配器，
 *   测试给 fake）。本文件零编辑器运行时依赖，可进 node 直渲 harness；
 * - **磁盘优先**：已有 blocks.map.json（例如未来 LLM 提案落盘）不被规则版覆盖；
 *   唯一例外是显式 `forceRuleRemap`（Mapper 升级后旧作业吃新规则的失效入口）；
 * - **确定性重放**：产物写入顺序、JSON.stringify 形状固定；时间戳走 deps.now 注入点。
 *   同输入重放字节级一致，是 LEDGER"不重采、不重问"的物质基础；
 * - **AI 与向导双通道同源**：`site_reverse.emit_scene` 触发的正是本函数
 *   （经 ReversePipelineHost），界面向导点的"生成预览"也是它——一份实现两处消费。
 */
import { SITE_IR_VERSION, type BlockRole, type BlocksMap, type IrBlock, type IrSourceKind, type MappingProposal, type SiteIR } from "../siteIr";
import type { CapturedComputedJson, CapturedDomJson } from "../structure/buildSiteIr";
import { buildSiteIr } from "../structure/buildSiteIr";
import { detectStylelessCapture } from "../structure/styleless";
import { buildRuleBlocksMap, namespacedBlockId, ROLE_HINT_TYPES } from "../mapper/roleRules";
import { captureOriginsOf, rewriteProjectedUrlsInBlocksMap, upgradeInternalNavLinks } from "../mapper/projectedUrls";
import { validateBlocksMap, type BlocksMapValidation, type ComponentSpecSource, type ValidatedProposal } from "../mapper/validateProposal";
import type { EventGateSource } from "../mapper/eventRules";
import { assembleSceneDraft, type ComponentDefaultsSource, type MaterializeResult } from "../mapper/materialize";
import { inlineReverseAssets, makeLoopbackAssetResolver, type AssetResolver } from "../mapper/assetInline";
import { captureArtifactPathsRel, PRIMARY_CAPTURE_VIEWPORT } from "../capture/artifacts";
import { renderReportMd } from "./renderReport";
import { renderFidelity, type FidelityJson } from "./renderFidelity";
import type { SceneDSL } from "../../types/scene";

// ───────────────────────── 注入契约 ─────────────────────────

/** 作业目录 IO（真机 = Tauri 命令；测试 = 内存 Map） */
export interface PipelineIo {
  /** "slug@viewport" 列表（dom+computed 成对齐全才算，与 Rust artifact_inventory 同语义） */
  listCapturedPages(): Promise<string[]>;
  /** 缺文件返回 null（其余错误上抛） */
  readJobFile(rel: string): Promise<string | null>;
  writeJobFile(rel: string, content: string): Promise<void>;
  ledgerWrite(entry: { stage: string; status: string; nextAction: string; notes?: string; logLine?: string }): Promise<void>;
}

export interface PipelineRunDeps {
  spec: ComponentSpecSource;
  defaults: ComponentDefaultsSource;
  /**
   * 刀 D · 事件闸门（缺省 = 未注入：提案若携带交互一律诚实丢弃，
   * 判据唯一事实源在 mapper/eventRules.ts；运行时实装见 registryBridge）。
   */
  events?: EventGateSource;
  /**
   * 刀 D · 可判读痕注入点：每次管线跑完向应用日志落一行（真机 = appendAiExecLog，
   * phase=mapper）。纯记账、非语义依赖：不传保持静默（测试与离线重放零噪音）。
   */
  log?: (level: "INFO" | "WARN", evt: string, detail: string) => void;
  /** 时间注入点（epoch 秒）：重放传固定值 → 字节级同产物 */
  now?: () => number;
  /**
   * 刀 F · 资产内联解析器（P2 · 根治发布产物破图）：物化后把同源静态资源
   *  fetch 成 data URI 写进 draft.config，产物自包含。缺省 = 不内联（legacy /
   *  reverse_remap 无采集服务的路径字节级零回归）。
   */
  assetResolver?: AssetResolver;
}

export interface PipelineRunInput {
  jobId: string;
  /** 入口页 slug；缺省 = 'home'，再无则按 slug 序取第一页 */
  entryPageSlug?: string;
  /** 主采样宽度，默认 1440 */
  preferViewport?: number;
  /**
   * 显式规则重映射（默认 false）：忽略盘上陈旧的 blocks.map.json，用当前规则版
   * Mapper 重新生成 Stage 3 提案。用于 Mapper/采集内核升级后让旧作业吃到新结果，
   * 语义仍是「不重采、不重问、只重放」。
   * 边界：规则档（source=rules/缺省）覆盖落盘，让后续默认跑也拿到最新结果；
   * LLM 作者档（source=llm/mixed）绝不回写，仅内存生效 —— 作者文件纪律不破。
   */
  forceRuleRemap?: boolean;
}

export interface PipelineRunOutcome {
  ir: SiteIR;
  validation: BlocksMapValidation;
  scene: SceneDSL;
  report: MaterializeResult["report"];
  reportMd: string;
  /** 结构化保真度账本（与 report.md 同源；调用方可直接回包，不必再读盘） */
  fidelity: FidelityJson;
  /** true = 复用了盘上已有 blocks.map.json（不覆盖、不重问） */
  usedDiskBlocksMap: boolean;
  /** true = 本次显式忽略盘上旧映射、按当前规则版重新生成（forceRuleRemap） */
  ruleRemapApplied: boolean;
  /**
   * 盘上 blocks.map.json 为 LLM 提案（source=llm/mixed）时，规则打底 + LLM 覆盖
   * 实际生效的提案条数（含覆盖与补充）。0 = 本跑没消费 LLM 提案。
   */
  mergedLlmProposals: number;
  /** Stage 3 提案里被折回站内相对路径的本地投影地址条数（0 = 盘上提案没有死链） */
  projectedUrlsRewritten: number;
  /** Stage 3 合并结果里被升级成 linkType:"page" 的站内菜单链接条数（0 = 无命中） */
  navLinksUpgraded: number;
  /** P2 资产内联：成功内联进 draft 的同源静态资源条数（0 = 未内联） */
  assetsInlined: number;
  /** P2 资产内联：解析失败 / 非同源 / 超上限、原值保留的条数 */
  assetsFailed: number;
  artifactsWritten: string[];
}

// ───────────────────────── 采集页解析 ─────────────────────────

/** "slug@viewport" → Map<slug, viewports[]>（slug/viewports 均升序，确定性） */
export function groupCapturedPages(pages: string[]): Map<string, number[]> {
  const bySlug = new Map<string, number[]>();
  for (const key of pages) {
    const at = key.lastIndexOf("@");
    if (at <= 0) continue;
    const slug = key.slice(0, at);
    const vp = Number(key.slice(at + 1));
    if (!Number.isFinite(vp) || vp <= 0) continue;
    const arr = bySlug.get(slug) ?? [];
    arr.push(vp);
    bySlug.set(slug, arr);
  }
  for (const arr of bySlug.values()) arr.sort((a, b) => a - b);
  return new Map([...bySlug.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

function pickViewport(viewports: number[], prefer: number): number {
  if (viewports.includes(prefer)) return prefer;
  return viewports[viewports.length - 1] ?? prefer;
}

function parseJsonOrNull(text: string | null): unknown {
  if (text == null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 收集"区块 id → role"（含归并项残余子树），键为跨页命名空间形式 */
export function collectRoleMap(ir: SiteIR): Map<string, BlockRole> {
  const roles = new Map<string, BlockRole>();
  const walk = (viewSlug: string, b: IrBlock) => {
    roles.set(namespacedBlockId(viewSlug, b.id), b.role);
    for (const kid of b.children ?? []) walk(viewSlug, kid);
    for (const item of b.items ?? []) for (const rest of item.blocks ?? []) walk(viewSlug, rest);
  };
  for (const page of ir.pages) walk(page.viewSlug, page.root);
  return roles;
}

// ───────────────────────── 来源事实（M9 第三来源） ─────────────────────────

/** `{jobDir}/source.json` 的磁盘形状（Rust `start_capture` 落盘，字段与 json! 对齐） */
export interface SourceArtifactDisk {
  kind?: string;
  entryUrl?: string;
  localPath?: string;
  /** 用户显式选的参考网站目录（Rust resolve_source 写入）；旧作业没有该字段 */
  referenceDir?: string;
  /** 采集时真正起服务的部署根（SvelteKit/Vite 构建产物可能在内层） */
  deployRoot?: string;
  entryRel?: string;
  servedFrom?: string;
}

/** `source.json` 里能进 `SiteIR.source` 的事实字段 */
export interface IrSourceFacts {
  kind: IrSourceKind;
  entryUrl?: string;
  localPath?: string;
  referenceDir?: string;
  deployRoot?: string;
}

const IR_SOURCE_KINDS: IrSourceKind[] = ["url", "local-dir", "adopted-project"];

/**
 * 来源事实 → `SiteIR.source` 的前几个字段（纯函数，可单测）。
 *
 * 规则（宁缺勿假）：
 * - 文件缺 / JSON 坏 / kind 不在词表 ⇒ 回退 `url`（M9 之前的老作业与老产物零影响）；
 * - `localPath` / `referenceDir` / `deployRoot` 只在本地来源下带出，url 来源即便写了脏字段也不污染 IR；
 * - `referenceDir` 是用户显式选的参考网站目录，`localPath` 是采集时起服务的根，两者不能混成一个：
 *   SvelteKit/Vite/Next 构建产物常在内层目录，拿 localPath 当源站根就是给外部 Agent 指错路径；
 * - 老作业的 source.json 没有这两个字段 → 不带出，IR 与 M9 之前逐字一致（零回归）；
 * - `entryUrl` 优先取来源事实（本地来源 = loopback 投影地址，是"当时真实采了什么"的记录），
 *   缺省时由调用方回落到 dom.meta.url 的实测值。
 */
export function irSourceFromArtifact(
  raw: string | null,
  fallbackEntryUrl?: string,
): IrSourceFacts {
  const parsed = parseJsonOrNull(raw) as SourceArtifactDisk | null;
  const kind = IR_SOURCE_KINDS.includes(parsed?.kind as IrSourceKind)
    ? (parsed!.kind as IrSourceKind)
    : "url";
  const out: IrSourceFacts = { kind };
  const entry = typeof parsed?.entryUrl === "string" && parsed.entryUrl ? parsed.entryUrl : fallbackEntryUrl;
  if (entry) out.entryUrl = entry;
  if (kind !== "url") {
    if (typeof parsed?.localPath === "string" && parsed.localPath) out.localPath = parsed.localPath;
    if (typeof parsed?.referenceDir === "string" && parsed.referenceDir) out.referenceDir = parsed.referenceDir;
    if (typeof parsed?.deployRoot === "string" && parsed.deployRoot) out.deployRoot = parsed.deployRoot;
  }
  return out;
}

/** 读来源事实（缺文件/读失败一律当"没有"，交给 irSourceFromArtifact 回退） */
async function readSourceArtifact(io: PipelineIo): Promise<string | null> {
  try {
    return await io.readJobFile(SOURCE_ARTIFACT_REL);
  } catch {
    return null;
  }
}

/** 作业目录内的来源事实文件名（与 Rust commands.rs::write_source_artifact 同名） */
export const SOURCE_ARTIFACT_REL = "source.json";

// ───────────────────────── Stage 3 双源合并（规则打底 + LLM 覆盖） ─────────────────────────

/** mapping-hints.json 的文档形状（site_reverse.analyze_block 原样转给模型的提示） */
export interface MappingHintsDoc {
  version: typeof SITE_IR_VERSION;
  generatedBy: string;
  /** 每个 role 的推荐组件类型（已过注入的注册表过滤；空数组 = 注册表里没有该 role 的推荐件） */
  types: Record<string, string[]>;
  note: string;
}

/**
 * 生成映射提示文档：ROLE_HINT_TYPES（规则表事实）× 注入注册表过滤。
 * 不 import 注册表本体 —— 与管线同一注入思想，node 直渲 harness 与离线重放通用。
 */
export function buildMappingHints(spec: ComponentSpecSource): MappingHintsDoc {
  const types: Record<string, string[]> = {};
  for (const role of Object.keys(ROLE_HINT_TYPES) as (keyof typeof ROLE_HINT_TYPES)[]) {
    types[role] = ROLE_HINT_TYPES[role].filter((t) => spec.has(t));
  }
  return {
    version: SITE_IR_VERSION,
    generatedBy: "webcraft-reverse-pipeline-v1",
    types,
    note: "推荐 ≠ 白名单：权威闸门是 validateBlocksMap（type ∈ 注册表、config 键 ∈ configSchema，越界降级/丢弃并写入 report.md）。规则版提案是下限基线，LLM 只需改进 unknown/降级/低置信区块。",
  };
}

/** blocks.map.json 的磁盘形状（source 键由写入方标注；老文件可能缺省） */
interface BlocksMapDisk {
  version?: number;
  jobId?: string;
  source?: string;
  proposals: MappingProposal[];
}

/** 盘上 source 是否含 LLM 成分（缺/rules 之外的标注一律按含 LLM 处理不了 → 保守走磁盘原样） */
function diskSourceHasLlm(source: unknown): boolean {
  return source === "llm" || source === "mixed";
}

/**
 * 规则打底 + LLM 覆盖（纯函数，第二十一轮）：
 * - 基座 = 规则版提案（同区块 LLM 没提到的，规则承接不丢 —— "规则版即回归下限"）；
 * - 盘上提案按 blockId 覆盖同块（原位替换，不打乱顺序）；规则没覆盖的块 = 补充项，追加在尾部；
 * - 只读两侧入参、产出新对象；同输入两次调用逐字段一致（确定性重放前提）。
 * 注意：合并只发生在内存（供闸门与物化消费），**绝不回写覆盖模型的 blocks.map.json** ——
 * 那是模型的作者文件，改写它等于制造"第二份事实"。
 */
export function mergeLlmOntoRules(
  rules: { proposals: MappingProposal[] },
  disk: BlocksMapDisk,
): { map: { proposals: MappingProposal[] }; overwritten: number; appended: number } {
  const merged = rules.proposals.map((p) => ({ ...p }));
  const index = new Map<string, number>();
  merged.forEach((p, i) => index.set(p.blockId, i));
  let overwritten = 0;
  let appended = 0;
  for (const p of disk.proposals) {
    if (typeof p?.blockId !== "string" || !p.blockId) continue;
    const at = index.get(p.blockId);
    if (at !== undefined) {
      merged[at] = { ...p };
      overwritten++;
    } else {
      index.set(p.blockId, merged.length);
      merged.push({ ...p });
      appended++;
    }
  }
  return { map: { proposals: merged }, overwritten, appended };
}

// ───────────────────────── 管线主体 ─────────────────────────

export async function runDeterministicPipeline(
  input: PipelineRunInput,
  io: PipelineIo,
  deps: PipelineRunDeps,
): Promise<PipelineRunOutcome> {
  const nowSec = deps.now ?? (() => Math.floor(Date.now() / 1000));
  // 单次运行内时间戳快照一次（capturedAt 与场景 createdAt 同源 → 重放字节稳定）
  const runAt = nowSec();
  const prefer = input.preferViewport ?? PRIMARY_CAPTURE_VIEWPORT;

  // 1) 采集事实
  const captured = groupCapturedPages(await io.listCapturedPages());
  if (captured.size === 0) {
    throw new Error("WC_REVERSE_NO_CAPTURE: 作业没有任何采齐的页面，先执行采集（capture_start / 向导步骤①）");
  }

  // 2) 入口页判定（宁缺勿破：显式传入 > home > slug 序第一）
  const slugs = [...captured.keys()];
  const entryPageSlug =
    input.entryPageSlug && captured.has(input.entryPageSlug)
      ? input.entryPageSlug
      : captured.has("home")
        ? "home"
        : slugs[0];

  // 3) 逐页读采集 JSON
  const pages = [];
  const viewportsSeen = new Set<number>();
  let entryUrl: string | undefined;
  for (const slug of slugs) {
    const vp = pickViewport(captured.get(slug)!, prefer);
    if (vp !== prefer) {
      // 主视口样本缺失（A1/A2 采集闸已兜底，这里是最后防线）：诚实告警，
      // 不再静默退化 —— 该页组件坐标系来自次视口，物化进统一画布会有偏差。
      deps.log?.("WARN", "capture_primary_viewport_missing",
        `job=${input.jobId} page=${slug} 缺主视口 ${prefer} 样本，退化用 ${vp} 数据物化进统一画布（组件坐标可能有偏差）`);
    }
    viewportsSeen.add(vp);
    const paths = captureArtifactPathsRel(slug, vp);
    const domRaw = parseJsonOrNull(await io.readJobFile(paths.dom));
    if (!domRaw || typeof domRaw !== "object") {
      throw new Error(`WC_REVERSE_CAPTURE_BROKEN: ${paths.dom} 缺失或不可解析（对账用 capture_status）`);
    }
    const computedRaw = parseJsonOrNull(await io.readJobFile(paths.computed));
    const dom = domRaw as CapturedDomJson;
    if (slug === entryPageSlug && typeof dom?.meta?.url === "string") entryUrl = dom.meta.url;
    pages.push({
      pageSlug: slug,
      dom,
      computed: (computedRaw as CapturedComputedJson) ?? undefined,
    });
  }

  // 3b) 无样式采集防线（Stage 2 前置闸）：computed 全是 UA 默认值 = CSS 没随页加载
  //     （采集姿势错误，serve 不完整站点根），垃圾采集进管线 = 下游全白干。
  //     只产证据与判读痕，不抛错——产物结构层仍可用，拦截语义在 report RED 段 + ledger nextAction。
  const styleless = detectStylelessCapture(pages);
  if (styleless.verdict === "suspect") {
    const bad = styleless.pages.filter((e) => e.votes.length >= 2);
    deps.log?.("WARN", "capture_styleless",
      `job=${input.jobId} pages=${bad.map((e) => `${e.pageSlug}@${e.viewport}(${e.votes.join("+")})`).join(", ")} — 疑似源站 CSS 未随页加载（404），反推视觉不可信`);
  }

  // 4) Stage 2 结构化（纯函数）
  //    来源事实来自 {jobDir}/source.json（Rust 采集时落盘，M9 三来源共用同一记录点）；
  //    缺该文件 = M9 之前的老作业 → 按 url 回退，重放行为不变。
  const irSource = irSourceFromArtifact(await readSourceArtifact(io), entryUrl);
  const ir = buildSiteIr({
    jobId: input.jobId,
    source: {
      kind: irSource.kind,
      entryUrl: irSource.entryUrl,
      localPath: irSource.localPath,
      ...(irSource.referenceDir ? { referenceDir: irSource.referenceDir } : {}),
      ...(irSource.deployRoot ? { deployRoot: irSource.deployRoot } : {}),
      capturedAt: runAt,
      viewports: [...viewportsSeen].sort((a, b) => b - a),
      generator: "webcraft-reverse-pipeline-v1",
    },
    entryPageSlug,
    pages,
  });
  await io.writeJobFile("site.ir.json", JSON.stringify(ir, null, 2));

  // 4b) 映射提示产物（analyze_block 的饲料，注册表过滤后确定性落盘）
  const mappingHints = buildMappingHints(deps.spec);
  await io.writeJobFile("mapping-hints.json", JSON.stringify(mappingHints, null, 2));

  // 5) Stage 3 提案四态（默认三态逐字不变，第四态必须显式开启）：
  //    a. 盘上缺 → 规则版生成落盘；
  //    b. 盘上有且 source=rules/缺省 → 磁盘优先原样复用（不覆盖、不重问）；
  //    c. 盘上有且 source=llm/mixed → 规则打底 + LLM 按块覆盖（仅内存合并，不回写
  //       模型的作者文件；闸门与物化消费合并结果，越界提案由 validateBlocksMap 裁决）；
  //    d. forceRuleRemap=true → 忽略盘上旧提案，按当前规则版重生成。Mapper/采集内核
  //       升级后旧作业的旧映射不会自己失效，这是唯一的显式失效入口。规则档覆盖落盘
  //       （后续默认跑也吃新结果），LLM 作者档仍只内存生效、绝不回写。
  const forceRuleRemap = input.forceRuleRemap === true;
  let usedDiskBlocksMap = false;
  let mergedLlmProposals = 0;
  let blocksMapWritten = false;
  let blocksMap: unknown = null;
  const diskMapRaw = await io.readJobFile("blocks.map.json");
  const diskMap = parseJsonOrNull(diskMapRaw);
  const diskIsLlmAuthor = !!diskMap && isArrayProposals(diskMap)
    && diskSourceHasLlm((diskMap as BlocksMapDisk).source);
  if (forceRuleRemap) {
    blocksMap = { ...buildRuleBlocksMap(ir), source: "rules" };
    if (!diskIsLlmAuthor) {
      await io.writeJobFile("blocks.map.json", JSON.stringify(blocksMap, null, 2));
      blocksMapWritten = true;
    }
  } else if (diskMap && isArrayProposals(diskMap) && diskSourceHasLlm((diskMap as BlocksMapDisk).source)) {
    // LLM 作者档：规则打底 + LLM 按块覆盖（内存合并，不回写作者文件）。
    usedDiskBlocksMap = true;
    const merged = mergeLlmOntoRules(buildRuleBlocksMap(ir), diskMap as BlocksMapDisk);
    mergedLlmProposals = merged.overwritten + merged.appended;
    blocksMap = { version: SITE_IR_VERSION, jobId: input.jobId, source: "mixed", proposals: merged.map.proposals };
  } else {
    // 无盘档 / 纯 rules 档：一律按**当前 IR** 重生成落盘。
    // rules 档是 IR 的确定性函数 —— 续采后 IR 变了（新页进来），原样复用旧档会让
    // 续采页零提案 → 物化走出厂容器（5% 白底 × opacity 100）→ 发布页整页白屏
    // （实测 en-about 白屏根因）。重生成对旧页结果逐字节同源，只补新页提案。
    blocksMap = { ...buildRuleBlocksMap(ir), source: "rules" };
    await io.writeJobFile("blocks.map.json", JSON.stringify(blocksMap, null, 2));
    blocksMapWritten = true;
  }

  // 5b) 投影地址清洗：盘上 blocks.map.json 是 LLM / 外部 Agent 的作者文件，
  //     闸门只裁决「type + config 键」，不校验 URL 值。模型写下的 loopback 绝对地址
  //     会整块覆盖 Stage 2 已归一化的规则版提案（menuItems 尤其明显），服务一停全成死链。
  //     这里只清洗内存合并结果，绝不回写作者文件；溯源元数据（sourcePageUrl / siteMap.url）
  //     属于采集事实，保留原样。
  const projected = rewriteProjectedUrlsInBlocksMap(blocksMap as BlocksMap, captureOriginsOf(ir));
  blocksMap = projected.map;
  const projectedUrlsRewritten = projected.rewritten;

  // 5c) 站内菜单链接升级：把命中已知 siteMap 页（含未抓取 skipped）的 `linkType:"url"`
  //     菜单项升级成 `linkType:"page"`（href = `view_<slug>`）。与 5b 同口径——只动内存合并
  //     结果、绝不回写作者文件。规则版已直接产 page（mapLinkToMenuItem），这里主要补 LLM
  //     作者文件把同源站内链接写成 url 的情况，保证无论哪条路径产出的 navbar 都能触发两端
  //     渲染器的 route 高亮兜底（#47），而不会被 activeKey 钉死首页。
  const navUpgraded = upgradeInternalNavLinks(blocksMap as BlocksMap, ir);
  blocksMap = navUpgraded.map;
  const navLinksUpgraded = navUpgraded.upgraded;

  // 6) 闸门 + Stage 4 物化
  const validation = validateBlocksMap(blocksMap, deps.spec, collectRoleMap(ir), deps.events ?? null);
  const materialized = assembleSceneDraft(ir, validation, {
    defaults: deps.defaults,
    now: () => runAt,
    // 画布宽全站统一 = 主视口宽（1440）：各视图画布不再按各自采集视口漂移
    // （1440/768/390 混杂 → 编辑区画布忽宽忽窄）；高度仍按各视图内容实测。
    unifiedViewportWidth: prefer,
  });

  // 6b) 资产内联 pass（P2）：显式 resolver 优先；**缺省时自动从采集入口 URL 的 origin
  //      构造 loopback resolver**（makeLoopbackAssetResolver）。采集服务存活时把同源静态
  //      资源 fetch 成 data URI 写进 draft，产物自包含、编辑器预览与独立发布都不再破图。
  //      此前 App 流程（createPipelineDeps）与 headless harness 都没传 resolver，
  //      本 pass 从未生效 —— 产物 <img src="/源站路径"> 指向不存在的文件，整站破图。
  //      服务已停 / 解析失败 / 非同源 / 超上限 → 原值保留 + failed 计数，绝不抛错（零回归）。
  let assetsInlined = 0;
  let assetsFailed = 0;
  const assetResolver = deps.assetResolver ?? (entryUrl ? makeLoopbackAssetResolver(entryUrl) : null);
  if (assetResolver) {
    const r = await inlineReverseAssets(materialized.scene, assetResolver);
    assetsInlined = r.inlined;
    assetsFailed = r.failed;
  }

  await io.writeJobFile("scene.draft.json", JSON.stringify(materialized.scene, null, 2));

  // 刀 D：events=N = 落进 view.eventBindings 的交互条数（丢弃的逐条在 needs-review 里点名）
  const eventsLanded = materialized.report.views.reduce((n, v) => n + v.eventBindingCount, 0);
  const assetFacts = assetResolver ? { inlined: assetsInlined, failed: assetsFailed } : undefined;

  // 7) Stage 5 报告（无时间戳：同输入字节级同输出）
  const reportMd = renderReportMd(ir, validation, materialized.report, {
    mergedLlmProposals,
    styleless,
    assets: assetFacts,
  });
  await io.writeJobFile("report.md", reportMd);

  // 7b) Stage 5 结构化保真度账本：与 report.md 同源，但给 Agent 直接消费的 JSON。
  //     外部 Agent 不必再从 markdown 挖 needs-review / 丢键 / 无样式证据。
  const fidelity = renderFidelity(ir, validation, materialized.report, eventsLanded, {
    styleless,
    assets: assetFacts,
  });
  await io.writeJobFile("fidelity.json", JSON.stringify(fidelity, null, 2));

  // 8) LEDGER 推进（磁盘已至 handoff 段；落库由用户在向导确认）
  // 默认跑的 logLine 逐字不变（确定性重放的账本也是产物）；只在显式重映射时留痕。
  const remapTag = forceRuleRemap ? " remap=1" : "";
  // 无样式采集防线：疑似垃圾采集时改写 nextAction——先修采集姿势重采，别急着导入。
  const stylelessSuspect = styleless.verdict === "suspect";
  await io.ledgerWrite({
    stage: "handoff",
    status: "in_progress",
    nextAction: stylelessSuspect
      ? "⚠️ 采集疑似无样式（源站 CSS 未随页加载，详见 report.md RED 段）：先确认采集姿势（serve 完整站点根而非裸 pages）再重采；勿导入"
      : "用户在「我的网站 → 导入为可运维网站」确认落库（needs-review 见 report.md）",
    logLine: `deterministic pipeline: pages=${ir.pages.length} proposals=${validation.stats.total} accepted=${validation.stats.accepted} degraded=${validation.stats.degraded} llmMerged=${mergedLlmProposals} projectedUrls=${projectedUrlsRewritten} navUpgraded=${navLinksUpgraded} components=${materialized.report.totalComponents} needsReview=${materialized.report.needsReviewTotal} events=${eventsLanded} assets=${assetsInlined}/${assetsFailed}${remapTag}`,
  });

  // 刀 D · 日志痕（注入 = appendAiExecLog；未注入静默）：本轮新链在 debug.log/ai-exec.log 可判读
  deps.log?.("INFO", "pipeline_done",
    `job=${input.jobId} accepted=${validation.stats.accepted} degraded=${validation.stats.degraded} rejected=${validation.stats.rejected} components=${materialized.report.totalComponents} needsReview=${materialized.report.needsReviewTotal} eventsLanded=${eventsLanded} llmMerged=${mergedLlmProposals} projectedUrls=${projectedUrlsRewritten} navUpgraded=${navLinksUpgraded}${remapTag}`);
  // 刀 E（r229）· 组件丰富度判读痕：accepted 的 type 分布（"新词在反推里到底被用了几次"
  // 一行日志可判 —— 新件真机验收的主读数；通用实现，不为单件开口子）
  deps.log?.("INFO", "types_landed", `job=${input.jobId} ${tallyAcceptedTypes(validation.accepted)}`);

  return {
    ir,
    validation,
    scene: materialized.scene,
    report: materialized.report,
    reportMd,
    fidelity,
    usedDiskBlocksMap,
    ruleRemapApplied: forceRuleRemap,
    mergedLlmProposals,
    projectedUrlsRewritten,
    navLinksUpgraded,
    assetsInlined,
    assetsFailed,
    artifactsWritten: [
      "site.ir.json",
      "mapping-hints.json",
      // 按"是否真写了盘"记账，而不是按"是否复用了盘上文件"推断：
      // forceRuleRemap 撞上 LLM 作者档时内存重映射生效、但作者文件一字未动。
      ...(blocksMapWritten ? ["blocks.map.json"] : []),
      "scene.draft.json",
      "report.md",
      "fidelity.json",
    ],
  };
}

/** 判定磁盘 JSON 是否"像 blocks.map"（有 proposals 数组即认；残档走闸门逐条归类，不整档猜） */
function isArrayProposals(v: unknown): boolean {
  return Array.isArray((v as { proposals?: unknown })?.proposals);
}

/**
 * 刀 E（r229）· types_landed 判读行（纯函数可锁）：accepted 按落画布终型
 * componentType（非 requestedType —— 降级后落在哪个型才是画布事实）计数，
 * `type=count` 以**计数降序 + 同计数按型名字典序**稳定排列（日志可逐轮 diff）。
 */
export function tallyAcceptedTypes(accepted: ReadonlyArray<Pick<ValidatedProposal, "componentType">>): string {
  const counts = new Map<string, number>();
  for (const a of accepted) {
    counts.set(a.componentType, (counts.get(a.componentType) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
    .map(([t, n]) => `${t}=${n}`)
    .join(" ");
}

export { SITE_IR_VERSION };
