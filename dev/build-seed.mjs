// Menjana seed-data.sql daripada fail CSV dalam data/ (agensi, agensi peneraju, KPI SMART dan sasaran tahunan).
// Guna:  node dev/build-seed.mjs        (dari akar repo; tulis seed-data.sql)
// Sunting CSV dalam Excel, simpan sebagai CSV UTF-8, kemudian jalankan semula.
//
// Sasaran tahunan:
//  - KPI "kiraan" (jumlah semua bulan): t2030 dan t2035 ialah jumlah terkumpul. Sasaran 2026-2030 dibina naik
//    beransur (10%, 15%, 20%, 25%, 30% daripada t2030); 2031-2035 sama rata bagi baki (t2035 - t2030).
//  - KPI "kadar" (nilai bulan terkini): tahap pada akhir tahun. Dengan nilai asas, garis lurus dari asas ke t2030
//    kemudian ke t2035. Tanpa nilai asas, hanya 2030-2035 diisi; 2026-2029 diisi selepas garis dasar disahkan.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const YEARS = [2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035];
const RAMP = [0.1, 0.15, 0.2, 0.25, 0.3];

function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x !== "")) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x !== "")) rows.push(row);
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}
const read = (f) => parseCsv(readFileSync(join(ROOT, "data", f), "utf8"));
const q = (v) => (v === "" || v == null ? "NULL" : typeof v === "number" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'");
const num = (v) => (v === "" || v == null ? null : Number(v));
const tidy = (x) => { const d = Math.abs(x) >= 1000 ? 0 : Math.abs(x) >= 10 ? 1 : 2; const f = 10 ** d; return Math.round(x * f) / f; };

function targetsFor(k) {
  const t30 = num(k.t2030), t35 = num(k.t2035), b = num(k.baseline), by = num(k.baseline_year) || 2025;
  const out = {};
  if (k.type === "kiraan") {
    const start = b || 0, total30 = t30 - start;
    let used = 0;
    YEARS.slice(0, 5).forEach((y, i) => { const v = i < 4 ? tidy(total30 * RAMP[i]) : tidy(total30 - used); used += v; out[y] = v; });
    const step = (t35 - t30) / 5; let used2 = 0;
    YEARS.slice(5).forEach((y, i) => { const v = i < 4 ? tidy(step) : tidy(t35 - t30 - used2); used2 += v; out[y] = v; });
  } else {
    for (const y of YEARS) {
      if (y <= 2030) { if (b == null) { if (y === 2030) out[y] = t30; continue; } out[y] = tidy(b + ((t30 - b) * (y - by)) / (2030 - by)); }
      else out[y] = tidy(t30 + ((t35 - t30) * (y - 2030)) / 5);
    }
  }
  for (const y of Object.keys(out)) if (!(out[y] > 0)) delete out[y]; // sasaran mesti > 0
  return out;
}

const agencies = read("agencies.csv");
const links = read("node-agencies.csv");
const kpis = read("kpi-mpb.csv");
const codes = new Set(agencies.map((a) => a.code));
const short = Object.fromEntries(agencies.map((a) => [a.code, a.short || a.code]));
const L = ["-- DIJANA oleh dev/build-seed.mjs daripada data/*.csv. Jangan sunting terus; sunting CSV dan jana semula.",
  "-- Agensi, agensi peneraju/rakan (cadangan, perlu disahkan Sekretariat) dan KPI SMART MPB dengan sasaran 2026-2035.", ""];

agencies.forEach((a, i) => L.push(`INSERT OR IGNORE INTO agencies(code,name,short,parent,kind,state,website,sort) VALUES (${[a.code, a.name, a.short, a.parent, a.kind, a.state, a.website].map(q).join(",")},${i + 1});`));
L.push("");
for (const l of links) {
  for (const [code, role] of [[l.lead, "peneraju"], ...l.partners.split(";").filter(Boolean).map((c) => [c.trim(), "rakan"])]) {
    if (!codes.has(code)) throw new Error(`node-agencies.csv ${l.node}: kod agensi tidak dikenali "${code}"`);
    L.push(`INSERT OR IGNORE INTO node_agencies(node_id,agency_code,role) VALUES (${q(l.node)},${q(code)},${q(role)});`);
  }
  L.push(`UPDATE nodes SET lead_agency = ${q(short[l.lead])} WHERE id = ${q(l.node)} AND (lead_agency IS NULL OR lead_agency = '');`);
}
L.push("");
const seen = new Map();
let nk = 0, nt = 0;
for (const k of kpis) {
  const sort = (seen.get(k.node) || 0); seen.set(k.node, sort + 1);
  if (!["kiraan", "kadar"].includes(k.type) || !["output", "outcome"].includes(k.kind)) throw new Error(`kpi-mpb.csv ${k.node}/${k.no}: jenis tidak sah`);
  const src = (k.source ? k.source + "; " : "") + "sasaran: MPB 2026-2035 (cadangan, sahkan dengan PM/APM)";
  const key = `node_id = ${q(k.node)} AND name = ${q(k.name)}`;
  L.push(`INSERT INTO kpis(node_id,name,unit,type,kind,direction,baseline,baseline_year,source,is_primary,sort,created_at) SELECT ${[k.node, k.name, k.unit, k.type, k.kind, k.direction || "naik"].map(q).join(",")},${q(num(k.baseline))},${q(num(k.baseline_year))},${q(src)},${k.no === "1" ? 1 : 0},${sort},'2026-01-01T00:00:00.000Z' WHERE NOT EXISTS (SELECT 1 FROM kpis WHERE ${key});`);
  nk++;
  for (const [y, v] of Object.entries(targetsFor(k))) { L.push(`INSERT OR IGNORE INTO targets(kpi_id,year,target) SELECT id,${y},${v} FROM kpis WHERE ${key};`); nt++; }
}
writeFileSync(join(ROOT, "seed-data.sql"), L.join("\n") + "\n");
console.log(`seed-data.sql: ${agencies.length} agensi, ${links.length} nod berpeneraju, ${nk} KPI, ${nt} sasaran tahunan.`);
