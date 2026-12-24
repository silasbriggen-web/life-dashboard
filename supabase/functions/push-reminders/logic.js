// Pure rules of the push reminders: no network, no Deno. Tested with node (tests/push.test.mjs).
// ampel.js next to this file is an identical copy of js/ampel.js (same traffic light as the app).
import "./ampel.js";

const A = globalThis.LDAmpel;
export const TZ = "Europe/Zurich";
export const DEFAULT_PREFS = {
  morning: { on: true, from: "05:00", to: "11:00" },
  evening: { on: true, at: "20:00", lead: 45, need: 480, def: "06:00" },
  week: { on: false, at: "18:00" },
};
const CATCH_UP_MIN = 90; // evening / Sunday message is still sent up to 90 min late if a run was missed
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const toMin = (hm) => { const [h, m] = hm.split(":"); return +h * 60 + +m; };

/** Date and time in Zurich: { date: 'YYYY-MM-DD', min: minutes since midnight, dow: 0=Mon..6=Sun } */
export function zurich(ms) {
  const p = {};
  for (const x of new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    weekday: "short", hourCycle: "h23",
  }).formatToParts(new Date(ms))) p[x.type] = x.value;
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday);
  return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute, dow };
}

/** prefs from the database merged over the defaults; bad values fall back */
export function mergePrefs(p) {
  const o = p || {};
  const pick = (k, f, ok) => (o[k] && ok(o[k][f]) ? o[k][f] : DEFAULT_PREFS[k][f]);
  const hm = (v) => typeof v === "string" && HM.test(v);
  const on = (v) => typeof v === "boolean";
  const numIn = (lo, hi) => (v) => typeof v === "number" && v >= lo && v <= hi;
  const out = {
    morning: { on: pick("morning", "on", on), from: pick("morning", "from", hm), to: pick("morning", "to", hm) },
    // Lights out: lead = minutes up before the first session, need = minutes of sleep, def = usual start on weekdays
    // for a morning session without a time (null: none). at is only read by the older function (fixed evening preview).
    evening: { on: pick("evening", "on", on), at: pick("evening", "at", hm), lead: pick("evening", "lead", numIn(0, 180)),
      need: pick("evening", "need", numIn(300, 660)), def: o.evening && o.evening.def === null ? null : pick("evening", "def", hm) },
    week: { on: pick("week", "on", on), at: pick("week", "at", hm) },
  };
  if (toMin(out.morning.from) >= toMin(out.morning.to)) { out.morning.from = "05:00"; out.morning.to = "11:00"; }
  return out;
}

export const shortTitle = (t) => String(t || "").split(" · ")[0].trim();
/** "About 60 min. Squat, …" → "60 min"; "40–60 min, Zone 2" → "40–60 min"; none → null */
export function durationOf(desc) {
  const m = /(\d+(?:\s*[–-]\s*\d+)?)\s*min\b/.exec(String(desc || ""));
  return m ? m[1].replace(/\s+/g, "") + " min" : null;
}
const isRest = (d) => !d || d.k === "r";

/* Silence means go (report 18): the morning message only says what to change today, and why.
   V: verdict (js/ampel.js) · day: today's entry from the app. Returns {title, body} or null (nothing to change). */
const WHY = {
  sleep: "Sleep score under 50 last night.",
  hrv: "HRV is well below your normal.",
  rhr: "Resting HR is well above your normal.",
  trend: "Your 7-day HRV is below your range.",
};
export function morningMsg(V, day) {
  if (!V || isRest(day)) return null;
  const name = shortTitle(day.t) || "today's session";
  if (V.v === "slide") {
    return { title: `Shorten ${name} today`,
      body: (day.k === "s" ? "First 3 exercises, 2 sets each. About 25 min." : "Half the time, same intensity.") + " " + WHY.trend + " Tap to choose." };
  }
  if (V.v === "back" || V.v === "poor") {
    return { title: `Go easy instead of ${name}`,
      body: "30 min Zone 2 or a walk + 10 min mobility. " + (WHY[V.why] || "") + (V.v === "back" ? " Your week is low too." : "") };
  }
  return null; // go, ok, one bad night: train as planned, no message
}

/** the watch has delivered last night: hrv or sleep_h on today's row */
export const hasWatchData = (row) => !!row && (A.num(row.hrv) != null || A.num(row.sleep_h) != null);

