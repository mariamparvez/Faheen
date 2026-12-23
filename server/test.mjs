// node server/test.mjs — exercises the worker with a fake Razorpay, fake Google keys and in-memory KV.
import assert from "node:assert/strict";
import worker, { view, verifyWebhook, resetKeyCache, PRICE } from "./worker.js";

const PID = "faheen-test";
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1", alg: "RS256", use: "sig" };
const b64u = b => Buffer.from(b).toString("base64url");
async function token(over = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { aud: PID, iss: `https://securetoken.google.com/${PID}`, sub: "uid_biz_1", email: "shop@example.com", email_verified: true, iat: now, exp: now + 3600, firebase: { sign_in_provider: "google.com" }, ...over };
  const head = b64u(JSON.stringify({ alg: "RS256", kid: "k1" })), body = b64u(JSON.stringify(claims));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(head + "." + body));
  return `${head}.${body}.${b64u(sig)}`;
}
const store = new Map();
const KV = { get: async k => store.get(k) ?? null, put: async (k, v) => void store.set(k, v), list: async ({ prefix }) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) };
const env = { SUBS: KV, FIREBASE_PROJECT_ID: PID, ADMIN_EMAIL: "admin@example.com", RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "s", RAZORPAY_PLAN_ID: "plan_150", RAZORPAY_WEBHOOK_SECRET: "whsec", ALLOWED_ORIGINS: "https://mariamparvez.github.io" };
const rzCalls = [];
const fetcher = async (url, init = {}) => {
  if (url.includes("googleapis.com")) return new Response(JSON.stringify({ keys: [jwk] }));
  rzCalls.push({ url, body: init.body && JSON.parse(init.body) });
  if (url.endsWith("/subscriptions")) return new Response(JSON.stringify({ id: "sub_1", status: "created" }));
  if (url.includes("/cancel")) return new Response(JSON.stringify({ id: "sub_1", status: "cancelled" }));
  return new Response("{}", { status: 404 });
};
const call = async (method, path, { tok, body, headers = {} } = {}) => {
  const req = new Request("https://api.faheen.test" + path, { method, body, headers: { origin: "https://mariamparvez.github.io", ...(tok ? { authorization: "Bearer " + tok } : {}), ...headers } });
  const res = await worker.fetch(req, env, {}, fetcher); return { status: res.status, body: await res.json().catch(() => null), res };
};
const sign = async raw => { const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("whsec"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return Buffer.from(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(raw))).toString("hex"); };

resetKeyCache();
const t = await token();
// 1. new business starts a 7-day trial, bot on
let r = await call("GET", "/v1/status", { tok: t });
assert.equal(r.status, 200); assert.equal(r.body.state, "trial"); assert.equal(r.body.botActive, true); assert.equal(r.body.price, PRICE);
assert.ok(Math.abs(r.body.trialEndsAt - (Date.now() + 7 * 86400000)) < 5000);
assert.equal(r.res.headers.get("access-control-allow-origin"), "https://mariamparvez.github.io");
// 2. bad tokens rejected
assert.equal((await call("GET", "/v1/status", { tok: await token({ aud: "other" }) })).status, 401);
assert.equal((await call("GET", "/v1/status", { tok: await token({ firebase: { sign_in_provider: "password" } }) })).status, 401);
assert.equal((await call("GET", "/v1/status", { tok: t.slice(0, -4) + "AAAA" })).status, 401);
assert.equal((await call("GET", "/v1/status")).status, 401);
// 3. subscription created to start when the trial ends, reused on repeat
r = await call("POST", "/v1/subscription", { tok: t });
assert.equal(r.body.subscriptionId, "sub_1");
const created = rzCalls.find(c => c.url.endsWith("/subscriptions")).body;
assert.equal(created.plan_id, "plan_150"); assert.equal(created.notes.uid, "uid_biz_1");
assert.ok(Math.abs(created.start_at * 1000 - (Date.now() + 7 * 86400000)) < 5000);
await call("POST", "/v1/subscription", { tok: t }); assert.equal(rzCalls.filter(c => c.url.endsWith("/subscriptions")).length, 1);
// 4. webhook: unsigned rejected, signed mandate → trial-autopay
const evt = (event, extra = {}) => JSON.stringify({ event, payload: { subscription: { entity: { id: "sub_1", notes: { uid: "uid_biz_1" }, ...extra } } } });
assert.equal((await call("POST", "/v1/webhook", { body: evt("subscription.authenticated"), headers: { "x-razorpay-signature": "nope" } })).status, 401);
let raw = evt("subscription.authenticated");
assert.equal((await call("POST", "/v1/webhook", { body: raw, headers: { "x-razorpay-signature": await sign(raw) } })).status, 200);
r = await call("GET", "/v1/status", { tok: t }); assert.equal(r.body.state, "trial-autopay"); assert.equal(r.body.autopay, true);
// 5. after trial: charged → active; halted → bot off
const acct = JSON.parse(store.get("acct:uid_biz_1")); acct.trialEndsAt = Date.now() - 1000; store.set("acct:uid_biz_1", JSON.stringify(acct));
raw = evt("subscription.charged", { current_end: Math.floor((Date.now() + 30 * 86400000) / 1000) });
await call("POST", "/v1/webhook", { body: raw, headers: { "x-razorpay-signature": await sign(raw) } });
r = await call("GET", "/v1/bot/uid_biz_1"); assert.equal(r.body.active, true);
r = await call("GET", "/v1/status", { tok: t }); assert.equal(r.body.state, "active");
raw = evt("subscription.halted");
await call("POST", "/v1/webhook", { body: raw, headers: { "x-razorpay-signature": await sign(raw) } });
const halted = JSON.parse(store.get("acct:uid_biz_1")); halted.paidUntil = Date.now() - 5 * 86400000; store.set("acct:uid_biz_1", JSON.stringify(halted));
r = await call("GET", "/v1/bot/uid_biz_1"); assert.equal(r.body.active, false);
// 6. trial over with no AutoPay → ended
assert.equal(view({ trialEndsAt: Date.now() - 1, status: "none" }).state, "ended");
assert.equal(view({ trialEndsAt: Date.now() - 1, status: "none" }).botActive, false);
// 7. admin summary: admin only
assert.equal((await call("GET", "/v1/admin/summary", { tok: t })).status, 403);
r = await call("GET", "/v1/admin/summary", { tok: await token({ sub: "uid_admin", email: "admin@example.com" }) });
assert.equal(r.status, 200); assert.equal(r.body.businesses, 1); assert.equal(r.body.byState["payment-failed"], 1);
// 8. webhook signature helper
assert.equal(await verifyWebhook("x", await sign("x"), "whsec"), true);
assert.equal((await call("GET", "/v1/bot/x")).status, 404);
console.log("all billing tests passed");
