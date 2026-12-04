// Daily snapshot: scrape tracked queries in every store, append price changes to data/history/<store>.json,
// write data/offers.json, data/basics.json and data/meta.json. Run: node scripts/snapshot.js
const fs = require("fs");
const path = require("path");
const { STORES, SCRAPERS } = require("../lib/stores");
const { plain, size } = require("../lib/match");

const DATA = path.join(__dirname, "..", "data");
const HIST = path.join(DATA, "history");
const tracked = JSON.parse(fs.readFileSync(path.join(DATA, "tracked.json"), "utf8"));
const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Athens" }); // YYYY-MM-DD
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };

async function scrapeStore(store) {
  const found = new Map(), byQuery = {};
  let errors = 0;
  const queries = [...new Set([...tracked.queries, ...tracked.basics.map((b) => b.q)])];
  for (const q of queries) {
    try {
      const items = await SCRAPERS[store](q);
      byQuery[q] = items;
      for (const it of items) found.set(it.id, it);
    } catch (e) { errors++; console.warn(store, q, e.message); }
    await sleep(400);
  }
  return { found, byQuery, errors };
}

// Cost of the basic quantity using this product; null if the pack is far from that size (bulk/catering/mini)
function perUnitCost(it, b) {
  const s = size(it.name);
  if (b.unit === "τεμ") {
    const pcs = +((plain(it.name).match(/(\d+)\s*(αδα|τεμ|ρολ|τμχ)/) || [])[1] || (s && s.t === "pcs" ? s.v : 0));
    if (!pcs || pcs < b.qty * 0.5 || pcs > b.qty * 2.6) return null;
    return (it.price / pcs) * b.qty;
  }
  const amount = s && s.t !== "pcs" ? s.v / 1000 : null; // kg or l
  if (amount && (amount < b.qty * 0.3 || amount > b.qty * 3)) return null;
  const unitOk = (it.unit || "").startsWith(b.unit.slice(0, 3));
  if (it.unitPrice && unitOk) return it.unitPrice * b.qty;
  if (amount) return (it.price / amount) * b.qty;
  return null;
}
const hasWord = (n, m) => (" " + n).includes(" " + m);

(async () => {
  fs.mkdirSync(HIST, { recursive: true });
  const offers = [], basics = { date: today, items: tracked.basics.map((b) => b.label), stores: {} };
  const meta = { updated: today, at: new Date().toISOString(), stores: {} };

  for (const store of Object.keys(STORES)) {
    console.log("→", store);
    const { found, byQuery, errors } = await scrapeStore(store);
    const file = path.join(HIST, store + ".json");
    const hist = readJSON(file, {});
    for (const [id, it] of found) {
      const h = hist[id] || (hist[id] = { h: [] });
      Object.assign(h, { n: it.name, u: it.url, i: it.img, un: it.unit, c: it.category || h.c || "", seen: today });
      const rec = [today, it.price, it.unitPrice ?? null, it.offer ? 1 : 0];
      const last = h.h[h.h.length - 1];
      if (last && last[0] === today) h.h[h.h.length - 1] = rec;
      else if (!last || last[1] !== rec[1] || last[3] !== rec[3]) h.h.push(rec);
      if (it.offer) offers.push({ ...it });
    }
    fs.writeFileSync(file, JSON.stringify(hist));
    meta.stores[store] = { products: found.size, total: Object.keys(hist).length, errors };

    // basic basket: cheapest suitable product per basic item
    const row = { total: 0, found: 0, picks: [] };
    for (const b of tracked.basics) {
      let best = null;
      for (const it of byQuery[b.q] || []) {
        const n = plain(it.name).replace(/[^a-zα-ω0-9%]+/g, " ");
        if (!b.must.every((m) => hasWord(n, m)) || b.not.some((m) => n.includes(plain(m)))) continue;
        if (b.must.some((m) => new RegExp("(με|γευση|αρωμα|σαλτσα|τυπου)( \\S+)? " + m).test(n))) continue; // "τορτελίνι με φέτα", "γεύση βούτυρο"
        const cost = perUnitCost(it, b);
        if (cost == null || !(cost > 0)) continue;
        if (!best || cost < best.cost) best = { cost: +cost.toFixed(2), id: it.id, name: it.name, price: it.price };
      }
      row.picks.push(best);
      if (best) { row.total += best.cost; row.found++; }
    }
    row.total = +row.total.toFixed(2);
    basics.stores[store] = row;
  }

  offers.sort((a, b) => (a.category || "").localeCompare(b.category || "") || a.price - b.price);
  fs.writeFileSync(path.join(DATA, "offers.json"), JSON.stringify({ date: today, items: offers }));
  fs.writeFileSync(path.join(DATA, "basics.json"), JSON.stringify(basics));
  fs.writeFileSync(path.join(DATA, "meta.json"), JSON.stringify(meta, null, 1));
  console.log(JSON.stringify(meta), "offers:", offers.length);
})();
