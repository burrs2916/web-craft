/**
 * 刀 74 · asset_import 闸门半段的锁（解耦后才锁得住的那部分）。
 *
 * 这一层锁的是"素材能不能进库、进哪个站点"的裁决，**不锁上传本身**：
 * `media_upload` 要真 Tauri + 真站点工作目录，headless 里造出来的"上传成功"是台账
 * 反复点名的假成功（接手卡 §3 明确把"素材上传"列在真机独占里）。所以这里的探针是一个
 * **计数用的假内核**：它能证明的是调用次数/次数为 0/顺序/参数，不能证明文件落过盘。
 *
 * 六条不许漂：
 * 1. 闸门拒绝 ⇒ 上传内核调用数**必须为 0**（先试再说 = 污染站点媒体库）；
 * 2. paths 只认非空字符串，畸形包（缺键/非数组/全空/非字符串）一律 BAD_ARGS；
 * 3. 单次上限 50 是边界值：50 放行、51 拒绝且文案要求分批；
 * 4. 站点只有两个来源：args.siteId > 当前场景 metadata.boundSiteId；都没有 ⇒ WC_CANVAS_NO_SITE
 *    （kickoffBrief §二 与 preflight.no_site_binding 都指着这个码，改了要同步）；
 * 5. metadata.boundSiteId 是 Record<string, unknown> 里的无护栏值 ⇒ 非字符串**不许抛异常**
 *    （旧写法 .trim() 直接 TypeError，AI 只收到 WC_CANVAS_HOST 一句看不懂的话）；
 * 6. host 里不得再出现 mediaUpload 的**直接调用** —— 闸门前置在结构上被绑住。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import {
  ASSET_IMPORT_HOW_TO_USE,
  ASSET_IMPORT_MAX_FILES,
  assetFilenameOf,
  gateAssetImport,
  runAssetImport,
  type AssetImportSceneLike,
  type AssetImportUpload,
} from "../assetGate";

const SCENES: AssetImportSceneLike[] = [
  { id: "scene_bound", metadata: { boundSiteId: "site-a" } },
  { id: "scene_unbound", metadata: {} },
  { id: "scene_dirty_num", metadata: { boundSiteId: 9527 } },
  { id: "scene_dirty_obj", metadata: { boundSiteId: { id: "site-a" } } },
];

/** 只计数的假内核：证明"有没有被叫、叫了几次、传了什么"，不证明文件进了库 */
function spyUpload() {
  const calls: Array<{ siteId: string; sourcePath: string; filename: string }> = [];
  const fn: AssetImportUpload = vi.fn(async (p) => {
    calls.push(p);
    return { id: `asset_${calls.length}`, storage_path: `media/2026/11/${calls.length}.png`, mime_type: "image/png", width: 10, height: 10 };
  }) as AssetImportUpload;
  return { fn, calls };
}

describe("asset_import 闸门：畸形参数一律挡在库外", () => {
  it.each([
    ["缺 paths 键", {}],
    ["paths 不是数组", { paths: "/tmp/a.png" }],
    ["paths 是空数组", { paths: [] }],
    ["paths 全是空白", { paths: ["", "   ", "\t"] }],
    ["paths 全是非字符串", { paths: [123, null, {}, []] }],
  ])("%s ⇒ WC_CANVAS_BAD_ARGS", (_name: string, args: Record<string, unknown>) => {
    const d = gateAssetImport({ args: { siteId: "site-a", ...args }, sceneId: "scene_bound", scenes: SCENES });
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.error).toMatch(/^WC_CANVAS_BAD_ARGS: /);
  });

  it("上限是边界值：50 放行、51 拒绝并点名分批", () => {
    const at = gateAssetImport({ args: { siteId: "site-a", paths: Array.from({ length: ASSET_IMPORT_MAX_FILES }, (_, i) => `/tmp/${i}.png`) }, sceneId: null, scenes: [] });
    expect(at.ok).toBe(true);
    const over = gateAssetImport({ args: { siteId: "site-a", paths: Array.from({ length: ASSET_IMPORT_MAX_FILES + 1 }, (_, i) => `/tmp/${i}.png`) }, sceneId: null, scenes: [] });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error).toContain("分批");
    expect(ASSET_IMPORT_MAX_FILES).toBe(50);
  });

  it("闸门拒绝 ⇒ 一次都不碰上传内核（这条是本轮解耦真正想锁的性质）", async () => {
    const { fn, calls } = spyUpload();
    const out = await runAssetImport({ args: { paths: ["", "  "] }, sceneId: "scene_unbound", scenes: SCENES }, fn);
    expect(out.ok).toBe(false);
    expect(calls).toHaveLength(0);
    expect(fn).toHaveBeenCalledTimes(0);
  });
});

