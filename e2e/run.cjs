// End-to-end check of every tool through the real UI.
const { chromium } = require("playwright");
const { PDFDocument } = require("/home/claude/waraqa/web/node_modules/pdf-lib/cjs/index.js");
const fs = require("fs");
const path = require("path");

const BASE = "http://localhost:3100";
const D = __dirname;
const out = path.join(D, "out");
fs.mkdirSync(out, { recursive: true });

async function runTool(page, slug, files, setup, expectName) {
  await page.goto(`${BASE}/ar/${slug}`);
  await page.locator('input[type="file"]').setInputFiles(files.map((f) => path.join(D, f)));
  if (setup) await setup(page);
  await page.waitForTimeout(400);
  await page.locator("aside button.bg-rose-600").click();
  await page.getByRole("button", { name: "تنزيل" }).waitFor({ timeout: 20000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "تنزيل" }).click()]);
  const dest = path.join(out, `${slug}-${dl.suggestedFilename()}`);
  await dl.saveAs(dest);
  return dest;
}

const pages = async (f) => (await PDFDocument.load(fs.readFileSync(f))).getPageCount();

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const results = {};

  let f = await runTool(page, "merge-pdf", ["a.pdf", "b.pdf"]);
  results.merge = await pages(f); // expect 5

  // Hand-off: go from merge result to page-numbers with the file pre-loaded.
  await page.getByRole("link", { name: "ترقيم الصفحات" }).click();
  await page.waitForURL("**/page-numbers**");
  await page.getByText("merged.pdf").waitFor({ timeout: 5000 });
  results.handoff = "ok";

  f = await runTool(page, "split-pdf", ["a.pdf"], async (p) => p.locator('aside input[dir="ltr"]').fill("1-2, ٣"));
  results.split = path.basename(f); // expect zip

  f = await runTool(page, "remove-pages", ["a.pdf"], async (p) => p.locator('aside input[dir="ltr"]').fill("2"));
  results.remove = await pages(f); // expect 2

  f = await runTool(page, "rotate-pdf", ["b.pdf"], async (p) => p.getByRole("button", { name: "180°" }).click());
  results.rotate = (await PDFDocument.load(fs.readFileSync(f))).getPage(0).getRotation().angle; // 180

  f = await runTool(page, "jpg-to-pdf", ["img.jpg"]);
  results.images = await pages(f);

  f = await runTool(page, "page-numbers", ["a.pdf"], async (p) => p.getByRole("button", { name: "1 / 10" }).click());
  results.numbers = fs.statSync(f).size > 0;
  fs.copyFileSync(f, path.join(out, "numbers.pdf"));

  f = await runTool(page, "watermark", ["a.pdf"], async (p) => p.locator("aside input").first().fill("سري للغاية"));
  fs.copyFileSync(f, path.join(out, "watermark.pdf"));
  results.watermark = await pages(f);

  // Error path: invalid range should show a friendly message, not crash.
  await page.goto(`${BASE}/ar/remove-pages`);
  await page.locator('input[type="file"]').setInputFiles(path.join(D, "a.pdf"));
  await page.locator('aside input[dir="ltr"]').fill("9");
  await page.waitForTimeout(300);
  await page.locator("aside button.bg-rose-600").click();
  results.errorMsg = await page.locator("aside [role=alert]").innerText();

  await page.goto(`${BASE}/ar`);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: path.join(out, "home.png") });
  await page.goto(`${BASE}/ar/merge-pdf`);
  await page.locator('input[type="file"]').setInputFiles(["a.pdf", "b.pdf"].map((x) => path.join(D, x)));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, "merge.png") });
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await m.goto(`${BASE}/ar`);
  await m.screenshot({ path: path.join(out, "mobile.png") });

  console.log(JSON.stringify({ results, errors }, null, 1));
  await browser.close();
})();
