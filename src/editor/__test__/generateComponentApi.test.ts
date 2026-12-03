/**
 * editor/__test__/generateComponentApi.test.ts
 *
 * 「外部操控说明书」生成器（Phase 3 / Path A）的契约锁 + 落盘驱动。
 *
 * 默认模式（无 GEN_API）：只跑契约断言，不写任何文件——保证 `vitest run` 全绿且零副作用：
 *   ① 说明书结构完整（stats 自洽）；
 *   ② 序列化产物里**没有任何函数泄漏**（configSchema / 组件层都不能有 function）；
 *   ③ 组件定义里**没有 renderer 代码加载器**混入；
 *   ④ 动作词表覆盖真实 `CANVAS_OPS_ACTION_LIST` 的每一个动作（新增动作忘了补元数据 → 红）；
 *   ⑤ buildComponentApiSpec 是纯函数（同输入同输出，generatedAt 固定时字节级一致）；
 *   ⑥ Markdown 渲染覆盖所有组件类型。
 *
 * GEN_API=1 模式：把 component-api.json + COMPONENT_API.md 写到 <repo>/agent-api/。
 * 这是「落盘」的唯一切口——npm script `gen:api` 就是给它喂这个环境变量。
 */
import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  buildComponentApiSpec,
  renderApiSpecMarkdown,
  buildOpenApi,
  buildActionsManifest,
  buildComponentBrief,
  type ComponentApiSpec,
} from "../apiSpec";
import { CANVAS_OPS_ACTION_LIST, PLAN_FORBIDDEN } from "../../canvasops/executor";
import i18n from "../../core/i18n";

const GEN_API = process.env.GEN_API === "1";

async function loadRealRegistry(generatedAt = "FIXED-FOR-TEST"): Promise<ComponentApiSpec> {
  const { registerBuiltinComponents, componentRegistry } = await import("../../editor/registry");
  registerBuiltinComponents();
  return buildComponentApiSpec(componentRegistry.getAll(), { generatedAt });
}

/** 深度扫描任意 JSON 安全对象，若存在 function 值则抛错（带路径）。 */
function assertNoFunctions(value: unknown, path = "$"): void {
  if (typeof value === "function") {
    throw new Error(`发现函数泄漏于 ${path}（序列化产物必须纯 JSON 安全）`);
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertNoFunctions(v, `${path}[${i}]`));
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) assertNoFunctions(v, `${path}.${k}`);
  }
}

