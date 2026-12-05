// UJIAN TEMPATAN SAHAJA. Tidak dimuat naik ke Cloudflare (folder dev/ bukan sebahagian daripada public/).
// Menjalankan API sebenar (lib/api.js, lib/auth.js) dalam browser dengan SQLite (sql.js) sebagai ganti D1.
// Data disimpan dalam localStorage browser ini sahaja.

import { handleApi } from "/lib/api.js";
import { handleAuth } from "/lib/auth.js";

const CDN = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/";
const P = window.__MPB_DEMO ? "mpb-demo-v12" : "mpb-local-v12"; // v4: agensi, program, firma dan KPI MPB
const KEY = P + "-db", SKEY = P + "-session";
const realFetch = window.fetch.bind(window);
let SQL, sdb, env, timer;

// localStorage boleh tiada (tetingkap peribadi, pratonton); sesi disimpan dalam memori sebagai ganti.
const MEM = {};
const store = {
  get: (k) => { try { const v = localStorage.getItem(k); return v === null ? MEM[k] ?? null : v; } catch { return MEM[k] ?? null; } },
  set: (k, v) => { MEM[k] = v; try { localStorage.setItem(k, v); } catch {} },
  del: (k) => { delete MEM[k]; try { localStorage.removeItem(k); } catch {} },
};
const b64enc =(u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64dec = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const persistSoon = () => { clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(KEY, b64enc(sdb.export())); } catch {} }, 200); };
const loadScript = (src) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("Gagal memuat " + src)); document.head.appendChild(s); });

// Pengganti D1: prepare().bind().all()/first()/run()
class Stmt {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.sql, a.map((v) => (v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : v))); }
  async all() {
    const st = sdb.prepare(this.sql);
    try { st.bind(this.args); const rows = []; while (st.step()) rows.push(st.getAsObject()); return { results: rows, success: true }; }
    finally { st.free(); }
  }
  async first(col) { const r = (await this.all()).results[0]; return r ? (col ? r[col] : r) : null; }
  async run() {
    sdb.run(this.sql, this.args);
    const changes = sdb.getRowsModified();
    const id = sdb.exec("SELECT last_insert_rowid()")[0].values[0][0];
    persistSoon();
    return { success: true, meta: { last_row_id: id, changes } };
  }
}
const D1 = { prepare: (sql) => new Stmt(sql), batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };

async function freshDb() {
  sdb = new SQL.Database();
  // Versi demo satu fail menyertakan SQL dalam window.__MPB_SQL; ujian tempatan membacanya dari pelayan.
  const pre = window.__MPB_SQL;
  const [schema, seed, seedData, pilotData] = pre ? [pre.schema, pre.seed, pre.seedData, pre.pilotData] : await Promise.all(["/schema.sql", "/seed.sql", "/seed-data.sql", "/pilot-data.sql"].map((f) => realFetch(f).then((r) => r.text())));
  sdb.exec(schema);
  sdb.exec(seed);
  sdb.exec(seedData);
  sdb.exec(pilotData); // pegawai, inisiatif Johor, program, firma dan laporan (data demo)
  if (window.__MPB_DEMO) await demo();
  persistSoon();
}

