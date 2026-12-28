// Faheen super admin portal (Google Cloud Run).
// Collects activity counts only — never message text, contacts, chats or files. Each business's content lives in
// its own Firebase project; this server only learns "business X sent 40 WhatsApp messages today".
//
//   POST /v1/events           the Faheen app (signed in) or a chatbot widget reports counts
//   GET  /v1/admin/metrics    admin only: daily series, totals, change vs the previous period, businesses, errors
//   GET  /                    the admin dashboard (admin/public/index.html)
//
// Env: FIREBASE_PROJECT_ID (Faheen's sign-in project), ADMIN_EMAIL, ALLOWED_ORIGINS (comma list), PORT
import http from "node:http";
import { readFile } from "node:fs/promises";
import { verifyIdToken, HttpError } from "../server/firebase-token.js";

export const CHANNELS = ["call", "whatsapp", "messaging", "email", "ai"];
// What the app may report. Each is a count; nothing else is accepted.
export const EVENTS = {
  signup: [], login: [], workspace_setup: [], google_connected: [], whatsapp_connected: [], autopay_on: [], autopay_off: [],
  flow_saved: [], flow_launched: CHANNELS, message_sent: CHANNELS, bot_reply: ["ai"], lead_captured: ["ai"],
  error: ["connect", "send", "ai", "billing", "other"],
};
const DAY = 86400000;
export const dayKey = t => new Date(t).toISOString().slice(0, 10);

/* ---------- storage: Firestore in production, memory in tests ---------- */
export function memoryStore() {
  const days = new Map(), biz = new Map();
  return {
    async add(day, counters, uid, profile) {
      const d = days.get(day) || {}; for (const [k, n] of Object.entries(counters)) d[k] = (d[k] || 0) + n; days.set(day, d);
      const b = biz.get(uid) || { uid, joinedAt: Date.now(), totals: {} };
      Object.assign(b, profile, { lastSeen: Date.now() }); for (const [k, n] of Object.entries(counters)) b.totals[k] = (b.totals[k] || 0) + n; biz.set(uid, b);
      const active = days.get("active:" + day) || {}; active[uid] = 1; days.set("active:" + day, active);
    },
    async range(from, to) { const out = {}; for (const [k, v] of days) if (!k.startsWith("active:") && k >= from && k <= to) out[k] = v; return out; },
    async active(from, to) { const out = {}; for (const [k, v] of days) if (k.startsWith("active:") && k.slice(7) >= from && k.slice(7) <= to) out[k.slice(7)] = Object.keys(v).length; return out; },
    async businesses() { return [...biz.values()]; },
  };
}

export async function firestoreStore() {
  const { Firestore, FieldValue, FieldPath } = await import("@google-cloud/firestore");
  const db = new Firestore();
  return {
    async add(day, counters, uid, profile) {
      const inc = Object.fromEntries(Object.entries(counters).map(([k, n]) => [k, FieldValue.increment(n)]));
      const bizRef = db.doc(`businesses/${uid}`), first = !(await bizRef.get()).exists;
      const batch = db.batch();
      batch.set(db.doc(`days/${day}`), inc, { merge: true });
      batch.set(db.doc(`days/${day}/active/${uid}`), { at: Date.now() });
      batch.set(bizRef, { uid, ...profile, ...(first ? { joinedAt: Date.now() } : {}), lastSeen: Date.now(), totals: inc }, { merge: true });
      await batch.commit();
    },
    async range(from, to) {
      const snap = await db.collection("days").where(FieldPath.documentId(), ">=", from).where(FieldPath.documentId(), "<=", to).get();
      return Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
    },
    async active(from, to) {
      const out = {}; for (let t = Date.parse(from); dayKey(t) <= to; t += DAY) { const k = dayKey(t); out[k] = (await db.collection(`days/${k}/active`).count().get()).data().count; }
      return out;
    },
    async businesses() { return (await db.collection("businesses").orderBy("lastSeen", "desc").limit(500).get()).docs.map(d => d.data()); },
  };
}

/* ---------- validation ---------- */
export function counters(events) {
  if (!Array.isArray(events) || !events.length || events.length > 50) throw new HttpError(400, "Send 1 to 50 events");
  const out = {};
  for (const e of events) {
    const subs = EVENTS[e?.type]; if (!subs) throw new HttpError(400, "Unknown event");
    const sub = e.channel ?? e.kind ?? null;
    if (subs.length ? !subs.includes(sub) : sub != null) throw new HttpError(400, "Unknown channel");
    const n = e.n == null ? 1 : Number(e.n); if (!Number.isInteger(n) || n < 1 || n > 10000) throw new HttpError(400, "Bad count");
    const key = sub ? `${e.type}.${sub}` : e.type; out[key] = (out[key] || 0) + n;
  }
  return out;
}

// Simple per-IP limit for unauthenticated chatbot pings
const hits = new Map();
function limited(ip, max = 120) { const now = Date.now(), h = hits.get(ip) || { t: now, n: 0 }; if (now - h.t > 60000) { h.t = now; h.n = 0; } h.n++; hits.set(ip, h); return h.n > max; }

