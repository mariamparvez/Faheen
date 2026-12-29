// WhatsApp activity: the filters and rows shared by the "Recent activity" panel and the full activity page.
// Items come from the server's `recent` list: { kind: "test" | "reply", to | from (masked), status, at, reason? }.
// Message text is never stored, so rows show who, when, the template and what happened.

const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  sent: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/>',
  delivered: '<path d="m2 12 5 5L17 7"/><path d="m11 16 1 1L22 7"/>',
  read: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  failed: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>',
  received: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/>',
};
export const STATUS = [["all", "All"], ["sent", "On the way"], ["delivered", "Delivered"], ["read", "Read"], ["failed", "Failed"]];
export const REPLIES = [["all", "All"], ["replied", "Replied"], ["none", "No reply"]];
export const WHEN = [["all", "Any time"], ["today", "Today"], ["7", "7 days"], ["30", "30 days"]];
export const SORT = [["new", "Recently sent"], ["old", "Oldest first"], ["failed", "Failed first"], ["replied", "Replied first"]];
export const FILTERS = () => ({ q: "", status: "all", replies: "all", when: "all", date: "", sort: "new" });
const LABEL = { sent: "On the way", delivered: "Delivered", read: "Read", failed: "Failed", received: "Reply" };

const day0 = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };
export const fmtDay = t => new Date(t).toLocaleDateString("en-IN", { weekday: "short" });
export const fmtDate = t => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
export const fmtTime = t => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

// Mark each sent message whose number later replied.
export function enrich(items) {
  const replies = items.filter(x => x.kind === "reply");
  return items.map(x => x.kind === "reply" ? x : { ...x, replied: replies.some(r => r.from === x.to && r.at > x.at) });
}

export function apply(items, f) {
  const now = Date.now();
  return items.filter(x => {
    if (f.date) { if (day0(x.at) !== day0(new Date(f.date + "T00:00"))) return false; }
    else if (f.when === "today" && day0(x.at) !== day0(now)) return false;
    else if ((f.when === "7" || f.when === "30") && x.at < now - (+f.when) * 864e5) return false;
    if (f.status !== "all" && (x.kind === "reply" || x.status !== f.status)) return false;
    if (f.replies === "replied" && !(x.kind === "reply" || x.replied)) return false;
    if (f.replies === "none" && (x.kind === "reply" || x.replied)) return false;
    if (f.q && !`${x.to || ""} ${x.from || ""} ${x.template || ""}`.toLowerCase().includes(f.q.toLowerCase())) return false;
    return true;
  }).sort((a, b) => {
    const rank = x => f.sort === "failed" ? (x.status === "failed" ? 0 : 1) : f.sort === "replied" ? (x.kind === "reply" || x.replied ? 0 : 1) : 0;
    return rank(a) - rank(b) || (f.sort === "old" ? a.at - b.at : b.at - a.at);
  });
}

