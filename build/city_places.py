#!/usr/bin/env python3
"""One-off: pick city coordinates from Natural Earth populated places (public domain) for the city dataset.

  curl -o /tmp/ne10.geojson https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_populated_places_simple.geojson
  python3 -I build/city_places.py /tmp/ne10.geojson

Writes static/data/city-places.json: every country capital, plus each city that has cost data
(WhereNext city prices, US metro price levels, UN duty stations), matched by country and name.
"""
import csv, json, sys, unicodedata
from pathlib import Path

DATA = Path(__file__).resolve().parent / "sources" / "data"
UN_FIX = {"cabo verde": "CV", "macao": "MO", "cote d'ivoire": "CI", "sao tome and principe": "ST", "turkey": "TR"}
ALIAS = {"washington dc": "washington, d.c.", "kuwait city": "kuwait", "san jose": "san jose", "port of spain": "port-of-spain",
         "sanaa": "sanaa", "kyiv": "kiev", "macau": "macau", "hong kong": "hong kong", "minneapolis": "minneapolis",
         "raleigh": "raleigh", "riverside": "riverside", "the hague": "the hague", "palikir": "palikir", "nuku'alofa": "nukualofa",
         "lome": "lome", "noumea": "noumea", "ho chi minh city": "ho chi minh city", "chisinau": "chisinau", "copenhagen": "kobenhavn", "penang": "george town"}
MANUAL = {("MX", "Playa del Carmen"): (20.63, -87.08, 304000), ("VG", "Road Town"): (18.43, -64.62, 15000)}


def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return s.replace("'", "").replace(".", "").replace("-", " ").strip()


def main(path):
    feats = [f["properties"] for f in json.load(open(path))["features"]]
    countries = json.loads((DATA / "countries.json").read_text())["countries"]
    name2 = {v["name"].lower(): k for k, v in countries.items()}
    by_cc = {}
    for p in feats:
        cc = (p.get("iso_a2") or "").upper()
        if len(cc) == 2 and cc != "-9":
            by_cc.setdefault(cc, []).append(p)

    def find(cc, city):
        cands = by_cc.get(cc, [])
        want = norm(ALIAS.get(city.lower(), city))
        hit = [p for p in cands if norm(p["name"]) == want or norm(p.get("nameascii")) == want or norm(p.get("namealt")) == want]
        if not hit:
            hit = [p for p in cands if want and (norm(p["name"]).startswith(want) or want.startswith(norm(p["name"])))]
        return max(hit, key=lambda p: p.get("pop_max") or 0) if hit else None

    out, seen = [], set()

    def add(cc, city, p, capital):
        key = (cc, city)
        if key in seen:
            return
        seen.add(key)
        out.append({"code": cc, "city": city, "lat": round(p["latitude"], 3), "lon": round(p["longitude"], 3),
                    "pop": p.get("pop_max") or 0, "capital": bool(capital)})

    caps = {}
    for p in feats:
        cc = (p.get("iso_a2") or "").upper()
        if p.get("adm0cap") == 1 and len(cc) == 2 and cc not in caps and p.get("featurecla") == "Admin-0 capital":
            caps[cc] = p
    missing = []
    wanted = []  # (cc, city)
    for r in csv.DictReader(open(DATA / "un-icsc-price-index-2025-12.csv")):
        cc = UN_FIX.get(r["country"].lower()) or name2.get(r["country"].lower())
        wanted.append((cc, r["duty_station"]))
    for c in json.loads((DATA / "world-city-prices.json").read_text())["cities"]:
        wanted.append((c["code"].upper(), c["city"]))
    for c in json.loads((DATA / "city-price-index.json").read_text())["countries"]["US"]:
        wanted.append(("US", c["city"]))
    for cc, city in wanted:
        p = find(cc, city) if cc else None
        if not p and (cc, city) in MANUAL:
            la, lo, pop = MANUAL[(cc, city)]
            p = {"latitude": la, "longitude": lo, "pop_max": pop, "adm0cap": 0}
        if p:
            add(cc, city, p, p.get("adm0cap") == 1)
        else:
            missing.append(f"{cc}:{city}")
    for cc, p in caps.items():
        if not any(o["code"] == cc and o["capital"] for o in out):
            add(cc, p["name"], p, True)
    (DATA / "city-places.json").write_text(json.dumps({
        "about": "City coordinates and capitals from Natural Earth 1:10m populated places (public domain).",
        "source": {"name": "Natural Earth", "url": "https://www.naturalearthdata.com", "licence": "Public domain"},
        "cities": sorted(out, key=lambda o: (o["code"], not o["capital"], -o["pop"]))}, ensure_ascii=False, indent=0) + "\n")
    print(len(out), "places;", len(caps), "capitals; not matched:", missing)


if __name__ == "__main__":
    main(sys.argv[1])
