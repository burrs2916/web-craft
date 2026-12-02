/**
 * Agent API · 项目目录上下文契约锁。
 *
 * 用户诉求：绑定目录后自动生成的 Agent API 契约里**必须**带目录信息，
 * 否则外部 AI 助手读到的只有「能调什么」，不知道「我在哪个项目、参考网站在哪」，
 * 没法定位到准确路径。
 *
 * 三份内嵌契约（actions.json / openapi.json / README.md）是编译期静态副本，
 * 天生带不了运行时路径，所以目录信息走 `project.json` + `/health.projectContext`。
 * 本文件锁住整条接线：自描述 → 文档 → 三个落盘点 → 健康探针 → 回包清单。
 * 任一环被删（尤其是换绑后不重刷 project.json），这里必须红。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CAPABILITY_REGISTRY } from "../capabilities";

function src(rel: string): string {
  return readFileSync(resolve(process.cwd(), rel), "utf8");
}

const README = "agent-api/README.md";
const MOD_RS = "src-tauri/src/interface/agent_api/mod.rs";
const NATIVE_RS = "src-tauri/src/interface/agent_api/native.rs";
const BINDING_RS = "src-tauri/src/interface/commands/site_binding.rs";
const CONTEXT_RS = "src-tauri/src/interface/agent_api/project_context.rs";

describe("项目目录上下文 · 对外自描述", () => {
  it("contract_sync 的 purpose 明确点名 project.json 与参考网站目录", () => {
    const spec = CAPABILITY_REGISTRY.find((c) => c.name === "contract_sync");
    expect(spec, "contract_sync 不在能力表").toBeDefined();
    expect(spec!.purpose).toContain("project.json");
    expect(spec!.purpose).toContain("referenceDir");
    expect(spec!.purpose).toContain("绝对路径");
    expect(spec!.purpose).toContain("projectContextWritten");
  });

  it("README 第零节给出 workDir / referenceDir / 完整绝对路径的动态取法", () => {
    const s = src(README);
    expect(s).toContain("## 零、项目目录上下文");
    for (const key of [
      "`project.json`",
      "`referenceDir`",
      "`referenceDirSource`",
      "`referenceDirReadOnly`",
      "`latestReverseJob`",
      "`sourceDir`",
      "`workDir`",
      "`paths.sceneFile`",
      "`contractDir`",
      "`GET /health` 的 `projectContext`",
      "`generatedAtUnix`",
    ]) {
      expect(s, `README 缺字段说明 ${key}`).toContain(key);
    }
    expect(s).not.toContain("根本不读参考目录");
    expect(s).toContain("运行时路径只在 `project.json`");
    // 用户显式选的参考网站目录与采集部署根必须分开，README 要说清优先级
    expect(s).toContain("source.json#referenceDir");
    expect(s).toContain("capturedLocalPath");
    expect(s).toContain("`capabilities` 回包顶层直接带");
    // 清单漂移防护：工作目录写入 5 份（含冷启动组件摘要），另外 2 份全量组件规范不在本目录
    expect(s).toContain("本目录实际只写入这 5 份文件");
    expect(s).toContain("不随目录分发的 2 份");
    expect(s).toContain("`component-brief.json`");
    expect(s).toContain("`reverseRuleVersion`");
    // 端点发现 + 身份校验，避免连到别的应用
    expect(s).toContain("### 端点发现");
    expect(s).toContain("`serviceName`");
    expect(s).toContain("`endpoint.baseUrl`");
    expect(s).toContain("`site:null` + `degraded:false`");
    // 旧作业口径与 0 组件空树：外部 Agent 必须能区分「路径不可信」与「产物过期」
    expect(s).toContain("`referenceDirConfidence`");
    expect(s).toContain("`irLooksEmpty`");
    expect(s).toContain("`reverse_from_dir`");
    expect(s).toContain("site.ir.json#source.referenceDir");
  });

  it("静态契约不假装带运行时路径（明确说明三份是内嵌副本）", () => {
    const s = src(README);
    expect(s).toContain("从二进制内嵌的静态副本");
    expect(s).toContain("不可能");
  });
});

describe("项目目录上下文 · 三个落盘点与对外入口接线", () => {
  it("project_context 模块从 SQLite 现读 sites.source_dir，不写死路径", () => {
    const s = src(CONTEXT_RS);
    expect(s).toContain("FROM sites WHERE output_dir = ?1 OR local_workdir = ?1");
    expect(s).toContain("source_dir");
    expect(s).toContain("scenes.metadata");
    expect(s).toContain("referenceDirReadOnly");
    expect(s).toContain("referenceDirSource");
    expect(s).toContain("site.ir.json");
    expect(s).toContain("source.localPath");
    expect(s).toContain("source.json");
    expect(s).toContain("source.json#referenceDir");
    expect(s).toContain("referenceDirField");
    expect(s).toContain("capturedLocalPath");
    expect(s).toContain("deployRoot");
    expect(s).toContain("write_project_context");
    // 实际监听端口必须动态上报，不能让外部 Agent 硬猜 18755
    expect(s).toContain("publish_agent_port");
    expect(s).toContain("endpoint_of");
    expect(s).toContain("identityCheck");
    expect(s).toContain("serviceName");
    expect(s).not.toContain("\"/Users/");
    // 参考网站目录的可信度 / 空 IR 告警 / 显式字段优先于作业时间
    expect(s).toContain("referenceDirConfidence");
    expect(s).toContain("irLooksEmpty");
    expect(s).toContain("irBlockCount");
    expect(s).toContain("howToRefresh");
    expect(s).toContain("site.ir.json#source.referenceDir");
    expect(s).toContain("mtime_key");
  });

  it("选作业显式字段优先于时间，0 组件空树如实标记", () => {
    const s = src(CONTEXT_RS);
    expect(s).toContain('let rank = if confidence == "explicit"');
    expect(s).toContain("(rank, modified) > (*r, *t)");
    expect(s).toContain("Some(n) => json!(n <= 1)");
    expect(s).toContain("reverse_from_dir");
  });

  it("TS 管线把 source.json 的两路径口径投影进 site.ir.json（IR 不再只带 localPath）", () => {
    const pipe = src("src/reverse/pipeline/runPipeline.ts");
    const schema = src("src/reverse/siteIr.ts");
    const test = src("src/reverse/__test__/localSource.test.ts");
    expect(pipe).toContain("referenceDir?: string");
    expect(pipe).toContain("deployRoot?: string");
    expect(pipe).toContain("irSource.referenceDir");
    expect(pipe).toContain("irSource.deployRoot");
    expect(schema).toContain("referenceDir?: string");
    expect(test).toContain("新作业带出 referenceDir / deployRoot");
    expect(test).toContain("老作业没有新字段");
  });

  it("site_bind_project 绑定时写 project.json", () => {
    const s = src(BINDING_RS);
    expect(s).toContain("project_context::write_project_context");
    expect(s).toContain("binding.output_dir");
  });

  it("scene_reset 双路径时机语义三处同源（2026-11-19 第三方评审收口，防文案漂移）", () => {
    // workflow 第 10 步：路径②先清后搭（标红）/ 路径①搭后清
    const native = src(NATIVE_RS);
    expect(native).toContain("scene_reset 的时机由装配路径决定");
    expect(native).toContain("路径②（旧场景手工搭建）必须在第 9 步②开工前先 reset");
    expect(native).toContain("污染像素对照");
    expect(native).toContain("选择②时开工前先执行第 10 步的 reset");
    // README 九步版：投影声明 + 第 7 步路径标注
    const readme = src("agent-api/README.md");
    expect(readme).toContain("路径②投影");
    expect(readme).toContain("第 7 步的时机语义按装配路径定死");
    expect(readme).toContain("capabilities.workflow 第 10 步即此顺序");
    // scene_reset purpose：时机语义同步（文案已入 i18n 词表，源码锁 key + 词表锁文案）
    const caps = src("src/canvasops/capabilities.ts");
    expect(caps).toContain("i18n.t(\"canvasops:capabilities.purpose_一次调用清掉与参考项目不符的残留视图_60\")");
    const capsZh = JSON.parse(src("src/locales/zh-CN/canvasops.json"));
    expect(capsZh.capabilities.purpose_一次调用清掉与参考项目不符的残留视图_60).toContain("时机语义按装配路径定死");
    expect(capsZh.capabilities.purpose_一次调用清掉与参考项目不符的残留视图_60).toContain("路径②（旧场景手工搭建）必须先 reset 再实施");
  });

  it("write_agent_api_contract_command 写并读回校验 project.json", () => {
    const s = src(MOD_RS);
    expect(s).toContain("project_context::write_project_context");
    expect(s).toContain("project_context::PROJECT_CONTEXT_FILE");
    expect(s).toContain("db: tauri::State<'_, Arc<Database>>");
  });

  it("contract_sync 刷新时重刷 project.json，并在回包里如实报成败", () => {
    const s = src(NATIVE_RS);
    expect(s).toContain("project_context::write_project_context");
    expect(s).toContain("projectContextWritten");
    expect(s).toContain("\"project.json\"");
  });

  it("/health 动态回 projectContext，且 capabilities 的 workdirFiles 点名新文件", () => {
    const mod = src(MOD_RS);
    expect(mod).toContain("\"projectContext\": project_context::health_project_context(&state.app)");
    expect(mod).toContain("projectContextHint");
    expect(mod).toContain("projectContextFile");
    // 身份字段 + 真实端口上报：desk-craft 之类也占 18755 并自称 agent-api
    expect(mod).toContain("\"serviceName\": \"web-craft\"");
    expect(mod).toContain("project_context::publish_agent_port(actual_port)");
    expect(mod).toContain("\"baseUrl\": format!(\"http://127.0.0.1:{}\", state.policy.port)");
    const native = src(NATIVE_RS);
    // workdirFiles 必须与 README 五件套同源；component-brief.json 是冷启动组件事实的
    // 唯一来源（服务没起时），漏了它第三方 Agent 按 capabilities 点名会扑空。
    expect(native).toContain("\"workdirFiles\": [\"actions.json\", \"openapi.json\", \"README.md\", \"component-brief.json\", \"project.json\"]");
    // 对外命令的回读校验也要含 brief，否则写失败仍返回假成功
    expect(mod).toContain("\"component-brief.json\",\n        project_context::PROJECT_CONTEXT_FILE");
  });

  it("capabilities 动作本身也直接回动态 projectContext（冷启动不必先找目录）", () => {
    const mod = src(MOD_RS);
    expect(mod).toContain("snap[\"projectContext\"] = project_context::health_project_context(app)");
    expect(mod).toContain("snap[\"projectContextFile\"] = json!(\"agent-api/project.json\")");
    // 没绑定目录时必须如实回 null，不许编一个像绝对路径的值
    expect(mod).toContain("unwrap_or(Value::Null)");
    const native = src(NATIVE_RS);
    expect(native).toContain("并直接返回 projectContext");
  });

  it("scene_read 不再把 {workDir} 当字面路径回给外部 Agent", () => {
    const s = src(NATIVE_RS);
    expect(s, "还有未替换的 {workDir} 占位符").not.toContain("{workDir}/.webcraft/scene.json");
    expect(s).toContain("let wd = scene_workdir(&scene)");
    expect(s).toContain("format!(\"sqlite (workdir projection: {wd}/.webcraft/scene.json)\")");
  });
});
