/**
 * 数据源字段映射（responseMapping）+ 场景变量直读（text.bindVar）契约。
 *
 * 背景：动态站对接第三方 API 时，对方返回字段名（{name,pic,href}）与组件约定
 * 字段名（title/image/link）对不上 —— apiDataPath 只能"取子树"，不能"改名"。
 * 本轮两刀：
 *   ① SceneDataSource.responseMapping：sourcePath→targetKey **别名追加**（不删原始键，
 *      无侵入）；编辑端 useApiDataFetch 单点应用，发布端 dataLoader 骨架 + scaffold
 *      绑定通道 + 各组件调用点穿透；闸门 DS_KEYS 放行并校验条目形状。
 *   ② text.bindVar/bindVarPath：场景变量直读 —— callApi onSuccessWriteVar 写变量后
 *      展示侧"最后一公里"不再需要两个绑定绕行；变量有值即覆盖文本内容。
 *
 * 锁三件事：无映射产物零漂移；两端（编辑端 TS / 发布端内联 JS）同语义；脏配置诚实丢弃。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { applyResponseMapping, getPathValue, normalizeResponseMapping, RESPONSE_MAPPING_RUNTIME_JS } from "../../shared/responseMapping";
import { gateDataSource } from "../../canvasops/executor";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import type { SceneComponent } from "../../types/editor";

initBuiltinCodegens();

// ───────────────────────── ① 共享叶子：解析与应用 ─────────────────────────

describe("responseMapping · 共享叶子", () => {
  it("normalize：有效条目保留；脏条目（非对象/空路径/非字符串）丢弃；全无效 → undefined", () => {
    expect(normalizeResponseMapping([
      { sourcePath: "user.name", targetKey: "title" },
      null,
      { sourcePath: "", targetKey: "x" },
      { sourcePath: "a", targetKey: "  " },
      { sourcePath: 1, targetKey: "b" },
      { sourcePath: "ok", targetKey: "fine" },
    ])).toEqual([
      { sourcePath: "user.name", targetKey: "title" },
      { sourcePath: "ok", targetKey: "fine" },
    ]);
    expect(normalizeResponseMapping([])).toBeUndefined();
    expect(normalizeResponseMapping("junk")).toBeUndefined();
    expect(normalizeResponseMapping(undefined)).toBeUndefined();
  });

  it("apply：数组逐条、对象整体、标量透传；只追加别名不删原始键；sourcePath 缺失跳过", () => {
    const mapping = [{ sourcePath: "name", targetKey: "title" }, { sourcePath: "pic", targetKey: "image" }];
    const rows = [{ name: "A", pic: "/a.png", href: "/a" }, { name: "B", extra: 1 }];
    expect(applyResponseMapping(rows, mapping)).toEqual([
      { name: "A", pic: "/a.png", href: "/a", title: "A", image: "/a.png" },
      { name: "B", extra: 1, title: "B" },
    ]);
    expect(applyResponseMapping({ name: "x" }, mapping)).toEqual({ name: "x", title: "x" });
    expect(applyResponseMapping("scalar", mapping)).toBe("scalar");
    expect(applyResponseMapping(rows, undefined)).toBe(rows);
    // 点号路径取嵌套值
    expect(applyResponseMapping([{ meta: { v: 7 } }], [{ sourcePath: "meta.v", targetKey: "n" }])).toEqual([{ meta: { v: 7 }, n: 7 }]);
  });

  it("getPathValue：与 useApiDataFetch.getNestedValue 同语义（缺失返回 undefined）", () => {
    expect(getPathValue({ a: { b: { c: 1 } } }, "a.b.c")).toBe(1);
    expect(getPathValue({ a: null }, "a.b")).toBeUndefined();
    expect(getPathValue({}, "")).toBeUndefined();
    expect(getPathValue(null, "a")).toBeUndefined();
  });

  it("运行时 JS 与 TS 同语义：映射一个对象数组逐字对照（eval 内联，无 node 依赖）", () => {
    const fn = new Function(`${RESPONSE_MAPPING_RUNTIME_JS}; return __wcApplyMapping;`)();
    const mapping = [{ sourcePath: "user.name", targetKey: "title" }];
    const rows = [{ user: { name: "A" }, keep: true }, "scalar", null];
    expect(fn(rows, mapping)).toEqual([{ user: { name: "A" }, keep: true, title: "A" }, "scalar", null]);
    expect(fn(rows, null)).toBe(rows);
    // 与 TS applyResponseMapping 逐字对照
    expect(fn([{ user: { name: "A" } }], mapping)).toEqual(applyResponseMapping([{ user: { name: "A" } }], mapping));
  });
});

// ───────────────────────── ② 闸门：词表放行 + 形状校验 ─────────────────────────

describe("responseMapping · datasource 闸门", () => {
  it("有效映射整体收编进 accepted（按 normalize 后写回）", () => {
    const g = gateDataSource({ name: "源", dataMode: "api", apiUrl: "https://x/y", responseMapping: [{ sourcePath: "name", targetKey: "title" }, { junk: true }] }, false);
    expect(g.errors).toEqual([]);
    expect(g.accepted.responseMapping).toEqual([{ sourcePath: "name", targetKey: "title" }]);
  });

  it("形状不对（非数组/全无效）→ droppedKeys 点名，不静默吞掉", () => {
    const bad = gateDataSource({ name: "源", responseMapping: "not-an-array" }, false);
    expect(bad.accepted.responseMapping).toBeUndefined();
    expect(bad.droppedKeys.some((d) => d.key === "responseMapping")).toBe(true);

    const empty = gateDataSource({ name: "源", responseMapping: [{ sourcePath: "", targetKey: "x" }] }, false);
    expect(empty.accepted.responseMapping).toBeUndefined();
    expect(empty.droppedKeys.some((d) => d.key === "responseMapping")).toBe(true);
  });
});

// ───────────────────────── ③ 发布端：dataLoader 骨架 ─────────────────────────

describe("responseMapping · dataLoader 骨架", () => {
  it("dataLoader.ts / dataFetchParts 支持apiMapping；有映射内联运行时，无映射 var apiMapping=null 且产物不含运行时", async () => {
    const dl = await import("../dataLoader");
    const script = dl.dataLoaderScript({
      container: "var el=document.getElementById('x');",
      apiUrl: "https://a.b/c",
      apiMethod: "GET",
      apiInterval: 0,
      apiDataPath: "",
      apiMapping: [{ sourcePath: "name", targetKey: "title" }],
      renderBody: "el.textContent = data.length;",
    });
    expect(script).toContain(`var apiMapping = [{"sourcePath":"name","targetKey":"title"}]`);
    expect(script).toContain("__wcApplyMapping");
    expect(script).toContain("if (apiMapping) { data = __wcApplyMapping(data, apiMapping); }");

    const plain = dl.dataLoaderScript({
      container: "var el=document.getElementById('x');",
      apiUrl: "https://a.b/c",
      apiMethod: "GET",
      apiInterval: 0,
      apiDataPath: "",
      renderBody: "",
    });
    expect(plain).toContain("var apiMapping = null;");
    // 无映射：运行时函数定义不内联（守卫代码恒在但不会执行，产物零漂移）
    expect(plain).not.toContain("function __wcApplyMapping");
  });
});

// ───────────────────────── ④ 发布端：scaffold 绑定通道 ─────────────────────────

describe("responseMapping · scaffold 数据源通道", () => {
  it("api 型数据源带映射：fetch_<id> 落地前应用 __wcApplyMapping；无映射的源不注入运行时", async () => {
    const { generateDataScript } = await import("../scaffold/data");
    const baseComp = (id: string) => ({
      id, type: "text", name: "文本",
      transform: createDefaultTransform({ x: 0, y: 0, width: 100, height: 40 }),
      layerId: "l1", zIndex: 0, locked: false, visible: true,
      config: {}, children: [], parentId: null,
    }) as unknown as SceneComponent;
    const view = {
      id: "v1", name: "首页", components: [
        // scaffold 绑定通道要求组件 config.dataSourceId 引用源（否则按外部静态兜底）
        { ...baseComp("c1"), config: { dataSourceId: "ds_map" }, bindings: [{ id: "b1", sourceId: "ds_map", field: "", targetProperty: "textContent", type: "value" }] },
        { ...baseComp("c2"), config: { dataSourceId: "ds_plain" }, bindings: [{ id: "b2", sourceId: "ds_plain", field: "", targetProperty: "textContent", type: "value" }] },
      ],
    } as never;
    const scene = {
      dataSources: [
        { id: "ds_map", name: "映射源", dataMode: "api", apiUrl: "https://a.b/c", responseMapping: [{ sourcePath: "name", targetKey: "title" }] },
        { id: "ds_plain", name: "无映射源", dataMode: "api", apiUrl: "https://a.b/d" },
      ],
    } as never;
    const result = generateDataScript(view, scene);
    expect(result.hasData).toBe(true);
    expect(result.inlineScript).toContain("__wcApplyMapping");
    expect(result.inlineScript).toContain('[{"sourcePath":"name","targetKey":"title"}]');
    expect(result.inlineScript).toContain("if (m) d = __wcApplyMapping(d, m);");
  });
});

// ───────────────────────── ⑤ text 场景变量直读 ─────────────────────────

describe("text · bindVar 场景变量直读", () => {
  const render = (config: Record<string, unknown>): string => {
    const fn = getCodegen("text");
    expect(fn).toBeTruthy();
    const comp: SceneComponent = {
      id: "t1", type: "text", name: "文本",
      transform: createDefaultTransform({ x: 0, y: 0, width: 240, height: 80 }),
      layerId: "l1", zIndex: 0, locked: false, visible: true,
      config, children: [], parentId: null,
    };
    return fn!(comp, { pageScripts: [], pageStyles: [] } as never) ?? "";
  };
  const base = () => ({ content: "占位文案" });

  it("无 bindVar：不产订阅脚本，历史产物零漂移", () => {
    const html = render({ ...base() });
    expect(html).not.toContain("wc:sceneVar");
    expect(html).toContain("占位文案");
  });

  it("有 bindVar：订阅 wc:sceneVar + 首屏读 __wc_sceneVars 初始值；bindVarPath 进脚本", () => {
    const html = render({ ...base(), bindVar: "apiResult", bindVarPath: "data.value" });
    expect(html).toContain('"apiResult"');
    expect(html).toContain('"data.value"');
    expect(html).toContain('window.addEventListener("wc:sceneVar"');
    expect(html).toContain("window.__wc_sceneVars");
    expect(html).toContain("el.textContent = String(v)");
  });

  it("bindVar 与文字级动画互斥：打字机不产 script（变量到达后 textContent 整体替换）", () => {
    const html = render({ ...base(), bindVar: "v", animation: "typewriter" });
    expect(html).not.toContain("-typewriter");
    expect(html).toContain("wc:sceneVar");
  });

  it("两端同源：编辑端走 useSceneVariableStore 订阅，发布端走 wc:sceneVar 广播", () => {
    const rendererSrc = readFileSync(
      resolve(process.cwd(), "src/editor/renderers/TextRenderer/TextRenderer.tsx"),
      "utf8",
    );
    expect(rendererSrc).toContain("useSceneVariableStore");
    expect(rendererSrc).toContain("getPathValue(boundRaw, bindVarPath)");
    expect(rendererSrc).toContain("if (boundText !== null) return boundText;");
    const registrySrc = readFileSync(resolve(process.cwd(), "src/editor/registerBasicComponents/text.ts"), "utf8");
    expect(registrySrc).toContain('key: "bindVar"');
    expect(registrySrc).toContain('key: "bindVarPath"');
  });
});
