// Small copies of the project images, made by
// scripts/compress-project-images.py. They are found by the original
// file's name, so content_option.js keeps importing the originals; an
// image without a copy is used as it is. Each image may have two: <name>
// (covers the card's picture at ~2.7x density) and <name>-640 (at 2x).
const ctx = require.context("./", false, /\.webp$/);

const COPIES = Object.fromEntries(
  ctx.keys().map((key) => {
    const mod = ctx(key);
    return [key.replace(/^\.\//, "").replace(/\.webp$/, ""), typeof mod === "string" ? mod : mod.default];
  })
);

// bundled files are named <name>.<hash>.<ext>
const nameOf = (url) => url.split("/").pop().split(".")[0];

/** The small copy of a project image URL, or the URL itself. */
export function cardImage(url) {
  if (typeof url !== "string" || url.startsWith("data:")) return url;
  return COPIES[nameOf(url)] || url;
}

/** The copy for pictures up to 400 device pixels tall (or the one above). */
export function cardImageSmall(url) {
  if (typeof url !== "string" || url.startsWith("data:")) return url;
  return COPIES[`${nameOf(url)}-640`] || cardImage(url);
}
