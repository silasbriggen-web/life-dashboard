"""Unit tests for garmin/sync_intervals.py with mocked intervals.icu answers (no network, no keys).
Run:  python -m unittest tests/test_sync_intervals.py   (works without the `requests` package too)
"""
import os
import sys
import unittest
from unittest import mock

try:
    import requests  # noqa: F401
except ImportError:  # the tests never touch the network, so a stub is enough
    sys.modules["requests"] = mock.MagicMock(RequestException=Exception)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "garmin"))
import sync_intervals as si  # noqa: E402


def fake_get_json(answers):
    """answers: {path: data}; unknown paths answer an empty list."""
    def fn(path, params):
        a = answers.get(path, [])
        return a(params) if callable(a) else a
    return fn


class Build(unittest.TestCase):
    def run_build(self, wellness, activities):
        with mock.patch.object(si, "get_json", fake_get_json({"wellness": wellness, "activities": activities})):
            return si.build("2026-12-01", "2026-12-03")

    def test_new_wellness_fields(self):
        rows = self.run_build([{"id": "2026-12-01", "floorsClimbed": 12, "soreness": 2, "mood": 3,
                                "sportInfo": [{"type": "Ride", "eftp": 231.6}, {"type": "Run", "eftp": 300}]}], [])
        r = rows[0]
        self.assertEqual((r["floors"], r["soreness"], r["mood"]), (12, 2, 3))
        self.assertEqual((r["eftp_ride"], r["eftp_run"]), (232, 300))

    def test_missing_and_null_fields_are_dropped(self):
        rows = self.run_build([{"id": "2026-12-02", "floorsClimbed": None, "soreness": None, "sportInfo": None,
                                "sleepSecs": None, "hrv": 55}], [])
        r = rows[0]
        self.assertEqual(r["hrv"], 55)
        for k in ("floors", "soreness", "eftp_ride", "eftp_run", "sleep_h"):
            self.assertNotIn(k, r)

    def test_sport_info_garbage(self):
        self.assertIsNone(si.sport_eftp({"sportInfo": [None, {"type": "Ride"}, "x"]}, ("Ride",)))
        self.assertIsNone(si.sport_eftp({}, ("Ride",)))

    def test_activity_extras(self):
        act = {"id": 7, "type": "Run", "start_date_local": "2026-12-02T07:00:00", "distance": 10000, "moving_time": 3000,
               "icu_lap_count": 5, "interval_summary": ["4x 3m 4:00/km"], "polarization_index": 1.234, "gap": 3.0,
               "average_step_length": 1.1234, "average_vertical_oscillation": 8.46, "average_stance_time": 241.7,
               "feel": 2, "kg_lifted": None, "icu_hrr": {"x": 1}}
        a = self.run_build([], [act])[0]["activities"][0]
        self.assertEqual((a["laps"], a["intv"], a["pi"], a["gap_kmh"]), (5, ["4x 3m 4:00/km"], 1.23, 10.8))
        self.assertEqual((a["stride"], a["vert"], a["gct"], a["feel"]), (1.12, 8.5, 242, 2))
        self.assertNotIn("kg_lifted", a)
        self.assertNotIn("hrr", a)

    def test_activity_without_extras_and_odd_summary(self):
        act = {"id": 8, "type": "WeightTraining", "start_date_local": "2026-12-03T18:00:00", "elapsed_time": 3000, "interval_summary": None,
               "icu_lap_count": 0, "polarization_index": None, "gap": None}
        a = self.run_build([], [act])[0]["activities"][0]
        for k in ("laps", "intv", "pi", "gap_kmh", "stride"):
            self.assertNotIn(k, a)


