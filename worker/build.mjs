// Bina worker/dist/index.js (satu fail) daripada lib/ dan public/.
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("worker/dist", { recursive: true });
copyFileSync("public/app.js", "worker/dist/app.js.txt");
await build({ entryPoints: ["worker/index.js"], bundle: true, format: "esm", outfile: "worker/dist/index.js", platform: "neutral",
  loader: { ".html": "text", ".css": "text", ".txt": "text", ".png": "binary", ".svg": "text" }, minify: false });
console.log("worker/dist/index.js siap");
