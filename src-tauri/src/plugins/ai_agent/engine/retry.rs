#![allow(dead_code)]

use std::sync::Arc;

use super::AgentEngine;

use crate::infra::logging::debug_log;

use super::types::{ChainSlot, ErrorKind};
use super::util::{estimate_messages_tokens, MAX_PROVIDER_RETRIES, PROVIDER_RETRY_BASE_DELAY_MS, truncate_chars};

impl AgentEngine {
    /// 刀 98：**按序逐枚**试备用链（无上限）。r163 的"静默换模型继续跑"口径原样保留 ——
    /// 换成功不惊动用户；全链打穿才由上层把最后一个错误 surface。
    /// 健康落账（同一步顺路做，失败不拦路）：
    /// - 进入本函数 = 当前模型撞死且错误"值得换模型" ⇒ 记 `unreachable`；
    ///   （参数型 400 在 `is_fallback_eligible` 就被挡住，**不会**误标 —— 有反向锁）
    /// - 某枚成功 ⇒ 清账 `ok`（恢复可见）；某枚也死 ⇒ 记它 `unreachable`，继续下一枚。
    pub(super) async fn try_fallback(
        &self,
        messages: &[crate::plugins::ai_agent::provider::ChatMessage],
        options: &crate::plugins::ai_agent::provider::ChatOptions,
        on_chunk: &impl Fn(String),
        original_error: &str,
    ) -> Result<crate::plugins::ai_agent::provider::ChatResponse, String> {
        // 判断是否可以 fallback
        if !Self::is_fallback_eligible(original_error) {
            // 刀 100：不换模也要说清"为什么不换"—— 参数错(400)在这支原样上抛，
            // 日志必须留判据（kind + 是否额度类），否则排查只能对着沉默猜。
            self.trace("WARN", "not_eligible", &format!(
                "kind={} quota={} err={}",
                format!("{:?}", Self::classify_error(original_error)),
                Self::is_quota_exhausted_error(original_error),
                truncate_chars(original_error, 200)
            ));
            return Err(original_error.to_string());
        }

        // 刀 100 · 李先生口径「token 用完了要提示什么、怎么切的，全都要在日志里」：
        // 额度/计费类 = 换模的扳机，扳机本身先记一行，原始回包全文进账
        let quota_hit = Self::is_quota_exhausted_error(original_error);
        if quota_hit {
            self.trace("WARN", "quota_exhausted", &format!(
                "model={} —— 额度/token 耗尽，进入备用链换模（聊天流按 r163 静默口径）",
                self.model
            ));
        }

        // 撞死即记账（链空不空都得记 —— 这正是"下次开工别再派给它"的依据）
        self.report_model_health(&self.model, "unreachable", original_error);
        // 刀 99 · 执行流归日志：谁死了、带的什么错误，第一行先落盘
        self.trace("ERROR", "primary_dead", &format!(
            "model={} quota={} chain_len={} err={}",
            self.model,
            quota_hit,
            self.fallback_chain.len(),
            truncate_chars(original_error, 180)
        ));

        let eligible: Vec<&ChainSlot> = self
            .fallback_chain
            .iter()
            .filter(|(_, m, _, _)| *m != self.model) // 同名枚 = 换给死人接班，跳过
            .collect();
        if eligible.len() != self.fallback_chain.len() {
            // 同名枚被剔 —— 不说不清"我配了 3 枚怎么只试 2 枚"
            self.trace("DEBUG", "chain_skip_same_name", &format!(
                "chain_len={} 有效候选={}（与主模型同名的枚不顶自己的班）",
                self.fallback_chain.len(), eligible.len()
            ));
        }
        // 刀 104（李先生点名：链上十几二十枚，额度烧完的死枚不许再陪跑）：
        // 有健康枚 ⇒ 只派健康枚，死枚跳过并留名册账；全死 ⇒ 整链探测（宁试不误判，活了清账）。
        let dead: Vec<&str> = eligible.iter().filter(|sl| !sl.2).map(|sl| sl.1.as_str()).collect();
        let mut candidates: Vec<&ChainSlot> =
            match Self::healthy_candidates(&eligible.iter().map(|sl| sl.2).collect::<Vec<bool>>()) {
                Some(idxs) => {
                    if !dead.is_empty() {
                        self.trace("INFO", "chain_skip_unreachable", &format!(
                            "跳过 {} 枚不可达备用（不占重试预算）：{}",
                            dead.len(), dead.join(",")
                        ));
                    }
                    idxs.iter().map(|&i| eligible[i]).collect()
                }
                None => {
                    if !dead.is_empty() {
                        self.trace("WARN", "chain_all_dead_probe", &format!(
                            "链上 {} 枚全部标不可达 ⇒ 整链探测（健康账可能误判/已恢复，成功即清账）",
                            dead.len()
                        ));
                    }
                    eligible.clone()
                }
            };
        if candidates.is_empty() {
            self.trace("WARN", "chain_empty", &format!(
                "chain_len={} 无可用备用（未设备用链，或链上全与主模型同名）model={}",
                self.fallback_chain.len(), self.model
            ));
            return Err(original_error.to_string());
        }
        // 刀 58（李先生口径：「优先不使用 Ollama」）：远程模型全体优先，本地 ollama 枚
        // 稳定降序到名册末位 —— 不剔除（本地是唯一候选时仍是最后救济），只调出手顺。
        let ollama_cnt = candidates.iter().filter(|p| p.0.provider_type() == "ollama").count();
        if ollama_cnt > 0 && ollama_cnt < candidates.len() {
            candidates.sort_by_key(|p| if p.0.provider_type() == "ollama" { 1u8 } else { 0u8 });
            self.trace("INFO", "chain_prefer_remote", &format!(
                "Ollama 本地枚 {} 枚已降至名册末位（远程优先，本地只做全灭救济）", ollama_cnt
            ));
        }
        // 刀 108（李先生口径：「模型切换我还做了大量优化」——那就把最后一维补上）：
        // 接班不只看谁活着，还得**装得下这条会话**。换进一枚窗口更小的模型，下一步必然
        // context_length_exceeded ⇒ 再撞再换 ⇒ 用户看见"连换三枚还是不动"，账上是三笔冤枉预算。
        // 判据 = 引擎同一把估算尺 + 本轮请求的补全预算；**只降级不剔除**（全都不够时按原序照试）。
        let need_tokens = estimate_messages_tokens(messages) as i64 + i64::from(options.max_tokens);
        let order = Self::demote_small_window(
            &candidates.iter().map(|sl| sl.3).collect::<Vec<i64>>(), need_tokens);
        let identity: Vec<usize> = (0..candidates.len()).collect();
        if order != identity {
            let small: Vec<&str> = order.iter()
                .filter(|&&i| candidates[i].3 > 0 && candidates[i].3 < need_tokens)
                .map(|&i| candidates[i].1.as_str()).collect();
            candidates = order.iter().map(|&i| candidates[i]).collect();
            self.trace("INFO", "chain_demote_small_window", &format!(
                "需~{}tok（历史估算+补全预算）⇒ {} 枚窗口装不下，降到名册末位（不剔除，全都不够仍按序试）：{}",
                need_tokens, small.len(), small.join(",")));
        }
        // 刀 100：接班名册先报一行 —— 试的顺序、枚数在撞墙前就有账可对
        self.trace("INFO", "chain_ready", &format!(
            "{}",
            candidates.iter().enumerate()
                .map(|(i, sl)| format!("#{}={}{}{}", i + 1, sl.1,
                    if sl.2 { "" } else { "(dead)" },
                    if sl.3 > 0 { format!("/{}k", sl.3 / 1000) } else { "/win?".to_string() }))
                .collect::<Vec<_>>().join(" ")
        ));

        // 根据错误类型智能调整 fallback 参数（全链共用一份判据）
        let error_kind = Self::classify_error(original_error);
        let kind_label = format!("{error_kind:?}");
        let (fallback_max_tokens, fallback_temperature, base_retry_delay_ms) = match error_kind {
            ErrorKind::ContextLimit => {
                let reduced = (options.max_tokens * 2 / 5).max(256);
                let temp = (options.temperature * 0.7).max(0.1);
                // 刀 99：原 tracing::info 撤并入结构化行（token 缩窗这笔账也要带 run= 可查）
                self.trace("INFO", "params_adjust", &format!(
                    "kind=ContextLimit max_tokens {}→{} temperature {:.2}→{:.2}",
                    options.max_tokens, reduced, options.temperature, temp
                ));
                (reduced, temp, 0u64)
            }
            ErrorKind::RateLimit => {
                self.trace("INFO", "params_adjust", "kind=RateLimit 参数不动 备用枚重试底退避 2000ms");
                (options.max_tokens, options.temperature, 2000u64)
            }
            ErrorKind::ServerError => {
                let temp = (options.temperature * 0.9).max(0.1);
                self.trace("INFO", "params_adjust", &format!(
                    "kind=ServerError 参数不动 temperature {:.2}→{:.2} 底退避 1000ms",
                    options.temperature, temp
                ));
                (options.max_tokens, temp, 1000u64)
            }
            ErrorKind::NetworkError => {
                self.trace("INFO", "params_adjust", "kind=NetworkError 参数不动 底退避 500ms");
                (options.max_tokens, options.temperature, 500u64)
            }
            ErrorKind::Other => {
                self.trace("INFO", "params_adjust", "kind=Other 参数不动 底退避 500ms");
                (options.max_tokens, options.temperature, 500u64)
            }
        };

        let total = candidates.len();
        let mut failures: Vec<String> = Vec::new();
        for (idx, (fallback_provider, fallback_model, _fb_healthy, _fb_window)) in candidates.into_iter().enumerate() {
            // r163 · 李先生口径：静默换 —— 日志记，聊天流不打断。
            // 刀 99：原 tracing::warn 撤并入本行（同一事实一行账、带 run 可串联）。
            self.trace("INFO", "try", &format!(
                "#{} of {} model={} kind={}（顶替 {}）",
                idx + 1, total, fallback_model, kind_label, self.model
            ));

            let fallback_options = crate::plugins::ai_agent::provider::ChatOptions {
                model: fallback_model.clone(),
                temperature: fallback_temperature,
                max_tokens: fallback_max_tokens,
                tools: options.tools.clone(),
                supports_image: self.vision_enabled,
                ..Default::default()
            };

            // 每枚自带重试 + 指数退避（与旧单枚逻辑同款判据）
            let mut last_error = String::new();
            for attempt in 0..=MAX_PROVIDER_RETRIES {
                match self.chat_stream_collect_with_provider(fallback_provider, messages, &fallback_options, on_chunk).await {
                    Ok(r) => {
                        self.report_model_health(fallback_model, "ok", "");
                        self.trace("INFO", "switched", &format!(
                            "primary={} -> #{} model={}（任务继续，聊天流不打断见 r163）",
                            self.model, idx + 1, fallback_model
                        ));
                        // 刀 58（李先生口径：「切了哪个模型要立刻联动显示」）：r163 的"静默"
                        // 只指不打断聊天流，不等于界面继续挂着旧模型名谎报。换模事实推给 UI，
                        // 工作台头部/机器人图标旁/模型下拉据此实时联动。回调失败只丢显示，不碰运行。
                        if let Some(sink) = &self.model_switch_sink {
                            sink(self.model.clone(), fallback_model.clone(), truncate_chars(original_error, 300).to_string());
                        }
                        return Ok(r);
                    }
                    Err(e) => {
                        last_error = e.clone();
                        let is_retryable = Self::is_retryable_error(&e);
                        if !is_retryable || attempt >= MAX_PROVIDER_RETRIES {
                            break;
                        }
                        let wait_ms = base_retry_delay_ms * (1u64 << attempt.min(5));
                        // 刀 99：原 tracing::warn 撤并入结构化行 —— debug.log 同一事实只留一行，
                        // 且这行带 run=/phase=/evt= 可 grep 串联（tracing 裸行没这个能力）。
                        self.trace("WARN", "candidate_retry", &format!(
                            "#{} {} attempt {}/{} 退避 {}ms err={}",
                            idx + 1, fallback_model, attempt + 1, MAX_PROVIDER_RETRIES + 1, wait_ms, truncate_chars(&e, 100)
                        ));
                        tokio::time::sleep(std::time::Duration::from_millis(wait_ms)).await;
                    }
                }
            }
            // 这枚也死了：记账 + 记下死因，**继续下一枚**（旧实现到此就返错了）
            self.trace("WARN", "candidate_dead", &format!(
                "#{} {} 重试打穿仍失败 ⇒ 记不可达，继续下一枚 err={}",
                idx + 1, fallback_model, truncate_chars(&last_error, 140)
            ));
            self.report_model_health(fallback_model, "unreachable", &last_error);
            failures.push(format!("#{} {}: {}", idx + 1, fallback_model, truncate_chars(&last_error, 80)));
        }
        let final_err = format!(
            "All {} fallback model(s) failed (primary '{}'): [{}]",
            total,
            self.model,
            failures.join(" | ")
        );
        self.trace("ERROR", "chain_exhausted", &format!("tried={} | {}", total, truncate_chars(&final_err, 260)));
        Err(final_err)
    }

