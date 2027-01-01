// What surrounds the tools: updates from a stand-in for GitHub, the language kept for the next start, files that
// open but forbid copying, a page past the 300th, and cancelling.
//   ELECTRON=<path to electron> xvfb-run node e2e/window.cjs
const { _electron: electron } = require("playwright");
const assert = require("node:assert");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const work = fs.mkdtempSync(path.join(os.tmpdir(), "warqly-window-"));
const profile = path.join(work, ".profile");
const file = (name) => path.join(__dirname, "files", name);
const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });

const installer = crypto.randomBytes(3_000_000);
let tag = "v9.9.9", slow = false;
const asked = [];
const github = http.createServer((req, res) => {
  asked.push(req.url);
  if (req.url !== "/") {
    res.write(installer.subarray(0, 1_000_000));
    return slow ? undefined : res.end(installer.subarray(1_000_000));
  }
  res.end(JSON.stringify({
    tag_name: tag, body: "## الجديد\n- **التنقيح** يخفي الرقم كاملًا\n- <img src=x onerror=alert(1)>الفهرس الجانبي يبقى بعد الدمج",
    assets: [{ name: `Warqly-Update-${tag.slice(1)}-r1.exe`, state: "uploaded", size: installer.length, digest: `sha256:${crypto.createHash("sha256").update(installer).digest("hex")}` }],
  }));
});

async function start() {
  const app = await electron.launch({
    executablePath: process.env.ELECTRON, args: [path.join(__dirname, "..", "desktop"), "--no-sandbox", `--user-data-dir=${profile}`],
    env: { ...process.env, WARQLY_DOWNLOAD_DIR: work, WARQLY_UPDATE_API: `http://127.0.0.1:${github.address().port}/` },
  });
  for (let i = 0; i < 200; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const page = app.windows().find((w) => w.url().startsWith("http"));
    if (page && await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible() && w.webContents.getURL().startsWith("http")))) return { app, page };
  }
  throw new Error("the window never showed");
}
const stop = (app) => app.evaluate(({ app: a }) => { a.isQuitting = true; a.exit(0); }).catch(() => {});

