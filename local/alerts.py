"""A Mac notification when your pot crosses a checkpoint. Checked on every refresh (once a minute), each one fires once.

Checkpoints (all optional, set on the "Your Trading 212" page, saved in local/config.json under "alerts"):
  - levels: your FIRE journey levels (Safety net, One year free, Coast FIRE, Halfway, FIRE, Fat FIRE). The FIRE page
    sends their amounts whenever you change your plan, so they follow your own number.
  - cities: the major hubs (Bangkok, Lisbon, Rome, Paris, London, ...). A city unlocks when your pot, at the rate you take
    out, pays a year of living like a local there: pot >= yearly cost / rate. The FIRE page sends each city's amount.
  - step:   every round amount, e.g. every £5,000 (£45,000, £50,000, ...).
  - custom: amounts you pick, e.g. £100,000.
  - high:   a new all-time high, at most once a day (and only once it's at least 1% above the last high it told you about).
The pot is the one the FIRE page uses by default: yours, leaving out shares you hold for someone else.

Only notifications on this Mac: nothing is sent anywhere else. If you dip back below a checkpoint and cross it again, you
are not told twice. State lives in local/cache/alerts.json.
"""
import json
import os
import platform
import subprocess
import time
from datetime import datetime
from pathlib import Path

DEFAULTS = {"enabled": True, "levels": True, "cities": True, "step": 5000, "custom": [], "high": False}
LEVEL_NAMES = {"net": "Safety net", "year": "One year free", "coast": "Coast FIRE", "half": "Halfway", "fire": "FIRE", "fat": "Fat FIRE"}


def settings(cfg):
    a = cfg.get("alerts") if isinstance(cfg.get("alerts"), dict) else {}
    out = dict(DEFAULTS)
    out["enabled"] = a.get("enabled", True) is not False
    out["levels"] = a.get("levels", True) is not False
    out["cities"] = a.get("cities", True) is not False
    out["high"] = a.get("high") is True
    step = a.get("step", DEFAULTS["step"])
    out["step"] = float(step) if isinstance(step, (int, float)) and not isinstance(step, bool) and step >= 100 else (0 if step in (0, None, False) else DEFAULTS["step"])
    out["custom"] = sorted({float(x) for x in (a.get("custom") or []) if isinstance(x, (int, float)) and not isinstance(x, bool) and x > 0})[:50]
    return out


def clean_settings(body):
    """From the page's Alerts box -> what config.json keeps. Raises ValueError with a plain message."""
    step = body.get("step")
    if step in (None, "", 0, "0"):
        step = 0
    else:
        try:
            step = float(step)
        except (TypeError, ValueError):
            raise ValueError("Every … should be an amount, like 5000.")
        if step < 100:
            raise ValueError("Pick a step of at least £100.")
    custom = []
    for x in (body.get("custom") or [])[:50]:
        try:
            v = float(str(x).replace(",", "").replace("£", ""))
        except ValueError:
            raise ValueError(f"“{x}” isn't an amount.")
        if v > 0:
            custom.append(v)
    return {"enabled": bool(body.get("enabled", True)), "levels": bool(body.get("levels", True)), "cities": bool(body.get("cities", True)),
            "high": bool(body.get("high")),
            "step": step, "custom": sorted(set(custom))}


def money(v):
    return "£{:,.0f}".format(v)


