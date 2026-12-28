// Runs Faheen's server (worker.js) as one Vercel Function, so it can live on Vercel instead of Cloudflare.
// Storage: a private Vercel Blob store stands in for Workers KV (one small JSON blob per key).
// Settings come from the project's environment variables (same names as wrangler.toml and its secrets).
// vercel.json rewrites every path to /api?p=<path>, so worker.js still sees /v1/status, /v1/whatsapp/... etc.
import { put, get, del, list } from "@vercel/blob";
import worker from "./worker.js";

const path = k => "kv/" + k.replace(/[^A-Za-z0-9_.-]/g, c => c === ":" ? "/" : "_");
const unpath = p => p.slice(3).replace(/\//g, ":");
const KV = {
  async get(k) {
    const r = await get(path(k), { access: "private", useCache: false }).catch(() => null);
    return r && r.statusCode === 200 ? new Response(r.stream).text() : null;
  },
  async put(k, v) { await put(path(k), v, { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" }); },
  async delete(k) { await del(path(k)).catch(() => {}); },
  async list({ prefix = "", cursor } = {}) {
    const r = await list({ prefix: path(prefix), cursor });
    return { keys: r.blobs.map(b => ({ name: unpath(b.pathname) })), list_complete: !r.hasMore, cursor: r.cursor };
  },
};
const ENV = ["RAZORPAY_PLAN_ID", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "FIREBASE_PROJECT_ID", "ADMIN_EMAIL", "ALLOWED_ORIGINS",
  "META_APP_ID", "META_APP_SECRET", "GRAPH_VERSION", "WA_VERIFY_TOKEN", "WA_ENC_KEY"];
const env = () => Object.assign({ SUBS: KV }, Object.fromEntries(ENV.map(k => [k, process.env[k] || ""])));

async function handle(req) {
  const u = new URL(req.url), p = u.searchParams.get("p") || "/";
  u.searchParams.delete("p"); u.pathname = p.startsWith("/") ? p : "/" + p;
  const init = { method: req.method, headers: req.headers };
  if (!["GET", "HEAD"].includes(req.method)) { init.body = await req.arrayBuffer(); }
  return worker.fetch(new Request(u, init), env(), {});
}
export const GET = handle, POST = handle, OPTIONS = handle, DELETE = handle;
