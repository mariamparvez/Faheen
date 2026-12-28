// WhatsApp for a Faheen business (server: server/whatsapp.js).
// Main way: "Continue with Facebook". Facebook opens its own window; the business logs in, picks its business and
// WhatsApp number and taps Allow. Facebook hands Faheen a one-time code and Faheen's server does the rest: gets the
// token, links the account, registers the number, then waits for Meta to switch the number on. That number becomes
// the business's master number. Backup way: paste a system-user token and the number.
// The token way is live once WA_API is set; "Continue with Facebook" waits for Faheen's Meta app (META_APP_ID, WA_CONFIG_ID).
// Guests (interview view) and anything not live run as a labelled preview.
const S = () => window.FaheenStore;
const API = () => (S().waApi || "").replace(/\/$/, "");
export const live = () => Boolean(S().waApi) && !S().guest;
export const facebookLive = () => live() && Boolean(S().metaAppId && S().waConfigId);

// Where Faheen's own Meta app stands (admin only). Needed later for one-click Embedded Signup.
export const META_STEPS = [
  { id: "app", title: "Faheen's Meta app", text: "A Business app on developers.facebook.com with the WhatsApp product added.", done: false },
  { id: "verify", title: "Business verification", text: "Meta checks the business behind Faheen. Usually 2 to 10 working days.", done: false },
  { id: "access", title: "Advanced access", text: "App review for whatsapp_business_management and whatsapp_business_messaging. Usually 3 to 14 days.", done: false },
  { id: "tech", title: "Tech Provider", text: "Lets Faheen onboard businesses in one click through Embedded Signup.", done: false },
];

export const TOKEN_RE = /^EAA[A-Za-z0-9]{40,}$/;

async function idToken() {
  const { auth } = await (await import("./portal-auth.js")).connectAuth();
  if (!auth.currentUser) await new Promise(r => { const off = auth.onAuthStateChanged(() => { off(); r(); }); });
  if (!auth.currentUser) throw new Error("Sign in again to manage WhatsApp.");
  return auth.currentUser.getIdToken();
}
async function api(path, body) {
  const res = await fetch(API() + path, { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + await idToken(), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Faheen's server didn't answer. Try again.");
  return data;
}

// Preview (no server yet): same shape the server returns. Guests keep it in memory only.
const empty = { connected: false, state: "not-connected" };
let mem = null;
const local = () => mem || S().get("whatsapp", empty);
const keep = v => { mem = v; S().set("whatsapp", v); return v; };
const mask = n => { const d = String(n).replace(/\D/g, ""); return "+" + d.slice(0, 2) + " ••••• " + d.slice(-4); };
const pretty = d => "+" + d.slice(0, d.length - 10) + " " + d.slice(-10, -5) + " " + d.slice(-5);
const STEP_MS = 4000; // preview only: one Meta check completes every few seconds

function previewTick(a) {
  if (a.state !== "waiting") return a;
  const n = Math.floor((Date.now() - a.since) / STEP_MS);
  a.checks = { token: true, found: true, verified: n >= 1, name: n >= 2, live: n >= 3 };
  if (n >= 3) { a.state = "connected"; a.connected = true; a.connectedAt = Date.now(); a.quality = "GREEN"; }
  return keep(a);
}

export async function status() {
  if (live()) return api("/v1/whatsapp/status");
  return { ...previewTick(local()), preview: true };
}

function sdk() {
  if (window.FB) return Promise.resolve(window.FB);
  return new Promise((ok, no) => {
    window.fbAsyncInit = () => { FB.init({ appId: S().metaAppId, autoLogAppEvents: true, xfbml: false, version: "v23.0" }); ok(FB); };
    const s = document.createElement("script"); s.src = "https://connect.facebook.net/en_US/sdk.js"; s.async = true; s.crossOrigin = "anonymous";
    s.onerror = () => no(new Error("Facebook's window couldn't load. Check your connection or ad blocker.")); document.head.append(s);
  });
}
// Real Facebook window. Resolves with the server's status for the new number.
export async function connectFacebook() {
  const FB = await sdk();
  let session = null;
  const onMsg = e => { try { if (!/(^|\.)facebook\.com$/.test(new URL(e.origin).hostname)) return; const d = JSON.parse(e.data); if (d.type === "WA_EMBEDDED_SIGNUP") session = d; } catch {} };
  window.addEventListener("message", onMsg);
  try {
    const code = await new Promise((ok, no) => FB.login(r => r.authResponse?.code ? ok(r.authResponse.code) : no(new Error("You closed Facebook's window before tapping Allow.")),
      { config_id: S().waConfigId, response_type: "code", override_default_response_type: true, extras: { setup: {}, sessionInfoVersion: "3" } }));
    for (let i = 0; i < 20 && !session; i++) await new Promise(r => setTimeout(r, 150));
    if (!session || session.event !== "FINISH") throw new Error("Facebook didn't say which number you picked. Try again.");
    return await api("/v1/whatsapp/connect", { code, wabaId: session.data.waba_id, phoneNumberId: session.data.phone_number_id });
  } finally { window.removeEventListener("message", onMsg); }
}
// Preview of the same thing: the page shows a stand-in for Facebook's window, where the business's own number is picked.
export async function previewFacebook(number, business) {
  const num = String(number || "").replace(/\D/g, "");
  await new Promise(r => setTimeout(r, 900));
  return { ...keep({ connected: false, state: "waiting", via: "facebook", number: pretty(num), name: business || "Your business", since: Date.now(),
    checks: { token: true, found: true, verified: false, name: false, live: false }, counts: { sent: 0, delivered: 0, read: 0, failed: 0, received: 0 }, recent: [] }), preview: true };
}

export async function connectToken(token, number) {
  const t = String(token || "").trim(), num = String(number || "").replace(/\D/g, "");
  if (!TOKEN_RE.test(t)) throw new Error("That isn't a Meta access token. It starts with EAA and has no spaces.");
  if (live()) return api("/v1/whatsapp/token", { token: t, number: num });
  await new Promise(r => setTimeout(r, 900));
  const ws = S().get("workspace", {});
  return { ...keep({ connected: false, state: "waiting", via: "token", number: pretty(num), name: ws.name || "Your business", since: Date.now(),
    checks: { token: true, found: true, verified: false, name: false, live: false }, counts: { sent: 0, delivered: 0, read: 0, failed: 0, received: 0 }, recent: [] }), preview: true };
}

export async function sendTest(to) {
  const num = String(to || "").replace(/\D/g, "");
  if (num.length < 10 || num.length > 15) throw new Error("Enter the number with its country code.");
  if (live()) return api("/v1/whatsapp/test", { to: num });
  const a = local(); if (!a.connected) throw new Error("Your number isn't switched on yet.");
  a.counts.sent++; a.recent.unshift({ kind: "test", to: mask(num), template: "hello_world", status: "sent", at: Date.now() }); a.recent = a.recent.slice(0, 20);
  return { ...keep(a), preview: true };
}

export async function disconnect() {
  if (live()) return api("/v1/whatsapp/disconnect", {});
  return { ...keep(empty), preview: true };
}
