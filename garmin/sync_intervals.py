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


def get_json(path: str, params: dict):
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
    return data


def get(path: str, params: dict) -> list:
    data = get_json(path, params)
    return data if isinstance(data, list) else []


def tolerant(fn, *args):
    """Optional extras (curves, records) must never break the daily sync: on any failure return None."""
    try:
        return fn(*args)
    except SystemExit as e:
        print(f"extras skipped: {e}", file=sys.stderr)
    except Exception as e:  # noqa: BLE001 - unexpected shapes from the API
        print(f"extras skipped: {type(e).__name__}", file=sys.stderr)
    return None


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


def sport_eftp(w: dict, types: tuple) -> int | None:
    """eFTP (watts) or threshold from wellness.sportInfo [{type, eftp, ...}] for the first matching sport."""
    info = w.get("sportInfo")
    if not isinstance(info, list):
        return None
    for t in types:
        for it in info:
            if isinstance(it, dict) and it.get("type") == t and num(it.get("eftp")):
                return round(it["eftp"])
    return None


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
            "floors": num(w.get("floorsClimbed")),
            "fatigue": num(w.get("fatigue")),
            "soreness": num(w.get("soreness")),
            "mood": num(w.get("mood")),
            "motivation": num(w.get("motivation")),
            "eftp_ride": sport_eftp(w, ("Ride", "VirtualRide")),
            "eftp_run": sport_eftp(w, ("Run", "TrailRun")),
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
            "laps": num(a.get("icu_lap_count")) or None,
            "intv": [str(x) for x in a["interval_summary"][:6]] if isinstance(a.get("interval_summary"), list) and a["interval_summary"] else None,
            "pi": round(a["polarization_index"], 2) if num(a.get("polarization_index")) else None,
            "gap_kmh": round(a["gap"] * 3.6, 1) if num(a.get("gap")) else None,
            "stride": round(a["average_step_length"], 2) if num(a.get("average_step_length")) else None,
            "vert": round(a["average_vertical_oscillation"], 1) if num(a.get("average_vertical_oscillation")) else None,
            "gct": round(a["average_stance_time"]) if num(a.get("average_stance_time")) else None,
            "feel": num(a.get("feel")),
            "kg_lifted": round(a["kg_lifted"]) if num(a.get("kg_lifted")) else None,
            # minutes per heart-rate zone (Z1..) and per power zone (Z1..Z7)
            "hrz": mins(a.get("icu_hr_zone_times")),
            "pz": mins([z.get("secs") for z in a["icu_zone_times"] if isinstance(z, dict) and str(z.get("id", "")).startswith("Z")])
                  if isinstance(a.get("icu_zone_times"), list) else None,
        }.items() if v is not None})
    # drop empty fields so the JSON stays small
    return [{k: v for k, v in r.items() if v not in (None, [], {})} for _, r in sorted(rows.items())]


# ---------- once a day: season/recent power and pace curves, records ----------
POWER_SECS = [1, 5, 10, 15, 30, 60, 120, 180, 300, 480, 600, 900, 1200, 1800, 2400, 3600, 5400, 7200]
PACE_M = [400, 800, 1000, 1500, 2000, 3000, 5000, 10000, 15000, 21097, 42195]


def curve_name(c) -> str | None:
    """Which of our three windows an answered curve is. The API drops curves it cannot build (e.g. s0 without a
    season), so the answer order cannot be trusted: go by the curve's own label and day count."""
    if not isinstance(c, dict):
        return None
    days, label = num(c.get("days")), str(c.get("label") or "").lower()
    if label.startswith("all"):
        return "all"
    if days is not None and days <= 60:
        return "d42"
    return "year"


