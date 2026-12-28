// "Let's get you started": a four-slide pop-up on the dashboard for new workspaces.
// Opens by itself until the workspace is set up (or the pop-up is dismissed), and from the menu via ?setup=1.
(() => {
  const S = window.FaheenStore, C = window.FaheenCampaigns;
  const forced = new URLSearchParams(location.search).get("setup") === "1";
  const ws = S.get("workspace", null), profile = S.get("profile", {});
  if (!forced && (S.guest || (ws && ws.name) || S.get("welcomeDismissed", false))) return;

  const svg = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const GOALS = [
    ["Marketing", "Offers, launches and reminders", '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1ZM15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12"/>'],
    ["Customer support", "Callbacks, order status, help", '<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4" height="6" rx="1.5"/><rect x="17" y="13" width="4" height="6" rx="1.5"/>'],
    ["OTP and verification", "Login codes by SMS, call or WhatsApp", '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'],
  ];
  const CHANS = [["whatsapp", "WhatsApp", "Most read in India"], ["messaging", "SMS", "Works on every phone"], ["call", "Call", "For urgent or spoken updates"], ["email", "Email", "Receipts and newsletters"]];
  let connected = (S.get("google", {}) || {}).connectedAt ? S.get("google", {}).email || "your Google account" : "";
  const state = { name: (ws && ws.name) || "", you: (ws && ws.you) || profile.name || "", goals: new Set((ws && ws.goals) || ["Marketing"]), channel: (ws && ws.channel) || "whatsapp" };
  const SLIDES = 5; let at = 0;

  const style = document.createElement("style");
  style.textContent = `
  #welcome { width: min(560px, calc(100% - 32px)); max-width: none; }
  #welcome .wl { padding: 24px; position: relative; display: flex; flex-direction: column; gap: 16px; min-height: min(624px, calc(100dvh - 32px)); max-height: calc(100dvh - 32px); box-sizing: border-box; }
  #welcome #wlBody { flex: 1; min-height: 0; overflow-y: auto; align-content: start; }
  #welcome .wl-err:empty { display: none; }
  @media (max-width: 600px) { #welcome .wl { padding: 16px; } #welcome .wl-foot { gap: 8px; } }
  #welcome .wl-x { position: absolute; top: 16px; right: 16px; width: 36px; height: 36px; border: 0; border-radius: 8px; background: transparent; color: var(--text-secondary); display: grid; place-items: center; cursor: pointer; }
  #welcome .wl-x:hover { background: var(--bg-hover); color: var(--text); } #welcome .wl-x svg { width: 20px; height: 20px; }
  #welcome h2 { margin: 0; padding-right: 40px; font-size: var(--t-xl); }
  #welcome .wl-lede { margin: 0; color: var(--text-secondary); }
  #welcome .wl-hero { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  #welcome .wl-hero li { display: flex; gap: 8px; align-items: center; font-size: var(--t-sm); }
  #welcome .wl-hero svg { width: 16px; height: 16px; color: var(--accent); flex: none; }
  #welcome .field { display: grid; gap: 8px; } #welcome .field label { font-weight: 600; font-size: var(--t-sm); }
  #welcome .wl-ch { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  #welcome .wl-ch button { text-align: left; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--bg-surface); padding: 16px; font: inherit; color: inherit; cursor: pointer; display: grid; gap: 4px; }
  #welcome .wl-ch button:hover { border-color: var(--text); }
  #welcome .wl-ch button[aria-pressed="true"], #welcome .wl-ch button[aria-checked="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); background: var(--accent-wash); }
  #welcome .wl-ch b { font-size: var(--t-sm); } #welcome .wl-ch span { font-size: var(--t-xs, 12px); color: var(--text-secondary); }
  #welcome .wl-ch .ic { width: 32px; height: 32px; border-radius: 8px; background: var(--bg-sunken); display: grid; place-items: center; margin-bottom: 4px; } #welcome .wl-ch .ic svg { width: 16px; height: 16px; }
  #welcome .wl-perm { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  #welcome .wl-perm li { display: grid; grid-template-columns: 32px 1fr; gap: 12px; align-items: start; padding: 12px; border: 1px solid var(--border); border-radius: 8px; }
  #welcome .wl-perm .ic { width: 32px; height: 32px; border-radius: 8px; background: var(--bg-sunken); display: grid; place-items: center; } #welcome .wl-perm .ic svg { width: 16px; height: 16px; }
  #welcome .wl-perm b { display: block; font-size: var(--t-sm); } #welcome .wl-perm span { font-size: 12px; color: var(--text-secondary); }
  #welcome .wl-g { justify-self: start; } #welcome .wl-g svg { width: 16px; height: 16px; }
  #welcome .wl-note { margin: 0; font-size: 12px; color: var(--text-secondary); }
  #welcome .wl-ok { margin: 0; font-size: var(--t-sm); color: var(--accent-text); font-weight: 600; }
  #welcome .wl-err { margin: 0; color: var(--danger-text); font-size: var(--t-sm); min-height: 1em; }
  #welcome .wl-foot { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 16px; }
  #welcome .wl-foot .btn:first-child { justify-self: start; } #welcome .wl-foot .btn:last-child { justify-self: end; }
  #welcome #wlBody { display: grid; gap: 16px; } #welcome #wlBody > h2 + .wl-lede { margin-top: -8px; }
  #welcome .dots { display: flex; gap: 8px; justify-content: center; }
  #welcome .dots i { width: 8px; height: 8px; border-radius: 4px; background: var(--border-strong); transition: width var(--base) var(--ease-out), background var(--base); }
  #welcome .dots i.on { width: 24px; background: var(--accent); }
  @media (prefers-reduced-motion: reduce) { #welcome .dots i { transition: none; } }`;
  document.head.append(style);

  const dlg = document.createElement("dialog"); dlg.id = "welcome"; dlg.setAttribute("aria-labelledby", "wlTitle");
  dlg.innerHTML = `<div class="wl">
    <button class="wl-x" type="button" id="wlClose" aria-label="Close">${svg('<path d="M18 6 6 18M6 6l12 12"/>')}</button>
    <div id="wlBody"></div>
    <p class="wl-err" id="wlErr" role="alert"></p>
    <div class="wl-foot"><button class="btn ghost" type="button" id="wlCancel">Cancel</button><div class="dots" aria-hidden="true">${"<i></i>".repeat(SLIDES)}</div><button class="btn primary" type="button" id="wlNext">Next</button></div>
  </div>`;
  document.body.append(dlg);
  const $ = id => dlg.querySelector("#" + id);

  function slide() {
    const tick = svg('<path d="M20 6 9 17l-5-5"/>');
    $("wlErr").textContent = "";
    $("wlBody").innerHTML = [
      `<h2 id="wlTitle">Let's get you started</h2><p class="wl-lede">A few quick steps and your workspace is ready. You can change any of it later.</p>
       <ul class="wl-hero"><li>${tick}Connect your Google account</li><li>${tick}Name your workspace</li><li>${tick}Choose who it's for</li><li>${tick}Pick your first channel</li></ul>`,
      `<h2 id="wlTitle">Connect your Google account</h2><p class="wl-lede">Faheen runs on your own Google account, so your data and AI costs stay yours.</p>
       <ul class="wl-perm">
         <li><span class="ic">${svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>')}</span><div><b>Send email from your Gmail</b><span>Campaign emails go out from your address. Faheen never reads your inbox.</span></div></li>
         <li><span class="ic">${svg('<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>')}</span><div><b>Save your data in your own Firebase</b><span>Customers, chats and flows are kept in a project Faheen creates in your account.</span></div></li>
         <li><span class="ic">${svg('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/>')}</span><div><b>Use Gemini from your account</b><span>The chatbot's AI is billed to your Google account, with free daily use.</span></div></li>
       </ul>
       ${connected ? `<p class="wl-ok" role="status">✓ Connected as ${esc(connected)}</p>` : `<button class="btn wl-g" type="button" id="wlGoogle"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FBBC05" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#EA4335" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#34A853" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#4285F4" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>Connect Google account</button><p class="wl-note" id="wlProg" role="status">The Faheen team only sees counts, like how many messages you sent, never what they say.</p>`}`,
      `<h2 id="wlTitle">Name your workspace</h2><p class="wl-lede">Usually your business name. Customers see it on messages and the chatbot.</p>
       <div class="field"><label for="wlWs">Workspace name</label><input id="wlWs" maxlength="40" placeholder="Desnio Sense" autocomplete="organization" value="${esc(state.name)}"></div>
       <div class="field"><label for="wlYou">Your name</label><input id="wlYou" maxlength="40" autocomplete="name" value="${esc(state.you)}"></div>`,
      `<h2 id="wlTitle">Who is this for?</h2><p class="wl-lede">Each pick becomes a campaign, so its files and reports stay together. Pick one or more.</p>
       <div class="wl-ch" role="group" aria-label="Goals">${GOALS.map(([n, d, ic]) => `<button type="button" data-goal="${n}" aria-pressed="${state.goals.has(n)}"><span class="ic">${svg(ic)}</span><b>${n}</b><span>${d}</span></button>`).join("")}</div>`,
      `<h2 id="wlTitle">Pick your first channel</h2><p class="wl-lede">Where should your first flow reach people? You can add the others any time.</p>
       <div class="wl-ch" role="radiogroup" aria-label="First channel">${CHANS.map(([id, n, d]) => `<button type="button" role="radio" data-ch="${id}" aria-checked="${state.channel === id}"><b>${n}</b><span>${d}</span></button>`).join("")}</div>`,
    ][at];
    dlg.querySelectorAll(".dots i").forEach((d, i) => d.classList.toggle("on", i === at));
    $("wlNext").textContent = at === SLIDES - 1 ? "Finish" : "Next";
    const first = $("wlBody").querySelector("input, button"); (first || $("wlNext")).focus();
  }

  function save() { if (at === 2) { state.name = $("wlWs").value.trim(); state.you = $("wlYou").value.trim(); } }
  function close() { S.set("welcomeDismissed", true); dlg.close(); if (forced) history.replaceState(null, "", location.pathname); }

  $("wlBody").addEventListener("click", async e => {
    if (e.target.closest("#wlGoogle")) {
      const b = $("wlBody").querySelector("#wlGoogle"); b.disabled = true; $("wlErr").textContent = "";
      try { const m = await import("./google-connect.js"); const gacc = await m.setUp(t => { const p = $("wlBody").querySelector("#wlProg"); if (p) p.textContent = t; }); connected = gacc.email || "your Google account"; S.track("google_connected"); slide(); }
      catch (err) { $("wlErr").textContent = err.message; S.track("error", "connect"); b.disabled = false; const p = $("wlBody").querySelector("#wlProg"); if (p) p.textContent = ""; }
      return;
    }
    const g = e.target.closest("[data-goal]");
    if (g) { const n = g.dataset.goal; state.goals.has(n) ? state.goals.delete(n) : state.goals.add(n); g.setAttribute("aria-pressed", state.goals.has(n)); }
    const c = e.target.closest("[data-ch]");
    if (c) { state.channel = c.dataset.ch; $("wlBody").querySelectorAll("[data-ch]").forEach(b => b.setAttribute("aria-checked", b === c)); }
  });
  $("wlNext").onclick = () => {
    save();
    if (at === 2 && !state.name) { $("wlErr").textContent = "Give your workspace a name."; $("wlWs").focus(); return; }
    if (at === 3 && !state.goals.size) { $("wlErr").textContent = "Pick at least one."; return; }
    if (at < SLIDES - 1) { at++; return slide(); }
    S.track("workspace_setup");
    S.set("workspace", { name: state.name, you: state.you, goals: [...state.goals], channel: state.channel, at: Date.now() });
    if (state.you) S.set("profile", Object.assign({}, S.get("profile", {}), { name: state.you }));
    [...state.goals].forEach(g => C && C.addCampaign(g));
    location.replace("dashboard.html");
  };
  $("wlCancel").onclick = close; $("wlClose").onclick = close;
  dlg.addEventListener("cancel", e => { e.preventDefault(); close(); });
  dlg.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); $("wlNext").click(); }
    if (e.target.closest('[role="radiogroup"]') && /Arrow/.test(e.key)) {
      const bs = [...$("wlBody").querySelectorAll("[data-ch]")], i = bs.indexOf(e.target), d = /Right|Down/.test(e.key) ? 1 : -1;
      const n = bs[(i + d + bs.length) % bs.length]; e.preventDefault(); n.click(); n.focus();
    }
  });
  dlg.showModal(); slide();
})();
