"""The small live card at /widget/: your pot now, how it moved today, and how far to your next FIRE level.

Everything here is worked out from figures the server already holds (the Trading 212 totals it reads each minute, the
daily values it keeps, your cached transactions and the FIRE levels the main page sent). Nothing new is asked of
Trading 212 and nothing is sent anywhere: the card is read from this computer only (127.0.0.1).

How "today" is worked out: today's value of your accounts minus the value saved yesterday, minus any
money you paid in (or took out) since then. Without that last step a deposit would look like a market gain. If an
account has no earlier value saved yet, or your history hasn't loaded, the change is left out rather than guessed.
"""
from datetime import datetime, timedelta, timezone

LEVEL_NAMES = {"net": "Safety net", "year": "One year free", "coast": "Coast FIRE", "half": "Halfway", "fire": "FIRE", "fat": "Fat FIRE"}


def _num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _day(iso):
    """YYYY-MM-DD of a Trading 212 timestamp, or None."""
    s = str(iso or "")[:10]
    return s if len(s) == 10 and s[4] == "-" and s[7] == "-" else None


def _when(iso):
    """A Trading 212 timestamp as a UTC moment, or None."""
    try:
        d = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def _flows(txs_by_account, since, cutoffs=None):
    """Money you put in (+) or took out (-) after each account's saved value of day `since`, across all accounts, in each
    account's currency. `cutoffs` {account: when that value was saved (ISO, UTC)}: a deposit made later that same day still
    counts. With no time saved, the whole of `since` counts as already in the saved value.
    Moves between your own Trading 212 accounts appear in both and net to nothing, so they are left out."""
    refs = {}
    for acc, txs in txs_by_account.items():
        for t in txs:
            if t.get("type") == "TRANSFER" and t.get("reference"):
                refs.setdefault(t["reference"], set()).add(acc)
    total = 0.0
    for acc, txs in txs_by_account.items():
        cut = _when((cutoffs or {}).get(acc))
        for t in txs:
            d, amt = _day(t.get("dateTime")), _num(t.get("amount"))
            if d is None or amt is None or d < since:
                continue
            if d == since:  # same day as the saved value: only what came after it was saved
                at = _when(t.get("dateTime"))
                if cut is None or at is None or at <= cut:
                    continue
            kind = t.get("type")
            if kind in ("DEPOSIT", "WITHDRAW"):
                total += amt
            elif kind == "TRANSFER" and len(refs.get(t.get("reference"), ())) < 2:
                total += amt
    return total


