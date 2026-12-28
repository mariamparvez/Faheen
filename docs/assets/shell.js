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
  const GOOGLE_CLIENT_ID = "794503593661-mlgic4vcvt9jgksjr83sj0tcce8o646n.apps.googleusercontent.com";
  // Faheen's own Meta app (developers.facebook.com) and its WhatsApp Embedded Signup configuration id.
  // Empty = WhatsApp connecting runs in test mode until Meta approves the app.
  const META_APP_ID = "", WA_CONFIG_ID = "";
  // Faheen's server for WhatsApp (server/ deployed on Vercel). Empty = the WhatsApp page runs as a preview.
  const WA_API = "https://faheen-api.vercel.app";
  const S = {
    guest, billingApi: BILLING_API, adminApi: ADMIN_API, googleClientId: GOOGLE_CLIENT_ID, metaAppId: META_APP_ID, waConfigId: WA_CONFIG_ID, waApi: WA_API,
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
  const SYNCED = ["workspace", "profile", "bot", "crm", "campaigns", "flows", "points"];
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
    wa: '<path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>',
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
  const bare = document.body.dataset.shell === "bare"; // full-width pages (flow builder, all files): top bar plus their own work bar
  const prof = S.get("profile", {});
  const first = (prof.name || (guest ? "John Doe" : "You")).split(" ")[0];
  const initials = (prof.name || (guest ? "John Doe" : "You")).split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
  const avatar = (cls = "") => `<span class="avatar ${cls}" aria-hidden="true">${prof.photo ? `<img src="${prof.photo}" alt="">` : initials}</span>`;
  const CHANNELS = [["call", "call", "Call", "Inbound and outbound calls"], ["whatsapp", "wa", "WhatsApp", "Messages and templates"], ["email", "mail", "Email", "From your own Gmail"], ["messaging", "sms", "Messaging", "SMS and RCS"]];
  const inChannels = page === "channel" && channel !== "rcm";
  const nav = document.createElement("header");
  nav.className = "topnav";
  nav.innerHTML = `
    <div class="tn-left">
      <a class="logo" href="${overview}" aria-label="Faheen, go to dashboard">${LOGO}<span>Faheen</span></a>
      <form class="tn-search" role="search" onsubmit="return false">${svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>')}<input type="search" id="tnSearch" placeholder="Search customers, orders, pages" aria-label="Search Faheen" autocomplete="off"><kbd>Ctrl K</kbd></form>
    </div>
    <nav class="tn-nav" id="tnNav" aria-label="Main">
      <div class="tn-drop"><button type="button" id="tnCh" aria-haspopup="true" aria-expanded="false" aria-controls="tnChMenu"${inChannels ? ' class="current"' : ""}>${svg(I.wa)}Channels${svg('<path d="m6 9 6 6 6-6"/>')}</button>
        <div class="tn-menu" id="tnChMenu" hidden>${CHANNELS.map(([c, icon, label, sub]) => `<a href="channel.html?c=${c}"${page === "channel" && channel === c ? ' aria-current="page"' : ""}>${svg(I[icon])}<span>${label}<small>${sub}</small></span></a>`).join("")}</div></div>
      <a href="chatbot.html"${mainPage === "chatbot" ? ' aria-current="page"' : ""}>${svg(I.bot)}AI chatbot</a>
      <a href="channel.html?c=rcm"${page === "channel" && channel === "rcm" ? ' aria-current="page"' : ""}>${svg(I.plug)}RCM integration</a>
    </nav>
    <div class="tn-right">
      <button class="theme-btn" type="button" data-theme-toggle>${svg(MOON).replace("<svg", '<svg class="moon"')}${svg(SUN).replace("<svg", '<svg class="sun"')}</button>
      <div class="tn-drop"><button class="tn-icon" type="button" id="tnBell" aria-label="Notifications" aria-haspopup="true" aria-expanded="false" aria-controls="tnBellMenu">${svg('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>')}<span class="dot" id="bellDot" hidden></span></button>
        <div class="tn-menu nt" id="tnBellMenu" hidden></div></div>
      ${guest ? "" : (S.get("google", {}) || {}).connectedAt ? `<span class="tn-google ok" title="Google connected as ${String(S.get("google", {}).email || "").replace(/[<>&"]/g, "")}">${svg('<path d="M20 6 9 17l-5-5"/>')}<span>Google connected</span></span>` : `<a class="btn tn-google" href="dashboard.html?setup=1&step=google"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FBBC05" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#EA4335" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#34A853" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#4285F4" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg><span>Connect Google</span></a>`}
      <div class="tn-drop"><button class="tn-me" type="button" id="tnMe" aria-haspopup="true" aria-expanded="false" aria-controls="tnMeMenu">${avatar()}<span class="me-name">${first.replace(/[<>&"]/g, "")}</span>${svg('<path d="m6 9 6 6 6-6"/>')}</button>
        <div class="tn-menu" id="tnMeMenu" hidden>
          <div class="me-card">${avatar("lg")}<div><b>${(prof.name || first).replace(/[<>&"]/g, "")}</b><span>${(prof.email || "").replace(/[<>&"]/g, "")}</span>${prof.role ? `<em>${prof.role}</em>` : ""}</div></div>
          <label class="tn-photo" style="margin:0"><input type="file" accept="image/*" id="tnPhoto" class="sr-only"><span class="btnlike">${svg('<path d="M4 7h3l2-3h6l2 3h3v13H4z"/><circle cx="12" cy="13" r="4"/>')}${prof.photo ? "Change profile photo" : "Add profile photo"}</span></label>
          ${prof.photo ? `<button type="button" id="tnPhotoDel">${svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>')}Remove photo</button>` : ""}
          <hr><a href="files.html">${svg(I.grid)}All files</a><a href="crm.html">${svg('<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 4a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.7"/>')}Customers</a><a href="settings.html"${page === "settings" ? ' aria-current="page"' : ""}>${svg('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z"/>')}Settings</a><a href="dashboard.html?setup=1">${svg(I.ds)}Workspace setup</a>
          <hr><button type="button" id="signOut">${svg(I.out)}${guest ? "Leave demo" : "Sign out"}</button>
        </div></div>
      <button class="tn-icon tn-burger" type="button" aria-label="Open menu" aria-controls="tnNav" aria-expanded="false">${svg(I.menu)}</button>
    </div>`;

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
  main.parentNode.insertBefore(app, main);
  if (bare) app.classList.add("bare");
  app.append(nav, main);
  syncTheme();

  // Menus: Channels and the account menu open on click, close on Escape or a click elsewhere
  // Google just connected: celebrate once
  if (!guest && S.get("googleCelebrate", false)) {
    S.set("googleCelebrate", false);
    const t = document.createElement("div"); t.className = "g-cele"; t.setAttribute("role", "status");
    t.innerHTML = `<span class="g-tick">${svg('<path d="M20 6 9 17l-5-5"/>')}</span><div><b>Google is connected</b><span>Email, data and AI now run on your own account.</span></div>`;
    const quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!quiet) for (let i = 0; i < 18; i++) { const c = document.createElement("i"); c.style.setProperty("--a", (i * 20) + "deg"); c.style.setProperty("--d", (60 + (i % 3) * 22) + "px"); t.querySelector(".g-tick").append(c); }
    document.body.append(t); setTimeout(() => t.classList.add("out"), 4200); setTimeout(() => t.remove(), 4700);
  }
  const menus = [["tnCh", "tnChMenu"], ["tnBell", "tnBellMenu"], ["tnMe", "tnMeMenu"]].map(([b, m]) => [nav.querySelector("#" + b), nav.querySelector("#" + m)]);
  const closeMenus = except => menus.forEach(([b, m]) => { if (m !== except) { m.hidden = true; b.setAttribute("aria-expanded", "false"); } });
  menus.forEach(([b, m]) => b.onclick = e => { e.stopPropagation(); const open = m.hidden; closeMenus(m); m.hidden = !open; b.setAttribute("aria-expanded", String(open)); if (open) m.querySelector("a, button, input")?.focus({ preventScroll: true }); });
  document.addEventListener("click", e => { if (!e.target.closest(".tn-drop")) closeMenus(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { const open = menus.find(([, m]) => !m.hidden); if (open) { closeMenus(); open[0].focus(); } if (nav.querySelector(".tn-nav.open")) { nav.querySelector(".tn-nav").classList.remove("open"); burger.setAttribute("aria-expanded", "false"); } } });
  const burger = nav.querySelector(".tn-burger");
  burger.onclick = () => { const on = nav.querySelector(".tn-nav").classList.toggle("open"); burger.setAttribute("aria-expanded", String(on)); };

  // Notifications (built from the workspace's own data each time the bell opens)
  { const sc = document.createElement("script"); sc.src = new URL("notifications.js", document.currentScript ? document.currentScript.src : location.href).href; document.body.append(sc); }

  // Profile photo: shrunk to 128 px in the browser and kept with the profile (and in the business's own Firebase)
  nav.querySelector("#tnPhoto").onchange = async e => {
    const f = e.target.files[0]; if (!f || !f.type.startsWith("image/")) return;
    const img = await createImageBitmap(f).catch(() => null); if (!img) return;
    const c = document.createElement("canvas"), side = 128, sc = Math.max(side / img.width, side / img.height); c.width = c.height = side;
    c.getContext("2d").drawImage(img, (side - img.width * sc) / 2, (side - img.height * sc) / 2, img.width * sc, img.height * sc);
    S.set("profile", Object.assign({}, S.get("profile", {}), { photo: c.toDataURL("image/jpeg", .85) })); location.reload();
  };
  const del = nav.querySelector("#tnPhotoDel"); if (del) del.onclick = () => { const p = Object.assign({}, S.get("profile", {})); delete p.photo; S.set("profile", p); location.reload(); };

  // Quick search (Ctrl+K or /): customers, orders and pages in one ranked list.
  const PAGES = [["Dashboard", overview], ["All files", "files.html"], ["New flow", "flow.html?step=1"], ["AI chatbot", "chatbot.html"], ["Chatbot builder", "builder.html"],
    ["Add chatbot to website", "install.html"], ["Call", "channel.html?c=call"], ["WhatsApp", "channel.html?c=whatsapp"], ["Email", "channel.html?c=email"],
    ["Messaging · SMS and RCS", "channel.html?c=messaging"], ["RCM integration", "channel.html?c=rcm"], ["Phone numbers", "channel.html?c=numbers"],
    ["Customers", "crm.html?view=table&type=All"], ["Settings", "settings.html"], ["Workspace setup", "dashboard.html?setup=1"], ["Sign out", "signed-out.html"]]
    .map(([name, href]) => ({ id: "P" + href, name, href, kind: "Page" }));
  let qs = null;
  const SHELL_SRC = document.currentScript && document.currentScript.src;
  async function openSearch(q0 = "") {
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
    input.value = q0; paint(); qs.hidden = false; input.focus();
    document.addEventListener("keydown", keys, true);
  }
  const tns = nav.querySelector("#tnSearch");
  tns.addEventListener("input", () => { const q = tns.value; tns.value = ""; openSearch(q); });
  tns.addEventListener("focus", () => { if (!tns.value) { tns.blur(); openSearch(""); } });
  document.addEventListener("keydown", e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { if (qs && !qs.hidden) return; e.preventDefault(); openSearch(); }
  });

  // Cache: keeps the app shell fast and usable offline (see sw.js).
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register(new URL("../sw.js", SHELL_SRC).href).catch(() => {});
  // Sign out: Google sign-out (or leaving the demo), then the signed-out page.
  nav.querySelector("#signOut").onclick = async () => {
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