class Curves(unittest.TestCase):
    def curve(self, label, days, xkey, xs, vs, ids=None):
        return {"label": label, "days": days, xkey: xs, "values": vs, "activity_id": ids or ["a1"] * len(xs)}

    def test_pace_curve_by_label_not_order(self):
        # the API dropped s0: only two curves come back, in an order we must not rely on
        data = {"list": [self.curve("All time", 357, "distance", [1000, 5000], [4.0, 3.5], ["a1", "a2"]),
                         self.curve("42 days", 43, "distance", [1000, 5000], [3.8, 3.2])],
                "activities": {"a1": {"start_date_local": "2026-05-01T08:00:00"}, "a2": {"start_date_local": "2026-06-02T08:00:00"}}}
        with mock.patch.object(si, "get_json", fake_get_json({"pace-curves": data})):
            res = si.read_curves("pace-curves", ("Run",), "distance", si.PACE_M)
        self.assertEqual(set(res), {"all", "d42"})
        self.assertEqual(res["all"]["x"], [1000, 5000])
        self.assertEqual(res["all"]["v"], [250.0, 1428.6])  # speed m/s -> seconds
        self.assertEqual(res["all"]["d"], ["2026-05-01", "2026-06-02"])
        self.assertNotIn("d", res["d42"])

    def test_pace_values_already_seconds(self):
        pts = si.curve_points(self.curve("x", 10, "distance", [5000], [1500]), "distance", [5000], {}, False)
        self.assertEqual(pts["v"], [1500])

    def test_pace_never_from_a_shorter_distance(self):
        # Audit 4: the longest efforts were 9.75 and 20.5 km -> no 10 km and no half marathon time
        pts = si.curve_points(self.curve("x", 10, "distance", [5000, 9750, 20500], [1500, 3000, 6500]), "distance", si.PACE_M, {}, False)
        self.assertEqual(pts["x"], [5000])
        pts = si.curve_points(self.curve("x", 10, "distance", [10050], [3100]), "distance", [10000], {}, False)
        self.assertEqual(pts["v"], [3100])

    def test_power_curve_nearest_point_and_nulls(self):
        c = self.curve("42 days", 42, "secs", [1, 60, 299, 1200], [900, 400, None, 250])
        pts = si.curve_points(c, "secs", si.POWER_SECS, {}, False)
        self.assertEqual(dict(zip(pts["x"], pts["v"])), {1: 900, 60: 400, 1200: 250})

    def test_power_curve_full_answer_virtual_ride(self):
        # Ride has no power at all (empty list), VirtualRide answers like the documented DataCurveSet
        full = {"list": [self.curve("42 days", 43, "secs", [1, 5, 60, 300, 1200], [900, 800, 400, 300, 250]),
                         self.curve("1 year", 366, "secs", [1, 5, 60, 300, 1200], [950, 850, 420, 310, 260]),
                         self.curve("All time", 400, "secs", [1, 5, 60, 300, 1200], [980, 870, 430, 320, 270], ["a9"] * 5)],
                "activities": {"a9": {"start_date_local": "2026-02-03T07:00:00"}}}
        seen = []

        def answer(params):
            seen.append(params["type"])
            return full if params["type"] == "VirtualRide" else {"list": [], "activities": {}}

        with mock.patch.object(si, "get_json", fake_get_json({"power-curves": answer})):
            res = si.read_curves("power-curves", ("Ride", "VirtualRide"), "secs", si.POWER_SECS)
        self.assertEqual(seen, ["Ride", "VirtualRide"])
        self.assertEqual(set(res), {"d42", "year", "all"})
        self.assertEqual(res["all"]["v"][res["all"]["x"].index(300)], 320)
        self.assertEqual(res["all"]["d"][0], "2026-02-03")

    def test_empty_and_broken_answers(self):
        for answer in ([], {}, {"list": None}, {"list": [None, "x", {}]}, {"list": [{"label": "42 days", "days": 42}]}):
            with mock.patch.object(si, "get_json", fake_get_json({"power-curves": answer})):
                self.assertIsNone(si.read_curves("power-curves", ("Ride", "VirtualRide"), "secs", si.POWER_SECS))
        self.assertIsNone(si.curve_points(None, "secs", [60], {}, False))

    def test_curve_name(self):
        self.assertEqual(si.curve_name({"label": "All time", "days": 999}), "all")
        self.assertEqual(si.curve_name({"label": "42 days", "days": 43}), "d42")
        self.assertEqual(si.curve_name({"label": "1 year", "days": 366}), "year")
        self.assertIsNone(si.curve_name(None))


class Records(unittest.TestCase):
    def test_records(self):
        acts = [
            {"id": 1, "type": "Ride", "start_date_local": "2026-03-01T08:00:00", "distance": 40000, "moving_time": 5400, "icu_ftp": 200},
            {"id": 2, "type": "VirtualRide", "start_date_local": "2026-04-01T08:00:00", "distance": 60000, "moving_time": 7200, "icu_ftp": 210},
            {"id": 3, "type": "Run", "start_date_local": "2026-05-01T08:00:00", "distance": 12000, "moving_time": 4000},
            {"id": 4, "type": "Run", "start_date_local": "2026-06-01T08:00:00", "distance": None},
            {"id": 5, "type": "WeightTraining", "start_date_local": "2026-06-02T08:00:00"},
            None,
        ]
        settings = [{"types": ["Run"], "ftp": None}, {"types": ["Ride", "VirtualRide"], "ftp": 210}]
        with mock.patch.object(si, "get_json", fake_get_json({"activities": acts, "sport-settings": settings})):
            rec = si.read_records("2026-12-21")
        self.assertEqual(rec["long_ride"], {"km": 60.0, "min": 120, "date": "2026-04-01", "id": 2})
        self.assertEqual(rec["long_run"]["km"], 12.0)
        self.assertEqual(rec["ftp"], {"w": 210, "since": "2026-04-01"})

    def test_no_data_at_all(self):
        with mock.patch.object(si, "get_json", fake_get_json({})):
            self.assertEqual(si.read_records("2026-12-21"), {})


