#![allow(dead_code)]

use std::sync::Arc;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};

/// 多模态图片内容（视觉回读用）。
/// `url` 统一存 `data:image/<fmt>;base64,<payload>` 形式；各 provider 在序列化时
/// 按自身协议裁剪成所需形态（OpenAI 用整串 data URL；Ollama 取裸 base64；Anthropic 拆 media_type+data）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImageContent {
    pub url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub media_type: Option<String>,
}

/// 把 `data:image/png;base64,xxxx` 拆成 (media_type, 裸 base64)。
/// 已是裸 base64（无 data: 前缀）时 media_type=None、原样返回。供 Ollama/Anthropic 序列化复用。
pub(crate) fn split_data_url(url: &str) -> (Option<String>, String) {
    if let Some(rest) = url.strip_prefix("data:") {
        if let Some((meta, data)) = rest.split_once(";base64,") {
            let mt = if meta.starts_with("image/") {
                Some(meta.to_string())
            } else {
                None
            };
            return (mt, data.to_string());
        }
    }
    (None, url.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reasoning_content: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_calls: Option<Vec<ToolCall>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    /// 多模态图片（视觉回读）。`None` 或空向量 = 纯文本消息，**线缆零变化**（skip_serializing_if）。
    /// 仅当轮用于视觉分析，历史压缩/持久化时按约定丢弃，不污染长上下文。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub images: Option<Vec<ImageContent>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCall {
    pub id: String,
    #[serde(rename = "type")]
    pub call_type: String,
    pub function: FunctionCall,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FunctionCall {
    pub name: String,
    pub arguments: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatOptions {
    pub model: String,
    pub temperature: f64,
    pub max_tokens: i64,
    pub tools: Option<Vec<ToolDefinition>>,
    /// 上下文窗口大小（默认 0，表示使用模型默认）
    #[serde(default)]
    pub num_ctx: i64,
    /// 使用的 GPU 层数（默认 -1，表示全部）
    #[serde(default = "default_num_gpu")]
    pub num_gpu: i64,
    /// 重复惩罚（默认 1.1）
    #[serde(default = "default_repeat_penalty")]
    pub repeat_penalty: f64,
    /// 核采样参数（默认 0.9）
    #[serde(default = "default_top_p")]
    pub top_p: f64,
    /// top-k 采样（默认 40）
    #[serde(default = "default_top_k")]
    pub top_k: i64,
    /// 随机种子（默认 -1，表示随机）
    #[serde(default = "default_seed")]
    pub seed: i64,
    /// 响应格式："text" 或 "json"（Ollama 支持原生 JSON mode）
    /// 默认值为空字符串（表示不指定，使用模型默认行为）
    #[serde(default)]
    pub response_format: String,
    /// 视觉回读闸门：目标模型能否消费图片。`true`（默认）= 允许把消息里的 `images` 送上线路；
    /// `false` = 各 provider 在序列化时**丢弃**图片，退化为纯文本。这是防止"视觉模型才截的图
    /// 被运行时回退到非视觉模型时仍被原样发出导致 API 报错"的最后一道闸（与工具层的 vision_enabled 双保险）。
    #[serde(default = "default_supports_image")]
    pub supports_image: bool,
}

fn default_supports_image() -> bool {
    true
}

fn default_num_gpu() -> i64 { -1 }
fn default_repeat_penalty() -> f64 { 1.1 }
fn default_top_p() -> f64 { 0.9 }
fn default_top_k() -> i64 { 40 }
fn default_seed() -> i64 { -1 }

impl Default for ChatOptions {
    fn default() -> Self {
        ChatOptions {
            model: String::new(),
            temperature: 0.7,
            max_tokens: 0,
            tools: None,
            num_ctx: 0,
            num_gpu: default_num_gpu(),
            repeat_penalty: default_repeat_penalty(),
            top_p: default_top_p(),
            top_k: default_top_k(),
            seed: default_seed(),
            response_format: String::new(),
            supports_image: default_supports_image(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolDefinition {
    #[serde(rename = "type")]
    pub def_type: String,
    pub function: ToolFunctionDef,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolFunctionDef {
    pub name: String,
    pub description: String,
    pub parameters: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatResponse {
    pub role: String,
    pub content: Option<String>,
    pub reasoning_content: Option<String>,
    pub tool_calls: Option<Vec<ToolCall>>,
    pub finish_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatChunk {
    pub content: Option<String>,
    pub reasoning_content: Option<String>,
    pub tool_calls: Option<Vec<ToolCallDelta>>,
    pub finish_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCallDelta {
    pub index: i32,
    pub id: Option<String>,
    pub function: Option<FunctionCallDelta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FunctionCallDelta {
    pub name: Option<String>,
    pub arguments: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderConfig {
    pub api_key: String,
    pub base_url: String,
    #[serde(default = "default_api_type")]
    pub api_type: String,
    #[serde(default = "default_auth_type")]
    pub auth_type: String,
    #[serde(default)]
    pub custom_auth_header: String,
}

fn default_api_type() -> String {
    "openai-completions".to_string()
}

fn default_auth_type() -> String {
    "bearer".to_string()
}

#[async_trait]
pub trait LlmProvider: Send + Sync {
    async fn chat(
        &self,
        messages: &[ChatMessage],
        options: &ChatOptions,
    ) -> Result<ChatResponse, String>;

    async fn chat_stream(
        &self,
        messages: &[ChatMessage],
        options: &ChatOptions,
    ) -> Result<Vec<ChatChunk>, String>;

    async fn chat_stream_realtime(
        &self,
        messages: &[ChatMessage],
        options: &ChatOptions,
        on_chunk: Arc<dyn Fn(ChatChunk) + Send + Sync>,
    ) -> Result<ChatResponse, String> {
        let chunks = self.chat_stream(messages, options).await?;
        let mut full_content = String::new();
        let mut tool_calls_map: std::collections::BTreeMap<i32, (Option<String>, String, String)> = std::collections::BTreeMap::new();
        let mut finish_reason: Option<String> = None;

        for chunk in chunks {
            if let Some(content) = &chunk.content {
                if !content.is_empty() {
                    full_content.push_str(content);
                }
            }
            if let Some(tc_deltas) = &chunk.tool_calls {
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

        let tool_calls: Vec<ToolCall> = tool_calls_map
            .into_iter()
            .map(|(_, (id, name, arguments))| ToolCall {
                id: id.unwrap_or_default(),
                call_type: "function".to_string(),
                function: FunctionCall { name, arguments },
            })
            .collect();

        Ok(ChatResponse {
            role: "assistant".to_string(),
            content: if full_content.is_empty() { None } else { Some(full_content) },
            reasoning_content: None,
            tool_calls: if tool_calls.is_empty() { None } else { Some(tool_calls) },
            finish_reason,
        })
    }

    fn validate_config(&self, config: &ProviderConfig) -> Result<(), String>;

    /// 预加载模型到内存（Ollama 等本地模型专用，其他 provider 默认空实现）
    async fn preload_model(&self, _model: &str, _keep_alive: &str) -> Result<(), String> {
        Ok(())
    }

    /// 检测服务是否可用（默认返回 true，Ollama 等可实际检测）
    async fn check_health(&self) -> bool {
        true
    }

    /// 获取 provider 类型标识，如 "ollama"、"openai-compat" 等
    fn provider_type(&self) -> &'static str {
        "unknown"
    }
}
