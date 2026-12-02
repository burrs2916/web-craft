import { describe, it, expect, vi, afterEach } from "vitest";
import { makeLoopbackAssetResolver, inlineReverseAssets, type AssetResolver } from "../assetInline";

function fakeResponse(bytes: number[], contentType = "image/png", contentLength?: number) {
  const buf = new Uint8Array(bytes);
  return {
    ok: true,
    headers: {
      get: (k: string) => {
        const lk = k.toLowerCase();
        if (lk === "content-type") return contentType;
        if (lk === "content-length") return contentLength != null ? String(contentLength) : null;
        return null;
      },
    },
    arrayBuffer: async () => buf.buffer,
  } as unknown as Response;
}

function makeScene(): any {
  return {
    id: "scene_x",
    name: "t",
    status: "draft",
    tags: [],
    activeViewId: "view_home",
    views: [
      {
        id: "view_home",
        name: "home",
        path: "/",
        components: [
          { id: "c1", type: "image", name: "img", transform: { x: 0, y: 0, w: 10, h: 10 }, layerId: "l", zIndex: 1, locked: false, visible: true, config: { source: "/projects/snap-craft/icon.png" }, metadata: {} },
          { id: "c2", type: "video", name: "v", transform: { x: 0, y: 0, w: 10, h: 10 }, layerId: "l", zIndex: 1, locked: false, visible: true, config: { source: "/a.mp4", poster: "/a.jpg" }, metadata: {} },
          { id: "c3", type: "audio", name: "a", transform: { x: 0, y: 0, w: 10, h: 10 }, layerId: "l", zIndex: 1, locked: false, visible: true, config: { source: "/a.mp3", cover: "/a.cover.png" }, metadata: {} },
          { id: "c4", type: "carousel", name: "g", transform: { x: 0, y: 0, w: 10, h: 10 }, layerId: "l", zIndex: 1, locked: false, visible: true, config: { slides: [{ imageUrl: "/s1.png" }, { imageUrl: "/s2.png" }] }, metadata: {} },
          // 已内联的跳过，不应重复计数
          { id: "c5", type: "image", name: "img2", transform: { x: 0, y: 0, w: 10, h: 10 }, layerId: "l", zIndex: 1, locked: false, visible: true, config: { source: "data:image/png;base64,ZZZ" }, metadata: {} },
          // 无资源键的组件不应被碰
          { id: "c6", type: "text", name: "t", transform: { x: 0, y: 0, w: 10, h: 10 }, layerId: "l", zIndex: 1, locked: false, visible: true, config: { content: "hi" }, metadata: {} },
        ],
        layers: [],
        canvasConfig: {} as never,
      },
    ],
    createdAt: 0,
    updatedAt: 0,
    metadata: {},
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("makeLoopbackAssetResolver", () => {
  it("把站内相对路径 fetch 成 data URI（同 content-type + base64）", async () => {
    const bytes = [1, 2, 3, 4];
    const fetchMock = vi.fn(async () => fakeResponse(bytes, "image/png"));
    vi.stubGlobal("fetch", fetchMock);
    const resolver = makeLoopbackAssetResolver("http://127.0.0.1:58823/en");
    const out = await resolver("/projects/snap-craft/icon.png");
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:58823/projects/snap-craft/icon.png", { cache: "no-store" });
    expect(out).toBe(`data:image/png;base64,${btoa(String.fromCharCode(1, 2, 3, 4))}`);
  });

  it("非同源绝对 URL → 返回 null（外链保持原样）", async () => {
    const fetchMock = vi.fn(async () => fakeResponse([1]));
    vi.stubGlobal("fetch", fetchMock);
    const resolver = makeLoopbackAssetResolver("http://127.0.0.1:58823/en");
    expect(await resolver("https://github.com/x.png")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("data: 已内联 → 返回 null（跳过）", async () => {
    const fetchMock = vi.fn(async () => fakeResponse([1]));
    vi.stubGlobal("fetch", fetchMock);
    const resolver = makeLoopbackAssetResolver("http://127.0.0.1:58823/en");
    expect(await resolver("data:image/png;base64,AAAA")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("超大小上限 → 返回 null（原值保留）", async () => {
    const fetchMock = vi.fn(async () => fakeResponse([1], "image/png", 5 * 1024 * 1024));
    vi.stubGlobal("fetch", fetchMock);
    const resolver = makeLoopbackAssetResolver("http://127.0.0.1:58823/en", { maxBytes: 1024 });
    expect(await resolver("/big.png")).toBeNull();
  });

  it("fetch 失败（非 ok）→ 返回 null", async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, headers: { get: () => null }, arrayBuffer: async () => new Uint8Array().buffer }) as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);
    const resolver = makeLoopbackAssetResolver("http://127.0.0.1:58823/en");
    expect(await resolver("/x.png")).toBeNull();
  });
});

describe("inlineReverseAssets", () => {
  it("resolver 命中时替换 image/video/audio/carousel 的静态资源键并计数", async () => {
    const resolver: AssetResolver = async (url) => (url.startsWith("data:") ? null : `data:x;base64,${url.length}`);
    const scene = makeScene();
    const r = await inlineReverseAssets(scene, resolver);
    // c1(1) + c2(2) + c3(2) + c4(2) = 7；c5 已是 data: 跳过；c6 无资源键
    expect(r.inlined).toBe(7);
    expect(r.failed).toBe(0);
    const cfg = (id: string) => (scene.views[0].components as any[]).find((c: any) => c.id === id)!.config as any;
    const expectInline = (val: string) => `data:x;base64,${val.length}`;
    expect(cfg("c1").source).toBe(expectInline("/projects/snap-craft/icon.png"));
    expect(cfg("c2").source).toBe(expectInline("/a.mp4"));
    expect(cfg("c2").poster).toBe(expectInline("/a.jpg"));
    expect(cfg("c4").slides[0].imageUrl).toBe(expectInline("/s1.png"));
    expect(cfg("c5").source).toBe("data:image/png;base64,ZZZ"); // 未动
    expect(cfg("c6").content).toBe("hi"); // 未动
  });

  it("resolver 全部失败 → 原值保留并计 failed", async () => {
    const resolver: AssetResolver = async () => null;
    const scene = makeScene();
    const r = await inlineReverseAssets(scene, resolver);
    expect(r.inlined).toBe(0);
    expect(r.failed).toBe(7);
    const cfg = (id: string) => (scene.views[0].components as any[]).find((c: any) => c.id === id)!.config as any;
    expect(cfg("c1").source).toBe("/projects/snap-craft/icon.png"); // 原值
  });

  it("resolver 为空 → 零计数且不动任何 config（legacy / reverse_remap 零回归）", async () => {
    const scene = makeScene();
    const before = JSON.stringify(scene);
    const r = await inlineReverseAssets(scene, null);
    expect(r).toEqual({ inlined: 0, failed: 0 });
    expect(JSON.stringify(scene)).toBe(before);
  });

  it("favicon：采集期 loopback 绝对 URL → 内联 data URI（2026-11-19 全站 favicon 死链根治）", async () => {
    const resolver: AssetResolver = async (url) => (url.startsWith("data:") ? null : `data:x;base64,${url.length}`);
    const scene = makeScene();
    (scene.views[0].canvasConfig as any).metadata = { favicon: "http://127.0.0.1:50872/favicon.svg" };
    const r = await inlineReverseAssets(scene, resolver);
    expect(r.inlined).toBe(8); // 7 资源键 + 1 favicon
    expect((scene.views[0].canvasConfig as any).metadata.favicon).toBe("data:x;base64,34");
  });

  it("favicon：已是 data: 内联 → 跳过；resolver 失败 → 原值保留计 failed", async () => {
    const scene = makeScene();
    (scene.views[0].canvasConfig as any).metadata = { favicon: "data:image/svg+xml;base64,AAA" };
    const r1 = await inlineReverseAssets(scene, async () => "data:x;base64,Y");
    expect(r1.inlined).toBe(7); // favicon 已是 data:，不计
    expect((scene.views[0].canvasConfig as any).metadata.favicon).toBe("data:image/svg+xml;base64,AAA");

    const scene2 = makeScene();
    (scene2.views[0].canvasConfig as any).metadata = { favicon: "http://127.0.0.1:50872/favicon.svg" };
    const r2 = await inlineReverseAssets(scene2, async () => null);
    expect(r2.failed).toBe(8);
    expect((scene2.views[0].canvasConfig as any).metadata.favicon).toBe("http://127.0.0.1:50872/favicon.svg");
  });
});
