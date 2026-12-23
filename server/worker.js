// Faheen billing server (Cloudflare Worker).
// The chatbot costs ₹150 a month after a 7-day free trial. Businesses approve a UPI AutoPay or card
// mandate through Razorpay Subscriptions during the trial; nothing is charged until the trial ends.
// AI usage is not billed here: each business pays Google directly with its own Gemini key.
//
// Routes (all JSON):
//   GET  /v1/status            signed-in business: plan, trial end, subscription state
//   POST /v1/subscription      signed-in business: create (or reuse) the Razorpay subscription to authorise
//   POST /v1/cancel            signed-in business: stop at the end of the paid month
//   POST /v1/webhook           Razorpay → server, signed with the webhook secret
//   GET  /v1/bot/:uid          public: is this business's chatbot switched on?
//   GET  /v1/admin/summary     admin only: businesses by state and monthly revenue
//
// Secrets (wrangler secret put …): RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
// Vars (wrangler.toml): RAZORPAY_PLAN_ID, FIREBASE_PROJECT_ID, ADMIN_EMAIL, ALLOWED_ORIGINS
// KV binding: SUBS

export const PRICE = 150;              // rupees a month
export const TRIAL_DAYS = 7;
const DAY = 86400000;
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

/* ---------- helpers ---------- */
const enc = new TextEncoder();
const b64url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

