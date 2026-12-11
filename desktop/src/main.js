/**
 * Waraqa desktop — Electron main process.
 *
 * Start-up sequence:
 *   1. pick two free local ports;
 *   2. serve the pre-built website (web/out) from 127.0.0.1;
 *   3. start the bundled Python API with tool paths (Tesseract, Ghostscript) in its env;
 *   4. wait until the API answers /health, then show the window.
 *
 * Everything listens on 127.0.0.1 only, so nothing is reachable from the network
 * and no file ever leaves the computer.
 */
const { app, BrowserWindow, ipcMain, shell, dialog, session, Tray, Menu, screen, Notification, globalShortcut } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { freePort, startStaticServer, waitForHealth } = require("./server");

const DEV = !app.isPackaged;
const RES = DEV ? path.join(__dirname, "..", "..") : process.resourcesPath;

/** Where each bundled part lives: inside the installer, or in the repo during development. */
const paths = {
  web: DEV ? path.join(RES, "web", "out") : path.join(RES, "web"),
  api: path.join(RES, "api"),
  // Windows Python + Tesseract + Ghostscript, assembled by tools/fetch_runtime.py.
  runtime: DEV ? path.join(__dirname, "..", "runtime") : path.join(RES, "runtime"),
};
const WIN = process.platform === "win32";

let apiProcess = null;
let mainWindow = null;
let uiBase = "";
let tray = null;
let radial = null;
let pendingFiles = []; // files dropped on "Sign", picked up by the page once it loads
const config = { desktop: true, apiUrl: "", version: app.getVersion() };

// One copy only. A second launch (e.g. from Explorer's right-click menu) hands its
// arguments to the running copy and exits at once, before touching any shared folder.
if (!app.requestSingleInstanceLock({ argv: process.argv })) {
  app.exit(0);
} else {
  app.on("second-instance", (_e, _argv, _cwd, data) => {
    const argv = data?.argv || _argv;  // Chromium may reorder _argv; data.argv is the original
    if (["--quick", "--open", "--radial"].some((a) => argv.includes(a))) takeArgs(argv);
    else showMain();
  });
}