    /// 刀 104 · 接班候选裁决（纯函数，可单测）：输入 = 候选（已去同名）的健康位序列。
    /// 有任一健康 ⇒ `Some(健康枚下标)`（死枚不占接班位、不烧重试预算）；
    /// 全死或空 ⇒ `None` = 调用方整链探测 —— 健康账只是上次撞墙的照片，不是死刑判决书。
    fn healthy_candidates(health_flags: &[bool]) -> Option<Vec<usize>> {
        let ok: Vec<usize> = health_flags
            .iter()
            .enumerate()
            .filter(|(_, h)| **h)
            .map(|(i, _)| i)
            .collect();
        if ok.is_empty() {
            None
        } else {
            Some(ok)
        }
    }

    /// 刀 108 · 容量序裁决（纯函数，可单测）：输入 = 候选的上下文窗口序列（<=0 = 未知）。
    /// 返回**访问顺序的下标表**：装得下的保持原序在前，装不下的按原序垫后。
    /// 未知(<=0) 一律算"装得下" —— 没配窗口不等于不行，宁试不误杀（与全死探测同一口径）。
    fn demote_small_window(windows: &[i64], need_tokens: i64) -> Vec<usize> {
        let fits: Vec<usize> = windows.iter().enumerate()
            .filter(|(_, w)| **w <= 0 || **w >= need_tokens).map(|(i, _)| i).collect();
        let small: Vec<usize> = windows.iter().enumerate()
            .filter(|(_, w)| **w > 0 && **w < need_tokens).map(|(i, _)| i).collect();
        fits.into_iter().chain(small).collect()
    }

