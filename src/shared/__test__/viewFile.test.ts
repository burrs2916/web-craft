import { describe, it, expect } from "vitest";
import {
  legacyScaffoldNames,
  legacyStaticSlug,
  normalizeViewPath,
  viewFileMap,
  viewHtmlFile,
  viewPageHref,
  viewPathSlug,
  viewRoutePath,
  viewScaffoldNames,
  type ViewFileRef,
} from "../viewFile";

const v = (id: string, name: string, path?: string): ViewFileRef =>
  path === undefined ? { id, name } : { id, name, path };

describe("S3-legacy 孪生锁：无 path 时各消费者拿到自己原来的结果", () => {
  it("静态文件名 = 原 engine slugify（保留中文，首页恒 index.html）", () => {
    expect(viewHtmlFile(v("a", "首页"), 0)).toBe("index.html");
    // 中文名逐字节保持 legacy：CJK 不在剔除集内
    expect(viewHtmlFile(v("b", "首页"), 1)).toBe("首页.html");
    expect(viewHtmlFile(v("c", "About Us"), 2)).toBe("about-us.html");
    expect(viewHtmlFile(v("d", "价格/Price"), 3)).toBe("价格-price.html");
    // 空名/纯符号名兜底 "page"（与两处 legacy 一致）
    expect(legacyStaticSlug("！！！")).toBe("page");
    expect(viewHtmlFile(v("e", ""), 1)).toBe("page.html");
  });

  it("脚手架命名 = 原 deriveViewInfo（ASCII → Pascal/kebab，非 ASCII → PageN/page-N）", () => {
    expect(viewScaffoldNames(v("b", "About Us"), 1)).toEqual({
      componentName: "AboutUs",
      fileName: "about-us",
    });
    // 注意 componentName 是 "Mycomponent" 而非 "MyComponent"：legacy toPascalCase 对
    // 已 Pascal 化的名字会把首字母后全部转小写。共享层逐字节复刻，不改既有产物行为。
    expect(viewScaffoldNames(v("c", "MyComponent"), 2)).toEqual({
      componentName: "Mycomponent",
      fileName: "my-component",
    });
    expect(viewScaffoldNames(v("d", "首页"), 1)).toEqual({
      componentName: "Page2",
      fileName: "page-2",
    });
    expect(viewRoutePath(v("d", "首页"), 1)).toBe("/page-2");
    expect(viewRoutePath(v("b", "About Us"), 1)).toBe("/about-us");
    expect(viewRoutePath(v("a", "首页"), 0)).toBe("/");
    // legacyScaffoldNames 直接可测（第 0 位也按 N=index+1 计算，由调用方决定用法）
    expect(legacyScaffoldNames("首页", 0)).toEqual({ componentName: "Page1", fileName: "page-1" });
  });

  it("两套 legacy 对同一个中文视图给出不同名字（这是历史事实，不是本刀引入）", () => {
    const view = v("b", "首页");
    expect(viewHtmlFile(view, 1)).toBe("首页.html");
    expect(`${viewScaffoldNames(view, 1).fileName}.html`).toBe("page-2.html");
  });
});

describe("S3-path 归一：有 path 时四链同名", () => {
  it("中文页名 + 站内路径 → 静态名/脚手架名/SPA 路由/菜单链接全部落在同一 slug", () => {
    const pricing = v("v2", "价格方案", "/pricing");
    const slug = viewPathSlug(pricing, 1);
    expect(slug).toBe("pricing");
    const html = viewHtmlFile(pricing, 1);
    const scaffold = viewScaffoldNames(pricing, 1);
    const route = viewRoutePath(pricing, 1);
    const href = viewPageHref("v2", [v("v1", "首页", "/"), pricing]);

    expect(html).toBe("pricing.html");
    expect(scaffold).toEqual({ componentName: "Pricing", fileName: "pricing" });
    expect(route).toBe("/pricing");
    expect(href).toBe(html); // 菜单烘的链接与静态产物文件名字节相同
  });

  it("多级路径 / 编码路径 / 带 .html 后缀都能派生稳定 slug", () => {
    expect(viewPathSlug(v("x", "文章", "/blog/hello-world"), 2)).toBe("blog-hello-world");
    expect(viewPathSlug(v("x", "文章", "/%E4%BB%B7%E6%A0%BC"), 3)).toBe("page-4"); // 纯非 ASCII 段 → page-(index+1)
    expect(viewPathSlug(v("x", "关于", "/about.html"), 1)).toBe("about");
    expect(viewPathSlug(v("x", "关于", "/About"), 1)).toBe("about");
  });

  it("根路径派生 home；首位仍恒 index.html（两者语义自洽）", () => {
    const home = v("v1", "首页", "/");
    expect(viewPathSlug(home, 0)).toBe("home");
    expect(viewHtmlFile(home, 0)).toBe("index.html");
    expect(viewRoutePath(home, 0)).toBe("/");
    // 非首位的根路径页（理论上不该出现，但必须给出确定结果而不是 collide 首页）
    expect(viewHtmlFile(home, 1)).toBe("home.html");
    expect(viewRoutePath(home, 1)).toBe("/home");
  });
});

