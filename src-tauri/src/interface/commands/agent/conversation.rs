use std::sync::Arc;
use tauri::State;

use crate::app::agent_service::AgentService;
use crate::infra::storage::agent_repo::{AiAgentRow, AiMessageRow};

use super::dto::{
    AgentDto, ConversationDto, MessageDto,
    to_agent_dto, to_conversation_dto, to_message_dto,
};

#[tauri::command]
pub fn list_agents(service: State<'_, Arc<AgentService>>) -> Result<Vec<AgentDto>, String> {
    let agents = service.list_agents()?;
    Ok(agents.iter().map(to_agent_dto).collect())
}

#[tauri::command]
pub fn save_agent(service: State<'_, Arc<AgentService>>, agent: AgentDto) -> Result<(), String> {
    service.save_agent(AiAgentRow {
        id: agent.id,
        name: agent.name,
        description: agent.description,
        model_id: agent.model_id,
        system_prompt: agent.system_prompt,
        temperature: agent.temperature,
        max_iterations: agent.max_iterations,
        tool_ids: agent.tool_ids,
        trigger_type: agent.trigger_type,
        auto_confirm: agent.auto_confirm,
        permission_mode: agent.permission_mode,
        always_allowed_tools: agent.always_allowed_tools,
        fallback_model_id: agent.fallback_model_id,
        fallback_model_ids: agent.fallback_model_ids,
        workspace_dir: agent.workspace_dir,
        created_at: agent.created_at,
        updated_at: agent.updated_at,
    })
}

#[tauri::command]
pub fn delete_agent(service: State<'_, Arc<AgentService>>, id: String) -> Result<(), String> {
    service.delete_agent(&id)
}

#[tauri::command]
pub fn list_conversations(service: State<'_, Arc<AgentService>>, agent_id: String) -> Result<Vec<ConversationDto>, String> {
    let convs = service.list_conversations(&agent_id)?;
    Ok(convs.iter().map(to_conversation_dto).collect())
}

#[tauri::command]
pub fn create_conversation(service: State<'_, Arc<AgentService>>, agent_id: String, title: String, metadata: Option<String>) -> Result<ConversationDto, String> {
    let meta = metadata.unwrap_or_else(|| "{}".to_string());
    let conv = service.create_conversation_with_metadata(&agent_id, &title, &meta)?;
    Ok(to_conversation_dto(&conv))
}

#[tauri::command]
pub fn delete_conversation(service: State<'_, Arc<AgentService>>, id: String) -> Result<(), String> {
    service.delete_conversation(&id)
}

#[tauri::command]
pub fn cleanup_old_conversations(
    service: State<'_, Arc<AgentService>>,
    agent_id: String,
    keep_count: i64,
    max_age_days: Option<i64>,
) -> Result<i64, String> {
    service.cleanup_old_conversations(&agent_id, keep_count, max_age_days)
}

#[tauri::command]
pub fn update_conversation_title(service: State<'_, Arc<AgentService>>, id: String, title: String) -> Result<(), String> {
    service.update_conversation_title(&id, &title)
}

#[tauri::command]
pub fn list_messages(service: State<'_, Arc<AgentService>>, conversation_id: String) -> Result<Vec<MessageDto>, String> {
    let msgs = service.list_messages(&conversation_id)?;
    Ok(msgs.iter().map(to_message_dto).collect())
}

#[tauri::command]
pub fn save_message(service: State<'_, Arc<AgentService>>, msg: MessageDto) -> Result<(), String> {
    service.save_message(AiMessageRow {
        id: msg.id,
        conversation_id: msg.conversation_id,
        role: msg.role,
        content: msg.content,
        tool_calls: msg.tool_calls,
        is_error: msg.is_error,
        created_at: msg.created_at,
    })
}

#[tauri::command]
pub fn delete_messages_after(service: State<'_, Arc<AgentService>>, conversation_id: String, after_message_id: String) -> Result<(), String> {
    service.delete_messages_after(&conversation_id, &after_message_id)
}

/// 刀 77a：把会话级模型覆盖写进 conversation.metadata（JSON 对象，保留其它键如 lang）。
/// Some(id)=设置；None/空=清除回退助手模型。metadata 坏了不许连带丢会话 —— 重建为只含本次意图的对象。
pub fn merge_model_override(metadata: &str, model_id: Option<&str>) -> String {
    let mut meta: serde_json::Value = serde_json::from_str(metadata)
        .unwrap_or_else(|_e| serde_json::json!({}));
    if !meta.is_object() {
        meta = serde_json::json!({});
    }
    let obj = meta.as_object_mut().unwrap();
    match model_id.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        Some(m) => { obj.insert("modelOverride".to_string(), serde_json::json!(m)); }
        None => { obj.remove("modelOverride"); }
    }
    meta.to_string()
}

#[tauri::command]
pub fn set_conversation_model(
    service: State<'_, Arc<AgentService>>,
    id: String,
    model_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let conv = service.find_conversation(&id)?.ok_or_else(|| "Conversation not found".to_string())?;
    let merged = merge_model_override(&conv.metadata, model_id.as_ref().map(|s| s.as_str()));
    service.update_conversation_metadata(&id, &merged)?;
    Ok(serde_json::json!({ "metadata": merged }))
}

#[cfg(test)]
mod model_override_persist_tests {
    use super::*;

    #[test]
    fn sets_override_and_keeps_other_keys() {
        let got = merge_model_override(r#"{"lang":"zh","scene":"ops"}"#, Some("m_new"));
        let v: serde_json::Value = serde_json::from_str(&got).unwrap();
        assert_eq!(v["modelOverride"], "m_new");
        assert_eq!(v["lang"], "zh");
        assert_eq!(v["scene"], "ops");
    }

    #[test]
    fn clears_override_and_keeps_other_keys() {
        let got = merge_model_override(r#"{"lang":"en","modelOverride":"m_old"}"#, None);
        let v: serde_json::Value = serde_json::from_str(&got).unwrap();
        assert!(v.get("modelOverride").is_none());
        assert_eq!(v["lang"], "en");
    }

    #[test]
    fn empty_string_means_clear() {
        let got = merge_model_override(r#"{"modelOverride":"m_a"}"#, Some("   "));
        assert!(!got.contains("modelOverride"));
    }

    #[test]
    fn broken_metadata_does_not_eat_the_conversation() {
        let got = merge_model_override("not-json{{{", Some("m_x"));
        let v: serde_json::Value = serde_json::from_str(&got).unwrap();
        assert_eq!(v["modelOverride"], "m_x");
    }
}

