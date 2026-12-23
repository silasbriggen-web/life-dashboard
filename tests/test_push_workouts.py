"""garmin/push_workouts.py against a mocked intervals.icu and a mocked Supabase table (no network, no keys).
The workouts are format examples only. Run: py -3.12 -m unittest tests/test_push_workouts.py
"""
import io
import os
import sys
import unittest
from contextlib import redirect_stdout
from datetime import datetime
from unittest import mock

try:
    import requests  # noqa: F401
except ImportError:  # the tests never touch the network, so a stub is enough
    sys.modules["requests"] = mock.MagicMock(RequestException=Exception)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "garmin"))
import push_workouts as pw  # noqa: E402

ENV = {"INTERVALS_ATHLETE_ID": "i1", "INTERVALS_API_KEY": "k", "SUPABASE_URL": "https://x.supabase.co",
       "SUPABASE_SERVICE_KEY": "sb_secret_x", "SUPABASE_USER_ID": "u1", "PUSH_WORKOUTS": "1"}
NOW = datetime(2027, 1, 4, 7, 0)  # Monday morning
SS = "- 15m 50-65%\n\n3x\n- 10m 88-93%\n- 5m 50-55%\n\n- 10m 45-55%"
FOREIGN = {900: {"id": 900, "category": "WORKOUT", "name": "Own event", "start_date_local": "2027-01-06T00:00:00"},
           901: {"id": 901, "category": "NOTE", "name": "Race", "start_date_local": "2027-01-07T00:00:00"}}


def entry(d, name="Zwift sweet spot", typ="VirtualRide", desc=SS, slot="main", **kw):
    e = {"d": d, "slot": slot, "type": typ, "name": name, "desc": desc, "h": "h-" + d + name}
    e.update(kw)
    return {f"{d}|{slot}": e}


class World:
    """intervals.icu events + the Supabase row, with counters for every write."""

    def __init__(self, days=None, table=True):
        self.events = {k: dict(v) for k, v in FOREIGN.items()}
        self.row = {"days": days or {}, "sent": {}} if table else None
        self.next_id = 1000
        self.calls = []  # (method, what)
        self.fail = {}  # method -> list of status codes to answer before normal behaviour

    def writes(self):
        return [c for c in self.calls if c[0] in ("POST", "DELETE", "PATCH")]

    def request(self, method, url, **kw):
        self.calls.append((method, url.split("/")[-1]))
        if "supabase" in url:
            if self.row is None:
                return 404, {"code": "PGRST205", "message": "Could not find the table"}
            if method == "GET":
                return 200, [dict(self.row)]
            if method == "PATCH":
                import json
                self.row["sent"] = json.loads(kw["data"])["sent"]
                return 204, None
        queue = self.fail.get(method) or []
        if queue:
            return queue.pop(0), None
        if method == "POST":
            out = []
            for ev in kw["json"]:
                self.next_id += 1
                self.events[self.next_id] = dict(ev, id=self.next_id)
                out.append({"id": self.next_id, **ev})
            return 200, out
        if method == "DELETE":
            eid = int(url.rsplit("/", 1)[1])
            if eid in FOREIGN:
                raise AssertionError("a foreign event was deleted")
            return (200, None) if self.events.pop(eid, None) else (404, None)
        return 500, None

    def own(self):
        return {k: v for k, v in self.events.items() if k not in FOREIGN}


class Base(unittest.TestCase):
    def go(self, w, now=NOW, env=None):
        out = io.StringIO()
        with mock.patch.dict(os.environ, env if env is not None else ENV, clear=True), \
                mock.patch.object(pw, "request", w.request), redirect_stdout(out):
            code = pw.run(now)
        self.assertEqual(code, 0)
        # Abnahme 4: other events in intervals.icu are never touched, in every test
        for k, v in FOREIGN.items():
            self.assertEqual(w.events.get(k), v)
        return out.getvalue()


