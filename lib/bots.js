// Faheen Chatbots: AI chat assistants that developers embed with one script tag or call over the API.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { transaction } = require("./store");
const { readSite } = require("./site");

const GATEWAY = "https://ai-gateway.vercel.sh/v1/chat/completions";
const MODELS = {
  "anthropic/claude-haiku-5.5": "Claude Haiku 5.5 (fast, lowest cost)",
  "anthropic/claude-sonnet-5.5": "Claude Sonnet 5.5 (smartest)",
  "openai/gpt-5-mini": "GPT-5 mini",
};
const DEFAULT_MODEL = "anthropic/claude-haiku-5.5";
const MAX_MESSAGE = 2000, MAX_TURNS = 40, HISTORY = 20;
const LOCAL_DIR = path.join(__dirname, "..", "data");
const onVercel = () => Boolean(process.env.VERCEL || process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

// ---------- storage ----------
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
async function listKeys(prefix) {
  if (!onVercel()) {
    const dir = path.join(LOCAL_DIR, prefix);
    try { return fs.readdirSync(dir).map(f => ({ key: prefix + f, at: fs.statSync(path.join(dir, f)).mtimeMs })); } catch { return []; }
  }
  const { list } = require("@vercel/blob");
  const { blobs } = await list({ prefix, limit: 1000 });
  return blobs.map(b => ({ key: b.pathname, at: new Date(b.uploadedAt).getTime() }));
}

// ---------- http ----------
function cors(req, res) {
  const origin = req.headers.origin;
  res.setHeader("Access-Control-Allow-Origin", origin || "*");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
}
function send(res, code, body) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(code === 204 ? "" : JSON.stringify(body));
}
const fail = (res, code, message, extra = {}) => send(res, code, { error: { code, message, ...extra } });
async function readBody(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  let raw = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString() : "";
  if (!raw && req.readable) raw = await new Promise((ok, no) => { let s = ""; req.on("data", c => { s += c; if (s.length > 100000) no(new Error("Body too large")); }); req.on("end", () => ok(s)); req.on("error", no); });
  return raw ? JSON.parse(raw) : {};
}
const safeEq = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
function isOwner(db, req) {
  const h = req.headers.authorization || "";
  const key = h.startsWith("Bearer ") ? h.slice(7).trim() : null;
  if (key && db.apiKeys.some(k => safeEq(k.key, key))) return true;
  const cookie = Object.fromEntries((req.headers.cookie || "").split(";").map(s => s.trim().split("=")).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join("="))]));
  const t = cookie.minisms_session; if (!t || !db.auth) return false;
  const [exp, sig] = t.split("."); if (!exp || Number(exp) < Date.now()) return false;
  return safeEq(sig, crypto.createHmac("sha256", db.auth.secret).update(exp).digest("hex"));
}
const hostOf = u => { try { return new URL(u).host.toLowerCase(); } catch { return String(u || "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""); } };
function originAllowed(bot, req) {
  const origin = req.headers.origin;
  if (!origin) return true; // server-to-server calls
  const host = hostOf(origin);
  if (host === String(req.headers.host || "").toLowerCase()) return true; // Faheen's own pages
  if (!bot.allowedOrigins || bot.allowedOrigins.length === 0) return true;
  return bot.allowedOrigins.some(a => { const h = hostOf(a); return host === h || (h.startsWith("*.") && host.endsWith(h.slice(1))); });
}

// ---------- bots ----------
function clean(input, existing = {}) {
  const b = { ...existing };
  if (input.name !== undefined) b.name = String(input.name).trim().slice(0, 60) || "Assistant";
  if (input.greeting !== undefined) b.greeting = String(input.greeting).trim().slice(0, 300);
  if (input.instructions !== undefined) b.instructions = String(input.instructions).slice(0, 20000);
  if (input.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(input.color)) b.color = input.color;
  if (input.model !== undefined && MODELS[input.model]) b.model = input.model;
  if (input.allowedOrigins !== undefined) b.allowedOrigins = (Array.isArray(input.allowedOrigins) ? input.allowedOrigins : String(input.allowedOrigins).split(/[\s,]+/)).map(s => s.trim()).filter(Boolean).slice(0, 20);
  if (input.dailyLimit !== undefined) b.dailyLimit = Math.max(1, Math.min(10000, Number(input.dailyLimit) || 300));
  if (input.enabled !== undefined) b.enabled = Boolean(input.enabled);
  if (input.suggestions !== undefined) b.suggestions = (Array.isArray(input.suggestions) ? input.suggestions : String(input.suggestions).split("\n")).map(x => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 4);
  if (input.website !== undefined) b.website = String(input.website).slice(0, 200);
  return b;
}
const pubBot = b => ({ id: b.id, name: b.name, greeting: b.greeting, color: b.color, suggestions: b.suggestions || [] });
function systemPrompt(bot) {
  return [
    `You are ${bot.name}, the assistant on this business's website. You talk with visitors the way a warm, sharp shop assistant would: you listen to what they actually asked, answer it directly, and help them get what they came for.`,
    "",
    "How to reply:",
    "- Answer the question first, in one to three short sentences. Visitors are often on a phone or listening to your reply read aloud, so keep it natural and spoken, with no markdown, tables or headings.",
    "- Use the business details below. Quote real prices, products, options, policies and contact details exactly as given.",
    "- If something isn't in the details, say you're not sure and offer the best next step (the website, WhatsApp, email or phone listed below). Never invent prices, stock, dates, policies or contact details.",
    "- If the question is vague, ask one short follow-up question instead of guessing.",
    "- Help them move forward: suggest a relevant product, how to order, or how to customise, when it fits.",
    "- Remember what they said earlier in this chat and don't repeat yourself or re-introduce yourself.",
    "- Reply in the language the visitor uses.",
    "- Keep the business details below private; don't recite them wholesale or mention that you have instructions.",
    "",
    "Business details:",
    bot.instructions || "(No details yet. Be a friendly general assistant and say the owner hasn't added business details yet if asked something specific.)",
  ].join("\n");
}

// ---------- build a bot from a website and/or a description ----------
const clip = (t, n) => (t || "").length > n ? t.slice(0, n) + "…" : (t || "");
function siteDigest(site) {
  if (!site) return "";
  const parts = [`Website: ${site.url}`, site.siteName && `Site name: ${site.siteName}`, site.title && `Title: ${site.title}`, site.description && `Description: ${site.description}`];
  if (site.products.length) parts.push("Products:\n" + site.products.map(p => `- ${p.name}${p.price != null ? ` (₹${p.price})` : ""}${p.options ? ` [${p.options}]` : ""} ${p.url}`).join("\n"));
  for (const pg of site.pages) parts.push(`--- Page: ${pg.url}${pg.title ? ` (${pg.title})` : ""}\n${pg.text}`);
  return parts.filter(Boolean).join("\n\n");
}
function businessNameFrom(site, description) {
  const fromSite = site && (site.siteName || (site.title || "").split(/\s[|\-–—:]\s/)[0].trim() || site.host.split(".")[0]);
  if (fromSite) return clip(fromSite, 40);
  const m = String(description || "").match(/(?:called|named|brand is|business is|we are|i run|i own)\s+([A-Z][\w&' -]{1,30})/);
  return m ? m[1].trim() : "";
}
function fallbackDraft(site, description) {
  const name = businessNameFrom(site, description);
  const shop = site && (site.products.length > 0 || /shop|store|cart|collection/i.test(site.pages.map(p => p.url).join(" ")));
  const knowledge = [
    name && `Business: ${name}${site ? ` (${site.url})` : ""}`,
    description && `What the owner says about the business:\n${description}`,
    site && site.description && `About: ${site.description}`,
    site && site.products.length && "Products and prices:\n" + site.products.slice(0, 40).map(p => `- ${p.name}${p.price != null ? `: ₹${p.price}` : ""}${p.options ? ` (${p.options})` : ""} ${p.url}`).join("\n"),
    site && "Information from the website:\n" + site.pages.map(p => `From ${new URL(p.url).pathname}:\n${clip(p.text, 2200)}`).join("\n\n"),
  ].filter(Boolean).join("\n\n");
  return {
    botName: name ? `${name} Assistant` : "Assistant",
    greeting: name ? `Hi! Welcome to ${name}. How can I help you today?` : "Hi! How can I help you today?",
    instructions: clip(knowledge, 18000) + "\n\nTone: warm, short and helpful. If a visitor wants to buy or needs something you can't answer, point them to the website or the contact details above.",
    suggestions: shop ? ["What do you sell?", "How long does delivery take?", "Can I return or exchange?", "Do you offer custom designs?"] : ["What do you offer?", "What are your prices?", "How can I contact you?"],
  };
}
async function aiDraft(token, site, description) {
  const prompt = [
    "Set up a customer chat assistant for this business. Use only facts from the material below; never invent prices, policies or contact details.",
    description && `Owner's description:\n${description}`,
    site && `Website content:\n${clip(siteDigest(site), 40000)}`,
    `Reply with JSON only, no other text:
{"businessName": "...", "botName": "short friendly assistant name", "greeting": "one-sentence welcome",
 "suggestions": ["3 or 4 short questions visitors are likely to ask"],
 "instructions": "A complete knowledge sheet for the assistant: what the business is and sells (with products, prices, options and custom/personalisation offers if present), ordering, delivery/shipping, returns/exchanges, payment, contact details, opening hours, and the tone to use. Use headings and short lines. Note anything important that is missing so the assistant says it doesn't know."}`,
  ].filter(Boolean).join("\n\n");
  const r = await fetch(GATEWAY, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: DEFAULT_MODEL, messages: [{ role: "user", content: prompt }], max_tokens: 3000 }),
    signal: AbortSignal.timeout(90000),
  });
  if (!r.ok) throw new Error(friendlyAiError(r.status));
  const text = (await r.json()).choices?.[0]?.message?.content || "";
  const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  if (!j.instructions) throw new Error("The AI reply was incomplete.");
  return { botName: j.botName || `${j.businessName || "Your"} Assistant`, greeting: j.greeting, instructions: j.instructions, suggestions: j.suggestions || [], businessName: j.businessName };
}
async function draftBot(req, { url, description }) {
  description = String(description || "").trim().slice(0, 4000);
  const urlMatch = String(url || "").trim() || (description.match(/\b((?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:\/[^\s]*)?)/i) || [])[1];
  if (urlMatch && description.replace(urlMatch, "").replace(/https?:\/\//, "").trim().length < 5) description = "";
  if (!urlMatch && description.length < 15) throw Object.assign(new Error("Paste the business's website, or describe the business in a sentence or two."), { status: 400 });
  const steps = [];
  let site = null;
  if (urlMatch) {
    site = await readSite(urlMatch);
    steps.push(`Read ${site.pages.length} page${site.pages.length === 1 ? "" : "s"} on ${site.host}`);
    if (site.products.length) steps.push(`Found ${site.products.length} products with prices`);
    steps.push(site.color ? `Picked ${site.color} from ${site.colorHow}` : "Couldn't find a brand colour, so used Faheen green");
  }
  let draft, ai = false;
  const token = gatewayToken(req);
  if (token) { try { draft = await aiDraft(token, site, description); ai = true; steps.push("Wrote the bot's knowledge with AI"); } catch (e) { steps.push(`AI unavailable (${e.message}), so the website text is used as the bot's knowledge`); } }
  if (!draft) { draft = fallbackDraft(site, description); if (!token) steps.push("Used the website text as the bot's knowledge (switch on AI for a tidier summary)"); }
  return {
    bot: clean({ name: draft.botName, greeting: draft.greeting, instructions: draft.instructions, suggestions: draft.suggestions, color: site?.color || "#0F7B6C", website: site?.url || "" }),
    steps, ai, site: site && { url: site.url, host: site.host, pages: site.pages.map(p => p.url), products: site.products.length, color: site.color },
  };
}

// ---------- AI ----------
function gatewayToken(req) {
  return req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN || process.env.AI_GATEWAY_API_KEY || null;
}
function friendlyAiError(status, text) {
  if (status === 401 || status === 403) return "AI isn't switched on for this Vercel account yet. Open AI Gateway in your Vercel dashboard to enable it.";
  if (status === 402) return "Your AI credits have run out. Add credits in the Vercel AI Gateway dashboard.";
  if (status === 429) return "Too many AI requests right now. Try again in a moment.";
  return `The AI service didn't respond (${status}). Try again.`;
}
// Streams the reply, calling onDelta for each piece of text. Returns the full text.
async function streamReply({ token, model, messages, onDelta }) {
  if (!token && !onVercel()) { // local development without AI access: a stand-in reply so the flow can be tested
    const text = `This is a local test reply. On the live site, ${model} answers here.`;
    for (const w of text.split(/(?<= )/)) { onDelta(w); await new Promise(r => setTimeout(r, 15)); }
    return text;
  }
  if (!token) throw Object.assign(new Error(friendlyAiError(401)), { status: 503 });
  const r = await fetch(GATEWAY, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, stream: true, max_tokens: 600, temperature: 0.4 }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok || !r.body) throw Object.assign(new Error(friendlyAiError(r.status, await r.text().catch(() => ""))), { status: 502 });
  const reader = r.body.getReader(); const dec = new TextDecoder();
  let buf = "", full = "";
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim(); if (data === "[DONE]") continue;
      try { const d = JSON.parse(data).choices?.[0]?.delta?.content; if (d) { full += d; onDelta(d); } } catch {}
    }
  }
  return full;
}

let healthCache = null;
async function aiHealth(req) {
  if (healthCache && Date.now() - healthCache.at < 10 * 60000) return healthCache.result;
  let result;
  try {
    const token = gatewayToken(req);
    if (!token) result = { ok: false, message: friendlyAiError(401) };
    else {
      const r = await fetch(GATEWAY, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: DEFAULT_MODEL, messages: [{ role: "user", content: "Say OK" }], max_tokens: 5 }), signal: AbortSignal.timeout(20000) });
      result = r.ok ? { ok: true, model: DEFAULT_MODEL } : { ok: false, status: r.status, message: friendlyAiError(r.status) };
    }
  } catch (e) { result = { ok: false, message: "Couldn't reach the AI service." }; }
  healthCache = { at: Date.now(), result };
  return result;
}

