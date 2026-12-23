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
