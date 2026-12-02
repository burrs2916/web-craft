import { describe, it, expect, beforeAll } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { initBuiltinCodegens, getCodegen } from "../components";
import { registerBasicComponents } from "../../editor/registerBasicComponents";
import { registerLayoutComponents } from "../../editor/registerLayoutComponents";
import { componentRegistry } from "../../editor/registryCore";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";
import {
  parseFooterColumns,
  parseFooterColumnsFromConfig,
  flattenFooterRows,
  resolveSiteFooterLook,
  resolveFooterReveal,
  resolveFooterPeek,
  footerPeekLayerCss,
  footerPeekLayerStyle,
  isStickyFooter,
  FOOTER_COLUMN_LIMIT,
  FOOTER_LINK_ITEM_LIMIT,
  FOOTER_COL_TRACK_CSS,
  FOOTER_HOVER_PEEK,
} from "../../editor/renderers/siteFooterShared";
import { componentWrapperStyle } from "../layout";
import { computeContentBottom } from "../../editor/utils/contentBounds";
import { ROLE_HINT_TYPES } from "../../reverse/mapper/roleRules";
import { tallyAcceptedTypes } from "../../reverse/pipeline/runPipeline";

/**
 * 刀 E（r229）· site-footer 契约锁（内容站桥接第五词）。
 * 2026-11-20 底层重构：链接区从「扁平 links（group 聚合）」升级为**列×行嵌套 columns**
 * （用户拍板的行×列形态）：columns [{ title, links: [{ text, link, linkType,
 * linkTarget, sourceUrl }] }]。旧扁平 links 由 parseFooterColumnsFromConfig 读取时
 * 自动迁移（列 = group 首现聚合），产物与旧渲染逐字节等价 —— 历史场景零操作升级。
 * 本件对五层：注册在位 / 契约（列 itemFields = title + 嵌套 links）/ 枚举闭合 +
 * defaultConfig⊆schema + 渐变与 hover 词表零携带 / 出码诚实性 / 三处同构单一事实源
 * （siteFooterShared + resolveBandLook 版式复用）/ Mapper 并词 + 判读痕在位。
 */

initBuiltinCodegens();
beforeAll(() => {
  registerBasicComponents();
  registerLayoutComponents(); // footer 提示表含 container/text/list（闸门同源过滤需要真注册表）
});

const ctx = { pageScripts: [] as string[], pageStyles: [] as string[] } as never;

