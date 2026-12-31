# Agent brief: Yuxiang Dong's personal website

Live site: https://johndst.github.io/personalweb/ (GitHub Pages, `gh-pages` branch). Source: `master`. This repo is public, so never commit secrets, drafts, or anything the owner has not cleared for publication.

## STATUS: WAITING FOR SOURCE. DO NOT DEPLOY.

The live site was deployed on 2026-10-19 (`gh-pages` commit `1831f8b`) from source that was never pushed. `master` stops at 2026-04-29 (`367ebc3`) and is an older design. Building and deploying from it would erase the live redesign. Until the owner delivers the newer source:

- Do not run `yarn deploy` or push to `gh-pages`.
- Do not edit site content or components on the old source. Collect update requests in the conversation and apply them after the source arrives.
- Never merge `gh-pages` into a source branch. It holds build output only.

Once the source arrives, work through "When the source arrives" below, then delete this section.

## Your job

The owner sends updates in plain words (a paper, a news item, a talk, a review count, a project, images). You turn them into correctly formatted content, check the result, show a preview, and deploy after approval. Read `docs/CONTENT_FORMATS.md` before editing content: it has the exact format, every place each kind of update must touch, and templates.

## Stack

React 18, Create React App (`react-scripts` 5), React Router with base path `/personalweb`, three.js, Tailwind and Bootstrap. No CI and no tests: `yarn deploy` from a checkout is the only publishing route.

| Command | Use |
|---|---|
| `yarn install --frozen-lockfile` | Install. Use yarn, because the deploy script calls it. |
| `yarn start` | Dev server at `/personalweb` |
| `yarn build` | Production build into `build/` |
| `yarn deploy` | Builds, copies `index.html` to `404.html` (makes deep links work), pushes `build/` to `gh-pages` |

## Where things live

| Path | Content |
|---|---|
| `public/news.md` | All news entries |
| `src/content_option.js` | Papers (`researchdata`), projects (`dataportfolio`), home intro, research interests, social links |
| `src/pages/about/index.js` | Bio text and peer review counts (`reviewData`) |
| `src/pages/research/index.js` | Research themes and demos |
| `public/content/<slug>.md` | Project pages, with images and 3D models in a sibling folder |

## Update workflow

1. Sync: fetch `master` and `gh-pages`. If `gh-pages` has a deploy that no source commit accounts for, stop and tell the owner.
2. Edit every place the update touches, following `docs/CONTENT_FORMATS.md`. Keep the diff limited to the request.
3. Verify: `yarn build`, serve `build/` under `/personalweb/`, open the changed pages at desktop (1280px) and phone (390px) width, and check for page errors, broken images and correct totals.
4. Preview: show the owner screenshots and a short list of what changed.
5. Wait for the owner's approval.
6. Commit and push the source first, then deploy from that same commit. Source and live site must never drift apart again.
7. Confirm: load the live site and check the change is there (Pages takes a minute or two, and browsers may cache).

To undo a bad deploy, revert the source commit and deploy again. Do not force-push `gh-pages`.

## Content rules

- Never invent or guess facts: titles, author order, volume, article number, DOI, dates, awards, counts. Check papers against the DOI or publisher page. Ask when something is missing or conflicts.
- A paper is news only once accepted. Do not publish work under review, reviewer comments, or manuscript titles from peer review.
- Keep the owner's wording. Fix clear typos in new text and mention it. Do not rewrite existing text unasked.
- Match the existing voice: short, first person, plain. No em dashes in new text.
- Personal details (bio, degree status, email, photo) change only on explicit request.
- Do not change design, dependencies, lockfiles or existing URLs as a side effect of a content update.

## When the source arrives

1. Fetch the branch the owner names, and check the changed files for secrets before going further.
2. Install, build, and compare with live: `news.md`, `content/`, `covers/`, page text and screenshots. Expect no difference except hashes. Report anything that differs.
3. Resolve every item marked CONFIRM in `docs/CONTENT_FORMATS.md`, and correct the paths and commands in this file.
4. With the owner's OK, merge to `master`.
5. Save the install steps as the cloud environment's setup script.
6. Remove the STATUS section above, then apply any queued updates.