def curve_points(curve, xkey: str, targets: list, acts: dict, with_dates: bool) -> dict | None:
    """Pick the best value at each target (seconds or metres) from one intervals.icu curve.
    Returns {"x": [...], "v": [...], "d": [...]} with only the targets that have a value."""
    if not isinstance(curve, dict):
        return None
    xs, vs, ids = curve.get(xkey), curve.get("values"), curve.get("activity_id")
    if not (isinstance(xs, list) and isinstance(vs, list)):
        return None
    out = {"x": [], "v": [], "d": []}
    for t in targets:
        best = None  # index of the closest x within 3 %
        for i, x in enumerate(xs):
            if num(x) is None or i >= len(vs) or num(vs[i]) is None or abs(x - t) > t * 0.03:
                continue
            if best is None or abs(x - t) < abs(xs[best] - t):
                best = i
        if best is None:
            continue
        v = vs[best]
        if xkey == "distance":  # pace curve: some builds give a speed (m/s), others a time (s)
            v = t / v if 0 < v < 15 else v
        out["x"].append(t)
        out["v"].append(round(v) if xkey == "secs" else round(v, 1))
        day = None
        if with_dates and isinstance(ids, list) and best < len(ids) and isinstance(acts, dict):
            day = str((acts.get(str(ids[best])) or {}).get("start_date_local") or "")[:10] or None
        out["d"].append(day)
    if not out["x"]:
        return None
    if not any(out["d"]):
        del out["d"]
    return out


def probe_empty(path: str, kind: str) -> None:
    """Empty power curve: say whether intervals.icu even holds a watts stream for these rides (counts only, to the log).
    Garmin Connect often passes a ride on without power (e.g. Zwift on a watch that only records heart rate)."""
    try:
        acts = get("activities", {"oldest": (date.today() - timedelta(days=365)).isoformat(), "newest": date.today().isoformat(),
                                   "fields": "type,stream_types"})
    except SystemExit as e:
        print(f"extras {path} {kind}: no explanation ({e})", file=sys.stderr)
        return
    rides = [a for a in acts if isinstance(a, dict) and a.get("type") == kind]
    with_watts = [a for a in rides if isinstance(a.get("stream_types"), list) and "watts" in a["stream_types"]]
    print(f"extras {path} {kind}: empty answer is correct if no activity has power: {len(rides)} activities in 365 days, "
          f"{len(with_watts)} with a watts stream", file=sys.stderr)


def read_curves(path: str, kinds: tuple, xkey: str, targets: list, params: dict | None = None) -> dict | None:
    """First sport type that has data wins. Returns {d42, year, all} (only the windows that have data)."""
    for kind in kinds:
        data = get_json(path, {"type": kind, "curves": "42d,1y,all", **(params or {})})
        lst = data.get("list") if isinstance(data, dict) else None
        if not isinstance(lst, list):
            continue
        if not lst:
            probe_empty(path, kind)
        acts = data.get("activities") or {}
        print(f"extras {path} {kind}: {len(lst)} curves, points in the raw curves "
              + str([len(c.get('values') or []) if isinstance(c, dict) else 0 for c in lst])
              + " labels " + str([(c.get('label'), c.get('days')) if isinstance(c, dict) else None for c in lst]), file=sys.stderr)
        res = {}
        for curve in lst:
            name = curve_name(curve)
            pts = curve_points(curve, xkey, targets, acts, with_dates=(name == "all")) if name else None
            if pts and name not in res:
                res[name] = pts
        if res:
            return res
    return None


def kind_of(a: dict) -> str | None:
    t = TYPES.get(a.get("type"), "")
    return "ride" if t in ("cycling", "virtual_ride") else "run" if t == "running" else None


