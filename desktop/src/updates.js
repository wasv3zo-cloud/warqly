/**
 * New versions from GitHub Releases. Nothing here runs until the user presses "Check for updates": that is
 * the only time Warqly uses the internet. It asks for the latest release and sends nothing of the user's.
 * What comes back is not trusted: names and addresses are made here, and the file must match GitHub's SHA-256.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const REPO = "wasv3zo-cloud/warqly";
const RELEASES = `https://github.com/${REPO}/releases/latest`;
const MAX = 1024 ** 3;

const numbers = (version) => version.split(".").map(Number);
function newer(a, b) {
  const [x, y] = [numbers(a), numbers(b)];
  const i = [0, 1, 2].find((n) => x[n] !== y[n]);
  return i !== undefined && x[i] > y[i];
}

/** The improvements: the release's list items as plain words, without Markdown or HTML. */
function improvements(body) {
  return String(body ?? "").slice(0, 20_000).split(/\r?\n/).map((line) => /^\s*[-*] +(.+)$/.exec(line)?.[1]).filter(Boolean)
    .map((line) => line.replace(/<[^>]*>/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").trim().slice(0, 300))
    .filter(Boolean).slice(0, 20);
}

/**
 * What to offer out of GitHub's answer, or null when this is the latest version. `runtime` numbers the bundled
 * programs (Electron, Python, Ghostscript, Tesseract): a small update is enough while that number is the same.
 */
function pick(release, current, runtime) {
  const version = /^v(\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(release?.tag_name)?.[1];
  if (!version) throw new Error("bad release");
  if (!newer(version, current)) return null;
  for (const name of [`Warqly-Update-${version}-r${runtime}.exe`, `Warqly-Setup-${version}.exe`]) {
    const asset = release.assets?.find?.((a) => a?.name === name && a.state === "uploaded");
    const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest)?.[1];
    if (sha256 && Number.isInteger(asset.size) && asset.size > 0 && asset.size < MAX) {
      return { version, name, sha256, size: asset.size, notes: improvements(release.body), url: `https://github.com/${REPO}/releases/download/v${version}/${name}` };
    }
  }
  throw new Error("no installer");
}

async function check(current, runtime, api = `https://api.github.com/repos/${REPO}/releases/latest`) {
  const res = await fetch(api, { headers: { Accept: "application/vnd.github+json", "User-Agent": "Warqly" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return pick(await res.json(), current, runtime);
}

/** Downloads into `dir` and returns the file's path; a file that isn't exactly the one published is deleted. */
async function download({ url, name, size, sha256 }, dir, signal, onPercent) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, name);
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Warqly" }, signal });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const hash = crypto.createHash("sha256");
    const file = await fs.promises.open(dest, "wx");
    try {
      let got = 0;
      for await (const part of res.body) {
        got += part.length;
        if (got > size) break;
        hash.update(part);
        await file.writeFile(part);
        onPercent(Math.floor((got / size) * 100));
      }
      if (got !== size || hash.digest("hex") !== sha256) throw new Error("the file is not the one published");
    } finally {
      await file.close();
    }
    return dest;
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
}

module.exports = { RELEASES, check, download, improvements, pick };
