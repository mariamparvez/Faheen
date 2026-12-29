// Email channel, front end only: pick the sender, build a newsletter, build a signature, send to up to 20 people.
// Everything is kept in the browser (FaheenStore "email"). Real sending through Gmail comes with the backend.
const S = () => window.FaheenStore;
const $ = id => document.getElementById(id);
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i;
const MAX_TO = 20;
const COLORS = ["#2e7a62", "#1f6feb", "#7c3aed", "#d9534f", "#e08a00", "#1f2328"];

const BLOCKS = {
  heading: ["Heading", '<path d="M6 4v16M18 4v16M6 12h12"/>', () => ({ type: "heading", text: "Big news from us" })],
  text: ["Text", '<path d="M4 6h16M4 12h16M4 18h10"/>', () => ({ type: "text", text: "Write a short note here. One idea per block reads best." })],
  image: ["Image", '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-8 7"/>', () => ({ type: "image", src: "" })],
  button: ["Button", '<rect x="3" y="8" width="18" height="8" rx="4"/>', () => ({ type: "button", text: "Shop now", href: "https://" })],
  divider: ["Divider", '<path d="M3 12h18"/>', () => ({ type: "divider" })],
  spacer: ["Space", '<path d="M12 4v16M8 8l4-4 4 4M8 16l4 4 4-4"/>', () => ({ type: "spacer" })],
};
const SAMPLE = () => ({
  subject: "New drop: winter caps are here",
  color: COLORS[0],
  blocks: [
    { type: "heading", text: "Winter caps just dropped" },
    { type: "text", text: "Six new colours, same comfy fit. Free delivery in Chennai and Bangalore this week." },
    { type: "button", text: "See the collection", href: "https://" },
    { type: "divider" },
    { type: "text", text: "Reply to this email if you want a size check before you order." },
  ],
});
const EMPTY = () => ({ host: null, name: "", addr: "", ...SAMPLE(), sig: { style: "photo", name: "", role: "", co: "", phone: "", web: "", photo: "" }, sigDefault: false, useSig: false, to: "" });

let mem = null;
// The demo (?view=interview) opens filled in, so every step can be tried without typing anything.
const DEMO = () => ({ host: "gmail", name: "Desniosense", addr: "hello@desniosense.com", to: "priya@example.com\narun@example.com\nfatima@example.com",
  sig: { style: "photo", name: "Mariam Parvez", role: "Founder", co: "Desniosense", phone: "+91 73584 00469", web: "https://desniosense.com", photo: "" }, sigDefault: true });
const load = () => mem || (mem = { ...EMPTY(), ...(S().guest ? DEMO() : {}), ...(S().get("email", null) || {}) });
const save = () => S().set("email", mem);

const STEPS = [
  ["Who is it from?", "Emails go out from your own inbox.", "Continue"],
  ["Build your newsletter", "Click any text to edit it. Hover a block to move or remove it.", "Continue"],
  ["Your signature", "Added to the end of every email.", "Continue"],
  ["Send it", "Send to a list now, or use this email in a flow.", "Send"],
];

