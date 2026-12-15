#!/usr/bin/env node
/**
 * server.mjs — agy-ssh 本地 HTTP 后端（支持长期持久化会话与 MCP 联动）
 *
 * API：
 *   GET    /api/status
 *   GET|POST|PUT|DELETE  /api/servers            服务器增删改查
 *   GET|POST|DELETE      /api/credentials        凭据（角色）管理
 *   POST   /api/exec                            执行命令（支持持久化会话与一次性模式）
 *   POST   /api/test                            测试连接
 *   GET    /api/history
 *   POST   /api/known-hosts/remove
 *   POST   /api/sessions/start                  开启持久化交互式 Shell 会话
 *   POST   /api/sessions/send                   在持久化会话中发送命令（保留 cwd、环境变量）
 *   GET|POST /api/sessions/list                 查询活跃持久化会话列表
 *   POST   /api/sessions/close                  关闭持久化会话
 *   POST   /api/connection/status               连接池状态与重连管理
 *   POST   /api/health-check                    服务器健康状态与指标检查
 *   POST   /api/sftp/upload                     SFTP 文件上传
 *   POST   /api/sftp/download                   SFTP 文件下载
 *   GET|POST /api/files, /api/files/list        远程文件管理器目录列表
 *   POST   /api/files/upload                    远程文件拖拽/Base64上传
 *   POST   /api/files/mkdir                     远程新建文件夹
 *   POST   /api/files/delete                    远程删除文件或空目录
 *   GET|POST /api/files/read, /api/files/download 远程读取/下载文件 (Base64)
 *
 * 会话持久性：
 *   - 保持长连接池与持久 Shell 流
 *   - 启用 SSH2 keepalive ping（15s），防止空闲超时被远程断开
 *   - 掉线时自动重连并恢复就绪状态
 *   - 除非 Antigravity 宿主重启（本 Sidecar 进程退出），否则会话持续存活
 */
import http from "node:http";
import { StringDecoder } from "node:string_decoder";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
const require = createRequire(import.meta.url);
let ssh2 = null;
try { ssh2 = require("ssh2"); } catch (e) { console.error("[agy-ssh-desktop] ssh2 未加载:", e.message); }
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, writeFile, existsSync, appendFileSync, mkdirSync, renameSync, rmSync, readdirSync, lstatSync, chmodSync } from "node:fs";
import { homedir, hostname as osHostname } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createMcpHandler } from "./mcp-core.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = process.env.AGY_SSH_DATA_DIR || path.join(homedir(), ".agy-ssh");
const SERVERS_FILE = path.join(DATA_DIR, "servers.json");
const CREDS_FILE = path.join(DATA_DIR, "credentials.json");
const AUDIT_LOG = path.join(DATA_DIR, "audit.log");
const HISTORY_FILE = path.join(DATA_DIR, "history.json");
const KNOWN_HOSTS_FILE = path.join(DATA_DIR, "known_hosts.json");
const TERMINAL_LOGS_FILE = path.join(DATA_DIR, "desktop-terminal-logs.json");
const LEGACY_TERMINAL_LOGS_FILE = path.join(DATA_DIR, "terminal-logs.json");
const MCP_CONFIG_FILE = path.join(DATA_DIR, "desktop-mcp.json");
const PORT_FILE = process.env.AGY_SSH_PORT_FILE || path.join(DATA_DIR, "desktop-port.json");

mkdirSync(DATA_DIR, { recursive: true });

function loadOrCreateMcpConfig() {
  try {
    if (existsSync(MCP_CONFIG_FILE)) {
      const parsed = JSON.parse(readFileSync(MCP_CONFIG_FILE, "utf8"));
      if (parsed && typeof parsed.token === "string" && parsed.token.length >= 16) {
        return {
          token: parsed.token,
          requireAuth: Boolean(parsed.requireAuth),
        };
      }
    }
  } catch {}
  const cfg = {
    token: randomBytes(24).toString("hex"),
    requireAuth: process.env.AGY_SSH_MCP_REQUIRE_AUTH === "1",
  };
  saveMcpConfig(cfg);
  return cfg;
}

