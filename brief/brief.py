"""Morning brief: SRF news and sport headlines plus new studies, written to data/brief.json.

Runs every morning in GitHub Actions (.github/workflows/brief.yml); the app reads the file.
Only public headlines and links, nothing personal. Standard library only.

Usage
  python brief/brief.py            fetch the feeds and write data/brief.json
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

FEEDS = {
    "news": [("SRF", "https://www.srf.ch/news/bnf/rss/1646")],
    "sport": [("SRF Sport", "https://www.srf.ch/sport/bnf/rss/718")],
    "science": [
        ("Fitness", "https://www.sciencedaily.com/rss/health_medicine/fitness.xml"),
        ("Sports medicine", "https://www.sciencedaily.com/rss/health_medicine/sports_medicine.xml"),
        ("Sleep", "https://www.sciencedaily.com/rss/health_medicine/sleep_disorders.xml"),
        ("Nutrition", "https://www.sciencedaily.com/rss/health_medicine/nutrition.xml"),
        ("Healthy aging", "https://www.sciencedaily.com/rss/health_medicine/healthy_aging.xml"),
        ("AI", "https://www.sciencedaily.com/rss/computers_math/artificial_intelligence.xml"),
    ],
}
LIMIT = {"news": 8, "sport": 6, "science": 8}


def fetch(url: str) -> list[dict]:
    req = urllib.request.Request(url, headers={"User-Agent": "life-dashboard-brief/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            root = ET.fromstring(r.read(5_000_000))  # a feed is a few 100 kB; cap runaway answers
    except Exception as e:  # noqa: BLE001 - one broken feed must not stop the brief
        print(f"  ! {url}: {e}", file=sys.stderr)
        return []
    out = []
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        if not link.lower().startswith(("https://", "http://")):
            link = ""  # no javascript:, data: or relative links in the app
        pub = it.findtext("pubDate") or ""
        try:
            d = parsedate_to_datetime(pub).astimezone(timezone.utc).isoformat()
        except Exception:  # noqa: BLE001
            d = ""
        if title:
            out.append({"t": title[:300], "l": link, "d": d})
    return out


def load_old(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as f:
            old = json.load(f)
        return old if isinstance(old, dict) else {}
    except (OSError, ValueError):
        return {}


def main() -> None:
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "brief.json")
    old = load_old(path)
    brief: dict = {"generated": datetime.now(timezone.utc).isoformat()}
    for key, feeds in FEEDS.items():
        items = []
        for label, url in feeds:
            for x in fetch(url):
                if key == "news" and "/sport/" in x["l"]:
                    continue  # sport has its own card
                x["s"] = label
                items.append(x)
        seen, uniq = set(), []
        for x in sorted(items, key=lambda x: x["d"], reverse=True):
            if x["t"] not in seen:
                seen.add(x["t"])
                uniq.append(x)
        brief[key] = uniq[: LIMIT[key]]
        print(f"{key}: {len(brief[key])}")
    if not any(brief[k] for k in FEEDS):
        sys.exit("All feeds failed or were empty: data/brief.json left unchanged.")
    for k in FEEDS:  # one feed down: keep its last list instead of an empty section (Audit 4)
        if not brief[k] and isinstance(old.get(k), list) and old[k]:
            brief[k] = old[k]
            print(f"::warning::{k}: feed empty or failed, kept the previous list")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(brief, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
