// TaskEditor 拆分：跨主编辑器与 StepEditor 共用的纯常量 / 类型 / 工厂函数（无 JSX）。
import i18n from "../../core/i18n";
import type { StepConditionValue, StepTypeValue, TaskStep } from '../../proto/automation';

export const STEP_TYPES: StepTypeValue[] = ['remote_exec', 'local_shell', 'sftp_transfer', 'delay', 'local_build', 'deploy', 'http', 'agent_task'];
export const CONDITIONS: (StepConditionValue | '')[] = ['', 'on_success', 'on_fail', 'always'];

export interface StepLike {
  name: string;
  type: StepTypeValue;
  condition?: StepConditionValue | '' | null;
  command?: string | null;
  localPath?: string | null;
  remotePath?: string | null;
  direction?: string | null;
  seconds?: number | null;
  siteId?: string | null;
  agentId?: string | null;
  httpUrl?: string | null;
  httpMethod?: string | null;
  httpBody?: string | null;
  httpHeaders?: string | null;
  expectStatusCode?: number | null;
}

export function newStepId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `step_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function newStep(type: StepTypeValue): TaskStep {
  return {
    id: newStepId(),
    name: typeToDefaultName(type),
    type,
    continueOnFail: false,
  };
}

export function typeToDefaultName(type: StepTypeValue): string {
  switch (type) {
    case 'remote_exec':
      return i18n.t("components:taskEditorShared.s_1");
    case 'local_shell':
      return i18n.t("components:taskEditorShared.s_2");
    case 'sftp_transfer':
      return i18n.t("components:taskEditorShared.s_3");
    case 'delay':
      return i18n.t("components:taskEditorShared.s_4");
    case 'local_build':
      return i18n.t("components:taskEditorShared.s_5");
    case 'deploy':
      return i18n.t("components:taskEditorShared.s_6");
    case 'agent_task':
      return i18n.t("components:taskEditorShared.s_7");
    default:
      return i18n.t("components:taskEditorShared.s_8");
  }
}
