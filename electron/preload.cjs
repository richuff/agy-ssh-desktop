const { contextBridge, ipcRenderer } = require("electron");

const runtimeConfig = ipcRenderer.sendSync("agy-ssh:get-runtime-config") || {
  port: 18762,
  token: "",
  mcpToken: "",
  mcpHttpUrl: "http://127.0.0.1:18762/mcp",
  mcpSseUrl: "http://127.0.0.1:18762/sse",
  requireAuth: false,
  mcpStdioPath: "",
  dataDir: "",
  version: "2.1.0",
  isDark: true,
  themeSource: "system",
  platform: process.platform,
};

contextBridge.exposeInMainWorld("__AGY_SSH_PORT__", runtimeConfig.port);
contextBridge.exposeInMainWorld("__AGY_SSH_TOKEN__", runtimeConfig.token);
contextBridge.exposeInMainWorld("__AGY_SSH_DESKTOP__", {
  ...runtimeConfig,
  getRuntimeConfig: () => ipcRenderer.sendSync("agy-ssh:get-runtime-config"),
  copyText: (text) => ipcRenderer.invoke("agy-ssh:copy-text", String(text ?? "")),
  setTheme: (mode) => ipcRenderer.invoke("agy-ssh:set-theme", mode),
  openExternal: (url) => ipcRenderer.invoke("agy-ssh:open-external", url),
  onNativeThemeChange: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on("agy-ssh:native-theme-updated", handler);
    return () => ipcRenderer.removeListener("agy-ssh:native-theme-updated", handler);
  },
});
