// node server/test-whatsapp.mjs — WhatsApp Embedded Signup routes against a fake Meta Graph API.
import assert from "node:assert/strict";
import worker from "./worker.js";
import { resetKeyCache } from "./firebase-token.js";
import { seal, open, mask } from "./whatsapp.js";

const PID = "faheen-test";
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1", alg: "RS256" };
const b64u = b => Buffer.from(b).toString("base64url");
async function token(over = {}) {
  const now = Math.floor(Date.now() / 1000);
  const c = { aud: PID, iss: `https://securetoken.google.com/${PID}`, sub: "bizUid0001", email: "shop@example.com", email_verified: true, iat: now, exp: now + 3600, firebase: { sign_in_provider: "google.com" }, ...over };
  const h = b64u(JSON.stringify({ alg: "RS256", kid: "k1" })), p = b64u(JSON.stringify(c));
  return `${h}.${p}.${b64u(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(h + "." + p)))}`;
}
const store = new Map();
const KV = { get: async k => store.get(k) ?? null, put: async (k, v) => void store.set(k, v), delete: async k => void store.delete(k), list: async ({ prefix }) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
const env = { SUBS: KV, FIREBASE_PROJECT_ID: PID, META_APP_ID: "111", META_APP_SECRET: "appsecret", WA_VERIFY_TOKEN: "verify-me", WA_ENC_KEY: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64"), GRAPH_VERSION: "v23.0", ALLOWED_ORIGINS: "https://mariamparvez.github.io" };
const calls = []; let expired = false;
const GOOD = "EAA" + "x".repeat(60), SYSU = "EAA" + "s".repeat(60), NOSCOPE = "EAA" + "y".repeat(60);
let meta = { code_verification_status: "VERIFIED", name_status: "PENDING_REVIEW", status: "PENDING", quality_rating: "UNKNOWN" };
const fetcher = async (url, init = {}) => {
  if (url.includes("googleapis.com")) return new Response(JSON.stringify({ keys: [jwk] }));
  const u = new URL(url); calls.push({ path: u.pathname, method: init.method || "GET", q: Object.fromEntries(u.searchParams), body: init.body && JSON.parse(init.body), auth: init.headers?.authorization });
  const p = u.pathname.replace("/v23.0/", "");
  if (p === "oauth/access_token") return u.searchParams.get("code") === "good" ? new Response(JSON.stringify({ access_token: "BIZ_TOKEN" })) : new Response(JSON.stringify({ error: { message: "Invalid code" } }), { status: 400 });
  if (p.endsWith("/subscribed_apps")) return new Response(JSON.stringify({ success: true }));
  if (p.endsWith("/register")) return new Response(JSON.stringify({ success: true }));
  if (p === "debug_token") { const t = u.searchParams.get("input_token");
    if (t === GOOD) return new Response(JSON.stringify({ data: { is_valid: true, scopes: ["whatsapp_business_messaging", "whatsapp_business_management"], granular_scopes: [{ scope: "whatsapp_business_management", target_ids: ["4440009"] }] } }));
    if (t === SYSU) return new Response(JSON.stringify({ data: { is_valid: true, scopes: ["whatsapp_business_messaging", "whatsapp_business_management"], granular_scopes: [{ scope: "whatsapp_business_management" }] } }));
    if (t === NOSCOPE) return new Response(JSON.stringify({ data: { is_valid: true, scopes: ["whatsapp_business_messaging"] } }));
    return new Response(JSON.stringify({ data: { is_valid: false } })); }
  if (p === "me/businesses") return new Response(JSON.stringify({ error: { message: "Missing business_management", code: 200 } }), { status: 403 });
  if (p === "777/owned_whatsapp_business_accounts") return new Response(JSON.stringify({ data: [{ id: "4440009" }] }));
  if (p === "777/client_whatsapp_business_accounts") return new Response(JSON.stringify({ data: [] }));
  if (p === "4440009/phone_numbers") return new Response(JSON.stringify({ data: [{ id: "5550009", display_phone_number: "+91 73584 00469", verified_name: "Desnio Sense", ...meta }] }));
  if (p === "5550009") return new Response(JSON.stringify({ id: "5550009", display_phone_number: "+91 73584 00469", verified_name: "Desnio Sense", ...meta }));
  if (p === "5550001" && expired) return new Response(JSON.stringify({ error: { message: "Session expired", code: 190 } }), { status: 401 });
  if (p === "5550001") return new Response(JSON.stringify({ display_phone_number: "+91 98765 43210", verified_name: "Desnio Sense", quality_rating: "GREEN", code_verification_status: "VERIFIED", name_status: "APPROVED", status: "CONNECTED" }));
  if (p.endsWith("/messages")) return expired ? new Response(JSON.stringify({ error: { message: "Session expired", code: 190, type: "OAuthException" } }), { status: 401 }) : new Response(JSON.stringify({ messages: [{ id: "wamid.1" }] }));
  return new Response("{}", { status: 404 });
};
const call = async (method, path, { tok, body, headers = {} } = {}) => {
  const res = await worker.fetch(new Request("https://api.faheen.test" + path, { method, body: typeof body === "string" ? body : body && JSON.stringify(body), headers: { origin: "https://mariamparvez.github.io", ...(tok ? { authorization: "Bearer " + tok } : {}), ...headers } }), env, {}, fetcher);
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {} return { status: res.status, body: json, text };
};
resetKeyCache();
const t = await token();

// encryption round-trip, masking
assert.equal(await open(env, await seal(env, "secret")), "secret");
assert.equal(mask("919876543210"), "+91 ••••• 3210");

// not connected
let r = await call("GET", "/v1/whatsapp/status", { tok: t }); assert.equal(r.body.state, "not-connected");
assert.equal((await call("GET", "/v1/whatsapp/status")).status, 401);
// bad input and bad code
assert.equal((await call("POST", "/v1/whatsapp/connect", { tok: t, body: { code: "good" } })).status, 400);
assert.equal((await call("POST", "/v1/whatsapp/connect", { tok: t, body: { code: "bad", wabaId: "4440001", phoneNumberId: "5550001" } })).status, 400);
// connect: code → token, subscribe app, register number, read number info
r = await call("POST", "/v1/whatsapp/connect", { tok: t, body: { code: "good", wabaId: "4440001", phoneNumberId: "5550001" } });
assert.equal(r.status, 200); assert.equal(r.body.connected, true); assert.equal(r.body.number, "+91 98765 43210"); assert.equal(r.body.name, "Desnio Sense");
const ex = calls.find(c => c.path.endsWith("oauth/access_token")); assert.equal(ex.q.client_id, "111"); assert.equal(ex.q.client_secret, "appsecret");
assert.ok(calls.some(c => c.path.endsWith("4440001/subscribed_apps") && c.method === "POST" && c.auth === "Bearer BIZ_TOKEN"));
const reg = calls.find(c => c.path.endsWith("/register")); assert.equal(reg.body.messaging_product, "whatsapp"); assert.match(reg.body.pin, /^\d{6}$/);
// token is stored encrypted, never returned
const stored = store.get("wa:bizUid0001"); assert.ok(!stored.includes("BIZ_TOKEN")); assert.ok(!JSON.stringify(r.body).includes("BIZ_TOKEN"));
assert.equal(store.get("wa-phone:5550001"), "bizUid0001");
// test send with hello_world
assert.equal((await call("POST", "/v1/whatsapp/test", { tok: t, body: { to: "12" } })).status, 400);
r = await call("POST", "/v1/whatsapp/test", { tok: t, body: { to: "+91 98765 43210" } });
assert.equal(r.status, 200); assert.equal(r.body.counts.sent, 1); assert.equal(r.body.recent[0].status, "sent"); assert.equal(r.body.recent[0].to, "+91 ••••• 3210");
const send = calls.find(c => c.path.endsWith("/messages")); assert.equal(send.body.template.name, "hello_world"); assert.equal(send.body.to, "919876543210");
// webhook: verification handshake
assert.equal((await call("GET", "/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42")).text, "42");
assert.equal((await call("GET", "/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42")).status, 403);
// webhook: signed statuses and a reply update counts; unsigned is rejected
const hook = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "5550001" },
  statuses: [{ id: "wamid.1", status: "delivered", timestamp: "1767000000" }, { id: "wamid.1", status: "read", timestamp: "1767000060" }],
  messages: [{ id: "wamid.in1", from: "919812345678", timestamp: "1767000100", type: "text", text: { body: "Is the cap in stock?" } }] } }] }] });
