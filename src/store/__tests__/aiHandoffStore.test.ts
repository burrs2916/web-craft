/**
 * 刀 78 锁：handoff 的"显示 ≠ 执行"分离。
 * 裁决（2026-11-02 李先生）：后台提示词（kickoff 任务书等）不打印进对话流；
 * 会话流 = 人和 AI 的正常聊天，机器指令书只进模型。
 */
import { describe, expect, it } from "vitest";
import { handoffToAi, resolveHandoffDisplay, useAiHandoffStore } from "../aiHandoffStore";

const BRIEF = "你是反推工程师。词表 46 动作：canvas_ops…（整本任务书）";

describe("resolveHandoffDisplay", () => {
  it("display 非空 ⇒ 显示用 display", () => {
    expect(resolveHandoffDisplay({ prompt: BRIEF, display: "发起整站反推。" })).toBe("发起整站反推。");
  });
  it("display 缺省 / 空串 / 全空白 ⇒ 回退 prompt（旧调用方兼容）", () => {
    expect(resolveHandoffDisplay({ prompt: "帮我改标题" })).toBe("帮我改标题");
    expect(resolveHandoffDisplay({ prompt: "x", display: "" })).toBe("x");
    expect(resolveHandoffDisplay({ prompt: "x", display: "   \t " })).toBe("x");
  });
  it("执行文本永远是 prompt 整本 —— display 再短也不许漏进 run 侧", () => {
    const req = { prompt: BRIEF, display: "短" };
    expect(resolveHandoffDisplay(req)).toBe("短");
    expect(req.prompt).toBe(BRIEF);
  });
});

describe("handoffToAi 携带 display", () => {
  it("opts.display 进 pending；trim 后空 = 不落字段", () => {
    handoffToAi(BRIEF, { title: "t", display: "  发起整站反推。  " });
    let p = useAiHandoffStore.getState().pending;
    expect(p?.display).toBe("发起整站反推。");
    expect(p?.prompt).toBe(BRIEF);

    handoffToAi("短指令", { display: "   " });
    p = useAiHandoffStore.getState().pending;
    expect(p?.display).toBeUndefined();
  });
});

describe("handoffToAi 携带 agentId（刀 92 · ㉕① 工作台专属助手绑定）", () => {
  it("opts.agentId 进 pending —— kickoff 点名谁，会话就建在谁名下", () => {
    handoffToAi(BRIEF, { stay: true, agentId: "reverse-studio-assistant" });
    expect(useAiHandoffStore.getState().pending?.agentId).toBe("reverse-studio-assistant");
  });
  it("不点名 ⇒ 字段不落（旧调用方零变化，消费端回退 activeAgentId）", () => {
    handoffToAi("短指令");
    expect(useAiHandoffStore.getState().pending?.agentId).toBeUndefined();
    handoffToAi("短指令", { agentId: "   " });
    expect(useAiHandoffStore.getState().pending?.agentId).toBeUndefined();
  });
});
