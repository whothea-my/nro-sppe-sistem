// Menjana salinan SQL untuk D1 Console (kotak satu baris): buang komen "--" dan "/* */", satu pernyataan setiap baris.
// Guna:  node dev/build-console.mjs   → d1-console/ (fail besar dipecah <= 80 KB)
import { readFileSync, writeFileSync } from "node:fs";
function strip(sql) {
  let out = "", i = 0, q = false;
  while (i < sql.length) {
    const c = sql[i], n = sql[i + 1];
    if (q) { out += c; if (c === "'") { if (n === "'") { out += n; i++; } else q = false; } i++; continue; }
    if (c === "'") { q = true; out += c; i++; continue; }
    if (c === "-" && n === "-") { while (i < sql.length && sql[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { i = sql.indexOf("*/", i + 2); i = i < 0 ? sql.length : i + 2; continue; }
    out += c === "\n" || c === "\r" || c === "\t" ? " " : c; i++;
  }
  // pecah pada ; di luar rentetan
  const st = []; let cur = ""; q = false;
  for (let j = 0; j < out.length; j++) { const c = out[j]; cur += c; if (c === "'") q = !q; else if (c === ";" && !q) { st.push(cur.replace(/\s+/g, " ").trim()); cur = ""; } }
  if (cur.trim()) st.push(cur.replace(/\s+/g, " ").trim());
  return st.filter((s) => s && s !== ";");
}
for (const [src, dst] of [["schema.sql", "1-schema.sql"], ["seed.sql", "2-seed.sql"], ["seed-data.sql", "3-seed-data.sql"]]) {
  const st = strip(readFileSync(src, "utf8"));
  // Bahagikan kepada fail <= 80 KB supaya mudah ditampal.
  const parts = [[]]; let size = 0;
  for (const x of st) { if (size + x.length > 80000 && parts.at(-1).length) { parts.push([]); size = 0; } parts.at(-1).push(x); size += x.length + 1; }
  parts.forEach((p, i) => {
    const name = parts.length === 1 ? dst : dst.replace(".sql", `-bahagian${i + 1}.sql`);
    writeFileSync("d1-console/" + name, p.join("\n") + "\n");
    console.log(name, p.length, "pernyataan");
  });
}
