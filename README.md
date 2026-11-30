# Faheen

Faheen is a CPaaS (communications platform as a service), like Twilio, built from scratch. It's a MUXION Build use case.

It has three parts:

- **Messages:** a Twilio-style SMS API with API keys, message IDs and statuses, a queue and router, status webhooks, a simulator, and a gateway protocol for sending through an Android phone's SIM.
- **Chatbots:** AI chatbots that a business adds to its website with one line of code. "Create with AI" reads a business's website (pages, Shopify products, brand colour) and builds the bot. Visitors can type or talk, and hear replies.
- **Calls:** 1:1 voice and video calls in the browser over WebRTC, joined by a link.


## Turn on the AI (Claude)

1. Get an API key at https://console.anthropic.com (API keys → Create key).
2. Copy `.env.example` to `.env` and paste the key after `ANTHROPIC_API_KEY=`.
3. Run `npm install` then `npm run dev`, and open http://localhost:3000.

Chatbots reply with Claude Haiku 5.5 by default (Sonnet 5.5 is available per bot). Without a key, bots give a short "not connected" reply so you can still test the flow.

## Run it on your computer

Requires Node.js 20 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000. The first visit asks you to set a dashboard password. Data is saved in `data/db.json`.

Without AI access, chatbots answer with a stand-in reply so the flow can be tested. Chatbot replies and the AI-written knowledge sheet use Vercel AI Gateway (`AI_GATEWAY_API_KEY`).

## Project layout

| Path | What it is |
|---|---|
| `dev.js` | Local server: serves `public/` and routes `/v1/*` to the API |
| `api/router.js` | Hosted entry point that routes `/v1/*` requests |
| `lib/core.js` | Messages API, sign-in, API keys, phone gateway, simulator |
| `lib/bots.js` | Chatbots API: create, chat (streaming), conversations, Create with AI |
| `lib/site.js` | Website reader: pages, products, brand colour, private-address protection |
| `lib/calls.js` | Call links and WebRTC signalling |
| `lib/store.js` | Storage: a local JSON file, or a private Vercel Blob store when hosted |
| `lib/segments.js` | SMS segment counting (GSM-7 and Unicode) |
| `public/index.html` | Dashboard: Messages |
| `public/bots.html` | Dashboard: Chatbots |
| `public/new-bot.html` | Create with AI setup assistant |
| `public/call.html` | Calls |
| `public/widget.js` | The embeddable chat widget |

## Add a chatbot to any website

```html
<script src="https://YOUR-FAHEEN-ADDRESS/widget.js" data-bot="bot_xxxxxxxxxxxxxxxx" async></script>
```

## API

Send your API key as `Authorization: Bearer <key>`.

| Method | Path | What it does |
|---|---|---|
| POST | `/v1/messages` | Send an SMS: `to` (E.164), `body`, optional `statusCallback` |
| GET | `/v1/messages` | Recent messages |
| GET | `/v1/messages/{sid}` | One message with its status history |
| POST | `/v1/devices` | Register an Android SIM gateway |
| GET/POST | `/v1/bots` | List or create chatbots |
| POST | `/v1/bots/draft` | Build a chatbot from a website or description |
| PATCH/DELETE | `/v1/bots/{id}` | Update or delete a chatbot |
| POST | `/v1/bots/{id}/chat` | Chat (streams by default; `"stream": false` for one JSON reply) |
| GET | `/v1/bots/{id}/conversations` | Saved conversations |

## Phone gateway protocol

An Android phone with a SIM becomes a carrier connector. Use `Authorization: Bearer <device token>`.

1. Poll `GET /v1/device/poll` every few seconds for `{ messages: [{ sid, to, body }] }`.
2. Send each one with Android's `SmsManager`.
3. Report `POST /v1/device/report` with `{ sid, status: "sent" | "delivered" | "failed" }`.

## Roadmap

Issues and boards live in Notion: Faheen, then Boards.
