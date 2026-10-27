/**
 * 契约锁：接口取数判据（strict / 宽松 two 档）**只有一份实现**，且两端都用同一份。
 *
 * 背景（真实分叉史）：
 * - `cascader` 的发布端旧实现手抄了字面量、还少一个 `dsId ||`，
 *   在「源为 api 型但 url/path 皆空」时与编辑区分叉（编辑区判 api → 空、发布端判 static → 出示例树）。
 * - 同一套判据此前散落在 7 个渲染器（image / audio / video / iframe / form-select / form-label / cascader）里各抄一遍。
 * 抄一次分叉一次 —— 本文件把「谁必须调用共享函数」钉死，并把两档判据的**边界差异**显式锁住，
 * 免得将来有人顺手"统一口径"时悄悄改了既有页面的渲染结果。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isApiActive, isApiActiveWithDsId } from "../../editor/data/apiMode";
import { dataSourceIdOf } from "../../editor/data/boundData";

/** 用 node 直接读源码：vitest 跑在 node 环境、没有 jsdom，渲染器只能做文本断言 */
function src(p: string): string {
  return readFileSync(p, "utf8");
}

const RENDERERS = [
  "AudioRenderer",
  "CascaderRenderer",
  "FormSelectRenderer",
  "FormLabelRenderer",
  "IframeRenderer",
  "ImageRenderer",
  "VideoRenderer",
] as const;

const IS_API_CALL = "isApiActiveWithDsId(";

describe("宽松档判据 isApiActiveWithDsId：与手写式逐字等价", () => {
  const cases: Array<{ name: string; c: unknown; bound?: unknown }> = [
    { name: "静态模式 + 有地址 ⇒ false", c: { dataMode: "static", apiUrl: "https://x" } },
    { name: "接口模式 + 有地址 ⇒ true（与 strict 同）", c: { dataMode: "api", apiUrl: "https://x" } },
    { name: "接口模式 + 只有路径 ⇒ true", c: { dataMode: "api", apiPath: "/a" } },
    { name: "接口模式 + 无地址 + 无绑定 ⇒ false", c: { dataMode: "api" } },
    {
      name: "接口模式 + 无地址 + 绑了源 ⇒ true（宽松档比 strict 多认的一条）",
      c: { dataMode: "api", dataSourceId: "ds-1" },
    },
    { name: "接口模式 + dataSourceId 是空白串 ⇒ false", c: { dataMode: "api", dataSourceId: "   " } },
    { name: "接口模式 + dataSourceId 是数字 ⇒ true", c: { dataMode: "api", dataSourceId: 7 } },
    { name: "非对象配置（字符串）不炸", c: "oops" },
    { name: "数组配置不炸", c: [] },
  ];

  for (const { name, c, bound } of cases) {
    it(name, () => {
      // 旧写法：`String(effApi.dataMode ?? "static") === "api" && Boolean(dsId || effApi.apiUrl || effApi.apiPath)`
      const eff = bound ? { ...(c as object), ...(bound as object) } : c;
      const dsId = dataSourceIdOf(c);
      const handwritten =
        String((eff as { dataMode?: unknown }).dataMode ?? "static") === "api" &&
        Boolean(
          dsId || String((eff as { apiUrl?: unknown }).apiUrl ?? "") || String((eff as { apiPath?: unknown }).apiPath ?? ""),
        );
      expect(isApiActiveWithDsId(c, bound as never)).toBe(handwritten);
    });
  }
});