/** Environment pointing the API at the bundled Python, Tesseract and Ghostscript (Windows). */
function runtimeEnv() {
  const rt = paths.runtime;
  if (!WIN || !fs.existsSync(path.join(rt, "python.exe"))) return {};
  const bin = path.join(rt, "Library", "bin");
  return {
    // Windows spells it "Path"; reuse the existing key so we don't end up with two.
    [Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") || "PATH"]:
      [rt, bin, process.env.PATH || process.env.Path || ""].join(path.delimiter),
    PYTHONNOUSERSITE: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONUTF8: "1",
    TESSERACT_PATH: path.join(bin, "tesseract.exe"),
    TESSDATA_PREFIX: path.join(rt, "tessdata"),
    GS_PATH: path.join(bin, "gswin64c.exe"),
  };
}

function startApi(port, uiOrigin) {
  const dataDir = path.join(app.getPath("userData"), "data");
  // Files are temporary: clear anything left over from the previous session.
  fs.rmSync(path.join(dataDir, "files"), { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });

  const env = {
    ...process.env,
    ...runtimeEnv(),
    PORT: String(port),
    DATA_DIR: dataDir,
    CORS_ORIGINS: uiOrigin,
    RETENTION_MINUTES: "15",
    WORKERS: "2",
    PYTHONUNBUFFERED: "1",
  };

  const bundled = path.join(paths.runtime, "python.exe");
  const command = WIN && fs.existsSync(bundled)
    ? bundled
    : process.env.WARAQA_PYTHON || (WIN ? "python" : "python3");
  const args = ["desktop_entry.py"];

  // stdin stays open: when this app exits, the API sees EOF and stops itself.
  apiProcess = spawn(command, args, { cwd: paths.api, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const log = fs.createWriteStream(path.join(app.getPath("userData"), "api.log"), { flags: "w" });
  apiProcess.stdout.pipe(log);
  apiProcess.stderr.pipe(log);
  apiProcess.on("exit", (code) => {
    apiProcess = null;
    if (code && mainWindow && !app.isQuitting) {
      dialog.showErrorBox("ورقة", "توقف محرّك المعالجة بشكل غير متوقع. أعد تشغيل التطبيق.");
    }
  });
}

function createWindow(uiUrl) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: "ورقة",
    icon: path.join(__dirname, "..", "build", "icon.ico"),
    backgroundColor: "#f8fafc",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  mainWindow.setMenu(null);

  // Stay inside the app; real web links (e.g. libreoffice.org) open in the browser.
  const origin = new URL(uiUrl).origin;
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && !url.startsWith(origin)) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(origin)) {
      event.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.once("ready-to-show", () => { if (!["--hidden", "--quick", "--radial"].some((a) => process.argv.includes(a))) mainWindow.show(); });
  // Closing keeps Waraqa in the tray; "خروج" in the tray menu really quits.
  mainWindow.on("close", (e) => { if (!app.isQuitting) { e.preventDefault(); mainWindow.hide(); } });
  mainWindow.on("closed", () => (mainWindow = null));
  mainWindow.loadURL(`${uiUrl}/ar/`);
}

function showLoading() {
  const splash = new BrowserWindow({ width: 360, height: 220, frame: false, resizable: false, backgroundColor: "#ffffff" });
  const html = `<!doctype html><meta charset="utf-8"><body dir="rtl" style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Segoe UI,Tahoma,sans-serif;color:#0f172a">
    <div style="width:56px;height:56px;border-radius:14px;background:#e11d48;color:#fff;font-size:32px;display:flex;align-items:center;justify-content:center">و</div>
    <p style="margin-top:18px;font-size:18px;font-weight:700">ورقة</p><p style="color:#64748b;margin:0">جارٍ التشغيل…</p></body>`;
  splash.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return splash;
}

// ------------------------------------------------------------ tray menu --

const QUICK = {
  merge: { slug: "merge-pdf", label: "الدمج" },
  compress: { slug: "compress-pdf", label: "الضغط" },
  word: { slug: "pdf-to-word", label: "التحويل إلى Word" },
  sign: { slug: "sign-pdf", label: "التوقيع" },
};

function showMain(slug) {
  if (!mainWindow) return;
  if (slug) mainWindow.loadURL(`${uiBase}/ar/${slug}/`);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function radialState(state, text = "") {
  if (radial && !radial.isDestroyed()) radial.webContents.send("radial:state", { state, text });
}

/** Opens or closes the quick menu: next to the tray icon, or centred on the pointer (keyboard shortcut). */
function toggleRadial(atPointer = false) {
  if (radial.isVisible()) return radial.hide();
  placeRadial(atPointer);
  radialState("idle");
  radial.show();
  radial.focus();
}

/**
 * Places the 300×300 menu beside the tray icon, on the side away from the taskbar,
 * whichever screen edge the taskbar is on, and always inside that screen's work area.
 * Windows 11 can hide the icon in the overflow area, where its bounds read as empty:
 * the menu then opens at the pointer instead.
 */
function placeRadial(atPointer = false) {
  const size = 300, gap = 8;
  const b = tray.getBounds();
  const pointer = screen.getCursorScreenPoint();
  const fromPointer = atPointer || !b.width || !b.height;
  const cx = fromPointer ? pointer.x : b.x + b.width / 2;
  const cy = fromPointer ? pointer.y : b.y + b.height / 2;
  const area = screen.getDisplayNearestPoint({ x: Math.round(cx), y: Math.round(cy) }).workArea;
  let x = cx - size / 2, y = cy - size / 2;
  if (!fromPointer) {
    if (cy >= area.y + area.height) y = b.y - size - gap;            // taskbar at the bottom
    else if (cy <= area.y) y = b.y + b.height + gap;                 // taskbar at the top
    else if (cx <= area.x) x = b.x + b.width + gap;                  // taskbar on the left
    else if (cx >= area.x + area.width) x = b.x - size - gap;        // taskbar on the right
    else y = cy > area.y + area.height / 2 ? b.y - size - gap : b.y + b.height + gap;  // auto-hidden taskbar
  }
  const clamp = (v, lo, len) => Math.round(Math.min(Math.max(v, lo), lo + len - size));
  radial.setBounds({ x: clamp(x, area.x, area.width), y: clamp(y, area.y, area.height), width: size, height: size });
}

// Opens the quick menu at the pointer from anywhere, for when the tray icon is hidden.
const SHORTCUT = "CommandOrControl+Alt+W";
const SHORTCUT_LABEL = process.platform === "darwin" ? "⌘⌥W" : "Ctrl+Alt+W";

/** First launch only: tell the user how to reach the menu if Windows hides the tray icon. */
function firstRunHint(shortcutOk) {
  const marker = path.join(app.getPath("userData"), "first-run-done");
  if (fs.existsSync(marker)) return;
  try { fs.writeFileSync(marker, new Date().toISOString()); } catch { /* read-only profile: show it again next time */ }
  if (!WIN) return;
  const content = shortcutOk
    ? `انقر أيقونة ورقة بجانب الساعة، أو اضغط ${SHORTCUT_LABEL}، لفتح القائمة السريعة. إن لم تظهر الأيقونة فانقر السهم ^ ثم اسحبها إلى شريط المهام.`
    : "انقر أيقونة ورقة بجانب الساعة لفتح القائمة السريعة. إن لم تظهر فانقر السهم ^ ثم اسحبها إلى شريط المهام.";
  tray.displayBalloon({ title: "ورقة تعمل الآن", content, iconType: "info" });
}

function createTray() {
  radial = new BrowserWindow({
    width: 300, height: 300, frame: false, transparent: true, resizable: false, show: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, "radial-preload.js"), contextIsolation: true, sandbox: true },
  });
  radial.loadFile(path.join(__dirname, "radial.html"));
  // No hide on blur: starting a drag in Explorer takes the focus away before the file arrives.
  // The page closes itself after a few idle seconds instead (see radial.html).

  tray = new Tray(path.join(__dirname, "..", "build", "icon.ico"));
  tray.setToolTip("ورقة — انقر لفتح القائمة السريعة");
  tray.on("click", () => toggleRadial());
  // Another app may already own the shortcut; the menu then works from the tray icon only.
  const shortcutOk = globalShortcut.register(SHORTCUT, () => toggleRadial(true));
  const LOGIN = { args: ["--hidden"] }; // read and written with the same args, or Windows reports another entry
  const login = () => app.getLoginItemSettings(LOGIN).openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "فتح ورقة", click: () => showMain() },
    { label: shortcutOk ? `القائمة السريعة (${SHORTCUT_LABEL})` : "القائمة السريعة", click: () => toggleRadial(true) },
    { label: "التشغيل مع بدء ويندوز", type: "checkbox", checked: login(),
      click: (item) => app.setLoginItemSettings({ ...LOGIN, openAtLogin: item.checked }) },
    { type: "separator" },
    { label: "خروج", click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  firstRunHint(shortcutOk);
}

