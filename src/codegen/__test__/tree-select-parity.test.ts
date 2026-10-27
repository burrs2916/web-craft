import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-select", name: "sl",
    transform: createDefaultTransform({ x: 0, y: 0, width: 260, height: 40 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([{ label: "src", children: [{ label: "a.ts" }] }, { label: "public" }]),
      ...config,
    },
  };
  return getCodegen("tree-select")!(comp, sink as never);
};

describe("树形选择器 tree-select 契约（2026-10-07）", () => {
  test("① 浮层沿用 form-select 约定（fixed + data-wcsel-panel）", () => {
    const html = render({});
    expect(html, "浮层应fixed 定位（与 form-select 一致）").toContain("position:fixed");
    expect(html, "应有 data-wcsel-panel 标记").toContain("data-wcsel-panel");
    expect(html, "浮层 z-index 应高").toContain("z-index:2147483000");
  });

  test("② ARIA 完整（combobox/listbox/option + aria-expanded）", () => {
    const html = render({});
    expect(html, "触发器 role=combobox").toContain('role="combobox"');
    expect(html, "应有 aria-haspopup").toContain("aria-haspopup");
    expect(html, "应有 aria-expanded").toContain("aria-expanded");
    /**
     * 浮层是**运行时动态创建**的（fixed 定位跟随触发器），
     * 所以 role 用 setAttribute 设置 —— 判据用单引号形式，
     * 不能找双引号（那是静态 HTML 才有的写法）。
     */
    expect(html, "浮层 role=listbox（运行时设置）").toContain("'listbox'");
    expect(html, "选项 role=option").toContain('role="option"');
    expect(html, "应有 aria-selected").toContain("aria-selected");
  });

  test("③ 键盘可达（Enter/Space/ArrowDown 开，Esc 关）", () => {
    const html = render({});
    expect(html, "Enter/Space/ArrowDown 打开").toContain("ArrowDown");
    expect(html, "Esc 关闭").toContain("Escape");
    expect(html, "触发器应可聚焦").toContain('tabindex="0"');
    // 点击外部 / 滚动 / 缩放都关闭（与 form-select 同）
    expect(html, "点击外部应关闭").toContain("mousedown");
    expect(html, "滚动应关闭").toContain("'scroll'");
    expect(html, "缩放应关闭").toContain("'resize'");
  });

  test("④ 路径回溯（体验关键：不让用户不知道选了什么）", () => {
    const html = render({ showPath: true });
    expect(html, "应有祖先路径拼接").toContain("function labelOf");
    expect(html, "路径分隔符应可配").toContain("' / '");
    // 深层键应能拼出多级标签
    expect(html, "应逐级下降取标签").toContain("parts.slice(0, i + 1).join('-')");
    // 单选默认不显示路径
    const noPath = render({ showPath: false });
    expect(noPath, "关闭时只取自身标签").toContain("var SHOW_PATH = false");
  });

  test("⑤ 失效键过滤（数据源换过不显示空白）", () => {
    const html = render({ defaultValue: "0,9-9,1" });
    expect(html, "应过滤不存在的键").toContain("function validSel");
    expect(html, "有效性判定用 nodeAt").toContain("!!nodeAt(k)");
    expect(html, "标签拼接应跳过空值").toContain(".filter(Boolean).join(SEP)");
  });

  test("⑥ 单选/多选行为不同（确定按钮 = 常驻 OKB，updateOk 显隐）", () => {
    /**
     * 2026-10-21 方案 A：确定按钮从「renderPanel 拼进 innerHTML」改为**常驻 OKB**
     * （build 时创建、renderPanel 经 updateOk 刷显隐/计数）——原 innerHTML 整体重绘
     * 会把搜索框一起清掉（P0-2）。判据锁 updateOk 的显隐条件表达式。
     */
    const single = render({ multiple: false });
    expect(single, "单选应关闭多选开关").toContain("var MULTIPLE = false");
    expect(single, "确定按钮显隐应由开关控制").toContain("(MULTIPLE && n)");
    expect(single, "单选选中后应关闭浮层").toContain("close();");
    const multi = render({ multiple: true });
    expect(multi, "多选应开启开关").toContain("var MULTIPLE = true");
    expect(multi, "应显示已选数量").toContain("已选 ");
  });

  test("⑦ 内置搜索可关", () => {
    // 同上：搜索框是运行时按SEARCHABLE 渲染，判据锁开关值
    expect(render({ searchable: true }), "搜索开启").toContain("var SEARCHABLE = true");
    expect(render({ searchable: false }), "搜索关闭").toContain("var SEARCHABLE = false");
    expect(render({}), "搜索框样式与占位应存在").toContain("-sb{");
    expect(render({}), "搜索占位可配").toContain("搜索");
  });

  test("⑧ 可清空", () => {
    expect(render({ clearable: true }), "应有清空按钮结构").toContain("-clr{");
    // uid 是随机后缀，断言用模式匹配（此前写死 ${uid} 字面量 → not.toContain 恒真 = 假绿）
    const off = render({ clearable: false });
    expect(off, "关闭时不应输出清空按钮节点").not.toMatch(/id="tree-sl-[a-z0-9]+-clr"/);
    expect(render({ clearable: true }), "开启时应输出清空按钮节点")
      .toMatch(/id="tree-sl-[a-z0-9]+-clr"/);
  });

  test("⑨ 占位文案与禁用", () => {
    expect(render({ placeholder: "选个部门" }), "占位应生效").toContain("选个部门");
    const off = render({ disabled: true });
    expect(off, "禁用时不可聚焦").toContain('tabindex="-1"');
    expect(off, "禁用时不绑定交互").toContain("if (true) return");
  });

  test("⑩ 接口模式：运行时归一 + 同一套逻辑", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "应产出运行时归一").toContain("function normalize");
    expect(html, "数据挂到root 供逻辑读").toContain("root.__tree");
    // 关键：接口模式必须复用同一套 path/validSel，不另写
    expect(html, "应复用 path 回溯").toContain("function labelOf");
    expect(html, "应复用失效键过滤").toContain("function validSel");
  });

  test("⑪ showIcon 双端对称（发布端曾恒显箭头 = 假控件）", () => {
    expect(render({ showIcon: true }), "开启应有箭头变量").toContain("var SHOW_ICON = true");
    /**
     * ⚠️ 箭头 svg 在**运行时三元** `SHOW_ICON ? '<svg…>' : ''` 里，
     * 编译期仍会烘入字面量；真正生效靠 SHOW_ICON 变量。
     * 判据锁"变量值 + 条件表达式"，不能反向断言字面量不存在。
     */
    const off = render({ showIcon: false });
    expect(off, "关闭应置 false").toContain("var SHOW_ICON = false");
    expect(off, "箭头应受开关控制").toContain("SHOW_ICON ?");
  });

  /* ── P0-4 键盘导航（2026-10-21）：浮层打开后 ↑↓ 移动、→← 展开折叠、Enter 选中 ── */
  test("⑫ 键盘导航结构契约（aria-activedescendant + 选项锚点 id + 高亮类规则）", () => {
    const html = render({});
    // 选项锚点 id（aria-activedescendant 指向它）
    expect(html, "选项应带锚点 id").toContain('id="tree-sl-');
    expect(html).toMatch(/id="tree-sl-[a-z0-9]+-oa-' \+ row\.key/);
    // 高亮类规则置于 is-sel 之前（同特异性，后者胜 → 选中行被经过仍显选中底色）
    const actIdx = html.indexOf("-opt.is-act{");
    const selIdx = html.indexOf("-opt.is-sel{");
    expect(actIdx, "应有 is-act 高亮规则").toBeGreaterThan(0);
    expect(actIdx, "is-act 必须在 is-sel 之前").toBeLessThan(selIdx);
    // 导航函数与 ARIA 挂载
    expect(html, "应有移动函数").toContain("function moveAct(dir)");
    expect(html, "应有展开折叠函数").toContain("function actArrow(dir)");
    expect(html, "应有 Enter 选中函数").toContain("function actEnter()");
    expect(html, "应有高亮绘制函数").toContain("function paintAct()");
    expect(html, "combobox 应挂 aria-activedescendant").toContain("setAttribute('aria-activedescendant'");
    // 打开态 keydown 覆盖 ↑↓→← + Home/End + Enter/Esc
    expect(html, "打开态应响应 ArrowUp/Down").toContain("e.key === 'ArrowDown'");
    expect(html, "应响应 ArrowRight/Left").toContain("e.key === 'ArrowRight'");
    expect(html, "应响应 Home/End").toContain("e.key === 'Home'");
    // 虚拟/非虚拟两路都存 CUR_ROWS（导航模型共用）+ 重绘后恢复高亮
    expect(html, "可见行应入导航模型").toContain("CUR_ROWS = body;");
    expect(html, "重绘后应恢复高亮").toContain("paintAct();");
  });

  /* ── P1-1 复选框模式（2026-10-21）：多选行首勾框 + 父子级联 + 半选派生 ── */
  test("㉓ 复选框模式契约：开启全量注入；单选/未配零注入（老实例不变）", () => {
    const on = render({ multiple: true, checkboxMode: true });
    // CSS：勾框三态 + 半选行底色（置于 is-sel 后 → 全勾行仍是选中底色）
    expect(on, "应有勾框规则").toMatch(/-box\{flex-shrink:0/);
    expect(on, "应有勾选态规则").toContain("-box.is-on{");
    expect(on, "应有半选态规则").toContain("-box.is-half{");
    expect(on, "应有半选行底色").toContain("-opt.is-half{");
    // JS：勾选集合 + 级联 + 派生 + 勾框 HTML
    expect(on, "应有勾选集合").toContain("var CHECKED = {};");
    expect(on, "应有级联函数").toContain("function tcSet(key, on)");
    expect(on, "应有后代收集").toContain("function tcDesc(");
    expect(on, "应有半选派生").toContain("function tcHalf(key)");
    expect(on, "应有勾框渲染").toContain("function boxHTML(key)");
    expect(on, "勾框应插入行首").toContain("boxHTML(row.key) + mark");
    // validSel 出口 = 叶子键（父子不重复计数）
    expect(on, "选中值只保留叶子键").toContain("n0.children && n0.children.length");
    // optClick 分流：checkbox 模式点行 = 级联勾选、不关浮层
    expect(on, "checkbox optClick 应走级联分支").toContain("tcSet(key, !tcChecked(key));");
    // 默认勾选初始化（读 SEL 落值，不写 __SEL__ 占位符 —— replace 只换第一处）
    expect(on, "应有级联初始化 IIFE").toContain("var __dk = SEL;");
    expect(on, "不得残留 __SEL__ 占位符").not.toContain("__SEL__");
    // 关闭态（老实例）：零注入
    const off = render({});
    expect(off, "未配多选不得有勾框规则").not.toContain("-box{");
    expect(off, "未配多选不得有勾选集合").not.toContain("CHECKED");
    expect(off, "未配多选 optClick 走老路径").toContain("SEL = [key];");
    // 单选 + checkboxMode：强制回落（checkbox 对单选无意义）
    const single = render({ checkboxMode: true });
    expect(single, "单选忽略 checkboxMode").not.toContain("var CHECKED");
    expect(single, "单选 optClick 回落老路径").toContain("SEL = [key];");
  });

  /* ── P1-2 连接线（2026-10-22）：扁平行结构纯 CSS 几何，与 tree-table 同款 ── */
  test("㉔ 连接线契约：开启全量注入；未配零注入（老实例不变）", () => {
    const on = render({ showLine: true });
    // CSS 三件套：竖段（末行收行心）+ 横 tick + stub 父下行短轨（is-open 门控）
    expect(on, "竖段应挂 is-sub 伪元素").toMatch(/-opt\.is-sub::before\{content:'';position:absolute;left:-?\d+px;top:0;bottom:0;width:1px;background-color:rgba\(255,255,255,0\.18\)/);
    expect(on, "末行竖段应收 50% 行心").toContain("is-sub.is-last::before{bottom:auto;height:50%;}");
    expect(on, "横 tick 应接本行箭头左缘").toMatch(/-opt\.is-sub::after\{content:'';position:absolute;left:-?\d+px;top:50%;width:\d+px;height:1px/);
    expect(on, "stub 父下行短轨应存在").toMatch(/-stub\{display:none;position:absolute;left:-?\d+px;top:50%;height:50%/);
    expect(on, "stub 应由 is-open 门控显示").toContain("is-open .tree-sl-");
    // 行类注入 + isLast 数据 + stub 元素
    expect(on, "应注入 is-sub/is-last 类片段").toContain("(row.level > 0 ? ' is-sub' : '') + (row.isLast ? ' is-last' : '')");
    expect(on, "flatten 应输出 isLast").toContain("isLast: i === nodes.length - 1");
    expect(on, "行首应插 stub 元素").toContain('<i class="tree-sl-');
    // 连接线颜色独立于行分隔线（一色一义）
    expect(on, "连接线应用 treeLineColor").toContain("rgba(255,255,255,0.18)");
    // 关闭态：零注入
    const off = render({});
    expect(off, "老实例不应有 is-sub 规则").not.toContain("is-sub");
    expect(off, "老实例不应有 stub").not.toContain("-stub");
    expect(off, "老实例不应有 isLast 字段").not.toContain("isLast");
  });

  /* ── P2 表单回写 + 变更事件（2026-10-22）：隐藏 input[name] 承载提交值 + wc:tree-select-change ── */
  test("㉕ 表单回写契约：隐藏 input[name] + 变更事件代码（fieldName 回落 + 显式覆盖）", () => {
    const def = render({});
    // 隐藏 input 承载提交值，name 回落 "tree-select"（无 fieldName/label）
    expect(def, "应产出隐藏 input").toContain('type="hidden"');
    expect(def, "name 应回落 tree-select").toContain('name="tree-select"');
    expect(def, "初始值应为空（无预选）").toMatch(/name="tree-select" value=""/);
    // 变更事件代码存在（对齐 Calendar 家族 wc:* 事件）
    expect(def, "应派发 wc:tree-select-change").toContain("wc:tree-select-change");
    // 显式 fieldName 应覆盖回落
    const named = render({ fieldName: "deptId" });
    expect(named, "fieldName 应覆盖 name").toContain('name="deptId"');
    // 多选连接符默认逗号
    expect(def, "事件代码应带 SEP_SUBMIT").toContain("SEP_SUBMIT");
  });

  /* ── 2026-10-23 搜索框遮挡修复（用户实测「背后有乱七八糟的东西」，CDP 实拍定性）：
     滚动态下行碎片/整行选项从搜索框四周透出，双机制：
     ① 面板 padding:4px 0 → sticky 子元素约束包含块 = 面板**内容盒**（内缩 4px），
        搜索框只能钉在距顶 4px 处，顶缘 4px 缝里滚动行直接透出（实拍可见被裁切的
        树节点文字碎片贴在搜索框上方）→ padding 归零，包含块与滚动口齐平；
     ② 搜索框 width:calc(100% - 16px) + margin:0 8px 4px → 左右 8px 漏边 + 底部 4px 缝，
        带底色（hover/选中/半选）的整行选项从缝隙透出 → 全宽零边距零圆角（方角与面板
        边框齐平，圆角会在角落留窥视孔），选项只能从正下方经过、被不透明底色完全盖住。 ── */
  test("㉖ 预览态双 bug 修复契约：sticky 钉住 + overscroll contain + wheel/scroll 判据", () => {
    const html = render({});
    // bug 1：搜索框 sticky 钉滚动口顶 + 全宽零漏边零缝隙（完整不透风）
    expect(html, "搜索框应全宽 sticky 钉顶（零侧漏边）").toMatch(/-sb\{position:sticky;top:0;z-index:1;width:100%;margin:0;/);
    expect(html, "搜索框应不透明底色（防选项透视）").toMatch(/-sb\{[^}]*background-color:/);
    expect(html, "搜索框背景应做轻微色差（白叠加层）").toMatch(/-sb\{[^}]*background-image:linear-gradient/);
    expect(html, "搜索框应方角（圆角留角落窥视孔）").toMatch(/-sb\{[^}]*border-radius:0;/);
    // 面板 padding 归零：sticky 包含块与滚动口齐平，顶缘 4px 缝不再透出滚动行
    expect(html, "面板 padding 应为 0").toMatch(/-panel\{[^}]*padding:0;/);
    // 滚动条隐藏（2026-10-23）：保留可滚动、仅隐轨道
    expect(html, "面板应隐藏滚动条（Firefox/旧Edge）").toMatch(/-panel\{[^}]*scrollbar-width:none/);
    expect(html, "面板应隐藏滚动条（WebKit 轨道）").toContain("-panel::-webkit-scrollbar{display:none;}");
    // 确定按钮 sticky 钉底（同款缺陷类：多选态滚出底缘被裁切）
    expect(html, "确定按钮应 sticky 钉底").toMatch(/-ok\{position:sticky;bottom:0;z-index:1;/);
    // bug 2 三件套之一：滚动容器 overscroll-behavior:contain（面板本体 = 非虚拟态滚动容器）
    expect(html, "面板应含 overscroll-behavior:contain").toMatch(/-panel\{[^}]*overscroll-behavior:contain/);
    // bug 2 三件套之二：非被动 wheel 监听 + 不可滚方向 preventDefault（补「内容不溢出压根滚不动」）
    expect(html, "wheel 监听应非被动").toContain("{ passive: false }");
    expect(html, "不可滚方向应切断链条（边界判据逐字锁）")
      .toContain("if (dy < 0 ? sc.scrollTop <= 0 : sc.scrollTop >= max - 1) e.preventDefault();");
    // bug 2 三件套之三：scroll 关闭监听目标判据（面板/OB 内滚动不关；外部滚动才关）
    expect(html, "scroll 监听应有目标判据").toContain("if (panel && (panel === t || panel.contains(t))) return;");
    // 虚拟态：OB 选项滚动容器同款 contain（与 tree-table 虚拟滚动容器既有约定对齐）
    const virt = render({ virtual: true });
    expect(virt, "OB 应含 overscroll-behavior:contain").toContain("-ob{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none");
    // 滚动条隐藏（2026-10-23，与面板同口径）
    expect(virt, "OB 应隐藏滚动条（Firefox/旧Edge）").toMatch(/-ob\{[^}]*scrollbar-width:none/);
    expect(virt, "OB 应隐藏滚动条（WebKit 轨道）").toContain("-ob::-webkit-scrollbar{display:none;}");
    // 老实例（非虚拟）零 OB 规则
    expect(html, "非虚拟态不应有 OB 规则").not.toContain("-ob{");
  });
});
