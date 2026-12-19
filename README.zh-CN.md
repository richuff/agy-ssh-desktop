[English](README.md) | 简体中文

# AGY SSH Desktop (Electron)

将 [`agy-ssh`](../agy-ssh) 全量移植为独立 **Electron 桌面应用**，保留 100% 一致的功能与界面样式，并同时通过 **Stdio MCP**、**Streamable HTTP MCP**、**Legacy HTTP+SSE MCP** 三种标准协议暴露全部 12 个 SSH MCP 工具，可供任意 AI Agent（Claude Code、Codex、Cursor、Antigravity、Windsurf、Cline、Dify、n8n、OpenAI Agents SDK、LangChain 等）无缝调用。

## 核心特性

- **1:1 界面与功能移植**：完整保留 `agy-ssh` 全部能力与视觉设计（深浅色主题切换、多会话标签页隔离、命令行与输出语法高亮、远程 SFTP 文件管理器、拖拽上传、代码/图片文件预览与右上角图标工具栏、凭据 AES-256-GCM 加密管理、主机指纹校验与命令历史）。
- **零迁移复用数据**：默认共享 `~/.agy-ssh`（直接继承 `servers.json`、`credentials.json`、`known_hosts.json`、`history.json`），同时使用独立默认端口 `18762`（端口被占用时自动顺延）和独立运行文件 `~/.agy-ssh/desktop-port.json`，与 Antigravity 插件共存零冲突。
- **全协议 MCP 暴露 + 实时终端联动**：
  1. **Stdio MCP (`mcp-server.mjs`)**：桌面端打开时自动发现并连接桌面端长会话池，Agent 执行的命令实时同步显示到桌面端终端（带 `🤖 MCP` 徽标）；桌面端关闭时自动无感降级到本地无头后端，不中断 Agent 工作。
  2. **Streamable HTTP MCP (`http://127.0.0.1:18762/mcp`)**：标准 MCP HTTP 端点，支持 `Mcp-Session-Id` 与批量 JSON-RPC。
  3. **Legacy HTTP+SSE MCP (`http://127.0.0.1:18762/sse`)**：兼容旧版 SSE MCP 客户端。
- **桌面端一键复制 MCP 配置**：点击右上角 **MCP** 按钮即可查看运行状态、一键复制各类客户端 JSON / CLI 接入配置，并支持开启/关闭 Bearer Token 强制鉴权与 Token 轮换。

## 快速启动

```bash
# 启动 Electron 桌面端（内置本地 HTTP API + HTTP/SSE MCP 服务）
npm start

# 仅以无头模式运行后端 + HTTP/SSE MCP（不启动 GUI）
npm run server

# 运行自动化测试
npm test

# 打包 Windows 便携版 / 安装包
npm run dist:portable
npm run dist:win
```

## 暴露的 12 个 MCP 工具

| 工具名 | 说明 |
| :--- | :--- |
| `ssh_list_servers` | 列出已配置的 SSH 服务器 |
| `ssh_session_start` | 开启持久化交互式 Shell 会话并返回短别名与 ID |
| `ssh_session_send` | 在指定持久化会话中执行命令（保留 cwd 与环境变量） |
| `ssh_session_list` | 列出活跃 SSH 会话及状态 |
| `ssh_session_close` | 关闭单个或全部（`all`）SSH 会话 |
| `ssh_execute` | 在服务器默认持久会话中执行命令 |
| `ssh_exec_batch` | 批量顺序执行多条命令 |
| `ssh_connection_status` | 查看/重连/断开/清理连接池 |
| `ssh_health_check` | 服务器健康检查 |
| `ssh_history` | 查询命令执行历史 |
| `ssh_upload` | SFTP 上传本地文件到远端 |
| `ssh_download` | SFTP 下载远端文件到本地 |

## 任意 AI Agent 接入示例

### 1. Stdio MCP（通用推荐：Claude Code / Cursor / Antigravity / Windsurf / Cline）

```json
{
  "mcpServers": {
    "agy-ssh": {
      "command": "node",
      "args": ["D:\\Mygit\\agy-ssh-desktop\\mcp-server.mjs"]
    }
  }
}
```

### 2. OpenAI Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.agy-ssh]
command = "node"
args = ["D:\\Mygit\\agy-ssh-desktop\\mcp-server.mjs"]
```

### 3. Streamable HTTP MCP（Claude Code / Cursor / SDK / 脚本）

```bash
claude mcp add --transport http agy-ssh http://127.0.0.1:18762/mcp
```

或 JSON 配置：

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

### 4. Legacy SSE MCP（Dify / n8n / 旧版客户端）

直接填写 SSE 地址：`http://127.0.0.1:18762/sse`（开启强制鉴权后可在桌面端 MCP 弹窗一键复制带 Token 地址或 Bearer Header）。

## 环境变量

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `AGY_SSH_DATA_DIR` | `~/.agy-ssh` | 服务器配置、加密凭据与日志目录 |
| `AGY_SSH_DESKTOP_PORT` | `18762` | 桌面端后端与 HTTP/SSE MCP 监听端口 |
| `AGY_SSH_MCP_REQUIRE_AUTH` | `0` | 设为 `1` 强制本机非浏览器 HTTP/SSE MCP 携带 Bearer Token |
| `AGY_SSH_MCP_NO_FALLBACK` | `0` | 设为 `1` 禁止 Stdio MCP 在桌面端未运行时降级为无头后端 |
| `AGY_SSH_IDLE_TIMEOUT_MS` | `1800000` | 空闲会话自动回收时间（毫秒，`0` 禁用） |
