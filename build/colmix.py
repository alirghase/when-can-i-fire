"""Blend several open cost-of-living estimates into one number per country (the median).

Every estimate is "monthly spend for one person, in US dollars". They share the home country's level
(WhereNext's figure for home) and differ in how much cheaper or dearer each country is:

  wherenext  WhereNext's own country estimate (CC BY 4.0).
  worldbank  home level x World Bank household price level vs home (PPP / exchange rate, CC BY 4.0).
             Skipped when the latest year is more than three years old.
  eurostat   home level x Eurostat price level index for household consumption vs home (Europe only).
  income     home level x the price level that the country's GDP per person (PPP) predicts, fitted on the countries where
             WhereNext and the World Bank agree. Added only where WhereNext has no figure and fewer than two estimates exist.
  cities     real local prices for rent (1-bed, outside the centre), bills, internet, mobile and a
             transit pass (WhereNext city prices, median of the country's cities), plus the rest of
             the home budget at the World Bank (or Eurostat) price level.

The blended monthly_usd is the median of what is available; lo/hi give the range and `agree` says how
close they are: "close" (range within 15% of the median), "rough" (within 35%) or "wide".
The estimates are not independent (WhereNext also leans on World Bank price levels), so agreement
means "the methods agree", not "certainly right".
Stdlib only; used by server.py (dashboard) and public/tools/build.py (website).
"""
from datetime import date
from statistics import median

BASKET = ("rent1_out", "bills", "internet", "mobile", "transit")
MAX_AGE_Y = 3
LABELS = {"income": "Estimated from income level", "wherenext": "WhereNext estimate", "worldbank": "World Bank price level",
          "eurostat": "Eurostat price level", "cities": "Local rent and bills"}


def _basket_by_country(cities, home):
    """{code: (basket_usd, home_basket_usd)} using the same items for both, medians across cities."""
    by = {}
    for c in cities or []:
        items = c.get("items") or {}
        if c.get("code") and items.get("rent1_out"):
            by.setdefault(c["code"].upper(), []).append(items)
    home_cities = by.get(home)
    if not home_cities:
        return {}
    home_item = {k: median([i[k] for i in home_cities if i.get(k)]) for k in BASKET
                 if any(i.get(k) for i in home_cities)}
    out = {}
    for code, lst in by.items():
        totals, homes = [], []
        for i in lst:
            ks = [k for k in BASKET if i.get(k) and k in home_item]
            totals.append(sum(i[k] for k in ks))
            homes.append(sum(home_item[k] for k in ks))
        out[code] = (median(totals), median(homes))
    return out


GUARD = 1.0  # a World Bank price level more than e^1.0 (2.7x) above or below what income predicts is treated as broken


def price_guard(prices, gdp, rows, home="GB"):
    """Drop World Bank price levels that make no sense for a country's income, usually because the official exchange rate is
    far from the real one (Iran, Lebanon, Ethiopia before 2024) or a series broke (Liberia). Fits log(price level) against
    log(GDP per person, PPP) on countries where WhereNext and the World Bank agree within 30%, then removes any World Bank
    level more than GUARD (in logs) off that line. Returns (clean prices, model) where model(code) is the income-based level
    vs home, or None without GDP data. Countries' Eurostat levels are kept."""
    import math
    prices = {k: dict(v) for k, v in (prices or {}).items()}
    if not gdp:
        return prices, lambda code: None
    wn = {r["code"]: r.get("monthly_usd") for r in rows if r.get("monthly_usd")}
    anchor = wn.get(home)
    pts = []
    for c, p in prices.items():
        g = gdp.get(c)
        if g and p.get("vs_home") and anchor and wn.get(c) and abs(math.log(p["vs_home"] * anchor / wn[c])) < 0.3:
            pts.append((math.log(g), math.log(p["vs_home"])))
    if len(pts) < 20:
        return prices, lambda code: None
    mx = sum(x for x, _ in pts) / len(pts); my = sum(y for _, y in pts) / len(pts)
    b = sum((x - mx) * (y - my) for x, y in pts) / sum((x - mx) ** 2 for x, _ in pts); a = my - b * mx

    def model(code):
        g = gdp.get(code)
        return math.exp(a + b * math.log(g)) if g else None
    for c, p in prices.items():
        m = model(c)
        if m and p.get("vs_home") and abs(math.log(p["vs_home"] / m)) > GUARD:
            p["dropped_vs_home"] = p.pop("vs_home")
    return prices, model


