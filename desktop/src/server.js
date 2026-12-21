/**
 * Small helpers for the main process: free ports, a static file server for the
 * pre-built website, and waiting for the API to come up.
 */
const http = require("node:http");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Serves `root` on 127.0.0.1; "/ar/merge-pdf/" maps to "ar/merge-pdf/index.html". */
function startStaticServer(root, port) {
  const base = path.resolve(root);
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (rel.endsWith("/")) rel += "index.html";
    let file = path.resolve(base, "." + rel);
    if (!file.startsWith(base)) {
      res.writeHead(403).end();
      return;
    }
    // "/ar/merge-pdf" (no slash) → its folder's index.html, as a web server would.
    if (!path.extname(file) && fs.existsSync(path.join(file, "index.html"))) file = path.join(file, "index.html");
    fs.readFile(file, (err, data) => {
      if (err) {
        fs.readFile(path.join(base, "404.html"), (e2, page) => res.writeHead(404, { "Content-Type": TYPES[".html"] }).end(e2 ? "" : page));
        return;
      }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(`http://127.0.0.1:${port}`));
  });
}

async function waitForHealth(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("لم يستجب محرّك المعالجة خلال الوقت المحدد.");
}

module.exports = { freePort, startStaticServer, waitForHealth };