function saveMcpConfig(cfg) {
  try {
    const tmp = `${MCP_CONFIG_FILE}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ token: cfg.token, requireAuth: !!cfg.requireAuth }, null, 2), { mode: 0o600 });
    renameSync(tmp, MCP_CONFIG_FILE);
    try { chmodSync(MCP_CONFIG_FILE, 0o600); } catch {}
  } catch {}
}

let mcpConfig = loadOrCreateMcpConfig();

/* ---------------- 凭据加解密 ----------------
 * AES-256-GCM，密钥由机器信息派生（用户名 + hostname + 固定盐）。
 */
const KEY = createHash("sha256")
  .update([process.env.USERNAME || process.env.USER || "user",
           process.env.COMPUTERNAME || osHostname(),
           "agy-ssh-v2"].join("|"))
  .digest();

function encrypt(text) {
  if (!text) return "";
  try {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", KEY, iv);
    const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
    const tag = c.getAuthTag();
    return "aes:" + Buffer.concat([iv, tag, enc]).toString("base64");
  } catch (e) {
    return "b64:" + Buffer.from(text, "utf8").toString("base64");
  }
}

function decrypt(stored) {
  if (!stored) return "";
  const kind = stored.split(":")[0];
  const val = stored.slice(kind.length + 1);
  if (kind === "aes") {
    try {
      const raw = Buffer.from(val, "base64");
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 28);
      const enc = raw.subarray(28);
      const d = createDecipheriv("aes-256-gcm", KEY, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
    } catch (e) {
      console.error("[agy-ssh] 解密失败:", e.message);
      return "";
    }
  }
  if (kind === "b64" || kind === "plain") return Buffer.from(val, "base64").toString("utf8");
  return stored;
}

/* ---------------- 存储 ---------------- */
function readJson(file, def, validate) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") {
      try {
        lstatSync(file);
      } catch (statErr) {
        if (statErr.code === "ENOENT") return def;
        throw statErr;
      }
      // A dangling symlink is an existing user configuration, not first run.
    }
    throw err;
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new Error(`JSON 文件损坏，未覆盖原文件: ${file}`, { cause: err });
  }
  if (validate && !validate(value)) {
    throw new Error(`JSON 文件结构无效，未覆盖原文件: ${file}`);
  }
  return value;
}
function isRecordList(value) {
  return Array.isArray(value) && value.every((item) => item !== null && typeof item === "object" && !Array.isArray(item));
}
function writeJson(file, obj) {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, JSON.stringify(obj, null, 2), { encoding: "utf8", flag: "wx" });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

let serversCache = undefined;
let credsCache = undefined;
function loadServers() {
  if (serversCache === undefined) serversCache = readJson(SERVERS_FILE, null, isRecordList);
  return structuredClone(serversCache);
}
function saveServers(list) {
  const snapshot = structuredClone(list);
  writeJson(SERVERS_FILE, snapshot);
  serversCache = snapshot;
}
function loadCreds() {
  if (credsCache === undefined) credsCache = readJson(CREDS_FILE, [], isRecordList);
  return structuredClone(credsCache);
}
function saveCreds(list) {
  const snapshot = structuredClone(list);
  writeJson(CREDS_FILE, snapshot);
  credsCache = snapshot;
}

/* ---------------- 首次/增量从 ~/.ssh/config 导入 (支持 Include 与 ProxyJump) ---------------- */
function parseSSHConfigFile(filePath, out, visited, depth = 0) {
  if (depth > 3 || visited.has(filePath) || !existsSync(filePath)) return;
  visited.add(filePath);
  const text = readFileSync(filePath, "utf8");
  let cur = null;
  const sshDir = path.join(homedir(), ".ssh");
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = line.match(/^(\S+)\s+(.+)$/);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "include") {
      if (cur) { out.push(cur); cur = null; }
      for (const pat of v.split(/\s+/)) {
        const cleanPat = pat.replace(/^"|"$/g, "").replace(/^~(?=[\\/]|$)/, homedir());
        const absPat = path.isAbsolute(cleanPat) ? cleanPat : path.join(sshDir, cleanPat);
        if (absPat.includes("*")) {
          const dir = path.dirname(absPat);
          const baseRe = new RegExp("^" + path.basename(absPat).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$");
          if (existsSync(dir)) {
            try {
              for (const entry of readdirSync(dir)) {
                if (baseRe.test(entry)) parseSSHConfigFile(path.join(dir, entry), out, visited, depth + 1);
              }
            } catch {}
          }
        } else {
          parseSSHConfigFile(absPat, out, visited, depth + 1);
        }
      }
    } else if (k === "host") {
      if (cur) out.push(cur);
      cur = { name: v, hostname: v, user: "", port: 22, identityFile: "" };
    } else if (cur) {
      if (k === "hostname") cur.hostname = v;
      else if (k === "user") cur.user = v;
      else if (k === "port") cur.port = Number(v) || 22;
      else if (k === "identityfile") cur.identityFile = v.replace(/^"|"$/g, "");
      else if (k === "proxyjump") cur.proxyJump = v;
    }
  }
  if (cur) out.push(cur);
}

function importSSHConfig() {
  const f = path.join(homedir(), ".ssh", "config");
  const out = [];
  parseSSHConfigFile(f, out, new Set(), 0);
  return out.filter((s) => s.name && !s.name.includes("*"));
}

function ensureServers() {
  let s = loadServers();
  if (s === null) {
    s = importSSHConfig();
    saveServers(s);
    audit({ action: "import-ssh-config", count: s.length });
  }
  return s;
}

/* ---------------- 安全 ---------------- */
const DENY = [
  { re: /(?:^|[;&|\n]\s*)(?:sudo\s+)?rm\b(?=.*\s(?:-[a-zA-Z]*[rR][a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*[rR]|--recursive\b.*--force\b|--force\b.*--recursive\b|-r\s+-f|-f\s+-r))(?:\s+--(?!\S))?.*\s+(?:[\/\\]\*?|\*|~|\$HOME)(?:\s|$|[;&|])/i, reason: "rm-root-or-wildcard" },
  { re: /(?:^|[;&|\n]\s*)(?:sudo\s+)?mkfs(?:\.[a-z0-9]+)?\b/i, reason: "mkfs" },
  { re: /(?:^|[;&|\n]\s*)(?:sudo\s+)?wipefs\b/i, reason: "wipefs" },
  { re: /(?:^|[;&|\n]\s*)(?:sudo\s+)?parted\b.*\bmklabel\b/i, reason: "parted-mklabel" },
  { re: /\bdd\b.*\bof=\/dev\/(?:sd[a-z]|nvme\d+n\d+|vd[a-z]|xvd[a-z]|hd[a-z]|mmcblk\d+|disk)/i, reason: "dd-raw-device" },
  { re: />\s*\/dev\/(?:sd[a-z]|nvme\d+n\d+|vd[a-z]|xvd[a-z]|hd[a-z]|mmcblk\d+|disk)/i, reason: "redirect-raw-device" },
  { re: /([a-zA-Z_:$][a-zA-Z0-9_]*)\s*\(\s*\)\s*\{[^}]*\1\s*\|\s*\1\s*&/i, reason: "fork-bomb" },
  { re: /(?:^|[;&|\n]\s*)(?:sudo\s+)?chmod\b(?=.*\s(?:-R|--recursive)\b)(?=.*\b0?777\b).*\s+\/(?:\s|$|[;&|])/i, reason: "chmod-777-root" },
  { re: /(?:^|[;&|\n]\s*)(?:sudo\s+)?(?:shutdown|reboot|poweroff|halt|telinit\s+0|init\s+0|systemctl\s+(?:poweroff|halt|reboot))\b/i, reason: "power-control" },
];
function checkCommand(cmd) {
  for (const { re, reason } of DENY) if (re.test(cmd)) return reason;
  return null;
}

const MAX_STREAM_BUF_CHARS = 131072; // 128K chars per stream
function appendBounded(buf, chunk, maxChars = MAX_STREAM_BUF_CHARS) {
  const next = buf + chunk;
  if (next.length <= maxChars) return next;
  const head = 32768;
  const tail = maxChars - head;
  return `${next.slice(0, head)}\n...[buffer truncated]...\n${next.slice(-tail)}`;
}
function audit(entry) {
  try { appendFileSync(AUDIT_LOG, JSON.stringify({ at: Date.now(), ...entry }) + "\n"); }
  catch (e) {}
}
let historyCache = null;
let historyWriteTimer = null;
let historyDirty = false;
function readHistory() {
  if (!historyCache) historyCache = readJson(HISTORY_FILE, [], isRecordList);
  return historyCache;
}
function recentHistoryCommands(entries) {
  const commands = [], seen = new Set();
  for (const entry of entries) {
    const command = entry.command;
    if (!command || seen.has(command)) continue;
    seen.add(command);
    commands.push(command);
    if (commands.length === 20) break;
  }
  return commands;
}
function pushHistory(entry) {
  let h;
  try {
    h = readHistory();
  } catch (err) {
    // History is ancillary: a read error after command completion must not enter
    // the exec handler's retry/fallback path or overwrite the damaged file.
    console.error("[agy-ssh] 历史记录读取失败，跳过记录:", err.message);
    return;
  }
  h.unshift({ at: Date.now(), ...entry });
  if (h.length > 100) h.length = 100;
  historyDirty = true;
  if (historyWriteTimer === null) {
    historyWriteTimer = setTimeout(() => {
      historyWriteTimer = null;
      flushHistory();
    }, 500);
  }
}

function flushHistory() {
  if (!historyDirty) return;
  try {
    writeJson(HISTORY_FILE, historyCache);
    historyDirty = false;
  } catch (err) {
    // Ancillary logging must not kill the daemon from a timer or interrupt SSH
    // cleanup. Keep the bounded snapshot dirty for the next command/shutdown;
    // do not spin or accumulate background retries while storage is unavailable.
    console.error("[agy-ssh] 历史记录写入失败，保留内存记录待重试:", err.message);
  }
}

function connectionCredential(server, body = {}) {
  const id = body.credentialId ?? server.credentialId;
  if (id) {
    const credential = loadCreds().find((item) => item.id === id);
    if (!credential) return { error: "凭据角色已不存在，请编辑服务器并重新选择登录方式" };
    return { credential };
  }
  if (body.username || body.password) {
    const portProvided = body.port !== undefined && body.port !== null && body.port !== "";
    if (body.hostname !== undefined &&
        (body.hostname !== (server.hostname || server.name) ||
         (portProvided && Number(body.port) !== Number(server.port || 22)))) {
      return { error: "服务器地址已变更，请刷新后重新连接" };
    }
    return {
      credential: {
        username: String(body.username || ""),
        password: body.password ? encrypt(String(body.password)) : "",
      },
    };
  }
  return { credential: null };
}

/* ---------------- 一次性 SSH 执行（回退/测试用） ---------------- */
let knownHostsCache = null;
function loadKnownHostPins() {
  if (!knownHostsCache) {
    knownHostsCache = readJson(KNOWN_HOSTS_FILE, {}, (value) => value !== null &&
      typeof value === "object" && !Array.isArray(value) &&
      Object.values(value).every((pin) => typeof pin === "string" && pin.length > 0));
  }
  return knownHostsCache;
}
function rememberHostPin(hostId, fingerprint) {
  const next = { ...loadKnownHostPins(), [hostId]: fingerprint };
  writeJson(KNOWN_HOSTS_FILE, next);
  knownHostsCache = next;
}

function matchKnownHostPattern(patternField, host, port = 22, allowPatterns = false) {
  const pNum = Number(port) || 22;
  const targets = pNum === 22 ? [host, `[${host}]:22`] : [`[${host}]:${pNum}`];
  let matched = false;
  for (const rawEntry of patternField.split(",")) {
    let entry = rawEntry.trim();
    if (!entry) continue;
    const negated = entry.startsWith("!");
    if (negated) entry = entry.slice(1);
    let entryMatches = false;
    if (entry.startsWith("|1|")) {
      const segs = entry.split("|");
      if (segs.length === 4) {
        try {
          const salt = Buffer.from(segs[2], "base64");
          entryMatches = targets.some((target) =>
            createHmac("sha1", salt).update(target).digest("base64") === segs[3]);
        } catch {}
      }
    } else {
      // Verification honors OpenSSH patterns; reset operations retain exact
      // endpoint matching so they cannot delete shared wildcard trust records.
      if (allowPatterns) {
        const escaped = entry.replace(/[.+^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp("^" + escaped.replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i");
        entryMatches = targets.some((target) => re.test(target));
      } else {
        entryMatches = targets.includes(entry);
      }
    }
    if (entryMatches && negated) return false;
    if (entryMatches) matched = true;
  }
  return matched;
}

// Remove only the requested endpoint, preserving other aliases and key/comment text.
// Marked records (especially @revoked) are policy, not resettable TOFU pins.
function removeKnownHostEndpoint(line, host, port) {
  const fields = line.match(/^(\s*)(\S+)(\s+)(.*)$/);
  if (!fields || fields[2].startsWith("#") || fields[2].startsWith("@")) return line;
  const entries = fields[2].split(",");
  const kept = entries.filter((entry) => !matchKnownHostPattern(entry, host, port));
  if (kept.length === entries.length) return line;
  return kept.length ? fields[1] + kept.join(",") + fields[3] + fields[4] : null;
}

function createHostVerifier(host, port = 22) {
  const pNum = Number(port) || 22;
  const hostId = `${host}:${pNum}`;
  return (key) => {
    try {
      const buf = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
      const fp = createHash("sha256").update(buf).digest("base64");
      const rawB64 = buf.toString("base64");
      // Revocations override every trust source, including an existing private pin.
      // Read the system file on each handshake so revocations take effect immediately.
      let matchedAny = false;
      let trustedBySystem = false;
      const sysKh = path.join(homedir(), ".ssh", "known_hosts");
      if (existsSync(sysKh)) {
        for (const line of readFileSync(sysKh, "utf8").split(/\r?\n/)) {
          const t = line.trim();
          if (!t || t.startsWith("#")) continue;
          const parts = t.split(/\s+/);
          const marker = parts[0].startsWith("@") ? parts.shift() : "";
          if (parts.length < 3 || !matchKnownHostPattern(parts[0], host, pNum, true)) continue;
          if (marker === "@revoked" && parts[2] === rawB64) {
            console.warn(`[agy-ssh] 主机密钥已撤销 (${hostId})，已拒绝连接！`);
            return false;
          }
          // CA keys and unknown markers are not ordinary server host keys.
          if (marker) continue;
          matchedAny = true;
          if (parts[2] === rawB64) trustedBySystem = true;
        }
      }
      loadKnownHostPins();
      if (knownHostsCache[hostId]) {
        const ok = knownHostsCache[hostId] === fp;
        if (!ok) console.warn(`[agy-ssh] 主机密钥指纹不匹配 (${hostId})，已拒绝连接！`);
        return ok;
      }
      if (trustedBySystem) {
        rememberHostPin(hostId, fp);
        return true;
      }
      if (matchedAny) {
        console.warn(`[agy-ssh] 主机密钥与 ~/.ssh/known_hosts 不匹配 (${hostId})，已拒绝连接！`);
        return false;
      }
      // 首次连接（TOFU）：记录指纹供后续校验
      rememberHostPin(hostId, fp);
      return true;
    } catch (e) {
      console.error("[agy-ssh] hostVerifier 异常:", e.message);
      return false;
    }
  };
}

function execSSHWithSsh2(connectOpts, command, timeoutMs) {
  return new Promise((resolve) => {
    if (!ssh2) return resolve({ ok: false, code: -1, err: "ssh2 库未加载" });
    const { Client } = ssh2;
    const conn = new Client();
    let done = false, out = "", stderr = "";
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { conn.end(); } catch (e) {}
      resolve(r);
    };
    const fail = (err) => finish({
      ok: false, code: -1, out,
      err: stderr + (stderr ? "\n" : "") + err.message,
    });
    const timer = setTimeout(() => fail(new Error("连接/执行超时")), timeoutMs);

    conn.on("ready", () => {
      // Ending a timed-out transport does not guarantee that an already queued
      // ready/exec callback cannot arrive. Never dispatch a command after expiry.
      if (done) return;
      try {
        conn.exec(command, (err, stream) => {
          if (err) return fail(err);
          // Keep error listeners even after settlement to absorb late channel
          // failures rather than raising an unhandled EventEmitter error.
          stream.on("error", fail);
          stream.stderr.on("error", fail);
          if (done) {
            try { stream.close(); } catch (_) {}
            return;
          }
          const stdoutDecoder = new StringDecoder("utf8");
          const stderrDecoder = new StringDecoder("utf8");
          stream.on("data", (d) => { if (!done) out = appendBounded(out, stdoutDecoder.write(d)); });
          stream.stderr.on("data", (d) => { if (!done) stderr = appendBounded(stderr, stderrDecoder.write(d)); });
          stream.on("close", (code) => {
            if (done) return;
            out = appendBounded(out, stdoutDecoder.end());
            stderr = appendBounded(stderr, stderrDecoder.end());
            finish({ ok: code === 0, code: code ?? -1, out, err: stderr });
          });
        });
      } catch (err) {
        fail(err);
      }
    });
    conn.on("error", fail);
    conn.on("close", () => fail(new Error("SSH 连接在命令完成前关闭")));

    try {
      conn.connect({
        ...connectOpts,
        hostVerifier: createHostVerifier(connectOpts.host, connectOpts.port),
        readyTimeout: Math.min(timeoutMs, 15000),
      });
    } catch (err) {
      fail(err);
    }
  });
}

function execSSHSpawn(server, command, cred, timeoutMs) {
  return new Promise((resolve) => {
    const args = [
      "-o", "BatchMode=yes",
      "-o", "ConnectTimeout=8",
      "-o", "StrictHostKeyChecking=accept-new",
      "-p", String(server.port || 22),
    ];
    const user = (cred && cred.username) || server.user || "";
    const host = server.hostname || server.name;
    const identity = (cred && cred.identityFile) || server.identityFile;
    if (identity) args.push("-i", identity.replace(/^~\//, homedir() + "/"));
    if (server.proxyJump) args.push("-J", String(server.proxyJump));
    if (user) args.push(user + "@" + host);
    else args.push(host);
    args.push(command);

    const p = spawn("ssh", args, { windowsHide: true });
    let out = "", err = "", done = false;
    const timer = setTimeout(() => {
      if (!done) { done = true; p.kill(); resolve({ ok: false, code: -1, out, err: err + "\n[超时]" }); }
    }, timeoutMs);
    p.stdout.setEncoding("utf8").on("data", (c) => { out = appendBounded(out, c); });
    p.stderr.setEncoding("utf8").on("data", (c) => { err = appendBounded(err, c); });
    p.on("close", (code) => {
      if (done) return;
      done = true; clearTimeout(timer);
      resolve({ ok: code === 0, code: code ?? -1, out, err });
    });
    p.on("error", (e) => {
      if (done) return;
      done = true; clearTimeout(timer);
      resolve({ ok: false, code: -1, out, err: e.message });
    });
  });
}

function execSSH(server, command, cred, timeoutMs = 30000) {
  const host = server.hostname || server.name;
  const port = server.port || 22;
  const username = (cred && cred.username) || server.user;
  const password = cred && cred.password ? decrypt(cred.password) : "";
  if (server.proxyJump) {
    if (password) {
      return Promise.resolve({
        ok: false,
        code: -1,
        err: `一次性命令暂不支持 ProxyJump (${server.proxyJump}) 与密码同时使用，请改用 SSH 密钥认证`,
      });
    }
    return execSSHSpawn(server, command, cred, timeoutMs);
  }
  if (password) {
    if (!username) return Promise.resolve({ ok: false, code: -1, err: "密码登录需要 SSH 用户名" });
    return execSSHWithSsh2({ host, port, username, password }, command, timeoutMs);
  }
  const idFile = (cred && cred.identityFile) || server.identityFile;
  const resolved = idFile ? idFile.replace(/^~[\\/]/, homedir() + path.sep) : "";
  if (ssh2 && username && (resolved && existsSync(resolved) || process.env.SSH_AUTH_SOCK)) {
    const opts = { host, port, username };
    if (resolved && existsSync(resolved)) {
      try { opts.privateKey = readFileSync(resolved); } catch (e) {}
    }
    if (!opts.privateKey && process.env.SSH_AUTH_SOCK) opts.agent = process.env.SSH_AUTH_SOCK;
    if (opts.privateKey || opts.agent) return execSSHWithSsh2(opts, command, timeoutMs);
  }
  return execSSHSpawn(server, command, cred, timeoutMs);
}

/* ---------------- 长期持久化 SSH 会话管理器 ---------------- */
class PersistentSession {
  constructor(id, server, cred, name) {
    this.id = id;
    this.server = server.name;
    this.serverConfig = server;
    this.cred = cred;
    this.name = name || server.name;
    this.cwd = "~";
    this.createdAt = Date.now();
    this.lastActiveAt = Date.now();
    this.commandCount = 0;
    this.state = "connecting";
    this.queue = [];
    this.running = false;
    this.currentTask = null;
    this.stdoutBuf = "";
    this.stderrBuf = "";
    this.client = null;
    this.stream = null;
    this.reconnecting = false;
    this.connectGen = 0;
    this._cancelPendingInit = null;
  }

  async connect() {
    if (this.state === "closed") throw new Error("会话已关闭");
    if (this.state === "connected" && this.stream && this.client) return;
    if (this.serverConfig?.proxyJump) {
      throw new Error(`持久化会话暂不支持 ProxyJump (${this.serverConfig.proxyJump})，请改用一次性执行或直连配置`);
    }
    const myGen = ++this.connectGen;
    this.state = "connecting";
    return new Promise((resolve, reject) => {
      if (!ssh2) return reject(new Error("ssh2 库未加载，无法使用持久化会话"));
      const { Client } = ssh2;
      const conn = new Client();
      let settled = false;
      let openingStream = null;
      let cleanupInit = () => {};
      let hostKeyRejected = false;
      const failConnect = (err) => {
        if (settled) return;
        if (hostKeyRejected) {
          err = Object.assign(new Error("Host key verification failed: " + err.message, { cause: err }), {
            code: "HOST_KEY_VERIFICATION_FAILED", statusCode: 403, noFallback: true,
          });
        }
        settled = true;
        cleanupInit();
        this._cancelPendingInit = null;
        clearTimeout(timer);
        if (myGen === this.connectGen) {
          this.connectGen++;
          this.client = null;
          this.stream = null;
        }
        try { openingStream?.end(); } catch (_) {}
        try { conn.end(); } catch (_) {}
        reject(err);
      };
      this._cancelPendingInit = () => failConnect(new Error("会话已关闭"));

      const timer = setTimeout(() => {
        if (!settled) {
          if (this.state !== "closed") this.state = "error";
          failConnect(new Error(`连接服务器 ${this.server} 超时 (15s)`));
        }
      }, 15000);

      const transportFailed = (err) => {
        if (myGen !== this.connectGen) return;
        if (!settled) {
          if (this.state !== "closed") this.state = "error";
          failConnect(err);
        } else if (this.state !== "closed" && this.client === conn) {
          this.failTransport(err);
        }
      };

      conn.on("ready", () => {
        if (settled) return;
        if (this.state === "closed" || myGen !== this.connectGen) {
          return failConnect(new Error("会话已关闭"));
        }
        this.client = conn;

        // 打开非 PTY 交互式 Shell 流（纯净 stdout/stderr，免去终端 ANSI 控制码干扰）
        try {
          conn.shell(false, (err, stream) => {
            // Error/close handlers cover initialization too, and remain attached
            // after disposal so late errors cannot escape as EventEmitter errors.
            if (stream) {
              stream.on("error", transportFailed);
              stream.stderr.on("error", transportFailed);
              stream.on("close", () => transportFailed(new Error("SSH Shell 通道已关闭")));
            }
            if (settled || this.state === "closed" || myGen !== this.connectGen) {
              try { stream?.end(); } catch (_) {}
              return;
            }
            openingStream = stream;
            if (err) {
              if (this.state !== "closed") this.state = "error";
              return failConnect(err);
            }

            // 直接通过底层 stream 进行一次性哨兵同步，绝不走 this.run() 队列，避免重连时与 processQueue 死锁
            const stdoutDecoder = new StringDecoder("utf8");
            const stderrDecoder = new StringDecoder("utf8");
            const initSentinel = "__AGY_INIT_" + randomUUID().replace(/-/g, "").slice(0, 8) + "__";
            let initBuf = "";
            let initDone = false;
            const finishInit = (cwdVal) => {
              if (initDone) return;
              initDone = true;
              cleanupInit();
              if (this.state === "closed" || myGen !== this.connectGen) {
                try { stream.end(); } catch (_) {}
                return failConnect(new Error("会话已关闭"));
              }
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              this._cancelPendingInit = null;
              this.stdoutBuf = "";
              this.stderrBuf = "";
              if (cwdVal) this.cwd = cwdVal;
              this.stream = stream;
              this.state = "connected";
              this.lastActiveAt = Date.now();
              stream.on("data", (d) => {
                if (myGen !== this.connectGen || this.stream !== stream) return;
                this.stdoutBuf = appendBounded(this.stdoutBuf, stdoutDecoder.write(d));
                this.checkCompletion();
              });
              stream.stderr.on("data", (d) => {
                if (myGen !== this.connectGen || this.stream !== stream) return;
                this.stderrBuf = appendBounded(this.stderrBuf, stderrDecoder.write(d));
                this.checkCompletion();
              });
              resolve(this);
            };
            const initTimer = setTimeout(() => finishInit(null), 5000);
            const onInitData = (d) => {
              initBuf = appendBounded(initBuf, stdoutDecoder.write(d));
              const marker = initSentinel + ":";
              const idx = initBuf.indexOf(marker);
              if (idx !== -1) {
                const rest = initBuf.slice(idx + marker.length);
                const nl = rest.indexOf("\n");
                if (nl !== -1) finishInit(rest.slice(0, nl).trim());
              }
            };
            cleanupInit = () => {
              clearTimeout(initTimer);
              stream.removeListener("data", onInitData);
            };
            stream.on("data", onInitData);
            try {
              stream.write(`exec 8>&1 9>&2; printf "\\n${initSentinel}:%s\\n" "$PWD"\n`);
            } catch (err) {
              transportFailed(err);
            }
          });
        } catch (err) {
          transportFailed(err);
        }
      });

      conn.on("error", transportFailed);
      conn.on("close", () => transportFailed(new Error(`SSH 连接已关闭 (${this.server})`)));

      const host = this.serverConfig.hostname || this.serverConfig.name;
      const port = this.serverConfig.port || 22;
      const password = this.cred && this.cred.password ? decrypt(this.cred.password) : "";
      const username = (this.cred && this.cred.username) || this.serverConfig.user;

      const verifyHostKey = createHostVerifier(host, port);
      const opts = {
        host,
        port,
        username,
        hostVerifier(key) {
          const accepted = verifyHostKey(key);
          if (!accepted) hostKeyRejected = true;
          return accepted;
        },
        readyTimeout: 15000,
        keepaliveInterval: 15000, // 每 15 秒心跳保活，防止路由器或服务器断链
        keepaliveCountMax: 10,
      };

      if (password) {
        opts.password = password;
      } else {
        const idFile = (this.cred && this.cred.identityFile) || this.serverConfig.identityFile;
        if (idFile) {
          const resolved = idFile.replace(/^~[\\/]/, homedir() + path.sep);
          if (existsSync(resolved)) {
            try { opts.privateKey = readFileSync(resolved); } catch (e) {}
          }
        }
        if (!opts.privateKey && process.env.SSH_AUTH_SOCK) {
          opts.agent = process.env.SSH_AUTH_SOCK;
        }
      }

      try {
        conn.connect(opts);
      } catch (e) {
        if (this.state !== "closed") this.state = "error";
        failConnect(e);
      }
    });
  }

  async ensureReady() {
    if (this.state === "connected" && this.stream && this.client) return;
    if (this.reconnecting) {
      await new Promise((r) => setTimeout(r, 1000));
      return this.ensureReady();
    }
    this.reconnecting = true;
    try {
      try { this.stream?.end(); } catch (e) {}
      try { this.client?.end(); } catch (e) {}
      await this.connect();
    } finally {
      this.reconnecting = false;
    }
  }

  run(cmd, timeout = 30000) {
    return new Promise((resolve, reject) => {
      const id = randomUUID().slice(0, 8);
      this.queue.push({ id, cmd, timeout, resolve, reject, startAt: Date.now() });
      this.processQueue();
    });
  }

  async processQueue() {
    if (this.running || this.queue.length === 0) return;
    this.running = true;
    const task = this.queue[0];
    this.currentTask = task;

    try {
      await this.ensureReady();
    } catch (err) {
      if (this.currentTask !== task) return;
      this.currentTask = null;
      this.running = false;
      this.queue.shift();
      task.resolve({
        ok: false,
        code: -1,
        stdout: "",
        stderr: "SSH连接已断开且重连失败: " + err.message,
        cwd: this.cwd,
        ms: Date.now() - task.startAt,
      });
      this.processQueue();
      return;
    }

    if (this.currentTask !== task || this.state === "closed") return;
    this.stdoutBuf = "";
    this.stderrBuf = "";
    this.lastActiveAt = Date.now();
    this.commandCount++;

    const sentinel = "__AGY_STATUS_" + task.id + "__";
    task.sentinel = sentinel;

    task.timer = setTimeout(() => {
      if (this.currentTask === task) {
        this.failTransport(new Error(`[命令执行超时 (${task.timeout}ms)，已重置会话流]`));
      }
    }, task.timeout);

    // Fds 8/9 are reserved at shell initialization. Control markers survive user
    // redirects of stdout/stderr; both markers must arrive before reusing the stream.
    const wrapped = `${task.cmd}\n__agy_rc=$?; printf "\\n${sentinel}:%d:%s\\n" "$__agy_rc" "$PWD" >&8; printf "\\n${sentinel}_ERR\\n" >&9\n`;
    try {
      this.stream.write(wrapped);
    } catch (err) {
      if (this.currentTask === task) this.failTransport(err);
    }
  }

  failTransport(err) {
    // Detach before closing: close/error callbacks may run synchronously. A
    // queued successor must never receive events from this failed transport.
    const stream = this.stream, client = this.client, task = this.currentTask;
    const stdout = this.stdoutBuf, stderr = this.stderrBuf;
    this.connectGen++;
    this.stream = null;
    this.client = null;
    this.stdoutBuf = "";
    this.stderrBuf = "";
    if (this.state !== "closed") this.state = "disconnected";
    if (task) {
      clearTimeout(task.timer);
      this.currentTask = null;
      this.running = false;
      this.queue.shift();
    }
    try { stream?.close(); } catch (_) {}
    try { client?.end(); } catch (_) {}
    if (task) {
      task.resolve({
        ok: false, code: -1, stdout,
        stderr: stderr + (stderr ? "\n" : "") + err.message,
        cwd: this.cwd, ms: Date.now() - task.startAt,
      });
      // Fail the dispatched task once; reconnect only for not-yet-run tasks.
      this.processQueue();
    }
  }

  finishTask(task, code, cwd, stdoutIdx, stderrIdx = -1) {
    if (this.currentTask !== task) return;
    clearTimeout(task.timer);
    const out = this.stdoutBuf.slice(0, stdoutIdx).replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");
    const rawErr = stderrIdx !== -1 ? this.stderrBuf.slice(0, stderrIdx) : this.stderrBuf;
    const err = rawErr.replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");
    this.cwd = cwd || this.cwd;
    this.lastActiveAt = Date.now();
    const ms = Date.now() - task.startAt;

    this.currentTask = null;
    this.running = false;
    this.queue.shift();
    task.resolve({
      ok: code === 0,
      code,
      stdout: out,
      stderr: err,
      cwd: this.cwd,
      ms,
    });
    this.processQueue();
  }

  checkCompletion() {
    if (!this.running || !this.currentTask) return;
    const task = this.currentTask;
    const marker = task.sentinel + ":";
    const idx = this.stdoutBuf.indexOf(marker);
    if (idx === -1) return;
    const rest = this.stdoutBuf.slice(idx + marker.length);
    const endIdx = rest.indexOf("\n");
    if (endIdx === -1) return;

    const meta = rest.slice(0, endIdx).trim();
    const colon = meta.indexOf(":");
    const code = parseInt(meta.slice(0, colon), 10);
    const cwd = meta.slice(colon + 1);

    const errMarker = task.sentinel + "_ERR";
    const errIdx = this.stderrBuf.indexOf(errMarker);
    if (errIdx !== -1) {
      this.finishTask(task, code, cwd, idx, errIdx);
      return;
    }
    // No wall-clock grace period: delayed stderr is still part of this task.
    // If a command closes the reserved fd, the task timeout resets the connection.
  }

  close() {
    this.state = "closed";
    this.connectGen++;
    if (this._cancelPendingInit) {
      try { this._cancelPendingInit(); } catch (_) {}
      this._cancelPendingInit = null;
    }
    const pending = [];
    if (this.currentTask) {
      clearTimeout(this.currentTask.timer);
      pending.push(this.currentTask);
    }
    for (const t of this.queue) {
      if (t !== this.currentTask) pending.push(t);
    }
    this.currentTask = null;
    this.running = false;
    this.queue = [];
    for (const t of pending) {
      try {
        t.resolve({
          ok: false,
          code: -1,
          stdout: "",
          stderr: "会话已关闭",
          cwd: this.cwd,
          ms: Date.now() - t.startAt,
        });
      } catch (_) {}
    }
    try { this.stream?.write("exit\n"); } catch (e) {}
    try { this.stream?.end(); } catch (e) {}
    try { this.client?.end(); } catch (e) {}
    this.stream = null;
    this.client = null;
  }
}

class SessionManager {
  constructor() {
    this.sessions = new Map();
    this.aliases = new Map(); // lowercase alias -> session id
    this.serverDefaults = new Map();
    this.pendingDefaults = new Map(); // serverName -> Promise<PersistentSession>
    this.inFlight = new Set(); // 正在建连中的 PersistentSession 实例
    this.serverEpoch = new Map(); // serverName -> 变更代次
  }

  getServerEpoch(serverName) {
    return this.serverEpoch.get(serverName) || 0;
  }

  bumpServerEpoch(serverName) {
    this.serverEpoch.set(serverName, this.getServerEpoch(serverName) + 1);
  }

  get(idOrAlias) {
    if (!idOrAlias) return undefined;
    const direct = this.sessions.get(idOrAlias);
    if (direct) return direct;
    const resolvedId = this.aliases.get(String(idOrAlias).toLowerCase());
    return resolvedId ? this.sessions.get(resolvedId) : undefined;
  }

  allocateAlias(serverName, requested) {
    const clean = (s) => String(s || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16);
    if (requested) {
      const candidate = clean(requested);
      if (!candidate || candidate.toLowerCase() === "all") {
        throw new Error(`无效的会话别名: ${requested}`);
      }
      if (this.aliases.has(candidate.toLowerCase())) {
        throw new Error(`会话别名已存在: ${candidate}`);
      }
      return candidate;
    }
    const base = (clean(serverName) || "ssh").slice(0, 12).toLowerCase();
    let idx = 1;
    while (this.aliases.has(`${base}${idx}`)) idx++;
    return `${base}${idx}`;
  }

  list(serverFilter) {
    const now = Date.now();
    const result = [];
    for (const [, s] of this.sessions.entries()) {
      if (serverFilter && !s.server.toLowerCase().includes(serverFilter.toLowerCase())) continue;
      result.push({
        id: s.id,
        alias: s.alias || s.id,
        name: s.name || s.id,
        server: s.server,
        cwd: s.cwd,
        state: s.state,
        commandCount: s.commandCount,
        age: Math.floor((now - s.createdAt) / 1000),
        idleTime: Math.floor((now - s.lastActiveAt) / 1000),
      });
    }
    return result;
  }

  async close(idOrAlias) {
    if (idOrAlias === "all") {
      let count = 0;
      for (const s of this.inFlight) {
        this.bumpServerEpoch(s.server);
        try { s.close(); } catch (e) {}
        count++;
      }
      for (const [, s] of this.sessions.entries()) {
        this.bumpServerEpoch(s.server);
        try { s.close(); } catch (e) {}
        count++;
      }
      this.sessions.clear();
      this.aliases.clear();
      this.serverDefaults.clear();
      return count;
    }
    const s = this.get(idOrAlias);
    if (!s) return 0;
    try { s.close(); } catch (e) {}
    this.sessions.delete(s.id);
    if (s.alias) this.aliases.delete(s.alias.toLowerCase());
    for (const [srv, sid] of this.serverDefaults.entries()) {
      if (sid === s.id) this.serverDefaults.delete(srv);
    }
    return 1;
  }

  async closeByServer(serverName) {
    this.bumpServerEpoch(serverName);
    let count = 0;
    for (const s of [...this.inFlight]) {
      if (s.server === serverName) {
        try { s.close(); } catch (e) {}
        if (s.alias) this.aliases.delete(s.alias.toLowerCase());
        count++;
      }
    }
    for (const s of [...this.sessions.values()]) {
      if (s.server === serverName) count += await this.close(s.id);
    }
    this.serverDefaults.delete(serverName);
    return count;
  }

  async closeByCredential(credentialId) {
    const servers = new Set(ensureServers()
      .filter((s) => s.credentialId === credentialId).map((s) => s.name));
    for (const s of [...this.sessions.values(), ...this.inFlight]) {
      if (s.cred?.id === credentialId) servers.add(s.server);
    }
    for (const serverName of servers) await this.closeByServer(serverName);
  }

  renameServer(oldName, newServerConfig) {
    const newName = newServerConfig.name;
    if (oldName !== newName) {
      // In-flight connects still carry the old server identity. Cancel them rather
      // than registering stale names after the configuration has been renamed.
      this.bumpServerEpoch(oldName);
      for (const s of this.inFlight) {
        if (s.server !== oldName) continue;
        try { s.close(); } catch (_) {}
        if (this.aliases.get(s.alias?.toLowerCase()) === s.id) {
          this.aliases.delete(s.alias.toLowerCase());
        }
      }
    }
    for (const s of this.sessions.values()) {
      if (s.server === oldName) {
        s.server = newName;
        s.serverConfig = newServerConfig;
      }
    }
    if (oldName !== newName && this.serverDefaults.has(oldName)) {
      const sid = this.serverDefaults.get(oldName);
      this.serverDefaults.delete(oldName);
      if (!this.serverDefaults.has(newName)) this.serverDefaults.set(newName, sid);
    }
  }

  assertCredentialMatch(actual, requested) {
    const same = (actual?.id || "") === (requested?.id || "") &&
      (actual?.username || "") === (requested?.username || "") &&
      (actual?.identityFile || "") === (requested?.identityFile || "") &&
      ((actual?.password || "") === (requested?.password || "") ||
        decrypt(actual?.password) === decrypt(requested?.password));
    if (!same) throw Object.assign(new Error("登录身份与已有会话不一致，请先断开旧会话或显式创建新会话"), {
      statusCode: 409, noFallback: true,
    });
  }

  async getOrCreateSession(serverName, options = {}) {
    const srv = ensureServers().find((s) => s.name === serverName);
    if (!srv) throw Object.assign(new Error(`服务器未找到: ${serverName}`), { statusCode: 404, noFallback: true });
    const { credential, error } = connectionCredential(srv, options);
    if (error) throw Object.assign(new Error(error), { statusCode: 400, noFallback: true });
    if (options.sessionId || options.session) {
      const sid = options.sessionId || options.session;
      const s = this.get(sid);
      if (!s) throw Object.assign(new Error(`会话未找到: ${sid}`), { statusCode: 404, noFallback: true });
      if (s.server !== serverName) {
        throw Object.assign(new Error(`会话 ${sid} 属于服务器 ${s.server}，与目标服务器 ${serverName} 不匹配`), { statusCode: 400, noFallback: true });
      }
      if (["credentialId", "username", "password"].some((key) => options[key] !== undefined)) {
        this.assertCredentialMatch(s.cred, credential);
      }
      return s;
    }

    const existingId = this.serverDefaults.get(serverName);
    if (existingId) {
      const existing = this.sessions.get(existingId);
      if (existing && existing.state !== "closed") {
        this.assertCredentialMatch(existing.cred, credential);
        return existing;
      }
    }

    if (this.pendingDefaults.has(serverName)) {
      const pending = this.pendingDefaults.get(serverName);
      this.assertCredentialMatch(pending.credential, credential);
      return await pending;
    }

    const epoch = this.getServerEpoch(serverName);
    const pending = (async () => {
      const s = await this.createSession(serverName, options);
      if (s.state === "closed" || epoch !== this.getServerEpoch(serverName)) {
        try { await this.close(s.id); } catch (_) {}
        throw Object.assign(new Error("服务器配置已变更，会话已取消"), { statusCode: 409, noFallback: true });
      }
      this.serverDefaults.set(serverName, s.id);
      return s;
    })();
    pending.credential = credential;
    this.pendingDefaults.set(serverName, pending);
    try {
      return await pending;
    } finally {
      this.pendingDefaults.delete(serverName);
    }
  }

  async createSession(serverName, options = {}) {
    const srv = ensureServers().find((s) => s.name === serverName);
    if (!srv) throw Object.assign(new Error(`服务器未找到: ${serverName}`), { statusCode: 404, noFallback: true });

    const { credential: cred, error } = connectionCredential(srv, options);
    if (error) throw Object.assign(new Error(error), { statusCode: 400, noFallback: true });

    // Session IDs are a server-owned namespace. Client-selected IDs can shadow
    // another session or the reserved "all" close operation.
    if (options.id !== undefined) {
      throw Object.assign(new Error("会话 ID 由服务器生成，请使用 alias 指定别名"), {
        statusCode: 400, noFallback: true,
      });
    }
    const id = "sess_" + randomUUID().replace(/-/g, "").slice(0, 12);
    if (this.sessions.has(id) || [...this.inFlight].some((s) => s.id === id)) {
      throw Object.assign(new Error("会话 ID 冲突，请重试"), { statusCode: 409, noFallback: true });
    }
    const epoch = this.getServerEpoch(serverName);
    const alias = this.allocateAlias(serverName, options.alias);
    const aliasKey = alias.toLowerCase();
    // 提前预留别名，防止并发创建时分配到同名别名
    this.aliases.set(aliasKey, id);
    const session = new PersistentSession(id, srv, cred, options.name || alias);
    session.alias = alias;
    this.inFlight.add(session);
    try {
      await session.connect();
      if (session.state === "closed" || epoch !== this.getServerEpoch(serverName)) {
        try { session.close(); } catch (_) {}
        throw Object.assign(new Error("服务器配置已变更或会话已取消"), { statusCode: 409, noFallback: true });
      }
      this.sessions.set(id, session);
      return session;
    } catch (err) {
      if (this.aliases.get(aliasKey) === id) this.aliases.delete(aliasKey);
      // Cancellation normally rejects connect(), so the success-path epoch check
      // is not reached. Never let an outer exec fallback resurrect this request.
      if (session.state === "closed" || epoch !== this.getServerEpoch(serverName)) {
        throw Object.assign(new Error("服务器配置已变更或会话已取消", { cause: err }), {
          statusCode: 409, noFallback: true,
        });
      }
      throw err;
    } finally {
      this.inFlight.delete(session);
    }
  }
}

const sessionManager = new SessionManager();

// 空闲会话定期回收（默认 30 分钟无活动自动关闭；AGY_SSH_IDLE_TIMEOUT_MS=0 可禁用）
const IDLE_TIMEOUT_MS = Number(process.env.AGY_SSH_IDLE_TIMEOUT_MS ?? 30 * 60 * 1000);
if (IDLE_TIMEOUT_MS > 0) {
  const reaper = setInterval(() => {
    const now = Date.now();
    for (const s of [...sessionManager.sessions.values()]) {
      if (!s.running && now - s.lastActiveAt > IDLE_TIMEOUT_MS) {
        sessionManager.close(s.id).catch(() => {});
      }
    }
  }, 5 * 60 * 1000);
  if (typeof reaper.unref === "function") reaper.unref();
}

/* ---------------- 内存级终端日志记录 (Antigravity 运行期间保留，关闭后自动随进程释放) ---------------- */
const serverTerminalLogs = new Map(); // serverName -> Array<LogEntry>
const terminalLogEpochs = new Map();
const sessionTerminalLogs = new Map(); // sessionId -> Array<LogEntry>
const sessionLogEpochs = new Map();
let terminalLogSequence = 0;
const MAX_TERMINAL_LOGS = Math.max(20, Math.min(500, Number(process.env.AGY_SSH_MAX_LOGS || 100)));
const MAX_OUTPUT_CHARS = 30_000;
let terminalLogsSaveTimer = null;

function buildTerminalLogsPayload() {
  return {
    sequence: terminalLogSequence,
    servers: Object.fromEntries([...serverTerminalLogs.entries()].map(([k, v]) => [k, v.slice(-MAX_TERMINAL_LOGS)])),
    sessions: Object.fromEntries([...sessionTerminalLogs.entries()].slice(-30).map(([k, v]) => [k, v.slice(-MAX_TERMINAL_LOGS)])),
  };
}

function flushTerminalLogsSync() {
  if (terminalLogsSaveTimer) {
    clearTimeout(terminalLogsSaveTimer);
    terminalLogsSaveTimer = null;
  }
  try {
    const tmp = `${TERMINAL_LOGS_FILE}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(buildTerminalLogsPayload()));
    renameSync(tmp, TERMINAL_LOGS_FILE);
  } catch {}
}

