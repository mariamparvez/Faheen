# Faheen billing server

The AI chatbot is free for 7 days, then ₹150 a month. Businesses approve a UPI AutoPay or card
mandate with Razorpay Subscriptions during the trial; the first ₹150 is taken when the trial ends.
AI usage is not billed here: each business pays Google directly with its own Gemini key.

This is a Cloudflare Worker (free tier). It keeps one record per business in Workers KV, listens to
Razorpay's webhooks, and tells the chatbot widget whether a business's bot is switched on.

## What Mariam does (needs her own accounts)

1. **Razorpay**: sign up, finish KYC, and ask for Subscriptions to be enabled.
2. In Razorpay → Subscriptions → Plans, create a plan: ₹150, monthly. Copy its `plan_…` id.
3. In Razorpay → Settings → API keys, create keys (start with Test mode).
4. **Cloudflare**: sign up (free).

## Deploy (about 10 minutes)

```sh
cd server
npx wrangler login
npx wrangler kv namespace create SUBS        # paste the id into wrangler.toml
# put the plan id into RAZORPAY_PLAN_ID in wrangler.toml
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET   # any long random string; use the same one in step below
npx wrangler deploy                           # prints https://faheen-billing.<you>.workers.dev
```

Then:

- Razorpay → Settings → Webhooks → add `https://faheen-billing.<you>.workers.dev/v1/webhook`, the same
  secret, and the events `subscription.authenticated`, `subscription.activated`, `subscription.charged`,
  `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`.
- In `docs/assets/shell.js`, set `BILLING_API` to the worker address and push. The app leaves test mode.

## States a business can be in

| State | Meaning | Chatbot |
| --- | --- | --- |
| `trial` | Inside the 7 days, no AutoPay yet | On |
| `trial-autopay` | Inside the 7 days, mandate approved | On |
| `active` | Paying ₹150/month | On |
| `payment-retrying` | A debit failed, Razorpay is retrying | On |
| `cancelling` | AutoPay stopped, paid month not over | On |
| `payment-failed` | Razorpay gave up retrying | Off |
| `ended` | Trial over, no AutoPay | Off |

## Test

`node server/test.mjs` runs the whole flow against a fake Razorpay and fake Google sign-in keys.

## WhatsApp (Meta Embedded Signup)

Faheen owns one Meta app. Businesses never make an app or copy a token: they click **Connect with Facebook** on Channels › WhatsApp, sign in on Meta's window, pick their business and number, and Faheen's server swaps Meta's one-time code for their token (`server/whatsapp.js`). Tokens are stored encrypted; message text is never stored, only counts.

Steps only you can do (each needs your sign-in, documents or Meta's review):

1. **Create the app**: developers.facebook.com → My Apps → Create app → Business type → add the **WhatsApp** product. Note the App ID and App secret (Settings › Basic).
2. **Business verification**: Meta Business Settings › Security Centre → Start verification (GST or Udyam certificate, business address and phone). Usually 2–10 working days.
3. **App review for advanced access**: request `whatsapp_business_management` and `whatsapp_business_messaging`, with a short screen recording of the Connect flow (the test-mode portal is fine for this). Usually 3–14 days.
4. **Tech Provider**: in the app's WhatsApp › Quickstart, follow "Become a Tech Provider" (needs steps 2 and 3).
5. **Embedded Signup configuration**: Facebook Login for Business › Configurations → Create → login variation "WhatsApp Embedded Signup", assets: WhatsApp accounts. Copy the **Configuration ID**.
6. **Webhook**: WhatsApp › Configuration → Callback URL `https://<your worker>/v1/whatsapp/webhook`, Verify token = the `WA_VERIFY_TOKEN` you set below, subscribe to `messages`.
7. **Allowed domains**: Facebook Login for Business › Settings → add `mariamparvez.github.io` to Allowed domains for the JavaScript SDK.

Then:

```bash
cd server
wrangler secret put META_APP_SECRET   # paste from Settings › Basic
wrangler secret put WA_VERIFY_TOKEN   # any long random string, same as step 6
wrangler secret put WA_ENC_KEY        # openssl rand -base64 32
```

Put the App ID in `META_APP_ID` (wrangler.toml) and in `docs/assets/shell.js` (`META_APP_ID`, `WA_CONFIG_ID`). Until those are filled the WhatsApp page runs in test mode. Tests: `node server/test-whatsapp.mjs`.

### Backup way: the business's own token

Channels › WhatsApp › "Use an access token instead". The business pastes a system-user token (starts with `EAA`) and its WhatsApp number. `POST /v1/whatsapp/token` checks the token with Meta (`debug_token`), finds the number in the WhatsApp accounts the token can see, stores the token encrypted and returns `state: "waiting"` with five checks. `GET /v1/whatsapp/status` asks Meta again on every call until the number is verified, its display name approved and its status `CONNECTED`; the page calls it every 30 seconds. This works today, without Faheen's own Meta app being approved, once the worker is deployed.
