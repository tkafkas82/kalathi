const { product } = require("../lib/service");
module.exports = async (req, res) => {
  const u = new URL(req.url, "http://x").searchParams;
  try {
    const r = await product(u.get("store"), u.get("id"), u.get("name") || "");
    res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=3600");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(r));
  } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: String(e.message || e) })); }
};
