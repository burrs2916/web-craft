// @ts-nocheck
// @vitest-environment jsdom
/**
 * tree-menu 远程数据动态加载端到端行为锁（2026-10-24 用户审计「远程数据加载是否实现」）。
 *
 * 此前 tree-menu 的远程加载只有字符串级断言（parity ⑧ normalize 字段 / ⑩ __renderMenu 接线），
 * 没有任何测试真跑过 fetch → 归一 → 渲染链路。本文件 stub window.fetch 全链路驱动：
 *
 * A. 整树接口模式（dataMode=api）：fetch → loader normalize（别名 children|nodes|items 兼容 +
 *    linkType/href 透传）→ root.__tree → __renderMenu 渲染整树；
 * B. apiDataPath 嵌套取值；
 * C. 接口失败 → 诚实空态（不渲染假数据）；
 * D. 懒加载展开：static + lazyUrl → 点分支 → loadInto → URL 模板 {key}/{value}/{label} →
 *    normalize → mergeLazyKids → renderNow 子行就位 + data-loaded；
 * E. 懒加载空结果 → 认定叶子（data-leaf、摘 data-branch、不再请求）；
 * F. 懒加载失败 → hint is-error → 再点重试（fetch 两次）；
 * G. 懒加载认证：authEnabled + localStorage token → Authorization: Bearer；
 * H. 懒加载 POST：请求体 {key,value,label} + Content-Type: application/json。
 */
import { describe, test, expect, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink: any = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-menu", name: "mn",
    transform: createDefaultTransform({ x: 0, y: 0, width: 220, height: 400 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: JSON.stringify([{ label: "静态项" }]), showIcon: true, ...config },
  };
  return getCodegen("tree-menu")!(comp, sink as never);
};

/* ── fetch stub（脚本里裸 fetch 经作用域链落到 globalThis）── */
type FetchCall = { url: string; init: any };
let fetchCalls: FetchCall[] = [];
let fetchImpl: (url: string, init: any) => Promise<any> = async () => ({ ok: true, json: async () => [] });
const stubFetch = () => {
  fetchCalls = [];
  (globalThis as any).fetch = (url: string, init: any) => {
    fetchCalls.push({ url: String(url), init });
    return fetchImpl(url, init);
  };
};

const bootErrors: string[] = [];
function boot(html: string) {
  document.documentElement.innerHTML = html;
  window.onerror = (m: any) => { bootErrors.push(String(m)); };
  for (const s of Array.from(document.querySelectorAll("script"))) {
    try { eval(s.textContent || ""); }
    catch (e: any) { bootErrors.push(e?.message ?? String(e)); }
  }
}
const root = () => document.querySelector('[role="tree"]') as HTMLElement | null;
const rowKeys = () =>
  Array.from((root() as HTMLElement).querySelectorAll("[data-key]")).map((e) => e.getAttribute("data-key"));
const rowOf = (key: string) => (root() as HTMLElement).querySelector(`[data-key="${key}"]`) as HTMLElement;
const click = (el: HTMLElement) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  document.documentElement.innerHTML = "";
  window.onerror = null;
  bootErrors.length = 0;
  try { localStorage.removeItem("token"); } catch (e) {}
  delete (globalThis as any).fetch;
});