    /// 刀 98 · 健康落账出口；未装配就静默跳过（记账永远是配角，不许拦干活的路）。
    // 刀 110：提级 pub(super) —— `engine/run.rs` 也要用它落 `no_tools` 能力账（同一出口，不开第二条路）
    pub(super) fn report_model_health(&self, model: &str, status: &str, error: &str) {
        // 刀 99：状态更新本身就是执行流的一部分 —— 谁被标死、谁被救活，日志必须可见
        self.trace("INFO", "health_mark", &format!(
            "model={} status={} err={}",
            model, status, truncate_chars(error, 120)
        ));
        if let Some(sink) = &self.model_health_sink {
            sink(model.to_string(), status.to_string(), error.to_string());
        }
    }

    /// 刀 99 · 引擎侧执行流打点（换模 / 健康落账）。走 `ai-exec` scope 落 debug.log。
    /// 与 RunCtx.log 的区别：retry 在半路、拿不到 ctx，且这些事件在 fallback 链上产生，
    /// phase 固定 `model` 便于 `grep 'phase=model'` 把一次运行的换模故事整段拉出来。
    /// 记账性质、永不影响返回值；run_id 缺省空由 formatter 兜成 `-`。
    fn trace(&self, level: &str, event: &str, detail: &str) {
        debug_log::ai_exec(level, &self.run_id, "model", event, detail);
    }

