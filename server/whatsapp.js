// WhatsApp for every Faheen business, through Meta's Embedded Signup.
// Faheen owns one Meta app (registered as a Tech Provider). A business clicks "Connect WhatsApp", signs in on
// Meta's own window and picks its business and number; Meta returns a one-time code that this server swaps
// for that business's token. The business never creates an app, copies a token or sets up a webhook.
//
// Stored per business (Workers KV, token encrypted with AES-GCM): token, WhatsApp Business account id, phone
// number id, display number and name, and counts of sent / delivered / read / failed / replies. Message text
// and customer replies are NOT stored here.
//
// Routes (mounted by worker.js):
//   POST /v1/whatsapp/connect     { code, wabaId, phoneNumberId }   signed-in business
//   GET  /v1/whatsapp/status                                         signed-in business
//   POST /v1/whatsapp/test        { to, template?, language? }       signed-in business
//   POST /v1/whatsapp/disconnect                                     signed-in business
//   GET  /v1/whatsapp/webhook     Meta's verification handshake
//   POST /v1/whatsapp/webhook     Meta → server: delivery statuses and incoming messages (signed)
//
// Vars: META_APP_ID, GRAPH_VERSION (e.g. "v23.0")
// Secrets: META_APP_SECRET, WA_VERIFY_TOKEN, WA_ENC_KEY (32 random bytes, base64)
import { HttpError } from "./firebase-token.js";

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const key = env => crypto.subtle.importKey("raw", unb64(env.WA_ENC_KEY), "AES-GCM", false, ["encrypt", "decrypt"]);
export async function seal(env, text) { const iv = crypto.getRandomValues(new Uint8Array(12)); return b64(iv) + "." + b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(env), enc.encode(text))); }
export async function open(env, box) { const [iv, ct] = box.split("."); return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await key(env), unb64(ct))); }
export const mask = n => { const d = String(n || "").replace(/\D/g, ""); return d.length > 4 ? "+" + d.slice(0, 2) + " ••••• " + d.slice(-4) : d; };

