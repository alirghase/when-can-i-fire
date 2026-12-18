"""Sends a small summary of your pot to your own private snapshot box (snapshot/worker.js), for the phone widget.

Off unless you add this to local/config.json (see snapshot/README.md):
    "snapshot": {"url": "https://fire-snapshot.<you>.workers.dev/snapshot", "token": "<the write token>"}

What is sent: the figures of the small live card (widget.py): your pot, each account's value and gain, today's move and
your FIRE progress. Never your Trading 212 key, secret or holdings. It is sent only to the address you set, over https,
every few minutes while this server runs, and only when there are real figures to send.
"""
import json
import time
import urllib.request

EVERY_S = 300
SEND = ("total", "accounts", "day", "next", "fire", "last", "allDone", "split", "updated")  # the only fields that leave this computer


def settings(cfg):
    s = cfg.get("snapshot") if isinstance(cfg.get("snapshot"), dict) else {}
    url, token = str(s.get("url") or ""), str(s.get("token") or "")
    if not url.startswith("https://") or len(token) < 20:
        return None
    return url, token


def payload(view):
    """The note to send, or None when there are no real figures (not connected, waiting for Trading 212...)."""
    if not isinstance(view, dict) or view.get("total") is None:
        return None
    body = {k: view[k] for k in SEND if k in view}
    # the percentage and its name come from the phone-safe pair (never measured against a city), not from the card's own pick
    body.pop("fire", None)
    ph = view.get("phone")
    if isinstance(ph, dict) and isinstance(ph.get("percent"), (int, float)):
        body["fire"] = {"percent": ph["percent"]}
        body["against"] = str(ph.get("against") or "")[:60]
    return body


def push(cfg, view, opener=urllib.request.urlopen):
    """Returns True if sent. Raises on a network or server problem so the caller can log it."""
    conf, body = settings(cfg), payload(view)
    if not conf or body is None:
        return False
    url, token = conf
    req = urllib.request.Request(url, data=json.dumps(body).encode(), method="PUT",
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                                          "User-Agent": "when-can-i-fire-local/1.0"})
    with opener(req, timeout=15) as r:
        return 200 <= r.status < 300


def loop(get_cfg, get_view, log):
    last_error = None
    while True:
        try:
            if settings(get_cfg()) and push(get_cfg(), get_view()):
                last_error = None
        except Exception as e:  # noqa: BLE001
            if str(e) != last_error:  # say it once, not every 5 minutes
                log(f"Phone widget snapshot not sent: {e}")
                last_error = str(e)
        time.sleep(EVERY_S)
