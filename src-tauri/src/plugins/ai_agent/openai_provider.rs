#![allow(dead_code)]

use std::sync::Arc;
use async_trait::async_trait;
use serde_json::Value;

use super::provider::{ChatMessage, ChatOptions, ChatResponse, ProviderConfig, LlmProvider};

pub struct OpenAiCompatProvider {
    config: ProviderConfig,
    /// 普通请求客户端（带全局超时，用于非流式 chat）
    client: reqwest::Client,
    /// 流式请求客户端（无全局超时，在流式循环中做空闲超时控制）
    stream_client: reqwest::Client,
}

impl OpenAiCompatProvider {
    pub fn new(config: ProviderConfig) -> Self {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(120))
            .connect_timeout(std::time::Duration::from_secs(10))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        // 流式客户端：仅设置连接超时，不设置全局超时
        // 流式的超时由调用方通过空闲超时机制控制
        let stream_client = reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(30))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        OpenAiCompatProvider {
            config,
            client,
            stream_client,
        }
    }

    fn build_auth_header(&self) -> (String, String) {
        match self.config.auth_type.as_str() {
            "x-api-key" => ("x-api-key".to_string(), self.config.api_key.clone()),
            "custom" => {
                let header_name = if self.config.custom_auth_header.is_empty() {
                    "Authorization".to_string()
                } else {
                    self.config.custom_auth_header.clone()
                };
                (header_name, self.config.api_key.clone())
            }
            _ => ("Authorization".to_string(), format!("Bearer {}", self.config.api_key)),
        }
    }

    fn build_chat_url(&self) -> String {
        let base = self.config.base_url.trim_end_matches('/');
        match self.config.api_type.as_str() {
            "anthropic-messages" => format!("{}/v1/messages", base),
            "openai-responses" => format!("{}/v1/responses", base),
            _ => format!("{}/chat/completions", base),
        }
    }

    fn build_chat_body(&self, messages: &[ChatMessage], options: &ChatOptions, stream: bool) -> Value {
        match self.config.api_type.as_str() {
            "anthropic-messages" => {
                let mut body = serde_json::json!({
                    "model": options.model,
                    "messages": messages.iter().filter(|m| m.role != "system").map(|m| anthropic_message(m, options.supports_image)).collect::<Vec<_>>(),
                    "max_tokens": options.max_tokens,
                    "stream": stream,
                });
                if options.temperature > 0.0 {
                    body["temperature"] = serde_json::to_value(options.temperature).unwrap_or_default();
                }
                let system_msg = messages.iter().find(|m| m.role == "system");
                if let Some(sys) = system_msg {
                    body["system"] = serde_json::Value::String(sys.content.clone());
                }
                if let Some(tools) = &options.tools {
                    body["tools"] = serde_json::to_value(
                        tools.iter().map(|t| serde_json::json!({
                            "name": t.function.name,
                            "description": t.function.description,
                            "input_schema": t.function.parameters,
                        })).collect::<Vec<_>>()
                    ).unwrap_or_default();
                }
                body
            }
            _ => {
                let mut body = serde_json::json!({
                    "model": options.model,
                    "messages": messages.iter().map(|m| openai_message(m, options.supports_image)).collect::<Vec<_>>(),
                    "temperature": options.temperature,
                    "max_tokens": options.max_tokens,
                    "stream": stream,
                });
                if let Some(tools) = &options.tools {
                    body["tools"] = serde_json::to_value(tools).unwrap_or_default();
                }
                body
            }
        }
    }

    fn parse_anthropic_response(&self, json: &Value) -> Result<ChatResponse, String> {
        let content_blocks = json["content"].as_array().ok_or("Invalid Anthropic response: missing content")?;
        let mut text_content = String::new();
        let mut tool_calls = Vec::new();

        for block in content_blocks {
            match block["type"].as_str() {
                Some("text") => {
                    if let Some(text) = block["text"].as_str() {
                        text_content.push_str(text);
                    }
                }
                Some("tool_use") => {
                    tool_calls.push(super::provider::ToolCall {
                        id: block["id"].as_str().unwrap_or("").to_string(),
                        call_type: "function".to_string(),
                        function: super::provider::FunctionCall {
                            name: block["name"].as_str().unwrap_or("").to_string(),
                            arguments: serde_json::to_string(&block["input"]).unwrap_or_else(|_| "{}".to_string()),
                        },
                    });
                }
                _ => {}
            }
        }

        let stop_reason = json["stop_reason"].as_str().map(|s| s.to_string());

        Ok(ChatResponse {
            role: "assistant".to_string(),
            content: if text_content.is_empty() { None } else { Some(text_content) },
            reasoning_content: None,
            tool_calls: if tool_calls.is_empty() { None } else { Some(tool_calls) },
            finish_reason: stop_reason,
        })
    }

    fn parse_anthropic_chunk(&self, json: &Value) -> Option<super::provider::ChatChunk> {
        let event_type = json["type"].as_str()?;

        match event_type {
            "content_block_delta" => {
                let delta = &json["delta"];
                let delta_type = delta["type"].as_str().unwrap_or("");
                match delta_type {
                    "text_delta" => {
                        Some(super::provider::ChatChunk {
                            content: delta["text"].as_str().map(|s| s.to_string()),
                            reasoning_content: None,
                            tool_calls: None,
                            finish_reason: None,
                        })
                    }
                    "input_json_delta" => {
                        Some(super::provider::ChatChunk {
                            content: None,
                            reasoning_content: None,
                            tool_calls: Some(vec![super::provider::ToolCallDelta {
                                index: json["index"].as_i64().unwrap_or(0) as i32,
                                id: None,
                                function: Some(super::provider::FunctionCallDelta {
                                    name: None,
                                    arguments: delta["partial_json"].as_str().map(|s| s.to_string()),
                                }),
                            }]),
                            finish_reason: None,
                        })
                    }
                    _ => None
                }
            }
            "message_delta" => {
                let stop_reason = json["delta"]["stop_reason"].as_str().map(|s| s.to_string());
                Some(super::provider::ChatChunk {
                    content: None,
                    reasoning_content: None,
                    tool_calls: None,
                    finish_reason: stop_reason,
                })
            }
            "content_block_start" => {
                let content_block = &json["content_block"];
                if content_block["type"].as_str() == Some("tool_use") {
                    Some(super::provider::ChatChunk {
                        content: None,
                        reasoning_content: None,
                        tool_calls: Some(vec![super::provider::ToolCallDelta {
                            index: json["index"].as_i64().unwrap_or(0) as i32,
                            id: content_block["id"].as_str().map(|s| s.to_string()),
                            function: Some(super::provider::FunctionCallDelta {
                                name: content_block["name"].as_str().map(|s| s.to_string()),
                                arguments: None,
                            }),
                        }]),
                        finish_reason: None,
                    })
                } else {
                    None
                }
            }
            _ => None
        }
    }
}