def check(pot, st, opts, levels, today=None, quiet=False, cities=None):
    """The checkpoints crossed now. st (changed in place): {"seen": {key: date}, "max": highest pot seen, "high": last
    high told}. The first call only remembers where you are: no flood of alerts for checkpoints passed long ago."""
    today = today or datetime.now().strftime("%Y-%m-%d")
    seen = st.setdefault("seen", {})
    first = "max" not in st or quiet
    out = []

    def hit(key, title, body):
        if key in seen:
            return
        seen[key] = today
        if not first:
            out.append({"key": key, "title": title, "body": body, "date": today})

    if pot is None or not opts["enabled"]:
        return out
    if opts["levels"]:
        for lv in levels or []:
            amt = lv.get("target")
            if isinstance(amt, (int, float)) and amt > 0 and pot >= amt:
                name = LEVEL_NAMES.get(lv.get("id"), str(lv.get("id")))
                # the key holds the amount, rounded, so a new plan with a higher number can be celebrated again
                hit(f"level:{lv.get('id')}:{round(amt, -2):.0f}", f"Level unlocked: {name}", f"Your pot is {money(pot)}, past {name} at {money(amt)}.")
    if opts.get("cities", True):
        for c in cities or []:
            amt = c.get("target")
            if isinstance(amt, (int, float)) and amt > 0 and pot >= amt:
                name = str(c.get("city") or c.get("key"))
                per = c.get("monthly")
                body = (f"Your pot can now pay {money(per)} a month for good: a local's life in {name}." if isinstance(per, (int, float)) and per > 0
                        else f"Your pot is past {money(amt)}: enough to live like a local in {name}.")
                hit(f"city:{c.get('key')}:{round(amt, -2):.0f}", f"You can now live in {name}", body)
    if opts["step"]:
        n = int(pot // opts["step"])
        if n >= 1:
            amt = n * opts["step"]
            hit(f"step:{opts['step']:.0f}:{amt:.0f}", f"You passed {money(amt)}", f"Your pot is {money(pot)}. Next round number: {money(amt + opts['step'])}.")
    for amt in opts["custom"]:
        if pot >= amt:
            hit(f"custom:{amt:.0f}", f"Milestone: {money(amt)}", f"Your pot is {money(pot)}, past the {money(amt)} you set.")
    if opts["high"] and not first:
        last = st.get("high") or st.get("max") or 0
        if pot > st.get("max", 0) and pot >= last * 1.01 and st.get("high_day") != today:
            out.append({"key": f"high:{today}", "title": "New high", "body": f"Your pot is {money(pot)}, the highest it's been.", "date": today})
            st["high"], st["high_day"] = pot, today
    st["max"] = max(st.get("max", 0), pot)
    if "high" not in st:
        st["high"] = pot
    return out


def notify(title, body, run=subprocess.run):
    """Show a notification on this Mac (Notification Centre). Elsewhere it just returns False."""
    if platform.system() != "Darwin":
        return False
    q = lambda s: '"' + str(s).replace("\\", "\\\\").replace('"', '\\"') + '"'  # noqa: E731
    try:
        run(["osascript", "-e", f"display notification {q(body)} with title {q(title)} subtitle {q('When can I FIRE?')} sound name \"Glass\""],
            timeout=10, check=False, capture_output=True)
        return True
    except (OSError, subprocess.SubprocessError):
        return False


class Alerts:
    def __init__(self, path, notify_fn=notify, log=print):
        self.path, self.notify, self.log = Path(path), notify_fn, log
        self.state = self._load()

    def _load(self):
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def save(self):
        self.path.parent.mkdir(mode=0o700, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(self.state, f)
        os.replace(tmp, self.path)

    def set_levels(self, levels, cities=None, basis=None):
        num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0  # noqa: E731
        clean = [{"id": str(lv.get("id"))[:20], "target": float(lv["target"])} for lv in (levels or [])[:12]
                 if isinstance(lv, dict) and num(lv.get("target"))]
        cl = [{"key": str(c.get("key"))[:60], "city": str(c.get("city") or c.get("key"))[:40], "target": float(c["target"]),
               **({"monthly": float(c["monthly"])} if num(c.get("monthly")) else {})}
              for c in (cities or [])[:40] if isinstance(c, dict) and c.get("key") and num(c.get("target"))]
        bs = {"place": str(basis.get("place") or "")[:60], "own": bool(basis.get("own"))} if isinstance(basis, dict) else None
        if clean != self.state.get("levels") or (cities is not None and cl != self.state.get("cities")) or (bs is not None and bs != self.state.get("basis")):
            self.state["levels"] = clean
            if cities is not None:
                self.state["cities"] = cl
            if bs is not None:
                self.state["basis"] = bs
            self.quiet()
            self.save()

    def quiet(self, cfg=None):
        """After the plan or the settings change: checkpoints you're already past are noted without a notification."""
        st = self.state.setdefault("track", {})
        if "last" in st:
            check(st["last"], st, settings(cfg or {"alerts": self.state.get("opts") or {}}), self.state.get("levels"), quiet=True,
                  cities=self.state.get("cities"))

    def run(self, pot, cfg):
        opts = settings(cfg)
        st = self.state.setdefault("track", {})
        before = json.dumps(st, sort_keys=True)
        self.state["opts"] = opts
        fired = check(pot, st, opts, self.state.get("levels"), cities=self.state.get("cities"))
        if pot is not None:
            st["last"] = pot
        for a in fired:
            self.notify(a["title"], a["body"])
            self.log(f"Alert: {a['title']}")
            hist = self.state.setdefault("recent", [])
            hist.insert(0, dict(a, at=time.time()))
            del hist[20:]
        if fired or json.dumps(st, sort_keys=True) != before:
            self.save()
        return fired

    def view(self, cfg):
        return {"settings": settings(cfg), "levels": self.state.get("levels") or [], "cities": self.state.get("cities") or [], "basis": self.state.get("basis"), "recent": self.state.get("recent") or [],
                "max": (self.state.get("track") or {}).get("max"), "mac": platform.system() == "Darwin"}
