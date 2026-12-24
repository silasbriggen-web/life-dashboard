"""Send the planned workouts from the app to intervals.icu, which passes them on to Garmin and Zwift (Spec 3).

The app writes the next 7 days into Supabase (table planned_workouts, column days, see js/workout.js). This script
runs in the Garmin workflow after the import, so the intervals.icu key stays in the GitHub secrets.

Two safety switches, both off by default:
  1. the app sends nothing until Settings → Workouts to watch and Zwift is switched on (settings.wko)
  2. this script only does a dry run (reads, counts, writes nothing anywhere) unless PUSH_WORKOUTS=1.
     In the workflow the value comes from the repository variable PUSH_WORKOUTS (Settings → Variables).

Rules
  - only events whose id this script stored itself in `sent` are ever changed or deleted; your own events in
    intervals.icu stay as they are
  - past days are never changed; today only before the session's start time (when the app knows it)
  - the same plan twice: no write call at all (compared by a hash of what would be sent)
  - a change (other day, other steps, Send again) deletes the old event and creates the new one
  - errors (401, 429, 5xx, network) are noted per workout in `sent` and the run ends normally: the data import
    before it has already run and is never affected
  - the log shows counts and HTTP codes only: no names, no workout text, no keys, no ids (the repo is public)
  - if the table does not exist yet (supabase/workouts.sql not run), the script says so and ends normally

Environment variables
  INTERVALS_ATHLETE_ID, INTERVALS_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_USER_ID (as for the import)
  PUSH_WORKOUTS          1 = really send. Anything else = dry run

Usage
  python garmin/push_workouts.py
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import time
from datetime import date, datetime, timedelta

import requests

API = "https://intervals.icu/api/v1"
TYPES = ("VirtualRide", "Run")
NO_ANSWER = -3
INTERRUPTED = "sending was interrupted: check intervals.icu, then Send again"
KEEP_DAYS = 14  # sent entries of past days are forgotten after this (the events themselves stay in intervals.icu)
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
HM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def env(name: str, default: str | None = None) -> str | None:
    v = os.environ.get(name, default)
    return v.strip() if isinstance(v, str) else v


def log(msg: str) -> None:
    print(msg, flush=True)


class Stop(Exception):
    """A problem that ends the run early but never fails it."""


# ---------- HTTP (mocked in the tests) ----------
def request(method: str, url: str, **kw):
    """One call, no retry here: the next run comes in 30 minutes. Returns (status, json or None);
    status 0 = network error. Never prints the URL, headers or the answer."""
    try:
        res = requests.request(method, url, timeout=30, **kw)
    except requests.RequestException as e:
        # no answer in time: the call may have arrived all the same, so it is not a plain network error
        return (NO_ANSWER if type(e).__name__ == "ReadTimeout" else 0), None
    try:
        body = res.json() if res.content else None
    except ValueError:
        body = None
    return res.status_code, body


def supabase():
    url, key, uid = env("SUPABASE_URL"), env("SUPABASE_SERVICE_KEY"), env("SUPABASE_USER_ID")
    if not (url and key and uid):
        raise Stop("Supabase secrets not set: nothing to do.")
    headers = {"apikey": key}
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    return url.rstrip("/"), headers, uid


def read_row() -> dict | None:
    url, headers, uid = supabase()
    st, body = request("GET", f"{url}/rest/v1/planned_workouts", headers=headers,
                       params=[("user_id", f"eq.{uid}"), ("select", "days,sent")])
    if st == 404 or (isinstance(body, dict) and body.get("code") in ("PGRST205", "42P01")):
        raise Stop("Table planned_workouts does not exist yet (run supabase/workouts.sql): nothing to do.")
    if st != 200 or not isinstance(body, list):
        raise Stop(f"Supabase read failed (HTTP {st}): nothing sent.")
    return body[0] if body and isinstance(body[0], dict) else None


def write_sent(sent: dict) -> bool:
    url, headers, uid = supabase()
    headers = {**headers, "Content-Type": "application/json", "Prefer": "return=minimal"}
    st, _ = request("PATCH", f"{url}/rest/v1/planned_workouts", headers=headers, params=[("user_id", f"eq.{uid}")],
                    data=json.dumps({"sent": sent, "sent_at": datetime.now().astimezone().isoformat()}))
    return 200 <= st < 300


class Intervals:
    def __init__(self):
        self.athlete, self.key = env("INTERVALS_ATHLETE_ID"), env("INTERVALS_API_KEY")
        if not (self.athlete and self.key):
            raise Stop("intervals.icu secrets not set: nothing to do.")
        self.blocked = None  # after 401/403/429 no further call in this run

    def _call(self, method, path, **kw):
        if self.blocked:
            return -1, None
        st, body = request(method, f"{API}/athlete/{self.athlete}/{path}", auth=("API_KEY", self.key), **kw)
        if st in (401, 403):
            self.blocked = f"intervals.icu refused the key (HTTP {st})"
        elif st == 429:
            self.blocked = "intervals.icu: too many requests (HTTP 429), will retry"
        return st, body

    def create(self, ev: dict):
        """POST /events/bulk with one event, so the answer's id belongs to it without guessing. → (id, err)"""
        st, body = self._call("POST", "events/bulk", params={"upsertOnUid": "false", "updatePlanApplied": "false"},
                              json=[ev])
        if st == -1:
            return None, self.blocked
        if st == NO_ANSWER:
            return None, INTERRUPTED
        if 200 <= st < 300 and isinstance(body, list) and len(body) == 1 and isinstance(body[0], dict) and body[0].get("id") is not None:
            return body[0]["id"], None
        if 200 <= st < 300:
            return None, "intervals.icu answered without an id"
        return None, self.blocked or err_text(st)

    def delete(self, eid) -> str | None:
        st, _ = self._call("DELETE", f"events/{eid}")
        if st == -1:
            return self.blocked
        if 200 <= st < 300 or st == 404:  # 404: already deleted by hand
            return None
        return self.blocked or err_text(st)


