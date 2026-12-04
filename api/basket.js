const { basket } = require("../lib/service");
module.exports = async (req, res) => {
  try {
    let body = req.body;
    if (!body || typeof body === "string") {
      const raw = typeof body === "string" ? body : await new Promise((ok) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => ok(d)); });
      body = raw ? JSON.parse(raw) : {};
    }
    const r = await basket(body.lines || []);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(r));
  } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: String(e.message || e) })); }
};
