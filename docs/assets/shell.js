// Faheen app shell: sidebar navigation, mobile menu, AI status and shared storage helpers.
(() => {
  // Interviewer (guest) view: entered once with ?view=interview, kept for this browser tab, read-only demo data.
  if (new URLSearchParams(location.search).get("view") === "interview") { try { sessionStorage.setItem("faheen-guest", "1"); } catch {} }
  const guest = (() => { try { return sessionStorage.getItem("faheen-guest") === "1"; } catch { return false; } })();
  const overview = "dashboard.html";
  // Address of the billing server (server/worker.js) once deployed, e.g. "https://faheen-billing.<you>.workers.dev".
  // Empty = test mode: the ₹150 chatbot plan's trial and AutoPay are simulated in this browser.
  const BILLING_API = "";
  // Super admin portal on Google Cloud Run (admin/server.js), e.g. "https://faheen-admin-xxxx.a.run.app". Empty = no activity counts are sent.
  const ADMIN_API = "";
  // OAuth client ID (Google Cloud → APIs & Services → Credentials) for "Connect your Google account". Empty = connecting is off.
  const GOOGLE_CLIENT_ID = "";
  const S = {
    guest, billingApi: BILLING_API, adminApi: ADMIN_API, googleClientId: GOOGLE_CLIENT_ID,
    get(k, d) { if (guest) return d; try { const v = localStorage.getItem("faheen:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { if (guest) return; try { localStorage.setItem("faheen:" + k, JSON.stringify(v)); } catch {} syncSoon(k); },
  };
  // The chatbot's settings and how they become widget config (shared by builder, install and overview).
  const BOT_DEFAULTS = { name: "Assistant", business: "", color: "#327a6c", greeting: "Hi! How can I help you today?", sugg: "", info: "", wa: "",
    fVoice: true, fActions: true, pBase: 999, pVoice: 499, pActions: 499, position: "right", launcher: "faheen", logo: "" };
  S.bot = () => Object.assign({}, BOT_DEFAULTS, S.get("bot", {}));
  S.widgetConfig = (withKey = true) => {
    const b = S.bot();
    return { name: b.name || "Assistant", business: b.business, color: b.color, greeting: b.greeting, info: b.info,
      suggestions: (b.sugg || "").split(",").map(x => x.trim()).filter(Boolean).slice(0, 4), whatsapp: b.wa,
      key: withKey ? S.get("key", "") : "", owner: S.get("profile", {}).uid || "", billing: BILLING_API, admin: ADMIN_API, voice: !!b.fVoice, actions: !!b.fActions, position: b.position, launcher: b.launcher, logo: b.logo };
  };
  S.addRecord = rec => {
    const list = S.get("crm", []);
    list.unshift(Object.assign({ id: "R" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), status: "New", notes: "", createdAt: Date.now(), source: "Chatbot", history: [] }, rec));
    S.set("crm", list);
  };
  // Activity counts for the super admin (never content): S.track("message_sent", "whatsapp", 3)
  let queue = [], flushT;
  S.track = (type, channel, n = 1) => {
    if (guest || !ADMIN_API) return;
    queue.push(channel ? { type, channel, n } : { type, n }); clearTimeout(flushT); flushT = setTimeout(flush, 3000);
  };
  async function flush() {
    const events = queue.splice(0, 50); if (!events.length) return;
    try {
      const { connectAuth } = await import("./portal-auth.js"); const { auth } = await connectAuth(); if (!auth.currentUser) return;
      await fetch(ADMIN_API.replace(/\/$/, "") + "/v1/events", { method: "POST", keepalive: true, headers: { "content-type": "application/json", authorization: "Bearer " + await auth.currentUser.getIdToken() }, body: JSON.stringify({ events, workspace: (S.get("workspace", {}) || {}).name || "" }) });
    } catch {}
    if (queue.length) flush();
  }
  addEventListener("pagehide", flush);
  addEventListener("error", () => S.track("error", "other"));
  // The business's data is mirrored to its own Firebase once Google is connected
  const SYNCED = ["workspace", "bot", "crm", "campaigns", "flows", "points"];
  let syncT; const syncSoon = k => { if (guest || !SYNCED.includes(k)) return; clearTimeout(syncT); syncT = setTimeout(async () => {
    try { if (!(S.get("google", {}) || {}).connectedAt) return; const m = await import("./google-connect.js"); await m.push([k]); } catch {} }, 1500); };
  window.FaheenStore = S;

  // One-time move: records the bot saved before the CRM existed become CRM records.
  (function migrate() {
    const acts = S.get("acts", []).filter(a => !a.synced), crm = S.get("crm", []);
    if (!acts.length) return;
    const have = new Set(crm.map(r => r.id).concat(crm.map(r => r.orderId).filter(Boolean)));
    const moved = [];
    acts.forEach(a => {
      const parts = (a.title || "").split(" · ");
      let rec = null;
      if (a.kind === "Order") {
        const [orderId, name, total] = parts;
        if (have.has(orderId)) return;
        const [itemsTxt, rest = ""] = (a.detail || "").split(" → ");
        const [address, phone] = rest.split(" · ");
        rec = { type: "Order", orderId, name, total: Number(String(total || "").replace(/[^\d.]/g, "")) || 0, address: address || "", phone: phone || "", interest: "",
          items: (itemsTxt || "").split(", ").filter(Boolean).map(t => { const m = t.match(/^(\d+) × (.+?)(?: \((.+)\))?$/); return m ? { quantity: +m[1], product: m[2], option: m[3] || "" } : { quantity: 1, product: t }; }) };
      } else if (a.kind === "Lead") {
        rec = { type: "Lead", name: parts[0], phone: parts.find(p => /\d{6,}/.test(p)) || "", email: parts.find(p => p.includes("@")) || "", interest: a.detail || "" };
      } else if (a.kind === "Booking") {
        const [reason, phone] = (a.detail || "").split(" · ");
        rec = { type: "Booking", name: parts[0], when: parts[1] || "", interest: reason || "Appointment", phone: phone || "" };
      } else if (a.kind === "Handoff") rec = { type: "Handoff", name: "Visitor", interest: a.detail || "" };
      const id = "A" + (a.at || 0).toString(36);
      if (rec && !have.has(id)) moved.push(Object.assign({ id, status: "New", notes: "", createdAt: a.at || Date.now(), source: "Chatbot" }, rec));
    });
    if (moved.length) S.set("crm", [...crm, ...moved].sort((x, y) => y.createdAt - x.createdAt));
    S.set("acts", S.get("acts", []).map(a => Object.assign(a, { synced: true })));
  })();

  const LOGO = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M7 3h26a6 6 0 0 1 6 6v15a6 6 0 0 1-6 6H18l-8 7v-7H7a6 6 0 0 1-6-6V9a6 6 0 0 1 6-6Z" fill="#327a6c"/><g transform="translate(4.12 27.50) scale(0.02951 -0.02951)" fill="#fff"><path d="M268 0Q174 0 119.5 54.0Q65 108 65 203.5Q65 230.5 69.2 258.2Q73.5 286 81.5 311.8Q89.5 337.5 99.5 357.5H248.5Q241.5 326.5 237.5 294.5Q233.5 262.5 233.5 230.5Q233.5 187.5 259.5 160.8Q285.5 134 327.5 134H572Q555 150 542.0 170.5Q529 191 521.8 215.2Q514.5 239.5 514.5 265.5Q514.5 336.5 550.2 388.8Q586 441 653.8 469.8Q721.5 498.5 817.5 498.5H1011V0ZM842 134V364.5H820.5Q778.5 364.5 748.0 351.5Q717.5 338.5 701.0 312.8Q684.5 287 684.5 248.5Q684.5 213.5 701.8 187.5Q719 161.5 749.0 147.8Q779 134 815.5 134Z"/><path d="M754.5 588.5Q721.0 588.5 701.2 610.0Q681.5 631.5 681.5 667.0Q681.5 704.0 700.5 724.8Q719.5 745.5 754.5 745.5Q788.0 745.5 807.2 725.0Q826.5 704.5 826.5 667.0Q826.5 630.5 806.8 609.5Q787.0 588.5 754.5 588.5Z"/></g></svg>';
  const I = {
    home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
    bot: '<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/>',
    sms: '<path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8m-8 3h5"/>',
    crm: '<path d="M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1"/><circle cx="9.5" cy="7.5" r="3.5"/><path d="M21 19v-1a4 4 0 0 0-3-3.9M16 4.1a3.5 3.5 0 0 1 0 6.8"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/>',
    flow: '<rect x="3" y="3" width="7" height="6" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/><path d="M6.5 9v3a3 3 0 0 0 3 3H14"/>',
    call: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/>',
    wa: '<path d="M3.5 20.5 5 16a8.5 8.5 0 1 1 3 3Z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-2-2l.8-1-1-2Z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v5"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    out: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10"/>',
    ds: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5C21 6.6 17 3 12 3Z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15.5" cy="7.5" r="1"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  };
  // Light / dark theme: stored per device, otherwise follows the system setting
  const MOON = '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/>';
  const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
  const theme = () => document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const syncTheme = () => document.querySelectorAll("[data-theme-toggle]").forEach(b => {
    const next = theme() === "dark" ? "light" : "dark";
    b.setAttribute("aria-label", `Switch to ${next} mode`); b.title = `Switch to ${next} mode`;
    const l = b.querySelector(".theme-label"); if (l) l.textContent = next === "dark" ? "Dark mode" : "Light mode";
  });
  const setTheme = t => { document.documentElement.dataset.theme = t; try { localStorage.setItem("faheen-theme", t); } catch (e) {} syncTheme(); document.dispatchEvent(new CustomEvent("faheen:theme", { detail: t })); };
  window.FaheenTheme = { get: theme, set: setTheme, toggle: () => setTheme(theme() === "dark" ? "light" : "dark") };
  document.addEventListener("click", e => { if (e.target.closest && e.target.closest("[data-theme-toggle]")) window.FaheenTheme.toggle(); });
  const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const page = document.body.dataset.page || "";
  const newLeads = S.get("crm", []).filter(r => r.status === "New" && (r.type === "Lead" || r.type === "Order" || r.type === "Booking")).length;
  const key = S.get("key", "");
  const ai = guest ? "Gemini" : key ? (/^sk-ant-/.test(key) ? "Claude" : "Gemini") : "";
  const mainPage = page === "install" || page === "builder" ? "chatbot" : page === "flow" ? "files" : page;
  const channel = new URLSearchParams(location.search).get("c");
  const link = (href, id, icon, label, extra = "") => `<a href="${href}"${mainPage === id ? ` aria-current="${page === id ? "page" : "true"}"` : ""}>${svg(I[icon])}<span>${label}</span>${extra}</a>`;

  const chan = (c, icon, label) => `<a href="channel.html?c=${c}"${page === "channel" && channel === c ? ' aria-current="page"' : ""}>${svg(I[icon])}<span>${label}</span></a>`;
  const bare = document.body.dataset.shell === "bare"; // full-width pages with a breadcrumb instead of the sidebar
  const side = document.createElement("aside");
  side.className = "sidebar"; side.id = "sidebar"; side.setAttribute("aria-label", "Faheen");
  side.innerHTML = `
    <div class="side-top"><a class="logo" href="${overview}">${LOGO}<span>Faheen</span></a><button class="side-toggle" type="button" aria-controls="sidebar" aria-expanded="true" aria-label="Collapse sidebar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path class="chev" d="M15.5 10 13.5 12l2 2"/></svg></button></div>
    <nav class="side-nav" aria-label="Main">
      ${link(overview, "overview", "grid", "Dashboard")}
    </nav>
    <p class="side-label">Channels</p>
    <nav class="side-nav" aria-label="Channels">
      ${["call:call:Call", "whatsapp:wa:WhatsApp", "email:mail:Email", "messaging:sms:Messaging"].map(x => { const [c, icon, label] = x.split(":"); return chan(c, icon, label); }).join("")}
      ${link("chatbot.html", "chatbot", "bot", "AI chatbot")}
      ${chan("rcm", "plug", "RCM integration")}
    </nav>
    <div class="side-foot">
      ${document.querySelector("[data-theme-slot]") ? "" : `<button class="side-out" type="button" data-theme-toggle>${svg(MOON).replace("<svg", '<svg class="moon"')}${svg(SUN).replace("<svg", '<svg class="sun"')}<span class="theme-label">Dark mode</span></button>`}
      <button class="side-out" type="button" id="signOut">${svg(I.out)}<span>${guest ? "Leave demo" : "Sign out"}</span></button>
    </div>`;


  document.querySelectorAll("[data-theme-slot]").forEach(slot => slot.insertAdjacentHTML("afterbegin", `<button class="theme-btn" type="button" data-theme-toggle>${svg(MOON).replace("<svg", '<svg class="moon"')}${svg(SUN).replace("<svg", '<svg class="sun"')}</button>`));

  const bar = document.createElement("header");
  bar.className = "mobile-bar";
  bar.innerHTML = `<button class="menu-btn" type="button" aria-label="Open menu" aria-controls="sidebar" aria-expanded="false">${svg(I.menu)}</button><a class="logo" href="${overview}">${LOGO}<span>Faheen</span></a>`;

  const main = document.querySelector("main");
  if (mainPage === "chatbot") {
    const builderNav = document.createElement("nav");
    builderNav.className = "builder-nav";
    builderNav.setAttribute("aria-label", "Chatbot builder");
    builderNav.innerHTML = `
      <a href="chatbot.html"${page === "chatbot" ? ' aria-current="page"' : ""}>Overview</a>
      <a href="builder.html"${page === "builder" ? ' aria-current="page"' : ""}>Build chatbot</a>
      <a href="install.html"${page === "install" ? ' aria-current="page"' : ""}>Add to website</a>`;
    main.prepend(builderNav);
  }
  const app = document.createElement("div"); app.className = "app";
  const col = document.createElement("div"); col.style.minWidth = "0";
  main.parentNode.insertBefore(app, main);
  if (bare) { app.classList.add("bare"); col.append(main); app.append(col); }
  else { col.append(bar, main); app.append(side, col); }

  syncTheme();

  // Desktop collapse toggle: icon-only rail, remembered on this device
  const tgl = side.querySelector(".side-toggle");
  side.querySelectorAll(".side-nav a, .side-out, .ai-pill, .side-search").forEach(a => a.title = a.textContent.replace(/Ctrl K$/, "").trim());
  const setRail = on => { app.classList.toggle("collapsed", on); tgl.setAttribute("aria-expanded", String(!on)); tgl.setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar"); try { localStorage.setItem("faheen-rail", on ? "1" : "0"); } catch (e) {} };
  try { if (localStorage.getItem("faheen-rail") === "1") setRail(true); } catch (e) {}
  tgl.onclick = () => setRail(!app.classList.contains("collapsed"));

  const btn = bar.querySelector(".menu-btn"); let scrim = null;
  const close = () => { side.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); if (scrim) { scrim.remove(); scrim = null; } };
  btn.onclick = () => {
    side.classList.add("open"); btn.setAttribute("aria-expanded", "true");
    scrim = document.createElement("div"); scrim.className = "scrim"; scrim.onclick = close; document.body.append(scrim);
    side.querySelector("a").focus();
  };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && side.classList.contains("open")) { close(); btn.focus(); } });

  // Quick search (Ctrl+K or /): customers, orders and pages in one ranked list.
  const PAGES = [["Dashboard", overview], ["All files", "files.html"], ["New flow", "flow.html?step=1"], ["AI chatbot", "chatbot.html"], ["Chatbot builder", "builder.html"],
    ["Add chatbot to website", "install.html"], ["Call", "channel.html?c=call"], ["WhatsApp", "channel.html?c=whatsapp"], ["Email", "channel.html?c=email"],
    ["Messaging · SMS and RCS", "channel.html?c=messaging"], ["RCM integration", "channel.html?c=rcm"], ["Phone numbers", "channel.html?c=numbers"],
    ["Customers", "crm.html?view=table&type=All"], ["Settings", "settings.html"], ["Workspace setup", "dashboard.html?setup=1"], ["Sign out", "signed-out.html"]]
    .map(([name, href]) => ({ id: "P" + href, name, href, kind: "Page" }));
  let qs = null;
  const SHELL_SRC = document.currentScript && document.currentScript.src;
  async function openSearch() {
    if (!window.FaheenSearch) { await new Promise((ok, fail) => { const sc = document.createElement("script"); sc.src = new URL("search.js", SHELL_SRC).href; sc.onload = ok; sc.onerror = fail; document.head.append(sc); }); }
    const back = document.activeElement;
    if (!qs) {
      qs = document.createElement("div"); qs.className = "qs"; qs.hidden = true;
      qs.innerHTML = `<div class="qs-box" role="dialog" aria-modal="true" aria-label="Search Faheen">
        <input type="search" placeholder="Search customers, orders, phone numbers, pages…" aria-label="Search" aria-controls="qs-list" aria-autocomplete="list">
        <ul class="qs-list" id="qs-list" role="listbox"></ul><p class="qs-hint">↑ ↓ to move · Enter to open · Esc to close</p></div>`;
      document.body.append(qs);
      qs.onclick = e => { if (e.target === qs) hide(); };
    }
    const input = qs.querySelector("input"), list = qs.querySelector("ul"), H = window.FaheenSearch;
    const recs = S.get("crm", []).map(r => ({ ...r, kind: r.type || "Record", products: (r.items || []).map(i => i.product).join(" "),
      href: `crm.html?view=table&type=All&open=${encodeURIComponent(r.id)}` }));
    const idx = H.index([...PAGES, ...recs], { name: 5, phone: 4, email: 4, orderId: 4, kind: 2, interest: 2, products: 2, address: 1, notes: 1, status: 1 });
    let at = 0, hits = [];
    const paint = () => {
      const q = input.value.trim();
      hits = q ? idx.search(q, { limit: 8 }).map(h => h.doc) : PAGES;
      at = Math.min(at, Math.max(hits.length - 1, 0));
      list.innerHTML = hits.length ? hits.map((d, i) => `<li><a role="option" id="qs-${i}" href="${d.href}" aria-selected="${i === at}"><b>${H.highlight(d.name || "Visitor", q)}</b><small>${H.highlight(d.phone || d.email || d.interest || "", q)}</small><span>${d.kind}${d.status ? " · " + d.status : ""}</span></a></li>`).join("")
        : `<li class="qs-empty">Nothing matches “${q.replace(/[&<>"]/g, "")}”. Try a name, phone number or product.</li>`;
      input.setAttribute("aria-activedescendant", hits.length ? "qs-" + at : "");
    };
    const hide = () => { qs.hidden = true; document.removeEventListener("keydown", keys, true); back && back.focus && back.focus(); };
    const keys = e => {
      if (e.key === "Escape") { e.preventDefault(); hide(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (hits.length) { at = (at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; paint(); list.children[at].scrollIntoView({ block: "nearest" }); } }
      else if (e.key === "Enter" && hits[at] && document.activeElement === input) { e.preventDefault(); location.href = hits[at].href; }
    };
    input.oninput = () => { at = 0; paint(); };
    input.value = ""; paint(); qs.hidden = false; input.focus();
    document.addEventListener("keydown", keys, true);
  }
  const ss = side.querySelector(".side-search"); if (ss) ss.onclick = () => { close(); openSearch(); };
  document.addEventListener("keydown", e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { if (qs && !qs.hidden) return; e.preventDefault(); openSearch(); }
  });

  // Cache: keeps the app shell fast and usable offline (see sw.js).
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register(new URL("../sw.js", SHELL_SRC).href).catch(() => {});
  // Sign out: Google sign-out (or leaving the demo), then the signed-out page.
  side.querySelector("#signOut").onclick = async () => {
    try { sessionStorage.removeItem("faheen-guest"); } catch {}
    if (!guest) { try { const { connectAuth } = await import("./portal-auth.js"); const { auth, sdk } = await connectAuth(); await sdk.signOut(auth); } catch {} }
    location.assign("signed-out.html");
  };
  if (guest) return;
  app.hidden = true;
  const authStatus = document.createElement("p");
  authStatus.className = "page";
  authStatus.setAttribute("role", "status");
  authStatus.textContent = "Checking Google sign-in…";
  app.before(authStatus);
  import("./portal-auth.js").then(async ({ connectAuth, isGoogle, roleOf }) => {
    const { auth, sdk } = await connectAuth();
    sdk.onAuthStateChanged(auth, user => {
      if (!isGoogle(user)) return location.replace("index.html");
      // Keep the signed-in person's name, email and role (Admin or Member) current
      const prof = S.get("profile", {}), role = roleOf(user);
      if (prof.email !== user.email || prof.role !== role || prof.uid !== user.uid) S.set("profile", Object.assign({}, prof, { name: user.displayName || prof.name || "", email: user.email, role, uid: user.uid }));
      document.documentElement.dataset.role = role.toLowerCase();
      try { if (!sessionStorage.getItem("faheen-seen")) { sessionStorage.setItem("faheen-seen", "1"); S.track(prof.uid ? "login" : "signup"); } } catch {}
      app.hidden = false;
      authStatus.remove();
    }, () => { authStatus.textContent = "Google sign-in is unavailable. Refresh to try again."; });
  }).catch(() => { authStatus.textContent = "Google sign-in is unavailable. Refresh to try again."; });
})();
