// "Connect your Google account": each business runs Faheen on its own Google account.
// With one consent screen, Faheen gets permission to:
//   • send email from the business's Gmail (gmail.send only — Faheen never reads the inbox)
//   • create a Firebase project in the business's account, where its customers, chats and flows are saved
//   • create a Gemini key in that project, so the chatbot's AI is billed to the business
// Nothing here goes through Faheen's servers: the browser talks to Google directly with the business's own token.
const S = () => window.FaheenStore;
export const CLIENT_ID = () => (window.FaheenStore && window.FaheenStore.googleClientId) || "";
export const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/cloud-platform", "https://www.googleapis.com/auth/firebase"];
const SYNC_KEYS = ["workspace", "profile", "bot", "crm", "campaigns", "flows", "points"];

let token = null, tokenExp = 0, client = null;
const gis = () => window.google?.accounts?.oauth2 ? Promise.resolve() : new Promise((ok, no) => {
  const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.onload = ok; s.onerror = () => no(new Error("Google couldn't load. Check your connection.")); document.head.append(s);
});

// Ask Google for access. Must be called from a click (it may open Google's consent window).
export async function authorize({ silent = false } = {}) {
  if (!CLIENT_ID()) throw new Error("Google connection isn't switched on yet. The Faheen admin needs to add the Google client ID.");
  if (token && Date.now() < tokenExp - 60000) return token;
  await gis();
  return new Promise((resolve, reject) => {
    client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID(), scope: SCOPES.join(" "), include_granted_scopes: true, login_hint: S().get("profile", {}).email || undefined,
      callback: r => {
        if (r.error) return reject(new Error(r.error === "access_denied" ? "Google access wasn't given. Faheen needs it to run on your account." : "Google didn't finish connecting. Try again."));
        const missing = SCOPES.filter(sc => sc.startsWith("https") && !window.google.accounts.oauth2.hasGrantedAllScopes(r, sc));
        if (missing.length) return reject(new Error("Some permissions were unticked. Faheen needs all three to run on your account."));
        token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000; resolve(token);
      },
      error_callback: e => reject(new Error(e?.type === "popup_closed" ? "The Google window was closed before connecting." : "Google didn't finish connecting. Try again.")),
    });
    client.requestAccessToken({ prompt: silent ? "" : "consent" });
  });
}

