import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-editable", name: "e",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 300 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([{ label: "src", children: [{ label: "a.ts" }] }]),
      ...config,
    },
  };
  return getCodegen("tree-editable")!(comp, sink as never);
};

/**
 * 只取**静态 HTML 区**（style 之后、script 之前）。
 * ⚠️ 判"某个编辑控件有没有渲染"必须限定在这个区间 ——
 *交互脚本里也含 `<input …>` 的**字符串字面量**（供运行时重绘用），
 * 全文搜索会永远命中，导致"关闭了却还在"的假失败。
 */
const staticHtml = (html: string): string => {
  const a = html.indexOf("</style>");
  const b = html.indexOf("<script>", a);
  return a < 0 ? html : html.slice(a, b < 0 ? html.length : b);
};

describe("可编辑树 tree-editable 契约（2026-10-07）", () => {
  test("① 编辑框默认隐藏、编辑态才出现（类规则切换）", () => {
    const html = render({});
    expect(html, "编辑框应存在").toContain("-edit");
    // 默认 display:none，出现靠 is-editing 类
    expect(html).toContain(".is-editing .");
    expect(html, "编辑框默认隐藏").toContain("display:none");
  });

  test("② 双击进入编辑 + Enter/Esc/失焦提交", () => {
    const html = render({});
    expect(html, "应监听双击").toContain("dblclick");
    expect(html, "应处理 Enter").toContain("'Enter'");
    expect(html, "应处理 Esc").toContain("'Escape'");
    expect(html, "失焦应提交").toContain("onblur");
  });

  test("③ 增删开关真实控制按钮产出（诚实性）", () => {
    // 全开：三类按钮都在
    const all = render({ allowRename: true, allowAdd: true, allowDelete: true });
    expect(all, "应有改名框").toContain("-edit");
    expect(all, "应有新增按钮").toContain("data-add=");
    expect(all, "应有删除按钮").toContain("data-del=");
    // 根级新增：底部那个「+ 新节点」块（判据是产物文本，不是源码变量名）
    expect(all, "应有根级新增").toContain("+ 新节点");

    // 全关：只有展示，无编辑控件（判据限定静态 HTML 区，见 staticHtml 注释）
    const none = staticHtml(render({ allowRename: false, allowAdd: false, allowDelete: false }));
    expect(none, "关闭改名不应有编辑框").not.toContain("<input");
    expect(none, "关闭新增不应有加按钮").not.toContain("data-add=");
    expect(none, "关闭删除不应有删按钮").not.toContain("data-del=");
  });

  test("④ editable=false 整体退化为只读展示", () => {
    const html = staticHtml(render({ editable: false }));
    expect(html, "不可编辑时不应有编辑框").not.toContain("<input");
    expect(html, "不可编辑时不应有增删").not.toContain("data-del=");
    expect(html, "不可编辑时不应有新增").not.toContain("data-add=");
  });

  test("⑤ 编辑内核与数据层同口径（不可变纯函数语义）", () => {
    const html = render({});
    expect(html, "应有 doAdd").toContain("doAdd");
    expect(html, "应有 doDel").toContain("doDel");
    expect(html, "应有 doRename").toContain("doRename");
    // 复制语义：先map 浅拷贝再改，不能直接改原数组
    expect(html, "应做结构共享拷贝").toContain("children.slice()");
  });

  test("⑥ 操作区 hover 才显形（不常驻噪音）", () => {
    const html = render({});
    // 操作区类名带 uid 前缀（-act），默认 display:none，hover 行才显形
    expect(html, "操作区默认隐藏").toContain("-act{display:none");
    expect(html, "hover 行才显示").toContain(":hover .");
  });

  test("⑦ 新增节点默认名可配", () => {
    expect(render({}), "默认新节点名").toContain("新节点");
    expect(render({ newNodeLabel: "新建项" }), "自定义名应生效").toContain("新建项");
  });

  test("⑧ 编辑框/危险色样式可配", () => {
    expect(render({ editBg: "#123456" }), "编辑框底色应生效").toContain("#123456");
    expect(render({ dangerColor: "#ff0000" }), "危险色应生效").toContain("#ff0000");
  });

  test("⑨ 接口模式：运行时也带编辑能力", () => {
    const html = render({ apiUrl: "/api/t", dataMode: "api" });
    expect(html, "应产出运行时脚本").toContain("normalize");
    expect(html, "应准备 body 容器供重绘").toContain("-body");
  });
});

