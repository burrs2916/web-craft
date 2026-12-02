/**
 * 刀 59 · 开工前置闸门与执行端就位的守门测试。
 *
 * 这一刀防的事故很具体：用户在「我的网站」点开工 → 没有任何窗口装着 CanvasOpsHost →
 * AI 的 scene_open 等 25s 超时 → 用户看见"AI 什么也没干"。40 多轮工作的全部欠账
 * 就是"没人确认过 AI 真的动过画布"，所以"动手前先确认有人接得住"必须有测试锁死，
 * 不能靠下一次真机运气。
 */
import { describe, expect, it } from "vitest";

import {
  HOST_PING_EVENT,
  HOST_PONG_EVENT,
  STAGE_ACK_EVENT,
  STAGE_EVENT,
} from "../../../canvasops/presence";
import {
  buildStageRequest,
  judgePong,
  kickoffNoticeText,
  pickStudioAgent,
  preflightGapText,
  preflightRows,
  runStudioPreflight,
  stageAckText,
  stageTimeoutText,
} from "../preflight";
import { newStageRequestId, stageAndProbe, type StageProbeDeps } from "../staging";

const GOOD_AGENT = { id: "a1", name: "站builder", toolIds: ["file", "canvas_ops", "terminal"] };

describe("runStudioPreflight · 硬闸门只拦必然失败", () => {
  it("一切齐备：过闸，且无警告", () => {
    const r = runStudioPreflight({
      projectRoot: "/abs/proj",
      landingSceneId: "scene_1",
      siteId: "site_1",
      agent: GOOD_AGENT,
    });
    expect(r.ok).toBe(true);
    expect(r.gaps).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it("没目录 = 拦（整条主线无输入）", () => {
    const r = runStudioPreflight({ projectRoot: "   ", landingSceneId: "s", siteId: "x", agent: GOOD_AGENT });
    expect(r.ok).toBe(false);
    expect(r.gaps.map((g) => g.code)).toContain("no_project_root");
    // 每条 gap 都必须自带出口，不许出现"没办法"
    for (const g of r.gaps) expect(g.howToFix.length).toBeGreaterThan(4);
  });

  it("窄白名单助手不再拦（2026-11-02 裁决：工具默认全部开放）", () => {
    // 曾经这两条各拦一次（agent_no_canvas_ops / agent_no_file）—— 真机上把
    // 「服务器环境安装助手」拦在开工闸门外，而运行层其实早已把全量工具给了它。
    for (const toolIds of [["file"], ["canvas_ops"], []]) {
      const r = runStudioPreflight({
        projectRoot: "/p",
        landingSceneId: "s",
        siteId: "x",
        agent: { id: "narrow", name: "专属助手", toolIds },
      });
      expect(r.ok, JSON.stringify(toolIds)).toBe(true);
      expect(r.gaps).toEqual([]);
    }
  });

  it("落点场景未知 / 场景未绑站点 = 只警告，不拦（旧链路与看板续跑仍走得通）", () => {
    const r = runStudioPreflight({ projectRoot: "/p", agent: GOOD_AGENT });
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain("no_landing_scene");
    expect(r.warnings.map((w) => w.code)).not.toContain("no_site_binding");

    const bound = runStudioPreflight({ projectRoot: "/p", landingSceneId: "s", agent: GOOD_AGENT });
    expect(bound.warnings.map((w) => w.code)).toEqual(["no_site_binding"]);
  });

  it("闸门文案逐条带出口，全过时为空串", () => {
    const bad = runStudioPreflight({ projectRoot: "", agent: null });
    const text = preflightGapText(bad);
    expect(text).toContain("目标项目目录");
    expect(text).toContain("助手");
    expect(text.split("\n").length).toBe(bad.gaps.length);
    for (const line of text.split("\n")) expect(line).toContain("——");
    expect(preflightGapText(runStudioPreflight({ projectRoot: "/p", agent: GOOD_AGENT }))).toBe("");
  });
});

describe("preflightRows · 界面清单与闸门裁决同源", () => {
  it("每条硬闸门都在界面上有人代表，且被代表的确实都是硬闸门", () => {
    const cases = [
      { projectRoot: "/p", landingSceneId: "s", siteId: "x", agent: GOOD_AGENT },
      { projectRoot: "", landingSceneId: "s", siteId: "x", agent: GOOD_AGENT },
      { projectRoot: "/p", agent: null },
      // 一行同时代表两条闸门（缺 canvas_ops + 缺 file），覆盖关系仍须完整
      { projectRoot: "/p", landingSceneId: "s", siteId: "x", agent: { id: "z", toolIds: [] as string[] } },
      { projectRoot: "", landingSceneId: "", siteId: "", agent: { id: "z2", toolIds: [] as string[] } },
      { projectRoot: "/p", landingSceneId: "s", agent: GOOD_AGENT },
    ];
    for (const input of cases) {
      const r = runStudioPreflight(input);
      const rows = preflightRows(r);
      const covered = new Set(rows.filter((row) => row.tone === "bad").flatMap((row) => row.gapCodes));
      const gapSet = new Set(r.gaps.map((g) => g.code));
      // 闸门拦了却没在任何一行说明 = 用户对着一个灰按钮不知为什么
      expect([...gapSet].every((c) => covered.has(c)), JSON.stringify(input)).toBe(true);
      // 界面标红而闸门其实不拦 = 骗人
      expect([...covered].every((c) => gapSet.has(c)), JSON.stringify(input)).toBe(true);
      expect(covered.size, JSON.stringify(input)).toBe(gapSet.size);
      // 非红行一律不许挂闸门码（否则"黄灯"其实是拦人的）
      for (const row of rows.filter((x) => x.tone !== "bad")) expect(row.gapCodes).toEqual([]);
    }
  });

  it("每行都有 text —— 空回显就是上一轮那种'看不懂的空白'", () => {
    const rows = preflightRows(runStudioPreflight({ projectRoot: "", agent: null }));
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const row of rows) expect(row.text.trim().length).toBeGreaterThan(0);
  });
});

describe("pickStudioAgent · 工具全开后的确定性默认", () => {
  it("不再按工具挑人：第一个就是默认；空列表才是 null", () => {
    const installFirst = { id: "c", toolIds: ["terminal_session"] };
    const withTools = { id: "f", toolIds: ["canvas_ops", "file"] };
    expect(pickStudioAgent([installFirst, withTools])?.id).toBe("c");
    expect(pickStudioAgent([withTools])?.id).toBe("f");
    expect(pickStudioAgent([])).toBeNull();
    expect(pickStudioAgent(undefined)).toBeNull();
  });
});

describe("就位裁决：只认本次请求 + 落点场景", () => {
  it("requestId 对不上就忽略（上一轮的 pong 不算这一轮的就位）", () => {
    const v = judgePong({ requestId: "other", sceneId: "s1" }, "r1", "s1");
    expect(v.kind).toBe("ignore");
  });

  it("没有 sceneId 的 pong 不算就位（空编辑器接不住任何动作）", () => {
    expect(judgePong({ requestId: "r1", sceneId: "  " }, "r1", "s1").kind).toBe("ignore");
  });

  it("编辑器开着但停在别的场景 = wrong_scene，不算就位", () => {
    const v = judgePong({ requestId: "r1", sceneId: "s2", windowLabel: "main" }, "r1", "s1");
    expect(v.kind).toBe("wrong_scene");
    if (v.kind === "wrong_scene") expect(v.got).toBe("s2");
  });

  it("落点未知时任何有场景的 pong 都算就位（现场本来就有编辑器）", () => {
    const v = judgePong({ requestId: "r1", sceneId: "s9", sceneName: "站" }, "r1", "");
    expect(v.kind).toBe("ready");
    if (v.kind === "ready") expect(v.sceneName).toBe("站");
  });

  it("buildStageRequest：空白 sceneId 不许变成暂存请求", () => {
    expect(buildStageRequest("  ", "r1")).toBeNull();
    expect(buildStageRequest("s1", "r1")).toEqual({ requestId: "r1", sceneId: "s1" });
  });
});

describe("文案：就位与不就位都必须给出下一步", () => {
  it("就位 → 让用户去看画布；未就位 → 说清接下来做什么", () => {
    const ready = kickoffNoticeText(true, "窗口 main · 场景 生态站");
    expect(ready).toContain("已就位");
    expect(ready).toContain("主窗口画布");
    const late = kickoffNoticeText(false, "没有窗口装着编辑器");
    expect(late).toContain("继续");
  });

  it("超时文案：能强行开工时把后果写在按钮旁边，不藏着", () => {
    expect(stageTimeoutText("编辑器窗口开着，但停在另一个场景（s2）", true)).toContain("强行开工");
    expect(stageTimeoutText("x", false)).toContain("我的网站");
  });

  it("ack 不等于就位：受理文案与失败原因分开说", () => {
    expect(stageAckText({ requestId: "r", ok: true, sceneId: "s1" })).toContain("等执行端确认");
    expect(stageAckText({ requestId: "r", ok: false, sceneId: "s1", error: "WC_STAGING_SCENE_NOT_FOUND" })).toContain(
      "找不到场景",
    );
  });

  it("requestId 每次都不一样（并发开工不串账）", () => {
    expect(newStageRequestId(Date.now())).not.toBe(newStageRequestId(Date.now()));
  });
});

// ─────────────── stageAndProbe：假总线跑真逻辑 ───────────────

interface FakeBus extends StageProbeDeps {
  emitted: Array<{ event: string; payload: unknown }>;
  fire: <T>(event: string, payload: T) => void;
}

function makeFakeBus(): FakeBus {
  const handlers = new Map<string, Array<(p: never) => void>>();
  const emitted: Array<{ event: string; payload: unknown }> = [];
  const bus: FakeBus = {
    emitted,
    emit: async (event, payload) => {
      emitted.push({ event, payload });
    },
    listen: async <T>(event: string, handler: (p: T) => void) => {
      const arr = handlers.get(event) ?? [];
      arr.push(handler as (p: never) => void);
      handlers.set(event, arr);
      return () => {
        handlers.set(event, (handlers.get(event) ?? []).filter((h) => h !== (handler as (p: never) => void)));
      };
    },
    now: () => Date.now(),
    setIntervalFn: (fn, ms) => setInterval(fn, ms),
    clearIntervalFn: (h) => clearInterval(h),
    fire: <T,>(event: string, payload: T) => {
      for (const h of handlers.get(event) ?? []) (h as unknown as (p: T) => void)(payload);
    },
  };
  return bus;
}

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("stageAndProbe · 开工前真的探一次", () => {
  it("有落点：先请主窗口开场景，再持续 ping，pong 到达即就位", async () => {
    const bus = makeFakeBus();
    const p = stageAndProbe({ requestId: "r1", landingSceneId: "s1", waitMs: 400, pingIntervalMs: 10 }, bus);
    await tick(5);
    expect(bus.emitted.find((e) => e.event === STAGE_EVENT)?.payload).toEqual({ requestId: "r1", sceneId: "s1" });
    expect(bus.emitted.some((e) => e.event === HOST_PING_EVENT)).toBe(true);

    bus.fire(HOST_PONG_EVENT, { requestId: "r1", sceneId: "s1", sceneName: "生态站", windowLabel: "main" });
    const r = await p;
    expect(r.ready).toBe(true);
    expect(r.detail).toContain("main");
    expect(r.detail).toContain("生态站");
    // 刀 60：就位结果还要带**机器可读**的窗口身份 —— 自检指哪打哪靠它，不靠解析中文文案
    expect(r.windowLabel).toBe("main");
    expect(r.sceneId).toBe("s1");
    expect(r.sceneName).toBe("生态站");
  });

  it("pong 来自别的场景：不认就位，超时后把这件事如实讲出来", async () => {
    const bus = makeFakeBus();
    const p = stageAndProbe({ requestId: "r2", landingSceneId: "s1", waitMs: 60, pingIntervalMs: 10 }, bus);
    await tick(5);
    bus.fire(HOST_PONG_EVENT, { requestId: "r2", sceneId: "other", windowLabel: "main" });
    const r = await p;
    expect(r.ready).toBe(false);
    expect(r.detail).toContain("另一个场景");
  });

  it("未就位就不带窗口身份：自检不许拿到一个没验过的靶子（刀 60）", async () => {
    const bus = makeFakeBus();
    const p = stageAndProbe({ requestId: "r7", landingSceneId: "s1", waitMs: 40, pingIntervalMs: 10 }, bus);
    const r = await p;
    expect(r.ready).toBe(false);
    expect(r.windowLabel).toBe("");
    expect(r.sceneId).toBe("");
    expect(r.sceneName).toBe("");
  });

  it("旧请求的 pong 与别的请求的 ack 都不算数", async () => {
    const bus = makeFakeBus();
    const p = stageAndProbe({ requestId: "r3", landingSceneId: "s1", waitMs: 60, pingIntervalMs: 10 }, bus);
    await tick(5);
    bus.fire(HOST_PONG_EVENT, { requestId: "stale", sceneId: "s1" });
    bus.fire(STAGE_ACK_EVENT, { requestId: "stale", ok: true, sceneId: "s1" });
    const r = await p;
    expect(r.ready).toBe(false);
  });

  it("主窗口回'场景不存在'：把原因带回来，不含糊成'没就位'", async () => {
    const bus = makeFakeBus();
    const p = stageAndProbe({ requestId: "r4", landingSceneId: "gone", waitMs: 60, pingIntervalMs: 10 }, bus);
    await tick(5);
    bus.fire(STAGE_ACK_EVENT, { requestId: "r4", ok: false, sceneId: "gone", error: "WC_STAGING_SCENE_NOT_FOUND" });
    const r = await p;
    expect(r.ready).toBe(false);
    expect(r.detail).toContain("找不到场景");
  });

  it("落点未知：不发暂存请求（不许让主窗口猜场景），但照常探现场", async () => {
    const bus = makeFakeBus();
    const p = stageAndProbe({ requestId: "r5", landingSceneId: "", waitMs: 60, pingIntervalMs: 10 }, bus);
    await tick(5);
    expect(bus.emitted.some((e) => e.event === STAGE_EVENT)).toBe(false);
    expect(bus.emitted.some((e) => e.event === HOST_PING_EVENT)).toBe(true);
    bus.fire(HOST_PONG_EVENT, { requestId: "r5", sceneId: "anywhere" });
    expect((await p).ready).toBe(true);
  });

  it("就位后监听器与定时器都被清掉（不留跨窗的僵尸回调）", async () => {
    const bus = makeFakeBus();
    const p = stageAndProbe({ requestId: "r6", landingSceneId: "s1", waitMs: 400, pingIntervalMs: 10 }, bus);
    await tick(5);
    bus.fire(HOST_PONG_EVENT, { requestId: "r6", sceneId: "s1" });
    await p;
    await tick(30);
    const before = bus.emitted.length;
    await tick(30);
    expect(bus.emitted.length).toBe(before);
  });
});