/// 把一条消息序列化为 OpenAI 兼容的 `messages` 元素：
/// - 有图时 `content` 变数组（text 段 + image_url 段）；
/// - 无图时保持原 `content` 字符串（线缆零变化）；
/// - 保留 `tool_calls` / `tool_call_id`（assistant / tool 角色）。
fn openai_message(m: &super::provider::ChatMessage, supports_image: bool) -> serde_json::Value {
    let mut msg = serde_json::json!({ "role": m.role });
    if let Some(ref tcs) = m.tool_calls {
        if !tcs.is_empty() {
            msg["tool_calls"] = serde_json::to_value(tcs).unwrap_or_default();
        }
    }
    if m.role == "tool" {
        if let Some(ref id) = m.tool_call_id {
            msg["tool_call_id"] = serde_json::Value::String(id.clone());
        }
    }
    let images = if supports_image {
        m.images.as_ref().filter(|v| !v.is_empty())
    } else {
        None
    };
    match images {
        Some(images) => {
            let mut parts = Vec::new();
            if !m.content.is_empty() {
                parts.push(serde_json::json!({ "type": "text", "text": m.content }));
            }
            for img in images {
                parts.push(serde_json::json!({
                    "type": "image_url",
                    "image_url": { "url": img.url }
                }));
            }
            msg["content"] = serde_json::Value::Array(parts);
        }
        None => {
            msg["content"] = serde_json::Value::String(m.content.clone());
        }
    }
    msg
}

