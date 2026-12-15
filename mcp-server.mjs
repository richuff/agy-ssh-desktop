#!/usr/bin/env node
/**
 * mcp-server.mjs — Universal Stdio MCP Server for AGY SSH Desktop
 *
 * Works with ANY MCP-compatible AI Agent (Claude Code, Codex, Cursor, Antigravity,
 * Windsurf, Cline, Zed, OpenAI Agents SDK, LangChain, etc.):
 *
 * 1. Auto-discovers the running AGY SSH Electron Desktop app via ~/.agy-ssh/desktop-port.json
 *    so commands & sessions share the exact same persistent SSH pool and sync LIVE in the GUI.
 * 2. If the Electron GUI is not open, transparently boots an embedded headless backend
 *    (sharing ~/.agy-ssh servers & encrypted credentials) unless AGY_SSH_MCP_NO_FALLBACK=1.
 * 3. Supports both newline-delimited JSON-RPC 2.0 and Content-Length framed messages.
 */

// Protect stdout strictly for JSON-RPC frames; redirect incidental logs to stderr.
const rawStdoutWrite = process.stdout.write.bind(process.stdout);
console.log = (...args) => process.stderr.write(args.join(" ") + "\n");
console.info = (...args) => process.stderr.write(args.join(" ") + "\n");
console.warn = (...args) => process.stderr.write(args.join(" ") + "\n");

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createMcpHandler } from "./backend/mcp-core.mjs";

const DATA_DIR = process.env.AGY_SSH_DATA_DIR || path.join(os.homedir(), ".agy-ssh");
const PORT_FILE = process.env.AGY_SSH_PORT_FILE || path.join(DATA_DIR, "desktop-port.json");
const ALLOW_FALLBACK = process.env.AGY_SSH_MCP_NO_FALLBACK !== "1";

let cachedPortInfo = null;
let cachedPortMtime = -1;
let fallbackBackend = null;
let fallbackBootPromise = null;

function readDesktopPortInfo() {
  // Optional explicit override via env
  const envPort = Number(process.env.AGY_SSH_DESKTOP_PORT || process.env.AGY_SSH_PORT);
  const envToken = process.env.AGY_SSH_TOKEN || process.env.AGY_SSH_MCP_TOKEN || "";
  if (Number.isFinite(envPort) && envPort > 0 && envToken) {
    return { port: envPort, token: envToken, source: "env" };
  }

  try {
    if (fs.existsSync(PORT_FILE)) {
      const mtime = fs.statSync(PORT_FILE).mtimeMs;
      if (cachedPortInfo !== null && mtime === cachedPortMtime) return cachedPortInfo;
      const data = JSON.parse(fs.readFileSync(PORT_FILE, "utf8"));
      if (data && Number(data.port) > 0) {
        cachedPortInfo = {
          port: Number(data.port),
          token: typeof data.token === "string" ? data.token : "",
          pid: Number(data.pid) || 0,
          source: "desktop",
        };
        cachedPortMtime = mtime;
        return cachedPortInfo;
      }
    }
  } catch {}
  cachedPortInfo = null;
  cachedPortMtime = -1;
  return null;
}

function httpJsonRequest({ port, token }, method, pathname, body = null, timeoutMs = 305000) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    let settled = false;
    let response;
    let timer;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(value);
    };
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: pathname,
        method,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          ...(token ? { "X-Agy-Ssh-Token": token } : {}),
          ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        response = res;
        let data = "";
        let bytes = 0;
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          if (settled) return;
          bytes += Buffer.byteLength(chunk);
          if (bytes > 32 * 1024 * 1024) {
            finish(new Error("agy-ssh-desktop 后端响应超过 32 MiB 限制"));
            res.destroy();
            req.destroy();
            return;
          }
          data += chunk;
        });
        res.on("end", () => {
          let parsed;
          try { parsed = JSON.parse(data || "{}"); }
          catch { parsed = { ok: false, error: data || `HTTP ${res.statusCode}` }; }
          finish(null, { statusCode: res.statusCode, parsed });
        });
        res.on("error", (err) => finish(Object.assign(new Error(`agy-ssh-desktop 后端响应失败: ${err.message}`), { code: err.code })));
        res.on("aborted", () => finish(new Error("agy-ssh-desktop 后端响应中途断开")));
        res.on("close", () => {
          if (!res.complete) finish(new Error("agy-ssh-desktop 后端响应未完成"));
        });
      }
    );
    req.on("error", (err) => {
      finish(Object.assign(new Error(`无法连接 agy-ssh-desktop 后端服务 (127.0.0.1:${port}): ${err.message}`), { code: err.code }));
    });
    timer = setTimeout(() => {
      finish(new Error("请求 agy-ssh-desktop 后端服务超时（远端命令可能仍在执行）"));
      response?.destroy();
      req.destroy();
    }, timeoutMs);
    if (payload) req.write(payload);
    req.end();
  });
}