(async () => {
  await new Promise((r) => github.listen(0, "127.0.0.1", r));
  let { app, page } = await start();
  const origin = new URL(page.url()).origin;

  assert.deepEqual(asked, [], "asked about updates before the button was pressed");
  await page.locator("[data-update]").click();
  const dialog = page.locator("dialog[open]");
  await dialog.locator("[data-update-download]").waitFor();
  assert.match(await dialog.innerText(), /9\.9\.9/);
  assert.deepEqual(await dialog.locator("li").allInnerTexts(), ["التنقيح يخفي الرقم كاملًا", "الفهرس الجانبي يبقى بعد الدمج"]);
  await shot(page, "update");
  slow = true;
  await dialog.locator("[data-update-download]").click();
  await page.waitForTimeout(700);
  assert.equal(await dialog.getByRole("progressbar").getAttribute("aria-valuenow"), "33");
  await dialog.getByRole("button", { name: "إلغاء" }).click();
  await dialog.locator("[data-update-download]").waitFor();
  slow = false;
  await dialog.locator("[data-update-download]").click();
  await dialog.locator("[data-update-install]").waitFor();
  assert.deepEqual(fs.readFileSync(path.join(profile, "update", "Warqly-Update-9.9.9-r1.exe")), installer);
  await shot(page, "update-ready");
  tag = "v0.0.1";
  await page.reload();
  await page.locator("[data-update]").click();
  await dialog.getByText("لديك أحدث إصدار").waitFor();
  tag = "nonsense";
  await page.reload();
  await page.locator("[data-update]").click();
  await dialog.getByText("تعذّر الوصول إلى التحديث").waitFor();
  console.log("ok   updates: only when asked, what improved, cancel, a checked download");

  // A file that opens without a password but forbids copying: every tool takes it.
  const limited = path.join(work, "limited.pdf");
  execFileSync("python3", ["-c", "import pikepdf,sys\nwith pikepdf.open(sys.argv[1]) as p: p.save(sys.argv[2], encryption=pikepdf.Encryption(user='', owner='x', allow=pikepdf.Permissions(extract=False)))", file("06.pdf"), limited]);
  const open = async (slug, ...files) => {
    await page.goto(`${origin}/ar/${slug}/`);
    await page.locator('input[type="file"]').first().setInputFiles(files);
    await page.locator("[data-run]").waitFor();
  };
  const finish = async (what) => {
    await page.locator("[data-run]").click({ timeout: 20000 });
    const alert = page.locator("aside [role=alert]");
    await page.locator("[data-result]").or(alert).first().waitFor({ timeout: 60000 });
    assert.equal(await alert.count(), 0, `${what}: ${await alert.allInnerTexts()}`);
  };
  const stamp = async () => {
    await page.locator("section input:not([type=file])").first().fill("نص");
    await page.locator("section .btn-quiet").first().click();
  };
  for (const [slug, setup] of [
    ["rotate-pdf"], ["page-numbers"], ["watermark"], ["crop-pdf"], ["split-pdf", () => page.locator('aside input[dir="ltr"]').fill("1")],
    ["edit-pdf", stamp], ["fill-form", () => page.locator("section input:not([type=file]):not([type=checkbox])").first().fill("نص")],
    ["create-form", () => page.locator("[data-add-field=text]").click()], ["organize-pdf"], ["merge-pdf"],
  ]) {
    await open(slug, limited, ...(slug === "merge-pdf" ? [file("04.pdf")] : []));
    await setup?.();
    await page.locator("[data-caution=limited]").waitFor({ timeout: 10000 });
    await finish(slug);
  }
  await open("fill-form", file("10.pdf"));
  await page.locator("section [role=alert]").getByText("محمي بكلمة مرور").waitFor();
  console.log("ok   a file that forbids copying works everywhere, and a locked form says it is locked");

  const signed = path.join(work, "signed.pdf");
  execFileSync("python3", ["-c", "import pymupdf,sys\nd=pymupdf.open(sys.argv[1]); p=d[0]; w=pymupdf.Widget(); w.field_name='sig'; w.field_type=pymupdf.PDF_WIDGET_TYPE_SIGNATURE; w.rect=pymupdf.Rect(50,50,200,90); p.add_widget(w); d.save(sys.argv[2])", file("04.pdf"), signed]);
  await open("rotate-pdf", signed);
  await page.locator("[data-caution=signed]").waitFor({ timeout: 10000 });
  await shot(page, "signed");
  await open("rotate-pdf", file("04.pdf"));
  await page.waitForTimeout(1000);
  assert.equal(await page.locator("[data-caution]").count(), 0);
  console.log("ok   limits and a signature are mentioned before the file is changed");

  await open("edit-pdf", file("20.pdf"));
  for (let i = 0; i < 305; i++) await page.getByRole("button", { name: "›" }).click();
  await page.getByText("306 / 320").waitFor();
  await page.waitForTimeout(500);
  await stamp();
  await finish("edit page 306");
  console.log("ok   a page past the 300th");

  await open("split-pdf", file("20.pdf"));
  await page.getByRole("button", { name: "كل صفحة في ملف" }).click();
  await page.evaluate(() => { document.querySelector("[data-run]").click(); });
  await page.locator("[data-cancel]").click({ timeout: 3000 });
  await page.locator("[data-run]:enabled").waitFor({ timeout: 3000 });
  assert.equal(await page.locator("aside [role=alert]").count(), 0);
  await finish("split after cancelling");
  console.log("ok   a tool in the page can be cancelled and run again");

  await page.goto(`${origin}/ar/`);
  await page.getByRole("link", { name: "English" }).click();
  await page.waitForURL(/\/en/);
  await page.waitForTimeout(500);
  await shot(page, "english");
  await stop(app);
  ({ app, page } = await start());
  assert.match(new URL(page.url()).pathname, /^\/en/);
  assert.ok(!fs.existsSync(path.join(profile, "update")), "an old download is cleared");
  console.log("ok   the language is kept for the next start");

  await page.waitForTimeout(1000); // the start screen is still fading away
  tag = "v9.9.9";
  const ended = new Promise((r) => app.on("close", r));
  await page.locator("[data-update]").click();
  await page.locator("[data-update-download]").click();
  await page.locator("[data-update-install]").click();
  await Promise.race([ended, new Promise((_, no) => setTimeout(() => no(new Error("the install button did nothing")), 10000))]);
  assert.ok(fs.existsSync(path.join(profile, "update", "Warqly-Update-9.9.9-r1.exe")), "the installer is there to run");
  console.log("ok   the install button closes the app, leaving the installer to run");
  process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