def _yesterday(today):
    return (datetime.strptime(today, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")


def day_change(accounts, snaps_by_account, txs_by_account, today, synced, snap_times=None):
    """(change in pounds, percent) for today, or None when it can't be told honestly. `accounts` are the server's
    live accounts (GBP, whole account), `snaps_by_account` {name: {date: value}}.
    Every account must have a value saved yesterday: an older one would make "today" a change over several days, and
    accounts compared from different days would count a deposit or a market move twice or not at all."""
    if not accounts or not synced:
        return None
    since = _yesterday(today)
    before, now_total = 0.0, 0.0
    for a in accounts:
        total, then = _num(a.get("total")), _num((snaps_by_account.get(a["name"]) or {}).get(since))
        if total is None or then is None:
            return None
        before += then
        now_total += total
    if before <= 0:
        return None
    change = now_total - before - _flows(txs_by_account, since, {n: (t or {}).get(since) for n, t in (snap_times or {}).items()})
    return change, change / before * 100


def build(state, alerts_state, snaps_by_account, txs_by_account, synced, today=None, snap_times=None, target=None):
    """The card's figures. `state` is the server's live STATE; `alerts_state` the saved FIRE levels."""
    today = today or datetime.now().strftime("%Y-%m-%d")
    out = {"connected": bool(state.get("connected")), "updated": state.get("updated"),
           "errors": [e.get("message") for e in state.get("errors") or [] if isinstance(e, dict)][:2]}
    accs = [a for a in state.get("accounts") or [] if _num(a.get("total")) is not None]
    if not out["connected"] or not accs:
        return out
    if any(a.get("currency", "GBP") != "GBP" for a in accs):
        out["errors"].append("This card shows pounds only, and one of your accounts isn't in pounds.")
        return out
    split = bool(state.get("hasGifts"))
    rows, mine, whole = [], 0.0, 0.0
    for a in accs:
        w, aside = float(a["total"]), float(a.get("setAside") or 0)
        gain = _num(a.get("gain"))
        rows.append({"name": a["name"], "value": round(w - aside, 2),
                     "gain": None if gain is None else round(gain - (a.get("setAsideGain") or 0), 2), "stale": bool(a.get("stale"))})
        mine += w - aside
        whole += w
    out.update(total=round(mine, 2), accounts=rows, split=split, splitMissing=any(a.get("splitMissing") for a in accs),
               giftName=state.get("giftName") if split else None)
    ch = day_change(accs, snaps_by_account, txs_by_account, today, synced, snap_times)
    if ch is not None:
        change, pct = ch
        ratio = mine / whole if whole else 1.0  # your part of the day's move, assuming your shares move like the rest
        out["day"] = {"amount": round(change * ratio, 2), "percent": round(pct, 2), "approx": split}

    levels = sorted((lv for lv in (alerts_state.get("levels") or []) if _num(lv.get("target")) and lv["target"] > 0),
                    key=lambda lv: lv["target"])
    page_fire = next((lv for lv in levels if lv.get("id") == "fire"), None)
    basis = alerts_state.get("basis") if isinstance(alerts_state.get("basis"), dict) else {}
    place = str(basis.get("place") or "").strip()
    page_label = ((place + ", your own spending") if basis.get("own") and place else "Your own spending" if basis.get("own")
                  else place or "Your plan")
    cities = [c for c in (alerts_state.get("cities") or []) if isinstance(c, dict) and c.get("key") and _num(c.get("target")) and c["target"] > 0]
    options = ([{"kind": "page", "label": page_label, "amount": round(page_fire["target"])}] if page_fire else []) \
        + [{"kind": "city", "key": c["key"], "label": str(c.get("city") or c["key"]), "amount": round(c["target"])} for c in cities]
    choice = target if isinstance(target, dict) else {"kind": "page"}
    against = None
    if choice.get("kind") == "amount" and _num(choice.get("gbp")):
        against = {"kind": "amount", "label": "Your own target", "amount": choice["gbp"]}
    elif choice.get("kind") == "city":
        c = next((c for c in cities if c["key"] == choice.get("key")), None)
        against = {"kind": "city", "key": c["key"], "label": str(c.get("city") or c["key"]), "amount": c["target"]} if c else None
    if against is None and page_fire:
        against = {"kind": "page", "label": page_label, "amount": page_fire["target"]}
        if choice.get("kind") not in (None, "page"):
            out["targetMissing"] = True  # the chosen city isn't in the list the page sent: fell back to the page's number
    out["options"] = options
    out["choice"] = {k: choice[k] for k in ("kind", "key", "gbp") if k in choice} if not out.get("targetMissing") else {"kind": "page"}
    if against:
        out["fire"] = {"target": round(against["amount"]), "percent": round(min(mine / against["amount"], 1) * 100, 1)}
        out["against"] = against["label"]
    # What the phone gets (the snapshot box's open /progress address has no password): never a city. A city's target is public,
    # so its percentage would give your pot away. The phone follows your own page number, or your own amount if you typed one.
    safe = against if against and against["kind"] in ("page", "amount") else (
        {"label": page_label, "amount": page_fire["target"]} if page_fire else None)
    if safe:
        out["phone"] = {"percent": round(min(mine / safe["amount"], 1) * 100, 1), "against": safe["label"]}
    if levels:
        passed = [lv for lv in levels if mine >= lv["target"]]
        ahead = [lv for lv in levels if mine < lv["target"]]
        if ahead:
            nxt = ahead[0]
            floor = passed[-1]["target"] if passed else 0
            out["next"] = {"id": nxt["id"], "name": LEVEL_NAMES.get(nxt["id"], str(nxt["id"])), "target": round(nxt["target"]),
                           "togo": round(nxt["target"] - mine), "percent": round((mine - floor) / (nxt["target"] - floor) * 100, 1)}
        else:
            out["next"] = None
            out["allDone"] = True
        if passed:
            out["last"] = LEVEL_NAMES.get(passed[-1]["id"], str(passed[-1]["id"]))
    return out


def clean_target(body):
    """What the FIRE percentage is measured against, from the card's picker: the page's own number, one of the
    cities the page sent, or an amount of your own."""
    kind = body.get("kind")
    if kind == "page":
        return {"kind": "page"}
    if kind == "city":
        key = str(body.get("key") or "")[:60]
        if not key:
            raise ValueError("Pick a city.")
        return {"kind": "city", "key": key}
    if kind == "amount":
        gbp = _num(body.get("gbp"))
        if gbp is None or not 1000 <= gbp <= 1e9:
            raise ValueError("Pick an amount between £1,000 and £1,000,000,000.")
        return {"kind": "amount", "gbp": round(gbp)}
    raise ValueError("Pick what to measure against.")
