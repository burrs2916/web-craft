import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { registerLayoutComponents } from "../../editor/registerLayoutComponents";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { componentRegistry } from "../../editor/registryCore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import {
  parseCheckListItems,
  checkUlCss,
  checkRowCss,
  CHECK_COL_TRACK_CSS,
  CHECK_COL_GAP,
  CHECK_ROW_FONT_SIZE,
} from "../../editor/renderers/checkListShared";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";

/**
 * 刀 K（r235）· check-list 契约锁（内容站桥接第十一词）。
 * 病根回顾（对账表区块层顺位 12，r220 参考站实测 `.feature-list` 命中）：特性清单
 * 落 feature-grid/list 角色 ⇒ ul 被摊平成 text 碎片堆。本件对六层：注册在位 /
 * **顶层 schema 键集与 testimonial-wall 逐字同名等值**（band 族第九次复用 = 零新版式键
 * 的源码级判据）/ 条目键集封闭 = {text}（icon/mark/done/link 零立：字形是 text 的组成
 * 部分 —— 参考站 DOM 终态实证 `<li>✓ 智能终端</li>`）/ 枚举闭合 + defaultConfig⊆schema /
 * 渐变·链接·hover·动画·灯箱·datetime 零携带回潮锁 / 出码诚实（幽灵行丢弃、字形原文直出
 * 不加戏、ul/li 语义、转义、零 a/href、零 style）/ 三处同构单一事实源 / Mapper 并词
 * （feature-grid 二席 + list 三席 = 双件/四件并存判据；规则提案通道不动）+ 判读痕在位。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // list 件在此（并词零假型判据要真注册表）
  registerTableComponents(); // table 件在此（r233 教训重演：table 系独立注册面，漏挂则判据失真）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "cl1",
    type: "check-list",
    name: "check-list",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 420 }),
    layerId: "l1",
    zIndex: 0,
    locked: false,
    visible: true,
    config,
    children: [],
    parentId: null,
  };
}

function render(config: Record<string, unknown>): string {
  const fn = getCodegen("check-list");
  expect(fn, "缺少 check-list 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("check-list")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `check-list 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = () => ({ ...(def().defaultConfig ?? {}) } as Record<string, unknown>);
/** 判据先剥注释（r231 立的全局口径）：头注裁决文案点名"零携带"的拒收表述不算正文引用 */
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const itemFieldsOf = () => (fieldOf("items").itemFields ?? []) as Array<Record<string, any>>;
const optionsOf = (f: Record<string, any>) => (f.options ?? []).map((o: any) => o.value).sort();
const schemaKeysOf = (type: string) =>
  ((componentRegistry.get(type)?.configSchema ?? []) as unknown as Array<Record<string, any>>)
    .map((f) => f.key)
    .sort();

// ───────────────────────── 注册与契约 ─────────────────────────

