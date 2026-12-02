/**
 * 执行端自检（刀 60）的行为与边界。
 *
 * 这里刻意**不调 Tauri**：invoke 从外面塞进来，跑的是真裁决。
 * 所以本文件证明的是"分类与文案不会骗人"，**不证明**"真机上有人应答" ——
 * 后者要靠界面那一次点击，台账里也不许把它写成已验证。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CANVAS_OPS_PROBE_COMMAND,
  PROBE_LOG_FILE_NAME,
  probeAssemblyNote,
  probeCanvasOps,
  probeErrorCode,
  probeRowText,
  probeTraceNote,
  probeVsPongNote,
  readProbeTrace,
  type ProbeInvoke,
} from "../probe";

const answeredReply = {
  ok: true,
  action: "overview",
  elapsedMs: 12,
  targetWindow: "main",
  data: { scene: { id: "s1", name: "生态站" }, componentCount: 37 },
};

const okInvoke: ProbeInvoke = async () => answeredReply;

describe("probeCanvasOps · 只读自检的四种结局", () => {
  it("应答包 → answered，并带上窗口/耗时/回包原文", async () => {
    const out = await probeCanvasOps({ invoke: okInvoke });
    expect(out.kind).toBe("answered");
    if (out.kind !== "answered") return;
    expect(out.elapsedMs).toBe(12);
    expect(out.targetWindow).toBe("main");
    expect((out.data as { componentCount: number }).componentCount).toBe(37);
  });

  it("默认动作是 overview（最便宜且必须真场景才答得出的读）", async () => {
    let seen = "";
    const out = await probeCanvasOps({
      invoke: async (_cmd, args) => {
        seen = String((args.input as { action?: string }).action);
        return answeredReply;
      },
    });
    expect(out.kind).toBe("answered");
    expect(seen).toBe("overview");
  });

  it("写动作被 Rust 拒 → refused（这是设计，不是故障）", async () => {
    const out = await probeCanvasOps({
      action: "component_remove",
      invoke: async () => {
        throw new Error("WC_PROBE_WRITE_FORBIDDEN: 探针只跑读动作");
      },
    });
    expect(out.kind).toBe("refused");
    if (out.kind !== "refused") return;
    expect(out.code).toBe("WC_PROBE_WRITE_FORBIDDEN");
    expect(probeRowText(out).tone).toBe("warn");
  });

  it("没人应答 → failed，错误码原样上屏（不许折成\"未知错误\"）", async () => {
    const out = await probeCanvasOps({
      invoke: async () => {
        throw new Error("WC_CANVAS_NO_EDITOR: 未在限时内收到前端应答（等待 8s）");
      },
    });
    expect(out.kind).toBe("failed");
    if (out.kind !== "failed") return;
    expect(out.code).toBe("WC_CANVAS_NO_EDITOR");
    const row = probeRowText(out);
    expect(row.tone).toBe("bad");
    expect(row.text).toContain("WC_CANVAS_NO_EDITOR");
  });

  it("命令不存在 → unavailable，指向\"旧构建\"而不是\"执行端坏了\"", async () => {
    const out = await probeCanvasOps({
      invoke: async () => {
        throw new Error("Command canvas_ops_probe not found");
      },
    });
    expect(out.kind).toBe("unavailable");
    if (out.kind !== "unavailable") return;
    expect(out.code).toBe("WC_PROBE_NO_COMMAND");
    expect(out.message).toContain("旧构建");
  });

  it("看不懂的包 → failed(WC_PROBE_BAD_REPLY)，不许当成应答成功", async () => {
    for (const bad of [null, undefined, { ok: false }, "pong", 42]) {
      const out = await probeCanvasOps({ invoke: async () => bad });
      expect(out.kind, JSON.stringify(bad)).toBe("failed");
      if (out.kind === "failed") expect(out.code).toBe("WC_PROBE_BAD_REPLY");
    }
  });
});

describe("probeCanvasOps · 请求形状（打给谁的，就得是谁）", () => {
  it("带上 pong 报回的窗口 label", async () => {
    let sent: Record<string, unknown> = {};
    await probeCanvasOps({
      windowLabel: "main",
      args: { layerId: "L1" },
      invoke: async (_cmd, args) => {
        sent = args;
        return answeredReply;
      },
    });
    expect(sent).toEqual({
      input: { action: "overview", args: { layerId: "L1" }, windowLabel: "main" },
    });
  });

  it("空/空白 label 不进包 —— 宁可走广播，也不发一个空 target", async () => {
    for (const blank of ["", "   ", null, undefined]) {
      let sent: Record<string, unknown> = {};
      await probeCanvasOps({
        windowLabel: blank as string | null,
        invoke: async (_c, args) => {
          sent = args;
          return answeredReply;
        },
      });
      expect("windowLabel" in (sent.input as object), JSON.stringify(blank)).toBe(false);
    }
  });

  it("waitSecs 只在显式给出时携带（否则用 Rust 侧的自检默认值）", async () => {
    let input: Record<string, unknown> = {};
    await probeCanvasOps({
      invoke: async (_c, args) => {
        input = args.input as Record<string, unknown>;
        return answeredReply;
      },
    });
    expect("waitSecs" in input).toBe(false);
    await probeCanvasOps({
      waitSecs: 5,
      invoke: async (_c, args) => {
        input = args.input as Record<string, unknown>;
        return answeredReply;
      },
    });
    expect(input.waitSecs).toBe(5);
  });

  it("命令名与 Rust 注册处一致", async () => {
    expect(CANVAS_OPS_PROBE_COMMAND).toBe("canvas_ops_probe");
    const lib = readFileSync("src-tauri/src/lib.rs", "utf8");
    expect(lib).toContain("canvas_ops::canvas_ops_probe");
  });
});

describe("probeRowText / probeVsPongNote · 界面说的与判定的是同一套", () => {
  it("没自检过时如实说\"没有证据\"", () => {
    const row = probeRowText(null);
    expect(row.tone).toBe("warn");
    expect(row.text).toContain("还没自检");
  });

  it("应答行把可核对的事实写全（场景名 / 件数 / 耗时）", () => {
    const row = probeRowText({
      kind: "answered",
      action: "overview",
      elapsedMs: 34,
      targetWindow: "main",
      data: { scene: { id: "s1", name: "生态站" }, componentCount: 7 },
    });
    expect(row.tone).toBe("ok");
    expect(row.text).toContain("生态站");
    expect(row.text).toContain("7 个组件");
    expect(row.text).toContain("34ms");
    expect(row.text).toContain("main");
  });

  it("没有场景名时退回 id，没有件数时不编数字", () => {
    const row = probeRowText({ kind: "answered", action: "overview", elapsedMs: 1, targetWindow: "", data: { scene: { id: "s9" } } });
    expect(row.text).toContain("s9");
    expect(row.text).toContain("已读出场景");
    expect(row.text).not.toMatch(/个组件/);
  });

  it("\"就位\"这个词只属于 pong —— 自检行不许冒充就位判定", () => {
    const row = probeRowText({ kind: "answered", action: "overview", elapsedMs: 1, targetWindow: "main", data: {} });
    expect(row.text).not.toContain("就位");
  });

  it("pong 说在、自检说没人接 → 指向\"热更新把 host 改坏了\"这条最短路径", () => {
    const pong = { sceneId: "s1", windowLabel: "main" };
    const bad = { kind: "failed" as const, code: "WC_CANVAS_NO_EDITOR", message: "没人应答" };
    const note = probeVsPongNote(pong, bad);
    expect(note).toContain("整页刷新");
    expect(note).toContain("pong");
    // 应答成功 / 被设计拒掉 / 环境不匹配都不该冒出这句提醒（那是误导）
    expect(probeVsPongNote(pong, { kind: "answered", action: "overview", elapsedMs: 1, targetWindow: "main", data: {} })).toBe("");
    expect(probeVsPongNote(pong, { kind: "refused", code: "WC_PROBE_WRITE_FORBIDDEN", message: "" })).toBe("");
    expect(probeVsPongNote(null, bad)).toBe("");
    expect(probeVsPongNote(pong, null)).toBe("");
  });
});

describe("probeErrorCode · 错误码口径", () => {
  it("取 WC_ 前缀为码，其余为消息", () => {
    expect(probeErrorCode("WC_CANVAS_NO_WINDOW: 窗口 \"main\" 不存在")).toEqual({
      code: "WC_CANVAS_NO_WINDOW",
      message: '窗口 "main" 不存在',
    });
    expect(probeErrorCode("崩了").code).toBe("WC_PROBE_UNKNOWN");
    expect(probeErrorCode("").code).toBe("WC_PROBE_EMPTY");
  });
});

describe("源码级防线 · 自检只有\"一条路\"可走", () => {
  const PROBE_PATH = "src/canvasops/probe.ts";

  it("探针自己不 emit canvas-ops-request —— 必须让 Rust 派发，否则测的不是 AI 那条链", () => {
    const src = readFileSync(PROBE_PATH, "utf8");
    // 注释里出现这些词是刻意的（要讲清为什么不自己发），所以只检代码体
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toContain("canvas-ops-request");
    expect(code).not.toMatch(/\bemit\s*\(/);
    expect(code).not.toContain("@tauri-apps/api/event");
    expect(code).toContain(CANVAS_OPS_PROBE_COMMAND);
  });

  it("Rust 侧探针不许出现写动作（is_probe_allowed 只能是读侧派生）", () => {
    const src = readFileSync("src-tauri/src/canvas_ops/mod.rs", "utf8");
    const body = src.slice(src.indexOf("pub fn is_probe_allowed"));
    expect(body).toContain("is_read_action(action)");
    expect(body).toContain('action != "window_list"');
  });
});

/* ────────────── 刀 63：同一次自检顺手把装配账说出来 ──────────────
 * overview 现在自带 assembly，于是"有多少件装上了但画布看不见"第一次有了一个
 * 不花模型配额的显示位置。这里锁的是两条口径：
 * ① 没带账就闭嘴（旧构建/摘要失败各有专属说法，不许编一个"结构正常"）；
 * ② 装配账**不许去改自检那一行的 tone** —— tone 说的是链路通不通，场景有病不等于链路坏了。
 */
