// Load .env (AI_GATEWAY_API_KEY and friends) if present, without extra packages.
try { for (const line of require("fs").readFileSync(require("path").join(__dirname, ".env"), "utf8").split(/\r?\n/)) { const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); } } catch {}
// Local dev server: serves public/ and routes /v1/* to the same code Vercel runs. Data goes to data/db.json.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { handle: coreHandle } = require("./lib/core");
const calls = require("./lib/calls");
const bots = require("./lib/bots");
const handle = (req, res, p) => (p === "/v1/calls" || p.startsWith("/v1/calls/")) ? calls.handle(req, res, p, new URL(req.url, "http://x"))
  : (p === "/v1/bots" || p.startsWith("/v1/bots/") || p === "/v1/health/ai" || p === "/v1/models") ? bots.handle(req, res, p)
  : coreHandle(req, res, p);
const PORT = Number(process.env.PORT || 3000);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/v1/")) {
    try { return await handle(req, res, url.pathname.replace(/\/+$/, "")); }
    catch (e) { console.error(e); res.statusCode = 500; return res.end("{}"); }
  }
  const file = path.join(__dirname, "public", url.pathname === "/" ? "index.html" : path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ""));
  if (!file.startsWith(path.join(__dirname, "public")) || !fs.existsSync(file)) { res.statusCode = 404; return res.end("Not found"); }
  res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`MiniSMS dev server on http://localhost:${PORT}`));