describe("asset_import 闸门：站点只有两个来源", () => {
  it("args.siteId 优先于场景绑定（AI 从 kickoffBrief 拿到的 siteId 就是权威）", () => {
    const d = gateAssetImport({ args: { siteId: " site-b ", paths: ["/tmp/a.png"] }, sceneId: "scene_bound", scenes: SCENES });
    expect(d.ok && d.siteId).toBe("site-b");
  });

  it("args.siteId 空白 ⇒ 回落当前场景 metadata.boundSiteId", () => {
    const d = gateAssetImport({ args: { siteId: "  ", paths: ["/tmp/a.png"] }, sceneId: "scene_bound", scenes: SCENES });
    expect(d.ok && d.siteId).toBe("site-a");
  });

  it.each([
    ["场景未绑站点", "scene_unbound"],
    ["场景不在表里", "scene_missing"],
    ["编辑器无场景", null],
  ])("%s ⇒ WC_CANVAS_NO_SITE 并给出改道指引", (_name: string, sceneId: string | null) => {
    const d = gateAssetImport({ args: { paths: ["/tmp/a.png"] }, sceneId, scenes: SCENES });
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.error).toMatch(/^WC_CANVAS_NO_SITE: /);
      expect(d.error).toContain("siteId");
    }
  });

  it.each([
    ["数字", "scene_dirty_num"],
    ["对象", "scene_dirty_obj"],
  ])("boundSiteId 是脏值（%s）⇒ 明确拒绝，绝不抛 TypeError", (_name: string, sceneId: string) => {
    // 旧写法是 (bound as string | undefined)?.trim()：脏值在此处炸成 WC_CANVAS_HOST: xxx.trim is not a function
    const d = gateAssetImport({ args: { paths: ["/tmp/a.png"] }, sceneId, scenes: SCENES });
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.error).toMatch(/^WC_CANVAS_NO_SITE: /);
      // 账要说准：这条不是"没绑站点"，是"绑了但值不是字符串"，AI 转述给用户的是两件事
      expect(d.error).toContain("不是字符串");
    }
  });

  it("真·未绑站点 ⇒ 文案只说没绑定，不许冒用脏值那条话", () => {
    const d = gateAssetImport({ args: { paths: ["/tmp/a.png"] }, sceneId: "scene_unbound", scenes: SCENES });
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.error).not.toContain("不是字符串");
  });

  it("脏值不挡住显式的好 siteId（闸门不越权替用户判断参数）", () => {
    const d = gateAssetImport({ args: { siteId: "site-a", paths: ["/tmp/a.png"] }, sceneId: "scene_dirty_num", scenes: SCENES });
    expect(d.ok && d.siteId).toBe("site-a");
  });
});