describe("probeAssemblyNote · 自检第二行只报场景健康（刀 63）", () => {
  const answered = (data: unknown) => ({
    kind: "answered" as const,
    action: "overview",
    elapsedMs: 9,
    targetWindow: "main",
    data,
  });

  it("回包没带 assembly（旧构建）→ 空串，不猜\\\"结构正常\\\"", () => {
    expect(probeAssemblyNote(answered({ scene: { id: "s1" }, componentCount: 12 }))).toBe("");
  });

  it("账是干净的 → 说清真值：多少个根组件都落在可渲染图层上", () => {
    const note = probeAssemblyNote(
      answered({ assembly: { rootComponentTotal: 8, notRenderedRoots: 0, needsAttention: [] } }),
    );
    expect(note).toContain("8 个根组件都落在可渲染图层上");
  });

  it("空场景不误报成事故", () => {
    const note = probeAssemblyNote(answered({ assembly: { rootComponentTotal: 0, notRenderedRoots: 0 } }));
    expect(note).toContain("还没有根组件");
    expect(note).not.toContain("看不见");
  });

  it("有件看不见 → 报件数 + 逐类计数 + 下一步动作", () => {
    const note = probeAssemblyNote(
      answered({
        assembly: {
          rootComponentTotal: 10,
          notRenderedRoots: 3,
          needsAttention: [
            { issue: "component-in-group", count: 2 },
            { issue: "unassigned-component", count: 1 },
          ],
        },
      }),
    );
    expect(note).toContain("3 件装上了但画布上看不见");
    expect(note).toContain("component-in-group×2");
    expect(note).toContain("挪回可见层");
  });

  it("装配账自己算崩了 → 指路 layer_tree，不许静默消失", () => {
    const note = probeAssemblyNote(answered({ assembly: { error: "assembly-digest-failed: 宿主炸了" } }));
    expect(note).toContain("layer_tree");
  });

  it("装配账不许把链路结论带偏：同一份回包，tone 仍是 ok", () => {
    const out = answered({
      scene: { id: "s1", name: "生态站" },
      componentCount: 10,
      assembly: { rootComponentTotal: 10, notRenderedRoots: 4, needsAttention: [{ issue: "unassigned-component", count: 4 }] },
    });
    expect(probeRowText(out, "main").tone).toBe("ok"); // 链路真的通了
    expect(probeAssemblyNote(out)).toContain("4 件"); // 场景有病，另一行说
  });

  it("没应答就没有装配账（不许拿失败包编结构）", () => {
    expect(probeAssemblyNote(null)).toBe("");
    expect(probeAssemblyNote({ kind: "failed", code: "WC_CANVAS_NO_EDITOR", message: "没人回" })).toBe("");
  });
});

