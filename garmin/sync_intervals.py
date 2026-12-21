"""Copy daily values from intervals.icu into Supabase (table garmin_daily), in the same shape as sync.py.

intervals.icu collects Garmin (sleep, HRV, resting HR, weight, activities) and Zwift through their official
connections, so this replaces the unofficial Garmin login that keeps breaking (401 since 14 Dec 2026).

Environment variables
  INTERVALS_ATHLETE_ID   your athlete id (intervals.icu → Settings → Developer Settings), e.g. i123456
  INTERVALS_API_KEY      your API key (same page). Secret: only in GitHub secrets or a local .env
  SUPABASE_URL           https://<project>.supabase.co
  SUPABASE_SERVICE_KEY   service_role key (secret)
  SUPABASE_USER_ID       your user id (Supabase → Authentication → Users)
  SYNC_DAYS              how many days back to fetch (default 3)

Usage
  python garmin/sync_intervals.py            fetch and upload
  python garmin/sync_intervals.py --dry-run  fetch and print the JSON, upload nothing
"""
from __future__ import annotations

import json
import os
import sys
import time
from datetime import date, timedelta

import requests

API = "https://intervals.icu/api/v1"


def env(name: str, default: str | None = None) -> str | None:
    v = os.environ.get(name, default)
    return v.strip() if isinstance(v, str) else v


def call(method: str, url: str, what: str, **kw) -> requests.Response:
    """One retry on network errors, 429 and 5xx; then a clear one-line error instead of a traceback.
    Never prints headers, auth or query strings, so no key or id ends up in the log."""
    for attempt in (1, 2):
        try:
            res = requests.request(method, url, timeout=30, **kw)
        except requests.RequestException as e:
            if attempt == 2:
                sys.exit(f"{what}: network error ({type(e).__name__}). Will retry on the next run.")
            time.sleep(10)
            continue
        if (res.status_code == 429 or res.status_code >= 500) and attempt == 1:
            wait = res.headers.get("Retry-After", "")
            time.sleep(min(int(wait), 60) if wait.isdigit() else 10)
            continue
        return res
    return res  # not reached


def get(path: str, params: dict) -> list:
    athlete, key = env("INTERVALS_ATHLETE_ID"), env("INTERVALS_API_KEY")
    if not (athlete and key):
        sys.exit("Set INTERVALS_ATHLETE_ID and INTERVALS_API_KEY.")
    res = call("GET", f"{API}/athlete/{athlete}/{path}", f"intervals.icu {path}", params=params, auth=("API_KEY", key))
    if res.status_code in (401, 403):
        sys.exit(f"intervals.icu refused the API key ({res.status_code}). Check INTERVALS_API_KEY and INTERVALS_ATHLETE_ID.")
    if res.status_code >= 300:
        sys.exit(f"intervals.icu {path} failed: HTTP {res.status_code}. Will retry on the next run.")
    try:
        data = res.json()
    except ValueError:
        sys.exit(f"intervals.icu {path}: answer was not JSON.")
    return data if isinstance(data, list) else []


# intervals.icu activity types → Garmin-style type keys that js/garmin.js already understands
TYPES = {
    "VirtualRide": "virtual_ride",
    "Ride": "cycling",
    "GravelRide": "cycling",
    "MountainBikeRide": "cycling",
    "Run": "running",
    "VirtualRun": "running",
    "TrailRun": "running",
    "Swim": "swimming",
    "Walk": "walking",
    "Hike": "hiking",
    "WeightTraining": "strength_training",
    "Yoga": "yoga",
    "Soccer": "soccer",
}


def num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def mins(v) -> list | None:
    """Seconds per zone → minutes; tolerates null entries instead of crashing the whole sync."""
    return [round((num(x) or 0) / 60, 1) for x in v] if isinstance(v, list) else None


RAW: dict[str, dict[str, int]] = {"wellness": {}, "activities": {}}


def note_raw(kind: str, records: list) -> None:
    """Count, per raw field name, how many records have a real value (names only, never values). For --dry-run."""
    seen = RAW[kind]
    for rec in records:
        if isinstance(rec, dict):
            for k, v in rec.items():
                if v not in (None, "", [], {}):
                    seen[k] = seen.get(k, 0) + 1