    /// 额度/计费类错误（r163 · 李先生真机撞的 403 `insufficient_quota`：免费额度耗尽）。
    /// 判据刻意用文案关键词而非裸 "403"：403 也可能是鉴权/权限问题（那类换模型同样值得试），
    /// 但把 "403" 当子串会误伤响应体里的随机 id —— 本仓 `classify_error` 已有同型风险，不再扩大它。
    /// 它**不进** `is_retryable_error`：主模型额度已尽，同模型重试三次只是白等 ⇒ 直接进 fallback。
    // 刀 100：提级 pub(super) —— llm_call.rs 恢复路径要用同一把尺给 failed 行标 kind/quota
    pub(super) fn is_quota_exhausted_error(error: &str) -> bool {
        let lower = error.to_lowercase();
        lower.contains("insufficient_quota")
            || lower.contains("free quota")
            || lower.contains("quota exhausted")
            || lower.contains("exceeded your current quota")
            || lower.contains("use free tier only")
            || lower.contains("add funds")
            || lower.contains("insufficient balance")
            || lower.contains("余额不足")
            || lower.contains("额度不足")
    }

    /// 判断错误是否可以触发 fallback
    fn is_fallback_eligible(error: &str) -> bool {
        // 服务端错误
        // r163：额度耗尽（403 insufficient_quota / free tier）也自动换备用模型，不惊动用户
        if Self::is_quota_exhausted_error(error) {
            return true;
        }
        error.contains("429") || error.contains("500") || error.contains("502")
        || error.contains("503") || error.contains("504")
        // 上下文超限
        || error.contains("context_length_exceeded") || error.contains("max_tokens")
        || error.contains("too many tokens") || error.contains("token limit")
        // 网络问题
        || error.contains("timeout") || error.contains("connection")
        || error.contains("network") || error.contains("dns")
        // 速率限制
        || error.contains("rate limit") || error.contains("rate_limit")
        || error.contains("too many requests")
    }