def err_text(st: int) -> str:
    if st in (0, NO_ANSWER):
        return "network error, will retry"
    if st >= 500:
        return f"intervals.icu error (HTTP {st}), will retry"
    return f"intervals.icu refused it (HTTP {st})"


# ---------- what to do ----------
def event_of(key: str, e: dict) -> dict | None:
    """The event for one entry of `days`, or None if the entry is not usable (checked again here: the table is
    written by the app, and nothing half-valid may go out)."""
    if not isinstance(e, dict):
        return None
    d = str(e.get("d") or key.split("|")[0])
    if not DAY.match(d) or e.get("type") not in TYPES or not isinstance(e.get("desc"), str) or not e["desc"].strip():
        return None
    if not re.search(r"^- \S", e["desc"], re.M):  # at least one step line
        return None
    at = e.get("at") if isinstance(e.get("at"), str) and HM.match(e.get("at")) else "00:00"
    return {"category": "WORKOUT", "type": e["type"], "start_date_local": f"{d}T{at}:00",
            "name": str(e.get("name") or "Workout")[:80], "description": e["desc"][:4000]}


def digest(ev: dict, again) -> str:
    return hashlib.sha256(json.dumps([ev, str(again or "")], sort_keys=True).encode()).hexdigest()[:16]


def frozen(d: str, at: str | None, now: datetime) -> bool:
    """Past days never change; today only before the start time, and not at all when the time is unknown."""
    today = now.date().isoformat()
    if d < today:
        return True
    if d > today:
        return False
    return not (at and HM.match(at) and now.strftime("%H:%M") < at)


def plan(days: dict, sent: dict, now: datetime) -> dict:
    """Pure: {'create': [(key, ev, hash, h, at)], 'delete': [(key, id)], 'same': n, 'held': n}"""
    today = now.date()
    last = (today + timedelta(days=6)).isoformat()
    want = {}
    for key, e in (days or {}).items():
        ev = event_of(key, e)
        if ev and today.isoformat() <= ev["start_date_local"][:10] <= last:
            want[key] = (ev, digest(ev, e.get("again")), e.get("h"), e.get("at"))
    out = {"create": [], "delete": [], "same": 0, "held": 0}
    for key, (ev, hsh, h, at) in want.items():
        old = sent.get(key) if isinstance(sent.get(key), dict) else None
        if old and old.get("id") is not None and old.get("hash") == hsh:
            out["same"] += 1
            continue
        if old and old.get("id") is None and old.get("tried") == hsh and old.get("final"):
            out["same"] += 1  # refused for good (e.g. 400): not again until the workout changes
            continue
        if ev["start_date_local"][:10] == today.isoformat() and at and HM.match(at) and now.strftime("%H:%M") >= at:
            out["held"] += 1  # today's session has started: leave it
            continue
        if old and old.get("id") is not None:
            if frozen(str(old.get("d") or key[:10]), old.get("at"), now):
                out["held"] += 1
                continue
            out["delete"].append((key, old["id"]))
        out["create"].append((key, ev, hsh, h, at))
    for key, old in (sent or {}).items():
        if key in want or not isinstance(old, dict) or old.get("id") is None:
            continue
        if frozen(str(old.get("d") or key[:10]), old.get("at"), now):
            continue
        out["delete"].append((key, old["id"]))
    return out


