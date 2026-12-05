// Sistem Pemantauan MPB: pengiraan dan kebenaran yang dikongsi oleh semua API.
// Tiada pergantungan luar; berjalan di Cloudflare Functions dan dalam browser (ujian tempatan).

export const nowIso = () => new Date().toISOString();
export const MONTHS = ["Jan", "Feb", "Mac", "Apr", "Mei", "Jun", "Jul", "Ogo", "Sep", "Okt", "Nov", "Dis"];
export const KELAS = { va: "Nilai ditambah", sv: "Penjimatan sumber", na: "Belum boleh dianggarkan" };
export const YEARS = [2026, 2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035];

// Tarikh hari ini di Malaysia (UTC+8).
export function myToday(ms = Date.now()) {
  const d = new Date(ms + 8 * 3600e3);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
}
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const dnum = (o) => o.y * 10000 + o.m * 100 + o.d;
export const dstr = (o) => `${o.y}-${String(o.m).padStart(2, "0")}-${String(o.d).padStart(2, "0")}`;
export const daysBetween = (a, b) => Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 864e5);
export const addMonth = (y, m, n = 1) => { const t = y * 12 + (m - 1) + n; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; };

// Laporan bulan (y, m) perlu dihantar sebelum hari ke-DL bulan berikutnya.
export function dueOf(y, m, DL) {
  const n = addMonth(y, m);
  return { y: n.y, m: n.m, d: Math.min(DL, daysIn(n.y, n.m)) };
}

// Bulan-bulan yang tarikh akhirnya sudah lepas (lewat bermula sehari selepas tarikh akhir).
export function dueMonths(start, today, DL) {
  const out = [];
  let { y, m } = start;
  for (let i = 0; i < 240; i++) {
    const due = dueOf(y, m, DL);
    if (dnum(due) >= dnum(today)) break;
    out.push({ y, m, due });
    ({ y, m } = addMonth(y, m));
  }
  return out;
}

// Tempoh laporan semasa: bulan yang perlu dilapor seterusnya dan tarikh akhirnya.
export function currentPeriod(today, DL) {
  const prev = addMonth(today.y, today.m, -1);
  const duePrev = dueOf(prev.y, prev.m, DL);
  if (dnum(today) <= dnum(duePrev)) return { y: prev.y, m: prev.m, due: duePrev };
  return { y: today.y, m: today.m, due: dueOf(today.y, today.m, DL) };
}

// Tahap lewat: 0 tepat masa, 1 terlepas satu bulan, 2 terlepas dua bulan atau lebih.
export function lateness(start, reported, today, DL) {
  const missing = dueMonths(start, today, DL).filter((x) => !reported.has(x.y + "-" + x.m));
  if (!missing.length) return { lv: 0, missing: [], days: 0 };
  return { lv: missing.length >= 2 ? 2 : 1, missing: missing.map((x) => ({ y: x.y, m: x.m })), days: daysBetween(missing[0].due, today) };
}

// Pencapaian setakat ini bagi satu tahun: kiraan dijumlahkan, kadar ambil bulan terkini.
export function ytd(type, rows) {
  if (!rows.length) return null;
  const s = rows.slice().sort((a, b) => a.month - b.month);
  return type === "kadar" ? s[s.length - 1].value : s.reduce((t, r) => t + r.value, 0);
}

// Peratus jangkaan setakat ini (linear): bulan yang tarikh akhirnya sudah lepas / 12.
export function expectedPct(year, today, DL) {
  const n = dueMonths({ y: year, m: 1 }, today, DL).filter((x) => x.y === year).length;
  return Math.round((n / 12) * 100);
}

// Unjuran RM setahun = unit x RM asas x kadar peningkatan x penerimaan efektif x atribusi x elak pertindihan.
export function calcRM(d, yy) {
  if (!d || !d.kelas || d.kelas === "na") return 0;
  const v = [d["u" + yy], d.rm, d["k" + yy], d["pe" + yy], d.atr, d.dd];
  if (v.some((x) => typeof x !== "number" || !isFinite(x))) return 0;
  return v.reduce((a, b) => a * b, 1);
}

// Capaian % berbanding sasaran. KPI "turun" (lebih rendah lebih baik, contoh hari atau % pekerja kurang mahir): sasaran / nilai.
export function pctOf(direction, value, target) {
  if (target == null || value == null || !target) return null;
  if (direction === "turun") return value > 0 ? Math.round((target / value) * 100) : 100;
  return Math.round((value / target) * 100);
}

