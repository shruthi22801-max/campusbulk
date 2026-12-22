"""Regression checks for the two TechFest examples in finalized ppt.pdf."""
import datetime as dt
import unittest
from unittest.mock import patch

import server as app


class TechFest(unittest.TestCase):
    def setUp(self):
        app.reset()

    def choose(self):
        app.plan(app.S["event"])
        app.choose({"id": "dabba"})

    def approve(self):
        app.approve({"decision": "approve"})

    def test_matches(self):
        state = app.view()
        self.assertEqual([(k["name"], k["quote"]["total"]) for k in state["matches"]],
                         [("Dabba Garam", 1072500), ("Box8", 1105000)])
        excluded, = state["rejected"]
        self.assertEqual(excluded["name"], "Nothing But Chicken")
        self.assertEqual(len(excluded["reasons"]), 2)
        app.plan(state["event"])
        with self.assertRaises(app.Bad):
            app.choose({"id": "nbc"})
        for k in state["matches"] + state["rejected"]:
            q = k["quote"]
            self.assertEqual(q["total"], sum(q[key] for key in ("food","food_gst","delivery","delivery_gst")))

    def test_large(self):
        app.template({"large": True})
        self.choose()
        self.assertEqual(app.S["quote"]["total"], 1980000)
        self.assertEqual(app.S["event"]["veg"], 70)

    def test_approval(self):
        self.choose()
        self.approve()
        app.fund({"total": 1072500})
        app.headcount({"heads": 70, "veg": 40})
        self.assertFalse(app.S["funded"])
        self.assertEqual(app.S["approval"]["status"], "pending")
        with self.assertRaises(app.Bad):
            app.lock({})
        self.approve()
        with self.assertRaises(app.Bad):
            app.fund({"total": 1072500})
        app.fund({"total": 1155000})
        app.unavailable({})
        self.assertFalse(app.S["funded"])
        self.assertEqual(app.view()["matches"][0]["name"], "Box8")

    def test_late(self):
        self.choose()
        self.approve()
        real_datetime = dt.datetime
        now = app.deadline() + dt.timedelta(hours=1)
        class Late(real_datetime):
            @classmethod
            def now(cls):
                return now
        with patch.object(dt, "datetime", Late):
            with self.assertRaises(app.Bad):
                app.fund({"total": 1072500})
            with self.assertRaises(app.Bad):
                self.approve()
            app.approve({"decision":"approve","exception":True})
            app.headcount({"heads":70,"veg":42})
            self.assertEqual(app.S["approval"]["status"], "pending")

    def test_handover(self):
        self.choose()
        self.approve()
        app.fund({"total":1072500})
        app.lock({})
        app.delay({})
        self.assertEqual(app.view()["timeline"][-1]["time"], "16:40")
        for _ in range(4):
            app.advance({})
        with self.assertRaises(app.Bad):
            app.advance({"otp":"1234"})
        app.advance({"otp":"4821"})
        app.rate({"rating":5})
        original = app.logic.event_time(app.S["event"])
        app.template({})
        self.assertEqual(app.logic.event_time(app.S["event"]), original + dt.timedelta(days=7))
        self.assertFalse(app.S["locked"])


if __name__ == "__main__":
    unittest.main()
