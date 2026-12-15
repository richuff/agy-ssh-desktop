import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "agy-ssh-desktop-test-"));
const TEST_PORT_FILE = path.join(TMP_DIR, "desktop-port.json");

process.env.AGY_SSH_DATA_DIR = TMP_DIR;
process.env.AGY_SSH_PORT_FILE = TEST_PORT_FILE;

const { startBackendServer, stopBackendServer } = await import("../backend/server.mjs");

function httpReq({ port, method = "GET", pathname = "/", headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const payload = body === null ? null : (typeof body === "string" ? body : JSON.stringify(body));
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: pathname,
        method,
        headers: {
          ...(payload !== null ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (c) => { data += c; });
        res.on("end", () => {
          let jsonBody = null;
          try { jsonBody = data ? JSON.parse(data) : null; } catch {}
          resolve({ statusCode: res.statusCode, headers: res.headers, text: data, json: jsonBody });
        });
      }
    );
    req.on("error", reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

function runStdioMcp({ env, messages, useContentLength = false }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, "mcp-server.mjs")], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    const responses = [];
    let stderr = "";
    let buf = Buffer.alloc(0);
    const expectedResponses = messages.filter((m) => m.id !== undefined).length;
    let settled = false;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { child.stdin.end(); } catch {}
      try { child.kill("SIGTERM"); } catch {}
      if (err) reject(err);
      else resolve({ responses, stderr });
    };

    const timer = setTimeout(() => {
      finish(new Error(`Stdio MCP timed out (got ${responses.length}/${expectedResponses}). stderr=${stderr}`));
    }, 15000);

    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
    child.on("error", finish);

    child.stdout.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (true) {
        if (useContentLength) {
          const headerEnd = buf.indexOf("\r\n\r\n");
          if (headerEnd === -1) break;
          const m = buf.subarray(0, headerEnd).toString("ascii").match(/Content-Length:\s*(\d+)/i);
          if (!m) return finish(new Error("Invalid Content-Length from stdio MCP: " + buf.toString("utf8")));
          const len = Number(m[1]);
          if (buf.length < headerEnd + 4 + len) break;
          const body = buf.subarray(headerEnd + 4, headerEnd + 4 + len).toString("utf8");
          buf = buf.subarray(headerEnd + 4 + len);
          responses.push(JSON.parse(body));
        } else {
          const idx = buf.indexOf("\n");
          if (idx === -1) break;
          const line = buf.subarray(0, idx).toString("utf8").trim();
          buf = buf.subarray(idx + 1);
          if (line) responses.push(JSON.parse(line));
        }
        if (responses.length >= expectedResponses) {
          finish(null);
          return;
        }
      }
    });

    for (const msg of messages) {
      const payload = JSON.stringify(msg);
      if (useContentLength) {
        child.stdin.write(`Content-Length: ${Buffer.byteLength(payload, "utf8")}\r\n\r\n${payload}`);
      } else {
        child.stdin.write(payload + "\n");
      }
    }
  });
}

let backend = null;

test.before(async () => {
  backend = await startBackendServer({ port: 0, host: "127.0.0.1", writePortFile: true, portFallback: false });
});

test.after(async () => {
  await stopBackendServer();
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch {}
});

test("Backend REST API auth, server CRUD, and MCP info/settings", async () => {
  const unauth = await httpReq({ port: backend.port, pathname: "/api/servers" });
  assert.equal(unauth.statusCode, 401);

  const status = await httpReq({ port: backend.port, pathname: "/api/status" });
  assert.equal(status.statusCode, 200);
  assert.equal(status.json.ok, true);
  assert.equal(status.json.app, "agy-ssh-desktop");
  assert.equal(status.json.port, backend.port);

  const add = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/api/servers",
    headers: { "X-Agy-Ssh-Token": backend.token },
    body: { name: "test-box", hostname: "10.0.0.10", port: 2222, user: "ops", group: "测试" },
  });
  assert.equal(add.statusCode, 200);
  assert.equal(add.json.ok, true);
  assert.ok(add.json.servers.some((s) => s.name === "test-box"));

  const mcpInfo = await httpReq({
    port: backend.port,
    pathname: "/api/mcp/info",
    headers: { "X-Agy-Ssh-Token": backend.token },
  });
  assert.equal(mcpInfo.statusCode, 200);
  assert.equal(mcpInfo.json.ok, true);
  assert.equal(mcpInfo.json.toolsCount, 12);
  assert.equal(mcpInfo.json.mcpHttpUrl, `http://127.0.0.1:${backend.port}/mcp`);
  assert.equal(mcpInfo.json.mcpSseUrl, `http://127.0.0.1:${backend.port}/sse`);
});

