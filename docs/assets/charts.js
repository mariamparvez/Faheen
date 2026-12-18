// Faheen charts: small, dependency-free SVG charts shared by Overview and Customers.
// Colours come from CSS tokens; text always uses text tokens, never series colours.
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const el = (tag, attrs = {}, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.append(n); return n; };
  const DAY = 864e5;
  const dayKey = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const SERIES = [
    { type: "Lead", label: "Leads", color: "--series-lead" },
    { type: "Order", label: "Orders", color: "--series-order" },
    { type: "Booking", label: "Bookings", color: "--series-booking" },
    { type: "Handoff", label: "Handoffs", color: "--series-handoff" },
  ];

  // Counts per day for the last n days → [{ day, Lead, Order, ... }]
  function byDay(records, n, pick = () => 1) {
    const today = dayKey(Date.now()), days = [];
    for (let i = n - 1; i >= 0; i--) days.push({ day: today - i * DAY, Lead: 0, Order: 0, Booking: 0, Handoff: 0 });
    const idx = new Map(days.map((d, i) => [d.day, i]));
    records.forEach(r => { const i = idx.get(dayKey(r.createdAt)); if (i != null && r.type in days[i]) days[i][r.type] += pick(r); });
    return days;
  }

  // Sparkline: one series, last value marked.
  function sparkline(svg, values, colorVar = "--series-lead") {
    svg.innerHTML = ""; svg.setAttribute("viewBox", "0 0 96 28"); svg.setAttribute("aria-hidden", "true");
    const max = Math.max(1, ...values), w = 96 / Math.max(1, values.length - 1);
    const pts = values.map((v, i) => [i * w, 25 - (v / max) * 21]);
    el("path", { d: "M" + pts.map(p => p.join(",")).join("L"), fill: "none", stroke: css(colorVar), "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }, svg);
    const last = pts[pts.length - 1]; el("circle", { cx: last[0], cy: last[1], r: 3, fill: css(colorVar), stroke: css("--bg-surface"), "stroke-width": 1.5 }, svg);
  }

  // Stacked bars by day with hover tooltip, legend and a table fallback.
  function stackedBars(host, days, opts = {}) {
    host.innerHTML = ""; host.classList.add("chart");
    const H = opts.height || 220, W = Math.max(320, host.clientWidth || 640), pad = { t: 12, r: 8, b: 26, l: 0 };
    const series = SERIES.filter(s => days.some(d => d[s.type] > 0)).length ? SERIES.filter(s => days.some(d => d[s.type] > 0)) : SERIES.slice(0, 3);
    const totals = days.map(d => series.reduce((t, s) => t + d[s.type], 0));
    const max = Math.max(4, ...totals), step = Math.ceil(max / 4), top = step * 4;
    // Axis column = widest tick label + 8px, so labels start flush with the card content edge
    const ctx = (stackedBars.cv ||= document.createElement("canvas")).getContext("2d"); ctx.font = "500 11px " + (css("--font-ui") || "sans-serif");
    pad.l = Math.ceil(Math.max(...[0, 1, 2, 3, 4].map(i => ctx.measureText(String(step * i)).width))) + 8;
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opts.label || "Activity by day" }, host);
    const ih = H - pad.t - pad.b, iw = W - pad.l - pad.r, bw = iw / days.length, gap = Math.max(2, bw * .28);
    const g = el("g", { class: "grid" }, svg), ax = el("g", { class: "axis" }, svg);
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + ih - (i / 4) * ih;
      el("line", { x1: pad.l, x2: W - pad.r, y1: y, y2: y }, g);
      el("text", { x: pad.l - 8, y: y + 4, "text-anchor": "end" }, ax).textContent = step * i;
    }
    const fmt = t => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    days.forEach((d, i) => {
      const x = pad.l + i * bw + gap / 2, w = bw - gap; let y = pad.t + ih;
      series.forEach((s, k) => {
        const v = d[s.type]; if (!v) return;
        const h = (v / top) * ih; y -= h;
        const isTop = series.slice(k + 1).every(s2 => !d[s2.type]);
        el("rect", { x, y: y + (isTop ? 0 : 1), width: w, height: Math.max(1, h - (isTop ? 0 : 1)), rx: isTop ? Math.min(4, w / 2) : 0, fill: css(s.color) }, svg);
      });
      if (i % Math.ceil(days.length / 7) === 0 || i === days.length - 1) el("text", { x: i === 0 ? pad.l : i === days.length - 1 ? W - pad.r : x + w / 2, y: H - 6, "text-anchor": i === 0 ? "start" : i === days.length - 1 ? "end" : "middle" }, ax).textContent = fmt(d.day);
    });
    // hover layer
    const tip = document.createElement("div"); tip.className = "chart-tip"; tip.hidden = true; host.append(tip);
    days.forEach((d, i) => {
      const hit = el("rect", { class: "hit", x: pad.l + i * bw, y: pad.t, width: bw, height: ih, tabindex: 0, "aria-label": `${fmt(d.day)}: ` + series.map(s => `${d[s.type]} ${s.label.toLowerCase()}`).join(", ") }, svg);
      const show = () => {
        tip.innerHTML = `<b>${fmt(d.day)}</b><br>` + series.map(s => `<i style="background:${css(s.color)}"></i>${s.label} <b>${d[s.type]}</b>`).join("<br>");
        const r = host.getBoundingClientRect(), sx = r.width / W;
        tip.style.left = (pad.l + i * bw + bw / 2) * sx + "px"; tip.style.top = pad.t * sx + 4 + "px"; tip.hidden = false;
      };
      hit.addEventListener("mouseenter", show); hit.addEventListener("focus", show);
      hit.addEventListener("mouseleave", () => tip.hidden = true); hit.addEventListener("blur", () => tip.hidden = true);
    });
    if (opts.legend) {
      opts.legend.innerHTML = series.map(s => `<span><i style="background:${css(s.color)}"></i>${s.label}</span>`).join("");
    }
  }

  window.FaheenCharts = { SERIES, byDay, sparkline, stackedBars, dayKey, DAY };
})();
