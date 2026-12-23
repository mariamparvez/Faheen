// Notifications in the top bar. Every item comes from the workspace's own data at the moment you open it:
// flows below their goal, chatbot leads, orders and bookings waiting, drafts, the chatbot plan, and Google not connected.
// Read state is kept per notification id, so an item comes back only if something new happens.
(() => {
  const S = window.FaheenStore; if (!S) return;
  const bell = document.getElementById("tnBell"), menu = document.getElementById("tnBellMenu"), dot = document.getElementById("bellDot");
  if (!bell || !menu) return;
  const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const IC = {
    down: '<path d="M3 7l6 6 4-4 8 8"/><path d="M14 17h7v-7"/>',
    lead: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M19 8v6M16 11h6"/>',
    order: '<path d="M6 7h12l-1 13H7L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
    cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>',
    draft: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/>',
    card: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/>',
    google: '<circle cx="12" cy="12" r="9"/><path d="M12 12h5a5 5 0 1 1-1.5-3.5"/>',
  };
  const ago = t => { if (!t) return ""; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  let mem = new Set(); // demo view: nothing is saved
  const read = () => S.guest ? new Set(mem) : new Set(S.get("notifRead", []) || []);
  const markRead = ids => { if (S.guest) mem = new Set(ids); else S.set("notifRead", [...ids].slice(-200)); };

  let plan = null;
  const loadPlan = () => import("./billing.js").then(b => b.status().then(s => { plan = { ...s, days: b.daysLeft(s) }; })).catch(() => {});
  const SRC = document.currentScript && document.currentScript.src;

  async function items() {
    const out = [], C = window.FaheenCampaigns || await new Promise(ok => { const sc = document.createElement("script"); sc.src = new URL("campaigns.js", SRC).href; sc.onload = () => ok(window.FaheenCampaigns); sc.onerror = () => ok(null); document.head.append(sc); });
    if (C) for (const c of C.all()) for (const f of c.flows) {
      if (f.status === "Live" && f.goal && f.rate < f.goal) out.push({ id: `goal:${f.id}:${f.rate}`, icon: "down", tone: "attn", title: `${f.name} is below its goal`, sub: `${f.rate}% ${f.metric || "rate"}, goal ${f.goal}% · ${c.name}`, href: `flow.html?id=${encodeURIComponent(f.id)}&step=2` });
      if (f.status === "Draft") out.push({ id: `draft:${f.id}:${f.updatedAt || 0}`, icon: "draft", title: `Finish your draft: ${f.name || "Untitled flow"}`, sub: `Saved in ${c.name}. Pick up where you left off.`, href: `flow.html?id=${encodeURIComponent(f.id)}&step=${f.resumeStep || 2}`, at: f.updatedAt });
    }
    const crm = S.get("crm", []) || [];
    for (const [type, icon, word] of [["Lead", "lead", "new lead"], ["Order", "order", "new order"], ["Booking", "cal", "new booking"]]) {
      const fresh = crm.filter(r => r.type === type && r.status === "New");
      if (fresh.length) { const latest = Math.max(...fresh.map(r => r.createdAt || 0)); out.push({ id: `crm:${type}:${latest}`, icon, tone: "good", title: `${fresh.length} ${word}${fresh.length > 1 ? "s" : ""} from your chatbot`, sub: fresh.slice(0, 2).map(r => r.name || "Visitor").join(", ") + (fresh.length > 2 ? ` and ${fresh.length - 2} more` : ""), href: `crm.html?view=table&type=${type}`, at: latest }); }
    }
    if (plan) {
      if (plan.state === "trial" && plan.days <= 2) out.push({ id: `plan:trial:${plan.days}`, icon: "card", tone: "attn", title: `Your free trial ends in ${plan.days} day${plan.days === 1 ? "" : "s"}`, sub: "Set up AutoPay so the chatbot keeps answering. ₹150 a month.", href: "settings.html#plan", at: plan.trialEndsAt - plan.days * 86400000 });
      if (!plan.botActive) out.push({ id: `plan:paused:${plan.state}`, icon: "card", tone: "bad", title: "Your chatbot is paused", sub: plan.state === "payment-failed" ? "The last ₹150 payment didn't go through. Update AutoPay." : "The free trial has ended. Set up AutoPay to switch it back on.", href: "settings.html#plan", at: plan.trialEndsAt });
    }
    if (!S.guest && !(S.get("google", {}) || {}).connectedAt && (S.get("workspace", null) || {}).name) out.push({ id: "google:connect", icon: "google", title: "Connect your Google account", sub: "Send email from your Gmail and keep your data in your own Firebase.", href: "settings.html#google" });
    return out.sort((a, b) => (b.at || Infinity) - (a.at || Infinity));
  }

  async function paint(open) {
    const list = await items(), seen = read(), unread = list.filter(n => !seen.has(n.id));
    dot.hidden = !unread.length; dot.textContent = unread.length > 9 ? "9+" : unread.length || "";
    bell.setAttribute("aria-label", unread.length ? `Notifications, ${unread.length} new` : "Notifications");
    if (!open) return;
    menu.innerHTML = `<div class="nt-head"><b>Notifications</b>${unread.length ? `<button type="button" id="ntAll">Mark all as read</button>` : ""}</div>` +
      (list.length ? `<ul class="nt-list">${list.map(n => `<li class="${seen.has(n.id) ? "" : "new"}"><a href="${n.href}" data-nid="${esc(n.id)}"><span class="nt-ic ${n.tone || ""}">${svg(IC[n.icon])}</span><span class="nt-tx"><b>${esc(n.title)}</b><span>${esc(n.sub)}</span>${n.at ? `<time>${ago(n.at)}</time>` : ""}</span></a></li>`).join("")}</ul>`
        : `<p class="nt-empty">You're all caught up. New leads, flows below their goal and plan reminders show up here.</p>`);
    const all = menu.querySelector("#ntAll");
    if (all) all.onclick = e => { e.stopPropagation(); markRead(list.map(n => n.id)); paint(true); };
    menu.querySelectorAll("[data-nid]").forEach(a => a.addEventListener("click", () => { const r = read(); r.add(a.dataset.nid); markRead(r); }));
  }
  bell.addEventListener("click", () => { if (!menu.hidden) paint(true); });
  loadPlan().then(() => paint(false)); paint(false);
  window.FaheenNotify = { refresh: () => paint(!menu.hidden) };
})();
