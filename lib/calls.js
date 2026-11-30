// MiniSMS Calls: WebRTC signaling. The server only swaps the two connection descriptions (offer and answer);
// audio and video then flow directly between the browsers.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { transaction } = require("./store");

const CALL_TTL_MS = 2 * 60 * 60 * 1000; // a link works for 2 hours
const LOCAL_DIR = path.join(__dirname, "..", "data");
const onVercel = () => Boolean(process.env.VERCEL || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

async function getJSON(key) {
  if (!onVercel()) { try { return JSON.parse(fs.readFileSync(path.join(LOCAL_DIR, key), "utf8")); } catch { return null; } }
  const { get } = require("@vercel/blob");
  try {
    const r = await get(key, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    return JSON.parse(await new Response(r.stream).text());
  } catch (e) { if (/not.?found/i.test(String(e && (e.name || e.message)))) return null; throw e; }
}
async function putJSON(key, value) {
  const body = JSON.stringify(value);
  if (!onVercel()) { const f = path.join(LOCAL_DIR, key); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return; }
  const { put } = require("@vercel/blob");
  await put(key, body, { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

function send(res, code, body) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}
const fail = (res, code, message) => send(res, code, { error: { code, message } });
async function readBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  let raw = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString() : "";
  if (!raw && req.readable) raw = await new Promise((ok, no) => { let s = ""; req.on("data", c => { s += c; if (s.length > 200000) no(new Error("Body too large")); }); req.on("end", () => ok(s)); req.on("error", no); });
  return raw ? JSON.parse(raw) : {};
}
const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const safeEq = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Same session cookie the dashboard uses.
async function signedIn(req) {
  const cookie = Object.fromEntries((req.headers.cookie || "").split(";").map(s => s.trim().split("=")).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
  const t = cookie.minisms_session; if (!t) return false;
  const [exp, sig] = t.split("."); if (!exp || Number(exp) < Date.now()) return false;
  return transaction(async db => Boolean(db.auth) && safeEq(sig, crypto.createHmac("sha256", db.auth.secret).update(exp).digest("hex")));
}
const validSdp = d => d && typeof d === "object" && ["offer", "answer"].includes(d.type) && typeof d.sdp === "string" && d.sdp.length < 100000;

async function handle(req, res, p, url) {
  const method = req.method;
  let body = {};
  if (method === "POST") { try { body = await readBody(req); } catch { return fail(res, 400, "Body isn't valid JSON"); } }

  // Start a call (signed-in dashboard users only)
  if (p === "/v1/calls" && method === "POST") {
    if (!(await signedIn(req))) return fail(res, 401, "Sign in on the dashboard to start a call.");
    if (!validSdp(body.offer) || body.offer.type !== "offer") return fail(res, 400, "'offer' must be a WebRTC offer");
    const id = crypto.randomBytes(6).toString("hex"), secret = crypto.randomBytes(16).toString("hex");
    await putJSON(`calls/${id}/offer.json`, { offer: body.offer, video: body.video !== false, secretHash: sha(secret), createdAt: Date.now() });
    return send(res, 201, { id, secret, expiresInMinutes: CALL_TTL_MS / 60000 });
  }

  const m = p.match(/^\/v1\/calls\/([0-9a-f]{12})\/(offer|answer)$/);
  if (!m) return fail(res, 404, "No such call route");
  const [, id, part] = m;
  const s = method === "GET" ? url.searchParams.get("s") : body.s;
  const call = await getJSON(`calls/${id}/offer.json`);
  if (!call || !s || !safeEq(sha(s), call.secretHash)) return fail(res, 404, "This call link isn't valid.");
  if (Date.now() - call.createdAt > CALL_TTL_MS) return fail(res, 410, "This call link has expired. Ask for a new one.");

  if (part === "offer" && method === "GET") {
    const answered = await getJSON(`calls/${id}/answer.json`);
    if (answered) return fail(res, 409, "Someone has already joined this call.");
    return send(res, 200, { offer: call.offer, video: call.video });
  }
  if (part === "answer" && method === "POST") {
    if (!validSdp(body.answer) || body.answer.type !== "answer") return fail(res, 400, "'answer' must be a WebRTC answer");
    if (await getJSON(`calls/${id}/answer.json`)) return fail(res, 409, "Someone has already joined this call.");
    await putJSON(`calls/${id}/answer.json`, { answer: body.answer, at: Date.now() });
    return send(res, 200, { ok: true });
  }
  if (part === "answer" && method === "GET") {
    const a = await getJSON(`calls/${id}/answer.json`);
    return send(res, 200, { answer: a ? a.answer : null });
  }
  return fail(res, 405, "Method not allowed");
}

module.exports = { handle };
