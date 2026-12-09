// Drives the desktop app (development mode) with Playwright's Electron support.
const { _electron: electron } = require("playwright");
const fs = require("fs");
const path = require("path");

const D = __dirname;
const out = path.join(D, "out", "desktop");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const desktop = path.join(D, "..", "desktop");

async function run(win, slug, file, setup) {
  await win.goto(win.url().replace(/\/ar\/.*$/, `/ar/${slug}/`));
  await win.locator('input[type="file"]').setInputFiles(path.join(D, file));
  if (setup) await setup(win);
  await win.waitForTimeout(300);
  await win.locator("aside button.bg-rose-600").click();
  await win.getByRole("button", { name: "تنزيل" }).waitFor({ timeout: 120000 });
  await win.getByRole("button", { name: "تنزيل" }).click();
}

(async () => {
  const app = await electron.launch({
    executablePath: process.env.APP_EXE || require(path.join(desktop, "node_modules", "electron")),
    args: process.env.APP_EXE ? ["--no-sandbox"] : [desktop, "--no-sandbox"],
    env: { ...process.env, WARAQA_DOWNLOAD_DIR: out },
  });
  const win = await app.firstWindow();
  // The first window is the splash; wait for the real one.
  let page = win;
  for (let i = 0; i < 100 && !page.url().startsWith("http"); i++) {
    await new Promise((r) => setTimeout(r, 300));
    page = app.windows().find((w) => w.url().startsWith("http")) ?? page;
  }
  await page.waitForLoadState();
  const r = { url: page.url(), bridge: await page.evaluate(() => window.waraqa) };
  await page.screenshot({ path: path.join(out, "home.png") });
  r.serverBadgeShown = await page.getByText("يُعالَج على خادم").count();

  await run(page, "merge-pdf", "a.pdf", async (p) => p.locator('input[type="file"]').setInputFiles([path.join(D, "a.pdf"), path.join(D, "b.pdf")]));
  await run(page, "protect-pdf", "a.pdf", async (p) => {
    const pw = p.locator('aside input[type="password"]');
    await pw.nth(0).fill("1234"); await pw.nth(1).fill("1234");
  });
  await run(page, "pdf-to-word", "arabic_text.pdf");
  await run(page, "ocr-pdf", "arabic_scan.pdf");
  await page.waitForTimeout(1500);
  r.downloads = fs.readdirSync(out).filter((f) => !f.endsWith(".png")).sort();
  await page.screenshot({ path: path.join(out, "result.png") });
  console.log(JSON.stringify(r, null, 1));
  await app.close();
})();
