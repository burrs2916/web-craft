use async_trait::async_trait;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

use super::engine::{AgentTool, ToolOutput};

pub struct FileTool {
    workspace_dir: PathBuf,
    /// 写操作的额外白名单根。为 `Some(roots)` 时，写/删动作的目标必须落在其中
    /// 之一（仍须先通过 `allowed_roots` 越界拦截）；为 `None` 时维持旧行为（允许根内任意写）。
    /// 反推工作站代理借此把"参考目录只读"从 prompt 纪律升级为文件系统级硬闸：
    /// 只把代理自身 workspace 放进白名单，home/tmp/var_log 对其写操作即变只读。
    writable_roots: Option<Vec<PathBuf>>,
}

impl FileTool {
    pub fn new(workspace_dir: PathBuf) -> Self {
        let dir = workspace_dir.join("output");
        let _ = std::fs::create_dir_all(&dir);
        FileTool { workspace_dir: dir, writable_roots: None }
    }

    /// 限定写操作的落点根目录（追加于 `allowed_roots` 之上的二次闸门）。
    pub fn with_writable_roots(mut self, roots: Vec<PathBuf>) -> Self {
        self.writable_roots = Some(roots);
        self
    }

    /// 写操作是否被允许：先过 `allowed_roots` 越界拦截，再过 `writable_roots` 二次闸门。
    /// 供 `execute` 的 write 分支与测试复用，避免逻辑分叉。
    pub fn is_write_allowed(&self, path: &Path) -> bool {
        let allowed = is_path_safe_under_roots(path, &[
            self.workspace_dir.clone(),
            dirs_next::home_dir().unwrap_or_default(),
            PathBuf::from("/tmp"),
            PathBuf::from("/var/log"),
        ]);
        if !allowed {
            return false;
        }
        match &self.writable_roots {
            None => true,
            Some(roots) => is_path_safe_under_roots(path, roots),
        }
    }
}

pub fn get_default_workspace_dir(agent_id: &str) -> PathBuf {
    let base = dirs_next::document_dir()
        .or_else(dirs_next::data_dir)
        .or_else(dirs_next::home_dir)
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    base.join("WebCraft").join("agents").join(agent_id)
}

pub fn resolve_workspace_dir(agent_workspace: &str, agent_id: &str) -> PathBuf {
    if !agent_workspace.is_empty() {
        let p = PathBuf::from(agent_workspace);
        if p.is_absolute() {
            return p;
        }
    }
    get_default_workspace_dir(agent_id)
}

/// 路径词法归一化（去除冗余的 `.` 与 `..`，不依赖磁盘上文件是否存在）
pub fn normalize_path(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                out.pop();
            }
            c => out.push(c.as_os_str()),
        }
    }
    out
}

/// 安全判定：目标路径规范化后，必须严格位于至少一个允许的根目录树下。
/// 杜绝通过 `../` 越界读取/写入敏感目录。
pub fn is_path_safe_under_roots(path: &Path, roots: &[PathBuf]) -> bool {
    let normalized = normalize_path(path);
    for root in roots {
        let root_canon = root.canonicalize().unwrap_or_else(|_| normalize_path(root));
        let target_canon = match normalized.canonicalize() {
            Ok(c) => c,
            Err(_) => {
                // 文件尚不存在（如 write 新建文件），找到现有祖先并 canonicalize
                let mut cur = normalized.as_path();
                let mut suffixes = Vec::new();
                while !cur.exists() && cur.parent().is_some() {
                    if let Some(name) = cur.file_name() {
                        suffixes.push(name);
                    }
                    cur = cur.parent().unwrap();
                }
                let mut resolved = cur.canonicalize().unwrap_or_else(|_| cur.to_path_buf());
                for name in suffixes.into_iter().rev() {
                    resolved.push(name);
                }
                resolved
            }
        };

        if target_canon.starts_with(&root_canon) {
            return true;
        }
    }
    false
}

