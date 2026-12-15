"""Checks for local/server.py: run with  python3 -m unittest discover -s local"""
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402

# the shape Trading 212 documents for GET /api/v0/equity/account/summary
SUMMARY = {"id": 1, "currency": "GBP", "totalValue": 15250.0,
           "cash": {"availableToTrade": 200.0, "reservedForOrders": 40.0, "inPies": 10.0},
           "investments": {"currentValue": 15000.0, "totalCost": 12000.0, "unrealizedProfitLoss": 3000.0, "realizedProfitLoss": 55.0}}


class Summary(unittest.TestCase):
    def test_total_is_holdings_plus_all_cash(self):
        r = server.read_summary("Invest", SUMMARY)
        self.assertEqual(r["cash"], 250.0)
        self.assertEqual(r["total"], 15250.0)
        self.assertEqual(r["gain"], 3000.0)
        self.assertEqual(r["currency"], "GBP")

    def test_parts_win_over_total_value(self):
        r = server.read_summary("ISA", dict(SUMMARY, totalValue=999))
        self.assertEqual(r["total"], 15250.0)

    def test_total_value_used_when_parts_missing(self):
        self.assertEqual(server.read_summary("ISA", {"totalValue": 321.5})["total"], 321.5)

    def test_junk_is_safe(self):
        r = server.read_summary("ISA", {"currency": "<b>", "cash": "x", "investments": None})
        self.assertIsNone(r["total"])
        self.assertEqual(r["currency"], "GBP")
        self.assertIsNone(server.read_summary("ISA", None)["total"])
        self.assertIsNone(server.read_summary("ISA", {"investments": {"currentValue": True}})["total"])