describe("check-list：注册与契约逐字同名", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("check-list"), "check-list 未注册").toBeTruthy();
  });

  it("顶层 schema 键集与 testimonial-wall 逐字同名**等值**（band 族纯内容成员 = 零新版式键的源码级判据）", () => {
    const mine = schemaKeysOf("check-list");
    const ref = schemaKeysOf("testimonial-wall");
    expect(mine, "本件 schema 键集必须与 testimonial-wall 等值（v1 裁决零新键，撞了再连表开词）").toEqual(ref);
  });

  it("bgKind/align 值域与 testimonial-wall 逐字一致（枚举闭合，零第二套词汇）", () => {
    const ref = (componentRegistry.get("testimonial-wall")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
    for (const key of ["bgKind", "align"]) {
      expect(optionsOf(fieldOf(key)), `${key} 值域漂移`).toEqual(
        optionsOf(ref.find((f) => f.key === key)!),
      );
    }
    expect(optionsOf(fieldOf("bgKind"))).toEqual(["color", "none"]);
    expect(optionsOf(fieldOf("align"))).toEqual(["center", "left"]);
  });

  it("字号槽夹取 min/max 与 band 族逐字同尺（12–96 / 10–40）", () => {
    const ref = (componentRegistry.get("testimonial-wall")!.configSchema ?? []) as unknown as Array<Record<string, any>>;
    for (const key of ["titleFontSize", "leadFontSize"]) {
      expect(fieldOf(key).min).toBe(ref.find((f) => f.key === key)!.min);
      expect(fieldOf(key).max).toBe(ref.find((f) => f.key === key)!.max);
    }
  });

  it("itemFields 键集封闭 = {text}（字形/勾选态/链接/列键本刀不立，裁决见 shared 头注）", () => {
    expect(itemFieldsOf().map((f) => f.key).sort()).toEqual(["text"]);
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；items 缺省项 ⊆ itemFields 且非幽灵、零未定义键", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    for (const k of Object.keys(defaultsOf())) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    expect(Object.values(defaultsOf()).some((v) => v === undefined), "defaultConfig 不得混入 undefined 值键").toBe(false);
    const itemKeys = new Set(itemFieldsOf().map((f) => f.key));
    const items = defaultsOf().items as any[];
    expect(items.length, "缺省应带示例条目（所见即所得）").toBeGreaterThanOrEqual(3);
    for (const item of items) {
      for (const k of Object.keys(item)) expect(itemKeys.has(k), `items 缺省项键 ${k} 不在 itemFields`).toBe(true);
      expect(String(item.text ?? "").trim(), "缺省条目不得空 text（幽灵行会被丢弃）").not.toBe("");
    }
  });

  it("词表零携带：渐变/链接/勾选态/字形键/列键/hover/动画/灯箱/datetime 不出现（回潮锁，裁决见 shared 头注）", () => {
    const banned = /gradient|sticky|animat|marquee|count|rating|stars?|lightbox|zoom|aspect|column|gap|radius|track|link|href|icon|mark|done|checked|divider|target|time|date/i;
    const offenders = schemaOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(offenders, "顶层不该出现渐变/链接/列键/勾选态系键").toEqual([]);
    const itemOffenders = itemFieldsOf().map((f) => f.key).filter((k) => banned.test(k));
    expect(itemOffenders, "items 条目不该出现字形/勾选态/链接/列键").toEqual([]);
    for (const rel of [
      "../../editor/renderers/checkListShared.ts",
      "../../editor/renderers/CheckListRenderer.tsx",
      "../components/checkList.ts",
    ]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许携带渐变词表`).not.toMatch(/gradient(Enabled|From|To|Direction)/i);
      expect(src, `${rel} 不许携带动画词表（本件非 logo-marquee）`).not.toMatch(/@keyframes|animation-play|animation:/i);
      expect(src, `${rel} 不许 datetime 造假`).not.toMatch(/datetime\s*=|<time[\s>]/i);
      expect(src, `${rel} 不许自带第二套悬停词表（box-shadow 手写）`).not.toMatch(/box-shadow|boxShadow|:hover/);
      expect(src, `${rel} 不许造灯箱假壳`).not.toMatch(/dialog|<light|overlay/i);
      expect(src, `${rel} 不许携带链接契约（本件零携带裁决，撞了先改对账表再连本锁裁）`).not.toMatch(/href=|linkTarget|\blinks?\b/);
      expect(src, `${rel} 不许自带勾选态/表单词（done|checked = form-checkbox 地盘）`).not.toMatch(/\bdone\b|\bchecked\b|\bcheckbox\b/i);
      expect(src, `${rel} 不许自造前导字形（✓/✔/✅ 只能来自条目原文）`).not.toMatch(/[✓✔]/);
    }
    // codegen 零样式表（非动画件判据，stat/testimonial/gallery 同款）
    const codegenSrc = codeOnly(fs.readFileSync(path.resolve(__dirname, "../components/checkList.ts"), "utf8"));
    expect(codegenSrc, "本件零 hover/零动画 ⇒ codegen 不许出 <style>").not.toContain("<style");
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("check-list：发布出码诚实性", () => {
  it("空标题/空引导语 ⇒ 不出 <h2>/<p>（条目阵列不受误伤）", () => {
    const bare = render({ ...defaultsOf(), title: "", lead: "" });
    expect(bare).not.toContain("<h2");
    expect(bare).not.toContain("<p ");
    expect(bare).toContain("<ul"); // 有效条目仍在
  });

  it("items 解析不出 ⇒ 不画清单（宁缺勿假）：垃圾串/对象串/空串/空数组全零", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]"]) {
      const html = render({ ...defaultsOf(), items: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出清单`).not.toContain("<ul");
    }
  });

  it("空 text 条目丢弃（幽灵行防线）、有值条目保留；非对象条目丢弃（计数 = 行 CSS 全串）", () => {
    const html = render({
      ...defaultsOf(),
      title: "",
      lead: "",
      items: [
        { text: "   " },
        { text: "✓ 有值行" },
        null,
        42,
        "裸串",
      ],
    });
    expect(html).toContain("✓ 有值行");
    expect(html.split(`style="${checkRowCss()}"`).length - 1, "死条目不得占假行位").toBe(1);
  });

  it("前导字形 = text 组成部分原文直出：组件不自加第二枚（双字形互撞防线）", () => {
    const html = render({ ...defaultsOf(), title: "", lead: "", items: [{ text: "✓ 智能终端" }] });
    expect(html).toContain("✓ 智能终端");
    expect((html.match(/✓/g) || []).length, "组件不许自加字形（终态有什么画什么）").toBe(1);
  });

  it("语义出码：ul/li + list-style 复位（与目标站 .feature-list 同构）", () => {
    const html = render({ ...defaultsOf(), title: "", lead: "" });
    expect(html).toContain("<ul style=\"");
    expect(html).toContain("<li style=\"");
    expect(checkUlCss()).toContain("list-style:none");
    expect(checkUlCss()).toContain("margin:0");
    expect(checkUlCss()).toContain("padding:0");
  });

  it("零链接件：产物零 <a>/href；零 <style>；零 <script>", () => {
    const html = render({ ...defaultsOf() });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
    expect(html).not.toContain("<style>");
    expect(html).not.toContain("<script");
  });

  it("文字转义：尖括号不炸结构（title/lead/text 全量）", () => {
    const html = render({
      ...defaultsOf(),
      title: "<script>x</script>",
      lead: "<em>引导</em>",
      items: [{ text: "<b>&\"行" }],
    });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("<em>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;");
  });

  it("零 pageScripts 注入（静态清单零 JS）；常量单源直出（轨/行尺在码）", () => {
    const scripts: string[] = [];
    const liveCtx = { pageScripts: scripts, pageStyles: [] as string[] } as never;
    const fn = getCodegen("check-list")!;
    fn(comp({ ...defaultsOf() }), liveCtx);
    expect(scripts, "本件非动画件，不许注入运行时脚本").toHaveLength(0);
    const html = render({ ...defaultsOf() });
    expect(html).toContain(`grid-template-columns:${CHECK_COL_TRACK_CSS}`);
    expect(html).toContain(`gap:${CHECK_COL_GAP}px`);
    expect(html).toContain(`font-size:${CHECK_ROW_FONT_SIZE}px`);
    expect(checkRowCss()).toContain("text-align:left"); // 恒定排向裁决在码
    expect(checkRowCss()).toContain("var(--wc-border"); // 描边不铺底裁决在码
  });
});

