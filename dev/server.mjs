// Pelayan fail statik untuk ujian tempatan Sistem Pemantauan MPB (Node, tanpa pakej tambahan).
// Akar = folder mpb-app. "/" memberi dev/index.html; fail yang tiada di akar dicari dalam public/.
// Guna:  node dev/server.mjs [port]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { join, normalize, extname, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const port = Number(process.argv[2]) || 8788;
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".sql": "text/plain; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

async function find(path) {
  for (const base of [root, join(root, "public")]) {
    const full = normalize(join(base, path));
    if (!full.startsWith(root + sep)) continue;
    try { if ((await stat(full)).isFile()) return full; } catch {}
  }
  return null;
}

createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if (path === "/" || path === "/index.html") path = "/dev/index.html";
  const file = await find(path);
  if (!file) { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("Not found"); return; }
  res.writeHead(200, { "Content-Type": TYPES[extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(await readFile(file));
}).listen(port, () => console.log(`MPB ujian tempatan: http://localhost:${port}/`));
