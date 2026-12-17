"""Checks for local/t212_history.py and local/alerts.py: run with  python3 -m unittest discover -s local"""
import sys
import tempfile
import unittest
from unittest import mock
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import alerts  # noqa: E402
import t212_history as H  # noqa: E402


def order(i):
    return {"order": {"id": i, "ticker": "VUAGl_EQ"}, "fill": {"id": 1000 + i, "quantity": 1}}


class Pages:
    """A fake Trading 212: `rows` newest first, served `per` to a page with nextPagePath, like the real API."""

    def __init__(self, rows, per=2, fail=None):
        self.rows, self.per, self.calls, self.fail = rows, per, [], fail

    def __call__(self, path):
        self.calls.append(path)
        if self.fail:
            code, self.fail = self.fail, None
            raise urllib.error.HTTPError(path, code, "no", {}, None)
        start = int(path.split("cursor=")[1]) if "cursor=" in path else 0
        nxt = start + self.per
        return {"items": self.rows[start:nxt],
                "nextPagePath": f"/api/v0/equity/history/orders?limit=50&cursor={nxt}" if nxt < len(self.rows) else None}


class Sync(unittest.TestCase):
    def test_first_run_walks_every_page_then_stops_early(self):
        api, st = Pages([order(i) for i in range(5, 0, -1)]), {}
        self.assertEqual(H.sync_one(api, "orders", st, now=1000, sleep=lambda s: None), 5)
        self.assertEqual(len(api.calls), 3)
        self.assertTrue(st["complete"])
        self.assertEqual(api.calls[1], "/equity/history/orders?limit=50&cursor=2")  # /api/v0 taken off nextPagePath
        # two new orders arrive: one page read, then it stops at the first page with nothing new
        api2 = Pages([order(7), order(6)] + [order(i) for i in range(5, 0, -1)])
        self.assertEqual(H.sync_one(api2, "orders", st, now=2000, sleep=lambda s: None), 2)
        self.assertEqual(len(api2.calls), 2)
        self.assertEqual(len(st["items"]), 7)

    def test_weekly_full_walk(self):
        api, st = Pages([order(i) for i in range(5, 0, -1)]), {}
        H.sync_one(api, "orders", st, now=1000, sleep=lambda s: None)
        api.calls.clear()
        H.sync_one(api, "orders", st, now=1000 + H.FULL_EVERY_S + 1, sleep=lambda s: None)
        self.assertEqual(len(api.calls), 3)

    def test_429_waits_and_retries_once(self):
        waits = []
        api = Pages([order(1)], fail=429)
        st = {}
        self.assertEqual(H.sync_one(api, "orders", st, sleep=waits.append), 1)
        self.assertTrue(waits and waits[0] >= 5)

    def test_403_is_raised_for_the_caller_to_record(self):
        with self.assertRaises(urllib.error.HTTPError):
            H.sync_one(Pages([], fail=403), "orders", {}, sleep=lambda s: None)

    def test_ids(self):
        self.assertEqual(H.item_id("orders", order(3)), "f1003")
        self.assertEqual(H.item_id("orders", {"order": {"id": 9}, "fill": None}), "o9")
        self.assertEqual(H.item_id("dividends", {"reference": "abc"}), "abc")


