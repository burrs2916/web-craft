import { describe, test, expect } from "vitest";
import { treeActionRuntime, treeIconHtml, treeIconJs, treeKeyboardRuntime, treeCustomIconMap } from "../components/treeRuntime";
import { MATERIAL_FALLBACK_PATH } from "../materialIcons";

/**
 * 树族共享运行时片段的契约锁（防「改一处漏 13 处」漂移）。
 * 片段是产物内 JS 源串，这里只断言关键不变量与「导航栏同款 linkType」形态。
 */
describe("treeRuntime 共享片段", () => {
  const src = treeActionRuntime({ openNewTab: true, preview: false, pages: [{ id: "v1", name: "首页" }] });

  test("① 五个共享函数都在（esc/resolveNodeLink2/fire/actAttrsOf/normalize）", () => {
    expect(src, "esc").toContain("function esc(");
    expect(src, "resolveNodeLink2").toContain("function resolveNodeLink2(");
    expect(src, "fire").toContain("function fire(");
    expect(src, "actAttrsOf").toContain("function actAttrsOf(");
    expect(src, "normalize").toContain("function normalize(");
  });

  test("② fire：node-click 源事件 + 真跳转 + 锚点滚动（含老浏览器降级）", () => {
    expect(src, "应真跳转").toContain("window.open(href, '_blank', 'noopener')");
    expect(src, "应真跳转").toContain("window.location.href = href");
    expect(src, "应派发 node-click 源事件（冒泡到组件根）").toContain(
      "el.dispatchEvent(new CustomEvent(NODE_CLICK_EVENT",
    );
    expect(src, "锚点：树节点非 <a>，自带平滑滚动").toContain("scrollIntoView");
    expect(src, "老浏览器降级").toContain("document.createEvent('CustomEvent')");
  });

  test("③ 判据与数据层 resolveNodeLink 同口径：linkType 优先、href 推断兜底", () => {
    expect(src, "六类白名单").toContain("lt === 'page' || lt === 'url' || lt === 'pane'");
    expect(src, "推断：#开头=anchor").toContain("raw.charAt(0) === '#' ? 'anchor' : 'url'");
    expect(src, "节点 target 优先").toContain("node.target === '_blank'");
    expect(src, "未声明回落组件级").toContain("!!openNewTab");
    expect(src, "不该有旧模式参数残骸").not.toContain("nodeActionMode");
    expect(src, "通道 B（__wc_execAction）已删").not.toContain("__wc_execAction");
    expect(src, "nodeAction 结构已删").not.toContain("data-node-action");
  });

  test("④ 归一透传链接字段（API 模式不丢 linkType/href/target/disabled）", () => {
    expect(src).toContain("raw.linkType != null");
    expect(src).toContain("raw.href != null");
    expect(src).toContain("raw.target != null");
    expect(src).toContain("raw.disabled != null");
    expect(src, "nodeAction 不该再归一透传").not.toContain("raw.nodeAction");
    // 多形态回退别名：children / nodes / items
    expect(src).toContain("raw.children != null ? raw.children : (raw.nodes != null ? raw.nodes : raw.items)");
  });

  test("⑤ actAttrsOf 输出导航栏同款 data-* 属性（六类 linkType 全覆盖）", () => {
    expect(src, "url → data-href").toContain(' data-href="');
    expect(src, "url 专属新窗口").toContain(' data-blank="1"');
    expect(src, "pane → data-pane-link（全局委托接住）").toContain(' data-pane-link="');
    expect(src, "modal → data-modal-link").toContain(' data-modal-link="');
    expect(src, "drawer → data-drawer-link").toContain(' data-drawer-link="');
    expect(src, "预览 page → data-view-link").toContain(' data-view-link="');
    expect(src, "anchor → data-anchor").toContain(' data-anchor="');
    expect(src, "linkType 标识（fire 判据 + 调试）").toContain(' data-link-type="');
    expect(src, "旧 data-action 不该再输出").not.toContain(' data-action="');
  });

  test("⑥ page 发布端解析：PAGE_HREFS 编译期注入 + 目标缺失诚实告警", () => {
    expect(src, "编译期页面→文件名映射").toContain("var PAGE_HREFS = ");
    expect(src, "预览/发布双模式判据").toContain("var PREVIEW = ");
    expect(src, "发布查映射").toContain("PAGE_HREFS[target]");
    expect(src, "找不到目标 warn，绝不静默").toContain("console.warn('[web-craft] 树节点页面链接目标未找到");
  });

  test("⑦ 转义用 5 字符集（与 tree-visual 同口径，比全局 escapeHtml 更全）", () => {
    expect(src, "单引号转义").toContain("&#39;");
    expect(src, "双引号转义").toContain("&quot;");
    expect(src, "与 & < > 转义同集").toContain("&amp;");
    expect(src, "与 & < > 转义同集").toContain("&lt;");
  });

  test("⑧ 字段映射（FMAP）：API 返回字段名 ≠ 规范键时按映射解，否则零影响", () => {
    const withFmap = treeActionRuntime(
      { openNewTab: false, preview: false, pages: [] },
      { label: "name", children: "subItems" },
    );
    expect(withFmap, "FMAP 字面量注入产物").toContain('var FMAP = {"label":"name","children":"subItems"}');
    expect(withFmap, "标签按映射键取").toContain("FMAP.label ? raw[FMAP.label]");
    expect(withFmap, "子节点按映射键取").toContain("FMAP.children ? raw[FMAP.children]");
    const noFmap = treeActionRuntime({ openNewTab: false, preview: false, pages: [] });
    expect(noFmap, "未配映射 → FMAP 为空对象（零影响）").toContain("var FMAP = {}");
  });
});

