/**
 * agy-ssh-desktop — 独立 Electron 桌面端 SSH 终端与远程文件管理器（内置通用 MCP 服务）
 */
(() => {
  const PANEL_VERSION = "20261214-desktop-v1";
  const ROOT_ID = "__agy_ssh_root__";
  const ITEM_ID = "__agy_ssh_item__";
  const DESKTOP = window.__AGY_SSH_DESKTOP__ || null;
  const API_PORT = Number(window.__AGY_SSH_PORT__) || 18762;
  const API = "http://127.0.0.1:" + API_PORT;
  const API_TOKEN = window.__AGY_SSH_TOKEN__ || "";

  const existingRoot = document.getElementById(ROOT_ID);
  if (
    existingRoot &&
    existingRoot.dataset.version === PANEL_VERSION &&
    existingRoot.dataset.port === String(API_PORT) &&
    existingRoot.dataset.token === API_TOKEN
  ) {
    document.querySelectorAll(`#${ROOT_ID} input`).forEach((i) => i.classList.add("no-focus-ring"));
    window.__agy_ssh_ver = PANEL_VERSION;
    return "already-injected";
  }

  if (window.__agy_ssh_cleanup) {
    try { window.__agy_ssh_cleanup(); } catch (e) {}
  }

  const style = document.createElement("style");
  style.id = "__agy_ssh_style__";
  style.textContent = `
  #${ITEM_ID}{display:flex}
  #${ITEM_ID} .agy-ic{width:16px;height:16px;flex:0 0 16px;opacity:.88;color:#6E7BF2}

  #${ROOT_ID}{
    --surface:#FFFFFF;
    --sidebar:#F8F9FF;
    --panel-alt:#F3F5FF;
    --hover:#EEF1FF;
    --border:#E4E8FC;
    --border-strong:#D0D7F7;
    --text:#1E2246;
    --muted:#646A94;
    --accent:#6E7BF2;
    --accent-hover:#4A58E0;
    --accent-2:#C084FC;
    --accent-pink:#E056C1;
    --accent-grad:linear-gradient(135deg,#6E7BF2 0%,#A78BFA 55%,#C882F5 100%);
    --accent-glow:rgba(110,123,242,.16);
    --selected:rgba(110,123,242,.13);
    --on-accent:#FFFFFF;
    --success:#10B981;
    --danger:#EF4444;
    --warning:#F59E0B;
    --warning-bg:rgba(245,158,11,.13);
    --scrim:rgba(15,17,30,.52);
    --shadow:rgba(20,24,52,.22);
    --term-bg:#0F111E;
    --term-bar:#16192B;
    --term-border:#282C47;
    --term-text:#E8ECFF;
    --term-muted:#8B92C4;
    --term-green:#34D399;
    --term-blue:#7C8BFF;
    --term-yellow:#F59E0B;
    --term-cyan:#38BDF8;
    --term-magenta:#C882F5;
    --term-red:#F87171;
    --term-white:#F8FAFC;
    --sans:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
    --mono:'Cascadia Code','Fira Code','JetBrains Mono','Ubuntu Mono','Menlo',Consolas,monospace;
    --sidebar-w:195px;
    --files-w:320px;
    --files-h:230px;
    color-scheme:light;
  }
  :is(.theme-dark,.vscode-dark) #${ROOT_ID}{
    --surface:#16192B;
    --sidebar:#1A1D30;
    --panel-alt:#131524;
    --hover:#232742;
    --border:#282C47;
    --border-strong:#383E63;
    --text:#E8ECFF;
    --muted:#8B92C4;
    --accent:#6E7BF2;
    --accent-hover:#828DF8;
    --accent-2:#C882F5;
    --accent-pink:#E056C1;
    --accent-grad:linear-gradient(135deg,#6E7BF2 0%,#A78BFA 55%,#C882F5 100%);
    --accent-glow:rgba(110,123,242,.24);
    --selected:rgba(110,123,242,.22);
    --on-accent:#FFFFFF;
    --success:#34D399;
    --danger:#F87171;
    --warning:#F59E0B;
    --warning-bg:rgba(245,158,11,.18);
    --scrim:rgba(7,8,16,.72);
    --shadow:rgba(4,5,12,.58);
    --term-bg:#0F111E;
    --term-bar:#1A1D30;
    --term-border:#282C47;
    color-scheme:dark;
  }
  #${ROOT_ID} *,
  #${ROOT_ID} *::before,
  #${ROOT_ID} *::after{box-sizing:border-box}
  #${ROOT_ID} [hidden]{display:none!important}
  #${ROOT_ID} form{margin:0}
  #${ROOT_ID} :is(button,summary,select,input):focus-visible{
    outline:2px solid var(--accent);outline-offset:1px;
  }
  #${ROOT_ID} .as-panel,
  #${ROOT_ID} .as-dialog{
    margin:auto;padding:0;max-width:none;max-height:none;border:1px solid var(--border);border-radius:14px;
    background:var(--surface);color:var(--text);font:13px/1.45 var(--sans);
    box-shadow:0 20px 60px var(--shadow),0 0 0 1px var(--accent-glow);
  }
  #${ROOT_ID} .as-panel{
    position:fixed;inset:0;width:100%;height:100%;margin:0;border:0;border-radius:0;box-shadow:none;overflow:hidden;
  }
  #${ROOT_ID} .as-panel[open]{display:flex;flex-direction:column}
  #${ROOT_ID} .as-panel::backdrop,
  #${ROOT_ID} .as-dialog::backdrop{background:var(--scrim);backdrop-filter:blur(3px)}
  #${ROOT_ID} :is(h2,h3,p){margin:0}

  /* ---- Top Bar ---- */
  #${ROOT_ID} .as-top{
    display:flex;align-items:center;justify-content:space-between;gap:12px;
    min-height:50px;padding:7px 14px;border-bottom:1px solid var(--border);
    background:var(--sidebar);
  }
  #${ROOT_ID} .as-top-left{
    display:flex;align-items:center;gap:10px;min-width:0;flex:1;
  }
  #${ROOT_ID} .as-top h2{
    display:flex;align-items:center;gap:8px;font-size:14px;font-weight:700;
    letter-spacing:-.01em;white-space:nowrap;
  }
  #${ROOT_ID} .as-brand-icon{
    display:grid;place-items:center;width:28px;height:28px;border-radius:8px;
    background:var(--accent-grad);color:#fff;
    box-shadow:0 2px 10px var(--accent-glow);
  }
  #${ROOT_ID} .as-active-pill{
    display:inline-flex;align-items:center;gap:7px;min-width:0;max-width:420px;
    padding:3px 10px 3px 8px;border-radius:999px;
    background:var(--surface);border:1px solid var(--border);
    box-shadow:0 1px 3px rgba(0,0,0,.04);
  }
  #${ROOT_ID} .as-active-pill .as-workspace-name{
    font-size:12.5px;font-weight:650;color:var(--text);
  }
  #${ROOT_ID} .as-active-pill .as-address{
    font:11.5px/1.3 var(--mono);color:var(--muted);
  }
  #${ROOT_ID} .as-top-right{
    display:flex;align-items:center;gap:6px;flex-wrap:wrap;
  }
  #${ROOT_ID} .as-action-group{
    display:inline-flex;align-items:center;gap:4px;
    padding-right:6px;border-right:1px solid var(--border);
  }
  #${ROOT_ID} .as-service{
    color:var(--muted);font-size:11.5px;padding:2px 8px;border-radius:999px;
    background:var(--hover);
  }
  #${ROOT_ID} .as-service[data-error]{
    color:var(--danger);background:rgba(239,68,68,.12);
  }

  /* ---- Buttons & Inputs ---- */
  #${ROOT_ID} .as-btn,
  #${ROOT_ID} .as-select,
  #${ROOT_ID} .as-field input{
    min-height:29px;margin:0;border:1px solid var(--border);border-radius:7px;
    background:var(--surface);color:var(--text);font:12.5px/1.35 var(--sans);
    transition:background .14s,border-color .14s,color .14s,box-shadow .14s;
  }
  #${ROOT_ID} .as-btn{
    display:inline-flex;align-items:center;justify-content:center;gap:5px;
    padding:4px 10px;white-space:nowrap;cursor:pointer;user-select:none;font-weight:500;
  }
  #${ROOT_ID} .as-btn:hover:not(:disabled){
    background:var(--hover);border-color:var(--border-strong);
  }
  #${ROOT_ID} .as-btn:active:not(:disabled),
  #${ROOT_ID} .as-btn[data-active="true"]{
    background:var(--selected);color:var(--accent);border-color:var(--accent);
  }
  #${ROOT_ID} .as-btn:disabled,
  #${ROOT_ID} .as-select:disabled{opacity:.5;cursor:default}
  #${ROOT_ID} .as-btn.as-quiet{background:transparent;border-color:transparent}
  #${ROOT_ID} .as-btn.as-quiet:hover:not(:disabled){background:var(--hover);border-color:transparent}
  #${ROOT_ID} .as-btn.as-quiet[data-active="true"]{
    background:var(--selected);color:var(--accent);border-color:rgba(110,123,242,.35);
  }
  #${ROOT_ID} .as-btn.as-primary{
    color:var(--on-accent);background:var(--accent-grad);border-color:transparent;font-weight:600;
    box-shadow:0 2px 8px var(--accent-glow);
  }
  #${ROOT_ID} .as-btn.as-primary:hover:not(:disabled){
    filter:brightness(1.05);box-shadow:0 3px 12px var(--accent-glow);
  }
  #${ROOT_ID} .as-btn.as-danger{color:var(--danger)}
  #${ROOT_ID} .as-btn.as-icon-button{width:29px;height:29px;padding:0}
  #${ROOT_ID} .as-btn.as-xs{min-height:25px;padding:2px 7px;font-size:11.5px;border-radius:6px}
  #${ROOT_ID} .as-btn.as-xs.as-icon-button{width:25px;height:25px;padding:0}
  #${ROOT_ID} .as-icon{width:15px;height:15px;flex:none}

  /* ---- Main Body Layout (Sidebar + Splitter + Workspace) ---- */
  #${ROOT_ID} .as-body{
    flex:1;min-height:0;display:flex;position:relative;overflow:hidden;
  }
  #${ROOT_ID} .as-sidebar{
    width:var(--sidebar-w);flex:0 0 var(--sidebar-w);
    display:flex;flex-direction:column;min-width:0;min-height:0;
    border-right:1px solid var(--border);background:var(--sidebar);
    transition:width .16s ease,flex-basis .16s ease,opacity .14s ease;
    overflow:hidden;
  }
  #${ROOT_ID} .as-panel[data-resizing="true"] .as-sidebar,
  #${ROOT_ID} .as-panel[data-resizing="true"] .as-files-pane{
    transition:none!important;
  }
  #${ROOT_ID} .as-panel[data-sidebar-collapsed="true"] .as-sidebar{
    width:0!important;flex-basis:0!important;border-right-width:0;opacity:0;pointer-events:none;
  }
  #${ROOT_ID} .as-sidebar-resizer{
    width:5px;flex:0 0 5px;cursor:col-resize;position:relative;z-index:4;
    background:transparent;margin-left:-2px;margin-right:-3px;
    transition:background .15s;
  }
  #${ROOT_ID} .as-sidebar-resizer:hover,
  #${ROOT_ID} .as-sidebar-resizer[data-dragging="true"]{
    background:var(--accent);
  }
  #${ROOT_ID} .as-panel[data-sidebar-collapsed="true"] .as-sidebar-resizer{
    display:none;
  }

  /* ---- Left Sidebar Content ---- */
  #${ROOT_ID} .as-sidebar-head{
    display:flex;align-items:center;justify-content:space-between;gap:6px;
    min-height:42px;padding:8px 10px 6px 12px;
  }
  #${ROOT_ID} .as-sidebar-head h3{
    display:flex;align-items:center;gap:6px;font-size:12.5px;font-weight:700;
    color:var(--text);white-space:nowrap;
  }
  #${ROOT_ID} .as-count{
    display:inline-flex;align-items:center;justify-content:center;
    min-width:18px;height:18px;padding:0 5px;border-radius:999px;
    background:var(--selected);color:var(--accent);font:600 11px/1 var(--mono);
  }
  #${ROOT_ID} .as-count:empty{display:none}
  #${ROOT_ID} .as-sidebar-tools{display:flex;align-items:center;gap:4px}
  #${ROOT_ID} .as-filter{
    display:flex;align-items:center;gap:6px;margin:0 8px 7px;padding:0 8px;
    min-height:29px;border:1px solid var(--border);border-radius:7px;
    background:var(--surface);color:var(--muted);outline:none;
  }
  #${ROOT_ID} .as-filter:focus,
  #${ROOT_ID} .as-filter:focus-within{
    border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-glow);outline:none!important;
  }
  #${ROOT_ID} .as-filter input{
    width:100%;min-width:0;border:0;outline:none!important;background:transparent;
    color:var(--text);font:12px var(--sans);box-shadow:none!important;-webkit-appearance:none;
  }
  #${ROOT_ID} .as-filter input:focus,
  #${ROOT_ID} .as-filter input:focus-visible,
  body[data-agy-theme] #${ROOT_ID} .as-filter input:focus,
  body[data-agy-theme] #${ROOT_ID} .as-filter input:focus-visible{
    outline:none!important;box-shadow:none!important;border:none!important;
  }
  #${ROOT_ID} .as-filter input::placeholder{color:var(--muted)}
  #${ROOT_ID} .as-servers{flex:1;overflow:auto;overscroll-behavior:contain;padding:0 7px 10px}
  #${ROOT_ID} :is(.as-servers,.as-output,.as-history-list,.as-file-list){scrollbar-width:thin}
  #${ROOT_ID} .as-group{
    margin:8px 0 3px;padding-inline:7px;color:var(--muted);
    font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;
  }
  #${ROOT_ID} .as-server{
    width:100%;display:grid;grid-template-columns:8px minmax(0,1fr);gap:8px;align-items:center;
    padding:6px 8px;margin:0 0 2px;border:1px solid transparent;border-radius:7px;
    background:transparent;color:var(--text);font:inherit;text-align:left;cursor:pointer;
    transition:background .12s,border-color .12s;
  }
  #${ROOT_ID} .as-server:hover{background:var(--hover)}
  #${ROOT_ID} .as-server[aria-pressed="true"]{
    background:var(--selected);color:var(--accent);
    border-color:rgba(110,123,242,.3);
  }
  #${ROOT_ID} .as-server:focus-visible{outline-offset:-2px}
  #${ROOT_ID} .as-server-name,
  #${ROOT_ID} .as-server-address,
  #${ROOT_ID} .as-workspace-name,
  #${ROOT_ID} .as-address{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #${ROOT_ID} .as-server-name{font-size:12.5px;font-weight:600;line-height:1.3}
  #${ROOT_ID} .as-server-address{color:var(--muted);font:11px/1.3 var(--mono)}
  #${ROOT_ID} .as-server-state{
    width:7px;height:7px;border-radius:50%;background:var(--border-strong);
    transition:background .2s,box-shadow .2s;
  }
  #${ROOT_ID} .as-server-state[data-state="ok"]{
    background:var(--success);box-shadow:0 0 6px rgba(16,185,129,.45);
  }
  #${ROOT_ID} .as-server-state[data-state="failed"]{
    background:var(--danger);box-shadow:0 0 6px rgba(239,68,68,.45);
  }
  #${ROOT_ID} .as-server-state[data-state="testing"]{
    background:var(--warning);box-shadow:0 0 6px rgba(245,158,11,.5);
  }
  #${ROOT_ID} .as-empty{padding:12px 8px;color:var(--muted);font-size:12px;overflow-wrap:anywhere;text-align:center}
  #${ROOT_ID} .as-empty strong{display:block;color:var(--text);font-weight:600;margin-bottom:3px}

  /* ---- Workspace & Split Area (Terminal + File Explorer) ---- */
  #${ROOT_ID} .as-workspace{
    flex:1;display:flex;flex-direction:column;gap:8px;min-width:0;min-height:0;
    padding:10px 12px;background:var(--surface);position:relative;
  }
  #${ROOT_ID} .as-banners{display:flex;flex-direction:column;gap:6px}
  #${ROOT_ID} .as-banners:empty{display:none}
  #${ROOT_ID} .as-warning{
    display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;
    padding:7px 12px;border-radius:8px;border:1px solid rgba(245,158,11,.35);
    background:var(--warning-bg);color:var(--warning);font-size:12px;font-weight:500;
  }
  #${ROOT_ID} .as-credential-offer{
    display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;
    padding:8px 12px;border:1px solid rgba(110,123,242,.35);border-radius:8px;
    background:var(--panel-alt);
  }
  #${ROOT_ID} .as-credential-offer strong{display:block;font-weight:600;font-size:12.5px}

  #${ROOT_ID} .as-workbench{
    flex:1;min-height:0;min-width:0;display:flex;flex-direction:row;gap:0;
  }
  #${ROOT_ID} .as-panel[data-files-dock="bottom"] .as-workbench{
    flex-direction:column;
  }

  /* ---- Terminal Section ---- */
  #${ROOT_ID} .as-terminal{
    display:flex;flex:1 1 0%;flex-direction:column;min-width:0;min-height:0;
    border:1px solid var(--term-border);border-radius:10px;background:var(--term-bg);
    color-scheme:dark;color:var(--term-text);font:12.5px/1.55 var(--mono);
    box-shadow:inset 0 1px 6px rgba(0,0,0,.45);overflow:hidden;
  }
  #${ROOT_ID} .as-console-head{
    display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px;
    background:var(--term-bar);border-bottom:1px solid var(--term-border);
    color:var(--term-muted);font:12px/1.35 var(--sans);flex-wrap:wrap;
  }
  #${ROOT_ID} .as-console-title-group{display:flex;align-items:center;gap:8px;min-width:0}
  #${ROOT_ID} .as-term-dot-badge{color:var(--accent-2);font-size:10px;display:inline-block}
  #${ROOT_ID} .as-console-title-group strong{
    font-weight:600;color:var(--term-text);font-family:var(--mono);font-size:12px;
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  }
  #${ROOT_ID} .as-term-cwd-badge{
    font:11px/1.2 var(--mono);padding:2px 7px;border-radius:5px;cursor:pointer;
    background:rgba(110,123,242,.18);color:#A5B4FC;border:1px solid rgba(110,123,242,.35);
    transition:background .15s,border-color .15s;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  }
  #${ROOT_ID} .as-term-cwd-badge:hover{
    background:rgba(110,123,242,.3);border-color:#818CF8;color:#fff;
  }
  #${ROOT_ID} .as-console-meta{display:flex;align-items:center;gap:6px;position:relative}
  #${ROOT_ID} [data-status]{font-size:11.5px;font-weight:500}
  #${ROOT_ID} [data-status][data-state="ok"]{color:var(--term-green)}
  #${ROOT_ID} [data-status][data-state="failed"]{color:var(--term-red)}
  #${ROOT_ID} [data-status][data-state="testing"]{color:var(--term-yellow)}
  #${ROOT_ID} .as-term-limit,
  #${ROOT_ID} .as-term-tool-btn{
    font:11px/1 var(--sans);padding:3px 7px;height:23px;min-height:23px;
    display:inline-flex;align-items:center;gap:4px;
    color:var(--term-muted);background:rgba(255,255,255,.04);
    border:1px solid rgba(255,255,255,.08);border-radius:5px;
    cursor:pointer;user-select:none;transition:background .14s,color .14s,border-color .14s;
  }
  #${ROOT_ID} .as-term-limit:hover,
  #${ROOT_ID} .as-term-tool-btn:hover{
    color:var(--term-text);background:rgba(110,123,242,.22);border-color:rgba(110,123,242,.45);
  }
  #${ROOT_ID} .as-history{position:relative}
  #${ROOT_ID} .as-history summary{list-style:none}
  #${ROOT_ID} .as-history summary::-webkit-details-marker{display:none}
  #${ROOT_ID} .as-history[open] summary{
    color:#fff;background:rgba(110,123,242,.35);border-color:var(--accent);
  }
  #${ROOT_ID} .as-history-list{
    position:absolute;z-index:20;right:0;top:calc(100% + 6px);
    width:min(340px,calc(100vw - 60px));max-height:230px;overflow:auto;
    padding:5px;border:1px solid var(--term-border);border-radius:8px;
    background:var(--term-bar);box-shadow:0 12px 32px rgba(0,0,0,.5);
  }
  #${ROOT_ID} .as-history-list button{
    display:block;width:100%;border:0;border-radius:5px;padding:6px 8px;
    color:var(--term-text);background:transparent;font:11.5px/1.4 var(--mono);
    text-align:left;overflow-wrap:anywhere;cursor:pointer;
  }
  #${ROOT_ID} .as-history-list button:hover{background:rgba(110,123,242,.22)}

  #${ROOT_ID} .as-term-trim-notice{
    padding:4px 8px;margin-bottom:6px;border-radius:4px;
    background:rgba(110,123,242,.08);border:1px dashed var(--term-border);
    color:var(--term-muted);font-size:11px;text-align:center;user-select:none;
  }
  #${ROOT_ID} .as-output{
    flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;
    padding:9px 12px;user-select:text;
    background:var(--term-bg);color:var(--term-text);
  }
  #${ROOT_ID} .as-term-welcome{
    padding:7px 10px;margin-bottom:6px;border-radius:7px;
    background:linear-gradient(135deg,rgba(110,123,242,.12),rgba(200,130,245,.08));
    border:1px solid rgba(110,123,242,.24);
    color:var(--term-muted);font-size:11.5px;line-height:1.45;
  }
  #${ROOT_ID} .as-term-welcome-title{color:var(--term-text);font-size:12.5px;margin-bottom:2px}
  #${ROOT_ID} .as-log-entry{margin:0 0 3px}
  #${ROOT_ID} .as-log-prompt-line{
    display:flex;align-items:baseline;flex-wrap:wrap;margin:0;line-height:1.45;
  }
  #${ROOT_ID} .as-prompt{
    display:inline-flex;align-items:baseline;white-space:nowrap;user-select:none;font-weight:500;
  }
  #${ROOT_ID} .as-p-user{color:var(--term-green);font-weight:600}
  #${ROOT_ID} .as-p-sep{color:var(--term-text);opacity:.7}
  #${ROOT_ID} .as-p-path{color:var(--term-blue);font-weight:600}
  #${ROOT_ID} .as-p-char{color:var(--accent-2);margin-left:3px;margin-right:8px;font-weight:700}
  #${ROOT_ID} .as-log-cmd{color:var(--term-white);font-weight:500;overflow-wrap:anywhere}
  #${ROOT_ID} .as-log-meta{display:inline-flex;align-items:center;gap:6px;margin-left:auto;font-size:11px;user-select:none}
  #${ROOT_ID} .as-badge-mcp{
    font:10px/1.2 var(--sans);padding:1px 6px;border-radius:4px;
    background:rgba(200,130,245,.2);color:var(--term-magenta);border:1px solid rgba(200,130,245,.38);
  }
  #${ROOT_ID} .as-log-time{color:var(--term-muted);font-size:10.5px}
  #${ROOT_ID} .as-log-exit{color:var(--term-red);font-weight:600}
  #${ROOT_ID} .as-log-stdout{
    color:var(--term-text);line-height:1.45;white-space:pre-wrap;word-break:break-all;margin:0;
  }
  #${ROOT_ID} .as-log-stderr{
    color:var(--term-red);line-height:1.45;white-space:pre-wrap;word-break:break-all;margin:0;
  }
  /* ---- Syntax & CLI Highlighting ---- */
  #${ROOT_ID} .as-hl-kw{color:#c084fc;font-weight:600}
  #${ROOT_ID} .as-hl-str{color:#6ee7b7}
  #${ROOT_ID} .as-hl-cmt{color:#64748b;font-style:italic}
  #${ROOT_ID} .as-hl-num{color:#fbbf24}
  #${ROOT_ID} .as-hl-key{color:#7dd3fc}
  #${ROOT_ID} .as-hl-flag{color:#93c5fd}
  #${ROOT_ID} .as-hl-op{color:#f472b6}
  #${ROOT_ID} .as-hl-path{color:#38bdf8;text-decoration:underline;text-decoration-color:rgba(56,189,248,.35)}
  #${ROOT_ID} .as-hl-ok{color:#34d399;font-weight:600}
  #${ROOT_ID} .as-hl-warn{color:#fbbf24;font-weight:600}
  #${ROOT_ID} .as-hl-err{color:#f87171;font-weight:600}
  #${ROOT_ID} .as-dialog.as-dialog-wide{width:min(1240px,calc(100vw - 24px));max-height:calc(100vh - 24px)}
  #${ROOT_ID} .as-preview-meta{
    display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-bottom:10px;
    font:11.5px var(--mono);color:var(--muted);
  }
  #${ROOT_ID} .as-preview-actions{margin-left:auto;display:inline-flex;gap:6px}
  #${ROOT_ID} .as-code-view{
    border:1px solid var(--term-border);border-radius:8px;background:var(--term-bg);color:var(--term-text);
    font:12px/1.55 var(--mono);max-height:74vh;overflow:auto;padding:6px 0;margin-bottom:14px;tab-size:2;
  }
  #${ROOT_ID} .as-session-bar{
    display:flex;align-items:center;gap:4px;padding:4px 8px 0;min-height:32px;
    background:var(--term-bar);border-bottom:1px solid var(--term-border);
  }
  #${ROOT_ID} .as-session-tabs{
    display:flex;align-items:flex-end;gap:3px;flex:1;min-width:0;overflow-x:auto;scrollbar-width:none;
  }
  #${ROOT_ID} .as-session-tabs::-webkit-scrollbar{display:none}
  #${ROOT_ID} .as-session-tab{
    display:inline-flex;align-items:center;gap:6px;height:27px;padding:0 8px 0 10px;max-width:210px;
    border:1px solid transparent;border-bottom:none;border-radius:7px 7px 0 0;
    background:transparent;color:var(--term-muted);font:11.5px var(--sans);white-space:nowrap;cursor:pointer;flex:0 0 auto;
    outline:none!important;box-shadow:none!important;
  }
  #${ROOT_ID} .as-session-tab:focus,
  #${ROOT_ID} .as-session-tab:focus-visible{
    outline:none!important;box-shadow:none!important;
  }
  #${ROOT_ID} .as-session-tab:hover{color:var(--term-text);background:rgba(255,255,255,.05)}
  #${ROOT_ID} .as-session-tab[data-active="true"]{
    color:var(--term-white);background:var(--term-bg);border-color:var(--term-border);
    box-shadow:inset 0 2px 0 var(--accent)!important;font-weight:600;
  }
  #${ROOT_ID} .as-session-tab[data-active="true"]:focus,
  #${ROOT_ID} .as-session-tab[data-active="true"]:focus-visible{
    outline:none!important;box-shadow:inset 0 2px 0 var(--accent)!important;
  }
  #${ROOT_ID} .as-session-dot{width:6px;height:6px;border-radius:50%;background:#34d399;flex:none}
  #${ROOT_ID} .as-session-dot[data-state="error"],
  #${ROOT_ID} .as-session-dot[data-state="disconnected"]{background:#f59e0b}
  #${ROOT_ID} .as-session-label{overflow:hidden;text-overflow:ellipsis}
  #${ROOT_ID} .as-session-close{
    width:15px;height:15px;border-radius:4px;display:grid;place-items:center;font-size:11px;opacity:.65;
  }
  #${ROOT_ID} .as-session-close:hover{opacity:1;background:rgba(248,113,113,.2);color:#f87171}
  #${ROOT_ID} .as-session-add{
    height:23px;padding:0 8px;border:1px solid var(--term-border);border-radius:5px;
    background:transparent;color:var(--term-muted);font:11px var(--sans);cursor:pointer;flex:none;margin-bottom:3px;
  }
  #${ROOT_ID} .as-session-add:hover{color:var(--term-white);border-color:var(--accent)}
  #${ROOT_ID} .as-code-line{
    display:grid;grid-template-columns:46px minmax(0,1fr);padding:0 12px 0 0;
  }
  #${ROOT_ID} .as-code-line:hover{background:rgba(110,123,242,.08)}
  #${ROOT_ID} .as-code-ln{
    user-select:none;text-align:right;padding-right:12px;color:var(--term-muted);opacity:.65;
  }
  #${ROOT_ID} .as-code-src{white-space:pre;overflow-wrap:normal}
  #${ROOT_ID} .as-preview-img-wrap{
    display:grid;place-items:center;padding:12px;border-radius:8px;border:1px solid var(--border);
    background:var(--panel-alt);max-height:58vh;overflow:auto;margin-bottom:14px;
  }
  #${ROOT_ID} .as-preview-img-wrap img{max-width:100%;max-height:52vh;object-fit:contain;border-radius:4px}
  #${ROOT_ID} .as-preview-notice{
    padding:18px 14px;border-radius:8px;border:1px solid var(--border);background:var(--panel-alt);
    color:var(--muted);font-size:12.5px;text-align:center;line-height:1.6;margin-bottom:14px;
  }
  #${ROOT_ID} .as-command{
    display:flex;align-items:center;gap:0;padding:5px 8px 5px 12px;
    background:var(--term-bar);border-top:1px solid var(--term-border);
  }
  #${ROOT_ID} .as-command .as-prompt{
    max-width:45%;min-width:0;overflow:hidden;flex:0 1 auto;
  }
  #${ROOT_ID} .as-command .as-p-user{
    flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;
  }
  #${ROOT_ID} .as-command .as-p-sep,
  #${ROOT_ID} .as-command .as-p-char{flex:none}
  #${ROOT_ID} .as-command .as-p-path{
    flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;
  }
  #${ROOT_ID} .as-command:focus-within{border-top-color:var(--accent)}
  #${ROOT_ID} .as-cmd-input{
    flex:1;min-width:0;height:28px;padding:0 4px;border:0;outline:none!important;background:transparent;
    color:var(--term-white);font:inherit;caret-color:var(--accent-2);box-shadow:none!important;
  }
  #${ROOT_ID} .as-cmd-input:focus,
  #${ROOT_ID} .as-cmd-input:focus-visible,
  body[data-agy-theme] #${ROOT_ID} .as-cmd-input:focus,
  body[data-agy-theme] #${ROOT_ID} .as-cmd-input:focus-visible{
    outline:none!important;box-shadow:none!important;border:none!important;
  }
  #${ROOT_ID} .as-cmd-input::placeholder{color:var(--term-muted);opacity:.75}
  #${ROOT_ID} .as-cmd-run{width:28px;height:28px;min-height:28px;padding:0;flex:none;margin-left:6px;border-radius:6px}
  #${ROOT_ID} .as-output::selection,
  #${ROOT_ID} .as-output *::selection{color:#fff;background:rgba(110,123,242,.45)}

  /* ---- Remote File Explorer Pane (Side / Bottom Dock + Drag & Drop Upload) ---- */
  #${ROOT_ID} .as-files-resizer{
    flex:0 0 8px;cursor:col-resize;position:relative;z-index:3;
    display:flex;align-items:center;justify-content:center;
  }
  #${ROOT_ID} .as-files-resizer::after{
    content:"";width:2px;height:28px;border-radius:2px;background:var(--border-strong);
    transition:background .15s,height .15s;
  }
  #${ROOT_ID} .as-files-resizer:hover::after,
  #${ROOT_ID} .as-files-resizer[data-dragging="true"]::after{
    background:var(--accent);height:48px;
  }
  #${ROOT_ID} .as-panel[data-files-dock="bottom"] .as-files-resizer{
    cursor:row-resize;
  }
  #${ROOT_ID} .as-panel[data-files-dock="bottom"] .as-files-resizer::after{
    width:36px;height:2px;
  }
  #${ROOT_ID} .as-panel[data-files-dock="bottom"] .as-files-resizer:hover::after{
    width:56px;height:2px;
  }

  #${ROOT_ID} .as-files-pane{
    width:var(--files-w);flex:0 0 var(--files-w);
    display:flex;flex-direction:column;min-width:220px;min-height:150px;
    border:1px solid var(--border);border-radius:10px;
    background:var(--sidebar);overflow:hidden;position:relative;
  }
  #${ROOT_ID} .as-panel[data-files-dock="bottom"] .as-files-pane{
    width:100%;height:var(--files-h);flex:0 0 var(--files-h);
  }
  #${ROOT_ID} .as-files-head{
    display:flex;align-items:center;justify-content:space-between;gap:6px;
    padding:6px 10px;border-bottom:1px solid var(--border);background:var(--panel-alt);
  }
  #${ROOT_ID} .as-files-title{
    display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--text);
  }
  #${ROOT_ID} .as-files-title svg{color:var(--accent)}
  #${ROOT_ID} .as-files-toolbar{
    display:flex;align-items:center;gap:4px;
  }
  #${ROOT_ID} .as-files-pathbar{
    display:flex;align-items:center;gap:4px;padding:5px 8px;
    border-bottom:1px solid var(--border);background:var(--surface);
  }
  #${ROOT_ID} .as-file-path-input{
    flex:1;min-width:0;height:24px;padding:0 7px;border:1px solid var(--border);
    border-radius:5px;background:var(--sidebar);color:var(--text);
    font:11.5px/1.3 var(--mono);outline:none!important;
  }
  #${ROOT_ID} .as-file-path-input:focus{
    border-color:var(--accent)!important;box-shadow:0 0 0 2px var(--accent-glow)!important;
  }
  #${ROOT_ID} .as-file-list{
    flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:4px 6px;
  }
  #${ROOT_ID} .as-file-row{
    display:grid;grid-template-columns:18px minmax(0,1fr) auto auto;align-items:center;gap:7px;
    padding:5px 7px;border-radius:6px;cursor:pointer;user-select:none;
    font-size:12px;color:var(--text);transition:background .12s;
  }
  #${ROOT_ID} .as-file-row:hover{background:var(--hover)}
  #${ROOT_ID} .as-file-row[data-type="dir"] .as-file-ic{color:var(--accent)}
  #${ROOT_ID} .as-file-row[data-type="file"] .as-file-ic{color:var(--muted)}
  #${ROOT_ID} .as-file-name{
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;
  }
  #${ROOT_ID} .as-file-row[data-type="dir"] .as-file-name{font-weight:600}
  #${ROOT_ID} .as-file-meta{
    font:11px var(--mono);color:var(--muted);white-space:nowrap;
  }
  #${ROOT_ID} .as-file-actions{
    display:inline-flex;align-items:center;gap:2px;opacity:0;transition:opacity .12s;
  }
  #${ROOT_ID} .as-file-row:hover .as-file-actions{opacity:1}
  #${ROOT_ID} .as-file-pagination{
    display:flex;align-items:center;justify-content:space-between;gap:4px;
    padding:4px 8px;border-top:1px solid var(--border);font-size:11px;color:var(--muted);
  }
  #${ROOT_ID} .as-file-pagination .as-btn{flex:none}
  #${ROOT_ID} .as-file-pagination [data-file-page-status]{
    min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  }
  #${ROOT_ID} .as-files-footer{
    display:flex;align-items:center;justify-content:space-between;gap:8px;
    padding:5px 10px;border-top:1px solid var(--border);background:var(--panel-alt);
    font-size:11px;color:var(--muted);
  }
  #${ROOT_ID} .as-drop-hint{
    display:inline-flex;align-items:center;gap:4px;color:var(--accent);font-weight:500;
  }

  /* ---- Drag-and-Drop Overlay & Upload Toast ---- */
  #${ROOT_ID} .as-drop-overlay{
    position:absolute;inset:6px;z-index:30;border-radius:10px;
    border:2px dashed var(--accent);
    background:linear-gradient(135deg,rgba(110,123,242,.22),rgba(200,130,245,.22));
    backdrop-filter:blur(4px);
    display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
    color:var(--text);pointer-events:none;
    box-shadow:inset 0 0 24px var(--accent-glow);
  }
  #${ROOT_ID} .as-drop-overlay-icon{
    width:42px;height:42px;border-radius:12px;display:grid;place-items:center;
    background:var(--accent-grad);color:#fff;box-shadow:0 4px 16px var(--accent-glow);
  }
  #${ROOT_ID} .as-drop-overlay strong{font-size:13.5px;font-weight:700}
  #${ROOT_ID} .as-drop-overlay span{
    font:11.5px var(--mono);padding:2px 8px;border-radius:999px;
    background:var(--surface);border:1px solid var(--border);color:var(--accent);
  }
  #${ROOT_ID} .as-upload-toast{
    position:absolute;right:14px;bottom:14px;z-index:35;
    display:flex;align-items:center;gap:8px;padding:7px 12px;border-radius:8px;
    background:var(--surface);border:1px solid var(--accent);
    color:var(--text);font-size:12px;font-weight:600;
    box-shadow:0 8px 24px var(--shadow);
  }
  #${ROOT_ID} .as-upload-toast[data-state="error"]{border-color:var(--danger);color:var(--danger)}
  #${ROOT_ID} .as-upload-toast[data-state="ok"]{border-color:var(--success);color:var(--success)}

  /* ---- Dialogs ---- */
  #${ROOT_ID} .as-dialog{
    width:min(448px,calc(100% - 28px));max-height:calc(100% - 28px);overflow:auto;
  }
  #${ROOT_ID} .as-dlg-head{display:flex;align-items:center;gap:8px;padding:12px 14px 12px 20px;border-bottom:1px solid var(--border)}
  #${ROOT_ID} .as-dlg-head h2{padding:0;border:none;font-size:15.5px;font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #${ROOT_ID} .as-dlg-head-actions{display:inline-flex;align-items:center;gap:4px;flex:none}
  #${ROOT_ID} [data-dlg-body]{padding:16px 20px 0}
  #${ROOT_ID} .as-field{display:grid;gap:4px;min-width:0;margin-bottom:12px;font-weight:600;font-size:12.5px}
  #${ROOT_ID} .as-field input{
    width:100%;min-height:34px;padding:6px 10px;font-weight:400;outline:none;box-shadow:none;
  }
  #${ROOT_ID} .as-field input:focus,
  #${ROOT_ID} .as-field input:focus-visible,
  body[data-agy-theme] #${ROOT_ID} .as-field input:focus,
  body[data-agy-theme] #${ROOT_ID} .as-field input:focus-visible{
    border-color:var(--accent)!important;outline:none!important;box-shadow:0 0 0 2px var(--accent-glow)!important;
  }
  #${ROOT_ID} .as-password-entry{display:flex;gap:8px}
  #${ROOT_ID} .as-password-entry input{min-width:0}
  #${ROOT_ID} .as-select{width:100%;min-height:34px;padding:5px 10px;color:var(--text);font-weight:400;cursor:pointer}
  #${ROOT_ID} .as-user-control{
    display:flex;align-items:center;gap:8px;padding:0 4px 0 10px;border:1px solid var(--border);
    border-radius:7px;color:var(--muted);background:var(--surface);anchor-name:--agy-ssh-user;
    outline:none;
  }
  #${ROOT_ID} .as-user-control:focus,
  #${ROOT_ID} .as-user-control:focus-within{border-color:var(--accent);outline:none!important}
  #${ROOT_ID} .as-user-control input{
    flex:1;min-width:0;border:0;outline:none!important;background:transparent;padding:6px 0;
    box-shadow:none!important;-webkit-appearance:none;
  }
  #${ROOT_ID} .as-user-control input:focus,
  #${ROOT_ID} .as-user-control input:focus-visible,
  body[data-agy-theme] #${ROOT_ID} .as-user-control input:focus,
  body[data-agy-theme] #${ROOT_ID} .as-user-control input:focus-visible{
    outline:none!important;box-shadow:none!important;border:none!important;
  }
  #${ROOT_ID} .as-user-control button[aria-expanded=true]{color:var(--accent);background:var(--selected)}
  #${ROOT_ID} .as-user-control button[aria-expanded=true] svg{transform:rotate(180deg)}
  #${ROOT_ID} .as-user-options{
    inset:auto;margin:5px 0;position:fixed;position-anchor:--agy-ssh-user;top:anchor(bottom);left:anchor(left);
    width:anchor-size(width);position-try-fallbacks:flip-block;max-height:min(180px,30vh);overflow:auto;
    padding:5px;border:1px solid var(--border);border-radius:9px;background:var(--surface);
    color:var(--text);font:12.5px/1.45 var(--sans);box-shadow:0 7px 20px var(--shadow);
  }
  #${ROOT_ID} .as-user-option{
    display:flex;align-items:center;gap:8px;min-height:34px;padding:5px 10px;border-radius:5px;cursor:pointer;
  }
  #${ROOT_ID} .as-user-option span{flex:1;overflow-wrap:anywhere;font-family:var(--mono)}
  #${ROOT_ID} .as-user-option:hover,#${ROOT_ID} .as-user-option[data-active]{background:var(--hover)}
  #${ROOT_ID} .as-user-option[aria-selected=true]{color:var(--accent);background:var(--selected)}
  #${ROOT_ID} .as-field input::placeholder{color:var(--muted);opacity:1}
  #${ROOT_ID} .as-field-row{display:grid;grid-template-columns:minmax(0,2fr) minmax(70px,1fr);gap:10px}
  #${ROOT_ID} [data-server-user]{padding-top:12px;border-top:1px solid var(--border)}
  #${ROOT_ID} .as-hint{color:var(--muted);font-size:11.5px;font-weight:400}
  #${ROOT_ID} .as-dlg-error{color:var(--danger);margin:10px 20px 0;font-size:12px}
  #${ROOT_ID} .as-dlg-actions{
    display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;
    margin-top:14px;padding:10px 20px;border-top:1px solid var(--border);background:var(--sidebar);
  }
  #${ROOT_ID} .as-dlg-actions [data-delete-server]{margin-right:auto}
  #${ROOT_ID} .as-cred-row{
    display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:8px 0;border-bottom:1px solid var(--border);
  }
  #${ROOT_ID} .as-cred-row:first-child{margin-top:6px}
  #${ROOT_ID} .as-cred-identity{flex:1 1 110px;min-width:0;overflow-wrap:anywhere}
  #${ROOT_ID} .as-cred-identity strong{display:block}
  #${ROOT_ID} .as-add-cred{margin-top:12px}

  @media (max-width:760px){
    #${ROOT_ID} .as-workbench{flex-direction:column}
    #${ROOT_ID} .as-files-pane{width:100%!important;height:210px!important;flex:0 0 210px!important}
  }
  `;
  const existingStyle = document.getElementById("__agy_ssh_style__");
  if (existingStyle) {
    existingStyle.textContent = style.textContent;
  } else {
    document.head.appendChild(style);
  }

  const DEFAULT_MAX_LOGS = 100;
  function getMaxTerminalLogs() {
    try {
      const val = Number(localStorage.getItem("as_max_logs"));
      if (Number.isInteger(val) && val >= 10 && val <= 500) return val;
    } catch {}
    return DEFAULT_MAX_LOGS;
  }
  let maxTerminalLogs = getMaxTerminalLogs();

  function getSavedNum(key, fallback, min, max) {
    try {
      const val = Number(localStorage.getItem(key));
      if (Number.isFinite(val) && val >= min && val <= max) return Math.round(val);
    } catch {}
    return fallback;
  }
  function getSavedBool(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === "true") return true;
      if (raw === "false") return false;
    } catch {}
    return fallback;
  }

  let sidebarWidth = getSavedNum("as_sidebar_width", 195, 140, 340);
  let sidebarCollapsed = getSavedBool("as_sidebar_collapsed", false);
  let filesOpen = getSavedBool("as_files_open", true);
  let filesDock = (() => {
    try {
      const v = localStorage.getItem("as_files_dock");
      if (v === "bottom" || v === "side") return v;
    } catch {}
    return "side";
  })();
  let filesWidth = getSavedNum("as_files_width", 320, 220, 560);
  let filesHeight = getSavedNum("as_files_height", 230, 150, 460);

  let wasModalOpen = false;
  if (existingRoot) {
    wasModalOpen = existingRoot.querySelector(".as-panel")?.hasAttribute("open") || false;
    existingRoot.remove();
    document.getElementById(ITEM_ID)?.remove();
  }

  const icons = {
    terminal: '<path d="m4 6 6 6-6 6m9 0h7"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',
    search: '<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>',
    user: '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/>',
    key: '<circle cx="8" cy="9" r="4"/><path d="m11 12 8 8 2-2-2-2 1-1"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    check: '<path d="m4.5 12 5 5 10-10"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4M21 4v6h-6"/>',
    history: '<path d="M3 12a9 9 0 1 1 2.6 6.4M3 5v7h7m2-4v4l3 2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.5 2.4 1.6.9 2.3-.8 2 3.5-1.8 1.6v1.8l1.8 1.6-2 3.5-2.3-.8-1.6.9L14 20h-4l-.5-2.4-1.6-.9-2.3.8-2-3.5 1.8-1.6v-1.8L3.6 9l2-3.5 2.3.8 1.6-.9z"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v6m-3-3h6"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/>',
    upload: '<path d="M12 16V4m0 0-4 4m4-4 4 4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/>',
    download: '<path d="M12 4v12m0 0-4-4m4 4 4-4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    up: '<path d="m18 15-6-6-6 6"/>',
    dockSide: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
    dockBottom: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 14h18"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7Z"/>',
    edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    sync: '<path d="M4 12a8 8 0 0 1 14-5.3M18 3v4h-4M20 12a8 8 0 0 1-14 5.3M6 21v-4h4"/>',
    plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  };
  const icon = (name) => `<svg class="as-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ""}</svg>`;

  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.dataset.version = PANEL_VERSION;
  root.dataset.port = String(API_PORT);
  root.dataset.token = API_TOKEN;
  root.style.setProperty("--sidebar-w", sidebarWidth + "px");
  root.style.setProperty("--files-w", filesWidth + "px");
  root.style.setProperty("--files-h", filesHeight + "px");

  const isCurrentlyDark = () => document.documentElement.classList.contains("theme-dark");

  root.innerHTML = `
    <dialog class="as-panel" data-panel open aria-labelledby="agy-ssh-title"
      data-sidebar-collapsed="${sidebarCollapsed}" data-files-dock="${filesDock}">
      <header class="as-top">
        <div class="as-top-left">
          <button class="as-btn as-quiet as-icon-button" type="button" data-toggle-sidebar
            aria-label="折叠或展开服务器列表" title="折叠 / 展开左侧服务器列表"
            data-active="${!sidebarCollapsed}">${icon("sidebar")}</button>
          <h2 id="agy-ssh-title"><span class="as-brand-icon">${icon("terminal")}</span>SSH 终端管理器</h2>
          <div class="as-active-pill" data-active-pill>
            <span class="as-server-state" data-active-dot></span>
            <strong class="as-workspace-name" id="agy-ssh-target" data-host>未选择主机</strong>
            <span class="as-address" data-address hidden></span>
          </div>
          <span class="as-service" data-api role="status" hidden></span>
        </div>
        <div class="as-top-right">
          <div class="as-action-group" data-server-actions hidden>
            <button class="as-btn as-quiet" type="button" data-test-conn title="测试当前服务器 SSH 连接">${icon("bolt")}测试连接</button>
            <button class="as-btn as-quiet" type="button" data-edit title="编辑当前服务器配置">${icon("edit")}编辑</button>
            <button class="as-btn as-quiet" type="button" data-creds title="管理已保存的账号密码与密钥凭据">${icon("key")}凭据</button>
          </div>
          <div class="as-action-group">
            <button class="as-btn as-quiet" type="button" data-toggle-files
              data-active="${filesOpen}" title="打开 / 关闭远程文件管理器">${icon("folder")}文件面板</button>
            <button class="as-btn as-quiet as-icon-button" type="button" data-toggle-dock
              title="切换文件面板停靠位置（右侧边栏 / 底部边栏）">${filesDock === "bottom" ? icon("dockBottom") : icon("dockSide")}</button>
          </div>
          <div class="as-action-group">
            <button class="as-btn as-quiet" type="button" data-mcp-btn title="查看与复制 MCP 接入配置（支持任意 AI Agent 调用）">${icon("plug")}<span class="as-mcp-dot" data-mcp-dot></span>MCP</button>
          </div>
          <button class="as-btn as-quiet as-icon-button" type="button" data-theme-toggle aria-label="切换明暗主题" title="切换深色 / 浅色主题">${isCurrentlyDark() ? icon("sun") : icon("moon")}</button>
        </div>
      </header>
      <div class="as-body">
        <section class="as-sidebar" data-sidebar aria-labelledby="agy-ssh-servers">
          <header class="as-sidebar-head">
            <h3 id="agy-ssh-servers">服务器 <span class="as-count" data-count></span></h3>
            <div class="as-sidebar-tools">
              <button class="as-btn as-xs as-primary" type="button" data-add-srv aria-label="添加服务器" title="添加新服务器">${icon("plus")}新建</button>
              <button class="as-btn as-xs as-quiet as-icon-button" type="button" data-refresh aria-label="刷新列表" title="刷新服务器列表">${icon("refresh")}</button>
            </div>
          </header>
          <label class="as-filter" data-filter hidden>${icon("search")}<input type="search" class="no-focus-ring" data-search
            aria-label="按名称、地址或分组搜索服务器" placeholder="搜索主机…" autocomplete="off"></label>
          <div class="as-servers" data-srvlist></div>
        </section>
        <div class="as-sidebar-resizer" data-sidebar-resizer title="拖动调整服务器列表宽度（双击重置）"></div>
        <section class="as-workspace" data-workspace aria-labelledby="agy-ssh-target">
          <div class="as-banners">
            <div class="as-warning" data-host-key hidden>
              <span>主机指纹验证失败。请确认远程主机指纹变更安全后再更新。</span>
              <button class="as-btn as-xs" type="button" data-update-key>更新主机指纹</button>
            </div>
            <div class="as-credential-offer" data-credential-offer aria-label="保存登录凭据" role="group" hidden>
              <div>
                <strong>连接成功，是否保存这组登录凭据？</strong>
                <p class="as-hint">仅本次使用的凭据会在关闭面板后自动清除。</p>
              </div>
              <div class="as-actions">
                <button class="as-btn as-xs" type="button" data-use-once>仅本次使用</button>
                <button class="as-btn as-xs as-primary" type="button" data-save-credential>保存凭据</button>
              </div>
            </div>
          </div>

          <div class="as-workbench" data-workbench>
            <section class="as-terminal" aria-label="SSH 终端">
              <header class="as-console-head">
                <div class="as-console-title-group">
                  <span class="as-term-dot-badge">✦</span>
                  <strong data-console-title>SSH 终端</strong>
                  <span class="as-term-cwd-badge" data-cwd-badge title="点击在文件管理器中打开此目录" hidden>~</span>
                </div>
                <div class="as-console-meta">
                  <span data-status role="status"></span>
                  <details class="as-history" data-history hidden>
                    <summary class="as-term-tool-btn" title="最近执行的命令历史">${icon("history")}历史命令</summary>
                    <div class="as-history-list" data-hist></div>
                  </details>
                  <span class="as-term-limit" data-term-limit title="消息保留上限 ${maxTerminalLogs} 条，点击可修改">上限 ${maxTerminalLogs}</span>
                  <button class="as-term-tool-btn" type="button" data-clear-term title="清空终端屏幕">清屏</button>
                </div>
              </header>
              <div class="as-session-bar" data-session-bar>
                <div class="as-session-tabs" data-session-tabs></div>
                <button class="as-session-add" type="button" data-session-add title="在当前服务器新建独立会话" hidden>＋ 新会话</button>
              </div>
              <div class="as-output" data-out role="log" aria-label="终端输出" tabindex="0"></div>
              <form class="as-command" data-command>
                <div class="as-prompt" data-prompt aria-hidden="true"><span class="as-p-user">user@host</span><span class="as-p-sep">:</span><span class="as-p-path">~</span><span class="as-p-char">$</span></div>
                <input class="no-focus-ring as-cmd-input" data-input aria-label="SSH 命令" placeholder="输入远程命令并按回车执行…" autocomplete="off" spellcheck="false" disabled>
                <button class="as-btn as-primary as-icon-button as-cmd-run" type="submit" data-run disabled aria-label="发送" title="执行命令">${icon("send")}</button>
              </form>
            </section>

            <div class="as-files-resizer" data-files-resizer ${filesOpen ? "" : "hidden"} title="拖动调整文件管理器大小"></div>

            <aside class="as-files-pane" data-file-explorer aria-label="远程文件管理器" ${filesOpen ? "" : "hidden"}>
              <header class="as-files-head">
                <div class="as-files-title">
                  ${icon("folder")}
                  <span>远程文件管理器</span>
                </div>
                <div class="as-files-toolbar">
                  <button class="as-btn as-xs as-primary" type="button" data-file-upload-btn title="选择本地文件上传（也支持直接拖拽文件到此区域）">${icon("upload")}上传文件</button>
                  <input type="file" multiple data-file-input hidden>
                  <button class="as-btn as-xs as-quiet as-icon-button" type="button" data-file-mkdir title="新建文件夹">${icon("folderPlus")}</button>
                  <button class="as-btn as-xs as-quiet as-icon-button" type="button" data-file-sync-cwd title="同步到终端当前工作目录 (CWD)">${icon("sync")}</button>
                  <button class="as-btn as-xs as-quiet as-icon-button" type="button" data-file-refresh title="刷新当前目录">${icon("refresh")}</button>
                </div>
              </header>
              <div class="as-files-pathbar">
                <button class="as-btn as-xs as-quiet as-icon-button" type="button" data-file-up title="返回上级目录 (..)">${icon("up")}</button>
                <input type="text" class="no-focus-ring as-file-path-input" data-file-path value="~" aria-label="远程目录路径" placeholder="输入远程路径回车跳转…" spellcheck="false">
              </div>
              <div class="as-file-list" data-file-list role="list">
                <p class="as-empty">选择并连接服务器后浏览文件</p>
              </div>
              <nav class="as-file-pagination" data-file-pagination aria-label="目录分页" hidden>
                <button class="as-btn as-xs as-quiet" type="button" data-file-prev aria-label="上一页文件">上一页</button>
                <span data-file-page-status role="status" aria-live="polite" aria-atomic="true"></span>
                <button class="as-btn as-xs as-quiet" type="button" data-file-next aria-label="下一页文件">下一页</button>
              </nav>
              <footer class="as-files-footer">
                <span data-file-summary>准备就绪</span>
                <span class="as-drop-hint">${icon("upload")}支持拖拽文件上传</span>
              </footer>
            </aside>
          </div>

          <div class="as-drop-overlay" data-drop-overlay hidden>
            <div class="as-drop-overlay-icon">${icon("upload")}</div>
            <strong>释放鼠标上传文件至当前目录</strong>
            <span data-drop-target-dir>~</span>
          </div>
          <div class="as-upload-toast" data-upload-toast hidden></div>
        </section>
      </div>
    </dialog>
    <dialog class="as-dialog" data-dlg aria-labelledby="agy-ssh-dialog-title">
      <form class="as-form" data-dlg-form>
        <div class="as-dlg-head">
          <h2 id="agy-ssh-dialog-title" data-dlg-title></h2>
          <div class="as-dlg-head-actions" data-dlg-head-actions></div>
        </div>
        <div data-dlg-body></div>
        <p class="as-dlg-error" data-dlg-error role="alert" hidden></p>
        <footer class="as-dlg-actions" data-dlg-actions>
          <button class="as-btn as-quiet as-danger" type="button" data-delete-server hidden>删除服务器</button>
          <button class="as-btn" type="button" data-dlg-cancel>取消</button>
          <button class="as-btn as-primary" type="submit" data-dlg-ok>保存</button>
        </footer>
      </form>
    </dialog>`;
  document.body.appendChild(root);

  const $ = (selector) => root.querySelector(selector);
  const panel = $("[data-panel]");
  const srvList = $("[data-srvlist]");
  const search = $("[data-search]");
  const out = $("[data-out]");
  const input = $("[data-input]");
  const addBtn = $("[data-add-srv]");
  const runBtn = $("[data-run]");
  const editBtn = $("[data-edit]");
  const testConnBtn = $("[data-test-conn]");
  const refreshBtn = $("[data-refresh]");
  const saveCredentialBtn = $("[data-save-credential]");
  const useOnceBtn = $("[data-use-once]");
  const history = $("[data-history]");
  const dlg = $("[data-dlg]");
  const dlgBody = $("[data-dlg-body]");
  const dlgError = $("[data-dlg-error]");
  const dlgOk = $("[data-dlg-ok]");
  const dlgCancel = $("[data-dlg-cancel]");
  const deleteServerBtn = $("[data-delete-server]");

  /* Layout & File Explorer elements */
  const toggleSidebarBtn = $("[data-toggle-sidebar]");
  const sidebarResizer = $("[data-sidebar-resizer]");
  const toggleFilesBtn = $("[data-toggle-files]");
  const toggleDockBtn = $("[data-toggle-dock]");
  const filesResizer = $("[data-files-resizer]");
  const fileExplorer = $("[data-file-explorer]");
  const filePathInput = $("[data-file-path]");
  const fileListEl = $("[data-file-list]");
  const fileSummaryEl = $("[data-file-summary]");
  const filePagination = $("[data-file-pagination]");
  const filePageStatus = $("[data-file-page-status]");
  const filePrevBtn = $("[data-file-prev]");
  const fileNextBtn = $("[data-file-next]");
  const fileUploadBtn = $("[data-file-upload-btn]");
  const fileInputEl = $("[data-file-input]");
  const fileMkdirBtn = $("[data-file-mkdir]");
  const fileSyncCwdBtn = $("[data-file-sync-cwd]");
  const fileRefreshBtn = $("[data-file-refresh]");
  const fileUpBtn = $("[data-file-up]");
  const dropOverlay = $("[data-drop-overlay]");
  const dropTargetDir = $("[data-drop-target-dir]");
  const uploadToast = $("[data-upload-toast]");
  const workspaceEl = $("[data-workspace]");

  let servers = [], credentials = [], current = null;
  let activeSessions = [], activeSessionId = "", lastSyncSession = "";
  let serviceAvailable = false, activity = "", saveDialog = null;
  let logPollTimer = null, lastSyncServer = null, lastSyncCursor = null;
  let panelDisposed = false;
  const renderedLogIds = new Set();
  let currentServerUser = "user", currentServerHost = "host", currentServerCwd = "~";
  let currentFileDir = "~", fileItems = [], filesLoading = false, lastFileServer = null;
  const FILE_PAGE_SIZE = 200;
  let filePageItems = [], filePage = 0;
  let toastTimer = null;

  const terminals = new Map();
  const connectionResults = new Map();
  const sessionCredentials = new Map();
  const stateLabels = { testing: "测试连接中…", ok: "连接正常", failed: "连接失败" };

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  async function api(path, opts = {}) {
    const controller = new AbortController();
    const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 90000;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(API + path, {
        method: opts.method || "GET",
        headers: {
          "Content-Type": "application/json",
          ...(API_TOKEN ? { "X-Agy-Ssh-Token": API_TOKEN } : {}),
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
      });
      return await response.json();
    } catch (err) {
      if (err?.name === "AbortError") {
        throw new Error(`本地服务请求超时 (${Math.round(timeoutMs / 1000)}s)`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function request(path, opts) {
    const result = await api(path, opts);
    if (!result.ok) throw new Error(result.error || "本地服务返回错误");
    return result;
  }

  async function copyTextReliable(text) {
    if (DESKTOP && typeof DESKTOP.copyText === "function") {
      try {
        await DESKTOP.copyText(text);
        return true;
      } catch {}
    }
    await navigator.clipboard.writeText(text);
    return true;
  }

  function showToast(text, state = "info", durationMs = 3200) {
    if (toastTimer) clearTimeout(toastTimer);
    uploadToast.textContent = text;
    uploadToast.dataset.state = state;
    uploadToast.hidden = false;
    if (durationMs > 0) {
      toastTimer = setTimeout(() => {
        uploadToast.hidden = true;
      }, durationMs);
    }
  }

  const pendingUiFrames = new Set();
  function createFrameBatcher(render) {
    let frame = null, latest;
    const flush = () => {
      if (frame === null) return;
      cancelAnimationFrame(frame);
      pendingUiFrames.delete(frame);
      frame = null;
      const value = latest;
      latest = undefined;
      render(value);
    };
    return {
      schedule(value) {
        latest = value;
        if (frame !== null) return;
        frame = requestAnimationFrame(flush);
        pendingUiFrames.add(frame);
      },
      flush,
    };
  }
  function cancelPendingUiFrames() {
    for (const frame of pendingUiFrames) cancelAnimationFrame(frame);
    pendingUiFrames.clear();
  }

  /* ---- Sidebar Collapse & Drag Resize ---- */
  function setSidebarCollapsed(collapsed) {
    sidebarCollapsed = Boolean(collapsed);
    panel.dataset.sidebarCollapsed = String(sidebarCollapsed);
    toggleSidebarBtn.dataset.active = String(!sidebarCollapsed);
    try { localStorage.setItem("as_sidebar_collapsed", String(sidebarCollapsed)); } catch {}
  }

  toggleSidebarBtn.addEventListener("click", () => {
    setSidebarCollapsed(!sidebarCollapsed);
  });

  sidebarResizer.addEventListener("dblclick", () => {
    sidebarWidth = 195;
    root.style.setProperty("--sidebar-w", sidebarWidth + "px");
    try { localStorage.setItem("as_sidebar_width", String(sidebarWidth)); } catch {}
  });

  sidebarResizer.addEventListener("pointerdown", (e) => {
    if (sidebarCollapsed) return;
    e.preventDefault();
    sidebarResizer.setAttribute("data-dragging", "true");
    panel.dataset.resizing = "true";
    sidebarResizer.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = sidebarWidth;

    const resize = createFrameBatcher((x) => {
      const next = Math.max(140, Math.min(340, Math.round(startW + (x - startX))));
      if (next === sidebarWidth) return;
      sidebarWidth = next;
      root.style.setProperty("--sidebar-w", next + "px");
    });
    const onMove = (ev) => resize.schedule(ev.clientX);
    const onUp = () => {
      resize.flush();
      sidebarResizer.removeAttribute("data-dragging");
      delete panel.dataset.resizing;
      try { localStorage.setItem("as_sidebar_width", String(sidebarWidth)); } catch {}
      sidebarResizer.removeEventListener("pointermove", onMove);
      sidebarResizer.removeEventListener("pointerup", onUp);
      sidebarResizer.removeEventListener("pointercancel", onUp);
    };
    sidebarResizer.addEventListener("pointermove", onMove);
    sidebarResizer.addEventListener("pointerup", onUp);
    sidebarResizer.addEventListener("pointercancel", onUp);
  });

  /* ---- File Explorer Toggle, Dock Mode & Resize ---- */
  function setFilesOpen(openState) {
    filesOpen = Boolean(openState);
    fileExplorer.hidden = !filesOpen;
    filesResizer.hidden = !filesOpen;
    toggleFilesBtn.dataset.active = String(filesOpen);
    try { localStorage.setItem("as_files_open", String(filesOpen)); } catch {}
    if (filesOpen && current) {
      void loadRemoteFiles(currentFileDir || currentServerCwd || "~");
    }
  }

  function setFilesDock(dock) {
    filesDock = dock === "bottom" ? "bottom" : "side";
    panel.dataset.filesDock = filesDock;
    toggleDockBtn.innerHTML = filesDock === "bottom" ? icon("dockBottom") : icon("dockSide");
    toggleDockBtn.title = filesDock === "bottom"
      ? "当前：底部停靠（点击切换为右侧停靠）"
      : "当前：右侧停靠（点击切换为底部停靠）";
    try { localStorage.setItem("as_files_dock", filesDock); } catch {}
  }

  toggleFilesBtn.addEventListener("click", () => setFilesOpen(!filesOpen));
  toggleDockBtn.addEventListener("click", () => {
    if (!filesOpen) setFilesOpen(true);
    setFilesDock(filesDock === "side" ? "bottom" : "side");
  });

  filesResizer.addEventListener("pointerdown", (e) => {
    if (!filesOpen) return;
    e.preventDefault();
    filesResizer.setAttribute("data-dragging", "true");
    panel.dataset.resizing = "true";
    filesResizer.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = filesWidth;
    const startH = filesHeight;

    const resize = createFrameBatcher(({ x, y }) => {
      if (filesDock === "side") {
        const nextW = Math.max(220, Math.min(560, Math.round(startW - (x - startX))));
        if (nextW === filesWidth) return;
        filesWidth = nextW;
        root.style.setProperty("--files-w", nextW + "px");
      } else {
        const nextH = Math.max(150, Math.min(460, Math.round(startH - (y - startY))));
        if (nextH === filesHeight) return;
        filesHeight = nextH;
        root.style.setProperty("--files-h", nextH + "px");
      }
    });
    const onMove = (ev) => resize.schedule({ x: ev.clientX, y: ev.clientY });
    const onUp = () => {
      resize.flush();
      filesResizer.removeAttribute("data-dragging");
      delete panel.dataset.resizing;
      try {
        localStorage.setItem("as_files_width", String(filesWidth));
        localStorage.setItem("as_files_height", String(filesHeight));
      } catch {}
      filesResizer.removeEventListener("pointermove", onMove);
      filesResizer.removeEventListener("pointerup", onUp);
      filesResizer.removeEventListener("pointercancel", onUp);
    };
    filesResizer.addEventListener("pointermove", onMove);
    filesResizer.addEventListener("pointerup", onUp);
    filesResizer.addEventListener("pointercancel", onUp);
  });

  function serverAddress(server, findCredential = (id) => credentials.find((credential) => credential.id === id)) {
    const hostname = server.hostname || server.name;
    const host = hostname.includes(":") && !hostname.startsWith("[") ? "[" + hostname + "]" : hostname;
    const username = sessionCredentials.get(server.name)?.username ||
      findCredential(server.credentialId)?.username || server.user;
    return (username ? username + "@" : "") + host + ":" + (server.port || 22);
  }

  function isGitHubServer(server) {
    return /^(?:ssh\.)?github(?:\.com)?\.?$/i.test((server.hostname || server.name).trim());
  }

  function setService(message, error = false) {
    const status = $("[data-api]");
    status.textContent = message;
    status.hidden = !message;
    status.toggleAttribute("data-error", error);
  }

  async function loadServers(selectedName) {
    try {
      const result = await request("/api/servers");
      servers = (result.servers || []).filter((server) => !isGitHubServer(server));
      for (const [name, credential] of sessionCredentials) {
        const server = servers.find((item) => item.name === name);
        if (!server || (server.hostname || server.name) !== credential.hostname ||
            (server.port || 22) !== credential.port || server.credentialId) {
          sessionCredentials.delete(name);
          connectionResults.delete(name);
        }
      }
      const preferred = selectedName ?? current?.name;
      current = servers.find((server) => server.name === preferred) || servers[0] || null;
      if (selectedName) search.value = "";
      serviceAvailable = true;
      setService("");
    } catch {
      serviceAvailable = false;
      setService("本地服务不可用", true);
    }
    renderServers();
    renderCurrent();
  }

  let lastServerListHtml = null;
  function setServerListHtml(html) {
    if (html === lastServerListHtml) return;
    srvList.innerHTML = html;
    lastServerListHtml = html;
  }

  function renderServers() {
    const count = $("[data-count]");
    const filter = $("[data-filter]");
    const countText = servers.length ? String(servers.length) : "";
    if (count.textContent !== countText) count.textContent = countText;
    if (filter.hidden !== !servers.length) filter.hidden = !servers.length;
    if (!servers.length) {
      const message = serviceAvailable
        ? "<strong>还没有服务器</strong>点击上方「新建」配置 SSH 主机。"
        : "<strong>无法加载服务器</strong>确认本地服务已启动后点击刷新。";
      setServerListHtml('<p class="as-empty">' + message + "</p>");
      return;
    }

    // This index lives for one render only: changed credential snapshots (or
    // edited objects) are immediately visible, without cache invalidation state.
    let credentialsById = null;
    const findCredential = (id) => {
      if (id !== id) return undefined; // Preserve Array.find's strict equality for NaN.
      if (credentialsById === null) {
        credentialsById = new Map();
        for (const credential of credentials) {
          const credentialId = credential.id;
          // Array.find picks the first duplicate ID, not the last.
          if (!credentialsById.has(credentialId)) credentialsById.set(credentialId, credential);
        }
      }
      return credentialsById.get(id);
    };
    const groups = new Map();
    const query = search.value.trim().toLowerCase();
    for (const server of servers) {
      const group = server.group || "默认";
      if (query && !server.name.toLowerCase().includes(query) &&
          !group.toLowerCase().includes(query) &&
          !serverAddress(server, findCredential).toLowerCase().includes(query)) continue;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(server);
    }
    if (!groups.size) {
      setServerListHtml('<p class="as-empty">没有匹配的服务器</p>');
      return;
    }

    setServerListHtml([...groups].map(([group, list]) => {
      const heading = groups.size === 1 && group === "默认"
        ? "" : `<p class="as-group">${esc(group)}</p>`;
      return heading + list.map((server) => {
        const address = esc(serverAddress(server, findCredential));
        return `<button class="as-server" type="button" data-name="${esc(server.name)}" aria-pressed="false">
          <span class="as-server-state" role="img"></span>
          <span>
            <span class="as-server-name" title="${esc(server.name)}">${esc(server.name)}</span>
            <span class="as-server-address" title="${address}">${address}</span>
          </span>
        </button>`;
      }).join("");
    }).join(""));
  }

  function renderServerStates() {
    srvList.querySelectorAll("[data-name]").forEach((row) => {
      const state = connectionResults.get(row.dataset.name)?.state;
      const pressed = String(current?.name === row.dataset.name);
      if (row.getAttribute("aria-pressed") !== pressed) row.setAttribute("aria-pressed", pressed);
      const dot = row.querySelector(".as-server-state");
      const title = stateLabels[state] || "未测试";
      if (dot.dataset.state !== (state || "")) dot.dataset.state = state || "";
      if (dot.title !== title) dot.title = title;
      if (dot.getAttribute("aria-label") !== title) dot.setAttribute("aria-label", title);
    });
    const activeDot = $("[data-active-dot]");
    if (activeDot) {
      const activeState = current ? connectionResults.get(current.name)?.state : "";
      const title = stateLabels[activeState] || "";
      if (activeDot.dataset.state !== (activeState || "")) activeDot.dataset.state = activeState || "";
      if (activeDot.title !== title) activeDot.title = title;
    }
  }

  function renderCommandControls() {
    const disabled = !serviceAvailable || !current || !!activity;
    if (input.disabled !== disabled) input.disabled = disabled;
    const runDisabled = disabled || !input.value.trim();
    if (runBtn.disabled !== runDisabled) runBtn.disabled = runDisabled;
  }

  function renderControls() {
    const canConnect = serviceAvailable && !!current && !activity;
    const canManage = serviceAvailable && !activity && !refreshBtn.disabled;
    renderCommandControls();
    if (editBtn.disabled !== (!canManage || !current)) editBtn.disabled = !canManage || !current;
    if (testConnBtn && testConnBtn.disabled !== !canConnect) testConnBtn.disabled = !canConnect;
    if (addBtn.disabled !== !canManage) addBtn.disabled = !canManage;
    if ($("[data-creds]").disabled !== !canManage) $("[data-creds]").disabled = !canManage;

    const result = connectionResults.get(current?.name);
    if ($("[data-host-key]").hidden !== !result?.hostKeyChanged) $("[data-host-key]").hidden = !result?.hostKeyChanged;
    if ($("[data-update-key]").disabled !== !canConnect) $("[data-update-key]").disabled = !canConnect;
    const offer = sessionCredentials.get(current?.name)?.offerSave && result?.state === "ok";
    if ($("[data-credential-offer]").hidden !== !offer) $("[data-credential-offer]").hidden = !offer;
    if (saveCredentialBtn.disabled !== !canManage) saveCredentialBtn.disabled = !canManage;
    if (useOnceBtn.disabled !== !canManage) useOnceBtn.disabled = !canManage;
    const status = $("[data-status]");
    const statusState = activity ? "" : result?.state || "";
    const statusText = activity || stateLabels[result?.state] || "";
    if (status.dataset.state !== statusState) status.dataset.state = statusState;
    if (status.textContent !== statusText) status.textContent = statusText;

    const canBrowseFiles = serviceAvailable && !!current;
    if (fileUploadBtn.disabled !== !canBrowseFiles) fileUploadBtn.disabled = !canBrowseFiles;
    if (fileMkdirBtn.disabled !== !canBrowseFiles) fileMkdirBtn.disabled = !canBrowseFiles;
    if (fileSyncCwdBtn.disabled !== !canBrowseFiles) fileSyncCwdBtn.disabled = !canBrowseFiles;
    if (fileRefreshBtn.disabled !== (!canBrowseFiles || filesLoading)) fileRefreshBtn.disabled = !canBrowseFiles || filesLoading;
    if (fileUpBtn.disabled !== (!canBrowseFiles || filesLoading)) fileUpBtn.disabled = !canBrowseFiles || filesLoading;
    if (filePathInput.disabled !== !canBrowseFiles) filePathInput.disabled = !canBrowseFiles;
    updateFilePageControls();
  }

  /* ---- Remote File Browser & Drag-and-Drop Upload ---- */
  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return "";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace(/\.0$/, "") + " KB";
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "") + " MB";
    return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  }

  function joinRemotePath(base, name) {
    const b = (base || "~").replace(/\/+$/, "");
    if (!b || b === "/") return "/" + name.replace(/^\/+/, "");
    return b + "/" + name.replace(/^\/+/, "");
  }

  function parentRemotePath(p) {
    const clean = (p || "~").replace(/\/+$/, "");
    if (!clean || clean === "/" || clean === "~" || clean === ".") return "/";
    const idx = clean.lastIndexOf("/");
    if (idx <= 0) return "/";
    return clean.slice(0, idx);
  }

  function fileCredentialPayload(serverName) {
    const base = connectionBody(serverName);
    if (typeof activeSessionId === "string" && typeof activeSessions !== "undefined" &&
        activeSessions.some((s) => s.id === activeSessionId && s.server === serverName)) base.session = activeSessionId;
    const draft = sessionCredentials.get(serverName);
    if (draft) {
      return { ...base, credential: { username: draft.username, password: draft.password, hostname: draft.hostname, port: draft.port } };
    }
    return base;
  }

  let fileRequestGeneration = 0;
  let pendingFileLoad = null;
  function loadRemoteFiles(targetPath) {
    const requested = (targetPath !== undefined ? targetPath : (currentFileDir || currentServerCwd || "~")) || "~";
    const key = JSON.stringify([current?.name, serviceAvailable, requested,
      typeof activeSessionId === "string" ? activeSessionId : ""]);
    if (pendingFileLoad?.key === key) return pendingFileLoad.promise;
    const request = { key, promise: null };
    pendingFileLoad = request;
    request.promise = performRemoteFilesLoad(requested).finally(() => {
      if (pendingFileLoad === request) pendingFileLoad = null;
    });
    return request.promise;
  }
  async function performRemoteFilesLoad(targetPath) {
    const generation = ++fileRequestGeneration;
    filePagination.hidden = true;
    if (!current || !serviceAvailable) {
      filesLoading = false;
      renderControls();
      fileListEl.innerHTML = '<p class="as-empty">未选择服务器</p>';
      fileSummaryEl.textContent = "未连接";
      return;
    }
    const srvName = current.name;
    const sessionId = typeof activeSessionId === "string" ? activeSessionId : "";
    const credentialPayload = fileCredentialPayload(srvName);
    const isCurrent = () => current?.name === srvName && generation === fileRequestGeneration &&
      (typeof activeSessionId === "string" ? activeSessionId : "") === sessionId;
    const reqPath = (targetPath !== undefined ? targetPath : (currentFileDir || currentServerCwd || "~")) || "~";
    filesLoading = true;
    renderControls();
    fileSummaryEl.textContent = "正在加载目录…";

    try {
      let res = await api("/api/files/list", {
        method: "POST",
        body: { ...credentialPayload, path: reqPath },
      }).catch(() => null);

      if ((!res || res.error === "Not found" || res.error === "not found") && !credentialPayload.session) {
        res = await api(`/api/files?server=${encodeURIComponent(srvName)}&path=${encodeURIComponent(reqPath)}`);
      }
      if (!res || !res.ok) {
        throw new Error(res?.error || "无法读取远程目录");
      }

      if (!isCurrent()) return;
      currentFileDir = res.path || reqPath;
      lastFileServer = srvName;
      filePathInput.value = currentFileDir;
      dropTargetDir.textContent = currentFileDir;
      fileItems = Array.isArray(res.items) ? res.items : (Array.isArray(res.files) ? res.files : []);
      renderFileList();
    } catch (err) {
      if (isCurrent()) {
        fileListEl.innerHTML = `<p class="as-empty"><strong>读取目录失败</strong>${esc(err.message)}</p>`;
        fileSummaryEl.textContent = "加载失败";
      }
    } finally {
      if (generation === fileRequestGeneration) {
        filesLoading = false;
        renderControls();
      }
    }
  }

  function renderFileList() {
    // Keep the complete response in memory, but only format/parse one page of
    // rows. Page changes reuse this snapshot and never re-fetch the directory.
    filePageItems = fileItems.filter((item) => item && item.name !== "." && item.name !== "..");
    let dirCount = 0;
    for (const item of filePageItems) {
      if (item.type === "dir" || item.type === "directory" || item.isDirectory) dirCount++;
    }
    fileSummaryEl.textContent = `${dirCount} 个文件夹, ${filePageItems.length - dirCount} 个文件`;
    filePagination.hidden = filePageItems.length <= FILE_PAGE_SIZE;
    renderFilePage(0);
  }

  function updateFilePageControls() {
    const blocked = !current || !serviceAvailable || filesLoading;
    const previousDisabled = blocked || filePage === 0;
    const nextDisabled = blocked || (filePage + 1) * FILE_PAGE_SIZE >= filePageItems.length;
    if (filePrevBtn.disabled !== previousDisabled) filePrevBtn.disabled = previousDisabled;
    if (fileNextBtn.disabled !== nextDisabled) fileNextBtn.disabled = nextDisabled;
  }

  function changeFilePage(delta) {
    if (!current || !serviceAvailable || filesLoading || filePagination.hidden) return;
    renderFilePage(filePage + delta);
  }

  function renderFilePage(page) {
    const lastPage = Math.max(0, Math.ceil(filePageItems.length / FILE_PAGE_SIZE) - 1);
    filePage = Math.max(0, Math.min(lastPage, page));
    const start = filePage * FILE_PAGE_SIZE;
    const end = Math.min(start + FILE_PAGE_SIZE, filePageItems.length);
    const rows = [];
    if (currentFileDir && currentFileDir !== "/") {
      rows.push(`
        <div class="as-file-row" role="listitem" data-type="dir" data-nav-parent="true" title="返回上级目录">
          <span class="as-file-ic">${icon("folder")}</span>
          <span class="as-file-name">..</span>
          <span class="as-file-meta">上级目录</span>
          <span class="as-file-actions"></span>
        </div>
      `);
    }

    for (let index = start; index < end; index++) {
      const item = filePageItems[index];
      const isDir = item.type === "dir" || item.type === "directory" || item.isDirectory;
      const fullPath = item.path || joinRemotePath(currentFileDir, item.name);
      const sizeText = isDir ? "目录" : formatBytes(item.size);
      const titleInfo = [item.name, item.permissions || "", item.mtime || ""].filter(Boolean).join(" · ");

      rows.push(`
        <div class="as-file-row" role="listitem" data-type="${isDir ? "dir" : "file"}"
          data-item-name="${esc(item.name)}" data-item-path="${esc(fullPath)}" title="${esc(titleInfo)}">
          <span class="as-file-ic">${isDir ? icon("folder") : icon("file")}</span>
          <span class="as-file-name">${esc(item.name)}</span>
          <span class="as-file-meta">${esc(sizeText)}</span>
          <span class="as-file-actions">
            ${!isDir ? `<button class="as-btn as-xs as-quiet as-icon-button" type="button" data-file-download="${esc(fullPath)}" data-file-dlname="${esc(item.name)}" title="下载 ${esc(item.name)}">${icon("download")}</button>` : ""}
            <button class="as-btn as-xs as-quiet as-danger as-icon-button" type="button" data-file-delete="${esc(fullPath)}" data-file-delname="${esc(item.name)}" title="删除 ${esc(item.name)}">${icon("trash")}</button>
          </span>
        </div>
      `);
    }

    if (!rows.length) {
      fileListEl.innerHTML = '<p class="as-empty">当前目录为空（可拖拽文件至此上传）</p>';
    } else {
      fileListEl.innerHTML = rows.join("");
    }
    fileListEl.scrollTop = 0;
    filePageStatus.textContent = filePageItems.length ? `${start + 1}–${end} / ${filePageItems.length}` : "0 / 0";
    filePageStatus.title = filePageStatus.textContent;
    updateFilePageControls();
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const commaIdx = result.indexOf(",");
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error("读取本地文件失败: " + file.name));
      reader.readAsDataURL(file);
    });
  }

  async function uploadFiles(fileList) {
    if (!current || !serviceAvailable || !fileList?.length) return;
    const files = Array.from(fileList);
    const srvName = current.name;
    const credentialPayload = fileCredentialPayload(srvName);
    const sessionId = typeof activeSessionId === "string" ? activeSessionId : "";
    const remoteDir = filePathInput.value || currentFileDir || currentServerCwd || "~";

    if (!filesOpen) setFilesOpen(true);

    let successCount = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      showToast(`正在上传 (${i + 1}/${files.length}): ${file.name}…`, "info", 0);
      try {
        const contentBase64 = await readFileAsBase64(file);
        const res = await api("/api/files/upload", {
          method: "POST",
          body: {
            ...credentialPayload,
            server: srvName,
            remoteDir,
            path: remoteDir,
            filename: file.name,
            contentBase64,
          },
        });
        if (!res.ok) throw new Error(res.error || "上传失败");
        successCount++;
        log(srvName, `✦ 已上传文件 ${file.name} -> ${res.remotePath || joinRemotePath(remoteDir, file.name)} (${formatBytes(file.size)})`, "as-line-ok");
      } catch (err) {
        showToast(`上传 ${file.name} 失败: ${err.message}`, "error", 4500);
        log(srvName, `上传 ${file.name} 失败：${err.message}`, "as-line-err");
      }
    }

    if (successCount > 0) {
      showToast(`已成功上传 ${successCount} 个文件至 ${remoteDir}`, "ok", 3500);
      // The transfer remains bound to srvName even if selection changes.
      if (current?.name === srvName && (typeof activeSessionId === "string" ? activeSessionId : "") === sessionId) await loadRemoteFiles(remoteDir);
    }
  }

  async function downloadRemoteFile(remotePath, filename) {
    if (!current || !serviceAvailable) return;
    const srvName = current.name;
    const credentialPayload = fileCredentialPayload(srvName);
    showToast(`正在下载 ${filename}…`, "info", 0);
    try {
      let res = await api("/api/files/download", {
        method: "POST",
        body: { ...credentialPayload, path: remotePath },
      }).catch(() => null);
      if (!res || res.error === "Not found" || res.error === "not found") {
        res = await api("/api/files/read", {
          method: "POST",
          body: { ...credentialPayload, path: remotePath },
        }).catch(() => null);
      }
      if ((!res || res.error === "Not found" || res.error === "not found") && !credentialPayload.session) {
        res = await api(`/api/files/download?server=${encodeURIComponent(srvName)}&path=${encodeURIComponent(remotePath)}`);
      }
      if (!res || !res.ok || typeof res.contentBase64 !== "string") {
        throw new Error(res?.error || "下载文件失败");
      }
      const bytes = await decodeDownloadBase64(res.contentBase64);
      const blob = new Blob([bytes], { type: "application/octet-stream" });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = res.filename || filename || "download";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      showToast(`已下载 ${filename}`, "ok", 2800);
    } catch (err) {
      showToast(`下载失败: ${err.message}`, "error", 4200);
    }
  }

  async function decodeDownloadBase64(content) {
    // Match atob's ASCII whitespace handling before slicing on quartet boundaries.
    // Keep large binary strings/JS copy loops off the native fast path, and bound
    // work per task even on older Chromium versions without fromBase64/scheduler.
    const encoded = content.replace(/[\t\n\f\r ]/g, "");
    const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
    const bytes = new Uint8Array(Math.max(0, Math.floor(encoded.length * 3 / 4) - padding));
    const chunkSize = 1024 * 1024; // Encoded characters; must be divisible by four.
    let written = 0;
    for (let start = 0; start < encoded.length; start += chunkSize) {
      const end = Math.min(start + chunkSize, encoded.length);
      const chunk = encoded.slice(start, end);
      // Padding is legal only at the end of the entire payload, not each chunk.
      if (end < encoded.length && chunk.includes("=")) throw new Error("Invalid Base64 padding");
      if (typeof Uint8Array.fromBase64 === "function") {
        const decoded = Uint8Array.fromBase64(chunk);
        bytes.set(decoded, written);
        written += decoded.length;
      } else {
        const decoded = atob(chunk);
        for (let i = 0; i < decoded.length; i++) bytes[written++] = decoded.charCodeAt(i);
      }
      if (end < encoded.length) {
        if (typeof globalThis.scheduler?.yield === "function") await globalThis.scheduler.yield();
        else await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    return bytes;
  }

  let previewRequestGeneration = 0;
  let previewDialogGeneration = 0;
  let previewObjectUrl = null;
  function releasePreviewObjectUrl() {
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }

  function detectPreviewImageMime(filename) {
    const ext = String(filename || "").split(".").pop().toLowerCase();
    const map = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon" };
    return map[ext] || "";
  }

  function isLikelyBinaryBytes(bytes) {
    const checkLen = Math.min(bytes.length, 4096);
    let nonPrint = 0;
    for (let i = 0; i < checkLen; i++) {
      const b = bytes[i];
      if (b === 0) return true;
      if (b < 7 || (b > 14 && b < 32)) nonPrint++;
    }
    return checkLen > 0 && (nonPrint / checkLen) > 0.15;
  }

  const CODE_KEYWORDS = new Set([
    "import", "from", "export", "default", "const", "let", "var", "function", "async", "await",
    "return", "if", "else", "for", "while", "do", "switch", "case", "break", "continue",
    "try", "catch", "finally", "throw", "new", "class", "extends", "true", "false", "null", "undefined",
    "def", "elif", "except", "raise", "with", "as", "pass", "yield", "lambda", "None", "True", "False",
    "SELECT", "FROM", "WHERE", "INSERT", "UPDATE", "DELETE", "JOIN", "GROUP", "ORDER", "BY", "LIMIT",
    "fn", "pub", "struct", "enum", "impl", "match", "use", "mod", "crate", "type", "interface", "package", "func",
  ]);

  function highlightCodeLineHtml(line) {
    if (!line) return "";
    const tokenRe = /(\/\/.*$|#.*$|--\s.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b[A-Za-z_][A-Za-z0-9_]*\b(?=\s*:)|\b[A-Za-z_][A-Za-z0-9_]*\b|[{}()[\].,:;+-/*=<>!&|?]+)/g;
    let out = "", last = 0, m;
    while ((m = tokenRe.exec(line)) !== null) {
      if (m.index > last) out += esc(line.slice(last, m.index));
      const tok = m[0];
      let cls = "";
      if (tok.startsWith("//") || tok.startsWith("#") || tok.startsWith("-- ")) cls = "as-hl-cmt";
      else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith("`")) cls = "as-hl-str";
      else if (/^(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)$/.test(tok)) cls = "as-hl-num";
      else if (line.slice(m.index + tok.length).match(/^\s*:/)) cls = "as-hl-key";
      else if (CODE_KEYWORDS.has(tok)) cls = "as-hl-kw";
      else if (/^[{}()[\].,:;+-/*=<>!&|?]+$/.test(tok)) cls = "as-hl-op";
      out += cls ? `<span class="${cls}">${esc(tok)}</span>` : esc(tok);
      last = m.index + tok.length;
    }
    if (last < line.length) out += esc(line.slice(last));
    return out;
  }

  function renderCodeViewerHtml(text) {
    const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    const highlight = lines.length <= 3000 && text.length <= 200 * 1024;
    const visible = lines.slice(0, 3000);
    const notice = lines.length > visible.length
      ? '<div class="as-preview-notice">仅显示前 3000 行；复制或下载可获取完整内容。</div>' : "";
    return `${notice}<div class="as-code-view">${visible.map((line, idx) =>
      `<div class="as-code-line"><span class="as-code-ln">${idx + 1}</span><span class="as-code-src">${highlight ? (highlightCodeLineHtml(line) || " ") : (esc(line) || " ")}</span></div>`
    ).join("")}</div>`;
  }

  async function previewRemoteFile(remotePath, itemName) {
    if (!current || !serviceAvailable) return;
    const srvName = current.name;
    const generation = ++previewRequestGeneration;
    const dialogGeneration = previewDialogGeneration;
    const sessionId = typeof activeSessionId === "string" ? activeSessionId : "";
    const credentialPayload = fileCredentialPayload(srvName);
    const isCurrent = () => !panelDisposed && panel.open && current?.name === srvName &&
      generation === previewRequestGeneration && dialogGeneration === previewDialogGeneration &&
      (typeof activeSessionId === "string" ? activeSessionId : "") === sessionId;
    const filename = itemName || remotePath.split("/").pop() || "file";
    const item = fileItems.find((x) => x && x.name === filename) || null;
    const PREVIEW_MAX_BYTES = 512 * 1024;

    if (item && Number(item.size) > PREVIEW_MAX_BYTES) {
      openDialog(filename, `
        <div class="as-preview-meta">
          <span>${esc(remotePath)}</span>
          <span>${esc(formatBytes(item.size))}</span>
        </div>
        <div class="as-preview-notice">文件超过在线预览上限（${esc(formatBytes(PREVIEW_MAX_BYTES))}），请点击右上角下载图标查看。</div>
      `, null, {
        wide: true,
        hideFooter: true,
        headActions: [
          { iconName: "download", title: "下载文件", onClick: () => {
            if (current?.name !== srvName || (typeof activeSessionId === "string" ? activeSessionId : "") !== sessionId) {
              showToast("会话已切换，请重新打开预览后下载", "error", 2600);
              return;
            }
            void downloadRemoteFile(remotePath, filename);
          } },
          { iconName: "close", title: "关闭", onClick: () => dlg.close() },
        ],
      });
      return;
    }

    showToast(`正在加载预览 ${filename}…`, "info", 0);
    let imageUrl = null;
    try {
      let res = await api("/api/files/read", {
        method: "POST",
        body: { ...credentialPayload, path: remotePath, maxBytes: PREVIEW_MAX_BYTES },
      }).catch(() => null);
      if (!isCurrent()) return;
      if (!res || res.error === "Not found" || res.error === "not found") {
        res = await api("/api/files/download", {
          method: "POST",
          body: { ...credentialPayload, path: remotePath, maxBytes: PREVIEW_MAX_BYTES },
        }).catch(() => null);
      }
      if (!isCurrent()) return;
      if (!res || !res.ok || typeof res.contentBase64 !== "string") {
        throw new Error(res?.error || "读取文件失败");
      }
      const encoded = res.contentBase64;
      const estimatedBytes = Math.floor(encoded.length * 3 / 4) - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
      if (estimatedBytes > PREVIEW_MAX_BYTES) throw new Error("文件超过在线预览上限，请下载查看");
      const bytes = await decodeDownloadBase64(encoded);
      if (!isCurrent()) return;
      if (bytes.length > PREVIEW_MAX_BYTES) throw new Error("文件超过在线预览上限，请下载查看");
      const mime = detectPreviewImageMime(filename);
      const isBinary = !mime && isLikelyBinaryBytes(bytes);
      const textContent = (!mime && !isBinary) ? new TextDecoder("utf-8", { fatal: false }).decode(bytes) : "";

      let bodyHtml = `
        <div class="as-preview-meta">
          <span>${esc(res.path || remotePath)}</span>
          <span>${esc(formatBytes(bytes.length))}</span>
          ${item?.permissions ? `<span>${esc(item.permissions)}</span>` : ""}
          ${item?.mtime ? `<span>${esc(item.mtime)}</span>` : ""}
        </div>`;
      if (mime) {
        imageUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        bodyHtml += `<div class="as-preview-img-wrap"><img src="${esc(imageUrl)}" alt="${esc(filename)}"></div>`;
      } else if (isBinary) {
        bodyHtml += `<div class="as-preview-notice">检测到二进制文件，暂不支持文本预览，请点击右上角下载图标。</div>`;
      } else {
        bodyHtml += renderCodeViewerHtml(textContent);
      }

      const headActions = [];
      if (!mime && !isBinary) {
        headActions.push({
          iconName: "copy",
          title: "复制内容",
          onClick: async () => {
            try {
              await copyTextReliable(textContent);
              showToast("已复制文件内容", "ok", 1800);
            } catch {
              showToast("复制失败", "error", 2200);
            }
          },
        });
      }
      headActions.push({ iconName: "download", title: "下载文件", onClick: () => {
            if (current?.name !== srvName || (typeof activeSessionId === "string" ? activeSessionId : "") !== sessionId) {
              showToast("会话已切换，请重新打开预览后下载", "error", 2600);
              return;
            }
            void downloadRemoteFile(remotePath, filename);
          } });
      headActions.push({ iconName: "close", title: "关闭", onClick: () => dlg.close() });

      showToast(`已加载 ${filename}`, "ok", 1800);
      openDialog(filename, bodyHtml, null, { wide: true, hideFooter: true, headActions });
      previewObjectUrl = imageUrl;
      imageUrl = null;
    } catch (err) {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      if (!isCurrent()) return;
      showToast(`预览失败: ${err.message}`, "error", 3800);
    }
  }

  function promptNewFolder() {
    if (!current || !serviceAvailable) return;
    const srvName = current.name;
    const credentialPayload = fileCredentialPayload(srvName);
    const sessionId = typeof activeSessionId === "string" ? activeSessionId : "";
    const baseDir = filePathInput.value || currentFileDir || currentServerCwd || "~";
    const fields = `
      <label class="as-field">新建文件夹名称
        <input class="no-focus-ring" name="folder_name" required placeholder="例如 logs 或 deploy" autocomplete="off">
        <span class="as-hint">将在 ${esc(baseDir)} 下创建</span>
      </label>
    `;
    openDialog("新建远程文件夹", fields, async (form) => {
      const name = form.get("folder_name") || "";
      if (!name) throw new Error("请输入文件夹名称");
      await request("/api/files/mkdir", {
        method: "POST",
        body: { ...credentialPayload, path: baseDir, name },
      });
      showToast(`已创建文件夹 ${name}`, "ok", 2600);
      if (current?.name === srvName && (typeof activeSessionId === "string" ? activeSessionId : "") === sessionId) await loadRemoteFiles(baseDir);
    }, { confirmLabel: "创建" });
  }

  function confirmDeleteRemoteItem(remotePath, itemName) {
    if (!current || !serviceAvailable) return;
    const srvName = current.name;
    const credentialPayload = fileCredentialPayload(srvName);
    const sessionId = typeof activeSessionId === "string" ? activeSessionId : "";
    showConfirm("删除远程文件/目录", `确定要删除远程路径「${remotePath}」吗？此操作不可撤销。`, async () => {
      await request("/api/files/delete", {
        method: "POST",
        body: { ...credentialPayload, path: remotePath },
      });
      showToast(`已删除 ${itemName}`, "ok", 2600);
      if (current?.name === srvName && (typeof activeSessionId === "string" ? activeSessionId : "") === sessionId) await loadRemoteFiles(currentFileDir);
    });
  }

  /* File Explorer Events */
  filePrevBtn.addEventListener("click", () => changeFilePage(-1));
  fileNextBtn.addEventListener("click", () => changeFilePage(1));
  fileUploadBtn.addEventListener("click", () => {
    if (!current || !serviceAvailable) return;
    fileInputEl.value = "";
    fileInputEl.click();
  });
  fileInputEl.addEventListener("change", () => {
    if (fileInputEl.files?.length) {
      void uploadFiles(fileInputEl.files);
    }
  });
  fileMkdirBtn.addEventListener("click", promptNewFolder);
  fileRefreshBtn.addEventListener("click", () => {
    void loadRemoteFiles(filePathInput.value || currentFileDir || currentServerCwd || "~");
  });
  fileSyncCwdBtn.addEventListener("click", () => {
    const cwd = currentServerCwd || "~";
    filePathInput.value = cwd;
    void loadRemoteFiles(cwd);
  });
  fileUpBtn.addEventListener("click", () => {
    const up = parentRemotePath(filePathInput.value || currentFileDir);
    filePathInput.value = up;
    void loadRemoteFiles(up);
  });
  filePathInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void loadRemoteFiles(filePathInput.value || "~");
    }
  });
  fileListEl.addEventListener("click", (e) => {
    const dlBtn = e.target.closest("[data-file-download]");
    if (dlBtn) {
      e.stopPropagation();
      void downloadRemoteFile(dlBtn.dataset.fileDownload, dlBtn.dataset.fileDlname);
      return;
    }
    const delBtn = e.target.closest("[data-file-delete]");
    if (delBtn) {
      e.stopPropagation();
      confirmDeleteRemoteItem(delBtn.dataset.fileDelete, delBtn.dataset.fileDelname);
      return;
    }
    const row = e.target.closest(".as-file-row");
    if (!row) return;
    if (row.hasAttribute("data-nav-parent")) {
      const up = parentRemotePath(currentFileDir);
      void loadRemoteFiles(up);
      return;
    }
    if (row.dataset.type === "dir" && row.dataset.itemPath) {
      void loadRemoteFiles(row.dataset.itemPath);
      return;
    }
    if (row.dataset.type === "file" && row.dataset.itemPath) {
      void previewRemoteFile(row.dataset.itemPath, row.dataset.itemName);
    }
  });

  /* Drag and Drop File Upload over Workspace / File Explorer */
  let dragDepth = 0;
  function hasDraggedFiles(e) {
    return e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes("Files");
  }
  workspaceEl.addEventListener("dragenter", (e) => {
    if (!current || !serviceAvailable || !hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    dropTargetDir.textContent = filePathInput.value || currentFileDir || currentServerCwd || "~";
    dropOverlay.hidden = false;
  });
  workspaceEl.addEventListener("dragover", (e) => {
    if (!current || !serviceAvailable || !hasDraggedFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  workspaceEl.addEventListener("dragleave", (e) => {
    if (e.relatedTarget && workspaceEl.contains(e.relatedTarget)) {
      if (!hasDraggedFiles(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
    } else {
      dragDepth = 0;
    }
    if (dragDepth === 0) {
      dropOverlay.hidden = true;
    }
  });
  workspaceEl.addEventListener("drop", (e) => {
    dragDepth = 0;
    dropOverlay.hidden = true;
    if (!current || !serviceAvailable) return;
    const files = e.dataTransfer?.files;
    if (files?.length) {
      e.preventDefault();
      void uploadFiles(files);
    }
  });

  /* Clicking CWD badge opens/syncs File Browser to that CWD */
  const cwdBadgeEl = $("[data-cwd-badge]");
  if (cwdBadgeEl) {
    cwdBadgeEl.addEventListener("click", () => {
      if (!filesOpen) setFilesOpen(true);
      const cwd = currentServerCwd || "~";
      filePathInput.value = cwd;
      void loadRemoteFiles(cwd);
    });
  }

  function ansiToHtml(text) {
    if (!text) return "";
    if (!/\x1b/.test(text)) return highlightCliOutputHtml(text);
    let s = esc(text);
    const colorMap = {
      "30": "#484f58", "31": "#f87171", "32": "#34d399", "33": "#f59e0B",
      "34": "#7c8bff", "35": "#c882f5", "36": "#38bdf8", "37": "#c9d1d9",
      "90": "#6e7681", "91": "#fca5a5", "92": "#6ee7b7", "93": "#fcd34d",
      "94": "#93c5fd", "95": "#d8b4fe", "96": "#67e8f9", "97": "#f8fafc",
    };
    s = s.replace(/\x1b\[([0-9;]+)m/g, (_, code) => {
      if (code === "0" || code === "00") return "</span>";
      const parts = code.split(";");
      const styles = [];
      for (const p of parts) {
        if (p === "1") styles.push("font-weight:bold");
        else if (colorMap[p]) styles.push("color:" + colorMap[p]);
      }
      return styles.length ? '<span style="' + styles.join(";") + '">' : "</span>";
    });
    return s.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "");
  }

  function highlightCliOutputHtml(text) {
    if (!text) return "";
    const tokenRe = /(^#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:ERROR|FATAL|FAIL|FAILED|Exception|Traceback|ENOENT|EACCES|ECONNREFUSED)\b|\b(?:WARN|WARNING|DEPRECATED)\b|\b(?:OK|PASS|PASSED|SUCCESS|READY|online)\b|(?:^|[\s(])(?:\/[A-Za-z0-9._-]+){2,}(?::\d+(?::\d+)?)?|\b\d+(?:\.\d+)?(?:ms|s|m|h|KB|MB|GB|B|%)\b|\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b)/gm;
    let out = "", last = 0, m;
    while ((m = tokenRe.exec(text)) !== null) {
      if (m.index > last) out += esc(text.slice(last, m.index));
      const tok = m[0];
      let cls = "";
      if (tok.startsWith("#")) cls = "as-hl-cmt";
      else if (tok.startsWith('"') || tok.startsWith("'")) cls = "as-hl-str";
      else if (/^(?:ERROR|FATAL|FAIL|FAILED|Exception|Traceback|ENOENT|EACCES|ECONNREFUSED)$/.test(tok)) cls = "as-hl-err";
      else if (/^(?:WARN|WARNING|DEPRECATED)$/.test(tok)) cls = "as-hl-warn";
      else if (/^(?:OK|PASS|PASSED|SUCCESS|READY|online)$/.test(tok)) cls = "as-hl-ok";
      else if (/^[\s(]*\//.test(tok)) cls = "as-hl-path";
      else cls = "as-hl-num";
      out += `<span class="${cls}">${esc(tok)}</span>`;
      last = m.index + tok.length;
    }
    if (last < text.length) out += esc(text.slice(last));
    return out;
  }

  function highlightShellCommandHtml(cmd) {
    const text = String(cmd ?? "");
    if (!text) return "";
    const tokenRe = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|\s--?[A-Za-z0-9_-]+(?:=[^\s]+)?|\s(?:&&|\|\||>>|[|;>])(?=\s|$))/g;
    let out = "", last = 0, m;
    while ((m = tokenRe.exec(text)) !== null) {
      if (m.index > last) out += esc(text.slice(last, m.index));
      const tok = m[0];
      let cls = "";
      if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith("`")) cls = "as-hl-str";
      else if (tok.startsWith("$")) cls = "as-hl-key";
      else if (/^\s--?/.test(tok)) cls = "as-hl-flag";
      else cls = "as-hl-op";
      out += `<span class="${cls}">${esc(tok)}</span>`;
      last = m.index + tok.length;
    }
    if (last < text.length) out += esc(text.slice(last));
    return out;
  }

  function renderLogEntry(entry) {
    const el = document.createElement("div");
    el.className = "as-log-entry";
    el.dataset.id = entry.id;
    if (entry.source) el.dataset.source = entry.source;

    const user = esc(entry.user || currentServerUser || "user");
    const host = esc(entry.host || currentServerHost || "host");
    const cwd = esc(entry.cwd || "~");
    const char = user === "root" ? "#" : "$";
    const isMcp = entry.source === "mcp";
    const hasExit = entry.code !== null && entry.code !== undefined && entry.code !== 0;

    let metaHtml = "";
    if (isMcp) {
      metaHtml += '<span class="as-badge-mcp" title="MCP Agent 执行">🤖 MCP</span>';
    }
    if (entry.ms) {
      metaHtml += `<span class="as-log-time">${entry.ms}ms</span>`;
    }
    if (hasExit) {
      metaHtml += `<span class="as-log-exit">[exit ${entry.code}]</span>`;
    }

    const cleanStdout = (entry.stdout || "").replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");
    const cleanStderr = (entry.stderr || "").replace(/^[\r\n]+/, "").replace(/[\r\n]+$/, "");
    const headerHtml = `<div class="as-log-prompt-line"><span class="as-prompt"><span class="as-p-user">${user}@${host}</span><span class="as-p-sep">:</span><span class="as-p-path">${cwd}</span><span class="as-p-char">${char}</span></span><span class="as-log-cmd">${highlightShellCommandHtml(entry.command)}</span><span class="as-log-meta">${metaHtml}</span></div>`;
    // Avoid escaping/parsing large plain output as HTML. Keep small messages and
    // ANSI/CR/NUL-containing entries on the original path, including HTML-parser
    // newline/control-character behavior. Never truncate the retained output.
    const plain = cleanStdout.length + cleanStderr.length >= 4096 &&
      !/[\x1b\r\0]/.test(cleanStdout) && !/[\x1b\r\0]/.test(cleanStderr);
    if (plain) {
      el.innerHTML = headerHtml;
      appendPlainLogOutput(el, cleanStdout, "as-log-stdout");
      appendPlainLogOutput(el, cleanStderr, "as-log-stderr");
    } else {
      const stdoutHtml = cleanStdout ? ansiToHtml(cleanStdout) : "";
      const stderrHtml = cleanStderr ? ansiToHtml(cleanStderr) : "";
      el.innerHTML = headerHtml +
        (stdoutHtml ? `<div class="as-log-stdout">${stdoutHtml}</div>` : "") +
        (stderrHtml ? `<div class="as-log-stderr">${stderrHtml}</div>` : "");
    }
    return el;
  }

  function appendPlainLogOutput(parent, text, className) {
    if (!text) return;
    const block = document.createElement("div");
    block.className = className;
    block.textContent = text;
    parent.appendChild(block);
  }

  function renderWelcomeBanner(user, host) {
    const welcome = document.createElement("div");
    welcome.className = "as-term-welcome";
    welcome.innerHTML = `
      <div class="as-term-welcome-title">✦ 已连接到 <strong class="as-p-user">${esc(user)}@${esc(host)}</strong> (持久化会话就绪)</div>
      <div class="as-term-welcome-desc">全域同步已启用：外部 AI Agent（MCP 工具）及面板执行的所有命令与远程文件操作均实时同步。</div>
    `;
    return welcome;
  }

  let lastPromptRender = null;
  function updateInputPrompt(user, host, cwd) {
    const prevCwd = currentServerCwd;
    if (user) currentServerUser = user;
    if (host) currentServerHost = host;
    if (cwd) currentServerCwd = cwd;
    const char = currentServerUser === "root" ? "#" : "$";

    const promptEl = $("[data-prompt]");
    if (promptEl && (!lastPromptRender || lastPromptRender.element !== promptEl ||
        lastPromptRender.user !== currentServerUser || lastPromptRender.host !== currentServerHost ||
        lastPromptRender.cwd !== currentServerCwd)) {
      lastPromptRender = { element: promptEl, user: currentServerUser, host: currentServerHost, cwd: currentServerCwd };
      promptEl.innerHTML = `<span class="as-p-user">${esc(currentServerUser)}@${esc(currentServerHost)}</span><span class="as-p-sep">:</span><span class="as-p-path">${esc(currentServerCwd)}</span><span class="as-p-char">${char}</span>`;
      promptEl.title = `${currentServerUser}@${currentServerHost}:${currentServerCwd}`;
    }
    const badge = $("[data-cwd-badge]");
    if (badge) {
      if (badge.textContent !== currentServerCwd) badge.textContent = currentServerCwd;
      if (badge.hidden !== !current) badge.hidden = !current;
    }
    const consoleTitle = $("[data-console-title]");
    if (consoleTitle) {
      const title = current ? `${current.name} 终端` : "SSH 终端";
      if (consoleTitle.textContent !== title) consoleTitle.textContent = title;
    }
    if (filesOpen && panel.open && current && (lastFileServer !== current.name || (cwd && cwd !== prevCwd && currentFileDir === prevCwd))) {
      currentFileDir = currentServerCwd || "~";
      filePathInput.value = currentFileDir;
      void loadRemoteFiles(currentFileDir);
    }
  }

  let logRequestGeneration = 0;
  let logRequestInFlight = null;
  async function syncTerminalLogs(forceFull = false) {
    if (!current || !panel.open || document.hidden) return;
    const name = current.name;
    const sessId = typeof activeSessionId === "string" ? activeSessionId : "";
    if (!forceFull && logRequestInFlight?.name === name && logRequestInFlight.session === sessId) return;
    const generation = ++logRequestGeneration;
    logRequestInFlight = { name, session: sessId, generation };
    const sessChanged = typeof lastSyncSession === "string" && lastSyncSession !== sessId;
    const serverChanged = lastSyncServer !== name || sessChanged;
    if (serverChanged) {
      lastSyncServer = name;
      if (typeof lastSyncSession === "string") lastSyncSession = sessId;
      lastSyncCursor = null;
      renderedLogIds.clear();
      out.replaceChildren();
    }

    try {
      const sessQuery = sessId ? `&session=${encodeURIComponent(sessId)}` : "";
      const url = (lastSyncCursor && !forceFull)
        ? `/api/terminal/logs?server=${encodeURIComponent(name)}&cursor=${encodeURIComponent(lastSyncCursor)}${sessQuery}`
        : `/api/terminal/logs?server=${encodeURIComponent(name)}${sessQuery}`;
      const res = await api(url);
      if (!res.ok || !panel.open || current?.name !== name || generation !== logRequestGeneration || document.hidden ||
          (typeof activeSessionId === "string" ? activeSessionId : "") !== sessId) return;

      if (res.reset || (forceFull && !serverChanged)) {
        renderedLogIds.clear();
        out.replaceChildren();
      }
      updateInputPrompt(res.user, res.host, res.cwd);

      const logs = res.logs || [];
      // Apply the display budget before ANSI conversion/HTML construction, not
      // after creating nodes that would immediately be removed. Deduplicate
      // first so repeated IDs cannot crowd newer unique entries out of the tail.
      const seenIds = new Set(renderedLogIds);
      const unseenLogs = [];
      for (const logItem of logs) {
        if (seenIds.has(logItem.id)) continue;
        seenIds.add(logItem.id);
        unseenLogs.push(logItem);
      }
      const skipped = Math.max(0, unseenLogs.length - maxTerminalLogs);
      const retained = unseenLogs.slice(skipped);
      const nodes = retained.map(renderLogEntry);
      if (nodes.length > 0) {
        // Measure before committing the detached batch; empty polls need no layout.
        const isScrolledToBottom = out.scrollHeight - out.scrollTop <= out.clientHeight + 60;
        const welcome = out.querySelector(".as-term-welcome");
        if (welcome) welcome.remove();
        out.append(...nodes);
        // Publish IDs only after every retained node was built and inserted.
        // A render failure must leave the whole uncommitted page retryable.
        for (const logItem of retained) renderedLogIds.add(logItem.id);
        trimTerminalLogs(skipped > 0);
        if (isScrolledToBottom) out.scrollTop = out.scrollHeight;
      } else if (logs.length === 0 && out.childElementCount === 0) {
        out.appendChild(renderWelcomeBanner(res.user, res.host));
      }
      // Commit the cursor only after processing the whole page, including empty
      // pages. If talking to an older backend, full polls still deduplicate IDs.
      lastSyncCursor = typeof res.cursor === "string" ? res.cursor : null;
    } catch (e) {
      // A failed poll must not block later polls.
    } finally {
      if (logRequestInFlight?.generation === generation) logRequestInFlight = null;
    }
  }

  async function clearTerminalLogs() {
    const name = current?.name;
    const sessId = typeof activeSessionId === "string" ? activeSessionId : "";
    const generation = ++logRequestGeneration;
    logRequestInFlight = name ? { name, session: sessId, generation } : null;
    lastSyncCursor = null;
    renderedLogIds.clear();
    out.replaceChildren();
    if (!name) return;
    try {
      const sessQuery = sessId ? `&session=${encodeURIComponent(sessId)}` : "";
      const res = await api(`/api/terminal/logs?server=${encodeURIComponent(name)}${sessQuery}`, { method: "DELETE" });
      if (current?.name === name && generation === logRequestGeneration && res.ok &&
          (typeof activeSessionId === "string" ? activeSessionId : "") === sessId) {
        lastSyncCursor = typeof res.cursor === "string" ? res.cursor : null;
      }
    } catch (e) {
      // Leave the cursor unset so a later poll can recover from a failed clear.
    } finally {
      if (logRequestInFlight?.generation === generation) logRequestInFlight = null;
    }
  }

  function trimTerminalLogs(showNotice = false) {
    const entries = out.querySelectorAll(".as-log-entry");
    if (entries.length <= maxTerminalLogs && !showNotice) return;
    const toRemove = Math.max(0, entries.length - maxTerminalLogs);
    for (let i = 0; i < toRemove; i++) {
      const el = entries[i];
      if (el.dataset.id) renderedLogIds.delete(el.dataset.id);
      el.remove();
    }
    const welcome = out.querySelector(".as-term-welcome");
    if (welcome) welcome.remove();
    let notice = out.querySelector(".as-term-trim-notice");
    if (!notice) {
      notice = document.createElement("div");
      notice.className = "as-term-trim-notice";
      out.prepend(notice);
    }
    notice.textContent = `已达到消息上限（${maxTerminalLogs} 条），早期消息已自动清理`;
  }

  function renderCurrent() {
    previewRequestGeneration++;
    const host = $("[data-host]");
    const address = $("[data-address]");
    host.textContent = current?.name || "未选择主机";
    host.title = current?.name || "";
    address.textContent = current ? serverAddress(current) : "";
    address.title = address.textContent;
    address.hidden = !current;
    $("[data-server-actions]").hidden = !current;
    const credUsername = sessionCredentials.get(current?.name)?.username ||
      credentials.find(({ id }) => id === current?.credentialId)?.username || current?.user || "user";
    if (current && lastFileServer !== current.name) {
      currentServerCwd = "~";
      currentFileDir = "~";
      filePathInput.value = "~";
    }
    updateInputPrompt(credUsername, current?.hostname || current?.name || "host", currentServerCwd || "~");
    renderServerStates();
    renderControls();
    syncTerminalLogs();
  }

  function log(name, text, cls) {
    if (current?.name !== name) return;
    const el = document.createElement("div");
    el.className = "as-log-entry " + (cls || "");
    el.style.fontSize = "12px";
    el.style.opacity = "0.88";
    el.textContent = text;
    out.appendChild(el);
    trimTerminalLogs();
    out.scrollTop = out.scrollHeight;
  }

  async function loadCredentials() {
    try {
      const result = await request("/api/credentials");
      credentials = result.credentials || [];
    } catch {}
  }

  async function refreshCredentials(changedId) {
    await loadCredentials();
    for (const server of servers) {
      if (server.credentialId === changedId) connectionResults.delete(server.name);
    }
    renderServers();
    renderCurrent();
  }

  function openDialog(title, formContent, onSubmit, options = {}) {
    previewDialogGeneration++;
    releasePreviewObjectUrl();
    const { confirmLabel = "保存", destructive = false, onRemove = null, wide = false, hideFooter = false, headActions = [] } = options;
    saveDialog = onSubmit;
    dlg.classList.toggle("as-dialog-wide", !!wide);
    $("[data-dlg-title]").textContent = title;
    const headActsEl = $("[data-dlg-head-actions]");
    if (headActsEl) {
      headActsEl.textContent = "";
      for (const ha of headActions) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "as-btn as-xs as-quiet as-icon-button";
        b.title = ha.title || "";
        b.setAttribute("aria-label", ha.title || "");
        b.innerHTML = icon(ha.iconName);
        b.addEventListener("click", ha.onClick);
        headActsEl.appendChild(b);
      }
    }
    const dlgActionsEl = $("[data-dlg-actions]");
    if (dlgActionsEl) dlgActionsEl.hidden = !!hideFooter;
    dlgBody.innerHTML = formContent;
    dlgBody.querySelectorAll("input").forEach((i) => i.classList.add("no-focus-ring"));
    dlgError.hidden = true;
    dlgOk.textContent = confirmLabel;
    dlgOk.className = "as-btn " + (destructive ? "as-danger" : "as-primary");
    dlgOk.hidden = !onSubmit;
    dlgCancel.textContent = onSubmit ? "取消" : "关闭";
    deleteServerBtn.hidden = !onRemove;
    deleteServerBtn.onclick = onRemove;
    if (!dlg.open) dlg.showModal();
    (dlgBody.querySelector("input") || (hideFooter ? headActsEl?.lastElementChild : dlgCancel) || dlgCancel).focus();
  }

  function showConfirm(title, message, onSubmit) {
    openDialog(title, `<p>${esc(message)}</p>`, onSubmit, { confirmLabel: "删除", destructive: true });
  }

  function setupUserPicker(user, usernames) {
    const toggle = dlgBody.querySelector("[data-user-toggle]");
    const list = dlgBody.querySelector("[data-user-options]");
    let visible = [];
    let active = -1;

    function render(all) {
      const query = all ? "" : user.value.trim().toLowerCase();
      visible = usernames.filter((name) => name.toLowerCase().includes(query));
      active = -1;
      user.removeAttribute("aria-activedescendant");
      if (!visible.length) {
        list.hidePopover();
        return;
      }
      list.innerHTML = visible.map((name, index) => {
        const selected = name === user.value.trim();
        return `<div class="as-user-option" role="option" id="agy-ssh-option-${index}" data-index="${index}"
          aria-selected="${selected}">${icon("key")}<span>${esc(name)}</span>${selected ? icon("check") : ""}</div>`;
      }).join("");
      list.showPopover();
    }
    function pick(index) {
      if (visible[index] === undefined) return;
      user.value = visible[index];
      user.dispatchEvent(new Event("input", { bubbles: true }));
      list.hidePopover();
      user.focus();
    }
    list.addEventListener("toggle", () => {
      const open = list.matches(":popover-open");
      user.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-expanded", String(open));
      if (!open) user.removeAttribute("aria-activedescendant");
    });
    toggle.hidden = !usernames.length;
    toggle.addEventListener("pointerdown", (event) => event.preventDefault());
    toggle.addEventListener("click", () => {
      user.focus();
      if (list.matches(":popover-open")) list.hidePopover();
      else render(true);
    });
    user.addEventListener("click", () => render(true));
    user.addEventListener("input", () => render(false));
    user.addEventListener("blur", () => list.hidePopover());
    list.addEventListener("mousedown", (event) => event.preventDefault());
    list.addEventListener("click", (event) => {
      const row = event.target.closest("[data-index]");
      if (row) pick(Number(row.dataset.index));
    });
    user.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      const open = list.matches(":popover-open");
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!open) render(true);
        if (!visible.length) return;
        event.preventDefault();
        const last = visible.length - 1;
        active = event.key === "ArrowDown" ? Math.min(last, active + 1) : active < 0 ? last : Math.max(0, active - 1);
        const row = list.children[active];
        list.querySelector("[data-active]")?.removeAttribute("data-active");
        row.setAttribute("data-active", "");
        user.setAttribute("aria-activedescendant", row.id);
        row.scrollIntoView({ block: "nearest" });
      } else if (open && (event.key === "Escape" || event.key === "Enter")) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Enter" && active >= 0) pick(active);
        else list.hidePopover();
      }
    });
  }

  function showServerDialog(server) {
    const sessionUsername = sessionCredentials.get(server?.name)?.username;
    const linkedCredential = credentials.find(({ id }) => id === server?.credentialId);
    const savedUsers = [...new Set(credentials.filter(({ hasPassword, username }) =>
      hasPassword && username).map(({ username }) => username))];
    let savedCredential = linkedCredential;
    const fields = `
      <div class="as-field-row">
        <label class="as-field">服务器名称
          <input class="no-focus-ring" name="name" required value="${esc(server?.name)}" placeholder="例如 build-runner"></label>
        <label class="as-field">分组
          <input class="no-focus-ring" name="group" value="${esc(server?.group || "默认")}"></label>
      </div>
      <div class="as-field-row">
        <label class="as-field">主机地址
          <input class="no-focus-ring" name="hostname" value="${esc(server?.hostname)}" placeholder="留空时使用服务器名称"></label>
        <label class="as-field">端口
          <input class="no-focus-ring" name="port" type="number" min="1" max="65535" value="${esc(server?.port || 22)}"></label>
      </div>
      <div class="as-field" data-server-user>
        <label for="agy-ssh-user">SSH 用户名</label>
        <div class="as-user-control">${icon("user")}
          <input id="agy-ssh-user" class="no-focus-ring" name="user" role="combobox" aria-autocomplete="list" aria-controls="agy-ssh-users"
            aria-expanded="false" value="${esc(sessionUsername || linkedCredential?.username || server?.user)}"
            placeholder="${savedUsers.length ? "输入或选择已保存的用户名" : "例如 pi"}" autocomplete="off" spellcheck="false">
          <button type="button" class="as-btn as-quiet as-icon-button" data-user-toggle aria-label="选择已保存的用户名"
            aria-controls="agy-ssh-users" aria-expanded="false" tabindex="-1">${icon("down")}</button>
        </div>
        <div id="agy-ssh-users" class="as-user-options" role="listbox" aria-label="已保存的用户名" popover="manual" data-user-options></div>
      </div>
      <label class="as-field" data-matching-passwords hidden>选择已保存的密码
        <select class="as-select" data-password-choice></select>
      </label>
      <div class="as-field" data-server-password>
        <label for="agy-ssh-server-password">SSH 密码（可选）</label>
        <div class="as-password-entry">
          <input id="agy-ssh-server-password" class="no-focus-ring" name="password" type="password" autocomplete="new-password">
          <button class="as-btn as-quiet" type="button" data-clear-credential hidden>清除已填凭据</button>
        </div>
        <span class="as-hint" data-password-hint role="status"></span>
      </div>`;

    const onRemove = server ? () => {
      showConfirm("删除服务器", "确定删除「" + server.name + "」？", async () => {
        await request("/api/servers", { method: "DELETE", body: { name: server.name } });
        terminals.delete(server.name);
        connectionResults.delete(server.name);
        sessionCredentials.delete(server.name);
        await loadServers();
      });
    } : null;

    openDialog(server ? "编辑服务器" : "添加服务器", fields, async (form) => {
      const name = form.get("name").trim();
      if (!name) throw new Error("请填写服务器名称");
      if (servers.some((item) => item.name === name && item.name !== server?.name)) {
        throw new Error("服务器名称已存在");
      }
      const username = form.get("user").trim();
      const password = form.get("password");
      if (password && !username) throw new Error("密码登录需要 SSH 用户名");
      const credentialId = password ? "" : savedCredential?.id || "";
      if (!password && !credentialId && !matchingPasswords.hidden) {
        throw new Error("请选择该用户保存的密码，或输入密码");
      }
      const body = {
        oldName: server?.name,
        name,
        hostname: form.get("hostname").trim() || name,
        port: Number(form.get("port")) || 22,
        group: form.get("group").trim() || "默认",
        user: password ? server?.user || "" : username,
        identityFile: server?.identityFile || "",
        credentialId,
      };
      if (isGitHubServer(body)) throw new Error("GitHub 的 SSH 地址已从服务器列表过滤");
      await request("/api/servers", { method: server ? "PUT" : "POST", body });
      if (server && terminals.has(server.name) && server.name !== name) {
        terminals.set(name, terminals.get(server.name));
        terminals.delete(server.name);
      }
      if (server) {
        connectionResults.delete(server.name);
        sessionCredentials.delete(server.name);
      }
      if (password) {
        sessionCredentials.set(name, {
          username, password, hostname: body.hostname, port: body.port, offerSave: true,
        });
      }
      await loadServers(name);
      if (!server || password || credentialId !== (server.credentialId || "")) void testConnection(name);
    }, { onRemove, confirmLabel: server ? "保存" : "添加并连接" });
    const user = dlgBody.querySelector('[name="user"]');
    const password = dlgBody.querySelector('[name="password"]');
    const choice = dlgBody.querySelector("[data-password-choice]");
    const matchingPasswords = dlgBody.querySelector("[data-matching-passwords]");
    const hint = dlgBody.querySelector("[data-password-hint]");
    const clearCredential = dlgBody.querySelector("[data-clear-credential]");
    const updatePassword = () => {
      password.placeholder = savedCredential?.hasPassword ? "••••••••" : "";
      clearCredential.hidden = !savedCredential;
      user.required = !!password.value;
      hint.textContent = savedCredential?.hasPassword ? "已填入该用户保存的密码。" :
        savedCredential ? "沿用这台服务器保存的 SSH 密钥。" :
          "留空使用系统 SSH。新密码在连接成功后可选择保存。";
    };
    user.addEventListener("input", () => {
      const matches = credentials.filter(({ username, hasPassword }) => hasPassword && username === user.value.trim());
      savedCredential = matches.length === 1 ? matches[0] : null;
      matchingPasswords.hidden = matches.length < 2;
      choice.replaceChildren(new Option("请选择", ""), ...matches.map(({ id }, index) =>
        new Option("已保存的密码 " + (index + 1), id)));
      if (matches.length) password.value = "";
      updatePassword();
    });
    choice.addEventListener("change", () => {
      savedCredential = credentials.find(({ id }) => id === choice.value);
      if (savedCredential) password.value = "";
      updatePassword();
    });
    password.addEventListener("input", () => {
      savedCredential = null;
      choice.value = "";
      updatePassword();
    });
    clearCredential.addEventListener("click", () => {
      savedCredential = null;
      choice.value = "";
      matchingPasswords.hidden = true;
      updatePassword();
      password.focus();
    });
    updatePassword();
    setupUserPicker(user, savedUsers);
  }

  function showCredentialDialog(credential) {
    const legacyKey = credential && !credential.hasPassword;
    const fields = `
      <label class="as-field">SSH 用户名
        <input class="no-focus-ring" name="username" value="${esc(credential?.username)}" placeholder="例如 pi" ${legacyKey ? "" : "required"}>
      </label>
      ${legacyKey ? `<label class="as-field">本机私钥文件路径
        <input class="no-focus-ring" name="identityFile" value="${esc(credential.identityFile)}" placeholder="~/.ssh/id_ed25519">
      </label>` : `<label class="as-field">SSH 密码
        <input class="no-focus-ring" name="password" type="password" autocomplete="new-password" ${credential?.hasPassword ? "" : "required"}>
        ${credential?.hasPassword ? '<span class="as-hint">留空时保留当前密码。</span>' : ""}
      </label>`}`;

    openDialog(credential ? "编辑凭据" : "添加凭据", fields, async (form) => {
      const username = form.get("username").trim();
      if (!username && !legacyKey) throw new Error("请填写 SSH 用户名");
      const password = form.get("password");
      const body = {
        id: credential?.id,
        name: username || credential?.name,
        username,
        identityFile: form.get("identityFile")?.trim() ?? credential?.identityFile ?? "",
      };
      if (password) body.password = password;
      await request("/api/credentials", { method: "POST", body });
      await refreshCredentials(body.id);
    });
  }

  function showCredentials() {
    const list = credentials.length ? credentials.map((credential) => `
      <div class="as-cred-row">
        <div class="as-cred-identity">
          <strong>${esc(credential.username || credential.name)}</strong>
          <span class="as-hint">${credential.hasPassword ? "已保存密码" : "SSH 密钥"}</span>
        </div>
        <button class="as-btn as-xs" type="button" data-edit-cred="${esc(credential.id)}">编辑</button>
        <button class="as-btn as-xs as-danger as-quiet" type="button" data-delete-cred="${esc(credential.id)}">删除</button>
      </div>`).join("") : '<p class="as-hint">还没有保存的凭据。</p>';
    openDialog("SSH 凭据管理", list + `
      <button class="as-btn as-primary as-add-cred" type="button" data-add-cred>${icon("plus")}添加凭据</button>`, null);
  }

  dlgBody.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-add-cred")) return showCredentialDialog(null);
    const credential = credentials.find(({ id }) => id === (button.dataset.editCred || button.dataset.deleteCred));
    if (!credential) return;
    if (button.hasAttribute("data-edit-cred")) return showCredentialDialog(credential);
    showConfirm("删除凭据", "确定删除「" + (credential.username || credential.name) + "」的凭据？", async () => {
      await request("/api/credentials", { method: "DELETE", body: { id: credential.id } });
      await refreshCredentials(credential.id);
    });
  });

  dlgCancel.addEventListener("click", () => dlg.close());
  dlg.addEventListener("cancel", (event) => {
    if (dlgOk.disabled) event.preventDefault();
  });
  dlg.addEventListener("close", () => {
    if (dlg.open) return; // Ignore a queued close event after a new dialog opened.
    previewDialogGeneration++;
    releasePreviewObjectUrl();
    dlgBody.replaceChildren();
    saveDialog = null;
  });
  $("[data-dlg-form]").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!saveDialog || dlgOk.disabled) return;
    const fields = new FormData(event.currentTarget);
    dlgError.hidden = true;
    dlgBody.inert = true;
    dlgOk.disabled = dlgCancel.disabled = deleteServerBtn.disabled = true;
    try {
      await saveDialog(fields);
      dlg.close();
    } catch (error) {
      dlgError.textContent = error.message;
      dlgError.hidden = false;
    } finally {
      dlgBody.inert = false;
      dlgOk.disabled = dlgCancel.disabled = deleteServerBtn.disabled = false;
    }
  });

  let historyRequestGeneration = 0;
  let lastHistoryMarkup = null;
  async function loadHistory() {
    const generation = ++historyRequestGeneration;
    try {
      const result = await request("/api/history?view=commands");
      if (generation !== historyRequestGeneration) return;
      // Older backends ignore the view parameter and return the original records.
      const commands = Array.isArray(result.commands) ? result.commands.slice(0, 20)
        : [...new Set((result.history || []).map((entry) => entry.command))].filter(Boolean).slice(0, 20);
      const hidden = !commands.length;
      if (history.hidden !== hidden) history.hidden = hidden;
      if (hidden && history.open) history.open = false;
      const markup = commands.map((cmd) => `<button type="button" data-cmd="${esc(cmd)}">${esc(cmd)}</button>`).join("");
      if (markup !== lastHistoryMarkup) {
        $("[data-hist]").innerHTML = markup;
        lastHistoryMarkup = markup;
      }
    } catch {}
  }

  function connectionBody(name) {
    const draft = sessionCredentials.get(name);
    if (!draft) return { server: name };
    const { username, password, hostname, port } = draft;
    return { server: name, credentialId: "", username, password, hostname, port };
  }

  async function saveConnectedCredential() {
    const name = current?.name;
    const draft = sessionCredentials.get(name);
    if (!draft?.offerSave || connectionResults.get(name)?.state !== "ok" || saveCredentialBtn.disabled) return;
    draft.id ||= "ssh-" + Array.from(crypto.getRandomValues(new Uint8Array(16)),
      (byte) => byte.toString(16).padStart(2, "0")).join("");
    const { username, password, hostname, port, id } = draft;
    activity = "保存凭据中…";
    renderControls();
    try {
      await request("/api/servers/credential", {
        method: "POST", body: { server: name, username, password, hostname, port, id },
      });
      sessionCredentials.delete(name);
      await loadCredentials();
      await loadServers();
      log(name, "已保存登录凭据。", "as-line-ok");
    } catch (error) {
      log(name, "保存凭据失败：" + error.message, "as-line-err");
    } finally {
      activity = "";
      renderControls();
    }
  }

  const sessionTabsEl = $("[data-session-tabs]");
  const sessionAddBtn = $("[data-session-add]");

  let sessionsLoadGen = 0;
  let sessionSelectionGen = 0;

  function renderSessionTabs() {
    if (!sessionTabsEl || !sessionAddBtn) return;
    sessionAddBtn.hidden = !current || !serviceAvailable;
    sessionTabsEl.textContent = "";
    if (!activeSessions.length) {
      const emptyTab = document.createElement("div");
      emptyTab.className = "as-session-tab";
      emptyTab.dataset.active = "true";
      emptyTab.innerHTML = `<span class="as-session-label">${esc(current ? current.name + " · 未建立会话" : "暂无会话")}</span>`;
      sessionTabsEl.appendChild(emptyTab);
      return;
    }
    const perServerCount = new Map();
    for (const s of activeSessions) {
      const idx = (perServerCount.get(s.server) || 0) + 1;
      perServerCount.set(s.server, idx);
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "as-session-tab no-focus-ring";
      tab.dataset.active = s.id === activeSessionId ? "true" : "false";
      tab.title = `${s.server} · ${s.alias || s.id}\n目录: ${s.cwd || "~"}\n状态: ${s.state || "connected"}`;
      const labelText = `${s.server} #${idx}${s.alias ? " (" + s.alias + ")" : ""}`;
      tab.innerHTML = `<span class="as-session-dot" data-state="${esc(s.state || "connected")}"></span><span class="as-session-label">${esc(labelText)}</span><span class="as-session-close" title="关闭此会话">✕</span>`;
      tab.querySelector(".as-session-close").addEventListener("click", (e) => {
        e.stopPropagation();
        void closeSessionById(s.id);
      });
      tab.addEventListener("click", () => {
        const sameActiveTab = activeSessionId === s.id && current?.name === s.server;
        const alreadyHasContent = sameActiveTab && (
          renderedLogIds.size > 0 ||
          !!out.querySelector?.(".as-log-entry") ||
          (out.childElementCount > 0 && !out.querySelector?.(".as-term-welcome"))
        );
        if (alreadyHasContent) {
          void syncTerminalLogs(false);
          return;
        }
        sessionSelectionGen++;
        activeSessionId = s.id;
        const targetSrv = servers.find((srv) => srv.name === s.server);
        if (targetSrv && current?.name !== targetSrv.name) {
          current = targetSrv;
          lastFileServer = null;
          renderCurrent();
        }
        renderSessionTabs();
        void syncTerminalLogs(true);
        if (filesOpen && current) void loadRemoteFiles(s.cwd || currentFileDir || "~");
      });
      sessionTabsEl.appendChild(tab);
    }
    const activeTab = sessionTabsEl.querySelector('.as-session-tab[data-active="true"]');
    activeTab?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  async function loadSessionsList() {
    if (!serviceAvailable) return;
    const gen = ++sessionsLoadGen;
    try {
      const r = await api("/api/sessions/list", { method: "POST", body: {} });
      if (panelDisposed || gen !== sessionsLoadGen || !r || !r.ok) return;
      activeSessions = Array.isArray(r.sessions) ? r.sessions : [];
      if (typeof connectionResults !== "undefined") {
        let stateSynced = false;
        for (const s of activeSessions) {
          if ((s.state === "ready" || s.state === "running") && s.server) {
            const prev = connectionResults.get(s.server);
            if (!prev || prev.state === "failed") {
              connectionResults.set(s.server, { state: "ok" });
              stateSynced = true;
            }
          }
        }
        if (stateSynced) {
          if (typeof renderServerStates === "function") renderServerStates();
          renderControls();
        }
      }
      if (activeSessionId && !activeSessions.some((s) => s.id === activeSessionId && s.server === current?.name)) {
        activeSessionId = "";
      }
      if (!activeSessionId && current) {
        const match = activeSessions.find((s) => s.server === current.name);
        if (match) {
          const sameRendered = typeof lastSyncServer !== "undefined" && lastSyncServer === current.name &&
            typeof lastSyncSession !== "undefined" && lastSyncSession === match.id &&
            typeof renderedLogIds !== "undefined" && (renderedLogIds.size > 0 || !!out?.querySelector?.(".as-log-entry"));
          activeSessionId = match.id;
          if (!sameRendered) void syncTerminalLogs(false);
        }
      }
      renderSessionTabs();
    } catch {}
  }

  const pendingSessionStarts = new Map();

  async function startNewSession(serverName) {
    const target = serverName || current?.name;
    if (!target || !serviceAvailable) return null;
    if (pendingSessionStarts.has(target)) return pendingSessionStarts.get(target);
    const selection = ++sessionSelectionGen;
    const task = (async () => {
      try {
        const r = await api("/api/sessions/start", {
          method: "POST",
          body: { ...connectionBody(target), server: target, source: "ui" },
        });
        if (!r || !r.ok || !r.session) throw new Error(r?.error || "创建会话失败");
        if (!panelDisposed && current?.name === target && selection === sessionSelectionGen) activeSessionId = r.session.id;
        await loadSessionsList();
        if (!panelDisposed && current?.name === target && selection === sessionSelectionGen) await syncTerminalLogs(true);
        showToast(`已新建会话 ${r.session.alias || ""} (${target})`, "ok", 2200);
        return r.session;
      } catch (err) {
        showToast(`新建会话失败: ${err.message}`, "error", 3600);
        return null;
      } finally {
        pendingSessionStarts.delete(target);
      }
    })();
    pendingSessionStarts.set(target, task);
    return task;
  }

  async function closeSessionById(sid) {
    if (!sid || !serviceAvailable) return;
    try {
      const result = await api("/api/sessions/close", { method: "POST", body: { session: sid } });
      if (!result?.ok) throw new Error(result?.error || "关闭会话失败");
      if (activeSessionId === sid) activeSessionId = "";
      await loadSessionsList();
      await syncTerminalLogs(true);
    } catch (err) {
      showToast(`关闭会话失败: ${err.message}`, "error", 3000);
    }
  }

  if (sessionAddBtn) {
    sessionAddBtn.addEventListener("click", () => { void startNewSession(current?.name); });
  }

  async function runCommand(command) {
    if (!current || input.disabled || !command.trim()) return;
    const cmd = command.trim();
    if (cmd.toLowerCase() === "clear" || cmd.toLowerCase() === "cls" || cmd.toLowerCase() === "reset") {
      input.value = "";
      void clearTerminalLogs();
      return;
    }
    const { name } = current;
    const restoreFocus = [input, runBtn].includes(document.activeElement);
    input.value = "";
    activity = "执行中…";
    renderControls();
    try {
      let sid = activeSessionId;
      const owned = sid && activeSessions.find((s) => s.id === sid && s.server === name);
      if (!owned) {
        const created = await startNewSession(name);
        sid = created ? created.id : "";
      }
      // An explicit session start failed: do not retry through /exec, which can
      // create a different session or fall back to one-shot execution.
      if (!sid) throw new Error("会话创建失败，命令未执行");
      const result = await api("/api/exec", {
        method: "POST",
        // Explicit session prevents fallback; connectionBody preserves the
        // existing credential/identity checks when a login draft is present.
        body: { ...connectionBody(name), session: sid, command: cmd, source: "ui" },
      });
      await loadSessionsList();
      await syncTerminalLogs();
      if (result.error) log(name, "错误：" + result.error, "as-line-err");
      await loadHistory();
      if (filesOpen && current?.name === name) {
        void loadRemoteFiles(currentFileDir || currentServerCwd || "~");
      }
    } catch (error) {
      log(name, "请求失败：" + error.message, "as-line-err");
    } finally {
      activity = "";
      renderControls();
      if (restoreFocus && panel.open && current?.name === name &&
          [document.body, panel].includes(document.activeElement)) input.focus();
    }
  }

  async function testConnection(name) {
    const previous = connectionResults.get(name);
    if (!serviceAvailable || previous?.state === "testing") return;
    const pending = { state: "testing" };
    connectionResults.set(name, pending);
    renderServerStates();
    renderControls();
    const result = await api("/api/test", { method: "POST", body: connectionBody(name) })
      .catch((error) => ({ ok: false, error: error.message }));
    if (connectionResults.get(name) !== pending) return;
    const detail = result.err || result.error || "";
    const hostKeyChanged = !result.ok && /HOST IDENTIFICATION HAS CHANGED|Host key verification failed|Host denied \(verification failed\)/i.test(detail);
    connectionResults.set(name, { state: result.ok ? "ok" : "failed", hostKeyChanged, detail });
    if (!result.ok && (previous?.state !== "failed" || previous.detail !== detail)) {
      log(name, detail ? "连接失败：" + detail : "连接失败", "as-line-err");
    }
    renderServerStates();
    renderControls();
    if (result.ok && filesOpen && current?.name === name) {
      void loadRemoteFiles(currentFileDir || currentServerCwd || "~");
    }
  }

  async function updateHostKey() {
    if (!current || activity || !connectionResults.get(current.name)?.hostKeyChanged) return;
    const { name, hostname, port } = current;
    activity = "更新主机指纹中…";
    renderControls();
    try {
      const result = await request("/api/known-hosts/remove", {
        method: "POST", body: { host: hostname || name, port: Number(port) || 22 },
      });
      connectionResults.delete(name);
      log(name, "已移除旧指纹并备份 known_hosts。再次点选服务器可测试连接。", "as-line-ok");
      if (result.backup) log(name, "备份：" + result.backup, "as-line-dim");
    } catch (error) {
      log(name, "更新失败：" + error.message, "as-line-err");
    } finally {
      activity = "";
      renderServerStates();
      renderControls();
    }
  }

  async function refresh() {
    if (refreshBtn.disabled) return;
    refreshBtn.disabled = true;
    renderControls();
    setService("正在刷新…");
    try {
      await Promise.all([
        loadCredentials().then(() => loadServers()).then(() => loadSessionsList()),
        loadHistory(),
      ]);
      if (filesOpen && current) {
        void loadRemoteFiles(currentFileDir || currentServerCwd || "~");
      }
    } finally {
      refreshBtn.disabled = false;
      renderControls();
    }
  }

  const searchRender = createFrameBatcher(() => {
    renderServers();
    renderServerStates();
  });
  search.addEventListener("input", () => searchRender.schedule());
  srvList.addEventListener("click", async (event) => {
    const row = event.target.closest("[data-name]");
    if (!row) return;
    const name = row.dataset.name;
    let existing = activeSessions.find((s) => s.server === name);
    if (name !== current?.name) {
      sessionSelectionGen++;
      current = servers.find((server) => server.name === name);
      input.value = "";
      lastFileServer = null;
      if (!existing && serviceAvailable) {
        await loadSessionsList();
        if (current?.name !== name) return;
        existing = activeSessions.find((s) => s.server === name);
      }
      activeSessionId = existing ? existing.id : "";
      renderCurrent();
      renderSessionTabs();
      if (!existing) void startNewSession(name);
    }
    const alreadyConnected = existing && (existing.state === "ready" || existing.state === "running");
    if (alreadyConnected && connectionResults.get(name)?.state !== "failed") {
      if (connectionResults.get(name)?.state !== "ok") {
        connectionResults.set(name, { state: "ok" });
        renderServerStates();
        renderControls();
      }
      return;
    }
    testConnection(name);
  });
  input.addEventListener("input", renderCommandControls);
  $("[data-command]").addEventListener("submit", (event) => {
    event.preventDefault();
    runCommand(input.value);
  });
  const clearTermBtn = $("[data-clear-term]");
  if (clearTermBtn) {
    clearTermBtn.addEventListener("click", () => { void clearTerminalLogs(); });
  }
  const termLimitBtn = $("[data-term-limit]");
  if (termLimitBtn) {
    termLimitBtn.addEventListener("click", () => {
      const formHtml = `
        <div class="as-field">
          <label for="as-limit-val">终端消息保留上限</label>
          <input id="as-limit-val" name="max_logs" class="no-focus-ring as-input" type="number" min="10" max="500" value="${maxTerminalLogs}" required />
          <p style="margin-top:6px;font-size:11px;color:var(--muted);line-height:1.4">达到上限后自动清除最早期消息，防止终端堆积过多导致界面卡顿（建议：30 ~ 200 条）。</p>
        </div>
      `;
      openDialog("终端消息上限设置", formHtml, (fields) => {
        const val = parseInt(fields.get("max_logs"), 10);
        if (Number.isInteger(val) && val >= 10 && val <= 500) {
          maxTerminalLogs = val;
          try { localStorage.setItem("as_max_logs", String(val)); } catch {}
          termLimitBtn.textContent = `上限 ${val}`;
          termLimitBtn.title = `消息保留上限 ${val} 条，点击修改（达到上限后自动清理早期消息）`;
          trimTerminalLogs();
        } else {
          throw new Error("请输入 10 到 500 之间的整数");
        }
      }, { confirmLabel: "确定" });
    });
  }
  $("[data-hist]").addEventListener("click", (event) => {
    const picked = event.target.closest("[data-cmd]");
    if (!picked || input.disabled) return;
    input.value = picked.dataset.cmd;
    history.open = false;
    renderControls();
    input.focus();
  });
  addBtn.addEventListener("click", () => showServerDialog(null));
  $("[data-creds]").addEventListener("click", showCredentials);
  editBtn.addEventListener("click", () => showServerDialog(current));
  if (testConnBtn) {
    testConnBtn.addEventListener("click", () => {
      if (current) void testConnection(current.name);
    });
  }
  saveCredentialBtn.addEventListener("click", saveConnectedCredential);
  useOnceBtn.addEventListener("click", () => {
    const draft = sessionCredentials.get(current?.name);
    if (!draft) return;
    draft.offerSave = false;
    renderControls();
    input.focus();
  });
  $("[data-update-key]").addEventListener("click", updateHostKey);
  refreshBtn.addEventListener("click", refresh);

  /* ---------------- 主题切换 & MCP 服务接入弹窗 ---------------- */
  const themeToggleBtn = $("[data-theme-toggle]");
  const mcpBtn = $("[data-mcp-btn]");

  function applyDesktopTheme(dark, persist = false) {
    document.documentElement.classList.toggle("theme-dark", !!dark);
    document.body.classList.toggle("theme-dark", !!dark);
    if (themeToggleBtn) {
      themeToggleBtn.innerHTML = dark ? icon("sun") : icon("moon");
      themeToggleBtn.title = dark ? "切换为浅色主题" : "切换为深色主题";
    }
    if (persist) {
      const mode = dark ? "dark" : "light";
      try { localStorage.setItem("as_desktop_theme", mode); } catch {}
      DESKTOP?.setTheme?.(mode)?.catch?.(() => {});
    }
  }

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener("click", () => {
      applyDesktopTheme(!isCurrentlyDark(), true);
    });
  }

  let removeNativeThemeListener = null;
  if (DESKTOP && typeof DESKTOP.onNativeThemeChange === "function") {
    removeNativeThemeListener = DESKTOP.onNativeThemeChange((payload) => {
      const saved = (() => {
        try { return localStorage.getItem("as_desktop_theme"); } catch { return null; }
      })();
      if (!saved && payload && typeof payload.isDark === "boolean") {
        applyDesktopTheme(payload.isDark, false);
      }
    });
  }

  async function showMcpDialog() {
    try {
      const info = await request("/api/mcp/info");
      const stdioPath = DESKTOP?.mcpStdioPath || "D:\\Mygit\\agy-ssh-desktop\\mcp-server.mjs";

      const buildSnippets = (cfg) => {
        const stdioJson = JSON.stringify({
          mcpServers: {
            "agy-ssh": {
              command: "node",
              args: [stdioPath],
            },
          },
        }, null, 2);

        const httpEntry = cfg.requireAuth
          ? {
              type: "http",
              url: cfg.mcpHttpUrl,
              headers: { Authorization: `Bearer ${cfg.mcpToken}` },
            }
          : {
              type: "http",
              url: cfg.mcpHttpUrl,
            };
        const httpJson = JSON.stringify({ mcpServers: { "agy-ssh": httpEntry } }, null, 2);
        const claudeCli = cfg.requireAuth
          ? `claude mcp add --transport http agy-ssh ${cfg.mcpHttpUrl} --header "Authorization: Bearer ${cfg.mcpToken}"`
          : `claude mcp add --transport http agy-ssh ${cfg.mcpHttpUrl}`;
        const sseUrlDisplay = cfg.requireAuth
          ? `${cfg.mcpSseUrl}?token=${cfg.mcpToken}`
          : cfg.mcpSseUrl;
        return { stdioJson, httpJson, claudeCli, sseUrlDisplay };
      };

      const renderMcpModal = (cfg) => {
        const { stdioJson, httpJson, claudeCli, sseUrlDisplay } = buildSnippets(cfg);
        const bodyHtml = `
          <div class="as-mcp-modal">
            <div class="as-mcp-summary">
              <div class="as-mcp-summary-left">
                <span class="as-mcp-dot"></span>
                <span>MCP 服务运行中 · 已暴露 ${esc(cfg.toolsCount ?? 12)} 个 SSH 工具</span>
              </div>
              <div class="as-mcp-meta-tags">
                <span class="as-mcp-tag">127.0.0.1:${esc(cfg.port)}</span>
                <span class="as-mcp-tag">HTTP 会话 ${esc(cfg.activeHttpSessions ?? 0)}</span>
                <span class="as-mcp-tag">SSE 连接 ${esc(cfg.activeSseClients ?? 0)}</span>
              </div>
            </div>

            <div class="as-mcp-card">
              <div class="as-mcp-card-head">
                <span class="as-mcp-card-title">方式一：Stdio MCP <span class="as-mcp-badge">通用推荐</span></span>
                <button class="as-btn as-xs as-primary" type="button" data-copy-mcp="stdio">${icon("copy")}复制 JSON 配置</button>
              </div>
              <p class="as-mcp-desc">适配 Claude Code、Codex、Cursor、Antigravity、Windsurf、Cline、Zed 等所有本地 Agent。桌面端运行时实时共享持久会话并在终端同步输出；桌面端关闭时自动无感降级到本地无头后端。</p>
              <pre class="as-mcp-pre" data-mcp-pre="stdio">${esc(stdioJson)}</pre>
            </div>

            <div class="as-mcp-card">
              <div class="as-mcp-card-head">
                <span class="as-mcp-card-title">方式二：Streamable HTTP MCP <span class="as-mcp-badge">2025 标准</span></span>
                <div class="as-actions">
                  <button class="as-btn as-xs" type="button" data-copy-mcp="http-url">${icon("copy")}复制地址</button>
                  <button class="as-btn as-xs" type="button" data-copy-mcp="claude-cli">${icon("copy")}复制 Claude CLI</button>
                  <button class="as-btn as-xs as-primary" type="button" data-copy-mcp="http-json">${icon("copy")}复制 JSON</button>
                </div>
              </div>
              <p class="as-mcp-desc">直接暴露在本机回环端口，供支持 Streamable HTTP 的 Agent、SDK（OpenAI Agents / LangChain / MCP SDK）或脚本零启动延迟调用。</p>
              <div class="as-mcp-endpoint-row">
                <code>${esc(cfg.mcpHttpUrl)}</code>
              </div>
              <pre class="as-mcp-pre" data-mcp-pre="http-json">${esc(httpJson)}</pre>
            </div>

            <div class="as-mcp-card">
              <div class="as-mcp-card-head">
                <span class="as-mcp-card-title">方式三：Legacy HTTP+SSE MCP <span class="as-mcp-badge">兼容旧客户端</span></span>
                <button class="as-btn as-xs" type="button" data-copy-mcp="sse-url">${icon("copy")}复制 SSE 地址</button>
              </div>
              <p class="as-mcp-desc">兼容 Dify、n8n 及早期 SSE 协议 MCP 客户端。</p>
              <div class="as-mcp-endpoint-row">
                <code>${esc(sseUrlDisplay)}</code>
              </div>
            </div>

            <div class="as-mcp-card">
              <div class="as-mcp-auth-row">
                <label class="as-mcp-switch">
                  <input type="checkbox" data-mcp-require-auth ${cfg.requireAuth ? "checked" : ""}>
                  <span>强制 HTTP/SSE 请求校验 Bearer Token（浏览器跨域请求始终强制校验）</span>
                </label>
                <div class="as-actions">
                  <button class="as-btn as-xs" type="button" data-copy-mcp="token">${icon("copy")}复制 Token</button>
                  <button class="as-btn as-xs as-quiet" type="button" data-mcp-rotate>${icon("refresh")}轮换 Token</button>
                </div>
              </div>
              <div class="as-mcp-endpoint-row">
                <code>${esc(cfg.mcpToken || "")}</code>
              </div>
            </div>
          </div>`;

        openDialog("MCP 服务接入配置", bodyHtml, null, {
          wide: true,
          hideFooter: true,
          headActions: [
            { iconName: "refresh", title: "刷新状态", onClick: () => { void showMcpDialog(); } },
            { iconName: "close", title: "关闭", onClick: () => dlg.close() },
          ],
        });

        const copyMap = {
          stdio: { text: stdioJson, label: "Stdio MCP 配置" },
          "http-url": { text: cfg.mcpHttpUrl, label: "Streamable HTTP 地址" },
          "http-json": { text: httpJson, label: "HTTP MCP JSON 配置" },
          "claude-cli": { text: claudeCli, label: "Claude CLI 命令" },
          "sse-url": { text: sseUrlDisplay, label: "SSE 地址" },
          token: { text: cfg.mcpToken || "", label: "MCP Bearer Token" },
        };

        dlgBody.querySelectorAll("[data-copy-mcp]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const item = copyMap[btn.dataset.copyMcp];
            if (!item) return;
            try {
              await copyTextReliable(item.text);
              showToast(`已复制 ${item.label}`, "ok", 1800);
            } catch {
              showToast("复制失败", "error", 2200);
            }
          });
        });

        const authCheckbox = dlgBody.querySelector("[data-mcp-require-auth]");
        if (authCheckbox) {
          authCheckbox.addEventListener("change", async () => {
            try {
              const updated = await request("/api/mcp/settings", {
                method: "POST",
                body: { requireAuth: !!authCheckbox.checked },
              });
              showToast(updated.requireAuth ? "已开启 MCP Bearer Token 强制校验" : "已切换为本机免密直连模式", "ok", 2200);
              renderMcpModal(updated);
            } catch (err) {
              showToast(`更新失败: ${err.message}`, "error", 3000);
            }
          });
        }

        const rotateBtn = dlgBody.querySelector("[data-mcp-rotate]");
        if (rotateBtn) {
          rotateBtn.addEventListener("click", async () => {
            try {
              const updated = await request("/api/mcp/settings", {
                method: "POST",
                body: { rotateToken: true },
              });
              showToast("已轮换 MCP Bearer Token", "ok", 2200);
              renderMcpModal(updated);
            } catch (err) {
              showToast(`轮换失败: ${err.message}`, "error", 3000);
            }
          });
        }
      };

      renderMcpModal(info);
    } catch (err) {
      showToast(`获取 MCP 状态失败: ${err.message}`, "error", 3200);
    }
  }

  if (mcpBtn) {
    mcpBtn.addEventListener("click", () => { void showMcpDialog(); });
  }

  panel.addEventListener("click", (event) => {
    if (!history.contains(event.target)) history.open = false;
  });
  panel.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !history.open) return;
    event.preventDefault();
    history.open = false;
    history.querySelector("summary").focus();
  });

  function startLogPolling() {
    if (panelDisposed || document.hidden || !panel.open || logPollTimer !== null) return;
    let pollTick = 0;
    logPollTimer = setInterval(() => {
      syncTerminalLogs();
      if (++pollTick % 3 === 0) void loadSessionsList();
    }, 1200);
  }
  function stopLogPolling() {
    if (logPollTimer !== null) clearInterval(logPollTimer);
    logPollTimer = null;
  }

  function open() {
    if (panelDisposed) return;
    if (!panel.open) panel.setAttribute("open", "");
    renderCurrent();
    refresh();
    const hasExistingSessionContent = typeof current !== "undefined" && current &&
      typeof lastSyncServer !== "undefined" && lastSyncServer === current.name &&
      typeof lastSyncSession !== "undefined" && lastSyncSession === (typeof activeSessionId === "string" ? activeSessionId : "") &&
      typeof renderedLogIds !== "undefined" && (renderedLogIds.size > 0 || !!out?.querySelector?.(".as-log-entry"));
    syncTerminalLogs(!hasExistingSessionContent);
    startLogPolling();
  }
  window.__agy_ssh_open = open;

  function handleVisibilityChange() {
    if (panelDisposed) return;
    if (document.hidden) {
      stopLogPolling();
      return;
    }
    if (panel.open) {
      void syncTerminalLogs();
      startLogPolling();
    }
  }
  document.addEventListener("visibilitychange", handleVisibilityChange);

  window.__agy_ssh_cleanup = () => {
    panelDisposed = true;
    previewRequestGeneration++;
    releasePreviewObjectUrl();
    cancelPendingUiFrames();
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    if (typeof removeNativeThemeListener === "function") {
      try { removeNativeThemeListener(); } catch {}
    }
    try { stopLogPolling(); } catch (e) {}
  };
  window.__agy_ssh_ver = PANEL_VERSION;

  // 独立 Electron 桌面端启动即进入主界面
  open();

  return "mounted";
})();
