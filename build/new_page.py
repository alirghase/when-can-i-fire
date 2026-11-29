"""Start a question page: one real question for one country, with the live calculator for it built in.

    python3 build/new_page.py retire-in-portugal PT

Writes site/<slug>/index.html from build/page-template.html and adds the page to site/sitemap.xml. The page is a draft:
every "WRITE:" in it is for you to write. The deploy (.github/workflows/pages.yml) refuses to publish while any "WRITE:"
is left anywhere in site/, so a draft can be committed but never goes live by accident. Never overwrites a page.
"""
import datetime
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
BASE = "https://alirghase.github.io/when-can-i-fire/"


def countries():
    """{code: name} from the bundled cost-of-living data (the same rows the calculator uses)."""
    text = (SITE / "data" / "cost-of-living.js").read_text(encoding="utf-8")
    data = json.loads(text[text.index("{"):text.rindex("}") + 1])
    return {r["code"]: r["country"] for r in data["rows"]}


def main(argv):
    if len(argv) != 3:
        sys.exit(__doc__)
    slug, code = argv[1].strip().lower(), argv[2].strip().upper()
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        sys.exit(f"Slug '{slug}' must be lowercase words joined by hyphens, e.g. retire-in-portugal")
    names = countries()
    if code not in names:
        sys.exit(f"No cost-of-living data for '{code}'. Use a two-letter code from site/data/cost-of-living.js, e.g. PT")
    page = SITE / slug / "index.html"
    if page.exists():
        sys.exit(f"{page.relative_to(ROOT)} already exists; not overwriting it")

    html = (ROOT / "build" / "page-template.html").read_text(encoding="utf-8")
    html = html.replace("{{SLUG}}", slug).replace("{{CODE}}", code).replace("{{COUNTRY}}", names[code])
    page.parent.mkdir(parents=True)
    page.write_text(html, encoding="utf-8")

    sitemap = SITE / "sitemap.xml"
    sm = sitemap.read_text(encoding="utf-8")
    loc = f"{BASE}{slug}/"
    if f"<loc>{loc}</loc>" not in sm:
        today = datetime.date.today().isoformat()
        sm = sm.replace("</urlset>", f"  <url><loc>{loc}</loc><lastmod>{today}</lastmod></url>\n</urlset>")
        sitemap.write_text(sm, encoding="utf-8")

    left = html.count("WRITE:")
    print(f"Made {page.relative_to(ROOT)} for {names[code]} and added it to the sitemap.")
    print(f"Write the {left} parts marked WRITE: before pushing; until then the deploy will refuse to publish.")


if __name__ == "__main__":
    main(sys.argv)