def build(oldest: str, newest: str) -> list[dict]:
    rows: dict[str, dict] = {}
    wellness = get("wellness", {"oldest": oldest, "newest": newest})
    note_raw("wellness", wellness)
    for w in wellness:
        d = str(w.get("id") or "")[:10] if isinstance(w, dict) else ""
        if not d:
            continue
        secs = num(w.get("sleepSecs"))
        rows[d] = {
            "date": d,
            "rhr": num(w.get("restingHR")),
            "hrv": num(w.get("hrv")),
            "sleep_h": round(secs / 3600, 2) if secs else None,
            "sleep_score": num(w.get("sleepScore")),
            "weight_kg": num(w.get("weight")),
            "steps": num(w.get("steps")),
            "vo2": num(w.get("vo2max")),
            "ctl": num(w.get("ctl")),
            "atl": num(w.get("atl")),
            "ramp": num(w.get("rampRate")),
            "hrv_sdnn": num(w.get("hrvSDNN")),
            "sleep_hr": num(w.get("avgSleepingHR")),
            "sleep_q": num(w.get("sleepQuality")),
            "spo2": num(w.get("spO2")),
            "resp": num(w.get("respiration")),
            "stress": num(w.get("stress")),
            "body_fat": num(w.get("bodyFat")),
            "readiness_g": num(w.get("readiness")),
            "source": "intervals.icu",
        }
    # activities take a date-time; a bare date could be read as 00:00 and miss today's rides
    acts = get("activities", {"oldest": oldest, "newest": f"{newest}T23:59:59"})
    note_raw("activities", acts)
    for a in acts:
        if not isinstance(a, dict):
            continue
        d = str(a.get("start_date_local") or "")[:10]
        if not d or not a.get("id"):
            continue
        row = rows.setdefault(d, {"date": d, "source": "intervals.icu"})
        moving, dist = num(a.get("moving_time")), num(a.get("distance"))
        row.setdefault("activities", []).append({k: v for k, v in {
            "id": a.get("id"),
            "type": TYPES.get(a.get("type"), str(a.get("type") or "").lower()),
            "name": a.get("name"),
            "start": a.get("start_date_local"),
            "min": round(moving / 60, 1) if moving else None,
            "km": round(dist / 1000, 2) if dist else None,
            "hr": num(a.get("average_heartrate")),
            "hr_max": num(a.get("max_heartrate")),
            "elapsed": round(a["elapsed_time"] / 60, 1) if num(a.get("elapsed_time")) else None,
            "w_max": num(a.get("max_watts")) or num(a.get("icu_pm_p_max")),
            "kmh_max": round(a["max_speed"] * 3.6, 1) if num(a.get("max_speed")) else None,
            "ftp": num(a.get("icu_ftp")),
            "eftp": round(a["icu_eftp"]) if num(a.get("icu_eftp")) else None,
            "vi": round(a["icu_variability_index"], 2) if num(a.get("icu_variability_index")) else None,
            "trimp": round(a["trimp"]) if num(a.get("trimp")) else None,
            "temp": num(a.get("average_temp")),
            "lthr": num(a.get("lthr")),
            "hrz_b": a.get("icu_hr_zones") if isinstance(a.get("icu_hr_zones"), list) else None,
            "pacez": mins(a.get("pace_zone_times")),
            "watts": num(a.get("icu_average_watts")) or num(a.get("average_watts")),
            "np": num(a.get("icu_weighted_avg_watts")) or num(a.get("weighted_avg_watts")),
            "load": num(a.get("icu_training_load")),
            "if": round(a["icu_intensity"] / 100, 2) if num(a.get("icu_intensity")) else None,
            "cad": round(a["average_cadence"]) if num(a.get("average_cadence")) else None,
            "elev": round(a["total_elevation_gain"]) if num(a.get("total_elevation_gain")) else None,
            "kcal": num(a.get("calories")),
            "kmh": round(a["average_speed"] * 3.6, 1) if num(a.get("average_speed")) else None,
            "decoup": round(a["decoupling"], 1) if num(a.get("decoupling")) is not None else None,
            "ef": round(a["icu_efficiency_factor"], 2) if num(a.get("icu_efficiency_factor")) else None,
            "rpe": num(a.get("icu_rpe")) or num(a.get("perceived_exertion")),
            "trainer": True if a.get("trainer") else None,
            # minutes per heart-rate zone (Z1..) and per power zone (Z1..Z7)
            "hrz": mins(a.get("icu_hr_zone_times")),
            "pz": mins([z.get("secs") for z in a["icu_zone_times"] if isinstance(z, dict) and str(z.get("id", "")).startswith("Z")])
                  if isinstance(a.get("icu_zone_times"), list) else None,
        }.items() if v is not None})
    # drop empty fields so the JSON stays small
    return [{k: v for k, v in r.items() if v not in (None, [], {})} for _, r in sorted(rows.items())]


def upload(rows: list[dict]) -> None:
    url, key, uid = env("SUPABASE_URL"), env("SUPABASE_SERVICE_KEY"), env("SUPABASE_USER_ID")
    if not (url and key and uid):
        sys.exit("Set SUPABASE_URL, SUPABASE_SERVICE_KEY and SUPABASE_USER_ID.")
    payload = [{"user_id": uid, "date": r["date"], "data": r} for r in rows]
    headers = {
        "apikey": key,
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    if key.startswith("eyJ"):  # legacy service_role JWT; new sb_secret_ keys only go in the apikey header
        headers["Authorization"] = f"Bearer {key}"
    res = call("POST", f"{url.rstrip('/')}/rest/v1/garmin_daily?on_conflict=user_id,date", "Supabase upload",
               headers=headers, data=json.dumps(payload))
    if res.status_code >= 300:
        sys.exit(f"Supabase upload failed: {res.status_code} {res.text[:300]}")


def main() -> None:
    dry = "--dry-run" in sys.argv
    try:
        days = min(max(int(env("SYNC_DAYS", "3") or 3), 1), 180)
    except ValueError:
        sys.exit("SYNC_DAYS must be a whole number, e.g. 3.")
    today = date.today()  # local date: the workflow sets TZ=Europe/Zurich
    rows = build((today - timedelta(days=days - 1)).isoformat(), today.isoformat())
    print(f"{len(rows)} days from intervals.icu")
    if dry:
        for kind, seen in RAW.items():  # stderr, so stdout stays "N days" + JSON
            print(f"raw-fields {kind}: " + ", ".join(f"{k}={n}" for k, n in sorted(seen.items())), file=sys.stderr)
        print(json.dumps(rows, indent=2))
        return
    if rows:
        upload(rows)
        print("uploaded")


if __name__ == "__main__":
    main()
