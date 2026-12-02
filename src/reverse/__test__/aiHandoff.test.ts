/**
 * 刀1（反推 × AI 助手联动）纯逻辑单测：
 * - job_list 结果解析（fenced json / 裸 JSON / 坏数据回退）
 * - 交接指令模板（续跑 / repair）带全坐标，AI 第一动作可被规范锁定
 * - aiHandoffStore 投递→取走即清空（一次性，防双发）
 */
import { describe, it, expect, beforeEach } from "vitest";
import { parseJobListReport, buildJobContinuePrompt, buildRepairPrompt } from "../pipeline/handoff";
import { useAiHandoffStore } from "../../store/aiHandoffStore";

const REPORT = {
  count: 1,
  roots: ["/app/data"],
  resumeQueue: [
    { jobId: "site-a", root: "/app/data", diskStage: "map", consistency: "ok", suggestedNextAction: "继续 Stage 3 映射低置信块" },
  ],
  jobs: [{ jobId: "site-a", jobDir: "/app/data/.webcraft/reverse/site-a" }],
  guidance: "从 resumeQueue 续跑",
};

describe("parseJobListReport", () => {
  it("提取 ```json 围栏内的 job_list 报告", () => {
    const out = parseJobListReport(`\`\`\`json\n${JSON.stringify(REPORT)}\n\`\`\``);
    expect(out).not.toBeNull();
    expect(out!.count).toBe(1);
    expect(out!.resumeQueue[0].jobId).toBe("site-a");
  });

  it("裸 JSON 同权；非报告结构/坏 JSON 返回 null（回退通用渲染不吞原文）", () => {
    expect(parseJobListReport(JSON.stringify(REPORT))!.count).toBe(1);
    expect(parseJobListReport("中文说明，没有 JSON")).toBeNull();
    expect(parseJobListReport("```json\n{坏档\n```")).toBeNull();
    expect(parseJobListReport(JSON.stringify({ hello: "world" }))).toBeNull();
    expect(parseJobListReport(null)).toBeNull();
  });
});

describe("交接指令模板", () => {
  it("续跑模板带 jobId/根目录/磁盘阶段/一致性/下一步，并指向规范动作", () => {
    const p = buildJobContinuePrompt(REPORT.resumeQueue[0], "/app/data");
    expect(p).toContain("site-a");
    expect(p).toContain("/app/data");
    expect(p).toContain("map");
    expect(p).toContain("继续 Stage 3 映射低置信块");
    expect(p).toContain("job_list");
    expect(p).toContain("落库");
  });

  it("repair 模板带块坐标与源选择器，明确只覆写一块", () => {
    const p = buildRepairPrompt({
      jobId: "site-a",
      blockId: "home#n2",
      componentType: "container",
      sourceSelector: ".faq-grid",
      reason: "FAQ 应该是折叠面板",
    });
    expect(p).toContain("repair");
    expect(p).toContain("home#n2");
    expect(p).toContain(".faq-grid");
    expect(p).toContain("FAQ 应该是折叠面板");
    expect(p).toContain("只覆写这一块");
  });
});

describe("aiHandoffStore", () => {
  beforeEach(() => {
    useAiHandoffStore.setState({ pending: null });
  });

  it("投递 → 取走即清空；空 prompt 不投递", () => {
    useAiHandoffStore.getState().requestHandoff("  继续作业 site-a  ", { title: "T" });
    const req = useAiHandoffStore.getState().consumeHandoff();
    expect(req?.prompt).toBe("继续作业 site-a");
    expect(req?.title).toBe("T");
    expect(req?.newConversation).toBe(true);
    expect(useAiHandoffStore.getState().consumeHandoff()).toBeNull(); // 一次性
    useAiHandoffStore.getState().requestHandoff("   ");
    expect(useAiHandoffStore.getState().pending).toBeNull();
  });
});