describe("外部操控说明书生成器", () => {
  it("说明书结构完整且 stats 自洽", async () => {
    const spec = await loadRealRegistry();
    expect(spec.stats.componentCount).toBeGreaterThan(100);
    expect(spec.components.length).toBe(spec.stats.componentCount);
    expect(spec.actions.length).toBeGreaterThan(40);
    expect(Object.keys(spec.fieldTypeDocs).length).toBe(spec.stats.fieldTypeCount);
    expect(spec.breakpoints.length).toBe(spec.stats.breakpointCount);
    // 分类数 ≠ 0
    expect(spec.stats.categoryCount).toBeGreaterThan(5);
  });

  it("序列化产物无任何函数泄漏、且无 renderer 代码加载器", async () => {
    const spec = await loadRealRegistry();
    assertNoFunctions(spec.components);
    // renderer 必须被剔除（含代码加载器）
    for (const c of spec.components) {
      expect((c as Record<string, unknown>).renderer, `${String(c.type)} 不应含 renderer`).toBeUndefined();
    }
    // configSchema 里也不能残留任何函数键
    for (const c of spec.components) {
      const schema = (c as Record<string, unknown>).configSchema as Record<string, unknown>[];
      for (const f of schema) {
        for (const fnKey of ["hidden", "diagnose", "dynamicOptions", "itemNormalize", "itemSerialize", "suggestionsOf", "onPickSuggestion", "legacyParse"]) {
          expect((f as Record<string, unknown>)[fnKey], `${String(c.type)}.${String(f.key)} 不应残留函数键 ${fnKey}`).toBeUndefined();
        }
      }
    }
  });

  it("Phase 9：hidden 函数被剥离，但 hasHiddenCondition 作为纯数据保留", async () => {
    const spec = await loadRealRegistry();
    let marked = 0;
    for (const c of spec.components) {
      const schema = (c as Record<string, unknown>).configSchema as Record<string, unknown>[];
      for (const f of schema) {
        expect(f.hidden, `${String(c.type)}.${String(f.key)} 不应泄漏 hidden 函数`).toBeUndefined();
        if (f.hasHiddenCondition === true) marked += 1;
        else expect(f.hasHiddenCondition).toBeUndefined();
      }
    }
    // 静态契约必须告诉黑盒 Agent「这个字段有条件」，否则它会写出 ok:true 却不生效的键。
    expect(marked, "条件字段标记丢失 → field_state 无从发现死角").toBeGreaterThan(100);
  });

  it("动作词表覆盖真实 canvas_ops 的每一个动作", async () => {
    const spec = await loadRealRegistry();
    const covered = new Set(spec.actions.map((a) => a.action));
    const missing = CANVAS_OPS_ACTION_LIST.filter((a) => !covered.has(a));
    expect(missing, `这些真实动作在 ACTION_META 里没有元数据（新增动作请补）：\n${missing.join("\n")}`).toEqual([]);
    // 反过来：ACTION_META 不应有多余的假动作
    const realSet = new Set<string>(CANVAS_OPS_ACTION_LIST);
    const extra = spec.actions.map((a) => a.action).filter((a) => !realSet.has(a));
    expect(extra, `ACTION_META 含有不存在于执行器的假动作：\n${extra.join("\n")}`).toEqual([]);
  });

  it("每个动作的 planForbidden 标志与执行器 PLAN_FORBIDDEN 完全一致", async () => {
    const spec = await loadRealRegistry();
    const map = new Map(spec.actions.map((a) => [a.action, a.planForbidden]));
    const mismatches: string[] = [];
    for (const a of CANVAS_OPS_ACTION_LIST) {
      const expected = PLAN_FORBIDDEN.has(a);
      if (map.get(a) !== expected) mismatches.push(`${a}: 说明书=${map.get(a)} 执行器=${expected}`);
    }
    expect(mismatches, `planForbidden 与执行器不一致：\n${mismatches.join("\n")}`).toEqual([]);
  });

  it("buildComponentApiSpec 是纯函数（同输入同输出）", async () => {
    const { registerBuiltinComponents, componentRegistry } = await import("../../editor/registry");
    registerBuiltinComponents();
    const a = buildComponentApiSpec(componentRegistry.getAll(), { generatedAt: "X" });
    const b = buildComponentApiSpec(componentRegistry.getAll(), { generatedAt: "X" });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it("Phase 9 P1：contractDigest 可辨识、不受生成时间影响、四件套同值", async () => {
    const a = await loadRealRegistry("T1");
    const b = await loadRealRegistry("T2");
    expect(a.meta.contractDigest).toMatch(/^fnv1a-[0-9a-f]{8}$/);
    // Two exports of the same contract must share one identity.
    expect(b.meta.contractDigest).toBe(a.meta.contractDigest);
    // Any semantic change must move it, otherwise drift stays invisible.
    const bumped = buildComponentApiSpec([], { generatedAt: "T1", specVersion: "9.9.9" });
    expect(bumped.meta.contractDigest).not.toBe(a.meta.contractDigest);
    // The same identity must reach every artifact a black-box agent can read.
    expect(buildActionsManifest(a).contractDigest).toBe(a.meta.contractDigest);
    expect((buildOpenApi(a) as Record<string, unknown>)["x-contract-digest"]).toBe(a.meta.contractDigest);
    expect(renderApiSpecMarkdown(a)).toContain(a.meta.contractDigest);
  });

  it("Markdown 手册覆盖所有组件类型", async () => {
    const spec = await loadRealRegistry();
    const md = renderApiSpecMarkdown(spec);
    for (const c of spec.components) {
      expect(md.includes(String((c as Record<string, unknown>).type)), `Markdown 漏了组件 ${(c as Record<string,unknown>).type}`).toBe(true);
    }
    // 关键章节齐全（与 renderApiSpecMarkdown 同源同参，随 GEN_LANG 语言变化）
    const sections = [
      i18n.t("editor:apiSpec.t_111"),
      i18n.t("editor:apiSpec.t_115", { p0: spec.stats.actionCount }),
      i18n.t("editor:apiSpec.t_129"),
      i18n.t("editor:apiSpec.t_133", { p0: spec.stats.fieldTypeCount }),
      i18n.t("editor:apiSpec.t_135", { p0: spec.stats.componentCount }),
    ];
    for (const h of sections) {
      expect(md.includes(h), `Markdown 缺章节 ${h}`).toBe(true);
    }
    // 递归展开全部嵌套层级（2026-11-21 契约锁）：此前只展开一层，site-footer 的
    // columns（列）→ links（行）两级 list-editor 的行级字段（含 fontWeight）在手册
    // 不可见 —— 外部 Agent 只能靠运行时探测，文档承诺落空。行级字段必须以 ↳ ↳ 前缀出现。
    const footerHeading = `#### ${i18n.t("editor:siteFooter.name_站点页脚_116")}`;
    const footerAt = md.indexOf(footerHeading);
    expect(footerAt, `Markdown 缺 site-footer 章节 ${footerHeading}`).toBeGreaterThan(-1);
    const footerTable = md.slice(footerAt);
    expect(footerTable).toContain("| ↳ ↳ text |");
    expect(footerTable).toContain("| ↳ ↳ fontWeight |");
    expect(footerTable).toContain("| ↳ ↳ link |");
    expect(footerTable).toContain("| ↳ fontWeight |");
  });

  it("OpenAPI 文档的 action 枚举与 x-agent-actions 双向覆盖动作词表", async () => {
    const spec = await loadRealRegistry();
    const openApi = buildOpenApi(spec) as Record<string, any>;
    const enumActions: string[] =
      openApi.components?.schemas?.CanvasOpsRequest?.properties?.action?.enum ?? [];
    expect(Array.isArray(enumActions) && enumActions.length).toBe(spec.actions.length);
    const missing = CANVAS_OPS_ACTION_LIST.filter((a) => !enumActions.includes(a));
    expect(missing, `OpenAPI action 枚举漏了：${missing.join(", ")}`).toEqual([]);
    // x-agent-actions 必须是字符串数组（每动作一项，外部工具按数组解析），
    // 且逐项等于动作词表 —— 顺序与 agent-api/actions.json 的 vocab（CAPABILITY_ORDER）一致。
    const catalog: unknown = openApi["x-agent-actions"];
    expect(Array.isArray(catalog), "x-agent-actions 必须是字符串数组").toBe(true);
    expect(catalog).toEqual([...CANVAS_OPS_ACTION_LIST]);
  });

  it("component-brief 是工作目录可消费的轻量组件事实，且与全量规范同源", async () => {
    const spec = await loadRealRegistry();
    const brief = buildComponentBrief(spec);
    expect(brief.schema).toBe("web-craft/component-brief@1");
    expect(brief.contractDigest).toBe(spec.meta.contractDigest);
    expect(brief.components).toHaveLength(spec.components.length);
    assertNoFunctions(brief);
    const byType = new Map(brief.components.map((c) => [String(c.type), c]));
    const linkButton = byType.get("link-button");
    expect(linkButton).toMatchObject({ type: "link-button", nestable: false });
    expect(linkButton?.writableConfigKeys).toContain("hoverEffect");
    expect(Object.keys((linkButton?.configFieldTypes as Record<string, string>) ?? {})).toEqual(
      expect.arrayContaining(["hoverBgColor", "hoverBorderColor", "hoverTextColor"]),
    );
    expect(linkButton?.knownLimitations).toEqual(
      expect.arrayContaining([expect.stringContaining("hoverBgColor")]),
    );
    const text = byType.get("text");
    expect(Object.keys((text?.configFieldTypes as Record<string, string>) ?? {})).toEqual(
      expect.arrayContaining(["paddingX", "paddingY", "segments"]),
    );
    expect(text?.knownLimitations).toEqual(expect.arrayContaining([expect.stringMatching(/富文本段|rich-text segment/)]));
    // 摘要必须保留「键名 → 类型」薄表：冷启动据此判断 number/string/数组怎么写。
    expect(Object.keys((linkButton?.configFieldTypes as Record<string, string>) ?? {})).toContain("hoverEffect");
    // 明确锁死重字段不进摘要：它们由在线 component_schema 给，带进来会让冷启动文件膨胀到接近全量。
    for (const c of brief.components) {
      expect(c).not.toHaveProperty("configFields");
      expect(c).not.toHaveProperty("defaultConfig");
      expect(c).not.toHaveProperty("nesting");
    }
    // nestedItemKeys（2026-11-21 补全）：list-editor 嵌套条目键的点分路径表 —— 冷启动
    // 唯一的行结构事实（40/169 组件带嵌套，此前行级键全盲）。site-footer 两级路径必须齐：
    const footer = byType.get("site-footer");
    const footerNested = (footer?.nestedItemKeys ?? {}) as Record<string, string[]>;
    expect(footerNested["columns"]).toEqual(
      expect.arrayContaining(["title", "icon", "iconSize", "fontSize", "fontWeight", "color", "links"]),
    );
    expect(footerNested["columns.links"]).toEqual(
      expect.arrayContaining(["text", "icon", "iconSize", "fontSize", "fontWeight", "color", "link", "linkType", "linkTarget", "sourceUrl"]),
    );
    // feature-cards / hero-band 先例同词汇（高频嵌套组件必须有行结构）
    const featureCards = byType.get("feature-cards");
    expect(((featureCards?.nestedItemKeys ?? {}) as Record<string, string[]>)["items"]).toEqual(
      expect.arrayContaining(["icon", "title", "desc", "link", "linkType", "linkTarget"]),
    );
    // 无嵌套的组件不带该键（字段留 null，不造空对象噪音）
    const noNested = byType.get("text");
    expect(noNested?.nestedItemKeys).toBeNull();
    // purpose 截断 160 → 400（2026-11-21）：site-footer 的层级样式引导段必须完整进 brief
    // （zh 标记【层级样式】@75 / en 标记 [Hierarchy]@258，均在 400 截断线内）
    expect(String(footer?.purpose)).toMatch(/【层级样式】|\[Hierarchy\]/);
    expect(String(footer?.purpose)).toContain("groupFontWeight");
    // 轻量摘要必须显著小于全量规范；否则工作目录契约会重新膨胀。
    expect(JSON.stringify(brief).length).toBeLessThan(JSON.stringify(spec).length / 2);

    // 2026-11-27 事件链接离线词表（先定义、再绑定）：触发源/动作必须与写侧闸门同源，
    // 不能再从组件定义的 events/actions 导旧名（click/dblclick），否则离线 Agent 绑了就被拒。
    expect(brief.eventLinks.scope).toMatch(/不跨网站|across sites/);
    expect(brief.eventLinks.triggerSources.find((s) => s.id === "interaction")?.defaultEvent).toBe("onClick");
    expect(brief.eventLinks.builtinActions.map((a) => a.name)).toEqual(
      expect.arrayContaining(["hide", "show", "navigate"]),
    );
    const textEvents = (byType.get("text")?.events as Array<{ name: string }>) ?? [];
    expect(textEvents.map((e) => e.name)).toContain("onClick");
    expect(textEvents.map((e) => e.name)).not.toContain("click");
  });

  it("buildActionsManifest 与 CANVAS_OPS_ACTION_LIST 双向一致（Rust build.rs 真相源）", async () => {
    const spec = await loadRealRegistry();
    const manifest = buildActionsManifest(spec);
    const set = new Set(manifest.actions.map((a) => a.action));
    const missing = CANVAS_OPS_ACTION_LIST.filter((a) => !set.has(a));
    expect(missing, `actions.json 漏了动作：${missing.join(", ")}`).toEqual([]);
    const realSet = new Set<string>(CANVAS_OPS_ACTION_LIST);
    const extra = manifest.actions.map((a) => a.action).filter((a) => !realSet.has(a));
    expect(extra, `actions.json 含假动作：${extra.join(", ")}`).toEqual([]);
    // planForbidden 与执行器一致（Rust 端也靠这份清单生成常量）
    const map = new Map(manifest.actions.map((a) => [a.action, a.planForbidden]));
    const mism: string[] = [];
    for (const a of CANVAS_OPS_ACTION_LIST) {
      if (map.get(a) !== PLAN_FORBIDDEN.has(a)) mism.push(a);
    }
    expect(mism, `actions.json 的 planForbidden 与执行器不一致：${mism.join(", ")}`).toEqual([]);
  });

  // ── 落盘（仅在 GEN_API=1 时跑） ──
  (GEN_API ? it : it.skip)("GEN_API=1：写 component-api.json + COMPONENT_API.md + component-brief.json", async () => {
    // On-disk contracts get a REAL timestamp: a black-box agent needs to know
    // when the files were produced. Tests keep the fixed value for determinism.
    const spec = await loadRealRegistry(new Date().toISOString());
    const md = renderApiSpecMarkdown(spec);
    const dir = resolve(process.cwd(), "agent-api");
    mkdirSync(dir, { recursive: true });
    const jsonPath = resolve(dir, "component-api.json");
    const mdPath = resolve(dir, "COMPONENT_API.md");
    // HTTP + MCP 桥接需要的派生产物：OpenAPI 文档 与 给 Rust build.rs 的动作清单（防漂移）
    const openApiPath = resolve(dir, "openapi.json");
    const actionsPath = resolve(dir, "actions.json");
    const briefPath = resolve(dir, "component-brief.json");
    const manifest = buildActionsManifest(spec);
    const openApi = buildOpenApi(spec);
    const brief = buildComponentBrief(spec);
    writeFileSync(jsonPath, JSON.stringify(spec, null, 2), "utf8");
    writeFileSync(mdPath, md, "utf8");
    writeFileSync(openApiPath, JSON.stringify(openApi, null, 2), "utf8");
    writeFileSync(actionsPath, JSON.stringify(manifest, null, 2), "utf8");
    writeFileSync(briefPath, JSON.stringify(brief, null, 2), "utf8");
    expect(existsSync(jsonPath)).toBe(true);
    expect(existsSync(mdPath)).toBe(true);
    expect(existsSync(openApiPath)).toBe(true);
    expect(existsSync(actionsPath)).toBe(true);
    expect(existsSync(briefPath)).toBe(true);
    // eslint-disable-next-line no-console
    console.log(`[gen:api] 已生成：\n  ${jsonPath}\n  ${mdPath}\n  ${openApiPath}\n  ${actionsPath}\n  ${briefPath}\n  组件 ${spec.stats.componentCount} · 动作 ${spec.stats.actionCount} · 字段类型 ${spec.stats.fieldTypeCount}`);
  });
});