describe("tree-menu 整树接口模式（dataMode=api，2026-10-24）", () => {
  const API_DATA = [
    { label: "仪表盘", href: "/dashboard" },
    { label: "系统管理", nodes: [{ label: "用户管理", href: "/users" }] },
  ];

  test("① fetch 到达 → 归一渲染整树（children 别名 nodes 兼容 + href 透传成链接）", async () => {
    stubFetch();
    fetchImpl = async () => ({ ok: true, json: async () => JSON.parse(JSON.stringify(API_DATA)) });
    boot(render({ apiUrl: "/api/menu", dataMode: "api" }));
    await wait(30);
    expect(bootErrors, "boot 不应抛错").toHaveLength(0);
    // DFS 键序：仪表盘(0) 无子、系统管理(1) 有子 → 0, 1, 1-0
    expect(rowKeys(), "接口数据应渲染整树（默认全展开）").toEqual(["0", "1", "1-0"]);
    expect(root()!.innerHTML, "节点文案应渲染").toContain("用户管理");
    expect(rowOf("0").getAttribute("data-href"), "href 应透传为 url 链接属性").toBe("/dashboard");
    expect(fetchCalls, "apiInterval=0 应只请求一次").toHaveLength(1);
    expect(fetchCalls[0].url, "应请求配置的 apiUrl").toBe("/api/menu");
  });

  test("② apiDataPath 嵌套取值：从 {code,data:{list}} 里挖出树数组", async () => {
    stubFetch();
    fetchImpl = async () => ({ ok: true, json: async () => ({ code: 0, data: { list: JSON.parse(JSON.stringify(API_DATA)) } }) });
    boot(render({ apiUrl: "/api/menu", dataMode: "api", apiDataPath: "data.list" }));
    await wait(30);
    expect(rowKeys(), "嵌套路径取值后应渲染整树").toEqual(["0", "1", "1-0"]);
  });

  test("③ 接口失败 → 诚实空态（不渲染、不出假数据）", async () => {
    stubFetch();
    fetchImpl = async () => ({ ok: false, json: async () => ({}) });
    boot(render({ apiUrl: "/api/menu", dataMode: "api", emptyText: "暂无菜单" }));
    await wait(30);
    expect(rowKeys(), "失败不应渲染任何行").toEqual([]);
    expect(root()!.textContent, "应保留空态文案").toContain("暂无菜单");
  });
});