/** Is the morning message possible right now (so the server needs to load garmin rows)? */
export function morningOpen(prefs, z, sent) {
  const m = prefs.morning;
  return m.on && z.min >= toMin(m.from) && z.min < toMin(m.to) && !sent.has(`morning|${z.date}`);
}

/**
 * What to send now.
 *  prefs: merged prefs · days: [{d,t,desc,k,sick?,at?,am?}] from the app (sick: the check-in of that day says ill;
 *  at: first session with a time; am: a morning session without a time) · rows: {date: garmin data} · sent: Set of keys done
 *  returns [{key, title, body, tag}] or {key, silent: true} (decided, nothing to send: only marked)
 */
export function decide({ now, prefs, days, rows, sent }) {
  const z = zurich(now), out = [];
  // a badly formed days value ({}, "x", [null]) must not throw: it counts as "no plan"
  const list = Array.isArray(days) ? days.filter((x) => x && typeof x === "object") : [];
  const byDate = (d) => list.find((x) => x.d === d);
  const m = prefs.morning;

  if (morningOpen(prefs, z, sent)) {
    const row = (rows || {})[z.date], today = byDate(z.date), key = `morning|${z.date}`;
    const lastHour = z.min >= Math.max(toMin(m.from), toMin(m.to) - 60);
    const started = today && today.at && /^\d\d:\d\d$/.test(today.at) && z.min >= toMin(today.at);
    // silent: decided, nothing to send (marked as done, so the rows are not loaded again every 5 minutes)
    const quiet = () => out.push({ key, silent: true });
    if (today && today.sick) quiet(); // you said so yourself in the app: nothing to tell
    else if (!hasWatchData(row) || A.num(row.hrv) == null) {
      // a broken import must not look like «all good»: when the last hour of the window begins without last night's
      // data (or without HRV), say so once; before that, wait for it
      // (only on a day with a session that has not started: on a rest day silence means nothing)
      if (lastHour) {
        if (isRest(today) || started) quiet();
        else out.push({ key, title: hasWatchData(row) ? "No HRV from last night" : "No watch data from last night",
          body: "No verdict today. Open the app: Today says what is missing; if it repeats, the import is stuck.", tag: "ld-morning" });
      }
    } else if (!lastHour && (A.num(row.rhr) == null || A.num(row.sleep_score) == null)) {
      // HRV is in, resting HR or the sleep score not yet: wait (a quiet morning marked now would be final)
    } else {
      const V = A.verdict(rows, row, z.date);
      // the data came after the planned start: too late to change anything, stay quiet
      const msg = started ? null : morningMsg(V, today);
      if (msg) out.push({ key, title: msg.title, body: msg.body, tag: "ld-morning" });
      else quiet();
    }
  }

  const due = (at) => z.min >= toMin(at) && z.min < toMin(at) + CATCH_UP_MIN;
  /* Lights out (report 09) instead of the fixed evening preview: the evening before an early session, an hour before
     lights out (js/ampel.js lightsOut: first session − up before it − sleep you need − time to fall asleep).
     No early start tomorrow: no message. */
  if (prefs.evening.on && !sent.has(`evening|${z.date}`)) {
    const tmr = byDate(A.add(z.date, 1)), at = tmr && !isRest(tmr) ? A.wakeAt(tmr, prefs.evening.def) : null;
    const lo = at ? A.lightsOut(at, prefs.evening.lead, prefs.evening.need) : null;
    if (lo && lo.pushMin < 0 && due(A.minHm(lo.pushMin))) {
      const h = Math.floor(lo.need / 60), mm = String(lo.need % 60).padStart(2, "0");
      out.push({ key: `evening|${z.date}`, title: `Lights out ${lo.out} · ${shortTitle(tmr.t)} at ${lo.at}`,
        body: `Up ${lo.up}: ${h}h ${mm} sleep + ${lo.fall} min to fall asleep.`, tag: "ld-evening" });
    }
  }
  if (prefs.week.on && z.dow === 6 && due(prefs.week.at) && !sent.has(`week|${z.date}`)) {
    out.push({ key: `week|${z.date}`, title: "Plan your week", body: "Look at the coming week and adjust sessions.", tag: "ld-week" });
  }
  return out;
}