class HistoryClass(unittest.TestCase):
    def test_run_records_permissions_and_saves_privately(self):
        with tempfile.TemporaryDirectory() as d:
            def get(acc, path):
                if "dividends" in path:
                    raise urllib.error.HTTPError(path, 403, "no", {}, None)
                if path.startswith("/equity/metadata/instruments"):
                    return [{"ticker": "VUAGl_EQ", "type": "ETF", "currencyCode": "GBP"}, {"ticker": "OTHER", "type": "STOCK"}]
                if path.startswith("/equity/history"):
                    return {"items": [order(1)] if "orders" in path else [], "nextPagePath": None}
                return []
            h = H.History(d, get, lambda: [{"name": "ISA"}], log=lambda m: None)
            h.run_once(sleep=lambda s: None)
            v = h.view({}, [], "Mum")
            a = v["accounts"][0]
            self.assertEqual(a["has"]["orders"], "ok")
            self.assertEqual(a["has"]["dividends"], "missing")
            self.assertEqual(list(a["meta"]), ["VUAGl_EQ"])  # only instruments you've traded
            p = Path(d) / "t212-isa.json"
            self.assertEqual(p.stat().st_mode & 0o777, 0o600)
            self.assertNotIn("api_key", p.read_text())

    def test_snapshot_remembers_when_it_was_saved(self):
        with tempfile.TemporaryDirectory() as d:
            h = H.History(d, lambda acc, path: [], lambda: [{"name": "ISA"}], log=lambda m: None)
            h.snapshot("ISA", 1234.567, today="2026-12-14")
            data = h.account_data("ISA")
            self.assertEqual(data["snapshots"]["2026-12-14"], 1234.57)
            self.assertRegex(data["snapshot_times"]["2026-12-14"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$")

    def test_yahoo_pence_become_pounds(self):
        blob = {"chart": {"result": [{"meta": {"currency": "GBp"}, "timestamp": [1735804800, 1735891200],
                                      "indicators": {"quote": [{"close": [8000.0, None]}], "adjclose": [{"adjclose": [8000.0, None]}]}}]}}
        r = H.yahoo_closes("SWDA.L", "2025-01-01", fetch=lambda u: blob)
        self.assertEqual(r["prices"], [{"date": "2025-01-02", "close": 80.0}])
        with self.assertRaises(ValueError):
            H.yahoo_closes("EVIL", "2025-01-01", fetch=lambda u: blob)


class Alerts(unittest.TestCase):
    opts = alerts.settings({"alerts": {"step": 5000, "custom": [100000], "high": True}})
    levels = [{"id": "half", "target": 60000}, {"id": "fire", "target": 120000}]

    def test_first_check_is_quiet_then_each_checkpoint_once(self):
        st = {}
        self.assertEqual(alerts.check(52000, st, self.opts, self.levels, today="2026-01-01"), [])  # where you are now
        self.assertEqual(alerts.check(52400, st, self.opts, self.levels, today="2026-01-01"), [])  # under 1% above: not a new high yet
        got = alerts.check(60500, st, self.opts, self.levels, today="2026-01-02")
        self.assertEqual(sorted(a["key"] for a in got), ["high:2026-01-02", "level:half:60000", "step:5000:60000"])
        # dips and comes back: not again
        alerts.check(58000, st, self.opts, self.levels, today="2026-01-03")
        self.assertEqual(alerts.check(60600, st, self.opts, self.levels, today="2026-01-03"), [])
        got = alerts.check(101000, st, self.opts, self.levels, today="2026-01-04")
        self.assertIn("custom:100000", [a["key"] for a in got])
        self.assertIn("step:5000:100000", [a["key"] for a in got])  # one alert for the highest round number passed

    def test_new_high_at_most_once_a_day(self):
        st = {}
        o = alerts.settings({"alerts": {"step": 0, "high": True, "levels": False}})
        alerts.check(1000, st, o, [], today="d1")
        self.assertEqual(len(alerts.check(1020, st, o, [], today="d1")), 1)
        self.assertEqual(alerts.check(1100, st, o, [], today="d1"), [])
        self.assertEqual(len(alerts.check(1120, st, o, [], today="d2")), 1)

    def test_switched_off(self):
        st = {}
        o = alerts.settings({"alerts": {"enabled": False}})
        alerts.check(1, st, o, [])
        self.assertEqual(alerts.check(10 ** 6, st, o, []), [])

    def test_new_plan_with_a_level_already_passed_is_quiet(self):
        with tempfile.TemporaryDirectory() as d:
            sent = []
            a = alerts.Alerts(Path(d) / "alerts.json", notify_fn=lambda t, b: sent.append(t), log=lambda m: None)
            cfg = {"alerts": {"step": 0}}
            a.run(70000, cfg)
            a.set_levels([{"id": "half", "target": 60000}, {"id": "fire", "target": 120000}])
            a.run(71000, cfg)
            self.assertEqual(sent, [])
            a.run(121000, cfg)
            self.assertEqual(sent, ["Level unlocked: FIRE"])

    def test_city_unlocks_once_each_and_quiet_for_a_new_plan(self):
        with tempfile.TemporaryDirectory() as d:
            sent = []
            a = alerts.Alerts(Path(d) / "alerts.json", notify_fn=lambda t, b: sent.append((t, b)), log=lambda m: None)
            cfg = {"alerts": {"step": 0, "levels": False}}
            # Bangkok: £1,000 a month = £12,000 a year; at 4% that's a pot of £300,000. Paris: £2,500 a month -> £750,000.
            cities = [{"key": "TH|Bangkok|local", "city": "Bangkok", "target": 300000, "monthly": 1000},
                      {"key": "FR|Paris|local", "city": "Paris", "target": 750000, "monthly": 2500}]
            a.set_levels([{"id": "fire", "target": 900000}], cities)
            a.run(310000, cfg)  # first check: already past Bangkok, remembered quietly
            self.assertEqual(sent, [])
            a.run(749999, cfg)
            self.assertEqual(sent, [])
            a.run(750000, cfg)
            self.assertEqual(sent, [("You can now live in Paris", "Your pot can now pay £2,500 a month for good: a local's life in Paris.")])
            a.run(700000, cfg)
            a.run(760000, cfg)
            self.assertEqual(len(sent), 1)  # a dip and back: not again
            # a new plan where Paris costs more: quiet until the pot passes the new amount
            a.set_levels([{"id": "fire", "target": 900000}], [dict(cities[1], target=800000, monthly=2667)])
            a.run(770000, cfg)
            self.assertEqual(len(sent), 1)
            a.run(800000, cfg)
            self.assertEqual(sent[-1][0], "You can now live in Paris")
            self.assertEqual(a.view(cfg)["cities"][0]["target"], 800000)

    def test_city_alerts_can_be_switched_off(self):
        st = {}
        o = alerts.settings({"alerts": {"step": 0, "levels": False, "cities": False}})
        c = [{"key": "TH|Bangkok|local", "city": "Bangkok", "target": 300000}]
        alerts.check(1, st, o, [], cities=c)
        self.assertEqual(alerts.check(400000, st, o, [], cities=c), [])
        self.assertFalse(alerts.clean_settings({"cities": False})["cities"])

    def test_settings_are_checked(self):
        with self.assertRaises(ValueError):
            alerts.clean_settings({"step": 5})
        with self.assertRaises(ValueError):
            alerts.clean_settings({"custom": ["lots"]})
        self.assertEqual(alerts.clean_settings({"step": "2500", "custom": ["£100,000"]})["custom"], [100000.0])

    def test_notification_text_is_quoted(self):
        calls = []
        with mock.patch.object(alerts.platform, "system", return_value="Darwin"):
            self.assertTrue(alerts.notify('Say "hi"', "a\\b", run=lambda args, **k: calls.append(args)))
        self.assertIn('\\"hi\\"', calls[0][2])


if __name__ == "__main__":
    unittest.main()