function comp(config: Record<string, unknown>): SceneComponent {
  return {
    id: "sf1",
    type: "site-footer",
    name: "site-footer",
    transform: createDefaultTransform({ x: 0, y: 0, width: 1440, height: 320 }),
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
  const fn = getCodegen("site-footer");
  expect(fn, "缺少 site-footer 的 codegen").toBeTruthy();
  return fn!(comp(config), ctx) ?? "";
}

const def = () => componentRegistry.get("site-footer")!;
const schemaOf = () => def().configSchema ?? [];
const fieldOf = (key: string) => {
  const f = schemaOf().find((x) => x.key === key);
  expect(f, `site-footer 缺字段 ${key}`).toBeTruthy();
  return f! as unknown as Record<string, any>;
};
const defaultsOf = () => ({ ...(def().defaultConfig ?? {}) } as Record<string, unknown>);
/** columns 字段的外层 itemFields（列级：title + 嵌套 links） */
const columnFieldsOf = () => (fieldOf("columns").itemFields ?? []) as Array<Record<string, any>>;
/** columns.links 嵌套字段（行级：text/link/…） */
const rowFieldsOf = () => {
  const linksField = columnFieldsOf().find((f) => f.key === "links");
  expect(linksField, "columns.itemFields 缺嵌套 links").toBeTruthy();
  expect(linksField!.type, "links 必须是嵌套 list-editor（行×列两级编辑）").toBe("list-editor");
  return (linksField!.itemFields ?? []) as Array<Record<string, any>>;
};

// ───────────────────────── 注册与契约 ─────────────────────────

describe("site-footer：注册与契约（列×行嵌套形态）", () => {
  it("注册在位（三处同构的前提）", () => {
    expect(componentRegistry.get("site-footer"), "site-footer 未注册").toBeTruthy();
  });

  it("columns 列级字段 = title + icon + 嵌套 links；行级携带 icon/link/linkTarget —— 与 image / hero-band ctaItems / feature-cards items 先例同词汇", () => {
    const colKeys = columnFieldsOf().map((f) => f.key);
    expect(colKeys).toEqual(["title", "icon", "iconSize", "fontSize", "fontWeight", "color", "links"]); // 列级七键：标题 + 图标 + 图标尺寸 + 字号 + 字重 + 颜色 + 链接行
    const colIcon = columnFieldsOf().find((f) => f.key === "icon")!;
    expect(colIcon.type, "列图标必须是 icon-picker（编辑器先例同款）").toBe("icon-picker");
    const rowKeys = rowFieldsOf().map((f) => f.key);
    expect(rowKeys).toContain("icon");
    expect(rowKeys).toContain("iconSize"); // 图标尺寸逐行可调（0 = 跟随组件级）
    expect(rowKeys).toContain("fontSize"); // 行级样式三件套：字号/字重/颜色（与列级同词汇）
    expect(rowKeys).toContain("fontWeight");
    expect(rowKeys).toContain("color");
    const rowIcon = rowFieldsOf().find((f) => f.key === "icon")!;
    expect(rowIcon.type, "行图标必须是 icon-picker（编辑器先例同款）").toBe("icon-picker");
    expect(rowKeys).toContain("text");
    expect(rowKeys).toContain("link");
    expect(rowKeys).toContain("linkType");
    expect(rowKeys).toContain("linkTarget");
    expect(rowKeys).not.toContain("group"); // 列语义已由 title 承载，行内禁再带 group（归属分叉源）
    const linkTarget = rowFieldsOf().find((f) => f.key === "linkTarget")!;
    expect((linkTarget.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
    for (const [type, fieldKey] of [
      ["image", "linkTarget"],
      ["hero-band", "ctaItems"],
      ["feature-cards", "items"],
    ] as const) {
      const f = (componentRegistry.get(type)!.configSchema ?? []).find(
        (x) => x.key === fieldKey,
      ) as unknown as Record<string, any>;
      expect(f, `${type}.${fieldKey} 先例失踪`).toBeTruthy();
      if (fieldKey === "linkTarget") {
        expect((f.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
      } else {
        const itemKeys = (f.itemFields ?? []).map((x: any) => x.key);
        expect(itemKeys, `${type} 条目缺 link`).toContain("link");
        expect(itemKeys, `${type} 条目缺 linkTarget`).toContain("linkTarget");
      }
    }
  });

  it("本件不携渐变键也不携 hover 键 —— 渐变唯一语境在标题渐变字；lift/glow 是卡钮词表，文字链不硬塞（回潮锁）", () => {
    const offenders = schemaOf()
      .map((f) => f.key)
      .filter((k) => /gradient|hover/i.test(k));
    expect(offenders, "site-footer 不该出现 gradient/hover 系键").toEqual([]);
    const rowOffenders = rowFieldsOf()
      .map((f) => f.key)
      .filter((k) => /gradient|hover/i.test(k));
    expect(rowOffenders, "链接行不该出现 gradient/hover 键").toEqual([]);
  });

  it("枚举闭合：bgKind / align / linkTarget 值域 = 词表真源，无自由输入", () => {
    expect((fieldOf("bgKind").options ?? []).map((o: any) => o.value).sort()).toEqual([
      "color",
      "none",
    ]);
    expect((fieldOf("align").options ?? []).map((o: any) => o.value).sort()).toEqual([
      "center",
      "left",
    ]);
    const linkTarget = rowFieldsOf().find((f) => f.key === "linkTarget")!;
    expect((linkTarget.options ?? []).map((o: any) => o.value).sort()).toEqual(["_blank", "_self"]);
  });

  it("defaultConfig ⊆ schema（闸门 config∈schema 的前提）；columns 缺省 = 嵌套列×行示例，行键 ⊆ 行 itemFields", () => {
    const keys = new Set(schemaOf().map((f) => f.key));
    for (const k of Object.keys(defaultsOf())) expect(keys.has(k), `defaultConfig.${k} 不在 schema`).toBe(true);
    const cols = defaultsOf().columns as Array<Record<string, unknown>>;
    expect(cols.length, "缺省应带示例列（所见即所得）").toBeGreaterThan(0);
    expect(cols.length, "缺省列数 ≤ FOOTER_COLUMN_LIMIT").toBeLessThanOrEqual(FOOTER_COLUMN_LIMIT);
    const rowKeys = new Set(rowFieldsOf().map((f) => f.key));
    for (const col of cols) {
      expect(col.title, "示例列应有列标题").toBeTruthy();
      const links = (col.links ?? []) as Array<Record<string, unknown>>;
      expect(links.length, "示例列应带链接行").toBeGreaterThan(0);
      for (const row of links) {
        for (const k of Object.keys(row)) expect(rowKeys.has(k), `links 缺省行键 ${k} 不在行 itemFields`).toBe(true);
        expect(["_self", "_blank"]).toContain(row.linkTarget);
      }
    }
  });

  it("列数/行数上限常量在位（FOOTER_COLUMN_LIMIT=8、FOOTER_LINK_ITEM_LIMIT=24），schema maxItems 引用同一真源", () => {
    expect(FOOTER_COLUMN_LIMIT).toBe(8);
    expect(FOOTER_LINK_ITEM_LIMIT).toBe(24);
    expect(fieldOf("columns").maxItems).toBe(FOOTER_COLUMN_LIMIT);
    const linksField = columnFieldsOf().find((f) => f.key === "links")!;
    expect(linksField.maxItems).toBe(FOOTER_LINK_ITEM_LIMIT);
  });
});

// ───────────────────────── 出码诚实性 ─────────────────────────

describe("site-footer：发布出码诚实性（columns 形态）", () => {
  it("有链 ⇒ <a href>；新窗口带 target+rel=noopener（安全词不许省）", () => {
    const html = render({
      ...defaultsOf(),
      columns: [{ title: "公司", links: [{ text: "关于", link: "/about", linkTarget: "_blank" }] }],
    });
    expect(html).toContain('href="/about"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain("noopener noreferrer");
  });

  it("无链 ⇒ 诚实 <span>，绝不造假 href", () => {
    const html = render({
      ...defaultsOf(),
      columns: [{ title: "资源", links: [{ text: "电话", link: "", linkTarget: "_self" }] }],
    });
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("href=");
    expect(html).toContain("电话");
  });

  it("columns 解析不出 ⇒ 不画链接区（宁缺勿假）：垃圾串/非数组/空列全零", () => {
    for (const bad of ["not-json", "{\"a\":1}", "", "[]"]) {
      const html = render({ ...defaultsOf(), columns: bad });
      expect(html, `输入 ${JSON.stringify(bad)} 不该造出链接区`).not.toContain("display:grid");
    }
    for (const bad of [{ title: "x", links: [{ text: "  ", link: "/x" }] }, null, 42]) {
      const html = render({ ...defaultsOf(), columns: [bad] });
      expect(html, `列 ${JSON.stringify(bad)} 不该造出链接`).not.toContain("display:grid");
    }
  });

  it("空 text 行丢弃、有 text 行保留（幽灵链接防线）；越界 linkTarget 落 _self", () => {
    const html = render({
      ...defaultsOf(),
      columns: [
        { title: "有题", links: [{ text: "", link: "/x", linkTarget: "_self" }, { text: "活着", link: "/y", linkTarget: "_top" }] },
      ],
    });
    expect(html).toContain("有题"); // 列还在（空 text 行丢行不丢列）
    expect(html).toContain("活着");
    expect(html).not.toContain('target="_top"'); // 越界值不照抄
    expect((html.match(/<a /g) ?? []).length).toBe(1);
    expect(html.match(/<a [^>]*>/g)![0]).not.toContain("target="); // _top 落回 _self ⇒ 无 target
  });

  it("brand/copyright/列标题 空槽 ⇒ 不出标签", () => {
    const bare = render({
      ...defaultsOf(),
      brand: "",
      copyright: "",
      columns: [{ title: "", links: [{ text: "裸链", link: "", linkTarget: "_self" }] }],
    });
    expect(bare).not.toContain("站点品牌");
    expect(bare).not.toContain("保留所有权利");
    expect(bare).toContain("裸链");
    // 空 title ⇒ 无题列：不出列标题字号（13px/700 的列头 div 不造）
    expect(bare).not.toContain("font-weight:700");
  });

  it("文字转义：尖括号不炸结构", () => {
    const html = render({
      ...defaultsOf(),
      brand: "<script>x</script>",
      columns: [{ title: "a<b", links: [{ text: "</div>", link: "", linkTarget: "_self" }] }],
    });
    expect(html).not.toContain("<script>x");
    expect(html).not.toContain("a<b");
  });

  it("色带留空 ⇒ 令牌回落；bgKind=none ⇒ transparent；topBorderWidth=0 ⇒ 不画顶线", () => {
    const html = render({ ...defaultsOf(), bgColor: "", topBorderColor: "" });
    expect(html).toContain("background:var(--wc-surface, #1c2128)");
    expect(html).toContain("border-top:1px solid var(--wc-border, rgba(255,255,255,0.14))");
    const noBg = render({ ...defaultsOf(), bgKind: "none" });
    expect(noBg).toContain("background:transparent");
    const noLine = render({ ...defaultsOf(), topBorderWidth: 0 });
    expect(noLine).not.toContain("border-top");
  });

  it("零 hover 词汇 ⇒ 出码绝不带 <style>（词表没立就不造第二套）", () => {
    const html = render({ ...defaultsOf() });
    expect(html).not.toContain("<style>");
  });

  // ── 图标（2026-11-20）：列头 icon + 行 icon 可选，renderMenuIcon 单源 ──

  it("行 icon：material 图标内联 SVG（fill:currentColor 随文字色），无 icon 行产物与历史逐字节一致", () => {
    const withIcon = render({
      ...defaultsOf(),
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", icon: "material:dashboard", linkTarget: "_self" }] }],
    });
    expect(withIcon).toContain("viewBox=\"0 0 24 24\"");
    expect(withIcon).toContain("fill:currentColor");
    // 行容器升级为图文 flex（<a> 内含图标节点 + 文字）
    expect(withIcon).toMatch(/<a href="\/a"[^>]*style="[^"]*display:inline-flex;align-items:center;gap:4px"/);
    expect(withIcon).toContain("<svg");
    // 无 icon 行：不出图标节点、不出行级 flex（历史形态逐字节）
    const plain = render({
      ...defaultsOf(),
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(plain).not.toContain("fill:currentColor");
    expect(plain).toContain('href="/a" style="font-size:13px;line-height:1.6;color:');
    expect(plain).not.toContain("display:inline-flex;align-items:center;gap:4px");
  });

  it("列头 icon：图标在列标题前，无 icon 列头与历史逐字节一致；title 空但列头有图标 ⇒ 仍画列头行", () => {
    const withIcon = render({
      ...defaultsOf(),
      columns: [{ title: "资源", icon: "material:folder", links: [{ text: "文档", link: "/d", linkTarget: "_self" }] }],
    });
    expect(withIcon).toContain("viewBox=\"0 0 24 24\"");
    // 列头行带 icon flex（图文间距 FOOTER_ICON_GAP）
    expect(withIcon).toContain("display:inline-flex;align-items:center;gap:4px");
    // title 空但列头图标在位 ⇒ 列头行不消失（图标本身是内容）
    const iconOnlyHead = render({
      ...defaultsOf(),
      columns: [{ title: "", icon: "material:folder", links: [{ text: "文档", link: "/d", linkTarget: "_self" }] }],
    });
    expect(iconOnlyHead).toContain("viewBox=\"0 0 24 24\"");
    // 双双为空 ⇒ 与历史产物逐字节（无 icon flex 片段）
    const bare = render({
      ...defaultsOf(),
      columns: [{ title: "资源", icon: "", links: [{ text: "文档", link: "/d", linkTarget: "_self" }] }],
    });
    expect(bare).not.toContain("fill:currentColor");
    expect(bare).not.toContain("display:inline-flex;align-items:center;gap:4px");
  });

  it("列头样式属性化：groupFontSize/groupColor 覆盖生效；缺省与历史产物逐字节等价（列=分类/行=子项的层级区分）", () => {
    // 覆盖：列头字号/颜色变，行字号不变 —— 层级区分只作用列头
    const styled = render({
      ...defaultsOf(),
      groupFontSize: 18,
      groupColor: "#ff8800",
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(styled).toContain("font-size:18px;font-weight:700");
    expect(styled).toContain("color:#ff8800");
    expect(styled).toContain("font-size:13px;line-height:1.6"); // 行恒 13px
    // 缺省（13/空）：列头与历史产物逐字节一致 —— groupFontSize 落 13、颜色落令牌
    const bare = render({
      ...defaultsOf(),
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    const legacy = render({
      ...defaultsOf(),
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
      groupFontSize: 13,
      groupColor: "",
    });
    expect(legacy).toBe(bare);
    expect(bare).toContain("font-size:13px;font-weight:700;line-height:1.4");
  });

  it("列级/行级样式继承链：条目 fontSize/color 覆盖组件级，0/空 = 继承（列=分类、行=子项逐条可调）", () => {
    const html = render({
      ...defaultsOf(),
      columns: [
        {
          title: "产品", fontSize: 18, color: "#ff8800",
          links: [
            { text: "概览", link: "/a", linkTarget: "_self", fontSize: 15, color: "#3366ff" },
            { text: "定价", link: "/b", linkTarget: "_self" }, // 无样式键 = 全继承
          ],
        },
        { title: "资源", links: [{ text: "文档", link: "/d", linkTarget: "_self" }] }, // 列级无样式 = 继承组件级
      ],
    });
    // 列头「产品」= 列级覆盖（18/#ff8800）；列头「资源」= 组件级缺省（13/令牌）
    expect(html).toContain("font-size:18px;font-weight:700;line-height:1.4;color:#ff8800");
    expect(html).toContain("font-size:13px;font-weight:700;line-height:1.4");
    // 行「概览」= 行级覆盖；行「定价」「文档」= 默认 13/muted
    expect(html).toContain("font-size:15px;line-height:1.6;color:#3366ff");
    expect(html).toContain("font-size:13px;line-height:1.6;color:var(--wc-text-muted, #9aa3af)");
    // 0 哨兵 = 继承（fontSize:0 不出 0px）
    const zeroSentinel = render({
      ...defaultsOf(),
      columns: [{ title: "产品", fontSize: 0, links: [{ text: "概览", link: "/a", linkTarget: "_self", fontSize: 0 }] }],
    });
    expect(zeroSentinel).toContain("font-size:13px;font-weight:700");
    expect(zeroSentinel).not.toContain("font-size:0px");
    // 越界夹取：999 ⇒ 40、-5 ⇒ 0（继承）
    const clamped = render({
      ...defaultsOf(),
      columns: [{ title: "产品", fontSize: 999, links: [{ text: "概览", link: "/a", linkTarget: "_self", fontSize: -5 }] }],
    });
    expect(clamped).toContain("font-size:40px;font-weight:700");
    expect(clamped).toContain("font-size:13px;line-height:1.6");
  });

  it("字重属性化（2026-11-21）：groupFontWeight/列级/行级覆盖生效；缺省与历史产物逐字节等价", () => {
    // 组件级字重覆盖：列头 font-weight 700 → 800
    const heavier = render({
      ...defaultsOf(),
      groupFontWeight: 800,
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(heavier).toContain("font-size:13px;font-weight:800;line-height:1.4");
    // 列级覆盖：列头用列级字重（"600" 字符串形态 = 面板 select 存储值）
    const colWeight = render({
      ...defaultsOf(),
      columns: [{ title: "产品", fontWeight: "600", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(colWeight).toContain("font-weight:600;line-height:1.4");
    // 行级覆盖：行出 font-weight:600；其余行缺省不出 font-weight（历史产物字节等价）
    const rowWeight = render({
      ...defaultsOf(),
      columns: [{ title: "产品", links: [
        { text: "概览", link: "/a", linkTarget: "_self", fontWeight: "600" },
        { text: "定价", link: "/b", linkTarget: "_self" },
      ] }],
    });
    expect(rowWeight).toContain("font-size:13px;font-weight:600;line-height:1.6");
    expect(rowWeight).toContain("font-size:13px;line-height:1.6;color:var(--wc-text-muted, #9aa3af)");
    expect(rowWeight).not.toContain("font-weight:400"); // 行缺省 400 = 浏览器默认，零携带
    // 0 哨兵 = 继承（列级 "0" 落组件级 700、行级 "0" 不出字重）
    const zeroSentinel = render({
      ...defaultsOf(),
      columns: [{ title: "产品", fontWeight: "0", links: [{ text: "概览", link: "/a", linkTarget: "_self", fontWeight: "0" }] }],
    });
    expect(zeroSentinel).toContain("font-weight:700;line-height:1.4");
    expect(zeroSentinel).not.toContain("font-weight:0");
    // 越界夹取：999 ⇒ 900、-5 ⇒ 0（继承）
    const clamped = render({
      ...defaultsOf(),
      columns: [{ title: "产品", fontWeight: 999, links: [{ text: "概览", link: "/a", linkTarget: "_self", fontWeight: -5 }] }],
    });
    expect(clamped).toContain("font-weight:900;line-height:1.4");
    // 缺省（无 groupFontWeight 键）与显式 700 产物逐字节一致（历史硬编码值等价线）
    const bare = render({
      ...defaultsOf(),
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    const explicit = render({
      ...defaultsOf(),
      groupFontWeight: 700,
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(explicit).toBe(bare);
  });

  it("图标尺寸属性化（2026-11-21）：iconSize 组件级/列级/行级覆盖生效；缺省 16 与历史产物逐字节等价", () => {
    // 组件级覆盖：所有图标 18px（列头 + 行）
    const bigger = render({
      ...defaultsOf(),
      iconSize: 18,
      columns: [{ title: "产品", icon: "material:category", links: [{ text: "概览", link: "/a", icon: "material:description", linkTarget: "_self" }] }],
    });
    expect(bigger).toContain('style="width:18px;height:18px');
    expect(bigger).not.toContain('style="width:16px;height:16px');
    // 列级/行级逐条覆盖：列头 20、行 14，另一行缺省落组件级
    const mixed = render({
      ...defaultsOf(),
      iconSize: 18,
      columns: [{ title: "产品", icon: "material:category", iconSize: 20, links: [
        { text: "概览", link: "/a", icon: "material:description", linkTarget: "_self", iconSize: 14 },
        { text: "定价", link: "/b", icon: "material:article", linkTarget: "_self" },
      ] }],
    });
    expect(mixed).toContain('style="width:20px;height:20px');
    expect(mixed).toContain('style="width:14px;height:14px');
    expect(mixed).toContain('style="width:18px;height:18px');
    // 0 哨兵 = 继承；越界夹取：999 ⇒ 48（列需带链接行，空列被诚实过滤不渲染）
    const clamped = render({
      ...defaultsOf(),
      iconSize: 999,
      columns: [{ title: "产品", icon: "material:category", iconSize: 0, links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(clamped).toContain('style="width:48px;height:48px');
    // 缺省（无 iconSize 键）与显式 16 产物逐字节一致（历史硬编码值等价线）
    const bare = render({
      ...defaultsOf(),
      columns: [{ title: "产品", icon: "material:category", links: [{ text: "概览", link: "/a", icon: "material:description", linkTarget: "_self" }] }],
    });
    const explicit = render({
      ...defaultsOf(),
      iconSize: 16,
      columns: [{ title: "产品", icon: "material:category", links: [{ text: "概览", link: "/a", icon: "material:description", linkTarget: "_self" }] }],
    });
    expect(explicit).toBe(bare);
  });

  it("品牌行/版权行文字样式 + 布局间距 + 分栏模式（2026-11-21 属性化补全）：缺省与历史产物逐字节等价", () => {
    // 品牌行字号/字重/颜色覆盖
    const branded = render({
      ...defaultsOf(),
      brandFontSize: 22, brandFontWeight: 600, brandColor: "#2563eb",
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(branded).toContain("font-size:22px;font-weight:600;line-height:1.3;color:#2563eb");
    // 版权行字号/颜色覆盖
    const styled = render({ ...defaultsOf(), copyright: "© X", copyrightFontSize: 14, copyrightColor: "#64748b" });
    expect(styled).toContain("font-size:14px;line-height:1.7;color:#64748b");
    // 布局间距覆盖：列间距 40 / 行距 12
    const gapped = render({
      ...defaultsOf(),
      columnGap: 40, linkGap: 12,
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(gapped).toContain("flex-direction:column;gap:12px");
    expect(gapped).toContain("grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:40px");
    // 分栏模式 fixed：repeat(3,minmax(0,1fr))；auto 缺省 = 历史轨道逐字节等价
    const fixed = render({
      ...defaultsOf(),
      columnMode: "fixed", columnCount: 3,
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(fixed).toContain("grid-template-columns:repeat(3,minmax(0,1fr))");
    // 缺省（无任何新键）与显式缺省值产物逐字节一致（字节等价线）
    const bare = render({
      ...defaultsOf(),
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    const explicit = render({
      ...defaultsOf(),
      brandFontSize: 17, brandFontWeight: 800, brandColor: "",
      copyrightFontSize: 12, copyrightColor: "",
      columnMode: "auto", columnCount: 3, columnGap: 24, linkGap: 8,
      columns: [{ title: "产品", links: [{ text: "概览", link: "/a", linkTarget: "_self" }] }],
    });
    expect(explicit).toBe(bare);
  });

  it("版权行三端同尺：间距 copyrightGap 可调（缺省 14 字节等价）、对齐恒 = peekAlign（与预览窄条所见即所得）", () => {
    // 缺省：margin-top 0 + 对齐随 peekAlign 默认 center（margin:0 auto）
    const bare = render({ ...defaultsOf(), copyright: "© X" });
    expect(bare).toContain('class="wc-footer-copy" style="margin:0 auto;margin-top:0px;');
    // 间距覆盖：copyrightGap 40 ⇒ margin-top 26（补差值，总间距 40）
    const gapped = render({ ...defaultsOf(), copyright: "© X", copyrightGap: 40 });
    expect(gapped).toContain("margin-top:26px");
    // 越界夹取：负值/垃圾 ⇒ 14；999 ⇒ 120
    expect(render({ ...defaultsOf(), copyright: "©", copyrightGap: -5 })).toContain("margin-top:0px");
    expect(render({ ...defaultsOf(), copyright: "©", copyrightGap: 999 })).toContain("margin-top:106px");
    // 对齐恒 = peekAlign：默认 center ⇒ margin:0 auto（居中）；right ⇒ 右；always 同规则
    expect(bare).toContain("margin:0 auto");
    const right = render({ ...defaultsOf(), copyright: "© X", peekAlign: "right" });
    expect(right).toContain("margin:0 0 0 auto");
    const left = render({ ...defaultsOf(), copyright: "© X", peekAlign: "left" });
    expect(left).toContain('class="wc-footer-copy" style="margin:0;');
  });
});

// ───────────────────── 列×行解析与兼容迁移 ─────────────────────

describe("site-footer：列×行解析 + 旧扁平 links 兼容迁移（兼容闭环）", () => {
  it("columns 直读：列序=数组序、行序=列内数组序", () => {
    const cols = parseFooterColumns([
      { title: "资源", links: [{ text: "B", link: "/b", linkTarget: "_self" }, { text: "C", link: "/c", linkTarget: "_self" }] },
      { title: "产品", links: [{ text: "A", link: "/a", linkTarget: "_self" }] },
    ]);
    expect(cols.map((c) => c.title)).toEqual(["资源", "产品"]);
    expect(cols[0].links.map((l) => l.text)).toEqual(["B", "C"]);
  });

  it("数组 | JSON 串双形态同解；越界 linkTarget ⇒ _self；垃圾 ⇒ 空；行数/列数上限夹取", () => {
    const arr = [{ title: "g", links: [{ text: "t", link: "/a", linkTarget: "_blank" }] }];
    expect(parseFooterColumns(JSON.stringify(arr))).toEqual(parseFooterColumns(arr));
    expect(parseFooterColumns(arr)[0].links[0].linkTarget).toBe("_blank");
    expect(parseFooterColumns([{ title: "", links: [{ text: "x", linkTarget: "_top" }] }])[0].links[0].linkTarget).toBe("_self");
    expect(parseFooterColumns(undefined)).toEqual([]);
    expect(parseFooterColumns("{\"a\":1}")).toEqual([]);
    // 上限：列 > 8 截断；行 > 24 全局截断
    const manyCols = parseFooterColumns(
      Array.from({ length: 12 }, (_, i) => ({ title: `c${i}`, links: [{ text: `t${i}`, link: "", linkTarget: "_self" }] })),
    );
    expect(manyCols.length).toBe(FOOTER_COLUMN_LIMIT);
    const manyRows = parseFooterColumns([
      { title: "g", links: Array.from({ length: 30 }, (_, i) => ({ text: `t${i}`, link: "", linkTarget: "_self" })) },
    ]);
    expect(manyRows[0].links.length).toBe(FOOTER_LINK_ITEM_LIMIT);
  });

  it("旧扁平 links 自动迁移：group 首现序成列、列内保持原条目序（产物与旧渲染逐字节等价）", () => {
    const cols = parseFooterColumnsFromConfig({
      links: [
        { group: "资源", text: "B", link: "/b", linkTarget: "_self" },
        { group: "产品", text: "A", link: "/a", linkTarget: "_self" },
        { group: "资源", text: "C", link: "/c", linkTarget: "_self" },
      ],
    });
    expect(cols.map((c) => c.title)).toEqual(["资源", "产品"]);
    expect(cols[0].links.map((l) => l.text)).toEqual(["B", "C"]);
    // 迁移产物与显式 columns 产物逐字节一致（读侧等价）
    const explicit = render({
      columns: [
        { title: "资源", links: [{ text: "B", link: "/b", linkTarget: "_self" }, { text: "C", link: "/c", linkTarget: "_self" }] },
        { title: "产品", links: [{ text: "A", link: "/a", linkTarget: "_self" }] },
      ],
    });
    const migrated = render({
      links: [
        { group: "资源", text: "B", link: "/b", linkTarget: "_self" },
        { group: "产品", text: "A", link: "/a", linkTarget: "_self" },
        { group: "资源", text: "C", link: "/c", linkTarget: "_self" },
      ],
    });
    expect(migrated).toBe(explicit);
  });

  it("icon 解析：列/行 icon 直读、缺省归空串；旧扁平行带 icon 时迁移保留（列 icon 无旧源恒空）", () => {
    const cols = parseFooterColumns([
      { title: "产品", icon: "material:apps", links: [{ text: "A", link: "", linkTarget: "_self", icon: "material:home" }, { text: "B", link: "", linkTarget: "_self" }] },
      { title: "资源", links: [{ text: "C", link: "", linkTarget: "_self" }] },
    ]);
    expect(cols[0].icon).toBe("material:apps");
    expect(cols[0].links[0].icon).toBe("material:home");
    expect(cols[0].links[1].icon).toBe("");
    expect(cols[1].icon).toBe("");
    expect(cols[1].links[0].icon).toBe("");
    // 旧扁平 raw 里行若带 icon，迁移路径不丢
    const migrated = parseFooterColumnsFromConfig({
      links: [{ group: "产品", text: "A", link: "", linkTarget: "_self", icon: "material:home" }],
    });
    expect(migrated[0].links[0].icon).toBe("material:home");
    expect(migrated[0].icon).toBe("");
  });

  it("columns 优先于 links（同时存在时新形态为准）；两者皆缺 ⇒ 空列", () => {
    const both = parseFooterColumnsFromConfig({
      columns: [{ title: "新", links: [{ text: "N", link: "", linkTarget: "_self" }] }],
      links: [{ group: "旧", text: "O", link: "", linkTarget: "_self" }],
    });
    expect(both.map((c) => c.title)).toEqual(["新"]);
    expect(parseFooterColumnsFromConfig({})).toEqual([]);
    expect(parseFooterColumnsFromConfig(undefined)).toEqual([]);
  });

  it("越界数字诚实夹取：topBorderWidth 99⇒8、负⇒0；contentMaxWidth 照 bandClamp 同尺", () => {
    const look = resolveSiteFooterLook({ topBorderWidth: 99, contentMaxWidth: 99999, paddingY: -50 });
    expect(look.topBorder).toMatch(/^8px solid /);
    expect(look.band.contentMaxWidth).toBe(3840);
    expect(look.band.paddingY).toBe(0);
  });

  it("flattenFooterRows：peekLinkIndex 的行序真源（列间按列序、列内按行序）", () => {
    const rows = flattenFooterRows(
      parseFooterColumns([
        { title: "产品", links: [{ text: "A", link: "", linkTarget: "_self" }, { text: "B", link: "", linkTarget: "_self" }] },
        { title: "资源", links: [{ text: "C", link: "", linkTarget: "_self" }] },
      ]),
    );
    expect(rows.map((r) => r.text)).toEqual(["A", "B", "C"]);
  });
});

// ───────────────────────── 三处同构单源 ─────────────────────────

describe("site-footer：三处同构单一事实源", () => {
  it("渲染器与 codegen 的源码都 import siteFooterShared（不许各自再算版式）", () => {
    for (const rel of ["../../editor/renderers/SiteFooterRenderer.tsx", "../components/siteFooter.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走共用裁决层`).toContain("siteFooterShared");
    }
  });

  it("渲染器与 codegen 都走 parseFooterColumnsFromConfig（兼容闭环唯一入口，不许各自直读 links/columns）", () => {
    for (const rel of ["../../editor/renderers/SiteFooterRenderer.tsx", "../components/siteFooter.ts"]) {
      const src = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      expect(src, `${rel} 未走兼容闭环入口`).toContain("parseFooterColumnsFromConfig");
    }
  });

  it("shared 复用 band 族裁决（resolveBandLook/bandClamp/BAND_TOKEN_COLORS），禁第二套版式计算回潮", () => {
    const sharedSrc = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/siteFooterShared.ts"),
      "utf8",
    );
    expect(sharedSrc).toContain("resolveBandLook");
    expect(sharedSrc).toContain("bandClamp");
    expect(sharedSrc).toContain("BAND_TOKEN_COLORS");
    // 禁在 shared 里再写一遍 band 的色带/限宽判定（第二套版式尺回潮锁）
    expect(sharedSrc).not.toMatch(/320\s*,\s*3840/); // contentMaxWidth 夹取只在 resolveBandLook
  });

  it("列轨道单源：FOOTER_COL_TRACK_CSS = auto 缺省形态；列间距/列数已属性化（2026-11-21 用户拍板，columnGap/columnMode/columnCount 走 shared 裁决），列宽 colMin/columnWidth 仍不立", () => {
    expect(FOOTER_COL_TRACK_CSS).toBe("repeat(auto-fit,minmax(180px,1fr))");
    const html = render({ ...defaultsOf() });
    expect(html).toContain(`grid-template-columns:${FOOTER_COL_TRACK_CSS}`);
    // columnGap/columnMode/columnCount 已合法属性化（footerColTrackCss/resolveFooterColGap 单源）；
    // 逐列自定义宽度（colMin/columnWidth）仍禁——定宽破坏响应折行语义
    const offenders = schemaOf()
      .map((f) => f.key)
      .filter((k) => /colMin|columnWidth|colWidth/i.test(k));
    expect(offenders, "列宽键不立（columns/columnGap/columnMode/columnCount 除外）").toEqual([]);
  });
});

// ───────────────────────── Mapper 并词 + 判读痕 ─────────────────────────

describe("site-footer：Mapper 词表并白（拆墙的桥枕）+ 判读痕", () => {
  it("footer 提示表首位 = site-footer（优先级信号）", () => {
    expect(ROLE_HINT_TYPES.footer[0]).toBe("site-footer");
  });

  it("并词零假型：footer 提示表每个 type 都在真注册表（闸门同源过滤）", () => {
    for (const t of ROLE_HINT_TYPES.footer) {
      expect(componentRegistry.get(t), `footer 提示表含未注册型 ${t}`).toBeTruthy();
    }
  });

  it("其它角色不并 site-footer（页脚不越界抢 hero/section/cta）", () => {
    for (const role of ["hero", "section", "cta", "unknown"] as const) {
      expect(ROLE_HINT_TYPES[role], `${role} 不该出现 site-footer`).not.toContain("site-footer");
    }
  });

  it("判读痕在位：runPipeline 的 types_landed 行（accepted 按 componentType 计数 —— 新词是否真被反推用过的读数）", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../../reverse/pipeline/runPipeline.ts"), "utf8");
    expect(src).toContain("types_landed");
    // 与刀 D pipeline_done 同通道（deps.log 注入，未注入静默 ⇒ 纯 node/测试零污染）
    expect(src).toMatch(/deps\.log\?\.\("INFO",\s*"types_landed"/);
  });

  it("types_landed 行为锁：落画布终型计数（非 requestedType）、计数降序、同计数按型名稳定序、空 ⇒ 空串", () => {
    expect(tallyAcceptedTypes([])).toBe("");
    expect(
      tallyAcceptedTypes([
        { componentType: "text" },
        { componentType: "site-footer" },
        { componentType: "text" },
        { componentType: "text" },
        { componentType: "container" },
        { componentType: "image" },
      ]),
    ).toBe("text=3 container=1 image=1 site-footer=1"); // 计数降序；同计数按型名字典序（可逐轮 diff 的稳定序）
  });
});

// ───────────────────────── 贴底 + 三种展示方式（2026-11-17） ─────────────────────────

describe("site-footer 贴底三端同尺 + 展示方式", () => {
  it("贴底裁决：只有 site-footer 是贴底件，其它组件不是", () => {
    expect(isStickyFooter({ type: "site-footer" })).toBe(true);
    expect(isStickyFooter({ type: "text" })).toBe(false);
    expect(isStickyFooter({ type: "card" })).toBe(false);
  });

  it("发布端包装：site-footer 用 bottom:0 贴底、去掉 top:y；普通 text 仍 top:y", () => {
    const footerCSS = componentWrapperStyle(comp({ content: "x" }));
    expect(footerCSS).toContain("bottom: 0");
    expect(footerCSS).not.toMatch(/top:\s*-?[\d.]+px/);
    expect(footerCSS).toContain("left: 0px"); // 水平位置仍按 transform.x

    const textComp = { ...comp({ content: "x" }), type: "text" };
    const textCSS = componentWrapperStyle(textComp);
    expect(textCSS).toContain("top: 0px");
    expect(textCSS).not.toContain("bottom:");
  });

  it("reveal 闭合枚举：always/hover/on-scroll 真值，脏值回 always", () => {
    expect(resolveFooterReveal({ reveal: "always" })).toBe("always");
    expect(resolveFooterReveal({ reveal: "hover" })).toBe("hover");
    expect(resolveFooterReveal({ reveal: "on-scroll" })).toBe("on-scroll");
    expect(resolveFooterReveal({ reveal: "bogus" })).toBe("always");
    expect(resolveFooterReveal({})).toBe("always");
    expect(resolveFooterReveal(undefined)).toBe("always");
  });

  it("always 常驻：零 <style> 零 <script>（存量产物逐字节零变化）", () => {
    const html = render({ reveal: "always", copyright: "©" });
    expect(html).not.toContain("<style>");
    expect(html).not.toContain("<script");
  });

  it("hover 悬浮弹出：出 <style> 收窄条 + hover 展开，零 <script>", () => {
    const html = render({ reveal: "hover", copyright: "©" });
    expect(html).toContain("<style>");
    expect(html).toContain(`max-height:${FOOTER_HOVER_PEEK}px`);
    expect(html).toContain(":hover");
    expect(html).toContain("data-wc-footer=");
    expect(html).not.toContain("<script");
  });

  it("hover 展开态解除组件盒封顶：height:auto!important + max-height:none（显示不全修复锁，2026-11-21）", () => {
    for (const reveal of ["hover", "on-scroll"] as const) {
      const html = render({ reveal, copyright: "©" });
      expect(html, reveal).toContain("height:auto!important;max-height:none!important;align-items:flex-start!important");
      expect(html, reveal).not.toContain("max-height:100%");
    }
  });

  it("on-scroll 滚动到底：出 <style> + <script> 监听 scroll", () => {
    const html = render({ reveal: "on-scroll", copyright: "©" });
    expect(html).toContain("<style>");
    expect(html).toContain("<script>");
    expect(html).toContain("scroll");
    expect(html).toContain("data-wc-footer-open");
  });

  it("defaultConfig.reveal 在 schema 值域内（枚举闭合 + 默认⊆schema）", () => {
    const revealField = fieldOf("reveal");
    const values = (revealField.options ?? []).map((o: Record<string, any>) => o.value);
    expect(values).toEqual(["always", "hover", "on-scroll"]);
    expect(values).toContain(defaultsOf().reveal);
  });

  it("编辑区内容底排除贴底页脚，避免页脚撑高画布的循环依赖", () => {
    // 用真实 computeContentBottom：一个普通组件底=500，一个贴底页脚底=999999，
    // 内容底应=500（排除页脚）——与发布端 scrollHeight 同口径。
    const mk = (type: string, y: number): SceneComponent => ({
      ...comp({}), id: type + "_" + y, type,
      transform: createDefaultTransform({ x: 0, y, width: 100, height: 40 }),
    });
    const list = [
      mk("text", 460),                       // bottom = 500
      mk("site-footer", 999999),             // 贴底件，须排除
    ] as SceneComponent[];
    expect(computeContentBottom(list, "desktop")).toBe(500);
  });
});

// ───────────────────── 收起窄条内容（公用属性 peekMode/peekLinkIndex · 2026-11-17） ─────────────────────

describe("site-footer 收起窄条内容：公用属性、无侵入、居中", () => {
  it("resolveFooterPeek 闭合枚举：copyright/link/none 真值，脏值回 copyright", () => {
    expect(resolveFooterPeek({ peekMode: "copyright", copyright: "© X" }).text).toBe("© X");
    expect(resolveFooterPeek({ peekMode: "bogus", copyright: "© X" }).mode).toBe("copyright");
    expect(resolveFooterPeek({}).mode).toBe("copyright");
    expect(resolveFooterPeek(undefined).mode).toBe("copyright");
    const none = resolveFooterPeek({ peekMode: "none", copyright: "© X" });
    expect(none.mode).toBe("none");
    expect(none.text).toBe("");
  });

  it("link 模式：peekLinkIndex 取 columns 展平行序（0 基）；越界/空文字回退版权行；旧扁平 links 迁移后序不变", () => {
    const columns = [
      { title: "公司", links: [{ text: "关于我们", link: "/about", linkTarget: "_self" }] },
      { title: "资源", links: [{ text: "文档", link: "/docs", linkTarget: "_blank" }] },
    ];
    expect(resolveFooterPeek({ peekMode: "link", peekLinkIndex: 0, columns, copyright: "©" })).toMatchObject({
      text: "关于我们", link: "/about", linkTarget: "_self",
    });
    expect(resolveFooterPeek({ peekMode: "link", peekLinkIndex: 1, columns, copyright: "©" })).toMatchObject({
      text: "文档", link: "/docs", linkTarget: "_blank",
    });
    // 越界 ⇒ 回退版权行
    expect(resolveFooterPeek({ peekMode: "link", peekLinkIndex: 9, columns, copyright: "© F" }).text).toBe("© F");
    // 空文字行被解析层丢弃 ⇒ 索引按有效行计
    const withEmpty = [
      { title: "公司", links: [{ text: "关于我们", link: "/about", linkTarget: "_self" }, { text: "", link: "/x", linkTarget: "_self" }] },
    ];
    expect(resolveFooterPeek({ peekMode: "link", peekLinkIndex: 1, columns: withEmpty, copyright: "© F" }).text).toBe("© F");
    // 旧扁平 links 迁移路径：行序与迁移前一致
    const legacyLinks = [
      { group: "公司", text: "关于我们", link: "/about", linkTarget: "_self" },
      { group: "资源", text: "文档", link: "/docs", linkTarget: "_blank" },
    ];
    expect(resolveFooterPeek({ peekMode: "link", peekLinkIndex: 1, links: legacyLinks, copyright: "©" })).toMatchObject({
      text: "文档", link: "/docs", linkTarget: "_blank",
    });
    // 回退版权行也空 ⇒ 空白窄条（不禁用窄条本身）
    expect(resolveFooterPeek({ peekMode: "link", peekLinkIndex: 9, copyright: "" }).text).toBe("");
  });

  it("hover 出码：peek 层贴底居中（公用属性），展开态 display:none 隐藏", () => {
    const html = render({ reveal: "hover", copyright: "© 2026 站点", peekMode: "copyright" });
    expect(html).toContain('class="wc-footer-peek"');
    expect(html).toContain("justify-content:center");
    expect(html).toContain("align-items:center");
    expect(html).toContain("© 2026 站点");
    // 展开态隐藏 peek 层（:hover / :focus-within）
    expect(html).toContain(":hover .wc-footer-peek");
    expect(html).toContain(":focus-within .wc-footer-peek");
    expect(html).toContain("display:none");
  });

  it("hover + peekMode=link 且带链：peek 行出 <a> 可点（_blank 带 rel）", () => {
    const html = render({
      reveal: "hover", copyright: "©", peekMode: "link", peekLinkIndex: 1,
      columns: [
        { title: "公司", links: [{ text: "关于我们", link: "/about", linkTarget: "_self" }] },
        { title: "资源", links: [{ text: "帮助中心", link: "https://help.x.com", linkTarget: "_blank" }] },
      ],
    });
    expect(html).toContain('href="https://help.x.com"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("帮助中心");
    expect(html).not.toContain("关于我们</span></div>"); // 分栏里仍有该条，peek 只显示选中条
  });

  it("on-scroll 出码：展开态（data-wc-footer-open）隐藏 peek 层", () => {
    const html = render({ reveal: "on-scroll", copyright: "© X", peekMode: "copyright" });
    expect(html).toContain('class="wc-footer-peek"');
    expect(html).toContain('[data-wc-footer-open="1"] .wc-footer-peek{display:none!important}');
  });

  it("always 常驻：不渲染 peek 层（存量产物零侵入不变化）", () => {
    const html = render({ reveal: "always", copyright: "© X", peekMode: "link", peekLinkIndex: 0, columns: [{ title: "", links: [{ text: "A", link: "", linkTarget: "_self" }] }] });
    expect(html).not.toContain("wc-footer-peek");
  });

  it("peekAlign：闭合枚举左/中/右（脏值回 center），出码 justify 随对齐", () => {
    expect(resolveFooterPeek({ peekAlign: "left" }).align).toBe("left");
    expect(resolveFooterPeek({ peekAlign: "right" }).align).toBe("right");
    expect(resolveFooterPeek({ peekAlign: "bogus" }).align).toBe("center");
    expect(resolveFooterPeek({}).align).toBe("center");
    expect(render({ reveal: "hover", copyright: "©", peekAlign: "left" })).toContain("justify-content:flex-start");
    expect(render({ reveal: "hover", copyright: "©", peekAlign: "right" })).toContain("justify-content:flex-end");
    expect(render({ reveal: "hover", copyright: "©" })).toContain("justify-content:center");
  });

  it("展开态：版权行只活在收起窄条（2026-11-21 用户口径：窄条已固定显示版权行，展开态内容流再排一份 = 重复多余）", () => {
    const hover = render({ reveal: "hover", copyright: "© 2026 X", peekMode: "copyright" });
    expect(hover).toContain('class="wc-footer-copy"'); // 内容流节点在（always 形态共用 inner）
    expect(hover).toContain(":hover .wc-footer-copy,[data-wc-footer");
    expect(hover).toContain(".wc-footer-copy{display:none!important}");
    // peek 层 inline display:flex 压不住无 important 的规则 —— 必须 !important（「最后一行被窄条遮住」真凶）
    expect(hover).toContain(".wc-footer-peek{display:none!important}");
    expect(hover).toContain("align-items:flex-start!important");
    expect(hover).toContain("overflow-y:auto");
    const onscroll = render({ reveal: "on-scroll", copyright: "© 2026 X" });
    expect(onscroll).toContain('[data-wc-footer-open="1"]{height:auto!important;max-height:none!important;align-items:flex-start!important;overflow-y:auto}');
    expect(onscroll).toContain('[data-wc-footer-open="1"] .wc-footer-copy{display:none!important}');
    expect(onscroll).toContain('[data-wc-footer-open="1"] .wc-footer-peek{display:none!important}');
    // always 常驻：零规则（无收起窄条，版权行必须正常显示）
    const always = render({ reveal: "always", copyright: "© 2026 X" });
    expect(always).toContain('class="wc-footer-copy"');
    expect(always).not.toContain("display:none");
    expect(always).not.toContain("overflow-y:auto");
  });

  it("展开态内容顶对齐（flex-start!important 覆盖 shell 锚底），内容从顶部完整呈现", () => {
    expect(render({ reveal: "hover", copyright: "©" })).toContain("align-items:flex-start!important");
    expect(render({ reveal: "on-scroll", copyright: "©" })).toContain("align-items:flex-start!important");
    expect(render({ reveal: "always", copyright: "©" })).not.toContain("flex-start!important");
  });

  it("peekMode/peekLinkIndex/peekAlign 登记在 schema 且默认值⊆值域（extraWritableKeys 不新增）", () => {
    const modeField = fieldOf("peekMode");
    const values = (modeField.options ?? []).map((o: Record<string, any>) => o.value);
    expect(values).toEqual(["copyright", "link", "none"]);
    expect(values).toContain(defaultsOf().peekMode);
    const idxField = fieldOf("peekLinkIndex");
    expect(idxField.type).toBe("number");
    const d = defaultsOf();
    expect(d.peekLinkIndex).toBeGreaterThanOrEqual(idxField.min);
    expect(d.peekLinkIndex).toBeLessThanOrEqual(idxField.max);
    const alignField = fieldOf("peekAlign");
    const alignValues = (alignField.options ?? []).map((o: Record<string, any>) => o.value);
    expect(alignValues).toEqual(["left", "center", "right"]);
    expect(alignValues).toContain(defaultsOf().peekAlign);
  });
});

// ───────────────────── 编辑区完整显示契约（2026-11-20 用户口径） ─────────────────────

describe("site-footer 编辑区完整显示（画布不做运行时收起仿真）", () => {
  it("编辑区渲染器恒完整展开：不消费 reveal 收起态、不渲染 peek 层（配的链接条目必须全部可见，禁止被窄条裁掉回潮）", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/SiteFooterRenderer.tsx"),
      "utf8",
    );
    // 收起态裁决只归发布端：编辑区 renderer 不得再引入 reveal 收起/peek/44px 裁切
    expect(src, "编辑区不得消费 resolveFooterReveal（收起态是发布端运行时行为）").not.toContain("resolveFooterReveal");
    expect(src, "编辑区不得渲染 peek 层").not.toContain("wc-footer-peek");
    expect(src, "编辑区不得按 FOOTER_HOVER_PEEK 收起").not.toContain("FOOTER_HOVER_PEEK");
    // 外观仍走共用裁决层（版式不漂移）；内容走兼容闭环入口（旧场景自动迁移）
    expect(src).toContain("resolveSiteFooterLook");
    expect(src).toContain("parseFooterColumnsFromConfig");
    // 内容锚顶 + 内滚动：品牌/链接条目/版权全部在文档流里可见
    expect(src).toContain('"flex-start"');
    expect(src).toContain('overflowY: "auto"');
  });

  it("编辑态内容高度自适应：ResizeObserver 测内容 offsetHeight → updateComponentTransform 写回组件盒高度（动态计算锁，2026-11-21）", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../editor/renderers/SiteFooterRenderer.tsx"),
      "utf8",
    );
    expect(src, "必须用 ResizeObserver 测内容高度（内容变了盒高度跟随）").toContain("new ResizeObserver");
    expect(src, "必须用 offsetHeight（布局像素，不受画布 fit 缩放污染）").toContain("offsetHeight");
    expect(src, "高度写回走画布标准 API updateComponentTransform").toContain("updateComponentTransform");
    expect(src, "不限 mode：编辑画布 edit/preview 模式都自适应（renderer 只活在编辑器，发布预览走 codegen）").not.toContain('mode !== "edit"');
    expect(src, "minSize 120 兜底").toContain("Math.max(120");
    // 守卫防写回-重测循环：差值 ≤1px 不写
    expect(src, "差值守卫防循环").toContain("Math.abs(target - current) <= 1");
  });

  it("编辑区渲染真值：用户的 4 行 2 列全部渲染（旧扁平 links 迁移路径，显示全无遮挡）", () => {
    const cols = parseFooterColumnsFromConfig({
      links: [
        { group: "产品", text: "功能概览", link: "/features", linkTarget: "_self" },
        { group: "产品", text: "定价", link: "/pricing", linkTarget: "_self" },
        { group: "资源", text: "文档", link: "/docs", linkTarget: "_self" },
        { group: "资源", text: "博客", link: "/blog", linkTarget: "_blank" },
      ],
    });
    expect(cols.map((c) => c.title)).toEqual(["产品", "资源"]);
    const rendered = cols.flatMap((c) => c.links.map((l) => l.text));
    expect(rendered).toEqual(["功能概览", "定价", "文档", "博客"]);
    // 发布端（hover）出码仍带收起窄条；编辑区源码（上一测）保证不裁切
    const html = render({ reveal: "hover", copyright: "© 2026 博斯. 由 BURRS2916 打造。", columns: cols });
    for (const t of rendered) expect(html).toContain(t);
    expect(html).toContain("wc-footer-peek");
  });

  it("footerPeekLayerStyle 与 footerPeekLayerCss 同源派生（编辑区对象 = codegen 字符串逐字节一致）", () => {
    const look = resolveSiteFooterLook({ bgKind: "color", bgColor: "#101418" });
    for (const align of ["left", "center", "right"] as const) {
      const css = footerPeekLayerCss(look, align);
      const expected = Object.entries(footerPeekLayerStyle(look, align))
        .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${v}`)
        .join(";");
      expect(css, `align=${align} 的 codegen 串与编辑区对象漂移`).toBe(expected);
    }
  });

  it("编辑区收起态与发布端同尺：44px 窄条 + hover/focus-within 展开 + peek 隐藏（出码对照）", () => {
    const html = render({ reveal: "hover", copyright: "© 2026 同尺", peekMode: "copyright" });
    expect(html).toContain(`max-height:${FOOTER_HOVER_PEEK}px`);
    expect(html).toContain(":hover,[data-wc-footer");
    expect(html).toContain("focus-within");
    expect(html).toContain("transition:max-height .28s ease");
  });
});