// Hanya alamat relatif /api/... dan /auth/... dikendalikan di sini; yang lain ke rangkaian biasa.
async function localFetch(input, init = {}) {
  const raw = typeof input === "string" ? input : "";
  if (!/^\/(api|auth)\//.test(raw)) return realFetch(input, init);
  const h = new Headers(init.headers || {});
  const s = store.get(SKEY);
  if (s) h.set("Cookie", s);
  const req = { url: "http://localhost" + raw, method: (init.method || "GET").toUpperCase(), headers: h, json: async () => JSON.parse(init.body || "null") };
  const res = raw.startsWith("/api/") ? await handleApi(req, env) : await handleAuth(req, env);
  const ls = res.headers.get("X-Local-Session");
  if (ls !== null) { if (ls) store.set(SKEY, ls); else store.del(SKEY); }
  return res;
}

const q = (sql, args = []) => new Stmt(sql).bind(...args);

// Data contoh untuk mencuba aliran: Sekretariat, PM/APM sub-inisiatif, pengurus teras, viewer,
// satu sub-inisiatif lewat 1 bulan (1.1.2) dan satu lewat 2 bulan (1.1.3).
async function demo() {
  const now = new Date().toISOString();
  const users = [
    ["sekretariat@mpc.gov.my", "Sekretariat MPB", "MPC", 1],
    ["pm.teras1@mpc.gov.my", "Pengurus Teras 1", "MPC", 0], ["apm.teras1@mpc.gov.my", "Pembantu Teras 1", "MPC", 0],
    ["pm1@mpc.gov.my", "Aina (PM 1.1.1)", "MPC", 0], ["apm1@miti.gov.my", "Badrul (APM 1.1.1)", "MITI", 0],
    ["pm2@mpc.gov.my", "Chong (PM 1.1.2)", "MPC", 0], ["apm2@mida.gov.my", "Devi (APM 1.1.2)", "MIDA", 0],
    ["pm3@smecorp.gov.my", "Ehsan (PM 1.1.3)", "SME Corp", 0], ["apm3@mpc.gov.my", "Farah (APM 1.1.3)", "MPC", 0],
    ["viewer@ekonomi.gov.my", "Gopal (viewer)", "Kementerian Ekonomi", 0],
  ];
  for (const [e, n, o, a] of users) await q("INSERT OR IGNORE INTO users(email, name, org, is_admin, created_at) VALUES (?, ?, ?, ?, ?)", [e, n, o, a, now]).run();
  const uid = async (e) => (await q("SELECT id FROM users WHERE email = ?", [e]).first()).id;
  const appt = async (node, role, e) => {
    const has = await q("SELECT 1 FROM appointments WHERE node_id = ? AND role = ? AND end_at IS NULL", [node, role]).first();
    if (!has) await q("INSERT INTO appointments(node_id, role, user_id, start_at) VALUES (?, ?, ?, ?)", [node, role, await uid(e), now]).run();
  };
  await appt("1", "PM", "pm.teras1@mpc.gov.my"); await appt("1", "APM", "apm.teras1@mpc.gov.my");
  await appt("1.1.1", "PM", "pm1@mpc.gov.my"); await appt("1.1.1", "APM", "apm1@miti.gov.my");
  await appt("1.1.2", "PM", "pm2@mpc.gov.my"); await appt("1.1.2", "APM", "apm2@mida.gov.my");
  await appt("1.1.3", "PM", "pm3@smecorp.gov.my"); await appt("1.1.3", "APM", "apm3@mpc.gov.my");
  await q("INSERT OR IGNORE INTO viewers(node_id, user_id, at) VALUES ('1.1.1', ?, ?)", [await uid("viewer@ekonomi.gov.my"), now]).run();
  // Sub-inisiatif yang sudah dihantar, dengan laporan setakat bulan tertentu.
  const filled = async (node, submitted, months, unit, target) => {
    if (await q("SELECT 1 FROM details WHERE node_id = ?", [node]).first()) return;
    const ref = JSON.parse((await q("SELECT data FROM mpb_ref WHERE node_id = ?", [node]).first()).data);
    await q(`INSERT INTO details(node_id, kpi_text, hasil, kelas, unit, u30, u35, rm, k30, k35, pe30, pe35, atr, dd, just, nota, submitted_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [node, ref.kpi, ref.hasil, ref.kelas, ref.unit, ref.u30, ref.u35, ref.rm, ref.k30, ref.k35, ref.pe30, ref.pe35, ref.atr, ref.dd, ref.just, ref.nota, submitted, submitted]).run();
    // Guna KPI utama MPB yang sudah dimuatkan oleh seed-data.sql jika ada; jika tiada, cipta satu.
    let kid = (await q("SELECT id FROM kpis WHERE node_id = ? AND is_primary = 1", [node]).first() || {}).id;
    if (!kid) {
      kid = (await q("INSERT INTO kpis(node_id, name, unit, type, is_primary, sort, created_at) VALUES (?, ?, ?, 'kiraan', 1, 0, ?)", [node, "Bilangan " + unit + " terlibat", unit, submitted]).run()).meta.last_row_id;
      await q("INSERT INTO targets(kpi_id, year, target) VALUES (?, 2026, ?)", [kid, target]).run();
    }
    for (const [m, v] of months) await q("INSERT INTO monthly(kpi_id, year, month, value, at) VALUES (?, 2026, ?, ?, ?)", [kid, m, v, submitted]).run();
  };
  // Sasaran 2026 daripada seed-data.sql: 1.1.2 = 50 firma, 1.1.3 = 2,000 peserta.
  await filled("1.1.2", "2026-08-10T02:00:00Z", [[8, 6], [9, 8], [10, 7]], "firma", 50);
  await filled("1.1.3", "2026-07-10T02:00:00Z", [[7, 180], [8, 210]], "peserta", 2000);
  await johor(now, uid, appt);
}

// Perintis Johor: Sekretariat SRO, dua inisiatif Johor dan satu Melaka di bawah agenda nasional yang sama.
async function johor(now, uid, appt) {
  const users = [
    ["sro@mpc.gov.my", "Sekretariat SRO (Johor, Melaka)", "MPC Pejabat Wilayah Selatan", 1, "SRO"],
    ["pm.jhr@mpc.gov.my", "Hafiz (PM 2.4.JHR01)", "MPC Pejabat Wilayah Selatan", 0, null],
    ["apm.jhr@johor.gov.my", "Intan (APM 2.4.JHR01)", "UPEN Johor", 0, null],
    ["pm.jhr2@mpc.gov.my", "Jamal (PM 1.2.JHR01)", "MPC Pejabat Wilayah Selatan", 0, null],
    ["apm.jhr2@johor.gov.my", "Kavitha (APM 1.2.JHR01)", "UPEN Johor", 0, null],
  ];
  for (const [e, n, o, a, r] of users) await q("INSERT OR IGNORE INTO users(email, name, org, is_admin, admin_region, created_at) VALUES (?, ?, ?, ?, ?, ?)", [e, n, o, a, r, now]).run();
  const add = async (id, parent, state, name, lead) => {
    if (await q("SELECT 1 FROM nodes WHERE id = ?", [id]).first()) return false;
    const after = await q("SELECT MAX(sort) AS s FROM nodes WHERE id = ? OR id LIKE ?", [parent, parent + ".%"]).first();
    await q("UPDATE nodes SET sort = sort + 1 WHERE sort > ?", [after.s]).run();
    await q("INSERT INTO nodes(id, level, parent, name, sort, state, lead_agency) VALUES (?, 3, ?, ?, ?, ?, ?)", [id, parent, name, after.s + 1, state, lead]).run();
    return true;
  };
  const det = async (node, submitted, d, kpi, targets, months, kind) => {
    await q(`INSERT INTO details(node_id, kpi_text, hasil, kelas, unit, u30, u35, rm, k30, k35, pe30, pe35, atr, dd, just, submitted_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [node, d.kpi, d.hasil, d.kelas, d.unit, d.u30, d.u35, d.rm, d.k30, d.k35, d.pe30, d.pe35, d.atr, d.dd, d.just, submitted, submitted]).run();
    const k = await q("INSERT INTO kpis(node_id, name, unit, type, kind, is_primary, sort, created_at) VALUES (?, ?, ?, 'kiraan', ?, 1, 0, ?)", [node, kpi, d.unit, kind || "output", submitted]).run();
    for (const [y, t] of targets) await q("INSERT INTO targets(kpi_id, year, target) VALUES (?, ?, ?)", [k.meta.last_row_id, y, t]).run();
    for (const [m, v] of months) await q("INSERT INTO monthly(kpi_id, year, month, value, at) VALUES (?, 2026, ?, ?, ?)", [k.meta.last_row_id, m, v, submitted]).run();
    return k.meta.last_row_id;
  };

  if (await add("2.4.JHR01", "2.4", "JHR", "Program lean dan automasi untuk PMKS pembuatan Johor", "MPC Pejabat Wilayah Selatan")) {
    await appt("2.4.JHR01", "PM", "pm.jhr@mpc.gov.my"); await appt("2.4.JHR01", "APM", "apm.jhr@johor.gov.my");
    await det("2.4.JHR01", "2026-06-08T02:00:00Z", { kpi: "120 PMKS pembuatan di Johor melaksanakan lean dan automasi asas menjelang Dis 2026; 600 firma menjelang 2030",
      hasil: "Nilai ditambah sepekerja firma peserta meningkat 8% dalam 2 tahun", kelas: "va", unit: "firma", u30: 600, u35: 1100, rm: 2400000, k30: 0.06, k35: 0.08, pe30: 0.6, pe35: 0.65, atr: 0.5, dd: 0.8,
      just: "Purata nilai ditambah PMKS pembuatan Johor dan kesan program lean MPC 2022-2025." },
      "Bilangan PMKS pembuatan Johor melaksanakan lean", [[2026, 120], [2027, 150], [2028, 160], [2029, 170], [2030, 180]],
      [[6, 8], [7, 12], [8, 14], [9, 15], [10, 13]]);
    await q("INSERT INTO kpis(node_id, name, unit, type, kind, is_primary, sort, created_at) VALUES ('2.4.JHR01', 'Peningkatan nilai ditambah sepekerja firma peserta', '%', 'kadar', 'outcome', 0, 1, ?)", [now]).run();
  }
  if (await add("1.2.JHR01", "1.2", "JHR", "Pendigitalan PMKS perkhidmatan di Johor Bahru dan Iskandar Puteri", "MPC Pejabat Wilayah Selatan")) {
    await appt("1.2.JHR01", "PM", "pm.jhr2@mpc.gov.my"); await appt("1.2.JHR01", "APM", "apm.jhr2@johor.gov.my");
    await det("1.2.JHR01", "2026-11-20T02:00:00Z", { kpi: "300 PMKS perkhidmatan menggunakan sekurang-kurangnya dua alat digital teras menjelang 2027",
      hasil: "Masa urusan pelanggan berkurang dan jualan dalam talian meningkat", kelas: "na", unit: "firma", just: "Kesan RM belum boleh dianggarkan sebelum data asas dikumpul." },
      "Bilangan PMKS perkhidmatan menggunakan alat digital teras", [[2026, 50], [2027, 300]], []);
  }
  await demoFirms(now, uid);
  await add("1.1.MLK01", "1.1", "MLK", "Pemantapan pengurusan firma pelancongan dan hospitaliti Melaka", "MPC Pejabat Wilayah Selatan");
}

// Contoh program dan firma (nama rekaan, untuk demo sahaja) di bawah 2.4.JHR01 dan 1.1.2.
async function demoFirms(now, uid) {
  if (await q("SELECT 1 FROM programs LIMIT 1").first()) return;
  const by = await uid("pm.jhr@mpc.gov.my");
  await q("INSERT OR IGNORE INTO node_agencies(node_id, agency_code, role, confirmed) VALUES ('2.4.JHR01','MPC','peneraju',1),('2.4.JHR01','UPENJ','rakan',1),('2.4.JHR01','INVESTJOHOR','rakan',0)").run();
  const prog = async (node, code, name, ag, st, del, s, e, rm, tf, status, desc) =>
    (await q("INSERT INTO programs(node_id, code, name, agency_code, state, delivery, description, start_date, end_date, budget_rm, target_firms, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [node, code, name, ag, st, del, desc, s, e, rm, tf, status, by, now]).run()).meta.last_row_id;
  const p1 = await prog("2.4.JHR01", "LEAN-JHR-2026", "Lean dan automasi asas PMKS pembuatan Johor, kohort 1", "MPC", "JHR", "khidmat nasihat", "2026-03-01", "2026-12-15", 480000, 40, "aktif",
    "Diagnostik produktiviti, bengkel lean 5 hari dan bimbingan di kilang selama 6 bulan.");
  await prog("2.4.JHR01", "AUTO-JHR-2027", "Geran padanan automasi Johor 2027", "INVESTJOHOR", "JHR", "geran", "2027-02-01", "2027-11-30", 2000000, 60, "dirancang", "Geran padanan 50% untuk automasi stesen kerja.");
  await prog("1.1.2", "PHC-NAS-2026", "Productivity Health Check nasional 2026", "MPC", null, "diagnostik", "2026-01-15", "2026-12-31", 350000, 50, "aktif", "Penilaian kesihatan produktiviti firma dengan laporan cadangan.");
  // [ssm, nama, daerah, msic, kod, sektor, pekerja, jualan, bumi, asas(jualan, VA, pekerja), selepas(jualan, VA, pekerja) | null]
  const F = [
    ["202001023456", "Contoh Plastik Pasir Gudang Sdn Bhd", "Johor Bahru", "C", "22209", "pembuatan", 58, 9800000, 0, [9800000, 2650000, 58], [10900000, 3050000, 57]],
    ["201801014567", "Contoh Kejuruteraan Senai Sdn Bhd", "Kulai", "C", "25920", "pembuatan", 34, 5200000, 1, [5200000, 1480000, 34], [5650000, 1690000, 35]],
    ["201901027788", "Contoh Makanan Batu Pahat Sdn Bhd", "Batu Pahat", "C", "10799", "pembuatan", 22, 3100000, 1, [3100000, 720000, 22], [3350000, 805000, 21]],
    ["202101030011", "Contoh Perabot Muar Sdn Bhd", "Muar", "C", "31001", "pembuatan", 75, 12400000, 0, [12400000, 2980000, 75], [12100000, 2890000, 76]],
    ["201701009922", "Contoh Elektronik Tebrau Sdn Bhd", "Johor Bahru", "C", "26100", "pembuatan", 140, 38000000, 0, [38000000, 8900000, 140], null],
    ["202201041234", "Contoh Logam Segamat Enterprise", "Segamat", "C", "25110", "pembuatan", 9, 850000, 1, [850000, 230000, 9], null],
  ];
  for (const [ssm, name, dist, sec, code, grp, emp, sales, bumi, b, a] of F) {
    const size = sales <= 299999.99 || emp <= 4 ? "mikro" : (grp === "pembuatan" ? sales <= 14999999.99 || emp <= 74 : sales <= 2999999.99 || emp <= 29) ? "kecil" : (grp === "pembuatan" ? sales <= 50000000 || emp <= 200 : sales <= 20000000 || emp <= 75) ? "sederhana" : "besar";
    const fid = (await q("INSERT INTO firms(ssm_no, name, state, district, msic_section, msic_code, sector_group, size, employees, annual_sales_rm, bumiputera, created_by, created_at) VALUES (?,?,'JHR',?,?,?,?,?,?,?,?,?,?)",
      [ssm, name, dist, sec, code, grp, size, emp, sales, bumi, by, now]).run()).meta.last_row_id;
    await q("INSERT INTO participations(program_id, firm_id, joined_on, status, base_year, base_sales_rm, base_value_added_rm, base_employees, post_year, post_sales_rm, post_value_added_rm, post_employees, by_user, at) VALUES (?,?,?,?,2025,?,?,?,?,?,?,?,?,?)",
      [p1, fid, "2026-03-10", a ? "tamat" : "aktif", ...b, a ? 2026 : null, ...(a || [null, null, null]), by, now]).run();
  }
}

window.__MPB_LOCAL = {
  accounts: async () => (await q("SELECT u.email, u.name, u.is_admin, u.admin_region, (SELECT group_concat(a.role || ' ' || a.node_id, ', ') FROM appointments a WHERE a.user_id = u.id AND a.end_at IS NULL) AS roles FROM users u WHERE u.active = 1 ORDER BY u.is_admin DESC, u.email").all()).results,
  demo,
  reset: async () => { store.del(KEY); store.del(SKEY); await freshDb(); },
  sql: async (s, a) => (await q(s, a || []).all()).results,
  cron: async () => (await handleApi({ url: "http://localhost/api/cron", method: "POST", headers: new Headers({ "X-Cron-Key": "local-cron" }), json: async () => ({}) }, env)).json(),
};

window.__MPB_READY = (async () => {
  // Demo satu fail memuat sql-asm.js (tanpa WebAssembly) sendiri; ujian tempatan memuat sql-wasm.js di sini.
  if (!window.initSqlJs) await loadScript(CDN + "sql-wasm.js");
  SQL = await window.initSqlJs({ locateFile: (f) => CDN + f });
  const saved = store.get(KEY);
  if (saved) sdb = new SQL.Database(b64dec(saved));
  else await freshDb();
  const origin = location.origin && location.origin !== "null" ? location.origin : "https://pemantauan-mpb.pages.dev";
  env = { DB: D1, SESSION_SECRET: "local-only-secret-not-for-production-0123456789", DEV_LOGIN: "1", LOCAL_HARNESS: "1",
    ADMIN_EMAILS: "sekretariat@mpc.gov.my", APP_URL: origin, CRON_KEY: "local-cron" };
  window.fetch = localFetch;
})();
