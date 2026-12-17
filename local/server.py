#!/usr/bin/env python3
"""When can I FIRE? on your own computer, with your real Trading 212 pot.

Serves the same website as alirghase.github.io/when-can-i-fire (the files in ../site) at http://127.0.0.1:8213,
and adds one thing the public site can't do: it reads your Trading 212 account totals and fills in
"Investment value" for you, so the FIRE answer, chart and map use your real pot and keep up with the market.

Private by design:
- It listens on 127.0.0.1 only, so nothing else on your network (or the internet) can reach it.
- Your API key and secret are saved in local/config.json on this computer (readable by you only) and are sent
  only to Trading 212. The page never gets them back; it only gets your totals.
- It asks Trading 212 for one thing, the account summary (needs only the "Account data" permission). It can't trade.

Standard library only: nothing to install. Start it with:  python3 local/server.py --open
"""
import base64
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import alerts  # noqa: E402
import snapshot_push  # noqa: E402
import t212_history  # noqa: E402
import widget  # noqa: E402

HERE = Path(__file__).resolve().parent
SITE = (HERE.parent / "site").resolve()
CONFIG_PATH = HERE / "config.json"
DEFAULT_PORT = 8213  # the separate live-investment-tracker uses 8212, so both can run at once
T212_BASE = "https://live.trading212.com/api/v0"
SUMMARY = "/equity/account/summary"  # Trading 212 allows 1 call every 5 seconds per key
POSITIONS = "/equity/positions"      # needs the "Portfolio" permission; only used to leave out shares that aren't yours
ACCOUNT_NAMES = ("ISA", "Invest")
REFRESH_S = 60

STATE = {"connected": False, "accounts": [], "errors": [], "updated": None}
RAW = {}  # per account: Trading 212's latest summary and positions as they came, for the "Your Trading 212" page
CACHE_DIR = HERE / "cache"  # your history from Trading 212 (local/cache/, readable by you only, never in git)
HIST = t212_history.History(CACHE_DIR, lambda acc, path: t212_get(acc, path), lambda: keyed(load_config()),
                            live=lambda: RAW, log=lambda m: log(m))
ALERTS = alerts.Alerts(CACHE_DIR / "alerts.json", log=lambda m: log(m))
BENCH = {}  # (symbol, start) -> (fetched at, prices)
LOCK = threading.Lock()
WAKE = threading.Event()


def log(msg):
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


# ---------- settings: your keys, kept on this computer ----------
def load_config(path=None):
    path = Path(path or CONFIG_PATH)
    try:
        cfg = json.loads(path.read_text(encoding="utf-8"))
        cfg["_saved"] = path.stat().st_mtime  # which save these figures follow (the page waits for its own)
    except (OSError, ValueError):
        cfg = {}
    accs = [a for a in (cfg.get("accounts") or []) if isinstance(a, dict) and a.get("name") in ACCOUNT_NAMES]
    cfg["accounts"] = accs
    return cfg


def keyed(cfg):
    return [a for a in cfg["accounts"] if a.get("api_key") and a.get("api_secret")]


def save_config(cfg, path=None):
    path = Path(path or CONFIG_PATH)
    cfg = {k: v for k, v in cfg.items() if not k.startswith("_")}
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)  # readable by you only
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2)
    os.replace(tmp, path)


def merge_keys(body, cfg):
    """The accounts from the Connect box, with any box left empty keeping the key already saved (so you can
    re-check or add the second account without pasting the first again). An account whose key and secret are
    both cleared with "remove" is dropped."""
    saved = {a["name"]: a for a in cfg["accounts"]}
    out = []
    for name in ACCOUNT_NAMES:
        sent = next((a for a in (body.get("accounts") or []) if isinstance(a, dict) and a.get("name") == name), {})
        if sent.get("remove"):
            continue
        old = saved.get(name, {})
        key = str(sent.get("api_key") or "").strip() or old.get("api_key", "")
        sec = str(sent.get("api_secret") or "").strip() or old.get("api_secret", "")
        if key or sec:
            out.append({"name": name, "api_key": key, "api_secret": sec})
    return out


def key_hint(k):
    return ("…" + k[-4:]) if k and len(k) > 8 else ""


