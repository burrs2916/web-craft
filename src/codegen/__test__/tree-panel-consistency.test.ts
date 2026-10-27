/**
 * 树族属性栏「统一风格」契约锁（2026-10-17）
 *
 * 背景：ccat_tree 下 12 个完整树变体共用一套属性面板语言，但历史上各写各的 ——
 * 同一个 `disabled` 有「只读/禁用」两种叫法、同一个 `data` 散在「内容/数据/菜单」三个组、
 * 节点样式组叫过「节点/行样式/树节点/样式」四种名字。用户明确要求「统一风格，不要各自为各自」。
 *
 * 本轮已统一：group 名（数据/菜单/树节点/行样式/样式/图标 → 内容/节点/配色）、
 * label（禁用→只读、层级缩进→缩进、选中色→选中文字色、空栏提示→空数据提示、
 * 选中行底色→选中背景色），并给 7 个「已消费 s.activeBg 却缺面板字段」的变体补上 activeBgColor。
 *
 * 本测试锁四条：
 * 1. **共享键 group 一致**：家族规范组（内容/节点/配色/空态）优先，落到变体专属组的须登记理由；
 * 2. **共享键 label 一致**：取众数叫法，异义的须登记理由（防「懒得统一」混进来）；
 * 3. **诚实性闭环**：codegen 消费 `s.activeBg` 的变体必须暴露 `activeBgColor`；
 * 4. **反向防假控件**：不消费的变体不得暴露该字段。
 */
import { describe, test, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initBuiltinCodegens } from "../components";
import { componentRegistry } from "../../editor/registry";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
beforeAll(() => registerTableComponents());

/** 参与统一的树变体（icon/badge/rich 三件套共享 visualSchema，一并纳入） */
const TREE_TYPES = [
  "tree", "tree-checkbox", "tree-multiple", "tree-search", "tree-editable",
  "tree-async", "tree-draggable", "tree-table", "tree-select",
  "tree-menu", "tree-transfer", "tree-icon", "tree-badge", "tree-rich",
] as const;

/** type → 发布端 codegen 文件名（三件套共用 tree-visual.ts） */
const CODEGEN_FILE: Record<string, string> = {
  tree: "tree.ts",
  "tree-checkbox": "tree-checkbox.ts",
  "tree-multiple": "tree-multiple.ts",
  "tree-search": "tree-search.ts",
  "tree-editable": "tree-editable.ts",
  "tree-async": "tree-async.ts",
  "tree-draggable": "tree-draggable.ts",
  "tree-table": "tree-table.ts",
  "tree-select": "tree-select.ts",
  "tree-menu": "tree-menu.ts",
  "tree-transfer": "tree-transfer.ts",
  "tree-icon": "tree-visual.ts",
  "tree-badge": "tree-visual.ts",
  "tree-rich": "tree-visual.ts",
};

/** 家族规范组名（共享键必须落到这四个之一） */
const FAMILY_GROUPS = ["内容", "节点", "配色", "空态"] as const;

type Field = {
  key: string;
  label: string;
  group?: string;
  type?: string;
  help?: string;
  itemFields?: Field[];
  itemNormalize?: (raw: unknown) => Record<string, unknown>[];
  addItemLabel?: string;
};

const fieldsOf = (type: string): Field[] =>
  ((componentRegistry.get(type)?.configSchema ?? []) as Field[]).filter((f) => !!f?.key);

/** 同一 key 跨变体的取值分布：key → 取值 → 变体列表 */
function distribution(pick: (f: Field) => string | undefined) {
  const map = new Map<string, Map<string, string[]>>();
  for (const t of TREE_TYPES) {
    for (const f of fieldsOf(t)) {
      const v = pick(f);
      if (v == null) continue;
      if (!map.has(f.key)) map.set(f.key, new Map());
      const by = map.get(f.key)!;
      by.set(v, [...(by.get(v) ?? []), t]);
    }
  }
  return map;
}

/** 取规范值：优先家族规范组，否则取众数（并列时取首个，交由例外登记兜底） */
function canonicalOf(by: Map<string, string[]>, prefer?: readonly string[]): string {
  if (prefer) {
    for (const p of prefer) if (by.has(p)) return p;
  }
  let best = "", n = -1;
  for (const [v, ts] of by) if (ts.length > n) { best = v; n = ts.length; }
  return best;
}

/**
 * group 例外登记（type.key → 理由）。
 * 只允许「落到变体专属组是该变体的核心参数」这类语义理由，禁止「懒得统一」。
 */
