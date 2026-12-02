/**
 * 外部 Agent 可见的「组件能不能点、链接写在哪」——**唯一裁决源**（2026-11-14 黑盒复检）。
 *
 * 为什么必须共享：这个 facet 有两个消费点，此前各自手写且都只扫 `configSchema` 顶层：
 *   ① `editor/apiSpec.ts::serializeComponent` → 静态 `agent-api/component-api.json`；
 *   ② `canvasops/executor.ts::component_schema` / `component_catalog` → 运行时回包。
 * 结果是 `feature-cards` / `article-list-card` 的 `items[].link/linkType`、
 * `navbar-horizontal` 的 `menuItems[].href/linkType` 明明存在，两份契约却都标
 * `clickable:false`。第三方 Agent 按这个标记筛「能设链接的组件」，就会把整卡链接
 * 族和导航栏全部漏掉 —— 编辑器/发布端都是好的，坏在对外自描述。
 *
 * 三种链接落点，词汇不同，绝不混写（诚实性铁律）：
 *   - 顶层四键：card / link-button / container —— `link` + `linkType` + `linkTarget` + `sourceUrl`；
 *   - `list-editor.itemFields`：feature-cards / article-list-card —— 同四键，但在 `items[i]` 里；
 *   - `menu-items`：navbar / sidebar —— `href` + `linkType` + `sourceUrl` + `newTab`，**不是** `link`。
 *
 * 本模块是纯函数 leaf：零 React / 零 store / 零编辑器运行时依赖，
 * `codegen`/`canvasops` 反向 import 它是既有口径（同 `cardLink.ts`）。
 */

/** 只取探测所需的最小字段形状，避免把整个 `ConfigField` 类型拖进执行器。 */
export interface NavSchemaField {
  key?: string;
  type?: string;
  itemFields?: NavSchemaField[];
  fields?: NavSchemaField[];
}

/** 可直接照抄的写入调用（不含 id，id 填组件真 id）。 */
export interface NavWriteExample {
  /**
   * 顶层标量链接走 `component_config_set`（`patch` 整批写）；
   * 结构化条目链接走 `component_field_set`（`field` + `path` 逐项写，path 必填）。
   * 两者绝不能混用 —— 这是 2026-11-15 实测撞墙后纠正的。
   */
  action: "component_config_set" | "component_field_set";
  args: Record<string, unknown>;
}

export interface NavigationFacet {
  clickable: boolean;
  declarative?: {
    /** 该组件真实拥有的链接键（按固定顺序，缺省的键不列出） */
    keys: string[];
    /** 链接字段所在层级，供 Agent 判断该写顶层还是逐项写 */
    scope: "config" | "items[i]" | "menuItems[i]";
    /** 链接字段定位：顶层给 `link`，条目给 `items[0].link` */
    fieldPath: string;
    /** 该 scope 下真正放行的写入动作与参数样例 */
    writeExample: NavWriteExample;
    vocabulary: string;
  };
  viaEvent?: { actions: string[]; note: string };
}

/** 整卡链接族四键（与 `editor/data/cardLink.ts` 逐字同名，禁止造第二套词汇）。 */
export const CARD_NAV_KEYS = ["link", "linkType", "linkTarget", "sourceUrl"] as const;

/** 菜单项链接词汇（与 `editor/utils/menuItems.ts::MenuItem` 逐字同名）。 */
export const MENU_NAV_KEYS = ["href", "linkType", "sourceUrl", "newTab"] as const;

export const CARD_NAV_VOCABULARY =
  "linkType: page(站内视图切换)|url(外链)|anchor(锚点)；linkTarget: _self(当前页)|_blank(新窗口)";

export const MENU_NAV_VOCABULARY =
  "linkType: page(站内视图切换)|url(外链)|anchor(锚点)|pane(内容面板)|modal(弹窗)|none；href: page=视图 id / url=完整 URL / anchor=元素 id；newTab: url 时新窗口打开";

export const NAV_VIA_EVENT_NOTE =
  "纯跳转优先设声明式 link/href 字段（发布/预览直接出 <a>），无需绑事件；" +
  "仅在需复合行为（跳转后再做其他动作 / 条件 / 节流 / 数据触发）时才绑 onClick→navigate/switchView。" +
  "二者并存时声明式 link 为唯一真源，事件侧会被 codegen 去重，避免 <a href> 与 addEventListener 双触发。";

const NOT_CLICKABLE: NavigationFacet = { clickable: false };

function keysOf(fields: NavSchemaField[]): string[] {
  return fields.map((f) => String(f.key ?? ""));
}

/**
 * 从注册表 `configSchema` 裁决导航 facet。
 * 顶层四键优先（老行为逐字保留）；其次 `list-editor` 的条目字段；最后 `menu-items`。
 * 只有同时具备「链接值键 + linkType」才算导航契约 —— 裸 `link` 不算，避免把普通
 * text 字段粉饰成跳转通道。
 */
export function navigationOf(def: { configSchema?: NavSchemaField[] }): NavigationFacet {
  const schema = def.configSchema ?? [];
  const topKeys = keysOf(schema);

  // ① 顶层四键：card / link-button / container（含 container 的三键变体）
  if (topKeys.includes("link") && topKeys.includes("linkType")) {
    return {
      clickable: true,
      declarative: {
        keys: CARD_NAV_KEYS.filter((k) => topKeys.includes(k)),
        scope: "config",
        fieldPath: "link",
        writeExample: {
          action: "component_config_set",
          args: {
            patch: {
              link: "https://apps.microsoft.com/detail/...",
              linkType: "url",
              linkTarget: "_blank",
            },
          },
        },
        vocabulary: CARD_NAV_VOCABULARY,
      },
      viaEvent: { actions: ["navigate", "switchView"], note: NAV_VIA_EVENT_NOTE },
    };
  }

  // ② 结构化条目：list-editor 的 itemFields（两个卡组）/ group 的 fields
  for (const f of schema) {
    const nested = f.itemFields ?? f.fields;
    if (!Array.isArray(nested) || nested.length === 0) continue;
    const itemKeys = keysOf(nested);
    if (!itemKeys.includes("link") || !itemKeys.includes("linkType")) continue;
    const listKey = String(f.key ?? "items");
    return {
      clickable: true,
      declarative: {
        keys: CARD_NAV_KEYS.filter((k) => itemKeys.includes(k)),
        scope: "items[i]",
        fieldPath: `${listKey}[0].link`,
        writeExample: {
          action: "component_field_set",
          args: { field: listKey, path: "0.link", value: "https://apps.microsoft.com/detail/..." },
        },
        vocabulary: CARD_NAV_VOCABULARY,
      },
      viaEvent: { actions: ["navigate", "switchView"], note: NAV_VIA_EVENT_NOTE },
    };
  }

  // ③ 菜单项：menu-items 的字段由编辑器内置，schema 里不带 itemFields，
  //    所以只能按字段类型识别；词汇用 href 而非 link（与 MenuItem 类型同名）。
  const menu = schema.find((f) => f.type === "menu-items");
  if (menu) {
    const listKey = String(menu.key ?? "menuItems");
    return {
      clickable: true,
      declarative: {
        keys: [...MENU_NAV_KEYS],
        scope: "menuItems[i]",
        fieldPath: `${listKey}[0].href`,
        writeExample: {
          action: "component_field_set",
          args: { field: listKey, path: "0.href", value: "https://example.com" },
        },
        vocabulary: MENU_NAV_VOCABULARY,
      },
      // 菜单项没有整件级 onClick 跳转，事件侧不适用；不假装有。
      viaEvent: undefined,
    };
  }

  return NOT_CLICKABLE;
}
