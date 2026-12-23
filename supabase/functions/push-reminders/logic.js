// Pure rules of the push reminders: no network, no Deno. Tested with node (tests/push.test.mjs).
// ampel.js next to this file is an identical copy of js/ampel.js (same traffic light as the app).
import "./ampel.js";

const A = globalThis.LDAmpel;
export const TZ = "Europe/Zurich";
export const DEFAULT_PREFS = {
  morning: { on: true, from: "05:00", to: "11:00" },
  evening: { on: true, at: "20:00" },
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
  const out = {
    morning: { on: pick("morning", "on", on), from: pick("morning", "from", hm), to: pick("morning", "to", hm) },
    evening: { on: pick("evening", "on", on), at: pick("evening", "at", hm) },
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

export function morningText(ampel, day) {
  const rest = isRest(day), name = day && day.t ? shortTitle(day.t) : null;
  if (ampel === "sick") return "🤒 Rest today – you feel ill or have pain, no hard training";
  if (ampel === "green") return rest && day ? "🟢 Recovered – enjoy the rest day" : "🟢 Recovered – train as planned" + (name ? `: ${name}` : "");
  if (ampel === "yellow") return "🟡 Take it a bit easier today";
  if (ampel === "red") return "🔴 Recovery first – easy 30 min or rest";
  return "Good morning – " + (rest && day ? "rest day today" : name ? `today: ${name}` : "your watch data is in");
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
 *  prefs: merged prefs · days: [{d,t,desc,k,sick?}] from the app (sick: the morning check-in of that day says ill or pain) · rows: {date: garmin data} · sent: Set of keys done
 *  returns [{key, title, body, tag}]
 */
export function decide({ now, prefs, days, rows, sent }) {
  const z = zurich(now), out = [];
  // a badly formed days value ({}, "x", [null]) must not throw: it counts as "no plan"
  const list = Array.isArray(days) ? days.filter((x) => x && typeof x === "object") : [];
  const byDate = (d) => list.find((x) => x.d === d);
  const m = prefs.morning;

  if (morningOpen(prefs, z, sent)) {
    const row = (rows || {})[z.date], today = byDate(z.date);
    if (today && today.sick) {
      // the morning check-in says ill or pain: like the app, this overrides the traffic light (no "🟢 train as planned")
      out.push({ key: `morning|${z.date}`, title: morningText("sick", today), body: "", tag: "ld-morning" });
    } else if (hasWatchData(row)) {
      const ampel = A.ampelFor(rows, row, z.date);
      // sleep arrived but HRV not yet: wait for it, unless the last hour of the window has begun
      const waitForHrv = ampel == null && A.num(row.hrv) == null && z.min < toMin(m.to) - 60;
      if (!waitForHrv) out.push({ key: `morning|${z.date}`, title: morningText(ampel, byDate(z.date)), body: "", tag: "ld-morning" });
    }
  }

  const due = (at) => z.min >= toMin(at) && z.min < toMin(at) + CATCH_UP_MIN;
  if (prefs.evening.on && due(prefs.evening.at) && !sent.has(`evening|${z.date}`)) {
    const tmr = byDate(A.add(z.date, 1));
    if (tmr && !isRest(tmr)) {
      const dur = durationOf(tmr.desc);
      out.push({ key: `evening|${z.date}`, title: `Tomorrow: ${shortTitle(tmr.t)}` + (dur ? ` · ${dur}` : ""), body: "", tag: "ld-evening" });
    }
  }
  if (prefs.week.on && z.dow === 6 && due(prefs.week.at) && !sent.has(`week|${z.date}`)) {
    out.push({ key: `week|${z.date}`, title: "Plan your week", body: "Look at the coming week and adjust sessions.", tag: "ld-week" });
  }
  return out;
}
