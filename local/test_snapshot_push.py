"""Checks for local/snapshot_push.py: run with  python3 -m unittest discover -s local"""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import snapshot_push as sp  # noqa: E402

CFG = {"snapshot": {"url": "https://box.example/snapshot", "token": "t" * 30}}
VIEW = {"connected": True, "total": 1234.5, "accounts": [{"name": "ISA", "value": 1234.5, "gain": 10.0, "stale": False}],
        "day": {"amount": 5.0, "percent": 0.4, "approx": False}, "fire": {"target": 9999, "percent": 12.0},
        "next": {"id": "net", "name": "Safety net", "target": 2000, "togo": 766, "percent": 60.0},
        "errors": ["secret-looking text"], "against": "Lisbon", "fire": {"target": 518994, "percent": 4.0}, "phone": {"percent": 9.2, "against": "the UK"}, "options": [{"label": "x", "amount": 1}], "choice": {"kind": "page"}, "giftName": "Mum", "splitMissing": True, "updated": "2026-12-15T09:00:00+00:00"}


class Resp:
    status = 204
    def __enter__(self): return self
    def __exit__(self, *a): return False


class Push(unittest.TestCase):
    def test_off_without_settings_or_with_plain_http(self):
        self.assertIsNone(sp.settings({}))
        self.assertIsNone(sp.settings({"snapshot": {"url": "http://x/y", "token": "t" * 30}}))
        self.assertIsNone(sp.settings({"snapshot": {"url": "https://x/y", "token": "short"}}))
        self.assertFalse(sp.push({}, VIEW, opener=lambda *a, **k: self.fail("sent while off")))

    def test_nothing_sent_without_real_figures(self):
        for view in ({"connected": False}, {"connected": True, "errors": ["x"]}, None):
            self.assertFalse(sp.push(CFG, view, opener=lambda *a, **k: self.fail("sent with no figures")))

    def test_only_the_card_figures_leave_with_the_write_token(self):
        seen = {}

        def opener(req, timeout=None):
            seen.update(url=req.full_url, method=req.get_method(), auth=req.get_header("Authorization"), body=json.loads(req.data))
            return Resp()
        self.assertTrue(sp.push(CFG, VIEW, opener=opener))
        self.assertEqual((seen["url"], seen["method"]), ("https://box.example/snapshot", "PUT"))
        self.assertEqual(seen["auth"], "Bearer " + "t" * 30)
        self.assertEqual(seen["body"]["total"], 1234.5)
        self.assertEqual(seen["body"]["against"], "the UK")  # not the card's city
        self.assertEqual(seen["body"]["fire"], {"percent": 9.2})  # no £ target, and not the city's percentage
        for leaked in ("errors", "giftName", "splitMissing", "connected", "options", "choice", "phone"):
            self.assertNotIn(leaked, seen["body"])

    def test_a_server_problem_is_raised_for_the_log(self):
        def boom(*a, **k): raise OSError("no network")
        with self.assertRaises(OSError):
            sp.push(CFG, VIEW, opener=boom)


if __name__ == "__main__":
    unittest.main()