describe("tree-menu 懒加载子层（lazyUrl，2026-10-24）", () => {
  const LAZY_DATA = [{ label: "A", value: "a1" }, { label: "B" }];

  const lazyRender = (extra: Record<string, unknown> = {}) =>
    render({ data: JSON.stringify(LAZY_DATA), lazyUrl: "/api/children?k={key}&v={value}&l={label}", ...extra });

  test("④ 展开无子分支 → 请求子层 → merge 后子行就位 + data-loaded + hint 清空", async () => {
    stubFetch();
    fetchImpl = async () => ({ ok: true, json: async () => [{ label: "A-1", value: "x" }] });
    boot(lazyRender());
    expect(bootErrors, "boot 不应抛错").toHaveLength(0);
    // 懒加载开启 → 无 children 且非 isLeaf 的节点都是可展开分支
    expect(rowKeys()).toEqual(["0", "1"]);
    expect(rowOf("0").getAttribute("data-branch"), "非叶子无子节点应标记为分支").toBe("1");
    click(rowOf("0"));
    await wait(30);
    expect(bootErrors, "懒加载不应抛错").toHaveLength(0);
    expect(fetchCalls, "应请求一次子层").toHaveLength(1);
    expect(fetchCalls[0].url, "URL 模板应替换 {key}/{value}/{label}")
      .toBe("/api/children?k=0&v=a1&l=A");
    expect(rowKeys(), "子层应 merge 后渲染").toEqual(["0", "0-0", "1"]);
    expect(rowOf("0").getAttribute("data-loaded"), "父节点应标记已加载").toBe("1");
    expect(rowOf("0").querySelector('[class*="-hint"]')!.textContent, "加载提示应清空").toBe("");
    expect(root()!.textContent, "子节点文案应渲染").toContain("A-1");
  });

  test("⑤ 空结果 → 认定叶子：摘 data-branch、标 data-leaf、再点不再请求", async () => {
    stubFetch();
    fetchImpl = async () => ({ ok: true, json: async () => [] });
    boot(lazyRender());
    click(rowOf("0"));
    await wait(30);
    expect(rowOf("0").getAttribute("data-leaf"), "空结果应认定叶子").toBe("1");
    expect(rowOf("0").getAttribute("data-branch"), "叶子应摘除分支标记").toBeNull();
    expect(rowKeys(), "空子层不渲染行").toEqual(["0", "1"]);
    const n = fetchCalls.length;
    click(rowOf("0"));
    await wait(30);
    expect(fetchCalls.length, "叶子再点不应再请求").toBe(n);
  });

  test("⑥ 请求失败 → hint 错误态 → 再点同一行重试成功", async () => {
    stubFetch();
    let calls = 0;
    fetchImpl = async () => {
      calls += 1;
      if (calls === 1) throw new Error("network down");
      return { ok: true, json: async () => [{ label: "A-1" }] };
    };
    boot(lazyRender());
    click(rowOf("0"));
    await wait(30);
    /* ⚠️ hint 查找用 [class*="-hint"]：失败态 class="…-hint is-error"，$= 结尾匹配会失配 */
    const hint = rowOf("0").querySelector('[class*="-hint"]')!;
    expect(hint.textContent, "失败应显示错误文案").toContain("加载失败");
    expect(hint.classList.contains("is-error"), "hint 应带错误态类").toBe(true);
    expect(rowKeys(), "失败不应渲染子行").toEqual(["0", "1"]);
    click(rowOf("0"));
    await wait(30);
    expect(fetchCalls.length, "重试应发第二次请求").toBe(2);
    expect(rowKeys(), "重试成功后子行应渲染").toEqual(["0", "0-0", "1"]);
    expect(rowOf("0").querySelector('[class*="-hint"]')!.textContent, "成功后 hint 应清空").toBe("");
  });

  test("⑦ 认证：authEnabled + localStorage token → Authorization: Bearer 头", async () => {
    stubFetch();
    fetchImpl = async () => ({ ok: true, json: async () => [{ label: "A-1" }] });
    try { localStorage.setItem("token", "T1"); } catch (e) {}
    boot(lazyRender({ authEnabled: true }));
    click(rowOf("0"));
    await wait(30);
    expect(fetchCalls[0].init.headers.Authorization, "应注入 Bearer Token").toBe("Bearer T1");
  });

  test("⑧ POST 方法：请求体 {key,value,label} + JSON Content-Type", async () => {
    stubFetch();
    fetchImpl = async () => ({ ok: true, json: async () => [{ label: "A-1" }] });
    boot(lazyRender({ lazyMethod: "POST" }));
    click(rowOf("0"));
    await wait(30);
    expect(fetchCalls[0].init.method, "应使用配置的 POST").toBe("POST");
    expect(JSON.parse(fetchCalls[0].init.body), "请求体应带 key/value/label").toEqual({ key: "0", value: "a1", label: "A" });
    expect(fetchCalls[0].init.headers["Content-Type"], "应补 JSON Content-Type").toBe("application/json");
  });

  test("⑨ 整树接口未配 lazyUrl → 自动派生子层地址 apiUrl?value={value}（与编辑区同口径，2026-10-26 补）", async () => {
    stubFetch();
    fetchImpl = async (url: string) => {
      if (String(url).indexOf("value=") >= 0) return { ok: true, json: async () => [{ label: "B子", href: "/b1" }] };
      return { ok: true, json: async () => [{ label: "A", nodes: [{ label: "A1" }] }, { label: "B", value: "b1" }] };
    };
    boot(render({ dataMode: "api", apiUrl: "/api/tree" }));
    await wait(30);
    // B 无 children 非叶子 → 编辑区口径下可懒加载展开，发布端也应同判据
    expect(rowOf("1").getAttribute("data-branch"), "B 应标记为分支").toBe("1");
    click(rowOf("1"));
    await wait(30);
    expect(
      fetchCalls.some((c) => c.url.indexOf("/api/tree?value=") >= 0),
      "应请求派生地址 apiUrl?value={value}",
    ).toBe(true);
    expect(rowKeys(), "子层应合并渲染").toContain("1-0");
  });
});
