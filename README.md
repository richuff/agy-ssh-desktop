English | [简体中文](README.zh-CN.md)

# AGY SSH Desktop (Electron)

A standalone **Electron desktop application** port of [`agy-ssh`](https://github.com/richuff/agy-ssh) that preserves 100% of its features and UI. It exposes all 12 SSH MCP tools over **Stdio MCP**, **Streamable HTTP MCP** and **Legacy HTTP+SSE MCP**, so any AI agent (Claude Code, Codex, Cursor, Antigravity, Windsurf, Cline, Dify, n8n, OpenAI Agents SDK, LangChain, etc.) can call them directly.

## Highlights

- **1:1 UI and feature port**: keeps every `agy-ssh` capability and design (light/dark theme, isolated multi-session tabs, command line and output syntax highlighting, remote SFTP file manager, drag-and-drop upload, code/image preview with top-right icon toolbar, AES-256-GCM encrypted credential storage, host fingerprint verification and command history).
- **Zero-migration data sharing**: shares `~/.agy-ssh` by default (inherits `servers.json`, `credentials.json`, `known_hosts.json`, `history.json`), while using a separate default port `18762` (auto-increments if occupied) and runtime file `~/.agy-ssh/desktop-port.json`, so it coexists with the Antigravity plugin without conflicts.
- **Full-protocol MCP exposure + live terminal mirroring**:
  1. **Stdio MCP (`mcp-server.mjs`)**: when the desktop app is open, it automatically discovers and connects to the desktop's long-lived session pool. Commands run by agents appear in the desktop terminal in real time (with a `🤖 MCP` badge). When the desktop app is closed, it falls back seamlessly to a local headless backend so agents keep working.
  2. **Streamable HTTP MCP (`http://127.0.0.1:18762/mcp`)**: standard MCP HTTP endpoint with `Mcp-Session-Id` and batch JSON-RPC support.
  3. **Legacy HTTP+SSE MCP (`http://127.0.0.1:18762/sse`)**: compatible with older SSE MCP clients.
- **One-click MCP config copy in the desktop app**: click the **MCP** button in the top-right to see runtime status, copy JSON / CLI connection configs for common clients, and toggle mandatory Bearer Token authentication or rotate the token.

## Quick start

```bash
# Start the Electron desktop app (bundled local HTTP API + HTTP/SSE MCP server)
npm start

# Run only the backend in headless mode + HTTP/SSE MCP (no GUI)
npm run server

# Run automated tests
npm test

# Package a Windows portable build / installer
npm run dist:portable
npm run dist:win
```

## Exposed MCP tools (12)

| Tool | Description |
| :--- | :--- |
| `ssh_list_servers` | List configured SSH servers |
| `ssh_session_start` | Start a persistent interactive shell session and return a short alias and ID |
| `ssh_session_send` | Run a command in a persistent session (keeps cwd and environment variables) |
| `ssh_session_list` | List active SSH sessions and their status |
| `ssh_session_close` | Close one or all (`all`) SSH sessions |
| `ssh_execute` | Run a command in the server's default persistent session |
| `ssh_exec_batch` | Run multiple commands sequentially in one call |
| `ssh_connection_status` | Inspect / reconnect / disconnect / clear the connection pool |
| `ssh_health_check` | Server health check |
| `ssh_history` | Query command execution history |
| `ssh_upload` | Upload a local file to the remote host over SFTP |
| `ssh_download` | Download a remote file to the local machine over SFTP |

## Connecting any AI agent

### 1. Stdio MCP (recommended; Claude Code / Cursor / Antigravity / Windsurf / Cline)

```json
{
  "mcpServers": {
    "agy-ssh": {
      "command": "node",
      "args": ["<path-to>\\agy-ssh-desktop\\mcp-server.mjs"]
    }
  }
}
```

### 2. OpenAI Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.agy-ssh]
command = "node"
args = ["<path-to>\\agy-ssh-desktop\\mcp-server.mjs"]
```

### 3. Streamable HTTP MCP (Claude Code / Cursor / SDK / scripts)

```bash
claude mcp add --transport http agy-ssh http://127.0.0.1:18762/mcp
```

Or JSON config:

```json
{
  "mcpServers": {
    "agy-ssh": {
      "type": "http",
      "url": "http://127.0.0.1:18762/mcp"
    }
  }
}
```

### 4. Legacy SSE MCP (Dify / n8n / older clients)

Use the SSE URL `http://127.0.0.1:18762/sse` directly. With mandatory authentication enabled, copy the tokenized URL or Bearer header from the MCP dialog in the desktop app.

## Environment variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `AGY_SSH_DATA_DIR` | `~/.agy-ssh` | Directory for server config, encrypted credentials and logs |
| `AGY_SSH_DESKTOP_PORT` | `18762` | Port of the desktop backend and HTTP/SSE MCP server |
| `AGY_SSH_MCP_REQUIRE_AUTH` | `0` | Set to `1` to require a Bearer Token for non-browser HTTP/SSE MCP requests |
| `AGY_SSH_MCP_NO_FALLBACK` | `0` | Set to `1` to prevent Stdio MCP from falling back to the headless backend when the desktop app is not running |
| `AGY_SSH_IDLE_TIMEOUT_MS` | `1800000` | Idle session reclamation time in milliseconds (`0` disables) |
