// Supabase Edge Function "push-reminders".
// Called every 5 minutes by pg_cron (see supabase/push.sql) and by the app's "Send test notification" button.
// The rules (morning traffic light, evening preview, Sunday nudge, Europe/Zurich times) are in logic.js.
// Sends with Web Push (VAPID) to every device of the user; each message goes out at most once per day (table push_sent).
//
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com) – set by 5-push-einrichten.ps1.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { decide, mergePrefs, morningOpen, zurich } from "./logic.js";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:reminders@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Sub = { endpoint: string; sub: Parameters<typeof webpush.sendNotification>[0] };

async function sendAll(subs: Sub[], msg: { title: string; body?: string; tag?: string }) {
  let sent = 0, failed = 0;
  const payload = JSON.stringify({ title: msg.title, body: msg.body ?? "", tag: msg.tag ?? "ld", url: "./?tab=today" });
  for (const s of subs) {
    try {
      await webpush.sendNotification(s.sub, payload, { TTL: 60 * 60, urgency: "high" });
      sent++;
    } catch (e) {
      failed++;
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from("push_subs").delete().eq("endpoint", s.endpoint); // device unsubscribed
      else console.error("push failed", code, (e as Error).message);
    }
  }
  return { sent, failed };
}

const subsOf = async (userId: string) =>
  ((await sb.from("push_subs").select("endpoint, sub").eq("user_id", userId)).data ?? []) as Sub[];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let body: { test?: boolean } = {};
  try { body = await req.json(); } catch { /* cron sends {} */ }

  // --- test button: needs a signed-in user (the anon key alone is not enough) ---
  if (body.test) {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return json({ error: "Not signed in" }, 401);
    const subs = await subsOf(data.user.id);
    const r = await sendAll(subs, { title: "Notifications work ✅", body: "This came from your server. You can close the app.", tag: "ld-test" });
    return json({ devices: subs.length, ...r });
  }

  // --- scheduled run ---
  const now = Date.now(), z = zurich(now);
  const { data: users, error } = await sb.from("push_prefs").select("user_id, prefs, days");
  if (error) return json({ error: error.message }, 500);
  let sent = 0, failed = 0, messages = 0;

  for (const u of users ?? []) {
   // one user's bad data must not stop the reminders of the others
   try {
    const prefs = mergePrefs(u.prefs);
    const keys = ["morning", "evening", "week"].map((k) => `${k}|${z.date}`);
    const { data: done } = await sb.from("push_sent").select("key").eq("user_id", u.user_id).in("key", keys);
    const sentKeys = new Set((done ?? []).map((d: { key: string }) => d.key));

    let rows: Record<string, unknown> = {};
    if (morningOpen(prefs, z, sentKeys)) {
      const from = new Date(now - 62 * 864e5).toISOString().slice(0, 10);
      const g = await sb.from("garmin_daily").select("date, data").eq("user_id", u.user_id).gte("date", from);
      for (const r of g.data ?? []) rows[r.date as string] = r.data;
    }

    const todo = decide({ now, prefs, days: u.days ?? [], rows, sent: sentKeys });
    if (!todo.length) continue;
    const subs = await subsOf(u.user_id);
    if (!subs.length) continue; // nobody to tell: do not mark as sent
    for (const item of todo) {
      // mark first: if two runs overlap, the second insert fails and that run skips the message
      const mark = await sb.from("push_sent").insert({ user_id: u.user_id, key: item.key });
      if (mark.error) continue;
      if (item.silent) continue; // silence means go: decided, nothing to send
      const r = await sendAll(subs, item);
      sent += r.sent; failed += r.failed; messages++;
    }
   } catch (e) {
    console.error("push-reminders: user skipped", (e as Error)?.message ?? e);
   }
  }

  await sb.from("push_sent").delete().lt("sent_at", new Date(now - 3 * 864e5).toISOString());
  return json({ messages, sent, failed });
});
