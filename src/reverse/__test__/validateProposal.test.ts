import { describe, it, expect } from "vitest";
import {
  fallbackTypeForRole,
  registrySpecSource,
  validateBlocksMap,
  validateProposal,
  type ComponentSpecSource,
} from "../mapper/validateProposal";
import type { BlockRole, MappingProposal } from "../siteIr";

/** 假注册表：只声明校验器需要的三件事（有没有这个 type、认哪些字段、默认值有哪些） */
type FakeDef = { schema: string[]; nested?: string[]; defaults?: string[] };
const REGISTRY: Record<string, FakeDef> = {
  container: { schema: ["bgColor", "radius"], defaults: ["padding"] },
  text: { schema: ["content", "fontSize", "color"] },
  "navbar-horizontal": { schema: ["menuItems", "menuColor"], nested: ["logo"] },
  "card-grid": { schema: ["items", "columns"] },
};

function fakeSpec(extra: Record<string, FakeDef> = {}): ComponentSpecSource {
  const all: Record<string, FakeDef> = { ...REGISTRY, ...extra };
  return {
    has: (t) => Object.prototype.hasOwnProperty.call(all, t),
    configKeys: (t) => {
      const def = all[t];
      if (!def) return null;
      return new Set([...def.schema, ...(def.nested ?? []), ...(def.defaults ?? [])]);
    },
  };
}

describe("validateProposal ①类型闸门", () => {
  it("注册表内的 type 原样通过", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "card-grid", config: { columns: 3 }, confidence: 0.8 },
      fakeSpec(),
      "feature-grid",
    );
    expect(out).not.toBeNull();
    expect(out!.componentType).toBe("card-grid");
    expect(out!.requestedType).toBe("card-grid");
    expect(out!.degraded).toBe(false);
    expect(out!.config).toEqual({ columns: 3 });
    expect(out!.unresolved).toEqual([]);
  });

  it("未知 type 降级为 container，并留 needs-review 痕迹（不猜具体组件）", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "pricing-table-pro", config: {}, confidence: 0.6 },
      fakeSpec(),
      "pricing",
    )!;
    expect(out.componentType).toBe("container");
    expect(out.requestedType).toBe("pricing-table-pro");
    expect(out.degraded).toBe(true);
    expect(out.unresolved.join("|")).toContain("unknown-type:pricing-table-pro");
  });

  it("role=text 的未知 type 降级为 text（两个承接位之外的猜测一律不做）", () => {
    expect(fallbackTypeForRole("text")).toBe("text");
    expect(fallbackTypeForRole("hero")).toBe("container");
    expect(fallbackTypeForRole(undefined)).toBe("container");
    const out = validateProposal(
      { blockId: "b1", componentType: "markdown-block", config: {}, confidence: 0.5 },
      fakeSpec(),
      "text",
    )!;
    expect(out.componentType).toBe("text");
  });

  it("空 componentType 也算未知（降级而非落一个空 type 的假组件）", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "  ", config: {}, confidence: 0.5 },
      fakeSpec(),
      "section",
    )!;
    expect(out.componentType).toBe("container");
    expect(out.unresolved.join("|")).toContain("unknown-type:(空)");
  });
});