    /// 错误类型分类，用于智能调节参数和重试策略
    pub(super) fn classify_error(error: &str) -> ErrorKind {
        let lower = error.to_lowercase();
        if lower.contains("context_length_exceeded")
            || lower.contains("max_tokens")
            || lower.contains("too many tokens")
            || lower.contains("token limit")
            || lower.contains("context length")
        {
            ErrorKind::ContextLimit
        } else if lower.contains("rate limit")
            || lower.contains("rate_limit")
            || lower.contains("too many requests")
            || lower.contains("429")
        {
            ErrorKind::RateLimit
        } else if lower.contains("500")
            || lower.contains("502")
            || lower.contains("503")
            || lower.contains("504")
            || lower.contains("server error")
            || lower.contains("internal error")
        {
            ErrorKind::ServerError
        } else if lower.contains("timeout")
            || lower.contains("connection")
            || lower.contains("network")
            || lower.contains("dns")
            || lower.contains("econnrefused")
            || lower.contains("econnreset")
            || lower.contains("broken pipe")
        {
            ErrorKind::NetworkError
        } else {
            ErrorKind::Other
        }
    }

    /// 判断错误是否可以重试（同模型重试）
    /// 只有服务端临时性错误才可重试：
    /// - 429 / rate limit（速率限制）
    /// - 500 / 502 / 503（服务端临时故障）
    /// 以下错误不可重试：
    /// - 模型加载超时（stream timeout / no data received）— 重试没有意义
    /// - 普通 timeout / connection 错误 — 本地模型连接错误通常是服务没启动
    fn is_retryable_error(error: &str) -> bool {
        let lower = error.to_lowercase();

        // 模型加载超时绝对不可重试（重试只会让用户等待更久）
        if lower.contains("stream timeout")
            || lower.contains("no data received within")
            || lower.contains("模型加载超时")
        {
            return false;
        }

        // 服务端临时性错误可以重试
        lower.contains("429")
            || lower.contains("500")
            || lower.contains("502")
            || lower.contains("503")
            || lower.contains("rate limit")
            || lower.contains("rate_limit")
            || lower.contains("too many requests")
            || lower.contains("service unavailable")
            || lower.contains("bad gateway")
    }


