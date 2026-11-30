// Storage: one JSON document. On Vercel it lives in a private Blob store; locally it's a file.
"use strict";
const fs = require("fs");
const path = require("path");

const KEY = "minisms/db.json";
const LOCAL_FILE = path.join(__dirname, "..", "data", "db.json");
const onVercel = () => Boolean(process.env.VERCEL || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

const empty = () => ({ apiKeys: [], messages: [], devices: [], settings: { simulator: true }, auth: null });

async function load() {
  if (!onVercel()) {
    try { return JSON.parse(fs.readFileSync(LOCAL_FILE, "utf8")); } catch { return empty(); }
  }
  const { get } = require("@vercel/blob");
  try {
    const r = await get(KEY, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return empty();
    return JSON.parse(await new Response(r.stream).text());
  } catch (e) {
    if (/not.?found/i.test(String(e && (e.name || e.message)))) return empty();
    throw e;
  }
}

async function save(db) {
  const body = JSON.stringify(db);
  if (!onVercel()) {
    fs.mkdirSync(path.dirname(LOCAL_FILE), { recursive: true });
    fs.writeFileSync(LOCAL_FILE + ".tmp", body);
    fs.renameSync(LOCAL_FILE + ".tmp", LOCAL_FILE);
    return;
  }
  const { put } = require("@vercel/blob");
  await put(KEY, body, { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/json" });
}

// Serialize read-modify-write inside one instance.
let chain = Promise.resolve();
function transaction(fn) {
  const run = chain.then(async () => {
    const db = await load();
    const out = await fn(db);
    if (db.__dirty) { delete db.__dirty; await save(db); }
    return out;
  });
  chain = run.catch(() => {});
  return run;
}

module.exports = { transaction };
