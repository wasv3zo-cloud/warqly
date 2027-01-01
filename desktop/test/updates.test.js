// node --test desktop/test/updates.test.js
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { download, improvements, pick } = require("../src/updates");

const digest = `sha256:${"a".repeat(64)}`;
const asset = (name, more) => ({ name, state: "uploaded", size: 10, digest, browser_download_url: "https://evil.example/x.exe", ...more });
const release = (tag_name, ...assets) => ({ tag_name, assets, body: "" });

test("offers only a newer version", () => {
  const at = (tag, current) => pick(release(tag, asset(`Warqly-Setup-${tag.slice(1)}.exe`)), current, 1)?.version ?? null;
  assert.equal(at("v1.10.0", "1.9.1"), "1.10.0");
  assert.equal(at("v2.0.0", "1.9.9"), "2.0.0");
  assert.equal(at("v1.9.1", "1.9.1"), null);
  assert.equal(at("v1.9.0", "1.9.1"), null);
  for (const tag of ["v1.9", "1.9.2", "v1.9.2/../../x", undefined]) assert.throws(() => pick(release(tag), "1.9.1", 1));
});

test("the small update only for the same bundled programs, and never from another address", () => {
  const both = release("v1.9.2", asset("Warqly-Setup-1.9.2.exe"), asset("Warqly-Update-1.9.2-r1.exe"));
  assert.equal(pick(both, "1.9.1", 1).url, "https://github.com/wasv3zo-cloud/warqly/releases/download/v1.9.2/Warqly-Update-1.9.2-r1.exe");
  assert.equal(pick(both, "1.9.1", 2).name, "Warqly-Setup-1.9.2.exe");
  for (const bad of [{ digest: null }, { size: -1 }, { size: 2 ** 40 }, { state: "starter" }]) {
    assert.throws(() => pick(release("v1.9.2", asset("Warqly-Setup-1.9.2.exe", bad)), "1.9.1", 1), JSON.stringify(bad));
  }
});

test("improvements are plain words", () => {
  assert.deepEqual(improvements("## الجديد\n\n- **أسرع** في [الضغط](https://x.y)\r\n* <b onclick=x>ب</b>\ntext\n- "), ["أسرع في الضغط", "ب"]);
  assert.deepEqual(improvements(null), []);
});

test("keeps a download only when it is the published file", async () => {
  const body = crypto.randomBytes(300_000);
  const server = http.createServer((_q, res) => res.end(body)).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "warqly-up-")), "update");
  const good = { url: `http://127.0.0.1:${server.address().port}/`, name: "a.exe", size: body.length, sha256: crypto.createHash("sha256").update(body).digest("hex") };
  const seen = [];
  const get = (over, signal = new AbortController().signal) => download({ ...good, ...over }, dir, signal, (p) => seen.push(p));
  assert.deepEqual(fs.readFileSync(await get({})), body);
  assert.equal(seen.at(-1), 100);
  for (const over of [{ sha256: "b".repeat(64) }, { size: body.length - 1 }, { size: body.length + 1 }]) {
    await assert.rejects(get(over));
    assert.ok(!fs.existsSync(dir));
  }
  await assert.rejects(get({}, AbortSignal.abort()));
  server.close();
});
