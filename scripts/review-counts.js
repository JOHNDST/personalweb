#!/usr/bin/env node
/*
 * Checks the peer review record and totals it by journal for the About page.
 *
 *   node scripts/review-counts.js
 *
 * Reads data/reviews.csv (one row per completed review round) and
 * data/review-opening-counts.csv (journals counted before row-level records
 * were kept), and writes src/pages/about/reviewCounts.json. Only the totals
 * reach the site: ids and months stay out of the published bundle. Runs
 * before every `yarn build` and `yarn start`, and stops them if the record
 * breaks a rule. The format is described in docs/CONTENT_FORMATS.md.
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const ROWS = "data/reviews.csv";
const OPENING = "data/review-opening-counts.csv";
const OUT = path.join(ROOT, "src", "pages", "about", "reviewCounts.json");

const errors = [];

// Plain CSV, one record per line; a field with a comma is in double quotes.
function read(file, header) {
  const lines = fs.readFileSync(path.join(ROOT, file), "utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0] !== header) errors.push(`${file}:1 header must be "${header}"`);
  const width = header.split(",").length;
  return lines.slice(1).flatMap((line, i) => {
    if (!line) return [];
    const at = `${file}:${i + 2}`;
    const fields = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^",]*))(?=,|$)/g)]
      .map((m) => (m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]));
    if (fields.length !== width || fields.some((f) => !f || f !== f.trim())) {
      errors.push(`${at} needs ${width} clean fields`);
      return [];
    }
    return [{ at, fields }];
  });
}

const counts = new Map();
const add = (journal, n) => counts.set(journal, (counts.get(journal) || 0) + n);

const rounds = new Set();
const journalOf = new Map();
const rows = read(ROWS, "id,journal,revision,month");
for (const { at, fields: [id, journal, revision, month] } of rows) {
  if (!/^[A-Z]+$/.test(id)) errors.push(`${at} id must be capital letters only`);
  if (!/^\d{1,2}$/.test(revision)) errors.push(`${at} revision must be a whole number`);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) errors.push(`${at} month must be YYYY-MM, with no day`);
  const round = `${id} ${Number(revision)}`;
  if (rounds.has(round)) errors.push(`${at} ${round} is already recorded`);
  rounds.add(round);
  if (journalOf.has(id) && journalOf.get(id) !== journal) {
    errors.push(`${at} ${id} is under "${journal}" here but "${journalOf.get(id)}" above`);
  }
  journalOf.set(id, journal);
  add(journal, 1);
}

let opening = 0;
const opened = new Set();
for (const { at, fields: [journal, count] } of read(OPENING, "journal,count")) {
  if (!/^[1-9]\d*$/.test(count)) errors.push(`${at} count must be a positive whole number`);
  if (opened.has(journal)) errors.push(`${at} ${journal} is listed twice`);
  opened.add(journal);
  opening += Number(count);
  add(journal, Number(count));
}

if (errors.length) {
  console.error(`Review record has problems:\n  ${errors.join("\n  ")}`);
  process.exit(1);
}

const sorted = [...counts].sort(([a], [b]) => (a < b ? -1 : 1));
fs.writeFileSync(OUT, `${JSON.stringify(Object.fromEntries(sorted), null, 2)}\n`);
console.log(`Reviews: ${rows.length} rows + ${opening} opening = ${rows.length + opening}, ${counts.size} journals`);
