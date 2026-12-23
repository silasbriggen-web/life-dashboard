"""The schedules in .github/workflows: runs before getting up in winter and summer time, never at :00 or :30
(GitHub drops most runs at those busy minutes). Run: python -m unittest tests/test_workflows.py
"""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), "..", ".github", "workflows")


def crons(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return re.findall(r'^\s*-\s*cron:\s*"([^"]+)"', f.read(), re.M)


def expand(field, lo, hi):
    out = set()
    for part in field.split(","):
        step = 1
        if "/" in part:
            part, s = part.split("/")
            step = int(s)
        a, b = (lo, hi) if part == "*" else map(int, part.split("-")) if "-" in part else (int(part), int(part))
        out.update(range(a, b + 1, step))
    return out


def local_times(name, offset):
    """All daily run times (minutes after midnight, Swiss local time) for a UTC offset of 1 (winter) or 2 (summer)."""
    times = set()
    for c in crons(name):
        m, h = c.split()[:2]
        for hh in expand(h, 0, 23):
            for mm in expand(m, 0, 59):
                times.add(((hh + offset) % 24) * 60 + mm)
    return times


class Schedules(unittest.TestCase):
    def test_no_run_on_the_busy_minutes(self):
        for name in ("garmin.yml", "brief.yml"):
            for c in crons(name):
                self.assertTrue(expand(c.split()[0], 0, 59).isdisjoint({0, 30}), f"{name}: {c}")

    def test_import_runs_before_getting_up_in_winter_and_summer(self):
        for offset in (1, 2):
            early = [t for t in local_times("garmin.yml", offset) if 4 * 60 + 30 <= t <= 5 * 60 + 45]
            self.assertGreaterEqual(len(early), 2, f"UTC+{offset}: runs between 04:30 and 05:45: {early}")

    def test_brief_comes_before_a_6_oclock_session_in_both_seasons(self):
        for offset in (1, 2):
            early = [t for t in local_times("brief.yml", offset) if 2 * 60 <= t < 6 * 60]
            self.assertGreaterEqual(len(early), 2, f"UTC+{offset}: {early}")

    def test_night_run_keeps_the_keepalive_and_loads_30_days(self):
        with open(os.path.join(ROOT, "garmin.yml"), encoding="utf-8") as f:
            src = f.read()
        self.assertIn('"17 2 * * *"', src)
        self.assertIn("github.event.schedule == '17 2 * * *' && '30'", src)


if __name__ == "__main__":
    unittest.main()