/* ────────────── 刀 67b：留痕状态上屏 ──────────────
 * 刀 67 把证据写进了文件，可"文件在哪、这次写没写成"只活在 Rust 里 —— 界面不读它，
 * 用户与自动化轮就都不知道去哪核对。自动化轮唯一能读到的真机事实就是那个文件里的行，
 * 所以这一格锁四件事：
 * ① `probeLogged`/`probeLogPath` 被忠实解析：**缺键 ≠ false**（旧构建不许被报成"写失败"）；
 * ② 四种情形的文案不许互相冒充（写过 / 没写成 / 没带状态 / 只指路）；
 * ③ 界面指的文件名必须与 Rust 写的文件名同字 —— 两处事实源迟早漂，漂了就把人引向空文件；
 * ④ 这两个字段必须有真消费端（刀 67 交完就欠着这条：回包字段没人读 = 半个交付）。
 */
describe("probeTraceNote · 证据落在哪、这次写没写成（刀 67b）", () => {
  const replied = (extra: Record<string, unknown>) => ({ ...answeredReply, ...extra });

  it("logged=true 带路径 → trace 忠实带出，文案给出可核对的绝对路径", async () => {
    const out = await probeCanvasOps({
      invoke: async () => replied({ probeLogged: true, probeLogPath: "/tmp/wc/logs/canvas-ops-probe.log" }),
    });
    expect(out.kind).toBe("answered");
    if (out.kind !== "answered") return;
    expect(out.trace).toEqual({ logged: true, path: "/tmp/wc/logs/canvas-ops-probe.log" });
    const note = probeTraceNote(out);
    expect(note).toContain("已留痕");
    expect(note).toContain("/tmp/wc/logs/canvas-ops-probe.log");
  });

  it("logged=false → 说清\"这一条不在文件里\"，不许把没写成翻成写过", async () => {
    const out = await probeCanvasOps({ invoke: async () => replied({ probeLogged: false, probeLogPath: null }) });
    expect(out.kind).toBe("answered");
    if (out.kind !== "answered") return;
    expect(out.trace).toEqual({ logged: false, path: "" });
    const note = probeTraceNote(out);
    expect(note).toContain("没留痕");
    expect(note).toContain(PROBE_LOG_FILE_NAME);
    expect(note).not.toContain("已留痕");
  });

  it("两键都没带（早于刀 67 的构建）→ trace 为 null，文案不许出现\"已留痕\"", async () => {
    const out = await probeCanvasOps({ invoke: async () => replied({}) });
    expect(out.kind).toBe("answered");
    if (out.kind !== "answered") return;
    expect(out.trace).toBeNull();
    const note = probeTraceNote(out);
    expect(note).not.toContain("已留痕");
    expect(note).toContain("没带留痕状态");
  });

  it("logged=true 但没带路径 → 只说写过 + 文件名，不拿文件名冒充路径", () => {
    const note = probeTraceNote({
      kind: "answered",
      action: "overview",
      elapsedMs: 1,
      targetWindow: "main",
      data: {},
      trace: { logged: true, path: "" },
    });
    expect(note).toContain("已留痕");
    expect(note).toContain(PROBE_LOG_FILE_NAME);
    expect(note).toContain("没带路径");
  });

  it("非应答包只指路、不声称：被拒/无应答说\"以文件为准\"，命令都没有的旧构建闭嘴", () => {
    const refused = probeTraceNote({ kind: "refused", code: "WC_PROBE_WRITE_FORBIDDEN", message: "写动作不在读侧" });
    const failed = probeTraceNote({ kind: "failed", code: "WC_CANVAS_NO_EDITOR", message: "没人回" });
    expect(refused).toContain(PROBE_LOG_FILE_NAME);
    expect(refused).toContain("以文件");
    expect(failed).toContain("以文件");
    // 两条都不许出现"已留痕"：Rust 走 Err 通道时压根没回报成败
    expect(refused).not.toContain("已留痕");
    expect(failed).not.toContain("已留痕");
    expect(probeTraceNote({ kind: "unavailable", code: "WC_PROBE_NO_COMMAND", message: "旧构建" })).toBe("");
    expect(probeTraceNote(null)).toBe("");
  });

  it("留痕不许改自检那一行的 tone：链路通不通与证据在不在是两件事", async () => {
    const out = await probeCanvasOps({ invoke: async () => replied({ probeLogged: false, probeLogPath: null }) });
    expect(probeRowText(out).tone).toBe("ok"); // 真应答了，链路就是通的
    expect(probeTraceNote(out)).toContain("没留痕"); // 证据没落成，另一行说
  });
});

