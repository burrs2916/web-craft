//! 刀 77b：运行中上下文压缩（超限 ⇒ 摘要 + 安全修剪 + 落库）。
//!
//! 背景（r131 抓出的死链）：`estimate_context_usage` 一直在算，但没有任何动作消费它；
//! `system_compaction` 的落库分支与 `[Previous Conversation Summary]` 的注入分支两头都在，
//! 生成端不存在 —— 长反推会话换小窗口模型接管时，历史无界重放就是 provider 400。
//! 本模块把中间段接上，三原则：
//! 1. **配对优先**：修剪边界由 `plan_compaction` 纯函数裁决，孤儿 tool 结果零容忍；
//! 2. **失败不截肢**：压缩 LLM 调用失败 ⇒ 本轮放弃修剪（宁撞超限的显式失败，不带坏上下文继续）；
//! 3. **只压运行内存 + 摘要落会话**：`ai_messages` 全量历史不动（用户看的对话流不缩水），
//!    压缩只影响后续轮重放的 `compaction_summary` 注入 —— 这正是"换模型衔接不断"的载体。

use crate::plugins::ai_agent::provider::{ChatMessage, ChatOptions};

use super::super::types::PersistMessage;
use super::super::util::{estimate_messages_tokens, plan_compaction, render_transcript};
use super::super::AgentEngine;

/// 使用率达到该值 ⇒ 触发压缩（窗口已知时）。
const COMPACT_USAGE_RATIO: f64 = 0.75;
/// 喂给压缩器的对话摘录字符预算（防摘要请求自身撑爆）。
const TRANSCRIPT_CHAR_BUDGET: usize = 24_000;

impl AgentEngine {
    /// 超限 ⇒ 摘要被摘段、修剪运行内存、`system_compaction` 落库。budget 由调用方持有
    /// （单轮运行上限），防每个 iteration 反复打压缩 LLM。
    pub(super) async fn maybe_compact_context(
        &self,
        messages: &mut Vec<ChatMessage>,
        carried_summary: &mut String,
        budget: &mut u32,
    ) {
        if *budget == 0 {
            return;
        }
        let over_limit = match self.estimate_context_usage(messages) {
            Some(u) => u.usage_ratio >= COMPACT_USAGE_RATIO,
            // 窗口未知（老数据 context_window=0）也要有护栏：按估算 token 上限兜底。
            None => estimate_messages_tokens(messages) >= self.compaction_config.max_estimated_tokens,
        };
        if !over_limit {
            return;
        }
        let Some((ds, de)) = plan_compaction(messages, self.compaction_config.preserve_recent) else {
            // 摘不出安全段（太短 / 边界全是 tool 结果）⇒ 本运行不再尝试（同形态重试无意义）。
            *budget = 0;
            return;
        };
        let dropped: Vec<ChatMessage> = messages[ds..de].to_vec();
        let transcript = render_transcript(&dropped, TRANSCRIPT_CHAR_BUDGET);
        let prompt = vec![
            ChatMessage {
                role: "system".into(),
                content: "你是会话压缩器。把对话摘录合并进续作笔记，供下一个模型接着干活。必须保留：                          任务总目标与验收口径；已完成步骤与关键结论；当前进行到哪（场景/文件/组件）；                          待办清单；所有关键路径、ID、命名约定。用对话同语言，600 字以内，直接输出笔记正文。"
                    .into(),
                reasoning_content: None,
                tool_calls: None,
                tool_call_id: None,
                images: None,
            },
            ChatMessage {
                role: "user".into(),
                content: format!(
                    "已有续作笔记：\n{}\n\n需要合并的对话摘录：\n{}",
                    if carried_summary.is_empty() { "（无）" } else { carried_summary.as_str() },
                    transcript
                ),
                reasoning_content: None,
                tool_calls: None,
                tool_call_id: None,
                images: None,
            },
        ];
        let options = ChatOptions {
            model: self.model.clone(),
            temperature: 0.2,
            max_tokens: 1024,
            ..Default::default()
        };
        let summary = match self.provider.chat(&prompt, &options).await {
            Ok(r) => r.content.unwrap_or_default().trim().to_string(),
            Err(e) => {
                // 原则 2：失败不截肢 —— 历史原样保留，扣一次预算，本运行不重试。
                tracing::warn!("[AgentEngine] compaction summary failed, history left intact: {}", e);
                *budget = budget.saturating_sub(1);
                return;
            }
        };
        let summary = if summary.is_empty() { "（本轮压缩未产出笔记，旧笔记原样保留）".to_string() } else { summary };
        *carried_summary = summary.clone();
        let summary_msg = ChatMessage {
            role: "system".into(),
            content: format!("[已压缩对话历史 · 续作笔记]\n{}", summary),
            reasoning_content: None,
            tool_calls: None,
            tool_call_id: None,
            images: None,
        };
        messages.splice(ds..de, vec![summary_msg]);
        *budget = budget.saturating_sub(1);
        // 既有落库分支：persist.rs 见 role=="system_compaction" ⇒ update_compaction_summary。
        if let Some(ref persister) = self.message_persister {
            persister(PersistMessage {
                role: "system_compaction".into(),
                content: summary,
                tool_calls: None,
                tool_call_id: None,
                is_error: false,
            });
        }
        tracing::info!(
            "[AgentEngine] context compacted: dropped {} messages, summary_chars={}",
            dropped.len(),
            carried_summary.chars().count()
        );
    }
}
