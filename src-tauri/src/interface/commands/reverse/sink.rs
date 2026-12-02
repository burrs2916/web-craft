//! 回传 Sink —— 127.0.0.1 loopback 一次性 HTTP 接收端（反推 Stage 1）
//!
//! 为什么不用 Tauri IPC：外部站点 origin 不会被注入 `__TAURI_INTERNALS__`，
//! 为采集放开 `remote: https://**` capability 等于给任意网站开本机命令通道，
//! 是安全反模式。这里用一个只绑环回、路径带随机 token、仅收 POST 的极简 server：
//! - `OPTIONS /ingest/{token}` → 204 + CORS（含 Private-Network 预检响应头）
//! - `POST   /ingest/{token}`  → 体为采集 envelope JSON，校验 token 后转 channel 给服务层
//! - 其余一律 404；单请求体上限 64MB；不解析 chunked（采集端 fetch 字符串体恒带 Content-Length）

use std::collections::HashMap;

use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_net_guard::*;

/// tokio 网络类型集中导入（保持文件顶部依赖一目了然）
mod tokio_net_guard {
    pub use tokio::net::TcpListener;
    pub use tokio::net::TcpStream;
    pub use tokio::sync::mpsc;
}

/// 单请求体上限（采集 JSON 经验值 <10MB，留足冗余但拒绝失控页面）
pub const MAX_BODY_BYTES: usize = 64 * 1024 * 1024;
/// 请求头上限
const MAX_HEAD_BYTES: usize = 64 * 1024;

#[derive(Debug, PartialEq)]
pub enum ParsedRequest {
    Options { path: String },
    Post { path: String, content_length: usize },
    Other,
}

/// 解析请求行 + 头部（不含体）。返回 None 表示头不完整或非法。
/// headers 键统一小写。
pub fn parse_head(head: &[u8]) -> Option<(ParsedRequest, HashMap<String, String>)> {
    let text = String::from_utf8_lossy(head);
    let header_end = text.find("\r\n\r\n")?;
    let header_part = &text[..header_end];
    let mut lines = header_part.split("\r\n");
    let request_line = lines.next()?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next()?;
    let path = parts.next()?.to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if line.is_empty() {
            continue;
        }
        if let Some(idx) = line.find(':') {
            let k = line[..idx].trim().to_ascii_lowercase();
            let v = line[idx + 1..].trim().to_string();
            headers.insert(k, v);
        }
    }

    let parsed = match method {
        "OPTIONS" => ParsedRequest::Options { path },
        "POST" => {
            let len = headers
                .get("content-length")
                .and_then(|v: &String| v.trim().parse::<usize>().ok())
                .unwrap_or(0);
            ParsedRequest::Post {
                path,
                content_length: len,
            }
        }
        _ => ParsedRequest::Other,
    };
    Some((parsed, headers))
}

/// token 路径校验：/ingest/{token}
pub fn path_token_matches(path: &str, expected: &str) -> bool {
    path_token(path).as_deref() == Some(expected)
}

/// 从 /ingest/{token} 提取 token；非该形态返回 None
pub fn path_token(path: &str) -> Option<String> {
    let mut segs = path.trim_start_matches('/').split('/');
    match (segs.next(), segs.next(), segs.next()) {
        (Some("ingest"), Some(tok), None) if !tok.is_empty() => Some(tok.to_string()),
        _ => None,
    }
}

/// 204 preflight（CORS + Private Network Access）
pub fn preflight_response() -> String {
    concat!(
        "HTTP/1.1 204 No Content\r\n",
        "Access-Control-Allow-Origin: *\r\n",
        "Access-Control-Allow-Methods: POST, OPTIONS\r\n",
        "Access-Control-Allow-Headers: Content-Type\r\n",
        "Access-Control-Allow-Private-Network: true\r\n",
        "Access-Control-Max-Age: 600\r\n",
        "Content-Length: 0\r\n",
        "Connection: close\r\n\r\n"
    )
    .to_string()
}

pub fn json_response(status: &str, body: &str) -> String {
    format!(
        "HTTP/1.1 {}\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status,
        body.len(),
        body
    )
}

pub fn not_found() -> String {
    json_response("404 Not Found", "no")
}

