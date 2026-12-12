// Faheen search: a full-text search engine that runs in the browser.
// Typo-tolerant ("priyaa" finds Priya), prefix matching ("hood" finds hoodie),
// phone numbers match with or without spaces or +91, and results are ranked by relevance.
window.FaheenSearch = (() => {
  const fold = s => String(s == null ? "" : s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const words = s => fold(s).match(/[\p{L}\p{N}]+/gu) || [];

  // Turns one field into searchable terms. Phone-like runs of digits also index as one joined number
  // and without the Indian country code, so "98765 43210", "+91 9876543210" and "43210" all match.
  function terms(value) {
    const out = words(value), digits = String(value == null ? "" : value).replace(/\D/g, "");
    if (digits.length >= 6) { out.push(digits); if (digits.length === 12 && digits.startsWith("91")) out.push(digits.slice(2)); }
    return out;
  }

  // Edit distance, stopping early once it can no longer be within max.
  function within(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return false;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return false;
      prev = cur;
    }
    return prev[b.length] <= max;
  }

  /** fields: { name: boost, … } or { name: { boost, get: doc => value } }. idOf: doc => id. */
  function index(docs, fields, idOf = d => d.id) {
    const spec = Object.entries(fields).map(([k, v]) => typeof v === "number" ? { boost: v, get: d => d[k] } : { boost: v.boost || 1, get: v.get || (d => d[k]) });
    const postings = new Map(), byId = new Map();
    docs.forEach(doc => {
      const id = idOf(doc); byId.set(id, doc);
      spec.forEach(({ boost, get }) => terms(get(doc)).forEach(t => {
        let p = postings.get(t); if (!p) postings.set(t, p = new Map());
        p.set(id, Math.max(p.get(id) || 0, boost));
      }));
    });
    const vocab = [...postings.keys()], N = byId.size || 1;

    // Every doc that matches all query words, best first: exact > prefix > typo, rarer words weigh more.
    function search(query, { limit = Infinity } = {}) {
      const q = terms(query);
      if (!q.length) return [];
      let scores = null;
      for (const word of new Set(q)) {
        const typo = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0, hits = new Map();
        for (const t of vocab) {
          const quality = t === word ? 1 : word.length >= 2 && t.startsWith(word) ? 0.75 : typo && within(word, t, typo) ? 0.5 : 0;
          if (!quality) continue;
          const p = postings.get(t), idf = Math.log(1 + N / p.size);
          p.forEach((boost, id) => hits.set(id, Math.max(hits.get(id) || 0, quality * boost * idf)));
        }
        if (scores) { const next = new Map(); hits.forEach((s, id) => { if (scores.has(id)) next.set(id, scores.get(id) + s); }); scores = next; }
        else scores = hits;
        if (!scores.size) return [];
      }
      return [...scores].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id, score]) => ({ id, score, doc: byId.get(id) }));
    }
    return { search, size: byId.size };
  }

  // Escapes text and wraps the parts that match the query in <mark>.
  function highlight(text, query) {
    const esc = s => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const raw = String(text == null ? "" : text), q = words(query).filter(w => w.length > 1);
    if (!q.length) return esc(raw);
    const folded = fold(raw), marks = new Array(raw.length).fill(false);
    if (folded.length === raw.length) q.forEach(w => { let i = -1; while ((i = folded.indexOf(w, i + 1)) !== -1) for (let k = i; k < i + w.length; k++) marks[k] = true; });
    let out = "", open = false;
    for (let i = 0; i < raw.length; i++) { if (marks[i] !== open) { out += marks[i] ? "<mark>" : "</mark>"; open = marks[i]; } out += esc(raw[i]); }
    return out + (open ? "</mark>" : "");
  }

  return { index, highlight, terms };
})();