function scheduleTerminalLogsSave() {
  if (terminalLogsSaveTimer) return;
  terminalLogsSaveTimer = setTimeout(() => {
    terminalLogsSaveTimer = null;
    try {
      const payload = JSON.stringify(buildTerminalLogsPayload());
      writeFile(TERMINAL_LOGS_FILE, payload, () => {});
    } catch {}
  }, 800);
  if (typeof terminalLogsSaveTimer.unref === "function") terminalLogsSaveTimer.unref();
}

(() => {
  try {
    const file = existsSync(TERMINAL_LOGS_FILE)
      ? TERMINAL_LOGS_FILE
      : (existsSync(LEGACY_TERMINAL_LOGS_FILE) ? LEGACY_TERMINAL_LOGS_FILE : "");
    if (!file) return;
    const data = JSON.parse(readFileSync(file, "utf8"));
    if (Number.isSafeInteger(data?.sequence)) terminalLogSequence = data.sequence;
    if (data?.servers && typeof data.servers === "object") {
      for (const [k, v] of Object.entries(data.servers)) {
        if (Array.isArray(v)) serverTerminalLogs.set(k, v.slice(-MAX_TERMINAL_LOGS));
      }
    }
    if (data?.sessions && typeof data.sessions === "object") {
      for (const [k, v] of Object.entries(data.sessions)) {
        if (Array.isArray(v)) sessionTerminalLogs.set(k, v.slice(-MAX_TERMINAL_LOGS));
      }
    }
  } catch {}
})();