class Extras(unittest.TestCase):
    def test_tolerant_swallows_exit_and_errors(self):
        def boom():
            sys.exit("nope")
        self.assertIsNone(si.tolerant(boom))
        self.assertIsNone(si.tolerant(lambda: 1 / 0))
        self.assertEqual(si.tolerant(lambda: 5), 5)

    def test_extras_failure_keeps_the_sync_alive(self):
        rows = [{"date": "2026-12-21", "hrv": 50}]
        with mock.patch.object(si, "daily_extras", side_effect=lambda t: {"curves": {"at": t}}):
            si.add_extras(rows, "2026-12-21", True)
        self.assertEqual(rows[0]["curves"], {"at": "2026-12-21"})

    def test_stored_extras_are_not_refetched(self):
        rows = [{"date": "2026-12-21", "hrv": 50}]
        have = {"curves": {"at": "2026-12-21", "pace": {}}, "records": {"ftp": {"w": 200}}}
        with mock.patch.object(si, "daily_extras", side_effect=AssertionError("refetched")):
            si.add_extras(rows, "2026-12-21", False, have)
        self.assertEqual(rows, [{"date": "2026-12-21", "hrv": 50}])  # merge_day keeps the stored ones
        self.assertEqual(si.merge_day(have, rows[0])["records"], {"ftp": {"w": 200}})

    def test_new_day_without_stored_extras_fetches(self):
        rows = [{"date": "2026-12-21"}]
        with mock.patch.object(si, "daily_extras", return_value={"curves": {"at": "x"}}) as d:
            si.add_extras(rows, "2026-12-21", False, None)
        d.assert_called_once()
        self.assertIn("curves", rows[0])

    def test_missing_records_or_a_new_activity_fetch_again(self):
        # Audit 4: curves there but records missing -> retried the same day; a ride after the first run -> refreshed
        cases = (({"curves": {"at": "x"}}, []),
                 ({"curves": {"at": "x"}, "records": {"ftp": {"w": 1}}, "activities": [{"id": "i1"}]}, [{"id": "i1"}, {"id": "i2"}]))
        for have, acts in cases:
            rows = [{"date": "2026-12-21", "activities": acts}]
            with mock.patch.object(si, "daily_extras", return_value={"records": {"ftp": {"w": 2}}}) as d:
                si.add_extras(rows, "2026-12-21", False, have)
            d.assert_called_once()
            self.assertEqual(rows[0]["records"], {"ftp": {"w": 2}})

    def test_failed_fetch_on_a_new_day_never_deletes_stored_curves(self):
        # Audit 4 high: extras fail on a new day -> yesterday's row keeps its curves (merged, not replaced)
        stored = {"2026-12-20": {"date": "2026-12-20", "hrv": 50, "curves": {"at": "2026-12-20"}, "records": {"ftp": {"w": 200}}}}
        rows = [{"date": "2026-12-20", "hrv": 51}, {"date": "2026-12-21", "hrv": 52}]
        with mock.patch.object(si, "daily_extras", return_value={}):
            si.add_extras(rows, "2026-12-21", False, stored.get("2026-12-21"))
        out = [si.merge_day(stored.get(r["date"]), r) for r in rows]
        self.assertEqual(out[0]["curves"], {"at": "2026-12-20"})
        self.assertEqual(out[0]["records"], {"ftp": {"w": 200}})
        self.assertEqual(out[0]["hrv"], 51)

    def test_extras_can_be_switched_off(self):
        rows = [{"date": "2026-12-21"}]
        with mock.patch.dict(os.environ, {"SYNC_EXTRAS": "0"}), mock.patch.object(si, "daily_extras", side_effect=AssertionError):
            si.add_extras(rows, "2026-12-21", True)
        self.assertEqual(rows, [{"date": "2026-12-21"}])


