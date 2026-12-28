// WhatsApp for a Faheen business, through Meta's Embedded Signup (server: server/whatsapp.js).
// The business clicks Connect, signs in on Meta's own window and picks its business and number. Faheen's server swaps
// Meta's one-time code for that business's token. Until Faheen's Meta app is approved (META_APP_ID / WA_CONFIG_ID empty
// or no BILLING_API), the same states are simulated in this browser so the portal can be tried end to end.

const S = () => window.FaheenStore;
const API = () => (S().billingApi || "").replace(/\/$/, "");
export const live = () => Boolean(S().billingApi && S().metaAppId && S().waConfigId);
const GRAPH = "v23.0";

// Where Faheen's own Meta app stands. Updated as Meta replies; shown on the WhatsApp page.
export const META_STEPS = [
  { id: "app", title: "Faheen's Meta app", text: "A Business app on developers.facebook.com with the WhatsApp product added.", done: false },
  { id: "verify", title: "Business verification", text: "Meta checks the business behind Faheen. Usually 2 to 10 working days.", done: false },
  { id: "access", title: "Advanced access", text: "App review for whatsapp_business_management and whatsapp_business_messaging. Usually 3 to 14 days.", done: false },
  { id: "tech", title: "Tech Provider", text: "Lets Faheen onboard other businesses through Embedded Signup.", done: false },
  { id: "config", title: "Embedded Signup switched on", text: "The configuration id and webhook are added to Faheen.", done: false },
];

async function token() {
  const { auth } = await (await import("./portal-auth.js")).connectAuth();
  if (!auth.currentUser) await new Promise(r => { const off = auth.onAuthStateChanged(() => { off(); r(); }); });
  if (!auth.currentUser) throw new Error("Sign in again to manage WhatsApp.");
  return auth.currentUser.getIdToken();
}
async function api(path, body) {
  const res = await fetch(API() + path, { method: body ? "POST" : "GET", headers: { authorization: "Bearer " + await token(), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Faheen's server didn't answer. Try again.");
  return data;
}

// Test mode: same shape the server returns
const empty = { connected: false, state: "not-connected" };
let mem = null; // guests (read-only demo) keep changes in memory only
const local = () => mem || S().get("whatsapp", empty);
const keep = v => { mem = v; S().set("whatsapp", v); return v; };
const mask = n => { const d = String(n).replace(/\D/g, ""); return "+" + d.slice(0, 2) + " ••••• " + d.slice(-4); };

export async function status() {
  if (S().guest) return mem ? { ...mem, test: true } : keep({ connected: true, state: "connected", number: "+91 98765 43210", name: "Desnio Sense", quality: "GREEN", test: true,
    counts: { sent: 1284, delivered: 1251, read: 1032, failed: 9, received: 214 },
    recent: [{ kind: "reply", from: "+91 ••••• 5678", status: "received", at: Date.now() - 6e5 }, { kind: "test", to: "+91 ••••• 3210", template: "hello_world", status: "read", at: Date.now() - 36e5 }] });
  return live() ? api("/v1/whatsapp/status") : { ...local(), test: true };
}

function sdk() {
  if (window.FB) return Promise.resolve(window.FB);
  return new Promise((ok, no) => {
    window.fbAsyncInit = () => { FB.init({ appId: S().metaAppId, autoLogAppEvents: true, xfbml: false, version: GRAPH }); ok(FB); };
    const s = document.createElement("script"); s.src = "https://connect.facebook.net/en_US/sdk.js"; s.async = true; s.crossOrigin = "anonymous";
    s.onerror = () => no(new Error("Meta's sign-in couldn't load. Check your connection or ad blocker.")); document.head.append(s);
  });
}

// Opens Meta's Embedded Signup window. Resolves with the connected status.
export async function connect() {
  if (!live()) {
    await new Promise(r => setTimeout(r, 900));
    return { ...keep({ connected: true, state: "connected", number: "+91 98765 43210", name: S().get("workspace", {}).name || "Your business", quality: "GREEN", connectedAt: Date.now(),
      counts: { sent: 0, delivered: 0, read: 0, failed: 0, received: 0 }, recent: [] }), test: true };
  }
  const FB = await sdk();
  let session = null;
  const onMsg = e => {
    if (!/(^|\.)facebook\.com$/.test(new URL(e.origin).hostname)) return;
    try { const d = JSON.parse(e.data); if (d.type === "WA_EMBEDDED_SIGNUP") session = d; } catch {}
  };
  window.addEventListener("message", onMsg);
  try {
    const code = await new Promise((ok, no) => FB.login(r => r.authResponse?.code ? ok(r.authResponse.code) : no(new Error("You closed Meta's window before finishing.")),
      { config_id: S().waConfigId, response_type: "code", override_default_response_type: true, extras: { setup: {}, sessionInfoVersion: "3" } }));
    for (let i = 0; i < 20 && !session; i++) await new Promise(r => setTimeout(r, 150));
    if (!session || session.event !== "FINISH") throw new Error(session?.event === "CANCEL" ? "Setup was cancelled on Meta's side at: " + (session.data?.current_step || "an early step") + "." : "Meta didn't say which business and number you picked. Try again.");
    return await api("/v1/whatsapp/connect", { code, wabaId: session.data.waba_id, phoneNumberId: session.data.phone_number_id });
  } finally { window.removeEventListener("message", onMsg); }
}

export async function sendTest(to) {
  const num = String(to || "").replace(/\D/g, "");
  if (num.length < 10 || num.length > 15) throw new Error("Enter the number with its country code, like 91 98765 43210.");
  if (live()) return api("/v1/whatsapp/test", { to: num });
  const a = local(); if (!a.connected) throw new Error("Connect WhatsApp first.");
  a.counts.sent++; a.recent.unshift({ kind: "test", to: mask(num), template: "hello_world", status: "sent", at: Date.now() }); a.recent = a.recent.slice(0, 20);
  return { ...keep(a), test: true };
}

export async function disconnect() {
  if (live()) return api("/v1/whatsapp/disconnect", {});
  return { ...keep(empty), test: true };
}