class Acceptance(Base):
    def test_a2_same_plan_twice_no_write_calls(self):
        w = World(entry("2027-01-06"))
        self.go(w)
        self.assertEqual(len(w.own()), 1)
        n = len(w.calls)
        out = self.go(w)
        self.assertEqual(w.calls[n:], [("GET", "planned_workouts")], "second run: only the read")
        self.assertIn("No change", out)

    def test_a3_move_wed_to_thu_one_event(self):
        w = World(entry("2027-01-06"))
        self.go(w)
        w.row["days"] = entry("2027-01-07")
        self.go(w)
        own = list(w.own().values())
        self.assertEqual(len(own), 1)
        self.assertEqual(own[0]["start_date_local"], "2027-01-07T00:00:00")
        self.assertEqual(list(w.row["sent"]), ["2027-01-07|main"])

    def test_a4_foreign_events_stay_even_when_everything_is_removed(self):
        w = World(entry("2027-01-06"))
        self.go(w)
        w.row["days"] = {}
        self.go(w)
        self.assertEqual(w.own(), {})
        self.assertEqual(set(w.events), set(FOREIGN))
        self.assertEqual(w.row["sent"], {})

    def test_a6_401_429_500_and_network_end_normally_and_are_noted(self):
        for code, text in ((401, "refused the key (HTTP 401)"), (429, "HTTP 429"), (500, "HTTP 500"), (0, "network error")):
            with self.subTest(code=code):
                w = World({**entry("2027-01-06"), **entry("2027-01-08", name="Long ride")})
                w.fail["POST"] = [code] * (1 if code in (401, 429) else 2)
                self.go(w)
                errs = [v.get("err") for v in w.row["sent"].values()]
                self.assertTrue(all(e and text in e for e in errs), errs)
                posts = [c for c in w.calls if c[0] == "POST"]
                self.assertEqual(len(posts), 1 if code in (401, 429) else 2, "401/429 stop further calls in this run")
                # next run (intervals.icu fine again): sent
                self.go(w)
                self.assertEqual(len(w.own()), 2)
                self.assertTrue(all(v.get("id") and not v.get("err") for v in w.row["sent"].values()))


class PatchFails(World):
    """Supabase refuses the save number `n` (1 = the first)."""

    def __init__(self, days, n):
        super().__init__(days)
        self.n = n

    def request(self, method, url, **kw):
        if method == "PATCH":
            self.n -= 1
            if self.n == 0:
                return 500, None
        return super().request(method, url, **kw)


class NoDoubles(Base):
    def test_save_fails_before_sending_nothing_is_sent_then_once(self):
        w = PatchFails(entry("2027-01-06"), 1)
        self.go(w)
        self.assertEqual(w.own(), {})
        self.go(w)
        self.go(w)
        self.assertEqual(len(w.own()), 1)

    def test_save_fails_after_sending_not_created_again(self):
        w = PatchFails(entry("2027-01-06"), 2)
        self.go(w)
        self.go(w)
        self.go(w)
        self.assertEqual(len(w.own()), 1)
        self.assertIn("interrupted", w.row["sent"]["2027-01-06|main"]["err"])

    def test_no_answer_is_not_sent_again_until_send_again(self):
        w = World(entry("2027-01-06"))
        w.fail["POST"] = [pw.NO_ANSWER]
        self.go(w)
        self.go(w)
        self.assertEqual(len([c for c in w.calls if c[0] == "POST"]), 1)
        w.row["days"] = entry("2027-01-06", again="1")
        self.go(w)
        self.assertEqual(len(w.own()), 1)
        self.assertNotIn("err", w.row["sent"]["2027-01-06|main"])

    def test_move_with_a_failed_save_after_the_delete_leaves_one_event(self):
        w = PatchFails(entry("2027-01-06"), 3)  # 2 saves for the first run, the third is the one after the delete
        self.go(w)
        w.row["days"] = entry("2027-01-07")
        for _ in range(3):
            self.go(w)
        self.assertEqual([v["start_date_local"][:10] for v in w.own().values()], ["2027-01-07"])


class Safety(Base):
    def test_dry_run_without_the_variable_sends_and_writes_nothing_and_logs_only_counts(self):
        for val in (None, "", "0", "true", "yes"):
            with self.subTest(val=val):
                env = dict(ENV)
                env.pop("PUSH_WORKOUTS")
                if val is not None:
                    env["PUSH_WORKOUTS"] = val
                w = World(entry("2027-01-06"))
                out = self.go(w, env=env)
                self.assertEqual(w.writes(), [])
                self.assertEqual(w.own(), {})
                self.assertIn("Dry run", out)
                self.assertIn("create 1", out)
                for secret in ("sweet", "88-93", "i1", "u1", "x.supabase"):
                    self.assertNotIn(secret, out.lower())

    def test_missing_table_ends_cleanly(self):
        w = World(table=False)
        out = self.go(w)
        self.assertIn("does not exist yet", out)
        self.assertEqual(w.writes(), [])

    def test_missing_secrets_end_cleanly(self):
        w = World(entry("2027-01-06"))
        self.go(w, env={"PUSH_WORKOUTS": "1"})
        self.assertEqual(w.calls, [])

    def test_unexpected_error_never_fails_the_step(self):
        def boom(*a, **k):
            raise KeyError("x")
        out = io.StringIO()
        with mock.patch.dict(os.environ, ENV, clear=True), mock.patch.object(pw, "request", boom), redirect_stdout(out):
            self.assertEqual(pw.run(NOW), 0)
        self.assertIn("skipped: KeyError", out.getvalue())

    def test_log_never_names_workouts_or_ids(self):
        w = World(entry("2027-01-06"))
        out = self.go(w)
        for s in ("sweet", "1001", "2027-01-06"):
            self.assertNotIn(s, out.lower())


