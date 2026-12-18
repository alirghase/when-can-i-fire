# When can I FIRE?

**[Open it: alirghase.github.io/when-can-i-fire](https://alirghase.github.io/when-can-i-fire/)**

FIRE means Financial Independence, Retire Early: having enough invested that work becomes optional. This free website takes the amount you've invested and shows you, on an airport-style departures board, the cities where you could stop working today and the year you could stop everywhere else.

![When can I FIRE?](site/og.png)

No sign-up, no cookies. The only network request is a [GoatCounter](https://www.goatcounter.com) page-view count (page address, referrer, country, screen size). Everything you type stays in your browser: it sits after the `#` in the address, which is never sent.

## What it shows

- **Departures board:** 229 cities (88 priced like a local, 168 expat-style), with the year work becomes optional in each, the monthly cost and how long your pot would last there. You can view it living like a local or expat-style, and compare any two cities.
- **Your FIRE journey:** six levels (Safety net, One year free, Coast FIRE, Halfway, FIRE, Fat FIRE) with the year you reach each, two rings that close as you near your next level and your number, what your pot could pay you each month today, and a small celebration when you pass a level. On your own computer with Trading 212 connected, it also shows your accounts side by side and your overall gain.
- **Cities you can live in:** 15 of the world's best-known places (Bangkok, Kuala Lumpur, Mexico City, Cape Town, Seoul, Lisbon, Tokyo, Madrid, Rome, Berlin, Dubai, Paris, Singapore, New York, London), each unlocked when what your pot can pay you each year, at the rate you take out, covers a year of living like a local there (yearly cost ÷ rate), priced for your household, lifestyle and own spending. Each locked city shows how much is still to go and the year you'd reach it. The first time your pot covers a new one you get "You can now live in …" with confetti, and, if you press **Notify me** and allow it, a browser notification (while the page is open). Changing your plan (rate, household, lifestyle, spending) starts quietly again rather than celebrating; dropping clearly below a city (under 95% covered) lets it be celebrated again when you're back.
- **Your answer:** the year work becomes optional where you live (or anywhere you pick), where on the board it happens sooner, and how much of your number you have (the pot you need: yearly costs ÷ the rate you take out).
- **Make it yours:** use your own yearly spending (translated to local prices everywhere), a Lean, Regular or Fat lifestyle, your age, how fast you expect your pot to grow (2 to 5% a year above inflation), and £, $ or €.
- **Your pot, year by year:** a chart of what you put in and what growth adds, the year it crosses your number, and where each level falls along the way (with a table view).
- **Other ways to get there:** Coast FIRE, Barista FIRE and pension ages.
- **Why 4%?:** every 40-year US retirement since 1871 at your rate.
- **A month in a city:** what your pot pays for in rent, bills and the rest.
- **Share cards:** four images for your story (when work becomes optional, a boarding pass, where you could stop, and the time your pot buys), never with your amount on them.
- **More detail,** closed until you open it: how long your pot already lasts, how you compare with UK households your age, other ways to get there, why 4%, and how it's worked out.

## All your accounts in one place (on the website)

Invest in more than one place? Under "Investment value", press **Add your accounts** and add each one: Trading 212, Freetrade, Hargreaves Lansdown, Vanguard, AJ Bell, a pension, crypto, cash. For each, say what type it is (ISA, Lifetime ISA, pension, general account, cash, crypto) and whose it is (yours, your partner's, or joint). Then the FIRE answer uses the total.

- **Type the value,** or **read your broker's file:** download your holdings as a CSV from the broker's website and pick it. It's read on your device, never uploaded. Most brokers' column names are recognised (prices in pence too); you can correct which column is which, and there's a template for anything else.
- **Mine / Partner's / Both** picks whose money counts. Joint accounts count half each.
- **Pensions** can be left out of the FIRE pot, since you can't take them before 55 (57 from April 2028).
- **Gains** in general accounts and crypto are flagged, because capital gains tax can apply above the £3,000 yearly allowance when you sell.
- **Backup:** download your accounts as a file locked with a passphrase (AES-256, key from PBKDF2-SHA-256 with 600,000 rounds), to move them to another device. Without the passphrase it can't be opened.

- **Trading 212 with an API key:** choose **Connect with a key** and paste a key and secret (tick Account data, Portfolio and the History boxes; leave the order boxes off). Trading 212 doesn't let web pages read its API directly, so the request goes through a small relay (`relay/worker.js`, on Cloudflare) that only reads, only answers this site, and stores and logs nothing. The key is used once and never saved.

Apart from that, everything stays in your browser's storage and nothing is sent anywhere.

## Your real pot, live from Trading 212 (on your own computer)

The public website never sees your money. To have it use your real Trading 212 pot, run your own private copy:

1. **Download** this project (green **Code** button → **Download ZIP**) and unzip it.
2. **Start it:** on a Mac double-click `start-mac.command`; on Windows double-click `start-windows.bat`. It opens at http://127.0.0.1:8213. (Mac: `bash local/install-mac.sh` once keeps it running in the background and starts it when you log in.)
3. **Press Connect** and paste a Trading 212 API key and secret (Settings → API (Beta) → Generate API key, tick **Account data** and **Portfolio**). One key per account: ISA, Invest, or both.

"Investment value" then fills itself in with your ISA and Invest totals (holdings at today's prices plus uninvested cash, before tax) and updates every minute, so the answer, the chart and the map use your real pot. Type your own amount any time; a link puts the live total back.

- Your key is saved in `local/config.json` on your computer (readable by you only, never committed) and sent only to Trading 212. The page never gets it back.
- It listens on 127.0.0.1 only, refuses requests from other websites, and doesn't load the visit counter.
- The key only needs **Account data**, so it can't trade or move money. If one ever leaks, delete it in Trading 212.
- **Holding shares for someone else** (a parent, a child)? Press **Not all yours?**, name them and say how many shares of each holding are theirs. Then a **Mine / theirs / Both** switch picks whose money the FIRE answer counts; cash always counts as yours. This needs the key's **Portfolio** permission as well. Rules written for the Live investment tracker (`gifts` and `gift_name` in its `config.json`) work here too.
- Pensions and SIPPs aren't visible through the Trading 212 API. For gains in your Invest account, it reminds you that capital gains tax can apply when you sell; ISA money is tax-free.

### A small live card

Open **http://127.0.0.1:8213/widget/** for a narrow card that shows your pot, how it moved today and how far you are from your next FIRE level (it shows your FIRE levels after you've opened the main page once). On a Mac, open it in Safari and choose **File → Add to Dock** to keep it as its own small window, or pin the tab. The **Hide** button blurs the amounts. Under the progress bar, **the FIRE number for…** picker chooses what the percentage is measured against: the main page's own number (named by its place, for example "the UK, your own spending"), any of the 15 cities, or an amount you type. It shows the £ figure it uses, is remembered in `local/config.json`, and the phone widget follows your own number or amount, but never a city (a city's target is public, so its percentage on the password-free phone address would give your pot away). The phone shows only the name, never a £ figure.

"Today" is today's value minus the value saved yesterday, minus any money you paid in or took out since (so a deposit doesn't look like a gain). It appears once the tracker has saved a value yesterday for every account (so it stays blank after a day the tracker didn't run, rather than showing a multi-day move) and your history has loaded; if shares are held for someone else, it's an estimate for your part. Like everything else here, it only runs on your own computer: the public site shows an explanation instead of figures.

On your phone: `snapshot/` has a tiny private Cloudflare Worker that holds a note of these figures (never your key) for an iPhone widget, written from your Mac every 5 minutes. It is off until you add your Worker's address to `local/config.json`: see [snapshot/README.md](snapshot/README.md).

### Your Trading 212, in depth

The link **Your Trading 212 in depth** (under "Investment value") opens a page that reads your whole Trading 212 history and works out, on your computer:

- **What you put in and what it became**, against the same deposits put into an index fund on the same days (global, US or developed-world; prices from Yahoo Finance).
- **Your yearly return**: money-weighted (XIRR) per account and together, and where the growth came from (prices and currency, dividends, interest, fees). A time-weighted return builds up from the daily values the tracker keeps.
- **ISA allowance** used and left this tax year (flexible ISA rules: money taken out can go back in the same year), and earlier years.
- **Capital gains tax** for the Invest account with HMRC's matching rules (same day, 30 days, Section 104 pool): gains by tax year, allowance left, tax at basic and higher rates, "if you sold everything today", and every sale with how it was matched.
- **Dividends and interest**: each month, by holding, by tax year, and a forecast for the next 12 months.
- **Fees**: currency conversion, stamp duty and others, and the FX fee as a share of foreign trades.
- **Where your money sits**: by holding, fund or share, ISA or taxable, currency and where it's registered. Plus holdings, pies, orders waiting, and a searchable list of everything that happened.
- **For your plan**: your saving pace over the last 12 months, with a button to use it as "Adding each month".
- **Alerts on this Mac**: a notification when your pot (your part) passes a FIRE level, unlocks a city ("You can now live in Bangkok"), a round number (every £5,000 by default), an amount you pick, or a new high. Each tells you once.

It needs more of the key's read-only permissions: tick **History** (orders, dividends, transactions) as well, and optionally **Metadata**, **Pies** and **Orders (read)**. The page lists what your key can see and what to tick. History is kept in `local/cache/` (readable by you only, never committed) and refreshed every 6 hours within Trading 212's rate limits. Estimates to help you check and plan, not tax advice.

## Install it as an app

In Chrome or Edge, press the install icon at the right of the address bar (or menu → Cast, save and share → Install page as app). On an iPhone, Share → Add to Home Screen. It opens in its own window, with its own icon, like any other app.

## Where the numbers come from

All sources are open, and each figure says where it came from on the page.

| What | Source | Licence |
|---|---|---|
| Country cost of living | Middle of up to four estimates: WhereNext, World Bank price levels (PPP), Eurostat price levels, and real local rent and bills | CC BY 4.0 |
| Sense check | World Bank GDP per person (PPP): price levels that clash with a country's income are dropped | CC BY 4.0 |
| City prices | WhereNext city prices (rent, bills, transport) | CC BY 4.0 |
| US cities | BEA regional price parities, 2024 | Public domain |
| Expat-style costs | UN International Civil Service Commission retail price index for UN staff, December 2025 | Quoted with attribution |
| Exchange rates | European Central Bank | Free reuse |
| Withdrawal history | Robert Shiller's US market data, January 1871 to June 2023 | Public domain |
| UK wealth by age | ONS Wealth and Assets Survey, 2020 to 2022 (accredited status suspended by the statistics regulator in June 2025, so a rough guide) | Open Government Licence |
| Map and city locations | Natural Earth | Public domain |
| Places left out of suggestions | UK Foreign Office travel advice (countries the UK advises against all, or all but essential, travel to; snapshot 29 Nov 2026) and the UN ICSC hardship classification of cities (D and E) | Open Government Licence v3.0; quoted with attribution |

## Limits

- Money only: visas, healthcare and tax abroad aren't included.
- All figures are in today's money. Growth is assumed at 4% a year above inflation unless you pick 2, 3 or 5%: an assumption, not a promise.
- The 4% rule comes from US history, which was kinder than most countries'.
- Not financial, tax or immigration advice.

## Feedback

Spotted a city that looks wrong, or have an idea? [Open an issue](https://github.com/alirghase/when-can-i-fire/issues).

## For developers

The site is plain HTML, CSS and JavaScript in `site/`, with no build step needed to run it: open `site/index.html`.

The bundled data in `site/data/` is generated from the dated snapshots in `build/sources/`:

```
python3 build/build.py
```

`build/colmix.py` blends the cost-of-living estimates.

Your accounts across brokers: `site/accounts.js` (the page), with pure functions in `site/portfolio/` (`csv.js` reads broker files, `model.js` adds up accounts, `vault.js` locks backups) checked by `test/portfolio.test.js`.

The live-pot server is `local/server.py` (Python standard library only), with the Trading 212 history sync in `local/t212_history.py` and notifications in `local/alerts.py`; checks are in `local/test_*.py` (`python3 -m unittest discover -s local`). The page side is `site/live.js` and `site/t212/`, which do nothing on the public site. `site/t212/calc.js` holds every Trading 212 sum as pure functions (browser and Node), checked in `test/t212.test.js`.

The sums in `site/calc.js` have checks in `test/` (each compares a shortcut formula with a slow month-by-month version). Run them with `node --test`; the deploy runs them too and stops if any fail.

Question pages answer one real search question each, with the live calculator for that country built in (`site/q.js`):

```
python3 build/new_page.py retire-in-portugal PT
```

This writes `site/retire-in-portugal/index.html` from `build/page-template.html` and adds it to `site/sitemap.xml`. Every part starting `WRITE:` is for you to write; the deploy refuses to publish while any are left in `site/`. GitHub Pages publishes `site/` on every push to `main` (see `.github/workflows/pages.yml`).

## Licence

Code: MIT. Data: see the table above. Fonts: Inter and B612 Mono, both under the SIL Open Font License (on Apple devices the page uses the built-in San Francisco) (`site/fonts/`).