describe("契约锁：严格档与宽松档的分歧只在一条边界上", () => {
  it("地址齐 ⇒ 两档都是 true（绝大多数场景无分歧）", () => {
    expect(isApiActive({ dataMode: "api", apiUrl: "https://x" })).toBe(true);
    expect(isApiActiveWithDsId({ dataMode: "api", apiUrl: "https://x" })).toBe(true);
  });

  it("静态模式 ⇒ 两档都是 false（宽松档不许把静态渲染成接口）", () => {
    expect(isApiActiveWithDsId({ dataMode: "static", dataSourceId: "ds-1" })).toBe(false);
  });

  it("接口模式 + 无地址 + 没绑定 ⇒ 两档都是 false", () => {
    expect(isApiActiveWithDsId({ dataMode: "api" })).toBe(false);
    expect(isApiActive({ dataMode: "api" })).toBe(false);
  });

  it("接口模式 + 无地址 + 有绑定 ⇒ strict false、宽松 true（分界线，已如实记账）", () => {
    const c = { dataMode: "api", dataSourceId: "ds-1" };
    expect(isApiActive(c)).toBe(false);
    expect(isApiActiveWithDsId(c)).toBe(true);
  });

  it("绑定的源把 dataMode 接管成 api、但源自己没给地址 ⇒ 同样落在分界线上", () => {
    const bound = { dataMode: "api", apiUrl: "" } as never;
    const c = { dataMode: "static", dataSourceId: "ds-1" };
    expect(isApiActive(c, bound)).toBe(false);
    expect(isApiActiveWithDsId(c, bound)).toBe(true);
  });
});

describe("契约锁：7 个渲染器 + cascader 发布端都调共享判据（不许再抄字面量）", () => {
  for (const r of RENDERERS) {
    it(`${r}：调用 isApiActiveWithDsId，且不再手抄内联判据`, () => {
      const s = src(`src/editor/renderers/${r}.tsx`);
      const call = s.split(IS_API_CALL)[1];
      expect(call, `${r} 未调用 ${IS_API_CALL}`).toBeDefined();
      // 调用点必须立即接上 config
      expect(call.startsWith("config")).toBe(true);
      // 旧字面量必须消失
      expect(s).not.toContain("=== \"api\" && (dsId ||");
      // 覆盖解析仍在（否则就是拿裸 config 判）
      expect(s).toContain("resolveEffectiveDataConfig");
    });
  }

  it("cascader 发布端：调用 isApiActiveWithDsId，且不再手抄内联判据", () => {
    const s = src("src/codegen/components/cascader.ts");
    expect(s).toContain(IS_API_CALL);
    // import 必须存在：只断言调用点会在函数被摘掉后变假绿
    expect(s).toMatch(/import \{ isApiActiveWithDsId \} from "[^"]+apiMode"/);
    expect(s).not.toContain("Boolean(dsId || eff.apiUrl");
    // 未用变量保护：dataMode 若还留着就是死代码
    expect(s).not.toMatch(/const dataMode = String\(eff/);
  });
});

describe("契约锁：绑定源 id 读取口径只有一份实现", () => {
  it("boundData 不再自带 dataSourceIdOf 的实现（re-export shared 的）", () => {
    const b = src("src/editor/data/boundData.ts");
    expect(b).not.toContain("export function dataSourceIdOf");
    expect(b).toMatch(/import \{ dataSourceIdOf \} from "[^"]+shared\/dataSourceId"/);
  });

  it("shared/dataSourceId.ts 是唯一实现且可被 apiMode 直接引用（无循环依赖）", () => {
    const sh = src("src/shared/dataSourceId.ts");
    expect(sh).toContain("export function dataSourceIdOf");
    const api = src("src/editor/data/apiMode.ts");
    expect(api).toContain('import { dataSourceIdOf } from "../../shared/dataSourceId"');
    // 反向依赖必须不存在，否则 apiMode ↔ boundData 成环
    expect(api).not.toContain('from "../../editor/data/boundData"');
  });

  it("shared/dataSourceId.ts 自己不依赖任何模块作用域标识符（可脱离模块自证）", () => {
    // 先剥注释（行注释 + 块注释）：注释里会提到「boundData 又 import apiMode」这类字样，
    // 直接匹配字符串会被注释骗过 —— 这类假绿在别的锁里已经踩过一次。
    const sh = src("src/shared/dataSourceId.ts")
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(sh).not.toContain("import");
  });

  it("undefined 配置：共享函数不抛（手写式此时会抛，渲染器 config 恒为对象，故不纳入等价表）", () => {
    expect(() => isApiActiveWithDsId(undefined)).not.toThrow();
    expect(isApiActiveWithDsId(undefined)).toBe(false);
  });
});
