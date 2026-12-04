const { STORES, SCRAPERS } = require("./stores");
const { queryFor, matchesFor, compare, plain } = require("./match");

// in-memory cache (per server instance / warm lambda)
const cache = new Map();
const TTL = 30 * 60 * 1000;
async function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL) return hit.v;
  const v = await fn();
  cache.set(key, { t: Date.now(), v });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return v;
}

async function storeSearch(store, q) {
  return cached(store + "|" + q.toLowerCase(), () => SCRAPERS[store](q));
}

async function search(q, stores = Object.keys(STORES)) {
  q = String(q || "").trim().slice(0, 80);
  if (!q) return { items: [], errors: {} };
  const errors = {};
  const lists = await Promise.all(stores.map((s) => storeSearch(s, q).catch((e) => { errors[s] = String(e.message || e); return []; })));
  // stores' own search is fuzzy (Market In returns coffee filters for "φέτα") → keep names containing every query word
  const words = plain(q).split(/[^a-zα-ω0-9]+/).filter((w) => w.length > 1).map((w) => w.slice(0, Math.max(3, w.length - 2)));
  const hit = (p) => { const n = " " + plain(p.name).replace(/[^a-zα-ω0-9]+/g, " "); return words.every((w) => n.includes(" " + w)); };
  const all = lists.flat();
  const good = all.filter(hit);
  return { items: good.length >= 3 ? good : all, errors };
}

// Look up a product in other stores with a short query, falling back to a shorter one
async function lookAlikes(name, stores, errors) {
  const q = queryFor(name);
  const q3 = q.split(" ").slice(0, 3).join(" ");
  const lists = await Promise.all(stores.map(async (s) => {
    try {
      let r = await storeSearch(s, q);
      if (r.length < 3 && q3 !== q) r = r.concat(await storeSearch(s, q3));
      return r;
    } catch (e) { errors[s] = String(e.message || e); return []; }
  }));
  return lists.flat();
}

async function product(store, id, name) {
  if (!SCRAPERS[store]) throw new Error("unknown store");
  const errors = {};
  const candidates = await lookAlikes(name, Object.keys(STORES), errors);
  let p = candidates.find((c) => c.store === store && c.id === String(id));
  if (!p && name) {
    const own = await storeSearch(store, name).catch(() => []);
    p = own.find((c) => c.id === String(id));
  }
  if (!p) return { product: null, same: [], related: [], errors };
  const { same, related } = matchesFor(p, candidates);
  return { product: p, same, related, errors };
}

// For each basket line find the price in every store (same product, or cheapest close match)
async function basket(lines) {
  lines = (lines || []).slice(0, 40);
  const storesList = Object.keys(STORES);
  const rows = await Promise.all(lines.map(async (l) => {
    const errors = {};
    const cands = await lookAlikes(l.name, storesList, errors);
    const ref = cands.find((c) => c.store === l.store && c.id === String(l.id)) || { ...l, price: l.price };
    const per = {};
    for (const s of storesList) {
      if (s === l.store && cands.find((c) => c.store === s && c.id === String(l.id))) { per[s] = { ...ref, exact: true }; continue; }
      let best = null;
      for (const c of cands) {
        if (c.store !== s) continue;
        const r = compare(ref, c);
        if (r.same && (!best || r.score > best.score || (r.score === best.score && c.price < best.price))) best = { ...c, score: r.score, exact: true };
      }
      per[s] = best;
    }
    return { line: l, ref, per, qty: l.qty || 1 };
  }));
  const totals = {};
  for (const s of storesList) {
    let sum = 0, found = 0;
    for (const r of rows) if (r.per[s]) { sum += r.per[s].price * r.qty; found++; }
    totals[s] = { sum: +sum.toFixed(2), found, missing: rows.length - found };
  }
  return { rows, totals };
}

module.exports = { STORES, search, product, basket };
