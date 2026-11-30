// Reads a business website: key pages, products (Shopify), and the brand colour.
"use strict";
const dns = require("dns").promises;
const net = require("net");

const MAX_BYTES = 1_500_000, TIMEOUT = 8000, MAX_PAGES = 7;
const UA = "Mozilla/5.0 (compatible; FaheenBot/1.0; +https://faheen.app)";

// ---------- safety: never fetch private or local addresses ----------
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:") && privateIp(v.slice(7));
}
async function assertPublic(u) {
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("Only http and https websites can be read.");
  if (u.port && !["80", "443"].includes(u.port) && !process.env.ALLOW_PRIVATE_FETCH) throw new Error("That website address isn't supported.");
  if (process.env.ALLOW_PRIVATE_FETCH) return; // local development only
  const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => { throw new Error(`Couldn't find a website at ${u.hostname}. Check the address.`); });
  if (!addrs.length || addrs.some(a => privateIp(a.address))) throw new Error("That address points to a private network, so it can't be read.");
}
async function safeFetch(url, accept = "text/html") {
  let u = new URL(url);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(u);
    const r = await fetch(u, { redirect: "manual", headers: { "User-Agent": UA, Accept: accept }, signal: AbortSignal.timeout(TIMEOUT) });
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.get("location")) { u = new URL(r.headers.get("location"), u); continue; }
    if (!r.ok) throw Object.assign(new Error(`The website answered ${r.status}.`), { status: r.status });
    const reader = r.body.getReader(); const chunks = []; let size = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > MAX_BYTES) { reader.cancel(); break; } chunks.push(value); }
    return { url: u.toString(), type: r.headers.get("content-type") || "", text: Buffer.concat(chunks.map(c => Buffer.from(c))).toString("utf8") };
  }
  throw new Error("The website redirected too many times.");
}

// ---------- HTML helpers ----------
const decode = s => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&rsquo;|&lsquo;/g, "'").replace(/&rdquo;|&ldquo;/g, '"').replace(/&ndash;|&mdash;/g, "-").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
const meta = (html, re) => { const m = html.match(re); return m ? decode(m[1]).trim() : ""; };
function pageText(html) {
  return decode(html
    .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/[ \t\r\f\v]+/g, " ").replace(/\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();
}
function links(html, base) {
  const out = new Map();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const u = new URL(decode(m[1]), base);
      if (u.origin !== new URL(base).origin || /\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|mp4)$/i.test(u.pathname)) continue;
      u.hash = ""; u.search = "";
      if (!out.has(u.toString())) out.set(u.toString(), pageText(m[2]).slice(0, 60));
    } catch {}
  }
  return [...out].map(([url, label]) => ({ url, label }));
}
const KEYWORDS = /about|faq|help|contact|shipping|delivery|return|refund|exchange|policy|polic|terms|custom|personal|design|shop|store|collection|product|catalog|pricing|price|plans|services|menu|book|size/i;
function rankLinks(list, home) {
  return list
    .filter(l => l.url !== home && l.url.replace(/\/$/, "") !== home.replace(/\/$/, ""))
    .map(l => ({ ...l, score: (KEYWORDS.test(l.url) ? 3 : 0) + (KEYWORDS.test(l.label) ? 2 : 0) - l.url.split("/").length * 0.3 - (/login|account|cart|checkout|wishlist|search|cdn-cgi/i.test(l.url) ? 10 : 0) }))
    .sort((a, b) => b.score - a.score);
}