    pub(super) async fn chat_stream_with_retry(
        &self,
        messages: &[crate::plugins::ai_agent::provider::ChatMessage],
        options: &crate::plugins::ai_agent::provider::ChatOptions,
        on_chunk: &impl Fn(String),
    ) -> Result<crate::plugins::ai_agent::provider::ChatResponse, String> {
        // 防御性清理：移除函数名为空的 tool_calls，避免 API 400 错误。
        // 部分模型（如 DeepSeek 流式）可能生成不完整的 tool_call，持久化后下一轮请求会触发：
        //   messages[N].tool_calls[0].function missing required field "name"
        let mut sanitized_msgs = messages.to_vec();
        let removed = Self::sanitize_messages(&mut sanitized_msgs);
        if removed > 0 {
            tracing::warn!(
                "[AgentEngine] sanitized {} invalid tool_call(s) with empty function.name before API call",
                removed
            );
        }

        let mut last_error = String::new();
        for attempt in 0..=MAX_PROVIDER_RETRIES {
            match self.chat_stream_collect(&sanitized_msgs, options, on_chunk).await {
                Ok(r) => return Ok(r),
                Err(e) => {
                    last_error = e.clone();
                    let is_retryable = Self::is_retryable_error(&e);
                    if !is_retryable || attempt >= MAX_PROVIDER_RETRIES {
                        return Err(last_error);
                    }
                    let delay = PROVIDER_RETRY_BASE_DELAY_MS * 2u64.pow(attempt as u32);
                    // 刀 100：主模型同模型重试此前只推聊天串、日志零行 —— 补成对等账
                    // （刀 99 口径：一个事实一行；聊天串照推，日志带 run= 同步行）
                    self.trace("WARN", "model_retry", &format!(
                        "model={} attempt {}/{} 退避 {}ms err={}",
                        options.model, attempt + 1, MAX_PROVIDER_RETRIES, delay, truncate_chars(&e, 120)
                    ));
                    on_chunk(format!("[Provider error, retrying in {}ms (attempt {}/{})]\n", delay, attempt + 1, MAX_PROVIDER_RETRIES));
                    tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                }
            }
        }
        Err(last_error)
    }

    async fn chat_stream_collect(
        &self,
        messages: &[crate::plugins::ai_agent::provider::ChatMessage],
        options: &crate::plugins::ai_agent::provider::ChatOptions,
        on_chunk: &impl Fn(String),
    ) -> Result<crate::plugins::ai_agent::provider::ChatResponse, String> {
        self.chat_stream_collect_with_provider(&self.provider, messages, options, on_chunk).await
    }

