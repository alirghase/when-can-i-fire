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
            self.assertEqual(server.load_config(p)["accounts"][0]["api_key"], "k")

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