/**
 * 2026-10-13 小黑点修复回归（发布端）：IconPicker 存 material:xxx，
 * treeIconHtml / treeIconJs 曾拿原值直查几何表 → 全部回落 circle 圆点。
 * 与编辑端 renderMaterialPathSvg（materialIconKey）双端同口径。
 */
describe("树图标 material: 前缀归一（小黑点修复 · 发布端）", () => {
  test("treeIconHtml：带前缀值产 star 真几何，裸名产物逐字一致", () => {
    const html = treeIconHtml("uid1", { icon: "material:star" }, 20);
    expect(html, "star 几何特征").toContain("M12 17.27");
    expect(html, "不该是圆点兜底").not.toContain(MATERIAL_FALLBACK_PATH);
    expect(treeIconHtml("uid1", { icon: "star" }, 20), "裸名兼容").toBe(html);
  });

  test("treeIconHtml：带前缀未知名仍回落圆点（不空白）", () => {
    const html = treeIconHtml("uid1", { icon: "material:nope_xyz" }, 20);
    expect(html).toContain(MATERIAL_FALLBACK_PATH);
  });

  test("treeIconHtml：custom- / emoji 全类型（2026-10-13 修复：此前只认 Material 几何表）", () => {
    const custom = treeIconHtml("uid1", { icon: "custom-abc" }, 20, {
      "custom-abc": "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E",
    });
    expect(custom, "custom svg 内联").toContain("<svg");
    expect(custom, "外层保留 -ico 包裹（跟随 iconColor）").toContain('class="uid1-ico"');
    const emoji = treeIconHtml("uid1", { icon: "🔥" }, 20);
    expect(emoji, "emoji 原样输出").toContain("🔥");
  });

  test("treeIconJs：生成 JS 内联剥前缀 + 未知名回落 circle + 全类型支持（不传表）", () => {
    const src = treeIconJs("uid1", 20);
    // 剥 material: 前缀归一再查表（与编辑端 materialIconKey 同口径）
    expect(src, "剥前缀归一再查表").toContain('indexOf("material:") === 0 ? icon.slice(9) : icon');
    // 按归一后的 key 查表；非 emoji 未知名回落 circle 圆点（不空白）
    expect(src, "按归一后的 key 查表").toContain("ICONS[name]");
    expect(src, "未知名回落 circle").toContain("ICONS.circle");
    // 2026-10-13 扩展：custom- 不传表时运行时无法解析（返回空串，与 list/carousel 同口径）；
    // 其余 emoji / data: / http: / text: 亦受支持（与 iconPipeline.renderMenuIcon 对齐）
    expect(src, "custom- 不传表返回空串").toContain('icon.indexOf("custom-") === 0) return ""');
    expect(src, "零注入：不产 CUST_ICONS（产物与旧行为逐字节一致）").not.toContain("CUST_ICONS");
    expect(src, "支持 emoji").toContain("\\p{Emoji}");
  });

  test("treeIconJs：传表后 custom- 查 CUST_ICONS 渲 <img>（2026-10-23 发布端自定义图标修复）", () => {
    const dataUrl = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E";
    const src = treeIconJs("uid1", 20, { "custom-abc": dataUrl });
    // 编译期烘表：key 与数据 icon 值同形，data URL 经 < 转义防 </script> 逃逸
    expect(src, "CUST_ICONS 表烘进产物").toContain('var CUST_ICONS = {"custom-abc":"' + dataUrl + '"}');
    expect(src, "运行时查表").toContain("CUST_ICONS[icon]");
    expect(src, "命中渲 <img>（object-fit 与 data:/http: 同款）").toContain("object-fit:contain");
    // 表内 URL 经 escIco 转义再进 src 属性
    expect(src, "src 属性走 escIco 转义").toContain("'<img src=\"' + escIco(__cu)");
    // 表里没有的 custom- id → 回落空串（不崩、不误渲染）
    expect(src, "未命中回落空串").toContain('__cu = CUST_ICONS[icon] || ""');
    // 保留 -ico 包裹（图标色跟随 iconColor / 选中态）
    expect(src, "外层 -ico 包裹仍在").toContain('class="uid1-ico"');
  });
});