    async fn chat_stream_collect_with_provider(
        &self,
        provider: &Arc<dyn crate::plugins::ai_agent::provider::LlmProvider>,
        messages: &[crate::plugins::ai_agent::provider::ChatMessage],
        options: &crate::plugins::ai_agent::provider::ChatOptions,
        on_chunk: &impl Fn(String),
    ) -> Result<crate::plugins::ai_agent::provider::ChatResponse, String> {
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<String>();
        let tx_clone = tx.clone();
        let on_chunk_forwarder: Arc<dyn Fn(crate::plugins::ai_agent::provider::ChatChunk) + Send + Sync> = Arc::new(move |chunk: crate::plugins::ai_agent::provider::ChatChunk| {
            // 转发文本内容增量（无前缀，保持向后兼容）
            if let Some(content) = &chunk.content {
                if !content.is_empty() {
                    let _ = tx.send(content.clone());
                }
            }
            // 转发工具调用增量（\x02 前缀 + JSON）
            if let Some(tool_calls) = &chunk.tool_calls {
                if !tool_calls.is_empty() {
                    if let Ok(json) = serde_json::to_string(tool_calls) {
                        let _ = tx.send(format!("\x02{}", json));
                    }
                }
            }
            // 转发思考过程增量（\x04 前缀 + 文本）
            if let Some(reasoning) = &chunk.reasoning_content {
                if !reasoning.is_empty() {
                    let _ = tx.send(format!("\x04{}", reasoning));
                }
            }
            // 转发完成原因（\x03 前缀 + reason）
            if let Some(finish_reason) = &chunk.finish_reason {
                let _ = tx.send(format!("\x03{}", finish_reason));
            }
        });

        let provider_clone = provider.clone();
        let messages_clone = messages.to_vec();
        let options_clone = options.clone();
        let model_name = options.model.clone();

        let mut handle = tokio::spawn(async move {
            let result = provider_clone.chat_stream_realtime(&messages_clone, &options_clone, on_chunk_forwarder).await;
            // 显式 drop tx_clone，确保接收端能及时感知流结束
            // （on_chunk_forwarder 内部的 tx 也会在此时随 Arc 一起 drop）
            drop(tx_clone);
            result
        });

        let mut chunk_count: u64 = 0;
        let mut last_chunk_time = std::time::Instant::now();

        loop {
            tokio::select! {
                // 正常接收流式数据
                maybe_chunk = rx.recv() => {
                    match maybe_chunk {
                        Some(content) => {
                            on_chunk(content);
                            chunk_count += 1;
                            last_chunk_time = std::time::Instant::now();
                        }
                        None => {
                            // Channel 已关闭，流结束
                            tracing::debug!("[chat_stream] channel closed, total chunks={}, model={}", chunk_count, model_name);
                            break;
                        }
                    }
                }
                // 检查后台任务是否已完成（处理异常提前退出的情况）
                join_result = &mut handle => {
                    match join_result {
                        Ok(Ok(response)) => {
                            tracing::debug!("[chat_stream] task finished early, content_len={}, model={}",
                                response.content.as_ref().map(|c| c.len()).unwrap_or(0), model_name);
                            // 任务已完成，继续 drain channel 中剩余的 chunk
                            while let Some(content) = rx.recv().await {
                                on_chunk(content);
                                chunk_count += 1;
                            }
                            return Ok(response);
                        }
                        Ok(Err(e)) => {
                            tracing::error!("[chat_stream] task failed: {}, model={}, chunks_received={}", e, model_name, chunk_count);
                            // 即使出错，也把已收到的 chunk 传递出去
                            while let Some(content) = rx.recv().await {
                                on_chunk(content);
                                chunk_count += 1;
                            }
                            return Err(e);
                        }
                        Err(join_err) => {
                            tracing::error!("[chat_stream] task panicked/aborted: {}, model={}, chunks_received={}", join_err, model_name, chunk_count);
                            // 同样 drain 剩余 chunk
                            while let Ok(content) = rx.try_recv() {
                                on_chunk(content);
                                chunk_count += 1;
                            }
                            return Err(format!("Stream task crashed: {}", join_err));
                        }
                    }
                }
                // 空闲超时保护：如果长时间没有收到 chunk，检查任务是否还活着
                // 这个超时只作为兜底，provider 内部已有更精细的超时控制
                _ = tokio::time::sleep(std::time::Duration::from_secs(600)) => {
                    let elapsed = last_chunk_time.elapsed();
                    if elapsed.as_secs() > 600 && chunk_count == 0 {
                        tracing::error!("[chat_stream] no data received for 600s, aborting. model={}", model_name);
                        handle.abort();
                        return Err(format!(
                            "Stream timeout: no data received within 600s. Model={} may be unresponsive.",
                            model_name
                        ));
                    }
                }
            }
        }

        // Channel 正常关闭，等待任务返回最终结果
        match handle.await {
            Ok(Ok(response)) => {
                tracing::info!("[chat_stream] completed successfully, total_chunks={}, content_len={}, model={}",
                    chunk_count, response.content.as_ref().map(|c| c.len()).unwrap_or(0), model_name);
                Ok(response)
            }
            Ok(Err(e)) => {
                tracing::error!("[chat_stream] completed with error: {}, model={}", e, model_name);
                Err(e)
            }
            Err(join_err) => {
                tracing::error!("[chat_stream] task join error: {}, model={}", join_err, model_name);
                Err(format!("Stream task crashed: {}", join_err))
            }
        }
    }
}

#[cfg(test)]
mod healthy_candidate_tests {
    use crate::plugins::ai_agent::engine::AgentEngine;

    /// 刀 104 · 李先生场景：链上 20 枚，几枚把量级用完了 —— 死枚不许再占接班位与重试预算。
    #[test]
    fn dead_models_are_skipped_while_any_healthy_remains() {
        // 下标 0/2 死，1/3 活 ⇒ 只有 1、3 有接班资格（保持原相对次序）
        let flags = [false, true, false, true];
        assert_eq!(AgentEngine::healthy_candidates(&flags), Some(vec![1, 3]));
    }

    #[test]
    fn all_healthy_passes_through_in_order() {
        let flags = [true, true, true];
        assert_eq!(AgentEngine::healthy_candidates(&flags), Some(vec![0, 1, 2]));
    }

