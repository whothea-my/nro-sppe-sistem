// Menjana pilot-data.sql: data demo lengkap untuk perintis Wilayah Utara (Pulau Pinang, Kedah, Perlis) dan pemantauan nasional.
// Guna:  node dev/build-pilot.mjs   (selepas schema.sql, seed.sql dan seed-data.sql dimuatkan)
//
// Kandungan (semua orang dan firma ialah rekaan untuk demo; e-mel di domain demo.* supaya tiada e-mel sebenar dihantar):
//  - nama 66 sub-inisiatif daripada data/sub-inisiatif-tambahan.csv
//  - PM/APM bagi 153 sub-inisiatif nasional, pengurus 3 teras dan 15 agenda, Sekretariat NRO
//  - 14 inisiatif negeri (9 Pulau Pinang, 4 Kedah, 1 Perlis) dengan butiran, KPI, sasaran, pencapaian, agensi dan PM/APM
//  - laporan bulanan Jan-Okt 2026 (ada yang ketinggalan dan tertunggak), ulasan pengurus
//  - program, firma Wilayah Utara dan penyertaan dengan produktiviti sebelum/selepas
// Selamat dijalankan semula: semua INSERT OR IGNORE / WHERE NOT EXISTS.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { smeSize } from "../lib/core.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let seed = 20261203;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + rnd() * (b - a);
const q = (v) => (v === "" || v == null ? "NULL" : typeof v === "number" ? String(v) : "'" + String(v).replace(/'/g, "''") + "'");
const L = ["-- DIJANA oleh dev/build-pilot.mjs. Data demo: nama orang dan firma ialah rekaan.", ""];
const put = (s) => L.push(s);
const NOW = "2026-12-03T00:00:00.000Z";

function parseCsv(text) {
  const rows = []; let row = [], cell = "", inq = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inq) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') inq = false; else cell += c; }
    else if (c === '"') inq = true; else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x)) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x)) rows.push(row);
  const [h, ...b] = rows; return b.map((r) => Object.fromEntries(h.map((k, i) => [k.trim(), (r[i] ?? "").trim()])));
}
const csv = (f) => parseCsv(readFileSync(join(ROOT, "data", f), "utf8"));
const agencies = Object.fromEntries(csv("agencies.csv").map((a) => [a.code, a]));
const links = Object.fromEntries(csv("node-agencies.csv").map((l) => [l.node, l]));
const extra = csv("sub-inisiatif-tambahan.csv");

// ---------- 1. nama 66 sub-inisiatif ----------
for (const r of extra) put(`UPDATE nodes SET name = ${q(r.name)} WHERE id = ${q(r.node)} AND (name IS NULL OR name = '');`);
put("");

// ---------- 2. orang (rekaan) ----------
const MALAY_M = ["Ahmad", "Muhammad Hafiz", "Mohd Faizal", "Azlan", "Khairul Anuar", "Syafiq", "Nizam", "Hakim", "Rizal", "Firdaus", "Zulkifli", "Amirul", "Shahrul", "Iskandar", "Fadzli", "Haziq", "Kamarul", "Rosli", "Najib", "Aiman"];
const MALAY_F = ["Nurul Aina", "Siti Hajar", "Nur Izzati", "Farah Hanim", "Aishah", "Nadia", "Haslinda", "Rohana", "Suraya", "Noraini", "Liyana", "Syazwani", "Zarina", "Mastura", "Atiqah", "Hidayah", "Fatin", "Amalina", "Rozita", "Wan Nurul"];
const MALAY_P = ["Abdullah", "Ismail", "Hassan", "Rahman", "Yusof", "Osman", "Ibrahim", "Salleh", "Kassim", "Hamid", "Mansor", "Jaafar", "Ariffin", "Bakar", "Zakaria", "Mohamad", "Latif", "Samad", "Hussin", "Rashid"];
const CHINESE = ["Tan Wei Ming", "Lim Siew Ling", "Wong Kah Hoe", "Lee Mei Fong", "Chong Kok Wai", "Ng Pei Shan", "Teo Chee Keong", "Goh Hui Min", "Ong Boon Hock", "Yap Li Ying", "Chua Jun Hao", "Low Sze Wei", "Koh Ai Lin", "Lau Zhi Hao", "Ho Xin Yi"];
const INDIAN = ["Kavitha a/p Subramaniam", "Ravi a/l Krishnan", "Devi a/p Muthu", "Suresh a/l Ramasamy", "Priya a/p Nadarajah", "Ganesh a/l Pillai", "Lakshmi a/p Arumugam", "Vinod a/l Selvaraj", "Shanti a/p Govindasamy", "Arun a/l Maniam"];
const DOMAIN = { MPC: "mpc.gov.my", MPCSRO: "mpc.gov.my", MPCNRO: "mpc.gov.my", UPENPP: "penang.gov.my", INVESTPENANG: "investpenang.gov.my", PDC: "pdc.gov.my", PSDC: "psdc.org.my", MBPP: "mbpp.gov.my", MBSP: "mbsp.gov.my", UPENK: "kedah.gov.my", INVESTKEDAH: "investkedah.com.my", PKNK: "pknk.gov.my", KTPC: "khtp.com.my", LADA: "lada.gov.my", UPENPS: "perlis.gov.my", PKENPS: "pkenps.gov.my", KPKM: "kpkm.gov.my", MARDI: "mardi.gov.my", LGM: "lgm.gov.my", MITI: "miti.gov.my", SMECORP: "smecorp.gov.my", MIDA: "mida.gov.my", MATRADE: "matrade.gov.my", MDEC: "mdec.com.my", HRDCORP: "hrdcorp.gov.my", KESUMA: "mohr.gov.my", JPK: "dsd.gov.my", MGTC: "mgtc.gov.my", UPENJ: "johor.gov.my", INVESTJOHOR: "investjohor.gov.my", IRDA: "irda.com.my", JCORP: "jcorp.com.my", KE: "ekonomi.gov.my", MOF: "mof.gov.my", KD: "digital.gov.my", MOSTI: "mosti.gov.my", KPT: "mohe.gov.my", BNM: "bnm.gov.my", SIRIM: "sirim.my", PEMUDAH: "pemudah.gov.my", DOSM: "dosm.gov.my", JPM: "jpm.gov.my", KUSKOP: "kuskop.gov.my", TALENTCORP: "talentcorp.com.my", PERKESO: "perkeso.gov.my" };
const domainOf = (code) => "demo." + (DOMAIN[code] || code.toLowerCase() + ".gov.my");
const usedEmail = new Set();
let pid = 0;
function person(code) {
  const r = rnd();
  let name, slug;
  if (r < 0.62) { const f = rnd() < 0.5; const first = pick(f ? MALAY_F : MALAY_M), last = pick(MALAY_P); name = `${first} ${f ? "binti" : "bin"} ${last}`; slug = first.split(" ").pop() + "." + last; }
  else if (r < 0.85) { name = pick(CHINESE); const p = name.split(" "); slug = p[1] + p[2] + "." + p[0]; }
  else { name = pick(INDIAN); const p = name.split(" "); slug = p[0] + "." + p[p.length - 1]; }
  let email = (slug.toLowerCase().replace(/[^a-z.]/g, "") + "@" + domainOf(code));
  while (usedEmail.has(email)) email = email.replace("@", ++pid + "@");
  usedEmail.add(email);
  const a = agencies[code];
  return { email, name, org: a ? a.short || a.name : code };
}
const people = [];
const addUser = (p, admin = 0, region = null) => { people.push(p); put(`INSERT OR IGNORE INTO users(email,name,org,is_admin,admin_region,created_at) VALUES (${q(p.email)},${q(p.name)},${q(p.org)},${admin},${q(region)},'2026-01-05T01:00:00.000Z');`); return p; };
const appoint = (node, role, p, start = "2026-01-12T01:00:00.000Z") =>
  put(`INSERT INTO appointments(node_id,role,user_id,start_at) SELECT ${q(node)},'${role}',id,${q(start)} FROM users WHERE email = ${q(p.email)} AND NOT EXISTS (SELECT 1 FROM appointments WHERE node_id = ${q(node)} AND role = '${role}' AND end_at IS NULL);`);

// Sekretariat wilayah NRO (Pulau Pinang, Kedah dan Perlis)
addUser({ email: "sekretariat@demo.mpc.gov.my", name: "Sekretariat MPB (demo)", org: "MPC" }, 1, null);
const sro = addUser({ email: "sekretariat.nro@demo.mpc.gov.my", name: "Sekretariat MPB Pejabat Wilayah Utara", org: "MPC NRO" }, 1, "NRO");

// Pengurus teras dan agenda: MPC
const TERAS = ["1", "2", "3"], AGENDA = ["1.1", "1.2", "1.3", "1.4", "1.5", "2.1", "2.2", "2.3", "2.4", "2.5", "3.1", "3.2", "3.3", "3.4", "3.5"];
const managers = {};
for (const id of [...TERAS, ...AGENDA]) { const pm = addUser(person("MPC")), apm = addUser(person(id.startsWith("3") ? "KE" : "MITI")); managers[id] = pm; appoint(id, "PM", pm, "2026-01-08T01:00:00.000Z"); appoint(id, "APM", apm, "2026-01-08T01:00:00.000Z"); }