describe("asset_import 闸门：放行后交给内核的东西", () => {
  it("paths 会 trim（AI 常带尾随空格）且顺序原样", () => {
    const d = gateAssetImport({ args: { siteId: "site-a", paths: [" /tmp/b.png ", "/tmp/a.png"] }, sceneId: null, scenes: [] });
    expect(d.ok && d.paths).toEqual(["/tmp/b.png", "/tmp/a.png"]);
  });

  it("filename 取 basename：POSIX 与 Windows 分隔符都不把整条路径当文件名", () => {
    expect(assetFilenameOf("/Users/x/proj/img/logo@2x.png")).toBe("logo@2x.png");
    expect(assetFilenameOf("C:\\Users\\x\\proj\\img\\logo.png")).toBe("logo.png");
    expect(assetFilenameOf("logo.png")).toBe("logo.png");
    // 目录斜杠：取到的是目录名（不是文件名）—— 这条不影响正确性，Rust 侧 stat/copy 会把
    // "它其实是个目录"如实报进 failed[]；只有整条都是分隔符时才退到占位名 "asset"。
    expect(assetFilenameOf("/tmp/dir/")).toBe("dir");
    expect(assetFilenameOf("/")).toBe("asset");
  });

  it("按序逐条上传，siteId 一律是闸门定的那一个", async () => {
    const { fn, calls } = spyUpload();
    const out = await runAssetImport({ args: { paths: ["/tmp/1.png", "/tmp/2.png"], siteId: "site-a" }, sceneId: "scene_bound", scenes: SCENES }, fn);
    expect(out.ok).toBe(true);
    expect(calls.map((c) => c.sourcePath)).toEqual(["/tmp/1.png", "/tmp/2.png"]);
    expect(calls.every((c) => c.siteId === "site-a")).toBe(true);
    expect(calls.map((c) => c.filename)).toEqual(["1.png", "2.png"]);
  });

  it("单条失败只进 failed[]，不中断其它条、也不把整包说成 ok=false", async () => {
    const calls: string[] = [];
    const failing: AssetImportUpload = async (p) => {
      calls.push(p.sourcePath);
      if (p.sourcePath === "/tmp/bad.png") throw new Error("site site-a not found");
      return { id: "ok", storage_path: "media/2026/11/ok.png", mime_type: "image/png", width: null, height: null };
    };
    const out = await runAssetImport({ args: { siteId: "site-a", paths: ["/tmp/ok.png", "/tmp/bad.png"] }, sceneId: null, scenes: [] }, failing);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.data.imported).toHaveLength(1);
      expect(out.data.failed).toEqual([{ path: "/tmp/bad.png", error: "site site-a not found" }]);
      expect(out.data.howToUse).toBe(ASSET_IMPORT_HOW_TO_USE);
    }
    expect(calls).toHaveLength(2);
  });

  it("回包自带的用法约束不许漂：只准写站点相对路径、失败不许静默换图", () => {
    expect(ASSET_IMPORT_HOW_TO_USE).toContain("config.source");
    expect(ASSET_IMPORT_HOW_TO_USE).toContain("本地绝对路径");
    expect(ASSET_IMPORT_HOW_TO_USE).toContain("不要静默换图");
  });
});

describe("asset_import 闸门：旧契约的 kind / source 不许再被当成入参", () => {
  // P1-14：契约曾写 kind/source 且必填，而闸门**只读 paths/siteId** ⇒
  // 外部 Agent 按契约调过来必然失败，且错误信息还说「需要 paths」—— 键名错位。
  it("传了旧键 kind/source ⇒ 错误文案点名「旧契约的键」并给出 paths 出路", () => {
    const d = gateAssetImport({
      args: { siteId: "site-a", kind: "image", source: "/tmp/a.png" },
      sceneId: "scene_bound",
      scenes: SCENES,
    });
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.error).toMatch(/^WC_CANVAS_BAD_ARGS: /);
      expect(d.error).toContain("kind / source");
      expect(d.error).toContain("paths");
    }
  });

  it("旧键不能被当成隐式 paths（不许悄悄替调用方猜素材文件）", () => {
    const d = gateAssetImport({
      args: { siteId: "site-a", source: "/tmp/a.png" },
      sceneId: "scene_bound",
      scenes: SCENES,
    });
    expect(d.ok).toBe(false);
  });
});

describe("asset_import 闸门：远程来源 urls（P1-14b）", () => {
  it("urls 必须是 http/https 的完整地址（形态校验；SSRF 真防线在 Rust）", () => {
    for (const bad of ["file:///etc/passwd", "javascript:alert(1)", "not a url", "/tmp/a.png", "ftp://x.test/a.png"]) {
      const d = gateAssetImport({
        args: { siteId: "site-a", urls: [bad] },
        sceneId: "scene_bound",
        scenes: SCENES,
      });
      expect(d.ok, `${bad} 必须被拒`).toBe(false);
      if (!d.ok) expect(d.error).toMatch(/^WC_CANVAS_BAD_ARGS: /);
    }
  });

  it("urls 合法 ⇒ 放行并原样交给编排（trim 后的地址）", () => {
    const d = gateAssetImport({
      args: { siteId: "site-a", urls: [" https://cdn.test/a.png "] },
      sceneId: "scene_bound",
      scenes: SCENES,
    });
    expect(d.ok).toBe(true);
    expect(d.ok && d.urls).toEqual(["https://cdn.test/a.png"]);
  });

  it("paths 与 urls 至少给一个（两个都空 ⇒ 明确说清两个出口）", () => {
    const d = gateAssetImport({ args: { siteId: "site-a" }, sceneId: "scene_bound", scenes: SCENES });
    expect(d.ok).toBe(false);
    if (!d.ok) {
      expect(d.error).toContain("paths");
      expect(d.error).toContain("urls");
    }
  });

  it("上限是 paths + urls 合计 50", () => {
    const half = Array.from({ length: 30 }, (_, i) => `/tmp/${i}.png`);
    const urls = Array.from({ length: 30 }, (_, i) => `https://cdn.test/${i}.png`);
    const d = gateAssetImport({
      args: { siteId: "site-a", paths: half, urls },
      sceneId: "scene_bound",
      scenes: SCENES,
    });
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.error).toContain("合计");
  });
});