function truncateTerminalOutput(str) {
  if (!str) return "";
  const cleaned = str.replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");
  if (cleaned.length <= MAX_OUTPUT_CHARS) return cleaned;
  const half = Math.floor(MAX_OUTPUT_CHARS / 2);
  return (
    cleaned.slice(0, half) +
    `\n\n... [输出过长已截断，省略 ${cleaned.length - MAX_OUTPUT_CHARS} 字符] ...\n\n` +
    cleaned.slice(-half)
  );
}

function pushTerminalLog(serverName, entry) {
  if (!serverTerminalLogs.has(serverName)) {
    serverTerminalLogs.set(serverName, []);
  }
  const list = serverTerminalLogs.get(serverName);
  const logEntry = {
    id: entry.id || randomUUID(),
    timestamp: entry.timestamp || Date.now(),
    sequence: ++terminalLogSequence,
    server: serverName,
    session: entry.session || "",
    alias: entry.alias || "",
    user: entry.user || "",
    host: entry.host || serverName,
    cwd: entry.cwd || "~",
    command: entry.command || "",
    stdout: truncateTerminalOutput(entry.stdout || ""),
    stderr: truncateTerminalOutput(entry.stderr || ""),
    code: entry.code ?? 0,
    ok: entry.ok ?? (entry.code === 0),
    ms: entry.ms || 0,
    source: entry.source || "mcp",
  };
  list.push(logEntry);
  while (list.length > MAX_TERMINAL_LOGS) {
    list.shift();
  }
  if (logEntry.session) {
    if (!sessionTerminalLogs.has(logEntry.session)) {
      sessionTerminalLogs.set(logEntry.session, []);
    }
    const sList = sessionTerminalLogs.get(logEntry.session);
    sList.push(logEntry);
    while (sList.length > MAX_TERMINAL_LOGS) {
      sList.shift();
    }
  }
  scheduleTerminalLogsSave();
  return logEntry;
}

function getTerminalLogs(serverName, since = 0, sessionId = "") {
  const list = (sessionId ? sessionTerminalLogs.get(sessionId) : serverTerminalLogs.get(serverName)) || [];
  if (!since) return list.slice(-MAX_TERMINAL_LOGS);
  return list.filter((item) => item.timestamp > Number(since)).slice(-MAX_TERMINAL_LOGS);
}

// Cursors carry a per-server (or per-session) stream epoch so restart/clear
// cannot strand clients behind a cursor from an earlier stream.
function getTerminalLogPage(serverName, cursor = null, since = 0, sessionId = "") {
  const epochMap = sessionId ? sessionLogEpochs : terminalLogEpochs;
  const epochKey = sessionId || serverName;
  if (!epochMap.has(epochKey)) epochMap.set(epochKey, randomUUID());
  const epoch = epochMap.get(epochKey);
  let reset = false;
  let after = null;
  if (cursor !== null) {
    const split = cursor.lastIndexOf(":");
    const value = cursor.slice(split + 1);
    after = Number(value);
    if (split < 1 || !/^\d+$/.test(value) || !Number.isSafeInteger(after)) {
      throw Object.assign(new Error("日志游标无效"), { statusCode: 400 });
    }
    reset = cursor.slice(0, split) !== epoch || after > terminalLogSequence;
  }
  let logs;
  if (cursor === null) {
    logs = getTerminalLogs(serverName, since, sessionId);
  } else {
    const list = (sessionId ? sessionTerminalLogs.get(sessionId) : serverTerminalLogs.get(serverName)) || [];
    let start = reset ? 0 : list.length;
    if (!reset) {
      while (start > 0 && list[start - 1].sequence > after) start--;
    }
    logs = list.slice(start);
  }
  return { logs, cursor: `${epoch}:${terminalLogSequence}`, reset };
}

/* ---------------- HTTP ---------------- */
function json(res, obj, status = 200) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req, maxBytes = 1024 * 1024, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let len = 0;
    let settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chunks.length = 0;
      if (err) {
        // Drain, rather than destroy, so the route can still deliver a JSON error.
        req.resume();
        reject(err);
      } else resolve(value);
    };
    const fail = (message, statusCode) => finish(Object.assign(new Error(message), { statusCode }));
    const timer = setTimeout(() => fail("请求体接收超时", 408), timeoutMs);
    req.on("data", (c) => {
      if (settled) return;
      len += c.length;
      if (len > maxBytes) {
        fail(`请求体过大 (超过 ${maxBytes} 字节限制)`, 413);
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (settled) return;
      let body;
      try {
        const str = Buffer.concat(chunks).toString("utf8").trim();
        body = str ? JSON.parse(str) : {};
      } catch {
        fail("请求体 JSON 格式错误", 400);
        return;
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        fail("请求体必须是 JSON 对象", 400);
        return;
      }
      finish(null, body);
    });
    req.on("aborted", () => fail("请求体接收中断", 400));
    req.on("close", () => {
      if (!settled) fail("请求体未接收完成", 400);
    });
    // Keep an error listener after settlement to absorb late transport failures.
    req.on("error", (err) => finish(err));
  });
}

function normalizeCredBody(b = {}) {
  if (b.credential && typeof b.credential === "object") {
    return { ...b.credential, ...b };
  }
  return b;
}

function shQuote(str) {
  return "'" + String(str ?? "").replace(/'/g, "'\\''") + "'";
}

function modeToPerms(mode, isDir, isSym) {
  const typeChar = isDir ? "d" : (isSym ? "l" : "-");
  const chars = ["---", "--x", "-w-", "-wx", "r--", "r-x", "rw-", "rwx"];
  const u = chars[(mode >> 6) & 7];
  const g = chars[(mode >> 3) & 7];
  const o = chars[mode & 7];
  return typeChar + u + g + o;
}

function formatMtime(sec) {
  if (!sec || isNaN(sec)) return "";
  const d = new Date(Number(sec) * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function getSftpContext(serverName, rawBody = {}) {
  const b = normalizeCredBody(rawBody);
  const srv = ensureServers().find((s) => s.name === serverName);
  if (!srv) throw new Error(`服务器未找到: ${serverName}`);
  const session = await sessionManager.getOrCreateSession(serverName, b);
  await session.ensureReady();
  if (!session.client) throw new Error("SSH 客户端未就绪");
  const sftp = await new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error("打开 SFTP 子系统超时 (15s)"));
      }
    }, 15000);
    const finish = (err, handle) => {
      if (settled) {
        try { handle?.end(); } catch (_) {}
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (err) {
        try { handle?.end(); } catch (_) {}
        reject(err);
      } else resolve(handle);
    };
    try {
      session.client.sftp(finish);
    } catch (err) {
      finish(err);
    }
  });
  return { srv, session, sftp };
}

function sftpRealpath(sftp, targetPath) {
  return new Promise((resolve) => {
    sftp.realpath(targetPath || ".", (err, absPath) => {
      if (err || !absPath) resolve(targetPath || ".");
      else resolve(absPath);
    });
  });
}

async function resolveRemotePath(sftp, session, inputPath) {
  let p = String(inputPath ?? "");
  if (!p) {
    p = (session && session.cwd && session.cwd !== "~") ? session.cwd : ".";
  }
  if (p === "~") {
    return await sftpRealpath(sftp, ".");
  }
  if (p.startsWith("~/")) {
    const home = await sftpRealpath(sftp, ".");
    p = home.replace(/\/+$/, "") + "/" + p.slice(2);
  }
  return p;
}

function sftpRealpathStrict(sftp, targetPath) {
  return new Promise((resolve, reject) => {
    sftp.realpath(targetPath, (err, absPath) => {
      if (err) return reject(err);
      if (!absPath || !absPath.startsWith("/")) return reject(new Error("远程路径解析失败"));
      resolve(absPath);
    });
  });
}

async function resolveDeletionTarget(sftp, session, inputPath) {
  const expanded = (await resolveRemotePath(sftp, session, inputPath)).replace(/\/+$/, "");
  const slash = expanded.lastIndexOf("/");
  const name = expanded.slice(slash + 1);
  if (!name || name === "." || name === "..") {
    throw Object.assign(new Error("禁止删除根目录或以 . / .. 结尾的路径"), { statusCode: 400 });
  }
  const parent = slash < 0 ? "." : (expanded.slice(0, slash) || "/");
  // Let the remote filesystem resolve parent symlinks and '..' in order. Do not
  // realpath the leaf: unlink must remove a symlink itself, not its destination.
  const realParent = await sftpRealpathStrict(sftp, parent);
  return realParent.replace(/\/+$/, "") + "/" + name;
}