def apply(todo: dict, sent: dict, api: Intervals) -> dict:
    """Runs the plan against intervals.icu; returns the new `sent`. Deletes first, so a moved workout never
    exists twice. A failed delete keeps the old id (tried again next run), and nothing is created in this run:
    a move from Wed to Thu must not leave two events behind."""
    sent = {k: dict(v) for k, v in (sent or {}).items() if isinstance(v, dict)}
    failed_del = set()
    for key, eid in todo["delete"]:
        err = api.delete(eid)
        if err:
            failed_del.add(key)
            sent[key]["err"] = err
        else:
            sent.pop(key, None)
    if failed_del:
        return sent
    for key, ev, hsh, h, at in todo["create"]:
        eid, err = api.create(ev)
        rec = {"d": ev["start_date_local"][:10], "h": h}
        if at:
            rec["at"] = at
        if eid is not None:
            rec.update({"id": eid, "hash": hsh})
        else:
            rec.update({"err": err, "tried": hsh})
            if err == INTERRUPTED or err.startswith("intervals.icu refused it") or err.startswith("intervals.icu answered"):
                rec["final"] = True
        sent[key] = rec
    return sent


def send(todo: dict, sent: dict) -> dict:
    """Deletes, then creates, with the state saved before every step that cannot be repeated safely. Each workout is
    noted as «interrupted» before it is created and gets its id afterwards. If the run dies or the last save fails,
    the note stays and the next run does not create the workout a second time (plan: tried + final)."""
    api = Intervals()
    if todo["delete"]:
        sent = apply({"delete": todo["delete"], "create": []}, sent, api)
        if not write_sent(sent):
            raise Stop("Workouts: could not save the result, nothing new sent.")  # deleting again is harmless (404)
        if any(k in sent for k, _ in todo["delete"]):
            return sent  # a delete failed: nothing new in this run
    if not todo["create"]:
        return sent
    noted = {k: dict(v) for k, v in sent.items() if isinstance(v, dict)}
    for key, ev, hsh, h, at in todo["create"]:
        noted[key] = {"d": ev["start_date_local"][:10], "h": h, "tried": hsh, "final": True, "err": INTERRUPTED}
        if at:
            noted[key]["at"] = at
    if not write_sent(noted):
        raise Stop("Workouts: could not save before sending, nothing sent.")
    return apply({"delete": [], "create": todo["create"]}, noted, api)


def prune(sent: dict, today: date) -> dict:
    cut = (today - timedelta(days=KEEP_DAYS)).isoformat()
    return {k: v for k, v in sent.items() if isinstance(v, dict) and str(v.get("d") or k[:10]) >= cut}


def run(now: datetime | None = None) -> int:
    now = now or datetime.now()
    live = env("PUSH_WORKOUTS") == "1"
    try:
        row = read_row()
        if not row:
            log("No planned workouts from the app yet: nothing to do.")
            return 0
        days = row.get("days") if isinstance(row.get("days"), dict) else {}
        sent = row.get("sent") if isinstance(row.get("sent"), dict) else {}
        todo = plan(days, sent, now)
        counts = f"create {len(todo['create'])}, delete {len(todo['delete'])}, unchanged {todo['same']}, held (past or started) {todo['held']}"
        if not live:
            log(f"Dry run (PUSH_WORKOUTS is not 1): would {counts}. Nothing sent, nothing written.")
            return 0
        new = prune(send(todo, sent), now.date()) if todo["create"] or todo["delete"] else prune(sent, now.date())
        if new == sent:
            log(f"Workouts: {counts}. No change.")
            return 0
        errs = sum(1 for v in new.values() if v.get("err"))
        ok = write_sent(new)
        log(f"Workouts: {counts}; {errs} with an error." + ("" if ok else " Could not save the result (will check again next run)."))
    except Stop as e:
        log(str(e))
    except Exception as e:  # noqa: BLE001 - this step must never break the workflow
        log(f"Workouts skipped: {type(e).__name__}.")
    return 0


if __name__ == "__main__":
    sys.exit(run())
