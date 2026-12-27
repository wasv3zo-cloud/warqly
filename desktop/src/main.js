/**
 * Warqly desktop — Electron main process.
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
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { freePort, startStaticServer, waitForHealth } = require("./server");

const DEV = !app.isPackaged;
const RES = DEV ? path.join(__dirname, "..", "..") : process.resourcesPath;

/** Where each bundled part lives: inside the installer, or in the repo during development. */
const paths = {
  web: DEV ? path.join(RES, "web", "out") : path.join(RES, "web"),
  api: path.join(RES, "api"),
  // Windows Python + Tesseract + Ghostscript, kept outside the repository.
  runtime: DEV ? path.join(__dirname, "..", "runtime") : path.join(RES, "runtime"),
};
const WIN = process.platform === "win32";
const ICON = path.join(__dirname, "..", "build", WIN ? "icon.ico" : "icon/512.png");  // only Windows reads .ico

let apiProcess = null;
let mainWindow = null;
let uiBase = "";
let tray = null;
let radial = null;
let pendingFiles = []; // files dropped on "Sign", picked up by the page once it loads
const config = { desktop: true, apiUrl: "", version: app.getVersion() };

// Offline means offline: Chromium's own background traffic (spell-check dictionaries, component
// updates) finds no address either. Links the user clicks open in their browser, unaffected.
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND, EXCLUDE 127.0.0.1");
app.commandLine.appendSwitch("no-proxy-server");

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

