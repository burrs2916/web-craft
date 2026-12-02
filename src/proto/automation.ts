// L3 任务编排前端类型。AutomationTask / TaskRun / TaskRunStep 使用 snake_case
// 字段（Rust 端未设 rename_all）；TaskStep 及 RetryConfig 使用 camelCase。

export type StepTypeValue =
  | 'local_build'
  | 'sftp_transfer'
  | 'remote_exec'
  | 'local_shell'
  | 'delay'
  | 'deploy'
  | 'http'
  | 'agent_task';

export type StepConditionValue = 'on_fail' | 'on_success' | 'always';

export interface RetryConfig {
  maxAttempts: number;
  backoffSecs: number;
}

/** 产物抽取来源（与 Rust OutputSource 对齐）。 */
export type OutputSourceValue = 'stdout' | 'stderr' | 'exit_code' | 'json';

/** 步骤具名产物定义：执行后从结果抽值，下游用 `{{step_id.name}}` 引用。 */
export interface StepOutput {
  name: string;
  type: OutputSourceValue;
  /** 仅 json 源使用：点分路径，如 data.url / items.0.id */
  path?: string | null;
  trim?: boolean;
  /** true（默认）：抽取失败跳过；false：判步骤失败 */
  lenient?: boolean;
}

/** 步骤输入引用：把上游产物渲染进本步骤字段。 */
export interface StepInput {
  fromStep: string;
  key: string;
  /** 渲染别名：{{asName}}；留空则用 {{fromStep.key}} */
  asName?: string | null;
}

export interface TaskStep {
  id: string;
  name: string;
  /** 步骤类型，序列化为 JSON 的 `type` 字段。 */
  type: StepTypeValue;
  /** 连续性：上游产物引用（账本 §7.1） */
  inputs?: StepInput[];
  /** 连续性：本步骤具名产物定义（账本 §7.1） */
  outputs?: StepOutput[];
  condition?: StepConditionValue | null;
  continueOnFail: boolean;
  retry?: RetryConfig | null;
  timeoutSecs?: number | null;
  // remote_exec / local_shell
  command?: string | null;
  // sftp_transfer
  localPath?: string | null;
  remotePath?: string | null;
  direction?: string | null;
  // delay
  seconds?: number | null;
  // assertions
  expectStdout?: string | null;
  expectStderr?: string | null;
  expectExitCode?: number | null;
  // deploy
  siteId?: string | null;
  // agent_task：AI 助手 id（指令文本复用 command 字段，支持 {{上游产物}} 渲染）
  agentId?: string | null;
  // http
  httpUrl?: string | null;
  httpMethod?: string | null;
  httpBody?: string | null;
  httpHeaders?: string | null;
  expectStatusCode?: number | null;
}

export interface AutomationTask {
  id: string;
  name: string;
  description: string;
  connection_ids: string[];
  steps: TaskStep[];
  retry?: RetryConfig | null;
  notify: boolean;
  run_on_startup: boolean;
  enabled: boolean;
  last_run_at?: number | null;
  last_run_status?: string | null;
  created_at: number;
  updated_at: number;
  // 周期调度（保证工作连续性）
  schedule_kind?: string; // 'off' | 'interval' | 'daily' | 'hourly'
  schedule_interval_secs?: number;
  schedule_at_minute?: number;
  next_run_at?: number | null;
  /** 关联的反推作业 ID（账本第二十轮）：非空时每次运行的结论回写该作业 LEDGER 的 LOG 段 */
  reverse_job_id?: string;
}

export type RunStatus = 'running' | 'success' | 'failed' | 'cancelled' | 'interrupted';
export type StepStatus = 'running' | 'success' | 'failed' | 'skipped' | 'reused' | 'interrupted';

export interface TaskRun {
  id: string;
  task_id: string;
  trigger_type: string;
  connection_id?: string | null;
  status: RunStatus;
  started_at: number;
  finished_at?: number | null;
  duration_ms?: number | null;
  error_summary: string;
  /** 续跑检查点（RunCheckpoint JSON）。空串 = 无。 */
  checkpoint_json?: string;
  /** 本 run 续跑自哪个源 run（血缘）。 */
  resumed_from?: string | null;
}

export interface TaskRunStep {
  id: string;
  run_id: string;
  step_index: number;
  step_id: string;
  step_type: string;
  command_rendered: string;
  status: StepStatus;
  exit_code?: number | null;
  stdout: string;
  stderr: string;
  assertion_passed?: boolean | null;
  attempt: number;
  duration_ms: number;
  /** 本步骤抽出的具名产物（{name → value} JSON 串）。 */
  outputs_json?: string;
}

export interface TaskRunDetail {
  run: TaskRun;
  steps: TaskRunStep[];
}

export interface TaskRunStats {
  totalRuns: number;
  successRuns: number;
  failedRuns: number;
  cancelledRuns: number;
  avgDurationMs: number;
  last7Days: TaskRunDailyStat[];
}

export interface TaskRunDailyStat {
  date: string;
  total: number;
  success: number;
  failed: number;
}