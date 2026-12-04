/**
 * 契约锁：属性栏「数据源」组整组过滤 —— **只放行结构内容编辑器（list-editor）**。
 *
 * 背景（真踩过的坑）：这条过滤原本是**无差别**的，`ComponentConfigPanel.tsx` 里
 * `field.group === '数据源'` 一视同仁地丢掉。结果「数据源」组里那 4 个内容字段
 * （list.items / carousel.slides / steps.steps / timeline.items）一起消失 ——
 * 这 4 个组件（list / steps / carousel / timeline）拖进画布后**属性栏一个控件都没有**，
 * list 和 steps 的 schema 里本来也只有这一个字段，等于直接变成填不了数据的空壳。
 * 而它们并不是"数据源配置"，是用户要填的内容本身（itemFields 里全是文本/图标/颜色）。
 *
 * 本锁锁两件事：
 *   1. 放行面**只有** list-editor —— 多放行一个 type 都要在这里登记并说明理由；
 *   2. 剩下那 250+ 个数据源配置字段（dataMode / api* / dataSourceId …）**必须继续被滤掉**，
 *      「数据源统一由系统设置管」这条产品决策不能被顺手放出来。
 */
import { describe, expect, it, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { componentRegistry, registerBuiltinComponents } from "../registry";
import type { ConfigField } from "../../types/editor";
// ⚠️ 直接 import 面板的判据函数，**不在这下面手抄一份**。
// 手抄口径的假绿已经踩过：面板放宽了、测试那边还是老口径，8 条全绿而线上依旧是空壳面板。
import { shouldHidePropertyField } from "../panels/EditorPropertyPanel/ComponentConfigPanel";

// 组件是 lazy 注册的，不先 registerBuiltinComponents() 读到的 configSchema 是空的
beforeAll(() => {
  registerBuiltinComponents();
});

const PANEL = "src/editor/panels/EditorPropertyPanel/ComponentConfigPanel.tsx";

/** 面板过滤口径的唯一真源就是 Product 代码本身，这里只是套一层"字段 → 是否保留" */
function keepSchemaFields(schema: Array<Pick<ConfigField, "key" | "type" | "group">>) {
  return schema.filter((f) => !shouldHidePropertyField(f as ConfigField));
}

/** 结构内容型组件：schema 里唯一/主要的字段就是那个 list-editor */
const ENTRY_COMPONENTS = ["list", "carousel", "steps", "timeline"];

describe("契约锁：4 个结构内容组件的数据字段必须可达", () => {
  for (const type of ENTRY_COMPONENTS) {
    it(`${type}：schema 里的 list-editor 字段在面板可见集合中`, () => {
      const def = componentRegistry.get(type);
      const schema = def?.configSchema ?? [];
      const editors = schema.filter((f) => f.type === "list-editor");
      expect(editors.length, `${type} 没有 list-editor 结构字段`).toBeGreaterThan(0);
      // 这些字段要么原本不在「数据源」组（本来就能渲染），要么就是这次放行的那一类。
      for (const f of editors) {
        expect(keepSchemaFields([f])).toHaveLength(1);
      }
    });
  }

  it("list / steps：没有别的内容字段能填（schema 基本只有 items/steps 一个）", () => {
    for (const type of ["list", "steps"]) {
      const schema = componentRegistry.get(type)?.configSchema ?? [];
      const nonStyle = schema.filter((f) => !["布局", "颜色", "文字", "图标", "边框", "行为", "字号", "徽章", "面板"].includes(f.group ?? ""));
      expect(nonStyle.length, `${type} 的内容/数据字段太少，说明又被过滤吃掉了`).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("契约锁：数据源配置字段仍然必须被滤掉（产品决策不许被顺手放出来）", () => {
  const DATA_SOURCE_KEYS = [
    "dataMode",
    "apiUrl",
    "apiPath",
    "apiMethod",
    "apiBody",
    "apiHeaders",
    "apiInterval",
    "apiDataPath",
    "staticData",
    "dataSourceId",
    "field",
  ];

  it("这 4 个组件的数据源类字段一律出现在「数据源」组（所以仍被过滤）", () => {
    for (const type of ENTRY_COMPONENTS) {
      const schema = componentRegistry.get(type)?.configSchema ?? [];
      const dsFields = schema.filter((f) => DATA_SOURCE_KEYS.includes(f.key ?? ""));
      expect(dsFields.length, `${type} 声明了数据源字段`).toBeGreaterThan(0);
      // 它们必须都在「数据源」组，否则本锁的"仍被滤"断言不成立（那就是另一件事了）
      for (const f of dsFields) {
        expect(f.group).toBe("数据源");
      }
    }
  });

  it("全仓库：放行 list-editor 后，新出现的字段恰好是那 4 个", () => {
    // 直接读**运行时 schema**（registry 已注册）而不是正则扫源码：
    // 正则会因为字段里 key/type/group 书写顺序不同而漏匹配或跨字段误匹配。
    const dsGroupFields = componentRegistry
      .getAll()
      .flatMap((d) => (d.configSchema ?? []).map((f) => ({ comp: d.type, ...f })))
      .filter((f) => f.group === "数据源");

    // ① 「数据源」组的字段必须足够多（否则下面的"恰好 4 个"是空断言）
    expect(dsGroupFields.length).toBeGreaterThan(50);

    // ② 放行面 = keepSchemaFields 之后剩下的
    const leaked = dsGroupFields.filter((f) => keepSchemaFields([f]).length === 1);

    // ③ 放行面 = 4 个「结构内容字段」（steps / steps-vertical 两个变体共用同一份 schema，
    //    所以明细是 5 条，去重后是 4 个字段）
    expect(new Set(leaked.map((f) => f.key))).toEqual(new Set(["items", "slides", "steps"]));
    expect(new Set(leaked.map((f) => f.comp))).toEqual(new Set(["list", "timeline", "carousel", "steps", "steps-vertical"]));

    // ④ 被放行的都必须是 list-editor（不是"借道某个新类型又漏出来一批数据源配置"）
    for (const f of leaked) expect(f.type).toBe("list-editor");
  });
});

describe("契约锁：过滤处的例外写在本文件能看见的地方", () => {
  it("面板过滤确实带上了 list-editor 例外", () => {
    const s = readFileSync(PANEL, "utf8");
    expect(s).toContain("DATA_SOURCE_GROUP_NAMES.has(field.group ?? '') && field.type !== 'list-editor'");
    // 整组过滤的原始意图（数据源统一由系统设置管）不能丢
    expect(s).toContain("WEBSITE_UNAVAILABLE_FIELD_TYPES");
    expect(s).toContain("数据源改由系统设置统一管理");
  });
});