/// Anthropic Messages 协议：content 恒为 blocks 数组（text + image）。
fn anthropic_message(m: &super::provider::ChatMessage, supports_image: bool) -> serde_json::Value {
    let mut blocks = Vec::new();
    if !m.content.is_empty() {
        blocks.push(serde_json::json!({ "type": "text", "text": m.content }));
    }
    if supports_image {
        if let Some(images) = m.images.as_ref().filter(|v| !v.is_empty()) {
        for img in images {
            let (mt, raw) = super::provider::split_data_url(&img.url);
            let media_type = mt
                .or_else(|| img.media_type.clone())
                .unwrap_or_else(|| "image/png".to_string());
            blocks.push(serde_json::json!({
                "type": "image",
                "source": { "type": "base64", "media_type": media_type, "data": raw }
            }));
        }
        }
    }
    serde_json::json!({ "role": m.role, "content": blocks })
}

#[async_trait]
impl LlmProvider for OpenAiCompatProvider {
    async fn chat(
        &self,
        messages: &[ChatMessage],
        options: &ChatOptions,
    ) -> Result<ChatResponse, String> {
        let url = self.build_chat_url();
        let body = self.build_chat_body(messages, options, false);
        let (auth_header_name, auth_header_value) = self.build_auth_header();

        let mut req = self.client
            .post(&url)
            .header(&auth_header_name, &auth_header_value)
            .header("Content-Type", "application/json");

        if self.config.api_type == "anthropic-messages" {
            req = req.header("anthropic-version", "2023-06-01");
        }

        let response = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("HTTP error: {}", e))?;

        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(format!("API error {}: {}", status, text));
        }

        let json: Value = response.json().await.map_err(|e| e.to_string())?;

        if self.config.api_type == "anthropic-messages" {
            return self.parse_anthropic_response(&json);
        }

        let choice = json["choices"][0].clone();
        let message = &choice["message"];

        let content = message["content"].as_str().map(|s| s.to_string());
        let reasoning_content = message["reasoning_content"].as_str().map(|s| s.to_string());
        let tool_calls: Option<Vec<super::provider::ToolCall>> = if let Some(tc) = message["tool_calls"].as_array() {
            Some(tc.iter().map(|t| serde_json::from_value(t.clone()).unwrap_or_else(|_| {
                super::provider::ToolCall {
                    id: t["id"].as_str().unwrap_or("").to_string(),
                    call_type: "function".to_string(),
                    function: super::provider::FunctionCall {
                        name: t["function"]["name"].as_str().unwrap_or("").to_string(),
                        arguments: t["function"]["arguments"].as_str().unwrap_or("{}").to_string(),
                    },
                }
            })).collect())
        } else {
            None
        };

        let finish_reason = choice["finish_reason"].as_str().map(|s| s.to_string());

        Ok(ChatResponse {
            role: "assistant".to_string(),
            content,
            reasoning_content,
            tool_calls,
            finish_reason,
        })
    }

    async fn chat_stream(
        &self,
        messages: &[ChatMessage],
        options: &ChatOptions,
    ) -> Result<Vec<super::provider::ChatChunk>, String> {
        let url = self.build_chat_url();
        let body = self.build_chat_body(messages, options, true);
        let (auth_header_name, auth_header_value) = self.build_auth_header();

        let body_size = serde_json::to_string(&body).map(|s| s.len()).unwrap_or(0);
        tracing::info!("[OpenAI stream] Sending request: url={}, model={}, body_size_bytes={}, messages={}",
            url, options.model, body_size, messages.len());

        let mut req = self.stream_client
            .post(&url)
            .header(&auth_header_name, &auth_header_value)
            .header("Content-Type", "application/json");

        if self.config.api_type == "anthropic-messages" {
            req = req.header("anthropic-version", "2023-06-01");
        }

        let response = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("HTTP error: {}", e))?;

        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(format!("API error {}: {}", status, text));
        }

        let mut chunks = Vec::new();
        let mut buffer = String::new();
        let mut stream = response.bytes_stream();
        use futures::StreamExt;

        while let Some(chunk_result) = stream.next().await {
            let chunk_bytes = chunk_result.map_err(|e| format!("Stream read error: {}", e))?;
            let chunk_str = String::from_utf8_lossy(&chunk_bytes);
            buffer.push_str(&chunk_str);

            while let Some(newline_pos) = buffer.find('\n') {
                let line = buffer[..newline_pos].trim().to_string();
                buffer = buffer[newline_pos + 1..].to_string();

                if line.is_empty() || !line.starts_with("data: ") {
                    if self.config.api_type == "anthropic-messages" && line.starts_with("event: ") {
                        continue;
                    }
                    continue;
                }
                let data = &line[6..];
                if data == "[DONE]" {
                    break;
                }
                if let Ok(json) = serde_json::from_str::<Value>(data) {
                    if self.config.api_type == "anthropic-messages" {
                        if let Some(chunk) = self.parse_anthropic_chunk(&json) {
                            chunks.push(chunk);
                        }
                        continue;
                    }

                    let choice = &json["choices"][0];
                    let delta = &choice["delta"];

                    let content = delta["content"].as_str().map(|s| s.to_string());
                    let reasoning_content = delta["reasoning_content"].as_str().map(|s| s.to_string());
                    let finish_reason = choice["finish_reason"].as_str().map(|s| s.to_string());

                    let tool_calls = if let Some(tc) = delta["tool_calls"].as_array() {
                        Some(tc.iter().map(|t| super::provider::ToolCallDelta {
                            index: t["index"].as_i64().unwrap_or(0) as i32,
                            id: t["id"].as_str().map(|s| s.to_string()),
                            function: if t["function"].is_object() {
                                Some(super::provider::FunctionCallDelta {
                                    name: t["function"]["name"].as_str().map(|s| s.to_string()),
                                    arguments: t["function"]["arguments"].as_str().map(|s| s.to_string()),
                                })
                            } else {
                                None
                            },
                        }).collect())
                    } else {
                        None
                    };

                    chunks.push(super::provider::ChatChunk {
                        content,
                        reasoning_content,
                        tool_calls,
                        finish_reason,
                    });
                }
            }
        }

        let remaining = buffer.trim();
        if !remaining.is_empty() && remaining.starts_with("data: ") {
            let data = &remaining[6..];
            if data != "[DONE]" {
                if let Ok(json) = serde_json::from_str::<Value>(data) {
                    if self.config.api_type == "anthropic-messages" {
                        if let Some(chunk) = self.parse_anthropic_chunk(&json) {
                            chunks.push(chunk);
                        }
                    } else {
                        let choice = &json["choices"][0];
                        let delta = &choice["delta"];
                        let content = delta["content"].as_str().map(|s| s.to_string());
                        let reasoning_content = delta["reasoning_content"].as_str().map(|s| s.to_string());
                        let finish_reason = choice["finish_reason"].as_str().map(|s| s.to_string());
                        chunks.push(super::provider::ChatChunk {
                            content,
                            reasoning_content,
                            tool_calls: None,
                            finish_reason,
                        });
                    }
                }
            }
        }

        Ok(chunks)
    }

    fn validate_config(&self, config: &ProviderConfig) -> Result<(), String> {
        if config.base_url.is_empty() {
            return Err("Base URL is required".to_string());
        }
        if config.auth_type == "custom" && config.custom_auth_header.is_empty() {
            return Err("Custom auth header name is required when auth type is 'custom'".to_string());
        }
        Ok(())
    }

    async fn preload_model(&self, _model: &str, _keep_alive: &str) -> Result<(), String> {
        Ok(())
    }

    async fn check_health(&self) -> bool {
        let base = self.config.base_url.trim_end_matches('/');
        let (auth_header_name, auth_header_value) = self.build_auth_header();

        // 尝试 /v1/models 接口（标准 OpenAI 兼容）
        let models_url = if base.ends_with("/v1") {
            format!("{}/models", base)
        } else if base.contains("/v1/") {
            // base_url 可能已经包含具体路径，尝试其根路径
            let v1_pos = base.find("/v1/").unwrap();
            format!("{}/v1/models", &base[..v1_pos])
        } else {
            format!("{}/v1/models", base)
        };

        if let Ok(resp) = self.client
            .get(&models_url)
            .header(&auth_header_name, &auth_header_value)
            .send()
            .await
        {
            if resp.status().is_success() {
                return true;
            }
        }

        // 退而求其次：尝试 base_url 根路径
        if let Ok(resp) = self.client.get(base).send().await {
            if resp.status().is_success() || resp.status().is_client_error() {
                // 只要服务器有响应（即使 401/403 也说明服务在线）
                return true;
            }
        }

        false
    }

    fn provider_type(&self) -> &'static str {
        "openai-compat"
    }

    async fn chat_stream_realtime(
        &self,
        messages: &[ChatMessage],
        options: &ChatOptions,
        on_chunk: Arc<dyn Fn(super::provider::ChatChunk) + Send + Sync>,
    ) -> Result<super::provider::ChatResponse, String> {
        let url = self.build_chat_url();
        let body = self.build_chat_body(messages, options, true);
        let (auth_header_name, auth_header_value) = self.build_auth_header();

        let body_size = serde_json::to_string(&body).map(|s| s.len()).unwrap_or(0);
        tracing::info!("[OpenAI stream_realtime] Sending request: url={}, model={}, body_size_bytes={}, messages={}",
            url, options.model, body_size, messages.len());

        let mut req = self.stream_client
            .post(&url)
            .header(&auth_header_name, &auth_header_value)
            .header("Content-Type", "application/json");

        if self.config.api_type == "anthropic-messages" {
            req = req.header("anthropic-version", "2023-06-01");
        }

        let response = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("HTTP error: {}", e))?;

        if !response.status().is_success() {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            return Err(format!("API error {}: {}", status, text));
        }

        tracing::debug!("[OpenAI stream] response received, status={}, model={}", response.status(), options.model);

        let mut full_content = String::new();
        let mut full_reasoning = String::new();
        let mut tool_calls_map: std::collections::BTreeMap<i32, (Option<String>, String, String)> = std::collections::BTreeMap::new();
        let mut finish_reason: Option<String> = None;
        let mut buffer = String::new();
        let mut stream = response.bytes_stream();
        use futures::StreamExt;

        // 首字节超时：等待第一个有效数据块的最长时间
        // 设置为 300 秒，给本地模型（如 Ollama）足够的加载时间
        let first_byte_timeout = std::time::Duration::from_secs(300);
        // 空闲超时：两个数据块之间的最大间隔
        let idle_timeout = std::time::Duration::from_secs(120);
        let mut first_chunk_received = false;
        let mut first_content_received = false;
        let mut first_tool_call_received = false;

        loop {
            let timeout_duration = if first_chunk_received {
                idle_timeout
            } else {
                first_byte_timeout
            };

            let chunk_result = match tokio::time::timeout(timeout_duration, stream.next()).await {
                Ok(Some(result)) => result,
                Ok(None) => break, // 流正常结束
                Err(_) => {
                    // 超时
                    if !first_chunk_received {
                        return Err(format!(
                            "Stream timeout: no data received within {}s. \
                            The model may still be loading (especially for local models like Ollama). \
                            Please check if the model is properly loaded and try again.",
                            first_byte_timeout.as_secs()
                        ));
                    } else {
                        return Err(format!(
                            "Stream idle timeout: no data received for {}s. \
                            The connection may have been lost.",
                            idle_timeout.as_secs()
                        ));
                    }
                }
            };

            let chunk_bytes = chunk_result.map_err(|e| format!("Stream read error: {}", e))?;
            if !first_chunk_received {
                tracing::debug!("[OpenAI stream] first byte received, model={}", options.model);
                first_chunk_received = true;
            }

            let chunk_str = String::from_utf8_lossy(&chunk_bytes);
            buffer.push_str(&chunk_str);

            while let Some(newline_pos) = buffer.find('\n') {
                let line = buffer[..newline_pos].trim().to_string();
                buffer = buffer[newline_pos + 1..].to_string();

                if line.is_empty() || !line.starts_with("data: ") {
                    if self.config.api_type == "anthropic-messages" && line.starts_with("event: ") {
                        continue;
                    }
                    continue;
                }
                let data = &line[6..];
                if data == "[DONE]" {
                    continue;
                }
                if let Ok(json) = serde_json::from_str::<Value>(data) {
                    let chat_chunk = if self.config.api_type == "anthropic-messages" {
                        self.parse_anthropic_chunk(&json)
                    } else {
                        let choice = &json["choices"][0];
                        let delta = &choice["delta"];
                        let content = delta["content"].as_str().map(|s| s.to_string());
                        let reasoning_content = delta["reasoning_content"].as_str().map(|s| s.to_string());
                        let fr = choice["finish_reason"].as_str().map(|s| s.to_string());
                        let tool_calls = if let Some(tc) = delta["tool_calls"].as_array() {
                            Some(tc.iter().map(|t| super::provider::ToolCallDelta {
                                index: t["index"].as_i64().unwrap_or(0) as i32,
                                id: t["id"].as_str().map(|s| s.to_string()),
                                function: if t["function"].is_object() {
                                    Some(super::provider::FunctionCallDelta {
                                        name: t["function"]["name"].as_str().map(|s| s.to_string()),
                                        arguments: t["function"]["arguments"].as_str().map(|s| s.to_string()),
                                    })
                                } else {
                                    None
                                },
                            }).collect())
                        } else {
                            None
                        };
                        Some(super::provider::ChatChunk {
                            content,
                            reasoning_content,
                            tool_calls,
                            finish_reason: fr,
                        })
                    };

                    if let Some(chunk) = chat_chunk {
                        if let Some(content) = &chunk.content {
                            if !content.is_empty() {
                                if !first_content_received {
                                    tracing::debug!("[OpenAI stream] first text content received, model={}, preview={:?}",
                                        options.model, super::engine::truncate_bytes(content, 80));
                                    first_content_received = true;
                                }
                                full_content.push_str(content);
                            }
                        }
                        if let Some(reasoning) = &chunk.reasoning_content {
                            if !reasoning.is_empty() {
                                if !first_content_received {
                                    tracing::debug!("[OpenAI stream] first reasoning content received, model={}, preview={:?}",
                                        options.model, super::engine::truncate_bytes(reasoning, 80));
                                    first_content_received = true;
                                }
                                full_reasoning.push_str(reasoning);
                            }
                        }
                        if let Some(tc_deltas) = &chunk.tool_calls {
                            if !tc_deltas.is_empty() && !first_tool_call_received {
                                tracing::debug!("[OpenAI stream] first tool call delta received, model={}, count={}",
                                    options.model, tc_deltas.len());
                                first_tool_call_received = true;
                            }
                            for delta in tc_deltas {
                                let entry = tool_calls_map
                                    .entry(delta.index)
                                    .or_insert((None, String::new(), String::new()));
                                if let Some(id) = &delta.id {
                                    entry.0 = Some(id.clone());
                                }
                                if let Some(func) = &delta.function {
                                    if let Some(name) = &func.name {
                                        entry.1 = name.clone();
                                    }
                                    if let Some(args) = &func.arguments {
                                        entry.2.push_str(args);
                                    }
                                }
                            }
                        }
                        if let Some(fr) = &chunk.finish_reason {
                            finish_reason = Some(fr.clone());
                        }
                        on_chunk(chunk);
                    }
                }
            }
        }

        let tool_calls: Vec<super::provider::ToolCall> = tool_calls_map
            .into_iter()
            .map(|(_, (id, name, arguments))| super::provider::ToolCall {
                id: id.unwrap_or_else(|| format!("tc_{}", uuid::Uuid::new_v4())),
                call_type: "function".to_string(),
                function: super::provider::FunctionCall { name, arguments },
            })
            .collect();

        tracing::info!("[OpenAI stream] completed, model={}, content_len={}, reasoning_len={}, tool_calls={}, finish_reason={:?}",
            options.model,
            full_content.len(),
            full_reasoning.len(),
            tool_calls.len(),
            finish_reason);

        Ok(super::provider::ChatResponse {
            role: "assistant".to_string(),
            content: if full_content.is_empty() { None } else { Some(full_content) },
            reasoning_content: if full_reasoning.is_empty() { None } else { Some(full_reasoning) },
            tool_calls: if tool_calls.is_empty() { None } else { Some(tool_calls) },
            finish_reason,
        })
    }
}