const GROUP_EXCEPTIONS: Record<string, string> = {
  // tree / tree-multiple 的 virtualRowHeight 与 overscan 同属「虚拟化」组 —— 那是开启虚拟滚动的立身之本，
  // 同行高在 tree-table 归「节点」与其余行样式并列。同键不同组但各自分组自洽。
  "tree.virtualRowHeight": "虚拟化组与 overscan 并列，是 tree 开启虚拟滚动的核心参数组",
  "tree-multiple.virtualRowHeight": "虚拟化组与 overscan 并列，是 tree-multiple 开启虚拟滚动的核心参数组",
  // searchable：选择器里它决定「浮层里能不能筛候选」，与多选/清空同属选择行为；
  // 树表格里搜索是纯视图过滤（不改选中/勾选状态），与 tree-search 同属「搜索」功能域。
  "tree-select.searchable": "选择器里搜索服务于候选项筛选，与多选/清空同组；树表格的搜索是纯过滤视图，归搜索组",
};

/**
 * label 例外登记（type.key → 理由）。
 * 只允许「该变体的这个字段语义确实更窄/更具体，统一叫法会误导用户」。
 */
const LABEL_EXCEPTIONS: Record<string, string> = {
  // data：各变体的「数据」装的不是同一种东西
  "tree-async.data": "接口/懒加载模式下面板只编辑**根层**，子层由 lazyUrl 拉取 —— 叫「树数据」会误导",
  "tree-menu.data": "菜单项带 href/icon，是导航菜单数据而非普通树数据",
  "tree-transfer.data": "只装左栏候选，右栏由勾选搬运产生，叫「树数据」指代不清",
  // lineColor：不是「连接线」
  "tree-table.lineColor": "树表格的行分隔线是表格语义（行与行之间的横线），与树的父子连接线不是同一物；树表的连接线另用 treeLineColor",
  "tree-transfer.lineColor": "穿梭框用的是边框/分隔线，非树的连接线",
  // activeColor：不是「文字色」
  "tree-checkbox.activeColor": "同时驱动复选框勾选色与选中文字色，单叫「选中文字色」漏一半",
  "tree-transfer.activeColor": "驱动的是搬运按钮/勾色，与选中文字无关",
  // iconColor：着色范围各不相同
  "tree-table.iconColor": "同时着色表头与展开箭头",
  "tree-select.iconColor": "同时着色下拉箭头与节点图标",
  "tree-icon.iconColor": "同时着色展开箭头与节点数据图标",
  "tree-badge.iconColor": "同时着色展开箭头与节点数据图标",
  "tree-rich.iconColor": "同时着色展开箭头与节点数据图标",
  "tree-menu.iconColor": "菜单项没有展开箭头概念，此项只着色菜单图标",
  "tree-transfer.iconColor": "箭头与边框弱色共用一色",
};

