// Dev tool: capture a frame from the running preview with headless Edge over CDP.
// Usage: node scripts/shoot.mjs <url> <outPng> [width] [height]
// Tooling only — not shipped. Uses the installed Edge; downloads nothing.

import puppeteer from "puppeteer-core";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { createServer } from "node:http";

const [url, out, w, h, js, waitMs, jsAfter, waitMs2, jsFinal] = process.argv.slice(2);
if (!url || !out) {
  console.error("usage: node scripts/shoot.mjs <url> <outPng> [w] [h] [js]");
  process.exit(2);
}
const width = Number(w) || 1600;
const height = Number(h) || 900;

// Serve dist ourselves when asked for a local URL: vite preview caches the
// bundle in memory, so a rebuild needs a fresh server every time.
let ownServer = null;
let target = url;
if (/^https?:\/\/(localhost|127\.0\.0\.1)(:4173)?\//i.test(url)) {
  const dist = join(process.cwd(), "dist");
  if (!existsSync(join(dist, "index.html"))) {
    console.error("[err] dist/index.html missing — run npm run build");
    process.exit(2);
  }
  const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json" };
  ownServer = createServer((req, res) => {
    const path = normalize(join(dist, decodeURIComponent(req.url.split("?")[0].split("#")[0])));
    const file = extname(path) ? path : join(path, "index.html");
    try {
      const body = readFileSync(file);
      res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
      res.end(body);
    } catch {
      console.log("[404]", req.url);
      res.writeHead(404).end("not found");
    }
  });
  await new Promise((r) => ownServer.listen(0, "127.0.0.1", r));
  const rest = url.replace(/^https?:\/\/[^/]+/i, "");
  target = `http://127.0.0.1:${ownServer.address().port}${rest}`;
}

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const browser = await puppeteer.launch({
  executablePath: EDGE,
  headless: true,
  args: [
    "--disable-gpu",
    "--enable-unsafe-swiftshader",
    "--hide-scrollbars",
    "--no-default-browser-check",
    "--disable-features=msEdgeQRCodeScanner",
  ],
});
try {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  page.on("console", (m) => console.log(`[console:${m.type()}]`, m.text()));
  page.on("pageerror", (e) => console.log("[pageerror]", String(e)));
  await page.goto(target, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page
    .waitForFunction("window.__urbReady === true", { timeout: 120000, polling: 250 })
    .catch(() => console.log("[warn] __urbReady never set"));
  // let a few more frames land (IBL, water time), then grab the pixels
  await new Promise((r) => setTimeout(r, 2500));
  const uiShot = js === "ui" || (js || "").startsWith("ui:");
  const runJs = async (code) => {
    await page.evaluate((c) => {
      const f = eval(c);
      if (typeof f === "function") {
        const r = f();
        if (r !== undefined) console.log("[probe]", typeof r === "string" ? r : JSON.stringify(r));
      }
    }, code);
  };
  if (js && js !== "ui") await runJs(js.startsWith("ui:") ? js.slice(3) : js);
  if (Number(waitMs)) await new Promise((r) => setTimeout(r, Number(waitMs)));
  if (jsAfter) await runJs(jsAfter);
  if (Number(waitMs2)) await new Promise((r) => setTimeout(r, Number(waitMs2)));
  if (jsFinal) await runJs(jsFinal.startsWith("ui:") ? jsFinal.slice(3) : jsFinal);
  // the still shot freezes RAF; re-render on demand so probes reach the buffer
  await page.evaluate("window.__urb && window.__urb.stop && window.__urb.stop()");
  await page.evaluate("window.__urb && window.__urb.renderer.render(window.__urb.scene, window.__urb.camera)");
  await new Promise((r) => setTimeout(r, 200));
  mkdirSync(dirname(out), { recursive: true });
  if (uiShot) {
    // UI captures need the composited page (DOM over canvas), not the GL buffer
    await page.screenshot({ path: out });
    console.log("[ok]", out);
  } else {
  // The WebGL canvas is the truth (the compositor tile can lag in headless):
  // capture the preserved drawing buffer directly.
  const dataUrl = await page.evaluate("document.getElementById('view').toDataURL('image/png')");
  writeFileSync(out, Buffer.from(dataUrl.split(",")[1], "base64"));
  console.log("[ok]", out);
  }
} finally {
  await browser.close();
  if (ownServer) ownServer.close();
}
