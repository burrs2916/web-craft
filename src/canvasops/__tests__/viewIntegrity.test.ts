import { describe, expect, it } from "vitest";
import { auditViewIntegrity } from "../viewIntegrity";

const prov = (slug: string, path?: string) => ({
  metadata: { provenance: { jobId: "j1", blockId: `${slug}#b1`, sourcePageUrl: path ?? `https://src.test/${slug}` } },
});
const comp = (id: string, name: string, slug: string, path?: string) => ({
  id, name, type: "text", ...prov(slug, path),
});

describe("视图完整性安全阀（viewIntegrity）", () => {
  it("干净场景：指纹与所在视图匹配 → checked 且零发现", () => {
    const views = [
      { id: "v1", name: "首页", path: "/", components: [comp("c1", "Hero", "index", "https://src.test/")] },
      { id: "v2", name: "关于", path: "/about", components: [comp("c2", "关于页文本", "about")] },
    ];
    const r = auditViewIntegrity(views as never);
    expect(r.checked).toBe(true);
    expect(r.reverseComponentCount).toBe(2);
    expect(r.foreignCount).toBe(0);
    expect(r.findings).toHaveLength(0);
    expect(r.guidance).toBeNull();
  });

  it("压扁签名：两个源页的组件被堆进同一个视图 → collapsed-pages", () => {
    const views = [
      {
        id: "v1", name: "首页", path: "/",
        components: [comp("c1", "首页文本", "index"), comp("c2", "关于页文本", "about"), comp("c3", "产品页文本", "products")],
      },
    ];
    const r = auditViewIntegrity(views as never);
    // index 内容放在根路径视图是合法的（根别名），压扁的是 about+products 两页
    expect(r.foreignCount).toBe(2);
    const collapsed = r.findings.filter((f) => f.kind === "collapsed-pages");
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0].sourceSlugs.sort()).toEqual(["about", "products"]);
    expect(r.guidance).toContain("view_add");
    expect(r.guidance).toContain("component_reparent");
  });

  it("同一源页组件被塞进两个错误宿主 → 两个宿主各报 cross-view-provenance（共享件合法复用不误报）", () => {
    const views = [
      { id: "v1", name: "首页", path: "/", components: [comp("c1", "文本A", "about")] },
      { id: "v2", name: "产品", path: "/products", components: [comp("c2", "文本B", "about")] },
    ];
    const r = auditViewIntegrity(views as never);
    const crosses = r.findings.filter((f) => f.kind === "cross-view-provenance");
    expect(crosses).toHaveLength(2);
    expect(r.foreignCount).toBe(2);
  });

  it("归属正确的组件不算错位：about 内容放进 about 视图 → 零发现", () => {
    const views = [
      { id: "v1", name: "首页", path: "/", components: [comp("c1", "首页文本", "index")] },
      { id: "v2", name: "关于", path: "/about", components: [comp("c2", "关于文本", "about")] },
    ];
    const r = auditViewIntegrity(views as never);
    expect(r.foreignCount).toBe(0);
    expect(r.findings).toHaveLength(0);
  });

  it("无指纹的纯手工场景：checked=false，不误报", () => {
    const views = [{ id: "v1", name: "首页", path: "/", components: [{ id: "c1", name: "手工件", type: "text" }] }];
    const r = auditViewIntegrity(views as never);
    expect(r.checked).toBe(false);
    expect(r.findings).toHaveLength(0);
    expect(r.guidance).toBeNull();
  });
});
