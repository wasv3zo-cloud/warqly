// End-to-end check of the Arabic tools (phase 3): OCR PDF and PDF → Word.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const BASE = process.env.BASE ?? "http://localhost:3100";
const D = __dirname;
const out = path.join(D, "out");
fs.mkdirSync(out, { recursive: true });

async function run(page, slug, file, setup) {
  await page.goto(`${BASE}/ar/${slug}`);
  await page.locator('input[type="file"]').setInputFiles(path.join(D, file));
  if (setup) await setup(page);
  await page.locator("aside button.bg-rose-600").click();
  const btn = page.getByRole("button", { name: "تنزيل" });
  await btn.waitFor({ timeout: 120000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), btn.click()]);
  const dest = path.join(out, `${slug}-${dl.suggestedFilename()}`);
  await dl.saveAs(dest);
  return dest;
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const r = {};
  r.ocr = path.basename(await run(page, "ocr-pdf", "arabic_scan.pdf", (p) => p.getByRole("button", { name: "العربية", exact: true }).click()));
  await page.getByRole("link", { name: "PDF إلى Word" }).click();      // hand the OCR'd PDF to PDF → Word
  await page.waitForURL("**/pdf-to-word");
  await page.screenshot({ path: path.join(out, "pdf-to-word.png") });
  r.word = path.basename(await run(page, "pdf-to-word", "arabic_text.pdf"));
  r.wordSize = fs.statSync(path.join(out, `pdf-to-word-${r.word.replace("pdf-to-word-", "")}`)).size;
  console.log(JSON.stringify({ r, errors }, null, 1));
  await browser.close();
})();
