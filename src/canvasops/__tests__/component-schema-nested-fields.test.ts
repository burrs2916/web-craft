/**
 * component_schema 嵌套 itemFields 展开（2026-11-20 补全锁）。
 *
 * 背景：site-footer 列×行重构（columns 两级 list-editor + 行级 icon）后，
 * 外部 Agent 拿不到 columns 行级形态（text/icon/link/linkType/…）——
 * fields 映射此前只取 key/label/type，itemFields 全部丢弃，brief 的
 * configFieldTypes 也是扁平一层。registryCatalog「component_schema 会展开
 * 一层」的承诺兑现到任意嵌套深度；select 附 value 值域（闭合枚举）。
 */
import { describe, expect, it } from "vitest";
import { executeCanvasOps, type OpsCtx, type OpsRegistryDef } from "../executor";

/** 两级嵌套（列 list-editor → 行 list-editor）+ select 值域，site-footer 同构 */
const FOOTER_DEF: OpsRegistryDef = {
  type: "site-footer",
  name: "站点页脚",
  defaultConfig: { columns: [], copyright: "" },
  configSchema: [
    {
      key: "columns",
      label: "链接条目",
      type: "list-editor",
      itemFields: [
        { key: "title", label: "列标题", type: "text" },
        { key: "icon", label: "列图标", type: "icon-picker" },
        {
          key: "links",
          label: "本列链接",
          type: "list-editor",
          itemFields: [
            { key: "text", label: "链接文字", type: "text" },
            { key: "icon", label: "图标", type: "icon-picker" },
            { key: "link", label: "跳转链接", type: "text" },
            { key: "linkType", label: "链接类型", type: "select", options: [{ value: "page" }, { value: "url" }, { value: "anchor" }] },
            { key: "linkTarget", label: "打开方式", type: "select", options: [{ value: "_self" }, { value: "_blank" }] },
          ],
        },
      ],
    },
    { key: "copyright", label: "版权行", type: "text" },
  ],
};

function makeCtx(defs: OpsRegistryDef[]): OpsCtx {
  return {
    isReady: () => true,
    sceneMeta: () => ({ sceneId: "s1", activeViewId: "v1", activeBreakpoint: "desktop" }),
    listComponents: () => [],
    getComponent: () => undefined,
    layers: () => [],
    registryGet: (t: string) => defs.find((d) => d.type === t),
    catalog: () => [],
  } as unknown as OpsCtx;
}

function call(ctx: OpsCtx, action: string, args: Record<string, unknown>): Record<string, unknown> {
  return executeCanvasOps({ requestId: "r1", action, args } as never, ctx) as unknown as Record<string, unknown>;
}

describe("component_schema：嵌套 itemFields 递归展开", () => {
  it("列级 itemFields 在位（title/icon/links），行级 icon 可见、行级禁 group", () => {
    const reply = call(makeCtx([FOOTER_DEF]), "component_schema", { type: "site-footer" });
    const data = (reply as { data: Record<string, unknown> }).data;
    const cols = (data.fields as Array<Record<string, unknown>>).find((f) => f.key === "columns")!;
    const itemFields = cols.itemFields as Array<Record<string, unknown>>;
    expect(itemFields, "columns 必须展开 itemFields").toBeTruthy();
    expect(itemFields.map((f) => f.key)).toEqual(["title", "icon", "links"]);
    const links = itemFields.find((f) => f.key === "links")!;
    const rowFields = (links.itemFields as Array<Record<string, unknown>>).map((f) => f.key);
    expect(rowFields).toEqual(["text", "icon", "link", "linkType", "linkTarget"]);
    expect(rowFields).not.toContain("group");
  });

  it("select 字段附 value 值域（闭合枚举）；非 select 不带 options；text/icon-picker 不再嵌套", () => {
    const reply = call(makeCtx([FOOTER_DEF]), "component_schema", { type: "site-footer" });
    const data = (reply as { data: Record<string, unknown> }).data;
    const cols = (data.fields as Array<Record<string, unknown>>).find((f) => f.key === "columns")!;
    const links = (cols.itemFields as Array<Record<string, unknown>>).find((f) => f.key === "links")!;
    const rows = links.itemFields as Array<Record<string, unknown>>;
    const linkType = rows.find((f) => f.key === "linkType")!;
    expect(linkType.options).toEqual(["page", "url", "anchor"]);
    const linkTarget = rows.find((f) => f.key === "linkTarget")!;
    expect(linkTarget.options).toEqual(["_self", "_blank"]);
    const text = rows.find((f) => f.key === "text")!;
    expect("options" in text, "text 字段不携带 options").toBe(false);
    expect("itemFields" in text, "text 字段不携带 itemFields").toBe(false);
    const icon = rows.find((f) => f.key === "icon")!;
    expect(icon.type).toBe("icon-picker");
    expect("itemFields" in icon, "icon-picker 不携带 itemFields").toBe(false);
  });

  it("allowedKeys 白名单闸门不受展开影响（顶层键集不变）", () => {
    const reply = call(makeCtx([FOOTER_DEF]), "component_schema", { type: "site-footer" });
    const data = (reply as { data: Record<string, unknown> }).data;
    expect(data.allowedKeys).toEqual(["columns", "copyright"]);
  });
});