fn get_file_extension(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
}

async fn convert_pdf_to_text(path: &Path) -> Result<String, String> {
    let output = tokio::process::Command::new("pdftotext")
        .arg("-layout")
        .arg(path)
        .arg("-")
        .output()
        .await
        .map_err(|e| format!("Failed to run pdftotext: {}. Is poppler-utils installed?", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("pdftotext failed: {}", stderr));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn convert_docx_to_text(path: &Path) -> Result<String, String> {
    let output = tokio::process::Command::new("python3")
        .args([
            "-c",
            "import sys, zipfile, xml.etree.ElementTree as ET; \
             z = zipfile.ZipFile(sys.argv[1]); \
             doc = z.read('word/document.xml'); \
             root = ET.fromstring(doc); \
             ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}; \
             texts = [t.text for t in root.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t') if t.text]; \
             print('\\n'.join(texts))",
            path.to_string_lossy().as_ref(),
        ])
        .output()
        .await
        .map_err(|e| format!("Failed to run python3 for docx: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("python3 docx extraction failed: {}", stderr));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn convert_xlsx_to_text(path: &Path) -> Result<String, String> {
    let output = tokio::process::Command::new("python3")
        .args([
            "-c",
            "import sys, zipfile, xml.etree.ElementTree as ET; \
             z = zipfile.ZipFile(sys.argv[1]); \
             sheets = [n for n in z.namelist() if n.startswith('xl/worksheets/sheet') and n.endswith('.xml')]; \
             ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}; \
             for s in sorted(sheets): \
                 root = ET.fromstring(z.read(s)); \
                 for row in root.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}row'): \
                     cells = [c.find('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}v') for c in row.findall('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}c')]; \
                     vals = [v.text if v is not None and v.text else '' for v in cells]; \
                     print('\\t'.join(vals))",
            path.to_string_lossy().as_ref(),
        ])
        .output()
        .await
        .map_err(|e| format!("Failed to run python3 for xlsx: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("python3 xlsx extraction failed: {}", stderr));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn convert_csv_to_text(path: &Path, max_lines: usize) -> Result<String, String> {
    let content = tokio::fs::read_to_string(path).await
        .map_err(|e| format!("Failed to read CSV: {}", e))?;
    let lines: Vec<&str> = content.lines().collect();
    let total = lines.len();
    let display = if lines.len() > max_lines {
        lines[..max_lines].join("\n")
    } else {
        content.clone()
    };
    if total > max_lines {
        Ok(format!("(showing first {} of {} lines)\n{}", max_lines, total, display))
    } else {
        Ok(display)
    }
}

async fn convert_image_metadata(path: &Path) -> Result<String, String> {
    let output = tokio::process::Command::new("file")
        .arg(path)
        .output()
        .await
        .map_err(|e| format!("Failed to run 'file' command: {}", e))?;

    let file_info = String::from_utf8_lossy(&output.stdout).trim().to_string();

    let size_info = std::fs::metadata(path)
        .map(|m| format!("Size: {} bytes", m.len()))
        .unwrap_or_default();

    Ok(format!("{}\n{}\n\nNote: Image files cannot be converted to text. Consider using a vision-capable AI model for image analysis.", file_info, size_info))
}

#[async_trait]
impl AgentTool for FileTool {
    fn name(&self) -> &str {
        "file"
    }

    fn description(&self) -> &str {
        "Read, write, list, analyze files on the local filesystem. Supports text files and can extract text from PDF, DOCX, XLSX, CSV documents. Use 'read' for text files, 'analyze' for documents (PDF/DOCX/XLSX/CSV), 'write' to create files, 'list' for directories, 'exists' to check paths. Relative paths are resolved against the agent workspace directory. When a user provides a file attachment path (e.g. [附件: /path/to/file]), use this tool to read or analyze the file content before responding."
    }

    fn parameters(&self) -> Value {
        json!({
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["read", "write", "list", "exists", "analyze"],
                    "description": "The action to perform: 'read' to read text file content, 'write' to write content to a file, 'analyze' to extract text from documents (PDF/DOCX/XLSX/CSV), 'list' to list directory contents, 'exists' to check if a path exists"
                },
                "path": {
                    "type": "string",
                    "description": "File or directory path. Relative paths are resolved against the agent workspace directory."
                },
                "content": {
                    "type": "string",
                    "description": "Content to write (required for 'write' action)"
                },
                "encoding": {
                    "type": "string",
                    "enum": ["utf-8", "binary"],
                    "description": "File encoding (default: utf-8)"
                },
                "max_lines": {
                    "type": "number",
                    "description": "Maximum lines to read (default: 200, max: 1000)"
                }
            },
            "required": ["action", "path"]
        })
    }

    fn category(&self) -> &str {
        "file"
    }

    fn risk_level(&self, params: &Value) -> super::permission::ToolRiskLevel {
        let action = params["action"].as_str().unwrap_or("");
        match action {
            "read" | "list" | "exists" | "analyze" => super::permission::ToolRiskLevel::Low,
            "write" | "delete" | "create" => super::permission::ToolRiskLevel::High,
            _ => super::permission::ToolRiskLevel::High,
        }
    }

    fn permission_description(&self, params: &Value) -> String {
        let action = params["action"].as_str().unwrap_or("unknown");
        let path = params["path"].as_str().unwrap_or("<path>");
        match action {
            "read" => format!("Read file: {}", path),
            "write" => format!("Write file: {}", path),
            "list" => format!("List directory: {}", path),
            "exists" => format!("Check path exists: {}", path),
            "analyze" => format!("Analyze file: {}", path),
            "delete" => format!("Delete file: {}", path),
            "create" => format!("Create file: {}", path),
            _ => format!("File {} : {}", action, path),
        }
    }

    async fn execute(&self, params: Value) -> Result<ToolOutput, String> {
        let action = params["action"].as_str()
            .ok_or_else(|| "Missing 'action' parameter".to_string())?;

        let path_str = params["path"].as_str()
            .ok_or_else(|| "Missing 'path' parameter".to_string())?;

        let path = if Path::new(path_str).is_absolute() {
            PathBuf::from(path_str)
        } else {
            self.workspace_dir.join(path_str)
        };

        let home_dir = dirs_next::home_dir().unwrap_or_default();
        let allowed_roots = vec![
            self.workspace_dir.clone(),
            home_dir,
            PathBuf::from("/tmp"),
            PathBuf::from("/var/log"),
        ];

        let is_allowed = is_path_safe_under_roots(&path, &allowed_roots);

        if !is_allowed {
            return Ok(ToolOutput {
                success: false,
                result: format!("Access denied: path '{}' is outside allowed directories or attempts traversal", path_str),
                metadata: Value::Null,
            
                images: None,});
        }

        match action {
            "read" => {
                if !path.exists() {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!("File not found: {}", path_str),
                        metadata: Value::Null,
                    
                        images: None,});
                }
                if !path.is_file() {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!("Path is not a file: {}", path_str),
                        metadata: Value::Null,
                    
                        images: None,});
                }

                let max_lines = params["max_lines"].as_i64()
                    .unwrap_or(200)
                    .min(1000)
                    .max(1) as usize;

                let metadata = std::fs::metadata(&path)
                    .map_err(|e| format!("Failed to read file metadata: {}", e))?;

                if metadata.len() > 5 * 1024 * 1024 {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!("File too large ({} bytes). Maximum size is 5MB.", metadata.len()),
                        metadata: Value::Null,
                    
                        images: None,});
                }

                let content = tokio::fs::read_to_string(&path).await
                    .map_err(|e| format!("Failed to read file: {}", e))?;

                let lines: Vec<&str> = content.lines().collect();
                let total_lines = lines.len();
                let truncated = total_lines > max_lines;

                let display_content: String = if truncated {
                    lines[..max_lines].join("\n")
                } else {
                    content.clone()
                };

                Ok(ToolOutput {
                    success: true,
                    result: if truncated {
                        format!("{} (showing first {} of {} lines)\n{}", path_str, max_lines, total_lines, display_content)
                    } else {
                        display_content
                    },
                    metadata: json!({
                        "path": path_str,
                        "size": metadata.len(),
                        "lines": total_lines,
                        "truncated": truncated,
                    }),
                
                    images: None,})
            }
            "list" => {
                if !path.exists() {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!("Directory not found: {}", path_str),
                        metadata: Value::Null,
                    
                        images: None,});
                }
                if !path.is_dir() {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!("Path is not a directory: {}", path_str),
                        metadata: Value::Null,
                    
                        images: None,});
                }

                let mut entries = tokio::fs::read_dir(&path).await
                    .map_err(|e| format!("Failed to read directory: {}", e))?;

                let mut items = Vec::new();
                while let Some(entry) = entries.next_entry().await.map_err(|e| format!("Error reading entry: {}", e))? {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with('.') {
                        continue;
                    }
                    let file_type = entry.file_type().await.map_err(|e| format!("Error getting file type: {}", e))?;
                    let item_type = if file_type.is_dir() { "dir" } else { "file" };
                    let size = if file_type.is_file() {
                        entry.metadata().await.map(|m| m.len()).unwrap_or(0)
                    } else {
                        0
                    };
                    items.push(json!({
                        "name": name,
                        "type": item_type,
                        "size": size,
                    }));
                }

                items.sort_by(|a, b| {
                    let a_is_dir = a["type"].as_str() == Some("dir");
                    let b_is_dir = b["type"].as_str() == Some("dir");
                    match (a_is_dir, b_is_dir) {
                        (true, false) => std::cmp::Ordering::Less,
                        (false, true) => std::cmp::Ordering::Greater,
                        _ => a["name"].as_str().cmp(&b["name"].as_str()),
                    }
                });

                let display = items.iter().map(|item| {
                    let prefix = if item["type"].as_str() == Some("dir") { "📁 " } else { "📄 " };
                    let size_str = if item["size"].as_u64().unwrap_or(0) > 0 {
                        format!(" ({} bytes)", item["size"].as_u64().unwrap_or(0))
                    } else {
                        String::new()
                    };
                    format!("{}{}{}", prefix, item["name"].as_str().unwrap_or("?"), size_str)
                }).collect::<Vec<_>>().join("\n");

                Ok(ToolOutput {
                    success: true,
                    result: format!("Contents of {} ({} items):\n{}", path_str, items.len(), display),
                    metadata: json!({ "items": items, "total": items.len() }),
                
                    images: None,})
            }
            "exists" => {
                let exists = path.exists();
                let is_file = path.is_file();
                let is_dir = path.is_dir();

                Ok(ToolOutput {
                    success: true,
                    result: if exists {
                        format!("Path '{}' exists ({})", path_str, if is_file { "file" } else if is_dir { "directory" } else { "other" })
                    } else {
                        format!("Path '{}' does not exist", path_str)
                    },
                    metadata: json!({
                        "path": path_str,
                        "exists": exists,
                        "isFile": is_file,
                        "isDir": is_dir,
                    }),
                
                    images: None,})
            }
            "analyze" => {
                if !path.exists() {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!("File not found: {}", path_str),
                        metadata: Value::Null,
                    
                        images: None,});
                }
                if !path.is_file() {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!("Path is not a file: {}", path_str),
                        metadata: Value::Null,
                    
                        images: None,});
                }

                let metadata = std::fs::metadata(&path)
                    .map_err(|e| format!("Failed to read file metadata: {}", e))?;

                if metadata.len() > 20 * 1024 * 1024 {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!("File too large ({} bytes). Maximum size for analysis is 20MB.", metadata.len()),
                        metadata: Value::Null,
                    
                        images: None,});
                }

                let max_lines = params["max_lines"].as_i64()
                    .unwrap_or(500)
                    .min(1000)
                    .max(1) as usize;

                let ext = get_file_extension(&path);
                let file_size = metadata.len();

                let (content, file_type) = match ext.as_str() {
                    "pdf" => {
                        match convert_pdf_to_text(&path).await {
                            Ok(text) => (text, "PDF"),
                            Err(e) => {
                                return Ok(ToolOutput {
                                    success: false,
                                    result: format!("Failed to extract text from PDF '{}': {}. Install pdftotext (poppler-utils) for PDF support.", path_str, e),
                                    metadata: json!({ "path": path_str, "extension": ext, "size": file_size }),
                                
                                    images: None,});
                            }
                        }
                    }
                    "docx" | "doc" => {
                        match convert_docx_to_text(&path).await {
                            Ok(text) => (text, "DOCX"),
                            Err(e) => {
                                return Ok(ToolOutput {
                                    success: false,
                                    result: format!("Failed to extract text from DOCX '{}': {}. Python3 is required for DOCX support.", path_str, e),
                                    metadata: json!({ "path": path_str, "extension": ext, "size": file_size }),
                                
                                    images: None,});
                            }
                        }
                    }
                    "xlsx" | "xls" => {
                        match convert_xlsx_to_text(&path).await {
                            Ok(text) => (text, "XLSX"),
                            Err(e) => {
                                return Ok(ToolOutput {
                                    success: false,
                                    result: format!("Failed to extract text from XLSX '{}': {}. Python3 is required for XLSX support.", path_str, e),
                                    metadata: json!({ "path": path_str, "extension": ext, "size": file_size }),
                                
                                    images: None,});
                            }
                        }
                    }
                    "csv" | "tsv" => {
                        match convert_csv_to_text(&path, max_lines).await {
                            Ok(text) => (text, "CSV"),
                            Err(e) => {
                                return Ok(ToolOutput {
                                    success: false,
                                    result: format!("Failed to read CSV '{}': {}", path_str, e),
                                    metadata: json!({ "path": path_str, "extension": ext, "size": file_size }),
                                
                                    images: None,});
                            }
                        }
                    }
                    "png" | "jpg" | "jpeg" | "gif" | "bmp" | "webp" | "svg" | "tiff" | "ico" => {
                        match convert_image_metadata(&path).await {
                            Ok(text) => (text, "IMAGE"),
                            Err(e) => {
                                return Ok(ToolOutput {
                                    success: false,
                                    result: format!("Failed to get image info '{}': {}", path_str, e),
                                    metadata: json!({ "path": path_str, "extension": ext, "size": file_size }),
                                
                                    images: None,});
                            }
                        }
                    }
                    _ => {
                        match tokio::fs::read_to_string(&path).await {
                            Ok(text) => (text, "TEXT"),
                            Err(_) => {
                                return Ok(ToolOutput {
                                    success: false,
                                    result: format!(
                                        "Cannot analyze file '{}' with extension '{}'. Supported formats: PDF, DOCX, XLSX, CSV, and text files.",
                                        path_str, ext
                                    ),
                                    metadata: json!({ "path": path_str, "extension": ext, "size": file_size }),
                                
                                    images: None,});
                            }
                        }
                    }
                };

                let lines: Vec<&str> = content.lines().collect();
                let total_lines = lines.len();
                let truncated = total_lines > max_lines;

                let display_content = if truncated {
                    lines[..max_lines].join("\n")
                } else {
                    content.clone()
                };

                Ok(ToolOutput {
                    success: true,
                    result: if truncated {
                        format!("File analysis: {} (type: {}, size: {} bytes, showing first {} of {} lines)\n{}", path_str, file_type, file_size, max_lines, total_lines, display_content)
                    } else {
                        format!("File analysis: {} (type: {}, size: {} bytes, {} lines)\n{}", path_str, file_type, file_size, total_lines, display_content)
                    },
                    metadata: json!({
                        "path": path_str,
                        "fileType": file_type,
                        "extension": ext,
                        "size": file_size,
                        "lines": total_lines,
                        "truncated": truncated,
                    }),
                
                    images: None,})
            }
            "write" => {
                let content = params["content"].as_str()
                    .ok_or_else(|| "Missing 'content' parameter for write action".to_string())?;

                // 二次闸门：若配置了 writable_roots，写目标必须落在其中之一。
                // 反推工作站代理借此硬拒任何写向参考目录（含其自身 home 下其他位置）的企图。
                if !self.is_write_allowed(&path) {
                    return Ok(ToolOutput {
                        success: false,
                        result: format!(
                            "Write denied: path '{}' is outside the agent's writable workspace. \
                             The reference/source directory is read-only; writes are confined to the agent workspace.",
                            path_str
                        ),
                        metadata: Value::Null,
                    
                        images: None,});
                }

                if let Some(parent) = path.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }

                tokio::fs::write(&path, content).await
                    .map_err(|e| format!("Failed to write file: {}", e))?;

                let written_bytes = content.len();
                Ok(ToolOutput {
                    success: true,
                    result: format!("Successfully wrote {} bytes to {}", written_bytes, path.display()),
                    metadata: json!({
                        "path": path.display().to_string(),
                        "size": written_bytes,
                    }),
                
                    images: None,})
            }
            _ => Ok(ToolOutput {
                success: false,
                result: format!("Unknown action '{}'. Use 'read', 'write', 'list', 'exists', or 'analyze'.", action),
                metadata: Value::Null,
            
                images: None,}),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_path() {
        assert_eq!(
            normalize_path(Path::new("/a/b/c")),
            PathBuf::from("/a/b/c")
        );
        assert_eq!(
            normalize_path(Path::new("/a/b/../c")),
            PathBuf::from("/a/c")
        );
        assert_eq!(
            normalize_path(Path::new("/a/b/./c/../../d")),
            PathBuf::from("/a/d")
        );
    }

    #[test]
    fn test_is_path_safe_under_roots_traversal_blocked() {
        let root = std::env::temp_dir().join("webcraft_test_filetool_root");
        let _ = std::fs::create_dir_all(&root);

        let safe_sub = root.join("child.txt");
        assert!(is_path_safe_under_roots(&safe_sub, &[root.clone()]));

        // 尝试越界跳出 root
        let unsafe_traversal = root.join("../../../etc/passwd");
        assert!(!is_path_safe_under_roots(&unsafe_traversal, &[root.clone()]));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn test_writable_roots_confines_writes() {
        // 用 /tmp 下的目录：is_write_allowed 的 allowed_roots 硬含 /tmp，
        // 与生产一致（参考目录与代理 workspace 同处某个允许根，靠 writable_roots 区分）。
        let ws = PathBuf::from("/tmp/webcraft_test_filetool_ws");
        let reference = PathBuf::from("/tmp/webcraft_test_filetool_ref");
        let _ = std::fs::create_dir_all(&ws);
        let _ = std::fs::create_dir_all(&reference);

        let tool = FileTool::new(ws.clone()).with_writable_roots(vec![ws.clone()]);

        // 写到 workspace 内：allowed_roots 含 /tmp，writable_roots 含 ws ⇒ 放行
        let in_ws = ws.join("ok.txt");
        assert!(tool.is_write_allowed(&in_ws), "workspace 内写应放行");

        // 写到参考目录（同在 /tmp 下但非 ws）：allowed_roots 通过，writable_roots 拒绝
        let in_ref = reference.join("no.txt");
        assert!(!tool.is_write_allowed(&in_ref), "参考目录写应拒绝");

        let _ = std::fs::remove_dir_all(&ws);
        let _ = std::fs::remove_dir_all(&reference);
    }
}
