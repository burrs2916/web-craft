import { describe, test, expect } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: {
      data: JSON.stringify([
        { label: "src", type: "目录", size: 1280 },
        { label: "a.ts", type: "文件", size: 512 },
      ]),
      columns: JSON.stringify([
        { field: "type", header: "类型", width: "100px", align: "left" },
        { field: "size", header: "大小", width: "90px", align: "right" },
      ]),
      ...config,
    },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

describe("树形表格 tree-table 契约（2026-10-07）", () => {
  test("① 表头渲染（含树列标题 + 各数据列）", () => {
    const html = render({});
    expect(html, "应有表头容器").toContain("-head");
    expect(html, "树列标题应生效").toContain("名称");
    expect(html, "应渲染数据列表头").toContain("类型");
    expect(html, "应渲染数据列表头2").toContain("大小");
    // 自定义树列标题
    expect(render({ firstColumnHeader: "文件" }), "自定义树列标题应生效").toContain("文件");
  });

  test("② 复用表格列口径（不另造列模型）", () => {
    const html = render({});
    // 列元信息（field/header/width/align）应烘进产物
    expect(html, "列 field 应进产物").toContain('"field":"type"');
    expect(html, "列 header 应进产物").toContain('"header":"类型"');
    expect(html, "列宽应生效").toContain("width:100px");
    expect(html, "对齐应生效").toContain("justify-content:flex-end");
  });

  test("③ 单元格取值（按 field 取值）", () => {
    const html = render({});
    expect(html, "应有取值函数").toContain("function cellText");
    expect(html, "应剔除树结构字段").toContain("STRUCT");
    expect(html, "label 不作数据列").toContain("label:1");
  });

  test("④ 对象值不显示 [object Object]", () => {
    const html = render({});
    expect(html, "对象应取内层 label/name/title/text").toContain("v.name != null");
    expect(html, "兜底应走 text").toContain("v.text");
  });

  test("⑤ 树结构 + 展开/选中（只切类）", () => {
    const html = render({});
    expect(html, "应有展开态类").toContain("is-open");
    expect(html, "应有选中态类").toContain("is-sel");
    expect(html, "应监听展开点击").toContain("data-branch");
    // 缩进按层级
    expect(html, "缩进应按层级计算").toContain("row.level");
  });

  test("⑥ 表体滚动、表头固定", () => {
    const html = render({});
    expect(html, "表体应可纵向滚动").toContain("overflow-y:auto");
    expect(html, "表头应固定不缩").toContain("flex-shrink:0");
  });

  test("⑦ 空态与只读", () => {
    expect(render({}), "空态文案应进产物").toContain("暂无数据");
    expect(render({ emptyText: "没数据" }), "自定义空态应生效").toContain("没数据");
    expect(render({ disabled: true }), "只读应短路").toContain("var DISABLED = true");
  });

  test("⑧ 接口模式：运行时归一 + 同一套渲染逻辑", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "应产出运行时归一").toContain("function normalize");
    expect(html, "数据挂到 root 供渲染读").toContain("root.__tree");
    // 两端必须共用同一套 flatten/buildRow，不能接口模式另写一套
    expect(html, "接口模式仍用同一 flatten").toContain("function flatten");
    expect(html, "接口模式仍用同一 cellText").toContain("function cellText");
  });

  /* ── 虚拟滚动（2026-10-19 下沉为树家族共享能力，默认开启）── */
  test("⑨ virtual:true → 产物含窗口化运行时 + 固定行高 CSS", () => {
    const html = render({ virtual: true });
    // 切片函数（与编辑区 useTreeWindowing 同口径：兜底/钳制/守恒）
    expect(html, "应含切片函数").toContain("function vpaint");
    expect(html, "行高应烘进产物").toContain("ROW_H = 28");
    expect(html, "缓冲行数应烘进产物").toContain("VOVERSCAN = 3");
    // innerHTML 走 vpaint（而非全量 map）
    expect(html, "渲染应走切片").toContain("vpaint(rows)");
    // scroll → 重绘 + ResizeObserver（覆盖缩放与隐藏→可见）
    expect(html, "应监听 scroll 重绘").toContain("addEventListener('scroll'");
    expect(html, "应有 ResizeObserver").toContain("ResizeObserver");
    // 固定行高 + border-box（否则 border-bottom 1px 按内容盒叠加，占位数学全错）
    expect(html, "行应固定高且 border-box").toContain("min-height:28px;height:28px;box-sizing:border-box;border-bottom");
  });

  test("⑩ 老实例（无 virtual 键）→ 不产窗口化运行时，行 CSS 逐字节保持", () => {
    const html = render({});
    expect(html, "老实例不得出现切片函数").not.toContain("vpaint");
    expect(html, "老实例不得注入窗口化变量").not.toContain("ROW_H");
    expect(html, "老实例不得注入 RO 接线").not.toContain("VVIEWPORT");
    // 行 CSS 保持迁移前形态（无 height/box-sizing 附加）
    expect(html, "行 CSS 应逐字节保持").toContain("min-height:28px;border-bottom");
    expect(html, "老实例不应有固定行高").not.toContain("height:28px;box-sizing");
  });

  test("⑪ overscan 可配 + virtual:false 显式关闭", () => {
    expect(render({ virtual: true, overscan: 5 }), "缓冲行数应生效").toContain("VOVERSCAN = 5");
    expect(render({ virtual: true, virtualRowHeight: 40 }), "行高应生效").toContain("ROW_H = 40");
    const off = render({ virtual: false });
    expect(off, "显式关闭 = 老行为").not.toContain("vpaint");
    expect(off, "显式关闭 = 老行 CSS").toContain("min-height:28px;border-bottom");
  });

  test("⑫ 接口模式同样窗口化（不另写一套）", () => {
    const html = render({ virtual: true, apiUrl: "/api/tree", dataMode: "api" });
    expect(html, "接口模式也应走切片").toContain("function vpaint");
    expect(html, "接口模式也应有 RO 接线").toContain("ResizeObserver");
    // 接口重建入口复用同一 render（__renderAll → render → vpaint）
    expect(html, "接口重建入口应存在").toContain("__renderAll");
  });

  /* ── 懒加载派生（2026-10-20 P0-2：与编辑区 useTreeLazyLoad 同口径）── */
  test("⑬ 接口模式未配 lazyUrl → 发布端也有懒加载（apiBase 自动派生）", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    // 懒加载内核注入（此前发布端不认派生 → 编辑区有懒行为、发布端没有）
    expect(html, "应注入懒加载内核").toContain("loadInto");
    expect(html, "apiBase 应烘进产物").toContain("API_BASE");
    // 派生地址与编辑端口径一致：apiBase + "?value={value}"
    expect(html, "应含 value 派生").toContain("value={value}");
    // 分支判据走 canExpand（无 children 非叶子也可展开）
    expect(html, "分支判据应含懒加载门控").toContain("canExpand");
  });

  test("⑭ 显式 lazyUrl 优先 + 静态模式不误开懒", () => {
    const explicit = render({ apiUrl: "/api/tree", dataMode: "api", lazyUrl: "/api/kids?value={value}" });
    expect(explicit, "显式地址应烘进产物").toContain("/api/kids?value={value}");
    expect(explicit, "仍应有懒加载内核").toContain("loadInto");
    // 静态模式（哪怕配了 apiUrl）不派生 → 无懒内核，产物与接入前一致
    const staticMode = render({ apiUrl: "/api/tree" });
    expect(staticMode, "静态模式不应注入懒加载内核").not.toContain("loadInto");
    expect(staticMode, "静态模式不应有懒分支判据").not.toContain("canExpand");
  });

  /* ── 横向滚动（2026-10-20 P0-3：多列不再裁切）── */
  test("⑮ body 双轴滚动 + inner max-content + sticky 表头不透明底色", () => {
    const html = render({});
    // body 单容器双轴滚动（此前 overflow-x:hidden → 多列直接裁切不可达）
    expect(html, "body 应可横向滚动").toContain("overflow-x:auto");
    expect(html, "body 应可纵向滚动").toContain("overflow-y:auto");
    // inner：表头与行共享同一宽度 → 列永远对齐；max-content 允许整体横滚，min-100% 窄时铺满
    expect(html, "应有 inner 宽度容器").toMatch(/-inner\{display:flex;flex-direction:column;width:max-content;min-width:100%;\}/);
    // 表头 sticky 常驻顶部 + 不透明底色（行内容从底下过不能透）
    expect(html, "表头应 sticky").toMatch(/-head\{position:sticky;top:0;z-index:1;/);
    expect(html, "表头应有底色").toContain("background:rgba(255,255,255,0.08)");
    // 渲染目标改为 -rows：表头不被 innerHTML 重绘冲掉
    expect(html, "render 应写 -rows").toMatch(/querySelector\('\.tree-tb-[a-z0-9]+-rows'\)/);
    // DOM 结构：wrap > body > inner > (head + rows)
    expect(html, "应为三层嵌套结构").toMatch(/<div id="tree-tb-[a-z0-9]+"[^>]*class="tree-tb-[a-z0-9]+-wrap"[^>]*><div class="tree-tb-[a-z0-9]+-body"><div class="tree-tb-[a-z0-9]+-inner">/);
  });

  test("⑯ 自定义表头底色生效 + 老实例无 inner 时逐字节兼容", () => {
    expect(render({ headerBgColor: "#123456" }), "自定义底色应生效").toContain("background:#123456");
    // 迁移前的老断言仍成立：表头 flex-shrink:0（不随内容压缩）
    const html = render({});
    expect(html, "表头应固定不缩").toContain("flex-shrink:0");
  });

  /* ── 列排序（2026-10-20 P1-2：与编辑区 TreeTableRenderer / 数据层 sortTreeTableRows 同口径）── */
  test("⑰ 可排序列 → 注入排序运行时（三态机 + 分组排序 + 表头重建）", () => {
    const html = render({
      columns: JSON.stringify([
        { field: "type", header: "类型", sortable: true },
        { field: "size", header: "大小", sortable: true },
      ]),
    });
    // 排序状态机（与表格组件三态循环同口径：asc → desc → none）
    expect(html, "应注入排序状态").toContain("var SORT_FIELD = '';");
    expect(html, "应注入排序方向").toContain("var SORT_ORDER = 'none';");
    expect(html, "三态机应存在").toContain("SORT_ORDER === 'desc' ? 'none' : 'asc'");
    // 分组排序内核（同父子行不连续 → 按父键分组 + DFS 重建，键零漂移）
    expect(html, "应有排序函数").toContain("function sortRows");
    expect(html, "应按父键分组").toContain("rk.lastIndexOf('-')");
    expect(html, "应从根组 DFS 重建").toContain("visit('');");
    // 类型感知比较（与表格 compareFn 同口径）
    expect(html, "应有比较函数").toContain("function compareFn");
    expect(html, "数值列按数值比").toContain("!isNaN(an) && !isNaN(bn)");
    // 表头重建 + 点击接线（排序指示器随状态变）
    expect(html, "应有表头构建").toContain("function buildHead");
    expect(html, "应有表头绑定").toContain("function bindHead");
    expect(html, "render 应重建表头").toContain("head.innerHTML = buildHead()");
    expect(html, "表头应带 data-sortable").toContain('data-sortable="true"');
    // render 内 rows 应用排序
    expect(html, "渲染前应排序").toContain("rows = sortRows(rows, SORT_FIELD, SORT_ORDER);");
    // 可排序列头交互样式（与表格组件同范式）
    expect(html, "可排序列头应有 pointer").toMatch(/-hd\[data-sortable="true"\]\{cursor:pointer/);
  });

  test("⑱ 无 sortable 列 → 不注入排序运行时（老实例产物逐字节不变）", () => {
    // render() 默认列的 columns 未配 sortable（parseColumnDefs 归一 → false）
    const html = render({});
    expect(html, "老实例不得注入排序状态").not.toContain("SORT_FIELD");
    expect(html, "老实例不得注入排序函数").not.toContain("function sortRows");
    expect(html, "老实例不得注入表头重建").not.toContain("function buildHead");
    expect(html, "老实例不得注入点击接线").not.toContain("function bindHead");
    expect(html, "老实例表头应保持静态").not.toContain("data-sortable");
    // ⚠️ 不能断 cursor:pointer（行点击态 CSS 本就有）→ 断表头专属模式
    expect(html, "老实例不得有表头排序指针样式").not.toContain('-hd[data-sortable="true"]');
    // 默认新建实例（defaultConfig 列带 sortable:true）→ 有排序
    const fresh = render({
      columns: JSON.stringify([
        { field: "type", header: "类型", sortable: true },
        { field: "size", header: "大小", sortable: true },
      ]),
    });
    expect(fresh, "新建实例应可排序").toContain("function sortRows");
  });

  /* ── 复选框多选（2026-10-20 P1-3：与 tree-checkbox 家族同口径）── */
  test("⑲ showCheckbox → 注入复选框运行时（模型级联 + 半选派生 + Space 勾选）", () => {
    const html = render({ showCheckbox: true, defaultCheckedKeys: "0" });
    // 勾选集合 + 级联内核（走树模型 TREE，不走 DOM —— 折叠子行不在 DOM 里）
    expect(html, "应注入勾选集合").toContain("var CHECKED = ");
    expect(html, "应有级联 toggle").toContain("function tcToggle");
    expect(html, "应走模型取节点").toContain("function tcNodeAt");
    expect(html, "应有后代键收集").toContain("function tcDescKeys");
    expect(html, "半选应派生").toContain("function tcHasDesc");
    // 三态盒 + 行视觉 + aria-checked
    expect(html, "应有盒子构建").toContain("function boxHTML");
    expect(html, "行应带勾选类").toContain("is-checked");
    expect(html, "行应带半选类").toContain("is-half");
    expect(html, "应吐 aria-checked").toContain("aria-checked=");
    // 复选框 CSS（三态盒 + 勾选行底色，hover 不掉）
    expect(html, "应有三态盒 CSS").toMatch(/-box\.is-half\{background-color:/);
    expect(html, "勾选行应有底色").toMatch(/-row\.is-checked\{background-color:/);
    // 点击接线：box stopPropagation + 行守卫
    expect(html, "box 应停止冒泡").toContain("e.stopPropagation();");
    expect(html, "行点击应有 box 守卫").toContain("closest('.tree-tb-");
    // 键盘 Space = 级联勾选（家族语义），Enter 分支独立
    expect(html, "Space 应走勾选").toContain("tcToggle(row.key)");
    expect(html, "Enter 应独立成分支").toContain("case 'Enter': e.preventDefault();");
    // 预勾种子
    expect(html, "预勾键应烘进产物").toContain('"0":true');
  });

  test("⑳ 老实例（无 showCheckbox）→ 不注入复选框（产物逐字节不变）", () => {
    const html = render({});
    expect(html, "老实例不得注入勾选集合").not.toContain("var CHECKED");
    expect(html, "老实例不得注入级联").not.toContain("tcToggle");
    expect(html, "老实例不得注入盒子").not.toContain("boxHTML");
    expect(html, "老实例不得吐 aria-checked").not.toContain("aria-checked");
    expect(html, "老实例不得有三态盒 CSS").not.toContain("-box.is-checked");
    expect(html, "老实例不得有勾选行 CSS").not.toContain("-row.is-checked");
    // Enter/Space 保持合并分支（键盘发射形状不变）
    expect(html, "Enter/Space 应保持合并分支").toContain("case 'Enter': case ' ':");
  });

  /* ── 内置搜索过滤（2026-10-20 P1-4：与 tree-search 家族同口径）── */
  test("㉑ searchable → 注入搜索运行时（过滤 + 命中展开 + 高亮 + 无匹配提示）", () => {
    const html = render({ searchable: true, noMatchText: "找不到啦" });
    // 搜索框 + 过滤内核（与编辑区 filterTreeNodes 同口径）
    expect(html, "应有搜索框").toContain('-search"');
    expect(html, "应有过滤内核").toContain("function filterTree");
    expect(html, "应有命中键收集").toContain("function matchedKeys");
    expect(html, "应有命中高亮").toContain("function labelHTML");
    // 命中高亮 CSS + 命中段 span
    expect(html, "应有 -hl 高亮 CSS").toMatch(/-hl\{color:/);
    expect(html, "命中段应包 -hl").toContain('-hl"');
    // 无匹配提示文案应烘进产物
    expect(html, "应烘无匹配文案").toContain("找不到啦");
    // 搜索框必须在键盘容器之外：role=tree 挂 .-body，搜索框是 #uid 的兄弟节点
    expect(html, "键盘容器应是 body").toContain('<div class="tree-tb-');
    expect(html, "body 应带 role=tree").toMatch(/class="tree-tb-[a-z0-9]+-body" role="tree"/);
    expect(html, "搜索框应在 body 之前").toMatch(/<input class="tree-tb-[a-z0-9]+-search"[^>]*>\s*<div class="tree-tb-[a-z0-9]+-body" role="tree"/);
    // 键盘导航必须绑 .-body（不是 #uid）→ 搜索框打字不误触导航
    expect(html, "键盘应绑 body").toMatch(/body\.addEventListener\('keydown'/);
    expect(html, "键盘不应绑 root").not.toMatch(/root\.addEventListener\('keydown'/);
    // 输入事件接线
    expect(html, "应监听 input").toContain("addEventListener('input'");
  });

  test("㉒ 老实例（无 searchable）→ 不注入搜索（产物逐字节不变）", () => {
    const html = render({});
    expect(html, "老实例不得有搜索框").not.toContain("-search\"");
    expect(html, "老实例不得注入过滤内核").not.toContain("function filterTree");
    expect(html, "老实例不得注入命中键收集").not.toContain("function matchedKeys");
    expect(html, "老实例不得注入高亮").not.toContain("function labelHTML");
    expect(html, "老实例不得有 -hl CSS").not.toContain("-hl{");
    expect(html, "老实例不得监听 input").not.toContain("addEventListener('input'");
    // 键盘仍绑 root（原形状不变）
    expect(html, "键盘应仍绑 root").toMatch(/root\.addEventListener\('keydown'/);
    // role=tree 仍在 #uid 上（原形状不变）
    expect(html, "role=tree 应仍在 #uid").toMatch(/<div id="tree-tb-[a-z0-9]+" role="tree" tabindex="0"/);
    // ⚠️ 锁定标签取值的**字面形状**：P1-4 曾在条件表达式外多包一层括号
    //    → 产物多出 2 字节（非逐字节不变）。负向断言查不出这类漂移，必须锁死字面量。
    expect(html, "标签取值形状不变（不得多括号）").toContain("+ esc(row.node.label) +");
    expect(html, "标签取值形状不变（不得多括号）").not.toContain("(esc(row.node.label))");
    // 同样锁住「未配置时不得残留空行」：DISABLED 声明行后必须紧跟下一行注释
    expect(html, "DISABLED 行后不得残留空行").toMatch(/var DISABLED = false;\n\/\* 选中键/);
  });

  /* ──────────────────────────────────────────────────────────────
   * ㉓ P2「树的基本形态 + 视觉同构」：本轮**有意**的产物变化显式登记
   *
   * 本轮之前的 tree-table 是「只有表格、没有树」：默认数据扁平（0 分支/0 箭头）、
   * 箭头 14×14、叶子圆点 5×5、选中行文字不变色、无连接线能力。
   * 本轮把它对齐 tree 家族 → 下列变化是**刻意**的，不是字节漂移。
   * 逐字节不变性只对「未开启新能力的老实例」成立（见下方 ㉔）。
   * ────────────────────────────────────────────────────────────── */
  test("㉓ P2 视觉同构：箭头 16×16 / 叶子 6×6+5px / 选中文字色 / 只读 is-ro（有意变化）", () => {
    const html = render({});
    // ① 展开箭头 16×16（tree 家族统一尺寸，此前树表是 14×14）
    expect(html, "箭头应为 16×16").toContain('width="16" height="16"');
    expect(html, "箭头不应残留 14×14").not.toContain('width="14" height="14"');
    // ② 叶子圆点 6×6 + 左外边距 5px（与箭头视觉等宽）
    expect(html, "叶子圆点应为 6×6").toContain('width="6" height="6"');
    expect(html, "叶子圆点左外边距 5px").toContain("margin-left:5px");
    // ③ 选中行文字转 activeColor（tree.ts 同款规则）
    expect(html, "应有选中行文字色规则").toMatch(/\.tree-tb-[a-z0-9]+-row\.is-sel \.tree-tb-[a-z0-9]+-lbl\{color:/);
    // ④ 只读行带 is-ro（禁手型光标与悬停底色的判据）
    const ro = render({ disabled: true });
    expect(ro, "只读产物应吐 is-ro").toContain("is-ro");
  });

  test("㉓b showLine → 注入连接线；未开启时零注入（老实例逐字节不变）", () => {
    const on = render({ showLine: true });
    expect(on, "应有连接线 CSS").toMatch(/-tree\.is-sub::before\{/);
    expect(on, "应有横拐角 CSS").toMatch(/-tree\.is-sub::after\{/);
    expect(on, "应有相对定位").toMatch(/-tree\{position:relative;\}/);
    // 连接线颜色独立于行分隔线颜色（treeLineColor ≠ lineColor，一色一义）
    expect(on, "连接线应用 treeLineColor").toContain("rgba(255,255,255,0.18)");
    const off = render({});
    expect(off, "老实例不应有连接线 CSS").not.toContain("is-sub");
    expect(off, "老实例不应有 --rail 变量").not.toContain("--rail");
    expect(off, "老实例不应有 position:relative 规则").not.toContain("-tree{position:relative;}");
  });

  /* ──────────────────────────────────────────────────────────────
   * ㉔ P2-a 表格形态视觉属性（2026-10-20）：斑马纹 / 外框 / 表头开关与高度 / hover 开关
   *
   * 全部走「条件注入」范式：老实例无键 → resolveTreeStyle 回落值 = 迁移前行为
   * → 零注入逐字节不变（由外部基线比对背书）；开启时产物必须真实注入（防假绿）。
   * ────────────────────────────────────────────────────────────── */
  test("㉔a P2-a 开启态：斑马纹三件套（CSS 规则 + 类注入 + 全局行编号）", () => {
    // showCheckbox 开启是为了锁「类注入序」：is-stripe 夹在 is-sel 与 is-checked 之间
    const on = render({ stripeEnabled: true, stripeColor: "#123456", showCheckbox: true });
    expect(on, "应有斑马纹类规则").toContain(".is-stripe{background-color:#123456;}");
    expect(on, "buildRow 应注入 is-stripe 类片段").toContain("(row.__ri % 2 === 1 ? ' is-stripe' : '')");
    expect(on, "render 应按全局行索引编号（排序后，滚动/过滤不跳变）").toContain("rows[__i].__ri = __i");
    // 类注入序：is-stripe 置于 is-sel 之后 emit、is-checked 之前（底色优先级：选中 > 勾选 > 斑马纹）
    expect(on, "is-stripe 应在 is-sel 与 is-checked 之间").toMatch(
      /' is-sel' : ''\) \+ \(row\.__ri % 2 === 1 \? ' is-stripe' : ''\) \+ \(isChecked/,
    );
  });

  test("㉔b P2-a 开启态：外框（宽度/线型/颜色 + box-sizing）；关闭零注入", () => {
    const on = render({ wrapBorderEnabled: true, wrapBorderColor: "#aabbcc", wrapBorderWidth: 2, wrapBorderStyle: "dashed" });
    expect(on, "外框三件应进 wrap 规则").toContain("border:2px dashed #aabbcc;box-sizing:border-box;");
    const off = render({});
    expect(off, "老实例不应有外框").not.toContain("box-sizing:border-box;border");
  });

  test("㉔c P2-a 开关回落：表头照常 + hover 照常（老实例行为不变）；关闭时零注入", () => {
    // 老实例回落：表头渲染 + hover 规则照常
    const old = render({});
    expect(old, "老实例表头照常").toContain("-head{");
    expect(old, "老实例 hover 照常").toContain(":hover{background-color:");
    expect(old, "老实例表头字色回落 iconColor").toContain("color:rgba(255,255,255,0.4)");
    expect(old, "老实例无斑马纹").not.toContain("is-stripe");
    expect(old, "老实例无行编号").not.toContain("__ri");
    // showHeader=false：三条 head 规则与 headHtml 全部消失
    const noHead = render({ showHeader: false });
    expect(noHead, "表头 CSS 应整体门控").not.toContain("-head{");
    expect(noHead, "headHtml 应为空串").not.toMatch(/<script[^>]*>[\s\S]*?-head/);
    // rowHoverEnabled=false：hover 规则消失
    expect(render({ rowHoverEnabled: false }), "hover 关闭应零注入").not.toContain(":hover{background-color:");
    // headerHeight=40：min-height 生效；headerColor 显式配置生效
    const sized = render({ headerHeight: 40, headerColor: "#ff0000" });
    expect(sized, "表头高度应生效").toContain("min-height:40px;");
    expect(sized, "表头文字色应生效").toContain("color:#ff0000;");
  });

  /* ──────────────────────────────────────────────────────────────
   * ㉕ P0-格式 列值格式化（2026-10-21）：type/format 驱动 cellText 格式化，对齐表格家族
   * formatCellDisplay。老实例（列无 type/format）→ 不注入 cellDisp、buildRow 仍用原始
   * cellText、COLS 不含 format 键 → 产物逐字节不变。
   * ⚠️ parity 测试只校验**生成的代码/静态外壳**（行/单元格是运行时由 script 填充，node 不执行
   *    script）→ 单元格值不进静态产物。故此处锁「接线（注入 + 调用 + COLS）」，再**抽取发布端
   *    cellDisp 并实跑**验证格式化值，与数据层 treeCellText 单测形成双端同口径双锁。
   * ────────────────────────────────────────────────────────────── */
  const extractCellDisp = (html: string): ((node: Record<string, unknown>, field: string, fmt: unknown, typ: unknown) => string) => {
    const m = html.match(/function cellDisp\(node, field, fmt, typ\)\{[\s\S]*?\}(?=\nfunction flatten)/);
    if (!m) throw new Error("cellDisp 未注入，无法抽取");
    // cellDisp 引用 STRUCT（脚本级声明）→ 抽取后补定义，供 node 实跑
    // eslint-disable-next-line no-new-func
    return new Function(`var STRUCT={label:1,children:1,nodes:1,items:1,isLeaf:1,loaded:1};\n${m[0]}\nreturn cellDisp;`)() as never;
  };

  test("㉕a 老实例（列无 type/format）→ 不注入格式化分支（产物逐字节不变）", () => {
    const html = render({});
    expect(html, "老实例不得注入 cellDisp").not.toContain("function cellDisp");
    expect(html, "老实例 buildRow 仍用原始 cellText").toContain("esc(cellText(row.node, m.field))");
    expect(html, "老实例 COLS 不得含 format 键").not.toContain('"format"');
  });

  test("㉕b 列带 type/format → 注入 cellDisp + buildRow 接线 + COLS 含 format + 发布端实跑", () => {
    const html = render({
      columns: JSON.stringify([
        { field: "type", header: "类型", width: "100px" },
        { field: "size", header: "大小", width: "90px", type: "number", format: "2" },
      ]),
    });
    expect(html, "应注入 cellDisp 格式化函数").toContain("function cellDisp");
    expect(html, "buildRow 应走 cellDisp").toContain("cellDisp(row.node, m.field, m.format, m.type)");
    expect(html, "COLS 应含 format 键").toContain('"format":"2"');
    // 原始 cellText 仍保留（兜底/未格式化列复用）
    expect(html, "原始 cellText 仍应保留").toContain("function cellText");
    // 发布端 cellDisp 实跑：数字格式 2 → 1280.00；percent → ×100+%；无 format 文本列兜底
    const cellDisp = extractCellDisp(html);
    expect(cellDisp({ size: 1280 }, "size", "2", "number")).toBe("1280.00");
    expect(cellDisp({ size: 0.1234 }, "size", "percent", "number")).toBe("12.34%");
    expect(cellDisp({ size: 1280 }, "size", null, null)).toBe("1280");
    expect(cellDisp({ type: "文件" }, "type", null, "text")).toBe("文件");
  });

  test("㉕c 日期类型 + YYYY-MM-DD 格式化（发布端实跑）", () => {
    const html = render({
      data: JSON.stringify([{ label: "f", at: "2026-09-28T08:30:00", type: "文件" }]),
      columns: JSON.stringify([{ field: "at", header: "时间", type: "date", format: "YYYY-MM-DD" }]),
    });
    expect(html, "COLS 应含 date 类型").toContain('"type":"date"');
    expect(html, "COLS 应含 format YYYY-MM-DD").toContain('"format":"YYYY-MM-DD"');
    const cellDisp = extractCellDisp(html);
    expect(cellDisp({ at: "2026-09-28T08:30:00" }, "at", "YYYY-MM-DD", "date")).toBe("2026-09-28");
    expect(cellDisp({ at: "2026-09-28T08:30:05" }, "at", "YYYY/MM/DD HH:mm:ss", "date")).toBe("2026/09/28 08:30:05");
  });

  test("㉕d 布尔类型 → 是/否（发布端实跑）", () => {
    const html = render({
      data: JSON.stringify([
        { label: "f", ok: true, type: "文件" },
        { label: "g", ok: false, type: "文件" },
      ]),
      columns: JSON.stringify([{ field: "ok", header: "是否", type: "boolean" }]),
    });
    expect(html, "COLS 应含 boolean 类型").toContain('"type":"boolean"');
    const cellDisp = extractCellDisp(html);
    expect(cellDisp({ ok: true }, "ok", null, "boolean")).toBe("是");
    expect(cellDisp({ ok: false }, "ok", null, "boolean")).toBe("否");
    expect(cellDisp({ ok: "true" }, "ok", null, "boolean")).toBe("是");
  });

  /* ──────────────────────────────────────────────────────────────
   * ㉖ P1-冻结 树列（2026-10-21）：横向滚动多列时第一列 sticky 冻结；sticky 格需不透明底色
   * → 每行内联 --ttrowbg（选中 > 半选 > 斑马 > 基础 bodyBgColor），树格 background:var(--ttrowbg)。
   * 老实例（无 freezeTreeColumn）→ 零注入 → 产物逐字节不变。
   * ────────────────────────────────────────────────────────────── */
  test("㉖a 老实例（无 freezeTreeColumn）→ 零注入 sticky/--ttrowbg（逐字节不变）", () => {
    const html = render({});
    expect(html, "老实例树格不得 sticky 冻结").not.toContain("position:sticky;left:0;z-index:2;background:var(--ttrowbg");
    expect(html, "老实例表头首格不得 sticky").not.toContain("-hdname{position:sticky");
    expect(html, "老实例行不得内联 --ttrowbg").not.toContain("--ttrowbg");
  });

  test("㉖b 冻结开启 → 树格/表头首格 sticky + 行内联 --ttrowbg（基础行走 bodyBgColor）", () => {
    const html = render({ freezeTreeColumn: true, bodyBgColor: "#1e1e1e" });
    expect(html, "树格应 sticky 冻结").toMatch(/-tree\{position:sticky;left:0;z-index:2;background:var\(--ttrowbg, #1e1e1e\);\}/);
    // 表头首格 sticky + headerBg（showHeader 默认 true）
    expect(html, "表头首格应 sticky 冻结").toMatch(/-hdname\{position:sticky;left:0;z-index:2;background:rgba\(255,255,255,0\.08\);\}/);
    expect(html, "行应内联 --ttrowbg").toContain('style="--ttrowbg:');
    // 优先级表达式（未开勾选/斑马）：选中 > 基础 bodyBgColor
    expect(html, "基础底色应取 bodyBgColor").toContain("SEL === row.key ? '#2196F322' : '#1e1e1e'");
  });

  test("㉖c 冻结 + showHeader 关闭 → 树格仍 sticky、不注入表头首格", () => {
    const html = render({ freezeTreeColumn: true, showHeader: false });
    expect(html, "树格仍应 sticky 冻结").toContain("position:sticky;left:0;z-index:2;background:var(--ttrowbg");
    expect(html, "无表头 → 不应有 hdname sticky").not.toContain("-hdname{position:sticky");
  });

  test("㉖d 冻结 + 斑马纹/勾选 → --ttrowbg 表达式含对应分支", () => {
    const stripe = render({ freezeTreeColumn: true, stripeEnabled: true, stripeColor: "#111111" });
    expect(stripe, "斑马分支应进 --ttrowbg").toContain("row.__ri % 2 === 1 ? '#111111'");
    const chk = render({ freezeTreeColumn: true, showCheckbox: true });
    expect(chk, "勾选分支应进 --ttrowbg").toContain("isHalf ?");
    expect(chk, "全勾分支应进 --ttrowbg").toContain("isChecked ?");
  });

  /* ──────────────────────────────────────────────────────────────
   * ㉗ P2-c 富渲染列（2026-10-21）：type=link/image/status → cellRich 富形态渲染。
   * 门控：richOn = 任一列 type ∈ {link,image,status}；老实例/纯文本列 → 零注入
   * → buildRow 走原路径（esc(cellText(...))）→ 产物逐字节不变。
   * ⚠️ 两条已实证的坑（本组锁定）：
   *   ① 富类型列**不得绕过 P0 格式化**：cellRich 对非富类型必须回落 cellDisp/cellText；
   *   ② href/src 过 safeUrl 协议白名单（http/https/data）：link → #unsafe、image → 不渲染。
   * ────────────────────────────────────────────────────────────── */
  test("㉗a 老实例/纯文本列 → 零富渲染注入（产物逐字节不变）", () => {
    const html = render({});
    expect(html, "老实例不得注入 cellRich").not.toContain("cellRich");
    expect(html, "老实例不得注入 safeUrl").not.toContain("function safeUrl");
    expect(html, "老实例不得有富渲染 CSS").not.toContain("-cimg{");
    expect(html, "老实例不得有富渲染 CSS").not.toContain("-clink{");
    expect(html, "老实例不得有富渲染 CSS").not.toContain("-cstatus{");
    expect(html, "buildRow 应仍走原路径").toContain("esc(cellText(row.node, m.field))");
    expect(html, "老实例不得有链接守卫").not.toContain("closest('a')");
  });

  test("㉗b link 列 → 注入 cellRich + buildRow 接线 + clink CSS + 行级链接守卫", () => {
    const html = render({ columns: JSON.stringify([{ field: "type", header: "类型" }, { field: "url", header: "链接", type: "link" }]) });
    expect(html, "应注入 cellRich").toContain("function cellRich");
    expect(html, "buildRow 应走 cellRich").toContain("cellRich(row.node, m)");
    expect(html, "COLS 应含 link 类型").toContain('"type":"link"');
    expect(html, "应有 clink CSS").toMatch(/-clink\{color:/);
    expect(html, "链接应有 hover 下划线").toMatch(/-clink:hover\{text-decoration:underline;\}/);
    // 行级守卫：点链接不连带选中/展开（与复选框守卫同层的 closest('a')）
    expect(html, "行点击应有链接守卫").toContain("closest('a')");
    // openNewTab 门控：默认关 → 三元插 false（true 分支字面量仍在源码里，属正常发射机制，
    // 故断插值后的布尔形态而非字面量有无）；开启 → 烘 true
    expect(html, "默认不开新窗口（插值 false）").toContain("(false ? ' target=\"_blank\" rel=\"noopener\"' : '')");
    expect(render({ openNewTab: true, columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]) }),
      "openNewTab 应插值 true").toContain("(true ? ' target=\"_blank\" rel=\"noopener\"' : '')");
  });

  test("㉗c image/status 列 → 注入 cellRich 分支 + 专用 CSS", () => {
    const img = render({ columns: JSON.stringify([{ field: "icon", header: "图", type: "image" }]) });
    expect(img, "应注入 cellRich").toContain("function cellRich");
    expect(img, "应有 cimg CSS").toMatch(/-cimg\{height:1\.4em;/);
    expect(img, "image 分支应产 img").toContain("'<img class=\"tree-tb-");
    const st = render({ columns: JSON.stringify([{ field: "state", header: "状态", type: "status" }]) });
    expect(st, "应有 cstatus CSS").toMatch(/-cstatus\{display:inline-block;/);
    expect(st, "status 分支应产 span").toContain("'<span class=\"tree-tb-");
  });

  test("㉗d 富类型列 + format 列混排 → cellRich 回落 cellDisp（不得绕过 P0 格式化）", () => {
    // 回归锁：richOn 曾对非富类型列直接 esc(String(v)) → number 列的 format 被吃掉
    // 注：richOn ⟹ cellNeedsFormat（link/image/status 均 ≠ "text"）→ 回落恒为 cellDisp，无死分支
    const html = render({
      columns: JSON.stringify([
        { field: "size", header: "大小", type: "number", format: "2" },
        { field: "url", header: "链接", type: "link" },
      ]),
    });
    expect(html, "cellRich 应回落 cellDisp（不得绕过格式化）").toContain("return cellDisp(node, m.field, m.format, m.type);");
    expect(html, "不得回落裸 esc(String(v))（旧 bug 形态）").not.toContain("esc(String(v))");
    // 富类型列自身也走 cellRich（不被 format 分支截胡）
    expect(html, "buildRow 应统一走 cellRich").toContain("cellRich(row.node, m)");
  });

  test("㉗e URL 协议白名单：link → #unsafe；image → 不渲染（防 javascript: XSS）", () => {
    const link = render({ columns: JSON.stringify([{ field: "url", header: "链接", type: "link" }]) });
    expect(link, "应注入 safeUrl 白名单").toContain("function safeUrl");
    expect(link, "白名单应只放行 http/https/data").toContain("p === 'http:' || p === 'https:' || p === 'data:'");
    expect(link, "非法协议应回落 #unsafe").toContain("esc(safeUrl(raw) || '#unsafe')");
    const img = render({ columns: JSON.stringify([{ field: "icon", header: "图", type: "image" }]) });
    expect(img, "非法协议图片不应渲染").toContain("return ok ? '<img class=\"tree-tb-");
  });

  /* ── 动态列（P2，2026-10-21）：接口模式列跟随数据（有意产物变化，登记为新用例）── */

  test("㉘a 接口模式注入动态列运行时；静态模式零注入（门控零泄漏）", () => {
    const api = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(api, "应烘 PANEL_COLS（含 visible 的全量面板列）").toContain("var PANEL_COLS = ");
    expect(api, "应注入全树推断函数").toContain("function dynInferTreeColumnDefs");
    expect(api, "应注入 panel 优先合并函数").toContain("function dynMergeColumnDefs");
    expect(api, "应注入列重算入口").toContain("function refreshDynamicCols");
    expect(api, "字段映射应烘进产物").toContain("var DYN_FMAP = ");
    // 静态模式（含配了 apiUrl 但非 api 模式）零注入
    const stat = render({});
    expect(stat, "静态不得注入 PANEL_COLS").not.toContain("var PANEL_COLS");
    expect(stat, "静态不得注入动态列运行时").not.toContain("refreshDynamicCols");
    expect(stat, "静态不得注入推断函数").not.toContain("dynInferTreeColumnDefs");
    expect(render({ apiUrl: "/api/tree" }), "配了 apiUrl 但静态模式 → 零注入").not.toContain("refreshDynamicCols");
  });

  test("㉘b __renderAll 先重算列再渲染（时序契约）", () => {
    const html = render({ apiUrl: "/api/tree", dataMode: "api" });
    const at = html.indexOf("root.__renderAll = function(){");
    expect(at, "应有 __renderAll").toBeGreaterThan(-1);
    const body = html.slice(at);
    const refreshAt = body.indexOf("refreshDynamicCols();");
    const renderAt = body.indexOf("render();");
    expect(refreshAt, "refreshDynamicCols 应在 __renderAll 内").toBeGreaterThan(-1);
    expect(refreshAt, "必须先重算列再 render").toBeLessThan(renderAt);
  });

  test("㉘c PANEL_COLS 烘 visible（面板隐藏列不复活）", () => {
    const html = render({
      apiUrl: "/api/tree", dataMode: "api",
      columns: JSON.stringify([
        { field: "type", header: "类型", visible: false },
        { field: "size", header: "大小", type: "number" },
      ]),
    });
    expect(html, "隐藏列应以 visible:false 烘进产物").toContain('"field":"type","header":"类型","width":null,"align":"left","type":null,"sortable":false,"format":null,"visible":false');
    expect(html, "可见列以 visible:true 烘进产物").toContain('"visible":true');
  });

  test("㉘d 接口模式表头重建 + 排序接线随门控放宽；静态无 sortable 仍零注入", () => {
    // 接口模式：无 sortable 列也要 buildHead/bindHead + sortRows（动态列可排序/表头重建）
    const api = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(api, "接口模式应有 buildHead").toContain("function buildHead");
    expect(api, "接口模式应重建表头").toContain("head.innerHTML = buildHead(); bindHead(head);");
    expect(api, "接口模式应有 sortRows 接线").toContain("rows = sortRows(rows, SORT_FIELD, SORT_ORDER);");
    // 静态 + 无 sortable 列：排序运行时零注入（老行为逐字节不变）
    const stat = render({});
    expect(stat, "静态无 sortable 不得注入 SORT_FIELD").not.toContain("var SORT_FIELD");
    expect(stat, "静态无 sortable 不得重建表头").not.toContain("head.innerHTML = buildHead()");
    // 静态 + sortable 列：照常注入（老行为）
    expect(render({ columns: JSON.stringify([{ field: "size", header: "大小", sortable: true }]) }))
      .toContain("var SORT_FIELD");
  });

  test("㉘e 接口模式富/格式化运行时随门控放宽（cellRich/cellDisp/链接守卫）", () => {
    const api = render({ apiUrl: "/api/tree", dataMode: "api" });
    expect(api, "接口模式应注入 cellRich（推断列可能富类型）").toContain("function cellRich");
    expect(api, "接口模式应注入 cellDisp（推断列可能带格式）").toContain("function cellDisp");
    expect(api, "接口模式应有链接守卫").toContain("closest('a')");
    // 静态纯文本老实例：零注入（㉗a 已锁，这里防门控放宽误伤静态）
    const stat = render({});
    expect(stat, "静态纯文本不得注入 cellRich").not.toContain("cellRich");
    expect(stat, "静态纯文本不得注入 cellDisp").not.toContain("function cellDisp");
    expect(stat, "静态纯文本不得有链接守卫").not.toContain("closest('a')");
  });
});