describe("S3-path 净化：脏 path 一律退回 legacy，绝不产出指向不存在的链接", () => {
  it("normalizeViewPath 采纳与拒绝", () => {
    expect(normalizeViewPath("/pricing")).toBe("/pricing");
    expect(normalizeViewPath("pricing")).toBe("/pricing"); // 缺前斜杠补上
    expect(normalizeViewPath("/pricing/")).toBe("/pricing"); // 尾斜杠裁掉
    expect(normalizeViewPath("/a//b")).toBe("/a/b"); // 重复斜杠折叠
    expect(normalizeViewPath("/pricing?utm=1#top")).toBe("/pricing"); // query/hash 剥离
    expect(normalizeViewPath("/")).toBe("/");

    // 拒绝项（返回 null → 调用方走 legacy）
    expect(normalizeViewPath(undefined)).toBeNull();
    expect(normalizeViewPath("")).toBeNull();
    expect(normalizeViewPath("   ")).toBeNull();
    expect(normalizeViewPath(42)).toBeNull();
    expect(normalizeViewPath("//evil.com/x")).toBeNull(); // 协议相对
    expect(normalizeViewPath("https://x.com/y")).toBeNull(); // 外链
    expect(normalizeViewPath("mailto:a@b.c")).toBeNull();
    expect(normalizeViewPath("../secret")).toBeNull(); // 目录回溯
    expect(normalizeViewPath("/a/../../b")).toBeNull();
    expect(normalizeViewPath("/a\u0000b")).toBeNull(); // 控制字符
    expect(normalizeViewPath("/a\\b")).toBeNull(); // 反斜杠
  });

  it("脏 path 的视图退回 legacy 命名（产物零变化）", () => {
    const dirty = v("b", "首页", "https://evil.example/x");
    expect(viewPathSlug(dirty, 1)).toBeNull();
    expect(viewHtmlFile(dirty, 1)).toBe("首页.html");
    expect(viewScaffoldNames(dirty, 1)).toEqual({ componentName: "Page2", fileName: "page-2" });
  });
});

describe("S3-查表函数", () => {
  const views = [v("v1", "首页", "/"), v("v2", "价格", "/pricing"), v("v3", "关于", "/about")];

  it("viewFileMap 逐 view 派生，首位恒 index.html", () => {
    expect(viewFileMap(views)).toEqual({
      v1: "index.html",
      v2: "pricing.html",
      v3: "about.html",
    });
  });

  it("viewPageHref 找不到目标回 \"#\"（不烘假链接）", () => {
    expect(viewPageHref("nope", views)).toBe("#");
    expect(viewPageHref("v1", views)).toBe("index.html");
    expect(viewPageHref("v3", views)).toBe("about.html");
  });

  it("同名 path 的视图由调用方（反推装配层）负责唯一化，本层不静默改名", () => {
    // 两条 path 相同 → 文件名相同，这是 dedupeSlug 的职责边界（记录以免误判为 bug）
    const dup = [v("v1", "A", "/x"), v("v2", "B", "/x")];
    expect(viewFileMap(dup)).toEqual({ v1: "index.html", v2: "x.html" });
  });

  it("空 views 不抛异常", () => {
    expect(viewFileMap([])).toEqual({});
    expect(viewPageHref("a", [])).toBe("#");
  });
});