describe("可编辑树 键盘导航/ARIA + 接口接入编辑内核 + 只读契约（2026-10-14 补）", () => {
  // ⑩ 键盘导航运行时（2026-10-14 补）：静态 + 接口双端注入 teVisible/__tekb/aria-activedescendant；
  //    Enter 派发 dblclick（复用编辑进入）、Space 派发 click（复用展开），对齐编辑端键盘语义。
  test("⑩ 键盘导航运行时双端注入（移焦点 + Enter 进编辑 + Space 展开 + 哨兵）", () => {
    const html = render({});
    expect(html, "应有可见表函数 teVisible").toContain("teVisible");
    expect(html, "应有哨兵防重复 bind __tekb").toContain("__tekb");
    expect(html, "焦点走 aria-activedescendant").toContain("aria-activedescendant");
    expect(html, "Enter 复用双击编辑进入").toContain("dispatchEvent(new Event('dblclick'))");
    expect(html, "Space 复用单击展开").toContain("dispatchEvent(new Event('click'))");
    // 接口模式（renderBody 内）同样注入，不能只有静态有
    const api = render({ apiUrl: "/api/t", dataMode: "api" });
    expect(api, "接口模式也应有键盘运行时 teVisible").toContain("teVisible");
  });

  // ⑪ ARIA：行 treeitem + aria-expanded + id；容器 role=tree + tabindex（对齐族内键盘可达性）
  test("⑪ 行/容器 ARIA（treeitem + aria-expanded + id + role=tree + tabindex）", () => {
    const html = render({});
    expect(html, "行应 role=treeitem").toContain('role="treeitem"');
    expect(html, "行应 aria-expanded").toContain('aria-expanded="');
    expect(html, "行应有 id 供 aria-activedescendant 引用").toContain("-node-");
    expect(html, "容器应 role=tree").toContain('role="tree"');
    expect(html, "容器应可聚焦 tabindex=0").toContain('tabindex="0"');
  });

  // ⑫ 接口模式接入编辑内核（2026-10-14 修「空壳」）：renderBody 不只 normalize + 建容器，
  //    还注入 buildNode/paint/doAdd/doRename 并调 paint() 首绘——否则接口树不渲染、不可编辑。
  test("⑫ 接口模式接入编辑内核（不再空壳：buildNode/paint/doAdd/doRename + 首绘）", () => {
    const api = render({ apiUrl: "/api/t", dataMode: "api" });
    expect(api, "应有编辑内核 buildNode").toContain("function buildNode");
    expect(api, "应有重绘 paint 定义").toContain("function paint");
    expect(api, "应调用 paint() 首绘").toContain("paint()");
    expect(api, "应有改名内核 doRename").toContain("doRename");
    expect(api, "应有增内核 doAdd").toContain("doAdd");
    expect(api, "应有删内核 doDel").toContain("doDel");
  });

  // ⑬ 只读态整体阻断：editable=false → EDITABLE_MODE=false；click 展开与键盘 teSetOpen 均判 EDITABLE_MODE。
  test("⑬ 只读态整体阻断（EDITABLE_MODE=false + click/teSetOpen 守卫）", () => {
    const ro = render({ editable: false });
    expect(ro, "只读应 EDITABLE_MODE=false").toContain("var EDITABLE_MODE = false;");
    expect(ro, "click 展开应判 EDITABLE_MODE").toContain("if (!EDITABLE_MODE) return;");
    // teSetOpen（键盘左右展开）同样带只读守卫
    expect(ro, "键盘 teSetOpen 应判 EDITABLE_MODE").toMatch(/function teSetOpen[\s\S]*?if \(!EDITABLE_MODE\) return;/);
    // disabled（只读开关）同样 EDITABLE_MODE=false
    const dis = render({ disabled: true });
    expect(dis, "disabled 应 EDITABLE_MODE=false").toContain("var EDITABLE_MODE = false;");
  });
});