// PM/APM 153 sub-inisiatif nasional: PM dari agensi peneraju, APM dari MPC (atau rakan jika MPC peneraju)
const seedSql = readFileSync(join(ROOT, "seed.sql"), "utf8");
const NAT = [...seedSql.matchAll(/INSERT OR IGNORE INTO nodes\(id,level,parent,name,mk,lb,sort\) VALUES \('(\d+\.\d+\.\d+)',3,'([\d.]+)','((?:[^']|'')*)',(\d+|NULL),(NULL|'[^']*')/g)].map((m) => ({ id: m[1], parent: m[2], lb: m[5].replace(/'/g, "") }));
const nat = {};
for (const n of NAT) {
  const l = links[n.id] || { lead: "MPC", partners: "" };
  const partner = l.partners.split(";").filter(Boolean)[0];
  const pm = addUser(person(l.lead)), apm = addUser(person(l.lead === "MPC" ? partner || "SMECORP" : "MPC"));
  appoint(n.id, "PM", pm); appoint(n.id, "APM", apm);
  nat[n.id] = { ...n, pm, apm };
}
put("");

// ---------- 3. butiran dan laporan bulanan sub-inisiatif nasional ----------
const MPB_REF = Object.fromEntries([...seedSql.matchAll(/INSERT OR IGNORE INTO mpb_ref\(node_id,data\) VALUES \('([^']+)','((?:[^']|'')*)'\)/g)].map((m) => [m[1], JSON.parse(m[2].replace(/''/g, "'"))]));
const kpiRows = csv("kpi-mpb.csv");
const primary = Object.fromEntries(kpiRows.filter((k) => k.no === "1").map((k) => [k.node, k]));
const dayIso = (y, m, d, h = 2) => new Date(Date.UTC(y, m - 1, d, h, Math.floor(rnd() * 59))).toISOString();
// Bulan yang sudah tamat tempoh lapor pada 3 Dis 2026: Jan-Okt (Nov tamat 5 Dis).
const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const tidy = (x) => (Math.abs(x) >= 100 ? Math.round(x) : Math.abs(x) >= 10 ? Math.round(x * 10) / 10 : Math.round(x * 100) / 100);
// Profil prestasi: kebanyakan atas landasan, sebahagian ketinggalan, sedikit tertunggak.
function profile() {
  const r = rnd();
  if (r < 0.1) return { submit: false };
  const perf = r < 0.55 ? between(0.92, 1.18) : r < 0.82 ? between(0.7, 0.92) : between(0.4, 0.7);
  const miss = rnd() < 0.12 ? 1 : rnd() < 0.07 ? 2 : 0;
  return { submit: true, perf, miss, startM: pick([1, 1, 1, 2, 2, 3]) };
}
const DECIMAL_UNITS = ["%", "RM juta", "RM bilion", "GWj", "hektar", "MW", "hari", "minit"];
const whole = (unit) => !DECIMAL_UNITS.includes(unit);
// Bilangan (firma, orang, kilang...) mesti nombor bulat; jumlah dikekalkan dengan pembundaran berbaki.
function roundSeries(series, unit) {
  if (!whole(unit)) return series;
  let carry = 0;
  return series.map(([m, v]) => { const x = v + carry; const r = Math.max(0, Math.round(x)); carry = x - r; return [m, r]; });
}
function monthlySeries(type, target2026, baseline, perf, startM, miss) {
  const months = MONTHS.filter((m) => m >= startM).slice(0, MONTHS.filter((m) => m >= startM).length - miss);
  const out = [];
  if (type === "kiraan") {
    const total = (target2026 * perf * 10) / 12; // pencapaian Jan-Okt berbanding sasaran setahun
    const w = months.map((m) => 0.6 + m * 0.08 + rnd() * 0.35); const ws = w.reduce((a, b) => a + b, 0);
    months.forEach((m, i) => out.push([m, Math.max(target2026 >= 50 ? 1 : 0, tidy((total * w[i]) / ws))]));
  } else {
    const start = baseline ?? target2026 * 0.85;
    const end = start + (target2026 - start) * (10 / 12) * perf;
    months.forEach((m) => out.push([m, tidy(start + ((end - start) * m) / 10 + (rnd() - 0.5) * Math.abs(end - start) * 0.06)]));
  }
  return out;
}
// Update Nov 2026 yang dihantar awal (1-3 Dis), dengan RNG berasingan supaya data lain kekal sama.
let seed2 = 20261203;
const rnd2 = () => { seed2 = (seed2 + 0x6d2b79f5) | 0; let t = Math.imul(seed2 ^ (seed2 >>> 15), 1 | seed2); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const novPlan = new Map();
function writeMonthly(node, kpiName, series, by, unit, type) {
  if (!novPlan.has(node)) novPlan.set(node, rnd2() < 0.45 ? new Date(Date.UTC(2026, 11, 1 + Math.floor(rnd2() * 3), 1 + Math.floor(rnd2() * 8), Math.floor(rnd2() * 59))).toISOString() : null);
  const novAt = novPlan.get(node), last = series[series.length - 1];
  if (novAt && last && last[0] === 10) {
    const tail = series.slice(-3).map((x) => x[1]);
    const v = type === "kiraan" ? (tail.reduce((a, b) => a + b, 0) / tail.length) * (0.9 + rnd2() * 0.25) : last[1] + (last[1] - series[Math.max(0, series.length - 2)][1]);
    series = [...series, [11, tidy(v)]];
  }
  series = roundSeries(series, unit);
  for (const [m, v] of series) {
    const late = m === 11 ? false : rnd() < 0.15;
    const at = m === 11 ? novAt : dayIso(2026, m === 12 ? 12 : m + 1, late ? 6 + Math.floor(rnd() * 8) : 1 + Math.floor(rnd() * 4));
    put(`INSERT OR REPLACE INTO monthly(kpi_id,year,month,value,note,by_user,at) SELECT k.id,2026,${m},${v},NULL,u.id,${q(at)} FROM kpis k, users u WHERE k.node_id = ${q(node)} AND k.name = ${q(kpiName)} AND u.email = ${q(by.email)};`);
  }
}
const NA_HASIL = "Sumbangan kepada produktiviti buruh negara diukur melalui KPI outcome; kesan RM dianggarkan selepas data asas 2025 disahkan.";
for (const n of NAT) {
  const pk = primary[n.id]; if (!pk) continue;
  const p = profile(); if (!p.submit) continue;
  const ref = MPB_REF[n.id];
  const sub = dayIso(2026, p.startM, 10 + Math.floor(rnd() * 15));
  const d = ref || { kpi: `${pk.name}: ${Number(pk.t2030).toLocaleString("en-MY")} ${pk.unit} menjelang 2030; ${Number(pk.t2035).toLocaleString("en-MY")} ${pk.unit} menjelang 2035`, hasil: NA_HASIL, kelas: "na", unit: pk.unit };
  put(`INSERT OR IGNORE INTO details(node_id,kpi_text,hasil,kelas,unit,u30,u35,rm,k30,k35,pe30,pe35,atr,dd,just,nota,submitted_at,updated_at,updated_by) SELECT ${[n.id, d.kpi, d.hasil, d.kelas || "na", d.unit, d.u30, d.u35, d.rm, d.k30, d.k35, d.pe30, d.pe35, d.atr, d.dd, d.just, d.nota].map(q).join(",")},${q(sub)},${q(sub)},id FROM users WHERE email = ${q(nat[n.id].pm.email)};`);
  // sasaran 2026 KPI utama: guna nilai yang dijana oleh seed-data; anggaran di sini hanya untuk saiz siri
  const t30 = Number(pk.t2030), b = pk.baseline === "" ? null : Number(pk.baseline);
  const t26 = pk.type === "kiraan" ? (t30 - (b || 0)) * 0.1 : b != null ? b + (t30 - b) * 0.2 : null;
  if (t26 == null) { // tiada sasaran 2026: isi sasaran 2026 berasaskan anggaran supaya pemantauan berjalan
    const est = t30 * 0.86;
    put(`INSERT OR IGNORE INTO targets(kpi_id,year,target) SELECT id,2026,${tidy(est)} FROM kpis WHERE node_id = ${q(n.id)} AND name = ${q(pk.name)};`);
    writeMonthly(n.id, pk.name, monthlySeries("kadar", tidy(est), tidy(t30 * 0.8), p.perf, p.startM, p.miss), rnd() < 0.5 ? nat[n.id].pm : nat[n.id].apm, pk.unit, "kadar");
  } else writeMonthly(n.id, pk.name, monthlySeries(pk.type, t26, b, p.perf, p.startM, p.miss), rnd() < 0.5 ? nat[n.id].pm : nat[n.id].apm, pk.unit, pk.type);
}
put("");

// ---------- 4. inisiatif negeri (perintis NRO) ----------
// [id, parent, negeri, nama, peneraju, rakan, butiran, KPI[], milestone[]]
// KPI: [nama, unit, jenis, outcome?, sasaran {tahun: nilai}, prestasi]
const S = [
  ["1.1.PNG01", "1.1", "PNG", "Diagnostik produktiviti dan klinik Lean PMKS pembuatan Seberang Perai (Perai, Bukit Minyak, Batu Kawan)", "MPCNRO", ["UPENPP", "SMECORP", "MBSP"],
    { kpi: "180 PMKS pembuatan di Seberang Perai didiagnosis dan melaksanakan pelan tindakan Lean menjelang Dis 2026; 900 firma menjelang 2030", hasil: "Nilai ditambah sepekerja firma peserta meningkat 10% dalam tempoh 18 bulan; masa kitaran berkurang 15%", kelas: "va", unit: "firma", u30: 900, u35: 1800, rm: 1950000, k30: 0.1, k35: 0.15, pe30: 0.65, pe35: 0.7, atr: 0.5, dd: 0.8, just: "Purata nilai ditambah PMKS pembuatan Pulau Pinang (Banci Ekonomi 2023) dan kesan purata program Lean MPC 2022-2025." },
    [["Bilangan PMKS didiagnosis dan melaksanakan pelan tindakan Lean", "firma", "kiraan", false, { 2026: 180, 2027: 200, 2028: 220, 2029: 150, 2030: 150 }, 0.97], ["Peningkatan nilai ditambah sepekerja firma peserta", "%", "kadar", true, { 2026: 6, 2027: 8, 2028: 10, 2029: 10, 2030: 10 }, 0.9]],
    [["Pelantikan 12 perunding Lean bertauliah", "2026-02-28", "Selesai"], ["Kohort 1: 60 firma didiagnosis", "2026-05-31", "Selesai"], ["Kohort 2: 60 firma didiagnosis", "2026-08-31", "Selesai"], ["Kohort 3 dan laporan impak tahunan", "2026-12-15", "Dalam pelaksanaan"]]],
  ["1.2.PNG01", "1.2", "PNG", "Pendigitalan PMKS perkhidmatan dan peruncitan George Town dan Seberang Perai", "MDEC", ["MPCNRO", "MBPP", "MBSP"],
    { kpi: "600 PMKS perkhidmatan menggunakan sekurang-kurangnya dua alat digital teras (POS awan, e-invois, tempahan dalam talian) menjelang Dis 2026", hasil: "Masa urusan pelanggan berkurang 20%; jualan dalam talian meningkat 15%", kelas: "va", unit: "firma", u30: 3000, u35: 6000, rm: 430000, k30: 0.08, k35: 0.12, pe30: 0.6, pe35: 0.65, atr: 0.45, dd: 0.75, just: "Nilai ditambah purata PMKS perkhidmatan mikro dan kecil George Town." },
    [["Bilangan PMKS perkhidmatan menggunakan dua alat digital teras", "firma", "kiraan", false, { 2026: 600, 2027: 700, 2028: 700, 2029: 500, 2030: 500 }, 0.78], ["Bilangan pemilik PMKS lulus literasi digital asas", "orang", "kiraan", false, { 2026: 900, 2027: 1000, 2028: 1000 }, 0.85]],
    [["Pelancaran hab digital di Seberang Jaya", "2026-03-15", "Selesai"], ["Integrasi e-Invois LHDN untuk 300 firma", "2026-07-31", "Selesai"], ["Penilaian pertengahan dan pelarasan vendor", "2026-10-31", "Tertangguh"]]],
  ["1.2.PNG02", "1.2", "PNG", "Automasi pintar dan Industri 4.0 untuk PMKS pembekal E&E Bayan Lepas dan Batu Kawan", "MPCNRO", ["MIDA", "INVESTPENANG", "PSDC"],
    { kpi: "45 PMKS pembekal E&E memasang sekurang-kurangnya satu sel automasi pintar (pemeriksaan optik, robot kolaboratif, MES) menjelang Dis 2026", hasil: "Output sepekerja meningkat 20%; kadar kecacatan berkurang 30%", kelas: "va", unit: "firma", u30: 250, u35: 450, rm: 3400000, k30: 0.15, k35: 0.2, pe30: 0.7, pe35: 0.7, atr: 0.55, dd: 0.85, just: "Nilai ditambah purata PMKS pembekal tahap 2 dalam rantaian E&E Pulau Pinang." },
    [["Bilangan PMKS pembekal E&E memasang sel automasi pintar", "firma", "kiraan", false, { 2026: 45, 2027: 50, 2028: 55, 2029: 50, 2030: 50 }, 0.62], ["Peratus pengurangan kadar kecacatan di firma peserta", "%", "kadar", true, { 2026: 10, 2027: 20, 2028: 30 }, 0.7]],
    [["Pameran teknologi automasi di Bayan Lepas", "2026-03-20", "Selesai"], ["Geran padanan diluluskan untuk 30 firma", "2026-06-30", "Selesai"], ["Pemasangan sel automasi kohort 1", "2026-11-30", "Dalam pelaksanaan"]]],
  ["1.3.PNG01", "1.3", "PNG", "Latihan juruteknik semikonduktor dan E&E bersama industri (Bayan Lepas, Batu Kawan)", "PSDC", ["INVESTPENANG", "HRDCORP", "MPCNRO"],
    { kpi: "1,200 pelatih juruteknik di 40 syarikat semikonduktor dan E&E menjelang Dis 2026; 85% diserap bekerja", hasil: "Jurang kemahiran juruteknik E&E Pulau Pinang dikurangkan; masa latihan pekerja baharu berkurang 30%", kelas: "na", unit: "orang", just: "Kesan RM dikira selepas kajian kesan penyerapan 2027." },
    [["Bilangan pelatih juruteknik semikonduktor dan E&E", "orang", "kiraan", false, { 2026: 1200, 2027: 1500, 2028: 1800 }, 1.04], ["Kadar penyerapan pekerjaan lepasan latihan", "%", "kadar", true, { 2026: 85, 2027: 87, 2028: 90 }, 1.0]],
    [["MoU dengan 40 syarikat semikonduktor dan E&E", "2026-02-15", "Selesai"], ["Ambilan pelatih sesi 1", "2026-03-01", "Selesai"], ["Ambilan pelatih sesi 2", "2026-09-01", "Selesai"]]],
  ["1.4.KDH01", "1.4", "KDH", "Kecekapan tenaga dan pengurangan sisa industri di Taman Teknologi Tinggi Kulim", "MGTC", ["KTPC", "ST", "MPCNRO"],
    { kpi: "80 kilang menyiapkan audit tenaga dan melaksanakan langkah penjimatan menjelang Dis 2026", hasil: "Penggunaan tenaga sepunit output berkurang 12%; sisa ke tapak pelupusan berkurang 20%", kelas: "sv", unit: "kilang", u30: 400, u35: 700, rm: 720000, k30: 0.12, k35: 0.15, pe30: 0.75, pe35: 0.8, atr: 0.6, dd: 0.85, just: "Purata bil tenaga kilang sederhana di Kulim; penjimatan audit tenaga Suruhanjaya Tenaga." },
    [["Bilangan kilang menyiapkan audit tenaga dan langkah penjimatan", "kilang", "kiraan", false, { 2026: 80, 2027: 90, 2028: 90, 2029: 70, 2030: 70 }, 0.88], ["Penjimatan tenaga terkumpul kilang peserta", "GWj", "kiraan", true, { 2026: 18, 2027: 25, 2028: 30 }, 0.82]],
    [["Senarai pendek 120 kilang berintensif tenaga", "2026-02-28", "Selesai"], ["Audit tenaga kohort 1 (40 kilang)", "2026-06-30", "Selesai"], ["Audit tenaga kohort 2 (40 kilang)", "2026-11-30", "Dalam pelaksanaan"]]],
  ["1.5.KDH01", "1.5", "KDH", "Mekanisasi dan pertanian tepat untuk pengusaha padi Kedah", "KPKM", ["MARDI", "UPENK", "MPCNRO"],
    { kpi: "250 pengusaha dan kontraktor jentera padi menerima guna jentera tanam dan dron pertanian menjelang Dis 2026", hasil: "Hasil padi sehektar meningkat 10%; kos buruh sehektar berkurang 20%", kelas: "sv", unit: "pengusaha", u30: 1200, u35: 2000, rm: 90000, k30: 0.2, k35: 0.25, pe30: 0.7, pe35: 0.75, atr: 0.5, dd: 0.85, just: "Kos buruh dan input purata pengusaha padi di kawasan jelapang Kedah." },
    [["Bilangan pengusaha padi menerima guna mekanisasi dan dron", "pengusaha", "kiraan", false, { 2026: 250, 2027: 280, 2028: 300 }, 0.74], ["Purata hasil padi sehektar di kawasan peserta", "tan", "kadar", true, { 2026: 5.2, 2027: 5.5, 2028: 5.8 }, 0.95]],
    [["Demonstrasi jentera dan dron di Kota Setar dan Yan", "2026-03-31", "Selesai"], ["Skim sewa beli jentera dibuka", "2026-05-15", "Selesai"]]],
  ["2.1.PNG01", "2.1", "PNG", "Eksport PMKS makanan dan produk halal Pulau Pinang ke Thailand selatan dan ASEAN", "MATRADE", ["SMECORP", "JAKIM", "INVESTPENANG"],
    { kpi: "120 PMKS makanan dan produk halal Pulau Pinang mula atau meningkatkan eksport ke ASEAN menjelang Dis 2026", hasil: "Nilai eksport firma peserta meningkat 25% dalam 2 tahun", kelas: "va", unit: "firma", u30: 500, u35: 900, rm: 1050000, k30: 0.18, k35: 0.25, pe30: 0.6, pe35: 0.65, atr: 0.4, dd: 0.8, just: "Nilai eksport purata PMKS makanan Pulau Pinang ke ASEAN (MATRADE 2024)." },
    [["Bilangan PMKS memperoleh pesanan eksport baharu", "firma", "kiraan", false, { 2026: 120, 2027: 130, 2028: 130 }, 1.08], ["Nilai eksport firma peserta", "RM juta", "kiraan", true, { 2026: 85, 2027: 110, 2028: 140 }, 1.12]],
    [["Misi perdagangan ke Hat Yai dan Songkhla", "2026-04-20", "Selesai"], ["Pameran MIHAS dan padanan pembeli", "2026-09-10", "Selesai"], ["Misi perdagangan ke Jakarta dan Ho Chi Minh", "2026-11-25", "Dalam pelaksanaan"]]],
  ["2.2.PNG01", "2.2", "PNG", "Pembangunan pembekal tempatan untuk syarikat multinasional E&E di Pulau Pinang", "INVESTPENANG", ["MIDA", "PDC", "MPCNRO"],
    { kpi: "90 PMKS Pulau Pinang layak sebagai pembekal berdaftar kepada syarikat multinasional E&E menjelang Dis 2026", hasil: "Nilai perolehan tempatan syarikat multinasional meningkat RM300 juta setahun menjelang 2028", kelas: "va", unit: "firma", u30: 450, u35: 800, rm: 2700000, k30: 0.12, k35: 0.18, pe30: 0.6, pe35: 0.65, atr: 0.45, dd: 0.75, just: "Purata nilai kontrak pembekal tahap 2 dalam rantaian E&E Pulau Pinang." },
    [["Bilangan PMKS layak sebagai pembekal berdaftar syarikat multinasional", "firma", "kiraan", false, { 2026: 90, 2027: 110, 2028: 120 }, 0.66], ["Nilai kontrak pembekal tempatan dimeterai", "RM juta", "kiraan", true, { 2026: 120, 2027: 200, 2028: 300 }, 0.58]],
    [["Pemetaan keperluan 25 syarikat multinasional", "2026-03-31", "Selesai"], ["Audit kesediaan pembekal (100 firma)", "2026-07-31", "Selesai"], ["Hari padanan pembekal multinasional", "2026-10-15", "Tertangguh"]]],
  ["2.3.KDH01", "2.3", "KDH", "Penghiliran produk getah dan sarung tangan di Kulim dan Sungai Petani", "MIDA", ["LGM", "KTPC", "INVESTKEDAH"],
    { kpi: "8 projek penghiliran produk getah diluluskan dengan pelaburan RM1.5 bilion menjelang Dis 2026", hasil: "Nilai ditambah domestik getah meningkat; 1,200 pekerjaan berkemahiran", kelas: "va", unit: "projek", u30: 30, u35: 50, rm: 60000000, k30: 0.05, k35: 0.08, pe30: 0.8, pe35: 0.8, atr: 0.35, dd: 0.7, just: "Purata nilai ditambah projek produk getah di Kulim dan Sungai Petani." },
    [["Bilangan projek penghiliran diluluskan", "projek", "kiraan", false, { 2026: 8, 2027: 8, 2028: 6 }, 1.0], ["Nilai pelaburan diluluskan", "RM juta", "kiraan", true, { 2026: 1500, 2027: 1500, 2028: 1200 }, 0.94]],
    [["Pakej insentif penghiliran getah Kedah dimuktamadkan", "2026-04-30", "Selesai"], ["Roadshow pelabur ke Jepun dan Korea", "2026-08-30", "Selesai"]]],
  ["2.4.PNG01", "2.4", "PNG", "Program Lean dan automasi asas untuk PMKS pembuatan Pulau Pinang", "MPCNRO", ["UPENPP", "SMECORP", "INVESTPENANG"],
    { kpi: "120 PMKS pembuatan di Pulau Pinang melaksanakan Lean dan automasi asas menjelang Dis 2026; 600 firma menjelang 2030", hasil: "Nilai ditambah sepekerja firma peserta meningkat 8% dalam 2 tahun", kelas: "va", unit: "firma", u30: 600, u35: 1100, rm: 2500000, k30: 0.06, k35: 0.08, pe30: 0.6, pe35: 0.65, atr: 0.5, dd: 0.8, just: "Purata nilai ditambah PMKS pembuatan Pulau Pinang dan kesan program Lean MPC 2022-2025." },
    [["Bilangan PMKS pembuatan melaksanakan Lean dan automasi asas", "firma", "kiraan", false, { 2026: 120, 2027: 150, 2028: 160, 2029: 170, 2030: 180 }, 0.93], ["Peningkatan nilai ditambah sepekerja firma peserta", "%", "kadar", true, { 2026: 5, 2027: 7, 2028: 8 }, 1.1]],
    [["Pemilihan firma kohort 1", "2026-02-28", "Selesai"], ["Bengkel Lean 5 hari kohort 1", "2026-04-30", "Selesai"], ["Bimbingan di kilang 6 bulan", "2026-10-31", "Selesai"], ["Laporan impak dan kohort 2", "2026-12-31", "Dalam pelaksanaan"]]],
  ["3.1.PNG01", "3.1", "PNG", "Pelesenan perniagaan satu hentian berasaskan risiko di MBPP dan MBSP", "UPENPP", ["MBPP", "MBSP", "PEMUDAH"],
    { kpi: "Purata tempoh kelulusan lesen premis perniagaan berisiko rendah di MBPP dan MBSP dikurangkan kepada 3 hari bekerja menjelang Dis 2026", hasil: "Kos pematuhan perniagaan berkurang; 70% permohonan diluluskan secara automatik dalam talian", kelas: "sv", unit: "permohonan", u30: 40000, u35: 55000, rm: 450, k30: 0.6, k35: 0.7, pe30: 0.9, pe35: 0.9, atr: 0.7, dd: 0.9, just: "Kos masa dan perjalanan purata satu permohonan lesen premis (kajian PEMUDAH)." },
    [["Purata tempoh kelulusan lesen premis berisiko rendah", "hari", "kadar", true, { 2026: 3, 2027: 2, 2028: 1 }, 0.85, "turun"], ["Peratus permohonan lesen diproses dalam talian", "%", "kadar", false, { 2026: 70, 2027: 85 }, 0.75]],
    [["Penyeragaman senarai semak lesen MBPP dan MBSP", "2026-03-31", "Selesai"], ["Sistem dalam talian di MBPP", "2026-06-30", "Selesai"], ["Peluasan ke MBSP", "2026-12-31", "Dalam pelaksanaan"]]],
  ["3.4.PNG01", "3.4", "PNG", "QE5.0 kaunter hadapan dan produktiviti perkhidmatan PBT Pulau Pinang", "MPCNRO", ["UPENPP", "MBPP", "MBSP"],
    { kpi: "40 kaunter hadapan PBT dan jabatan negeri Pulau Pinang disijilkan QE5.0 dengan masa menunggu purata di bawah 15 minit menjelang Dis 2026", hasil: "Indeks kepuasan pelanggan melebihi 85%; masa urusan kaunter berkurang 30%", kelas: "sv", unit: "kaunter", u30: 120, u35: 160, rm: 210000, k30: 0.3, k35: 0.35, pe30: 0.85, pe35: 0.9, atr: 0.6, dd: 0.9, just: "Kos masa pelanggan dan kakitangan kaunter PBT." },
    [["Bilangan kaunter disijilkan QE5.0", "kaunter", "kiraan", false, { 2026: 40, 2027: 40, 2028: 40 }, 1.05], ["Purata masa menunggu di kaunter", "minit", "kadar", true, { 2026: 15, 2027: 12, 2028: 10 }, 0.95, "turun"]],
    [["Penilaian asas 60 kaunter", "2026-02-28", "Selesai"], ["Bengkel QE5.0 untuk penyelia kaunter", "2026-05-31", "Selesai"], ["Audit pensijilan kitaran 1", "2026-09-30", "Selesai"]]],
  ["2.4.PLS01", "2.4", "PLS", "Lean dan pendigitalan PMKS pemprosesan makanan Perlis", "MPCNRO", ["PKENPS", "SMECORP", "UPENPS"],
    { kpi: "40 PMKS pemprosesan makanan Perlis melaksanakan Lean dan sekurang-kurangnya satu alat digital menjelang Dis 2026", hasil: "Nilai ditambah sepekerja firma peserta meningkat 8%; pembaziran bahan mentah berkurang 15%", kelas: "va", unit: "firma", u30: 200, u35: 350, rm: 380000, k30: 0.06, k35: 0.08, pe30: 0.6, pe35: 0.65, atr: 0.5, dd: 0.8, just: "Purata nilai ditambah PMKS makanan mikro dan kecil Perlis." },
    [["Bilangan PMKS makanan melaksanakan Lean dan alat digital", "firma", "kiraan", false, { 2026: 40, 2027: 50, 2028: 60 }, 0.88]],
    [["Pemilihan firma kohort 1", "2026-03-15", "Selesai"], ["Bengkel Lean di Kangar", "2026-06-30", "Selesai"]]],
  ["1.1.KDH01", "1.1", "KDH", "Pemantapan pengurusan firma pelancongan dan hospitaliti Langkawi", "MPC", ["LADA", "SMECORP"],
    { kpi: "150 firma pelancongan dan hospitaliti Langkawi melaksanakan amalan pengurusan berkualiti menjelang Dis 2026", hasil: "Kadar penginapan dan perbelanjaan pelancong seorang meningkat", kelas: "na", unit: "firma", just: "Kesan RM dinilai selepas data asas pelancongan 2025." },
    [["Bilangan firma pelancongan melaksanakan amalan pengurusan berkualiti", "firma", "kiraan", false, { 2026: 150, 2027: 170, 2028: 180 }, 0.55]],
    [["Pemilihan firma kohort 1", "2026-04-30", "Selesai"]]],
];
const statePeople = {};
for (const [id, parent, st, name, lead, partners, d, kpis, ms] of S) {
  put(`UPDATE nodes SET sort = sort + 1 WHERE sort > (SELECT MAX(sort) FROM nodes WHERE id = ${q(parent)} OR id LIKE ${q(parent + ".%")}) AND NOT EXISTS (SELECT 1 FROM nodes WHERE id = ${q(id)});`);
  put(`INSERT OR IGNORE INTO nodes(id,level,parent,name,sort,state,lead_agency) SELECT ${q(id)},3,${q(parent)},${q(name)},MAX(sort)+1,${q(st)},${q((agencies[lead] || {}).short || lead)} FROM nodes WHERE id = ${q(parent)} OR id LIKE ${q(parent + ".%")};`);
  [[lead, "peneraju"], ...partners.map((c) => [c, "rakan"])].forEach(([c, r]) => put(`INSERT OR IGNORE INTO node_agencies(node_id,agency_code,role,confirmed) VALUES (${q(id)},${q(c)},'${r}',1);`));
  const pm = addUser(person(lead === "MPC" || lead === "MPCNRO" ? "MPCNRO" : lead)), apm = addUser(person(lead === "MPCNRO" || lead === "MPC" ? partners[0] : "MPCNRO"));
  appoint(id, "PM", pm, "2026-01-10T01:00:00.000Z"); appoint(id, "APM", apm, "2026-01-10T01:00:00.000Z");
  statePeople[id] = { pm, apm };
  const sub = dayIso(2026, id === "1.1.KDH01" ? 3 : 1, 15 + Math.floor(rnd() * 10));
  put(`INSERT OR IGNORE INTO details(node_id,kpi_text,hasil,kelas,unit,u30,u35,rm,k30,k35,pe30,pe35,atr,dd,just,nota,submitted_at,updated_at,updated_by) SELECT ${[id, d.kpi, d.hasil, d.kelas, d.unit, d.u30, d.u35, d.rm, d.k30, d.k35, d.pe30, d.pe35, d.atr, d.dd, d.just, "Inisiatif perintis Pejabat Wilayah Utara (NRO)."].map(q).join(",")},${q(sub)},${q(sub)},id FROM users WHERE email = ${q(pm.email)};`);
  kpis.forEach(([kn, unit, type, outcome, tg, perf, dir], i) => {
    put(`INSERT INTO kpis(node_id,name,unit,type,kind,direction,baseline,baseline_year,source,is_primary,sort,created_at) SELECT ${[id, kn, unit, type, outcome ? "outcome" : "output", dir || "naik"].map(q).join(",")},NULL,NULL,'Laporan program PM/APM (disahkan Sekretariat NRO)',${i === 0 ? 1 : 0},${i},${q(sub)} WHERE NOT EXISTS (SELECT 1 FROM kpis WHERE node_id = ${q(id)} AND name = ${q(kn)});`);
    for (const [y, v] of Object.entries(tg)) put(`INSERT OR IGNORE INTO targets(kpi_id,year,target) SELECT id,${y},${v} FROM kpis WHERE node_id = ${q(id)} AND name = ${q(kn)};`);
    const t = tg[2026];
    let series;
    if (dir === "turun") { const start = t * 1.9, end = t / perf; series = MONTHS.map((m) => [m, tidy(start + ((end - start) * m) / 10)]); }
    else series = monthlySeries(type, t, type === "kadar" ? t * 0.55 : null, perf, 1, id === "2.2.PNG01" ? 2 : id === "1.2.PNG02" ? 1 : 0);
    if (id === "1.1.KDH01") series = series.filter(([m]) => m >= 3);
    writeMonthly(id, kn, series, i === 0 ? pm : apm, unit, type);
  });
  ms.forEach(([n, due, stt], i) => put(`INSERT INTO milestones(node_id,name,due,status,done_at,sort) SELECT ${[id, n, due, stt].map(q).join(",")},${stt === "Selesai" ? q(due + "T08:00:00.000Z") : "NULL"},${i} WHERE NOT EXISTS (SELECT 1 FROM milestones WHERE node_id = ${q(id)} AND name = ${q(n)});`));
}
put("");

// ulasan pengurus agenda dan balasan PM
const COMMENTS = [
  ["2.2.PNG01", "Laporan Sep dan Okt belum dihantar dan pencapaian 66% berbanding jangkaan. Sila kemukakan pelan pemulihan dan tarikh baharu Hari padanan pembekal.", "Maaf atas kelewatan. Hari padanan ditangguh kerana dua syarikat multinasional menunda pengumuman pelaburan. Tarikh baharu 20 Jan 2027; laporan Sep dan Okt akan dihantar minggu ini."],
  ["1.2.PNG02", "Pemasangan sel automasi perlahan. Adakah isu bekalan peralatan atau kelulusan geran?", "Kelulusan geran selesai, tetapi tempoh penghantaran sistem pemeriksaan optik 14 minggu. 18 firma dijangka siap pasang sebelum Disember."],
  ["2.1.PNG01", "Pencapaian melebihi sasaran. Sila kongsi amalan terbaik misi perdagangan Thailand selatan untuk agenda 2.1 negeri lain.", null],
  ["1.2.PNG01", "Milestone penilaian pertengahan tertangguh. Apakah kesan kepada sasaran 600 firma?", "Vendor POS ditukar pada Okt; sasaran 600 masih boleh dicapai dengan kohort tambahan November."],
  ["1.1.KDH01", "Butiran dihantar lewat (Mac) dan pencapaian 55%. Mohon jadual pemulihan sebelum mesyuarat NRO.", null],
];
COMMENTS.forEach(([id, c, reply], i) => {
  const mgr = managers[id.split(".").slice(0, 2).join(".")], at = dayIso(2026, 11, 10 + i);
  put(`INSERT INTO comments(node_id,parent_id,user_id,role_label,body,at) SELECT ${q(id)},NULL,id,'Pengurus agenda',${q(c)},${q(at)} FROM users WHERE email = ${q(mgr.email)} AND NOT EXISTS (SELECT 1 FROM comments WHERE node_id = ${q(id)} AND body = ${q(c)});`);
  if (reply) put(`INSERT INTO comments(node_id,parent_id,user_id,role_label,body,at) SELECT ${q(id)},(SELECT id FROM comments WHERE node_id = ${q(id)} AND body = ${q(c)}),u.id,'PM',${q(reply)},${q(dayIso(2026, 11, 12 + i))} FROM users u WHERE u.email = ${q(statePeople[id].pm.email)} AND NOT EXISTS (SELECT 1 FROM comments WHERE node_id = ${q(id)} AND body = ${q(reply)});`);
});
put("");

// ---------- 5. program, firma dan penyertaan ----------
// [nod, kod, nama, agensi, kaedah, mula, tamat, bajet, sasaran firma, status, sektor firma, penerangan]
const P = [
  ["1.1.PNG01", "PHC-PNG-2026-K1", "Productivity Health Check Perai kohort 1", "MPCNRO", "diagnostik", "2026-02-01", "2026-05-31", 210000, 60, "selesai", "C", "Diagnostik 2 hari di kilang, laporan penanda aras dan pelan tindakan 90 hari."],
  ["1.1.PNG01", "PHC-PNG-2026-K2", "Productivity Health Check Bukit Minyak kohort 2", "MPCNRO", "diagnostik", "2026-05-15", "2026-08-31", 210000, 60, "selesai", "C", "Diagnostik dan klinik Lean untuk firma di Bukit Minyak dan Juru."],
  ["1.1.PNG01", "LEAN-SPT-2026-K3", "Klinik Lean Seberang Perai kohort 3", "MPCNRO", "khidmat nasihat", "2026-09-01", "2026-12-15", 240000, 60, "aktif", "C", "Bimbingan Lean 12 minggu oleh perunding bertauliah."],
  ["1.2.PNG01", "DIGI-GT-2026", "Hab Digital PMKS George Town", "MDEC", "platform", "2026-03-15", "2026-12-31", 1500000, 400, "aktif", "G", "Pakej POS awan, e-Invois dan tempahan dalam talian bersubsidi 50%."],
  ["1.2.PNG01", "DIGI-SP-2026", "Hab Digital PMKS Seberang Perai", "MDEC", "platform", "2026-04-01", "2026-12-31", 900000, 200, "aktif", "I", "Pendigitalan kedai makan, kafe dan perkhidmatan profesional."],
  ["1.2.PNG02", "AUTO-BL-2026", "Geran padanan automasi pintar pembekal E&E Bayan Lepas", "MIDA", "geran", "2026-04-01", "2027-03-31", 4500000, 45, "aktif", "C", "Geran padanan 50% hingga RM100,000 untuk sel automasi pintar."],
  ["1.3.PNG01", "TEKNIK-SEMI-2026", "Latihan juruteknik semikonduktor PSDC 2026", "PSDC", "latihan", "2026-03-01", "2027-02-28", 6800000, 40, "aktif", "C", "Latihan 70% di syarikat, 30% di PSDC; elaun pelatih dibiayai bersama."],
  ["1.4.KDH01", "AUDIT-TNG-KHTP", "Audit tenaga kilang Taman Teknologi Tinggi Kulim", "MGTC", "khidmat nasihat", "2026-03-01", "2026-12-31", 960000, 80, "aktif", "C", "Audit tenaga bertauliah dan pelan penjimatan bersubsidi."],
  ["1.5.KDH01", "MEKA-PADI-KDH", "Skim mekanisasi dan dron padi Kedah", "KPKM", "pembiayaan", "2026-05-15", "2027-05-14", 9800000, 250, "aktif", "A", "Sewa beli jentera tanam dan dron pertanian dengan subsidi kadar."],
  ["2.1.PNG01", "HALAL-SEL-2026", "Misi eksport makanan halal Pulau Pinang ke Thailand selatan", "MATRADE", "khidmat nasihat", "2026-03-01", "2026-06-30", 360000, 50, "selesai", "C", "Padanan pembeli, pensijilan dan logistik rentas sempadan."],
  ["2.1.PNG01", "EKSPORT-ASEAN-PNG", "Konsortium eksport makanan Pulau Pinang ke ASEAN", "MATRADE", "khidmat nasihat", "2026-07-01", "2027-03-31", 620000, 70, "aktif", "C", "Konsortium 70 PMKS untuk pasaran Indonesia, Vietnam dan Filipina."],
  ["2.2.PNG01", "VENDOR-MNC-PNG", "Program pembangunan pembekal syarikat multinasional Pulau Pinang", "INVESTPENANG", "khidmat nasihat", "2026-04-01", "2027-03-31", 1800000, 100, "aktif", "C", "Audit kesediaan, pensijilan kualiti dan padanan dengan syarikat multinasional."],
  ["2.4.PNG01", "LEAN-PNG-2026", "Lean dan automasi asas PMKS pembuatan Pulau Pinang, kohort 1", "MPCNRO", "khidmat nasihat", "2026-03-01", "2026-12-15", 480000, 40, "aktif", "C", "Diagnostik produktiviti, bengkel Lean 5 hari dan bimbingan di kilang selama 6 bulan."],
  ["2.4.PNG01", "AUTO-PNG-2027", "Geran padanan automasi Pulau Pinang 2027", "INVESTPENANG", "geran", "2027-02-01", "2027-11-30", 2000000, 60, "dirancang", "C", "Geran padanan 50% untuk automasi stesen kerja."],
  ["3.4.PNG01", "QE50-PBT-PNG", "QE5.0 kaunter hadapan PBT Pulau Pinang", "MPCNRO", "pensijilan", "2026-02-01", "2026-12-31", 320000, 0, "aktif", null, "Penilaian, latihan dan audit pensijilan QE5.0 untuk 40 kaunter."],
  ["2.4.PLS01", "LEAN-PLS-2026", "Lean dan pendigitalan pemproses makanan Perlis", "MPCNRO", "khidmat nasihat", "2026-04-01", "2026-12-15", 260000, 30, "aktif", "C", "Bengkel Lean, susun atur dapur pemprosesan dan pakej POS untuk PMKS makanan."],
  ["1.1.1", "PHC-NAS-PNG-2026", "Productivity Health Check nasional: penyampaian Pulau Pinang 2026", "MPC", "diagnostik", "2026-01-15", "2026-12-31", 350000, 50, "aktif", "G", "Penilaian kesihatan produktiviti firma perkhidmatan dengan laporan cadangan."],
  ["1.2.1", "GERAN-AI-KDH-2026", "Geran padanan automasi dan AI: agihan Kedah 2026", "MIDA", "geran", "2026-02-01", "2026-12-31", 6000000, 50, "aktif", "C", "Geran padanan berasaskan penilaian kesediaan Industri4WRD."],
  ["1.1.KDH01", "QUAL-LGK-2026", "Amalan pengurusan berkualiti pelancongan Langkawi", "MPC", "latihan", "2026-04-01", "2026-12-31", 260000, 60, "aktif", "I", "Latihan dan bimbingan pengurusan untuk hotel bajet, resort kecil dan agensi pelancongan."],
];
for (const [node, code, name, ag, del, s, e, rm, tf, stt, , desc] of P) {
  const st = (node.match(/\.([A-Z]{3})\d+$/) || [])[1] || (code.includes("KDH") ? "KDH" : "PNG");
  put(`INSERT INTO programs(node_id,code,name,agency_code,state,delivery,description,start_date,end_date,budget_rm,target_firms,status,created_by,created_at) SELECT ${[node, code, name, ag, st, del, desc, s, e, rm, tf || null, stt].map(q).join(",")},u.id,${q(s + "T01:00:00.000Z")} FROM users u WHERE u.email = ${q((statePeople[node] || nat[node]).pm.email)} AND NOT EXISTS (SELECT 1 FROM programs WHERE code = ${q(code)});`);
}
put("");

// Firma rekaan Wilayah Utara: nama realistik, daerah, MSIC, saiz ikut definisi SME Corp.
const DISTW = {
  PNG: { "Seberang Perai Tengah": 0.3, "Barat Daya": 0.22, "Timur Laut": 0.2, "Seberang Perai Selatan": 0.15, "Seberang Perai Utara": 0.13 },
  KDH: { "Kulim": 0.28, "Kuala Muda": 0.25, "Kota Setar": 0.2, "Kubang Pasu": 0.12, "Langkawi": 0.05, "Yan": 0.04, "Baling": 0.03, "Pendang": 0.03 },
  PLS: { "Perlis": 1 },
};
const distPick = (st = "PNG") => { let r = rnd(); for (const [d, w] of Object.entries(DISTW[st])) { if ((r -= w) < 0) return d; } return Object.keys(DISTW[st])[0]; };
const PLACE = {
  "Timur Laut": ["George Town", "Jelutong", "Air Itam", "Tanjung Tokong", "Gelugor"], "Barat Daya": ["Bayan Lepas", "Batu Maung", "Balik Pulau", "Teluk Kumbar"],
  "Seberang Perai Utara": ["Butterworth", "Kepala Batas", "Tasek Gelugor", "Penaga"], "Seberang Perai Tengah": ["Perai", "Bukit Mertajam", "Bukit Minyak", "Seberang Jaya", "Juru"],
  "Seberang Perai Selatan": ["Batu Kawan", "Nibong Tebal", "Simpang Ampat", "Sungai Jawi"],
  "Kota Setar": ["Alor Setar", "Anak Bukit", "Kuala Kedah"], "Kuala Muda": ["Sungai Petani", "Bedong", "Gurun"], "Kulim": ["Kulim", "Padang Serai", "Lunas"],
  "Kubang Pasu": ["Jitra", "Changlun", "Bukit Kayu Hitam"], "Langkawi": ["Kuah", "Pantai Cenang", "Padang Matsirat"], "Baling": ["Baling", "Kupang"], "Yan": ["Yan", "Guar Chempedak"],
  "Pendang": ["Pendang"], "Pokok Sena": ["Pokok Sena"], "Padang Terap": ["Kuala Nerang"], "Sik": ["Sik"], "Bandar Baharu": ["Serdang", "Lubuk Buntar"],
  "Perlis": ["Kangar", "Arau", "Kuala Perlis", "Padang Besar", "Chuping"],
};
const IND = {
  C: [["Plastik", "22209", ["Plastik", "Polimer", "Acuan Plastik"]], ["Kejuruteraan", "25920", ["Kejuruteraan Presisi", "Kejuruteraan Logam", "Mesin dan Fabrikasi"]], ["Makanan", "10799", ["Makanan", "Kek dan Roti", "Sos dan Rempah", "Makanan Sejuk Beku"]], ["Perabot", "31001", ["Perabot", "Perabot Kayu", "Kraf Kayu"]], ["Elektronik", "26100", ["Elektronik", "Komponen Elektronik", "Teknologi PCB"]], ["Logam", "25110", ["Struktur Keluli", "Kerja Logam"]], ["Pembungkusan", "17021", ["Pembungkusan", "Kotak Beralun"]], ["Oleokimia", "20119", ["Kimia Khas", "Oleo"]], ["Getah", "22191", ["Produk Getah", "Sarung Tangan", "Getah Industri"]]],
  G: [["Runcit", "47190", ["Mart", "Dagangan", "Borong Runcit"]], ["Borong", "46900", ["Pengedaran", "Bekalan Industri"]]],
  I: [["Makanan", "56101", ["Restoran", "Kafe", "Katering"]], ["Penginapan", "55101", ["Hotel", "Inap Desa", "Resort"]]],
  A: [["Ladang", "01261", ["Ladang", "Perladangan", "Agro"]], ["Padi", "01120", ["Agro Padi", "Jentera Tani", "Tani"]]],
};
const CHN = ["Kim Hock", "Hup Seng", "Soon Lee", "Yew Huat", "Chuan", "Lian Hin", "Ah Seng"];
const PREFIX = ["Sinar", "Mutiara", "Teguh", "Bintang", "Cahaya", "Jaya", "Harmoni", "Seri", "Indah", "Gemilang", "Mega", "Sentosa", "Kencana", "Bestari", "Murni", "Wawasan", "Perdana", "Setia", "Usaha", "Tiara", "Golden", "Everbright", "Pacific", "Southern", "Prima", "Unity", "Kim Hock", "Hup Seng", "Soon Lee", "Yew Huat", "Chuan", "Lian Hin", "Ah Seng", "Megah", "Delima", "Permata"];
const firms = []; const usedNames = new Set(); const usedSsm = new Set();
function makeFirm(section, i, state = "PNG") {
  const [, msic, kinds] = pick(IND[section]);
  const dist = distPick(state), place = pick(PLACE[dist]);
  let name;
  do name = `${pick(PREFIX)} ${pick(kinds)} ${rnd() < 0.5 ? place + " " : ""}${rnd() < 0.85 ? "Sdn Bhd" : "Enterprise"}`; while (usedNames.has(name));
  usedNames.add(name);
  const year = 2008 + Math.floor(rnd() * 17); let ssm;
  do ssm = `${year}0${rnd() < 0.9 ? 1 : 3}${String(Math.floor(rnd() * 1e6)).padStart(6, "0")}`; while (usedSsm.has(ssm));
  usedSsm.add(ssm);
  const grp = section === "C" ? "pembuatan" : "perkhidmatan";
  const r = rnd();
  const emp = section === "C" ? (r < 0.15 ? 3 + Math.floor(rnd() * 3) : r < 0.65 ? 8 + Math.floor(rnd() * 60) : r < 0.95 ? 75 + Math.floor(rnd() * 120) : 210 + Math.floor(rnd() * 200)) : (r < 0.35 ? 2 + Math.floor(rnd() * 4) : r < 0.85 ? 6 + Math.floor(rnd() * 24) : 30 + Math.floor(rnd() * 50));
  const vaPer = section === "C" ? between(38000, 95000) : section === "A" ? between(30000, 60000) : between(28000, 60000);
  const va = Math.round((emp * vaPer) / 1000) * 1000;
  const sales = Math.round((va / between(0.22, 0.38)) / 1000) * 1000;
  const bumiDraw = rnd() < 0.42 ? 1 : 0; // nama berasaskan nama Cina tidak ditanda Bumiputera
  const f = { ssm, name, dist, section, msic, grp, emp, sales, va, bumi: CHN.some((c) => name.startsWith(c + " ")) ? 0 : bumiDraw, size: smeSize(grp, sales, emp) };
  firms.push(f);
  put(`INSERT INTO firms(ssm_no,name,state,district,msic_section,msic_code,sector_group,size,employees,annual_sales_rm,bumiputera,contact_name,contact_email,created_by,created_at) SELECT ${[ssm, name, state, dist, section, msic, grp, f.size, emp, sales, f.bumi].map(q).join(",")},NULL,NULL,id,'2026-02-01T01:00:00.000Z' FROM users WHERE email = ${q(sro.email)} AND NOT EXISTS (SELECT 1 FROM firms WHERE ssm_no = ${q(ssm)});`);
  return f;
}
// Peserta setiap program: firma baharu ikut sektor program; ~25% firma pembuatan menyertai 2 program.
const pool = { C: [] };
const firstProg = new Map(); // SSM -> program pertama, untuk menetapkan lokasi dan industri yang sepadan
let partCount = 0;
for (const [node, code, , , , s, e, , tf, stt, section] of P) {
  if (!section) continue;
  if (stt === "dirancang") continue;
  const n = Math.round(tf * (stt === "selesai" ? between(0.92, 1.0) : between(0.55, 0.9)));
  for (let i = 0; i < n; i++) {
    const f = section === "C" && pool.C.length > 25 && rnd() < 0.25 ? pick(pool.C) : makeFirm(section, i, (node.match(/\.([A-Z]{3})\d+$/) || [])[1] || (code.includes("KDH") ? "KDH" : "PNG"));
    if (section === "C" && !pool.C.includes(f)) pool.C.push(f);
    const done = stt === "selesai" || (rnd() < 0.35 && e < "2027");
    const growth = done ? (rnd() < 0.82 ? between(0.03, 0.22) : between(-0.08, 0.0)) : null;
    const postEmp = done ? Math.max(1, Math.round(f.emp * between(0.94, 1.04))) : null;
    const postVa = done ? Math.round((f.va / f.emp) * (1 + growth) * postEmp / 1000) * 1000 : null;
    const postSales = done ? Math.round((postVa / (f.va / f.sales)) / 1000) * 1000 : null;
    const joined = s.slice(0, 8) + String(1 + Math.floor(rnd() * 25)).padStart(2, "0");
    put(`INSERT OR IGNORE INTO participations(program_id,firm_id,joined_on,status,base_year,base_sales_rm,base_value_added_rm,base_employees,post_year,post_sales_rm,post_value_added_rm,post_employees,note,by_user,at) SELECT p.id,f.id,${q(joined)},${q(done ? "tamat" : rnd() < 0.05 ? "tarik diri" : "aktif")},2025,${f.sales},${f.va},${f.emp},${done ? 2026 : "NULL"},${q(postSales)},${q(postVa)},${q(postEmp)},NULL,u.id,'2026-11-20T02:00:00.000Z' FROM programs p, firms f, users u WHERE p.code = ${q(code)} AND f.ssm_no = ${q(f.ssm)} AND u.email = ${q((statePeople[node] || nat[node]).pm.email)};`);
    partCount++;
    if (!firstProg.has(f.ssm)) firstProg.set(f.ssm, code);
  }
}
put("");

// Lokasi dan industri firma ikut kawasan dan sasaran program (contoh Hab Digital George Town hanya di Timur Laut,
// geran automasi Bayan Lepas untuk pembekal E&E). Guna RNG berasingan supaya data lain tidak berubah.
let seed3 = 20261204;
const rnd3 = () => { seed3 = (seed3 + 0x6d2b79f5) | 0; let t = Math.imul(seed3 ^ (seed3 >>> 15), 1 | seed3); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick3 = (a) => a[Math.floor(rnd3() * a.length)];
const wpick3 = (w) => { let r = rnd3() * Object.values(w).reduce((a, b) => a + b, 0); for (const [k, v] of Object.entries(w)) if ((r -= v) < 0) return k; return Object.keys(w)[0]; };
const PLACE2 = PLACE;
const PROF = {
  "PHC-PNG-2026-K1": { d: { "Seberang Perai Tengah": 0.85, "Seberang Perai Utara": 0.15 }, pl: { "Seberang Perai Tengah": ["Perai", "Juru", "Seberang Jaya"] } },
  "PHC-PNG-2026-K2": { d: { "Seberang Perai Tengah": 0.8, "Seberang Perai Selatan": 0.2 }, pl: { "Seberang Perai Tengah": ["Bukit Minyak", "Juru", "Bukit Mertajam"] } },
  "LEAN-SPT-2026-K3": { d: { "Seberang Perai Tengah": 0.6, "Seberang Perai Selatan": 0.25, "Seberang Perai Utara": 0.15 } },
  "AUDIT-TNG-KHTP": { d: { "Kulim": 1 }, pl: { "Kulim": ["Kulim", "Padang Serai", "Lunas"] }, ind: ["Plastik", "Logam", "Elektronik", "Kejuruteraan", "Pembungkusan"] },
  "DIGI-GT-2026": { d: { "Timur Laut": 1 }, pl: { "Timur Laut": ["George Town", "Jelutong", "Air Itam", "Gelugor"] } },
  "DIGI-SP-2026": { d: { "Seberang Perai Tengah": 0.5, "Seberang Perai Utara": 0.35, "Seberang Perai Selatan": 0.15 } },
  "AUTO-BL-2026": { d: { "Barat Daya": 0.7, "Seberang Perai Selatan": 0.3 }, pl: { "Barat Daya": ["Bayan Lepas", "Batu Maung"], "Seberang Perai Selatan": ["Batu Kawan", "Simpang Ampat"] }, ind: ["Elektronik", "Kejuruteraan", "Plastik"] },
  "TEKNIK-SEMI-2026": { d: { "Barat Daya": 0.6, "Seberang Perai Selatan": 0.25, "Seberang Perai Tengah": 0.15 }, pl: { "Barat Daya": ["Bayan Lepas", "Batu Maung"] }, ind: ["Elektronik", "Kejuruteraan"] },
  "MEKA-PADI-KDH": { d: { "Kota Setar": 0.3, "Yan": 0.2, "Pendang": 0.2, "Kubang Pasu": 0.15, "Pokok Sena": 0.15 }, ind: ["Padi"] },
  "HALAL-SEL-2026": { d: { "Seberang Perai Utara": 0.3, "Seberang Perai Tengah": 0.3, "Timur Laut": 0.25, "Seberang Perai Selatan": 0.15 }, ind: ["Makanan"] },
  "EKSPORT-ASEAN-PNG": { d: { "Seberang Perai Tengah": 0.35, "Timur Laut": 0.25, "Seberang Perai Utara": 0.25, "Barat Daya": 0.15 }, ind: ["Makanan"] },
  "VENDOR-MNC-PNG": { d: { "Barat Daya": 0.45, "Seberang Perai Selatan": 0.3, "Seberang Perai Tengah": 0.25 }, ind: ["Kejuruteraan", "Elektronik", "Plastik", "Logam", "Pembungkusan"] },
  "LEAN-PNG-2026": { d: { "Seberang Perai Tengah": 0.35, "Barat Daya": 0.25, "Seberang Perai Utara": 0.2, "Seberang Perai Selatan": 0.2 } },
  "LEAN-PLS-2026": { d: { "Perlis": 1 }, ind: ["Makanan"] },
  "PHC-NAS-PNG-2026": { d: { "Timur Laut": 0.4, "Seberang Perai Tengah": 0.3, "Barat Daya": 0.15, "Seberang Perai Utara": 0.15 } },
  "GERAN-AI-KDH-2026": { d: { "Kulim": 0.45, "Kuala Muda": 0.35, "Kota Setar": 0.2 }, ind: ["Elektronik", "Kejuruteraan", "Plastik", "Getah", "Makanan"] },
  "QUAL-LGK-2026": { d: { "Langkawi": 1 } },
};
const names2 = new Set();
let relocated = 0;
for (const f of firms) {
  const code = firstProg.get(f.ssm), pr = code && PROF[code];
  if (!pr) { names2.add(f.name); continue; }
  const dist = wpick3(pr.d);
  const place = pr.pl && pr.pl[dist] ? pick3(pr.pl[dist]) : pick3(PLACE2[dist] || [dist]);
  let ind = IND[f.section].find((x) => x[1] === f.msic);
  if (pr.ind && !pr.ind.includes(ind[0])) ind = pick3(IND[f.section].filter((x) => pr.ind.includes(x[0])));
  const prefix = PREFIX.filter((x) => f.name.startsWith(x + " ")).sort((a, b) => b.length - a.length)[0] || f.name.split(" ")[0];
  const suffix = f.name.endsWith(" Enterprise") ? "Enterprise" : "Sdn Bhd";
  const hadPlace = f.name.slice(prefix.length + 1).split(" ").length > ind[2].reduce((m, k) => Math.max(m, k.split(" ").length), 0) + (suffix === "Sdn Bhd" ? 2 : 1) - 1 || rnd3() < 0.5;
  let name, tries = 0;
  do name = `${prefix} ${pick3(ind[2])} ${hadPlace || tries > 3 ? place + " " : ""}${suffix}`; while (names2.has(name) && ++tries < 20);
  if (names2.has(name)) name = `${prefix} ${pick3(ind[2])} ${place} ${pick3(["Industries", "Holdings", "Trading"])} ${suffix}`;
  names2.add(name);
  put(`UPDATE firms SET district = ${q(dist)}, name = ${q(name)}, msic_code = ${q(ind[1])} WHERE ssm_no = ${q(f.ssm)} AND (district IS NOT ${q(dist)} OR name IS NOT ${q(name)} OR msic_code IS NOT ${q(ind[1])});`);
  relocated++;
}
put("");

// KPI SMART program. Capaian KPI firma dan produktiviti dikira terus daripada data penyertaan supaya angka sentiasa konsisten.
const FIRMS = (c) => `(SELECT COUNT(*) FROM participations x JOIN programs p ON p.id = x.program_id WHERE p.code = ${q(c)} AND x.status <> 'tarik diri')`;
const PRODUP = (c, thr) => `(SELECT CASE WHEN COUNT(*) = 0 THEN NULL ELSE ROUND(100.0 * SUM(CASE WHEN x.post_value_added_rm * 1.0 / x.post_employees >= ${1 + thr} * x.base_value_added_rm / x.base_employees THEN 1 ELSE 0 END) / COUNT(*), 1) END
  FROM participations x JOIN programs p ON p.id = x.program_id WHERE p.code = ${q(c)} AND x.post_value_added_rm IS NOT NULL AND x.post_employees > 0 AND x.base_employees > 0 AND x.base_value_added_rm IS NOT NULL)`;
const addMonths = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
// [nama, unit, jenis, arah, asas, sasaran, tarikh, capaian, cara ukur]
const PK = {
  "PHC-PNG-2026-K1": [["Firma melaksanakan sekurang-kurangnya 3 cadangan pelan tindakan 90 hari", "%", "outcome", "naik", 0, 70, "2026-08-31", 74, "Lawatan susulan perunding pada hari ke-90"]],
  "PHC-PNG-2026-K2": [["Firma melaksanakan sekurang-kurangnya 3 cadangan pelan tindakan 90 hari", "%", "outcome", "naik", 0, 70, "2026-11-30", 66, "Lawatan susulan perunding pada hari ke-90"]],
  "LEAN-SPT-2026-K3": [["Purata pengurangan masa kitaran proses terpilih", "%", "outcome", "naik", 0, 15, "2026-12-15", 11.2, "Kajian masa sebelum dan selepas di lantai kilang"]],
  "DIGI-GT-2026": [["PMKS mengeluarkan e-Invois melalui pakej digital", "firma", "output", "naik", 0, 320, "2026-12-31", 248, "Log pengaktifan vendor POS dan e-Invois LHDN"]],
  "DIGI-SP-2026": [["Premis menerima tempahan dalam talian", "firma", "output", "naik", 0, 160, "2026-12-31", 121, "Log platform tempahan"]],
  "AUTO-BL-2026": [["Sel automasi pintar dipasang dan beroperasi", "sel", "output", "naik", 0, 45, "2027-03-31", 18, "Lawatan pengesahan pemasangan MIDA"],
    ["Purata pengurangan kadar kecacatan", "%", "outcome", "naik", 0, 30, "2027-09-30", null, "Kadar kecacatan sebelum dan 6 bulan selepas pemasangan"]],
  "TEKNIK-SEMI-2026": [["Pelatih juruteknik didaftarkan", "orang", "output", "naik", 0, 400, "2026-12-31", 352, "Pendaftaran pelatih PSDC"],
    ["Pelatih tamat diambil bekerja oleh syarikat E&E", "%", "outcome", "naik", 0, 85, "2027-05-31", null, "Surat tawaran kerja dalam 3 bulan selepas tamat"]],
  "AUDIT-TNG-KHTP": [["Penjimatan tenaga disahkan", "MWj/tahun", "outcome", "naik", 0, 12000, "2026-12-31", 7400, "Laporan pengukuran dan pengesahan (M&V) juruaudit bertauliah"],
    ["Kilang melaksanakan sekurang-kurangnya 2 langkah penjimatan", "%", "outcome", "naik", 0, 60, "2026-12-31", 48, "Lawatan susulan MGTC"]],
  "MEKA-PADI-KDH": [["Jentera tanam dan dron diserahkan", "unit", "output", "naik", 0, 250, "2027-05-14", 96, "Rekod penyerahan pembekal disahkan KPKM"],
    ["Tempoh kelulusan permohonan", "hari", "output", "turun", 45, 21, "2026-12-31", 26, "Sistem permohonan KPKM"],
    ["Kenaikan hasil padi sehektar", "%", "outcome", "naik", 0, 10, "2027-11-30", null, "Rekod hasil musim sebelum dan selepas mekanisasi"]],
  "HALAL-SEL-2026": [["Nilai jualan eksport dimeterai", "RM juta", "outcome", "naik", 0, 25, "2026-09-30", 27.4, "Pesanan pembelian disahkan MATRADE"],
    ["Firma memperoleh pesanan eksport pertama", "firma", "outcome", "naik", 0, 30, "2026-09-30", 34, "Pesanan pembelian dan dokumen kastam"]],
  "EKSPORT-ASEAN-PNG": [["Nilai jualan eksport dimeterai", "RM juta", "outcome", "naik", 0, 40, "2027-03-31", 11.8, "Pesanan pembelian disahkan MATRADE"],
    ["Firma lulus pensijilan halal negara destinasi", "firma", "output", "naik", 0, 50, "2027-03-31", 22, "Sijil halal BPJPH, Vietnam dan IDCP"]],
  "VENDOR-MNC-PNG": [["Firma tempatan disenaraikan sebagai pembekal syarikat multinasional", "firma", "outcome", "naik", 0, 40, "2027-03-31", 12, "Surat pendaftaran vendor syarikat multinasional"],
    ["Nilai kontrak pembekal tempatan", "RM juta", "outcome", "naik", 0, 60, "2027-03-31", 14.5, "Kontrak atau pesanan pembelian"]],
  "LEAN-PNG-2026": [["Purata kenaikan keberkesanan peralatan keseluruhan (OEE)", "mata %", "outcome", "naik", 0, 10, "2026-12-15", 8.4, "Pengukuran OEE sebelum dan selepas bimbingan"]],
  "AUTO-PNG-2027": [["Firma menerima geran automasi", "firma", "output", "naik", 0, 60, "2027-11-30", null, "Surat tawaran geran"],
    ["Purata kenaikan output seorang pekerja", "%", "outcome", "naik", 0, 20, "2028-05-31", null, "Output dan pekerja sebelum dan 6 bulan selepas automasi"]],
  "QE50-PBT-PNG": [["Kaunter diperakui QE5.0", "kaunter", "output", "naik", 0, 40, "2026-12-31", 31, "Sijil audit QE5.0"],
    ["Purata masa menunggu di kaunter", "minit", "outcome", "turun", 38, 15, "2026-12-31", 19, "Sistem giliran kaunter"],
    ["Skor kepuasan pelanggan kaunter", "%", "outcome", "naik", 71, 85, "2026-12-31", 82, "Kaji selidik pelanggan selepas urusan"]],
  "LEAN-PLS-2026": [["Purata pengurangan pembaziran bahan mentah", "%", "outcome", "naik", 0, 15, "2026-12-15", 9.5, "Rekod pembaziran sebelum dan selepas bimbingan"]],
  "PHC-NAS-PNG-2026": [["Firma melaksanakan cadangan utama laporan PHC", "%", "outcome", "naik", 0, 60, "2026-12-31", 52, "Lawatan susulan 90 hari"]],
  "GERAN-AI-KDH-2026": [["Nilai pelaburan automasi dan AI dijana", "RM juta", "outcome", "naik", 0, 24, "2026-12-31", 15.8, "Invois pembelian mesin dan perisian"]],
  "QUAL-LGK-2026": [["Purata skor amalan pengurusan berkualiti", "mata (100)", "outcome", "naik", 52, 70, "2026-12-31", 63, "Penilaian kendiri disahkan jurulatih MPC"]],
};
const linkSql = (node, kind) => `(SELECT id FROM kpis WHERE node_id = ${q(node)} ORDER BY ${kind === "outcome" ? "(kind = 'outcome') DESC," : ""} is_primary DESC, sort, id LIMIT 1)`;
let pkCount = 0;
for (const [node, code, , , , s, e, , tf, stt, section] of P) {
  const rows = [];
  if (section && tf) {
    rows.push([stt === "selesai" ? "Firma menamatkan program" : "Firma menyertai program", "firma", "output", "naik", 0, tf, e, stt === "dirancang" ? "NULL" : FIRMS(code), "Senarai peserta dalam sistem (satu firma satu SSM)"]);
    rows.push(["Firma peserta mencapai kenaikan nilai ditambah seorang pekerja sekurang-kurangnya 10%", "%", "outcome", "naik", 0, 60, addMonths(e, 6), PRODUP(code, 0.1), "Nilai ditambah dan pekerja 2025 berbanding selepas program, diisi dalam sistem"]);
  }
  for (const r of PK[code] || []) rows.push(r);
  rows.forEach(([name, unit, kind, dir, base, target, due, actual, measure], i) => {
    const act = actual == null ? "NULL" : typeof actual === "number" ? String(actual) : actual;
    put(`INSERT INTO program_kpis(program_id,name,unit,kind,direction,baseline,target,due,actual,actual_at,measure,link_kpi_id,sort,by_user,updated_at) SELECT p.id,${[name, unit, kind, dir].map(q).join(",")},${base},${target},${q(due)},${act},${actual == null ? "NULL" : "'2026-11-28T03:00:00.000Z'"},${q(measure)},${linkSql(node, kind)},${i},p.created_by,'2026-11-28T03:00:00.000Z' FROM programs p WHERE p.code = ${q(code)} AND NOT EXISTS (SELECT 1 FROM program_kpis k WHERE k.program_id = p.id AND k.name = ${q(name)});`);
    pkCount++;
  });
}
// Data firma yang realistik belum lengkap: tinjauan selepas program belum dijawab, dan penyata kewangan belum diterima.
put(`UPDATE participations SET post_value_added_rm = NULL, post_sales_rm = NULL, note = 'Tinjauan selepas program belum dijawab' WHERE id IN (SELECT x.id FROM participations x JOIN programs p ON p.id = x.program_id WHERE p.code = 'PHC-PNG-2026-K2' AND x.status = 'tamat' ORDER BY x.firm_id DESC LIMIT 7);`);
put(`UPDATE participations SET base_value_added_rm = NULL, note = 'Penyata kewangan 2025 belum diterima' WHERE id IN (SELECT x.id FROM participations x JOIN programs p ON p.id = x.program_id WHERE p.code = 'EKSPORT-ASEAN-PNG' AND x.status <> 'tarik diri' ORDER BY x.firm_id DESC LIMIT 6);`);
put(`UPDATE participations SET base_employees = NULL, note = 'Bilangan pekerja 2025 belum disahkan' WHERE id IN (SELECT x.id FROM participations x JOIN programs p ON p.id = x.program_id WHERE p.code = 'DIGI-GT-2026' AND x.status <> 'tarik diri' ORDER BY x.firm_id DESC LIMIT 11);`);
put("");
// Sejarah log audit demo, diterbitkan daripada aktiviti demo 60 hari terakhir.
put(`INSERT INTO audit(at,user_id,action,entity,entity_id,detail) SELECT m.at,m.by_user,'lapor bulanan','kpi',CAST(m.kpi_id AS TEXT),json_object('y',m.year,'m',m.month,'v',m.value) FROM monthly m WHERE m.at >= '2026-10-05' AND NOT EXISTS (SELECT 1 FROM audit a WHERE a.action = 'lapor bulanan' AND a.entity_id = CAST(m.kpi_id AS TEXT) AND a.at = m.at);`);
put(`INSERT INTO audit(at,user_id,action,entity,entity_id,detail) SELECT c.at,c.user_id,CASE WHEN c.parent_id IS NULL THEN 'ulasan' ELSE 'balas ulasan' END,'node',c.node_id,NULL FROM comments c WHERE NOT EXISTS (SELECT 1 FROM audit a WHERE a.entity_id = c.node_id AND a.at = c.at);`);
put(`INSERT INTO audit(at,user_id,action,entity,entity_id,detail) SELECT pk.actual_at,pk.by_user,'kemas kini capaian KPI program','program',p.code,json_object('kpi',pk.name,'to',pk.actual) FROM program_kpis pk JOIN programs p ON p.id = pk.program_id WHERE pk.actual_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM audit a WHERE a.entity_id = p.code AND a.at = pk.actual_at AND a.detail LIKE '%' || replace(pk.name, '%', '') || '%');`);
put(`INSERT INTO audit(at,user_id,action,entity,entity_id,detail) SELECT x.at,x.by_user,'kemas kini firma peserta','program',p.code,json_object('firma',COUNT(*)) FROM participations x JOIN programs p ON p.id = x.program_id GROUP BY p.id HAVING NOT EXISTS (SELECT 1 FROM audit a WHERE a.action = 'kemas kini firma peserta' AND a.entity_id = p.code);`);

// Pembetulan: firma bernama Cina bukan Bumiputera (untuk pangkalan data yang sudah dimuat).
put(`UPDATE firms SET bumiputera = 0 WHERE bumiputera = 1 AND (${CHN.map((c) => `name LIKE ${q(c + " %")}`).join(" OR ")});`);

// Pengurusan atasan (demo, rekaan): lihat semua, ringkasan eksekutif.
put(`INSERT OR IGNORE INTO users(email,name,org,is_admin,admin_region,created_at) VALUES ('pengurusan@demo.mpc.gov.my','Pengurusan Atasan (demo)','Pejabat Pengurusan Atasan',0,NULL,'2026-01-05T01:00:00.000Z');`);
put(`INSERT OR IGNORE INTO exec_viewers(user_id,title,at) SELECT id,'Pengurusan atasan','2026-01-05T01:00:00.000Z' FROM users WHERE email = 'pengurusan@demo.mpc.gov.my';`);

writeFileSync(join(ROOT, "pilot-data.sql"), L.join("\n") + "\n");
console.log(`pilot-data.sql: ${people.length} pegawai, ${S.length} inisiatif negeri, ${P.length} program, ${firms.length} firma, ${partCount} penyertaan, ${pkCount} KPI program, ${relocated} firma disusun ikut kawasan program, ${L.length} baris.`);