const dataDir = () => path.join(app.getPath("userData"), "data");
function clearData() {
  try {
    fs.rmSync(dataDir(), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch { /* a helper program still holds a file: the next start clears it */ }
}

function startApi(port, uiOrigin, key) {
  // Everything here is temporary. It goes when the app quits (see will-quit), and the engine deletes it when
  // the app crashes; this clears what neither could. Each run has its own folder, so an engine still
  // cleaning up after a crash can't touch the files of the next run.
  clearData();
  const run = path.join(dataDir(), crypto.randomBytes(4).toString("hex"));
  const temp = path.join(run, "tmp");  // the tools' own work files too, so they go with the rest
  fs.mkdirSync(temp, { recursive: true });

  const env = {
    ...process.env,
    ...runtimeEnv(),
    PORT: String(port),
    DATA_DIR: run,
    TEMP: temp, TMP: temp, TMPDIR: temp,
    CORS_ORIGINS: uiOrigin,
    ACCESS_KEY: key,
    MAX_MB: "500",
    RETENTION_MINUTES: "14",  // the engine looks once a minute, so nothing gets older than 15
    WORKERS: "2",
    PYTHONUNBUFFERED: "1",
  };

  const bundled = path.join(paths.runtime, "python.exe");
  const command = WIN && fs.existsSync(bundled)
    ? bundled
    : process.env.WARQLY_PYTHON || (WIN ? "python" : "python3");
  const args = ["desktop_entry.py"];

  // stdin stays open: when this app exits, the API sees EOF and stops itself.
  apiProcess = spawn(command, args, { cwd: paths.api, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const log = fs.createWriteStream(path.join(app.getPath("userData"), "api.log"), { flags: "w" });
  apiProcess.stdout.pipe(log);
  apiProcess.stderr.pipe(log);
  apiProcess.on("exit", (code) => {
    apiProcess = null;
    if (code && mainWindow && !app.isQuitting) {
      dialog.showErrorBox("ورقلي", "توقف محرّك المعالجة بشكل غير متوقع. أعد تشغيل التطبيق.");
    }
  });
}

/**
 * The main window: made when first needed, let go some minutes after it was closed.
 * Returns when its page is drawn; the caller shows it.
 */
function createWindow(slug) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    title: "ورقلي",
    icon: ICON,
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
  const originOf = (url) => { try { return new URL(url).origin; } catch { return ""; } };
  const origin = originOf(uiBase);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && originOf(url) !== origin) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (originOf(url) !== origin) {
      event.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });

  // Closing keeps Warqly in the tray; "خروج" in the tray menu really quits.
  // The hidden page keeps its work for a while, then its memory goes back to the system.
  let letGo;
  mainWindow.on("close", (e) => {
    if (app.isQuitting) return;
    e.preventDefault();
    mainWindow.hide();
    clearTimeout(letGo);
    const after = Number(process.env.WARQLY_KEEP_MS) || 5 * 60_000;
    const free = async () => {
      const busy = await mainWindow?.webContents.executeJavaScript('!!document.querySelector("[aria-busy=true]")').catch(() => false);
      if (!mainWindow || mainWindow.isVisible()) return;
      if (busy) letGo = setTimeout(free, after);  // still converting a file
      else mainWindow.destroy();
    };
    letGo = setTimeout(free, after);
  });
  mainWindow.on("show", () => clearTimeout(letGo));
  mainWindow.on("closed", () => { clearTimeout(letGo); mainWindow = null; });
  mainWindow.loadURL(`${uiBase}/ar/${slug ? `${slug}/` : ""}`);
  return new Promise((resolve) => {
    mainWindow.once("ready-to-show", resolve);
    setTimeout(resolve, 8000);  // a page that never says it is ready is shown all the same
  });
}

/** The start screen; its page draws the logo and a progress bar (see splash.html). */
function showLoading() {
  const splash = new BrowserWindow({
    width: 380, height: 340, frame: false, transparent: true, resizable: false, hasShadow: false, show: false,
    alwaysOnTop: true, skipTaskbar: false, title: "ورقلي", icon: ICON,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  splash.loadFile(path.join(__dirname, "splash.html"));
  splash.once("ready-to-show", () => { if (!splash.isDestroyed()) splash.show(); });
  const tell = (code) => (splash.isDestroyed() ? Promise.resolve() : splash.webContents.executeJavaScript(code).catch(() => {}));
  const within = (ms, job) => Promise.race([job, new Promise((r) => setTimeout(r, ms))]);  // never hold the app up
  return {
    step: (fraction, words) => tell(`step(${fraction}, ${JSON.stringify(words)})`),
    /** Fills the bar, lets `reveal` show what comes next underneath, then fades away. */
    async leave(reveal) {
      await within(900, tell("full()"));
      reveal?.();
      if (!splash.isDestroyed()) splash.moveTop();
      await within(700, tell("bye()"));
      if (!splash.isDestroyed()) splash.destroy();
    },
    destroy: () => { if (!splash.isDestroyed()) splash.destroy(); },
  };
}

// ------------------------------------------------------------ tray menu --

// Quick-menu services: `label`/`sub` show on the outer ring, `doing` while it runs, `ext` is
// what it accepts. `open` tools need the user (placing a signature, a password, page choices),
// so they open in the main window with the files loaded instead of running straight away.
const PDF = [".pdf"], DOC = [".doc", ".docx"], PPT = [".ppt", ".pptx"], XLS = [".xls", ".xlsx"];
const SERVICES = {
  merge: { slug: "merge-pdf", label: "دمج", doing: "الدمج", ext: PDF },
  compress: { slug: "compress-pdf", label: "ضغط", doing: "الضغط", ext: PDF },
  split: { slug: "split-pdf", label: "تقسيم", ext: PDF, open: true },
  rotate: { slug: "rotate-pdf", label: "تدوير", ext: PDF, open: true },
  sign: { slug: "sign-pdf", label: "توقيع", ext: PDF, open: true },
  protect: { slug: "protect-pdf", label: "حماية", ext: PDF, open: true },
  ocr: { slug: "ocr-pdf", label: "OCR", sub: "نص قابل للبحث", doing: "التعرّف على النص", ext: PDF },
  jpg: { slug: "pdf-to-jpg", label: "إلى صور", doing: "التحويل إلى صور", ext: PDF },
  pdf2word: { slug: "pdf-to-word", label: "PDF", sub: "إلى Word", doing: "التحويل إلى Word", ext: PDF },
  word2pdf: { slug: "office-to-pdf", label: "Word", sub: "إلى PDF", doing: "التحويل إلى PDF", ext: DOC },
  pdf2ppt: { slug: "pdf-to-pptx", label: "PDF", sub: "إلى PowerPoint", doing: "التحويل إلى PowerPoint", ext: PDF },
  ppt2pdf: { slug: "office-to-pdf", label: "PowerPoint", sub: "إلى PDF", doing: "التحويل إلى PDF", ext: PPT },
  pdf2xls: { slug: "pdf-to-excel", label: "PDF", sub: "إلى Excel", doing: "التحويل إلى Excel", ext: PDF },
  xls2pdf: { slug: "office-to-pdf", label: "Excel", sub: "إلى PDF", doing: "التحويل إلى PDF", ext: XLS },
};
const CATS = [
  { key: "pdf", label: "PDF", badge: "PDF", color: "#C8372D", services: ["merge", "compress", "split", "rotate", "sign", "protect", "ocr", "jpg"] },
  { key: "word", label: "Word", badge: "W", color: "#2B579A", services: ["pdf2word", "word2pdf"] },
  { key: "ppt", label: "PowerPoint", badge: "P", color: "#C43E1C", services: ["pdf2ppt", "ppt2pdf"] },
  { key: "excel", label: "Excel", badge: "X", color: "#1D6F42", services: ["pdf2xls", "xls2pdf"] },
];
const ALIAS = { word: "pdf2word" };  // right-click entries written by 1.5.x installers
const extOf = (f) => path.extname(f).toLowerCase();

/** The menu model: every service, or (opened on files) only those that accept all of them. */
function menuFor(files) {
  const pick = (fits) => CATS.map((c) => ({ ...c, services: c.services.filter(fits).map((key) => ({ key, ...SERVICES[key] })) }))
    .filter((c) => c.services.length);
  const accepts = (key, f) => SERVICES[key].ext.includes(extOf(f));
  // A mixed selection (PDF and Word together) that no service takes whole: offer what fits any
  // of them; the chosen service then works on the files it accepts.
  let cats = pick((key) => files.every((f) => accepts(key, f)));
  if (!cats.length) cats = pick((key) => files.some((f) => accepts(key, f)));
  return { cats, files: files.length };
}
let menuFiles = [];  // files the menu was opened on from Explorer

function showMain(slug) {
  if (!uiBase) return;  // still starting up
  if (!mainWindow) return createWindow(slug).then(() => mainWindow?.show());
  if (slug) mainWindow.loadURL(`${uiBase}/ar/${slug}/`);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function radialState(state, text = "") {
  if (radial && !radial.isDestroyed()) radial.webContents.send("radial:state", { state, text });
}

/**
 * Opens or closes the quick menu: next to the tray icon, or centred on the pointer (keyboard
 * shortcut, desktop right-click). Opened on files from Explorer, it offers only what fits them.
 */
function toggleRadial(atPointer = false, files = []) {
  if (radial.isVisible() && !files.length) return radial.hide();
  menuFiles = files;
  radial.webContents.send("radial:menu", menuFor(files));
  placeRadial(atPointer);
  radialState("idle");
  radial.show();
  radial.focus();
}

/**
 * Places the 460×460 menu beside the tray icon, on the side away from the taskbar,
 * whichever screen edge the taskbar is on, and always inside that screen's work area.
 * Windows 11 can hide the icon in the overflow area, where its bounds read as empty:
 * the menu then opens at the pointer instead.
 */
function placeRadial(atPointer = false) {
  const size = 460, gap = 8;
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
    ? `انقر أيقونة ورقلي بجانب الساعة، أو اضغط ${SHORTCUT_LABEL}، لفتح القائمة السريعة. إن لم تظهر الأيقونة فانقر السهم ^ ثم اسحبها إلى شريط المهام.`
    : "انقر أيقونة ورقلي بجانب الساعة لفتح القائمة السريعة. إن لم تظهر فانقر السهم ^ ثم اسحبها إلى شريط المهام.";
  tray.displayBalloon({ title: "ورقلي يعمل الآن", content, iconType: "info" });
}

/** Windows shutting down or signing out ends the app without `will-quit`. */
function onSessionEnd() {
  apiProcess?.kill();
  clearData();
}

function createTray() {
  radial = new BrowserWindow({
    width: 460, height: 460, frame: false, transparent: true, resizable: false, show: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, "radial-preload.js"), contextIsolation: true, sandbox: true },
  });
  radial.loadFile(path.join(__dirname, "radial.html"));
  radial.on("session-end", onSessionEnd);  // this window is always there
  // No hide on blur: starting a drag in Explorer takes the focus away before the file arrives.
  // The page closes itself after a few idle seconds instead (see radial.html).

  tray = new Tray(ICON);
  tray.setToolTip("ورقلي — انقر لفتح القائمة السريعة");
  tray.on("click", () => toggleRadial());
  // Another app may already own the shortcut; the menu then works from the tray icon only.
  const shortcutOk = globalShortcut.register(SHORTCUT, () => toggleRadial(true));
  const LOGIN = { args: ["--hidden"] }; // read and written with the same args, or Windows reports another entry
  const login = () => app.getLoginItemSettings(LOGIN).openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "فتح ورقلي", click: () => showMain() },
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
  try {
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
    // Never overwrite: "name.pdf" → "name (2).pdf" if it already exists.
    const dir = path.dirname(files[0]);
    const { name, ext } = path.parse(state.output_name);
    let dest = path.join(dir, name + ext);
    for (let n = 2; fs.existsSync(dest); n++) dest = path.join(dir, `${name} (${n})${ext}`);
    fs.writeFileSync(dest, bytes);
    return dest;
  } finally {
    fetch(`${api}/tasks/${task.id}`, { method: "DELETE" }).catch(() => {});
  }
}

/** Why a file failed, in a few words: the quick menu has room for little more. */
const REASONS = {
  encrypted: "محمي بكلمة مرور", wrongType: "تالف أو ليس من هذا النوع", noText: "لا نص فيه", tooLarge: "أكبر من الحد المسموح",
  tooManyPages: "صفحاته كثيرة", timeout: "استغرق وقتًا طويلًا", convertFailed: "تعذّر تحويله",
  toolUnavailable: "يحتاج Microsoft Office أو LibreOffice المجاني (libreoffice.org)",
};
const reason = (err) => REASONS[err.message] || (err.code ? "تعذّر الحفظ بجانبه" : "تعذّرت معالجته");

ipcMain.on("radial:close", () => radial.hide());
ipcMain.on("radial:open", (_e, tool) => { radial.hide(); showMain(SERVICES[tool]?.slug); });
ipcMain.on("radial:run", (_e, tool) => handleQuick(tool, menuFiles));
ipcMain.on("radial:home", () => { radial.hide(); showMain(); });
ipcMain.on("radial:drop", (_e, tool, files) => handleQuick(tool, files));

/** One quick action, from the tray menu or from Explorer's right-click menu. */
async function handleQuick(tool, files) {
  const quick = SERVICES[ALIAS[tool] || tool];
  if (!quick) return;
  files = files.filter((f) => quick.ext.includes(extOf(f)) && fs.existsSync(f));
  if (!files.length) return radialState("error", `هذا الملف لا يناسب «${[quick.label, quick.sub].filter(Boolean).join(" ")}»`);
  if (quick.open) {  // needs the user: open the tool with the files loaded
    pendingFiles = files.map((f) => ({ name: path.basename(f), bytes: fs.readFileSync(f) }));
    radial.hide();
    return showMain(quick.slug);
  }
  if (!radial.isVisible()) { placeRadial(); radial.showInactive(); }  // show progress above the tray
  radial.busy = true;
  const sorted = [...files].sort((a, b) => path.basename(a).localeCompare(path.basename(b), "ar", { numeric: true }));
  // Merging takes all the files at once; every other tool takes them one by one, and one bad file doesn't stop the rest.
  const jobs = quick.slug === "merge-pdf" ? [sorted] : sorted.map((f) => [f]);
  const made = [], failed = [];
  for (const [i, job] of jobs.entries()) {
    radialState("busy", `جارٍ ${quick.doing}…${jobs.length > 1 ? ` ${i + 1} من ${jobs.length}` : ""}`);
    try {
      made.push(await quickRun(quick.slug, job));
    } catch (err) {
      failed.push({ name: job.length === 1 ? path.basename(job[0]) : "", why: reason(err) });
      if (err.message === "toolUnavailable") break;  // the same for every file
    }
  }
  radial.busy = false;
  if (made.length) shell.showItemInFolder(made[0]);
  if (!failed.length) {
    radialState("done", made.length === 1 ? path.basename(made[0]) : `اكتملت الملفات كلها: ${made.length}`);
    return setTimeout(() => { if (!radial.busy) radial.hide(); }, 1400);
  }
  if (jobs.length === 1) return radialState("error", `تعذّر ${quick.doing}: ${failed[0].why}`);
  const shown = failed.slice(0, 2).map(({ name, why }) => `\u2068${name}\u2069: ${why}`);  // isolates: names can be English
  if (failed.length > 2) shown.push(`وملفات أخرى: ${failed.length - 2}`);
  radialState("error", [`اكتمل ${made.length} من ${jobs.length}`, ...shown].join("\n"));
}

/**
 * Explorer's right-click menu runs `Warqly.exe --quick menu <file>` once per selected file,
 * so files arriving within a short moment are gathered into one menu (one merge).
 * `menu` opens the quick menu at the pointer on those files; a tool name runs it directly.
 */
const incoming = { tool: null, files: [], timer: null };
function takeArgs(argv) {
  if (argv.includes("--open")) return showMain();
  if (argv.includes("--radial")) return toggleRadial(true);  // desktop right-click "فتح ورقلي"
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
    if (t === "menu") toggleRadial(true, [...new Set(f)].filter((x) => fs.existsSync(x)));
    else handleQuick(t, [...new Set(f)]);
  };
  incoming.timer = setTimeout(flush, 700);
}
ipcMain.handle("warqly:take-files", () => { const f = pendingFiles; pendingFiles = []; return f; });