const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("appsecret"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
const sig = Buffer.from(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(hook))).toString("hex");
assert.equal((await call("POST", "/v1/whatsapp/webhook", { body: hook, headers: { "x-hub-signature-256": "sha256=deadbeef" } })).status, 401);
assert.equal((await call("POST", "/v1/whatsapp/webhook", { body: hook, headers: { "x-hub-signature-256": "sha256=" + sig } })).status, 200);
r = await call("GET", "/v1/whatsapp/status", { tok: t });
assert.equal(r.body.counts.delivered, 1); assert.equal(r.body.counts.read, 1); assert.equal(r.body.counts.received, 1);
assert.equal(r.body.recent.find(x => x.id === "wamid.1").status, "read");
assert.ok(!store.get("wa:bizUid0001").includes("Is the cap in stock"), "reply text is not stored");
// expired permission → needs attention
expired = true;
assert.equal((await call("POST", "/v1/whatsapp/test", { tok: t, body: { to: "919876543210" } })).status, 400);
r = await call("GET", "/v1/whatsapp/status", { tok: t }); assert.equal(r.body.state, "needs-attention"); assert.ok(r.body.problem);
// another business can't see it
r = await call("GET", "/v1/whatsapp/status", { tok: await token({ sub: "bizUid0002", email: "other@example.com" }) }); assert.equal(r.body.state, "not-connected");
// disconnect
r = await call("POST", "/v1/whatsapp/disconnect", { tok: t }); assert.equal(r.body.state, "not-connected");
assert.ok(!store.has("wa:bizUid0001") && !store.has("wa-phone:5550001"));
// own token + master number: Faheen checks the token with Meta, finds the number, then waits for Meta
const t3 = await token({ sub: "bizUid0003", email: "three@example.com" });
const tok = body => call("POST", "/v1/whatsapp/token", { tok: t3, body });
assert.match((await tok({ token: "hello", number: "917358400469" })).body.error, /starts with EAA/);
assert.match((await tok({ token: "EAA" + "z".repeat(60), number: "917358400469" })).body.error, /isn't valid/);
assert.match((await tok({ token: NOSCOPE, number: "917358400469" })).body.error, /whatsapp_business_management/);
assert.match((await tok({ token: GOOD, number: "919999999999" })).body.error, /isn't on the WhatsApp account/);
assert.match((await tok({ token: GOOD, phoneNumberId: "999999999" })).body.error, /can't see that Phone Number ID/);
r = await tok({ token: GOOD, phoneNumberId: "5550009" }); assert.equal(r.status, 200); assert.equal(r.body.phoneNumberId, "5550009");
r = await tok({ token: SYSU, phoneNumberId: "5550009" }); assert.equal(r.status, 200, r.text); assert.equal(r.body.phoneNumberId, "5550009");
r = await tok({ token: GOOD, number: "+91 73584 00469" });
assert.equal(r.status, 200); assert.equal(r.body.state, "waiting"); assert.equal(r.body.number, "+91 73584 00469"); assert.equal(r.body.checks.verified, true); assert.equal(r.body.checks.name, false); assert.equal(r.body.via, "token");
assert.ok(!store.get("wa:bizUid0003").includes(GOOD), "token stored encrypted");
meta = { ...meta, name_status: "APPROVED", status: "CONNECTED", quality_rating: "GREEN" };
r = await call("GET", "/v1/whatsapp/status", { tok: t3 }); assert.equal(r.body.state, "connected"); assert.equal(r.body.connected, true); assert.equal(r.body.checks.live, true);
meta = { ...meta, name_status: "DECLINED" };
const p3 = JSON.parse(store.get("wa:bizUid0003")); p3.state = "waiting"; store.set("wa:bizUid0003", JSON.stringify(p3));
r = await call("GET", "/v1/whatsapp/status", { tok: t3 }); assert.equal(r.body.state, "needs-attention"); assert.match(r.body.problem, /declined/);
console.log("all WhatsApp tests passed");
