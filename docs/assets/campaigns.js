// Faheen campaigns: groups of flows (Marketing, Customer support, or your own).
// Shared by the dashboard and the flow builder. Saved in this browser until Faheen has a server.
(() => {
  const S = window.FaheenStore;
  const CHANNELS = [
    { id: "call", name: "Call", icon: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/>' },
    { id: "whatsapp", name: "WhatsApp", icon: '<path d="M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9L3 21"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>' },
    { id: "email", name: "Email", icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>' },
    { id: "messaging", name: "SMS", icon: '<path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8m-8 3h5"/>' },
    { id: "ai", name: "AI chatbot", icon: '<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4M9 12h.01M15 12h.01M9 16h6"/>' },
    { id: "rcm", name: "RCM", icon: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v5"/>' },
  ];
  const icon = id => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${(CHANNELS.find(c => c.id === id) || CHANNELS[3]).icon}</svg>`;

  // Shown until the first real flow exists, always labelled "Sample" in the UI.
  const SAMPLE = [
    { name: "Marketing", sample: true, flows: [
      { id: "s1", createdAt: Date.UTC(2026, 11, 2), name: "Diwali offer reminders", channel: "whatsapp", status: "Live", metric: "read rate", rate: 42, goal: 70 },
      { id: "s2", createdAt: Date.UTC(2026, 11, 5), name: "Cart recovery texts", channel: "messaging", status: "Live", metric: "reply rate", rate: 18, goal: 30 },
      { id: "s3", createdAt: Date.UTC(2026, 11, 9), name: "New collection launch", channel: "email", status: "Live", metric: "open rate", rate: 61, goal: 50 },
    ], reach: { call: 3100, whatsapp: 9800, email: 5200, messaging: 4400, ai: 5200, rcm: 2100 } },
    { name: "Customer support", sample: true, flows: [
      { id: "s4", createdAt: Date.UTC(2026, 11, 1), name: "After-hours callback line", channel: "call", status: "Live", metric: "answered", rate: 56, goal: 85 },
      { id: "s5", createdAt: Date.UTC(2026, 11, 7), name: "Order status on WhatsApp", channel: "whatsapp", status: "Live", metric: "resolved", rate: 88, goal: 80 },
    ], reach: { call: 6300, whatsapp: 5800, email: 3400, messaging: 2300, ai: 6000, rcm: 900 } },
  ];

  const real = () => S.get("campaigns", null);
  const C = {
    CHANNELS, icon,
    isSample: () => !real(),
    all: () => real() || SAMPLE,
    save(list) { S.set("campaigns", list.map(c => Object.assign({}, c, { sample: undefined }))); },
    // Turning sample data into the user's own the first time they change anything.
    mine() { return real() || [{ name: "Marketing", flows: [], reach: {} }, { name: "Customer support", flows: [], reach: {} }]; },
    addCampaign(name) { const list = real() || []; if (!list.some(c => c.name.toLowerCase() === name.toLowerCase())) list.push({ name, flows: [], reach: {} }); C.save(list); return list; },
    saveFlow(flow) {
      if (!flow.createdAt) flow.createdAt = Date.now();
      flow.updatedAt = Date.now();
      const list = C.mine();
      list.forEach(c => { c.flows = c.flows.filter(f => f.id !== flow.id); });
      let camp = list.find(c => c.name === flow.campaign);
      if (!camp) { camp = { name: flow.campaign, flows: [], reach: {} }; list.push(camp); }
      camp.flows.unshift(flow);
      C.save(list);
    },
    // Deleting from sample data first keeps the other samples as the user's own, so nothing else disappears.
    deleteFlow(id) { const list = real() || JSON.parse(JSON.stringify(SAMPLE)); list.forEach(c => { c.flows = c.flows.filter(f => f.id !== id); }); C.save(list); },
    renameCampaign(from, to) { const list = real() || JSON.parse(JSON.stringify(SAMPLE)); const c = list.find(x => x.name === from); if (c && to && !list.some(x => x.name.toLowerCase() === to.toLowerCase())) c.name = to; C.save(list); },
    deleteCampaign(name) { const list = (real() || JSON.parse(JSON.stringify(SAMPLE))).filter(c => c.name !== name); C.save(list); },
    flow(id) { for (const c of C.all()) { const f = c.flows.find(x => x.id === id); if (f) return Object.assign({ campaign: c.name }, f); } return null; },
  };
  window.FaheenCampaigns = C;
})();
