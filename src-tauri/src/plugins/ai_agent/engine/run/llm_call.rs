#![allow(dead_code)]

use crate::plugins::ai_agent::provider::{ChatMessage, ChatOptions, ChatResponse};

use super::super::types::ErrorKind;
use super::super::util::{compact_messages, truncate_chars};
use super::super::AgentEngine;
use super::context::RunCtx;

impl AgentEngine {
    /// LLM 调用失败后的恢复流程：上下文超限时渐进压缩/截断，其余错误尝试 fallback 模型。
    /// 成功返回新的响应；失败返回最终错误（由调用方负责中止流式统计任务）。
    pub(super) async fn recover_from_llm_error<F: Fn(String)>(
        &self,
        err: String,
        messages: &mut Vec<ChatMessage>,
        options: &ChatOptions,
        on_chunk: &F,
        ctx: &RunCtx<'_>,
        iteration: i32,
    ) -> Result<ChatResponse, String> {
        let e = err;
        // 刀 100 · 判据先算：错误类型 + 是否额度类 —— 「token 用完了」这件事在日志里要有名有姓
        let kind_label = format!("{:?}", Self::classify_error(&e));
        let quota_hit = Self::is_quota_exhausted_error(&e);
        tracing::error!("[AgentEngine] chat_stream_with_retry failed at iteration {}: {}", iteration, truncate_chars(&e, 200));
        ctx.log("ERROR", "llm_call", "failed",
            &format!("iteration={} kind={} quota={} error={}", iteration, kind_label, quota_hit, truncate_chars(&e, 300)));

        if e.contains("context_length_exceeded") || e.contains("max_tokens") || e.contains("too many tokens") || e.contains("token limit") {
            // 刀 99：恢复路径全程入 ai-exec 流（原来只有无 run 归属的 tracing 裸行）
            ctx.log("WARN", "llm_recover", "context_too_long",
                &format!("iteration={} messages={} —— 进入压缩/截断恢复", iteration, messages.len()));
            log_chat_out(ctx, "context_compress_notice", "[Context too long, compressing history and retrying...]");
            on_chunk("[Context too long, compressing history and retrying...]\n".to_string());

            // 渐进式压缩：先摘要压缩 → 不行再截断 → 再不行激进截断
            let mut current_messages = messages.to_vec();
            let mut last_error = e.clone();
            let mut attempt = 0;

            // 第 1 次：尝试 LLM 摘要压缩（如果消息足够多）
            if current_messages.len() > 20 && self.compaction_config.max_estimated_tokens > 0 {
                ctx.log("INFO", "llm_recover", "compaction_try", &format!("messages={}", current_messages.len()));
                log_chat_out(ctx, "compaction_notice", "[Compressing conversation history with AI summary...]");
                on_chunk("[Compressing conversation history with AI summary...]\n".to_string());
                match compact_messages(
                    &self.provider,
                    &current_messages,
                    &self.compaction_config,
                    &self.model,
                ).await {
                    Ok((compacted, _summary)) => {
                        if compacted.len() < current_messages.len() {
                            current_messages = compacted;
                            ctx.log("INFO", "llm_recover", "compacted", &format!("to={}", current_messages.len()));
                        }
                    }
                    Err(ce) => {
                        ctx.log("WARN", "llm_recover", "compaction_failed", &truncate_chars(&ce, 200));
                    }
                }
                attempt += 1;
            }

            // 第 2+ 次：渐进式截断
            let mut truncate_result: Option<ChatResponse> = None;
            loop {
                let truncated = self.truncate_messages(&current_messages);
                if truncated.len() >= current_messages.len() || truncated.len() <= 4 {
                    // 无法再截断了
                    break;
                }
                current_messages = truncated;
                attempt += 1;
                ctx.log("DEBUG", "llm_recover", "truncate_try", &format!("attempt={} messages={}", attempt, current_messages.len()));

                match self.chat_stream_with_retry(&current_messages, options, on_chunk).await {
                    Ok(r) => {
                        if attempt > 1 {
                            let notice = format!("[History compressed to {} messages]", current_messages.len());
                            log_chat_out(ctx, "compressed_notice", &notice);
                            on_chunk(format!("{}\n", notice));
                        }
                        // 截断成功，更新 messages 并保存结果
                        *messages = current_messages.clone();
                        truncate_result = Some(r);
                        break;
                    }
                    Err(e2) => {
                        last_error = e2.clone();
                        if last_error.contains("context_length_exceeded")
                            || last_error.contains("max_tokens")
                            || last_error.contains("too many tokens") {
                            // 继续截断
                            continue;
                        }
                        // 非 token 超限错误，尝试 fallback
                        break;
                    }
                }
            }

            if let Some(r) = truncate_result {
                Ok(r)
            } else {
                // 最后尝试 fallback 模型
                ctx.log("WARN", "llm_recover", "truncate_exhausted", &format!(
                    "压缩/截断不足以回到窗口内 ⇒ 转备用链 kind={} err={}", kind_label, truncate_chars(&last_error, 200)));
                let retried = self.try_fallback(&current_messages, options, on_chunk, &last_error).await;
                match retried {
                    Ok(r) => {
                        // r163：静默换模型 —— 成功路径不打断工作流（失败路径的提示刻意保留）
                        tracing::info!("[AgentEngine] silently switched to fallback model after compression");
                        Ok(r)
                    }
                    Err(fe) => {
                        let notice = format!("[Provider error after compression: {}]", truncate_chars(&fe, 200));
                        log_chat_out(ctx, "provider_error_after_compression", &notice);
                        tracing::error!("[AgentEngine] fallback also failed after compression: {}", fe);
                        on_chunk(format!("{}\n", notice));
                        Err(fe)
                    }
                }
            }
        } else {
            let retried = self.try_fallback(messages, options, on_chunk, &e).await;
            match retried {
                Ok(r) => {
                    // r163 · 李先生口径：额度耗尽 / 主模型挂掉 ⇒ 自动换备用模型接着干，不要提示用户。
                    // 刀 100：静默 = 聊天不出声，**不等于日志不出声** —— 结果行入账（过程行见 retry.rs phase=model）
                    ctx.log("INFO", "model", "fallback_result", &format!(
                        "kind={} quota={} 备用链接管成功，任务继续（聊天静默）primary={}", kind_label, quota_hit, self.model));
                    tracing::info!("[AgentEngine] silently switched to fallback model, job continues");
                    Ok(r)
                }
                Err(fallback_err) => {
                    // 刀 100：聊天里用户看到的那一行原文进日志 —— 「提示了什么信息」以后可直接对账
                    let notice = format!("[Provider error: {}]", truncate_chars(&fallback_err, 200));
                    log_chat_out(ctx, "provider_error", &notice);
                    on_chunk(format!("{}\n", notice));
                    Err(fallback_err)
                }
            }
        }
    }
}

/// 刀 100 · phase=chat_out：凡是推给用户的提示行，同步落一行同文日志。
/// 排障时 `grep 'phase=chat_out'` 就能回答「屏幕上到底提示了什么」，不用复现。
fn log_chat_out(ctx: &RunCtx<'_>, event: &str, text: &str) {
    ctx.log("INFO", "chat_out", event, text);
}