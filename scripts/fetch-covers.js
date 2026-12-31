#!/usr/bin/env node
/*
 * Saves a small local copy of every publication cover listed in
 * src/content_option.js (researchdata[].img), so the Publications page
 * no longer fetches each cover through an image proxy on every visit.
 *
 *   node scripts/fetch-covers.js          # fetch covers that are missing
 *   node scripts/fetch-covers.js --force  # fetch them all again
 *
 * Covers are resized to 240x320 (cover fit, white background) by the
 * wsrv.nl image service and written to public/covers/. The page finds
 * them through src/pages/publications/covers.json, keyed by the original
 * URL, so content_option.js stays exactly as it is. A paper added later
 * without a local copy still works: the page falls back to the proxy.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "src", "content_option.js");
const OUT_DIR = path.join(ROOT, "public", "covers");
const MANIFEST = path.join(ROOT, "src", "pages", "publications", "covers.json");
const force = process.argv.includes("--force");

// The cover URLs of researchdata, read as text (the module imports images,
// so it can't be required from Node).
function coverUrls() {
  const src = fs.readFileSync(DATA, "utf8");
  const start = src.indexOf("const researchdata");
  const end = src.indexOf("];", start);
  const block = src.slice(start, end);
  const urls = [...block.matchAll(/img:\s*["'](https?:\/\/[^"']+)["']/g)].map((m) => m[1]);
  return [...new Set(urls)];
}

const fileFor = (url) => `${crypto.createHash("sha1").update(url).digest("hex").slice(0, 12)}.jpg`;

async function download(url) {
  const bare = url.replace(/^https?:\/\//, "");
  const proxied = `https://wsrv.nl/?url=${encodeURIComponent(bare)}&w=240&h=320&fit=cover&bg=white&output=jpg&q=82`;
  const res = await fetch(proxied, { headers: { "User-Agent": "personalweb-covers/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get("content-type") || "";
  if (!type.startsWith("image/")) throw new Error(`not an image (${type})`);
  return Buffer.from(await res.arrayBuffer());
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const manifest = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, "utf8")) : {};
  const urls = coverUrls();
  let failed = 0;
  for (const url of urls) {
    const name = fileFor(url);
    const dest = path.join(OUT_DIR, name);
    if (!force && manifest[url] && fs.existsSync(dest)) {
      console.log(`kept     ${name}  ${url.slice(0, 70)}`);
      continue;
    }
    try {
      const buf = await download(url);
      fs.writeFileSync(dest, buf);
      manifest[url] = `covers/${name}`;
      console.log(`saved    ${name}  ${(buf.length / 1024).toFixed(1)} KB  ${url.slice(0, 70)}`);
    } catch (e) {
      failed += 1;
      console.warn(`FAILED   ${url.slice(0, 70)}: ${e.message}`);
    }
  }
  // drop entries whose paper is gone
  Object.keys(manifest).forEach((u) => {
    if (!urls.includes(u)) delete manifest[u];
  });
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`\n${Object.keys(manifest).length} of ${urls.length} covers local${failed ? `, ${failed} failed` : ""}.`);
})();
