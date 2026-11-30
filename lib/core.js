// MiniSMS core: a small Twilio-style CPaaS. Works as a Vercel Function or under the local dev server.
"use strict";
const crypto = require("crypto");
const { segments } = require("./segments");
const { transaction } = require("./store");

const DEVICE_ONLINE_MS = 90_000;      // online if seen in the last 90s
const DEVICE_TOUCH_MS = 30_000;       // only persist lastSeen every 30s, to keep storage writes low
const DEVICE_ACK_TIMEOUT_MS = 60_000; // requeue if a device took a message but never reported
const MAX_ATTEMPTS = 3;
const SESSION_DAYS = 30;
const E164 = /^\+[1-9]\d{7,14}$/;
const TERMINAL = new Set(["delivered", "failed", "undelivered"]);

const now = () => new Date().toISOString();
const rid = (prefix, bytes = 16) => prefix + crypto.randomBytes(bytes).toString("hex");
const dirty = db => { db.__dirty = true; };
const safeEq = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---------- http helpers ----------
function send(res, code, body, headers = {}) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(code === 204 ? "" : JSON.stringify(body));
}
const fail = (res, code, message, extra = {}) => send(res, code, { error: { code, message, ...extra } });

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  let raw = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString() : "";
  if (!raw && req.readable) raw = await new Promise((ok, no) => { let s = ""; req.on("data", c => { s += c; if (s.length > 65536) no(new Error("Body too large")); }); req.on("end", () => ok(s)); req.on("error", no); });
  if (!raw) return {};
  if (/^\s*[{[]/.test(raw)) { try { return JSON.parse(raw); } catch { throw new Error("Body isn't valid JSON"); } }
  return Object.fromEntries(new URLSearchParams(raw));
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").map(s => s.trim().split("=")).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
}
function bearer(req) {
  const h = req.headers.authorization || "";
  if (h.startsWith("Bearer ")) return h.slice(7).trim();
  if (h.startsWith("Basic ")) return Buffer.from(h.slice(6), "base64").toString().split(":")[0]; // Twilio-style: key as username
  return null;
}

// ---------- auth ----------
const hashPassword = (pw, salt = crypto.randomBytes(16).toString("hex")) => ({ salt, hash: crypto.scryptSync(pw, salt, 32).toString("hex") });
function sessionToken(db) {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const sig = crypto.createHmac("sha256", db.auth.secret).update(String(exp)).digest("hex");
  return `${exp}.${sig}`;
}
function validSession(db, req) {
  const t = cookies(req).minisms_session;
  if (!t || !db.auth) return false;
  const [exp, sig] = t.split(".");
  if (!exp || Number(exp) < Date.now()) return false;
  return safeEq(sig, crypto.createHmac("sha256", db.auth.secret).update(exp).digest("hex"));
}
function sessionCookie(req, value, maxAge) {
  const secure = (req.headers["x-forwarded-proto"] || "").includes("https") ? "; Secure" : "";
  return `minisms_session=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
const apiKeyOk = (db, req) => { const k = bearer(req); return Boolean(k && db.apiKeys.some(x => safeEq(x.key, k))); };
const deviceFor = (db, req) => { const t = bearer(req); return t ? db.devices.find(d => safeEq(d.token, t)) : null; };

// ---------- domain ----------
function ensureSetup(db) {
  if (db.apiKeys.length === 0) { db.apiKeys.push({ key: rid("sk_live_", 20), name: "Default key", createdAt: now() }); dirty(db); }
  db.settings = db.settings || { simulator: true };
}
const pub = m => { const { attemptDeadline, sim, ...rest } = m; return rest; };
const isOnline = d => d.enabled !== false && Date.now() - new Date(d.lastSeenAt || 0).getTime() < DEVICE_ONLINE_MS;
const pubDevice = d => { const { token, ...rest } = d; return { ...rest, online: isOnline(d) }; };

const webhooks = [];
function setStatus(db, m, status, patch = {}, at = now()) {
  if (TERMINAL.has(m.status)) return;
  Object.assign(m, patch, { status, updatedAt: at });
  m.events.push({ status, at, ...(patch.errorMessage ? { error: patch.errorMessage } : {}) });
  dirty(db);
  if (m.statusCallback) webhooks.push({ url: m.statusCallback, body: { sid: m.sid, status, to: m.to, errorCode: m.errorCode || null, at } });
}
async function flushWebhooks() {
  const batch = webhooks.splice(0);
  await Promise.allSettled(batch.map(w => fetch(w.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(w.body), signal: AbortSignal.timeout(3000) })));
}

// Simulated carrier: outcomes are scheduled at creation and applied whenever data is read.
function settleSimulated(db) {
  const t = Date.now();
  for (const m of db.messages) {
    if (m.connector !== "simulator" || !m.sim || TERMINAL.has(m.status)) continue;
    if (m.status === "sending" && t >= m.sim.sentAt) setStatus(db, m, "sent", {}, new Date(m.sim.sentAt).toISOString());
    if (m.status === "sent" && t >= m.sim.doneAt) {
      const at = new Date(m.sim.doneAt).toISOString();
      if (m.to.endsWith("0000")) setStatus(db, m, "failed", { errorCode: 30003, errorMessage: "Unreachable handset (simulated)" }, at);
      else setStatus(db, m, "delivered", {}, at);
    }
  }
}

// Router: phones pull queued messages themselves; the simulator only takes them when no phone is online.
function route(db) {
  const phoneOnline = db.devices.some(isOnline);
  for (const m of db.messages) {
    if (m.status === "queued" && !phoneOnline && db.settings.simulator !== false) {
      const t = Date.now();
      m.connector = "simulator"; m.attempts = (m.attempts || 0) + 1;
      m.sim = { sentAt: t + 500 + Math.random() * 700, doneAt: t + 1800 + Math.random() * 1500 };
      setStatus(db, m, "sending");
    }
    if (m.connector === "device" && m.status === "sending" && m.attemptDeadline && Date.now() > m.attemptDeadline) {
      if (m.attempts >= MAX_ATTEMPTS) setStatus(db, m, "failed", { errorCode: 30008, errorMessage: "Phone never confirmed the send" });
      else { Object.assign(m, { status: "queued", connector: null, deviceId: null, deviceName: null, attemptDeadline: null }); m.events.push({ status: "requeued", at: now() }); dirty(db); }
    }
  }
}

// ---------- request handling ----------
async function handle(req, res, p) {
  const method = req.method;
  if (method === "OPTIONS") return send(res, 204, null, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" });
  res.setHeader("Access-Control-Allow-Origin", "*");

  let body = {};
  if (["POST", "PATCH"].includes(method)) { try { body = await readBody(req); } catch (e) { return fail(res, 400, e.message); } }

  const out = await transaction(async db => {
    ensureSetup(db);
    const signedIn = validSession(db, req);
    const authed = signedIn || apiKeyOk(db, req);

    // ----- dashboard sign-in -----
    if (p === "/v1/auth/status" && method === "GET") return [200, { passwordSet: Boolean(db.auth), signedIn }];
    if (p === "/v1/auth/setup" && method === "POST") {
      if (db.auth) return [409, { error: { code: 409, message: "A password is already set. Sign in instead." } }];
      const pw = String(body.password || "");
      if (pw.length < 10) return [400, { error: { code: 400, message: "Use at least 10 characters." } }];
      db.auth = { ...hashPassword(pw), secret: crypto.randomBytes(32).toString("hex"), createdAt: now() }; dirty(db);
      return [200, { ok: true }, { "Set-Cookie": sessionCookie(req, sessionToken(db), SESSION_DAYS * 86400) }];
    }
    if (p === "/v1/auth/login" && method === "POST") {
      if (!db.auth) return [409, { error: { code: 409, message: "Set a password first." } }];
      const { hash } = hashPassword(String(body.password || ""), db.auth.salt);
      if (!safeEq(hash, db.auth.hash)) return [401, { error: { code: 401, message: "That password isn't right." } }];
      return [200, { ok: true }, { "Set-Cookie": sessionCookie(req, sessionToken(db), SESSION_DAYS * 86400) }];
    }
    if (p === "/v1/auth/logout" && method === "POST") return [200, { ok: true }, { "Set-Cookie": sessionCookie(req, "", 0) }];
    if (p === "/v1/account" && method === "GET") {
      if (!signedIn) return [401, { error: { code: 401, message: "Sign in to see account details." } }];
      return [200, { apiKey: db.apiKeys[0].key }];
    }

    // ----- phone gateway -----
    if (p === "/v1/device/poll" && method === "GET") {
      const d = deviceFor(db, req); if (!d) return [401, { error: { code: 401, message: "Unknown device token" } }];
      if (Date.now() - new Date(d.lastSeenAt || 0).getTime() > DEVICE_TOUCH_MS) { d.lastSeenAt = now(); dirty(db); }
      route(db);
      const jobs = db.messages.filter(m => m.status === "queued").slice(0, 5);
      for (const m of jobs) {
        Object.assign(m, { connector: "device", deviceId: d.id, deviceName: d.name, attempts: (m.attempts || 0) + 1 });
        setStatus(db, m, "sending", { attemptDeadline: Date.now() + DEVICE_ACK_TIMEOUT_MS });
      }
      return [200, { messages: jobs.map(m => ({ sid: m.sid, to: m.to, body: m.body })) }];
    }
    if (p === "/v1/device/report" && method === "POST") {
      const d = deviceFor(db, req); if (!d) return [401, { error: { code: 401, message: "Unknown device token" } }];
      const m = db.messages.find(x => x.sid === body.sid && x.deviceId === d.id);
      if (!m) return [404, { error: { code: 404, message: "No message with that sid is assigned to this phone" } }];
      const allowed = ["sent", "delivered", "failed", "undelivered"];
      if (!allowed.includes(body.status)) return [400, { error: { code: 400, message: `status must be one of ${allowed.join(", ")}` } }];
      if (body.status === "sent") d.sentCount = (d.sentCount || 0) + 1;
      d.lastSeenAt = now();
      setStatus(db, m, body.status, ["failed", "undelivered"].includes(body.status)
        ? { errorCode: Number(body.errorCode) || 30005, errorMessage: String(body.error || "Phone reported a failure").slice(0, 200) } : {});
      return [200, pub(m)];
    }

    // ----- REST API (API key or dashboard session) -----
    if (!authed) return [401, { error: { code: 401, message: "Send your API key as 'Authorization: Bearer <key>', or sign in." } }];
    settleSimulated(db);
    route(db);

    if (p === "/v1/messages" && method === "POST") {
      const to = String(body.to || body.To || "").replace(/[\s()-]/g, "");
      const text = String(body.body ?? body.Body ?? "");
      const statusCallback = body.statusCallback || body.StatusCallback || null;
      if (!E164.test(to)) return [400, { error: { code: 400, message: "'to' must be a phone number with country code, like +919876543210", param: "to" } }];
      if (!text.trim()) return [400, { error: { code: 400, message: "'body' can't be empty", param: "body" } }];
      const seg = segments(text);
      if (seg.parts > 6) return [400, { error: { code: 400, message: `Message is ${seg.parts} SMS parts long. The limit is 6.`, param: "body" } }];
      if (statusCallback && !/^https?:\/\//.test(statusCallback)) return [400, { error: { code: 400, message: "'statusCallback' must be an http(s) URL", param: "statusCallback" } }];
      const t = now();
      const m = { sid: rid("SM"), to, body: text, status: "queued", encoding: seg.unicode ? "UCS-2" : "GSM-7", numSegments: seg.parts,
        connector: null, deviceId: null, deviceName: null, attempts: 0, errorCode: null, errorMessage: null, statusCallback,
        createdAt: t, updatedAt: t, events: [{ status: "queued", at: t }] };
      db.messages.unshift(m);
      if (db.messages.length > 500) db.messages.length = 500;
      dirty(db); route(db);
      return [201, pub(m)];
    }
    if (p === "/v1/messages" && method === "GET") return [200, { messages: db.messages.slice(0, 50).map(pub) }];
    const mm = p.match(/^\/v1\/messages\/(SM[0-9a-f]{32})$/);
    if (mm && method === "GET") { const m = db.messages.find(x => x.sid === mm[1]); return m ? [200, pub(m)] : [404, { error: { code: 404, message: "Message not found" } }]; }

    if (p === "/v1/overview" && method === "GET") // one call for the dashboard
      return [200, { messages: db.messages.slice(0, 25).map(pub), devices: db.devices.map(pubDevice), settings: db.settings }];

    if (p === "/v1/devices" && method === "GET") return [200, { devices: db.devices.map(pubDevice) }];
    if (p === "/v1/devices" && method === "POST") {
      const d = { id: rid("DV", 8), name: String(body.name || "Android phone").slice(0, 60), token: rid("dt_", 24), enabled: true, createdAt: now(), lastSeenAt: null, sentCount: 0 };
      db.devices.push(d); dirty(db);
      return [201, { ...pubDevice(d), token: d.token }];
    }
    const dm = p.match(/^\/v1\/devices\/(DV[0-9a-f]{16})$/);
    if (dm && method === "DELETE") { db.devices = db.devices.filter(d => d.id !== dm[1]); dirty(db); return [200, { deleted: dm[1] }]; }

    if (p === "/v1/settings" && method === "GET") return [200, db.settings];
    if (p === "/v1/settings" && method === "PATCH") {
      if (typeof body.simulator === "boolean") { db.settings.simulator = body.simulator; dirty(db); route(db); }
      return [200, db.settings];
    }
    return [404, { error: { code: 404, message: `No route for ${method} ${p}` } }];
  });

  await flushWebhooks();
  const [code, payload, headers] = out;
  send(res, code, payload, headers);
}

module.exports = { handle };
