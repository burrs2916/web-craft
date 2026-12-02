/**
 * 回归对照编排（M12 · 作业目录文件面）
 *
 * 读两个作业的 site.ir.json（基线 + 回归采集）→ diffSiteIr（纯函数内核）
 * → 产物只写回归作业目录：regression.json（机器事实源，完整不截断）
 * + regression.md（人读报告）。不碰画布/数据库/基线作业。
 *
 * IO 全部注入（真机 = createJobIo 走 Tauri 命令；测试 = 内存 Map），
 * 与 runPipeline 同一套"可进 node 直渲 harness、可离线重放"的纪律。
 */
import type { SiteIR } from "../siteIr";
import { SITE_IR_VERSION } from "../siteIr";
import { diffSiteIr, renderRegressionMd, type IrRegression } from "../structure/diffIr";

export const REGRESSION_JSON_REL = "regression.json";
export const REGRESSION_MD_REL = "regression.md";

export interface RegressionDeps {
  /** 基线作业 site.ir.json 文本（缺文件返回 null） */
  readBaselineIr(): Promise<string | null>;
  /** 回归作业 site.ir.json 文本（缺文件返回 null） */
  readCurrentIr(): Promise<string | null>;
  /** 写回归作业目录（只会被以两个 regression 相对路径调用） */
  write(rel: string, content: string): Promise<void>;
}

/** 解析 + 形状校验：坏 JSON / 非 IR 形状明确报错，绝不带病 diff */
export function parseSiteIrForDiff(text: string, label: string): SiteIR {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(`WC_REVERSE_IR_PARSE: ${label} 的 site.ir.json 不是合法 JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  const ir = parsed as SiteIR;
  if (!ir || typeof ir !== "object" || !Array.isArray(ir.pages) || !ir.source) {
    throw new Error(`WC_REVERSE_IR_PARSE: ${label} 的 site.ir.json 形状不对（缺 pages/source）`);
  }
  if (typeof ir.version === "number" && ir.version > SITE_IR_VERSION) {
    throw new Error(`WC_REVERSE_IR_VERSION: ${label} 的 IR 版本 ${ir.version} 高于本工具支持的 ${SITE_IR_VERSION}，先升级再对照`);
  }
  return ir;
}

/**
 * 跑一次回归对照并落产物。返回 diff 结果（调用方拿去写 LEDGER / 回给模型）。
 * 错误语义与工具面对齐：缺 IR = WC_REVERSE_NO_IR（区分基线/回归侧），供 AI 明确自纠。
 */
export async function runRegressionFiles(deps: RegressionDeps): Promise<IrRegression> {
  const bRaw = await deps.readBaselineIr();
  if (bRaw == null) {
    throw new Error("WC_REVERSE_NO_IR: 基线作业没有 site.ir.json——基线应是至少跑过一次确定性管线（emit_scene）的作业");
  }
  const cRaw = await deps.readCurrentIr();
  if (cRaw == null) {
    throw new Error("WC_REVERSE_NO_IR: 回归作业没有 site.ir.json——先按基线 source.json 的同一来源 capture_start 采齐并 emit_scene，再来对照");
  }
  const baseline = parseSiteIrForDiff(bRaw, "基线作业");
  const current = parseSiteIrForDiff(cRaw, "回归作业");
  const reg = diffSiteIr(baseline, current);
  await deps.write(REGRESSION_JSON_REL, JSON.stringify(reg, null, 2));
  await deps.write(REGRESSION_MD_REL, renderRegressionMd(reg));
  return reg;
}