/** Runs a tool on the local engine and saves the result next to the first file. */
async function quickRun(slug, files) {
  const api = config.apiUrl;
  const json = async (res) => { if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || res.status); return res.json(); };
  const task = await json(await fetch(`${api}/tasks`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tool: slug }),
  }));
  const form = new FormData();
  for (const f of files) form.append("files", new Blob([fs.readFileSync(f)]), path.basename(f));
  await json(await fetch(`${api}/tasks/${task.id}/files`, { method: "POST", body: form }));
  await json(await fetch(`${api}/tasks/${task.id}/process`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  }));
  let state;
  for (;;) {
    state = await json(await fetch(`${api}/tasks/${task.id}`));
    if (state.status === "done" || state.status === "failed") break;
    await new Promise((r) => setTimeout(r, 400));
  }
  if (state.status === "failed") throw new Error(state.error || "failed");
  const bytes = Buffer.from(await (await fetch(`${api}/tasks/${task.id}/download`)).arrayBuffer());
  fetch(`${api}/tasks/${task.id}`, { method: "DELETE" }).catch(() => {});
  // Never overwrite: "name.pdf" → "name (2).pdf" if it already exists.
  const dir = path.dirname(files[0]);
  const { name, ext } = path.parse(state.output_name);
  let dest = path.join(dir, name + ext);
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(dir, `${name} (${n})${ext}`);
  fs.writeFileSync(dest, bytes);
  return dest;
}

