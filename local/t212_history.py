"""Your full Trading 212 history, kept on this computer, for the "Your Trading 212" page (site/t212/).

It reads, and only reads (GET), these Trading 212 endpoints for each account and saves the answers in local/cache/ (readable
by you only, never in git). The page does all the sums itself (site/t212/calc.js); this file just fetches and keeps.

  history: orders, dividends, transactions   paged, 50 a page, 20 calls a minute per account     every 6 hours
  pies, pending orders                       1 call every 30 s / 5 s                              every 6 hours
  instruments (type: ETF or share, currency) 1 call every 50 s, ~15,000 rows; we keep yours        once a day
  a daily value snapshot (for the time-weighted return)                                           every refresh

The first run walks every page (about 2 minutes for 2,000 orders); later runs stop at the first page with nothing new, and
once a week it walks everything again. Which permissions your key has is learnt from the answers: a 403 means not ticked.

Benchmark prices (an index fund's daily closes, to compare against) come from Yahoo Finance's public chart endpoint and are
cached for a day. Nothing about you is sent there: only the fund's symbol and a date range.
"""
import json
import os
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ENDPOINTS = {  # what the page calls it -> Trading 212 path, and the item id that makes each row unique
    "orders": "/equity/history/orders",
    "dividends": "/equity/history/dividends",
    "transactions": "/equity/history/transactions",
}
# The permission to tick when making the key in Trading 212 (Settings > API), for each kind of data
# (Trading 212's names for them can change a little; these are the ones shown when making a key, Dec 2026)
PERMISSION = {"orders": "History (orders)", "dividends": "History (dividends)", "transactions": "History (transactions)",
              "pies": "Pies (read)", "pending": "Orders (read)", "instruments": "Metadata", "positions": "Portfolio",
              "summary": "Account data"}
PAGE_GAP_S = 3.2        # 20 calls a minute per account on history endpoints (docs, Dec 2026), with a little room
FULL_EVERY_S = 7 * 86400
EVERY_S = 6 * 3600
MAX_PAGES = 1000        # 50,000 rows: a safety stop
BENCHMARKS = {"VWRP.L": "Global shares (Vanguard FTSE All-World)", "VUAG.L": "US shares (Vanguard S&P 500)",
              "SWDA.L": "Developed world (iShares MSCI World)"}


def item_id(kind, it):
    if not isinstance(it, dict):
        return None
    if kind == "orders":
        f, o = it.get("fill") or {}, it.get("order") or {}
        return f"f{f['id']}" if f.get("id") is not None else (f"o{o['id']}" if o.get("id") is not None else None)
    ref = it.get("reference")
    if ref:
        return str(ref)
    return f"{it.get('type', '')}|{it.get('dateTime') or it.get('paidOn')}|{it.get('amount')}|{it.get('ticker', '')}"


def strip(path):
    return path.replace("/api/v0", "", 1) if isinstance(path, str) and path.startswith("/api/v0") else path


def code_of(e):
    c = getattr(e, "code", None)
    return c if isinstance(c, int) else None


def sync_one(get, kind, store, now=None, sleep=time.sleep, gap=PAGE_GAP_S, max_pages=MAX_PAGES):
    """Bring one account's copy of one history list up to date. store: {"items": {id: item}, "complete", "full_at"}.
    get(path) returns Trading 212's JSON or raises (urllib HTTPError). Returns the number of new rows."""
    now = now or time.time()
    items = store.setdefault("items", {})
    full = not store.get("complete") or now - (store.get("full_at") or 0) > FULL_EVERY_S
    path, pages, new = ENDPOINTS[kind] + "?limit=50", 0, 0
    while path and pages < max_pages:
        if pages:
            sleep(gap)
        try:
            page = get(path)
        except Exception as e:  # noqa: BLE001
            if code_of(e) == 429:  # slow down: wait for the limit to reset, then try this page once more
                reset = getattr(e, "headers", None) and e.headers.get("x-ratelimit-reset")
                wait = max(5.0, min(70.0, float(reset) - time.time())) if reset and str(reset).isdigit() else 61.0
                sleep(wait)
                page = get(path)
            else:
                raise
        pages += 1
        rows = page.get("items", []) if isinstance(page, dict) else page if isinstance(page, list) else []
        fresh = 0
        for it in rows:
            k = item_id(kind, it)
            if k is None:
                continue
            if k not in items:
                fresh += 1
            items[k] = it  # keep the latest version (an order can change from pending to filled)
        new += fresh
        nxt = page.get("nextPagePath") if isinstance(page, dict) else None
        if not full and fresh == 0:
            break  # pages are newest first: nothing new here means nothing new further back
        path = strip(nxt)
    if not path:
        store["complete"] = True
        if full:
            store["full_at"] = now
    store["synced_at"] = now
    return new