def read_records(today: str) -> dict:
    """Longest ride/run of the last 365 days and the current FTP (with the day it last changed)."""
    acts = get("activities", {"oldest": (date.fromisoformat(today) - timedelta(days=365)).isoformat(),
                              "newest": f"{today}T23:59:59",
                              "fields": "id,type,start_date_local,distance,moving_time,icu_ftp"})
    rec: dict = {}
    for a in sorted((x for x in acts if isinstance(x, dict)), key=lambda x: str(x.get("start_date_local"))):
        k, d = kind_of(a), str(a.get("start_date_local") or "")[:10]
        km, mv = num(a.get("distance")), num(a.get("moving_time"))
        if k and d and km:
            cur = rec.get("long_" + k)
            if not cur or km / 1000 > cur["km"]:
                rec["long_" + k] = {k2: v for k2, v in {"km": round(km / 1000, 1), "min": round(mv / 60) if mv else None, "date": d, "id": a.get("id")}.items() if v is not None}
        ftp = num(a.get("icu_ftp"))
        if k == "ride" and ftp:
            cur = rec.get("ftp")
            if not cur or cur["w"] != round(ftp):
                rec["ftp"] = {"w": round(ftp), "since": d}
    for st in get("sport-settings", {}):  # current FTP / threshold pace, may be newer than any activity
        types = st.get("types") if isinstance(st, dict) else None
        if isinstance(types, list) and num(st.get("ftp")) and any(t in types for t in ("Ride", "VirtualRide")):
            cur = rec.get("ftp")
            rec["ftp"] = {"w": round(st["ftp"]), **({"since": cur["since"]} if cur and cur["w"] == round(st["ftp"]) else {})}
            break
    return rec


def daily_extras(today: str) -> dict:
    out: dict = {}
    power = tolerant(read_curves, "power-curves", ("Ride", "VirtualRide"), "secs", POWER_SECS)
    pace = tolerant(read_curves, "pace-curves", ("Run", "TrailRun"), "distance", PACE_M)
    if power or pace:
        out["curves"] = {k: v for k, v in {"power": power, "pace": pace, "at": today}.items() if v}
    rec = tolerant(read_records, today)
    if rec:
        out["records"] = rec
    return out


def existing_extras(today: str) -> dict:
    """Curves/records already stored for today (so the 30-minute runs do not refetch or overwrite them)."""
    url, key, uid = env("SUPABASE_URL"), env("SUPABASE_SERVICE_KEY"), env("SUPABASE_USER_ID")
    if not (url and key and uid):
        return {}
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    res = call("GET", f"{url.rstrip('/')}/rest/v1/garmin_daily", "Supabase read", headers=headers,
               params={"user_id": f"eq.{uid}", "date": f"eq.{today}", "select": "curves:data->curves,records:data->records"})
    if res.status_code >= 300:
        return {}
    try:
        got = res.json()
    except ValueError:
        return {}
    row = got[0] if isinstance(got, list) and got else {}
    return {k: v for k, v in row.items() if v} if isinstance(row, dict) else {}


def add_extras(rows: list[dict], today: str, dry: bool) -> None:
    if env("SYNC_EXTRAS", "1") == "0":
        return
    have = {} if dry else (tolerant(existing_extras, today) or {})
    ex = have if have.get("curves") else {**have, **daily_extras(today)}
    if not ex:
        return
    row = next((r for r in rows if r["date"] == today), None)
    if row is None:
        row = {"date": today, "source": "intervals.icu"}
        rows.append(row)
    row.update(ex)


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
    add_extras(rows, today.isoformat(), dry)
    print(f"{len(rows)} days from intervals.icu")
    if dry:
        for r in rows:
            c = r.get("curves")
            if c:
                n = {k: {name: len(pts["x"]) for name, pts in v.items()} for k, v in c.items() if isinstance(v, dict)}
                p5 = [pts["v"][pts["x"].index(5000)] for pts in (c.get("pace") or {}).values() if 5000 in pts["x"]]
                print(f"extras 5 km time plausible (13-60 min): {[780 <= v <= 3600 for v in p5]}", file=sys.stderr)
                print(f"extras curves (points per set): {n}; records: {sorted((r.get('records') or {}).keys())}", file=sys.stderr)
        for kind, seen in RAW.items():  # stderr, so stdout stays "N days" + JSON
            print(f"raw-fields {kind}: " + ", ".join(f"{k}={n}" for k, n in sorted(seen.items())), file=sys.stderr)
        print(json.dumps(rows, indent=2))
        return
    if rows:
        upload(rows)
        print("uploaded")


if __name__ == "__main__":
    main()
