// Scrapers for supermarket public search pages. No dependencies (Node 18+ fetch).
// Each returns [{store, id, name, price, oldPrice, unitPrice, unit, img, url}]

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const STORES = {
  sklavenitis: { name: "Σκλαβενίτης", color: "#e2001a", site: "https://www.sklavenitis.gr" },
  mymarket: { name: "My Market", color: "#006bc2", site: "https://www.mymarket.gr" },
  marketin: { name: "Market In", color: "#f39200", site: "https://www.market-in.gr" },
};

async function get(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "el-GR,el;q=0.9" }, signal: ctrl.signal });
    if (!r.ok) throw new Error(url + " → HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}

const ENT = { amp: "&", quot: '"', lt: "<", gt: ">", nbsp: " ", "#39": "'", apos: "'" };
function decode(s) {
  return String(s || "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z0-9#]+);/gi, (m, e) => ENT[e] ?? m)
    .replace(/\s+/g, " ").trim();
}
const num = (s) => { const m = String(s || "").replace(/\s/g, "").match(/(\d+(?:[.,]\d+)?)/); return m ? parseFloat(m[1].replace(",", ".")) : null; };
const pick = (s, re) => { const m = s.match(re); return m ? m[1] : null; };
function dedupe(list) { const seen = new Set(); return list.filter((p) => p && p.price && !seen.has(p.id) && seen.add(p.id)); }

// ---------- Σκλαβενίτης ----------
async function sklavenitis(q) {
  const html = await get(`https://www.sklavenitis.gr/apotelesmata-anazitisis/?Query=${encodeURIComponent(q)}`);
  const parts = html.split('<div data-plugin-product=').slice(1);
  return dedupe(parts.map((p) => {
    const id = pick(p, /&quot;sku&quot;:&quot;(\d+)&quot;/);
    const href = pick(p, /<h4 class="product__title">\s*<a href="([^"]+)"/);
    const name = decode(pick(p, /<h4 class="product__title">\s*<a[^>]*>([^<]+)</));
    const prices = [...p.matchAll(/data-price="([\d,.]+)"/g)].map((m) => num(m[1]));
    const deleted = num(pick(p, /class="[^"]*deleted[^"]*"[^>]*>\s*([\d,.]+)/));
    const kil = pick(p, /class="priceKil">\s*([\d,.]+)\s*€\s*<span>\/?([^<]*)</);
    const unit = pick(p, /class="priceKil">[^<]*<span>\/?([^<]*)</);
    if (!id || !name) return null;
    const price = prices[0];
    return {
      store: "sklavenitis", id, name, price,
      oldPrice: deleted && deleted > price ? deleted : null,
      unitPrice: num(kil), unit: decode(unit) || "κιλό",
      img: pick(p, /<img src="(https:\/\/s1\.sklavenitis\.gr[^"]+)"/),
      url: href ? "https://www.sklavenitis.gr" + href : null,
      category: decode(pick(p, /&quot;item_category&quot;:&quot;([^&]+)&quot;/)),
      offer: decode(pick(p, /class="offerIcon__img"[^>]*alt="([^"]+)"/)) || (deleted && deleted > price ? "Προσφορά" : null),
    };
  }));
}

// ---------- My Market ----------
async function mymarket(q) {
  const html = await get(`https://www.mymarket.gr/search?query=${encodeURIComponent(q)}`);
  const parts = html.split('<article data-controller="google-analytics"').slice(1);
  return dedupe(parts.map((p) => {
    let ga = {};
    try { ga = JSON.parse(decode(pick(p, /data-google-analytics-item-value="([^"]+)"/))); } catch {}
    const whole = pick(p, /teaser-display-price-whole">(\d+)</);
    const frac = pick(p, /teaser-display-price-fraction">(\d+)</);
    const price = whole != null ? parseFloat(whole + "." + (frac || "0")) : num(ga.price);
    const old = num(pick(p, /class="[^"]*(?:old|initial|previous|strike)[^"]*price[^"]*"[^>]*>[^\d]*([\d,.]+)/i));
    const m = p.match(/measure-label-wrapper">\s*<span[^>]*>([\d,.]+)€<\/span>\s*<span>([^<]+)</);
    const id = ga.id || pick(p, /data-add-to-cart-variant-value="(\d+)"/);
    const name = ga.name || decode(pick(p, /<p class="line-clamp-2">([^<]+)</));
    if (!id || !name) return null;
    return {
      store: "mymarket", id: String(id), name: decode(name), price,
      oldPrice: old && old > price ? old : null,
      unitPrice: m ? num(m[1]) : null,
      unit: m ? decode(m[2]).replace(/^Τιμή\s*/i, "").replace(/ού$/, "ό") : "",
      img: pick(p, /<img[^>]*src="(https:\/\/cdn\.mymarket\.gr[^"]+)"/),
      url: pick(p, /<a href="(https:\/\/www\.mymarket\.gr\/[^"]+)"/),
      category: [ga.category2, ga.category3].filter(Boolean).join(" / "),
      offer: /is-on-offer/.test(p) ? decode(pick(p, /offer-note--message">([^<]+)</)) || "Προσφορά" : null,
    };
  }));
}

// ---------- Market In ----------
async function marketin(q) {
  const html = await get(`https://www.market-in.gr/el-gr/ALL?Title=${encodeURIComponent(q)}`);
  const parts = html.split('<div class="product-col">').slice(1);
  return dedupe(parts.map((p) => {
    const id = pick(p, /add-to-cart-btn" data-id="(\d+)"/) || pick(p, /data-id="(\d+)"/);
    const name = decode(pick(p, /class="product-ttl">([^<]+)</));
    const priceTxt = pick(p, /class="new-price(?:\s[^"]*)?">\s*([^<]+)</);
    const old = num(pick(p, /class="old-price(?:\s[^"]*)?">\s*([^<]+)</));
    const kg = pick(p, /([\d,.]+)\s*€\s*\/\s*(κιλό|λίτρο|τεμ)/);
    const kgUnit = pick(p, /[\d,.]+\s*€\s*\/\s*(κιλό|λίτρο|τεμ)/);
    if (!id || !name || !priceTxt) return null;
    const price = num(priceTxt);
    const perKgOnly = /\/\s*κιλό/.test(priceTxt); // loose items priced per kg
    const img = pick(p, /class="product-thumb"><img src="([^"]+)"/);
    return {
      store: "marketin", id, name, price,
      oldPrice: old && old > price ? old : null,
      unitPrice: perKgOnly ? price : num(kg),
      unit: perKgOnly ? "κιλό" : kgUnit || "",
      img: img ? (img.startsWith("http") ? img : "https://www.market-in.gr" + img) : null,
      url: pick(p, /<a href="(https:\/\/www\.market-in\.gr[^"]+)" class="product-thumb"/),
      category: "",
      offer: /logo_meiosi_timon/.test(p) ? "Μείωση τιμών" : old && old > price ? "Προσφορά" : null,
    };
  }));
}

const SCRAPERS = { sklavenitis, mymarket, marketin };

async function searchAll(q, stores = Object.keys(SCRAPERS)) {
  const out = await Promise.all(stores.map(async (s) => {
    try { return { store: s, items: await SCRAPERS[s](q) }; }
    catch (e) { return { store: s, items: [], error: String(e.message || e) }; }
  }));
  return {
    items: out.flatMap((o) => o.items),
    errors: Object.fromEntries(out.filter((o) => o.error).map((o) => [o.store, o.error])),
  };
}

module.exports = { STORES, SCRAPERS, searchAll, decode };