// ---------- brand colour ----------
function hexToRgb(h) { h = h.replace("#", ""); if (h.length === 3) h = h.split("").map(c => c + c).join(""); const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function sat([r, g, b]) { const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255; const l = (mx + mn) / 2; return mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1)); }
function lum([r, g, b]) { return (0.299 * r + 0.587 * g + 0.114 * b) / 255; }
const normHex = h => { h = h.toLowerCase(); if (h.length === 4) h = "#" + h.slice(1).split("").map(c => c + c).join(""); return h.slice(0, 7); };
function pickColor(html, css) {
  const theme = meta(html, /<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)["']/i) || meta(html, /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']theme-color["']/i);
  const all = html + "\n" + css;
  // 1. CSS variables named like brand/primary/accent
  for (const m of all.matchAll(/--[\w-]*(?:brand|primary|accent|main|theme)[\w-]*\s*:\s*(#[0-9a-f]{3,8})\b/gi)) {
    const rgb = hexToRgb(normHex(m[1])); if (sat(rgb) > 0.25 && lum(rgb) > 0.08 && lum(rgb) < 0.92) return { color: normHex(m[1]), how: "brand colour in the site's styles" };
  }
  // 2. theme-color meta
  if (/^#[0-9a-f]{3,8}$/i.test(theme)) { const rgb = hexToRgb(normHex(theme)); if (sat(rgb) > 0.2 && lum(rgb) < 0.92) return { color: normHex(theme), how: "the site's theme colour" }; }
  // 3. most used saturated colour
  const counts = new Map();
  for (const m of all.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) { const h = normHex("#" + m[1]); const rgb = hexToRgb(h); if (sat(rgb) > 0.3 && lum(rgb) > 0.1 && lum(rgb) < 0.88) counts.set(h, (counts.get(h) || 0) + 1); }
  for (const m of all.matchAll(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/gi)) { const rgb = [+m[1], +m[2], +m[3]]; if (sat(rgb) > 0.3 && lum(rgb) > 0.1 && lum(rgb) < 0.88) { const h = "#" + rgb.map(x => x.toString(16).padStart(2, "0")).join(""); counts.set(h, (counts.get(h) || 0) + 1); } }
  const best = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (best) return { color: best[0], how: "the colour the site uses most" };
  return { color: null, how: null };
}

// ---------- main ----------
async function readSite(input) {
  let raw = String(input || "").trim();
  if (!/^https?:\/\//i.test(raw)) raw = "https://" + raw;
  let start; try { start = new URL(raw); } catch { throw new Error("That doesn't look like a website address."); }
  const home = await safeFetch(start.toString());
  if (!/html/i.test(home.type) && !/<html/i.test(home.text)) throw new Error("That address isn't a web page.");
  const html = home.text, base = home.url;

  const siteName = meta(html, /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) || meta(html, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i);
  const title = meta(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const description = meta(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || meta(html, /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i);

  // stylesheets for colour (first two, same site or CDN)
  let css = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/gi) || []).join("\n");
  const sheets = [...html.matchAll(/<link[^>]+rel=["']stylesheet["'][^>]*href=["']([^"']+)["']/gi), ...html.matchAll(/<link[^>]+href=["']([^"']+\.css[^"']*)["'][^>]*rel=["']stylesheet["']/gi)].map(m => decode(m[1])).slice(0, 2);
  await Promise.all(sheets.map(async s => { try { css += "\n" + (await safeFetch(new URL(s, base).toString(), "text/css")).text.slice(0, 400000); } catch {} }));
  const brand = pickColor(html, css);

  // other pages
  const candidates = rankLinks(links(html, base), base).slice(0, MAX_PAGES - 1);
  const pages = [{ url: base, title, text: pageText(html).slice(0, 6000) }];
  await Promise.all(candidates.map(async l => {
    try { const p = await safeFetch(l.url); if (/html/i.test(p.type)) pages.push({ url: p.url, title: meta(p.text, /<title[^>]*>([\s\S]*?)<\/title>/i), text: pageText(p.text).slice(0, 4000) }); } catch {}
  }));

  // Shopify-style product feed
  let products = [];
  try {
    const p = await safeFetch(new URL("/products.json?limit=60", base).toString(), "application/json");
    const j = JSON.parse(p.text);
    products = (j.products || []).slice(0, 60).map(x => ({
      name: x.title, type: x.product_type || "",
      price: x.variants?.[0]?.price ? Number(x.variants[0].price) : null,
      options: (x.options || []).filter(o => o.name && o.name !== "Title").map(o => `${o.name}: ${(o.values || []).slice(0, 8).join(", ")}`).join("; "),
      url: new URL(`/products/${x.handle}`, base).toString(),
    }));
  } catch {}

  return { url: base, host: new URL(base).host.replace(/^www\./, ""), siteName, title, description, color: brand.color, colorHow: brand.how, pages, products };
}

module.exports = { readSite };
