// End-to-end check of the server-side tools: browser UI → API → result.
// Needs the API on :8000 (CORS_ORIGINS=http://localhost:3100) and the web app on :3100.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.BASE ?? "http://localhost:3100";
const D = __dirname;
const out = path.join(D, "out");
fs.mkdirSync(out, { recursive: true });

async function open(page, slug, files) {
  await page.goto(`${BASE}/ar/${slug}`);
  await page.locator('input[type="file"]').setInputFiles(files.map((f) => path.join(D, f)));
}

async function runAndDownload(page, slug) {
  await page.locator("aside button.bg-rose-600").click();
  const btn = page.getByRole("button", { name: "تنزيل" });
  await btn.waitFor({ timeout: 60000 });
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

  // Compress: check the savings line and that the file shrank.
  await open(page, "compress-pdf", ["photos.pdf"]);
  await page.getByRole("button", { name: "أقصى ضغط" }).click();
  let f = await runAndDownload(page, "compress");
  r.compress = { before: fs.statSync(path.join(D, "photos.pdf")).size, after: fs.statSync(f).size };
  r.savedLine = await page.locator("p.text-emerald-700").first().innerText();
  await page.screenshot({ path: path.join(out, "compress-result.png") });

  // Delete-now button.
  await page.getByRole("button", { name: "حذف الملفات من الخادم الآن" }).click();
  await page.getByText("حُذفت ملفاتك من الخادم.").waitFor();
  r.deleteNow = "ok";

  // Office → PDF, then hand the PDF to "protect".
  await open(page, "office-to-pdf", ["doc.docx"]);
  f = await runAndDownload(page, "office");
  r.office = fs.readFileSync(f).subarray(0, 5).toString();

  await page.getByRole("link", { name: "حماية PDF" }).click();
  await page.waitForURL("**/protect-pdf");
  await page.getByText("doc.pdf").waitFor();
  const pw = page.locator('aside input[type="password"]');
  await pw.nth(0).fill("1234");
  await pw.nth(1).fill("1234");
  f = await runAndDownload(page, "protect");
  r.protectedHasEncrypt = fs.readFileSync(f).includes("/Encrypt");

  // Unlock with a wrong password → friendly error.
  await page.goto(`${BASE}/ar/unlock-pdf`);
  await page.locator('input[type="file"]').setInputFiles(f);
  await page.locator('aside input[type="password"]').fill("0000");
  await page.locator("aside button.bg-rose-600").click();
  r.unlockWrong = await page.locator("aside [role=alert]").innerText({ timeout: 20000 });

  await page.goto(`${BASE}/ar`);
  await page.screenshot({ path: path.join(out, "home2.png"), fullPage: true });

  console.log(JSON.stringify({ r, errors }, null, 1));
  await browser.close();
})();
