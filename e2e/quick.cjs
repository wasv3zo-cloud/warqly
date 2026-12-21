// The quick menu as Explorer's right-click entry drives it: `<app> --quick menu <file>`, once per
// selected file, while the app is running; then picking a service.
//   ELECTRON=<path to electron> xvfb-run node e2e/quick.cjs
const { _electron: electron } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("node:assert");

const work = fs.mkdtempSync(path.join(os.tmpdir(), "waraqa-quick-"));
const file = (name, as) => { const to = path.join(work, as); fs.copyFileSync(path.join(__dirname, "files", name), to); return to; };
const args = [path.join(__dirname, "..", "desktop"), "--no-sandbox", `--user-data-dir=${path.join(work, ".profile")}`];
const again = (...extra) => spawn(process.env.ELECTRON, [...args, ...extra], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, test) => { for (let i = 0; i < 150; i++) { const v = await test(); if (v) return v; await wait(200); } throw new Error(`timed out: ${what}`); };

(async () => {
  const app = await electron.launch({ executablePath: process.env.ELECTRON, args: [...args, "--hidden"], env: process.env });
  const menu = await until("quick menu page", () => app.windows().find((w) => w.url().endsWith("radial.html")));
  const labels = (sel) => menu.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  await wait(1000);

  // Two PDFs selected → one menu on both; every type can be made from a PDF.
  again("--quick", "menu", file("04.pdf", "عقد 1.pdf")); again("--quick", "menu", file("05.pdf", "عقد 2.pdf"));
  await until("menu on two files", async () => (await menu.locator("#count").textContent()) === "2 ملفات");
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
  assert.deepEqual(await labels(".svc"), ["Word إلى PDF"]);
  await menu.locator(".svc").dispatchEvent("click");
  await until("PDF beside the Word file", () => fs.existsSync(path.join(work, "خطاب.pdf")));
  console.log("ok   Word file to PDF");
  await wait(2500);

  // Opened on nothing (desktop right-click) → everything.
  again("--radial");
  await until("full menu", async () => (await labels(".cat")).length === 4);
  await menu.locator(".cat").first().dispatchEvent("click");
  await wait(600);
  assert.equal((await labels(".svc")).length, 8);
  // "Sign" on a file opens the main window with the file loaded.
  again("--quick", "menu", file("04.pdf", "للتوقيع.pdf"));
  await until("menu on one file", async () => (await menu.locator("#count").textContent()) === "ملف واحد");
  await menu.locator(".cat").first().dispatchEvent("click");
  await wait(600);
  await menu.locator('.svc[aria-label="توقيع"]').dispatchEvent("click");
  const main = app.windows().find((w) => w.url().startsWith("http"));
  await until("signing page", () => main.url().includes("sign-pdf"));
  await main.locator("[data-run]").waitFor();
  console.log("ok   sign opens with the file loaded");
  app.process().kill();
  process.exit(0);
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
