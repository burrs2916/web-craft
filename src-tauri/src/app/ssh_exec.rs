//! Shared one-shot SSH command executor (pty-based, password auto-fill).
//!
//! Extracted from the retired remote-desktop module; consumers include
//! CMS management, deploy pipeline, and remote exec services.

use std::io::{Read, Write};
use std::sync::Arc;

use portable_pty::{native_pty_system, CommandBuilder, PtySize};

use crate::core::types::SshConnectionInfo;

pub(crate) fn run_ssh_command(ssh: &SshConnectionInfo, command: &str) -> Result<String, String> {
    run_ssh_command_with_timeout(ssh, command, 30)
}

pub(crate) fn run_ssh_command_with_timeout(ssh: &SshConnectionInfo, command: &str, timeout_secs: u64) -> Result<String, String> {
    tracing::info!("[ssh-exec] run_ssh_command: {}@{}:{} -> '{}'", ssh.username, ssh.host, ssh.port, command);

    let pty_system = native_pty_system();

    let pair = pty_system
        .openpty(PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("openpty failed: {}", e))?;

    let ssh_bin = crate::core::platform::resolve_ssh_binary()?;

    let mut args: Vec<String> = Vec::new();
    args.push("-o".to_string());
    args.push("StrictHostKeyChecking=accept-new".to_string());
    args.push("-o".to_string());
    args.push(format!("ConnectTimeout=10"));

    if ssh.port != 22 {
        args.push("-p".to_string());
        args.push(ssh.port.to_string());
    }

    if ssh.auth_method == "private_key" {
        if let Some(key_path) = &ssh.private_key_path {
            args.push("-i".to_string());
            args.push(key_path.clone());
        }
    }

    args.push(format!("{}@{}", ssh.username, ssh.host));
    args.push(command.to_string());

    let mut cmd = CommandBuilder::new(ssh_bin);
    cmd.args(&args);
    cmd.env("TERM", "xterm-256color");

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("SSH spawn failed: {}", e))?;

    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("clone reader failed: {}", e))?;

    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("take writer failed: {}", e))?;

    let password = ssh.password.clone();
    let password_auth = password.is_some() && !password.as_deref().unwrap_or("").is_empty();

    let output_arc: Arc<std::sync::Mutex<String>> = Arc::new(std::sync::Mutex::new(String::new()));
    let done_arc = Arc::new(std::sync::atomic::AtomicBool::new(false));

    let output_clone = output_arc.clone();
    let done_clone = done_arc.clone();

    let read_thread = std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        let mut trailing = String::with_capacity(512);
        let mut password_filled = !password_auth;
        let mut local_writer = writer;

        loop {
            match reader.read(&mut buf) {
                Ok(0) => {
                    tracing::info!("[ssh-exec] PTY reader EOF, total output so far: {} bytes", output_clone.lock().map(|o| o.len()).unwrap_or(0));
                    break;
                }
                Ok(n) => {
                    let chunk = String::from_utf8_lossy(&buf[..n]).to_string();

                    if let Ok(mut out) = output_clone.lock() {
                        out.push_str(&chunk);
                    }

                    tracing::info!("[ssh-exec] Read {} bytes, total: {}, password_filled: {}", n, output_clone.lock().map(|o| o.len()).unwrap_or(0), password_filled);

                    if !password_filled {
                        trailing.push_str(&chunk);
                        if trailing.len() > 1024 {
                            trailing = trailing[trailing.len() - 512..].to_string();
                        }
                        let lower = trailing.to_lowercase();
                        let needs_password = lower.ends_with("password:")
                            || lower.ends_with("password: ")
                            || lower.ends_with("passphrase:")
                            || (lower.contains("password:") && trailing.trim_end().ends_with(':'));

                        if needs_password {
                            tracing::info!("[ssh-exec] Detected password prompt, auto-filling...");
                            if let Some(ref pwd) = password {
                                let pw_bytes = format!("{}\n", pwd);
                                let _ = local_writer.write_all(pw_bytes.as_bytes());
                                let _ = local_writer.flush();
                            }
                            password_filled = true;
                            trailing.clear();
                            tracing::info!("[ssh-exec] Password auto-filled, continuing to read output...");
                        }
                    }

                    if password_filled {
                        tracing::debug!("[ssh-exec] Post-fill output chunk ({} bytes): {}", chunk.len(), chunk.trim());
                    }
                }
                Err(_) => break,
            }
        }
        done_clone.store(true, std::sync::atomic::Ordering::Relaxed);
    });

    let start = std::time::Instant::now();
    loop {
        std::thread::sleep(std::time::Duration::from_millis(100));
        if done_arc.load(std::sync::atomic::Ordering::Relaxed) {
            break;
        }
        if start.elapsed().as_secs() > timeout_secs {
            tracing::warn!("[ssh-exec] Command timed out after {}s", timeout_secs);
            let _ = child.kill();
            break;
        }
    }

    let _ = read_thread.join();
    let exit_status = child.wait();
    tracing::info!("[ssh-exec] SSH child exit status: {:?}", exit_status);

    let output = output_arc.lock().unwrap().clone();
    // Keep enough of the output for structural diagnostics (namei / ls -la /
    // nginx error tails). 300 chars used to cut right at the symlink line and
    // hide the very directory listing needed to diagnose a 403.
    const LOG_CHAR_LIMIT: usize = 1200;
    tracing::info!("[ssh-exec] Raw output ({} bytes): {}", output.len(), truncate_chars(&output, LOG_CHAR_LIMIT));

    let cleaned = clean_ansi_output(&output);
    let cleaned = strip_password_prompts(&cleaned);
    tracing::info!("[ssh-exec] Cleaned output ({} bytes): {}", cleaned.len(), truncate_chars(&cleaned, LOG_CHAR_LIMIT));

    Ok(cleaned)
}