ipcMain.on("radial:close", () => radial.hide());
ipcMain.on("radial:open", (_e, tool) => { radial.hide(); showMain(QUICK[tool]?.slug); });
ipcMain.on("radial:drop", (_e, tool, files) => handleQuick(tool, files));

/** One quick action, from the tray menu or from Explorer's right-click menu. */
async function handleQuick(tool, files) {
  const quick = QUICK[tool];
  files = files.filter((f) => f.toLowerCase().endsWith(".pdf") && fs.existsSync(f));
  if (!quick || !files.length) return;
  if (tool === "sign") {  // the signature needs placing by hand: open the tool with the file loaded
    pendingFiles = files.slice(0, 1).map((f) => ({ name: path.basename(f), bytes: fs.readFileSync(f) }));
    radial.hide();
    return showMain(quick.slug);
  }
  if (!radial.isVisible()) { placeRadial(); radial.showInactive(); }  // show progress above the tray
  radial.busy = true;
  radialState("busy", `جارٍ ${quick.label}…`);
  try {
    const sorted = [...files].sort((a, b) => path.basename(a).localeCompare(path.basename(b), "ar", { numeric: true }));
    const dest = await quickRun(quick.slug, sorted);
    radialState("done", path.basename(dest));
    shell.showItemInFolder(dest);
    setTimeout(() => { radial.busy = false; radial.hide(); }, 1400);
  } catch (err) {
    radial.busy = false;
    radialState("error", "تعذّرت المعالجة. افتح الأداة لمعرفة السبب.");
  }
}

/**
 * Explorer's right-click menu runs `Waraqa.exe --quick <tool> <file>` once per selected
 * file, so files arriving within a short moment are gathered into one action (one merge).
 */
const incoming = { tool: null, files: [], timer: null };
function takeArgs(argv) {
  if (argv.includes("--open")) return showMain();
  if (argv.includes("--radial")) return toggleRadial(true);  // desktop right-click "فتح ورقة"
  const i = argv.indexOf("--quick");
  if (i < 0) return;
  const tool = argv[i + 1];
  const files = argv.slice(i + 2).filter((a) => !a.startsWith("--"));
  if (incoming.tool && incoming.tool !== tool) return;  // shortcut: a second action while one gathers is dropped
  incoming.tool = tool;
  incoming.files.push(...files);
  clearTimeout(incoming.timer);
  const flush = () => {
    if (!radial) return (incoming.timer = setTimeout(flush, 500));  // still starting up
    const { tool: t, files: f } = incoming;
    Object.assign(incoming, { tool: null, files: [] });
    handleQuick(t, [...new Set(f)]);
  };
  incoming.timer = setTimeout(flush, 700);
}
ipcMain.handle("waraqa:take-files", () => { const f = pendingFiles; pendingFiles = []; return f; });

ipcMain.on("waraqa:config", (event) => {
  event.returnValue = config;
});

app.whenReady().then(async () => {
  // Downloads show the normal "Save as" dialog; automated tests can set a fixed folder.
  session.defaultSession.on("will-download", (_event, item) => {
    if (process.env.WARAQA_DOWNLOAD_DIR) item.setSavePath(path.join(process.env.WARAQA_DOWNLOAD_DIR, item.getFilename()));
  });

  const splash = showLoading();
  try {
    const [uiPort, apiPort] = await Promise.all([freePort(), freePort()]);
    const uiUrl = await startStaticServer(paths.web, uiPort);
    uiBase = uiUrl;
    config.apiUrl = `http://127.0.0.1:${apiPort}`;
    startApi(apiPort, uiUrl);
    await waitForHealth(`${config.apiUrl}/health`, 60_000);
    createWindow(uiUrl);
    createTray();
    radial.webContents.once("did-finish-load", () => takeArgs(process.argv));  // started from the right-click menu
  } catch (err) {
    dialog.showErrorBox("ورقة", `تعذّر تشغيل التطبيق:\n${err.message}`);
    app.quit();
  } finally {
    splash.destroy();
  }
});

app.on("will-quit", () => globalShortcut.unregisterAll());

app.on("before-quit", () => {
  app.isQuitting = true;
  if (apiProcess) apiProcess.kill();
});

// The tray keeps Waraqa running when its window is closed.
app.on("window-all-closed", () => {});