# ---------- Trading 212 ----------
def t212_get(acc, path, timeout=20):
    token = base64.b64encode(f"{acc['api_key']}:{acc['api_secret']}".encode()).decode()
    req = urllib.request.Request(T212_BASE + path, headers={"Authorization": f"Basic {token}",
                                                             "User-Agent": "when-can-i-fire-local/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def read_summary(name, s):
    """Trading 212's account summary -> the figures the page needs, in the account's own currency.

    total = what the account is worth now: holdings at today's prices (investments.currentValue) plus uninvested
    cash (ready to trade, held for pending orders, and sitting in pies). Built from those parts because each is
    clearly defined; Trading 212's own totalValue is used only if the parts are missing. gain = unrealised profit or loss on what you hold (before any tax)."""
    s = s if isinstance(s, dict) else {}
    cash, inv = s.get("cash"), s.get("investments")
    cash = cash if isinstance(cash, dict) else {}
    inv = inv if isinstance(inv, dict) else {}
    cash_total = sum(num(cash.get(k)) or 0 for k in ("availableToTrade", "reservedForOrders", "inPies"))
    invested = num(inv.get("currentValue"))
    total = invested + cash_total if invested is not None else num(s.get("totalValue"))
    cur = s.get("currency") or s.get("currencyCode") or "GBP"
    cur = cur if isinstance(cur, str) and re.fullmatch(r"[A-Z]{3}", cur) else "GBP"
    return {"name": name, "currency": cur, "total": total, "invested": invested, "cash": cash_total,
            "cost": num(inv.get("totalCost")), "gain": num(inv.get("unrealizedProfitLoss"))}


# ---------- shares you hold for someone else (same rules as the Live investment tracker's "gifts") ----------
# config.json: "gift_name": "Mum", "gifts": [{"account": "ISA", "match": ["VUAG"], "shares": 12.5}]
# A rule picks the holdings in that account whose ticker or name contains any "match" text (any case). "shares" of
# each one (or "fraction" of it, 0 to 1) belong to the other person and are left out of your pot.
def clean_gifts(cfg):
    out = []
    for g in cfg.get("gifts") or []:
        if not isinstance(g, dict) or g.get("account") not in ACCOUNT_NAMES:
            continue
        match = [str(m) for m in (g.get("match") or []) if str(m).strip()]
        if match and (num(g.get("shares")) is not None or num(g.get("fraction")) is not None):
            out.append({"account": g["account"], "match": match, "shares": num(g.get("shares")), "fraction": num(g.get("fraction"))})
    return out


def gift_fraction(account, p, gifts):
    """The share of one holding that belongs to someone else: shares / quantity held, or an explicit fraction, 0 to 1."""
    text = f"{p.get('ticker', '')} {p.get('name', '')}".lower()
    g = next((g for g in gifts if g["account"] == account and any(m.lower() in text for m in g["match"])), None)
    qty = p.get("quantity") or 0
    if not g or qty <= 0:
        return 0.0
    f = g["fraction"] if g["fraction"] is not None else (g["shares"] or 0) / qty
    return max(0.0, min(1.0, f))


def read_positions(raw):
    """Trading 212's open positions -> ticker, name, quantity, value and gain in the account's currency."""
    items = raw if isinstance(raw, list) else (raw or {}).get("items", []) if isinstance(raw, dict) else []
    out = []
    for p in items:
        if not isinstance(p, dict):
            continue
        inst = p.get("instrument") if isinstance(p.get("instrument"), dict) else {}
        wallet = p.get("walletImpact") if isinstance(p.get("walletImpact"), dict) else {}
        out.append({"ticker": str(inst.get("ticker") or p.get("ticker") or "?")[:40], "name": str(inst.get("name") or "")[:80],
                    "quantity": num(p.get("quantity")) or 0.0, "value": num(wallet.get("currentValue")),
                    "gain": num(wallet.get("unrealizedProfitLoss"))})
    return out


def split(account, positions, gifts):
    """How much of an account is someone else's: value and gain of their shares, and each holding with its split."""
    aside = aside_gain = 0.0
    rows = []
    for p in positions:
        f = gift_fraction(account, p, gifts)
        aside += (p["value"] or 0) * f
        aside_gain += (p["gain"] or 0) * f
        rows.append(dict(p, account=account, asideShares=round(p["quantity"] * f, 6)))
    return aside, aside_gain, rows


def why(e):
    code = getattr(e, "code", None)
    return {401: "Trading 212 didn't accept this key and secret. Check you pasted both, with nothing missing.",
            403: "This key doesn't have the \"Account data\" permission. Make a new key with it ticked.",
            429: "Trading 212 asked us to slow down. Trying again shortly."}.get(
        code, "Couldn't reach Trading 212. Check your internet connection; it will try again." if code is None
        else f"Trading 212 answered with error {code}. It will try again.")


def refresh(cfg, get=None, pause=1.2):
    get = get or t212_get
    accs, errors, holdings = [], [], []
    gifts, gift_name = clean_gifts(cfg), (str(cfg.get("gift_name") or "").strip()[:30] or "Someone else")
    with LOCK:
        before = {a["name"]: a for a in STATE.get("accounts", [])}
    for i, acc in enumerate(keyed(cfg)):
        if i:
            time.sleep(pause)
        name = acc["name"]
        raw = RAW.setdefault(name, {"has": {}})
        try:
            summ = get(acc, SUMMARY)
            a = read_summary(name, summ)
            raw.update(summary=summ, currency=a["currency"])
            raw["has"]["summary"] = "ok"
        except Exception as e:  # noqa: BLE001
            errors.append({"account": name, "message": why(e)})
            if name in before:  # show the last good figures, marked as old
                accs.append(dict(before[name], stale=True))
            continue
        # The holdings list: to leave out someone else's shares, and to choose them on the page
        a["setAside"], a["setAsideGain"] = 0.0, 0.0
        time.sleep(pause)
        try:
            pos_raw = get(acc, POSITIONS)
            raw["positions"], raw["has"]["positions"] = pos_raw, "ok"
            aside, aside_gain, rows = split(name, read_positions(pos_raw), gifts)
            a["setAside"], a["setAsideGain"] = aside, aside_gain
            holdings += rows
        except Exception as e:  # noqa: BLE001
            raw["has"]["positions"] = "missing" if getattr(e, "code", None) in (401, 403) else "error"
            if any(g["account"] == name for g in gifts):
                old = before.get(name, {})
                if old.get("setAside") is not None and not old.get("splitMissing"):  # last known split, rather than none
                    a["setAside"], a["setAsideGain"] = old["setAside"], old.get("setAsideGain", 0.0)
                else:
                    a["splitMissing"] = True
                msg = (f"Can't see your holdings, so {gift_name}'s shares can't be left out. Make a new key with "
                       "\"Portfolio\" ticked as well as \"Account data\".") if getattr(e, "code", None) in (401, 403) else why(e)
                errors.append({"account": name, "message": msg})
        accs.append(a)
        if a.get("total") is not None and get is t212_get:
            HIST.snapshot(name, a["total"])
    new = {"connected": bool(keyed(cfg)), "accounts": accs, "errors": errors, "holdings": holdings,
           "giftName": gift_name, "hasGifts": bool(gifts), "configSaved": cfg.get("_saved"),
           "updated": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    with LOCK:
        STATE.clear()
        STATE.update(new)
    if get is t212_get and accs and len(accs) == len(keyed(cfg)) and not any(a.get("splitMissing") for a in accs):
        try:  # your part of the pot (leaving out shares held for someone else), as on the FIRE page; all accounts in GBP
            ALERTS.run(sum((a["total"] or 0) - (a.get("setAside") or 0) for a in accs), cfg)
        except Exception as e:  # noqa: BLE001
            log(f"Alerts: {e}")
    return new


def loop():
    while True:
        try:
            refresh(load_config())
        except Exception as e:  # noqa: BLE001
            log(f"Refresh failed: {e}")
        WAKE.wait(REFRESH_S)
        WAKE.clear()


def check_key(acc):
    try:
        read_summary(acc["name"], t212_get(acc, SUMMARY))
        return {"ok": True}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "message": why(e)}


def split_rules(body):
    """From the page's "Shares that aren't yours" box: a name and, per holding, how many shares are theirs."""
    name = str(body.get("gift_name") or "").strip()[:30]
    gifts = []
    for g in (body.get("gifts") or [])[:200]:
        if not isinstance(g, dict) or g.get("account") not in ACCOUNT_NAMES:
            continue
        ticker, shares = str(g.get("ticker") or "").strip()[:40], num(g.get("shares"))
        if not ticker or shares is None:
            continue
        if shares < 0:
            raise ValueError("Shares can't be below zero.")
        if shares > 0:
            gifts.append({"account": g["account"], "match": [ticker], "shares": shares})
    if gifts and not name:
        raise ValueError("Add whose shares they are, for example Mum.")
    return {"gift_name": name, "gifts": gifts}


def t212_view():
    """For the "Your Trading 212" page: Trading 212's answers as they came, plus whose shares are whose."""
    cfg = load_config()
    gifts = [{"account": g["account"], "ticker": g["match"][0], "shares": g["shares"]} for g in clean_gifts(cfg) if g["shares"] is not None]
    with LOCK:
        live = {k: dict(v) for k, v in RAW.items()}
    return HIST.view(live, gifts, str(cfg.get("gift_name") or "").strip()[:30] or "Someone else")


def benchmark(sym, start):
    """An index fund's daily closes from `start` (YYYY-MM-DD), cached for 12 hours."""
    if sym not in t212_history.BENCHMARKS or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", start or ""):
        return 400, {"error": "Pick one of the listed funds and a start date."}
    hit = BENCH.get((sym, start))
    if hit and time.time() - hit[0] < 12 * 3600:
        return 200, hit[1]
    try:
        out = t212_history.yahoo_closes(sym, start)
    except Exception as e:  # noqa: BLE001
        log(f"Benchmark {sym}: {e}")
        return 502, {"error": "Couldn't get the fund's prices just now. It will try again later."}
    BENCH[(sym, start)] = (time.time(), out)
    return 200, out


def widget_view():
    """For the small live card at /widget/: your pot, today's move and the next FIRE level (see widget.py)."""
    with LOCK:
        state = dict(STATE)
    names = [a["name"] for a in state.get("accounts") or []]
    snaps = {n: dict(HIST.account_data(n).get("snapshots") or {}) for n in names}
    times = {n: dict(HIST.account_data(n).get("snapshot_times") or {}) for n in names}
    txs = {n: list(((HIST.account_data(n).get("transactions") or {}).get("items") or {}).values()) for n in names}
    synced = all((HIST.account_data(n).get("transactions") or {}).get("complete") for n in names)
    cfg = load_config()
    return widget.build(state, ALERTS.view(cfg), snaps, txs, synced, snap_times=times, target=(cfg.get("widget") or {}).get("target"))


def saved_at():
    try:
        return CONFIG_PATH.stat().st_mtime
    except OSError:
        return None


def setup_view():
    cfg = load_config()
    saved = {a["name"]: a for a in cfg["accounts"]}
    return {"accounts": [{"name": n, "has_key": bool(saved.get(n, {}).get("api_key") and saved.get(n, {}).get("api_secret")),
                          "key_hint": key_hint(saved.get(n, {}).get("api_key", ""))} for n in ACCOUNT_NAMES]}


# ---------- the web server ----------
TYPES = {".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".json": "application/json",
         ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2",
         ".csv": "text/csv; charset=utf-8", ".xml": "application/xml", ".txt": "text/plain; charset=utf-8"}
# the public site counts page views with GoatCounter; this private copy doesn't
COUNTER = re.compile(rb"<!-- visit counter.*?</script>\s*", re.S)


def page_bytes(target):
    body = target.read_bytes()
    if target.suffix == ".html":
        body = COUNTER.sub(b"", body)
    return body


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, body, ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def host_ok(self):
        # Only answer this computer's own browser at this address: stops other websites (and DNS-rebinding tricks)
        # from reading your totals or sending keys.
        port = self.server.server_address[1]
        ok = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if (self.headers.get("Host") or "") not in ok:
            return False
        origin = self.headers.get("Origin")
        return origin is None or origin in {f"http://{h}" for h in ok}

    def do_GET(self):
        path = self.path.split("?")[0].split("#")[0]
        if not self.host_ok():
            return self.send(403, b"Forbidden", "text/plain")
        if path == "/api/live":
            with LOCK:
                return self.send(200, dict(STATE))
        if path == "/api/widget":
            return self.send(200, widget_view())
        if path == "/api/setup":
            return self.send(200, setup_view())
        if path == "/api/t212/data":
            return self.send(200, t212_view())
        if path == "/api/alerts":
            return self.send(200, ALERTS.view(load_config()))
        if path == "/api/t212/benchmark":
            q = urllib.parse.parse_qs(self.path.split("?", 1)[1] if "?" in self.path else "")
            code, body = benchmark((q.get("sym") or [""])[0], (q.get("from") or [""])[0])
            return self.send(code, body)
        rel = path.lstrip("/")
        target = (SITE / rel).resolve()
        if target.is_dir():
            target = target / "index.html"
        if (SITE != target and SITE not in target.parents) or not target.is_file():
            return self.send(404, b"Not found", "text/plain")
        self.send(200, page_bytes(target), TYPES.get(target.suffix, "application/octet-stream"))

    def do_POST(self):
        path = self.path.split("?")[0]
        if not self.host_ok() or self.headers.get("Origin") is None or "application/json" not in (self.headers.get("Content-Type") or ""):
            return self.send(403, b"Forbidden", "text/plain")
        try:
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(min(n, 20000)) or b"{}")
            assert isinstance(body, dict)
        except (ValueError, OSError, AssertionError):
            return self.send(400, b"Bad request", "text/plain")
        if path == "/api/t212/sync":
            HIST.force = bool(body.get("full"))
            HIST.wake.set()
            return self.send(200, {"ok": True})
        cfg = load_config()
        if path == "/api/alerts/levels":
            ALERTS.set_levels(body.get("levels"), body.get("cities"), body.get("basis"))
            return self.send(200, {"ok": True})
        if path == "/api/widget/target":
            try:
                cfg["widget"] = {**(cfg.get("widget") if isinstance(cfg.get("widget"), dict) else {}), "target": widget.clean_target(body)}
            except ValueError as e:
                return self.send(400, {"error": str(e)})
            save_config(cfg)
            return self.send(200, widget_view())
        if path == "/api/alerts/test":
            ok = ALERTS.notify("Notifications are on", "You'll hear from me when your pot passes a checkpoint.")
            return self.send(200, {"ok": ok})
        if path == "/api/alerts":
            try:
                cfg["alerts"] = alerts.clean_settings(body)
            except ValueError as e:
                return self.send(400, {"error": str(e)})
            save_config(cfg)
            ALERTS.quiet(cfg)
            ALERTS.save()
            return self.send(200, ALERTS.view(cfg))
        if path == "/api/setup/split":
            try:
                cfg.update(split_rules(body))
            except ValueError as e:
                return self.send(400, {"error": str(e)})
            save_config(cfg)
            WAKE.set()
            time.sleep(0.2)
            return self.send(200, {"ok": True, "saved": saved_at()})
        accs = merge_keys(body, cfg)
        if path == "/api/setup/check":
            out = {}
            for i, a in enumerate(accs):
                if i:
                    time.sleep(1.2)
                out[a["name"]] = check_key(a) if a["api_key"] and a["api_secret"] else {"ok": False, "message": "Paste both the key and the secret."}
            return self.send(200, {"accounts": out})
        if path == "/api/setup/save":
            for a in accs:
                if not (a["api_key"] and a["api_secret"]):
                    return self.send(400, {"error": f"{a['name']}: paste both the key and the secret."})
            cfg["accounts"] = accs
            save_config(cfg)
            WAKE.set()
            HIST.wake.set()
            time.sleep(0.2)
            return self.send(200, {"ok": True, "saved": saved_at(), **setup_view()})
        return self.send(404, b"Not found", "text/plain")


def main():
    port = int(os.environ.get("FIRE_PORT") or DEFAULT_PORT)
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    except OSError:
        log(f"Port {port} is busy: When can I FIRE? is probably already running. Opening it.")
        if "--open" in sys.argv:
            import webbrowser
            webbrowser.open(f"http://127.0.0.1:{port}/")
        return
    threading.Thread(target=loop, daemon=True).start()
    threading.Thread(target=HIST.loop, daemon=True).start()
    threading.Thread(target=snapshot_push.loop, args=(load_config, widget_view, log), daemon=True).start()
    log(f"When can I FIRE? (with your live pot) is running at http://127.0.0.1:{port}  (close this window to stop it)")
    if not keyed(load_config()):
        log("Not connected yet: open the page and press Connect to add your Trading 212 key.")
    if "--open" in sys.argv:
        import webbrowser
        threading.Timer(1.0, lambda: webbrowser.open(f"http://127.0.0.1:{port}/")).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)


if __name__ == "__main__":
    main()