// Controls: search users, then a When menu (calendar), a Filter menu (Status, Replies) and Sort. Built once; onChange gets the filter.
const ICC = '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>', ICD = '<path d="m6 9 6 6 6-6"/>';
const ICF = '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>', ICS = '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>', ICQ = '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>';
export function toolbar(el, f, onChange) {
  const group = (key, opts, label) => `<div class="act-group" role="group" aria-label="${label}"><span class="act-k">${label}</span><div class="act-chips">${opts.map(([v, l]) => `<button type="button" data-k="${key}" data-v="${v}">${l}</button>`).join("")}</div></div>`;
  el.innerHTML = `<div class="act-bar">
    <label class="act-search">${ic(ICQ)}<span class="sr-only">Search users</span><input type="search" data-k="q" placeholder="Search users" value="${esc(f.q)}"></label>
    <details class="act-pop act-when"><summary class="btn sm">${ic(ICC)}<span class="act-when-l">Any time</span>${ic(ICD)}</summary>
      <div class="act-menu act-menu-sm"><div class="act-list-opts">${WHEN.map(([v, l]) => `<button type="button" data-k="when" data-v="${v}">${l}</button>`).join("")}</div>
        <label class="act-date">${ic(ICC)}<span class="sr-only">Pick a day</span><input type="date" data-k="date" max="${new Date().toISOString().slice(0, 10)}"></label></div></details>
    <details class="act-pop"><summary class="btn sm">${ic(ICF)}Filter<span class="act-n" hidden></span></summary>
      <div class="act-menu">${group("status", STATUS, "Status")}${group("replies", REPLIES, "Replies")}
        <button type="button" class="linkbtn act-clear">Clear filters</button></div></details>
    <label class="act-sort">${ic(ICS)}<span class="sr-only">Sort</span><select data-k="sort">${SORT.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></label></div>`;
  const pops = [...el.querySelectorAll(".act-pop")];
  const paint = () => {
    el.querySelectorAll("button[data-k]").forEach(b => b.setAttribute("aria-pressed", String(f[b.dataset.k] === b.dataset.v && !(b.dataset.k === "when" && f.date))));
    el.querySelector(".act-date").classList.toggle("on", !!f.date); el.querySelector('[data-k="date"]').value = f.date || "";
    el.querySelector('[data-k="sort"]').value = f.sort;
    el.querySelector(".act-when-l").textContent = f.date ? fmtDate(new Date(f.date + "T00:00")) : (WHEN.find(w => w[0] === f.when) || WHEN[0])[1];
    el.querySelector(".act-when summary").classList.toggle("on", f.when !== "all" || !!f.date);
    const n = (f.status !== "all") + (f.replies !== "all"), badge = el.querySelector(".act-n");
    badge.hidden = !n; badge.textContent = n;
  };
  const change = () => { paint(); onChange(f); };
  el.onclick = e => {
    const b = e.target.closest("button[data-k]");
    if (b) { f[b.dataset.k] = b.dataset.v; if (b.dataset.k === "when") { f.date = ""; pops[0].open = false; } return change(); }
    if (e.target.closest(".act-clear")) { Object.assign(f, { status: "all", replies: "all" }); change(); }
  };
  el.oninput = e => { if (e.target.dataset.k === "q") { f.q = e.target.value.trim(); onChange(f); } };
  el.onchange = e => { const k = e.target.dataset.k; if (k === "date" || k === "sort") { f[k] = e.target.value; if (k === "date") pops[0].open = false; change(); } };
  pops.forEach(p => p.addEventListener("toggle", () => { if (p.open) pops.forEach(o => { if (o !== p) o.open = false; }); }));
  document.addEventListener("click", e => pops.forEach(p => { if (p.open && !p.contains(e.target)) p.open = false; }));
  el.addEventListener("keydown", e => { const p = pops.find(x => x.open); if (e.key === "Escape" && p) { p.open = false; p.querySelector("summary").focus(); } });
  paint();
}

export function row(x) {
  const st = x.kind === "reply" ? "received" : x.status;
  const who = x.kind === "reply" ? `Reply from ${esc(x.from)}` : `${x.template === "hello_world" || !x.template ? "Hello World" : esc(x.template)} to ${esc(x.to)}`;
  const tag = x.replied ? `<span class="act-tag">Replied</span>` : "";
  return `<li class="act-row"><span class="act-ic ${st}">${ic(ICONS[st] || ICONS.sent)}</span>
    <span class="act-main"><b>${who}</b><small>${fmtDay(x.at)}, ${fmtDate(x.at)} · ${fmtTime(x.at)}${x.reason ? " · " + esc(x.reason) : ""}</small></span>
    <span class="act-end">${tag}<span class="badge ${st === "failed" ? "attn" : st === "read" || st === "received" ? "on" : "plain"}">${LABEL[st]}</span></span></li>`;
}

export function rows(el, list, empty = "Nothing matches these filters.") {
  el.innerHTML = list.length ? list.map(row).join("") : `<li class="act-empty">${empty}</li>`;
}

// Preview data, so the design can be judged before any real messages exist.
export function sample() {
  const n = Date.now(), h = 36e5, D = 864e5, P = ["+91 ••••• 0469", "+91 ••••• 2231", "+91 ••••• 7810", "+91 ••••• 5402", "+91 ••••• 9915", "+971 •••• 4410"];
  return [
    { kind: "reply", from: P[0], status: "received", at: n - 0.2 * h },
    { kind: "test", to: P[0], template: "hello_world", status: "read", at: n - 0.5 * h },
    { kind: "test", to: P[1], template: "order_update", status: "delivered", at: n - 2 * h },
    { kind: "test", to: P[2], template: "order_update", status: "sent", at: n - 3 * h },
    { kind: "test", to: P[3], template: "winter_offer", status: "failed", reason: "Number not on WhatsApp", at: n - D - 2 * h },
    { kind: "reply", from: P[4], status: "received", at: n - D - h },
    { kind: "test", to: P[4], template: "winter_offer", status: "read", at: n - D - 4 * h },
    { kind: "test", to: P[5], template: "winter_offer", status: "delivered", at: n - 3 * D },
    { kind: "test", to: P[1], template: "hello_world", status: "read", at: n - 9 * D },
  ];
}
