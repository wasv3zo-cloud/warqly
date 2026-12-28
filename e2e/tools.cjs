// Runs the real desktop app and puts a file through every tool. Results land in e2e/out,
// where check.py verifies what is inside them.
//   ELECTRON=<path to electron> xvfb-run node e2e/tools.cjs && python3 e2e/check.py
// Needs the UI exported (web: npm run export) and Python, Tesseract, Ghostscript, LibreOffice on PATH.
const { _electron: electron } = require("playwright");
const fs = require("fs");
const path = require("path");

const out = path.join(__dirname, "out");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const f = (...names) => names.map((n) => path.join(__dirname, "files", n));
const pages = (p, v) => p.locator('aside input[dir="ltr"]').first().fill(v);
const password = async (p) => { for (const i of await p.locator('aside input[type="password"]').all()) await i.fill("1234"); };

const CASES = [
  ["merge-pdf", f("04.pdf", "05.pdf")],
  ["split-pdf", f("01.pdf"), (p) => pages(p, "1-2, ٣")],
  ["remove-pages", f("01.pdf"), (p) => pages(p, "2")],
  ["extract-pages", f("01.pdf"), (p) => pages(p, "1, 3-4")],
  ["rotate-pdf", f("04.pdf")],
  ["jpg-to-pdf", f("12.png", "13.png", "15.jpg", "16.jpg", "17.jpg", "18.heic")],
  ["slides-handout", f("01.pdf")],
  ["page-numbers", f("21.pdf"), (p) => p.getByRole("button", { name: "١٢٣" }).click()],
  ["watermark", f("04.pdf"), (p) => p.locator("aside input").first().fill("سري للغاية")],
  ["compress-pdf", f("photo.pdf")],
  ["office-to-pdf", f("office.docx")],
  ["protect-pdf", f("04.pdf"), password],
  ["unlock-pdf", f("10.pdf"), password],
  ["ocr-pdf", f("07.pdf")],
  ["pdf-to-word", f("02.pdf")],
  ["pdf-to-jpg", f("01.pdf")],
  ["pdf-to-excel", f("02.pdf")],
  ["repair-pdf", f("09.pdf")],
  ["organize-pdf", f("20.pdf"), async (p) => { await p.locator("section li img").nth(319).waitFor({ timeout: 90000 }); await p.getByRole("button", { name: "إزالة" }).first().click(); }],
  ["sign-pdf", f("08.pdf"), async (p) => {
    await p.locator('input[type="file"]').last().setInputFiles(f("14.png"));
  }],
  ["edit-pdf", f("04.pdf"), async (p) => {
    await p.locator("section input:not([type=file])").first().fill("ملاحظة مضافة");
    await p.locator("section .btn-quiet").first().click();
  }],
  ["crop-pdf", f("04.pdf"), async (p) => { for (const i of await p.locator('aside input[type="number"]').all()) await i.fill("10"); }],
  ["fill-form", f("06.pdf"), async (p) => { await p.locator("section input:not([type=file]):not([type=checkbox])").first().fill("تركي"); }],
  ["redact-pdf", f("03.pdf"), async (p) => { for (const i of await p.locator('aside input[type="checkbox"]').all()) await i.check(); }],
  ["compare-pdf", f("04.pdf", "05.pdf")],
  ["pdf-to-pptx", f("01.pdf")],
  ["pdf-to-pdfa", f("04.pdf")],
  ["html-to-pdf", f("11.html")],
  ["pdf-to-markdown", f("02.pdf")],
  ["create-form", f("04.pdf"), async (p) => {
    for (const kind of ["text", "check", "choice"]) await p.locator(`[data-add-field=${kind}]`).click();
    await p.getByLabel("اسم الحقل").first().fill("الاسم الكامل");
    if (await p.locator("[data-run]").isEnabled()) throw new Error("a list with no choices was accepted");
    await p.locator("[data-field-options]").fill("نعم، لا");
  }],
  // A PDF, a picture and a Word file: joined, numbered, then locked.
  ["workflow", f("04.pdf", "12.png", "office.docx"), async (p) => {
    for (const s of ["protect-pdf", "merge-pdf", "page-numbers"]) await p.locator("[data-add-step]").selectOption(s);
    await password(p);
    await p.locator("[data-workflow-name]").fill("تجهيز الواجب");
    await p.locator("[data-workflow-name]").press("Enter");
    await p.getByRole("button", { name: "تجهيز الواجب", exact: true }).waitFor();
  }],
];