async function ensureFallbackBackend() {
  if (fallbackBackend) return fallbackBackend;
  if (!fallbackBootPromise) {
    fallbackBootPromise = (async () => {
      const mod = await import("./backend/server.mjs");
      const instance = await mod.startBackendServer({
        port: 0,
        host: "127.0.0.1",
        writePortFile: false,
        portFallback: false,
      });
      fallbackBackend = {
        port: instance.port,
        token: instance.token,
        stop: instance.stop,
        sessionManager: mod.sessionManager,
      };
      return fallbackBackend;
    })().catch((err) => {
      fallbackBootPromise = null;
      throw err;
    });
  }
  return fallbackBootPromise;
}

async function apiRequest(method, pathname, body = null, timeoutMs = 305000) {
  const hasActiveFallbackSessions =
    fallbackBackend && fallbackBackend.sessionManager && fallbackBackend.sessionManager.list().length > 0;

  // Prefer the live Electron desktop backend unless this stdio process already holds active fallback sessions.
  const desktop = !hasActiveFallbackSessions ? readDesktopPortInfo() : null;
  if (desktop) {
    try {
      const { statusCode, parsed } = await httpJsonRequest(desktop, method, pathname, body, timeoutMs);
      // If token mismatched (stale port file reused by another process), fall through to fallback
      if (statusCode !== 401 || !ALLOW_FALLBACK) {
        return parsed;
      }
    } catch (err) {
      const connRefused = err?.code === "ECONNREFUSED" || err?.code === "ECONNRESET" || err?.code === "ENOTFOUND";
      if (!connRefused || !ALLOW_FALLBACK) {
        throw err;
      }
      // Desktop port file is stale; invalidate cache and fall back to embedded headless backend
      cachedPortInfo = null;
      cachedPortMtime = -1;
    }
  }

  if (!ALLOW_FALLBACK) {
    throw new Error("未检测到运行中的 AGY SSH Desktop 应用，请先启动桌面端或取消 AGY_SSH_MCP_NO_FALLBACK=1");
  }

  const embedded = await ensureFallbackBackend();
  const { parsed } = await httpJsonRequest(embedded, method, pathname, body, timeoutMs);
  return parsed;
}

const mcpHandler = createMcpHandler({
  apiRequest,
  serverInfo: { name: "agy-ssh-desktop", version: "2.1.0" },
});

let useContentLengthFraming = false;

function writeJsonRpc(obj) {
  try {
    const payload = JSON.stringify(obj);
    if (useContentLengthFraming) {
      const byteLen = Buffer.byteLength(payload, "utf8");
      rawStdoutWrite(`Content-Length: ${byteLen}\r\n\r\n${payload}`);
    } else {
      rawStdoutWrite(payload + "\n");
    }
  } catch {}
}

function dispatchMessage(raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (e) {
    writeJsonRpc({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: " + e.message } });
    return;
  }

  const run = async () => {
    if (Array.isArray(msg)) {
      const responses = [];
      for (const item of msg) {
        const resp = await mcpHandler.handleJsonRpc(item);
        if (resp !== null) responses.push(resp);
      }
      if (responses.length > 0) writeJsonRpc(responses);
      return;
    }
    const resp = await mcpHandler.handleJsonRpc(msg);
    if (resp !== null) writeJsonRpc(resp);
  };

  run().catch((err) => {
    if (msg && !Array.isArray(msg) && msg.id !== undefined) {
      writeJsonRpc({
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32603, message: err?.message || "Internal error" },
      });
    }
  });
}

let inputBuffer = Buffer.alloc(0);

process.stdin.on("data", (chunk) => {
  inputBuffer = Buffer.concat([inputBuffer, chunk]);

  while (true) {
    if (inputBuffer.subarray(0, 15).toString("ascii").toLowerCase() === "content-length:") {
      const headerEnd = inputBuffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) break;
      const match = inputBuffer.subarray(0, headerEnd).toString("ascii").match(/content-length:\s*(\d+)/i);
      if (!match) {
        inputBuffer = inputBuffer.subarray(headerEnd + 4);
        writeJsonRpc({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid Content-Length header" } });
        continue;
      }
      useContentLengthFraming = true;
      const len = parseInt(match[1], 10);
      const totalLen = headerEnd + 4 + len;
      if (inputBuffer.length < totalLen) break;
      const body = inputBuffer.subarray(headerEnd + 4, totalLen);
      inputBuffer = inputBuffer.subarray(totalLen);
      dispatchMessage(body.toString("utf8"));
    } else {
      const newlineIndex = inputBuffer.indexOf("\n");
      if (newlineIndex === -1) break;
      const line = inputBuffer.subarray(0, newlineIndex).toString("utf8").trim();
      inputBuffer = inputBuffer.subarray(newlineIndex + 1);
      if (line) dispatchMessage(line);
    }
  }
});

async function cleanupAndExit(code = 0) {
  try {
    if (fallbackBackend) await fallbackBackend.stop();
  } catch {}
  process.exit(code);
}

process.stdin.on("end", () => { void cleanupAndExit(0); });
process.on("SIGTERM", () => { void cleanupAndExit(0); });
process.on("SIGINT", () => { void cleanupAndExit(0); });
