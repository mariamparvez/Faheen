# Faheen

AI chatbots for businesses: reads the business website, answers customers, takes orders, saves leads and books appointments, by chat or voice. Add it to any website with one line of HTML.

**Live app:** https://mariamparvez.github.io/Faheen/

Everything lives in `docs/` and is served by GitHub Pages. No build step.

- `docs/index.html` · Overview dashboard
- `docs/builder.html` · Chatbot builder
- `docs/install.html` · One-line website install
- `docs/crm.html` · Customers
- `docs/settings.html` · AI key, credits, backups
- `docs/design-system.html` · Colours, type and components
- `docs/assets/faheen.css` · The design system (one stylesheet for every page)
- `docs/assets/shell.js` · Sidebar and shared storage
- `docs/assets/charts.js` · Charts shared by Overview and Customers
- `docs/assets/search.js` · Search engine: ranked, typo-tolerant, phone-aware (Customers search and Ctrl+K quick search)
- `docs/sw.js` · Cache: app opens instantly and works offline; AI and sign-in requests are never cached
- `docs/widget.js` · The chatbot itself: runs the builder preview and the one-line website install
