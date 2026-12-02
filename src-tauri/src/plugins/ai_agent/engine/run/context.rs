#![allow(dead_code)]

use crate::infra::logging::debug_log;

/// run() 的结构化日志上下文。
///
/// 刀 99 口径翻转（李先生点名）：**所有 agent 全量落盘**，不再只放 env-ops 一路。
/// 旧口径「其余 agent 保持静默，避免日志噪音」牺牲的是出问题时唯一的反馈通道 ——
/// AI 助手/工作台一旦行为异常，debug.log 里只有 canvas_ops 零星几行，全链路（每轮
/// LLM、重试、换模、工具）全靠猜。量由 `clamp`/`one_line` 与启动截断兜着，
/// 不因怕吵砍通道。
/// env-fix / ops-assistant / srv-env-setup 三路**保持 env-ops 原 scope 不变**
/// ——既有排查文档与 grep 习惯不破坏。
pub(super) struct RunCtx<'a> {
    pub(super) run_id: &'a str,
    pub(super) is_env_ops: bool,
}

impl<'a> RunCtx<'a> {
    pub(super) fn new(run_id: &'a str, is_env_ops: bool) -> Self {
        Self { run_id, is_env_ops }
    }

    pub(super) fn log(&self, level: &str, phase: &str, event: &str, detail: &str) {
        if self.is_env_ops {
            debug_log::env_ops(level, self.run_id, phase, event, detail);
        } else {
            debug_log::ai_exec(level, self.run_id, phase, event, detail);
        }
    }
}