function cors(req, env) {
  const origin = req.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  return allowed.includes(origin)
    ? { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS", vary: "origin" }
    : {};
}

/* ---------- Firebase ID token (Google sign-in) ---------- */
let jwksCache = { at: 0, keys: [] };
async function jwks(fetcher) {
  if (Date.now() - jwksCache.at < 3600000 && jwksCache.keys.length) return jwksCache.keys;
  const res = await fetcher(JWKS_URL); if (!res.ok) throw new HttpError(503, "Sign-in keys unavailable");
  jwksCache = { at: Date.now(), keys: (await res.json()).keys || [] };
  return jwksCache.keys;
}
export function resetKeyCache() { jwksCache = { at: 0, keys: [] }; }

export async function verifyIdToken(token, projectId, fetcher = fetch) {
  const parts = (token || "").split("."); if (parts.length !== 3) throw new HttpError(401, "Sign in again");
  const head = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  if (head.alg !== "RS256") throw new HttpError(401, "Sign in again");
  const jwk = (await jwks(fetcher)).find(k => k.kid === head.kid); if (!jwk) throw new HttpError(401, "Sign in again");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  const now = Math.floor(Date.now() / 1000);
  if (!ok || claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}` || !claims.sub
    || claims.exp <= now || claims.iat > now + 60 || claims.firebase?.sign_in_provider !== "google.com" || !claims.email_verified)
    throw new HttpError(401, "Sign in again");
  return { uid: claims.sub, email: String(claims.email || "").toLowerCase(), name: claims.name || "" };
}

/* ---------- Razorpay ---------- */
async function razorpay(env, path, body, fetcher) {
  const res = await fetcher("https://api.razorpay.com/v1" + path, {
    method: body ? "POST" : "GET",
    headers: { authorization: "Basic " + btoa(env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET), "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, data?.error?.description || "Razorpay request failed");
  return data;
}

export async function verifyWebhook(raw, signature, secret) {
  if (!signature || !secret) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, enc.encode(raw)));
  if (expected.length !== signature.length) return false;
  let diff = 0; for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

/* ---------- account state ---------- */
const keyOf = uid => "acct:" + uid;
async function load(env, uid) { return JSON.parse(await env.SUBS.get(keyOf(uid)) || "null"); }
async function save(env, acct) { acct.updatedAt = Date.now(); await env.SUBS.put(keyOf(acct.uid), JSON.stringify(acct)); return acct; }

// The chatbot answers during the trial, and afterwards while the subscription is paid up.
// "authenticated" = mandate approved, first debit scheduled for the trial's end; Razorpay retries a
// failed debit for a few days ("pending"), so the bot stays on until it is "halted" or "cancelled".
export function view(acct, now = Date.now()) {
  const inTrial = now < acct.trialEndsAt;
  const paid = ["active", "authenticated", "pending"].includes(acct.status) && (!acct.paidUntil || now < acct.paidUntil + 3 * DAY || acct.status === "authenticated");
  const cancelledButPaid = acct.status === "cancelled" && acct.paidUntil && now < acct.paidUntil;
  const state = inTrial ? (acct.status === "authenticated" ? "trial-autopay" : "trial")
    : paid ? (acct.status === "pending" ? "payment-retrying" : "active")
    : cancelledButPaid ? "cancelling" : acct.status === "halted" ? "payment-failed" : "ended";
  return { plan: "AI chatbot", price: PRICE, currency: "INR", trialDays: TRIAL_DAYS, trialEndsAt: acct.trialEndsAt,
    paidUntil: acct.paidUntil || null, autopay: ["authenticated", "active", "pending"].includes(acct.status),
    state, botActive: inTrial || paid || !!cancelledButPaid };
}

async function account(env, user) {
  let acct = await load(env, user.uid);
  if (!acct) acct = await save(env, { uid: user.uid, email: user.email, name: user.name, createdAt: Date.now(), trialEndsAt: Date.now() + TRIAL_DAYS * DAY, status: "none" });
  return acct;
}

/* ---------- routes ---------- */
async function route(req, env, fetcher) {
  const url = new URL(req.url), path = url.pathname.replace(/\/+$/, "");
  const auth = async () => verifyIdToken((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""), env.FIREBASE_PROJECT_ID, fetcher);

  if (req.method === "GET" && path === "/v1/status") {
    const acct = await account(env, await auth());
    return json({ ...view(acct), keyId: env.RAZORPAY_KEY_ID, subscriptionId: acct.subscriptionId || null });
  }

  if (req.method === "POST" && path === "/v1/subscription") {
    const user = await auth(); const acct = await account(env, user);
    if (acct.subscriptionId && !["cancelled", "completed", "expired", "halted"].includes(acct.status))
      return json({ subscriptionId: acct.subscriptionId, keyId: env.RAZORPAY_KEY_ID });
    // First debit at the end of the trial (or now, if the trial is already over). Razorpay needs start_at in the future.
    const startAt = Math.max(acct.trialEndsAt, Date.now() + 5 * 60000);
    const sub = await razorpay(env, "/subscriptions", {
      plan_id: env.RAZORPAY_PLAN_ID, total_count: 120, quantity: 1, customer_notify: 1,
      start_at: Math.floor(startAt / 1000), notes: { uid: user.uid, email: user.email },
    }, fetcher);
    acct.subscriptionId = sub.id; acct.status = sub.status || "created"; await save(env, acct);
    return json({ subscriptionId: sub.id, keyId: env.RAZORPAY_KEY_ID });
  }

  if (req.method === "POST" && path === "/v1/cancel") {
    const acct = await account(env, await auth());
    if (!acct.subscriptionId) throw new HttpError(400, "There is no AutoPay to stop.");
    const sub = await razorpay(env, `/subscriptions/${acct.subscriptionId}/cancel`, { cancel_at_cycle_end: acct.status === "active" ? 1 : 0 }, fetcher);
    acct.status = sub.status === "active" ? "active" : "cancelled"; acct.cancelRequested = true; await save(env, acct);
    return json(view(acct));
  }

  if (req.method === "POST" && path === "/v1/webhook") {
    const raw = await req.text();
    if (!await verifyWebhook(raw, req.headers.get("x-razorpay-signature"), env.RAZORPAY_WEBHOOK_SECRET)) throw new HttpError(401, "Bad signature");
    const evt = JSON.parse(raw), sub = evt?.payload?.subscription?.entity;
    const uid = sub?.notes?.uid; if (!sub || !uid) return json({ ok: true, ignored: true });
    const acct = await load(env, uid); if (!acct || acct.subscriptionId !== sub.id) return json({ ok: true, ignored: true });
    const map = { "subscription.authenticated": "authenticated", "subscription.activated": "active", "subscription.charged": "active",
      "subscription.pending": "pending", "subscription.halted": "halted", "subscription.cancelled": "cancelled", "subscription.completed": "completed" };
    if (map[evt.event]) acct.status = map[evt.event];
    if (sub.current_end) acct.paidUntil = sub.current_end * 1000;
    if (evt.event === "subscription.charged") acct.lastChargeAt = Date.now();
    await save(env, acct);
    return json({ ok: true });
  }

  const bot = path.match(/^\/v1\/bot\/([\w-]{6,128})$/);
  if (req.method === "GET" && bot) {
    const acct = await load(env, bot[1]);
    return json({ active: acct ? view(acct).botActive : false }, 200, { "cache-control": "public, max-age=300" });
  }

  if (req.method === "GET" && path === "/v1/admin/summary") {
    const user = await auth(); if (user.email !== String(env.ADMIN_EMAIL || "").toLowerCase()) throw new HttpError(403, "Admins only");
    const counts = {}; let cursor;
    do {
      const page = await env.SUBS.list({ prefix: "acct:", cursor });
      for (const k of page.keys) { const a = JSON.parse(await env.SUBS.get(k.name) || "null"); if (a) { const s = view(a).state; counts[s] = (counts[s] || 0) + 1; } }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    const paying = (counts.active || 0) + (counts["payment-retrying"] || 0) + (counts.cancelling || 0);
    return json({ businesses: Object.values(counts).reduce((t, n) => t + n, 0), byState: counts, paying, monthlyRevenue: paying * PRICE, currency: "INR" });
  }

  throw new HttpError(404, "Not found");
}

export default {
  async fetch(req, env, ctx, fetcher = fetch) {
    const h = cors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    try { const res = await route(req, env, fetcher); Object.entries(h).forEach(([k, v]) => res.headers.set(k, v)); return res; }
    catch (e) { return json({ error: e instanceof HttpError ? e.message : "Something went wrong" }, e instanceof HttpError ? e.status : 500, h); }
  },
};