describe("validateProposal ②字段闸门", () => {
  it("越界字段丢弃 + 记名，合法字段留下", () => {
    const out = validateProposal(
      {
        blockId: "b1",
        componentType: "card-grid",
        config: { columns: 3, items: [{ title: "A" }], onClick: "alert(1)", evil: { a: 1 } },
        confidence: 0.9,
      },
      fakeSpec(),
      "feature-grid",
    )!;
    expect(out.config).toEqual({ columns: 3, items: [{ title: "A" }] });
    expect(out.droppedKeys.sort()).toEqual(["evil", "onClick"]);
    expect(out.unresolved.join("|")).toContain("key-not-in-schema:card-grid.onClick");
  });

  it("值不是纯数据（函数 / 类实例 / 超深）→ 丢弃", () => {
    class Foo {}
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let i = 0; i < 20; i++) {
      cursor.next = {};
      cursor = cursor.next as Record<string, unknown>;
    }
    const out = validateProposal(
      {
        blockId: "b1",
        componentType: "card-grid",
        config: { columns: () => 1, items: new Foo(), deep },
        confidence: 0.9,
      },
      fakeSpec(),
      "feature-grid",
    )!;
    expect(out.config).toEqual({});
    expect(out.droppedKeys.sort()).toEqual(["columns", "deep", "items"]);
    expect(out.issues.some((i) => i.code === "key-value-unserializable")).toBe(true);
  });

  it("undefined 值不落键（组件默认值优先，不算丢弃）", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "card-grid", config: { columns: undefined }, confidence: 0.5 },
      fakeSpec(),
      "feature-grid",
    )!;
    expect(out.config).toEqual({});
    expect(out.droppedKeys).toEqual([]);
  });

  it("config 缺失 = 全用默认值（合法）；config 非对象 = 整体忽略并记待办", () => {
    const noConfig = validateProposal(
      { blockId: "b1", componentType: "text", confidence: 0.5 } as unknown as MappingProposal,
      fakeSpec(),
      "text",
    )!;
    expect(noConfig.config).toEqual({});
    expect(noConfig.unresolved).toEqual([]);

    const badConfig = validateProposal(
      { blockId: "b1", componentType: "text", config: "hello", confidence: 0.5 } as unknown as MappingProposal,
      fakeSpec(),
      "text",
    )!;
    expect(badConfig.config).toEqual({});
    expect(badConfig.unresolved.join("|")).toContain("config-not-object");
  });

  it("无 schema 可查的组件：字段保留但明确标注待人工核对（不静默放行）", () => {
    const spec: ComponentSpecSource = { has: () => true, configKeys: () => null };
    const out = validateProposal(
      { blockId: "b1", componentType: "whatever", config: { a: 1 }, confidence: 0.5 },
      spec,
      "section",
    )!;
    expect(out.componentType).toBe("whatever");
    expect(out.config).toEqual({ a: 1 });
    expect(out.unresolved.join("|")).toContain("schema-unknown:whatever");
  });
});

describe("validateProposal ③置信度与自报待办", () => {
  it("confidence 越界收敛到 0–1，非数字按 0", () => {
    expect(
      validateProposal({ blockId: "b", componentType: "text", config: {}, confidence: 1.7 }, fakeSpec())!
        .confidence,
    ).toBe(1);
    expect(
      validateProposal({ blockId: "b", componentType: "text", config: {}, confidence: -3 }, fakeSpec())!
        .confidence,
    ).toBe(0);
    expect(
      validateProposal(
        { blockId: "b", componentType: "text", config: {}, confidence: "高" } as unknown as MappingProposal,
        fakeSpec(),
      )!.confidence,
    ).toBe(0);
  });

  it("模型自报的 unresolved 全部留痕（修复回路要看得到）", () => {
    const out = validateProposal(
      {
        blockId: "b",
        componentType: "text",
        config: {},
        confidence: 0.5,
        unresolved: ["轮播自动播放无法表达", "  ", null as unknown as string],
        reason: "结构含交互",
      } as unknown as MappingProposal,
      fakeSpec(),
      "media",
    )!;
    expect(out.unresolved).toEqual(["model-declared:轮播自动播放无法表达"]);
    expect(out.reason).toBe("结构含交互");
  });

  it("入参不被修改（可重放的前提）", () => {
    const proposal: MappingProposal = {
      blockId: "b",
      componentType: "card-grid",
      config: { columns: 3, ghost: 1 },
      confidence: 0.9,
      unresolved: [],
    };
    const copy = JSON.parse(JSON.stringify(proposal));
    validateProposal(proposal, fakeSpec(), "feature-grid");
    expect(proposal).toEqual(copy);
  });
});

