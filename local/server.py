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
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
SITE = (HERE.parent / "site").resolve()
CONFIG_PATH = HERE / "config.json"
DEFAULT_PORT = 8213  # the separate live-investment-tracker uses 8212, so both can run at once
T212_BASE = "https://live.trading212.com/api/v0"
SUMMARY = "/equity/account/summary"  # Trading 212 allows 1 call every 5 seconds per key
ACCOUNT_NAMES = ("ISA", "Invest")
REFRESH_S = 60

STATE = {"connected": False, "accounts": [], "errors": [], "updated": None}
LOCK = threading.Lock()
WAKE = threading.Event()


def log(msg):
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


# ---------- settings: your keys, kept on this computer ----------
def load_config(path=None):
    path = Path(path or CONFIG_PATH)
    try:
        cfg = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        cfg = {}
    accs = [a for a in (cfg.get("accounts") or []) if isinstance(a, dict) and a.get("name") in ACCOUNT_NAMES]
    cfg["accounts"] = accs
    return cfg


def keyed(cfg):
    return [a for a in cfg["accounts"] if a.get("api_key") and a.get("api_secret")]


def save_config(cfg, path=None):
    path = Path(path or CONFIG_PATH)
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


def why(e):
    code = getattr(e, "code", None)
    return {401: "Trading 212 didn't accept this key and secret. Check you pasted both, with nothing missing.",
            403: "This key doesn't have the \"Account data\" permission. Make a new key with it ticked.",
            429: "Trading 212 asked us to slow down. Trying again shortly."}.get(
        code, "Couldn't reach Trading 212. Check your internet connection; it will try again." if code is None
        else f"Trading 212 answered with error {code}. It will try again.")


def refresh(cfg, get=None, pause=1.2):
    get = get or t212_get
    accs, errors = [], []
    with LOCK:
        before = {a["name"]: a for a in STATE.get("accounts", [])}
    for i, acc in enumerate(keyed(cfg)):
        if i:
            time.sleep(pause)
        try:
            accs.append(read_summary(acc["name"], get(acc, SUMMARY)))
        except Exception as e:  # noqa: BLE001
            errors.append({"account": acc["name"], "message": why(e)})
            if acc["name"] in before:  # show the last good figures, marked as old
                accs.append(dict(before[acc["name"]], stale=True))
    new = {"connected": bool(keyed(cfg)), "accounts": accs, "errors": errors,
           "updated": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    with LOCK:
        STATE.clear()
        STATE.update(new)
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
        if path == "/api/setup":
            return self.send(200, setup_view())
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
        cfg = load_config()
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
            time.sleep(0.2)
            return self.send(200, {"ok": True, **setup_view()})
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
