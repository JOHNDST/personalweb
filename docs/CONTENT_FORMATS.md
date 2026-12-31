# Content formats

Checked against the source at `9ad665c`, which matches the live site of 2026-10-19.

## What each update touches

| Update | Edit |
|---|---|
| Paper accepted | `news.md`, `researchdata`, cover image, research page theme if relevant |
| Paper gets volume or article number | `researchdata` `date` field |
| Monthly peer reviews | `news.md` and `reviewData` on the About page |
| Talk, award, funding, tool, milestone | `news.md` |
| New design project | `dataportfolio`, `public/content/<slug>.md`, images, optional 3D model |
| Project wins an award | `award` field in `dataportfolio`, and `news.md` |

## News: `public/news.md`

```md
# 2026

- `2026-07-23`
This month I've finished **3** peer reviews for **Journal A**, **Journal B**, and **Journal C**.
```

- One `# YYYY` heading per year, newest year first, newest entry first.
- The date line is exactly a dash, a space, and the date in backticks (`YYYY-MM-DD`). Text starts on the next line, with a blank line between entries. An entry that breaks this pattern silently disappears.
- Bold the key name and link it: `**[Name](https://...)**`. Do not leave empty links.
- Emoji: `:tada:` is used for awards and big milestones. The live site draws icons only for `:tada:`, `:sparkles:`, `:star:`, `:trophy:` and `:warning:`. Others show as raw text.

The badge is chosen from the wording. The first match wins, so check the badge in the preview:

| Order | Badge | Text must contain |
|---|---|---|
| 1 | REVIEW | "peer review" |
| 2 | PUBLICATION | "paper" followed by "accepted" or "published", on the same line |
| 3 | TALK | "presented", "presenting", "poster session", "conference", "workshop", "annual meeting" |
| 4 | AWARD | "award", "won", "funding", "selected", "fellow", "grant" |
| 5 | TOOL | "developed", "launched", "released", "built" |
| 6 | MILESTONE | "started", "joined", "began" |
| 7 | UPDATE | anything else |

House wording:

```md
This month I've finished **N** peer reviews for **Journal A**, and **Journal B**.
Our paper was accepted and published in **[Journal](https://doi.org/...)**
I presented my research in **[Conference 2026](https://...)**.
```

The review badge reads its number from "finished **N** peer review(s)", so keep that phrase intact.

## Peer review counts: `reviewData` in `src/pages/about/index.js`

`journals` and `completed` are parallel arrays: position N in one belongs to position N in the other. For a known journal, raise its number. For a new journal, append to the end of both. Totals, sorting and the chart are computed.

- Baseline on the live site: 64 reviews, 26 journals, most for Ecological Indicators (12). After each update, check that the total rose by exactly the number of new reviews.
- If the number of reviews is larger than the number of journals named, ask which journal had more than one.
- Reuse the existing spelling of a journal. News says "Humanities & Social Sciences Communications" while the About list uses "and".
- News entries add up to 59, and Open Research Europe (Dec 2024) is not in the About list. This gap is old. Do not "fix" it without asking.

## Papers: `researchdata` in `src/content_option.js`

```js
{
    title: "Paper title in sentence case",
    date: "Journal Name, 2026, 196, 106758",
    authors: "Yuxiang Dong, Second Author, Third Author",
    abstract: "Two or three sentence summary.",
    img: "https://.../journal-cover.jpg",
    link: "https://doi.org/..."
},
```

- `date` must be `Journal, YYYY, volume(issue), pages or article number`. The live site splits it into journal and year. Before a volume exists, use `Journal, YYYY`.
- Spell the owner's name exactly `Yuxiang Dong`. The live site bolds it, and counts a paper as first author when `authors` begins with it.
- Use the same spelling for repeat journals, because the journal count is by unique name.
- `abstract` may be `""`, which hides the abstract button.
- Array order is display order. New papers normally go first.
- Baseline on the live site: 9 papers, 4 first author, 8 journals.
- Covers: run `node scripts/fetch-covers.js` after adding a paper. It saves a 240 x 320 copy to `public/covers/` and lists it in `src/pages/publications/covers.json`. Commit both. Without a copy the page falls back to an outside image proxy.
- Research page (`src/pages/research/index.js`): each theme lists its papers with `paper("<fragment of link>", "P-0N")`. Changing a `link` can silently drop the paper from its theme. To add a paper, ask the owner which theme it belongs to, add a `paper(...)` line with the next free code, and update that theme's hand-written count in `tags` (such as "1 PAPER"). Codes in use: P-02 to P-08, D-01, D-02.
- A new journal can get its own cover style on the Research page in `STYLES`, `src/pages/research/lib/journals.js`. Without one it uses a default.

## Projects

Entry in `dataportfolio`, `src/content_option.js`:

```js
{
    title: "Project title",
    date: "June 2026",
    authors: "Yuxiang Dong, Second Author",
    img: importedImage,
    description: "One short line.",
    route: "/p/proj13_name",
    tag: "#park_design; #planting_design",
    model: "/content/proj13_name/model.glb", // optional
    award: "Prize, Year Competition",        // optional, shows a medal
},
```

- `route` must match the Markdown file name exactly, including case. Use the next number and lowercase. Never rename an existing slug, since that breaks shared links.
- `img` is imported at the top of the file from `src/images/`.
- Separate tags with `;`. Reuse existing ones: `#park_design`, `#garden_design`, `#planting_design`, `#graphic_design`, `#ecological_planning`, `#architectural_design`, `#open_space_design`, `#structure_design`, `#conceptual_planning`. A new tag creates a new filter button.
- Array order is display order.

Page at `public/content/proj13_name.md`, images in `public/content/proj13_name/`:

```md
# Project title

*Authors:  **Yuxiang Dong, Second Author**

<figure>
  <img src="./proj13_name/p1.jpg" alt="What the image shows" width="850">
  <figcaption>Figure 1. Caption.</figcaption>
</figure>

Paragraphs of text, with figures between them and numbered in order.
```

- Image paths start with `./` and are relative to the Markdown file.
- Use RGB images, not CMYK. Resize large originals before committing, because everything in `public/` is published as is.
- Give a new image version a new file name if the old one may be cached.
- After adding images, run `python3 scripts/compress-content-images.py`. It writes WebP copies to `public/content/web/` and lists them in `src/components/contentImages.json`. The Markdown keeps pointing at the originals. If you replace an image under the same name, use `--force`.
- After adding a card image, run `python3 scripts/compress-project-images.py`. It writes to `src/images/cards/`.
- After adding a model, run `node scripts/compress-models.mjs --only <name>`. It writes to `public/content/web/` and lists it in `src/components/contentModels.json`. The `model` field keeps pointing at the original.
- Commit the copies and the lists with the content.
