# Running "When can I FIRE?"

Everything needed to run, change and publish the site. Live at https://alirghase.github.io/when-can-i-fire/ · code at https://github.com/alirghase/when-can-i-fire (public, MIT).

## What it is

A one-page static website. You type what you've invested and what you add each month; it shows the year work becomes optional where you live, and a departures board of cities where it happens sooner. All the maths runs in the browser. There is no server, no database, no sign-up and no API key.

## Run it (2 minutes)

You need `git` and Python 3 (any recent version; only the standard library is used). Nothing to install: no npm, no pip.

```bash
git clone https://github.com/alirghase/when-can-i-fire.git
```

```bash
cd when-can-i-fire
```

```bash
python3 -m http.server 8000 --bind 127.0.0.1 -d site
```

Then open http://127.0.0.1:8000. Opening `site/index.html` straight from disk also works, but a local server is closer to the live site.

Tips:
- Browsers cache hard. If a change doesn't show, use a new port (8001, 8002…) or a private window.
- Your inputs are saved in the address after `#` (e.g. `#pot=50000&m=500&home=GB`), so a link reproduces a view.
- Check phone width too (375 px wide): the page must never scroll sideways.

## Files

| Path | What it is |
|---|---|
| `site/index.html` | The page: layout, text, meta tags, security policy |
| `site/play.js` | All the page logic: answer, board, map, share cards |
| `site/calc.js` | The FIRE maths (pot needed, years to get there) |
| `site/play.css`, `site/style.css` | Styles; `play.css` holds the live dark theme |
| `site/q.js`, `site/q.css` | Question pages (one search question each; none published yet) |
| `site/data/*.js` | Generated data, loaded as `window.FREEDOM_*` globals. Don't edit by hand |
| `site/vendor/` | d3, topojson-client and share icons (local copies) |
| `site/fonts/` | Unbounded, Space Grotesk, B612 Mono (SIL Open Font License) |
| `site/og.png` | Link preview image |
| `site/sitemap.xml` | For search engines |
| `build/build.py` | Rebuilds `site/data/` from the snapshots in `build/sources/` |
| `build/colmix.py` | Blends the cost-of-living estimates (UK as the baseline) |
| `build/new_page.py` | Makes a new question page from `build/page-template.html` |
| `.github/workflows/pages.yml` | Publishes `site/` to GitHub Pages |

## Rebuild the data

Only needed if a source snapshot in `build/sources/` changes. It works offline.

```bash
python3 build/build.py
```

It uses the bundled copies in `site/data/` unless fresher downloads sit in `build/cache/` (ignored by git): `cost-of-living.csv` and `fx.json`.

## Make a question page

```bash
python3 build/new_page.py retire-in-portugal PT
```

This writes `site/retire-in-portugal/index.html` and adds it to the sitemap. Every `WRITE:` placeholder must be replaced with real text; the deploy refuses to publish while any are left.

## Publish

Push to `main`. The workflow then:
1. Refuses to publish if any `WRITE:` placeholder is left in `site/`.
2. Adds `?v=<commit>` to every local `.js` and `.css` link, so visitors never get a new page with an old cached script. Only the published copy changes.
3. Uploads `site/` and deploys it to GitHub Pages (about a minute).

Known glitch: the deploy step sometimes fails with "No artifacts named github-pages". Re-running the same run can fail again; start a fresh run instead:

```bash
gh workflow run pages.yml --ref main
```

Check it's live (prints `play.js?v=` and the first 7 characters of the commit that's published):

```bash
curl -s "https://alirghase.github.io/when-can-i-fire/?nc=$(date +%s)" | grep -o -E 'play\.js\?v=[0-9a-f]{7}'
```

## Security policy (read before adding anything)

`site/index.html` has a strict Content-Security-Policy. The page may only load its own files, plus the visit counter:
- scripts: the site itself and `https://gc.zgo.at`
- images: the site itself, `data:` URLs and `https://alirghase.goatcounter.com`
- network requests: only `https://alirghase.goatcounter.com`

So any new image, font or script must be a local file in `site/` (or a `data:` URL). Anything loaded from another website will be blocked unless the policy is changed on purpose. `build/page-template.html` carries the same policy.

## Visit counter

GoatCounter (free, no cookies) on the `alirghase` account, the same dashboard as the homepage. This site's visits show as `/when-can-i-fire`. It sends the page address, referrer, screen size and country, never the inputs (those sit after `#`, which isn't sent). Visits from `localhost` and `127.0.0.1` aren't counted.

## Search Console (to finish)

1. At https://search.google.com/search-console add a **URL prefix** property (not Domain): `https://alirghase.github.io/when-can-i-fire/`
2. Choose **HTML tag** and copy its `<meta name="google-site-verification" content="…">` line.
3. Paste it into the `<head>` of `site/index.html`, push, wait for the deploy, then click **Verify**.
4. In **Sitemaps**, submit `sitemap.xml`.

## Images

What exists now:

| Image | Size | How it's made | Used for |
|---|---|---|---|
| `site/og.png` | 1200 × 630 PNG | A file | Link previews (LinkedIn, X, WhatsApp) and the README |
| Share cards (4) | 1080 × 1920 | Drawn in code on a canvas (`cardWhen`, `cardPass`, `cardWhere`, `cardTime` in `site/play.js`) | Story images people download |
| Favicon | 32 × 32 | Inline SVG in the `<head>` of `site/index.html` | Browser tab |
| World map | Any | Drawn by d3 from `site/data/map.js` | The map card |

The look, so new images match:
- **Theme:** always dark. Near-black ground (`#030305`, share cards `#050507`) with a faint 60 px grid, glass cards with hairline edges, one electric cyan-to-violet accent.
- **Colours:** text `#f3f5fa` and `#9aa2b4`; accent violet `#8f7bff` and cyan `#38f0ff`; highlight yellow `#ffc83d` (the "FIRE?" letters); map ramp red `#ff3b5c` → orange `#ff8a3d` → yellow `#ffd23d` → lime `#8dff5a` → green `#2dffc4`.
- **Type:** Unbounded (headings), Space Grotesk (body), B612 Mono (the split-flap departures-board letters).
- **Motif:** an airport departures board: split-flap letter tiles, boarding passes, "departs" in a given year.

Rules for any image added:
- Put it in `site/` and link it with a relative path (see the security policy above). Keep it small: compressed PNG, WebP or SVG.
- Never show a person's amount: share cards deliberately leave money out.
- No real people, logos or brands. Only images you have the right to publish under the repo's licence; note where each came from.
- If `og.png` changes, keep it 1200 × 630, and keep the title readable at small sizes.

## Ground rules

- Data: public, open sources only, each one named on the page and in the README with its licence.
- Places the UK Foreign Office advises against travelling to, and UN hardship-rated D/E cities, are left out of suggestions (the map still shows them).
- Not financial, tax or immigration advice; the page says so.
