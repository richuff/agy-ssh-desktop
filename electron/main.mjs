import { app, BrowserWindow, ipcMain, nativeTheme, Menu, Tray, clipboard, shell, nativeImage } from "electron";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, mkdirSync, copyFileSync, readFileSync } from "node:fs";
import { startBackendServer, stopBackendServer, getMcpInfoPayload, DATA_DIR, PORT_FILE } from "../backend/server.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, "..");

let mainWindow = null;
let tray = null;
let backendInfo = null;
let isQuitting = false;

function resolveMcpStdioPath() {
  const raw = path.join(APP_ROOT, "mcp-server.mjs");
  const unpacked = app.isPackaged ? raw.replace(/app\.asar([\\/])/, "app.asar.unpacked$1") : raw;
  const srcMcp = existsSync(unpacked) ? unpacked : raw;

  // Single-file portable exe extracts to a temporary directory on every launch.
  // Mirror the lightweight pure-JS MCP bridge into ~/.agy-ssh/mcp-bridge/ so agents have a stable path.
  if (app.isPackaged && process.env.PORTABLE_EXECUTABLE_DIR) {
    try {
      const bridgeDir = path.join(DATA_DIR, "mcp-bridge");
      const bridgeBackend = path.join(bridgeDir, "backend");
      mkdirSync(bridgeBackend, { recursive: true });
      const dstMcp = path.join(bridgeDir, "mcp-server.mjs");
      const srcCore = path.join(path.dirname(srcMcp), "backend", "mcp-core.mjs");
      const dstCore = path.join(bridgeBackend, "mcp-core.mjs");
      if (existsSync(srcMcp)) copyFileSync(srcMcp, dstMcp);
      if (existsSync(srcCore)) copyFileSync(srcCore, dstCore);
      return dstMcp;
    } catch {}
  }

  return srcMcp;
}

function resolveIconPath() {
  const pngPath = path.join(APP_ROOT, "assets", "icon.png");
  if (existsSync(pngPath)) return pngPath;
  const icoPath = path.join(APP_ROOT, "assets", "icon.ico");
  if (existsSync(icoPath)) return icoPath;
  return undefined;
}

function getRuntimeConfig() {
  const mcp = getMcpInfoPayload();
  return {
    port: backendInfo?.port || mcp.port,
    token: backendInfo?.token || "",
    mcpToken: mcp.mcpToken,
    mcpHttpUrl: mcp.mcpHttpUrl,
    mcpSseUrl: mcp.mcpSseUrl,
    requireAuth: mcp.requireAuth,
    mcpStdioPath: resolveMcpStdioPath(),
    dataDir: mcp.dataDir,
    portFile: mcp.portFile,
    version: app.getVersion() || "2.1.0",
    isDark: nativeTheme.shouldUseDarkColors,
    themeSource: nativeTheme.themeSource,
    platform: process.platform,
  };
}

function createWindow() {
  const isDark = nativeTheme.shouldUseDarkColors;
  const iconPath = resolveIconPath();

  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    title: "AGY SSH — SSH 终端管理器",
    backgroundColor: isDark ? "#16192B" : "#FFFFFF",
    autoHideMenuBar: true,
    show: false,
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    const rendererUrl = `file://${path.join(APP_ROOT, "renderer", "index.html").replace(/\\/g, "/")}`;
    if (!url.toLowerCase().startsWith(rendererUrl.toLowerCase().slice(0, rendererUrl.lastIndexOf("/") + 1))) {
      event.preventDefault();
    }
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  void mainWindow.loadFile(path.join(APP_ROOT, "renderer", "index.html"));
}

function showAndFocusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function focusExistingInstanceFromPortFile() {
  return new Promise((resolve) => {
    try {
      if (!existsSync(PORT_FILE)) return resolve(false);
      const info = JSON.parse(readFileSync(PORT_FILE, "utf8"));
      if (!info || !Number(info.port) || !info.token || info.pid === process.pid) {
        return resolve(false);
      }
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port: Number(info.port),
          path: "/api/window/focus",
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Agy-Ssh-Token": info.token,
            "Content-Length": "2",
          },
          timeout: 1200,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode === 200);
        }
      );
      req.on("timeout", () => {
        try { req.destroy(); } catch {}
        resolve(false);
      });
      req.on("error", () => resolve(false));
      req.write("{}");
      req.end();
    } catch {
      resolve(false);
    }
  });
}

