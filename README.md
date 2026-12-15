# Faheen

AI chatbots for businesses: reads the business website, answers customers, takes orders, saves leads and books appointments, by chat or voice. Add it to any website with one line of HTML.

**Live app:** https://mariamparvez.github.io/Faheen/

Everything lives in `docs/` and is served by GitHub Pages. No build step.

- `docs/index.html` · Sign up / sign in with Google
- `docs/onboarding.html` · First-time setup: workspace name, goals (become campaigns), first channel
- `docs/signed-out.html` · Shown after signing out
- `docs/dashboard.html` · Campaigns, reach by channel, needs attention
- `docs/files.html` · All files: every flow across campaigns, filters, new file by channel, edit and delete (no sidebar)
- `docs/flow.html` · Flow builder: 1 Details · 2 Build flow · 3 Audience (import Excel/CSV or a Google Sheet link) · 4 Review
- `docs/channel.html` · Call, WhatsApp, Email, Messaging, RCM and Phone numbers (`?c=`)
- `docs/chatbot.html` · AI chatbot overview; `builder.html` builds it, `install.html` adds it to a website
- `docs/crm.html` · Customers
- `docs/case-study/` · Interactive case study (Faheen Paper design system: Be Vietnam Pro + Caveat)
- `docs/settings.html` · AI key, credits, backups
- `docs/assets/faheen.css` · The design system (one stylesheet for every page)
- `docs/assets/shell.js` · Sidebar and shared storage
- `docs/assets/charts.js` · Charts shared by the chatbot overview and Customers
- `docs/assets/campaigns.js` · Campaigns and flows, shared by the dashboard and flow builder
- `docs/assets/auth.css` · Sign-up and signed-out pages
- `docs/assets/search.js` · Search engine: ranked, typo-tolerant, phone-aware (Customers search and Ctrl+K quick search)
- `docs/sw.js` · Cache: app opens instantly and works offline; AI and sign-in requests are never cached
- `docs/widget.js` · The chatbot itself: runs the builder preview and the one-line website install