describe("readProbeTrace · 忠实解析（缺键不等于 false）", () => {
  it("只认布尔 logged；路径只认非空字符串并 trim", () => {
    expect(readProbeTrace({ probeLogged: true, probeLogPath: "  /a/b.log  " })).toEqual({ logged: true, path: "/a/b.log" });
    expect(readProbeTrace({ probeLogged: false })).toEqual({ logged: false, path: "" });
    expect(readProbeTrace({ probeLogged: true, probeLogPath: null })).toEqual({ logged: true, path: "" });
    expect(readProbeTrace({ probeLogged: true, probeLogPath: "   " })).toEqual({ logged: true, path: "" });
    // 字符串 "true" 不是布尔：这一包没带可信状态，宁可 null 也不替它声称写过
    expect(readProbeTrace({ probeLogged: "true", probeLogPath: "/a" })).toBeNull();
    expect(readProbeTrace({})).toBeNull();
  });
});

describe("源码级防线 · 留痕这件事不许漂", () => {
  it("界面指的文件名与 Rust 写的文件名同字（两处事实源不许漂）", () => {
    const rs = readFileSync("src-tauri/src/interface/commands/canvas_ops.rs", "utf8");
    const m = rs.match(/const PROBE_LOG_FILE: &str = "([^"]+)"/);
    expect(m, "Rust 侧的留痕文件名常量得在，否则这里指的路径是编的").not.toBeNull();
    expect(m?.[1]).toBe(PROBE_LOG_FILE_NAME);
  });

  it("消费端在位：工作台真把 probeTraceNote 渲染出来了（回包字段没人读 = 半个交付）", () => {
    const page = readFileSync("src/pages/ReverseStudioPage/index.tsx", "utf8");
    expect(page).toContain("probeTraceNote");
    expect(page).toMatch(/traceNote=\{probeTraceNote\(probeOut\)\}/);
    expect(page).toMatch(/\{traceNote && \(/);
  });

  it("刀 67c 口径反转：探针四条出口全回结构化包 —— 失败格也带 probeLogged（口径变了这里先红）", () => {
    // 注释里那句"返回形状"是文档不是实现，先剥掉再数（刀 67b 同款手法）
    const rs = readFileSync("src-tauri/src/interface/commands/canvas_ops.rs", "utf8").replace(/^\s*\/\/.*$/gm, "");
    const at = rs.indexOf("pub async fn canvas_ops_probe");
    expect(at).toBeGreaterThan(-1);
    const rel = rs.slice(at).indexOf("pub async fn canvas_ops_reply");
    // 两个标记的先后顺序先锁住 —— 切反了表现为"字段不在"，是最阴的一种假红（§8 红字）
    expect(rel).toBeGreaterThan(-1);
    const body = rs.slice(at, at + rel);
    expect(body).toContain("-> Result<Value, String> {"); // 签名被 tauri 宏钉死（E0277），不许被顺手改走
    expect([...body.matchAll(/Ok\(probe_failure_payload\(/g)].length).toBe(3); // 三支失败出口全走统一失败包
    expect(body).not.toContain("return Err("); // Err 只许活在 match 模式里，不许成为第五种回包
    expect([...rs.matchAll(/probeLogged/g)].length).toBeGreaterThanOrEqual(2); // 成功包 + 失败包各出现一次
  });

  it("失败包的留痕字段不许省键：probe_failure_payload 两键常带（缺键=没带回执，false=没写成）", () => {
    const rs = readFileSync("src-tauri/src/interface/commands/canvas_ops.rs", "utf8");
    const at = rs.indexOf("fn probe_failure_payload(");
    expect(at).toBeGreaterThan(-1);
    const body = rs.slice(at, at + rs.slice(at).indexOf("\n}"));
    expect(body).toContain('"probeLogged": logged');
    expect(body).toContain('"probeLogPath": log_path');
    expect(body).toContain('"error": error');
  });
});

/* ────────────── 刀 67c：失败那一格也带留痕回执 ──────────────
 * 自动化轮最需要证据的恰恰是红灯（没人应答 / 被设计拒掉），而它是刀 67b 之后唯一没回执的出口。
 * 这一格锁三件事：
 * ① 结构化失败包（ok:false + error）的分类与旧 Err 通道一字不差 —— WC_PROBE_* = refused，其余 = failed；
 * ② 回执照常解析：红灯也能报出"已留痕 → 路径"，false 与"没带"依旧分得开；
 * ③ 旧构建的 reject 路径不受牵连：没有回执就只许指路。tone 判定不许被回执带偏。
 */
describe("probeCanvasOps · 失败包带回执（刀 67c）", () => {
  const noEditorReply = {
    ok: false,
    action: "overview",
    elapsedMs: 8003,
    targetWindow: "main",
    error: "WC_CANVAS_NO_EDITOR: 未在限时内收到前端应答（等待 8s）",
    probeLogged: true,
    probeLogPath: "/tmp/wc/logs/canvas-ops-probe.log",
  };

  it("ok:false + error 原文 → failed，错误码原样上屏，trace 忠实带出", async () => {
    const out = await probeCanvasOps({ invoke: async () => noEditorReply });
    expect(out.kind).toBe("failed");
    if (out.kind !== "failed") return;
    expect(out.code).toBe("WC_CANVAS_NO_EDITOR");
    expect(out.message).toContain("未在限时内收到前端应答");
    expect(out.trace).toEqual({ logged: true, path: "/tmp/wc/logs/canvas-ops-probe.log" });
    expect(probeRowText(out).tone).toBe("bad"); // 回执改变不了"真没人回"这个事实
  });

  it("红灯那一格也能报出证据位置 —— 不再是只能指路（以文件为准）的文案", () => {
    const note = probeTraceNote({
      kind: "failed",
      code: "WC_CANVAS_NO_EDITOR",
      message: "没人回",
      trace: { logged: true, path: "/tmp/wc/logs/canvas-ops-probe.log" },
    });
    expect(note).toContain("已留痕");
    expect(note).toContain("/tmp/wc/logs/canvas-ops-probe.log");
    expect(note).toContain("err"); // 指得清文件里那行写原因的位置
  });

  it("设计拒绝（WC_PROBE_*）→ refused + warn 色；回执 false 就说没写成，不许冒充写过", async () => {
    const out = await probeCanvasOps({
      invoke: async () => ({
        ok: false,
        action: "component_add",
        elapsedMs: 1,
        targetWindow: null,
        error: "WC_PROBE_WRITE_FORBIDDEN: 探针只跑读动作，component_add 不在读侧",
        probeLogged: false,
        probeLogPath: null,
      }),
    });
    expect(out.kind).toBe("refused");
    if (out.kind !== "refused") return;
    expect(out.code).toBe("WC_PROBE_WRITE_FORBIDDEN");
    expect(out.trace).toEqual({ logged: false, path: "" });
    expect(probeRowText(out).tone).toBe("warn"); // 与旧 Err 通道的分类结果一字不差
    const note = probeTraceNote(out);
    expect(note).toContain("没留痕");
    expect(note).not.toContain("已留痕");
  });

  it("旧构建（reject 通道）不受牵连：没带回执就只许指路，且分类不变", async () => {
    const out = await probeCanvasOps({
      invoke: async () => {
        throw new Error("WC_CANVAS_NO_EDITOR: 没人应答");
      },
    });
    expect(out.kind).toBe("failed");
    if (out.kind !== "failed") return;
    expect(out.trace ?? null).toBeNull();
    const note = probeTraceNote(out);
    expect(note).toContain("以文件");
    expect(note).not.toContain("已留痕");
  });

  it("ok:false 但 error 不是字符串 → 仍是看不懂的包，不猜一个失败出来", async () => {
    const out = await probeCanvasOps({
      invoke: async () => ({ ok: false, probeLogged: true, probeLogPath: "/tmp/x" }),
    });
    expect(out.kind).toBe("failed");
    if (out.kind !== "failed") return;
    expect(out.code).toBe("WC_PROBE_BAD_REPLY");
    expect(out.trace ?? null).toBeNull(); // 看不懂的包连回执也不许采信
  });
});
