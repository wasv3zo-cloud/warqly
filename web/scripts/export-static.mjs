/**
 * Builds a static copy of the site into `out/` that any plain web server can
 * host (even `python -m http.server`). Phase 1 tools run fully in the browser,
 * so no Node server is needed.
 *
 * Static export cannot run middleware, so this script sets it aside during the
 * build and replaces it with a small index.html that redirects "/" to "/ar/".
 */
import { execSync } from "node:child_process";
import { existsSync, renameSync, writeFileSync } from "node:fs";

const mw = "src/middleware.ts";
const parked = "src/middleware.ts.off";

if (existsSync(mw)) renameSync(mw, parked);
try {
  execSync("next build", { stdio: "inherit", env: { ...process.env, STATIC_EXPORT: "1" } });
  writeFileSync(
    "out/index.html",
    `<!doctype html><meta charset="utf-8"><script>
location.replace(/^en/i.test(navigator.language) ? "/en/" : "/ar/");
</script><a href="/ar/">ورقلي</a>`,
  );
  console.log("\nStatic site ready in out/");
} finally {
  if (existsSync(parked)) renameSync(parked, mw);
}
