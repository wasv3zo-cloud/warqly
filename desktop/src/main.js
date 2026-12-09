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
const { app, BrowserWindow, ipcMain, shell, dialog, session } = require("electron");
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
const config = { desktop: true, apiUrl: "", version: app.getVersion() };

// One window only: a second launch focuses the existing one.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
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

  mainWindow.once("ready-to-show", () => mainWindow.show());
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
    config.apiUrl = `http://127.0.0.1:${apiPort}`;
    startApi(apiPort, uiUrl);
    await waitForHealth(`${config.apiUrl}/health`, 60_000);
    createWindow(uiUrl);
  } catch (err) {
    dialog.showErrorBox("ورقة", `تعذّر تشغيل التطبيق:\n${err.message}`);
    app.quit();
  } finally {
    splash.destroy();
  }
});

app.on("before-quit", () => {
  app.isQuitting = true;
  if (apiProcess) apiProcess.kill();
});

app.on("window-all-closed", () => app.quit());
