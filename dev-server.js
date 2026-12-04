// Local server: static files + /api/* functions (same handlers Vercel runs). node dev-server.js
const http = require("http"), fs = require("fs"), path = require("path");
const PORT = process.env.PORT || 4780;
const ROOT = __dirname;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".css": "text/css" };
http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const api = p.match(/^\/api\/([a-z]+)$/);
  if (api && fs.existsSync(path.join(ROOT, "api", api[1] + ".js"))) return require("./api/" + api[1])(req, res);
  let f = path.normalize(path.join(ROOT, p === "/" ? "index.html" : p));
  if (!f.startsWith(ROOT) || /^[\\/](lib|scripts|api|node_modules|\.git|\.github)([\\/]|$)/.test(f.slice(ROOT.length))) { res.statusCode = 403; return res.end(); }
  fs.readFile(f, (err, data) => {
    if (err) { res.statusCode = 404; return res.end("not found"); }
    res.setHeader("Content-Type", TYPES[path.extname(f)] || "application/octet-stream");
    res.end(data);
  });
}).listen(PORT, () => console.log(`Καλάθι running → http://localhost:${PORT}`));