/// 按字符边界安全截断（2026-11-23：日志含中文站点名时 &s[..300] 会
/// 切在 UTF-8 多字节字符中间 panic，直接把部署线程打断）。
fn truncate_chars(s: &str, max_chars: usize) -> &str {
    match s.char_indices().nth(max_chars) {
        Some((byte_idx, _)) => &s[..byte_idx],
        None => s,
    }
}

fn clean_ansi_output(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                while let Some(&next) = chars.peek() {
                    if next.is_ascii_alphabetic() {
                        chars.next();
                        break;
                    }
                    chars.next();
                }
            } else {
                while let Some(&next) = chars.peek() {
                    if next.is_ascii_alphabetic() || next == '\x1b' {
                        break;
                    }
                    chars.next();
                }
            }
        } else if c == '\r' {
            // skip
        } else {
            result.push(c);
        }
    }
    result
}

/// Strip password prompt lines from output to keep status parsing stable.
fn strip_password_prompts(input: &str) -> String {
    let mut result = String::with_capacity(input.len());
    for line in input.lines() {
        let lower = line.to_lowercase();
        // Skip password/passphrase prompt lines
        if (lower.contains("password:") || lower.contains("passphrase:"))
            && lower.contains('@')
        {
            continue;
        }
        if !result.is_empty() {
            result.push('\n');
        }
        result.push_str(line);
    }
    // Preserve the original trailing newline
    if input.ends_with('\n') && !result.ends_with('\n') {
        result.push('\n');
    }
    result
}

#[cfg(test)]
mod truncate_tests {
    use super::truncate_chars;

    #[test]
    fn truncating_chinese_output_never_panics() {
        // Regression 2026-11-23: &s[..300] on a log containing "腾讯云服务器"
        // cut inside a UTF-8 char and panicked, killing the deploy task.
        let raw = format!("root@host's password: \n# Generated by WebCraft deploy — site: {} (HTTPS, static)\n{}", "腾讯云服务器", "x".repeat(500));
        let cut = truncate_chars(&raw, 300);
        assert!(cut.chars().count() <= 300);
        assert!(cut.is_char_boundary(cut.len()));
        assert!(raw.starts_with(cut));
    }

    #[test]
    fn short_strings_are_returned_unchanged() {
        assert_eq!(truncate_chars("短文本", 300), "短文本");
    }
}