// Saiz firma ikut definisi PKS SME Corp: saiz terkecil yang dipenuhi oleh jualan ATAU pekerja; selainnya "besar".
export function smeSize(sectorGroup, sales, employees) {
  const R = sectorGroup === "pembuatan"
    ? [["mikro", 299999.99, 4], ["kecil", 14999999.99, 74], ["sederhana", 50000000, 200]]
    : [["mikro", 299999.99, 4], ["kecil", 2999999.99, 29], ["sederhana", 20000000, 75]];
  const hasS = typeof sales === "number" && isFinite(sales), hasE = typeof employees === "number" && isFinite(employees);
  if (!hasS && !hasE) return null;
  for (const [size, maxS, maxE] of R) if ((hasS && sales <= maxS) || (hasE && employees <= maxE)) return size;
  return "besar";
}

// Perubahan produktiviti buruh (nilai ditambah per pekerja) sebelum dan selepas program, dalam %.
export function productivityChange(p) {
  const a = p.base_employees > 0 && p.base_value_added_rm != null ? p.base_value_added_rm / p.base_employees : null;
  const b = p.post_employees > 0 && p.post_value_added_rm != null ? p.post_value_added_rm / p.post_employees : null;
  return a && b != null ? Math.round(((b - a) / a) * 1000) / 10 : null;
}

export function statusOf(m) {
  if (!m.submitted) return ["Butiran belum diisi", "none"];
  if (m.target == null) return ["Sasaran tahun ini belum diisi", "warn"];
  if (m.pct == null) return m.expected === 0 ? ["Belum mula lapor", "none"] : ["Belum ada laporan", "bad"];
  if (m.pct >= m.expected) return ["Ikut jadual", "ok"];
  if (m.pct >= m.expected - 15) return ["Perlu perhatian", "warn"];
  return ["Ketinggalan sasaran", "bad"];
}

// ---------- kebenaran ----------
// covers('2.4', '2.4.3') => true: pelantikan di peringkat atas meliputi peringkat bawah.
// Inisiatif negeri berada di bawah agenda nasional (contoh 2.4.JHR01), jadi pengurus agenda nasional turut meliputinya.
export const covers = (a, id) => id === a || id.startsWith(a + ".");
export const levelOf = (id) => id.split(".").length;
export const stateOf = (id) => { const m = /^\d+\.\d+\.([A-Z]{3})\d+$/.exec(id); return m ? m[1] : null; };

// region: { code, states: ['JHR','MLK'] } bagi Sekretariat wilayah; null bagi pengguna lain.
// exec: pengurusan atasan (Menteri, KSU) yang nampak semua tetapi tidak mengubah apa-apa.
export function makePerm(user, appts, viewerOf, region = null, exec = null) {
  const admin = !!user.is_admin && !user.admin_region; // Sekretariat nasional
  const regionAdmin = !!user.is_admin && !!user.admin_region && !!region;
  const inRegion = (id) => regionAdmin && region.states.includes(stateOf(id));
  const mine = (id) => appts.filter((a) => a.node_id === id);
  return {
    admin,
    regionAdmin,
    region: regionAdmin ? region : null,
    appts,
    viewerOf,
    exec,
    // Sekretariat bagi item ini: nasional untuk semua, wilayah untuk inisiatif negeri di bawah pejabatnya.
    adminOf: (id) => admin || inRegion(id),
    // Nampak nod ini (termasuk sebagai bekas kepada nod di bawah skop).
    sees(id) {
      if (exec || admin || inRegion(id) || (regionAdmin && levelOf(id) < 3)) return true;
      return appts.some((a) => covers(a.node_id, id) || covers(id, a.node_id)) ||
        viewerOf.some((v) => covers(v, id) || covers(id, v));
    },
    // Nampak kandungan penuh sub-inisiatif ini.
    seesFull(id) {
      return !!exec || admin || inRegion(id) || appts.some((a) => covers(a.node_id, id)) || viewerOf.some((v) => covers(v, id));
    },
    editor: (id) => levelOf(id) === 3 && mine(id).length > 0,
    manager: (id) => appts.some((a) => levelOf(a.node_id) < 3 && covers(a.node_id, id)),
    viewerOnly(id) {
      return !admin && !inRegion(id) && !this.editor(id) && !this.manager(id) && (!!exec || viewerOf.some((v) => covers(v, id)));
    },
    roleLabel(id) {
      const m = mine(id)[0];
      if (m) return m.role;
      const up = appts.filter((a) => levelOf(a.node_id) < 3 && covers(a.node_id, id)).sort((a, b) => levelOf(b.node_id) - levelOf(a.node_id))[0];
      if (up) return levelOf(up.node_id) === 1 ? "Pengurus teras" : "Pengurus agenda";
      if (admin) return "Sekretariat";
      if (inRegion(id)) return "Sekretariat " + region.code;
      if (exec) return exec.title || "Pengurusan atasan";
      return "Viewer";
    },
  };
}

