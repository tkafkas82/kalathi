const { search } = require("../lib/service");
module.exports = async (req, res) => {
  const url = new URL(req.url, "http://x");
  try {
    const r = await search(url.searchParams.get("q"));
    res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=3600");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(r));
  } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ error: String(e.message || e) })); }
};