class Keys(unittest.TestCase):
    def test_empty_box_keeps_saved_key(self):
        cfg = {"accounts": [{"name": "ISA", "api_key": "k1", "api_secret": "s1"}]}
        out = server.merge_keys({"accounts": [{"name": "ISA"}, {"name": "Invest", "api_key": "k2", "api_secret": "s2"}]}, cfg)
        self.assertEqual(out, [{"name": "ISA", "api_key": "k1", "api_secret": "s1"}, {"name": "Invest", "api_key": "k2", "api_secret": "s2"}])

    def test_only_known_accounts(self):
        out = server.merge_keys({"accounts": [{"name": "Evil", "api_key": "a", "api_secret": "b"}]}, {"accounts": []})
        self.assertEqual(out, [])

    def test_remove(self):
        cfg = {"accounts": [{"name": "ISA", "api_key": "k1", "api_secret": "s1"}]}
        self.assertEqual(server.merge_keys({"accounts": [{"name": "ISA", "remove": True}]}, cfg), [])

    def test_saved_file_is_private(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "config.json"
            server.save_config({"accounts": [{"name": "ISA", "api_key": "k", "api_secret": "s"}]}, p)
            self.assertEqual(p.stat().st_mode & 0o777, 0o600)
            loaded = server.load_config(p)
            self.assertEqual(loaded["accounts"][0]["api_key"], "k")
            self.assertEqual(loaded["_saved"], p.stat().st_mtime)
            server.save_config(loaded, p)  # the save time is never written into the file
            self.assertNotIn("_saved", p.read_text())

    def test_hint_shows_only_last_four(self):
        self.assertEqual(server.key_hint("abcdefghijkl"), "…ijkl")
        self.assertEqual(server.key_hint("short"), "")


class Refresh(unittest.TestCase):
    def test_keeps_last_good_figures_on_error(self):
        cfg = {"accounts": [{"name": "ISA", "api_key": "KEY123456789", "api_secret": "SECRET98765"},
                           {"name": "Invest", "api_key": "KEY123456789", "api_secret": "SECRET98765"}]}
        server.refresh(cfg, get=lambda acc, path: SUMMARY, pause=0)

        def failing(acc, path):
            if acc["name"] == "Invest":
                raise urllib.error.HTTPError("u", 401, "no", {}, None)
            return SUMMARY
        st = server.refresh(cfg, get=failing, pause=0)
        inv = next(a for a in st["accounts"] if a["name"] == "Invest")
        self.assertTrue(inv["stale"])
        self.assertIn("didn't accept", st["errors"][0]["message"])
        self.assertNotIn("KEY1234", json.dumps(st))
        self.assertNotIn("SECRET98", json.dumps(st))

    def test_no_keys_means_not_connected(self):
        self.assertFalse(server.refresh({"accounts": []}, get=None)["connected"])


POS = [{"quantity": 20, "instrument": {"ticker": "VUAGl_EQ", "name": "Vanguard S&P 500 (Acc)"},
        "walletImpact": {"currentValue": 2000.0, "unrealizedProfitLoss": 400.0}},
       {"quantity": 10, "instrument": {"ticker": "AAPL_US_EQ", "name": "Apple"},
        "walletImpact": {"currentValue": 1500.0, "unrealizedProfitLoss": 300.0}}]


class Gifts(unittest.TestCase):
    def test_shares_are_split_by_value_and_gain(self):
        gifts = server.clean_gifts({"gifts": [{"account": "ISA", "match": ["vuag"], "shares": 5}]})
        aside, gain, rows = server.split("ISA", server.read_positions(POS), gifts)
        self.assertAlmostEqual(aside, 500.0)   # 5 of 20 shares of £2,000
        self.assertAlmostEqual(gain, 100.0)    # and 5/20 of the £400 gain
        self.assertEqual(rows[0]["asideShares"], 5)

    def test_theirs_is_a_count_of_shares_and_the_rest_is_yours(self):
        # 19,030 shares in the ISA, 1,567 of them Mum's: 17,463 are yours. Value and gain split the same way.
        pos = [{"quantity": 19030, "instrument": {"ticker": "2DGd_EQ", "name": "Sivers Semiconductors"},
                "walletImpact": {"currentValue": 19030.0, "unrealizedProfitLoss": -3806.0}}]
        gifts = server.clean_gifts({"gifts": [{"account": "ISA", "match": ["2DGd_EQ"], "shares": 1567}]})
        aside, gain, rows = server.split("ISA", server.read_positions(pos), gifts)
        self.assertAlmostEqual(aside, 1567.0)              # £1 a share in this example
        self.assertAlmostEqual(19030.0 - aside, 17463.0)   # your part
        self.assertAlmostEqual(gain, -3806.0 * 1567 / 19030)
        self.assertEqual(rows[0]["asideShares"], 1567)

    def test_rule_only_applies_to_its_account(self):
        gifts = server.clean_gifts({"gifts": [{"account": "Invest", "match": ["Apple"], "shares": 10}]})
        self.assertEqual(server.split("ISA", server.read_positions(POS), gifts)[0], 0)

    def test_fraction_and_clamping(self):
        p = {"ticker": "X", "name": "", "quantity": 4}
        self.assertEqual(server.gift_fraction("ISA", p, [{"account": "ISA", "match": ["x"], "shares": 99, "fraction": None}]), 1.0)
        self.assertEqual(server.gift_fraction("ISA", p, [{"account": "ISA", "match": ["x"], "shares": None, "fraction": 0.25}]), 0.25)

    def test_old_tracker_rules_are_read(self):
        cfg = {"gift_name": "Mum", "gifts": [{"account": "ISA", "match": ["Apple"], "shares": 10}, {"account": "Nope", "match": ["x"], "shares": 1}, "junk"]}
        self.assertEqual(len(server.clean_gifts(cfg)), 1)

    def test_rules_from_the_page(self):
        r = server.split_rules({"gift_name": " Mum ", "gifts": [{"account": "ISA", "ticker": "AAPL_US_EQ", "shares": 3},
                                                              {"account": "ISA", "ticker": "VUAGl_EQ", "shares": 0}]})
        self.assertEqual(r, {"gift_name": "Mum", "gifts": [{"account": "ISA", "match": ["AAPL_US_EQ"], "shares": 3}]})
        with self.assertRaises(ValueError):
            server.split_rules({"gifts": [{"account": "ISA", "ticker": "X", "shares": 1}]})  # whose?
        with self.assertRaises(ValueError):
            server.split_rules({"gift_name": "Mum", "gifts": [{"account": "ISA", "ticker": "X", "shares": -1}]})

    def test_refresh_reports_the_split(self):
        cfg = {"gift_name": "Mum", "gifts": [{"account": "ISA", "match": ["Apple"], "shares": 4}],
               "accounts": [{"name": "ISA", "api_key": "k", "api_secret": "s"}]}
        st = server.refresh(cfg, get=lambda acc, path: POS if path == server.POSITIONS else SUMMARY, pause=0)
        a = st["accounts"][0]
        self.assertAlmostEqual(a["setAside"], 600.0)
        self.assertAlmostEqual(a["setAsideGain"], 120.0)
        self.assertTrue(st["hasGifts"])
        self.assertEqual(st["giftName"], "Mum")

    def test_no_portfolio_permission_is_flagged(self):
        cfg = {"gift_name": "Mum", "gifts": [{"account": "ISA", "match": ["Apple"], "shares": 4}],
               "accounts": [{"name": "ISA", "api_key": "k", "api_secret": "s"}]}
        server.STATE.clear()

        def get(acc, path):
            if path == server.POSITIONS:
                raise urllib.error.HTTPError("u", 403, "no", {}, None)
            return SUMMARY
        st = server.refresh(cfg, get=get, pause=0)
        self.assertTrue(st["accounts"][0]["splitMissing"])
        self.assertIn("Portfolio", st["errors"][0]["message"])


class Web(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def get(self, path, headers=None):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", headers=headers or {})
        try:
            with urllib.request.urlopen(req) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, b""

    def test_serves_the_site_without_the_visit_counter(self):
        code, body = self.get("/")
        self.assertEqual(code, 200)
        self.assertIn(b"live.js", body)
        self.assertNotIn(b"gc.zgo.at/count.js", body)

    def test_other_sites_are_refused(self):
        self.assertEqual(self.get("/api/live", {"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.get("/api/live", {"Host": "evil.example"})[0], 403)

    def test_widget_card_and_its_figures_stay_on_this_computer(self):
        code, body = self.get("/widget/")
        self.assertEqual(code, 200)
        self.assertIn(b"widget.js", body)
        self.assertNotIn(b"gc.zgo.at/count.js", body)
        code, body = self.get("/api/widget")
        self.assertEqual(code, 200)
        self.assertNotIn(b"api_key", body)  # never any key or secret
        self.assertEqual(self.get("/api/widget", {"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.get("/api/widget", {"Host": "evil.example"})[0], 403)

    def test_no_escape_from_the_site_folder(self):
        self.assertEqual(self.get("/../local/config.json")[0], 404)
        self.assertEqual(self.get("/%2e%2e/local/server.py")[0], 404)

    def test_post_needs_this_page(self):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}/api/setup/save", data=b"{}", method="POST",
                                     headers={"Content-Type": "application/json"})
        with self.assertRaises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(req)
        self.assertEqual(e.exception.code, 403)


if __name__ == "__main__":
    unittest.main()
