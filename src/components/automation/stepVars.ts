// TaskEditor 拆分：步骤间数据流（inputs/outputs）的纯函数层（账本 §7.1 P5-2 的 UI 配套，无 JSX）。
//
// 与 Rust 契约（core/automation.rs + automation_service/vars.rs）严格对齐：
// - 变量键统一为 `{step_id}.{name}`；成功步骤自动注入内置键 stdout / stderr / exit_code，
//   具名 outputs 在其上叠加；
// - inputs.as_name 提供别名（把 `{from_step}.{key}` 复制为 `{{别名}}`）；
// - 渲染只作用 command / local_path / remote_path / http_url / http_body / http_headers 六字段；
// - trim 缺省 true、lenient 缺省 true（Rust serde default），UI 不暴露 trim（极少需要关）。
import type { OutputSourceValue, StepInput, StepOutput, TaskStep } from '../../proto/automation';

/** 产物抽取的四类通道（与 Rust OutputSource snake_case 对齐）。 */
export const OUTPUT_SOURCES: OutputSourceValue[] = ['stdout', 'stderr', 'exit_code', 'json'];

/** 成功后自动注入的内置键（不可被具名产物占用，占用会造成遮蔽歧义）。 */
export const BUILTIN_OUTPUT_KEYS: string[] = ['stdout', 'stderr', 'exit_code'];

/** UI 编辑态草稿：字符串域直绑输入框，保存时归一化为 wire 结构。 */
export interface OutputDraft {
  name: string;
  type: OutputSourceValue;
  path: string;
  lenient: boolean;
}
export interface InputDraft {
  fromStep: string;
  key: string;
  asName: string;
}

export function emptyOutputDraft(): OutputDraft {
  return { name: '', type: 'stdout', path: '', lenient: true };
}
export function emptyInputDraft(): InputDraft {
  return { fromStep: '', key: 'stdout', asName: '' };
}

/** 变量名安全判定：非空且不含空白 / `.` / `{` / `}`（`.` 会破坏 `{step_id}.{name}` 键约定）。 */
export function isSafeVarToken(name: string): boolean {
  const n = name.trim();
  return n.length > 0 && !/[\s.{}]/.test(n);
}

/** 草稿 → wire。空名条目丢弃（UI 校验已拦，此处双保险）。 */
export function toWireOutput(d: OutputDraft): StepOutput | null {
  const name = d.name.trim();
  if (!name) return null;
  const out: StepOutput = { name, type: d.type, lenient: d.lenient };
  if (d.type === 'json') {
    const p = d.path.trim();
    if (p) out.path = p;
  }
  return out;
}

export function toWireOutputs(drafts: OutputDraft[]): StepOutput[] {
  return drafts.map(toWireOutput).filter((o): o is StepOutput => o !== null);
}

export function toWireInput(d: InputDraft): StepInput | null {
  const fromStep = d.fromStep.trim();
  const key = d.key.trim();
  if (!fromStep || !key) return null;
  const input: StepInput = { fromStep, key };
  const alias = d.asName.trim();
  if (alias) input.asName = alias;
  return input;
}

export function toWireInputs(drafts: InputDraft[]): StepInput[] {
  return drafts.map(toWireInput).filter((i): i is StepInput => i !== null);
}

/**
 * 校验步骤数据流草稿，返回 automation locale 的报错 key（editor.*）或 null。
 * 只拦会造成变量体系损坏的问题：空/非法/占用内置键/重名的产物，缺来源/缺键/非法别名的输入，
 * 以及引用了不存在步骤的悬空输入（重排/删除后的残值——落库前必须清）。
 */
export function validateStepVars(
  outputs: OutputDraft[],
  inputs: InputDraft[],
  priorStepIds: string[],
): string | null {
  const seen = new Set<string>();
  for (const o of outputs) {
    const name = o.name.trim();
    if (!name) return 'editor.requireOutputName';
    if (!isSafeVarToken(name)) return 'editor.badOutputName';
    if (BUILTIN_OUTPUT_KEYS.includes(name)) return 'editor.reservedOutputName';
    const lower = name.toLowerCase();
    if (seen.has(lower)) return 'editor.dupOutputName';
    seen.add(lower);
  }
  const prior = new Set(priorStepIds);
  for (const i of inputs) {
    const fromStep = i.fromStep.trim();
    if (!fromStep) return 'editor.requireInputFrom';
    if (!i.key.trim()) return 'editor.requireInputKey';
    if (i.asName.trim() && !isSafeVarToken(i.asName)) return 'editor.badInputAlias';
    if (!prior.has(fromStep)) return 'editor.inputFromUnknown';
  }
  return null;
}

/** 上游可引用变量（内置 + 具名产物），驱动提示 chip 列表。 */
export interface UpstreamVar {
  stepId: string;
  stepName: string;
  key: string;
  /** 完整引用（含双花括号），点击复制进命令的即此值。 */
  token: string;
  builtin: boolean;
}

export function upstreamVars(priorSteps: TaskStep[]): UpstreamVar[] {
  const vars: UpstreamVar[] = [];
  for (const s of priorSteps) {
    for (const k of BUILTIN_OUTPUT_KEYS) {
      vars.push({ stepId: s.id, stepName: s.name, key: k, token: `{{${s.id}.${k}}}`, builtin: true });
    }
    for (const o of s.outputs ?? []) {
      const name = o.name?.trim();
      if (!name) continue;
      vars.push({ stepId: s.id, stepName: s.name, key: name, token: `{{${s.id}.${name}}}`, builtin: false });
    }
  }
  return vars;
}

/** 输入引用的候选键：内置三件 + 所选上游步骤的具名产物。 */
export function inputKeyOptions(step: TaskStep | undefined): string[] {
  const keys = [...BUILTIN_OUTPUT_KEYS];
  for (const o of step?.outputs ?? []) {
    const name = o.name?.trim();
    if (name && !keys.includes(name)) keys.push(name);
  }
  return keys;
}