describe("validateBlocksMap 整档校验", () => {
  const spec = fakeSpec();
  const roles = new Map<string, BlockRole>([
    ["b1", "feature-grid"],
    ["b2", "pricing"],
    ["b3", "text"],
  ]);

  it("逐条归类：通过 / 降级 / 畸形 / 重复", () => {
    const map = {
      version: 1 as const,
      jobId: "job-1",
      proposals: [
        { blockId: "b1", componentType: "card-grid", config: { columns: 3 }, confidence: 0.8, unresolved: [] },
        { blockId: "b2", componentType: "mystery", config: { price: 1 }, confidence: 0.4, unresolved: [] },
        { componentType: "text", config: {}, confidence: 0.5 }, // 缺 blockId
        { blockId: "b1", componentType: "text", config: {}, confidence: 0.5, unresolved: [] }, // 重复
      ] as unknown as MappingProposal[],
    };
    const out = validateBlocksMap(map, spec, roles);
    expect(out.jobId).toBe("job-1");
    expect(out.stats).toEqual({ total: 4, accepted: 2, degraded: 1, droppedKeys: 1, rejected: 2 });
    expect(out.accepted.map((a) => a.blockId)).toEqual(["b1", "b2"]);
    expect(out.rejected.map((r) => r.blockId).sort()).toEqual(["(无 blockId)", "b1"]);
  });

  it("roles 可用普通对象传；缺 roles 时降级恒落 container", () => {
    const map = {
      version: 1 as const,
      jobId: "job-2",
      proposals: [{ blockId: "x", componentType: "mystery", config: {}, confidence: 0.1, unresolved: [] }],
    };
    expect(validateBlocksMap(map, spec, { x: "text" }).accepted[0].componentType).toBe("text");
    expect(validateBlocksMap(map, spec).accepted[0].componentType).toBe("container");
  });

  it("proposals 缺失 / 非数组 → 整档拒绝并给出原因（不让半坏文件进入物化阶段）", () => {
    const out = validateBlocksMap({ version: 1, jobId: "job-3" }, spec);
    expect(out.accepted).toEqual([]);
    expect(out.rejected[0].reason).toContain("proposals");
    const out2 = validateBlocksMap(null, spec);
    expect(out2.stats.accepted).toBe(0);
  });
});

describe("registrySpecSource 适配器", () => {
  const registry = {
    has: (t: string) => t === "text" || t === "tabs",
    get: (t: string) => {
      if (t === "text") {
        return { defaultConfig: { content: "" }, configSchema: [{ key: "fontSize" }, { key: "style", type: "group", fields: [{ key: "color" }] }] };
      }
      if (t === "tabs") return { defaultConfig: {}, configSchema: [] };
      return undefined;
    },
  };
  const spec = registrySpecSource(registry as never);

  it("group 子字段递归计入可接受键；defaultConfig 键一并可接受", () => {
    const keys = spec.configKeys("text")!;
    expect([...keys].sort()).toEqual(["color", "content", "fontSize", "style"]);
  });

  it("configSchema 与 defaultConfig 皆空 → null（无门槛可查，上层必须标注待核对）", () => {
    expect(spec.configKeys("tabs")).toBeNull();
  });

  it("未注册 type / 空 schema → null（无 schema 可查，上层标注待核对）", () => {
    expect(spec.configKeys("nope")).toBeNull();
    expect(spec.has("nope")).toBe(false);
  });

  it("同一 type 多次查询结果一致（缓存不改变语义）", () => {
    expect(spec.configKeys("text")).toBe(spec.configKeys("text"));
  });
});