class History:
    """Keeps the history for every account in local/cache/t212-<account>.json, refreshed in a background thread."""

    def __init__(self, cache_dir, get, accounts, live=None, log=print):
        self.dir = Path(cache_dir)
        self.get, self.accounts, self.log = get, accounts, log  # get(acc, path); accounts() -> keyed accounts
        self.live = live or (lambda: {})  # the summary loop's latest raw answers, per account
        self.force = False
        self.lock = threading.Lock()
        self.wake = threading.Event()
        self.status = {"running": False, "stage": "", "done": None, "errors": []}
        self.data = {}

    # ---------- files ----------
    def path(self, name):
        return self.dir / f"t212-{name.lower()}.json"

    def load(self, name):
        try:
            return json.loads(self.path(name).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def save(self, name, data):
        self.dir.mkdir(mode=0o700, exist_ok=True)
        p = self.path(name)
        tmp = p.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, p)

    def account_data(self, name):
        with self.lock:
            if name not in self.data:
                self.data[name] = self.load(name)
            return self.data[name]

    # ---------- one full pass ----------
    def run_once(self, sleep=time.sleep, force_full=False):
        force_full, self.force = force_full or self.force, False
        errors = []
        self._set(running=True, stage="Starting", errors=[])
        for acc in self.accounts():
            name = acc["name"]
            d = self.account_data(name)
            has = d.setdefault("has", {})
            get = lambda p, a=acc: self.get(a, p)  # noqa: E731
            for kind in ENDPOINTS:
                st = d.setdefault(kind, {})
                if force_full:
                    st["full_at"] = 0
                self._set(stage=f"{name}: {kind}")
                try:
                    n = sync_one(get, kind, st, sleep=sleep)
                    has[kind] = "ok"
                    if n:
                        self.log(f"{name}: {n} new {kind}")
                except Exception as e:  # noqa: BLE001
                    has[kind] = "missing" if code_of(e) in (401, 403) else f"error {code_of(e) or ''}".strip()
                    if has[kind] != "missing":
                        errors.append(f"{name} {kind}: {e}"[:200])
                self.save(name, d)
                sleep(PAGE_GAP_S)
            for kind, p, gap in (("pies", "/equity/pies", 31), ("pending", "/equity/orders", 5.5)):
                self._set(stage=f"{name}: {kind}")
                try:
                    d[kind] = get(p)
                    has[kind] = "ok"
                except Exception as e:  # noqa: BLE001
                    has[kind] = "missing" if code_of(e) in (401, 403) else f"error {code_of(e) or ''}".strip()
                sleep(gap)
            if time.time() - (d.get("meta_at") or 0) > 86400:
                self._set(stage=f"{name}: instruments")
                try:
                    d["meta"] = self.instrument_meta(get("/equity/metadata/instruments"), d, (self.live().get(name) or {}).get("positions"))
                    d["meta_at"] = time.time()
                    has["instruments"] = "ok"
                except Exception as e:  # noqa: BLE001
                    has["instruments"] = "missing" if code_of(e) in (401, 403) else f"error {code_of(e) or ''}".strip()
                sleep(51)
            d["synced"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
            self.save(name, d)
        self._set(running=False, stage="", done=datetime.now(timezone.utc).isoformat(timespec="seconds"), errors=errors)

    @staticmethod
    def instrument_meta(rows, d, positions=None):
        """Only the instruments you've traded or hold: type (ETF, STOCK...), currency and short name."""
        mine = set()
        for it in (d.get("orders", {}).get("items") or {}).values():
            o = (it or {}).get("order") or {}
            mine.add(o.get("ticker") or (o.get("instrument") or {}).get("ticker"))
        for it in (d.get("dividends", {}).get("items") or {}).values():
            mine.add((it or {}).get("ticker"))
        for p in positions or []:
            mine.add(((p or {}).get("instrument") or {}).get("ticker") or (p or {}).get("ticker"))
        out = {}
        for r in rows if isinstance(rows, list) else []:
            if isinstance(r, dict) and r.get("ticker") in mine:
                out[r["ticker"]] = {k: r.get(k) for k in ("type", "currencyCode", "shortName", "name", "isin", "addedOn")}
        return out

    def _set(self, **kw):
        with self.lock:
            self.status.update(kw)

    def loop(self):
        while True:
            if self.accounts():
                try:
                    self.run_once()
                except Exception as e:  # noqa: BLE001
                    self.log(f"History sync failed: {e}")
                    self._set(running=False, stage="", errors=[str(e)[:200]])
            self.wake.wait(EVERY_S)
            self.wake.clear()

    def snapshot(self, name, total, today=None):
        """Remember today's value of an account (the last one of the day wins), for the time-weighted return."""
        if total is None:
            return
        d = self.account_data(name)
        today = today or datetime.now().strftime("%Y-%m-%d")
        snaps = d.setdefault("snapshots", {})
        new_day = today not in snaps
        snaps[today] = round(total, 2)
        d.setdefault("snapshot_times", {})[today] = datetime.now(timezone.utc).isoformat(timespec="seconds")  # when, so a later deposit that day isn't counted as already in
        if new_day or time.time() - (d.get("_snap_at") or 0) > 3600:  # write at most once an hour
            d["_snap_at"] = time.time()
            self.save(name, d)

    # ---------- for the page ----------
    def view(self, live, gifts, gift_name):
        """Everything the page needs: per account, the raw answers (as lists) plus what the summary loop last saw."""
        accs = []
        for acc in self.accounts():
            name = acc["name"]
            d = self.account_data(name)
            lv = live.get(name, {})
            accs.append({
                "name": name, "currency": lv.get("currency") or "GBP", "summary": lv.get("summary"), "positions": lv.get("positions"),
                "orders": list((d.get("orders") or {}).get("items", {}).values()),
                "dividends": list((d.get("dividends") or {}).get("items", {}).values()),
                "transactions": list((d.get("transactions") or {}).get("items", {}).values()),
                "complete": {k: bool((d.get(k) or {}).get("complete")) for k in ENDPOINTS},
                "pies": d.get("pies"), "pending": d.get("pending"), "meta": d.get("meta") or {},
                "snapshots": d.get("snapshots") or {}, "has": dict(d.get("has") or {}, **lv.get("has", {})), "synced": d.get("synced"),
            })
        with self.lock:
            st = dict(self.status)
        return {"accounts": accs, "sync": st, "permissions": PERMISSION, "gifts": gifts, "giftName": gift_name,
                "benchmarks": BENCHMARKS}


# ---------- benchmark prices ----------
def yahoo_closes(symbol, start, end=None, fetch=None):
    """Daily closes for a fund, in pounds: [{"date", "close"}]. Yahoo quotes some London funds in pence (GBp)."""
    if symbol not in BENCHMARKS:
        raise ValueError("unknown benchmark")
    p1 = int(datetime.strptime(start, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp()) - 7 * 86400
    p2 = int(end or time.time()) + 86400
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}"
           f"?period1={p1}&period2={p2}&interval=1d&events=div%2Csplit")
    if fetch:
        blob = fetch(url)
    else:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (local FIRE tracker)"})
        with urllib.request.urlopen(req, timeout=20) as r:
            blob = json.loads(r.read())
    res = (((blob or {}).get("chart") or {}).get("result") or [None])[0] or {}
    cur = (res.get("meta") or {}).get("currency") or "GBP"
    scale = 0.01 if cur in ("GBp", "GBX") else 1.0
    ts = res.get("timestamp") or []
    q = ((res.get("indicators") or {}).get("adjclose") or [{}])[0].get("adjclose") \
        or (((res.get("indicators") or {}).get("quote") or [{}])[0].get("close")) or []
    out = []
    for t, c in zip(ts, q):
        if isinstance(c, (int, float)) and c > 0:
            out.append({"date": datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d"), "close": round(c * scale, 6)})
    return {"symbol": symbol, "name": BENCHMARKS[symbol], "currency": "GBP" if scale != 1 else cur, "prices": out}
