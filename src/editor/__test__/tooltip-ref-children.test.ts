import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * 契约锁：**MUI Tooltip 的 children 必须是「能持有 ref」的元素**，否则运行时/propTypes 双报错
 * （「Invalid prop `children` supplied to ForwardRef(Tooltip)」+「Function components cannot be given refs」），
 * 且 tooltip 的位置测量与事件绑定会静默失效。
 *
 * 本仓库真实踩过：`apiPanelShared.tsx` 的 `SettingRow` 是普通函数组件，却被
 * `BasicConfigSection.tsx` / `EditorCanvasPanel.tsx` 直接塞进 `<Tooltip>`（见 2026-10-04）。
 * 这种「写的时候没报错、跑起来控制台一片红」的问题只会在 dev 控制台暴露，靠人眼复查必然漏，
 * 所以这里**扫源码**把「Tooltip 直接子元素 = 非 ref-safe 组件」钉死。
 */

/**
 * 判据补充：`*Icon` 一律放行 —— `@mui/icons-material` 的图标全部基于 SvgIcon（forwardRef），
 * 本项目图标命名也统一以 Icon 结尾，这条规则等价于「图标可挂 ref」。
 */
const isRefSafe = (tag: string): boolean =>
  MUI.has(tag) || HTML.has(tag) || REF_SAFE_CUSTOM.has(tag) || tag.endsWith("Icon");

/** MUI 组件（本身是 forwardRef，可挂 ref） */
const MUI = new Set([
  "Box", "Chip", "IconButton", "Button", "Switch", "TextField", "Select", "MenuItem",
  "Typography", "Slider", "Paper", "Link", "InputBase", "FormControl", "Checkbox",
  "Radio", "ToggleButton", "ToggleButtonGroup", "Divider", "Fab", "Badge", "Avatar",
  "ListItem", "ListItemButton", "List", "Tooltip", "Autocomplete", "InputLabel",
]);
/** 原生标签（可挂 ref） */
const HTML = new Set(["span", "div", "p", "a", "button", "label", "input", "img", "div"]);
/**
 * 本项目自定义但**已 forwardRef** 的组件 —— 加进白名单的唯一理由。
 * 新增此类组件时：确认它真的 `forwardRef` 且把 ref 落到根 DOM，再补这里，否则别加。
 */
const REF_SAFE_CUSTOM = new Set(["SettingRow"]);

const SRC_ROOT = join(process.cwd(), "src");

function walk(dir: string): string[] {
  const out: string[] = [];
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names) {
    if (n === "node_modules" || n === "dist" || n === "target" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (n.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** 所有 `<Tooltip …>` 的直接子元素标签名（Tooltip 的属性都在开始标签内，非贪婪取首个 `>`） */
function tooltipChildTags(src: string): Array<{ line: number; tag: string }> {
  const hits: Array<{ line: number; tag: string }> = [];
  const re = /<Tooltip\b[^>]*?>\s*<([A-Za-z][A-Za-z0-9.]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    hits.push({ line: src.slice(0, m.index).split("\n").length, tag: m[1] });
  }
  return hits;
}

describe("Tooltip children 必须能持有 ref", () => {
  const offenders: string[] = [];
  const files = walk(SRC_ROOT);
  const scanned = files.length;
  for (const f of files) {
    const hits = tooltipChildTags(readFileSync(f, "utf8"));
    for (const h of hits) {
      if (!isRefSafe(h.tag)) offenders.push(`${f.replace(process.cwd(), ".")}:${h.line}  <${h.tag}>`);
    }
  }

  test(`扫描 ${scanned} 个 .tsx，Tooltip 直接子元素全部 ref-safe`, () => {
    expect(scanned).toBeGreaterThan(50); // 防「目录没找到 → 空跑通过」的假绿灯
    expect(offenders).toEqual([]);
  });

  test("白名单成员 SettingRow 确实声明成 forwardRef（白名单不漂移）", () => {
    const src = readFileSync(join(SRC_ROOT, "editor/panels/apiPanelShared.tsx"), "utf8");
    expect(src).toContain("forwardRef<HTMLDivElement, SettingRowProps>");
  });
});