function readSftpFileBounded(sftp, remotePath, maxBytes, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    let settled = false, handle = null, total = 0;
    const chunks = [];
    const closeHandle = (h) => { try { sftp.close(h, () => {}); } catch (_) {} };
    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (handle) { closeHandle(handle); handle = null; }
      chunks.length = 0;
      if (err) reject(err); else resolve(data);
    };
    const tooLarge = () => Object.assign(new Error("文件超过在线下载限制 (10MB)"), { statusCode: 413 });
    const timer = setTimeout(() => finish(Object.assign(new Error(`在线下载超时 (${Math.ceil(timeoutMs / 1000)}s)`), { statusCode: 504 })), timeoutMs);
    const readNext = () => {
      if (settled) return;
      // At the limit, read only one extra byte to distinguish EOF from overflow.
      const buffer = Buffer.alloc(Math.min(65536, maxBytes - total + 1));
      try {
        sftp.read(handle, buffer, 0, buffer.length, total, (err, bytesRead) => {
          if (settled) return;
          if (err) return finish(err);
          if (!Number.isInteger(bytesRead) || bytesRead < 0 || bytesRead > buffer.length) {
            return finish(new Error("SFTP 返回无效的读取长度"));
          }
          if (bytesRead === 0) return finish(null, Buffer.concat(chunks, total));
          if (total + bytesRead > maxBytes) return finish(tooLarge());
          // A short read must not retain the entire 64KiB request buffer.
          chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
          total += bytesRead;
          readNext();
        });
      } catch (err) { finish(err); }
    };
    try {
      sftp.open(remotePath, "r", (err, opened) => {
        if (settled) { if (opened) closeHandle(opened); return; }
        if (err) return finish(err);
        handle = opened;
        try {
          sftp.fstat(handle, (statErr, stats) => {
            if (settled) return;
            if (statErr) return finish(statErr);
            const isFile = typeof stats.isFile === "function"
              ? stats.isFile() : ((stats.mode & 0o170000) === 0o100000);
            if (!isFile) return finish(Object.assign(new Error("仅支持下载普通文件"), { statusCode: 400 }));
            if (stats.size > maxBytes) return finish(tooLarge());
            readNext();
          });
        } catch (err) { finish(err); }
      });
    } catch (err) { finish(err); }
  });
}

function sortFileItems(items) {
  // Match localeCompare's default locale/options, but initialize the collator
  // once per listing instead of for every comparison in an O(n log n) sort.
  if (items.length < 2) return items;
  const compareNames = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
  return items.sort((a, b) => {
    if (a.type === "dir" && b.type !== "dir") return -1;
    if (a.type !== "dir" && b.type === "dir") return 1;
    return compareNames(a.name, b.name);
  });
}

async function listRemoteFiles(serverName, targetPath, rawBody = {}) {
  const b = normalizeCredBody(rawBody);
  const srv = ensureServers().find((s) => s.name === serverName);
  if (!srv) throw new Error(`服务器未找到: ${serverName}`);

  try {
    const { session, sftp } = await getSftpContext(serverName, b);
    try {
      const resolvedInput = await resolveRemotePath(sftp, session, targetPath);
      const absPath = await sftpRealpath(sftp, resolvedInput);
      const list = await new Promise((resolve, reject) => {
        sftp.readdir(absPath, (err, entries) => {
          if (err) reject(err);
          else resolve(entries || []);
        });
      });

      const items = [];
      for (const item of list) {
        const name = item.filename;
        if (!name || name === "." || name === "..") continue;
        const attrs = item.attrs || {};
        const mode = attrs.mode || 0;
        const isDir = typeof attrs.isDirectory === "function"
          ? attrs.isDirectory()
          : ((mode & 0o170000) === 0o040000);
        const isSym = typeof attrs.isSymbolicLink === "function"
          ? attrs.isSymbolicLink()
          : ((mode & 0o170000) === 0o120000);
        const longnamePerms = item.longname ? item.longname.split(/\s+/)[0] : "";
        const permissions = (longnamePerms && longnamePerms.length >= 10)
          ? longnamePerms.slice(0, 10)
          : modeToPerms(mode, isDir, isSym);
        items.push({
          name,
          type: isDir ? "dir" : "file",
          size: Number(attrs.size || 0),
          mtime: formatMtime(attrs.mtime),
          permissions,
        });
      }
      return { ok: true, path: absPath, items: sortFileItems(items) };
    } finally {
      try { sftp.end(); } catch (_) {}
    }
  } catch (sftpErr) {
    // Security/validation failures and explicit session requests must not downgrade.
    if (sftpErr?.noFallback || (sftpErr?.statusCode >= 400 && sftpErr.statusCode < 500) || b.session || b.sessionId) {
      throw sftpErr;
    }
    // Fallback to quiet shell execution only for ordinary subsystem failures.
    const { credential: cred, error } = connectionCredential(srv, b);
    if (error) throw new Error(error);
    const activeId = sessionManager.serverDefaults.get(serverName);
    const activeSess = activeId ? sessionManager.get(activeId) : null;
    const rawTarget = String(targetPath ?? "") || activeSess?.cwd || "~";
    const cdExpr = (rawTarget === "~")
      ? "cd ~"
      : (rawTarget.startsWith("~/") ? `cd ~/${shQuote(rawTarget.slice(2))}`
        : `cd ${shQuote(rawTarget.startsWith("/") ? rawTarget : "./" + rawTarget)}`);
    // Never turn a failed cd into a successful listing of the original directory.
    // Keep option compatibility retries inside the target and isolate the cd from
    // the persistent terminal (including relative names beginning with '-').
    const cmd = `(${cdExpr} && pwd && (ls -la --time-style=+%Y-%m-%d_%H:%M 2>/dev/null || ls -la))`;
    let out = "";
    if (activeSess && activeSess.state === "connected") {
      const r = await activeSess.run(cmd, 15000);
      if (!r.ok) throw new Error(r.stderr || sftpErr.message || "读取目录失败");
      out = r.stdout;
    } else {
      const r = await execSSH(srv, cmd, cred, 15000);
      if (!r.ok) throw new Error(r.err || sftpErr.message || "读取目录失败");
      out = r.out;
    }
    const lines = out.split(/\r?\n/).filter(Boolean);
    const resolvedPath = lines.shift() || rawTarget;
    const items = [];
    for (const line of lines) {
      if (line.startsWith("total ")) continue;
      const m = line.match(/^([dlcbps-][rwxstST-]{9}\+?)\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\d{4}-\d{2}-\d{2}_\d{2}:\d{2}|\w+\s+\d+\s+[\d:]+)\s+(.+)$/);
      if (!m) continue;
      const perms = m[1].slice(0, 10);
      const size = Number(m[2]) || 0;
      const mtime = m[3].replace("_", " ");
      let name = m[4];
      if (perms.startsWith("l") && name.includes(" -> ")) {
        name = name.split(" -> ")[0];
      }
      if (name === "." || name === "..") continue;
      items.push({
        name,
        type: perms.startsWith("d") ? "dir" : "file",
        size,
        mtime,
        permissions: perms,
      });
    }
    return { ok: true, path: resolvedPath, items: sortFileItems(items) };
  }
}

function cleanServer(s, prev = null) {
  const proxyJump = s.proxyJump !== undefined ? String(s.proxyJump || "").trim() : String(prev?.proxyJump || "").trim();
  return {
    name: String(s.name || ""),
    hostname: String(s.hostname || s.name || ""),
    user: String(s.user || ""),
    port: Number(s.port) || 22,
    identityFile: String(s.identityFile || ""),
    group: String(s.group || "默认"),
    ...(proxyJump ? { proxyJump } : {}),
    ...(s.credentialId ? { credentialId: String(s.credentialId) } : {}),
  };
}

const API_TOKEN = randomBytes(24).toString("hex");
let activePort = Number(process.env.AGY_SSH_DESKTOP_PORT || process.env.AGY_SSH_PORT) || 18762;
const mcpHttpSessions = new Map(); // sessionId -> { createdAt, lastActiveAt }
const sseClients = new Map(); // sessionId -> { res, heartbeat }

function clampTimeout(val, def = 30000) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return def;
  return Math.max(1000, Math.min(600000, Math.floor(n)));
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (origin === "null") return true;
  return /^(?:file:\/\/|vscode-file:\/\/|vscode-webview:\/\/|https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$)/i.test(origin);
}

function isLoopbackHost(hostHeader) {
  if (!hostHeader) return true;
  const h = String(hostHeader).trim().toLowerCase();
  return /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(h);
}

function extractRequestToken(req, u) {
  const auth = String(req.headers.authorization || "");
  if (/^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, "").trim();
  const headerToken = String(req.headers["x-agy-ssh-token"] || "").trim();
  if (headerToken) return headerToken;
  const queryToken = String(u.searchParams.get("token") || "").trim();
  return queryToken;
}

function isMcpTokenValid(token) {
  if (!token) return false;
  return token === API_TOKEN || token === mcpConfig.token;
}

function isMcpAuthorized(req, u) {
  if (!isLoopbackHost(req.headers.host)) {
    return { ok: false, status: 403, error: "Forbidden host header (loopback only)" };
  }
  const token = extractRequestToken(req, u);
  const hasValidToken = isMcpTokenValid(token);
  const origin = req.headers.origin;
  if (origin) {
    if (!isAllowedOrigin(origin)) {
      return { ok: false, status: 403, error: "Forbidden origin" };
    }
    if (!hasValidToken) {
      return { ok: false, status: 401, error: "Unauthorized: browser MCP requests require Authorization Bearer token" };
    }
    return { ok: true };
  }
  if (mcpConfig.requireAuth && !hasValidToken) {
    return { ok: false, status: 401, error: "Unauthorized: missing or invalid MCP Bearer token" };
  }
  return { ok: true };
}

function localApiRequest(method, pathname, body = null, timeoutMs = 305000) {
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
    const req = http.request({
      hostname: "127.0.0.1",
      port: activePort,
      path: pathname,
      method,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Agy-Ssh-Token": API_TOKEN,
        ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
      },
    }, (res) => {
      response = res;
      let data = "";
      let bytes = 0;
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        if (settled) return;
        bytes += Buffer.byteLength(chunk);
        if (bytes > 32 * 1024 * 1024) {
          finish(new Error("agy-ssh-desktop 内部响应超过 32 MiB 限制"));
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
        finish(null, parsed);
      });
      res.on("error", (err) => finish(err));
      res.on("aborted", () => finish(new Error("内部 API 响应中途断开")));
    });
    req.on("error", (err) => finish(err));
    timer = setTimeout(() => {
      finish(new Error("内部 API 请求超时"));
      response?.destroy();
      req.destroy();
    }, timeoutMs);
    if (payload) req.write(payload);
    req.end();
  });
}

const mcpHandler = createMcpHandler({
  apiRequest: localApiRequest,
  serverInfo: { name: "agy-ssh-desktop", version: "2.1.0" },
});

function readRawJsonBody(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    let done = false;
    req.on("data", (chunk) => {
      if (done) return;
      total += chunk.length;
      if (total > maxBytes) {
        done = true;
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (done) return;
      done = true;
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve(null);
      try { resolve(JSON.parse(text)); }
      catch { reject(Object.assign(new Error("Invalid JSON"), { statusCode: 400 })); }
    });
    req.on("error", (err) => {
      if (done) return;
      done = true;
      reject(err);
    });
  });
}

function getMcpInfoPayload() {
  const base = `http://127.0.0.1:${activePort}`;
  return {
    port: activePort,
    mcpHttpUrl: `${base}/mcp`,
    mcpSseUrl: `${base}/sse`,
    mcpToken: mcpConfig.token,
    requireAuth: !!mcpConfig.requireAuth,
    activeHttpSessions: mcpHttpSessions.size,
    activeSseClients: sseClients.size,
    toolsCount: mcpHandler.getToolDefinitions().length,
    dataDir: DATA_DIR,
    portFile: PORT_FILE,
  };
}

async function handleMcpHttpEndpoint(req, res, u) {
  const auth = isMcpAuthorized(req, u);
  if (!auth.ok) {
    return json(res, { jsonrpc: "2.0", id: null, error: { code: -32001, message: auth.error } }, auth.status);
  }
  const p = u.pathname;
  const method = req.method;

  /* ---- Streamable HTTP MCP (/mcp) ---- */
  if (p === "/mcp") {
    if (method === "GET") {
      const accept = String(req.headers.accept || "");
      if (accept.includes("text/event-stream")) {
        const sid = String(req.headers["mcp-session-id"] || "") || randomUUID();
        mcpHttpSessions.set(sid, { createdAt: Date.now(), lastActiveAt: Date.now() });
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "Mcp-Session-Id": sid,
        });
        res.write(": connected\n\n");
        const hb = setInterval(() => {
          if (!res.writableEnded) res.write(": ping\n\n");
        }, 25000);
        if (typeof hb.unref === "function") hb.unref();
        const entry = { res, heartbeat: hb };
        sseClients.set("mcp:" + sid, entry);
        req.on("close", () => {
          clearInterval(hb);
          sseClients.delete("mcp:" + sid);
        });
        return;
      }
      return json(res, {
        ok: true,
        name: "agy-ssh-desktop",
        version: "2.1.0",
        protocol: "mcp-streamable-http",
        endpoints: { streamableHttp: "/mcp", sse: "/sse", messages: "/messages" },
        tools: mcpHandler.getToolDefinitions().length,
      });
    }

    if (method === "DELETE") {
      const sid = String(req.headers["mcp-session-id"] || "");
      if (sid) {
        mcpHttpSessions.delete(sid);
        const sse = sseClients.get("mcp:" + sid);
        if (sse) {
          clearInterval(sse.heartbeat);
          try { sse.res.end(); } catch {}
          sseClients.delete("mcp:" + sid);
        }
      }
      res.writeHead(204);
      return res.end();
    }

    if (method === "POST") {
      let body;
      try {
        body = await readRawJsonBody(req);
      } catch (err) {
        return json(
          res,
          { jsonrpc: "2.0", id: null, error: { code: -32700, message: err.message || "Parse error" } },
          err.statusCode || 400
        );
      }
      if (!body) {
        return json(res, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Empty JSON-RPC body" } }, 400);
      }

      let sid = String(req.headers["mcp-session-id"] || "").trim();
      const messages = Array.isArray(body) ? body : [body];
      if (!sid && messages.some((m) => m && m.method === "initialize")) {
        sid = randomUUID();
      }
      if (sid) {
        const existing = mcpHttpSessions.get(sid);
        mcpHttpSessions.set(sid, { createdAt: existing?.createdAt || Date.now(), lastActiveAt: Date.now() });
        res.setHeader("Mcp-Session-Id", sid);
      }

      const responses = [];
      for (const msg of messages) {
        const resp = await mcpHandler.handleJsonRpc(msg);
        if (resp !== null) responses.push(resp);
      }

      if (responses.length === 0) {
        res.writeHead(202);
        return res.end();
      }
      const out = Array.isArray(body) ? responses : responses[0];
      return json(res, out, 200);
    }

    return json(res, { ok: false, error: "Method not allowed" }, 405);
  }

  /* ---- Legacy HTTP+SSE MCP (/sse & /messages) ---- */
  if (p === "/sse" && method === "GET") {
    const sid = randomUUID();
    const tokenParam = u.searchParams.get("token");
    const msgPath = tokenParam
      ? `/messages?sessionId=${encodeURIComponent(sid)}&token=${encodeURIComponent(tokenParam)}`
      : `/messages?sessionId=${encodeURIComponent(sid)}`;
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    });
    res.write(`event: endpoint\ndata: ${msgPath}\n\n`);
    const hb = setInterval(() => {
      if (!res.writableEnded) res.write(": ping\n\n");
    }, 25000);
    if (typeof hb.unref === "function") hb.unref();
    sseClients.set(sid, { res, heartbeat: hb });
    req.on("close", () => {
      clearInterval(hb);
      sseClients.delete(sid);
    });
    return;
  }

  if (p === "/messages" && method === "POST") {
    const sid = String(u.searchParams.get("sessionId") || "").trim();
    const client = sseClients.get(sid);
    if (!sid || !client || client.res.writableEnded) {
      return json(res, { ok: false, error: "Unknown or closed SSE sessionId" }, 404);
    }
    let body;
    try {
      body = await readRawJsonBody(req);
    } catch (err) {
      return json(
        res,
        { jsonrpc: "2.0", id: null, error: { code: -32700, message: err.message || "Parse error" } },
        err.statusCode || 400
      );
    }
    res.writeHead(202, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true }));

    const messages = Array.isArray(body) ? body : [body];
    for (const msg of messages) {
      try {
        const resp = await mcpHandler.handleJsonRpc(msg);
        if (resp !== null && !client.res.writableEnded) {
          client.res.write(`event: message\ndata: ${JSON.stringify(resp)}\n\n`);
        }
      } catch (err) {
        if (!client.res.writableEnded && msg?.id !== undefined) {
          const errResp = { jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: err?.message || "Internal error" } };
          client.res.write(`event: message\ndata: ${JSON.stringify(errResp)}\n\n`);
        }
      }
    }
    return;
  }

  return json(res, { ok: false, error: "Not found" }, 404);
}

