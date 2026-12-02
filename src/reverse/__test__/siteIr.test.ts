import { describe, expect, it } from "vitest";

import { groupRepeats, structuralFingerprint } from "../structure/repeats";
import { dedupeSlug, slugFromPathname } from "../structure/slug";
import { REVERSE_JOB_LAYOUT, reverseJobDir } from "../siteIr";
import type { IrBlock, IrContent, IrRect, IrProvenance } from "../siteIr";

// ───────────────────────── 测试工装 ─────────────────────────

const rect = (x = 0, y = 0, width = 100, height = 50): IrRect => ({ x, y, width, height });

const prov = (selector: string): IrProvenance => ({
  sourcePageUrl: "https://example.com/",
  sourceSelector: selector,
  sourceRect: rect(),
});

let seq = 0;
function block(partial: Partial<IrBlock> & { provenance?: IrProvenance } = {}): IrBlock {
  seq += 1;
  return {
    id: partial.id ?? `b${seq}`,
    role: partial.role ?? "unknown",
    tag: partial.tag ?? "div",
    provenance: partial.provenance ?? prov(`.root > :nth-child(${seq})`),
    content: partial.content ?? [],
    children: partial.children ?? [],
    ...(partial.style ? { style: partial.style } : {}),
    ...(partial.text !== undefined ? { text: partial.text } : {}),
  };
}

const text = (t: string): IrContent => ({ kind: "text", text: t });

/** 同构卡片：div.card > (img + h3 + p)，卡与卡之间只有文本不同 */
function card(label: string): IrBlock {
  return block({
    tag: "div",
    provenance: prov(`.pricing-grid > :nth-child(${label})`),
    children: [
      block({ tag: "img", content: [{ kind: "image", src: `a${label}.png` }] }),
      block({ tag: "h3", content: [text(`标题${label}`)] }),
      block({ tag: "p", content: [text(`描述${label}`)] }),
    ],
  });
}

// ───────────────────────── 结构指纹 ─────────────────────────

describe("structuralFingerprint", () => {
  it("同构兄弟文本不同 → 指纹相同（这是归并的证据而非差异）", () => {
    expect(structuralFingerprint(card("1"))).toBe(structuralFingerprint(card("2")));
  });

  it("标签 / 结构 / 内容类型不同 → 指纹不同", () => {
    expect(structuralFingerprint(block({ tag: "div" }))).not.toBe(
      structuralFingerprint(block({ tag: "span" })),
    );
    expect(structuralFingerprint(block({ children: [block({})] }))).not.toBe(
      structuralFingerprint(block({})),
    );
    expect(
      structuralFingerprint(block({ content: [text("x")] })),
    ).not.toBe(
      structuralFingerprint(block({ content: [{ kind: "image", src: "x.png" }] })),
    );
  });

  it("深层子树折叠：超过深度上限仍产生稳定指纹", () => {
    let deep = block({ tag: "leaf" });
    for (let i = 0; i < 12; i += 1) deep = block({ tag: "wrap", children: [deep] });
    let deep2 = block({ tag: "leaf" });
    for (let i = 0; i < 12; i += 1) deep2 = block({ tag: "wrap", children: [deep2] });
    expect(structuralFingerprint(deep)).toBe(structuralFingerprint(deep2));
  });
});

// ───────────────────────── 重复归并 ─────────────────────────