/* ---------- metrics ---------- */
export async function metrics(store, days = 30, now = Date.now()) {
  const to = dayKey(now), from = dayKey(now - (days - 1) * DAY), pFrom = dayKey(now - (2 * days - 1) * DAY), pTo = dayKey(now - days * DAY);
  const [cur, prev, act, biz] = await Promise.all([store.range(from, to), store.range(pFrom, pTo), store.active(from, to), store.businesses()]);
  const labels = []; for (let t = Date.parse(from); dayKey(t) <= to; t += DAY) labels.push(dayKey(t));
  const sum = (m, k) => Object.values(m).reduce((t, d) => t + (d[k] || 0), 0);
  const series = k => labels.map(l => (cur[l] || {})[k] || 0);
  const metric = k => { const now_ = sum(cur, k), before = sum(prev, k); return { total: now_, previous: before, change: before ? Math.round((now_ - before) / before * 100) : now_ ? 100 : 0, series: series(k) }; };
  const channels = Object.fromEntries(CHANNELS.map(c => [c, metric(c === "ai" ? "bot_reply.ai" : `message_sent.${c}`)]));
  const errors = Object.fromEntries(EVENTS.error.map(k => [k, sum(cur, `error.${k}`)]));
  const joinedRecently = biz.filter(b => b.joinedAt >= now - days * DAY).length;
  return {
    days, labels,
    businesses: { total: biz.length, joined: joinedRecently, activeToday: act[to] || 0, active: labels.map(l => act[l] || 0) },
    signups: metric("signup"), channels, flows: { total: CHANNELS.reduce((t, c) => t + sum(cur, `flow_launched.${c}`), 0), series: labels.map(l => CHANNELS.reduce((t, c) => t + ((cur[l] || {})[`flow_launched.${c}`] || 0), 0)) }, autopay: { on: sum(cur, "autopay_on"), off: sum(cur, "autopay_off") },
    errors, errorSeries: labels.map(l => EVENTS.error.reduce((t, k) => t + ((cur[l] || {})[`error.${k}`] || 0), 0)),
    list: biz.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0)).slice(0, 100).map(b => ({ email: b.email || "", workspace: b.workspace || "", joinedAt: b.joinedAt, lastSeen: b.lastSeen,
      sent: CHANNELS.filter(c => c !== "ai").reduce((t, c) => t + ((b.totals || {})[`message_sent.${c}`] || 0), 0), botReplies: (b.totals || {})["bot_reply.ai"] || 0,
      errors: EVENTS.error.reduce((t, k) => t + ((b.totals || {})[`error.${k}`] || 0), 0) })),
  };
}

/* ---------- http ---------- */
export function handler(store, env, fetcher = fetch) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const send = (res, status, body, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
  const read = req => new Promise((ok, no) => { let b = ""; req.on("data", c => { b += c; if (b.length > 20000) { no(new HttpError(413, "Too large")); req.destroy(); } }); req.on("end", () => ok(b)); });
  return async (req, res) => {
    const origin = req.headers.origin || "", url = new URL(req.url, "http://x");
    const cors = allowed.includes(origin) ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS", vary: "origin" } : {};
    try {
      if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
      const auth = () => verifyIdToken((req.headers.authorization || "").replace(/^Bearer\s+/i, ""), env.FIREBASE_PROJECT_ID, fetcher);

      if (req.method === "POST" && url.pathname === "/v1/events") {
        const body = JSON.parse(await read(req) || "{}"); const c = counters(body.events);
        let uid, profile = {};
        if (req.headers.authorization) { const u = await auth(); uid = u.uid; profile = { email: u.email, ...(typeof body.workspace === "string" ? { workspace: body.workspace.slice(0, 60) } : {}) }; }
        else {
          // Chatbot widgets on business websites can only report chatbot counts, for a business id they name.
          if (Object.keys(c).some(k => !/^(bot_reply|lead_captured)\.ai$/.test(k))) throw new HttpError(401, "Sign in again");
          if (!/^[\w-]{6,128}$/.test(body.business || "")) throw new HttpError(400, "Missing business");
          if (limited(req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress)) throw new HttpError(429, "Slow down");
          uid = body.business;
        }
        await store.add(dayKey(Date.now()), c, uid, profile);
        return send(res, 200, { ok: true }, cors);
      }

      if (req.method === "GET" && url.pathname === "/v1/admin/metrics") {
        const u = await auth(); if (u.email !== String(env.ADMIN_EMAIL || "").toLowerCase()) throw new HttpError(403, "Admins only");
        const days = [7, 30, 90].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 30;
        return send(res, 200, await metrics(store, days), { ...cors, "cache-control": "no-store" });
      }

      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
        return res.end(await readFile(new URL("./public/index.html", import.meta.url)));
      }
      if (req.method === "GET" && url.pathname === "/healthz") return send(res, 200, { ok: true });
      throw new HttpError(404, "Not found");
    } catch (e) {
      send(res, e instanceof HttpError ? e.status : e instanceof SyntaxError ? 400 : 500, { error: e instanceof HttpError ? e.message : e instanceof SyntaxError ? "Bad JSON" : "Something went wrong" }, cors);
    }
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const store = process.env.MEMORY_STORE ? memoryStore() : await firestoreStore();
  http.createServer(handler(store, process.env)).listen(Number(process.env.PORT) || 8080, () => console.log("Faheen admin listening"));
}