async function g(url, { method = "GET", body } = {}) {
  const res = await fetch(url, { method, headers: { authorization: "Bearer " + token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || "";
    if (/terms of service/i.test(msg)) throw new Error("Accept the Google Cloud terms first: open console.cloud.google.com once, agree, then try again.");
    if (res.status === 409) return { conflict: true, ...data };
    throw new Error(msg || "Google said no to that request.");
  }
  return data;
}
async function wait(op, base) {
  for (let i = 0; i < 60 && op && !op.done && op.name; i++) { await new Promise(r => setTimeout(r, 2000)); op = await g(base + op.name); }
  if (op?.error) throw new Error(op.error.message || "Google couldn't finish setting up.");
  return op?.response || op;
}

// Creates (once) the business's own Firebase project, Firestore database and Gemini key.
// onStep(text) reports progress for the UI.
async function googleSetupStep(label, run) {
  try { return await run(); }
  catch (error) { throw new Error(`${label}: ${error.message}`, { cause: error }); }
}

export async function setUp(onStep = () => {}) {
  await authorize();
  const saved = S().get("google", {});
  const email = (await g("https://openidconnect.googleapis.com/v1/userinfo")).email || "";
  let pid = saved.projectId;
  if (!pid) {
    pid = "faheen-" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
    onStep("Creating your Google Cloud project…");
    await wait(await g("https://cloudresourcemanager.googleapis.com/v3/projects", { method: "POST", body: { projectId: pid, displayName: "Faheen workspace" } }), "https://cloudresourcemanager.googleapis.com/v3/");
    S().set("google", { ...saved, email, projectId: pid });
  }
  const project = await googleSetupStep("Look up the Google Cloud project", () =>
    g(`https://cloudresourcemanager.googleapis.com/v1/projects/${encodeURIComponent(pid)}`));
  const projectNumber = String(project.projectNumber || "");
  if (!/^\d+$/.test(projectNumber)) throw new Error("Google Cloud did not return a project number. Check the project in Cloud Console and retry.");
  onStep("Adding Firebase…");
  await googleSetupStep("Add Firebase", async () => {
    const fb = await g(`https://firebase.googleapis.com/v1beta1/projects/${projectNumber}:addFirebase`, { method: "POST", body: {} });
    if (!fb.conflict) await wait(fb, "https://firebase.googleapis.com/v1beta1/");
  });
  onStep("Switching on Firestore and Gemini…");
  await googleSetupStep("Enable Firestore and Gemini", async () =>
    wait(await g(`https://serviceusage.googleapis.com/v1/projects/${projectNumber}/services:batchEnable`, {
      method: "POST",
      body: { serviceIds: ["firestore.googleapis.com", "generativelanguage.googleapis.com", "apikeys.googleapis.com"] },
    }), "https://serviceusage.googleapis.com/v1/"));
  onStep("Creating your database…");
  await googleSetupStep("Create the Firestore database", async () => {
    const db = await g(`https://firestore.googleapis.com/v1/projects/${pid}/databases?databaseId=(default)`, { method: "POST", body: { locationId: "asia-south1", type: "FIRESTORE_NATIVE" } });
    if (!db.conflict) await wait(db, "https://firestore.googleapis.com/v1/");
  });
  if (!S().get("key", "")) {
    onStep("Creating your Gemini key…");
    const k = await googleSetupStep("Create the Gemini key", async () => wait(await g(`https://apikeys.googleapis.com/v2/projects/${projectNumber}/locations/global/keys`, { method: "POST", body: { displayName: "Faheen chatbot", restrictions: { apiTargets: [{ service: "generativelanguage.googleapis.com" }] } } }), "https://apikeys.googleapis.com/v2/"));
    const { keyString } = await googleSetupStep("Retrieve the Gemini key", () => g(`https://apikeys.googleapis.com/v2/${k.name}/keyString`));
    if (keyString) S().set("key", keyString);
  }
  S().set("google", { email, projectId: pid, gmail: true, connectedAt: Date.now() });
  S().set("googleCelebrate", true); // the top bar celebrates once
  onStep("Saving your workspace to your Firebase…");
  await push().catch(() => {});
  return S().get("google", {});
}

/* ---------- the business's data lives in its own Firestore ---------- */
const docUrl = (pid, key) => `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents/faheen/${key}`;
export async function push(keys = SYNC_KEYS) {
  const { projectId } = S().get("google", {}); if (!projectId || !token || Date.now() > tokenExp - 60000) return false;
  await Promise.all(keys.map(k => { const v = localStorage.getItem("faheen:" + k); if (v == null) return null;
    return g(docUrl(projectId, k), { method: "PATCH", body: { fields: { json: { stringValue: v }, at: { integerValue: String(Date.now()) } } } }); }));
  return true;
}
// On a new browser, bring the workspace back from the business's Firestore.
export async function pull() {
  const { projectId } = S().get("google", {}); if (!projectId) return false;
  await authorize({ silent: true });
  for (const k of SYNC_KEYS) { try { const d = await g(docUrl(projectId, k)); const v = d?.fields?.json?.stringValue; if (v && localStorage.getItem("faheen:" + k) == null) localStorage.setItem("faheen:" + k, v); } catch {} }
  return true;
}

/* ---------- email from the business's own Gmail ---------- */
// Sends one message with gmail.send. With `html`, it goes as HTML plus a plain-text part; `images` are
// inline attachments ({ cid, mime, b64 }) the HTML points to with src="cid:…", because Gmail hides data: images.
const b64u = s => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const utf8 = s => unescape(encodeURIComponent(s));
const hdr = s => /^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + btoa(utf8(s)) + "?=";
const wrap = s => s.replace(/.{1,76}/g, "$&\r\n").trim();
export async function sendEmail({ to, subject, text, html, images = [], fromName = "", interactive = false }) {
  const fromAddr = (S().get("google", {}) || {}).email || "";
  await authorize({ silent: !interactive });
  const head = [`To: ${to}`, `Subject: ${hdr(subject)}`, "MIME-Version: 1.0"];
  if (fromName && fromAddr) head.unshift(`From: ${hdr(fromName)} <${fromAddr}>`);
  let raw;
  if (!html) raw = [...head, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(btoa(utf8(text || "")))].join("\r\n");
  else {
    const R = "rel_" + Math.random().toString(36).slice(2), A = "alt_" + Math.random().toString(36).slice(2);
    const alt = [`--${A}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(btoa(utf8(text || ""))),
      `--${A}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(btoa(utf8(html))), `--${A}--`].join("\r\n");
    const parts = [`--${R}`, `Content-Type: multipart/alternative; boundary="${A}"`, "", alt,
      ...images.flatMap(im => [`--${R}`, `Content-Type: ${im.mime}`, "Content-Transfer-Encoding: base64", `Content-ID: <${im.cid}>`, `Content-Disposition: inline; filename="${im.cid}.${im.mime.split("/")[1] || "jpg"}"`, "", wrap(im.b64)]),
      `--${R}--`];
    raw = [...head, `Content-Type: multipart/related; boundary="${R}"`, "", ...parts].join("\r\n");
  }
  await g("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", body: { raw: b64u(raw) } });
  S().track?.("message_sent", "email");
}

export const connected = () => Boolean(S().get("google", {}).connectedAt);
