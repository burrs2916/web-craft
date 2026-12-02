use std::thread;
use std::time::Duration;

use web_craft_lib::app::terminal_service::TerminalService;
use web_craft_lib::core::types::PtyConfig;

/// Real local-shell smoke test: spawn -> write -> read -> resize -> kill.
/// This exercises the same TerminalService code path used by the Tauri
/// commands, so a green result means the terminal can actually run a command.
#[test]
fn local_terminal_spawn_write_read_resize_kill() {
    let service = TerminalService::new();
    let session_id = "webcraft-terminal-smoke";
    let config = PtyConfig {
        rows: 24,
        cols: 80,
        shell: Some(if cfg!(target_os = "windows") {
            "cmd.exe".to_string()
        } else {
            "/bin/sh".to_string()
        }),
        cwd: Some(std::env::temp_dir().to_string_lossy().into_owned()),
        env: None,
        connection_type: Some("local".to_string()),
        ssh: None,
        x11_forwarding: None,
    };

    service.spawn(session_id, &config).expect("spawn local shell");
    assert!(service.session_alive(session_id));

    service
        .write(session_id, b"echo WC_TERMINAL_SMOKE_OK\n")
        .expect("write command to shell");

    let mut output = String::new();
    for _ in 0..100 {
        output = service
            .get_output_buffer(session_id, 200)
            .expect("read terminal output buffer");
        if output.contains("WC_TERMINAL_SMOKE_OK") {
            break;
        }
        thread::sleep(Duration::from_millis(50));
    }
    assert!(
        output.contains("WC_TERMINAL_SMOKE_OK"),
        "shell output did not reach the terminal buffer: {output:?}"
    );

    service.resize(session_id, 30, 100).expect("resize PTY");
    assert!(
        service.get_cwd(session_id).expect("read cwd").is_some(),
        "cwd probe must resolve for a live local session"
    );

    service.kill(session_id).expect("kill PTY");
}