export function mount() {
  const st = load();
  $("generic").hidden = true; $("em").hidden = false; $("desc").hidden = true;
  let step = 1;

  // Step 1: sender
  const hostBtns = [...document.querySelectorAll(".em-host")];
  const paintHost = () => {
    hostBtns.forEach(b => b.setAttribute("aria-pressed", String(b.dataset.host === st.host)));
    $("emFrom").hidden = !st.host; $("emHostOk").hidden = !st.host;
    $("emName").value = st.name; $("emAddr").value = st.addr;
  };
  hostBtns.forEach(b => b.onclick = () => { st.host = b.dataset.host; save(); paintHost(); ok(); $("emName").focus(); });
  $("emName").oninput = () => { st.name = $("emName").value; save(); ok(); };
  $("emAddr").oninput = () => { st.addr = $("emAddr").value.trim(); save(); ok(); };

  // Step 2: newsletter builder
  $("emAdd").innerHTML = Object.entries(BLOCKS).map(([k, [l, d]]) => `<button type="button" data-add="${k}">${ic(d)}${l}</button>`).join("");
  $("emAdd").onclick = e => { const b = e.target.closest("[data-add]"); if (!b) return; st.blocks.push(BLOCKS[b.dataset.add][2]()); save(); paper(); };
  // Preset swatches plus the brand's own colour: a picker and a hex field.
  const setColor = c => { st.color = c; save(); paper(); sig(); paintColors(); };
  const paintColors = () => {
    const own = !COLORS.includes(st.color);
    $("emColors").innerHTML = COLORS.map(c => `<button type="button" style="background:${c}" data-c="${c}" aria-pressed="${c === st.color}" aria-label="Colour ${c}"></button>`).join("")
      + `<label class="em-pick" aria-pressed="${own}" title="Your brand colour" style="background:${own ? st.color : "conic-gradient(#e5484d,#f5a524,#46a758,#0090ff,#8e4ec6,#e5484d)"}"><input type="color" id="emPick" value="${st.color}" aria-label="Pick your brand colour"></label>`
      + `<input class="em-hex" id="emHex" value="${st.color}" maxlength="7" spellcheck="false" aria-label="Brand colour hex code">`;
    $("emPick").oninput = e => setColor(e.target.value);
    $("emHex").onchange = e => { let v = e.target.value.trim(); if (!v.startsWith("#")) v = "#" + v; if (/^#[0-9a-f]{6}$/i.test(v)) setColor(v.toLowerCase()); else e.target.value = st.color; };
  };
  paintColors();
  $("emColors").onclick = e => { const b = e.target.closest("[data-c]"); if (b) setColor(b.dataset.c); };
  // A saved default signature lets the newsletter skip the Signature step: its tick hides that step from the stepper.
  const paintSigDefault = () => {
    $("emUseSig").disabled = !st.sigDefault; if (!st.sigDefault) st.useSig = false;
    $("emUseSig").checked = st.useSig; $("sgDefault").checked = st.sigDefault;
    $("emUseSigHint").textContent = st.sigDefault ? "Skips the Signature step." : "Save one in the Signature step first.";
    $("emRail").children[2].hidden = st.useSig;
  };
  $("emUseSig").onchange = e => { st.useSig = e.target.checked; save(); paintSigDefault(); go(step); };
  $("sgDefault").onchange = e => { st.sigDefault = e.target.checked; save(); paintSigDefault(); };
  $("emReset").onclick = () => { Object.assign(st, SAMPLE()); save(); $("emSubj").value = st.subject; paper(); };
  $("emSubj").value = st.subject; $("emSubj").oninput = () => { st.subject = $("emSubj").value; save(); ok(); };

  const tools = (i, extra = "") => `<div class="em-blk-tools">${extra}
    <button type="button" data-act="up" data-i="${i}" aria-label="Move up">${ic('<path d="m6 15 6-6 6 6"/>')}</button>
    <button type="button" data-act="down" data-i="${i}" aria-label="Move down">${ic('<path d="m6 9 6 6 6-6"/>')}</button>
    <button type="button" data-act="del" data-i="${i}" aria-label="Remove block">${ic('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>')}</button></div>`;
  const blockHtml = (b, i) => {
    const ed = (tag, attrs = "") => `<${tag} contenteditable="true" spellcheck="true" data-edit="${i}" ${attrs}>${esc(b.text)}</${tag}>`;
    switch (b.type) {
      case "heading": return ed("h2");
      case "text": return ed("p");
      case "button": return `<p><span class="em-cta" style="background:${st.color}">${ed("span")}</span></p>` ;
      case "image": return b.src ? `<img src="${esc(b.src)}" alt="">`
        : `<label class="em-img-empty">${ic('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>')}<b>Upload an image</b><small>JPG or PNG, or paste a link above</small><input type="file" accept="image/*" data-up="${i}" class="sr-only"></label>`;
      case "divider": return "<hr>";
      default: return '<div style="height:24px"></div>';
    }
  };
  const extraTool = (b, i) => b.type === "image" ? `<label class="em-up" title="Upload image">${ic('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>')}<span class="sr-only">Upload image</span><input type="file" accept="image/*" data-up="${i}" class="sr-only"></label><label class="sr-only" for="src${i}">Image link</label><input id="src${i}" type="url" placeholder="or paste a link" value="${esc(/^data:/.test(b.src) ? "" : b.src)}" data-src="${i}">`
    : b.type === "button" ? `<label class="sr-only" for="href${i}">Button link</label><input id="href${i}" type="url" placeholder="Button link" value="${esc(b.href)}" data-href="${i}">` : "";
  function paper() {
    [...$("emColors").children].forEach(b => b.setAttribute("aria-pressed", String(b.dataset.c === st.color)));
    $("emPaper").innerHTML = st.blocks.length
      ? st.blocks.map((b, i) => `<div class="em-blk">${tools(i, extraTool(b, i))}${blockHtml(b, i)}</div>`).join("") + `<div id="emPaperSig"></div>`
      : `<p class="em-empty">Add a block from the left to start.</p>`;
    if (st.blocks.length) $("emPaperSig").innerHTML = `<div style="margin-top:20px">${sigHtml()}</div>`;
    ok();
  }
  $("emPaper").addEventListener("input", e => {
    const t = e.target;
    if (t.dataset.edit) { st.blocks[+t.dataset.edit].text = t.textContent; save(); }
    if (t.dataset.src) { st.blocks[+t.dataset.src].src = t.value.trim(); save(); if (/^https:\/\//.test(t.value.trim())) { const box = t.closest(".em-blk"), old = box.querySelector("img, .em-img-empty"), img = Object.assign(document.createElement("img"), { src: t.value.trim(), alt: "" }); old.replaceWith(img); } }
    if (t.dataset.href) { st.blocks[+t.dataset.href].href = t.value.trim(); save(); }
  });
  // Uploaded images are shrunk to 1200 px wide and kept in the browser until the backend hosts them.
  function shrink(file, max = 1200) { return new Promise((ok, no) => {
    const img = new Image(); img.onerror = no;
    img.onload = () => { const w = Math.min(max, img.naturalWidth), h = Math.round(img.naturalHeight * w / img.naturalWidth), c = document.createElement("canvas");
      c.width = w; c.height = h; c.getContext("2d").drawImage(img, 0, 0, w, h); URL.revokeObjectURL(img.src); ok(c.toDataURL("image/jpeg", 0.82)); };
    img.src = URL.createObjectURL(file);
  }); }
  $("emPaper").addEventListener("change", async e => {
    const t = e.target; if (!t.dataset.up || !t.files[0]) return;
    if (!t.files[0].type.startsWith("image/")) return;
    try { st.blocks[+t.dataset.up].src = await shrink(t.files[0]); try { save(); } catch {} paper(); }
    catch { alert("That file couldn't be opened as an image. Try a JPG or PNG."); }
  });
  $("emPaper").addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const i = +b.dataset.i, a = st.blocks;
    if (b.dataset.act === "del") a.splice(i, 1);
    if (b.dataset.act === "up" && i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]];
    if (b.dataset.act === "down" && i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]];
    save(); paper();
  });

  // Write with AI: the business's own Gemini key (Settings › AI) drafts the subject and blocks.
  // Tries the chosen model first; if it isn't available on the key (e.g. Neon without billing), falls back to Hydrogen, then Flash.
  // Three Gemini models: Hydrogen and Helium (Dec 2026) have free tiers; Neon is paid only ($3/$15 per 1M tokens, ~₹1 a draft) and writes best. Google bills the business.
  const MODELS = [
    { id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", tag: "Free" },
    { id: "gemini-helium", name: "Gemini Helium", tag: "Free · newer" },
    { id: "gemini-4-neon", name: "Gemini 4 Neon", tag: "Paid · best for writing" },
  ];
  let model = S().get("emailModel", MODELS[0].id);
  const paintModels = () => { $("aiModel").innerHTML = MODELS.map(m => `<button type="button" role="radio" aria-checked="${m.id === model}" data-m="${m.id}"><b>${m.name}</b><i>${m.tag}</i></button>`).join(""); };
  paintModels();
  $("aiModel").onclick = e => { const b = e.target.closest("[data-m]"); if (!b) return; model = b.dataset.m; S().set("emailModel", model); paintModels(); };
  // Speak instead of typing: the browser's own speech recognition fills the box (Chrome, Edge, Safari).
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    let rec = null;
    $("aiMic").hidden = false;
    $("aiMic").onclick = () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = "en-IN"; rec.interimResults = true; rec.continuous = true;
      const before = $("aiAbout").value.trim();
      rec.onresult = e => { const said = [...e.results].map(r => r[0].transcript).join(" ").trim(); $("aiAbout").value = (before ? before + " " : "") + said; };
      rec.onerror = e => aiSay(e.error === "not-allowed" ? "Allow the microphone to speak." : "Couldn't hear that. Try again.", true);
      rec.onend = () => { rec = null; $("aiMic").setAttribute("aria-pressed", "false"); $("aiMic").setAttribute("aria-label", "Speak instead of typing"); };
      rec.start(); $("aiMic").setAttribute("aria-pressed", "true"); $("aiMic").setAttribute("aria-label", "Stop listening"); aiSay("");
    };
  }
  let tone = "friendly";
  $("aiTone").onclick = e => { const b = e.target.closest("[data-t]"); if (!b) return; tone = b.dataset.t; [...$("aiTone").children].forEach(x => x.setAttribute("aria-pressed", String(x === b))); };
  const aiSay = (t, bad) => { $("aiMsg").innerHTML = t; $("aiMsg").className = "wa-msg" + (bad ? " bad" : ""); };
  $("aiGo").onclick = async () => {
    const about = $("aiAbout").value.trim();
    if (about.length < 8) return aiSay("Say a little about the email first.", true);
    const key = S().get("key", "");
    if (S().guest) { aiSay("Writing…"); await new Promise(r => setTimeout(r, 700)); return useDraft(demoDraft(about)); }
    if (!/^AIza/.test(key)) return aiSay('Add your free Gemini key in <a href="settings.html">Settings › AI connection</a> first.', true);
    $("aiGo").disabled = true; aiSay("Writing…");
    try { useDraft(await gemini(key, about, tone, model)); }
    catch (e) { aiSay(e.message, true); }
    finally { $("aiGo").disabled = false; }
  };
  const useDraft = d => {
    if (!d || !Array.isArray(d.blocks) || !d.blocks.length) return aiSay("That didn't come out right. Try again.", true);
    st.subject = String(d.subject || st.subject).slice(0, 120); $("emSubj").value = st.subject;
    const keepImg = st.blocks.filter(b => b.type === "image" && b.src);
    st.blocks = d.blocks.filter(b => ["heading", "text", "button", "divider"].includes(b.type)).slice(0, 10)
      .map(b => b.type === "button" ? { type: "button", text: String(b.text || "Learn more").slice(0, 40), href: "https://" } : b.type === "divider" ? { type: "divider" } : { type: b.type, text: String(b.text || "").slice(0, 600) });
    if (keepImg.length) st.blocks.splice(1, 0, ...keepImg);
    save(); paper(); aiSay("Done. Edit anything you like, or write it again.");
  };
  const demoDraft = about => ({ subject: about.split(/[,.]/)[0].slice(0, 60), blocks: [
    { type: "heading", text: about.split(/[,.]/)[0] }, { type: "text", text: "Here's what's new this week, picked just for you. " + about + "." },
    { type: "button", text: "Take a look" }, { type: "divider" }, { type: "text", text: "Questions? Just reply to this email." }] });
  async function gemini(key, about, tone, first) {
    const prompt = `Write a short marketing email for a small business. Topic: ${about}\nTone: ${tone}. Sender name: ${st.name || "the business"}.
Reply with JSON only: {"subject": "under 60 characters", "blocks": [{"type": "heading"|"text"|"button"|"divider", "text": "..."}]}
Use 4 to 7 blocks: one heading first, short text blocks of 1 to 3 sentences, exactly one button with a 2 to 4 word label. No emojis, no made-up prices or dates.`;
    const body = JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.7, maxOutputTokens: 1200, responseMimeType: "application/json" } });
    let last = 0;
    for (const m of [first, "gemini-helium", "gemini-4-hydrogen", "gemini-flash-latest"].filter((x, i, a) => a.indexOf(x) === i)) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, body, signal: AbortSignal.timeout(60000) }).catch(() => null);
      if (!r) continue;
      if (!r.ok) { last = r.status; if (last === 401 || (last === 400 && m !== first)) break; continue; }
      const c = ((await r.json()).candidates || [])[0] || {};
      const text = ((c.content && c.content.parts) || []).filter(p => p.text && !p.thought).map(p => p.text).join("");
      const m2 = text.replace(/```json|```/g, "").match(/\{[\s\S]*\}/); if (m2) return JSON.parse(m2[0]);
    }
    throw new Error(last === 400 || last === 401 || last === 403 ? "That Gemini key isn't working. Check it in Settings." : last === 429 ? "The free Gemini limit is used up for now. Try again in a minute." : "Gemini is busy right now. Try again in a minute.");
  }

  // Desktop / tablet / phone preview for the newsletter and the signature
  document.querySelectorAll(".em-dev").forEach(g => g.onclick = e => { const b = e.target.closest("[data-dev]"); if (!b) return;
    [...g.children].forEach(x => x.setAttribute("aria-pressed", String(x === b))); $(g.dataset.devFor).dataset.dev = b.dataset.dev; });

  // Step 3: signature
  const SIG = { sgName: "name", sgRole: "role", sgCo: "co", sgPhone: "phone", sgWeb: "web", sgPhoto: "photo" };
  Object.entries(SIG).forEach(([id, k]) => { $(id).value = k === "photo" && /^data:/.test(st.sig[k]) ? "" : st.sig[k]; $(id).oninput = () => { st.sig[k] = $(id).value.trim(); save(); sig(); }; });
  $("sgPhotoFile").onchange = async e => { const f = e.target.files[0]; if (!f || !f.type.startsWith("image/")) return;
    try { st.sig.photo = await shrink(f, 240); $("sgPhoto").value = ""; save(); sig(); } catch { alert("That file couldn't be opened as an image. Try a JPG or PNG."); } };
  $("sgStyles").onclick = e => { const b = e.target.closest("[data-s]"); if (!b) return; st.sig.style = b.dataset.s; save(); sig(); };
  function sigHtml() {
    const g = st.sig, name = g.name || st.name || "Your name";
    const init = name.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();
    const pic = /^(https:\/\/|data:image\/)/.test(g.photo), photo = pic ? `background-image:url('${esc(g.photo)}');` : `background-color:${st.color};`;
    const web = g.web ? `<a href="${esc(g.web)}">${esc(g.web.replace(/^https?:\/\//, ""))}</a>` : "";
    return `<div class="em-sig ${g.style}" style="--sig:${st.color}"><span class="ph" style="${photo}">${pic ? "" : esc(init)}</span>
      <span><b>${esc(name)}</b><small>${esc([g.role, g.co].filter(Boolean).join(", ") || "Role, company")}</small><small>${[esc(g.phone), web].filter(Boolean).join(" · ")}</small></span></div>`;
  }
  function sig() {
    [...$("sgStyles").children].forEach(b => b.setAttribute("aria-pressed", String(b.dataset.s === st.sig.style)));
    $("sgOut").innerHTML = sigHtml();
    if ($("emPaperSig")) $("emPaperSig").innerHTML = `<div style="margin-top:20px">${sigHtml()}</div>`;
  }

  // Step 4: send
  const people = () => [...new Set(st.to.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean))];
  $("emTo").value = st.to;
  // The list can come from typing, a CSV saved from Excel, or a shared Google Sheet: every email address in it is picked out.
  const take = text => {
    const found = String(text).match(/[^\s@,;"'<>]+@[^\s@,;"'<>]+\.[a-z]{2,}/gi) || [];
    const all = [...new Set([...people(), ...found.map(x => x.toLowerCase())])];
    st.to = all.join("\n"); $("emTo").value = st.to; save(); recips();
    $("emMsg").className = "wa-msg"; if (!$("emMsg").textContent) $("emMsg").textContent = found.length ? `Added ${found.length} address${found.length > 1 ? "es" : ""}.` : "No email addresses found there.";
  };
  $("emSrc").onclick = e => { const b = e.target.closest("[data-src]"); if (!b) return;
    [...$("emSrc").children].forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    $("emFile").hidden = b.dataset.src !== "file"; $("emSheet").hidden = b.dataset.src !== "sheet"; };
  $("emFileIn").onchange = async e => { const f = e.target.files[0]; if (f) take(await f.text()); };
  $("emSheetLoad").onclick = async () => {
    const m = $("emSheetIn").value.match(/\/spreadsheets\/d\/([\w-]+)/), gid = ($("emSheetIn").value.match(/[#&?]gid=(\d+)/) || [])[1];
    if (!m) { $("emMsg").className = "wa-msg bad"; $("emMsg").textContent = "That doesn't look like a Google Sheets link."; return; }
    $("emMsg").className = "wa-msg"; $("emMsg").textContent = "Loading the sheet…";
    try { const r = await fetch(`https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv${gid ? "&gid=" + gid : ""}`); if (!r.ok) throw 0; $("emMsg").textContent = ""; take(await r.text()); }
    catch { $("emMsg").className = "wa-msg bad"; $("emMsg").textContent = "Couldn't read that sheet. Check it's shared as \u201cAnyone with the link can view\u201d."; }
  };
  $("emTo").oninput = () => { st.to = $("emTo").value; save(); recips(); };
  function recips() {
    const all = people(), good = all.filter(x => EMAIL_RE.test(x));
    $("emChips").innerHTML = all.slice(0, 40).map(x => `<span class="${EMAIL_RE.test(x) ? "" : "bad"}">${esc(x)}</span>`).join("");
    $("emSum").innerHTML = [["From", st.name ? `${st.name}` : "Not set"], ["Subject", st.subject || "Not set"], ["People", `${good.length} of ${MAX_TO}`]]
      .map(([k, v]) => `<div><small>${k}</small><b>${esc(v)}</b></div>`).join("");
    const bad = all.length - good.length;
    $("emMsg").textContent = good.length > MAX_TO ? `That's ${good.length}. Send to ${MAX_TO} at a time.` : bad ? `${bad} address${bad > 1 ? "es don't" : " doesn't"} look right. Check the crossed-out ones.` : "";
    $("emMsg").className = "wa-msg" + (bad || good.length > MAX_TO ? " bad" : "");
    ok();
  }

  // Steps
  const valid = n => n === 1 ? !!st.host && st.name.trim().length > 0 && EMAIL_RE.test(st.addr)
    : n === 2 ? st.subject.trim().length > 0 && st.blocks.length > 0
    : n === 3 ? true
    : (() => { const g = people().filter(x => EMAIL_RE.test(x)); return g.length > 0 && g.length <= MAX_TO && g.length === people().length; })();
  function ok() { $("emNext").disabled = !valid(step); }
  const go = n => {
    step = n; const [t, l, b] = STEPS[n - 1];
    $("emTitle").textContent = t; $("emLead").textContent = l; $("emNext").textContent = b;
    [1, 2, 3, 4].forEach(i => $("em" + i).hidden = i !== n);
    [...$("emRail").children].forEach((el, i) => { el.classList.toggle("done", i + 1 < n); const btn = el.querySelector("button"); i + 1 === n ? btn.setAttribute("aria-current", "step") : btn.removeAttribute("aria-current"); });
    $("emBack").hidden = n === 1; $("emFlow").hidden = n !== 4;
    if (n === 4) { $("emNext").textContent = `Send to ${people().filter(x => EMAIL_RE.test(x)).length || "…"}`; recips(); }
    ok();
  };
  [...$("emRail").children].forEach((el, i) => el.querySelector("button").onclick = () => go(i + 1));
  const skip = n => n === 3 && st.useSig;
  $("emBack").onclick = () => go(skip(step - 1) ? step - 2 : step - 1);
  // The email as it is sent: inline styles only, a 600px column, and data: images turned into inline attachments.
  function mail() {
    const images = [], c = st.color;
    const img = src => { const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(src || ""); if (!m) return src; const cid = "img" + images.length + "@faheen"; images.push({ cid, mime: m[1], b64: m[2] }); return "cid:" + cid; };
    const P = "margin:0 0 16px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#1f2328;";
    const body = st.blocks.map(b => {
      switch (b.type) {
        case "heading": return `<h1 style="margin:0 0 12px;font:700 26px/1.25 Arial,Helvetica,sans-serif;color:#1f2328;">${esc(b.text)}</h1>`;
        case "text": return `<p style="${P}">${esc(b.text).replace(/\n/g, "<br>")}</p>`;
        case "button": return `<p style="margin:8px 0 20px;"><a href="${esc(b.href || "#")}" style="display:inline-block;background:${c};color:#ffffff;text-decoration:none;font:600 16px/1 Arial,Helvetica,sans-serif;padding:14px 22px;border-radius:6px;">${esc(b.text)}</a></p>`;
        case "image": return b.src ? `<img src="${esc(img(b.src))}" alt="" width="536" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:6px;margin:0 0 16px;">` : "";
        case "divider": return `<hr style="border:0;border-top:1px solid #e3e6ea;margin:20px 0;">`;
        default: return `<div style="height:24px;line-height:24px;">&nbsp;</div>`;
      }
    }).join("");
    const g = st.sig, name = g.name || st.name || "", pic = /^(https:\/\/|data:image\/)/.test(g.photo) ? img(g.photo) : "";
    const lines = [esc([g.role, g.co].filter(Boolean).join(", ")), [esc(g.phone), g.web ? `<a href="${esc(g.web)}" style="color:#6b7270;">${esc(g.web.replace(/^https?:\/\//, ""))}</a>` : ""].filter(Boolean).join(" · ")].filter(Boolean);
    const photo = g.style === "plain" ? "" : pic ? `<td style="padding-right:14px;vertical-align:middle;"><img src="${esc(pic)}" width="56" height="56" alt="" style="display:block;border-radius:50%;"></td>`
      : `<td style="padding-right:14px;vertical-align:middle;"><div style="width:56px;height:56px;border-radius:50%;background:${c};color:#fff;font:700 18px/56px Arial,Helvetica,sans-serif;text-align:center;">${esc(name.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase())}</div></td>`;
    const sigT = name ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px;${g.style === "bar" ? `border-left:3px solid ${c};` : ""}"><tr>${g.style === "bar" ? '<td style="width:12px;"></td>' : ""}${photo}<td style="vertical-align:middle;font:14px/1.5 Arial,Helvetica,sans-serif;color:#6b7270;"><b style="display:block;font-size:15px;color:#1f2328;">${esc(name)}</b>${lines.join("<br>")}</td></tr></table>` : "";
    const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f4f5f7;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;"><tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;"><tr><td style="padding:32px;">${body}${sigT}</td></tr></table></td></tr></table></body></html>`;
    const text = st.blocks.map(b => b.type === "button" ? `${b.text}: ${b.href || ""}` : b.text || "").filter(Boolean).join("\n\n") + (name ? `\n\n${name}\n${[g.role, g.co].filter(Boolean).join(", ")}` : "");
    return { html, text, images };
  }
  let sending = false;
  $("emNext").onclick = async () => {
    if (step < 4) return go(skip(step + 1) ? step + 2 : step + 1);
    if (sending) return;
    const say = (t, bad) => { $("emMsg").className = "wa-msg" + (bad ? " bad" : ""); $("emMsg").innerHTML = t; };
    if (S().guest) return say("Demo: nothing was sent. In your own workspace this sends from your Gmail.");
    const gc = await import("./google-connect.js");
    if (!gc.connected()) return say('Connect your Google account first, in <a href="settings.html#google">Settings</a>. Faheen sends from your own Gmail.', true);
    const list = people().filter(x => EMAIL_RE.test(x)), m = mail();
    sending = true; $("emNext").disabled = true;
    let ok = 0; const failed = [];
    for (const [i, to] of list.entries()) {
      say(`Sending ${i + 1} of ${list.length}…`);
      try { await gc.sendEmail({ to, subject: st.subject, ...m, fromName: st.name, interactive: i === 0 }); ok++; }
      catch (e) { failed.push(to); if (i === 0) { sending = false; $("emNext").disabled = false; return say(esc(e.message), true); } }
    }
    sending = false; $("emNext").disabled = false;
    say(failed.length ? `Sent to ${ok}. Couldn't send to ${failed.map(esc).join(", ")}.` : `Sent to ${ok} ${ok === 1 ? "person" : "people"} from your Gmail.`, !!failed.length);
  };
  $("emTo").addEventListener("input", () => { if (step === 4) $("emNext").textContent = `Send to ${people().filter(x => EMAIL_RE.test(x)).length || "…"}`; });

  paintHost(); paper(); sig(); paintSigDefault(); go(1);
}