function setupTray() {
  if (tray) return;
  try {
    const iconPath = resolveIconPath();
    if (!iconPath) return;
    const img = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip(`AGY SSH Desktop (MCP: 127.0.0.1:${backendInfo?.port || 18762})`);
    const rebuildMenu = () => {
      const cfg = getRuntimeConfig();
      const menu = Menu.buildFromTemplate([
        {
          label: "显示 AGY SSH 窗口",
          click: () => showAndFocusMainWindow(),
        },
        { type: "separator" },
        { label: `MCP 运行中 · 127.0.0.1:${cfg.port}`, enabled: false },
        {
          label: "复制 Streamable HTTP MCP 地址",
          click: () => clipboard.writeText(cfg.mcpHttpUrl),
        },
        {
          label: "复制 Stdio MCP 入口路径",
          click: () => clipboard.writeText(cfg.mcpStdioPath),
        },
        { type: "separator" },
        {
          label: "退出 AGY SSH",
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ]);
      tray?.setContextMenu(menu);
    };
    rebuildMenu();
    tray.on("click", () => showAndFocusMainWindow());
  } catch (err) {
    console.warn("[agy-ssh-desktop] Tray init skipped:", err?.message || err);
  }
}

function registerIpc() {
  ipcMain.on("agy-ssh:get-runtime-config", (event) => {
    event.returnValue = getRuntimeConfig();
  });

  ipcMain.handle("agy-ssh:copy-text", (_event, text) => {
    clipboard.writeText(String(text ?? ""));
    return true;
  });

  ipcMain.handle("agy-ssh:set-theme", (_event, mode) => {
    const valid = mode === "dark" || mode === "light" || mode === "system" ? mode : "system";
    nativeTheme.themeSource = valid;
    const isDark = nativeTheme.shouldUseDarkColors;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(isDark ? "#16192B" : "#FFFFFF");
    }
    return { themeSource: nativeTheme.themeSource, isDark };
  });

  ipcMain.handle("agy-ssh:open-external", (_event, url) => {
    if (typeof url === "string" && /^https?:\/\//i.test(url)) {
      return shell.openExternal(url);
    }
    return false;
  });

  nativeTheme.on("updated", () => {
    const isDark = nativeTheme.shouldUseDarkColors;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(isDark ? "#16192B" : "#FFFFFF");
      mainWindow.webContents.send("agy-ssh:native-theme-updated", {
        isDark,
        themeSource: nativeTheme.themeSource,
      });
    }
  });
}

if (process.env.AGY_SSH_USER_DATA_DIR) {
  try { mkdirSync(process.env.AGY_SSH_USER_DATA_DIR, { recursive: true }); } catch {}
  app.setPath("userData", process.env.AGY_SSH_USER_DATA_DIR);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.exit(0);
} else {
  app.on("second-instance", () => {
    showAndFocusMainWindow();
  });

  app.whenReady().then(async () => {
    if (await focusExistingInstanceFromPortFile()) {
      app.exit(0);
      return;
    }

    try {
      backendInfo = await startBackendServer({
        onFocusRequest: showAndFocusMainWindow,
      });
    } catch (err) {
      console.error("[agy-ssh-desktop] Backend server failed to start:", err?.message || err);
      app.quit();
      return;
    }

    registerIpc();
    createWindow();
    setupTray();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin" && (!tray || isQuitting)) {
      isQuitting = true;
      app.quit();
    }
  });

  app.on("before-quit", (event) => {
    if (isQuitting && !backendInfo) return;
    isQuitting = true;
    if (backendInfo) {
      event.preventDefault();
      const target = backendInfo;
      backendInfo = null;
      if (tray) {
        try { tray.destroy(); } catch {}
        tray = null;
      }
      Promise.resolve(target.stop?.() || stopBackendServer())
        .catch(() => {})
        .finally(() => app.exit(0));
    }
  });
}
