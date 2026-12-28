// The quick menu as Explorer's right-click entry drives it: `<app> --quick menu <file>`, once per
// selected file, while the app is running; then picking a service.
//   ELECTRON=<path to electron> xvfb-run node e2e/quick.cjs
const { _electron: electron } = require("playwright");
const { spawn, execSync } = require("node:child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("node:assert");

const work = fs.mkdtempSync(path.join(os.tmpdir(), "warqly-quick-"));
const file = (name, as) => { const to = path.join(work, as); fs.copyFileSync(path.join(__dirname, "files", name), to); return to; };
const args = [path.join(__dirname, "..", "desktop"), "--no-sandbox", `--user-data-dir=${path.join(work, ".profile")}`];
const again = (...extra) => spawn(process.env.ELECTRON, [...args, ...extra], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test) => { for (let i = 0; i < 150; i++) { const v = await test(); if (v) return v; await wait(200); } throw new Error(`timed out: ${what}`); };

(async () => {
  const app = await electron.launch({ executablePath: process.env.ELECTRON, args: [...args, "--hidden"], env: { ...process.env, WARQLY_KEEP_MS: "1500" } });
  const menu = await until("quick menu page", () => app.windows().find((w) => w.url().endsWith("radial.html")));
  const labels = (sel) => menu.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  const shown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith("radial.html")).isVisible());
  await wait(1000);

  // Two PDFs selected → one menu on both; every type can be made from a PDF.
  again("--quick", "menu", file("04.pdf", "عقد 1.pdf")); again("--quick", "menu", file("05.pdf", "عقد 2.pdf"));
  await until("menu on two files", async () => (await menu.locator("#count").textContent()) === "ملفان");
  assert.deepEqual(await labels(".cat"), ["PDF", "Word", "PowerPoint", "Excel"]);
  await menu.locator(".cat").first().dispatchEvent("click");
  await wait(600);
  await menu.locator('.svc[aria-label="دمج"]').dispatchEvent("click");
  await until("merged file beside the originals", () => fs.readdirSync(work).some((n) => /merged/.test(n)));
  console.log("ok   merge two selected files");
  await wait(2500);

  // A Word file → only Word → PDF is offered, and it works.
  again("--quick", "menu", file("office.docx", "خطاب.docx"));
  await until("menu on a Word file", async () => (await menu.locator("#count").textContent()) === "ملف واحد");
  assert.deepEqual(await labels(".cat"), ["Word"]);
  await wait(600);
  assert.deepEqual(await labels(".svc"), ["Word إلى PDF", "كل الأدوات…"]);
  await menu.locator(".svc").first().dispatchEvent("click");
  await until("PDF beside the Word file", () => fs.existsSync(path.join(work, "خطاب.pdf")));
  console.log("ok   Word file to PDF");
  await wait(2500);

  // Two photos, one from an iPhone → one clean PDF beside them.
  again("--quick", "menu", file("19.jpg", "ورقة 1.jpg")); again("--quick", "menu", file("18.heic", "ورقة 2.heic"));
  await until("menu on two photos", async () => (await menu.locator("#count").textContent()) === "ملفان");
  assert.deepEqual(await labels(".cat"), ["صور"]);
  await wait(600);
  assert.deepEqual(await labels(".svc"), ["إلى PDF", "تنظيف الورقة إلى PDF", "كل الأدوات…"]);
  await menu.locator(".svc").nth(1).dispatchEvent("click");
  await until("one PDF of the photos", () => fs.readdirSync(work).some((n) => n === "images.pdf"));
  console.log("ok   two photos cleaned into one PDF");
  await wait(2500);

  // Five PDFs, one locked and one broken → the three good ones are made, and the menu says why the others failed.
  const five = [file("04.pdf", "خصم 50%.pdf"), file("05.pdf", "عقد 3.pdf"), file("10.pdf", "مقفل.pdf"), file("04.pdf", "عقد 4.pdf"), path.join(work, "تالف.pdf")];
  fs.writeFileSync(five[4], "%PDF-1.7\nnothing here");
  for (const f of five) again("--quick", "menu", f);
  await until("menu on five files", async () => /5/.test(await menu.locator("#count").textContent()));
  await menu.locator(".cat").nth(1).dispatchEvent("click");
  await wait(600);
  await menu.locator('.svc[aria-label="PDF إلى Word"]').dispatchEvent("click");
  await until("a report on five files", async () => /^اكتمل 3 من 5/.test(await menu.locator("#msg").textContent()));
  const report = await menu.locator("#msg").textContent();
  assert.match(report, /مقفل\u2069\.pdf\u2069: محمي بكلمة مرور/);
  assert.match(report, /تالف\u2069\.pdf\u2069: /);
  for (const n of ["خصم 50%.docx", "عقد 3.docx", "عقد 4.docx"]) assert.ok(fs.existsSync(path.join(work, n)), n);
  if (process.env.SHOT) await menu.screenshot({ path: process.env.SHOT, omitBackground: true });
  console.log("ok   five files one by one, with a reason for each that failed");
  await wait(1000);

  // Opened on nothing (desktop right-click) → everything.
  await menu.keyboard.press("Escape");
  await until("closed by Escape", async () => !(await shown()));
  again("--radial");
  await until("full menu", async () => (await shown()) && (await menu.locator("#count").textContent()) === "");
  await menu.locator(".cat").first().dispatchEvent("click");
  await wait(600);
  assert.deepEqual(await labels(".svc"), ["دمج", "ضغط", "تقسيم", "توقيع", "OCR نص قابل للبحث", "إلى صور", "كل الأدوات…"]);

  // A quick move outwards across a neighbouring type doesn't switch to it; resting on it does. The words stay level.
  const on = () => menu.locator(".cat.on").getAttribute("aria-label");
  const at = (r, deg) => [230 + r * Math.cos(deg * Math.PI / 180), 230 + r * Math.sin(deg * Math.PI / 180)];
  await menu.mouse.move(...at(60, -90)); await menu.mouse.move(...at(75, -60), { steps: 3 });
  await menu.mouse.move(...at(105, -35), { steps: 3 }); await menu.mouse.move(...at(150, -30), { steps: 2 });
  await wait(500);
  assert.equal(await on(), "PDF");
  await menu.mouse.move(...at(90, 0), { steps: 3 }); await wait(500);
  assert.equal(await on(), "Word");
  assert.equal(await menu.locator(".svc").first().evaluate((e) => getComputedStyle(e).transform), "none");
  await menu.mouse.click(8, 8);  // an empty corner of its window
  await until("closed by a click outside", async () => !(await shown()));
  console.log("ok   six services and the rest; aiming across a type; closing");

  // "Sign" on a file opens the main window with the file loaded.
  again("--quick", "menu", file("04.pdf", "للتوقيع.pdf"));
  await until("menu on one file", async () => (await menu.locator("#count").textContent()) === "ملف واحد");
  await wait(600);  // its services are already open
  assert.deepEqual(await labels(".svc"), ["ضغط", "تقسيم", "توقيع", "OCR نص قابل للبحث", "إلى صور", "حماية", "كل الأدوات…"]);
  await menu.locator('.svc[aria-label="توقيع"]').dispatchEvent("click");
  const mainPage = () => app.windows().find((w) => w.url().startsWith("http"));
  const main = await until("main window, made only now", mainPage);
  await until("signing page", () => main.url().includes("sign-pdf"));
  await main.locator("[data-run]").waitFor();
  console.log("ok   sign opens with the file loaded");

  // "All tools…" opens the home page, which says what can be done with that file.
  again("--quick", "menu", file("04.pdf", "للاختيار.pdf"));
  await wait(2000);
  await menu.locator('.svc[aria-label="كل الأدوات…"]').dispatchEvent("click");
  await main.locator("[data-sentence]").waitFor();
  assert.match(await main.locator("[data-sentence] h1").innerText(), /للاختيار/);
  assert.ok((await main.getByLabel("ماذا تريد أن تفعل").locator("option").allInnerTexts()).includes("دوّر صفحات"));
  if (process.env.SHOTS) await main.screenshot({ path: path.join(process.env.SHOTS, "all.png") });
  console.log("ok   all tools, with the file loaded");

  // Closed, the window gives its memory back; opening it again works.
  const count = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  const before = await count();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith("http")).close());
  await until("closed window let go", async () => (await count()) === before - 1);
  again("--open");
  await until("window back", mainPage);
  console.log("ok   closed window is let go and comes back");

  // Quitting in the middle of a job leaves no copy of the user's files, and no engine running.
  const data = path.join(work, ".profile", "data");
  const files = () => (fs.existsSync(data) ? fs.readdirSync(data, { recursive: true }).filter((n) => /\.(pdf|jpg|db)$/.test(n)) : []);
  await wait(1500);
  again("--quick", "ocr", file("07.pdf", "ممسوح.pdf"));
  await until("a job under way", () => files().filter((n) => n.includes(`${path.sep}tmp${path.sep}`)).length);
  const own = app.process();
  const engine = Number(execSync(`pgrep -P ${own.pid} -f desktop_entry`).toString());
  await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 0); });
  await until("app gone", () => own.exitCode !== null);
  assert.deepEqual(files(), []);
  assert.throws(() => process.kill(engine, 0));
  console.log("ok   quitting mid-job leaves nothing behind");

  // The same when the app is killed (Task Manager, a crash): the engine cleans up by itself.
  const crash = await electron.launch({ executablePath: process.env.ELECTRON, args: [...args, "--hidden"] });
  await until("menu after a restart", () => crash.windows().find((w) => w.url().endsWith("radial.html")));
  await wait(1500);
  again("--quick", "ocr", file("07.pdf", "ممسوح 2.pdf"));
  await until("a second job under way", () => files().filter((n) => n.includes(`${path.sep}tmp${path.sep}`)).length);
  const engine2 = Number(execSync(`pgrep -P ${crash.process().pid} -f desktop_entry`).toString());
  crash.process().kill("SIGKILL");
  await until("engine gone after the crash", () => { try { process.kill(engine2, 0); return false; } catch { return true; } });
  assert.deepEqual(files(), []);
  console.log("ok   a killed app leaves nothing behind either");
  process.exit(0);
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