describe("treeCustomIconMap 编译期收集（2026-10-23 自定义图标发布端修复）", () => {
  const data = [
    {
      label: "a",
      icon: "custom-aaa",
      children: [{ label: "a1", menuIcon: "custom-bbb" }, { label: "a2", icon: "material:star" }],
    },
    { label: "b", icon: "custom-missing" },
  ];
  const iconData = { "custom-aaa": "data:image/png;base64,AAA", "custom-bbb": "data:image/png;base64,BBB" };

  test("① 深度收集 icon/menuIcon 双字段，key 与数据值同形", () => {
    const map = treeCustomIconMap(data, iconData);
    expect(Object.keys(map).sort()).toEqual(["custom-aaa", "custom-bbb"]);
    expect(map["custom-aaa"]).toBe("data:image/png;base64,AAA");
  });

  test("② iconData 未命中的 custom- 引用不进表（运行时回落空串）", () => {
    const map = treeCustomIconMap(data, iconData);
    expect(map, "custom-missing 无 data URL → 不进表").not.toHaveProperty("custom-missing");
  });

  test("③ 无 iconData / 空 data → 空表（调用方零注入）", () => {
    expect(treeCustomIconMap(data, undefined)).toEqual({});
    expect(treeCustomIconMap(undefined, iconData)).toEqual({});
    expect(treeCustomIconMap(data)).toEqual({});
  });
});