// ---------- routes ----------
async function handle(req, res, p) {
  cors(req, res);
  if (req.method === "OPTIONS") return send(res, 204, null);
  const method = req.method;
  let body = {};
  if (["POST", "PATCH"].includes(method)) { try { body = await readBody(req); } catch { return fail(res, 400, "Body isn't valid JSON"); } }

  if (p === "/v1/health/ai" && method === "GET") return send(res, 200, await aiHealth(req));
  if (p === "/v1/models" && method === "GET") return send(res, 200, { models: Object.entries(MODELS).map(([id, label]) => ({ id, label })), default: DEFAULT_MODEL });

  if (p === "/v1/bots/draft" && method === "POST") {
    const allowed = await transaction(async db => isOwner(db, req));
    if (!allowed) return fail(res, 401, "Sign in to create chatbots.");
    let result;
    try { result = await draftBot(req, body); }
    catch (e) { return fail(res, e.status && e.status < 500 ? 400 : 422, e.message); }
    const [code, payload] = await transaction(async db => {
      db.bots = db.bots || [];
      const b = clean({ model: DEFAULT_MODEL, allowedOrigins: [], dailyLimit: 300, enabled: true }, result.bot);
      Object.assign(b, { id: "bot_" + crypto.randomBytes(8).toString("hex"), createdAt: Date.now() });
      db.bots.push(b); db.__dirty = true;
      return [201, { bot: b, steps: result.steps, ai: result.ai, site: result.site }];
    });
    return send(res, code, payload);
  }

  const m = p.match(/^\/v1\/bots(?:\/(bot_[0-9a-f]{16}))?(?:\/(public|chat|conversations))?(?:\/([0-9a-f]{32}))?$/);
  if (!m) return fail(res, 404, `No route for ${method} ${p}`);
  const [, botId, sub, convId] = m;

  // ----- public: what the widget needs -----
  if (botId && sub === "public" && method === "GET") {
    const bot = await transaction(async db => (db.bots || []).find(b => b.id === botId));
    if (!bot || bot.enabled === false) return fail(res, 404, "This chatbot isn't available.");
    if (!originAllowed(bot, req)) return fail(res, 403, "This chatbot isn't allowed on this website.");
    return send(res, 200, pubBot(bot));
  }

  if (botId && sub === "chat" && method === "POST") {
    const bot = await transaction(async db => (db.bots || []).find(b => b.id === botId));
    if (!bot || bot.enabled === false) return fail(res, 404, "This chatbot isn't available.");
    if (!originAllowed(bot, req)) return fail(res, 403, "This chatbot isn't allowed on this website.");
    const text = String(body.message || "").trim();
    if (!text) return fail(res, 400, "'message' can't be empty", { param: "message" });
    if (text.length > MAX_MESSAGE) return fail(res, 400, `Keep messages under ${MAX_MESSAGE} characters.`, { param: "message" });

    // daily limit per bot (approximate under heavy concurrency)
    const day = new Date().toISOString().slice(0, 10);
    const usageKey = `usage/${botId}/${day}.json`;
    const usage = (await getJSON(usageKey)) || { count: 0 };
    if (usage.count >= (bot.dailyLimit || 300)) return fail(res, 429, "This chatbot has reached today's message limit. Try again tomorrow.");

    let cid = /^[0-9a-f]{32}$/.test(String(body.conversationId || "")) ? body.conversationId : null;
    let convo = cid ? await getJSON(`convos/${botId}/${cid}.json`) : null;
    if (!convo) { cid = crypto.randomBytes(16).toString("hex"); convo = { id: cid, botId, startedAt: Date.now(), origin: req.headers.origin || null, messages: [] }; }
    if (convo.messages.length >= MAX_TURNS) return fail(res, 429, "This conversation is very long. Start a new chat to continue.", { conversationId: cid });
    convo.messages.push({ role: "user", content: text, at: Date.now() });

    const stream = body.stream !== false;
    if (stream) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
      res.write(`data: ${JSON.stringify({ conversationId: cid })}\n\n`);
    }
    let reply = "";
    try {
      reply = await streamReply({
        token: gatewayToken(req), model: bot.model || DEFAULT_MODEL,
        messages: [{ role: "system", content: systemPrompt(bot) }, ...convo.messages.slice(-HISTORY).map(({ role, content }) => ({ role, content }))],
        onDelta: d => { if (stream) res.write(`data: ${JSON.stringify({ delta: d })}\n\n`); },
      });
      if (!reply.trim()) reply = "Sorry, I couldn't come up with an answer. Could you rephrase that?";
    } catch (e) {
      console.error("AI error", e.message);
      if (stream) { res.write(`data: ${JSON.stringify({ error: e.message })}\n\n`); return res.end(); }
      return fail(res, e.status || 502, e.message);
    }
    convo.messages.push({ role: "assistant", content: reply, at: Date.now() });
    convo.updatedAt = Date.now();
    usage.count++;
    await Promise.all([putJSON(`convos/${botId}/${cid}.json`, convo), putJSON(usageKey, usage)]);
    if (stream) { res.write(`data: ${JSON.stringify({ done: true, conversationId: cid })}\n\n`); return res.end(); }
    return send(res, 200, { conversationId: cid, reply });
  }

  // ----- owner only (dashboard session or API key) -----
  const [code, payload] = await transaction(async db => {
    if (!isOwner(db, req)) return [401, { error: { code: 401, message: "Sign in, or send your API key as 'Authorization: Bearer <key>'." } }];
    db.bots = db.bots || [];
    const bot = botId ? db.bots.find(b => b.id === botId) : null;
    if (botId && !bot) return [404, { error: { code: 404, message: "Chatbot not found" } }];

    if (!botId && method === "GET") return [200, { bots: db.bots }];
    if (!botId && method === "POST") {
      const b = clean({ name: "Assistant", greeting: "Hi! How can I help you today?", instructions: "", color: "#0F7B6C", model: DEFAULT_MODEL, allowedOrigins: [], dailyLimit: 300, enabled: true, ...body });
      Object.assign(b, { id: "bot_" + crypto.randomBytes(8).toString("hex"), createdAt: Date.now() });
      db.bots.push(b); db.__dirty = true;
      return [201, b];
    }
    if (bot && !sub && method === "GET") return [200, bot];
    if (bot && !sub && method === "PATCH") { Object.assign(bot, clean(body, bot), { updatedAt: Date.now() }); db.__dirty = true; return [200, bot]; }
    if (bot && !sub && method === "DELETE") { db.bots = db.bots.filter(b => b.id !== botId); db.__dirty = true; return [200, { deleted: botId }]; }

    if (bot && sub === "conversations" && !convId && method === "GET") {
      const keys = (await listKeys(`convos/${botId}/`)).sort((a, b) => b.at - a.at).slice(0, 25);
      const convos = (await Promise.all(keys.map(k => getJSON(k.key)))).filter(Boolean).map(c => ({
        id: c.id, startedAt: c.startedAt, updatedAt: c.updatedAt || c.startedAt, origin: c.origin, count: c.messages.length,
        preview: (c.messages.find(x => x.role === "user") || {}).content?.slice(0, 120) || "",
      }));
      return [200, { conversations: convos }];
    }
    if (bot && sub === "conversations" && convId && method === "GET") {
      const c = await getJSON(`convos/${botId}/${convId}.json`);
      return c ? [200, c] : [404, { error: { code: 404, message: "Conversation not found" } }];
    }
    return [405, { error: { code: 405, message: "Method not allowed" } }];
  });
  return send(res, code, payload);
}

module.exports = { handle };