// ---------- muat data untuk dashboard ----------
export async function loadAll(db, year) {
  const [nodes, appts, details, kpis, targets, monthly] = await Promise.all([
    db.prepare("SELECT id, level, parent, name, mk, lb, state, lead_agency FROM nodes ORDER BY sort").all(),
    db.prepare("SELECT a.node_id, a.role, u.id AS uid, u.name, u.email, u.org FROM appointments a JOIN users u ON u.id = a.user_id WHERE a.end_at IS NULL").all(),
    db.prepare("SELECT * FROM details").all(),
    db.prepare("SELECT id, node_id, name, unit, type, kind, direction, is_primary, sort FROM kpis ORDER BY node_id, is_primary DESC, sort, id").all(),
    db.prepare("SELECT kpi_id, year, target FROM targets WHERE year = ?").bind(year).all(),
    db.prepare("SELECT kpi_id, year, month, value, at FROM monthly WHERE year >= ?").bind(year - 1).all(),
  ]);
  const by = (rows, key) => { const m = new Map(); for (const r of rows) { const k = r[key]; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  return {
    nodes: nodes.results,
    appts: by(appts.results, "node_id"),
    details: new Map(details.results.map((d) => [d.node_id, d])),
    kpis: by(kpis.results, "node_id"),
    targets: new Map(targets.results.map((t) => [t.kpi_id, t.target])),
    monthly: by(monthly.results, "kpi_id"),
  };
}

export function managersOf(data, id) {
  const rows = data.appts.get(id) || [];
  const pick = (r) => { const a = rows.find((x) => x.role === r); return a ? { id: a.uid, name: a.name, email: a.email, org: a.org } : null; };
  return { pm: pick("PM"), apm: pick("APM") };
}

export function metrics(data, id, today, DL) {
  const d = data.details.get(id);
  const ks = data.kpis.get(id) || [];
  const pk = ks.find((k) => k.is_primary) || ks[0] || null;
  const Y = today.y;
  const rows = pk ? data.monthly.get(pk.id) || [] : [];
  const yr = rows.filter((r) => r.year === Y);
  const v = pk ? ytd(pk.type, yr) : null;
  const target = pk ? data.targets.get(pk.id) ?? null : null;
  const pct = pk ? pctOf(pk.direction, v, target) : null;
  const submitted = !!(d && d.submitted_at);
  let late = { lv: 0, missing: [], days: 0 };
  if (submitted) {
    const s = myToday(Date.parse(d.submitted_at));
    late = lateness({ y: s.y, m: s.m }, new Set(rows.map((r) => r.year + "-" + r.month)), today, DL);
  }
  // Sudahkah KPI utama dilapor bagi tempoh laporan semasa? Digunakan oleh "Kemas kini saya".
  const cp = currentPeriod(today, DL);
  const curRow = rows.find((r) => r.year === cp.y && r.month === cp.m), curRep = !!curRow;
  const lastAt = rows.reduce((a, r) => (!a || r.at > a ? r.at : a), null);
  const m = { submitted, kpi: pk ? { id: pk.id, name: pk.name, unit: pk.unit, type: pk.type, direction: pk.direction } : null, ytd: v, target, pct,
    expected: expectedPct(Y, today, DL), late, lastAt, curRep, curVal: curRow ? curRow.value : null, cp: { y: cp.y, m: cp.m }, kelas: d ? d.kelas : null,
    va30: d && d.kelas === "va" ? calcRM(d, "30") : 0, va35: d && d.kelas === "va" ? calcRM(d, "35") : 0,
    sv30: d && d.kelas === "sv" ? calcRM(d, "30") : 0, sv35: d && d.kelas === "sv" ? calcRM(d, "35") : 0 };
  m.status = statusOf(m);
  return m;
}

export const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);