describe("treeKeyboardRuntime 键盘导航共享生成器（2026-10-19 收口第一步）", () => {
  const base = { expandableExpr: "row.hasKids" };

  test("① 六键骨架 + Home/End + 行模型导航（CUR_ROWS 而非 DOM 查询）", () => {
    const src = treeKeyboardRuntime("uid1", base);
    // 行模型：键盘导航走 CUR_ROWS（虚拟化就绪），不 querySelectorAll 现算可见集
    expect(src, "按 key 查索引").toContain("function __curOf(k)");
    expect(src, "焦点行钳制 + 选中 + 重绘").toContain("function __focusKey(x)");
    expect(src, "展开切换").toContain("function __toggleKey(key)");
    expect(src, "激活（fire + 展开）").toContain("function __activateKey(row)");
    expect(src, "六键").toContain("case 'ArrowDown'");
    expect(src, "六键").toContain("case 'ArrowUp'");
    expect(src, "六键").toContain("case 'ArrowRight'");
    expect(src, "六键").toContain("case 'ArrowLeft'");
    expect(src, "Enter/Space").toContain("case 'Enter': case ' ':");
    expect(src, "Home/End").toContain("case 'Home'");
    expect(src, "Home/End").toContain("case 'End'");
    // 行模型判据由调用方注入（此处 row.hasKids）
    expect(src, "可展开判据注入").toContain("var __isBranch = !!(row && row.hasKids)");
    // 滚动跟随（虚拟化默认开）
    expect(src, "滚动跟随").toContain("function __ensureVisible(idx)");
    // 不搞 DOM 查询式可见集（迁移目标就是消灭它）
    expect(src, "不得退化到 DOM 查询导航").not.toContain("querySelectorAll");
  });

  test("② 参数化：rowClass / container / expandableExpr", () => {
    const src = treeKeyboardRuntime("uid1", {
      expandableExpr: "row.canExpand",
      rowClass: "it",
      container: "body",
    });
    expect(src, "行选择器按 rowClass 生成").toContain(".uid1-it[data-key=");
    expect(src, "键盘挂载按 container").toContain("body.addEventListener('keydown'");
    expect(src, "ensureVisible 按 container").toContain("body.clientHeight");
    expect(src, "判据按调用方").toContain("var __isBranch = !!(row && row.canExpand)");
  });

  test("③ ensureVisible=false → 无 ROW_H 依赖（非虚拟树安全）", () => {
    const src = treeKeyboardRuntime("uid1", { ...base, ensureVisible: false });
    expect(src, "不产滚动跟随函数").not.toContain("function __ensureVisible");
    expect(src, "focus 不调 ensureVisible").not.toContain("__ensureVisible(__idx)");
    expect(src, "activate 不调 ensureVisible").not.toContain("__ensureVisible(__idx)");
    // 关键：不引用未定义的 ROW_H（否则非虚拟树一按键就 ReferenceError）
    expect(src, "不得引用 ROW_H").not.toContain("ROW_H");
  });

  test("④ homeEnd=false → 无 Home/End", () => {
    const src = treeKeyboardRuntime("uid1", { ...base, homeEnd: false });
    expect(src, "无 Home").not.toContain("case 'Home'");
    expect(src, "无 End").not.toContain("case 'End'");
    expect(src, "六键仍在").toContain("case 'ArrowDown'");
  });

  test("⑤ lazyEnabled → willOpen 分支 + loadInto 按 key 现查", () => {
    const src = treeKeyboardRuntime("uid1", { ...base, expandableExpr: "row.canExpand", lazyEnabled: true });
    expect(src, "toggle 懒分支").toContain("var __willOpen = __at < 0;");
    expect(src, "activate 懒分支").toContain("if (retryIfFailed(__lbl))");
    expect(src, "加载后按 key 现查当前行").toContain("loadInto(__f)");
    // __activateKey 内必须用 row.key（曾因写 key 引未声明变量）
    expect(src, "activate 懒加载用 row.key").toContain("' + row.key + '");
  });

  test("⑥ ambient 契约：只引用消费方提供的变量/函数", () => {
    const src = treeKeyboardRuntime("uid1", base);
    for (const ambient of ["CUR_ROWS", "EXPAND", "SEL", "render()", "fire(__lbl)", "DISABLED", "ROW_H"]) {
      expect(src, `应引用 ambient ${ambient}`).toContain(ambient);
    }
    // 片段自包含：不出现编译期标识符/反引号/${ 混乱体
    expect(src, "禁反引号").not.toContain("`");
    expect(src, "禁 ${ 混乱体").not.toContain("${");
  });
});

describe("treeKeyboardRuntime multiSelect 模式（tree-multiple 虚拟化，2026-10-19）", () => {
  const base = { expandableExpr: "row.hasKids", multiSelect: true as const };

  test("① 焦点/选中分离：FOC 赋值 + aria-activedescendant + SEL 映射 toggle", () => {
    const src = treeKeyboardRuntime("uid1", base);
    expect(src, "焦点落 FOC（方向键只移焦点）").toContain("FOC = __idx;");
    expect(src, "单选 SEL 跟随不出现").not.toContain("SEL = CUR_ROWS[__idx].key;");
    expect(src, "重绘后 aria 报焦点").toContain("aria-activedescendant");
    expect(src, "行 id 前缀（buildRow 多选分支烘 id）").toContain("uid1-node-");
    expect(src, "Enter/Space toggle SEL 映射").toContain("if (SEL[row.key]) delete SEL[row.key]; else SEL[row.key] = true;");
    expect(src, "键盘焦点索引直读 FOC").toContain("var __cur = FOC;");
  });

  test("② afterToggle 注入（showCount 计数刷新）", () => {
    const src = treeKeyboardRuntime("uid1", { ...base, afterToggle: "refreshCount();" });
    expect(src, "toggle 选中后刷新计数").toContain("else SEL[row.key] = true; refreshCount();");
  });

  test("③ 单选模式不受影响（默认仍焦点=选中，无 FOC）", () => {
    const src = treeKeyboardRuntime("uid1", { expandableExpr: "row.hasKids" });
    expect(src, "单选 SEL 跟随").toContain("SEL = CUR_ROWS[__idx].key;");
    expect(src, "不引入 FOC").not.toContain("FOC");
  });
});