const workflowsFile = () => path.join(app.getPath("userData"), "workflows.json");
ipcMain.handle("warqly:load-workflows", () => fs.promises.readFile(workflowsFile(), "utf8").catch(() => "[]"));
ipcMain.handle("warqly:save-workflows", async (_e, json) => {
  if (typeof json !== "string" || json.length > 1e6) throw new Error("bad workflows");
  await fs.promises.writeFile(`${workflowsFile()}.tmp`, json); // a full disk must not cost the user the old list
  await fs.promises.rename(`${workflowsFile()}.tmp`, workflowsFile());
});

ipcMain.on("warqly:config", (event) => {
  event.returnValue = config;
});

app.whenReady().then(async () => {
  // The switches above don't cover a computer that reaches the internet through a proxy.
  session.defaultSession.setSpellCheckerEnabled(false);  // or Chromium fetches a dictionary
  await session.defaultSession.setProxy({ mode: "direct" });
  // Downloads show the normal "Save as" dialog; automated tests can set a fixed folder.
  let saveDir = app.getPath("downloads");
  session.defaultSession.on("will-download", (_event, item) => {
    const name = item.getFilename(), ext = extOf(name).slice(1);
    if (process.env.WARQLY_DOWNLOAD_DIR) item.setSavePath(path.join(process.env.WARQLY_DOWNLOAD_DIR, name));
    else item.setSaveDialogOptions({  // or the title is the file's internal blob: address
      title: "حفظ الملف", defaultPath: path.join(saveDir, name), filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    item.once("done", (_e, state) => {
      if (state !== "completed") return;
      saveDir = path.dirname(item.getSavePath());
      // Made on this computer, not downloaded: without this Word opens it in Protected View.
      if (WIN) fs.rm(`${item.getSavePath()}:Zone.Identifier`, { force: true }, () => {});
    });
  });

  const quiet = process.argv.includes("--hidden");  // started with Windows: straight to the tray
  const splash = quiet ? null : showLoading();
  try {
    const [uiPort, apiPort] = await Promise.all([freePort(), freePort()]);
    uiBase = await startStaticServer(paths.web, uiPort);
    const key = crypto.randomBytes(24).toString("hex");  // part of the address: the engine refuses requests without it
    config.apiUrl = `http://127.0.0.1:${apiPort}/${key}`;
    startApi(apiPort, uiBase, key);
    splash?.step(0.3, "جارٍ تجهيز المحرّك…");
    // The window loads while the engine starts, and appears once both are ready.
    const wanted = !["--hidden", "--quick", "--radial"].some((a) => process.argv.includes(a));
    const page = wanted ? createWindow() : null;
    page?.then(() => splash?.step(0.55));
    await waitForHealth(`${config.apiUrl}/health`, 60_000);
    splash?.step(0.85, "جارٍ فتح الواجهة…");
    await page;
    await splash?.leave(() => { if (wanted) mainWindow?.show(); });
    createTray();
    radial.webContents.once("did-finish-load", () => takeArgs(process.argv));  // started from the right-click menu
  } catch (err) {
    splash?.destroy();
    dialog.showErrorBox("ورقلي", `تعذّر تشغيل التطبيق:\n${err.message}`);
    app.quit();
  }
});

app.on("before-quit", () => { app.isQuitting = true; });

// The engine stops first, then the copies of the user's files go; only then does the app end.
app.on("will-quit", (event) => {
  event.preventDefault();
  globalShortcut.unregisterAll();
  const end = () => { clearData(); app.exit(0); };
  if (!apiProcess) return end();
  apiProcess.once("exit", end);
  setTimeout(end, 4000);  // an engine that won't stop doesn't keep the app open
  apiProcess.kill();
});

// The tray keeps Warqly running when its window is closed.
app.on("window-all-closed", () => {});
