/**
 * 2026-11-14 黑盒复检 · Agent API「自我描述」回归锁。
 *
 * 交付出去以后外部只看 Agent API。此前两处自描述是错的：
 *  ① `navigation` facet 只扫 configSchema 顶层 → 两个卡组的 items[].link/linkType
 *     与 navbar 的 menuItems[].href/linkType 明明存在却标 clickable:false；
 *  ② `argsSchema` 对 180 个参数里的 179 个只写「运行期闸门消费的键：xxx」占位串，
 *     没有 type / 合法值 / 示例 / URL 拼写规则 —— 外部 Agent 只能猜。
 *
 * 本文件锁：静态契约与运行期回包同口径、参数语义全覆盖、路径规则与真实现一致、
 * 手工 README 与代码同源。全部断言不依赖 `agent-api/*.json` 是否落盘
 * （该目录未跟踪，读盘断言一律 existsSync 条件 skip）。
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  navigationOf,
  CARD_NAV_KEYS,
  MENU_NAV_KEYS,
} from "../data/navigationContract";
import { serializeComponent } from "../apiSpec";
import {
  ARG_SEMANTICS,
  ARG_ACTION_OVERRIDES,
  VIEW_PATH_RULES,
  FIELD_PATH_RULES,
  argSchemaOfKey,
} from "../argSemantics";
import { ACTION_ARGS, argsSchemaOf } from "../actionArgs";
import { normalizeViewPath } from "../../shared/viewFile";
import { executeCanvasOps, type OpsCtx, type OpsRegistryDef } from "../../canvasops/executor";

const CARD_SCHEMA = [
  { key: "link", label: "链接", type: "text" },
  { key: "linkType", label: "类型", type: "select" },
  { key: "linkTarget", label: "打开方式", type: "select" },
  { key: "sourceUrl", label: "溯源", type: "text" },
];

describe("navigation facet · 三种链接落点（单一裁决源）", () => {
  it("顶层四键 → scope=config，fieldPath=link", () => {
    const nav = navigationOf({ configSchema: CARD_SCHEMA });
    expect(nav.clickable).toBe(true);
    expect(nav.declarative?.scope).toBe("config");
    expect(nav.declarative?.keys).toEqual([...CARD_NAV_KEYS]);
    expect(nav.declarative?.fieldPath).toBe("link");
    // 顶层标量链接必须走 component_config_set，不是 component_field_set（后者 path 必填）
    expect(nav.declarative?.writeExample.action).toBe("component_config_set");
    expect(nav.declarative?.writeExample.args.patch).toMatchObject({ linkType: "url" });
    expect(nav.viaEvent?.note).toContain("唯一真源");
  });

  it("list-editor.itemFields 四键 → scope=items[i]，fieldPath=items[0].link", () => {
    const nav = navigationOf({
      configSchema: [{ key: "items", type: "list-editor", itemFields: CARD_SCHEMA }],
    });
    expect(nav.clickable).toBe(true);
    expect(nav.declarative?.scope).toBe("items[i]");
    expect(nav.declarative?.keys).toEqual([...CARD_NAV_KEYS]);
    expect(nav.declarative?.fieldPath).toBe("items[0].link");
    expect(nav.declarative?.writeExample.action).toBe("component_field_set");
    expect(nav.declarative?.writeExample.args).toEqual({
      field: "items",
      path: "0.link",
      value: expect.stringContaining("https://"),
    });
  });

  it("menu-items → scope=menuItems[i]，词汇用 href 而非 link（不造假）", () => {
    const nav = navigationOf({
      configSchema: [{ key: "menuItems", type: "menu-items" }],
    });
    expect(nav.clickable).toBe(true);
    expect(nav.declarative?.scope).toBe("menuItems[i]");
    expect(nav.declarative?.keys).toEqual([...MENU_NAV_KEYS]);
    expect(nav.declarative?.keys).toContain("href");
    expect(nav.declarative?.keys).not.toContain("link");
    expect(nav.declarative?.fieldPath).toBe("menuItems[0].href");
    // 菜单项没有整件级 onClick 跳转，不许挂假的 viaEvent
    expect(nav.viaEvent).toBeUndefined();
  });

  it("裸 link 无 linkType / 普通组件 → 诚实 clickable:false", () => {
    expect(navigationOf({ configSchema: [{ key: "link", type: "text" }] }).clickable).toBe(false);
    expect(navigationOf({ configSchema: [{ key: "content", type: "text" }] }).clickable).toBe(false);
    expect(navigationOf({}).clickable).toBe(false);
  });

  it("container 的三键变体照旧只列真实存在的键", () => {
    const nav = navigationOf({
      configSchema: CARD_SCHEMA.filter((f) => f.key !== "linkTarget"),
    });
    expect(nav.declarative?.keys).toEqual(["link", "linkType", "sourceUrl"]);
  });
});

describe("navigation facet · 真实注册表（静态契约）", () => {
  it("feature-cards / article-list-card / navbar-horizontal / card / text 逐一对账", async () => {
    const { registerBuiltinComponents, componentRegistry } = await import("../registry");
    registerBuiltinComponents();
    const all = componentRegistry.getAll();
    const get = (type: string) => {
      const def = all.find((d) => d.type === type);
      expect(def, `注册表缺少组件 ${type}`).toBeTruthy();
      return (serializeComponent(def!) as { navigation: ReturnType<typeof navigationOf> }).navigation;
    };

    for (const type of ["feature-cards", "article-list-card"]) {
      const nav = get(type);
      expect(nav.clickable, `${type} 必须被外部 Agent 发现为可设链接`).toBe(true);
      expect(nav.declarative?.scope).toBe("items[i]");
      expect(nav.declarative?.keys).toContain("link");
      expect(nav.declarative?.keys).toContain("linkType");
      expect(nav.declarative?.writeExample.action).toBe("component_field_set");
      expect(nav.declarative?.writeExample.args.field).toBe("items");
    }

    const menu = get("navbar-horizontal");
    expect(menu.clickable).toBe(true);
    expect(menu.declarative?.scope).toBe("menuItems[i]");
    expect(menu.declarative?.keys).toContain("href");

    expect(get("card").declarative?.scope).toBe("config");
    expect(get("link-button").declarative?.scope).toBe("config");
    // text 已接入 cardLink 四键契约（交互组顶层 link/linkType/linkTarget）→ 与 card 同为整件可点
    expect(get("text").clickable).toBe(true);
    expect(get("text").declarative?.scope).toBe("config");
  }, 20000);
});

describe("navigation facet · 运行期 component_schema 与静态契约同口径", () => {
  const GROUP_DEF: OpsRegistryDef = {
    type: "card-group-ish",
    name: "卡组",
    defaultConfig: {},
    configSchema: [
      {
        key: "items",
        label: "条目",
        type: "list-editor",
        itemFields: CARD_SCHEMA.map((f) => ({ key: f.key })),
      },
    ],
  };
  const MENU_DEF: OpsRegistryDef = {
    type: "menu-ish",
    name: "菜单",
    defaultConfig: {},
    configSchema: [{ key: "menuItems", label: "菜单项", type: "menu-items" }],
  };

  function ctx(defs: OpsRegistryDef[]): OpsCtx {
    return {
      isReady: () => true,
      sceneMeta: () => ({ sceneId: "s1", activeViewId: "v1", activeBreakpoint: "desktop" }),
      registryGet: (t: string) => defs.find((d) => d.type === t),
      catalog: () => [],
    } as unknown as OpsCtx;
  }

  function navigationOfSchema(type: string, defs: OpsRegistryDef[]) {
    const reply = executeCanvasOps(
      { requestId: "r1", action: "component_schema", args: { type } } as never,
      ctx(defs),
    ) as unknown as { data?: { navigation?: ReturnType<typeof navigationOf> } };
    return reply.data?.navigation;
  }

  it("itemFields 透传后，component_schema 也认卡组链接", () => {
    const nav = navigationOfSchema("card-group-ish", [GROUP_DEF]);
    expect(nav?.clickable).toBe(true);
    expect(nav?.declarative?.scope).toBe("items[i]");
    expect(nav?.declarative?.fieldPath).toBe("items[0].link");
  });

  it("component_schema 也认菜单项，且词汇是 href", () => {
    const nav = navigationOfSchema("menu-ish", [MENU_DEF]);
    expect(nav?.clickable).toBe(true);
    expect(nav?.declarative?.scope).toBe("menuItems[i]");
    expect(nav?.declarative?.keys).toContain("href");
  });

  it("宿主 realCtx 必须把 itemFields 透传给执行器（源码级锁，防运行时漂移）", () => {
    const source = readFileSync(resolve(process.cwd(), "src/canvasops/realCtx.ts"), "utf8");
    expect(source).toContain("itemFields: f.itemFields.map");
  });
});

describe("argsSchema 自我描述 · 不再是占位词表", () => {
  it("全部动作参数都带 type 且不是占位描述", () => {
    const allKeys = new Set<string>();
    for (const [action, c] of Object.entries(ACTION_ARGS)) {
      const schema = argsSchemaOf(action) as {
        properties: Record<string, { type?: unknown; description?: string }>;
      };
      for (const k of c.keys) {
        allKeys.add(k);
        expect(schema.properties[k], `${action}.${k}`).toBeTruthy();
        expect(schema.properties[k].type, `${action}.${k} 缺 type`).toBeTruthy();
        expect(schema.properties[k].description, `${action}.${k} 仍是占位描述`)
          .not.toMatch(/^运行期闸门消费的键/);
      }
    }
    // 语义表零冗余：不收录任何动作都不消费的假参数。
    expect(Object.keys(ARG_SEMANTICS).sort()).toEqual([...allKeys].sort());
  });

  it("view_set_path.path 写全 URL 拼写规则，且规则与 normalizeViewPath 活锁一致", () => {
    const s = argSchemaOfKey("view_set_path", "path") as {
      examples: string[];
      description: string;
      type: string;
    };
    expect(s.type).toBe("string");
    expect(s.description).toBe(VIEW_PATH_RULES);
    expect(s.description).toContain("normalizeViewPath");
    expect(s.description).toContain("WC_CANVAS_BAD_PATH");
    expect(s.description).toContain("confirm:true");
    for (const good of s.examples) expect(normalizeViewPath(good), `合法 path ${good}`).not.toBeNull();
    expect(normalizeViewPath("/projects/")).toBe("/projects");
    expect(normalizeViewPath("zh/about")).toBe("/zh/about");
    expect(normalizeViewPath("/a//b?x=1#top")).toBe("/a/b");
    for (const bad of ["https://example.com/x", "//host/x", "/a/../b", "a\\b", "x\u0000y"]) {
      expect(normalizeViewPath(bad), `应拒收 ${JSON.stringify(bad)}`).toBeNull();
    }
  });

  it("component_field_set 的 field/path/value 给出可直接照抄的外链写法", () => {
    const field = argSchemaOfKey("component_field_set", "field") as { description: string };
    const path = argSchemaOfKey("component_field_set", "path") as { description: string; examples: string[] };
    const value = argSchemaOfKey("component_field_set", "value") as { examples: unknown[] };
    expect(field.description).toContain("items");
    expect(field.description).toContain("menuItems");
    expect(field.description).toContain("linkType");
    expect(field.description).toContain("component_config_set");
    expect(path.description).toBe(FIELD_PATH_RULES);
    expect(path.description).toContain("必填");
    expect(path.examples).toContain("0.link");
    expect(value.examples).toContain("https://apps.microsoft.com/detail/9NN9316C8F8K");
    // 顶层标量链接必须有自己的标准写法（实测撞墙后的纠正）
    const patch = argSchemaOfKey("component_config_set", "patch") as { examples: Array<Record<string, unknown>> };
    expect(patch.examples[0]).toMatchObject({ linkType: "url", linkTarget: "_blank" });
    // 同名参数在 view_set_path 里必须是另一套规则，不能被大表截胡
    expect(argSchemaOfKey("view_set_path", "path")).not.toEqual(argSchemaOfKey("component_field_set", "path"));
  });

  it("ARG_ACTION_OVERRIDES 只允许覆盖真实存在的 (action, key) 组合", () => {
    for (const dotted of Object.keys(ARG_ACTION_OVERRIDES)) {
      const [action, key] = dotted.split(".");
      expect(ACTION_ARGS[action], `${dotted} 动作不存在`).toBeTruthy();
      expect(ACTION_ARGS[action].keys, `${dotted} 参数不存在`).toContain(key);
    }
  });
});

describe("静态 README 与代码同源（agent-api/ 未跟踪 → 条件 skip）", () => {
  const readmePath = resolve(process.cwd(), "agent-api/README.md");
  const maybe = existsSync(readmePath) ? it : it.skip;

  maybe("补了 URL 拼写规则 / 结构化逐项写入 / 参考项目是源码目录三节", () => {
    const md = readFileSync(readmePath, "utf8");
    expect(md).toContain("### URL 拼写规则与结构化逐项写入");
    expect(md).toContain("WC_CANVAS_BAD_PATH");
    expect(md).toContain("`declarative.scope");
    expect(md).toContain("参考项目是「源码目录」");
    expect(md).toContain("src/lib/projects.ts");
    expect(md).toContain("component_schema {type}");
    // 整卡链接族与菜单项词汇必须分列，不混写
    expect(md).toContain('field:"items", path:"0.link"');
    expect(md).toContain('field:"menuItems", path:"0.href"');
    expect(md).toContain("**`component_config_set`**");
    // 先前会话术语专业化后锚点词：wait_secs 采集页级等待与 args 里的 waitSecs 不可混用
    expect(md).toContain("二者不可混用");
  });

  maybe("含组件编号速查章节：typeNo 反查表 + 实例号 code 用法（2026-12-07 契约锁）", () => {
    const md = readFileSync(readmePath, "utf8");
    // 第三方 Agent 靠这章拿用户报的「02 号组件」反查 type / 拿编号直接调 id 参数
    expect(md, "缺编号速查章节").toContain("### 组件编号速查（类型号 typeNo ↔ 实例号 code）");
    expect(md, "缺 typeNo 反查说明").toContain("`component-brief.json` 的 `components[].typeNo`");
    expect(md, "缺实例号 code 用法").toContain("既可传实例号也可传完整 id");
    // 反查表必须与 component-brief 同源：每个带 typeNo 的组件都在表里
    const briefPath = resolve(process.cwd(), "agent-api/component-brief.json");
    if (existsSync(briefPath)) {
      const brief = JSON.parse(readFileSync(briefPath, "utf8")) as {
        components: Array<{ type: string; typeNo?: number }>;
      };
      const missing = brief.components
        .filter((c) => typeof c.typeNo === "number")
        .filter((c) => !md.includes(`| ${String(c.typeNo).padStart(2, "0")} | \`${c.type}\``))
        .map((c) => c.type);
      expect(missing, `README 速查表漏了：${missing.join(", ")}`).toEqual([]);
    }
    // 2026-12-07 事故锁：插入速查表时截取边界曾把 COMPONENT_API.md 的整章
    // 「## 二、动作词表」「## 三、视图画布数据模型」误带进 README，造成章节
    // 编号重复（两个「二」/「三」）与词表内容双份。这两章归属 COMPONENT_API.md。
    expect(md, "COMPONENT_API 专属章节误入 README").not.toContain("## 二、动作词表");
    expect(md, "COMPONENT_API 专属章节误入 README").not.toContain("## 三、视图画布数据模型");
    // README 二级章节编号不得重复（零一二三四五六七 各只能出现一次）
    const h2 = [...md.matchAll(/^## ([零一二三四五六七八九十]+)、/gm)].map((m) => m[1]);
    const dup = h2.filter((v, i) => h2.indexOf(v) !== i);
    expect(dup, `README 二级章节编号重复：${dup.join(",")}`).toEqual([]);
  });
});
