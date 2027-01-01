#!/usr/bin/env node
/*
 * Gives every page of the site its own file in build/, so a direct link such
 * as /about or /p/proj1_nanyang is answered by GitHub Pages with the page
 * itself (200), not with 404.html and a "not found" status that search
 * engines skip.
 *
 *   node scripts/make-pages.js      # runs after every `yarn build`
 *
 * Each file is a copy of index.html named <route>.html; GitHub Pages serves
 * it at the address without the .html. The pages are the fixed routes in
 * src/app/routes.js and the project routes in src/content_option.js, so a new
 * page or project needs nothing here. Any other address still gets 404.html.
 *
 * `yarn deploy` also turns off Jekyll (--nojekyll): with it on, GitHub turns
 * news.md into a page of its own at /news, in place of the site's.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const BUILD = path.join(ROOT, "build");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8").replace(/^\s*\/\/.*$/gm, "");

const fixed = [...read("src/app/routes.js").matchAll(/<Route\b[^>]*?\bpath="\/([\w-]+)"/g)].map((m) => m[1]);
const projects = [...read("src/content_option.js").matchAll(/\broute:\s*["']\/(p\/[\w-]+)["']/g)].map((m) => m[1]);

const missing = projects.filter((p) => !fs.existsSync(path.join(BUILD, "content", `${p.slice(2)}.md`)));
if (!fixed.length || !projects.length || missing.length) {
  console.error(missing.length ? `No Markdown file in public/content for: ${missing.join(", ")}` : "No routes found");
  process.exit(1);
}

for (const page of [...fixed, ...projects]) {
  const file = path.join(BUILD, `${page}.html`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(path.join(BUILD, "index.html"), file);
}
console.log(`Pages: ${fixed.join(", ")} and ${projects.length} projects`);