async function handleHttpRequest(req, res) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Agy-Ssh-Token, Authorization, Mcp-Session-Id, Last-Event-ID");
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  // 预检请求不携带自定义令牌值，必须先于鉴权放行，再由实际请求严格校验令牌
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  let u;
  try {
    u = new URL(req.url, "http://127.0.0.1");
  } catch {
    return json(res, { ok: false, error: "Invalid request URL" }, 400);
  }
  const p = u.pathname;
  const method = req.method;

  // MCP HTTP / SSE 协议入口（使用独立的 Loopback + Host + Origin + Bearer 鉴权）
  if (p === "/mcp" || p === "/sse" || p === "/messages") {
    return handleMcpHttpEndpoint(req, res, u);
  }

  const reqToken = String(req.headers["x-agy-ssh-token"] || "");
  const tokenOk = reqToken === API_TOKEN;
  if (p !== "/api/status" && !tokenOk) {
    return json(res, { ok: false, error: "Unauthorized: missing or invalid X-Agy-Ssh-Token" }, 401);
  }

  try {
    /* ---- 状态 ---- */
    if (p === "/api/status") {
      return json(res, {
        ok: true,
        app: "agy-ssh-desktop",
        version: "2.1.0",
        port: activePort,
        servers: ensureServers().length,
        credentials: loadCreds().length,
        activeSessions: sessionManager.list().length,
        uptime: Math.floor(process.uptime()),
        mcp: {
          httpUrl: `http://127.0.0.1:${activePort}/mcp`,
          sseUrl: `http://127.0.0.1:${activePort}/sse`,
          requireAuth: !!mcpConfig.requireAuth,
          activeHttpSessions: mcpHttpSessions.size,
          activeSseClients: sseClients.size,
        },
      });
    }

    if (p === "/api/window/focus" && method === "POST") {
      try { onFocusRequestHandler?.(); } catch {}
      return json(res, { ok: true });
    }

    /* ---- MCP 接入信息与设置 ---- */
    if (p === "/api/mcp/info" && method === "GET") {
      return json(res, { ok: true, ...getMcpInfoPayload() });
    }

    if (p === "/api/mcp/settings" && method === "POST") {
      const b = await readBody(req);
      let changed = false;
      if (typeof b.requireAuth === "boolean") {
        mcpConfig.requireAuth = b.requireAuth;
        changed = true;
      }
      if (b.rotateToken === true) {
        mcpConfig.token = randomBytes(24).toString("hex");
        changed = true;
      }
      if (changed) {
        saveMcpConfig(mcpConfig);
        writeRuntimePortFile();
        audit({ action: "mcp-settings-update", requireAuth: mcpConfig.requireAuth, rotated: !!b.rotateToken });
      }
      return json(res, { ok: true, ...getMcpInfoPayload() });
    }

    /* ---- 服务器 CRUD ---- */
    if (p === "/api/servers" && method === "GET")
      return json(res, { ok: true, servers: ensureServers() });

    if (p === "/api/servers/import-ssh" && method === "POST") {
      const imported = importSSHConfig();
      const currentList = ensureServers();
      const existingNames = new Set(currentList.map((s) => s.name));
      const added = imported.filter((s) => !existingNames.has(s.name));
      if (added.length > 0) {
        const merged = [...currentList, ...added];
        saveServers(merged);
        audit({ action: "import-ssh-config", added: added.length });
        return json(res, { ok: true, added: added.length, servers: merged });
      }
      return json(res, { ok: true, added: 0, servers: currentList });
    }

    if (p === "/api/servers" && method === "POST") {
      const b = await readBody(req);
      const s = cleanServer(b);
      if (!s.name) return json(res, { ok: false, error: "缺少名称" }, 400);
      const list = ensureServers();
      if (list.some((x) => x.name === s.name)) return json(res, { ok: false, error: "名称已存在" }, 400);
      list.push(s); saveServers(list);
      audit({ action: "server-add", name: s.name });
      return json(res, { ok: true, servers: list });
    }

    if (p === "/api/servers" && method === "PUT") {
      const b = await readBody(req);
      const old = String(b.oldName || b.name || "");
      const list = ensureServers();
      const i = list.findIndex((x) => x.name === old);
      if (i < 0) return json(res, { ok: false, error: "未找到" }, 404);
      const prev = list[i];
      const s = cleanServer(b, prev);
      if (!old || !s.name) return json(res, { ok: false, error: "缺少名称" }, 400);
      if (s.name !== old && list.some((x, idx) => idx !== i && x.name === s.name)) {
        return json(res, { ok: false, error: "名称已存在" }, 400);
      }
      const connChanged =
        prev.hostname !== s.hostname ||
        Number(prev.port || 22) !== Number(s.port || 22) ||
        (prev.user || "") !== (s.user || "") ||
        (prev.identityFile || "") !== (s.identityFile || "") ||
        (prev.credentialId || "") !== (s.credentialId || "") ||
        (prev.proxyJump || "") !== (s.proxyJump || "");
      list[i] = s; saveServers(list);
      if (connChanged) {
        await sessionManager.closeByServer(old);
      } else {
        sessionManager.renameServer(old, s);
      }
      audit({ action: "server-edit", from: old, to: s.name, connChanged });
      return json(res, { ok: true, servers: list });
    }

    if (p === "/api/servers" && method === "DELETE") {
      const b = await readBody(req);
      const name = String(b.name || "");
      const list = ensureServers().filter((x) => x.name !== name);
      saveServers(list);
      await sessionManager.closeByServer(name);
      audit({ action: "server-delete", name });
      return json(res, { ok: true, servers: list });
    }

    if (p === "/api/servers/credential" && method === "POST") {
      const body = await readBody(req);
      const { server: name, hostname, port, username, password, id } = body;
      if (typeof username !== "string" || !username.trim() || typeof password !== "string" ||
          !password || typeof id !== "string" || !/^ssh-[0-9a-f]{32}$/.test(id)) {
        return json(res, { ok: false, error: "缺少有效的登录凭据" }, 400);
      }
      const servers = ensureServers();
      const index = servers.findIndex((s) => s.name === name);
      const current = servers[index];
      if (!current || (current.hostname || current.name) !== hostname || (current.port || 22) !== port) {
        return json(res, { ok: false, error: "服务器配置已变更，请刷新后重新连接" }, 409);
      }
      const credentials = loadCreds();
      const account = username.trim();
      const saved = credentials.find((item) =>
        item.username === account && item.password && decrypt(item.password) === password);
      if (current.credentialId && (current.credentialId === id || current.credentialId === saved?.id)) {
        return json(res, { ok: true, server: current });
      }
      if (current.credentialId || credentials.some((item) => item.id === id)) {
        return json(res, { ok: false, error: "凭据配置已变更，请刷新后重新连接" }, 409);
      }
      const credential = saved || {
        id, name: account, username: account, password: encrypt(password), identityFile: "",
      };
      const updated = { ...current, credentialId: credential.id };
      if (!saved) saveCreds([...credentials, credential]);
      try {
        servers[index] = updated;
        saveServers(servers);
      } catch (error) {
        if (!saved) {
          try {
            saveCreds(credentials);
          } catch (rollbackError) {
            // Two files cannot be atomically replaced together. Keep each cache
            // aligned with its last successful write and report failed recovery.
            throw new AggregateError([error, rollbackError],
              "服务器保存失败，凭据回滚也失败；可能保留未绑定凭据，请检查存储后重试");
          }
        }
        throw error;
      }
      audit({ action: "credential-save", name: credential.name, server: current.name });
      return json(res, { ok: true, server: updated });
    }

    /* ---- 凭据 CRUD ---- */
    if (p === "/api/credentials" && method === "GET") {
      const list = loadCreds().map((c) => ({
        id: c.id, name: c.name, username: c.username,
        hasPassword: !!c.password, identityFile: c.identityFile,
      }));
      return json(res, { ok: true, credentials: list });
    }

    if (p === "/api/credentials" && method === "POST") {
      const b = await readBody(req);
      const list = loadCreds();
      // A timestamp is not an identity: concurrent creates or clock rollback
      // must never turn a new credential into an update of an existing one.
      const id = String(b.id || "cred-" + randomUUID());
      const i = list.findIndex((x) => x.id === id);
      if (!b.id && i >= 0) {
        return json(res, { ok: false, error: "凭据 ID 冲突，请重试" }, 409);
      }
      const prev = list[i];
      const c = {
        id,
        name: String(b.name || ""),
        username: b.username === undefined ? prev?.username || "" : String(b.username || ""),
        password: b.password === undefined
          ? list[i]?.password || ""
          : b.password ? encrypt(String(b.password)) : "",
        identityFile: b.identityFile === undefined ? prev?.identityFile || "" : String(b.identityFile || ""),
      };
      if (!c.name) return json(res, { ok: false, error: "缺少角色名称" }, 400);
      if (i >= 0) list[i] = c; else list.push(c);
      saveCreds(list);
      if (prev && (prev.username !== c.username || prev.password !== c.password || prev.identityFile !== c.identityFile)) {
        await sessionManager.closeByCredential(id);
      }
      audit({ action: "credential-save", name: c.name });
      return json(res, { ok: true, credentials: list.map((x) => ({ id: x.id, name: x.name, username: x.username, hasPassword: !!x.password })) });
    }

    if (p === "/api/credential/decrypt" && method === "POST") {
      if (process.env.AGY_SSH_ALLOW_DECRYPT !== "1") {
        return json(res, { ok: false, error: "出于安全策略，默认禁用明文凭据导出接口" }, 403);
      }
      const b = await readBody(req);
      const c = loadCreds().find((x) => x.id === String(b.id || ""));
      if (!c) return json(res, { ok: false, error: "凭据未找到" }, 404);
      audit({ action: "credential-decrypt", name: c.name });
      return json(res, { ok: true, username: c.username, password: decrypt(c.password) });
    }

    if (p === "/api/credentials" && method === "DELETE") {
      const b = await readBody(req);
      const id = String(b.id || "");
      const list = loadCreds().filter((x) => x.id !== id);
      saveCreds(list);
      await sessionManager.closeByCredential(id);
      audit({ action: "credential-delete", id });
      return json(res, { ok: true, credentials: list.map((x) => ({ id: x.id, name: x.name })) });
    }

    /* ---- 历史 ---- */
    if (p === "/api/history") {
      const history = readHistory();
      if (u.searchParams.get("view") === "commands") {
        return json(res, { ok: true, commands: recentHistoryCommands(history) });
      }
      return json(res, { ok: true, history });
    }

    /* ---- 持久化会话管理 (Persistent Sessions) ---- */
    if (p === "/api/sessions/start" && method === "POST") {
      const b = await readBody(req);
      const serverName = String(b.server || "");
      if (!serverName) return json(res, { ok: false, error: "缺少 server 参数" }, 400);
      try {
        const s = await sessionManager.createSession(serverName, b);
        audit({ action: "session-start", session: s.id, server: serverName });
        return json(res, {
          ok: true,
          session: {
            id: s.id,
            alias: s.alias,
            name: s.name,
            server: s.server,
            cwd: s.cwd,
            state: s.state,
            createdAt: s.createdAt,
          },
        });
      } catch (err) {
        return json(res, { ok: false, error: err.message }, err?.statusCode || 500);
      }
    }

    if (p === "/api/sessions/send" && method === "POST") {
      const b = await readBody(req);
      const sid = String(b.session || b.sessionId || "");
      const command = String(b.command || "");
      if (!sid || !command) return json(res, { ok: false, error: "缺少 session 或 command 参数" }, 400);

      const s = sessionManager.get(sid);
      const denied = checkCommand(command);
      if (denied) {
        audit({ session: sid, command, denied, ok: false });
        if (s) {
          pushTerminalLog(s.server, {
            session: s.id,
            alias: s.alias,
            user: (s.cred && s.cred.username) || s.serverConfig.user || "user",
            host: s.serverConfig.hostname || s.serverConfig.name,
            cwd: s.cwd,
            command,
            stdout: "",
            stderr: "命令被安全策略拒绝: " + denied,
            code: 1,
            ok: false,
            ms: 0,
            source: b.source || "mcp",
          });
        }
        return json(res, { ok: false, error: "命令被安全策略拒绝: " + denied });
      }

      if (!s) return json(res, { ok: false, error: "会话未找到或已关闭: " + sid }, 404);

      const t0 = Date.now();
      const r = await s.run(command, clampTimeout(b.timeout));
      const ms = Date.now() - t0;
      audit({ session: sid, server: s.server, command, ok: r.ok, ms });
      pushHistory({ server: s.server, command, ok: r.ok, ms, out: (r.stdout || "").slice(0, 500) });

      // 记录到内存终端日志，实时同步到 UI
      const user = (s.cred && s.cred.username) || s.serverConfig.user || "user";
      const host = s.serverConfig.hostname || s.serverConfig.name;
      pushTerminalLog(s.server, {
        session: s.id,
        alias: s.alias,
        user,
        host,
        cwd: r.cwd || s.cwd,
        command,
        stdout: r.stdout,
        stderr: r.stderr,
        code: r.code,
        ok: r.ok,
        ms,
        source: b.source || "mcp",
      });

      return json(res, { ok: r.ok, code: r.code, stdout: r.stdout, stderr: r.stderr, cwd: r.cwd, ms });
    }

    if ((p === "/api/sessions/list" && (method === "GET" || method === "POST")) ||
        (p === "/api/sessions" && method === "GET")) {
      const filter = req.method === "POST" ? (await readBody(req)).server : u.searchParams.get("server");
      const list = sessionManager.list(filter);
      return json(res, { ok: true, sessions: list });
    }

    if (p === "/api/sessions/close" && method === "POST") {
      const b = await readBody(req);
      const sid = String(b.session || b.sessionId || "");
      if (!sid) return json(res, { ok: false, error: "缺少 session 参数" }, 400);
      const closed = await sessionManager.close(sid);
      audit({ action: "session-close", session: sid, closed });
      return json(res, { ok: true, closed });
    }

    /* ---- 连接状态 / 重连 ---- */
    if (p === "/api/connection/status" && method === "POST") {
      const b = await readBody(req);
      const action = b.action || "status";
      if (action === "status") {
        return json(res, { ok: true, sessions: sessionManager.list() });
      }
      if (action === "reconnect") {
        const srv = String(b.server || "");
        if (!srv) return json(res, { ok: false, error: "缺少 server 参数" }, 400);
        const oldId = sessionManager.serverDefaults.get(srv);
        if (oldId) await sessionManager.close(oldId);
        const s = await sessionManager.getOrCreateSession(srv);
        return json(res, { ok: true, session: { id: s.id, alias: s.alias, state: s.state, cwd: s.cwd } });
      }
      if (action === "disconnect") {
        const srv = String(b.server || "");
        const closed = srv ? await sessionManager.closeByServer(srv) : await sessionManager.close("all");
        return json(res, { ok: true, closed });
      }
      if (action === "cleanup") {
        let closed = 0;
        for (const s of sessionManager.list()) {
          if (s.state === "closed" || s.state === "error" || s.state === "disconnected") closed += await sessionManager.close(s.id);
        }
        return json(res, { ok: true, closed });
      }
      return json(res, { ok: false, error: "未知的 action" }, 400);
    }

    /* ---- 执行命令（统一支持持久化与向后兼容） ---- */
    if (p === "/api/exec" && method === "POST") {
      const b = await readBody(req);
      const name = String(b.server || "");
      const command = String(b.command || "");
      if (!name || !command) return json(res, { ok: false, error: "缺少 server 或 command" }, 400);

      const srv = ensureServers().find((s) => s.name === name);
      if (!srv) return json(res, { ok: false, error: "服务器未找到: " + name }, 404);

      const { credential: cred, error } = connectionCredential(srv, b);
      if (error) return json(res, { ok: false, error }, 400);

      const user = (cred && cred.username) || srv.user || "user";
      const host = srv.hostname || srv.name;

      const denied = checkCommand(command);
      if (denied) {
        audit({ server: name, command, denied, ok: false });
        pushTerminalLog(name, {
          user,
          host,
          cwd: "~",
          command,
          stdout: "",
          stderr: "命令被安全策略拒绝: " + denied,
          code: 1,
          ok: false,
          ms: 0,
          source: b.source || "mcp",
        });
        return json(res, { ok: false, error: "命令被安全策略拒绝: " + denied });
      }

      // 如果明确指定一次性执行模式 (oneShot)
      if (b.oneShot === true) {
        const t0 = Date.now();
        const r = await execSSH(srv, command, cred, clampTimeout(b.timeout));
        const ms = Date.now() - t0;
        audit({ server: name, credential: cred?.name || null, command, ok: r.ok, ms });
        pushHistory({ server: name, command, ok: r.ok, ms, out: (r.out || "").slice(0, 500) });

        pushTerminalLog(name, {
          user,
          host,
          cwd: "~",
          command,
          stdout: r.out,
          stderr: r.err,
          code: r.code,
          ok: r.ok,
          ms,
          source: b.source || "mcp",
        });

        return json(res, { ok: r.ok, code: r.code, stdout: r.out, stderr: r.err, ms });
      }

      // 默认走长期持久化 Shell 会话（保留 cwd、环境变量、上下文）
      try {
        const s = await sessionManager.getOrCreateSession(name, {
          sessionId: b.session || b.sessionId,
          ...b,
        });
        const t0 = Date.now();
        const r = await s.run(command, clampTimeout(b.timeout));
        const ms = Date.now() - t0;
        audit({ server: name, session: s.id, command, ok: r.ok, ms });
        pushHistory({ server: name, session: s.id, command, ok: r.ok, ms, out: (r.stdout || "").slice(0, 500) });

        pushTerminalLog(name, {
          session: s.id,
          alias: s.alias,
          user: (s.cred && s.cred.username) || srv.user || user,
          host,
          cwd: r.cwd || s.cwd,
          command,
          stdout: r.stdout,
          stderr: r.stderr,
          code: r.code,
          ok: r.ok,
          ms,
          source: b.source || "mcp",
        });

        return json(res, { ok: r.ok, code: r.code, stdout: r.stdout, stderr: r.stderr, cwd: r.cwd, ms, session: s.id });
      } catch (err) {
        // 显式指定了 session 或属于参数/归属/安全校验失败时，禁止静默回退到一次性执行
        if (err?.noFallback || b.session || b.sessionId) {
          return json(res, { ok: false, error: err.message }, err?.statusCode || 400);
        }
        // 如果持久化会话遇到连接级问题，回退到一次性 SSH 执行并返回
        console.warn("[agy-ssh] 会话执行异常，回退一次性执行:", err.message);
        const t0 = Date.now();
        const r = await execSSH(srv, command, cred, clampTimeout(b.timeout));
        const ms = Date.now() - t0;
        audit({ server: name, command, ok: r.ok, ms, fallback: true });
        pushHistory({ server: name, command, ok: r.ok, ms, out: (r.out || "").slice(0, 500) });

        pushTerminalLog(name, {
          user,
          host,
          cwd: "~",
          command,
          stdout: r.out,
          stderr: r.err,
          code: r.code,
          ok: r.ok,
          ms,
          source: b.source || "mcp",
        });

        return json(res, { ok: r.ok, code: r.code, stdout: r.out, stderr: r.err, ms });
      }
    }

    /* ---- 批量执行命令 ---- */
    if (p === "/api/exec/batch" && method === "POST") {
      const b = await readBody(req);
      const name = String(b.server || "");
      const commands = Array.isArray(b.commands) ? b.commands.map((c) => String(c || "").trim()).filter(Boolean) : [];
      if (!name || commands.length === 0) {
        return json(res, { ok: false, error: "缺少 server 或非空 commands 数组" }, 400);
      }
      if (commands.length > 20) {
        return json(res, { ok: false, error: "单次批量命令数量不能超过 20 条" }, 400);
      }

      const srv = ensureServers().find((s) => s.name === name);
      if (!srv) return json(res, { ok: false, error: "服务器未找到: " + name }, 404);

      const { credential: cred, error } = connectionCredential(srv, b);
      if (error) return json(res, { ok: false, error }, 400);

      for (let i = 0; i < commands.length; i++) {
        const denied = checkCommand(commands[i]);
        if (denied) {
          audit({ server: name, command: commands[i], denied, ok: false, batchIndex: i });
          return json(res, { ok: false, error: `第 ${i + 1} 条命令被安全策略拒绝: ${denied}` }, 403);
        }
      }

      const perTimeout = clampTimeout(b.timeout);
      const stopOnError = b.stopOnError === true;
      const user = (cred && cred.username) || srv.user || "user";
      const host = srv.hostname || srv.name;

      try {
        const s = await sessionManager.getOrCreateSession(name, {
          sessionId: b.session || b.sessionId,
          ...b,
        });
        const results = [];
        for (const cmd of commands) {
          const t0 = Date.now();
          const r = await s.run(cmd, perTimeout);
          const ms = Date.now() - t0;
          audit({ server: name, session: s.id, command: cmd, ok: r.ok, ms, batch: true });
          pushTerminalLog(name, {
            session: s.id,
            alias: s.alias,
            user: (s.cred && s.cred.username) || srv.user || user,
            host,
            cwd: r.cwd || s.cwd,
            command: cmd,
            stdout: r.stdout,
            stderr: r.stderr,
            code: r.code,
            ok: r.ok,
            ms,
            source: b.source || "mcp",
          });
          results.push({ command: cmd, stdout: r.stdout, stderr: r.stderr, code: r.code, ms });
          if (stopOnError && !r.ok) break;
        }
        pushHistory({
          server: name,
          command: `[batch x${results.length}] ${commands.join(" ; ").slice(0, 200)}`,
          ok: results.every((r) => r.code === 0),
          ms: results.reduce((sum, r) => sum + r.ms, 0),
          out: "",
        });
        return json(res, { ok: true, results, cwd: s.cwd, session: s.id, alias: s.alias });
      } catch (err) {
        return json(res, { ok: false, error: err.message }, 500);
      }
    }

    /* ---- 终端日志查询与管理 (内存级，长期保留至 Antigravity 退出) ---- */
    if (p === "/api/terminal/logs" && method === "GET") {
      const serverName = u.searchParams.get("server");
      const sessionParam = u.searchParams.get("session") || "";
      const since = Number(u.searchParams.get("since") || 0);
      if (!serverName) return json(res, { ok: false, error: "缺少 server 参数" }, 400);

      const srv = ensureServers().find((s) => s.name === serverName);
      const activeSession = sessionParam
        ? (sessionManager.sessions?.get(sessionParam) || sessionManager.get?.(sessionParam))
        : (() => {
            const activeSessionId = sessionManager.serverDefaults.get(serverName);
            return activeSessionId ? sessionManager.sessions.get(activeSessionId) : null;
          })();
      if (activeSession && activeSession.server !== serverName) {
        return json(res, { ok: false, error: "会话不属于指定服务器" }, 409);
      }
      const cred = srv ? connectionCredential(srv).credential : null;
      const user = (activeSession?.cred && activeSession.cred.username) ||
                   (cred && cred.username) || srv?.user || "user";
      const host = srv?.hostname || srv?.name || serverName;
      const cwd = activeSession?.cwd || "~";

      const targetSid = sessionParam ? (activeSession ? activeSession.id : sessionParam) : "";
      const page = getTerminalLogPage(serverName, u.searchParams.get("cursor"), since, targetSid);
      return json(res, {
        ok: true,
        server: serverName,
        session: targetSid,
        user,
        host,
        cwd,
        state: activeSession?.state || "idle",
        ...page,
      });
    }

    if (p === "/api/terminal/logs" && method === "DELETE") {
      const serverName = u.searchParams.get("server");
      const sessionParam = u.searchParams.get("session") || "";
      if (sessionParam && !serverName) return json(res, { ok: false, error: "缺少 server 参数" }, 400);
      if (serverName && sessionParam) {
        const target = sessionManager.sessions?.get(sessionParam) || sessionManager.get?.(sessionParam);
        if (target && target.server !== serverName) {
          return json(res, { ok: false, error: "会话不属于指定服务器" }, 409);
        }
        const targetSid = target ? target.id : sessionParam;
        sessionTerminalLogs.delete(targetSid);
        sessionLogEpochs.delete(targetSid);
        const list = serverTerminalLogs.get(serverName) || [];
        serverTerminalLogs.set(serverName, list.filter((item) => item.session !== targetSid));
        scheduleTerminalLogsSave();
        return json(res, { ok: true, cleared: true, cursor: getTerminalLogPage(serverName, null, 0, targetSid).cursor });
      } else if (serverName) {
        serverTerminalLogs.delete(serverName);
        terminalLogEpochs.delete(serverName);
      } else {
        serverTerminalLogs.clear();
        terminalLogEpochs.clear();
        sessionTerminalLogs.clear();
        sessionLogEpochs.clear();
      }
      scheduleTerminalLogsSave();
      return json(res, { ok: true, cleared: true,
        ...(serverName ? { cursor: getTerminalLogPage(serverName).cursor } : {}) });
    }

    /* ---- 测试 ---- */
    if (p === "/api/test" && method === "POST") {
      const b = await readBody(req);
      const srv = ensureServers().find((s) => s.name === String(b.server || ""));
      if (!srv) return json(res, { ok: false, error: "服务器未找到" }, 404);
      const { credential: cred, error } = connectionCredential(srv, b);
      if (error) return json(res, { ok: false, error }, 400);
      const r = await execSSH(srv, "echo __AGY_SSH_OK__", cred, 10000);
      return json(res, { ok: r.ok && (r.out || "").includes("__AGY_SSH_OK__"), out: r.out, err: r.err });
    }

    /* ---- 健康检查 ---- */
    if (p === "/api/health-check" && method === "POST") {
      const b = await readBody(req);
      const name = String(b.server || "");
      if (!name) return json(res, { ok: false, error: "缺少 server 参数" }, 400);
      const srv = ensureServers().find((s) => s.name === name);
      if (!srv) return json(res, { ok: false, error: "服务器未找到: " + name }, 404);
      const s = await sessionManager.getOrCreateSession(name, b);
      const resUptime = await s.run("uptime", 5000);
      const resMem = await s.run("free -m 2>/dev/null || cat /proc/meminfo | head -4", 5000);
      const resDisk = await s.run("df -h / 2>/dev/null | tail -1", 5000);

      const payload = {
        ok: true,
        server: name,
        uptime: resUptime.stdout.trim(),
        memory: resMem.stdout.trim(),
        disk: resDisk.stdout.trim(),
        cwd: s.cwd,
        checkedAt: new Date().toISOString(),
      };
      if (b.detailed === true) {
        const resPs = await s.run("ps aux --sort=-%cpu 2>/dev/null | head -n 6 || ps -ef | head -n 6", 5000);
        const resInode = await s.run("df -i / 2>/dev/null | tail -1", 5000);
        payload.topProcesses = resPs.stdout.trim();
        payload.inodeUsage = resInode.stdout.trim();
      }
      return json(res, payload);
    }

    /* ---- 远程文件管理器 API (/api/files & /api/files/*) ---- */
    if ((p === "/api/files" || p === "/api/files/list") && (method === "GET" || method === "POST")) {
      const b = method === "POST" ? await readBody(req) : {};
      const srvName = String(b.server || u.searchParams.get("server") || "");
      const remotePath = String(b.path ?? u.searchParams.get("path") ?? "");
      if (!srvName) return json(res, { ok: false, error: "缺少 server 参数" }, 400);
      try {
        const result = await listRemoteFiles(srvName, remotePath, b);
        return json(res, result);
      } catch (err) {
        return json(res, { ok: false, error: err.message || String(err) }, err.statusCode || 500);
      }
    }

    if (p === "/api/files/upload" && method === "POST") {
      const b = await readBody(req, 80 * 1024 * 1024);
      const srvName = String(b.server || "");
      const remoteDir = String(b.remoteDir ?? b.path ?? "");
      const rawFilename = String(b.filename || "");
      const filename = path.posix.basename(rawFilename.replace(/\\/g, "/"));
      const contentBase64 = String(b.contentBase64 ?? b.content ?? "");

      if (!srvName || !filename) {
        return json(res, { ok: false, error: "缺少 server 或 filename 参数" }, 400);
      }

      const rawB64 = contentBase64.includes(",") ? contentBase64.split(",").pop() : contentBase64;
      const buf = Buffer.from(rawB64, "base64");

      let sftp;
      try {
        const context = await getSftpContext(srvName, b);
        sftp = context.sftp;
        const { srv, session } = context;
        const targetDir = await resolveRemotePath(sftp, session, remoteDir);
        const absDir = await sftpRealpath(sftp, targetDir);
        const fullRemotePath = path.posix.join(absDir, filename);

        await new Promise((resolve, reject) => {
          sftp.writeFile(fullRemotePath, buf, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });

        audit({ action: "files-upload", server: srvName, remotePath: fullRemotePath, size: buf.length, ok: true });
        const user = (session.cred && session.cred.username) || srv.user || "user";
        const host = srv.hostname || srv.name;
        pushTerminalLog(srvName, {
          user,
          host,
          cwd: absDir,
          command: `[SFTP 上传] ${filename} -> ${fullRemotePath} (${buf.length} bytes)`,
          stdout: `文件上传成功: ${fullRemotePath} (${buf.length} 字节)`,
          stderr: "",
          code: 0,
          ok: true,
          ms: 0,
          source: "sftp",
        });

        return json(res, { ok: true, remotePath: fullRemotePath, size: buf.length });
      } catch (err) {
        return json(res, { ok: false, error: err.message || String(err) }, 500);
      } finally {
        try { sftp?.end(); } catch (_) {}
      }
    }

    if (p === "/api/files/mkdir" && method === "POST") {
      const b = await readBody(req);
      const srvName = String(b.server || "");
      const parentPath = String(b.path ?? b.remoteDir ?? "");
      const name = String(b.name ?? "");
      if (!srvName || !name) {
        return json(res, { ok: false, error: "缺少 server 或目录名称 name" }, 400);
      }
      let sftp;
      try {
        const context = await getSftpContext(srvName, b);
        sftp = context.sftp;
        const { session } = context;
        const resolvedParent = await resolveRemotePath(sftp, session, parentPath);
        const absParent = await sftpRealpath(sftp, resolvedParent);
        const targetDir = name.startsWith("/") ? name : path.posix.join(absParent, name);

        await new Promise((resolve, reject) => {
          sftp.mkdir(targetDir, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
        audit({ action: "files-mkdir", server: srvName, path: targetDir, ok: true });
        return json(res, { ok: true, path: targetDir });
      } catch (err) {
        return json(res, { ok: false, error: err.message || String(err) }, 500);
      } finally {
        try { sftp?.end(); } catch (_) {}
      }
    }

    if (p === "/api/files/delete" && method === "POST") {
      const b = await readBody(req);
      const srvName = String(b.server || "");
      const targetPath = String(b.path ?? "");
      if (!srvName || !targetPath) {
        return json(res, { ok: false, error: "缺少 server 或 path 参数" }, 400);
      }
      if (targetPath === "/" || targetPath === "." || targetPath === ".." || targetPath === "~" || targetPath === "$HOME") {
        return json(res, { ok: false, error: "禁止删除根目录、主目录或当前目录本身" }, 400);
      }
      const PROTECTED_DIRS = new Set(["/", "/home", "/root", "/etc", "/usr", "/var", "/bin", "/sbin", "/lib", "/opt", "/boot", "/dev", "/proc", "/sys"]);
      let sftp;
      try {
        const context = await getSftpContext(srvName, b);
        sftp = context.sftp;
        const homeDir = await sftpRealpathStrict(sftp, ".");
        const resolvedTarget = await resolveDeletionTarget(sftp, context.session, targetPath);
        if (PROTECTED_DIRS.has(resolvedTarget) || (homeDir && resolvedTarget === homeDir)) {
          return json(res, { ok: false, error: `禁止删除受保护目录: ${resolvedTarget}` }, 400);
        }

        let isDirTarget = false;
        await new Promise((resolve, reject) => {
          sftp.lstat(resolvedTarget, (statErr, stats) => {
            if (statErr) return reject(statErr);
            isDirTarget = typeof stats.isDirectory === "function"
              ? stats.isDirectory()
              : ((stats.mode & 0o170000) === 0o040000);
            if (targetPath.endsWith("/") && !isDirTarget) {
              return reject(Object.assign(new Error("以 / 结尾的删除路径必须是实际目录"), { statusCode: 400 }));
            }
            const fn = isDirTarget ? sftp.rmdir.bind(sftp) : sftp.unlink.bind(sftp);
            fn(resolvedTarget, (delErr) => {
              if (delErr) {
                if (isDirTarget) return reject(Object.assign(new Error("目录非空或无权删除（当前仅支持删除文件或空目录）"), { statusCode: 400 }));
                reject(delErr);
              }
              else resolve();
            });
          });
        });
        audit({ action: "files-delete", server: srvName, path: resolvedTarget, ok: true });
        return json(res, { ok: true, path: resolvedTarget });
      } catch (err) {
        return json(res, { ok: false, error: err.message || String(err) }, err.statusCode || 500);
      } finally {
        try { sftp?.end(); } catch (_) {}
      }
    }

    if ((p === "/api/files/read" || p === "/api/files/download") && (method === "POST" || method === "GET")) {
      const b = method === "POST" ? await readBody(req) : {};
      const srvName = String(b.server || u.searchParams.get("server") || "");
      const targetPath = String(b.path ?? u.searchParams.get("path") ?? "");
      if (!srvName || !targetPath) {
        return json(res, { ok: false, error: "缺少 server 或 path 参数" }, 400);
      }
      const MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024; // 10MB safety cap (supports >=5MB required)
      // Preview metadata may be stale or absent. Enforce its smaller bound while
      // reading, not after allocating/downloading the normal 10MB response.
      const maxBytes = b.maxBytes === undefined ? MAX_DOWNLOAD_BYTES : b.maxBytes;
      if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_DOWNLOAD_BYTES) {
        return json(res, { ok: false, error: "maxBytes 必须为 1 到 10485760 之间的整数" }, 400);
      }
      let sftp;
      try {
        const context = await getSftpContext(srvName, b);
        sftp = context.sftp;
        const resolvedTarget = await resolveRemotePath(sftp, context.session, targetPath);
        const filename = path.posix.basename(resolvedTarget);

        const dataBuf = await readSftpFileBounded(sftp, resolvedTarget, maxBytes);

        audit({ action: "files-download", server: srvName, path: resolvedTarget, size: dataBuf.length, ok: true });
        return json(res, {
          ok: true,
          filename,
          path: resolvedTarget,
          size: dataBuf.length,
          contentBase64: dataBuf.toString("base64"),
        });
      } catch (err) {
        return json(res, { ok: false, error: err.message || String(err) }, err.statusCode || 500);
      } finally {
        try { sftp?.end(); } catch (_) {}
      }
    }

    /* ---- SFTP 文件上传与下载 ---- */
    if (p === "/api/sftp/upload" && method === "POST") {
      const b = await readBody(req);
      const { server: srvName, localPath, remotePath } = b;
      if (![srvName, localPath, remotePath].every((value) => typeof value === "string" && value.length > 0 && !value.includes("\0"))) {
        return json(res, { ok: false, error: "server、localPath 和 remotePath 必须是非空字符串，且不能包含 NUL" }, 400);
      }
      const { sftp } = await getSftpContext(srvName, b);

      try {
        await new Promise((resolve, reject) => {
          sftp.fastPut(localPath, remotePath, (err) => err ? reject(err) : resolve());
        });
        audit({ action: "sftp-upload", server: srvName, localPath, remotePath, ok: true });
        return json(res, { ok: true, localPath, remotePath });
      } finally {
        try { sftp.end(); } catch (_) {}
      }
    }

    if (p === "/api/sftp/download" && method === "POST") {
      const b = await readBody(req);
      const { server: srvName, remotePath, localPath } = b;
      if (![srvName, localPath, remotePath].every((value) => typeof value === "string" && value.length > 0 && !value.includes("\0"))) {
        return json(res, { ok: false, error: "server、remotePath 和 localPath 必须是非空字符串，且不能包含 NUL" }, 400);
      }
      const { sftp } = await getSftpContext(srvName, b);

      try {
        await new Promise((resolve, reject) => {
          sftp.fastGet(remotePath, localPath, (err) => err ? reject(err) : resolve());
        });
        audit({ action: "sftp-download", server: srvName, localPath, remotePath, ok: true });
        return json(res, { ok: true, localPath, remotePath });
      } finally {
        try { sftp.end(); } catch (_) {}
      }
    }

    /* ---- known_hosts ---- */
    if (p === "/api/known-hosts/remove" && method === "POST") {
      const b = await readBody(req);
      const host = String(b.host || "").trim();
      const port = Number(b.port);
      if (!host) return json(res, { ok: false, error: "缺少 host" }, 400);
      // A hash hides its port as well as its hostname. An explicit endpoint is
      // required so both trust stores remove exactly the same host identity.
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return json(res, { ok: false, error: "必须指定有效的 port (1–65535)" }, 400);
      }

      // 同步清理插件私有指纹库 (~/.agy-ssh/known_hosts.json) 与内存缓存
      loadKnownHostPins();
      let removedStore = 0;
      const k = `${host}:${port}`;
      if (knownHostsCache[k]) {
        const next = { ...knownHostsCache };
        delete next[k];
        writeJson(KNOWN_HOSTS_FILE, next);
        knownHostsCache = next;
        removedStore++;
      }

      // 同步清理系统 ~/.ssh/known_hosts
      const kh = path.join(homedir(), ".ssh", "known_hosts");
      let removedSys = 0;
      if (existsSync(kh)) {
        const lines = readFileSync(kh, "utf8").split(/\r?\n/);
        const kept = [];
        for (const line of lines) {
          const updated = removeKnownHostEndpoint(line, host, port);
          if (updated !== line) removedSys++;
          if (updated !== null) kept.push(updated);
        }
        if (removedSys > 0) {
          writeFileSync(kh + ".agy-ssh.bak", lines.join("\n"));
          writeFileSync(kh, kept.join("\n"));
        }
      }
      const removed = removedStore + removedSys;
      if (removed > 0) audit({ action: "known-hosts-remove", host, port, removedStore, removedSys });
      return json(res, { ok: true, removed, removedStore, removedSys, backup: removedSys > 0 ? kh + ".agy-ssh.bak" : undefined });
    }

    return json(res, { error: "not found" }, 404);
  } catch (e) {
    return json(res, { ok: false, error: String(e?.message || e) }, e?.statusCode || 500);
  }
}

// EventEmitter does not await an async HTTP listener. Always consume rejections,
// including failures before route dispatch or while formatting an error response.
const server = http.createServer((req, res) => {
  handleHttpRequest(req, res).catch((err) => {
    console.error("[agy-ssh-desktop] request error:", err?.message || err);
    if (res.destroyed) return;
    if (!res.headersSent) {
      try {
        json(res, { ok: false, error: "Internal server error" }, 500);
        return;
      } catch (_) {
        // If even the fallback responder fails, terminate only this response.
      }
    }
    res.destroy();
  });
});

let wrotePortFile = false;
function writeRuntimePortFile() {
  if (!wrotePortFile) return;
  try {
    const payload = {
      app: "agy-ssh-desktop",
      port: activePort,
      pid: process.pid,
      token: API_TOKEN,
      mcpToken: mcpConfig.token,
      mcpHttpUrl: `http://127.0.0.1:${activePort}/mcp`,
      mcpSseUrl: `http://127.0.0.1:${activePort}/sse`,
      requireAuth: !!mcpConfig.requireAuth,
      startedAt: new Date().toISOString(),
    };
    const tmp = `${PORT_FILE}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
    renameSync(tmp, PORT_FILE);
    try { chmodSync(PORT_FILE, 0o600); } catch {}
  } catch {}
}

function cleanupRuntimePortFile() {
  if (!wrotePortFile) return;
  try {
    if (existsSync(PORT_FILE)) {
      const data = JSON.parse(readFileSync(PORT_FILE, "utf8"));
      if (data && data.pid === process.pid) {
        rmSync(PORT_FILE, { force: true });
      }
    }
  } catch {}
  wrotePortFile = false;
}

let started = false;
let shuttingDown = false;
let onFocusRequestHandler = null;

function listenOnce(port, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve(server.address().port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

export async function startBackendServer({
  port,
  host = "127.0.0.1",
  writePortFile = true,
  portFallback = true,
  onFocusRequest = null,
} = {}) {
  if (typeof onFocusRequest === "function") {
    onFocusRequestHandler = onFocusRequest;
  }
  if (started) {
    return {
      server,
      port: activePort,
      token: API_TOKEN,
      ...getMcpInfoPayload(),
      stop: stopBackendServer,
    };
  }
  const hasExplicitPort = port !== undefined && port !== null;
  const envPort = Number(process.env.AGY_SSH_DESKTOP_PORT || process.env.AGY_SSH_PORT);
  const startPort = hasExplicitPort ? Number(port) : (Number.isFinite(envPort) && envPort > 0 ? envPort : 18762);
  const maxAttempts = startPort === 0 || !portFallback ? 1 : 21;

  let boundPort = null;
  let lastErr = null;
  for (let i = 0; i < maxAttempts; i++) {
    const candidate = startPort === 0 ? 0 : startPort + i;
    try {
      boundPort = await listenOnce(candidate, host);
      break;
    } catch (err) {
      lastErr = err;
      if (err && err.code === "EADDRINUSE" && i < maxAttempts - 1) continue;
      throw err;
    }
  }
  if (boundPort === null) throw lastErr || new Error("Failed to bind backend port");

  activePort = boundPort;
  started = true;
  shuttingDown = false;
  if (writePortFile) {
    wrotePortFile = true;
    writeRuntimePortFile();
  }
  console.log(`[agy-ssh-desktop] API & MCP 监听 http://${host}:${activePort} (MCP: /mcp, /sse)`);
  return {
    server,
    port: activePort,
    token: API_TOKEN,
    ...getMcpInfoPayload(),
    stop: stopBackendServer,
  };
}

export async function stopBackendServer() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (historyWriteTimer !== null) {
    clearTimeout(historyWriteTimer);
    historyWriteTimer = null;
  }
  flushHistory();
  flushTerminalLogsSync();
  for (const client of sseClients.values()) {
    clearInterval(client.heartbeat);
    try { client.res.end(); } catch {}
  }
  sseClients.clear();
  mcpHttpSessions.clear();
  try { await sessionManager.close("all"); } catch {}
  cleanupRuntimePortFile();
  if (started) {
    started = false;
    await new Promise((resolve) => {
      try { server.close(() => resolve()); }
      catch { resolve(); }
    });
  }
}

export { API_TOKEN, DATA_DIR, PORT_FILE, getMcpInfoPayload, handleHttpRequest, sessionManager };

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  startBackendServer().catch((err) => {
    console.error("[agy-ssh-desktop] 启动失败:", err?.message || err);
    process.exit(1);
  });
  const onSignal = (sig) => {
    console.log(`[agy-ssh-desktop] 收到 ${sig}，正在退出并释放所有会话资源...`);
    stopBackendServer().finally(() => process.exit(0));
  };
  process.on("SIGTERM", () => onSignal("SIGTERM"));
  process.on("SIGINT", () => onSignal("SIGINT"));
  process.on("SIGHUP", () => onSignal("SIGHUP"));
  process.on("disconnect", () => onSignal("disconnect"));
}
