// @vitest-environment jsdom
/**
 * P3（2026-10-21）契约锁：发布端 node-click 载荷 record + {{label}}/{{key}} 占位符。
 *
 *  - actAttrsOf 烘 data-record（业务字段 JSON，剔除 children；仅可行动节点携带 →
 *    无链接老实例零字节）；fire 解析进 detail.record（与编辑端 NodeClickDetail 同构）；
 *  - 特殊字符（引号/尖括号）经 esc 进属性、getAttribute 解码回 JSON —— 产物不崩、值往返一致；
 *  - 脚手架 execAction 携带 {{label}}/{{key}} 注入接线；injectToken 行为 eval 实测。
 */
import { describe, test, expect, beforeAll, afterEach } from "vitest";
import { initBuiltinCodegens, getCodegen } from "../components";
import { createDefaultTransform } from "../../types/editor";
import { registerTableComponents } from "../../editor/registerTableComponents";
import { generateEventsScript } from "../scaffold/events";
import type { EventBinding } from "../../types/editor";

initBuiltinCodegens();
registerTableComponents();

const render = (config: Record<string, unknown>): string => {
  const sink = { pageScripts: [] as string[], pageStyles: [] as string[] };
  const comp: any = {
    id: "c1", type: "tree-table", name: "tt",
    transform: createDefaultTransform({ x: 0, y: 0, width: 520, height: 320 }),
    layerId: "l1", zIndex: 0, locked: false, visible: true, parentId: null, children: [],
    config: { data: "[]", defaultExpandLevel: 0, virtual: false, ...config },
  };
  return getCodegen("tree-table")!(comp, sink as never);
};

beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
afterEach(() => { document.documentElement.innerHTML = ""; });

function boot(html: string) {
  document.documentElement.innerHTML = html;
  for (const s of Array.from(document.querySelectorAll("script"))) eval(s.textContent || "");
}

const rowEls = () => Array.from(document.querySelectorAll('[role="treeitem"]')) as HTMLElement[];

describe("发布端 node-click detail.record（P3）", () => {
  test("① 可行动节点烘 data-record；点击 → detail 与编辑端 NodeClickDetail 同构", () => {
    const data = JSON.stringify([
      { label: "src", href: "#sec", size: 1024, children: [{ label: "a.ts", href: "#a", size: 512 }] },
      { label: "docs", size: 64 },
    ]);
    boot(render({ data, columns: JSON.stringify([{ field: "size", header: "大小" }]) }));
    // 仅可行动节点带 data-record；无链接节点零注入
    expect(rowEls()[0].getAttribute("data-record"), "锚点节点应有 record").toBeTruthy();
    expect(rowEls()[1].getAttribute("data-record"), "无链接节点零注入").toBeNull();
    // 点击 → detail.record 业务字段完整（剔除 children）
    const events: Array<Record<string, unknown>> = [];
    const onEvt = (e: Event) => events.push((e as CustomEvent).detail as Record<string, unknown>);
    document.addEventListener("node-click", onEvt);
    rowEls()[0].click();
    document.removeEventListener("node-click", onEvt);
    expect(events).toHaveLength(1);
    const d = events[0];
    expect(d.label).toBe("src");
    expect(d.key).toBe("0");
    expect(d.href).toBe("#sec");
    expect(d.linkType).toBe("anchor");
    expect(d.record, "record 应含业务字段与链接元字段、剔除 children").toEqual({
      label: "src", href: "#sec", linkType: "anchor", size: 1024,
    });
  });

  test("② 特殊字符（引号/尖括号）烘进 data-record 不崩产物、值往返一致", () => {
    const data = JSON.stringify([
      { label: "x", href: "#s", note: 'he said "hi" <b>' },
    ]);
    const html = render({ data, columns: "[]" });
    expect(html, "record JSON 应整体转义进属性（防属性逃逸/脚本截断）").toContain("data-record=");
    boot(html);
    const events: Array<Record<string, unknown>> = [];
    document.addEventListener("node-click", (e) => events.push((e as CustomEvent).detail as Record<string, unknown>));
    rowEls()[0].click();
    expect(events).toHaveLength(1);
    expect((events[0].record as Record<string, unknown>).note, "引号/尖括号应无损往返").toBe('he said "hi" <b>');
  });
});

/* ── 事件脚手架：{{label}}/{{key}} 注入通道 ── */

function makeBinding(params: Record<string, unknown>): EventBinding {
  return {
    id: "b1", name: "测试绑定", enabled: true,
    sourceComponentId: "c1", sourceEvent: "node-click",
    targetComponentId: "c2", targetAction: "callApi",
    triggerSource: "interaction", params,
  } as unknown as EventBinding;
}

describe("事件脚手架 {{label}}/{{key}} 通道（P3）", () => {
  const out = generateEventsScript([
    makeBinding({ url: "/api/log", method: "POST", body: { node: "{{label}}", key: "{{key}}" } }),
  ]).inlineScript;

  test("③ execAction 携带 label/key 提取与注入接线", () => {
    expect(out).toContain("function injectToken(x, token, val) {");
    expect(out).toContain("params = injectToken(params, '{{label}}', evt.detail.label);");
    expect(out).toContain("params = injectToken(params, '{{key}}', evt.detail.key);");
    // {{value}} 老通道保持
    expect(out).toContain("if (evVal !== undefined) params = injectEventValue(params, evVal);");
  });

  test("④ injectToken 行为实测（从产物提取源码 eval）：字符串/对象/数组递归 + 精确匹配", () => {
    const m = out.match(/function injectToken\(x, token, val\) \{[\s\S]*?\n  \}/);
    expect(m, "应能从产物提取 injectToken 源码").toBeTruthy();
    const injectToken = new Function(`return (${m![0]});`)() as
      (x: unknown, token: string, val: unknown) => unknown;
    expect(injectToken("{{label}}", "{{label}}", "节点A")).toBe("节点A");
    expect(injectToken("id={{key}}&x=1", "{{key}}", "0-1")).toBe("id=0-1&x=1");
    expect(injectToken({ a: "{{label}}", b: ["{{key}}"] }, "{{label}}", "L"))
      .toEqual({ a: "L", b: ["{{key}}"] });
    expect(injectToken(42, "{{label}}", "L")).toBe(42);
  });
});