describe("asset_import 编排：远程来源逐条回，不影响本地那批", () => {
  function spyRemote(failUrls: string[] = []) {
    const calls: Array<{ siteId: string; url: string }> = [];
    const fn = async (p: { siteId: string; url: string }) => {
      calls.push(p);
      if (failUrls.includes(p.url)) throw new Error("内网地址被拦截");
      return { id: `r_${calls.length}`, storage_path: `media/2026/11/r${calls.length}.png`, mime_type: "image/png", width: 1, height: 1 };
    };
    return { fn, calls };
  }

  it("urls 走远程内核，本地仍走本地上传内核（两条路各走各的）", async () => {
    const remote = spyRemote();
    const localCalls: string[] = [];
    const upload = async (p: { sourcePath: string }) => {
      localCalls.push(p.sourcePath);
      return { id: "l1", storage_path: "media/2026/11/l1.png", mime_type: "image/png", width: 1, height: 1 };
    };
    const out = await runAssetImport(
      { args: { siteId: "site-a", paths: ["/tmp/a.png"], urls: ["https://cdn.test/a.png"] }, sceneId: null, scenes: [] },
      upload,
      remote.fn,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(remote.calls).toEqual([{ siteId: "site-a", url: "https://cdn.test/a.png" }]);
    expect(localCalls).toEqual(["/tmp/a.png"]);
    expect(out.data.imported.map((r) => r.origin).sort()).toEqual(["local", "remote"]);
    // 回包要能看出每条素材的来源（本地路径 or URL）
    const remoteRow = out.data.imported.find((r) => r.origin === "remote")!;
    expect(remoteRow.path).toBe("https://cdn.test/a.png");
  });

  it("远程失败逐条回（不中断本地那批，也不把整包说成失败）", async () => {
    const remote = spyRemote(["https://cdn.test/bad.png"]);
    const out = await runAssetImport(
      { args: { siteId: "site-a", paths: ["/tmp/ok.png"], urls: ["https://cdn.test/bad.png", "https://cdn.test/good.png"] }, sceneId: null, scenes: [] },
      async () => ({ id: "l1", storage_path: "media/2026/11/l1.png", mime_type: "image/png", width: 1, height: 1 }),
      remote.fn,
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.data.failed).toEqual([{ path: "https://cdn.test/bad.png", error: "内网地址被拦截" }]);
    expect(out.data.imported).toHaveLength(2);
  });

  it("没有远程内核 ⇒ 远程项如实进 failed（绝不许假装导入成功）", async () => {
    const out = await runAssetImport(
      { args: { siteId: "site-a", urls: ["https://cdn.test/a.png"] }, sceneId: null, scenes: [] },
      async () => ({ id: "l1", storage_path: "media/2026/11/l1.png", mime_type: "image/png", width: 1, height: 1 }),
    );
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.data.imported).toHaveLength(0);
    expect(out.data.failed).toHaveLength(1);
    expect(out.data.failed[0].error).toContain("没有远程素材导入能力");
  });

  it("闸门拒绝 ⇒ 连远程内核都不许被叫（零副作用性质对远程同样成立）", async () => {
    const remote = spyRemote();
    const out = await runAssetImport(
      { args: { siteId: "site-a", urls: ["file:///etc/passwd"] }, sceneId: null, scenes: [] },
      async () => ({ id: "l1", storage_path: "media/2026/11/l1.png", mime_type: "image/png", width: 1, height: 1 }),
      remote.fn,
    );
    expect(out.ok).toBe(false);
    expect(remote.calls).toHaveLength(0);
  });
});

describe("asset_import 的结构性护栏", () => {
  it("host 里不得再有 mediaUpload 的直接调用 —— 上传只能发生在闸门之后", () => {
    const host = readFileSync("src/canvasops/host.tsx", "utf8");
    expect(host).not.toMatch(/mediaUpload\s*\(/);
    expect(host).toContain("runAssetImport");
    expect(host).toContain('"asset_import"');
  });
});