def blend(rows, prices=None, cities=None, home="GB", today=None, names=None, gdp=None):
    """rows: [{code, monthly_usd, ...}] (WhereNext). prices: data_prices "countries" dict (vs_home against
    `home`). cities: list of WhereNext city-price records. names: optional {code: {"name", "region"}}; when
    given, countries WhereNext leaves out are added from the price levels alone (wherenext_usd None).
    Returns new rows; the original figure stays in wherenext_usd and every estimate is listed in `est`."""
    home = (home or "GB").upper()
    prices, model = price_guard(prices, gdp, rows, home)
    year_now = (today or date.today()).year
    anchor = next((r["monthly_usd"] for r in rows if r.get("code") == home and r.get("monthly_usd")), None)
    baskets = _basket_by_country(cities, home)
    rows = list(rows)
    if names and anchor:
        have = {(r.get("code") or "").upper() for r in rows}
        for code, p in prices.items():
            n = names.get(code)
            if code not in have and n and (p.get("vs_home") or p.get("dropped_vs_home") or (p.get("eu") or {}).get("vs_home")):
                rows.append({"code": code, "country": n.get("name", code), "region": n.get("region", ""), "monthly_usd": None})
    out = []
    for r in rows:
        r = dict(r)
        code = (r.get("code") or "").upper()
        est = {"wherenext": float(r["monthly_usd"])} if r.get("monthly_usd") else {}
        p = prices.get(code) or {}
        level = None
        if anchor:
            wb, yr = p.get("vs_home"), p.get("year")
            if wb and yr and year_now - int(yr) <= MAX_AGE_Y:
                est["worldbank"] = anchor * wb
                level = wb
            eu = (p.get("eu") or {}).get("vs_home")
            if eu:
                est["eurostat"] = anchor * eu
                level = eu if level is None else level
            if code in baskets and level is not None:
                there, at_home = baskets[code]
                rest = anchor - at_home
                if rest > 0:
                    est["cities"] = there + rest * level
        if len(est) < 2 and "wherenext" not in est and anchor and model(code) and code != home:
            # one source or none (a broken or stale World Bank level): add what the country's income predicts, so a single
            # odd figure can't stand alone; with two sources the middle value is their average
            est["income"] = anchor * model(code)
        if not est:
            continue  # no WhereNext figure and no usable price level
        vals = sorted(est.values())
        mid = median(vals)
        r["wherenext_usd"] = est.get("wherenext")
        r["monthly_usd"] = round(mid / 10) * 10
        r["est"] = {k: round(v / 10) * 10 for k, v in est.items()}
        r["n"] = len(vals)
        r["lo"], r["hi"] = round(vals[0] / 10) * 10, round(vals[-1] / 10) * 10
        spread = (vals[-1] - vals[0]) / mid if mid else 0
        r["agree"] = None if len(vals) < 2 else "close" if spread <= 0.15 else "rough" if spread <= 0.35 else "wide"
        out.append(r)
    return out


def describe():
    return {"method": "median", "labels": LABELS, "basket": list(BASKET), "max_age_years": MAX_AGE_Y}