describe("groupRepeats", () => {
  it("≥3 连续同构兄弟 → 归并为一个带 items 的区块", () => {
    const { blocks, mergedGroups } = groupRepeats([card("1"), card("2"), card("3")]);
    expect(mergedGroups).toBe(1);
    expect(blocks).toHaveLength(1);
    const merged = blocks[0];
    expect(merged.items).toHaveLength(3);
    expect(merged.children).toHaveLength(0); // items 与 children 互斥
    expect(merged.content).toHaveLength(0);
    expect(merged.repeatOf?.count).toBe(3);
    // 每个 item 保留自己的源选择器（回流锚点）
    expect(merged.items?.[1].selector).toBe(".pricing-grid > :nth-child(2)");
    // item 内容 = 原卡片的子树文本还在
    const itemTexts = (merged.items?.[0].blocks ?? [])
      .flatMap((b) => b.content.filter((c) => c.kind === "text"))
      .map((c) => (c as { text: string }).text);
    expect(itemTexts).toContain("标题1");
  });

  it("2 个同构兄弟默认不归并；minRepeat=2 时归并", () => {
    const two = [card("1"), card("2")];
    expect(groupRepeats(two).blocks).toHaveLength(2);
    expect(groupRepeats(two, { minRepeat: 2 }).blocks).toHaveLength(1);
  });

  it("非同构兄弟与重复组混排：只折同构连续段", () => {
    const banner = block({ tag: "section", content: [text("我是横幅")] });
    const { blocks, mergedGroups } = groupRepeats([
      banner,
      card("1"),
      card("2"),
      card("3"),
      block({ tag: "footer", content: [text("页脚")] }),
    ]);
    expect(mergedGroups).toBe(1);
    expect(blocks).toHaveLength(3); // banner + 归并组 + footer
    expect(blocks[0].tag).toBe("section");
    expect(blocks[1].items).toHaveLength(3);
    expect(blocks[2].tag).toBe("footer");
  });

  it("自底向上：嵌套重复结构两层都能归并", () => {
    const sectionWithCards = (n: string) =>
      block({
        tag: "section",
        children: [card(`${n}a`), card(`${n}b`), card(`${n}c`)],
      });
    const { blocks, mergedGroups } = groupRepeats([
      sectionWithCards("X"),
      sectionWithCards("Y"),
      sectionWithCards("Z"),
    ]);
    expect(mergedGroups).toBe(4); // 内层 3 个 section 各归并一次三卡组 + 外层三 section 归并一次
    expect(blocks).toHaveLength(1);
    const outer = blocks[0];
    expect(outer.items).toHaveLength(3);
    // 外层 items 的每一项（原 section）其 blocks 里的卡片组也已被归并成 items
    const firstItem = outer.items?.[0];
    const innerGroup = firstItem?.blocks?.[0];
    expect(innerGroup?.items).toHaveLength(3);
  });

  it("不修改入参（纯函数）", () => {
    const cards = [card("1"), card("2"), card("3")];
    const snapshot = JSON.stringify(cards);
    groupRepeats(cards);
    expect(JSON.stringify(cards)).toBe(snapshot);
  });

  it("归并组继承首块的 role 与 provenance（区块切分阶段再判角色）", () => {
    const heroCards = [
      block({ role: "feature-grid", tag: "div", provenance: prov(".a > :nth-child(1)") }),
      block({ role: "feature-grid", tag: "div", provenance: prov(".a > :nth-child(2)") }),
      block({ role: "feature-grid", tag: "div", provenance: prov(".a > :nth-child(3)") }),
    ];
    const { blocks } = groupRepeats(heroCards);
    expect(blocks[0].role).toBe("feature-grid");
    expect(blocks[0].provenance.sourceSelector).toBe(".a > :nth-child(1)");
  });
});

// ───────────────────────── view slug ─────────────────────────

describe("slugFromPathname", () => {
  it("按诊断文档规则映射", () => {
    expect(slugFromPathname("/")).toBe("home");
    expect(slugFromPathname("")).toBe("home");
    expect(slugFromPathname("/pricing")).toBe("pricing");
    expect(slugFromPathname("/pricing/")).toBe("pricing");
    expect(slugFromPathname("/blog/hello-world")).toBe("blog-hello-world");
    expect(slugFromPathname("/Pricing.html")).toBe("pricing");
    expect(slugFromPathname("/a/b/c")).toBe("a-b-c");
  });

  it("剥 query / hash / 编码空格；大小写归一", () => {
    expect(slugFromPathname("/about?utm=1#team")).toBe("about");
    expect(slugFromPathname("/Hello%20World")).toBe("hello-world");
    expect(slugFromPathname("/Contact_Us")).toBe("contact-us");
  });

  it("纯非 ASCII 路径 → page-N 兜底；混合路径剔除中文字符", () => {
    expect(slugFromPathname("/首页")).toBe("page-1");
    expect(slugFromPathname("/产品/价格", 7)).toBe("page-7");
    expect(slugFromPathname("/a中文b")).toBe("ab");
  });

  it("脏输入不抛异常", () => {
    expect(() => slugFromPathname("%%%")).not.toThrow();
    expect(slugFromPathname("///")).toBe("home");
  });
});

describe("dedupeSlug", () => {
  it("撞名追加序号并写回 taken", () => {
    const taken = new Set<string>(["pricing"]);
    expect(dedupeSlug("pricing", taken)).toBe("pricing-2");
    expect(dedupeSlug("pricing", taken)).toBe("pricing-3");
    expect(dedupeSlug("about", taken)).toBe("about");
    expect(taken.has("about")).toBe(true);
  });
});

// ───────────────────────── 作业目录约定 ─────────────────────────

describe("作业目录约定", () => {
  it("LEDGER 与产物路径拼接稳定", () => {
    expect(reverseJobDir("job123")).toBe(".webcraft/reverse/job123");
    expect(REVERSE_JOB_LAYOUT.ledger).toBe("LEDGER.md");
    expect(REVERSE_JOB_LAYOUT.siteIr).toBe("site.ir.json");
  });
});
