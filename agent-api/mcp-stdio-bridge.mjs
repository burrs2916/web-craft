#!/usr/bin/env node
// mcp-stdio-bridge.mjs — 把 stdio JSON-RPC 转接到本地 agent 端点（http://127.0.0.1:18755/mcp）。
//
// 用途：Claude Desktop 等 stdio-only 的 MCP 客户端不能直接打 HTTP，本桥在中间转接：
//   Claude Desktop ⇄ (stdio 换行分隔 JSON-RPC) ⇄ 本桥 ⇄ (HTTP POST) ⇄ 本地 /mcp
//
// 协议约定（MCP stdio 传输）：stdin/stdout 均以「每行一个完整 JSON-RPC 2.0 消息」通信。
// 服务端不会主动推送消息，因此本桥对每条入站请求只做一次 HTTP POST，把响应原样写回 stdout。
//
// 环境变量：
//   WEBCRAFT_AGENT_URL   —— 端点地址，默认 http://127.0.0.1:18755/mcp
//   WEBCRAFT_AGENT_TOKEN —— 若本地端点设了 WEBCRAFT_AGENT_TOKEN，这里填同样的 token（自动加 Authorization: Bearer）
//
// 注意：stdout 只能写 JSON-RPC 消息，调试信息一律走 stderr（Claude Desktop 会读 stderr 日志）。

const ENDPOINT = process.env.WEBCRAFT_AGENT_URL || "http://127.0.0.1:18755/mcp";
const TOKEN = process.env.WEBCRAFT_AGENT_TOKEN || "";

let buffer = "";

function sendToStdout(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function handleLine(line) {
  line = line.trim();
  if (!line) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    // 非 JSON：忽略（MCP 不会发这种，纯健壮性）
    return;
  }
  // 通知（无 id）不期望响应：仍转发给服务端执行，但丢弃其回包，避免客户端收到多余响应。
  const isNotification = msg.id === undefined;

  (async () => {
    try {
      const headers = {
        "content-type": "application/json",
        accept: "application/json",
      };
      if (TOKEN) headers["authorization"] = "Bearer " + TOKEN;
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers,
        body: JSON.stringify(msg),
      });
      const text = await res.text();
      if (!text) return;
      const reply = JSON.parse(text);
      if (!isNotification) sendToStdout(reply);
    } catch (e) {
      if (!isNotification && msg.id !== undefined) {
        sendToStdout({
          jsonrpc: "2.0",
          id: msg.id,
          error: {
            code: -32603,
            message:
              "agent-api bridge error: " + (e && e.message ? e.message : String(e)),
          },
        });
      }
    }
  })();
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx);
    buffer = buffer.slice(idx + 1);
    handleLine(line);
  }
});
process.stdin.on("end", () => {
  if (buffer.trim()) handleLine(buffer);
  process.exit(0);
});

process.stderr.write(
  `[agent-api-bridge] MCP stdio 桥已启动 → ${ENDPOINT}${TOKEN ? " (token 已配置)" : ""}\n`,
);
