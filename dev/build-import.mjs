// Menyemak fail import (PIC, Sekretariat, program, firma, penyertaan) dan menjana import.sql untuk D1 Console.
// Guna:  node dev/build-import.mjs [folder]      (lalai: data/import)
// Salin templat dari data/templates/ ke data/import/, isi, kemudian jalankan. Fail yang tiada dilangkau.
// data/import/ diabaikan oleh git: ia mengandungi data peribadi (PDPA) dan tidak boleh dimuat naik ke GitHub.
// Jika ada sebarang ralat, import.sql TIDAK ditulis.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { smeSize } from "../lib/core.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIR = resolve(process.argv[2] || join(ROOT, "data", "import"));
const MPC_DOMAIN = "@mpc.gov.my";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DELIVERY = ["diagnostik", "latihan", "khidmat nasihat", "geran", "pembiayaan", "platform", "pensijilan", "kawal selia", "infrastruktur", "lain"];
const PSTATUS = ["dirancang", "aktif", "selesai", "ditangguh"];
const FSTATUS = ["berdaftar", "aktif", "tamat", "tarik diri"];

function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false, line = 1, start = 1;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else { if (c === "\n") line++; cell += c; } }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x !== "")) rows.push([start, row]); row = []; line++; start = line; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x !== "")) rows.push([start, row]);
  const [[, head], ...body] = rows;
  return body.map(([ln, r]) => ({ _line: ln, ...Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])) }));
}
const sqlq = (v) => (v === "" || v == null ? "NULL" : typeof v === "number" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'");
const numOr = (v) => (v === "" || v == null ? null : Number(String(v).replace(/,/g, "")));

// Rujukan daripada repo: nod (seed.sql), negeri dan daerah (schema.sql), agensi (data/agencies.csv).
const seed = readFileSync(join(ROOT, "seed.sql"), "utf8"), schema = readFileSync(join(ROOT, "schema.sql"), "utf8");
const NODES = new Map([...seed.matchAll(/INTO nodes\([^)]*\) VALUES \('([^']+)',(\d)/g)].map((m) => [m[1], Number(m[2])]));
const STATES = new Set([...schema.matchAll(/\('([A-Z]{3})','[^']+',(?:'[A-Z]+'|NULL),\d+\)/g)].map((m) => m[1]));
const REGIONS = new Set([...schema.matchAll(/\('([A-Z]{3})','Pejabat Wilayah/g)].map((m) => m[1]));
const DISTRICTS = new Map();
for (const m of schema.matchAll(/\('([A-Z]{3})','([^']+)'\)/g)) { if (!DISTRICTS.has(m[1])) DISTRICTS.set(m[1], new Set()); DISTRICTS.get(m[1]).add(m[2]); }
const AGENCIES = new Set(parseCsv(readFileSync(join(ROOT, "data", "agencies.csv"), "utf8")).map((a) => a.code));

const errors = [], out = ["-- DIJANA oleh dev/build-import.mjs. Tampal dalam D1 Console selepas schema.sql, seed.sql dan seed-data.sql.", ""];
const now = new Date().toISOString();
const load = (f) => { const p = join(DIR, f); return existsSync(p) ? parseCsv(readFileSync(p, "utf8")) : null; };
const err = (f, r, msg) => errors.push(`${f}:${r._line}: ${msg}`);
const counts = {};

// 1. Sekretariat
const sek = load("sekretariat.csv");
if (sek) {
  for (const r of sek) {
    const e = r.email.toLowerCase();
    if (!EMAIL_RE.test(e)) { err("sekretariat.csv", r, `e-mel tidak sah "${r.email}"`); continue; }
    if (r.region && !REGIONS.has(r.region)) { err("sekretariat.csv", r, `pejabat wilayah tidak dikenali "${r.region}" (yang ada: ${[...REGIONS].join(", ")})`); continue; }
    out.push(`INSERT INTO users(email,name,org,is_admin,admin_region,created_at) VALUES (${sqlq(e)},${sqlq(r.name)},'MPC',1,${sqlq(r.region)},'${now}') ON CONFLICT(email) DO UPDATE SET is_admin = 1, admin_region = excluded.admin_region, active = 1, name = CASE WHEN users.name = '' THEN excluded.name ELSE users.name END;`);
  }
  counts.sekretariat = sek.length;
}

// 2. Pelantikan PM/APM: kedua-duanya wajib, dua orang berbeza, sekurang-kurangnya seorang pegawai MPC.
const pel = load("pelantikan.csv");
if (pel) {
  const byNode = new Map();
  for (const r of pel) {
    const e = r.email.toLowerCase(), role = r.role.toUpperCase();
    if (!NODES.has(r.node)) { err("pelantikan.csv", r, `kod nod tidak wujud "${r.node}"`); continue; }
    if (!["PM", "APM"].includes(role)) { err("pelantikan.csv", r, `peranan mesti PM atau APM, bukan "${r.role}"`); continue; }
    if (!EMAIL_RE.test(e)) { err("pelantikan.csv", r, `e-mel tidak sah "${r.email}"`); continue; }
    if (!r.name) { err("pelantikan.csv", r, "nama diperlukan"); continue; }
    if (r.agency && !AGENCIES.has(r.agency)) { err("pelantikan.csv", r, `kod agensi tidak dikenali "${r.agency}" (lihat data/agencies.csv)`); continue; }
    const g = byNode.get(r.node) || {}; if (g[role]) err("pelantikan.csv", r, `${role} bagi ${r.node} disenaraikan dua kali`); g[role] = { ...r, email: e }; byNode.set(r.node, g);
  }
  for (const [node, g] of byNode) {
    if (!g.PM || !g.APM) { errors.push(`pelantikan.csv: ${node} perlu kedua-dua PM dan APM`); continue; }
    if (g.PM.email === g.APM.email) { errors.push(`pelantikan.csv: ${node} PM dan APM mesti dua orang berbeza`); continue; }
    if (!g.PM.email.endsWith(MPC_DOMAIN) && !g.APM.email.endsWith(MPC_DOMAIN)) { errors.push(`pelantikan.csv: ${node} sekurang-kurangnya seorang (PM atau APM) mesti pegawai ${MPC_DOMAIN}`); continue; }
    for (const role of ["PM", "APM"]) {
      const p = g[role], org = p.agency || (p.email.endsWith(MPC_DOMAIN) ? "MPC" : "");
      out.push(`INSERT INTO users(email,name,org,is_admin,created_at) VALUES (${sqlq(p.email)},${sqlq(p.name)},${sqlq(org)},0,'${now}') ON CONFLICT(email) DO UPDATE SET active = 1, name = CASE WHEN users.name = '' THEN excluded.name ELSE users.name END, org = CASE WHEN users.org = '' THEN excluded.org ELSE users.org END;`);
      out.push(`UPDATE appointments SET end_at = '${now}' WHERE node_id = ${sqlq(node)} AND role = '${role}' AND end_at IS NULL AND user_id <> (SELECT id FROM users WHERE email = ${sqlq(p.email)});`);
      out.push(`INSERT INTO appointments(node_id,role,user_id,start_at) SELECT ${sqlq(node)},'${role}',id,'${now}' FROM users WHERE email = ${sqlq(p.email)} AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.node_id = ${sqlq(node)} AND a.role = '${role}' AND a.end_at IS NULL AND a.user_id = users.id);`);
    }
  }
  counts.pelantikan = byNode.size;
}

// 3. Program
const prog = load("program.csv");
const progCodes = new Set();
if (prog) {
  for (const r of prog) {
    const bad = (m) => err("program.csv", r, m);
    if (!r.code) { bad("kod program diperlukan"); continue; }
    if (progCodes.has(r.code)) { bad(`kod program berulang "${r.code}"`); continue; }
    if (NODES.get(r.node) !== 3) { bad(`nod mesti sub-inisiatif sedia ada (contoh 1.1.1), bukan "${r.node}"`); continue; }
    if (!r.name) { bad("nama program diperlukan"); continue; }
    if (r.agency && !AGENCIES.has(r.agency)) { bad(`kod agensi tidak dikenali "${r.agency}"`); continue; }
    if (r.state && !STATES.has(r.state)) { bad(`kod negeri tidak dikenali "${r.state}"`); continue; }
    const delivery = r.delivery || "lain", status = r.status || "dirancang";
    if (!DELIVERY.includes(delivery)) { bad(`kaedah penyampaian "${delivery}" tidak sah (${DELIVERY.join(", ")})`); continue; }
    if (!PSTATUS.includes(status)) { bad(`status "${status}" tidak sah (${PSTATUS.join(", ")})`); continue; }
    if ((r.start_date && !DATE_RE.test(r.start_date)) || (r.end_date && !DATE_RE.test(r.end_date))) { bad("tarikh mesti YYYY-MM-DD"); continue; }
    if (r.start_date && r.end_date && r.end_date < r.start_date) { bad("tarikh tamat sebelum tarikh mula"); continue; }
    const budget = numOr(r.budget_rm), tf = numOr(r.target_firms);
    if ((budget != null && !(budget >= 0)) || (tf != null && !(Number.isInteger(tf) && tf >= 0))) { bad("bajet dan sasaran firma mesti nombor positif"); continue; }
    progCodes.add(r.code);
    out.push(`INSERT INTO programs(code,node_id,name,agency_code,state,delivery,description,start_date,end_date,budget_rm,target_firms,status,created_at) VALUES (${[r.code, r.node, r.name, r.agency, r.state, delivery, r.description, r.start_date, r.end_date].map(sqlq).join(",")},${sqlq(budget)},${sqlq(tf)},${sqlq(status)},'${now}') ON CONFLICT(code) DO UPDATE SET node_id = excluded.node_id, name = excluded.name, agency_code = excluded.agency_code, state = excluded.state, delivery = excluded.delivery, description = excluded.description, start_date = excluded.start_date, end_date = excluded.end_date, budget_rm = excluded.budget_rm, target_firms = excluded.target_firms, status = excluded.status, updated_at = '${now}';`);
  }
  counts.program = progCodes.size;
}

// 4. Firma: saiz dikira mengikut definisi PKS SME Corp.
const firms = load("firma.csv");
const ssmSet = new Set();
if (firms) {
  for (const r of firms) {
    const bad = (m) => err("firma.csv", r, m);
    const ssm = r.ssm_no.replace(/[\s-]/g, "");
    if (!/^\d{12}$/.test(ssm)) { bad(`nombor SSM mesti 12 digit format baharu, bukan "${r.ssm_no}"`); continue; }
    if (ssmSet.has(ssm)) { bad(`nombor SSM berulang ${ssm}`); continue; }
    if (!r.name) { bad("nama firma diperlukan"); continue; }
    if (r.state && !STATES.has(r.state)) { bad(`kod negeri tidak dikenali "${r.state}"`); continue; }
    if (r.district && DISTRICTS.has(r.state) && !DISTRICTS.get(r.state).has(r.district)) { bad(`daerah "${r.district}" tiada dalam ${r.state} (${[...DISTRICTS.get(r.state)].join(", ")})`); continue; }
    if (r.msic_section && !/^[A-U]$/.test(r.msic_section)) { bad(`seksyen MSIC mesti A hingga U, bukan "${r.msic_section}"`); continue; }
    if (r.msic_code && !/^\d{5}$/.test(r.msic_code)) { bad(`kod MSIC mesti 5 digit, bukan "${r.msic_code}"`); continue; }
    const group = r.sector_group || (r.msic_section === "C" ? "pembuatan" : r.msic_section ? "perkhidmatan" : "");
    if (group && !["pembuatan", "perkhidmatan"].includes(group)) { bad(`kumpulan sektor mesti pembuatan atau perkhidmatan`); continue; }
    const emp = numOr(r.employees), sales = numOr(r.annual_sales_rm);
    if ((emp != null && !(Number.isInteger(emp) && emp >= 0)) || (sales != null && !(sales >= 0))) { bad("pekerja dan jualan mesti nombor positif"); continue; }
    if (r.contact_email && !EMAIL_RE.test(r.contact_email)) { bad(`e-mel hubungan tidak sah "${r.contact_email}"`); continue; }
    const size = group ? smeSize(group, sales, emp) : null;
    ssmSet.add(ssm);
    out.push(`INSERT INTO firms(ssm_no,name,state,district,msic_section,msic_code,sector_group,size,employees,annual_sales_rm,bumiputera,contact_name,contact_email,created_at) VALUES (${[ssm, r.name.toUpperCase(), r.state, r.district, r.msic_section, r.msic_code, group, size].map(sqlq).join(",")},${sqlq(emp)},${sqlq(sales)},${r.bumiputera === "1" ? 1 : 0},${sqlq(r.contact_name)},${sqlq(r.contact_email.toLowerCase())},'${now}') ON CONFLICT(ssm_no) DO UPDATE SET name = excluded.name, state = excluded.state, district = excluded.district, msic_section = excluded.msic_section, msic_code = excluded.msic_code, sector_group = excluded.sector_group, size = excluded.size, employees = excluded.employees, annual_sales_rm = excluded.annual_sales_rm, bumiputera = excluded.bumiputera, contact_name = excluded.contact_name, contact_email = excluded.contact_email, updated_at = '${now}';`);
  }
  counts.firma = ssmSet.size;
}

// 5. Penyertaan firma dalam program
const part = load("penyertaan.csv");
if (part) {
  let n = 0;
  for (const r of part) {
    const bad = (m) => err("penyertaan.csv", r, m);
    const ssm = r.ssm_no.replace(/[\s-]/g, ""), status = r.status || "berdaftar";
    if (!r.program_code) { bad("kod program diperlukan"); continue; }
    if (!/^\d{12}$/.test(ssm)) { bad(`nombor SSM tidak sah "${r.ssm_no}"`); continue; }
    if (!FSTATUS.includes(status)) { bad(`status "${status}" tidak sah (${FSTATUS.join(", ")})`); continue; }
    if (r.joined_on && !DATE_RE.test(r.joined_on)) { bad("tarikh sertai mesti YYYY-MM-DD"); continue; }
    const v = Object.fromEntries(["base_year", "base_sales_rm", "base_value_added_rm", "base_employees", "post_year", "post_sales_rm", "post_value_added_rm", "post_employees"].map((k) => [k, numOr(r[k])]));
    if (Object.values(v).some((x) => x != null && !(x >= 0))) { bad("nilai sebelum/selepas mesti nombor positif"); continue; }
    if (v.base_value_added_rm != null && v.base_sales_rm != null && v.base_value_added_rm > v.base_sales_rm) { bad("nilai ditambah asas tidak boleh melebihi jualan asas"); continue; }
    if (v.post_value_added_rm != null && v.post_sales_rm != null && v.post_value_added_rm > v.post_sales_rm) { bad("nilai ditambah selepas tidak boleh melebihi jualan selepas"); continue; }
    if (v.post_year != null && v.base_year != null && v.post_year <= v.base_year) { bad("tahun selepas mesti selepas tahun asas"); continue; }
    out.push(`INSERT INTO participations(program_id,firm_id,joined_on,status,base_year,base_sales_rm,base_value_added_rm,base_employees,post_year,post_sales_rm,post_value_added_rm,post_employees,note,at) SELECT p.id,f.id,${sqlq(r.joined_on)},${sqlq(status)},${Object.values(v).map(sqlq).join(",")},${sqlq(r.note)},'${now}' FROM programs p, firms f WHERE p.code = ${sqlq(r.program_code)} AND f.ssm_no = ${sqlq(ssm)} ON CONFLICT(program_id, firm_id) DO UPDATE SET joined_on = excluded.joined_on, status = excluded.status, base_year = excluded.base_year, base_sales_rm = excluded.base_sales_rm, base_value_added_rm = excluded.base_value_added_rm, base_employees = excluded.base_employees, post_year = excluded.post_year, post_sales_rm = excluded.post_sales_rm, post_value_added_rm = excluded.post_value_added_rm, post_employees = excluded.post_employees, note = excluded.note, at = excluded.at;`);
    n++;
  }
  counts.penyertaan = n;
}

if (!sek && !pel && !prog && !firms && !part) { console.error(`Tiada fail import dalam ${DIR}. Salin templat dari data/templates/ dan isi.`); process.exit(1); }
if (errors.length) { console.error(`${errors.length} ralat; import.sql tidak ditulis:\n  ` + errors.join("\n  ")); process.exit(1); }
writeFileSync(join(DIR, "import.sql"), out.join("\n") + "\n");
console.log(`${join(DIR, "import.sql")}: ` + Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", "));
