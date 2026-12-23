# Faheen super admin portal

Only the admin account can open it. It shows how Faheen is being used — businesses, sign-ups, who is
active, messages per channel (WhatsApp, Call, SMS, Email), chatbot replies, flows launched and errors —
over 7, 30 or 90 days, with the change against the previous period.

It stores **counts only**. Each business's customers, messages, chats and flows live in that business's
own Firebase project (created in its own Google account when it connects Google in the app). The
server rejects anything that isn't a known count, so content can't be sent here by mistake.

## Deploy to Google Cloud Run (one time, about 15 minutes)

You need a Google Cloud project with billing switched on (Cloud Run and Firestore have free monthly
allowances; a small portal like this normally stays inside them).

```sh
# from the repo root
gcloud config set project <your-admin-project>
gcloud services enable run.googleapis.com firestore.googleapis.com cloudbuild.googleapis.com
gcloud firestore databases create --location=asia-south1
gcloud run deploy faheen-admin --source . --region asia-south1 --allow-unauthenticated \
  --set-env-vars FIREBASE_PROJECT_ID=faheen-56584,ADMIN_EMAIL=<admin gmail>,ALLOWED_ORIGINS=https://mariamparvez.github.io
```

`--allow-unauthenticated` only opens the door; every number needs the admin's Google sign-in.

Then:

1. Firebase console (project `faheen-56584`) → Authentication → Settings → Authorized domains → add
   the `…run.app` address Cloud Run printed, so the admin can sign in there.
2. In `docs/assets/shell.js`, set `ADMIN_API` to that address and push. The app starts sending counts.

## "Connect your Google account" (needed by the app, not by this portal)

1. Google Cloud console → APIs & Services → OAuth consent screen: app name Faheen, your support email,
   home page and privacy policy URLs, and these scopes:
   `gmail.send`, `cloud-platform`, `firebase` (plus `openid`, `email`).
2. Credentials → Create OAuth client ID → Web application → Authorized JavaScript origins:
   `https://mariamparvez.github.io`. Put the client ID in `GOOGLE_CLIENT_ID` in `docs/assets/shell.js`.
3. While the app is in testing, add test users (up to 100). To launch publicly, press **Publish app**
   and submit for verification: Google reviews the sensitive scopes (usually 3–5 business days) and
   asks for a privacy policy and a short demo video showing why each permission is needed.

## Test

`cd admin && npm install && node test.mjs`