test("Streamable HTTP MCP (/mcp) full handshake, tools/list, tools/call, and security guards", async () => {
  // 1. Initialize
  const initRes = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/mcp",
    body: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {} } },
  });
  assert.equal(initRes.statusCode, 200);
  assert.equal(initRes.json.result.protocolVersion, "2025-03-26");
  assert.equal(initRes.json.result.serverInfo.name, "agy-ssh-desktop");
  const sessionId = initRes.headers["mcp-session-id"];
  assert.ok(sessionId && sessionId.length > 8);

  // 2. Notification -> 202 Accepted
  const notifRes = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/mcp",
    headers: { "Mcp-Session-Id": sessionId },
    body: { jsonrpc: "2.0", method: "notifications/initialized" },
  });
  assert.equal(notifRes.statusCode, 202);

  // 3. tools/list
  const listRes = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/mcp",
    headers: { "Mcp-Session-Id": sessionId },
    body: { jsonrpc: "2.0", id: 2, method: "tools/list" },
  });
  assert.equal(listRes.statusCode, 200);
  const toolNames = listRes.json.result.tools.map((t) => t.name);
  assert.equal(toolNames.length, 12);
  assert.ok(toolNames.includes("ssh_list_servers"));
  assert.ok(toolNames.includes("ssh_session_start"));
  assert.ok(toolNames.includes("ssh_execute"));
  assert.ok(toolNames.includes("ssh_upload"));

  // 4. tools/call ssh_list_servers
  const callRes = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/mcp",
    headers: { "Mcp-Session-Id": sessionId },
    body: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "ssh_list_servers", arguments: {} } },
  });
  assert.equal(callRes.statusCode, 200);
  const servers = JSON.parse(callRes.json.result.content[0].text);
  assert.ok(servers.some((s) => s.name === "test-box" && s.host === "10.0.0.10" && s.port === 2222));

  // 5. Security: DNS rebinding Host block
  const evilHost = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/mcp",
    headers: { Host: "evil.example.com" },
    body: { jsonrpc: "2.0", id: 4, method: "ping" },
  });
  assert.equal(evilHost.statusCode, 403);

  // 6. Security: Browser Origin requires Bearer token
  const browserNoToken = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/mcp",
    headers: { Origin: "http://127.0.0.1:5173" },
    body: { jsonrpc: "2.0", id: 5, method: "ping" },
  });
  assert.equal(browserNoToken.statusCode, 401);

  // 7. Toggle requireAuth = true -> enforce Bearer token even for native clients
  await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/api/mcp/settings",
    headers: { "X-Agy-Ssh-Token": backend.token },
    body: { requireAuth: true },
  });

  const denied = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/mcp",
    body: { jsonrpc: "2.0", id: 6, method: "ping" },
  });
  assert.equal(denied.statusCode, 401);

  const allowed = await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/mcp",
    headers: { Authorization: `Bearer ${backend.mcpToken}` },
    body: { jsonrpc: "2.0", id: 7, method: "ping" },
  });
  assert.equal(allowed.statusCode, 200);
  assert.deepEqual(allowed.json.result, {});

  // Restore default loopback open mode
  await httpReq({
    port: backend.port,
    method: "POST",
    pathname: "/api/mcp/settings",
    headers: { "X-Agy-Ssh-Token": backend.token },
    body: { requireAuth: false },
  });

  // 8. DELETE /mcp closes session
  const delRes = await httpReq({
    port: backend.port,
    method: "DELETE",
    pathname: "/mcp",
    headers: { "Mcp-Session-Id": sessionId },
  });
  assert.equal(delRes.statusCode, 204);
});

test("Legacy HTTP+SSE MCP (/sse + /messages) delivers JSON-RPC responses over SSE", async () => {
  await new Promise((resolve, reject) => {
    const req = http.get({ hostname: "127.0.0.1", port: backend.port, path: "/sse" }, (res) => {
      assert.equal(res.statusCode, 200);
      res.setEncoding("utf8");
      let buffer = "";
      let posted = false;

      res.on("data", async (chunk) => {
        buffer += chunk;
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() || "";

        for (const block of blocks) {
          const lines = block.split("\n");
          const eventLine = lines.find((l) => l.startsWith("event:"));
          const dataLine = lines.find((l) => l.startsWith("data:"));
          if (!eventLine || !dataLine) continue;
          const ev = eventLine.slice(6).trim();
          const data = dataLine.slice(5).trim();

          if (ev === "endpoint" && !posted) {
            posted = true;
            const postRes = await httpReq({
              port: backend.port,
              method: "POST",
              pathname: data,
              body: { jsonrpc: "2.0", id: 99, method: "tools/list" },
            });
            assert.equal(postRes.statusCode, 202);
          } else if (ev === "message") {
            const msg = JSON.parse(data);
            assert.equal(msg.id, 99);
            assert.equal(msg.result.tools.length, 12);
            req.destroy();
            resolve();
          }
        }
      });
    });
    req.on("error", (err) => {
      if (err.code === "ECONNRESET") return;
      reject(err);
    });
  });
});

test("Stdio MCP bridge connects live to running desktop backend via desktop-port.json", async () => {
  assert.ok(fs.existsSync(TEST_PORT_FILE));
  const { responses } = await runStdioMcp({
    env: { AGY_SSH_DATA_DIR: TMP_DIR, AGY_SSH_PORT_FILE: TEST_PORT_FILE },
    messages: [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "ssh_list_servers", arguments: {} } },
    ],
  });
  assert.equal(responses.length, 2);
  assert.equal(responses[0].result.serverInfo.name, "agy-ssh-desktop");
  const servers = JSON.parse(responses[1].result.content[0].text);
  assert.ok(servers.some((s) => s.name === "test-box"));
});

test("Stdio MCP bridge transparently falls back to headless backend when GUI is not running (Content-Length framed)", async () => {
  const missingPortFile = path.join(TMP_DIR, "nonexistent-port.json");
  const { responses } = await runStdioMcp({
    env: { AGY_SSH_DATA_DIR: TMP_DIR, AGY_SSH_PORT_FILE: missingPortFile },
    useContentLength: true,
    messages: [
      { jsonrpc: "2.0", id: 10, method: "initialize", params: { protocolVersion: "2024-11-05" } },
      { jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "ssh_list_servers", arguments: {} } },
    ],
  });
  assert.equal(responses.length, 2);
  const servers = JSON.parse(responses[1].result.content[0].text);
  assert.ok(servers.some((s) => s.name === "test-box"));
});