class MergeOnUpload(unittest.TestCase):
    """Spec 5 A: a filled field is never replaced by an empty one; shells are counted, not stored."""
    FULL = {"id": "i1", "type": "virtual_ride", "start": "2026-12-21T18:00:00", "min": 60.0, "hr": 140, "hrz": [10, 20, 30]}

    def test_full_activity_then_shell_keeps_everything(self):
        stored = {"date": "2026-12-21", "hrv": 50, "sleep_h": 7.5, "activities": [dict(self.FULL)]}
        shell = {"id": "i1", "type": "VirtualRide", "start_date_local": "2026-12-21T18:00:00"}
        with mock.patch.object(si, "get_json", fake_get_json({"wellness": [{"id": "2026-12-21"}], "activities": [shell]})):
            new = si.build("2026-12-21", "2026-12-21")[0]
        self.assertNotIn("activities", new)
        self.assertEqual(new["stub_n"], 1)
        out = si.merge_day(stored, new)
        self.assertEqual(out["activities"], [self.FULL])
        self.assertEqual((out["hrv"], out["sleep_h"]), (50, 7.5))

    def test_corrected_value_wins_and_new_activity_is_added(self):
        stored = {"date": "2026-12-21", "rhr": 48, "activities": [dict(self.FULL)]}
        new = {"date": "2026-12-21", "rhr": 47, "activities": [{"id": "i1", "hr": 138}, {"id": "i2", "min": 30.0}]}
        out = si.merge_day(stored, new)
        self.assertEqual(out["rhr"], 47)
        self.assertEqual(out["activities"][0], {**self.FULL, "hr": 138})
        self.assertEqual(out["activities"][1], {"id": "i2", "min": 30.0})

    def test_new_day_and_zero_values(self):
        self.assertEqual(si.merge_day(None, {"date": "2026-12-22", "hrv": 40, "stub_n": 0}), {"date": "2026-12-22", "hrv": 40, "stub_n": 0})
        self.assertEqual(si.merge_day({"stub_n": 2}, {"stub_n": 0})["stub_n"], 0)

    def test_duration_falls_back_to_elapsed_time(self):
        acts = [{"id": 1, "type": "Ride", "start_date_local": "2026-12-21T07:00:00", "elapsed_time": 1800},
                {"id": 2, "type": "WeightTraining", "start_date_local": "2026-12-21T08:00:00", "moving_time": 600, "elapsed_time": 3000}]
        with mock.patch.object(si, "get_json", fake_get_json({"activities": acts})):
            got = si.build("2026-12-21", "2026-12-21")[0]["activities"]
        self.assertEqual([a["min"] for a in got], [30.0, 50.0])

    def test_unexpected_answer_ends_the_run(self):
        with mock.patch.object(si, "get_json", fake_get_json({"wellness": {"error": "x"}})):
            with self.assertRaises(SystemExit):
                si.build("2026-12-21", "2026-12-21")

    @staticmethod
    def env():
        return mock.patch.dict(os.environ, {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_KEY": "sb_secret_x",
                                            "SUPABASE_USER_ID": "u1"})

    def test_read_error_means_no_write(self):
        calls = []

        def fake_call(method, url, what, **kw):
            calls.append(method)
            return mock.MagicMock(status_code=500)
        with self.env(), mock.patch.object(si, "build", return_value=[{"date": "2026-12-21", "hrv": 1}]), \
                mock.patch.object(si, "call", side_effect=fake_call), mock.patch.object(sys, "argv", ["x"]):
            with self.assertRaises(SystemExit) as e:
                si.main()
        self.assertEqual(calls, ["GET"])
        self.assertIn("Nothing uploaded", str(e.exception))

    def test_main_merges_with_the_stored_rows(self):
        stored = [{"date": "2026-12-21", "data": {"date": "2026-12-21", "hrv": 50, "sleep_h": 7.5, "curves": {"at": "x"}}}]
        sent = []

        def fake_call(method, url, what, **kw):
            if method == "GET":
                return mock.MagicMock(status_code=200, json=mock.MagicMock(return_value=stored))
            sent.append(kw["data"])
            return mock.MagicMock(status_code=201)
        with self.env(), mock.patch.object(si, "build", return_value=[{"date": "2026-12-21", "rhr": 47}]), \
                mock.patch.object(si, "daily_extras", return_value={}), \
                mock.patch.object(si, "call", side_effect=fake_call), mock.patch.object(sys, "argv", ["x"]):
            si.main()
        data = __import__("json").loads(sent[0])[0]["data"]
        self.assertEqual((data["hrv"], data["sleep_h"], data["rhr"], data["curves"]), (50, 7.5, 47, {"at": "x"}))

    def test_upload_error_shows_no_values_or_keys(self):
        res = mock.MagicMock(status_code=400, text='{"message":"row (hrv 55, sleep 7.5) failed"}')
        res.json.return_value = {"code": "23502", "message": "row (hrv 55) failed"}
        with self.env(), mock.patch.object(si, "call", return_value=res):
            with self.assertRaises(SystemExit) as e:
                si.upload([{"date": "2026-12-21", "hrv": 55}])
        self.assertEqual(str(e.exception), "Supabase upload failed: HTTP 400 (code 23502)")


if __name__ == "__main__":
    unittest.main()
