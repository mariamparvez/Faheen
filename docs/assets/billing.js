// Chatbot plan: ₹150 a month after a 7-day free trial, paid by UPI AutoPay or card mandate through Razorpay Subscriptions.
// Talks to the billing server when BILLING_API is set; otherwise simulates the same states in this browser (test mode).
import { connectAuth } from "./portal-auth.js";

export const PRICE = 150, TRIAL_DAYS = 7, DAY = 86400000;
const BILLING_API = (window.FaheenStore && window.FaheenStore.billingApi) || "";
export const live = Boolean(BILLING_API);
const S = () => window.FaheenStore;

async function token() {
  const { auth } = await connectAuth();
  if (!auth.currentUser) await new Promise(r => { const off = auth.onAuthStateChanged(() => { off(); r(); }); });
  if (!auth.currentUser) throw new Error("Sign in again to manage your plan.");
  return auth.currentUser.getIdToken();
}
async function api(path, method = "GET") {
  const res = await fetch(BILLING_API.replace(/\/$/, "") + path, { method, headers: { authorization: "Bearer " + await token() } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "The billing server didn't answer. Try again.");
  return data;
}

// Test mode: the same shape the server returns
function local() {
  const b = S().get("billing", null) || (() => { const n = { trialEndsAt: Date.now() + TRIAL_DAYS * DAY, autopay: false }; S().set("billing", n); return n; })();
  const now = Date.now(), inTrial = now < b.trialEndsAt;
  const state = inTrial ? (b.autopay ? "trial-autopay" : "trial") : b.autopay ? "active" : "ended";
  return { plan: "AI chatbot", price: PRICE, trialDays: TRIAL_DAYS, trialEndsAt: b.trialEndsAt, paidUntil: b.autopay && !inTrial ? b.trialEndsAt + 30 * DAY : null, autopay: !!b.autopay, state, botActive: inTrial || !!b.autopay, test: true };
}

export async function status() {
  if (S().guest) return { plan: "AI chatbot", price: PRICE, trialDays: TRIAL_DAYS, trialEndsAt: Date.now() + 5 * DAY, autopay: false, state: "trial", botActive: true, test: true };
  return live ? api("/v1/status") : local();
}

function checkoutScript() {
  return window.Razorpay ? Promise.resolve() : new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = ok; s.onerror = () => no(new Error("Razorpay couldn't load. Check your connection.")); document.head.append(s);
  });
}

// Opens Razorpay so the business approves a ₹150/month mandate. Nothing is charged until the trial ends
// (Razorpay may take a small refundable amount to check the mandate).
export async function setUpAutoPay(profile = {}) {
  if (S().guest) throw new Error("This is the demo view, so nothing is saved.");
  if (!live) { const b = S().get("billing", {}); S().set("billing", Object.assign(b, { autopay: true })); return local(); }
  const { subscriptionId, keyId } = await api("/v1/subscription", "POST");
  await checkoutScript();
  await new Promise((resolve, reject) => {
    const rz = new window.Razorpay({
      key: keyId, subscription_id: subscriptionId, name: "Faheen", description: `AI chatbot · ₹${PRICE}/month after the free trial`,
      prefill: { name: profile.name || "", email: profile.email || "" }, theme: { color: "#327a6c" },
      handler: resolve, modal: { ondismiss: () => reject(new Error("AutoPay wasn't set up. You can try again any time.")) },
    });
    rz.on("payment.failed", e => reject(new Error(e?.error?.description || "The bank didn't approve the mandate.")));
    rz.open();
  });
  // The webhook confirms the mandate; give it a moment, then read the new state.
  for (let i = 0; i < 5; i++) { const s = await api("/v1/status"); if (s.autopay) return s; await new Promise(r => setTimeout(r, 1500)); }
  return api("/v1/status");
}

export async function stopAutoPay() {
  if (S().guest) throw new Error("This is the demo view, so nothing is saved.");
  if (!live) { const b = S().get("billing", {}); S().set("billing", Object.assign(b, { autopay: false })); return local(); }
  return api("/v1/cancel", "POST");
}

export async function adminSummary() {
  if (!live) return null;
  return api("/v1/admin/summary");
}

export const daysLeft = s => Math.max(0, Math.ceil((s.trialEndsAt - Date.now()) / DAY));
export const inr = n => "₹" + Math.round(n).toLocaleString("en-IN");
