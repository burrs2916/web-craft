import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const NODE = {
  label: "文档",
  icon: "description",
  badge: 150,
  descs: [{ label: "大小", value: "1.2MB" }],
};

const render = (type: string, config: Record<string, unknown> = {}, iconData?: Record<string, string>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[], iconData: iconData ?? {} };
  const comp: any = {
    id: "c1", type, name: type,
    transform: createDefaultTransform({ x: 0, y: 0, width: 240, height: 260 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: JSON.stringify([NODE]), ...config },
  };
  return getCodegen(type)!(comp, sink as never);
};

describe("视觉增强三件套 tree-icon/badge/rich 契约（2026-10-07）", () => {
  test("① tree-icon：Material 几何表 + 未知图标兜底", () => {
    const html = render("tree-icon");
    expect(html, "应烘入图标路径表").toContain("ICONS = {");
    expect(html, "应有兜底路径").toContain("ICON_FALLBACK");
    expect(html, "未知图标必须 fallback 不能空").toContain("ICONS[k] ? ICONS[k] : ICON_FALLBACK");
    expect(html, "material: 前缀须先归一再查表（2026-10-13 小黑点修复）").toContain("indexOf('material:')===0 ? name.slice(9) : name");
    // 图标在标签前
    expect(html, "图标应挂在行内").toContain("extraFor(row)");
  });

  test("② tree-icon：图标尺寸可配", () => {
    const html = render("tree-icon", { nodeIconSize: 24 });
    /**
     * 尺寸走**运行时变量** `ICON_SIZE` 拼接（`'width:' + ICON_SIZE + 'px;…'`），
     * 不会烘成字面量 `width:24px` → 只锁变量赋值，别去匹配拼接后的字面量。
     */
    expect(html, "尺寸应进产物").toContain("var ICON_SIZE = 24");
    expect(html, "svg 宽度应引用该变量").toContain("ICON_SIZE + 'px");
  });

  test("③ tree-badge：超上限 99+", () => {
    const html = render("tree-badge");
    expect(html, "应烘入上限值").toContain("var BADGE_MAX =");
    expect(html, "超上限应显示 N+").toContain("BADGE_MAX + '+'");
    expect(render("tree-badge", { badgeMax: 9 }), "上限可配").toContain("var BADGE_MAX = 9");
  });

  test("④ tree-badge：告警阈值分档", () => {
    const html = render("tree-badge", { badgeWarnAt: 100, badgeWarnColor: "#ff0000" });
    expect(html, "应烘入告警阈值").toContain("var WARN_AT = 100");
    expect(html, "应烘入告警色").toContain("#ff0000");
    // 阈值 0 = 不分档
    expect(render("tree-badge", { badgeWarnAt: 0 }), "阈值 0 不分档").toContain("var WARN_AT = 0");
    expect(render("tree-badge", { badgeWarnAt: 0 }), "0 时不该套告警色").toContain("WARN_AT > 0 &&");
  });

  test("⑤ tree-badge：徽标底色可配", () => {
    expect(render("tree-badge", { badgeBg: "#00ff00" }), "底色应生效").toContain("#00ff00");
    expect(render("tree-badge", { badgeColor: "#000000" }), "文字色应生效").toContain("#000000");
  });

  test("⑥ tree-rich：描述项渲染 + 对象兜底", () => {
    const html = render("tree-rich");
    expect(html, "应有描述项取函数").toContain("function descsOf");
    expect(html, "对象应取内层 label/name/title 兜底").toContain("it.name");
    expect(html, "值应走 text/content 兜底").toContain("it.content");
    expect(html, "缺 value 应跳过（不出 [object Object]）").toContain("if (val == null) continue");
  });

  test("⑦ tree-rich：标签色/值色/间距可配", () => {
    const html = render("tree-rich", {
      descLabelColor: "#aaaaaa",
      descValueColor: "#bbbbbb",
      descGap: 12,
      descColumns: true,
    });
    expect(html, "标签色应生效").toContain("#aaaaaa");
    expect(html, "值色应生效").toContain("#bbbbbb");
    expect(html, "间距应生效").toContain("gap:12px");
    expect(html, "竖排应生效").toContain("var DESC_COLS = true");
  });

  test("⑧ 三组件共享骨架（行为一致，不是三份各写一套）", () => {
    const a = render("tree-icon");
    const b = render("tree-badge");
    const c = render("tree-rich");
    // 骨架函数三组件都该有
    for (const html of [a, b, c]) {
      expect(html, "都该有 flatten").toContain("function flatten");
      expect(html, "都该有展开态类").toContain("is-open");
      expect(html, "都该有选中态类").toContain("is-sel");
      expect(html, "都该有 render 入口").toContain("function render");
    }
  });

  test("⑨ 接口模式：归一时保留视觉字段（icon/badge/descs 不能丢）", () => {
    for (const type of ["tree-icon", "tree-badge", "tree-rich"]) {
      const html = render(type, { apiUrl: "/api/tree", dataMode: "api" });
      expect(html, `${type} 应产出归一`).toContain("function normalize");
      expect(html, `${type} 应保留 icon`).toContain("raw.icon");
      expect(html, `${type} 应保留 badge`).toContain("raw.badge");
      expect(html, `${type} 应保留 descs`).toContain("raw.descs");
    }
  });

  test("⑩ 只读不响应", () => {
    const off = render("tree-icon", { disabled: true });
    expect(off, "禁用开关应生效").toContain("var DISABLED = true");
    expect(off, "禁用时不绑定点击").toContain("if (DISABLED) return");
  });

  test("⑪ tree-icon：图标芯片默认关闭 → 产物与接入前逐字节一致（无 ICON_SHAPE / 无 -icochip）", () => {
    const html = render("tree-icon");
    expect(html, "默认不应出现图标芯片常量").not.toContain("ICON_SHAPE");
    expect(html, "默认不应出现图标芯片类").not.toContain("-icochip");
    expect(html, "默认仍是裸图标").toContain("-ico");
  });

  test("⑫ tree-icon：图标芯片圆形 → 带底色芯片 + 圆角映射", () => {
    const html = render("tree-icon", { iconShape: "circle", iconBgColor: "#abcdef" });
    expect(html, "应烘入形状常量").toContain('ICON_SHAPE = "circle"');
    expect(html, "应烘入底色常量").toContain('ICON_BG = "#abcdef"');
    expect(html, "应产出图标芯片类").toContain("-icochip");
    // 半径映射锁在编译期三元里（circle→50% / rounded→6px / square→0），运行时才求值
    expect(html, "圆角映射应含 50%").toContain("ICON_SHAPE === 'circle' ? '50%' : (ICON_SHAPE === 'square' ? '0' : '6px')");
    expect(html, "应带底色拼接").toContain("background-color:' + ICON_BG");
  });

  test("⑬ tree-icon：图标芯片圆角 / 方形 → 形状常量正确", () => {
    expect(render("tree-icon", { iconShape: "rounded" }), "圆角形状常量").toContain('ICON_SHAPE = "rounded"');
    expect(render("tree-icon", { iconShape: "square" }), "方形形状常量").toContain('ICON_SHAPE = "square"');
  });

  test("⑭ 徽标树/富文本树不受图标芯片影响（kind 门控）", () => {
    expect(render("tree-badge", { iconShape: "circle" }), "徽标树不应出现图标芯片").not.toContain("-icochip");
    expect(render("tree-rich", { iconShape: "circle" }), "富文本树不应出现图标芯片").not.toContain("-icochip");
  });

  test("⑮ tree-icon：自定义图标（custom-）发布端烘 CUST_ICONS 渲 <img>（2026-10-26 修复编辑可见发布消失）", () => {
    const data = JSON.stringify([{ label: "文档", icon: "custom-abc" }, { label: "图片", icon: "description" }]);
    const html = render("tree-icon", { data }, { "custom-abc": "data:image/png;base64,AAAA" });
    expect(html, "应烘自定义图标表").toContain("var CUST_ICONS");
    expect(html, "data URL 应烘进表").toContain("data:image/png;base64,AAAA");
    expect(html, "应有 custom- 运行时分支").toContain("indexOf('custom-') === 0");
    expect(html, "应渲染 <img>（非 fallback 圆点）").toContain(`'<img src="' + escIco(__cu)`);
  });

  test("⑯ tree-icon：无自定义图标 → CUST_ICONS/escIco 零注入（产物与无此能力前一致）", () => {
    const html = render("tree-icon");
    expect(html, "空表不烘 CUST_ICONS").not.toContain("CUST_ICONS");
    expect(html, "空表不烘 escIco").not.toContain("escIco");
    // 传了空 iconData 与不传必须同构（uid 随机，先归一再比对）
    const strip = (s: string) => s.replace(/-[0-9a-z]{7}\b/g, "-UID");
    expect(strip(render("tree-icon", {}, {}))).toBe(strip(render("tree-icon")));
  });

  test("⑰ tree-icon：自定义图标 + 图标芯片 → img 包进 chip；badge/rich 烘表渲裸 img", () => {
    const data = JSON.stringify([{ label: "文档", icon: "custom-abc" }]);
    const html = render("tree-icon", { data, iconShape: "circle" }, { "custom-abc": "data:image/png;base64,AAAA" });
    expect(html, "custom 分支的 img 应包进 chip").toContain(
      `;display:inline-flex;align-items:center;justify-content:center"><img src="' + escIco(__cu)`,
    );
    // badge/rich 都渲染节点图标（公用属性）→ 自定义图标同样烘表（裸 img，不包芯片）
    for (const type of ["tree-badge", "tree-rich"]) {
      const h = render(type, { data }, { "custom-abc": "data:image/png;base64,AAAA" });
      expect(h, `${type} 应烘自定义图标表`).toContain("var CUST_ICONS");
      expect(h, `${type} 的 custom 应渲裸 img`).toContain(`return '<img src="' + escIco(__cu)`);
      expect(h, `${type} 不应有芯片包装的 img`).not.toContain(`justify-content:center"><img src="' + escIco(__cu)`);
    }
  });

  test("㉒ 无自定义图标 → 三件套 CUST_ICONS 零注入（老实例逐字节不变）", () => {
    for (const type of ["tree-icon", "tree-badge", "tree-rich"]) {
      const h = render(type);
      expect(h, `${type} 空表零注入`).not.toContain("CUST_ICONS");
      expect(h, `${type} 空表不烘 escIco`).not.toContain("escIco");
    }
  });

  test("⑱ 整树接口未配 lazyUrl → 自动派生子层地址（apiBase 注入懒内核，与编辑区同口径）", () => {
    const html = render("tree-icon", { apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "应烘 apiBase 供运行时派生").toContain('API_BASE = "/api/tree"');
    expect(html, "懒加载内核应注入").toContain("var LAZY_ON = true");
    expect(html, "无 children 非叶子应可展开").toContain("hasKids || (LAZY_ON && !n.isLeaf)");
  });

  test("⑲ 静态模式无 lazyUrl → 懒内核零注入（零回归）", () => {
    const html = render("tree-icon");
    expect(html, "静态无懒加载不应注入内核").not.toContain("LAZY_ON");
  });

  test("⑳ tree-rich：描述项并入点击域（-node 绑定），icon/badge 保持 -row 原样（2026-10-26）", () => {
    const rich = render("tree-rich");
    expect(rich, "非虚拟应绑节点域").toMatch(/querySelectorAll\('\.tree-rich-[a-z0-9]+-node'\)/);
    expect(rich, "节点域内应定位行").toContain("host.querySelector");
    const richV = render("tree-rich", { virtual: true });
    expect(richV, "虚拟委托应放宽到节点域").toMatch(/closest\('\.tree-rich-[a-z0-9]+-node'\)/);
    expect(render("tree-icon"), "icon 应保持行绑定").toMatch(/querySelectorAll\('\.tree-icon-[a-z0-9]+-row'\)/);
    expect(render("tree-badge"), "badge 应保持行绑定").toMatch(/querySelectorAll\('\.tree-badge-[a-z0-9]+-row'\)/);
  });

  test("㉑ rich/badge：节点图标（icon/menuIcon 配了才渲染，无图标不落圆点）", () => {
    for (const type of ["tree-rich", "tree-badge"]) {
      const html = render(type);
      expect(html, `${type} 应有图标判据分支`).toContain("nodeIcon ? iconSvg(String(nodeIcon)) : ''");
      expect(html, `${type} 应取 icon/menuIcon 双字段`).toContain("n.icon != null ? n.icon : (n.menuIcon != null ? n.menuIcon : '')");
      // 裸图标（非芯片）：iconShape 是图标树独占
      expect(html, `${type} 不应注入图标芯片`).not.toContain("ICON_SHAPE");
    }
  });
});
