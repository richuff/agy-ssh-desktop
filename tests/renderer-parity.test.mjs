import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const panelSrc = fs.readFileSync(path.join(ROOT, "renderer", "panel.js"), "utf8");
const indexHtml = fs.readFileSync(path.join(ROOT, "renderer", "index.html"), "utf8");
const desktopCss = fs.readFileSync(path.join(ROOT, "renderer", "desktop.css"), "utf8");
const mainSrc = fs.readFileSync(path.join(ROOT, "electron", "main.mjs"), "utf8");
const preloadSrc = fs.readFileSync(path.join(ROOT, "electron", "preload.cjs"), "utf8");

test("Renderer preserves 1:1 agy-ssh design tokens, dark/light themes, and core UI sections", () => {
  for (const token of [
    "--surface:#FFFFFF",
    "--surface:#16192B",
    "--accent:#6E7BF2",
    "--accent-grad:linear-gradient(135deg,#6E7BF2 0%,#A78BFA 55%,#C882F5 100%)",
    "--term-bg:#0F111E",
    ":is(.theme-dark,.vscode-dark)",
    "as-session-bar",
    "as-files-pane",
    "as-dialog-wide",
    "renderCodeViewerHtml",
    "highlightShellCommandHtml",
    "highlightCliOutputHtml",
    "highlightCodeLineHtml",
    "previewRemoteFile",
    "syncTerminalLogs",
  ]) {
    assert.ok(panelSrc.includes(token), `Missing expected agy-ssh feature/style token: ${token}`);
  }
});

test("Renderer is adapted cleanly for full-viewport Electron desktop mode", () => {
  assert.ok(panelSrc.includes('<dialog class="as-panel" data-panel open'), "Main panel should be open by default");
  assert.ok(panelSrc.includes("data-mcp-btn"), "Top bar should expose MCP configuration button");
  assert.ok(panelSrc.includes("data-theme-toggle"), "Top bar should expose theme toggle button");
  assert.ok(panelSrc.includes("showMcpDialog"), "MCP config dialog handler should exist");
  assert.ok(!panelSrc.includes("performMenuMount"), "Antigravity sidebar injection code should be removed");
  assert.ok(!panelSrc.includes("data-close"), "Modal close button should not exist in standalone app header");
  assert.ok(indexHtml.includes('href="./desktop.css"'));
  assert.ok(indexHtml.includes('src="./panel.js"'));
  assert.ok(desktopCss.includes(".as-mcp-modal"));
});

test("Electron main and preload securely wire runtime config and lifecycle", () => {
  assert.ok(mainSrc.includes("requestSingleInstanceLock"));
  assert.ok(mainSrc.includes("startBackendServer"));
  assert.ok(mainSrc.includes("stopBackendServer"));
  assert.ok(mainSrc.includes("mainWindow.on(\"close\""));
  assert.ok(mainSrc.includes("mainWindow?.hide()"));
  assert.ok(mainSrc.includes("contextIsolation: true"));
  assert.ok(mainSrc.includes("nodeIntegration: false"));
  assert.ok(preloadSrc.includes("contextBridge.exposeInMainWorld"));
  assert.ok(preloadSrc.includes("__AGY_SSH_PORT__"));
  assert.ok(preloadSrc.includes("__AGY_SSH_TOKEN__"));
  assert.ok(preloadSrc.includes("__AGY_SSH_DESKTOP__"));
});
