// Abre o jogo no navegador: npm run jogar  (ou: node desktop/serve.js [porta])
// Atende só este computador e guarda as carreiras em arquivo (ver saveVault.js).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { createVault, handleVault } = require("./saveVault.js");

const ROOT = path.resolve(__dirname, "..");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".csv": "text/csv; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".wav": "audio/wav", ".woff2": "font/woff2",
};
const MAX_BODY = 200 * 1024 * 1024;

function createServer(vault = createVault(), root = ROOT) {
  return http.createServer((req, res) => {
    const end = (status, body = "", type = "application/json; charset=utf-8") =>
      res.writeHead(status, { "content-type": type, "cache-control": "no-cache" }).end(body);
    // Só nomes locais: impede que um site aponte o próprio domínio para cá.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "")) return end(403);
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch {
      return end(400);
    }

    if (pathname.includes("\0")) return end(400);

    if (pathname.startsWith("/__saves")) {
      const chunks = [];
      let size = 0;
      req.on("data", (c) => {
        size += c.length;
        if (size > MAX_BODY) req.destroy();
        else chunks.push(c);
      });
      req.on("end", () => {
        const out = handleVault(vault, { method: req.method, pathname, header: req.headers["x-corner"], body: Buffer.concat(chunks).toString("utf8") });
        end(out ? out.status : 404, out ? out.body : "");
      });
      return;
    }

    const file = path.join(root, pathname === "/" ? "index.html" : pathname);
    if (!file.startsWith(root + path.sep) || /[\\/]\.[^\\/]+/.test(file.slice(root.length))) return end(403);
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return end(404);
      const modified = st.mtime.toUTCString();
      const headers = { "content-type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-cache", "last-modified": modified };
      if (req.headers["if-modified-since"] === modified) return res.writeHead(304, headers).end();
      res.writeHead(200, { ...headers, "content-length": st.size });
      fs.createReadStream(file).on("error", () => res.destroy()).pipe(res);
    });
  });
}

if (require.main === module) {
  const port = Number(process.argv[2]) || 8010;
  const vault = createVault();
  createServer(vault)
    .on("error", (err) => {
      console.error(err.code === "EADDRINUSE" ? `A porta ${port} já está em uso: o jogo pode já estar aberto em http://localhost:${port}` : err.message);
      process.exit(1);
    })
    .listen(port, "127.0.0.1", () => console.log(`Corner em http://localhost:${port}\nCarreiras salvas em ${vault.dir}`));
}

module.exports = { createServer };
