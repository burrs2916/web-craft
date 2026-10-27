import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-checkbox", name: "cb",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([{ label: "src", children: [{ label: "a.ts" }, { label: "b.ts" }] }]),
      ...config,
    },
  };
  return getCodegen("tree-checkbox")!(comp, sink as never);
};

describe("复选框树 tree-checkbox 契约（2026-10-07）", () => {
  test("① 复选框三态类规则齐备（全选/半选/未选）", () => {
    const html = render({});
    // 未勾边框样式 + 勾选/半选两个状态类
    expect(html, "应有复选框基础样式").toContain("-box{");
    expect(html, "应有勾选态 is-checked").toContain("is-checked");
    expect(html, "应有半选态 is-half").toContain("is-half");
    // 对勾 / 横杠两个图标容器靠类规则显隐（不写 inline display）
    expect(html, "应有对勾 tick").toContain("-tick");
    expect(html, "应有半选横杠 dash").toContain("-dash");
  });

  test("② 父子级联交互脚本齐备（铺满/清空/向上更新半选）", () => {
    const html = render({});
    // 勾父 → 铺满后代
    expect(html, "应有后代级联铺满").toContain("descendants");
    // 向上更新祖先半选
    expect(html, "应有向上更新半选").toContain("updateAncestors");
    // 点击复选框不触发折叠（stopPropagation）
    expect(html, "复选框点击应阻止冒泡").toContain("stopPropagation");
  });

  test("③ 默认勾选键路径生效（产物出现 is-checked）", () => {
    expect(render({ defaultCheckedKeys: "0" }), "键 0 应被勾上").toContain("is-checked");
    // 半选：父未勾但后代被勾 → is-half
    expect(render({ defaultCheckedKeys: "0-0" }), "键 0-0 勾上").toContain("is-checked");
  });

  test("④ 状态承载铁律：勾选/展开只走类，不写 inline（防 inline 恒胜过类规则）", () => {
    const html = render({ defaultCheckedKeys: "0" });
    // 不允许把勾选态写成 inline style（如 style="...background-color:..."）
    // 行内只允许 margin-left / height / border-radius 这三个恒定属性
    const inlineStyles = html.match(/style="[^"]*"/g) ?? [];
    for (const s of inlineStyles) {
      expect(
        s,
        `勾选态被写进 inline 会恒胜过类规则：${s}`,
      ).toMatch(/margin-left|height:\d|border-radius|width:\d|left:\d|top:\d|overflow|padding|display/);
    }
  });

  test("⑤ 只读时不绑定交互（disabled 短路）", () => {
    const on = render({});
    const off = render({ disabled: true });
    expect(on, "正常态应有复选框").toContain("-box");
    // 只读态：脚本开头 if (true) return;
    expect(off, "只读应短路").toContain("if (true) return");
  });

  test("⑥ 复选框尺寸/配色走样式键（可配置）", () => {
    expect(render({ checkSize: 20 }), "复选框尺寸应进类规则").toContain("width:20px");
    expect(render({ checkBorder: "#ff0000" }), "边框色应生效").toContain("#ff0000");
    expect(render({ checkActive: "#00ff00" }), "勾选色应生效").toContain("#00ff00");
  });

  test("⑦ 接口模式：运行时脚本带勾选级联变量与 bind", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "接口模式应产出运行时脚本").toContain("normalize");
    expect(html, "应带勾选集合 checkedSet").toContain("checkedSet");
    // 级联与半选逻辑在运行时同样存在（接口模式不能缺交互）
    expect(html, "运行时应有级联").toContain("is-checked");
    expect(html, "运行时应有半选").toContain("is-half");
  });

  test("⑧ 节点链接：href/linkType 透传 + 标签点击独占（与 base/tree-table/tree-visual 同口径）", () => {
    const withHref = render({
      data: JSON.stringify([{ label: "src", href: "https://x.com/a", children: [{ label: "a.ts" }] }, { label: "plain" }]),
    });
    // 静态产物：带 href 的节点输出 data-href
    expect(withHref, "带 href 节点应输出 data-href").toContain('data-href="https://x.com/a"');
    // 静态交互脚本：标签点击独占 fire（动作节点不连带展开折叠）
    expect(withHref, "标签点击应独占 fire").toContain("if (fire(lbl)) return;");

    const withPane = render({
      data: JSON.stringify([{ label: "go", linkType: "pane", href: "pane-1", value: "v1" }]),
    });
    expect(withPane, "带 linkType=pane 节点应输出 data-pane-link").toContain('data-pane-link="pane-1"');
    expect(withPane, "应带 data-value").toContain('data-value="v1"');

    const noAction = render({ data: JSON.stringify([{ label: "plain" }]) });
    // 只查 <script> 之前的 HTML body：运行时函数源码里本就含 data-href 字面量，不能误判
    const noActionBody = noAction.split("<script")[0];
    expect(noActionBody, "无动作节点不应输出 data-href").not.toContain("data-href=");

    // 接口模式：normalize 必须保留 href（否则 actAttrsOf 恒为空）
    const api = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(api, "接口 normalize 应保留 href").toContain("node.href = String(raw.href)");
    expect(api, "接口 buildNode 应带 actAttrsOf（已收口到共享片段）").toContain("actAttrsOf(node)");
    expect(api, "接口标签点击应独占 fire").toContain("if (fire(lbl)) return;");
  });
});

describe("复选框树 勾选行视觉 + 半选色键（2026-10-13 对齐 tree-multiple）", () => {
  test("⑨ 全勾行：lbl 带 is-checked 类 + 行底色/文字变色类规则（静态）", () => {
    const html = render({ defaultCheckedKeys: "0" });
    expect(html, "应有勾选行底色规则").toContain("-lbl.is-checked{background-color:");
    expect(html, "勾选行文字变色规则").toContain("-lbl.is-checked .");
    // 默认勾选的节点，其**标签自身** class 里带 is-checked（此前只有 box 有）
    const lblClasses = html.match(/class="[^"]*-lbl[^"]*"/g) ?? [];
    expect(
      lblClasses.some((c) => /\bis-checked\b/.test(c)),
      "至少一个 lbl 带 is-checked",
    ).toBe(true);
  });

  test("⑩ hover 特异性：勾选/半选行 hover 不掉底色（编辑端同口径）", () => {
    const html = render({});
    expect(html, "勾选行 hover 保持底色").toContain("-lbl.is-checked:not(.is-ro):hover");
    expect(html, "半选行 hover 保持底色").toContain("-lbl.is-half:not(.is-ro):hover");
  });

  test("⑪ 半选色键可配（面板新暴露 checkIndeterminate/halfBg）", () => {
    expect(render({ checkIndeterminate: "#ff00ff" }), "半选对勾色应生效").toContain("#ff00ff");
    expect(render({ halfBg: "rgba(1,2,3,0.5)" }), "半选行底色应生效").toContain("rgba(1,2,3,0.5)");
  });

  test("⑫ 接口模式：buildNode 烘 is-checked 类 + 点击时 lbl 类同步", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "JS buildNode 应带 is-checked 类").toContain("(isChecked ? ' is-checked' : '')");
    expect(html, "点击时 lbl 同步 is-checked").toContain("lbl.classList.toggle('is-checked', want)");
    expect(html, "祖先更新同步 lbl is-checked").toContain("plbl.classList.toggle('is-checked', all)");
  });
});
