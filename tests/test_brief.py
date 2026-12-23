"""brief/brief.py: one feed down keeps its previous section (no network: fetch is mocked).
Run: python -m unittest tests/test_brief.py
"""
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "brief"))
import brief as b  # noqa: E402


class KeepOldSection(unittest.TestCase):
    def test_failed_feed_keeps_the_previous_list(self):
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "data"))
            path = os.path.join(tmp, "data", "brief.json")
            with open(path, "w", encoding="utf-8") as f:
                json.dump({k: [{"t": "old " + k, "l": "x", "d": "2026-12-22T05:00:00+00:00"}] for k in b.FEEDS}, f)
            first = list(b.FEEDS)[0]

            def fake_fetch(url):
                down = any(url == u for _, u in b.FEEDS[first])
                return [] if down else [{"t": "new " + url, "l": "https://example.org/a", "d": "2026-12-23T05:00:00+00:00"}]
            here = os.path.join(tmp, "brief", "brief.py")
            with mock.patch.object(b, "fetch", side_effect=fake_fetch), mock.patch.object(b.os.path, "abspath", return_value=here):
                b.main()
            with open(path, encoding="utf-8") as f:
                out = json.load(f)
            self.assertEqual(out[first], [{"t": "old " + first, "l": "x", "d": "2026-12-22T05:00:00+00:00"}])
            for k in list(b.FEEDS)[1:]:
                self.assertTrue(out[k] and out[k][0]["t"].startswith("new "), k)


if __name__ == "__main__":
    unittest.main()
