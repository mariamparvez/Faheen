/* Faheen chat widget. Add to any website:
   <script src="https://YOUR-FAHEEN-DOMAIN/widget.js" data-bot="bot_xxxxxxxxxxxxxxxx" async></script>
   Optional: data-inline="#element" renders the chat inside that element instead of a floating bubble. */
(() => {
  const script = document.currentScript || [...document.querySelectorAll("script[data-bot]")].pop();
  if (!script) return;
  const botId = script.dataset.bot;
  const base = new URL(script.src, location.href).origin;
  const inlineSel = script.dataset.inline;
  if (!/^bot_[0-9a-f]{16}$/.test(botId || "")) return console.warn("Faheen: add a valid data-bot attribute to the widget script.");

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  };
  const convKey = `faheen:${botId}:conversation`;

  const host = document.createElement("div");
  host.setAttribute("data-faheen", botId);
  host.style.setProperty("--c", "#0F7B6C"); host.style.setProperty("--on", "#fff");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
<style>
  :host{all:initial}
  *{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  .launch{position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;background:var(--c);color:var(--on);display:grid;place-items:center;box-shadow:0 6px 20px rgba(0,0,0,.22);z-index:2147483646;transition:transform .15s}
  .launch:hover{transform:scale(1.05)}
  .launch svg{width:26px;height:26px}
  .panel{position:fixed;right:20px;bottom:88px;width:min(380px,calc(100vw - 32px));height:min(560px,calc(100vh - 120px));background:#fff;color:#1C2B36;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.25);display:flex;flex-direction:column;overflow:hidden;z-index:2147483647;transform-origin:bottom right;transition:opacity .16s,transform .16s}
  .panel[hidden]{display:flex;opacity:0;transform:scale(.96) translateY(8px);pointer-events:none;visibility:hidden}
  @media (max-width:480px){.panel:not(.inl){right:0;bottom:0;width:100vw;height:100dvh;border-radius:0}}
  header{background:var(--c);color:var(--on);padding:14px 16px;display:flex;align-items:center;gap:10px}
  header .av{width:34px;height:34px;border-radius:50%;background:rgba(255,255,255,.2);display:grid;place-items:center;flex:none}
  header .av svg{width:18px;height:18px}
  header .nm{font-weight:600;font-size:15px;line-height:1.2}
  header .st{font-size:12px;opacity:.85}
  header .sp{flex:1}
  .ib{background:transparent;border:0;color:inherit;cursor:pointer;width:34px;height:34px;border-radius:8px;display:grid;place-items:center}
  .ib:hover{background:rgba(255,255,255,.15)}
  .ib svg{width:18px;height:18px}
  .log{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:10px;background:#F4F7F9}
  .m{max-width:84%;padding:9px 13px;border-radius:14px;font-size:14.5px;line-height:1.5;white-space:pre-wrap;word-wrap:break-word}
  .m a{color:inherit}
  .bot{align-self:flex-start;background:#fff;border:1px solid #E1E7EC;border-bottom-left-radius:4px}
  .me{align-self:flex-end;background:var(--c);color:var(--on);border-bottom-right-radius:4px}
  .err{align-self:center;background:#FDECEA;color:#8C1D18;font-size:13px;border-radius:10px}
  .typing{display:inline-flex;gap:4px;padding:12px 14px}
  .typing i{width:6px;height:6px;border-radius:50%;background:#9AA8B3;animation:b 1s infinite}
  .typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}
  @keyframes b{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
  form{display:flex;gap:8px;padding:12px;border-top:1px solid #E1E7EC;background:#fff}
  textarea{flex:1;resize:none;border:1px solid #CBD5DD;border-radius:10px;padding:10px 12px;font-size:15px;line-height:1.4;max-height:120px;color:#1C2B36;outline:none}
  textarea:focus{border-color:var(--c)}
  .send{border:0;border-radius:10px;background:var(--c);color:var(--on);width:44px;cursor:pointer;display:grid;place-items:center;flex:none}
  .send:disabled{opacity:.45;cursor:default}
  .send svg{width:18px;height:18px}
  .chips{display:flex;flex-wrap:wrap;gap:6px;align-self:flex-start;max-width:100%}
  .chip{border:1px solid var(--c);background:#fff;color:#1C2B36;border-radius:999px;padding:6px 12px;font-size:13px;cursor:pointer;text-align:left}
  .chip:hover{background:#F4F7F9}
  .mic{border:1px solid #CBD5DD;border-radius:10px;background:#fff;color:#1C2B36;width:44px;cursor:pointer;display:grid;place-items:center;flex:none}
  .mic svg{width:18px;height:18px}
  .mic.on{background:#B3261E;border-color:#B3261E;color:#fff;animation:pulse 1.2s infinite}
  @keyframes pulse{50%{opacity:.6}}
  .ib[aria-pressed="true"]{background:rgba(255,255,255,.22)}
  .ft{font-size:11px;color:#7A8893;text-align:center;padding:0 0 8px;background:#fff}
  :focus-visible{outline:2px solid var(--c);outline-offset:2px}
  @media (prefers-reduced-motion:reduce){.panel,.launch{transition:none}.typing i,.mic.on{animation:none}}
</style>
<button class="launch" part="launcher" aria-label="Open chat" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></button>
<section class="panel" role="dialog" aria-label="Chat" hidden>
  <header>
    <div class="av" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg></div>
    <div><div class="nm">Assistant</div><div class="st">Usually replies in seconds</div></div>
    <div class="sp"></div>
    <button class="ib spk" type="button" aria-label="Read replies aloud" aria-pressed="false" title="Read replies aloud"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg></button>
    <button class="ib new" type="button" aria-label="Start a new chat" title="New chat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button>
    <button class="ib close" type="button" aria-label="Close chat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
  </header>
  <div class="log" aria-live="polite"></div>
  <form>
    <textarea rows="1" placeholder="Type or tap the mic" aria-label="Message" maxlength="2000"></textarea>
    <button class="mic" type="button" aria-label="Talk to the assistant" aria-pressed="false" title="Talk hands-free" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M12 17v5"/></svg></button>
    <button class="send" type="submit" aria-label="Send message" disabled><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/></svg></button>
  </form>
  <div class="ft">Powered by Faheen · AI replies can be wrong</div>
</section>`;

  const $ = s => root.querySelector(s);
  const panel = $(".panel"), launch = $(".launch"), log = $(".log"), input = $("textarea"), sendBtn = $(".send");
  let bot = null, busy = false, conversationId = store.get(convKey), speakOn = store.get("faheen:speak") === "1", voiceTurn = false;
  const spk = $(".spk"), mic = $(".mic");
  spk.setAttribute("aria-pressed", String(speakOn));
  const canSpeak = "speechSynthesis" in window;
  if (!canSpeak) spk.remove();
  function speak(text) {
    if (!canSpeak || !(speakOn || voiceTurn || convo)) { afterReply(); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/https?:\/\/\S+/g, "the link"));
    u.lang = document.documentElement.lang || navigator.language || "en-IN";
    u.onend = afterReply; u.onerror = afterReply;
    speechSynthesis.speak(u);
  }
  spk && (spk.onclick = () => { speakOn = !speakOn; store.set("faheen:speak", speakOn ? "1" : null); spk.setAttribute("aria-pressed", String(speakOn)); if (!speakOn && canSpeak) speechSynthesis.cancel(); });

  // Hands-free conversation: tap the mic once, talk, hear the reply, and it listens again until you tap to stop.
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, listening = false, convo = false, idle = 0;
  function setMic(on) { mic.classList.toggle("on", on); mic.setAttribute("aria-pressed", String(on)); mic.setAttribute("aria-label", on ? "Stop talking to the assistant" : "Talk to the assistant"); input.placeholder = on ? "Listening… just speak" : "Type or tap the mic"; }
  function listen() {
    if (!convo || listening || busy) return;
    rec = new Rec(); rec.lang = document.documentElement.lang || navigator.language || "en-IN"; rec.interimResults = true; rec.continuous = false;
    let heard = "";
    rec.onresult = e => { heard = [...e.results].map(r => r[0].transcript).join(""); input.value = heard; input.dispatchEvent(new Event("input")); };
    rec.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { stopConvo(); add("error", "Allow microphone access to talk to the assistant."); } };
    rec.onend = () => {
      listening = false;
      if (!convo) return;
      if (heard.trim()) { idle = 0; voiceTurn = true; $("form").requestSubmit(); }
      else if (++idle < 3) setTimeout(listen, 250);   // nothing heard yet: keep listening a little longer
      else { stopConvo(); }
    };
    try { rec.start(); listening = true; } catch { listening = false; }
  }
  function stopConvo() { convo = false; idle = 0; setMic(false); try { rec && rec.stop(); } catch {} if (canSpeak) speechSynthesis.cancel(); }
  function afterReply() { if (convo) setTimeout(function again() { busy ? setTimeout(again, 200) : listen(); }, 300); } // called once the reply has been read out
  if (Rec) {
    mic.hidden = false;
    mic.onclick = () => {
      if (convo) return stopConvo();
      if (canSpeak) speechSynthesis.cancel();
      convo = true; idle = 0; setMic(true); listen();
    };
  }
  function chips(list) {
    if (!list || !list.length) return;
    const wrap = document.createElement("div"); wrap.className = "chips";
    list.forEach(q => { const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.textContent = q; b.onclick = () => { input.value = q; wrap.remove(); $("form").requestSubmit(); }; wrap.append(b); });
    log.append(wrap); log.scrollTop = log.scrollHeight;
  }
  const history = [];

  if (inlineSel) {
    const target = document.querySelector(inlineSel);
    if (!target) return console.warn(`Faheen: no element matches ${inlineSel}`);
    root.append(Object.assign(document.createElement("style"), { textContent: ":host{display:block;height:100%}.panel{position:relative;right:auto;bottom:auto;width:100%;height:100%;box-shadow:none;border:1px solid #D6DDE3}" }));
    panel.classList.add("inl"); panel.hidden = false; launch.remove(); $(".close").remove();
    target.append(host);
  } else document.body.append(host);

  const linkify = el => {
    const text = el.textContent; el.textContent = "";
    text.split(/(https?:\/\/[^\s)]+)/g).forEach((part, i) => {
      if (i % 2) { const a = document.createElement("a"); a.href = part; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = part; el.append(a); }
      else el.append(part);
    });
  };
  function add(role, text) {
    const d = document.createElement("div");
    d.className = "m " + (role === "user" ? "me" : role === "error" ? "err" : "bot");
    d.textContent = text; if (role === "assistant") linkify(d);
    log.append(d); log.scrollTop = log.scrollHeight; return d;
  }
  function reset() {
    conversationId = null; store.set(convKey, null); history.length = 0;
    log.replaceChildren(); if (bot?.greeting) add("assistant", bot.greeting); chips(bot?.suggestions);
  }
  function open(v) {
    panel.hidden = !v; launch.setAttribute("aria-expanded", v); launch.setAttribute("aria-label", v ? "Close chat" : "Open chat");
    if (v) setTimeout(() => input.focus(), 50);
  }
  launch.onclick = () => open(panel.hidden);
  $(".close") && ($(".close").onclick = () => { open(false); launch.focus(); });
  $(".new").onclick = () => { reset(); input.focus(); };
  root.addEventListener("keydown", e => { if (e.key === "Escape" && !inlineSel) { open(false); launch.focus(); } });
  input.addEventListener("input", () => { sendBtn.disabled = busy || !input.value.trim(); input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 120) + "px"; });
  input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("form").requestSubmit(); } });

  $("form").onsubmit = async e => {
    e.preventDefault();
    const text = input.value.trim(); if (!text || busy) return;
    busy = true; sendBtn.disabled = true; input.value = ""; input.style.height = "auto";
    root.querySelectorAll(".chips").forEach(c => c.remove()); if (canSpeak) speechSynthesis.cancel();
    add("user", text);
    const typing = document.createElement("div"); typing.className = "m bot typing"; typing.innerHTML = "<i></i><i></i><i></i>"; log.append(typing); log.scrollTop = log.scrollHeight;
    let bubble = null, reply = "";
    try {
      const r = await fetch(`${base}/v1/bots/${botId}/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: text, conversationId }) });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new Error(j.error?.message || "Couldn't send your message. Try again."); }
      const reader = r.body.getReader(), dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i).replace(/^data:\s*/, ""); buf = buf.slice(i + 2);
          let d; try { d = JSON.parse(chunk); } catch { continue; }
          if (d.conversationId) { conversationId = d.conversationId; store.set(convKey, conversationId); }
          if (d.error) throw new Error(d.error);
          if (d.delta) { if (!bubble) { typing.remove(); bubble = add("assistant", ""); } reply += d.delta; bubble.textContent = reply; log.scrollTop = log.scrollHeight; }
        }
      }
      if (bubble) { linkify(bubble); speak(reply); }
      else { typing.remove(); add("error", "No reply came back. Try again."); afterReply(); }
    } catch (err) { typing.remove(); add("error", err.message); if (convo) { speak(err.message); } }
    voiceTurn = false; busy = false; sendBtn.disabled = !input.value.trim(); if (!convo) input.focus();
  };

  fetch(`${base}/v1/bots/${botId}/public`).then(r => r.json().then(j => ({ ok: r.ok, j }))).then(({ ok, j }) => {
    if (!ok) { host.remove(); return console.warn("Faheen:", j.error?.message); }
    bot = j;
    const c = bot.color || "#0F7B6C"; host.style.setProperty("--c", c);
    const n = parseInt(c.slice(1), 16); const L = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
    host.style.setProperty("--on", L > 0.62 ? "#1C2B36" : "#fff");
    $(".nm").textContent = bot.name;
    $(".panel").setAttribute("aria-label", `Chat with ${bot.name}`);
    if (bot.greeting) add("assistant", bot.greeting);
    if (!conversationId) chips(bot.suggestions);
  }).catch(() => host.remove());

  window.Faheen = Object.assign(window.Faheen || {}, { open: () => open(true), close: () => open(false), reset });
})();
