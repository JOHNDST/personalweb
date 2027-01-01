# Agent brief: Yuxiang Dong's personal website

Live site: https://johndst.github.io/personalweb/ (GitHub Pages, `gh-pages` branch). Source: `master`. This repo is public, so never commit secrets, drafts, or anything the owner has not cleared for publication.

## Your job

The owner sends updates in plain words (a paper, a news item, a talk, a review count, a project, images). You turn them into correctly formatted content, check the result, show a preview, and deploy after approval. Read `docs/CONTENT_FORMATS.md` before editing content: it has the exact format, every place each kind of update must touch, and templates.

## Stack

React 18, Create React App (`react-scripts` 5), React Router with base path `/personalweb`, three.js, Tailwind and Bootstrap. No CI and no tests: `yarn deploy` from a checkout is the only publishing route.

| Command | Use |
|---|---|
| `yarn install --frozen-lockfile` | Install. Use yarn, because the deploy script calls it. |
| `yarn start` | Dev server at `/personalweb` |
| `yarn build` | Production build into `build/`, with one HTML file per page (`scripts/make-pages.js`) so direct links return 200 |
| `yarn deploy` | Builds, copies `index.html` to `404.html` (for unknown addresses), pushes `build/` to `gh-pages` with Jekyll off. Keep `--nojekyll`: without it GitHub replaces `/news` with its own rendering of `news.md` |

Run the matching script after the change it covers. Without its script, new media still shows, but loads the heavy original.

| Script | Run after |
|---|---|
| `node scripts/fetch-covers.js` | Adding a paper or changing its cover |
| `python3 scripts/compress-content-images.py` | Adding images to a project page (needs Pillow and numpy) |
| `python3 scripts/compress-project-images.py` | Adding a portfolio card image (needs Pillow) |
| `node scripts/compress-models.mjs --only <name>` | Adding a 3D model |
| `node scripts/review-counts.js` | Changing the review record (also runs before every build) |
| `node scripts/purge-bootstrap.mjs` | Using a Bootstrap class the site has not used before |

Baseline: `master` at `9ad665c` rebuilds the 2026-10-19 live site exactly (checked 2026-12-31; only bundle hashes in file names differ).

## Where things live

| Path | Content |
|---|---|
| `public/news.md` | All news entries |
| `src/content_option.js` | Papers (`researchdata`), projects (`dataportfolio`), home intro, research interests, social links |
| `src/pages/about/index.js` | Bio text |
| `data/reviews.csv`, `data/review-opening-counts.csv` | Long-term peer review record. The About page totals come from it |
| `src/pages/research/index.js` | Research themes, demos and the papers listed under each theme |
| `public/content/<slug>.md` | Project pages, with images and 3D models in a sibling folder |

## Update workflow

1. Sync: fetch `master` and `gh-pages`. If `gh-pages` has a deploy that no source commit accounts for, stop and tell the owner.
2. Edit every place the update touches, following `docs/CONTENT_FORMATS.md`. Keep the diff limited to the request.
3. Verify: `yarn build`, serve `build/` under `/personalweb/`, open the changed pages at desktop (1280px) and phone (390px) width, and check for page errors, broken images and correct totals.
4. Preview: show the owner screenshots and a short list of what changed.
5. Wait for the owner's approval.
6. Commit and push the source first, then deploy from that same commit. Source and live site must never drift apart again.
7. Confirm: load the live site and check the change is there (Pages takes a minute or two, and browsers may cache. Direct links to changed pages should return status 200).

To undo a bad deploy, revert the source commit and deploy again. Do not force-push `gh-pages`.

## Content rules

- Never invent or guess facts: titles, author order, volume, article number, DOI, dates, awards, counts. Check papers against the DOI or publisher page. Ask when something is missing or conflicts.
- A paper is news only once accepted. Do not publish work under review, reviewer comments, or manuscript titles from peer review.
- Peer review is confidential. Never add manuscript titles, manuscript numbers or exact review days to the repo or site. Never try to resolve a review id to a title, or ask for the mapping.
- Keep the owner's wording. Fix clear typos in new text and mention it. Do not rewrite existing text unasked.
- Match the existing voice: short, first person, plain. No em dashes in new text.
- Personal details (bio, degree status, email, photo) change only on explicit request.
- Do not change design, dependencies, lockfiles or existing URLs as a side effect of a content update.