    #[test]
    fn all_dead_returns_none_so_chain_is_probed_not_abandoned() {
        // 关键兜底：全标死 ≠ 不换 —— 健康账可能误判/已恢复，必须给整链探测一次的机会
        let flags = [false, false];
        assert_eq!(AgentEngine::healthy_candidates(&flags), None, "全死 ⇒ None（调用方整链探测）");
        assert_eq!(AgentEngine::healthy_candidates(&[]), None, "空候选同样 None");
    }
}

#[cfg(test)]
mod quota_fallback_tests {
    use crate::plugins::ai_agent::engine::AgentEngine;

    /// 李先生真机撞的那一条（2026-11-02，qwen 系兼容端点）：原文照抄，判据不许靠猜。
    const REAL_403: &str = r#"API error 403 Forbidden: {"error":{"message":"Free quota exhausted. To continue accessing the model on a paid basis, please add funds or disable the \"use free tier only\" mode in the management console.","id":"4347faba-b3c1-98f8-95bd-d7e3fb97c4d7","type":"insufficient_quota","code":"insufficient_quota"}}"#;

    #[test]
    fn real_403_quota_exhaustion_is_fallback_eligible() {
        assert!(AgentEngine::is_quota_exhausted_error(REAL_403));
        assert!(AgentEngine::is_fallback_eligible(REAL_403), "额度耗尽必须自动换备用模型");
    }

    #[test]
    fn quota_is_not_same_model_retryable() {
        // 同模型重试只是白等：它必须落在"不进重试、直接 fallback"这一侧
        assert!(!AgentEngine::is_retryable_error(REAL_403));
    }

    #[test]
    fn quota_classifies_as_other_so_params_stay_put() {
        // 不误认成限流/服务端错误 ⇒ fallback 不改温度、不缩 token、不长退避
        assert!(matches!(
            AgentEngine::classify_error(REAL_403),
            super::super::types::ErrorKind::Other
        ));
    }

    #[test]
    fn plain_bad_request_still_not_fallback_eligible() {
        // 反向锁：参数错的 400 不该被"换个模型再试一次"掩盖
        let e = r#"API error 400 Bad Request: {"error":{"message":"messages[3].tool_calls[0].function missing required field \"name\"","type":"invalid_request_error"}}"#;
        assert!(!AgentEngine::is_quota_exhausted_error(e));
        assert!(!AgentEngine::is_fallback_eligible(e));
    }

    #[test]
    fn chinese_quota_wording_also_switches() {
        assert!(AgentEngine::is_fallback_eligible("上游返回：余额不足，请充值后继续使用"));
        assert!(AgentEngine::is_fallback_eligible("当前账户额度不足"));
    }
}

/// 刀 108 · 接班候选的**容量**序裁决（此前只有健康一维）。
/// 换进一枚窗口比这条会话还小的模型 = 下一轮必撞 context_length_exceeded ⇒ 再换一枚，
/// 用户看见"连换三枚还是不动"，账上是三笔冤枉的重试预算。
#[cfg(test)]
mod capacity_order_tests {
    use super::AgentEngine;

    #[test]
    fn unknown_windows_are_never_penalized() {
        assert_eq!(AgentEngine::demote_small_window(&[0, 0, 0], 100_000), vec![0, 1, 2],
            "没配 context_window 不等于装不下 —— 与'全死仍探测'同一口径：宁试不误杀");
    }

    #[test]
    fn too_small_window_is_demoted_not_dropped() {
        assert_eq!(AgentEngine::demote_small_window(&[128_000, 8_000, 200_000], 100_000), vec![0, 2, 1],
            "8k 那枚排到最后，但仍在名册里（估算可能偏大，不剔除）");
    }

    #[test]
    fn when_nothing_fits_the_users_order_survives() {
        assert_eq!(AgentEngine::demote_small_window(&[4_000, 8_000, 2_000], 100_000), vec![0, 1, 2],
            "全都不够 ⇒ 保持用户配置序照试，不许因为'都装不下'就空手放弃");
    }

    #[test]
    fn unknown_beats_a_known_small_one() {
        assert_eq!(AgentEngine::demote_small_window(&[8_000, 0], 10_000), vec![1, 0]);
    }

    #[test]
    fn empty_chain_yields_empty_order() {
        assert_eq!(AgentEngine::demote_small_window(&[], 10_000), Vec::<usize>::new());
    }
}