(async () => {
  const app = await electron.launch({
    executablePath: process.env.ELECTRON,
    args: [path.join(__dirname, "..", "desktop"), "--no-sandbox", `--user-data-dir=${path.join(out, ".profile")}`],
    env: { ...process.env, WARQLY_DOWNLOAD_DIR: out },
  });
  let page;
  for (let i = 0; i < 200 && !page; i++) {
    await new Promise((r) => setTimeout(r, 300));
    page = app.windows().find((w) => w.url().startsWith("http"));
  }
  // The page loads behind the start screen; it is shown once the engine answers.
  const shown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible() && w.webContents.getURL().startsWith("http")));
  for (let i = 0; i < 200 && !(await shown()); i++) await new Promise((r) => setTimeout(r, 100));
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (/Content Security Policy/.test(m.text())) errors.push(m.text()); });
  const origin = new URL(page.url()).origin;
  const engine = (await page.evaluate(() => window.warqly.apiUrl));
  const bare = await page.evaluate((u) => fetch(new URL("/health", u)).then((r) => r.status, () => "refused"), engine);
  console.log("engine without its key:", bare);

  const http = require("node:http");  // sent as written: a browser would tidy "/%" first
  const odd = await new Promise((r) => http.get(`${origin}/%`, (res) => r(res.statusCode)).on("error", (e) => r(e.code)));
  if (bare !== 403 && bare !== "refused") errors.push(`engine answered without its key: ${bare}`);
  for (const p of ["privacy", "compress-pdf"]) for (const l of ["ar", "en"]) {  // the first paint counts too
    const html = await page.evaluate((u) => fetch(u).then((r) => r.text()), `${origin}/${l}/${p}/`);
    if (/خادم آمن|خلال ساعة|secure server|within an hour/.test(html)) errors.push(`${l}/${p} speaks of a server`);
  }
  if (odd !== 400) errors.push(`page server on a malformed address: ${odd}`);

  const said = () => page.locator("[data-sentence] h1").evaluate((h) => {
    const copy = h.cloneNode(true); copy.querySelectorAll("select").forEach((s) => s.remove()); return copy.textContent.replace(/\s+/g, " ").trim();
  });
  if (!process.env.ONLY) {  // the first start: a sample file is waiting
    await page.getByText("هذا ملف تجريبي").waitFor();
    if (await said() !== "اضغط ملف تجربة ورقلي حتى يصير أخفّ مع جودة جيدة") errors.push(`first start: ${await said()}`);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "first.png") });
    await page.locator("[data-go]").press("Enter");
    await page.locator("[data-result]").getByText("انقر أي ملف PDF بالزر الأيمن").waitFor({ timeout: 60000 });
    if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SHOTS, "first2.png") }); }
  }

  let failed = 0;
  for (const [slug, files, setup] of CASES.filter(([s]) => !process.env.ONLY && !process.env.SKIP || process.env.ONLY?.split(",").includes(s))) {
    const start = Date.now();
    try {
      await page.goto(`${origin}/ar/${slug}/`);
      await page.locator('input[type="file"]').first().setInputFiles(files);
      await page.locator("[data-run]").waitFor();
      await page.waitForTimeout(500);
      if (setup) await setup(page);
      await page.waitForTimeout(300);
      await page.locator("[data-run]").click({ timeout: 5000 });
      const done = page.getByRole("button", { name: "حفظ باسم" }), alert = page.locator("aside [role=alert]");
      await done.or(alert).first().waitFor({ timeout: 120000 });
      if (await alert.count()) throw new Error(await alert.innerText());
      const before = new Set(fs.readdirSync(out));
      await done.click();
      let name;
      for (let i = 0; i < 50 && !name; i++) {
        await page.waitForTimeout(100);
        name = fs.readdirSync(out).find((n) => !before.has(n) && !n.startsWith("."));
      }
      await page.waitForTimeout(200);
      fs.renameSync(path.join(out, name), path.join(out, slug + path.extname(name)));
      console.log("ok  ", slug, path.extname(name), `${Date.now() - start} ms`);
    } catch (e) {
      failed++;
      await page.screenshot({ path: path.join(out, `FAILED-${slug}.png`) });
      console.log("FAIL", slug, e.message.split("\n")[0]);
    }
  }
  if (!process.env.ONLY) {  // "Open" saves beside the original once, never over it, and the next tool keeps to that folder
    const desk = fs.mkdtempSync(path.join(require("os").tmpdir(), "مجلد "));
    const mine = path.join(desk, "تقرير 50%.pdf"), taken = path.join(desk, "تقرير 50%_compressed.pdf");
    fs.copyFileSync(f("04.pdf")[0], mine);
    fs.writeFileSync(taken, "mine");
    await app.evaluate(({ shell }) => {
      global.calls = [];
      shell.openPath = async (p) => { global.calls.push(["open", p]); return ""; };
      shell.showItemInFolder = (p) => { global.calls.push(["show", p]); };
    });
    const press = (name) => page.getByRole("button", { name }).click();
    await page.goto(`${origin}/ar/compress-pdf/`);
    await page.locator('input[type="file"]').first().setInputFiles(mine);
    await page.locator("[data-run]").click();
    await press("فتح الملف"); await page.waitForTimeout(400);
    await press("عرض في المجلد"); await page.waitForTimeout(400);
    const made = path.join(desk, "تقرير 50%_compressed (2).pdf");
    const calls = await app.evaluate(() => global.calls);
    if (JSON.stringify(calls) !== JSON.stringify([["open", made], ["show", made]])) errors.push(`open and show: ${JSON.stringify(calls)}`);
    if (fs.readFileSync(taken, "utf8") !== "mine" || fs.readdirSync(desk).length !== 3) errors.push(`beside the original: ${fs.readdirSync(desk)}`);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "done.png") });
    await page.getByRole("link", { name: "حماية PDF" }).click();
    await page.locator('aside input[type="password"]').first().waitFor();
    for (const box of await page.locator('aside input[type="password"]').all()) await box.fill("1234");
    await page.locator("[data-run]").click();
    await press("عرض في المجلد"); await page.waitForTimeout(400);
    if (fs.readdirSync(desk).length !== 4) errors.push(`second tool: ${fs.readdirSync(desk)}`);

    fs.rmSync(desk, { recursive: true });
  }
  if (!process.env.ONLY) {  // the home page: a file becomes a sentence, and the sentence runs
    const drop = async (...names) => { await page.goto(`${origin}/ar/`); await page.waitForTimeout(500); await page.locator('input[type="file"]').first().setInputFiles(f(...names)); await page.locator("[data-sentence]").waitFor(); };
    const verb = page.getByLabel("ماذا تريد أن تفعل"), how = page.getByLabel("كيف");
    await page.goto(`${origin}/ar/`);
    await page.getByText("ضع ملفك هنا").waitFor();  // and only then
    await page.waitForTimeout(500);
    if (await page.locator("[data-sentence]").count()) errors.push("the sample came back");

    await page.goto(`${origin}/ar/jpg-to-pdf`);  // cleaning a photo shows it before and after
    await page.locator('input[type="file"]').setInputFiles(f("19.jpg", "18.heic"));
    await page.locator('li img').nth(1).waitFor({ timeout: 30000 });  // the iPhone photo gets a thumbnail too
    await page.getByRole("button", { name: "نظّفها" }).click();
    const line = page.getByRole("slider", { name: "اسحب الخط لترى الفرق" });
    await line.waitFor({ timeout: 30000 });
    await line.focus(); for (let i = 0; i < 10; i++) await line.press("ArrowRight");
    if (await line.inputValue() !== "60") errors.push(`compare line at ${await line.inputValue()}`);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "clean.png") });

    await page.goto(`${origin}/ar/slides-handout`);
    await page.locator('input[type="file"]').setInputFiles(f("01.pdf"));
    await page.locator("[data-sheet] img").waitFor({ timeout: 30000 });
    await page.getByText("في 2 ").or(page.getByText("ورقتين")).first().waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "handout.png") });

    await drop("photo.pdf");
    if (await said() !== "اضغط ملف photo حتى يصير أخفّ مع جودة جيدة") errors.push(`sentence: ${await said()}`);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "sentence.png") });
    await how.selectOption({ label: "أصغر ما يمكن" });
    await page.locator("[data-go]").press("Enter");
    await page.locator("[data-result]").getByText("ملفك أخفّ بنسبة").waitFor({ timeout: 60000 });
    await page.waitForTimeout(600);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "done2.png") });
    await drop("04.pdf", "05.pdf", "06.pdf");
    if (await said() !== "ادمج هذه الملفات الثلاثة في ملف واحد") errors.push(`sentence: ${await said()}`);
    await page.locator("[data-go]").click();
    await page.locator("[data-result]").waitFor({ timeout: 60000 });
    await drop("04.pdf");  // a password is needed: the page opens with the file and waits
    await verb.selectOption({ label: "احمِ" });
    if (await page.locator("[data-go]").innerText() !== "تابع") errors.push("protect ran with no password");
    await page.locator("[data-go]").click();
    await page.locator("[data-run]").waitFor();
    const all = async (names) => { await drop(...names); const out = []; for (const v of await verb.locator("option").allInnerTexts()) out.push(v); return out; };
    if ((await all(["04.pdf"])).length !== 23) errors.push(`verbs for a PDF: ${(await all(["04.pdf"])).length}`);
    if ((await all(["office.docx"])).join() !== "حوّل,نفّذ عدة خطوات على") errors.push(`verbs for Word: ${await all(["office.docx"])}`);
    // Pinned tools stay after a new start of the page; search finds a tool as people type it.
    await page.goto(`${origin}/ar/`);
    await page.getByRole("button", { name: "تحسين وحماية" }).click();
    await page.getByRole("button", { name: "تثبيت: تنقيح PDF" }).click();
    await page.waitForTimeout(300);
    await page.reload();
    await page.locator("[data-pins]").getByText("تنقيح PDF").waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "home.png") });
    await page.keyboard.press("Control+KeyK");
    for (const [typed, want] of [["وورد", /Word/], ["اصلاح", /إصلاح PDF/], ["تعبئه", /تعبئة النماذج/], ["markdown", /Markdown/]]) {
      await page.locator("dialog input").fill(typed);
      const first = await page.locator("dialog li").first().innerText();
      if (!want.test(first) || /لا توجد أداة/.test(first)) errors.push(`search ${typed}: ${first}`);
    }
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "search.png") });
    await page.locator("dialog input").press("Enter");
    await page.waitForURL(/pdf-to-markdown/);
  }
  if (!process.env.ONLY) {  // files are put in order by dragging, by the arrows too
    await page.goto(`${origin}/ar/merge-pdf/`);
    await page.locator('input[type="file"]').first().setInputFiles(f("04.pdf", "05.pdf", "06.pdf"));
    await page.waitForTimeout(1200);
    const cards = page.locator("li[draggable=true]");
    const order = async () => (await cards.locator("bdi[title]").evaluateAll((l) => l.map((e) => e.title))).join(" ");
    const middle = async (i, dx) => { const b = await cards.nth(i).locator(".sheet").boundingBox(); return [b.x + b.width / 2 + dx, b.y + b.height / 2]; };
    await page.mouse.move(...await middle(0, 0)); await page.mouse.down();
    await page.mouse.move(...await middle(1, 20), { steps: 6 }); await page.mouse.move(...await middle(2, -40), { steps: 6 });
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, "drag.png") });
    if (await page.locator("[data-gap]").count() !== 1) errors.push("no mark where the file would land");
    await page.mouse.up(); await page.waitForTimeout(200);
    if (await order() !== "05.pdf 06.pdf 04.pdf") errors.push(`dragged: ${await order()}`);
    await cards.nth(2).getByRole("button", { name: "تحريك للأعلى" }).click();
    if (await order() !== "05.pdf 04.pdf 06.pdf") errors.push(`arrow: ${await order()}`);
  }
  if (!process.env.ONLY) {  // two files of one name, from two folders: both come back
    await page.goto(`${origin}/ar/rotate-pdf/`);
    const two = ["04.pdf", "05.pdf"].map((n) => ({ name: "محاضرة.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(f(n)[0]) }));
    await page.locator('input[type="file"]').first().setInputFiles(two);
    await page.locator("[data-run]").click();
    await page.getByRole("button", { name: "حفظ باسم" }).click();
    for (let i = 0; i < 50 && !fs.existsSync(path.join(out, "rotate-pdf.zip")); i++) await page.waitForTimeout(100);

    await page.goto(`${origin}/ar/organize-pdf/`);  // a locked file says so, instead of loading for ever
    await page.locator('input[type="file"]').first().setInputFiles(f("10.pdf"));
    if (!/محمي بكلمة مرور/.test(await page.locator("section [role=alert]").first().innerText({ timeout: 20000 }).catch(() => "nothing"))) errors.push("organize: no word about a locked file");

    const main = (act) => app.evaluate(({ BrowserWindow }, a) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().startsWith("http"))[a](), act);
    await page.goto(`${origin}/ar/organize-pdf/`);  // pages are drawn while the window is out of sight too
    await main("hide");
    await page.locator('input[type="file"]').first().setInputFiles(f("04.pdf"));
    await page.waitForTimeout(3000);
    if (!(await page.locator("section li img").count())) errors.push("organize: nothing drawn while the window is hidden");
    await main("show");
  }
  if (!process.env.ONLY) {  // a locked file among good ones: an error that names it, not an empty PDF
    await page.goto(`${origin}/ar/compress-pdf/`);
    await page.locator('input[type="file"]').first().setInputFiles(f("04.pdf", "10.pdf", "05.pdf"));
    await page.waitForTimeout(1500);
    await page.locator("[data-run]").click();
    const told = await page.locator("aside [role=alert]").innerText({ timeout: 30000 }).catch(() => "nothing");
    if (!/محمي بكلمة مرور/.test(told) || (await page.locator("aside [role=alert] bdi[title]").evaluateAll((l) => l.map((e) => e.title))).join() !== "10.pdf") errors.push(`locked file: ${told}`);
  }
  if (!process.env.ONLY) {  // a saved workflow survives a new page, without its password
    const kept = fs.readFileSync(path.join(out, ".profile", "workflows.json"), "utf8");
    if (!kept.includes("تجهيز الواجب") || kept.includes("1234")) errors.push(`saved workflow: ${kept}`);
    await page.goto(`${origin}/ar/workflow/`);
    await page.locator('input[type="file"]').first().setInputFiles(f("04.pdf"));
    await page.getByRole("button", { name: "تجهيز الواجب", exact: true }).click();
    const steps = await page.locator("aside ol > li").count();
    if (steps !== 3 || await page.locator("[data-run]").isEnabled()) errors.push(`reopened workflow: ${steps} steps, or it ran with no password`);
  }
  console.log({ failed, errors });
  await app.evaluate(({ app: a }) => { a.isQuitting = true; a.exit(0); }).catch(() => {});
  process.exit(failed || errors.length ? 1 : 0);
})();
