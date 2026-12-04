// Cross-store product matching: "ΚΡΙ ΚΡΙ Γιαούρτι Στραγγιστό 2% 1kg" ≈ "Κρι Κρι Γιαούρτι Στραγγιστό 2% Λιπαρά 1kg"

const GR = { α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o" };

function plain(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}
function translit(s) { return plain(s).replace(/[α-ως]/g, (c) => GR[c] || c); }

const STOP = new Set(["kai", "me", "se", "to", "ta", "tis", "tou", "ton", "apo", "gia", "lipara", "lip", "tem", "temachia", "syskevasia", "pack", "the", "and", "with", "choris"]);

// Returns grams / ml (×count) for things like 1kg, 3x200g, 850γρ, 1,5lt, 6x330ml, 1κιλό
function size(name) {
  const s = plain(name).replace(/(\d),(\d)/g, "$1.$2");
  const E = "(?![a-zα-ω])"; // \b doesn't work for Greek letters
  const U = "(kg|kgr|κιλ[α-ω]*|κ" + E + "|gr?" + E + "|γρ?" + E + "|γραμ[α-ω]*|ml|μλ|lt?" + E + "|λιτ[α-ω]*|λ" + E + "|cl)";
  let mult = 1, m = s.match(new RegExp("(\\d+)\\s*[xχ×*]\\s*(\\d+(?:\\.\\d+)?)\\s*" + U));
  let qty, unit;
  if (m) { mult = +m[1]; qty = +m[2]; unit = m[3]; }
  else {
    m = s.match(new RegExp("(\\d+(?:\\.\\d+)?)\\s*" + U));
    if (!m) { const t = s.match(/(\d+)\s*(τεμ|τμχ|φακ|ρολ|pcs|τεμάχια)/); return t ? { v: +t[1], t: "pcs" } : null; }
    qty = +m[1]; unit = m[2];
    const pack = s.match(/(\d+)\s*[xχ×]\s*(?!\d)/); if (pack) mult = +pack[1];
  }
  let t = "g", v = qty;
  if (/^(kg|kgr|κιλ|κ$)/.test(unit)) v = qty * 1000;
  else if (/^(ml|μλ)/.test(unit)) t = "ml";
  else if (/^cl/.test(unit)) { t = "ml"; v = qty * 10; }
  else if (/^(l|λ)/.test(unit)) { t = "ml"; v = qty * 1000; }
  return { v: Math.round(v * mult), t };
}

function percent(name) { const m = plain(name).replace(",", ".").match(/(\d+(?:\.\d)?)\s*%/); return m ? +m[1] : null; }

function tokens(name) {
  const t = translit(name)
    .replace(/(\d+(?:[.,]\d+)?)\s*(kg|kgr|kilo\w*|gr?|ml|lt?|litr\w*|cl|%)/g, " ")
    .replace(/\d+\s*[xch×]\s*/g, " ")
    .split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
  return [...new Set(t.map((w) => w.slice(0, 6)))];
}

function features(p) {
  if (!p._f) {
    const tk = tokens(p.name);
    Object.defineProperty(p, "_f", { value: { tk, joined: tk.join(""), size: size(p.name), pct: percent(p.name) }, enumerable: false });
  }
  return p._f;
}

// 0..1 similarity, plus whether it's "the same product"
function compare(a, b) {
  const A = features(a), B = features(b);
  const inter = A.tk.filter((t) => B.tk.includes(t)).length;
  // brand glued vs spaced ("kri kri" / "krikri") → compare joined strings too
  let jac = inter / Math.max(1, Math.min(A.tk.length, B.tk.length) * 0.6 + Math.max(A.tk.length, B.tk.length) * 0.4);
  if (A.tk[0] && B.joined.startsWith(A.tk[0]) || B.tk[0] && A.joined.startsWith(B.tk[0])) jac += 0.12;
  const sizeEq = A.size && B.size ? A.size.t === B.size.t && Math.abs(A.size.v - B.size.v) <= Math.max(5, A.size.v * 0.03) : null;
  const pctEq = A.pct != null && B.pct != null ? A.pct === B.pct : null;
  let score = Math.min(1, jac);
  if (sizeEq === true) score += 0.15; else if (sizeEq === false) score -= 0.2;
  if (pctEq === true) score += 0.1; else if (pctEq === false) score -= 0.25;
  score = Math.max(0, Math.min(1, score));
  const same = score >= 0.72 && sizeEq !== false && pctEq !== false;
  return { score, same };
}

// Short query to look the product up in another store
function queryFor(name) {
  const words = plain(name)
    .replace(/(\d+(?:[.,]\d+)?)\s*(kg|kgr|κιλ\S*|gr?|γρ\S*|ml|lt?|λιτ\S*|%)/g, " ")
    .replace(/\d+\s*[xχ×]\s*\d*/g, " ")
    .replace(/[^a-zα-ω0-9 ]/g, " ")
    .split(/\s+/).filter((w) => w.length > 1 && !/^(και|με|σε|του|της|των|λιπαρα|αγαπημενο)$/.test(w));
  return words.slice(0, 4).join(" ");
}

// Find same/related products for `p` among candidates (other stores)
function matchesFor(p, candidates) {
  const seen = new Set([p.store + ":" + p.id]);
  const scored = [];
  for (const c of candidates) {
    const k = c.store + ":" + c.id;
    if (seen.has(k)) continue; seen.add(k);
    const r = compare(p, c);
    if (r.score >= 0.35) scored.push({ ...c, score: +r.score.toFixed(2), same: r.same });
  }
  scored.sort((a, b) => b.score - a.score);
  // keep only the best "same" per store; the rest go to related
  const sameByStore = {};
  for (const s of scored) if (s.same && !sameByStore[s.store] && s.store !== p.store) sameByStore[s.store] = s;
  const same = Object.values(sameByStore).sort((a, b) => a.price - b.price);
  const related = scored.filter((s) => !same.includes(s)).slice(0, 16)
    .sort((a, b) => (a.unitPrice || a.price) - (b.unitPrice || b.price));
  return { same, related };
}

module.exports = { size, percent, tokens, compare, queryFor, matchesFor, plain };