class Rules(Base):
    def test_bad_entries_are_not_sent(self):
        days = {**entry("2027-01-05", desc="15 min easy"), **entry("2027-01-06", typ="WeightTraining"),
                **entry("2027-01-07", desc=""), "junk": "x", **entry("bad-date")}
        w = World(days)
        self.go(w)
        self.assertEqual(w.own(), {})
        self.assertEqual(w.writes(), [])

    def test_only_the_next_7_days(self):
        w = World({**entry("2027-01-03"), **entry("2027-01-10"), **entry("2027-01-11")})
        self.go(w)
        self.assertEqual([e["start_date_local"][:10] for e in w.own().values()], ["2027-01-10"])

    def test_past_days_are_never_changed(self):
        w = World(entry("2027-01-06"))
        self.go(w)
        w.row["days"] = {}
        self.go(w, now=datetime(2027, 1, 7, 7, 0))  # the 6th is past now: its event stays
        self.assertEqual(len(w.own()), 1)

    def test_today_only_before_the_start(self):
        w = World(entry("2027-01-04", at="18:00"))
        self.go(w, now=datetime(2027, 1, 4, 7, 0))
        self.assertEqual(len(w.own()), 1)
        w.row["days"] = {}  # skipped at 19:00: started, stays
        self.go(w, now=datetime(2027, 1, 4, 19, 0))
        self.assertEqual(len(w.own()), 1)
        self.go(w, now=datetime(2027, 1, 4, 7, 30))  # before the start: removed
        self.assertEqual(w.own(), {})

    def test_today_without_a_time_is_not_changed_once_sent(self):
        w = World(entry("2027-01-04"))
        self.go(w)
        w.row["days"] = {}
        self.go(w)
        self.assertEqual(len(w.own()), 1)

    def test_change_and_send_again_replace_the_event(self):
        w = World(entry("2027-01-06"))
        self.go(w)
        first = set(w.own())
        w.row["days"] = entry("2027-01-06", again="123")
        self.go(w)
        self.assertEqual(len(w.own()), 1)
        self.assertNotEqual(set(w.own()), first)
        w.row["days"] = entry("2027-01-06", again="123", desc="- 60m 60-70%")
        self.go(w)
        self.assertEqual([e["description"] for e in w.own().values()], ["- 60m 60-70%"])

    def test_event_fields(self):
        w = World(entry("2027-01-06", at="18:30", typ="Run", name="Run intervals", desc="- 10m 70-80% LTHR"))
        self.go(w)
        ev = list(w.own().values())[0]
        self.assertEqual({k: ev[k] for k in ("category", "type", "start_date_local", "name", "description")},
                         {"category": "WORKOUT", "type": "Run", "start_date_local": "2027-01-06T18:30:00",
                          "name": "Run intervals", "description": "- 10m 70-80% LTHR"})
        self.assertEqual(w.row["sent"]["2027-01-06|main"]["h"], "h-2027-01-06Run intervals", "the app's hash goes back for the status")

    def test_a_400_is_not_retried_until_the_workout_changes(self):
        w = World(entry("2027-01-06"))
        w.fail["POST"] = [400]
        self.go(w)
        n = len(w.calls)
        self.go(w)
        self.assertEqual(w.calls[n:], [("GET", "planned_workouts")])
        w.row["days"] = entry("2027-01-06", desc="- 30m 60%")
        self.go(w)
        self.assertEqual(len(w.own()), 1)

    def test_failed_delete_keeps_the_id_and_does_not_create_twice(self):
        w = World(entry("2027-01-06"))
        self.go(w)
        w.row["days"] = entry("2027-01-07")
        w.fail["DELETE"] = [500]
        self.go(w)
        self.assertEqual(len(w.own()), 1, "the new one waits until the old one is gone")
        self.assertIn("2027-01-06|main", w.row["sent"])
        self.go(w)
        self.assertEqual([e["start_date_local"][:10] for e in w.own().values()], ["2027-01-07"])

    def test_event_deleted_by_hand_counts_as_gone(self):
        w = World(entry("2027-01-06"))
        self.go(w)
        w.events.clear()
        w.events.update({k: dict(v) for k, v in FOREIGN.items()})
        w.row["days"] = entry("2027-01-07")
        self.go(w)
        self.assertEqual(len(w.own()), 1)


class Workflow(unittest.TestCase):
    def test_runs_after_the_import_never_breaks_it_and_is_off_without_the_variable(self):
        path = os.path.join(os.path.dirname(__file__), "..", ".github", "workflows", "garmin.yml")
        with open(path, encoding="utf-8") as f:
            src = f.read()
        imp, push = src.index("python garmin/sync_intervals.py"), src.index("python garmin/push_workouts.py")
        self.assertLess(imp, push, "the send step comes after the data import")
        step = src[src.rindex("- name:", 0, push):push]
        self.assertIn("continue-on-error: true", step)
        self.assertIn("PUSH_WORKOUTS: ${{ vars.PUSH_WORKOUTS }}", step)
        self.assertNotIn("PUSH_WORKOUTS: 1", src.replace('"', ""))


if __name__ == "__main__":
    unittest.main()
