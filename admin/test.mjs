// node admin/test.mjs — admin portal API with fake Google sign-in keys and an in-memory store.
import assert from "node:assert/strict";
import http from "node:http";
import { handler, memoryStore, counters, metrics, dayKey } from "./server.js";
import { resetKeyCache } from "../server/firebase-token.js";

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
resetKeyCache();
const store = memoryStore();
const env = { FIREBASE_PROJECT_ID: PID, ADMIN_EMAIL: "admin@example.com", ALLOWED_ORIGINS: "https://mariamparvez.github.io" };
const fetcher = async () => new Response(JSON.stringify({ keys: [jwk] }));
const srv = http.createServer(handler(store, env, fetcher)); await new Promise(r => srv.listen(0, r));
const base = `http://127.0.0.1:${srv.address().port}`;
const post = (body, tok) => fetch(base + "/v1/events", { method: "POST", headers: { "content-type": "application/json", origin: "https://mariamparvez.github.io", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) });

// validation: only whitelisted counts, never content
assert.deepEqual(counters([{ type: "message_sent", channel: "whatsapp", n: 3 }, { type: "signup" }]), { "message_sent.whatsapp": 3, signup: 1 });
assert.throws(() => counters([{ type: "message_text", text: "hi" }]));
assert.throws(() => counters([{ type: "message_sent", channel: "fax" }]));
assert.throws(() => counters([{ type: "signup", channel: "email" }]));

const t = await token();
let r = await post({ events: [{ type: "signup" }, { type: "message_sent", channel: "whatsapp", n: 40 }, { type: "message_sent", channel: "email", n: 5 }], workspace: "Desnio Sense" }, t);
if (r.status !== 200) console.log(await r.text()); assert.equal(r.status, 200); assert.equal(r.headers.get("access-control-allow-origin"), "https://mariamparvez.github.io");
// a chatbot widget (no sign-in) may only report chatbot counts
assert.equal((await post({ business: "bizUid0001", events: [{ type: "bot_reply", channel: "ai", n: 2 }] })).status, 200);
assert.equal((await post({ business: "bizUid0001", events: [{ type: "message_sent", channel: "whatsapp" }] })).status, 401);
assert.equal((await post({ events: [{ type: "bot_reply", channel: "ai" }] })).status, 400);
// second business with an error
await post({ events: [{ type: "signup" }, { type: "error", kind: "connect" }] }, await token({ sub: "bizUid0002", email: "cafe@example.com" }));

// admin only
assert.equal((await fetch(base + "/v1/admin/metrics", { headers: { authorization: "Bearer " + t } })).status, 403);
r = await fetch(base + "/v1/admin/metrics?days=7", { headers: { authorization: "Bearer " + await token({ sub: "admin", email: "admin@example.com" }) } });
assert.equal(r.status, 200); const m = await r.json();
assert.equal(m.businesses.total, 2); assert.equal(m.businesses.activeToday, 2); assert.equal(m.signups.total, 2);
assert.equal(m.channels.whatsapp.total, 40); assert.equal(m.channels.ai.total, 2); assert.equal(m.errors.connect, 1);
assert.equal(m.labels.length, 7); assert.equal(m.labels.at(-1), dayKey(Date.now()));
const shop = m.list.find(b => b.email === "shop@example.com"); assert.equal(shop.workspace, "Desnio Sense"); assert.equal(shop.sent, 45); assert.equal(shop.botReplies, 2);
assert.ok(!JSON.stringify(m).includes("hi there"), "no content stored");
// page and health
assert.equal((await fetch(base + "/")).status, 200); assert.equal((await fetch(base + "/healthz")).status, 200);
// change vs previous period
await store.add(dayKey(Date.now() - 8 * 86400000), { "message_sent.whatsapp": 20 }, "bizUid0001", {});
assert.equal((await metrics(store, 7)).channels.whatsapp.change, 100);
srv.close();
console.log("all admin tests passed");