describe("树族属性栏统一风格（2026-10-17）", () => {
  test("① 共享键的 group 跨变体一致（偏离家族规范组须登记理由）", () => {
    const bad: string[] = [];
    for (const [key, by] of distribution((f) => f.group)) {
      if (by.size <= 1) continue;
      const canon = canonicalOf(by, FAMILY_GROUPS);
      for (const [group, types] of by) {
        if (group === canon) continue;
        for (const t of types) {
          if (!GROUP_EXCEPTIONS[`${t}.${key}`]) {
            bad.push(`${t}.${key} → "${group}"，规范组是 "${canon}"（未登记理由）`);
          }
        }
      }
    }
    expect(bad, "同一 key 不允许跨变体落在不同组（例外须登记理由）").toEqual([]);
  });

  test("② 共享键的 label 跨变体一致（异义叫法须登记理由）", () => {
    const bad: string[] = [];
    for (const [key, by] of distribution((f) => f.label)) {
      if (by.size <= 1) continue;
      const canon = canonicalOf(by);
      for (const [label, types] of by) {
        if (label === canon) continue;
        for (const t of types) {
          if (!LABEL_EXCEPTIONS[`${t}.${key}`]) {
            bad.push(`${t}.${key} → "${label}"，家族叫法是 "${canon}"（未登记理由）`);
          }
        }
      }
    }
    expect(bad, "同一 key 不允许有未登记的多种叫法").toEqual([]);
  });

  test("③ 消费 s.activeBg 的变体必须暴露 activeBgColor（防「功能在面板缺」）", () => {
    const missing: string[] = [];
    for (const t of TREE_TYPES) {
      const src = fs.readFileSync(path.resolve(__dirname, `../components/${CODEGEN_FILE[t]}`), "utf8");
      if (!src.includes("s.activeBg")) continue; // 不消费 → 不该有面板字段
      if (!fieldsOf(t).some((f) => f.key === "activeBgColor")) {
        missing.push(`${t}（codegen 消费 s.activeBg 但面板无 activeBgColor）`);
      }
    }
    expect(missing, "消费选中底色的变体必须在面板暴露 activeBgColor").toEqual([]);
  });

  test("④ 反向：不消费 s.activeBg 的变体不得暴露 activeBgColor（防假控件）", () => {
    const extra: string[] = [];
    for (const t of TREE_TYPES) {
      const src = fs.readFileSync(path.resolve(__dirname, `../components/${CODEGEN_FILE[t]}`), "utf8");
      if (src.includes("s.activeBg")) continue;
      if (fieldsOf(t).some((f) => f.key === "activeBgColor")) {
        extra.push(`${t}（面板有 activeBgColor 但 codegen 不消费 → 假控件）`);
      }
    }
    expect(extra, "未消费选中底色的变体不得暴露该字段").toEqual([]);
  });

  test("⑤ 家族规范锚点：共享键必须落在 内容/节点/配色/空态 之一", () => {
    const CANON: Record<string, string> = {
      data: "内容", defaultExpandLevel: "内容", disabled: "内容", openNewTab: "内容",
      showIcon: "节点", nodeIconSize: "节点", indent: "节点", fontSize: "节点",
      textColor: "配色", activeColor: "配色", activeBgColor: "配色",
      hoverBgColor: "配色", iconColor: "配色", emptyText: "空态",
    };
    const bad: string[] = [];
    for (const t of TREE_TYPES) {
      for (const f of fieldsOf(t)) {
        const want = CANON[f.key];
        if (want && f.group !== want) bad.push(`${t}.${f.key}: "${f.group}" ≠ 规范 "${want}"`);
      }
    }
    expect(bad, "共享键必须落在家族规范组").toEqual([]);
  });

  test("⑥ 树族面板不再有 JSON textarea（海外普通用户不该手写 JSON）", () => {
    // tree-table.columns 已于 2026-10-17 去 JSON 化（textarea → list-editor），
    // 当时登记的 KNOWN 遗留已清零：本条现在是全量正向断言，不再有例外。
    const bad: string[] = [];
    for (const t of TREE_TYPES) {
      for (const f of fieldsOf(t)) {
        if (f.type !== "textarea") continue;
        if (/JSON/i.test(String(f.label ?? ""))) bad.push(`${t}.${f.key}（${f.label}）`);
      }
    }
    expect(bad, "树族面板不得有 JSON textarea").toEqual([]);
  });

  test("⑥b tree-table.columns 是 list-editor 且无 JSON 入口（老配置读得出）", () => {
    const f = fieldsOf("tree-table").find((x) => x.key === "columns");
    expect(f, "tree-table 应有 columns 字段").toBeTruthy();
    expect(f!.type, "数据列必须走可视化列表编辑器").toBe("list-editor");
    expect(f!.label).not.toMatch(/JSON/i);
    expect(String(f!.help ?? "")).not.toMatch(/JSON/i);
    // 逐条编辑器必须真能加行 + 有子字段，否则是个空壳控件
    expect(typeof f!.addItemLabel).toBe("string");
    expect(Array.isArray(f!.itemFields) && f!.itemFields!.length > 0).toBe(true);
    // 老配置（JSON 串）必须读得出来：itemNormalize 复用 data/ 真源归一函数，
    // 数组与 JSON 串两种写法归一出同一条（用户一存不会覆盖老数据）
    expect(typeof f!.itemNormalize).toBe("function");
    expect(f!.itemNormalize!('[{"field":"size","header":"大小"}]')).toEqual(
      f!.itemNormalize!([{ field: "size", header: "大小" }]),
    );
  });

  test("⑦ 例外登记表自身不许有空壳（每条都得有理由）", () => {
    const hollow = [
      ...Object.entries(GROUP_EXCEPTIONS).filter(([, r]) => !r || r.length < 8),
      ...Object.entries(LABEL_EXCEPTIONS).filter(([, r]) => !r || r.length < 8),
    ].map(([k]) => k);
    expect(hollow, "例外必须写清楚理由，禁止无条件放行").toEqual([]);
  });
});
