// Vercel Function: every /v1/* request is rewritten here (see vercel.json).
const core = require("../lib/core");
const calls = require("../lib/calls");
const bots = require("../lib/bots");

module.exports = async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = ("/v1/" + String(url.searchParams.get("p") || "").replace(/^\/+|\/+$/g, "")).replace(/\/$/, "");
  try {
    if (p === "/v1/calls" || p.startsWith("/v1/calls/")) await calls.handle(req, res, p, url);
    else if (p === "/v1/bots" || p.startsWith("/v1/bots/") || p === "/v1/health/ai" || p === "/v1/models") await bots.handle(req, res, p);
    else await core.handle(req, res, p);
  } catch (e) {
    console.error(e);
    if (res.headersSent) return res.end();
    res.statusCode = 500; res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: { code: 500, message: "Something went wrong on the server. Try again." } }));
  }
};
