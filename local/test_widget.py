"""Checks for local/widget.py: run with  python3 -m unittest discover -s local"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import widget  # noqa: E402

LEVELS = {"levels": [{"id": "net", "target": 10000}, {"id": "half", "target": 100000}, {"id": "fire", "target": 200000}]}


def acct(name, total, gain=0.0, aside=0.0, **kw):
    return dict({"name": name, "currency": "GBP", "total": total, "gain": gain, "setAside": aside, "setAsideGain": 0.0}, **kw)


def state(*accs, **kw):
    return dict({"connected": True, "accounts": list(accs), "errors": [], "updated": "2026-12-15T09:00:00+00:00"}, **kw)


def tx(kind, amount, day, ref=""):
    return {"type": kind, "amount": amount, "dateTime": day + "T10:00:00Z", "reference": ref}


class Build(unittest.TestCase):
    def test_total_is_your_part_of_all_accounts(self):
        d = widget.build(state(acct("ISA", 20000), acct("Invest", 5000, aside=1000), hasGifts=True, giftName="Mum"), LEVELS, {}, {}, True, "2026-12-15")
        self.assertEqual(d["total"], 24000)
        self.assertEqual([a["value"] for a in d["accounts"]], [20000, 4000])
        self.assertTrue(d["split"])

    def test_not_connected_or_no_totals(self):
        self.assertEqual(widget.build({"connected": False}, LEVELS, {}, {}, True)["connected"], False)
        self.assertNotIn("total", widget.build(state(acct("ISA", None)), LEVELS, {}, {}, True))

    def test_non_pound_account_is_not_summed(self):
        d = widget.build(state(acct("ISA", 100, currency="EUR")), LEVELS, {}, {}, True)
        self.assertNotIn("total", d)
        self.assertTrue(d["errors"])

    def test_next_level_and_progress(self):
        d = widget.build(state(acct("ISA", 55000)), LEVELS, {}, {}, True)
        # between Safety net (10,000) and Halfway (100,000): (55,000 - 10,000) / 90,000 = 50%
        self.assertEqual(d["next"]["id"], "half")
        self.assertEqual(d["next"]["togo"], 45000)
        self.assertEqual(d["next"]["percent"], 50.0)
        self.assertEqual(d["last"], "Safety net")
        self.assertEqual(d["fire"], {"target": 200000, "percent": 27.5})

    def test_before_first_level_and_after_last(self):
        d = widget.build(state(acct("ISA", 2500)), LEVELS, {}, {}, True)
        self.assertEqual(d["next"]["percent"], 25.0)
        self.assertNotIn("last", d)
        done = widget.build(state(acct("ISA", 250000)), LEVELS, {}, {}, True)
        self.assertIsNone(done["next"])
        self.assertTrue(done["allDone"])
        self.assertEqual(done["fire"]["percent"], 100.0)

    def test_no_levels_shared_yet(self):
        d = widget.build(state(acct("ISA", 5000)), {}, {}, {}, True)
        self.assertNotIn("next", d)
        self.assertNotIn("fire", d)


CITIES = {"levels": LEVELS["levels"], "basis": {"place": "the UK", "own": False},
          "cities": [{"key": "PT|Lisbon", "city": "Lisbon", "target": 500000, "monthly": 1700}, {"key": "TH|Bangkok", "city": "Bangkok", "target": 250000}]}


class Target(unittest.TestCase):
    def build(self, target=None, alerts=CITIES):
        return widget.build(state(acct("ISA", 50000)), alerts, {}, {}, True, "2026-12-15", target=target)

    def test_default_is_the_pages_number_named_by_its_place(self):
        d = self.build()
        self.assertEqual((d["against"], d["fire"]["target"], d["fire"]["percent"]), ("the UK", 200000, 25.0))
        self.assertEqual(d["choice"], {"kind": "page"})
        self.assertEqual([(o["kind"], o["label"], o["amount"]) for o in d["options"]],
                         [("page", "the UK", 200000), ("city", "Lisbon", 500000), ("city", "Bangkok", 250000)])

    def test_the_phone_never_gets_a_city(self):
        self.assertEqual(self.build()["phone"], {"percent": 25.0, "against": "the UK"})
        self.assertEqual(self.build({"kind": "city", "key": "PT|Lisbon"})["phone"], {"percent": 25.0, "against": "the UK"})  # card says 10.0
        self.assertEqual(self.build({"kind": "amount", "gbp": 400000})["phone"], {"percent": 12.5, "against": "Your own target"})
        self.assertNotIn("phone", self.build({"kind": "city", "key": "PT|Lisbon"}, alerts={"cities": CITIES["cities"]}))  # no page number to fall back on

    def test_own_spending_is_said(self):
        d = self.build(alerts=dict(CITIES, basis={"place": "the UK", "own": True}))
        self.assertEqual(d["against"], "the UK, your own spending")

    def test_a_city_changes_the_percent_but_not_the_levels(self):
        d = self.build({"kind": "city", "key": "PT|Lisbon"})
        self.assertEqual((d["against"], d["fire"]["percent"]), ("Lisbon", 10.0))
        self.assertEqual(d["next"]["id"], "half")  # the journey levels still come from the page
        self.assertEqual(d["choice"], {"kind": "city", "key": "PT|Lisbon"})

    def test_your_own_amount(self):
        d = self.build({"kind": "amount", "gbp": 400000})
        self.assertEqual((d["against"], d["fire"]["target"], d["fire"]["percent"]), ("Your own target", 400000, 12.5))

    def test_a_city_the_page_no_longer_sends_falls_back(self):
        d = self.build({"kind": "city", "key": "XX|Gone"})
        self.assertEqual((d["fire"]["target"], d["targetMissing"], d["choice"]), (200000, True, {"kind": "page"}))

    def test_a_chosen_amount_works_before_the_page_has_sent_levels(self):
        d = self.build({"kind": "amount", "gbp": 100000}, alerts={})
        self.assertEqual(d["fire"]["percent"], 50.0)
        self.assertNotIn("next", d)

    def test_picker_input_is_checked(self):
        self.assertEqual(widget.clean_target({"kind": "page"}), {"kind": "page"})
        self.assertEqual(widget.clean_target({"kind": "amount", "gbp": 250000.4}), {"kind": "amount", "gbp": 250000})
        for bad in ({}, {"kind": "city"}, {"kind": "amount", "gbp": 5}, {"kind": "amount", "gbp": "9"}, {"kind": "amount", "gbp": 2e9}, {"kind": "x"}):
            with self.assertRaises(ValueError):
                widget.clean_target(bad)


class Day(unittest.TestCase):
    def test_change_since_last_saved_day(self):
        snaps = {"ISA": {"2026-12-13": 9000, "2026-12-14": 10000}, "Invest": {"2026-12-14": 5000}}
        d = widget.build(state(acct("ISA", 10150), acct("Invest", 5050)), {}, snaps, {}, True, "2026-12-15")
        self.assertEqual(d["day"]["amount"], 200.0)
        self.assertEqual(d["day"]["percent"], 1.33)  # 200 / 15,000

    def test_deposit_is_not_counted_as_a_gain(self):
        snaps = {"ISA": {"2026-12-14": 10000}}
        txs = {"ISA": [tx("DEPOSIT", 500, "2026-12-15"), tx("DEPOSIT", 999, "2026-12-14")]}  # yesterday's was in the saved value already
        d = widget.build(state(acct("ISA", 10600)), {}, snaps, txs, True, "2026-12-15")
        self.assertEqual(d["day"]["amount"], 100.0)

    def test_withdrawal_is_not_counted_as_a_loss(self):
        snaps = {"ISA": {"2026-12-14": 10000}}
        txs = {"ISA": [tx("WITHDRAW", -400, "2026-12-15")]}
        d = widget.build(state(acct("ISA", 9650)), {}, snaps, txs, True, "2026-12-15")
        self.assertEqual(d["day"]["amount"], 50.0)

    def test_move_between_own_accounts_nets_out(self):
        snaps = {"ISA": {"2026-12-14": 10000}, "Invest": {"2026-12-14": 5000}}
        txs = {"ISA": [tx("TRANSFER", -1000, "2026-12-15", "r1")], "Invest": [tx("TRANSFER", 1000, "2026-12-15", "r1")]}
        d = widget.build(state(acct("ISA", 9000), acct("Invest", 6000)), {}, snaps, txs, True, "2026-12-15")
        self.assertEqual(d["day"]["amount"], 0.0)

    def test_transfer_in_from_elsewhere_counts_as_money_in(self):
        snaps = {"ISA": {"2026-12-14": 10000}}
        d = widget.build(state(acct("ISA", 12000)), {}, snaps, {"ISA": [tx("TRANSFER", 2000, "2026-12-15", "r9")]}, True, "2026-12-15")
        self.assertEqual(d["day"]["amount"], 0.0)

    def test_left_out_when_it_cannot_be_told(self):
        snaps = {"ISA": {"2026-12-14": 10000}}
        self.assertNotIn("day", widget.build(state(acct("ISA", 10100)), {}, snaps, {}, False, "2026-12-15"))  # history not loaded
        self.assertNotIn("day", widget.build(state(acct("ISA", 10100)), {}, {}, {}, True, "2026-12-15"))  # nothing saved yet
        self.assertNotIn("day", widget.build(state(acct("ISA", 10100)), {}, {"ISA": {"2026-12-15": 10000}}, {}, True, "2026-12-15"))  # only today's

    def test_deposit_after_the_value_was_saved_that_day_is_not_a_gain(self):
        snaps = {"ISA": {"2026-12-14": 10000}}
        times = {"ISA": {"2026-12-14": "2026-12-14T18:00:00+00:00"}}
        late, early = tx("DEPOSIT", 500, "2026-12-14"), tx("DEPOSIT", 300, "2026-12-14")
        late["dateTime"], early["dateTime"] = "2026-12-14T22:15:00Z", "2026-12-14T09:00:00Z"
        # 10,000 saved at 18:00, +500 paid in at 22:15 (not in the saved value), +300 at 09:00 (already in it), market +100
        d = widget.build(state(acct("ISA", 10600)), {}, snaps, {"ISA": [late, early]}, True, "2026-12-15", snap_times=times)
        self.assertEqual(d["day"]["amount"], 100.0)
        # with no saved time the same-day deposits are assumed to be in the saved value (the old behaviour)
        d = widget.build(state(acct("ISA", 10600)), {}, snaps, {"ISA": [late, early]}, True, "2026-12-15")
        self.assertEqual(d["day"]["amount"], 600.0)

    def test_an_older_value_is_not_called_today(self):
        # last value saved 3 days ago: that would be a 3-day move, so it is left out
        self.assertNotIn("day", widget.build(state(acct("ISA", 10100)), {}, {"ISA": {"2026-12-12": 10000}}, {}, True, "2026-12-15"))

    def test_every_account_needs_yesterdays_value(self):
        snaps = {"ISA": {"2026-12-14": 10000}, "Invest": {"2026-12-13": 5000}}  # Invest has nothing from yesterday
        self.assertNotIn("day", widget.build(state(acct("ISA", 10100), acct("Invest", 5100)), {}, snaps, {}, True, "2026-12-15"))

    def test_shared_shares_scale_the_change(self):
        snaps = {"ISA": {"2026-12-14": 10000}}
        d = widget.build(state(acct("ISA", 10200, aside=5100), hasGifts=True), {}, snaps, {}, True, "2026-12-15")
        self.assertEqual(d["total"], 5100)
        self.assertEqual(d["day"]["amount"], 100.0)  # half of the 200 move
        self.assertTrue(d["day"]["approx"])


if __name__ == "__main__":
    unittest.main()