describe("validateProposal 值级裁决（2026-11-19 · 与 Agent API gateConfig 共用 judgeFieldValue）", () => {
  /** 带字段类型声明的 spec：configField 返回字段最小视图 */
  const typedSpec: ComponentSpecSource = {
    has: () => true,
    configKeys: () => new Set(["fontSize", "variant", "path", "color"]),
    configField: (_type, key) => {
      if (key === "fontSize") return { type: "number", min: 10, max: 30 };
      if (key === "variant") return { type: "select", options: [{ value: "solid" }, { value: "outline" }] };
      if (key === "path") return { type: "select", editable: true, options: [{ value: "a" }] };
      if (key === "color") return { type: "color" };
      return undefined;
    },
  };

  it("number 写非数值 → value-rejected：丢弃 + issues + unresolved 留痕", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "text", config: { fontSize: "abc" }, confidence: 0.8 },
      typedSpec,
      "text",
    )!;
    expect(out.config).toEqual({});
    expect(out.droppedKeys).toEqual(["fontSize"]);
    expect(out.issues.some((i) => i.code === "value-rejected")).toBe(true);
    expect(out.unresolved.join("|")).toContain("value-rejected:text.fontSize");
  });

  it("select 越出静态枚举丢弃；等值不同型归一为选项原值并记 value-coerced", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "text", config: { variant: "dashed" }, confidence: 0.8 },
      typedSpec,
      "text",
    )!;
    expect(out.config).toEqual({});
    expect(out.issues.some((i) => i.code === "value-rejected")).toBe(true);

    const out2 = validateProposal(
      { blockId: "b1", componentType: "text", config: { variant: "solid" }, confidence: 0.8 },
      typedSpec,
      "text",
    )!;
    expect(out2.config).toEqual({ variant: "solid" });
    expect(out2.issues).toEqual([]);
  });

  it("number 越界夹取为 coerce（config 落夹取后的值），editable select 自由输入放行", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "text", config: { fontSize: 99, path: "anything", color: "red" }, confidence: 0.8 },
      typedSpec,
      "text",
    )!;
    expect(out.config).toEqual({ fontSize: 30, path: "anything", color: "red" });
    expect(out.issues.filter((i) => i.code === "value-coerced")).toHaveLength(1);
    expect(out.droppedKeys).toEqual([]);
  });

  it("回归锁：spec 未实现 configField（旧 fake）→ 值级不裁决，行为与历史一致", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "text", config: { fontSize: "abc", variant: "dashed" }, confidence: 0.8 },
      fakeSpec(),
      "text",
    )!;
    // fakeSpec 的 configKeys 有 fontSize（text schema）；"abc" 字符串原样透传，无值审计
    expect(out.config).toEqual({ fontSize: "abc" });
    expect(out.issues.filter((i) => i.code === "value-rejected" || i.code === "value-coerced")).toEqual([]);
  });
});

describe("registrySpecSource.configField 适配（group 子字段同样带类型声明）", () => {
  const registry = {
    has: (t: string) => t === "text",
    get: (t: string) => {
      if (t === "text") {
        return {
          defaultConfig: {},
          configSchema: [
            { key: "fontSize", type: "number", min: 12, max: 72 },
            { key: "align", type: "select", options: [{ value: "left" }, { value: "center" }] },
            {
              key: "style",
              type: "group",
              fields: [{ key: "color", type: "color" }],
            },
          ],
        };
      }
      return undefined;
    },
  };
  const spec = registrySpecSource(registry as never);

  it("顶层字段带 type/min/max/options", () => {
    expect(spec.configField!("text", "fontSize")).toEqual({ type: "number", min: 12, max: 72 });
    expect(spec.configField!("text", "align")).toMatchObject({ type: "select" });
    const align = spec.configField!("text", "align")!;
    if (align.options) expect(align.options.map((o) => o.value)).toEqual(["left", "center"]);
  });

  it("group 子字段递归可查；未声明键返回 undefined（judgeFieldValue 放行）", () => {
    expect(spec.configField!("text", "color")).toEqual({ type: "color" });
    expect(spec.configField!("text", "ghost")).toBeUndefined();
    expect(spec.configField!("nope", "anything")).toBeUndefined();
  });

  it("端到端：group 子字段的非法色值经 validateProposal 被拦下", () => {
    const out = validateProposal(
      { blockId: "b1", componentType: "text", config: { color: "#zz" }, confidence: 0.8 },
      spec,
      "text",
    )!;
    expect(out.config).toEqual({});
    expect(out.issues.some((i) => i.code === "value-rejected")).toBe(true);
  });
});