async function graph(env, path, { token, method = "GET", body, query } = {}, fetcher) {
  const url = new URL(`https://graph.facebook.com/${env.GRAPH_VERSION || "v23.0"}/${path}`);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, v);
  const res = await fetcher(url.toString(), { method, headers: { ...(token ? { authorization: "Bearer " + token } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) { const e = new HttpError(res.status >= 500 ? 502 : 400, data?.error?.error_user_msg || data?.error?.message || "Meta said no to that request."); e.meta = data.error || {}; throw e; }
  return data;
}

const K = uid => "wa:" + uid, P = pnid => "wa-phone:" + pnid;
const load = async (env, uid) => JSON.parse(await env.SUBS.get(K(uid)) || "null");
const save = async (env, a) => { a.updatedAt = Date.now(); await env.SUBS.put(K(a.uid), JSON.stringify(a)); return a; };
export function view(a) {
  if (!a) return { connected: false, state: "not-connected" };
  return { connected: a.state === "connected", state: a.state, number: a.display, name: a.name, quality: a.quality || null, wabaId: a.wabaId, phoneNumberId: a.phoneNumberId,
    connectedAt: a.connectedAt, counts: a.counts, recent: a.recent.slice(0, 20), problem: a.problem || null };
}
// Meta error codes that mean the business must reconnect (expired or removed permission)
const reconnect = e => [190, 200, 10].includes(e?.meta?.code) || /permission|token/i.test(e?.meta?.type || "");

export async function route(req, env, path, auth, fetcher) {
  if (!path.startsWith("/v1/whatsapp/")) return null;
  const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json" } });

  if (path === "/v1/whatsapp/webhook" && req.method === "GET") {
    const u = new URL(req.url);
    if (u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === env.WA_VERIFY_TOKEN) return new Response(u.searchParams.get("hub.challenge") || "", { status: 200 });
    throw new HttpError(403, "Verification failed");
  }

  if (path === "/v1/whatsapp/webhook" && req.method === "POST") {
    const raw = await req.text(), sig = (req.headers.get("x-hub-signature-256") || "").replace(/^sha256=/, "");
    const k = await crypto.subtle.importKey("raw", enc.encode(env.META_APP_SECRET || ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const want = hex(await crypto.subtle.sign("HMAC", k, enc.encode(raw)));
    let diff = want.length ^ sig.length; for (let i = 0; i < Math.min(want.length, sig.length); i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
    if (!sig || diff) throw new HttpError(401, "Bad signature");
    const body = JSON.parse(raw);
    for (const entry of body.entry || []) for (const ch of entry.changes || []) {
      const v = ch.value || {}, pnid = v.metadata?.phone_number_id; if (!pnid) continue;
      const uid = await env.SUBS.get(P(pnid)); if (!uid) continue;
      const a = await load(env, uid); if (!a) continue;
      for (const s of v.statuses || []) {
        if (["delivered", "read", "failed"].includes(s.status)) a.counts[s.status] = (a.counts[s.status] || 0) + 1;
        const item = a.recent.find(r => r.id === s.id);
        if (item) { item.status = s.status; item.at = Number(s.timestamp) * 1000 || Date.now(); if (s.status === "failed") item.reason = s.errors?.[0]?.title || "Not delivered"; }
      }
      for (const m of v.messages || []) { a.counts.received = (a.counts.received || 0) + 1; a.recent.unshift({ id: m.id, kind: "reply", from: mask(m.from), status: "received", at: Number(m.timestamp) * 1000 || Date.now() }); }
      a.recent = a.recent.slice(0, 50); await save(env, a);
    }
    return json({ ok: true });
  }

  const user = await auth();

  if (path === "/v1/whatsapp/connect" && req.method === "POST") {
    const { code, wabaId, phoneNumberId } = await req.json().catch(() => ({}));
    if (!code || !/^\d{5,25}$/.test(wabaId || "") || !/^\d{5,25}$/.test(phoneNumberId || "")) throw new HttpError(400, "Meta didn't send back a business and number. Try connecting again.");
    const { access_token } = await graph(env, "oauth/access_token", { query: { client_id: env.META_APP_ID, client_secret: env.META_APP_SECRET, code } }, fetcher);
    await graph(env, `${wabaId}/subscribed_apps`, { token: access_token, method: "POST" }, fetcher);
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000);
    try { await graph(env, `${phoneNumberId}/register`, { token: access_token, method: "POST", body: { messaging_product: "whatsapp", pin } }, fetcher); }
    catch (e) { if (!/already registered/i.test(e.message)) throw e; }
    const info = await graph(env, phoneNumberId, { token: access_token, query: { fields: "display_phone_number,verified_name,quality_rating" } }, fetcher);
    const old = await load(env, user.uid);
    if (old && old.phoneNumberId !== phoneNumberId) await env.SUBS.delete(P(old.phoneNumberId));
    const a = await save(env, { uid: user.uid, token: await seal(env, access_token), pin: await seal(env, pin), wabaId, phoneNumberId, display: info.display_phone_number, name: info.verified_name,
      quality: info.quality_rating, state: "connected", connectedAt: Date.now(), counts: old?.counts || { sent: 0, delivered: 0, read: 0, failed: 0, received: 0 }, recent: old?.recent || [] });
    await env.SUBS.put(P(phoneNumberId), user.uid);
    return json(view(a));
  }

  const a = await load(env, user.uid);
  if (path === "/v1/whatsapp/status" && req.method === "GET") return json(view(a));
  if (!a) throw new HttpError(400, "Connect WhatsApp first.");

  if (path === "/v1/whatsapp/test" && req.method === "POST") {
    const { to, template = "hello_world", language = "en_US" } = await req.json().catch(() => ({}));
    const num = String(to || "").replace(/\D/g, "");
    if (num.length < 10 || num.length > 15) throw new HttpError(400, "Enter the number with its country code, like 91 98765 43210.");
    if (!/^[a-z0-9_]{1,512}$/.test(template)) throw new HttpError(400, "Pick an approved template.");
    try {
      const r = await graph(env, `${a.phoneNumberId}/messages`, { token: await open(env, a.token), method: "POST", body: { messaging_product: "whatsapp", to: num, type: "template", template: { name: template, language: { code: language } } } }, fetcher);
      a.counts.sent++; a.recent.unshift({ id: r.messages?.[0]?.id, kind: "test", to: mask(num), template, status: "sent", at: Date.now() }); a.recent = a.recent.slice(0, 50);
      if (a.state !== "connected") { a.state = "connected"; a.problem = null; }
      await save(env, a); return json(view(a));
    } catch (e) {
      if (reconnect(e)) { a.state = "needs-attention"; a.problem = "Meta's permission has expired or was removed. Reconnect to keep sending."; await save(env, a); }
      throw e;
    }
  }

  if (path === "/v1/whatsapp/disconnect" && req.method === "POST") {
    try { await graph(env, `${a.wabaId}/subscribed_apps`, { token: await open(env, a.token), method: "DELETE" }, fetcher); } catch {}
    await env.SUBS.delete(P(a.phoneNumberId)); await env.SUBS.delete(K(user.uid));
    return json(view(null));
  }
  throw new HttpError(404, "Not found");
}