/// 消费一个连接：读头 → 按方法分流；POST 合法则把解析后的 JSON 发进 tx。
/// 返回 Err 字符串仅用于日志，不影响响应发送。
pub async fn handle_conn(
    mut stream: TcpStream,
    tx: mpsc::UnboundedSender<(String, String, Value)>,
) -> Result<(), String> {
    // 1. 读头（循环直到出现空行或超限）
    let mut buf = vec![0u8; 8192];
    let mut head: Vec<u8> = Vec::new();
    loop {
        let n = stream
            .read(&mut buf)
            .await
            .map_err(|e| format!("read error: {}", e))?;
        if n == 0 {
            return Err("connection closed before headers".into());
        }
        head.extend_from_slice(&buf[..n]);
        if head.windows(4).any(|w| w == b"\r\n\r\n") || head.len() > MAX_HEAD_BYTES {
            break;
        }
    }
    let (parsed, _headers) = parse_head(&head).ok_or("bad request head")?;

    match parsed {
        ParsedRequest::Options { .. } => {
            stream
                .write_all(preflight_response().as_bytes())
                .await
                .map_err(|e| e.to_string())?;
            Ok(())
        }
        ParsedRequest::Post {
            path,
            content_length,
        } => {
            // access 痕：每个 POST /ingest 请求（含 token 缺失/404）都留痕，
            // 供「采集窗口静默」类问题的判读（此前轮 2 窗口 180s 零请求无从判读）。
            tracing::info!("[reverse-capture] ingest POST {} (len={})", path, content_length);
            if content_length == 0 || content_length > MAX_BODY_BYTES {
                let _ = stream.write_all(not_found().as_bytes()).await;
                return Err(format!("bad content-length {}", content_length));
            }
            // 路径里的 token 是第一道闸（服务层再与 job 注册 token 双重比对）
            let path_token = match path_token(&path) {
                Some(t) => t,
                None => {
                    let _ = stream.write_all(not_found().as_bytes()).await;
                    return Err("path token missing".into());
                }
            };
            // 2. 读体（头包之后可能已带部分体）
            let header_end = head.windows(4).position(|w| w == b"\r\n\r\n").unwrap() + 4;
            let mut body: Vec<u8> = Vec::with_capacity(content_length);
            body.extend_from_slice(&head[header_end..]);
            while body.len() < content_length {
                let n = stream
                    .read(&mut buf)
                    .await
                    .map_err(|e| format!("body read error: {}", e))?;
                if n == 0 {
                    return Err("connection closed mid-body".into());
                }
                body.extend_from_slice(&buf[..n]);
            }
            let value: Value = serde_json::from_slice(&body[..content_length])
                .map_err(|e| format!("bad json: {}", e))?;
            let body_token = value
                .get("token")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            tx.send((path_token, body_token, value))
                .map_err(|e| format!("sink channel closed: {}", e))?;
            stream
                .write_all(json_response("200 OK", "ok").as_bytes())
                .await
                .map_err(|e| e.to_string())?;
            Ok(())
        }
        ParsedRequest::Other => {
            let _ = stream.write_all(not_found().as_bytes()).await;
            Err("unsupported method".into())
        }
    }
}

pub async fn serve_loop(
    listener: TcpListener,
    tx: mpsc::UnboundedSender<(String, String, Value)>,
) {
    loop {
        match listener.accept().await {
            Ok((stream, _addr)) => {
                let s = tx.clone();
                tokio::spawn(handle_conn(stream, s));
            }
            Err(e) => {
                tracing::warn!("reverse ingest sink accept error: {}", e);
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_post_with_content_length() {
        let req = "POST /ingest/tok123 HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 42\r\nContent-Type: application/json\r\n\r\n";
        let (parsed, headers) = parse_head(req.as_bytes()).expect("should parse");
        assert_eq!(
            parsed,
            ParsedRequest::Post {
                path: "/ingest/tok123".into(),
                content_length: 42
            }
        );
        assert_eq!(headers.get("content-type").map(|s| s.as_str()), Some("application/json"));
    }

    #[test]
    fn parses_options() {
        let req = "OPTIONS /ingest/t HTTP/1.1\r\nOrigin: https://example.com\r\n\r\n";
        let (parsed, _) = parse_head(req.as_bytes()).expect("should parse");
        assert!(matches!(parsed, ParsedRequest::Options { .. }));
    }

    #[test]
    fn rejects_other_methods() {
        let req = "GET /ingest/t HTTP/1.1\r\n\r\n";
        let (parsed, _) = parse_head(req.as_bytes()).expect("should parse");
        assert!(matches!(parsed, ParsedRequest::Other));
    }

    #[test]
    fn header_without_terminator_is_none() {
        assert!(parse_head(b"POST / HTTP/1.1\r\nHost: x\r\n").is_none());
    }

    #[test]
    fn token_path_check() {
        assert!(path_token_matches("/ingest/abc", "abc"));
        assert!(!path_token_matches("/ingest/abc", "abd"));
        assert!(!path_token_matches("/ingest", "abc"));
        assert!(!path_token_matches("/ingest/abc/extra", "abc"));
        assert!(!path_token_matches("/other/abc", "abc"));
        assert_eq!(path_token("/ingest/xyz").as_deref(), Some("xyz"));
        assert_eq!(path_token("/ingest/"), None);
    }

    #[test]
    fn content_length_missing_defaults_zero() {
        let req = "POST /ingest/t HTTP/1.1\r\n\r\n";
        let (parsed, _) = parse_head(req.as_bytes()).expect("should parse");
        match parsed {
            ParsedRequest::Post { content_length, .. } => assert_eq!(content_length, 0),
            other => panic!("expected post, got {:?}", other),
        }
    }
}