// ───────────────────────── 纯函数裁决 ─────────────────────────

describe("check-list：解析裁决的纯函数判据", () => {
  it("数组 | JSON 串双形态同解（items 先例）；text trim；垃圾 ⇒ 空；空 text 丢弃", () => {
    const arr = [{ text: " ✓ 一行 " }];
    expect(parseCheckListItems(JSON.stringify(arr))).toEqual(parseCheckListItems(arr));
    expect(parseCheckListItems(arr)).toEqual([{ text: "✓ 一行" }]);
    expect(parseCheckListItems(undefined)).toEqual([]);
    expect(parseCheckListItems("{\"a\":1}")).toEqual([]);
    expect(parseCheckListItems("[1,\"x\",null]")).toEqual([]);
    expect(parseCheckListItems([{ text: "" }])).toEqual([]);
    expect(parseCheckListItems([{ text: "   " }])).toEqual([]);
  });

  it("内部换行保留（pre-wrap 原文口径）；前导字形字符不裁动", () => {
    const [one] = parseCheckListItems([{ text: "✓ 第一行\n第二行 "}]);
    expect(one.text).toBe("✓ 第一行\n第二行");
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("check-list：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import checkListShared（不许各自再算外观）", () => {
    for (const rel of ["../../editor/renderers/CheckListRenderer.tsx", "../components/checkList.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走条目/行外观单源`).toContain("checkListShared");
    }
  });

  it("codegen 直用 band 族外壳/内容层函数（零第二套 shell/inner，stat/marquee/testimonial/gallery 同款）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../components/checkList.ts"), "utf8");
    expect(src).toContain("bandShellCss");
    expect(src).toContain("bandInnerCss");
  });

  it("渲染器/codegen 零手写夹取数对与常量面值（尺只许在 shared/sectionBandShared）", () => {
    for (const rel of ["../../editor/renderers/CheckListRenderer.tsx", "../components/checkList.ts"]) {
      const src = codeOnly(fs.readFileSync(path.resolve(__dirname, rel), "utf8"));
      expect(src, `${rel} 不许自带第二把限宽尺`).not.toMatch(/320\s*,\s*3840|12\s*,\s*96/);
      expect(src, `${rel} 不许把轨道写成第二处字面量`).not.toMatch(/repeat\(\s*auto-fit/);
      expect(src, `${rel} 不许把行面尺写成第二处字面量`).not.toMatch(/"16px"|"20px"|\bminmax\(/);
    }
  });

  it("本件零可点语义 ⇒ 渲染器码面零 isEdit/pointerEvents（零链件判据，与携链件 gallery-grid 相反相）", () => {
    const src = codeOnly(fs.readFileSync(path.resolve(__dirname, "../../editor/renderers/CheckListRenderer.tsx"), "utf8"));
    expect(src, "零链件不许出现导航禁用分支（无链可禁 = 假装有链）").not.toMatch(/isEdit|pointerEvents/);
  });
});

// ───────────────────────── Mapper 并词 + 判读痕 ─────────────────────────

describe("check-list：Mapper 词表并白（拆墙的桥枕）+ 判读痕", () => {
  it("feature-grid 提示表并词在位：双件并存判据（feature-cards 首位不动 / check-list 二席 / list、container 相对位次不重排）", () => {
    expect(ROLE_HINT_TYPES["feature-grid"][0]).toBe("feature-cards");
    expect(ROLE_HINT_TYPES["feature-grid"][1]).toBe("check-list");
    expect(ROLE_HINT_TYPES["feature-grid"][2]).toBe("list");
    expect(ROLE_HINT_TYPES["feature-grid"][3]).toBe("container");
  });

  it("list 提示表并词在位：四件并存（裸 list 首位 / article-list-card 二位不动，check-list 三席，table 末位不动）", () => {
    expect(Array.from(ROLE_HINT_TYPES.list)).toEqual(["list", "article-list-card", "check-list", "table"]);
  });

  it("并词零假型：feature-grid/list 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const t of [...ROLE_HINT_TYPES["feature-grid"], ...ROLE_HINT_TYPES.list]) {
      expect(componentRegistry.get(t), `提示表含未注册型 ${t}`).toBeTruthy();
    }
  });

  it("其它角色不并 check-list（清单件不越界抢 hero/cta/footer/section/unknown/media/pricing/faq/gallery/steps/table/header/nav/form 的地盘）", () => {
    for (const role of ["hero", "cta", "footer", "section", "unknown", "media", "pricing", "faq", "gallery", "steps", "table", "header", "nav", "form"] as const) {
      expect(ROLE_HINT_TYPES[role], `${role} 不该出现 check-list`).not.toContain("check-list");
    }
  });

  it("规则提案通道焊点（刀 C 真机证据·biosphere-static values-grid）：feature-grid 落 feature-cards，形状不齐退化 list", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/mapper/roleRules.ts"), "utf8");
    // feature-grid 已独立成案：itemsToFeatureCards 主承接 + 形状不齐兜底
    expect(src).toMatch(/case "feature-grid":\s*\{/);
    expect(src).toMatch(/itemsToFeatureCards\(items\)/);
    expect(src).toMatch(/feature-cards-shape-unmet/);
    // pricing/list 退化档照旧（不随 feature-grid 焊点漂移）
    expect(src).toMatch(/case "pricing":\s*case "list":\s*default:/);
    expect(src).toMatch(/proposal\(\s*block,\s*"list",\s*\{\s*items: listItems,/);
  });

  it("判读痕通道在位：runPipeline 的 types_landed 行（check-list 真机落地的读数口）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/pipeline/runPipeline.ts"), "utf8");
    expect(src).toContain("types_landed");
    expect(src).toMatch(/deps\.log\?\.\("INFO",\s*"types_landed"/);
  });
});