def city_costs(rows, prices=None, wn_cities=None, metros=None, un=None, places=None, home="GB", today=None, gdp=None):
    """Monthly costs for one person in individual cities, in US dollars.

    rows: blended country rows (from blend). wn_cities: WhereNext city-price records. metros: {code: [{city, index}]}
    (whole-city price level, country average = 100, e.g. BEA regional price parities). un: [{code, city, total}] from
    the UN ICSC retail price index (New York = 100, rent included, an international-staff lifestyle).
    places: [{code, city, lat, lon, pop, capital}].

    local_usd: living like a local. WhereNext cities: their real rent, bills, internet, mobile and transit, plus the
    rest of the home budget at the country's price level (as in blend). Metro areas: the country figure x the metro's
    price level. None when the city has no local data (the country figure applies).
    expat_usd: an expat-style life. New York's local cost x the UN index / 100, with New York's local cost taken from
    the US figure x New York's metro price level.
    """
    home = (home or "GB").upper()
    prices, _ = price_guard(prices, gdp, [dict(r, monthly_usd=r.get("wherenext_usd")) for r in rows], home)
    year_now = (today or date.today()).year
    by = {r["code"]: r for r in rows}
    anchor = (by.get(home) or {}).get("wherenext_usd") or (by.get(home) or {}).get("monthly_usd")
    out = {}

    def rec(code, city):
        k = (code, city)
        if k not in out:
            out[k] = {"code": code, "city": city, "local_usd": None, "local_how": None, "expat_usd": None, "expat_index": None}
        return out[k]

    # living like a local: WhereNext city prices
    home_items = {}
    for c in wn_cities or []:
        if c.get("code", "").upper() == home:
            for k in BASKET:
                if (c.get("items") or {}).get(k):
                    home_items.setdefault(k, []).append(c["items"][k])
    home_item = {k: median(v) for k, v in home_items.items()}
    # Cities that only list 3-bed rents: a 1-bed is taken as the usual 1-bed / 3-bed ratio across cities that list both
    pairs = [c["items"]["rent1_out"] / c["items"]["rent3_out"] for c in wn_cities or []
             if (c.get("items") or {}).get("rent1_out") and c["items"].get("rent3_out")]
    one_of_three = median(pairs) if pairs else 0.6
    for c in wn_cities or []:
        code, items = c.get("code", "").upper(), dict(c.get("items") or {})
        guessed = False
        if not items.get("rent1_out") and items.get("rent3_out"):
            items["rent1_out"], guessed = items["rent3_out"] * one_of_three, True
        p = prices.get(code) or {}
        level = p.get("vs_home") if p.get("vs_home") and p.get("year") and year_now - int(p["year"]) <= MAX_AGE_Y else (p.get("eu") or {}).get("vs_home")
        ks = [k for k in BASKET if items.get(k) and k in home_item]
        r = rec(code, c["city"])
        r["items"] = True
        if anchor and level and "rent1_out" in ks:
            rest = anchor - sum(home_item[k] for k in ks)
            if rest > 0:
                r["local_usd"] = round((sum(items[k] for k in ks) + rest * level) / 10) * 10
                r["local_how"] = "city prices" + (" (1-bed rent from 3-bed)" if guessed else "")
    # whole-city price levels (rent included) against the country average
    for code, lst in (metros or {}).items():
        base = (by.get(code) or {}).get("monthly_usd")
        for m in lst:
            r = rec(code, m["city"])
            if base and r["local_usd"] is None:
                r["local_usd"] = round(base * m["index"] / 100 / 10) * 10
                r["local_how"] = "metro price level"
            r["metro_index"] = m["index"]
    # expat-style: UN international-staff price index, New York = 100
    us = (by.get("US") or {}).get("monthly_usd")
    ny = next((m["index"] for m in (metros or {}).get("US", []) if m["city"] == "New York"), 112.6)
    ny_usd = us * ny / 100 if us else None
    for u in un or []:
        if u.get("code") and u.get("total") and ny_usd:
            r = rec(u["code"], u["city"])
            r["expat_usd"] = round(ny_usd * u["total"] / 100 / 10) * 10
            r["expat_index"] = u["total"]
    # coordinates; every capital is listed even without city data
    for p in places or []:
        r = rec(p["code"], p["city"])
        r.update({"lat": p["lat"], "lon": p["lon"], "pop": p.get("pop") or 0, "capital": bool(p.get("capital"))})
    res = [r for r in out.values() if r.get("lat") is not None and r["code"] in by]
    return sorted(res, key=lambda r: (r["code"], not r.get("capital"), -(r.get("pop") or 0)))
