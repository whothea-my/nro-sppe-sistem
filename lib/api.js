// Sistem Pemantauan MPC: API data (/api/...).
// Setiap permintaan disemak: sesi log masuk, pengepala CSRF untuk tulisan, dan kebenaran ikut pelantikan.

import { nowIso, MONTHS, KELAS, YEARS, myToday, dstr, currentPeriod, levelOf, covers, stateOf, makePerm, loadAll, managersOf, metrics, smeSize, productivityChange, ytd, pctOf, expectedPct } from "./core.js";
import { getSessionUser } from "./auth.js";
import { GEO } from "./geo.js";
import { sendMail, mailReady, sign_off } from "./mail.js";
import { hantarNasional, statusNasional, buildRingkasan } from "./nasional.js";

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MS_STATUS = ["Belum mula", "Dalam pelaksanaan", "Selesai", "Tertangguh"];
const TEXT_COLS = ["kpi_text", "hasil", "kelas", "unit", "just", "nota"];
const NUM_COLS = ["u30", "u35", "rm", "k30", "k35", "pe30", "pe35", "atr", "dd"];
const DCOLS = [...TEXT_COLS, ...NUM_COLS];
const DETAILS_SQL = `INSERT INTO details(node_id, ${DCOLS.join(", ")}, submitted_at, updated_at, updated_by)
  VALUES (?, ${DCOLS.map(() => "?").join(", ")}, ?, ?, ?)
  ON CONFLICT(node_id) DO UPDATE SET ${DCOLS.map((c) => `${c} = excluded.${c}`).join(", ")},
  submitted_at = excluded.submitted_at, updated_at = excluded.updated_at, updated_by = excluded.updated_by`;

const str = (v, max = 2000) => (v == null ? "" : String(v).trim().slice(0, max));
const numOrNull = (v) => { if (v === "" || v == null) return null; const n = Number(v); if (!isFinite(n)) fail(400, "Nombor tidak sah: " + v); return n; };

// ---------- pintu masuk ----------
export async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, "") || "/";
  const method = request.method;
  const db = env.DB;
  try {
    if (!db) fail(503, "Pangkalan data (DB) belum diikat.");
    if (path === "/cron" && method === "POST") {
      if (!env.CRON_KEY || request.headers.get("X-Cron-Key") !== env.CRON_KEY) fail(403, "Kunci cron tidak sah.");
      const a = await runReminders(env, db, url, { byUser: null, dryRun: false });
      const b = await runMsReminders(env, db, url, { byUser: null, dryRun: false });
      const c = await runDigest(env, db, url, {});
      // Ringkasan wilayah ke Halatuju 2035 (dilangkau jika belum disetup). Ralat di sini tidak menggagalkan cron.
      const d = await hantarNasional(env, db, (await getSettings(db)).deadline_day).catch((e) => ({ ok: false, error: String(e.message || e) }));
      return json({ ...a, milestones: b, digest: c, nasional: d });
    }
    const user = await getSessionUser(request, env, db);
    if (!user) return json({ error: "Sila log masuk.", login: true }, 401);
    if (method !== "GET" && request.headers.get("X-Requested-With") !== "mpb") fail(403, "Permintaan ditolak (CSRF).");
    const ctx = await context(db, env, user, url);
    for (const [m, re, fn] of ROUTES) {
      if (m !== method) continue;
      const mm = path.match(re);
      if (!mm) continue;
      let body = {};
      if (method === "POST" || method === "PUT") {
        try { body = await request.json(); } catch { fail(400, "Data JSON tidak sah."); }
        if (!body || typeof body !== "object") fail(400, "Data JSON tidak sah.");
      }
      const out = await fn(ctx, mm.slice(1).map(decodeURIComponent), body);
      return out instanceof Response ? out : json(out);
    }
    return json({ error: "Tidak dijumpai." }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Ralat pelayan: " + (e.message || e) }, 500);
  }
}

async function getSettings(db) {
  const r = await db.prepare("SELECT key, value FROM settings").all();
  const s = Object.fromEntries(r.results.map((x) => [x.key, x.value]));
  return { deadline_day: Math.min(28, Math.max(1, Number(s.deadline_day) || 5)), mpc_domain: (s.mpc_domain || "mpc.gov.my").toLowerCase() };
}

async function context(db, env, user, url) {
  const [appts, views, settings, ex] = await Promise.all([
    db.prepare("SELECT node_id, role FROM appointments WHERE user_id = ? AND end_at IS NULL").bind(user.id).all(),
    db.prepare("SELECT node_id FROM viewers WHERE user_id = ?").bind(user.id).all(),
    getSettings(db),
    db.prepare("SELECT title FROM exec_viewers WHERE user_id = ?").bind(user.id).first(),
  ]);
  let region = null;
  if (user.is_admin && user.admin_region) {
    const st = await db.prepare("SELECT code FROM states WHERE region = ?").bind(user.admin_region).all();
    region = { code: user.admin_region, states: st.results.map((x) => x.code) };
  }
  const perm = makePerm(user, appts.results, views.results.map((v) => v.node_id), region, ex);
  return { db, env, user, url, perm, settings, DL: settings.deadline_day, today: myToday(), appUrl: (env.APP_URL || url.origin).replace(/\/$/, "") };
}

// Medan yang berubah sahaja, { medan: [lama, baharu] }, supaya log audit menunjukkan nilai sebelum dan selepas.
function changes(before, after, keys) {
  const c = {}, norm = (v) => (v === "" || v === undefined ? null : v);
  for (const k of keys) { const a = norm(before[k]), b = norm(after[k]); if (String(a) !== String(b)) c[k] = [a, b]; }
  return Object.keys(c).length ? c : null;
}

async function audit(ctx, action, entity, id, detail) {
  await ctx.db.prepare("INSERT INTO audit(at, user_id, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(nowIso(), ctx.user ? ctx.user.id : null, action, entity, id == null ? null : String(id), detail == null ? null : JSON.stringify(detail)).run();
}

async function getNode(ctx, id) {
  const n = await ctx.db.prepare("SELECT id, level, parent, name, mk, lb, sort, state, lead_agency FROM nodes WHERE id = ?").bind(id).first();
  if (!n) fail(404, "Item tidak dijumpai.");
  return n;
}
const needAdmin = (ctx) => { if (!ctx.perm.admin) fail(403, "Hanya Sekretariat nasional."); };
const needAnyAdmin = (ctx) => { if (!ctx.perm.admin && !ctx.perm.regionAdmin) fail(403, "Hanya Sekretariat."); };
const needAdminOf = (ctx, id) => { if (!ctx.perm.adminOf(id)) fail(403, "Hanya Sekretariat bagi item ini."); };
// Negeri (untuk tag dan skop inisiatif negeri).
async function scopeData(db) {
  const s = await db.prepare("SELECT code, name, region FROM states ORDER BY sort, code").all();
  return { states: s.results };
}
async function needEditor(ctx, nodeId) {
  if (!ctx.perm.editor(nodeId)) fail(403, "Hanya PM/APM sub-inisiatif ini boleh mengemas kini.");
}
async function kpiOf(ctx, kpiId) {
  const k = await ctx.db.prepare("SELECT * FROM kpis WHERE id = ?").bind(Number(kpiId)).first();
  if (!k) fail(404, "KPI tidak dijumpai.");
  return k;
}

// Pengguna sedia ada ikut e-mel, atau cipta baharu (jemputan).
async function ensureUser(ctx, email, name, org) {
  email = str(email, 200).toLowerCase();
  if (!EMAIL_RE.test(email)) fail(400, "E-mel tidak sah: " + email);
  let u = await ctx.db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  if (u) {
    if (!u.active) await ctx.db.prepare("UPDATE users SET active = 1 WHERE id = ?").bind(u.id).run();
    if ((!u.name && name) || (!u.org && org)) await ctx.db.prepare("UPDATE users SET name = CASE WHEN name = '' THEN ? ELSE name END, org = CASE WHEN org = '' THEN ? ELSE org END WHERE id = ?").bind(str(name, 200), str(org, 200), u.id).run();
    return { ...u, isNew: false };
  }
  await ctx.db.prepare("INSERT INTO users(email, name, org, is_admin, created_at) VALUES (?, ?, ?, 0, ?)").bind(email, str(name, 200), str(org, 200), nowIso()).run();
  u = await ctx.db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  await audit(ctx, "jemput", "user", u.id, { email });
  return { ...u, isNew: true };
}

async function ancestorsOf(db, id) {
  const parts = id.split(".");
  const ids = parts.map((_, i) => parts.slice(0, i + 1).join("."));
  const r = await db.prepare(`SELECT id, level, name FROM nodes WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  return ids.map((x) => r.results.find((n) => n.id === x)).filter(Boolean);
}

// PM/APM peringkat teras dan agenda di atas sub-inisiatif ini.
async function upperManagers(db, id) {
  const parts = id.split(".");
  const ids = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("."));
  if (!ids.length) return [];
  const r = await db.prepare(`SELECT a.node_id, a.role, u.id AS uid, u.email, u.name FROM appointments a JOIN users u ON u.id = a.user_id
    WHERE a.end_at IS NULL AND u.active = 1 AND a.node_id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  return r.results;
}
async function subManagers(db, id) {
  const r = await db.prepare("SELECT a.role, u.id AS uid, u.email, u.name FROM appointments a JOIN users u ON u.id = a.user_id WHERE a.end_at IS NULL AND u.active = 1 AND a.node_id = ?").bind(id).all();
  return r.results;
}

// ---------- pengguna & pokok ----------
async function me(ctx) {
  const r = await ctx.db.prepare("SELECT a.node_id, a.role, n.name, n.level FROM appointments a JOIN nodes n ON n.id = a.node_id WHERE a.user_id = ? AND a.end_at IS NULL ORDER BY n.sort").bind(ctx.user.id).all();
  const u = ctx.user;
  return {
    user: { id: u.id, email: u.email, name: u.name, org: u.org, is_admin: !!u.is_admin, admin_region: u.admin_region || null, national: ctx.perm.admin, regionAdmin: ctx.perm.regionAdmin, exec: ctx.perm.exec ? ctx.perm.exec.title || "Pengurusan atasan" : null, mgmt: isMgmt(ctx.perm), canRemind: canRemindAny(ctx.perm) },
    roles: r.results, viewerOf: ctx.perm.viewerOf, settings: ctx.settings, today: dstr(ctx.today),
    period: currentPeriod(ctx.today, ctx.DL), months: MONTHS, kelas: KELAS, years: YEARS, mailReady: mailReady(ctx.env),
  };
}

async function tree(ctx) {
  const data = await loadAll(ctx.db, ctx.today.y);
  const out = [];
  for (const n of data.nodes) {
    if (!ctx.perm.sees(n.id)) continue;
    const full = ctx.perm.seesFull(n.id);
    const row = { id: n.id, level: n.level, parent: n.parent, name: n.name, mk: n.mk, lb: n.lb, full, state: n.state, lead: n.lead_agency };
    const mg = managersOf(data, n.id);
    if (full || n.level < 3) { row.pm = mg.pm; row.apm = mg.apm; }
    if (n.level === 3 && full) {
      row.m = metrics(data, n.id, ctx.today, ctx.DL);
      row.role = ctx.perm.roleLabel(n.id);
      row.kpiCount = (data.kpis.get(n.id) || []).length;
    }
    out.push(row);
  }
  return { year: ctx.today.y, nodes: out, ...(await scopeData(ctx.db)) };
}

async function nodeDetail(ctx, [id]) {
  const n = await getNode(ctx, id);
  if (!ctx.perm.seesFull(id)) fail(403, "Anda tiada akses kepada item ini.");
  const db = ctx.db;
  const p = ctx.perm;
  const out = { node: n, path: await ancestorsOf(db, id), can: { admin: p.admin, adminOf: p.adminOf(id), editor: p.editor(id), manager: p.manager(id), viewerOnly: p.viewerOnly(id), role: p.roleLabel(id) } };
  const data = await loadAll(db, ctx.today.y);
  const mg = managersOf(data, id);
  out.pm = mg.pm; out.apm = mg.apm;
  if (n.level < 3) {
    out.children = data.nodes.filter((c) => c.parent === id && p.sees(c.id)).map((c) => ({ id: c.id, name: c.name, level: c.level }));
    return out;
  }
  out.metrics = metrics(data, id, ctx.today, ctx.DL);
  out.details = data.details.get(id) || null;
  const kpis = (await db.prepare("SELECT * FROM kpis WHERE node_id = ? ORDER BY is_primary DESC, sort, id").bind(id).all()).results;
  if (kpis.length) {
    const ids = kpis.map((k) => k.id), q = ids.map(() => "?").join(",");
    const [t, mo] = await Promise.all([
      db.prepare(`SELECT kpi_id, year, target FROM targets WHERE kpi_id IN (${q})`).bind(...ids).all(),
      db.prepare(`SELECT m.kpi_id, m.year, m.month, m.value, m.note, m.at, u.name AS by_name FROM monthly m LEFT JOIN users u ON u.id = m.by_user WHERE m.kpi_id IN (${q}) ORDER BY m.year, m.month`).bind(...ids).all(),
    ]);
    for (const k of kpis) {
      k.targets = Object.fromEntries(t.results.filter((x) => x.kpi_id === k.id).map((x) => [x.year, x.target]));
      k.monthly = mo.results.filter((x) => x.kpi_id === k.id);
    }
    // KPI program yang dipautkan kepada setiap KPI sub-inisiatif: semakan silang antara laporan bulanan dan program.
    const lk = (await db.prepare(`SELECT pk.link_kpi_id AS id, COUNT(*) AS n, SUM(pk.actual) AS actual, SUM(pk.target) AS target, COUNT(DISTINCT pk.program_id) AS progs FROM program_kpis pk WHERE pk.link_kpi_id IN (${q}) GROUP BY pk.link_kpi_id`).bind(...ids).all()).results;
    for (const k of kpis) k.prog = lk.find((x) => x.id === k.id) || null;
  }
  out.kpis = kpis;
  out.agencies = (await db.prepare("SELECT na.role, na.confirmed, a.code, a.name, a.short, a.website FROM node_agencies na JOIN agencies a ON a.code = na.agency_code WHERE na.node_id = ? ORDER BY na.role DESC, a.sort").bind(id).all()).results;
  out.programs = await programsOf(db, id);
  out.milestones = (await db.prepare("SELECT * FROM milestones WHERE node_id = ? ORDER BY sort, due, id").bind(id).all()).results;
  if (!p.viewerOnly(id)) {
    out.comments = (await db.prepare("SELECT c.id, c.parent_id, c.user_id, c.role_label, c.body, c.at, u.name, u.email FROM comments c JOIN users u ON u.id = c.user_id WHERE c.node_id = ? ORDER BY c.at, c.id").bind(id).all()).results;
    out.viewers = (await db.prepare("SELECT v.user_id, u.email, u.name, u.org, v.at FROM viewers v JOIN users u ON u.id = v.user_id WHERE v.node_id = ? ORDER BY v.at").bind(id).all()).results;
    out.reminders = (await db.prepare("SELECT kind, target, period, at FROM reminders WHERE node_id = ? ORDER BY at DESC LIMIT 20").bind(id).all()).results;
  }
  if (p.adminOf(id)) {
    out.history = (await db.prepare("SELECT a.role, a.start_at, a.end_at, u.name, u.email FROM appointments a JOIN users u ON u.id = a.user_id WHERE a.node_id = ? ORDER BY a.start_at DESC").bind(id).all()).results;
  }
  return out;
}

async function nodeMpb(ctx, [id]) {
  await getNode(ctx, id);
  if (!ctx.perm.sees(id)) fail(403, "Anda tiada akses kepada item ini.");
  const r = await ctx.db.prepare("SELECT data FROM mpb_ref WHERE node_id = ?").bind(id).first();
  return { node_id: id, data: r ? JSON.parse(r.data) : null };
}

// ---------- butiran sub-inisiatif ----------
async function putDetails(ctx, [id], b) {
  const n = await getNode(ctx, id);
  if (n.level !== 3) fail(400, "Butiran hanya untuk sub-inisiatif.");
  await needEditor(ctx, id);
  const cur = await ctx.db.prepare("SELECT * FROM details WHERE node_id = ?").bind(id).first();
  const v = {};
  for (const c of TEXT_COLS) v[c] = str(b[c], c === "just" || c === "nota" ? 4000 : 1000);
  for (const c of NUM_COLS) v[c] = numOrNull(b[c]);
  if (v.kelas && !KELAS[v.kelas]) fail(400, "Kelas impak tidak sah.");
  for (const c of ["pe30", "pe35", "atr", "dd"]) if (v[c] != null && (v[c] < 0 || v[c] > 1)) fail(400, `Nilai ${c} mesti antara 0 dan 1 (0% hingga 100%).`);
  for (const c of ["u30", "u35", "rm", "k30", "k35"]) if (v[c] != null && v[c] < 0) fail(400, `Nilai ${c} tidak boleh negatif.`);
  let submitted = cur ? cur.submitted_at : null;
  if (b.submit || submitted) {
    const miss = [];
    if (!v.kpi_text) miss.push("KPI SMART");
    if (!v.hasil) miss.push("hasil yang dijangka");
    if (!v.kelas) miss.push("kelas impak");
    if (v.kelas === "va" || v.kelas === "sv") for (const c of NUM_COLS) if (v[c] == null) miss.push(c);
    const kc = await ctx.db.prepare("SELECT COUNT(*) AS n FROM kpis WHERE node_id = ?").bind(id).first();
    if (!kc.n) miss.push("sekurang-kurangnya satu KPI");
    if (miss.length) fail(400, "Belum lengkap: " + miss.join(", ") + ".");
    if (!submitted) submitted = nowIso();
  }
  await ctx.db.prepare(DETAILS_SQL).bind(id, ...DCOLS.map((c) => v[c] === "" ? null : v[c]), submitted, nowIso(), ctx.user.id).run();
  await audit(ctx, cur && cur.submitted_at ? "kemas kini butiran" : b.submit ? "hantar butiran" : "simpan draf butiran", "node", id, null);
  return { ok: true, submitted_at: submitted };
}

// ---------- KPI ----------
function kpiFields(b) {
  const f = { name: str(b.name, 300), unit: str(b.unit, 60), type: b.type === "kadar" ? "kadar" : "kiraan",
    baseline: numOrNull(b.baseline), baseline_year: numOrNull(b.baseline_year), source: str(b.source, 300),
    kind: b.kind === "outcome" ? "outcome" : "output", direction: b.direction === "turun" ? "turun" : "naik" };
  if (!f.name) fail(400, "Nama KPI diperlukan.");
  if (f.baseline_year != null && (f.baseline_year < 2000 || f.baseline_year > 2035)) fail(400, "Tahun asas tidak sah.");
  return f;
}

async function addKpi(ctx, [id], b) {
  const n = await getNode(ctx, id);
  if (n.level !== 3) fail(400, "KPI hanya untuk sub-inisiatif.");
  await needEditor(ctx, id);
  const f = kpiFields(b);
  const cnt = (await ctx.db.prepare("SELECT COUNT(*) AS n FROM kpis WHERE node_id = ?").bind(id).first()).n;
  if (cnt >= 5) fail(400, "Maksimum 5 KPI bagi setiap sub-inisiatif.");
  const primary = cnt === 0 || !!b.is_primary;
  if (primary) await ctx.db.prepare("UPDATE kpis SET is_primary = 0 WHERE node_id = ?").bind(id).run();
  const r = await ctx.db.prepare("INSERT INTO kpis(node_id, name, unit, type, kind, direction, baseline, baseline_year, source, is_primary, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, f.name, f.unit, f.type, f.kind, f.direction, f.baseline, f.baseline_year, f.source, primary ? 1 : 0, cnt, nowIso()).run();
  const kid = r.meta && r.meta.last_row_id;
  await audit(ctx, "tambah KPI", "kpi", kid, { node: id, name: f.name });
  return { ok: true, id: kid };
}

async function putKpi(ctx, [kid], b) {
  const k = await kpiOf(ctx, kid);
  await needEditor(ctx, k.node_id);
  const f = kpiFields(b);
  if (f.type !== k.type) {
    const has = await ctx.db.prepare("SELECT COUNT(*) AS n FROM monthly WHERE kpi_id = ?").bind(k.id).first();
    if (has.n) fail(400, "Jenis KPI tidak boleh ditukar selepas ada laporan bulanan.");
  }
  if (b.is_primary) await ctx.db.prepare("UPDATE kpis SET is_primary = 0 WHERE node_id = ?").bind(k.node_id).run();
  await ctx.db.prepare("UPDATE kpis SET name = ?, unit = ?, type = ?, kind = ?, direction = ?, baseline = ?, baseline_year = ?, source = ?, is_primary = ? WHERE id = ?")
    .bind(f.name, f.unit, f.type, f.kind, f.direction, f.baseline, f.baseline_year, f.source, b.is_primary || k.is_primary ? 1 : 0, k.id).run();
  await audit(ctx, "kemas kini KPI", "kpi", k.id, { name: f.name, primary: !!b.is_primary, chg: changes(k, f, ["name", "unit", "type", "kind", "direction", "baseline", "baseline_year", "source"]) });
  return { ok: true };
}

async function delKpi(ctx, [kid]) {
  const k = await kpiOf(ctx, kid);
  await needEditor(ctx, k.node_id);
  const has = await ctx.db.prepare("SELECT COUNT(*) AS n FROM monthly WHERE kpi_id = ?").bind(k.id).first();
  if (has.n) fail(400, "KPI ini sudah ada laporan bulanan dan tidak boleh dipadam.");
  const d = await ctx.db.prepare("SELECT submitted_at FROM details WHERE node_id = ?").bind(k.node_id).first();
  const cnt = (await ctx.db.prepare("SELECT COUNT(*) AS n FROM kpis WHERE node_id = ?").bind(k.node_id).first()).n;
  if (d && d.submitted_at && cnt <= 1) fail(400, "Sub-inisiatif yang telah dihantar mesti ada sekurang-kurangnya satu KPI.");
  await ctx.db.prepare("DELETE FROM targets WHERE kpi_id = ?").bind(k.id).run();
  await ctx.db.prepare("DELETE FROM kpis WHERE id = ?").bind(k.id).run();
  if (k.is_primary) {
    const nx = await ctx.db.prepare("SELECT id FROM kpis WHERE node_id = ? ORDER BY sort, id LIMIT 1").bind(k.node_id).first();
    if (nx) await ctx.db.prepare("UPDATE kpis SET is_primary = 1 WHERE id = ?").bind(nx.id).run();
  }
  await audit(ctx, "padam KPI", "kpi", k.id, { name: k.name });
  return { ok: true };
}

async function putTargets(ctx, [kid], b) {
  const k = await kpiOf(ctx, kid);
  await needEditor(ctx, k.node_id);
  const t = b.targets || {};
  const before = Object.fromEntries((await ctx.db.prepare("SELECT year, target FROM targets WHERE kpi_id = ?").bind(k.id).all()).results.map((r) => [r.year, r.target]));
  for (const [ys, val] of Object.entries(t)) {
    const y = Number(ys);
    if (!YEARS.includes(y)) fail(400, "Tahun tidak sah: " + ys);
    const v = numOrNull(val);
    if (v == null) await ctx.db.prepare("DELETE FROM targets WHERE kpi_id = ? AND year = ?").bind(k.id, y).run();
    else {
      if (v <= 0) fail(400, `Sasaran ${y} mesti lebih besar daripada 0.`);
      await ctx.db.prepare("INSERT INTO targets(kpi_id, year, target) VALUES (?, ?, ?) ON CONFLICT(kpi_id, year) DO UPDATE SET target = excluded.target").bind(k.id, y, v).run();
    }
  }
  const after = Object.fromEntries(Object.entries(t).map(([y, v]) => [y, numOrNull(v)]));
  const chg = changes(before, after, Object.keys(after));
  if (chg) await audit(ctx, "kemas kini sasaran", "kpi", k.id, { name: k.name, chg });
  return { ok: true };
}

async function putMonthly(ctx, [kid], b) {
  const k = await kpiOf(ctx, kid);
  await needEditor(ctx, k.node_id);
  const d = await ctx.db.prepare("SELECT submitted_at FROM details WHERE node_id = ?").bind(k.node_id).first();
  if (!d || !d.submitted_at) fail(400, "Hantar butiran sub-inisiatif dahulu sebelum melapor kemajuan bulanan.");
  const y = Number(b.year), m = Number(b.month);
  if (!YEARS.includes(y) || !(m >= 1 && m <= 12)) fail(400, "Bulan atau tahun tidak sah.");
  if (y * 12 + m > ctx.today.y * 12 + ctx.today.m) fail(400, "Tidak boleh melapor untuk bulan akan datang.");
  const v = numOrNull(b.value);
  const old = await ctx.db.prepare("SELECT value FROM monthly WHERE kpi_id = ? AND year = ? AND month = ?").bind(k.id, y, m).first();
  if (v == null) {
    if (!old) return { ok: true };
    await ctx.db.prepare("DELETE FROM monthly WHERE kpi_id = ? AND year = ? AND month = ?").bind(k.id, y, m).run();
    await audit(ctx, "padam laporan bulanan", "kpi", k.id, { y, m, from: old.value });
    return { ok: true };
  }
  if (v < 0) fail(400, "Nilai tidak boleh negatif.");
  await ctx.db.prepare(`INSERT INTO monthly(kpi_id, year, month, value, note, by_user, at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(kpi_id, year, month) DO UPDATE SET value = excluded.value, note = excluded.note, by_user = excluded.by_user, at = excluded.at`)
    .bind(k.id, y, m, v, str(b.note, 1000) || null, ctx.user.id, nowIso()).run();
  await audit(ctx, old ? "betulkan laporan bulanan" : "lapor bulanan", "kpi", k.id, { y, m, v, from: old ? old.value : null });
  return { ok: true };
}

// Hantar update satu bulan bagi semua KPI sub-inisiatif sekali gus.
async function putMonthlyAll(ctx, [id], b) {
  await needEditor(ctx, id);
  const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
  if (!items.length) fail(400, "Tiada nilai untuk dihantar.");
  const own = new Set((await ctx.db.prepare("SELECT id FROM kpis WHERE node_id = ?").bind(id).all()).results.map((k) => k.id));
  let n = 0;
  for (const it of items) {
    if (!own.has(Number(it.kpi_id))) fail(400, "KPI bukan milik sub-inisiatif ini.");
    await putMonthly(ctx, [Number(it.kpi_id)], { year: b.year, month: b.month, value: it.value, note: it.note });
    n++;
  }
  return { ok: true, saved: n };
}

// ---------- pencapaian (milestones) ----------
function msFields(b) {
  const f = { name: str(b.name, 300), due: str(b.due, 10) || null, status: MS_STATUS.includes(b.status) ? b.status : "Belum mula" };
  if (!f.name) fail(400, "Nama pencapaian diperlukan.");
  if (f.due && !/^\d{4}-\d{2}-\d{2}$/.test(f.due)) fail(400, "Tarikh tidak sah.");
  return f;
}
async function addMilestone(ctx, [id], b) {
  const n = await getNode(ctx, id);
  if (n.level !== 3) fail(400, "Hanya untuk sub-inisiatif.");
  await needEditor(ctx, id);
  const f = msFields(b);
  const cnt = (await ctx.db.prepare("SELECT COUNT(*) AS n FROM milestones WHERE node_id = ?").bind(id).first()).n;
  if (cnt >= 30) fail(400, "Terlalu banyak pencapaian.");
  await ctx.db.prepare("INSERT INTO milestones(node_id, name, due, status, done_at, sort) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, f.name, f.due, f.status, f.status === "Selesai" ? nowIso() : null, cnt).run();
  await audit(ctx, "tambah pencapaian", "node", id, f);
  return { ok: true };
}
async function msOf(ctx, mid) {
  const ms = await ctx.db.prepare("SELECT * FROM milestones WHERE id = ?").bind(Number(mid)).first();
  if (!ms) fail(404, "Pencapaian tidak dijumpai.");
  await needEditor(ctx, ms.node_id);
  return ms;
}
async function putMilestone(ctx, [mid], b) {
  const ms = await msOf(ctx, mid);
  // Tukar status sahaja (dari halaman Milestone, Utama atau struktur), nama dan tarikh kekal.
  const f = b.only_status ? { name: ms.name, due: ms.due, status: MS_STATUS.includes(b.status) ? b.status : fail(400, "Status milestone tidak sah.") } : msFields(b);
  const doneAt = f.status === "Selesai" ? ms.done_at || nowIso() : null;
  await ctx.db.prepare("UPDATE milestones SET name = ?, due = ?, status = ?, done_at = ? WHERE id = ?").bind(f.name, f.due, f.status, doneAt, ms.id).run();
  await audit(ctx, "kemas kini pencapaian", "node", ms.node_id, { name: f.name, chg: changes(ms, f, ["name", "due", "status"]) });
  return { ok: true };
}
async function delMilestone(ctx, [mid]) {
  const ms = await msOf(ctx, mid);
  await ctx.db.prepare("DELETE FROM milestones WHERE id = ?").bind(ms.id).run();
  await audit(ctx, "padam pencapaian", "node", ms.node_id, { name: ms.name });
  return { ok: true };
}

// ---------- ulasan ----------
async function addComment(ctx, [id], b) {
  const n = await getNode(ctx, id);
  if (n.level !== 3) fail(400, "Ulasan hanya untuk sub-inisiatif.");
  const p = ctx.perm;
  const body = str(b.body, 3000);
  if (!body) fail(400, "Ulasan kosong.");
  let parent = null;
  if (b.parent_id) {
    parent = await ctx.db.prepare("SELECT * FROM comments WHERE id = ? AND node_id = ?").bind(Number(b.parent_id), id).first();
    if (!parent) fail(404, "Ulasan asal tidak dijumpai.");
    if (parent.parent_id) parent = await ctx.db.prepare("SELECT * FROM comments WHERE id = ?").bind(parent.parent_id).first();
    if (!p.editor(id) && !p.manager(id)) fail(403, "Hanya PM/APM dan pengurus boleh membalas.");
  } else if (!p.manager(id)) fail(403, "Hanya pengurus teras/agenda boleh memulakan ulasan. PM/APM boleh membalas.");
  const role = p.roleLabel(id);
  await ctx.db.prepare("INSERT INTO comments(node_id, parent_id, user_id, role_label, body, at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, parent ? parent.id : null, ctx.user.id, role, body, nowIso()).run();
  await audit(ctx, parent ? "balas ulasan" : "ulasan", "node", id, null);
  // Maklumkan PM/APM sub-inisiatif dan penulis ulasan asal (kecuali diri sendiri).
  const to = new Set((await subManagers(ctx.db, id)).map((x) => x.email));
  if (parent) { const pu = await ctx.db.prepare("SELECT email FROM users WHERE id = ?").bind(parent.user_id).first(); if (pu) to.add(pu.email); }
  to.delete(ctx.user.email);
  if (to.size) {
    await sendMail(ctx.env, ctx.db, [...to], `[MPC] ${parent ? "Balasan" : "Ulasan baharu"}: ${id} ${n.name}`.slice(0, 200),
      `${ctx.user.name || ctx.user.email} (${role}) ${parent ? "membalas ulasan" : "memberi ulasan"} pada sub-inisiatif ${id} ${n.name}:\n\n${body}\n\nBuka: ${ctx.appUrl}/#/s/${id}${sign_off}`);
  }
  return { ok: true };
}

// ---------- viewer ----------
async function addViewer(ctx, [id], b) {
  const n = await getNode(ctx, id);
  if (n.level !== 3) fail(400, "Viewer hanya untuk sub-inisiatif.");
  if (!ctx.perm.admin && !ctx.perm.editor(id)) fail(403, "Hanya PM/APM atau Sekretariat boleh menjemput viewer.");
  const cnt = (await ctx.db.prepare("SELECT COUNT(*) AS n FROM viewers WHERE node_id = ?").bind(id).first()).n;
  if (cnt >= 20) fail(400, "Maksimum 20 viewer.");
  const u = await ensureUser(ctx, b.email, b.name, b.org);
  await ctx.db.prepare("INSERT OR IGNORE INTO viewers(node_id, user_id, invited_by, at) VALUES (?, ?, ?, ?)").bind(id, u.id, ctx.user.id, nowIso()).run();
  await audit(ctx, "jemput viewer", "node", id, { email: u.email });
  await sendMail(ctx.env, ctx.db, u.email, `[MPC] Jemputan melihat sub-inisiatif ${id}`,
    `Salam sejahtera ${u.name || ""},\n\n${ctx.user.name || ctx.user.email} menjemput anda untuk melihat kemajuan sub-inisiatif ${id} ${n.name} dalam Sistem Pemantauan MPC.\n\nLog masuk dengan akaun Microsoft agensi anda: ${ctx.appUrl}/#/s/${id}${sign_off}`);
  return { ok: true };
}
async function delViewer(ctx, [id, uid]) {
  await getNode(ctx, id);
  if (!ctx.perm.admin && !ctx.perm.editor(id)) fail(403, "Hanya PM/APM atau Sekretariat.");
  await ctx.db.prepare("DELETE FROM viewers WHERE node_id = ? AND user_id = ?").bind(id, Number(uid)).run();
  await audit(ctx, "buang viewer", "node", id, { uid });
  return { ok: true };
}

// ---------- Sekretariat: pelantikan ----------
async function listAppointments(ctx) {
  needAnyAdmin(ctx);
  const [nodes, ap] = await Promise.all([
    ctx.db.prepare("SELECT id, level, parent, name FROM nodes ORDER BY sort").all(),
    ctx.db.prepare("SELECT a.node_id, a.role, a.start_at, u.id AS uid, u.email, u.name, u.org, u.last_login FROM appointments a JOIN users u ON u.id = a.user_id WHERE a.end_at IS NULL").all(),
  ]);
  return { mpc_domain: ctx.settings.mpc_domain, national: ctx.perm.admin, nodes: nodes.results.filter((n) => ctx.perm.sees(n.id)).map((n) => ({ ...n, can: ctx.perm.adminOf(n.id) })).map((n) => ({ ...n, pm: ap.results.find((a) => a.node_id === n.id && a.role === "PM") || null, apm: ap.results.find((a) => a.node_id === n.id && a.role === "APM") || null })) };
}

async function putAppointment(ctx, [id], b) {
  needAdminOf(ctx, id);
  const n = await getNode(ctx, id);
  const pm = b.pm || {}, apm = b.apm || {};
  const pe = str(pm.email, 200).toLowerCase(), ae = str(apm.email, 200).toLowerCase();
  if (!pe || !ae) fail(400, "PM dan APM kedua-duanya wajib dilantik.");
  if (pe === ae) fail(400, "PM dan APM mesti dua orang berbeza.");
  const dom = "@" + ctx.settings.mpc_domain;
  if (!pe.endsWith(dom) && !ae.endsWith(dom)) fail(400, `Sekurang-kurangnya seorang (PM atau APM) mesti pegawai MPC (${dom}).`);
  const cur = await subManagers(ctx.db, id);
  const changed = [];
  for (const [role, who] of [["PM", pm], ["APM", apm]]) {
    const u = await ensureUser(ctx, who.email, who.name, who.org);
    const now = cur.find((c) => c.role === role);
    if (now && now.uid === u.id) continue;
    await ctx.db.prepare("UPDATE appointments SET end_at = ? WHERE node_id = ? AND role = ? AND end_at IS NULL").bind(nowIso(), id, role).run();
    await ctx.db.prepare("INSERT INTO appointments(node_id, role, user_id, start_at, by_user) VALUES (?, ?, ?, ?, ?)").bind(id, role, u.id, nowIso(), ctx.user.id).run();
    changed.push({ role, email: u.email, prev: now ? now.email : null });
    const lvl = ["", "teras", "agenda", "sub-inisiatif"][n.level];
    const what = n.level === 3 ? "Tugas anda: isi butiran, KPI SMART dan sasaran, kemudian lapor kemajuan setiap bulan sebelum hari ke-" + ctx.DL + " bulan berikutnya."
      : "Anda boleh melihat semua sub-inisiatif di bawah " + lvl + " ini dan memberi ulasan kepada PM/APM.";
    await sendMail(ctx.env, ctx.db, u.email, `[MPC] Pelantikan sebagai ${role} ${lvl} ${id}`,
      `Salam sejahtera ${u.name || ""},\n\nAnda telah dilantik sebagai ${role === "PM" ? "Program Manager (PM)" : "Assistant Program Manager (APM)"} bagi ${lvl} ${id} ${n.name}.\n\n${what}\n\nLog masuk dengan akaun Microsoft agensi anda: ${ctx.appUrl}/#/${n.level === 3 ? "s/" + id : ""}${sign_off}`);
  }
  if (changed.length) await audit(ctx, "lantik", "node", id, changed);
  return { ok: true, changed };
}

// ---------- Sekretariat: pengguna ----------
async function listUsers(ctx) {
  needAnyAdmin(ctx); // Sekretariat wilayah perlu senarai pegawai untuk melantik PM/APM inisiatif negeri
  const r = await ctx.db.prepare(`SELECT u.id, u.email, u.name, u.org, u.is_admin, u.admin_region, u.active, u.created_at, u.last_login,
    (SELECT COUNT(*) FROM appointments a WHERE a.user_id = u.id AND a.end_at IS NULL) AS appts,
    (SELECT COUNT(*) FROM viewers v WHERE v.user_id = u.id) AS views FROM users u ORDER BY u.is_admin DESC, u.name, u.email`).all();
  if (!ctx.perm.admin) return { users: r.results.map(({ id, email, name, org, active, appts }) => ({ id, email, name, org, active, appts })), regions: [] };
  return { users: r.results, regions: (await ctx.db.prepare("SELECT code, name FROM regions ORDER BY sort").all()).results };
}
async function addUser(ctx, _, b) {
  needAdmin(ctx);
  const u = await ensureUser(ctx, b.email, b.name, b.org);
  if (b.is_admin) {
    const reg = str(b.admin_region, 10) || null;
    if (reg && !(await ctx.db.prepare("SELECT 1 FROM regions WHERE code = ?").bind(reg).first())) fail(400, "Pejabat wilayah tidak wujud.");
    await ctx.db.prepare("UPDATE users SET is_admin = 1, admin_region = ? WHERE id = ?").bind(reg, u.id).run();
    await audit(ctx, "jadikan Sekretariat", "user", u.id, { email: u.email });
    await sendMail(ctx.env, ctx.db, u.email, "[MPC] Akses Sekretariat Sistem Pemantauan",
      `Salam sejahtera ${u.name || ""},\n\nAnda telah diberi akses Sekretariat dalam Sistem Pemantauan MPC.\n\nLog masuk: ${ctx.appUrl}/${sign_off}`);
  }
  return { ok: true, id: u.id };
}
async function putUser(ctx, [uid], b) {
  needAdmin(ctx);
  const u = await ctx.db.prepare("SELECT * FROM users WHERE id = ?").bind(Number(uid)).first();
  if (!u) fail(404, "Pengguna tidak dijumpai.");
  const isAdmin = b.is_admin == null ? u.is_admin : b.is_admin ? 1 : 0;
  const active = b.active == null ? u.active : b.active ? 1 : 0;
  if (u.id === ctx.user.id && (!isAdmin || !active)) fail(400, "Anda tidak boleh membuang akses Sekretariat atau menyahaktifkan diri sendiri.");
  if (!active) {
    const a = await ctx.db.prepare("SELECT COUNT(*) AS n FROM appointments WHERE user_id = ? AND end_at IS NULL").bind(u.id).first();
    if (a.n) fail(400, "Pengguna ini masih dilantik sebagai PM/APM. Lantik pengganti dahulu.");
  }
  let reg = b.admin_region === undefined ? u.admin_region : str(b.admin_region, 10) || null;
  if (!isAdmin) reg = null;
  if (reg && !(await ctx.db.prepare("SELECT 1 FROM regions WHERE code = ?").bind(reg).first())) fail(400, "Pejabat wilayah tidak wujud.");
  if (u.id === ctx.user.id && reg) fail(400, "Anda tidak boleh mengehadkan akses Sekretariat nasional anda sendiri.");
  await ctx.db.prepare("UPDATE users SET name = ?, org = ?, is_admin = ?, admin_region = ?, active = ? WHERE id = ?")
    .bind(b.name == null ? u.name : str(b.name, 200), b.org == null ? u.org : str(b.org, 200), isAdmin, reg, active, u.id).run();
  await audit(ctx, "kemas kini pengguna", "user", u.id, { is_admin: isAdmin, admin_region: reg, active });
  return { ok: true };
}

// ---------- peringatan ----------
// Lewat 1 bulan: e-mel PM/APM. Lewat 2 bulan atau lebih: PM/APM dan pengurus teras/agenda.
// Cron menghantar sekali bagi setiap bulan tertunggak (period); hantar manual sentiasa dihantar.
async function runReminders(env, db, url, { byUser, dryRun, only, allow }) {
  const settings = await getSettings(db);
  const DL = settings.deadline_day, today = myToday();
  const appUrl = (env.APP_URL || (url ? url.origin : "")).replace(/\/$/, "");
  const data = await loadAll(db, today.y);
  const list = [];
  for (const n of data.nodes) {
    if (n.level !== 3 || (only && !only.includes(n.id)) || (allow && !allow(n.id))) continue;
    const m = metrics(data, n.id, today, DL);
    if (!m.submitted || m.late.lv === 0) continue;
    const subs = (data.appts.get(n.id) || []).map((a) => a.email);
    const ups = m.late.lv >= 2 ? (await upperManagers(db, n.id)).map((a) => a.email) : [];
    const first = m.late.missing[0];
    const period = first.y + "-" + String(first.m).padStart(2, "0");
    const kind = m.late.lv >= 2 ? "lewat2" : "lewat1";
    const sentBefore = await db.prepare("SELECT at FROM reminders WHERE node_id = ? AND kind = ? AND period = ? AND by_user IS NULL").bind(n.id, kind, period).first();
    list.push({ id: n.id, name: n.name, lv: m.late.lv, days: m.late.days, missing: m.late.missing.map((x) => MONTHS[x.m - 1] + " " + x.y), to: subs, cc: ups, kind, period, sentBefore: sentBefore ? sentBefore.at : null });
  }
  if (dryRun) return { today: dstr(today), deadline_day: DL, mailReady: mailReady(env), items: list };
  let sent = 0;
  for (const it of list) {
    if (!byUser && it.sentBefore) continue;
    const to = [...it.to, ...it.cc];
    if (!to.length) continue;
    const sev = it.lv >= 2 ? "PERINGATAN KEDUA" : "Peringatan";
    await sendMail(env, db, to, `[MPC] ${sev}: laporan bulanan ${it.id} belum diterima`,
      `Salam sejahtera,\n\nLaporan kemajuan bulanan bagi sub-inisiatif ${it.id} ${it.name} belum diterima untuk: ${it.missing.join(", ")} (${it.days} hari selepas tarikh akhir).\n\nLaporan setiap bulan perlu dihantar sebelum hari ke-${DL} bulan berikutnya.${it.lv >= 2 ? "\n\nE-mel ini turut dihantar kepada pengurus teras/agenda kerana laporan tertunggak dua bulan atau lebih." : ""}\n\nKemas kini di: ${appUrl}/#/s/${it.id}${sign_off}`);
    await db.prepare("INSERT INTO reminders(node_id, kind, target, period, at, by_user) VALUES (?, ?, ?, ?, ?, ?)").bind(it.id, it.kind, to.join(", "), it.period, nowIso(), byUser).run();
    sent++;
  }
  await db.prepare("INSERT INTO audit(at, user_id, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)").bind(nowIso(), byUser, byUser ? "hantar peringatan" : "cron peringatan", "reminders", null, JSON.stringify({ sent, late: list.length })).run();
  return { ok: true, sent, late: list.length };
}

// Peringatan milestone: (1) tiba dalam N hari (lalai 7) kepada PM/APM; (2) lewat kepada PM/APM;
// (3) lewat lebih 30 hari: turut kepada pengurus teras/agenda. Setiap jenis dihantar sekali bagi setiap milestone
// (direkod dalam jadual reminders dengan period "ms:<id>"), kecuali Sekretariat menghantar semula secara manual.
const MS_KIND = { ms_tiba: "Milestone akan tiba", ms_lewat: "Milestone lewat", ms_lewat2: "Milestone lewat lebih 30 hari" };
async function runMsReminders(env, db, url, { byUser, dryRun, only, allow }) {
  const settings = await getSettings(db);
  const before = Number(settings.ms_before_days) || 7, today = myToday(), t0 = Date.UTC(today.y, today.m - 1, today.d);
  const appUrl = (env.APP_URL || (url ? url.origin : "")).replace(/\/$/, "");
  const ms = (await db.prepare(`SELECT m.id, m.node_id, m.name, m.due, m.status, n.name AS node_name FROM milestones m JOIN nodes n ON n.id = m.node_id
    WHERE m.status <> 'Selesai' AND m.due IS NOT NULL ORDER BY m.due`).all()).results;
  const list = [];
  for (const m of ms) {
    if ((only && !only.includes(String(m.id))) || (allow && !allow(m.node_id))) continue;
    const [y, mo, d] = m.due.split("-").map(Number), days = Math.round((Date.UTC(y, mo - 1, d) - t0) / 864e5);
    const kind = days < -30 ? "ms_lewat2" : days < 0 ? "ms_lewat" : days <= before ? "ms_tiba" : null;
    if (!kind) continue;
    const to = (await subManagers(db, m.node_id)).map((a) => a.email);
    const cc = kind === "ms_lewat2" ? (await upperManagers(db, m.node_id)).map((a) => a.email) : [];
    const sentBefore = await db.prepare("SELECT at FROM reminders WHERE node_id = ? AND kind = ? AND period = ?").bind(m.node_id, kind, "ms:" + m.id).first();
    list.push({ id: m.id, node_id: m.node_id, node_name: m.node_name, name: m.name, due: m.due, status: m.status, days, kind, label: MS_KIND[kind], to, cc, sentBefore: sentBefore ? sentBefore.at : null });
  }
  if (dryRun) return { before_days: before, items: list };
  let sent = 0;
  for (const it of list) {
    if (!byUser && it.sentBefore) continue;
    const to = [...it.to, ...it.cc];
    if (!to.length) continue;
    const when = it.days < 0 ? `sepatutnya siap pada ${it.due} (${-it.days} hari lewat)` : it.days === 0 ? `perlu siap hari ini (${it.due})` : `perlu siap dalam ${it.days} hari (${it.due})`;
    await sendMail(env, db, to, `[MPC] ${it.label}: ${it.node_id} ${it.name}`,
      `Salam sejahtera,\n\nMilestone "${it.name}" bagi sub-inisiatif ${it.node_id} ${it.node_name} ${when}. Status semasa: ${it.status}.\n\nSila kemas kini status milestone dalam sistem: ${appUrl}/#/s/${it.node_id}${sign_off}`);
    await db.prepare("INSERT INTO reminders(node_id, kind, target, period, at, by_user) VALUES (?, ?, ?, ?, ?, ?)").bind(it.node_id, it.kind, to.join(", "), "ms:" + it.id, nowIso(), byUser).run();
    sent++;
  }
  return { ok: true, sent, due: list.length };
}

// Peti keluar: e-mel terkini yang dihantar atau direkod (bila e-mel belum disetup). Sekretariat nasional sahaja,
// kerana alamat penerima ialah data peribadi.
async function outboxList(ctx) {
  if (!ctx.perm.admin) fail(403, "Hanya Sekretariat nasional.");
  return { mailReady: mailReady(ctx.env), items: (await ctx.db.prepare("SELECT id, to_addr, subject, body, status, error, at FROM outbox ORDER BY id DESC LIMIT 50").all()).results };
}
// Sekretariat (nasional/wilayah) dan pengurus teras/agenda boleh melihat dan menghantar peringatan.
// Pengurus hanya bagi sub-inisiatif di bawah teras/agenda mereka.
const isManagerUser = (p) => p.appts.some((a) => levelOf(a.node_id) < 3);
const canRemindAny = (p) => p.admin || p.regionAdmin || isManagerUser(p);
const remindAllow = (p) => (id) => p.adminOf(id) || p.manager(id);
async function previewReminders(ctx) {
  if (!canRemindAny(ctx.perm)) fail(403, "Hanya Sekretariat dan pengurus teras/agenda.");
  const allow = remindAllow(ctx.perm);
  const [a, b] = await Promise.all([runReminders(ctx.env, ctx.db, ctx.url, { dryRun: true, allow }), runMsReminders(ctx.env, ctx.db, ctx.url, { dryRun: true, allow })]);
  return { ...a, ms: b.items, ms_before_days: b.before_days };
}
async function sendReminders(ctx, _, b) {
  if (!canRemindAny(ctx.perm)) fail(403, "Hanya Sekretariat dan pengurus teras/agenda.");
  const allow = remindAllow(ctx.perm);
  if (Array.isArray(b.ms) && b.ms.length) return runMsReminders(ctx.env, ctx.db, ctx.url, { byUser: ctx.user.id, dryRun: false, only: b.ms.map(String), allow });
  const only = Array.isArray(b.ids) && b.ids.length ? b.ids.map(String) : null;
  return runReminders(ctx.env, ctx.db, ctx.url, { byUser: ctx.user.id, dryRun: false, only, allow });
}

// ---------- hantar ke nasional (Halatuju 2035) ----------
async function nasionalStatus(ctx) { needAnyAdmin(ctx); return { ...(await statusNasional(ctx.env, ctx.db)), pratonton: await buildRingkasan(ctx.env, ctx.db, ctx.DL) }; }
async function nasionalHantar(ctx) { needAnyAdmin(ctx); return hantarNasional(ctx.env, ctx.db, ctx.DL, { oleh: ctx.user.id }); }

// Notifikasi status program: bila program menjadi "aktif" (dilancarkan) atau "ditangguh", e-mel kepada
// Sekretariat (nasional dan wilayah negeri program), PM/APM sub-inisiatif dan pengurus di atasnya.
const PROG_NOTIFY = { aktif: "Program dilancarkan", ditangguh: "Program ditangguhkan" };
async function notifyProgramStatus(ctx, p, from, to) {
  if (from === to || !PROG_NOTIFY[to]) return;
  const db = ctx.db, st = p.state || stateOf(p.node_id);
  const region = st ? ((await db.prepare("SELECT region FROM states WHERE code = ?").bind(st).first()) || {}).region : null;
  const sec = (await db.prepare("SELECT email FROM users WHERE is_admin = 1 AND active = 1 AND (admin_region IS NULL OR admin_region = ?)").bind(region || "").all()).results.map((u) => u.email);
  const mgr = [...(await subManagers(db, p.node_id)), ...(await upperManagers(db, p.node_id))].map((a) => a.email);
  const list = [...new Set([...sec, ...mgr])].filter((e) => e !== ctx.user.email);
  if (!list.length) return;
  await sendMail(ctx.env, db, list, `[MPC] ${PROG_NOTIFY[to]}: ${p.code} ${p.name}`,
    `Salam sejahtera,\n\n${PROG_NOTIFY[to]}: ${p.code} ${p.name} (sub-inisiatif ${p.node_id}).\nStatus: ${from} → ${to}, dikemas kini oleh ${ctx.user.name || ctx.user.email}.\n\nButiran program: ${ctx.appUrl}/#/p/${p.id}${sign_off}`);
  await db.prepare("INSERT INTO reminders(node_id, kind, target, period, at, by_user) VALUES (?, ?, ?, ?, ?, ?)").bind(p.node_id, "prog_" + to, list.join(", "), "prog:" + p.id, nowIso(), ctx.user.id).run();
}

// ---------- eksport ----------
async function exportCsv(ctx) {
  const t = await tree(ctx);
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const head = ["ID", "Teras", "Agenda", "Sub-inisiatif", "Negeri", "Agensi peneraju", "PM", "APM", "Butiran", "KPI utama", "Unit", "Pencapaian YTD", "Sasaran " + t.year, "% capai", "% jangkaan", "Status", "Bulan tertunggak", "Kelas", "RM 2030", "RM 2035"];
  const rows = [head];
  for (const n of t.nodes) {
    if (n.level !== 3 || !n.m) continue;
    const parts = n.id.split(".");
    const m = n.m;
    rows.push([n.id, (byId.get(parts[0]) || {}).name, (byId.get(parts[0] + "." + parts[1]) || {}).name, n.name, n.state || "Nasional", n.lead || "",
      n.pm ? n.pm.name || n.pm.email : "", n.apm ? n.apm.name || n.apm.email : "", m.submitted ? "Dihantar" : "Belum",
      m.kpi ? m.kpi.name : "", m.kpi ? m.kpi.unit : "", m.ytd, m.target, m.pct, m.expected, m.status[0],
      m.late.missing.map((x) => MONTHS[x.m - 1] + " " + x.y).join("; "), m.kelas ? KELAS[m.kelas] : "",
      m.kelas === "va" ? m.va30 : m.kelas === "sv" ? m.sv30 : "", m.kelas === "va" ? m.va35 : m.kelas === "sv" ? m.sv35 : ""]);
  }
  const cell = (v) => { const s = v == null ? "" : String(v); return /[",\n;]/.test(s) || /^[=+\-@]/.test(s) ? '"' + (/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""') + '"' : s; };
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  await audit(ctx, "eksport CSV", "export", null, { rows: rows.length - 1 });
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="pemantauan-mpb-${dstr(ctx.today)}.csv"`, "Cache-Control": "no-store" } });
}


// ---------- program, firma dan penyertaan ----------
const DELIVERY = ["diagnostik", "latihan", "khidmat nasihat", "geran", "pembiayaan", "platform", "pensijilan", "kawal selia", "infrastruktur", "lain"];
const PROG_STATUS = ["dirancang", "aktif", "selesai", "ditangguh"];
const PART_STATUS = ["berdaftar", "aktif", "tamat", "tarik diri"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const dateOrNull = (v, label) => { const d = str(v, 10); if (!d) return null; if (!DATE_RE.test(d)) fail(400, `Tarikh ${label} tidak sah (YYYY-MM-DD).`); return d; };
const canProgram = (ctx, nodeId) => ctx.perm.editor(nodeId) || ctx.perm.adminOf(nodeId);
const needProgram = (ctx, nodeId) => { if (!canProgram(ctx, nodeId)) fail(403, "Hanya PM/APM sub-inisiatif ini atau Sekretariat."); };
// Sesiapa yang ada peranan (Sekretariat atau PM/APM/pengurus) boleh mencari dan mendaftar firma.
const needFirmAccess = (ctx) => { if (!ctx.perm.admin && !ctx.perm.regionAdmin && !ctx.perm.appts.length) fail(403, "Hanya Sekretariat dan pegawai yang dilantik."); };

async function programsOf(db, nodeId) {
  const r = await db.prepare(`SELECT p.*, a.short AS agency_short,
      (SELECT COUNT(*) FROM participations x WHERE x.program_id = p.id AND x.status <> 'tarik diri') AS firms
    FROM programs p LEFT JOIN agencies a ON a.code = p.agency_code WHERE p.node_id = ? ORDER BY p.start_date, p.code`).bind(nodeId).all();
  return r.results;
}
async function refData(ctx) {
  const [ag, ms, di, st] = await Promise.all([
    ctx.db.prepare("SELECT code, name, short, kind, parent, state FROM agencies WHERE active = 1 ORDER BY sort, code").all(),
    ctx.db.prepare("SELECT code, name FROM msic_sections ORDER BY code").all(),
    ctx.db.prepare("SELECT state, name FROM districts ORDER BY state, name").all(),
    ctx.db.prepare("SELECT code, name, region FROM states ORDER BY sort, code").all(),
  ]);
  return { agencies: ag.results, msic: ms.results, districts: di.results, states: st.results, delivery: DELIVERY, programStatus: PROG_STATUS, partStatus: PART_STATUS };
}
async function progFields(ctx, b, node) {
  const f = { code: str(b.code, 40).toUpperCase(), name: str(b.name, 300), agency_code: str(b.agency_code, 20) || null,
    state: str(b.state, 3).toUpperCase() || node.state || null, delivery: DELIVERY.includes(b.delivery) ? b.delivery : "lain",
    description: str(b.description, 3000), start_date: dateOrNull(b.start_date, "mula"), end_date: dateOrNull(b.end_date, "tamat"),
    budget_rm: numOrNull(b.budget_rm), target_firms: numOrNull(b.target_firms), status: PROG_STATUS.includes(b.status) ? b.status : "dirancang" };
  if (!f.name) fail(400, "Nama program diperlukan.");
  if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(f.code)) fail(400, "Kod program: huruf besar, nombor dan sengkang sahaja (contoh PHC-PNG-2026).");
  if (f.start_date && f.end_date && f.end_date < f.start_date) fail(400, "Tarikh tamat sebelum tarikh mula.");
  if (f.budget_rm != null && f.budget_rm < 0) fail(400, "Bajet tidak boleh negatif.");
  if (f.target_firms != null && (f.target_firms < 0 || !Number.isInteger(f.target_firms))) fail(400, "Sasaran firma mesti nombor bulat.");
  if (f.agency_code && !(await ctx.db.prepare("SELECT 1 FROM agencies WHERE code = ?").bind(f.agency_code).first())) fail(400, "Agensi tidak dikenali.");
  if (f.state && !(await ctx.db.prepare("SELECT 1 FROM states WHERE code = ?").bind(f.state).first())) fail(400, "Negeri tidak dikenali.");
  if (node.state && f.state !== node.state) fail(400, "Program inisiatif negeri mesti di negeri yang sama.");
  return f;
}
const PCOLS = ["code", "name", "agency_code", "state", "delivery", "description", "start_date", "end_date", "budget_rm", "target_firms", "status"];
async function addProgram(ctx, [id], b) {
  const n = await getNode(ctx, id);
  if (n.level !== 3) fail(400, "Program hanya di bawah sub-inisiatif.");
  needProgram(ctx, id);
  const f = await progFields(ctx, b, n);
  if (await ctx.db.prepare("SELECT 1 FROM programs WHERE code = ?").bind(f.code).first()) fail(400, "Kod program sudah digunakan.");
  const r = await ctx.db.prepare(`INSERT INTO programs(node_id, ${PCOLS.join(", ")}, created_by, created_at) VALUES (?, ${PCOLS.map(() => "?").join(", ")}, ?, ?)`)
    .bind(id, ...PCOLS.map((c) => f[c] === "" ? null : f[c]), ctx.user.id, nowIso()).run();
  await audit(ctx, "tambah program", "node", id, { code: f.code });
  return { ok: true, id: r.meta && r.meta.last_row_id };
}
async function programOf(ctx, pid) {
  const p = await ctx.db.prepare("SELECT p.*, a.name AS agency_name, a.short AS agency_short FROM programs p LEFT JOIN agencies a ON a.code = p.agency_code WHERE p.id = ?").bind(Number(pid)).first();
  if (!p) fail(404, "Program tidak dijumpai.");
  return p;
}
async function putProgram(ctx, [pid], b) {
  const p = await programOf(ctx, pid);
  needProgram(ctx, p.node_id);
  // Tukar status sahaja (dari peta atau senarai), tanpa perlu menghantar semua medan program.
  if (b.only_status) {
    if (!PROG_STATUS.includes(b.status)) fail(400, "Status program tidak sah.");
    await ctx.db.prepare("UPDATE programs SET status = ?, updated_at = ? WHERE id = ?").bind(b.status, nowIso(), p.id).run();
    await audit(ctx, "kemas kini status program", "node", p.node_id, { code: p.code, pid: p.id, from: p.status, to: b.status });
    await notifyProgramStatus(ctx, p, p.status, b.status);
    return { ok: true };
  }
  const f = await progFields(ctx, b, await getNode(ctx, p.node_id));
  if (f.code !== p.code && await ctx.db.prepare("SELECT 1 FROM programs WHERE code = ?").bind(f.code).first()) fail(400, "Kod program sudah digunakan.");
  await ctx.db.prepare(`UPDATE programs SET ${PCOLS.map((c) => c + " = ?").join(", ")}, updated_at = ? WHERE id = ?`).bind(...PCOLS.map((c) => f[c] === "" ? null : f[c]), nowIso(), p.id).run();
  await audit(ctx, "kemas kini program", "node", p.node_id, { code: f.code, chg: changes(p, f, PCOLS.filter((c) => c !== "status")) });
  if (f.status && f.status !== p.status) {
    await audit(ctx, "kemas kini status program", "node", p.node_id, { code: f.code, pid: p.id, from: p.status, to: f.status });
    await notifyProgramStatus(ctx, { ...p, ...f, id: p.id }, p.status, f.status);
  }
  return { ok: true };
}
async function delProgram(ctx, [pid]) {
  const p = await programOf(ctx, pid);
  needProgram(ctx, p.node_id);
  const c = await ctx.db.prepare("SELECT COUNT(*) AS n FROM participations WHERE program_id = ?").bind(p.id).first();
  if (c.n) fail(400, "Program ini ada firma peserta. Tukar status kepada 'ditangguh' atau keluarkan firma dahulu.");
  // KPI dan agenda program dipadam bersama supaya tiada data yatim.
  const nk = (await ctx.db.prepare("SELECT COUNT(*) AS n FROM program_kpis WHERE program_id = ?").bind(p.id).first()).n;
  const ne = (await ctx.db.prepare("SELECT COUNT(*) AS n FROM program_events WHERE program_id = ?").bind(p.id).first()).n;
  await ctx.db.prepare("DELETE FROM program_kpis WHERE program_id = ?").bind(p.id).run();
  await ctx.db.prepare("DELETE FROM program_events WHERE program_id = ?").bind(p.id).run();
  await ctx.db.prepare("DELETE FROM programs WHERE id = ?").bind(p.id).run();
  await audit(ctx, "padam program", "node", p.node_id, { code: p.code, kpis: nk, agendas: ne });
  return { ok: true };
}
async function programDetail(ctx, [pid]) {
  const p = await programOf(ctx, pid);
  if (!ctx.perm.seesFull(p.node_id)) fail(403, "Anda tiada akses kepada program ini.");
  const admin = ctx.perm.adminOf(p.node_id);
  const r = await ctx.db.prepare(`SELECT x.*, f.ssm_no, f.name AS firm_name, f.state AS firm_state, f.district, f.size, f.sector_group, f.msic_section, f.bumiputera
    FROM participations x JOIN firms f ON f.id = x.firm_id WHERE x.program_id = ? ORDER BY f.name`).bind(p.id).all();
  const parts = r.results.map((x) => ({ ...x, prod_change: productivityChange(x) }));
  const ch = parts.map((x) => x.prod_change).filter((v) => v != null);
  const by = (k) => parts.filter((x) => x.status !== "tarik diri").reduce((o, x) => { const key = x[k] || "—"; o[key] = (o[key] || 0) + 1; return o; }, {});
  const [kpis, subKpis, path] = await Promise.all([programKpis(ctx.db, [p.id]),
    ctx.db.prepare("SELECT id, name, unit, kind FROM kpis WHERE node_id = ? ORDER BY is_primary DESC, sort, id").bind(p.node_id).all(),
    ancestorsOf(ctx.db, p.node_id)]);
  for (const x of parts) x.gaps = gapsOf(x);
  return { program: p, can: canProgram(ctx, p.node_id), admin, participants: parts, kpis, subKpis: subKpis.results, path,
    summary: { firms: parts.filter((x) => x.status !== "tarik diri").length, measured: ch.length,
      avg_prod_change: ch.length ? Math.round((ch.reduce((a, v) => a + v, 0) / ch.length) * 10) / 10 : null,
      improved: ch.filter((v) => v > 0).length, bySize: by("size"), byStatus: by("status"), bumiputera: parts.filter((x) => x.bumiputera && x.status !== "tarik diri").length } };
}

async function firmFields(ctx, b) {
  const f = { ssm_no: str(b.ssm_no, 20).replace(/\s|-/g, ""), name: str(b.name, 300), state: str(b.state, 3).toUpperCase() || null,
    district: str(b.district, 80) || null, msic_section: str(b.msic_section, 1).toUpperCase() || null, msic_code: str(b.msic_code, 5) || null,
    sector_group: b.sector_group === "pembuatan" ? "pembuatan" : "perkhidmatan", employees: numOrNull(b.employees), annual_sales_rm: numOrNull(b.annual_sales_rm),
    bumiputera: b.bumiputera ? 1 : 0, contact_name: str(b.contact_name, 200) || null, contact_email: str(b.contact_email, 200).toLowerCase() || null };
  if (!/^\d{12}$/.test(f.ssm_no)) fail(400, "Nombor SSM mesti 12 digit (format baharu, contoh 201901012345).");
  if (!f.name) fail(400, "Nama firma diperlukan.");
  if (f.msic_section && !/^[A-U]$/.test(f.msic_section)) fail(400, "Seksyen MSIC mesti A hingga U.");
  if (f.msic_code && !/^\d{5}$/.test(f.msic_code)) fail(400, "Kod MSIC mesti 5 digit.");
  if (f.employees != null && (f.employees < 0 || !Number.isInteger(f.employees))) fail(400, "Bilangan pekerja mesti nombor bulat.");
  if (f.annual_sales_rm != null && f.annual_sales_rm < 0) fail(400, "Jualan tidak boleh negatif.");
  if (f.contact_email && !EMAIL_RE.test(f.contact_email)) fail(400, "E-mel hubungan tidak sah.");
  if (f.state && !(await ctx.db.prepare("SELECT 1 FROM states WHERE code = ?").bind(f.state).first())) fail(400, "Negeri tidak dikenali.");
  if (f.district && f.state && (await ctx.db.prepare("SELECT COUNT(*) AS n FROM districts WHERE state = ?").bind(f.state).first()).n
      && !(await ctx.db.prepare("SELECT 1 FROM districts WHERE state = ? AND name = ?").bind(f.state, f.district).first())) fail(400, "Daerah tidak dikenali bagi negeri ini.");
  f.size = smeSize(f.sector_group, f.annual_sales_rm, f.employees);
  return f;
}
const FCOLS = ["ssm_no", "name", "state", "district", "msic_section", "msic_code", "sector_group", "size", "employees", "annual_sales_rm", "bumiputera", "contact_name", "contact_email"];
// Butiran hubungan ialah data peribadi (PDPA): hanya Sekretariat melihatnya.
// Skop firma: Sekretariat nasional nampak semua; Sekretariat wilayah ikut negeri wilayahnya;
// pegawai lain (PM/APM/pengurus) hanya firma di negeri inisiatif mereka, firma dalam program yang mereka nampak,
// dan firma yang mereka daftar sendiri. null = tiada sekatan.
async function firmScope(ctx) {
  if (ctx.perm.admin) return null;
  const states = new Set(ctx.perm.regionAdmin ? ctx.perm.region.states : []);
  for (const a of ctx.perm.appts) { const s = stateOf(a.node_id); if (s) states.add(s); }
  // Nod yang pegawai nampak penuh: pelantikan dan jemputan viewer (termasuk semua di bawahnya).
  const roots = [...new Set([...ctx.perm.appts.map((a) => a.node_id), ...ctx.perm.viewerOf])];
  return { states: [...states], roots };
}
// Bilangan parameter kekal kecil (had D1 ialah 100), jadi firma program disemak dengan subquery.
function firmWhere(ctx, sc, where, args) {
  if (!sc) return;
  const or = [];
  if (sc.states.length) { or.push(`f.state IN (${sc.states.map(() => "?").join(",")})`); args.push(...sc.states); }
  if (!ctx.perm.regionAdmin) {
    if (sc.roots.length) {
      or.push(`f.id IN (SELECT x.firm_id FROM participations x JOIN programs p ON p.id = x.program_id WHERE ${sc.roots.map(() => "(p.node_id = ? OR p.node_id LIKE ?)").join(" OR ")})`);
      for (const r of sc.roots) args.push(r, r + ".%");
      or.push(`f.state IN (SELECT p.state FROM programs p WHERE p.state IS NOT NULL AND (${sc.roots.map(() => "p.node_id = ? OR p.node_id LIKE ?").join(" OR ")}))`);
      for (const r of sc.roots) args.push(r, r + ".%");
    }
    or.push("f.created_by = ?"); args.push(ctx.user.id);
  }
  where.push(or.length ? "(" + or.join(" OR ") + ")" : "0");
}
const firmOut = (ctx, f) => (ctx.perm.admin || ctx.perm.regionAdmin ? f : { ...f, contact_name: undefined, contact_email: undefined });
async function listFirms(ctx) {
  needFirmAccess(ctx);
  const q = str(ctx.url.searchParams.get("q"), 100), st = str(ctx.url.searchParams.get("state"), 3).toUpperCase();
  const where = [], args = [];
  if (q) {
    // Nombor SSM hanya dipadankan bila carian mengandungi digit; jika tidak, "LIKE '%'" akan memadankan semua firma.
    const dg = q.replace(/\D/g, "");
    if (dg) { where.push("(f.name LIKE ? OR f.ssm_no LIKE ?)"); args.push("%" + q + "%", dg + "%"); }
    else { where.push("f.name LIKE ?"); args.push("%" + q + "%"); }
  }
  if (st) { where.push("f.state = ?"); args.push(st); }
  const sz = str(ctx.url.searchParams.get("size"), 12);
  if (sz === "tiada") where.push("f.size IS NULL");
  else if (["mikro", "kecil", "sederhana", "besar"].includes(sz)) { where.push("f.size = ?"); args.push(sz); }
  const sc = await firmScope(ctx);
  // Semakan pendua: nombor SSM penuh yang tepat sentiasa ditemui supaya firma yang sama tidak didaftar dua kali.
  const exact = q.replace(/\D/g, "").length >= 10 ? q.replace(/\s|-/g, "") : null;
  const sw = [], sa = []; firmWhere(ctx, sc, sw, sa);
  if (sw.length) { if (exact) { where.push(`(${sw[0]} OR f.ssm_no = ?)`); args.push(...sa, exact); } else { where.push(sw[0]); args.push(...sa); } }
  const r = await ctx.db.prepare(`SELECT f.*, (SELECT COUNT(*) FROM participations x WHERE x.firm_id = f.id) AS programs FROM firms f
    ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY f.name LIMIT 200 OFFSET ?`).bind(...args, Math.max(0, Number(ctx.url.searchParams.get("off")) || 0)).all();
  // Kod program dan purata perubahan produktiviti bagi setiap firma dalam senarai.
  const ids = r.results.map((f) => f.id), PX = new Map();
  for (let i = 0; i < ids.length; i += 90) {
    const ch = ids.slice(i, i + 90);
    const px = await ctx.db.prepare(`SELECT x.*, p.code, p.node_id FROM participations x JOIN programs p ON p.id = x.program_id WHERE x.firm_id IN (${ch.map(() => "?").join(",")})`).bind(...ch).all();
    for (const x of px.results) { if (!ctx.perm.seesFull(x.node_id)) continue; const o = PX.get(x.firm_id) || { codes: [], pc: [] }; o.codes.push({ id: x.program_id, code: x.code }); const c = productivityChange(x); if (c != null) o.pc.push(c); PX.set(x.firm_id, o); }
  }
  const withPx = (o) => { const x = PX.get(o.id); if (!x) return o; return { ...o, prog_codes: x.codes, prod_change: x.pc.length ? Math.round((x.pc.reduce((a, b) => a + b, 0) / x.pc.length) * 10) / 10 : null }; };
  const tot = await ctx.db.prepare(`SELECT COUNT(*) AS n FROM firms f ${sw.length ? "WHERE " + sw[0] : ""}`).bind(...sa).first();
  let outside = new Set();
  if (exact && sw.length) {
    const hit = r.results.filter((f) => f.ssm_no === exact);
    for (const f of hit) if (!(await ctx.db.prepare(`SELECT 1 FROM firms f WHERE f.id = ? AND ${sw[0]}`).bind(f.id, ...sa).first())) outside.add(f.id);
  }
  // Firma di luar skop (dijumpai melalui SSM penuh): hanya maklumat asas, tanpa data kewangan dan pekerja.
  const lite = (f) => ({ id: f.id, name: f.name, ssm_no: f.ssm_no, state: f.state, outside: true });
  const mt = where.length ? (await ctx.db.prepare(`SELECT COUNT(*) AS n FROM firms f WHERE ${where.join(" AND ")}`).bind(...args).first()).n : tot.n;
  const bp = await ctx.db.prepare(`SELECT COUNT(*) AS n FROM firms f WHERE f.bumiputera = 1${sw.length ? " AND " + sw[0] : ""}`).bind(...sa).first();
  return { firms: r.results.map((f) => (outside.has(f.id) ? lite(f) : withPx(firmOut(ctx, f)))), total: tot.n, matched: mt, bumi: bp.n };
}
async function firmDetail(ctx, [fid]) {
  needFirmAccess(ctx);
  const f = await ctx.db.prepare("SELECT * FROM firms WHERE id = ?").bind(Number(fid)).first();
  if (!f) fail(404, "Firma tidak dijumpai.");
  const sc = await firmScope(ctx);
  if (sc) { const w = [], a = []; firmWhere(ctx, sc, w, a);
    if (!(await ctx.db.prepare(`SELECT 1 FROM firms f WHERE f.id = ? AND ${w[0]}`).bind(f.id, ...a).first())) fail(403, "Firma ini di luar skop anda."); }
  const r = await ctx.db.prepare(`SELECT x.*, p.code, p.name AS program_name, p.node_id FROM participations x JOIN programs p ON p.id = x.program_id WHERE x.firm_id = ? ORDER BY x.joined_on`).bind(f.id).all();
  return { firm: firmOut(ctx, f), participations: r.results.filter((x) => ctx.perm.seesFull(x.node_id)).map((x) => ({ ...x, prod_change: productivityChange(x) })) };
}
async function addFirm(ctx, _, b) {
  needFirmAccess(ctx);
  const f = await firmFields(ctx, b);
  const ex = await ctx.db.prepare("SELECT id FROM firms WHERE ssm_no = ?").bind(f.ssm_no).first();
  if (ex) return { ok: true, id: ex.id, existing: true };
  const r = await ctx.db.prepare(`INSERT INTO firms(${FCOLS.join(", ")}, created_by, created_at) VALUES (${FCOLS.map(() => "?").join(", ")}, ?, ?)`)
    .bind(...FCOLS.map((c) => f[c] === "" ? null : f[c]), ctx.user.id, nowIso()).run();
  const id = (r.meta && r.meta.last_row_id) || (await ctx.db.prepare("SELECT id FROM firms WHERE ssm_no = ?").bind(f.ssm_no).first()).id;
  await audit(ctx, "daftar firma", "firm", id, { ssm_no: f.ssm_no });
  return { ok: true, id, size: f.size };
}
async function putFirm(ctx, [fid], b) {
  needFirmAccess(ctx);
  const cur = await ctx.db.prepare("SELECT * FROM firms WHERE id = ?").bind(Number(fid)).first();
  if (!cur) fail(404, "Firma tidak dijumpai.");
  // Tetapkan daerah sahaja: dibenarkan kepada Sekretariat dan PM/APM program yang firma ini sertai.
  if (b.only_district) {
    const progs = (await ctx.db.prepare("SELECT DISTINCT p.node_id FROM participations x JOIN programs p ON p.id = x.program_id WHERE x.firm_id = ?").bind(cur.id).all()).results;
    const ok = (ctx.perm.admin || (ctx.perm.regionAdmin && cur.state && ctx.perm.region.states.includes(cur.state))) || progs.some((x) => canProgram(ctx, x.node_id));
    if (!ok) fail(403, "Hanya Sekretariat atau PM/APM program yang firma ini sertai.");
    const dist = str(b.district, 80);
    if (!dist || !cur.state || !(await ctx.db.prepare("SELECT 1 FROM districts WHERE state = ? AND name = ?").bind(cur.state, dist).first())) fail(400, "Daerah tidak dikenali bagi negeri firma ini.");
    await ctx.db.prepare("UPDATE firms SET district = ?, updated_at = ? WHERE id = ?").bind(dist, nowIso(), cur.id).run();
    await audit(ctx, "tetapkan daerah firma", "firm", cur.id, { from: cur.district, to: dist });
    return { ok: true };
  }
  const admin = ctx.perm.admin || ctx.perm.regionAdmin;
  if (ctx.perm.regionAdmin && !ctx.perm.admin && cur.state && !ctx.perm.region.states.includes(cur.state)) fail(403, "Firma ini di luar wilayah anda.");
  if (!admin && cur.created_by !== ctx.user.id) fail(403, "Hanya Sekretariat atau pegawai yang mendaftar firma ini.");
  if (!admin) { b.contact_name = cur.contact_name; b.contact_email = cur.contact_email; }
  const f = await firmFields(ctx, b);
  if (f.ssm_no !== cur.ssm_no && await ctx.db.prepare("SELECT 1 FROM firms WHERE ssm_no = ?").bind(f.ssm_no).first()) fail(400, "Nombor SSM sudah didaftarkan.");
  await ctx.db.prepare(`UPDATE firms SET ${FCOLS.map((c) => c + " = ?").join(", ")}, updated_at = ? WHERE id = ?`).bind(...FCOLS.map((c) => f[c] === "" ? null : f[c]), nowIso(), cur.id).run();
  await audit(ctx, "kemas kini firma", "firm", cur.id, { ssm_no: f.ssm_no, chg: changes(cur, f, FCOLS.filter((c) => !c.startsWith("contact_"))) });
  return { ok: true, size: f.size };
}

function partFields(b) {
  const f = { joined_on: dateOrNull(b.joined_on, "sertai"), status: PART_STATUS.includes(b.status) ? b.status : "berdaftar", note: str(b.note, 1000) || null };
  for (const k of ["base", "post"]) {
    f[k + "_year"] = numOrNull(b[k + "_year"]); f[k + "_sales_rm"] = numOrNull(b[k + "_sales_rm"]);
    f[k + "_value_added_rm"] = numOrNull(b[k + "_value_added_rm"]); f[k + "_employees"] = numOrNull(b[k + "_employees"]);
    if (f[k + "_year"] != null && (f[k + "_year"] < 2015 || f[k + "_year"] > 2035)) fail(400, "Tahun tidak sah.");
    for (const c of ["_sales_rm", "_value_added_rm", "_employees"]) if (f[k + c] != null && f[k + c] < 0) fail(400, "Nilai tidak boleh negatif.");
    if (f[k + "_value_added_rm"] != null && f[k + "_sales_rm"] != null && f[k + "_value_added_rm"] > f[k + "_sales_rm"])
      fail(400, `${k === "base" ? "Sebelum program" : "Selepas program"}: nilai ditambah (RM ${f[k + "_value_added_rm"].toLocaleString("en-MY")}) tidak boleh melebihi jualan (RM ${f[k + "_sales_rm"].toLocaleString("en-MY")}). Semak kedua-dua medan.`);
  }
  if (f.base_year && f.post_year && f.post_year < f.base_year) fail(400, "Tahun selepas mesti sama atau selepas tahun asas.");
  return f;
}
const XCOLS = ["joined_on", "status", "base_year", "base_sales_rm", "base_value_added_rm", "base_employees", "post_year", "post_sales_rm", "post_value_added_rm", "post_employees", "note"];
async function addParticipant(ctx, [pid], b) {
  const p = await programOf(ctx, pid);
  needProgram(ctx, p.node_id);
  const firm = await ctx.db.prepare("SELECT id FROM firms WHERE id = ?").bind(Number(b.firm_id)).first();
  if (!firm) fail(400, "Pilih firma yang telah didaftarkan.");
  if (await ctx.db.prepare("SELECT 1 FROM participations WHERE program_id = ? AND firm_id = ?").bind(p.id, firm.id).first()) fail(400, "Firma ini sudah dalam program.");
  const f = partFields(b);
  await ctx.db.prepare(`INSERT INTO participations(program_id, firm_id, ${XCOLS.join(", ")}, by_user, at) VALUES (?, ?, ${XCOLS.map(() => "?").join(", ")}, ?, ?)`)
    .bind(p.id, firm.id, ...XCOLS.map((c) => f[c]), ctx.user.id, nowIso()).run();
  await audit(ctx, "tambah peserta", "node", p.node_id, { program: p.code, firm_id: firm.id });
  return { ok: true };
}
async function partOf(ctx, xid) {
  const x = await ctx.db.prepare("SELECT x.*, p.node_id, p.code, f.name AS firm_name FROM participations x JOIN programs p ON p.id = x.program_id JOIN firms f ON f.id = x.firm_id WHERE x.id = ?").bind(Number(xid)).first();
  if (!x) fail(404, "Penyertaan tidak dijumpai.");
  needProgram(ctx, x.node_id);
  return x;
}
async function putParticipant(ctx, [xid], b) {
  const x = await partOf(ctx, xid);
  const f = partFields(b);
  await ctx.db.prepare(`UPDATE participations SET ${XCOLS.map((c) => c + " = ?").join(", ")}, by_user = ?, at = ? WHERE id = ?`).bind(...XCOLS.map((c) => f[c]), ctx.user.id, nowIso(), x.id).run();
  await audit(ctx, "kemas kini peserta", "node", x.node_id, { program: x.code, firm: x.firm_name, chg: changes(x, f, XCOLS) });
  return { ok: true };
}
async function delParticipant(ctx, [xid]) {
  const x = await partOf(ctx, xid);
  await ctx.db.prepare("DELETE FROM participations WHERE id = ?").bind(x.id).run();
  await audit(ctx, "keluarkan peserta", "node", x.node_id, { program: x.code, firm: x.firm_name });
  return { ok: true };
}


// ---------- senarai program, KPI SMART program dan kelengkapan data ----------
// Data penyertaan lengkap = data asas (tahun, nilai ditambah, pekerja); program/penyertaan tamat juga perlu data selepas.
function gapsOf(x) {
  const g = [];
  if (!x.district) g.push("daerah");
  if (!x.msic_section) g.push("MSIC");
  if (x.base_value_added_rm == null || !x.base_employees) g.push("data asas");
  if (x.status === "tamat" && (x.post_value_added_rm == null || !x.post_employees)) g.push("data selepas");
  return g;
}
const pkpiPct = (k) => (k.actual == null || !k.target ? null : k.direction === "turun" ? (k.actual > 0 ? Math.round((k.target / k.actual) * 100) : 100) : Math.round((k.actual / k.target) * 100));
async function programKpis(db, ids) {
  if (!ids.length) return [];
  const q = ids.map(() => "?").join(",");
  return (await db.prepare(`SELECT pk.*, k.name AS link_name, k.unit AS link_unit, k.node_id AS link_node FROM program_kpis pk LEFT JOIN kpis k ON k.id = pk.link_kpi_id
    WHERE pk.program_id IN (${q}) ORDER BY pk.program_id, pk.sort, pk.id`).bind(...ids).all()).results.map((k) => ({ ...k, pct: pkpiPct(k) }));
}
async function listPrograms(ctx) {
  const db = ctx.db, p = ctx.perm;
  const [pr, nodes, parts] = await Promise.all([
    db.prepare(`SELECT p.*, a.short AS agency_short, a.name AS agency_name FROM programs p LEFT JOIN agencies a ON a.code = p.agency_code ORDER BY p.node_id, p.start_date, p.code`).all(),
    db.prepare("SELECT id, level, parent, name, state FROM nodes").all(),
    db.prepare(`SELECT x.program_id, x.status, x.base_value_added_rm, x.base_employees, x.post_value_added_rm, x.post_employees, f.district, f.msic_section
      FROM participations x JOIN firms f ON f.id = x.firm_id`).all(),
  ]);
  const nm = new Map(nodes.results.map((n) => [n.id, n]));
  const list = pr.results.filter((x) => p.seesFull(x.node_id));
  const kp = await programKpis(db, list.map((x) => x.id));
  const byP = new Map();
  for (const x of parts.results) { if (!byP.has(x.program_id)) byP.set(x.program_id, []); byP.get(x.program_id).push(x); }
  const programs = list.map((x) => {
    const ps = (byP.get(x.id) || []).filter((y) => y.status !== "tarik diri");
    const ks = kp.filter((k) => k.program_id === x.id);
    const kv = ks.map((k) => k.pct).filter((v) => v != null);
    const n = nm.get(x.node_id) || {};
    return { ...x, links: ks.filter((k) => k.link_kpi_id).map((k) => ({ kpi: k.link_kpi_id, actual: k.actual, target: k.target })), node_name: n.name, teras: x.node_id.split(".")[0], agenda: x.node_id.split(".").slice(0, 2).join("."), node_state: n.state,
      firms: ps.length, incomplete: ps.filter((y) => gapsOf(y).length).length, kpis: ks.length,
      kpi_pct: kv.length ? Math.round(kv.reduce((a, b) => a + Math.min(b, 150), 0) / kv.length) : null,
      can: canProgram(ctx, x.node_id) };
  });
  // Sub-inisiatif yang pengguna ini boleh tambah program.
  const canAdd = nodes.results.filter((n) => n.level === 3 && canProgram(ctx, n.id)).map((n) => ({ id: n.id, name: n.name, state: n.state }))
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  const teras = nodes.results.filter((n) => n.level === 1).map((n) => ({ id: n.id, name: n.name }));
  return { programs, canAdd, teras };
}
async function pkpiFields(ctx, b, programNode) {
  const f = { name: str(b.name, 300), unit: str(b.unit, 60), kind: b.kind === "outcome" ? "outcome" : "output", direction: b.direction === "turun" ? "turun" : "naik",
    baseline: numOrNull(b.baseline), target: numOrNull(b.target), due: dateOrNull(b.due, "sasaran"), measure: str(b.measure, 500),
    link_kpi_id: b.link_kpi_id ? Number(b.link_kpi_id) : null };
  if (!f.name) fail(400, "Nyatakan KPI (apa yang diukur).");
  if (f.target == null) fail(400, "Sasaran KPI diperlukan.");
  if (!f.due) fail(400, "Tarikh sasaran diperlukan (KPI mesti bertempoh).");
  if (f.link_kpi_id && !(await ctx.db.prepare("SELECT 1 FROM kpis WHERE id = ? AND node_id = ?").bind(f.link_kpi_id, programNode).first())) fail(400, "KPI sub-inisiatif yang dipautkan tidak sah.");
  return f;
}
const PKCOLS = ["name", "unit", "kind", "direction", "baseline", "target", "due", "measure", "link_kpi_id"];
async function addPkpi(ctx, [pid], b) {
  const p = await programOf(ctx, pid);
  needProgram(ctx, p.node_id);
  const f = await pkpiFields(ctx, b, p.node_id);
  const n = (await ctx.db.prepare("SELECT COUNT(*) AS n FROM program_kpis WHERE program_id = ?").bind(p.id).first()).n;
  await ctx.db.prepare(`INSERT INTO program_kpis(program_id, ${PKCOLS.join(", ")}, sort, by_user, updated_at) VALUES (?, ${PKCOLS.map(() => "?").join(", ")}, ?, ?, ?)`)
    .bind(p.id, ...PKCOLS.map((c) => f[c]), n, ctx.user.id, nowIso()).run();
  await audit(ctx, "tambah KPI program", "program", p.code, { name: f.name });
  return { ok: true };
}
async function pkpiOf(ctx, kid) {
  const k = await ctx.db.prepare("SELECT pk.*, p.node_id, p.code FROM program_kpis pk JOIN programs p ON p.id = pk.program_id WHERE pk.id = ?").bind(Number(kid)).first();
  if (!k) fail(404, "KPI program tidak dijumpai.");
  needProgram(ctx, k.node_id);
  return k;
}
async function putPkpi(ctx, [kid], b) {
  const k = await pkpiOf(ctx, kid);
  if (b.only_actual) {
    const v = numOrNull(b.actual);
    await ctx.db.prepare("UPDATE program_kpis SET actual = ?, actual_at = ?, by_user = ?, updated_at = ? WHERE id = ?").bind(v, nowIso(), ctx.user.id, nowIso(), k.id).run();
    await audit(ctx, "kemas kini capaian KPI program", "program", k.code, { kpi: k.name, from: k.actual, to: v });
    return { ok: true };
  }
  const f = await pkpiFields(ctx, b, k.node_id);
  await ctx.db.prepare(`UPDATE program_kpis SET ${PKCOLS.map((c) => c + " = ?").join(", ")}, by_user = ?, updated_at = ? WHERE id = ?`).bind(...PKCOLS.map((c) => f[c]), ctx.user.id, nowIso(), k.id).run();
  await audit(ctx, "ubah KPI program", "program", k.code, { name: f.name, chg: changes(k, f, PKCOLS) });
  return { ok: true };
}
async function delPkpi(ctx, [kid]) {
  const k = await pkpiOf(ctx, kid);
  await ctx.db.prepare("DELETE FROM program_kpis WHERE id = ?").bind(k.id).run();
  await audit(ctx, "padam KPI program", "program", k.code, { name: k.name });
  return { ok: true };
}
// Senarai firma yang datanya belum lengkap, dalam program yang pengguna boleh lihat.
async function incompleteFirms(ctx) {
  needFirmAccess(ctx);
  const r = await ctx.db.prepare(`SELECT x.id, x.program_id, x.status, x.base_value_added_rm, x.base_employees, x.post_value_added_rm, x.post_employees,
      f.id AS firm_id, f.name AS firm_name, f.ssm_no, f.district, f.msic_section, f.state, p.code, p.node_id
    FROM participations x JOIN firms f ON f.id = x.firm_id JOIN programs p ON p.id = x.program_id WHERE x.status <> 'tarik diri' ORDER BY p.code, f.name`).all();
  const rows = r.results.filter((x) => ctx.perm.seesFull(x.node_id)).map((x) => ({ ...x, gaps: gapsOf(x), can: canProgram(ctx, x.node_id) })).filter((x) => x.gaps.length);
  return { rows: rows.slice(0, 500), total: rows.length };
}

// ---------- notifikasi (loceng) ----------
// Notifikasi peribadi 30 hari, dikira terus daripada data: tiada jadual berasingan untuk diselenggara.
async function notifs(ctx) {
  const db = ctx.db, p = ctx.perm, T = ctx.today, uid = ctx.user.id, todayStr = dstr(T);
  const since = new Date(Date.UTC(T.y, T.m - 1, T.d) - 30 * 864e5).toISOString();
  const soon = new Date(Date.UTC(T.y, T.m - 1, T.d) + 14 * 864e5).toISOString().slice(0, 10);
  const nowAt = new Date().toISOString();
  const seen = ((await db.prepare("SELECT at FROM notif_seen WHERE user_id = ?").bind(uid).first()) || {}).at || "";
  const out = [];
  const [cm, mo, ms, ap, ps] = await Promise.all([
    db.prepare(`SELECT c.id, c.node_id, c.parent_id, c.at, c.user_id, c.body, u.name AS who, pc.user_id AS parent_user FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN comments pc ON pc.id = c.parent_id WHERE c.at >= ? AND c.user_id != ?`).bind(since, uid).all(),
    db.prepare(`SELECT k.node_id, m.year, m.month, MAX(m.at) AS at, u.name AS who FROM monthly m JOIN kpis k ON k.id = m.kpi_id LEFT JOIN users u ON u.id = m.by_user WHERE m.at >= ? AND (m.by_user IS NULL OR m.by_user != ?) GROUP BY k.node_id, m.year, m.month`).bind(since, uid).all(),
    db.prepare(`SELECT node_id, name, due, status FROM milestones WHERE status <> 'Selesai' AND due IS NOT NULL AND due <= ?`).bind(soon).all(),
    db.prepare(`SELECT a.node_id, a.role, a.start_at AS at, n.name FROM appointments a JOIN nodes n ON n.id = a.node_id WHERE a.user_id = ? AND a.end_at IS NULL AND a.start_at >= ?`).bind(uid, since).all(),
    db.prepare(`SELECT au.at, au.entity_id AS node_id, au.detail, au.user_id, u.name AS who, p.name FROM audit au LEFT JOIN users u ON u.id = au.user_id
      LEFT JOIN programs p ON p.id = json_extract(au.detail, '$.pid') WHERE au.action = 'kemas kini status program' AND au.at >= ? AND au.user_id != ?`).bind(since, uid).all(),
  ]);
  const short = (t) => (t.length > 80 ? t.slice(0, 80) + "…" : t);
  for (const c of cm.results) {
    if (p.editor(c.node_id) && !c.parent_id) out.push({ at: c.at, kind: "ulasan", text: `${c.who} memberi ulasan di ${c.node_id}: "${short(c.body)}"`, href: "#/s/" + c.node_id });
    else if (c.parent_user === uid) out.push({ at: c.at, kind: "balas", text: `${c.who} membalas ulasan anda di ${c.node_id}: "${short(c.body)}"`, href: "#/s/" + c.node_id });
  }
  for (const x of mo.results) if (!p.editor(x.node_id) && (p.manager(x.node_id) || (p.regionAdmin && p.adminOf(x.node_id))))
    out.push({ at: x.at, kind: "update", text: `${x.who || "PM/APM"} menghantar update ${MONTHS[x.month - 1]} ${x.year} bagi ${x.node_id}`, href: "#/s/" + x.node_id });
  for (const x of ms.results) if (p.editor(x.node_id))
    out.push({ at: x.due < todayStr ? nowAt : x.due + "T00:00:00Z", kind: "milestone", text: x.due < todayStr ? `Milestone lewat (sasaran ${x.due}) di ${x.node_id}: ${x.name}` : `Milestone ${x.node_id} tiba ${x.due}: ${x.name}`, href: "#/s/" + x.node_id, sticky: true });
  for (const x of ps.results) {
    let d = {}; try { d = JSON.parse(x.detail || "{}"); } catch {}
    if (!PROG_NOTIFY[d.to] || !(p.adminOf(x.node_id) || p.editor(x.node_id) || p.manager(x.node_id))) continue;
    out.push({ at: x.at, kind: d.to === "aktif" ? "lancar" : "tangguh", text: `${PROG_NOTIFY[d.to]}: ${d.code}${x.name ? " " + x.name : ""} (${x.node_id}), oleh ${x.who || "pengguna"}`, href: d.pid ? "#/p/" + d.pid : "#/s/" + x.node_id });
  }
  for (const x of ap.results) out.push({ at: x.at, kind: "lantik", text: `Anda dilantik sebagai ${x.role} ${x.node_id} ${x.name}`, href: "#/s/" + x.node_id });
  // Peringatan tarikh akhir: 5 hari terakhir sebelum tarikh akhir, jika update bulan semasa belum dihantar.
  const per = currentPeriod(T, ctx.DL), due = Date.UTC(per.due.y, per.due.m - 1, per.due.d), left = Math.round((due - Date.UTC(T.y, T.m - 1, T.d)) / 864e5);
  const mine = p.appts.filter((a) => levelOf(a.node_id) === 3).map((a) => a.node_id);
  if (mine.length && left >= 0 && left <= 5) {
    const q = mine.map(() => "?").join(",");
    const done = new Set((await db.prepare(`SELECT DISTINCT k.node_id FROM monthly m JOIN kpis k ON k.id = m.kpi_id WHERE m.year = ? AND m.month = ? AND k.node_id IN (${q})`).bind(per.y, per.m, ...mine).all()).results.map((r) => r.node_id));
    for (const id of [...new Set(mine)]) if (!done.has(id))
      out.push({ at: nowAt, kind: "tarikh", text: `Update ${MONTHS[per.m - 1]} ${per.y} bagi ${id} perlu dihantar dalam ${left} hari (${per.due.d} ${MONTHS[per.due.m - 1]})`, href: "#/s/" + id, sticky: true });
  }
  if (p.exec || p.admin) {
    const subs = (await db.prepare("SELECT COUNT(*) AS n FROM nodes WHERE level = 3").first()).n;
    const sent = (await db.prepare(`SELECT COUNT(DISTINCT k.node_id) AS n FROM monthly m JOIN kpis k ON k.id = m.kpi_id WHERE m.year = ? AND m.month = ?`).bind(per.y, per.m).first()).n;
    out.push({ at: nowAt, kind: "ringkasan", text: `Update ${MONTHS[per.m - 1]} ${per.y}: ${sent} daripada ${subs} sub-inisiatif sudah dihantar (tarikh akhir ${per.due.d} ${MONTHS[per.due.m - 1]})`, href: "#/pantau", sticky: true });
  }
  const items = out.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 40).map((x) => ({ ...x, unread: x.sticky ? false : x.at > seen }));
  return { items, unread: items.filter((x) => x.unread).length, seen };
}
async function notifsSeen(ctx) {
  await ctx.db.prepare("INSERT INTO notif_seen(user_id, at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET at = excluded.at").bind(ctx.user.id, nowIso()).run();
  return { ok: true };
}

// ---------- log audit (Sekretariat nasional) ----------
async function auditLog(ctx) {
  needAdmin(ctx);
  const sp = ctx.url.searchParams, q = str(sp.get("q"), 100), act = str(sp.get("action"), 60), from = str(sp.get("from"), 10), to = str(sp.get("to"), 10);
  const page = Math.max(0, Number(sp.get("page")) || 0), size = 100;
  const where = [], args = [];
  if (q) { where.push("(u.name LIKE ? OR u.email LIKE ? OR a.entity_id LIKE ? OR a.detail LIKE ?)"); args.push(...Array(4).fill("%" + q + "%")); }
  if (act) { where.push("a.action = ?"); args.push(act); }
  if (DATE_RE.test(from)) { where.push("a.at >= ?"); args.push(from); }
  if (DATE_RE.test(to)) { where.push("a.at < date(?, '+1 day')"); args.push(to); }
  const W = where.length ? "WHERE " + where.join(" AND ") : "";
  const [rows, tot, acts] = await Promise.all([
    ctx.db.prepare(`SELECT a.id, a.at, a.action, a.entity, a.entity_id, a.detail, u.name, u.email FROM audit a LEFT JOIN users u ON u.id = a.user_id ${W} ORDER BY a.at DESC, a.id DESC LIMIT ${size} OFFSET ${page * size}`).bind(...args).all(),
    ctx.db.prepare(`SELECT COUNT(*) AS n FROM audit a LEFT JOIN users u ON u.id = a.user_id ${W}`).bind(...args).first(),
    ctx.db.prepare("SELECT action, COUNT(*) AS n FROM audit GROUP BY action ORDER BY action").all(),
  ]);
  // Paut entiti kepada nod: KPI -> sub-inisiatif.
  const kids = [...new Set(rows.results.filter((r) => r.entity === "kpi").map((r) => Number(r.entity_id)))];
  const kmap = new Map();
  if (kids.length) for (const k of (await ctx.db.prepare(`SELECT id, node_id, name FROM kpis WHERE id IN (${kids.map(() => "?").join(",")})`).bind(...kids).all()).results) kmap.set(String(k.id), k);
  return { rows: rows.results.map((r) => ({ ...r, kpi: r.entity === "kpi" ? kmap.get(r.entity_id) || null : null })), total: tot.n, page, size, actions: acts.results };
}

// ---------- peta liputan daerah ----------
async function mapData(ctx, [st]) {
  st = String(st).toUpperCase();
  if (!GEO[st]) fail(404, "Peta negeri ini belum tersedia.");
  const r = await ctx.db.prepare(`SELECT f.id AS firm_id, f.district, x.status, x.base_value_added_rm, x.base_employees, x.post_value_added_rm, x.post_employees,
      f.size, p.id AS program_id, p.code, p.name, p.status AS status_p, p.node_id FROM participations x JOIN firms f ON f.id = x.firm_id JOIN programs p ON p.id = x.program_id
    WHERE f.state = ? AND x.status <> 'tarik diri'`).bind(st).all();
  const rows = r.results.filter((x) => ctx.perm.seesFull(x.node_id));
  // Capaian KPI program (purata % semua KPI program, dihadkan 150%) untuk mewarnakan peta ikut prestasi.
  const pids = [...new Set(rows.map((x) => x.program_id))];
  const kp = pids.length ? await programKpis(ctx.db, pids) : [];
  const kpiOf = new Map(pids.map((id) => { const v = kp.filter((k) => k.program_id === id && k.pct != null).map((k) => Math.min(k.pct, 150)); return [id, v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null]; }));
  const by = new Map(GEO[st].districts.map((d) => [d.name, { firms: new Set(), parts: 0, progs: new Map(), ch: [], sz: new Map() }]));
  let unknown = 0;
  for (const x of rows) {
    const d = by.get(x.district);
    if (!d) { unknown++; continue; }
    d.firms.add(x.firm_id); d.parts++; d.sz.set(x.firm_id, x.size || "tiada");
    d.progs.set(x.program_id, { id: x.program_id, code: x.code, name: x.name, status: x.status_p, kpi_pct: kpiOf.get(x.program_id), can: canProgram(ctx, x.node_id), n: (d.progs.get(x.program_id)?.n || 0) + 1 });
    const c = productivityChange(x); if (c != null) d.ch.push(c);
  }
  const avgKpi = (d) => { const v = [...d.progs.values()].map((x) => x.kpi_pct).filter((x) => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const districts = [...by.entries()].map(([name, d]) => ({ name, firms: d.firms.size, participations: d.parts, programs: [...d.progs.values()].sort((a, b) => b.n - a.n), avg_kpi: avgKpi(d),
    avg_prod_change: d.ch.length ? Math.round((d.ch.reduce((a, v) => a + v, 0) / d.ch.length) * 10) / 10 : null, measured: d.ch.length, sizes: sizeCount(d.sz.values()) }));
  const allF = new Map(rows.map((x) => [x.firm_id, x.size || "tiada"]));
  const totals = { firms: allF.size, participations: rows.length, programs: new Set(rows.map((x) => x.program_id)).size, sizes: sizeCount(allF.values()) };
  return { state: st, geo: GEO[st], districts, unknown, totals, states: Object.keys(GEO) };
}

const SIZES = ["mikro", "kecil", "sederhana", "besar", "tiada"];
function sizeCount(list) { const o = Object.fromEntries(SIZES.map((k) => [k, 0])); for (const v of list) o[SIZES.includes(v) ? v : "tiada"]++; return o; }

// Butiran kawasan: satu negeri (tanpa daerah) atau satu daerah. Program, firma dan setiap penyertaan,
// supaya pengguna boleh menjejak dari peta hingga ke firma. Skop sama seperti peta (program yang pengguna nampak penuh).
async function areaData(ctx, [st, dist]) {
  st = String(st).toUpperCase();
  if (!GEO[st]) fail(404, "Negeri ini tiada dalam peta.");
  if (dist && !GEO[st].districts.some((d) => d.name === dist)) fail(404, "Daerah tidak dijumpai.");
  const r = await ctx.db.prepare(`SELECT x.id, x.firm_id, x.status, x.joined_on, x.base_value_added_rm, x.base_employees, x.post_value_added_rm, x.post_employees,
      f.name AS firm_name, f.ssm_no, f.size, f.district, f.msic_section, f.bumiputera, p.id AS program_id, p.code, p.name AS program_name, p.status AS status_p, p.node_id
    FROM participations x JOIN firms f ON f.id = x.firm_id JOIN programs p ON p.id = x.program_id
    WHERE f.state = ? ${dist ? "AND f.district = ?" : ""} AND x.status <> 'tarik diri' ORDER BY f.name`).bind(...(dist ? [st, dist] : [st])).all();
  const rows = r.results.filter((x) => ctx.perm.seesFull(x.node_id)).map((x) => ({ ...x, prod_change: productivityChange(x) }));
  const pids = [...new Set(rows.map((x) => x.program_id))];
  const kp = pids.length ? await programKpis(ctx.db, pids) : [];
  const kpct = (id) => { const v = kp.filter((k) => k.program_id === id && k.pct != null).map((k) => Math.min(k.pct, 150)); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const progs = new Map(), firms = new Map();
  for (const x of rows) {
    const p = progs.get(x.program_id) || { id: x.program_id, code: x.code, name: x.program_name, status: x.status_p, node_id: x.node_id, kpi_pct: kpct(x.program_id), firms: 0, sizes: new Map() };
    p.firms++; p.sizes.set(x.firm_id, x.size || "tiada"); progs.set(x.program_id, p);
    const f = firms.get(x.firm_id) || { id: x.firm_id, name: x.firm_name, ssm_no: x.ssm_no, size: x.size, district: x.district, msic_section: x.msic_section, bumiputera: x.bumiputera, programs: [], ch: [] };
    f.programs.push({ id: x.program_id, code: x.code }); if (x.prod_change != null) f.ch.push(x.prod_change); firms.set(x.firm_id, f);
  }
  const ch = rows.map((x) => x.prod_change).filter((v) => v != null);
  const avg = (a) => (a.length ? Math.round((a.reduce((s, v) => s + v, 0) / a.length) * 10) / 10 : null);
  const kv = [...progs.values()].map((p) => p.kpi_pct).filter((v) => v != null);
  return { state: st, state_name: { PNG: "Pulau Pinang", KDH: "Kedah", PLS: "Perlis" }[st] || st, district: dist || null,
    districts: dist ? null : GEO[st].districts.map((d) => d.name),
    summary: { firms: firms.size, participations: rows.length, programs: progs.size, measured: ch.length, avg_prod_change: avg(ch), improved: ch.filter((v) => v > 0).length,
      avg_kpi: kv.length ? Math.round(kv.reduce((a, b) => a + b, 0) / kv.length) : null, bumiputera: [...firms.values()].filter((f) => f.bumiputera).length, sizes: sizeCount([...firms.values()].map((f) => f.size)) },
    programs: [...progs.values()].map((p) => ({ ...p, sizes: sizeCount(p.sizes.values()) })).sort((a, b) => b.firms - a.firms),
    firms: [...firms.values()].map((f) => ({ ...f, prod_change: avg(f.ch), ch: undefined })),
    participations: rows.map((x) => ({ id: x.id, firm_id: x.firm_id, firm_name: x.firm_name, size: x.size, district: x.district, program_id: x.program_id, code: x.code, program_name: x.program_name, status: x.status, joined_on: x.joined_on, prod_change: x.prod_change })) };
}

// ---------- objektif dan agenda acara program ----------
// Templat ikut jenis penyampaian program. Draf mengekalkan slot masa; aktiviti dibiarkan kosong untuk diisi PM/APM.
// Objektif dijana daripada data program (firma, lokasi, KPI SMART, sub-inisiatif) dan boleh diubah.
const EV_SUB = "KAJIAN KERANGKA DAN PELAN HALA TUJU PRODUKTIVITI NASIONAL 2035";
const S_ = (time) => ({ time, title: "", who: "", desc: "", kind: "sesi" });
const R_ = (time) => ({ time, title: "Rehat", who: "", desc: "", kind: "rehat" });
const T_ = (time, title) => ({ time, title, who: "", desc: "", kind: "tamat" });
const DAY_FULL = (last, n) => [S_("8.30 pagi"), S_("9.00 pagi"), S_("9.15 pagi"), R_("10.30 pagi"), S_("10.45 pagi"), R_("1.00 tengah hari"), S_("2.30 petang"), T_(last ? "4.30 petang" : "5.00 petang", last ? "Sesi Tamat" : `Hari ${n} Tamat`)];
const EV_TPL = {
  diagnostik: { label: "Diagnostik (2 hari)", prefix: "BENGKEL DIAGNOSTIK PRODUKTIVITI", days: 2 },
  latihan: { label: "Latihan (1 hari)", prefix: "PROGRAM LATIHAN", days: 1 },
  "khidmat nasihat": { label: "Khidmat nasihat (1 hari)", prefix: "SESI KHIDMAT NASIHAT", days: 1 },
  bengkel: { label: "Bengkel penyelarasan (3 hari)", prefix: "BENGKEL PENYELARASAN", days: 3 },
  lain: { label: "Umum (1 hari)", prefix: "PROGRAM", days: 1 },
};
const BULAN = ["Januari", "Februari", "Mac", "April", "Mei", "Jun", "Julai", "Ogos", "September", "Oktober", "November", "Disember"];
const tarikhMs = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ""); return m ? `${Number(m[3])} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : d || ""; };
const HARI = ["Pertama", "Kedua", "Ketiga", "Keempat", "Kelima"];
const tplOf = (delivery) => (EV_TPL[delivery] ? delivery : "lain");
async function eventDraft(ctx, p, tplKey) {
  const db = ctx.db, tk = EV_TPL[tplKey] ? tplKey : tplOf(p.delivery), T = EV_TPL[tk];
  const st = p.state ? ((await db.prepare("SELECT name FROM states WHERE code = ?").bind(p.state).first()) || {}).name : null;
  // Lokasi: daerah yang paling ramai firma peserta, kemudian negeri program.
  const top = await db.prepare(`SELECT f.district, COUNT(*) AS n FROM participations x JOIN firms f ON f.id = x.firm_id WHERE x.program_id = ? AND f.district IS NOT NULL GROUP BY f.district ORDER BY n DESC LIMIT 1`).bind(p.id).first();
  const firms = (await db.prepare("SELECT COUNT(*) AS n FROM participations WHERE program_id = ? AND status <> 'tarik diri'").bind(p.id).first()).n;
  const kp = (await programKpis(db, [p.id]))[0];
  const where = [top && top.district, st].filter(Boolean).join(", ");
  const n = p.target_firms || firms;
  const objectives = [
    `Melaksanakan ${p.delivery === "lain" ? "program" : p.delivery} ${p.name} kepada ${n ? n + " " : ""}firma peserta${where ? " di " + where : ""};`,
    `Mengenal pasti jurang produktiviti dan keperluan penambahbaikan firma peserta berdasarkan data jualan, nilai ditambah dan bilangan pekerja;`,
    kp ? `Mencapai sasaran KPI program: ${kp.name} (${kp.target}${kp.unit ? " " + kp.unit : ""}) menjelang ${tarikhMs(kp.due)}; dan` : `Menetapkan sasaran dan tindakan susulan bagi setiap firma peserta; dan`,
    `Menyumbang kepada sub-inisiatif ${p.node_id} di bawah Kajian Kerangka dan Pelan Hala Tuju Produktiviti Nasional 2035.`,
  ];
  const from = p.start_date || dstr(myToday());
  const add = (d, k) => { const [y, m, dd] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd + k)).toISOString().slice(0, 10); };
  const days = Array.from({ length: T.days }, (_, i) => ({ date: add(from, i), rows: DAY_FULL(i === T.days - 1, HARI[i]) }));
  return { title: `${T.prefix}: ${p.name}`.toUpperCase(), subtitle: EV_SUB, venue: where,
    date_from: from, date_to: days[days.length - 1].date, objectives, days, template: tk };
}
const evOut = (e) => ({ ...e, objectives: JSON.parse(e.objectives || "[]"), days: JSON.parse(e.days || "[]") });
async function listEvents(ctx, [pid]) {
  const p = await programOf(ctx, pid);
  if (!ctx.perm.seesFull(p.node_id)) fail(403, "Anda tiada akses kepada program ini.");
  const r = await ctx.db.prepare("SELECT * FROM program_events WHERE program_id = ? ORDER BY date_from, id").bind(p.id).all();
  return { events: r.results.map(evOut), can: canProgram(ctx, p.node_id), templates: Object.entries(EV_TPL).map(([k, v]) => ({ key: k, label: v.label })), suggested: tplOf(p.delivery) };
}
async function addEvent(ctx, [pid], b) {
  const p = await programOf(ctx, pid);
  needProgram(ctx, p.node_id);
  const d = await eventDraft(ctx, p, b.template);
  const r = await ctx.db.prepare(`INSERT INTO program_events(program_id, title, subtitle, venue, date_from, date_to, objectives, days, template, status, by_user, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draf', ?, ?)`).bind(p.id, d.title, d.subtitle, d.venue, d.date_from, d.date_to, JSON.stringify(d.objectives), JSON.stringify(d.days), d.template, ctx.user.id, nowIso()).run();
  await audit(ctx, "jana agenda", "node", p.node_id, { code: p.code });
  return { ok: true, id: r.meta.last_row_id };
}
async function eventOf(ctx, eid) {
  const e = await ctx.db.prepare("SELECT * FROM program_events WHERE id = ?").bind(Number(eid)).first();
  if (!e) fail(404, "Acara tidak dijumpai.");
  const p = await programOf(ctx, e.program_id);
  needProgram(ctx, p.node_id);
  return { e, p };
}
async function putEvent(ctx, [eid], b) {
  const { e, p } = await eventOf(ctx, eid);
  if (b.status && !["draf", "muktamad"].includes(b.status)) fail(400, "Status tidak sah.");
  if (b.only_status) {
    await ctx.db.prepare("UPDATE program_events SET status = ?, updated_at = ? WHERE id = ?").bind(b.status, nowIso(), e.id).run();
    await audit(ctx, b.status === "muktamad" ? "muktamadkan agenda" : "buka semula agenda", "node", p.node_id, { code: p.code, event: e.id });
    return { ok: true };
  }
  if (e.status === "muktamad") fail(400, "Agenda sudah dimuktamadkan. Buka semula dahulu untuk mengubah.");
  if (b.regen) {
    const d = await eventDraft(ctx, p, b.template || e.template);
    await ctx.db.prepare("UPDATE program_events SET title=?, subtitle=?, venue=?, date_from=?, date_to=?, objectives=?, days=?, template=?, updated_at=? WHERE id=?")
      .bind(d.title, d.subtitle, d.venue, d.date_from, d.date_to, JSON.stringify(d.objectives), JSON.stringify(d.days), d.template, nowIso(), e.id).run();
    return { ok: true };
  }
  const txt = (v, n) => str(v, n);
  const objectives = (Array.isArray(b.objectives) ? b.objectives : []).map((x) => txt(x, 600)).filter(Boolean).slice(0, 12);
  const days = (Array.isArray(b.days) ? b.days : []).slice(0, 7).map((d) => ({ date: /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : null,
    rows: (Array.isArray(d.rows) ? d.rows : []).slice(0, 30).map((x) => ({ time: txt(x.time, 40), title: txt(x.title, 300), who: txt(x.who, 300), desc: txt(x.desc, 1500), kind: ["sesi", "rehat", "tamat"].includes(x.kind) ? x.kind : "sesi" })) }));
  const df = /^\d{4}-\d{2}-\d{2}$/.test(b.date_from) ? b.date_from : null, dt = /^\d{4}-\d{2}-\d{2}$/.test(b.date_to) ? b.date_to : df;
  if (!txt(b.title, 400)) fail(400, "Tajuk acara diperlukan.");
  await ctx.db.prepare("UPDATE program_events SET title=?, subtitle=?, venue=?, date_from=?, date_to=?, objectives=?, days=?, status=?, by_user=?, updated_at=? WHERE id=?")
    .bind(txt(b.title, 400), txt(b.subtitle, 300), txt(b.venue, 300), df, dt, JSON.stringify(objectives), JSON.stringify(days), b.status || "draf", ctx.user.id, nowIso(), e.id).run();
  await audit(ctx, b.status === "muktamad" ? "muktamadkan agenda" : "kemas kini agenda", "node", p.node_id, { code: p.code, event: e.id });
  return { ok: true };
}
async function delEvent(ctx, [eid]) {
  const { e, p } = await eventOf(ctx, eid);
  await ctx.db.prepare("DELETE FROM program_events WHERE id = ?").bind(e.id).run();
  await audit(ctx, "padam agenda", "node", p.node_id, { code: p.code, title: e.title });
  return { ok: true };
}

// ---------- halaman utama: tindakan, kemas kini, kemajuan teras, milestone ----------

// ---------- papan pemuka pengurusan ----------
// Untuk Sekretariat, pengurusan atasan dan pengurus teras/agenda: prestasi PM/APM setiap sub-inisiatif,
// kedudukan program (atas landasan atau tidak) dan laporan/catatan terkini daripada PM/APM.
// Siri % capaian KPI utama (kumulatif) bagi bulan 1..n, untuk trend dan perubahan berbanding bulan lepas.
function pctSeries(data, id, Y, n) {
  const ks = data.kpis.get(id) || [], pk = ks.find((k) => k.is_primary) || ks[0], tg = pk ? data.targets.get(pk.id) : null;
  const out = [];
  for (let mo = 1; mo <= n; mo++) {
    if (!pk || !tg) { out.push({ m: mo, pct: null }); continue; }
    const rows = (data.monthly.get(pk.id) || []).filter((r) => r.year === Y && r.month <= mo);
    const pc = rows.length ? pctOf(pk.direction, ytd(pk.type, rows), tg) : null;
    out.push({ m: mo, pct: pc == null ? null : Math.round(Math.min(pc, 150)) });
  }
  return out;
}

// ---------- Ringkasan mingguan kepada pengurus (setiap Isnin melalui cron, atau "hantar kepada saya") ----------
function digestFor(data, subs, T, DL, appUrl, scopeTxt) {
  const ms = subs.map((n) => ({ n, m: metrics(data, n.id, T, DL) }));
  const late = ms.filter((x) => x.m.late.lv > 0).sort((a, b) => b.m.late.lv - a.m.late.lv);
  const gap = (x) => (x.m.pct == null ? 999 : x.m.pct - x.m.expected);
  const worst = ms.filter((x) => x.m.pct != null && gap(x) < 0).sort((a, b) => gap(a) - gap(b)).slice(0, 5);
  const ok = ms.filter((x) => x.m.status[1] === "ok").length;
  const pv = ms.filter((x) => x.m.pct != null), avg = pv.length ? Math.round(pv.reduce((a, x) => a + Math.min(x.m.pct, 150), 0) / pv.length) : null;
  const exp = ms[0] ? ms[0].m.expected : 0;
  const lines = [
    `Ringkasan mingguan ${scopeTxt} (${dstr(T)})`, "",
    `- Sub-inisiatif dalam skop: ${ms.length}`,
    `- Purata capaian KPI utama: ${avg == null ? "-" : avg + "%"} (jangkaan ${exp}%)`,
    `- Ikut jadual: ${ok} daripada ${ms.length}`,
    `- PM/APM lewat lapor: ${late.length}${late.filter((x) => x.m.late.lv >= 2).length ? ` (${late.filter((x) => x.m.late.lv >= 2).length} lewat 2 bulan atau lebih)` : ""}`, "",
  ];
  if (worst.length) { lines.push("5 sub-inisiatif paling ketinggalan:"); for (const x of worst) lines.push(`  ${x.n.id} ${x.n.name}: ${x.m.pct}% (jangkaan ${x.m.expected}%)`); lines.push(""); }
  if (late.length) { lines.push("Laporan bulanan tertunggak:"); for (const x of late.slice(0, 15)) lines.push(`  ${x.n.id}: ${x.m.late.missing.map((y) => MONTHS[y.m - 1] + " " + y.y).join(", ")}`); if (late.length > 15) lines.push(`  ... dan ${late.length - 15} lagi`); lines.push(""); }
  lines.push(`Buka dashboard: ${appUrl}/#/?tab=pm&f=late`);
  return { subject: `[MPC] Ringkasan mingguan ${scopeTxt}: ${late.length} lewat lapor, ${worst.length ? worst.length + " paling ketinggalan" : "tiada yang ketinggalan"}`, body: "Salam sejahtera,\n\n" + lines.join("\n") + sign_off, late: late.length };
}
async function runDigest(env, db, url, { onlyUser = null, force = false } = {}) {
  const settings = await getSettings(db), DL = settings.deadline_day, T = myToday();
  const dow = new Date(Date.UTC(T.y, T.m - 1, T.d)).getUTCDay();
  if (!force && dow !== 1) return { sent: 0, skipped: "bukan Isnin" };
  const appUrl = (env.APP_URL || (url ? url.origin : "")).replace(/\/$/, "");
  const data = await loadAll(db, T.y);
  const r = await db.prepare(`SELECT a.node_id, u.id AS uid, u.email, u.name FROM appointments a JOIN users u ON u.id = a.user_id WHERE a.end_at IS NULL AND u.active = 1`).all();
  const by = new Map();
  for (const a of r.results) { if (levelOf(a.node_id) >= 3 || (onlyUser && a.uid !== onlyUser)) continue; const o = by.get(a.uid) || { ...a, nodes: [] }; o.nodes.push(a.node_id); by.set(a.uid, o); }
  let sent = 0;
  for (const u of by.values()) {
    if (!force) { const done = await db.prepare("SELECT 1 FROM audit WHERE action = 'ringkasan mingguan' AND entity_id = ? AND at >= ?").bind(String(u.uid), dstr(T)).first(); if (done) continue; }
    const subs = data.nodes.filter((n) => n.level === 3 && u.nodes.some((x) => covers(x, n.id)));
    if (!subs.length) continue;
    const d = digestFor(data, subs, T, DL, appUrl, u.nodes.map((x) => (levelOf(x) === 1 ? "Teras " : "Agenda ") + x).join(", "));
    await sendMail(env, db, [u.email], d.subject, d.body);
    await db.prepare("INSERT INTO audit(at, user_id, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)").bind(nowIso(), u.uid, "ringkasan mingguan", "digest", String(u.uid), JSON.stringify({ subs: subs.length, late: d.late })).run();
    sent++;
  }
  return { sent };
}
// Hantar ringkasan kepada diri sendiri (pengurus: skop pelantikan; Sekretariat/pengurusan atasan: semua yang dilihat).
async function digestMe(ctx) {
  const p = ctx.perm;
  if (!isMgmt(p)) fail(403, "Hanya pengurusan.");
  const data = await loadAll(ctx.db, ctx.today.y);
  const subs = data.nodes.filter((n) => n.level === 3 && p.seesFull(n.id));
  const appUrl = (ctx.env.APP_URL || ctx.url.origin).replace(/\/$/, "");
  const d = digestFor(data, subs, ctx.today, ctx.DL, appUrl, p.admin ? "nasional" : p.regionAdmin ? "wilayah " + ((p.region && p.region.code) || "") : "skop anda");
  await sendMail(ctx.env, ctx.db, [ctx.user.email], d.subject, d.body);
  return { ok: true, to: ctx.user.email, subject: d.subject, body: d.body, mailReady: mailReady(ctx.env) };
}
const isMgmt = (p) => p.admin || p.regionAdmin || !!p.exec || isManagerUser(p);
function progTrack(x, pct, todayStr) {
  if (x.status === "ditangguh") return ["Ditangguh", "bad"];
  if (x.status === "dirancang") return ["Belum mula", "none"];
  if (x.status === "selesai") return pct == null || pct >= 90 ? ["Selesai", "ok"] : ["Selesai bawah sasaran", "warn"];
  if (x.end_date && x.end_date < todayStr) return ["Lewat tarikh tamat", "bad"];
  const t0 = Date.parse(x.start_date || todayStr), t1 = Date.parse(x.end_date || todayStr), now = Date.parse(todayStr);
  const time = t1 > t0 ? Math.max(0, Math.min(100, Math.round(((now - t0) / (t1 - t0)) * 100))) : 100;
  if (pct == null) return ["Tiada data KPI", "none", time];
  if (pct >= time - 10) return ["Atas landasan", "ok", time];
  if (pct >= time - 25) return ["Perlu perhatian", "warn", time];
  return ["Ketinggalan", "bad", time];
}
async function mgmtData(ctx) {
  const db = ctx.db, p = ctx.perm, T = ctx.today, todayStr = dstr(T);
  if (!isMgmt(p)) fail(403, "Hanya pengurusan.");
  const data = await loadAll(db, T.y);
  const subs = data.nodes.filter((n) => n.level === 3 && p.seesFull(n.id));
  const ids = new Set(subs.map((n) => n.id));
  const allow = remindAllow(p);
  const [ms, last, notes, cms, prs, parts, rem] = await Promise.all([
    db.prepare("SELECT node_id, status, due FROM milestones").all(),
    db.prepare("SELECT k.node_id, MAX(m.at) AS at FROM monthly m JOIN kpis k ON k.id = m.kpi_id GROUP BY k.node_id").all(),
    db.prepare(`SELECT k.node_id, k.name AS kpi, k.unit, m.year, m.month, m.value, m.note, m.at, u.name AS who FROM monthly m JOIN kpis k ON k.id = m.kpi_id
      LEFT JOIN users u ON u.id = m.by_user WHERE m.note IS NOT NULL AND m.note <> '' ORDER BY m.at DESC LIMIT 300`).all(),
    db.prepare(`SELECT c.id, c.node_id, c.parent_id, c.role_label, c.body, c.at, u.name AS who FROM comments c JOIN users u ON u.id = c.user_id ORDER BY c.at DESC LIMIT 400`).all(),
    db.prepare("SELECT id, node_id, code, name, status, start_date, end_date, target_firms FROM programs ORDER BY node_id, start_date").all(),
    db.prepare(`SELECT x.program_id, x.status, x.base_value_added_rm, x.base_employees, x.post_value_added_rm, x.post_employees, f.district, f.msic_section
      FROM participations x JOIN firms f ON f.id = x.firm_id`).all(),
    db.prepare("SELECT node_id, MAX(at) AS at FROM reminders WHERE kind IN ('lewat1','lewat2') GROUP BY node_id").all(),
  ]);
  const lastAt = new Map(last.results.map((x) => [x.node_id, x.at]));
  const remAt = new Map(rem.results.map((x) => [x.node_id, x.at]));
  const msBy = new Map();
  for (const x of ms.results) { if (!ids.has(x.node_id)) continue; const o = msBy.get(x.node_id) || { total: 0, done: 0, late: 0 }; o.total++; if (x.status === "Selesai") o.done++; else if (x.due && x.due < todayStr) o.late++; msBy.set(x.node_id, o); }
  // program
  const progs = prs.results.filter((x) => ids.has(x.node_id));
  const kp = await programKpis(db, progs.map((x) => x.id));
  const byP = new Map();
  for (const x of parts.results) { if (!byP.has(x.program_id)) byP.set(x.program_id, []); byP.get(x.program_id).push(x); }
  const programs = progs.map((x) => {
    const kv = kp.filter((k) => k.program_id === x.id).map((k) => k.pct).filter((v) => v != null);
    const pct = kv.length ? Math.round(kv.reduce((a, b) => a + Math.min(b, 150), 0) / kv.length) : null;
    const ps = (byP.get(x.id) || []).filter((y) => y.status !== "tarik diri");
    const [track, cls, time] = progTrack(x, pct, todayStr);
    return { id: x.id, code: x.code, name: x.name, node_id: x.node_id, status: x.status, start: x.start_date, end: x.end_date, pct, time: time ?? null, track, cls,
      firms: ps.length, target_firms: x.target_firms, incomplete: ps.filter((y) => gapsOf(y).length).length };
  });
  const progBy = new Map();
  for (const x of programs) { const o = progBy.get(x.node_id) || { n: 0, off: 0 }; o.n++; if (x.cls === "bad" || x.cls === "warn") o.off++; progBy.set(x.node_id, o); }
  // sub-inisiatif dan PM/APM
  const nNow = Math.min(12, T.m);
  const rows = subs.map((n) => {
    const m = metrics(data, n.id, T, ctx.DL), g = managersOf(data, n.id);
    const r0 = { id: n.id, name: n.name, state: n.state, pm: g.pm && { name: g.pm.name, org: g.pm.org }, apm: g.apm && { name: g.apm.name, org: g.apm.org },
      status: m.status, pct: m.pct, expected: m.expected, submitted: m.submitted,
      late: { lv: m.late.lv, days: m.late.days, missing: m.late.missing.map((x) => MONTHS[x.m - 1] + " " + x.y) },
      last: lastAt.get(n.id) || null, reminded: remAt.get(n.id) || null,
      ms: msBy.get(n.id) || { total: 0, done: 0, late: 0 }, progs: progBy.get(n.id) || { n: 0, off: 0 },
      canRemind: allow(n.id), canComment: p.manager(n.id), trend: pctSeries(data, n.id, T.y, nNow) };
    { const tv = r0.trend.filter((x) => x.pct != null); r0.delta = tv.length >= 2 ? tv[tv.length - 1].pct - tv[tv.length - 2].pct : null; }
    return r0;
  });
  // Laporan PM/APM: catatan bulanan dan balasan kepada ulasan; ulasan pengurus yang belum dibalas.
  const nameOf = new Map(data.nodes.map((n) => [n.id, n.name]));
  const replied = new Set(cms.results.filter((c) => c.parent_id).map((c) => c.parent_id));
  const feed = [];
  for (const x of notes.results) if (ids.has(x.node_id)) feed.push({ kind: "catatan", node: x.node_id, node_name: nameOf.get(x.node_id), at: x.at, who: x.who, period: MONTHS[x.month - 1] + " " + x.year, kpi: x.kpi, value: x.value, unit: x.unit, text: x.note });
  for (const c of cms.results) if (ids.has(c.node_id) && c.parent_id) feed.push({ kind: "balas", node: c.node_id, node_name: nameOf.get(c.node_id), at: c.at, who: c.who, text: c.body });
  feed.sort((a, b) => (a.at < b.at ? 1 : -1));
  const open = cms.results.filter((c) => ids.has(c.node_id) && !c.parent_id && !replied.has(c.id)).map((c) => ({ id: c.id, node: c.node_id, node_name: nameOf.get(c.node_id), at: c.at, who: c.who, role: c.role_label, text: c.body }));
  // ringkasan
  const cnt = (f) => rows.filter(f).length;
  const msT = rows.reduce((a, r) => a + r.ms.total, 0), msD = rows.reduce((a, r) => a + r.ms.done, 0), msL = rows.reduce((a, r) => a + r.ms.late, 0);
  const summary = {
    subs: rows.length, ok: cnt((r) => r.status[1] === "ok"), warn: cnt((r) => r.status[1] === "warn"), bad: cnt((r) => r.status[1] === "bad"), none: cnt((r) => r.status[1] === "none"),
    reported: cnt((r) => r.submitted && !r.late.lv), late: cnt((r) => r.late.lv > 0), late2: cnt((r) => r.late.lv >= 2), noPm: cnt((r) => !r.pm || !r.apm),
    progs: programs.length, pOk: programs.filter((x) => x.cls === "ok").length, pWarn: programs.filter((x) => x.cls === "warn").length, pBad: programs.filter((x) => x.cls === "bad").length,
    msTotal: msT, msDone: msD, msLate: msL, openComments: open.length,
  };
  return { today: todayStr, at: nowIso(), summary, rows, programs, feed: feed.slice(0, 40), open, canRemind: rows.some((r) => r.canRemind) };
}

async function homeData(ctx) {
  const db = ctx.db, p = ctx.perm, T = ctx.today, Y = T.y;
  const data = await loadAll(db, Y);
  const subs = data.nodes.filter((n) => n.level === 3 && p.seesFull(n.id));
  const ids = new Set(subs.map((n) => n.id));
  const M = new Map(subs.map((n) => [n.id, metrics(data, n.id, T, ctx.DL)]));
  const nameOf = new Map(data.nodes.map((n) => [n.id, n.name]));
  const todayStr = dstr(T);
  const nDue = Math.round((expectedPct(Y, T, ctx.DL) * 12) / 100);
  const dueMonthsNow = MONTHS.map((_, i) => i + 1).filter((m) => m <= nDue);

  // Kemajuan mengikut teras (dan trend bulanan purata % capaian KPI utama berbanding sasaran setahun).
  const teras = data.nodes.filter((n) => n.level === 1).map((t) => {
    const list = subs.filter((n) => n.id.startsWith(t.id + "."));
    if (!list.length) return null;
    const ms = list.map((n) => M.get(n.id));
    const withPct = ms.filter((m) => m.pct != null);
    const status = {};
    for (const m of ms) status[m.status[0]] = (status[m.status[0]] || 0) + 1;
    const trend = dueMonthsNow.map((mo) => {
      const vals = [];
      for (const n of list) {
        const ks = data.kpis.get(n.id) || [];
        const pk = ks.find((k) => k.is_primary) || ks[0];
        const tg = pk ? data.targets.get(pk.id) : null;
        if (!pk || !tg) continue;
        const rows = (data.monthly.get(pk.id) || []).filter((r) => r.year === Y && r.month <= mo);
        const v = ytd(pk.type, rows);
        const pc = pctOf(pk.direction, v, tg);
        if (pc != null) vals.push(Math.min(pc, 150));
      }
      return { m: mo, pct: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null, expected: Math.round((mo / 12) * 100) };
    });
    return { id: t.id, name: t.name, total: list.length,
      pct: withPct.length ? Math.round(withPct.reduce((a, m) => a + Math.min(m.pct, 150), 0) / withPct.length) : null,
      expected: ms[0].expected, status, late: ms.filter((m) => m.late.lv).length, submitted: ms.filter((m) => m.submitted).length,
      va35: ms.reduce((a, m) => a + (m.va35 || 0), 0), sv35: ms.reduce((a, m) => a + (m.sv35 || 0), 0), trend };
  }).filter(Boolean);

  // Milestone semua sub-inisiatif yang boleh dilihat.
  const msAll = (await db.prepare("SELECT id, node_id, name, due, status, done_at FROM milestones ORDER BY due").all()).results
    .filter((x) => ids.has(x.node_id)).map((x) => ({ ...x, node_name: nameOf.get(x.node_id), can: p.editor(x.node_id) }));

  // Kemas kini terkini (30 hari).
  const since = new Date(Date.UTC(T.y, T.m - 1, T.d) - 30 * 864e5).toISOString();
  const [mo, cm, ms, pr, pa, ap] = await Promise.all([
    db.prepare(`SELECT k.node_id, m.year, m.month, MAX(m.at) AS at, u.name AS who FROM monthly m JOIN kpis k ON k.id = m.kpi_id LEFT JOIN users u ON u.id = m.by_user WHERE m.at >= ? GROUP BY k.node_id, m.year, m.month`).bind(since).all(),
    db.prepare(`SELECT c.node_id, c.at, c.parent_id, c.role_label, c.body, u.name AS who FROM comments c JOIN users u ON u.id = c.user_id WHERE c.at >= ?`).bind(since).all(),
    db.prepare(`SELECT node_id, name, done_at AS at FROM milestones WHERE status = 'Selesai' AND done_at >= ?`).bind(since).all(),
    db.prepare(`SELECT id, node_id, code, name, created_at AS at FROM programs WHERE created_at >= ?`).bind(since).all(),
    db.prepare(`SELECT p.id, p.node_id, p.code, COUNT(*) AS n, MAX(x.at) AS at FROM participations x JOIN programs p ON p.id = x.program_id WHERE x.at >= ? GROUP BY p.id`).bind(since).all(),
    db.prepare(`SELECT a.node_id, a.role, a.start_at AS at, u.name AS who FROM appointments a JOIN users u ON u.id = a.user_id WHERE a.start_at >= ? AND a.end_at IS NULL`).bind(since).all(),
  ]);
  const ev = [];
  for (const x of mo.results) ev.push({ at: x.at, node: x.node_id, kind: "update", text: `${x.who || "PM/APM"} menghantar update ${MONTHS[x.month - 1]} ${x.year}`, href: "#/s/" + x.node_id });
  for (const x of cm.results) ev.push({ at: x.at, node: x.node_id, kind: x.parent_id ? "balas" : "ulasan", text: `${x.who} (${x.role_label || ""}) ${x.parent_id ? "membalas ulasan" : "memberi ulasan"}: "${x.body.slice(0, 90)}${x.body.length > 90 ? "…" : ""}"`, href: "#/s/" + x.node_id });
  for (const x of ms.results) ev.push({ at: x.at, node: x.node_id, kind: "milestone", text: `Milestone selesai: ${x.name}`, href: "#/s/" + x.node_id });
  for (const x of pr.results) ev.push({ at: x.at, node: x.node_id, kind: "program", text: `Program baharu ${x.code}: ${x.name}`, href: "#/p/" + x.id });
  for (const x of pa.results) ev.push({ at: x.at, node: x.node_id, kind: "firma", text: `${x.n} rekod firma peserta dikemas kini dalam ${x.code}`, href: "#/p/" + x.id });
  for (const x of ap.results) ev.push({ at: x.at, node: x.node_id, kind: "lantik", text: `${x.who} dilantik sebagai ${x.role}`, href: "#/s/" + x.node_id });
  const cap = { update: 15, firma: 4, program: 4, lantik: 4, milestone: 6, ulasan: 8, balas: 8 }, seen = {};
  const updates = ev.filter((e) => ids.has(e.node) && e.at <= todayStr + "T23:59:59Z").sort((a, b) => (a.at < b.at ? 1 : -1))
    .filter((e) => (seen[e.kind] = (seen[e.kind] || 0) + 1) <= (cap[e.kind] || 3)).slice(0, 30)
    .map((e) => ({ ...e, node_name: nameOf.get(e.node), fresh: e.at >= new Date(Date.UTC(T.y, T.m - 1, T.d) - 7 * 864e5).toISOString() }));

  // Tindakan seterusnya ikut peranan.
  const actions = [];
  const per = currentPeriod(T, ctx.DL);
  const soon = new Date(Date.UTC(T.y, T.m - 1, T.d) + 31 * 864e5).toISOString().slice(0, 10);
  const mine = subs.filter((n) => p.editor(n.id));
  // Ringkasan untuk PM/APM: sub-inisiatif yang dilantik sahaja (untuk 4 angka atas Laman Utama).
  const mineStat = { subs: mine.length, sent: 0, late: 0, draft: 0, pct: null, expected: Math.round((nDue / 12) * 100) };
  { const pv = [];
    for (const n of mine) { const m = M.get(n.id);
      if (!m.submitted) mineStat.draft++; else if (m.late.lv) mineStat.late++;
      else if (m.kpi && (data.monthly.get(m.kpi.id) || []).some((r) => r.year === per.y && r.month === per.m)) mineStat.sent++;
      if (m.pct != null) pv.push(Math.min(m.pct, 150)); }
    if (pv.length) mineStat.pct = Math.round(pv.reduce((a, b) => a + b, 0) / pv.length); }
  const dTxt = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  for (const n of mine) {
    const m = M.get(n.id);
    if (!m.submitted) actions.push({ lv: 3, node: n.id, text: `Isi butiran, KPI dan sasaran ${n.id}`, href: "#/s/" + n.id });
    else if (m.late.lv) actions.push({ lv: 3, node: n.id, text: `Hantar update tertunggak ${n.id}: ${m.late.missing.map((x) => MONTHS[x.m - 1] + " " + x.y).join(", ")}`, href: "#/s/" + n.id });
    else if (!(m.kpi && (data.monthly.get(m.kpi.id) || []).some((r) => r.year === per.y && r.month === per.m)))
      actions.push({ lv: 1, node: n.id, text: `Hantar update ${MONTHS[per.m - 1]} ${per.y} bagi ${n.id} sebelum ${per.due.d} ${MONTHS[per.due.m - 1]}`, href: "#/s/" + n.id });
  }
  const myMs = msAll.filter((x) => p.editor(x.node_id) && x.status !== "Selesai");
  for (const x of myMs) {
    if (x.due && x.due < todayStr) actions.push({ lv: 3, node: x.node_id, text: `Milestone lewat (sasaran ${dTxt(x.due)}): ${x.name}`, href: "#/s/" + x.node_id });
    else if (x.due && x.due <= soon) actions.push({ lv: 2, node: x.node_id, text: `Milestone hampir tiba (${dTxt(x.due)}): ${x.name}`, href: "#/s/" + x.node_id });
  }
  if (mine.length) {
    const cr = (await db.prepare(`SELECT c.id, c.node_id FROM comments c WHERE c.parent_id IS NULL AND c.user_id != ? AND NOT EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = c.id)`).bind(ctx.user.id).all()).results;
    for (const c of cr) if (p.editor(c.node_id)) actions.push({ lv: 2, node: c.node_id, text: `Balas ulasan pengurus di ${c.node_id}`, href: "#/s/" + c.node_id });
  }
  const managed = subs.filter((n) => p.manager(n.id));
  const weak = managed.filter((n) => M.get(n.id).status[1] === "bad" || M.get(n.id).late.lv >= 2);
  if (weak.length) actions.push({ lv: 2, text: `${weak.length} sub-inisiatif di bawah anda ketinggalan atau lewat 2 bulan: semak dan beri ulasan`, href: "#/pantau", list: weak.slice(0, 6).map((n) => n.id) });
  if (p.admin || p.regionAdmin) {
    const adm = subs.filter((n) => p.adminOf(n.id));
    const late = adm.filter((n) => M.get(n.id).late.lv);
    if (late.length) actions.push({ lv: 3, text: `${late.length} sub-inisiatif lewat update bulanan: hantar peringatan`, href: "#/peringatan", list: late.slice(0, 8).map((n) => n.id) });
    const noPm = adm.filter((n) => { const g = managersOf(data, n.id); return !g.pm || !g.apm; });
    if (noPm.length) actions.push({ lv: 2, text: `${noPm.length} sub-inisiatif belum lengkap pelantikan PM/APM`, href: "#/admin/lantik", list: noPm.slice(0, 8).map((n) => n.id) });
    const empty = adm.filter((n) => !M.get(n.id).submitted);
    if (empty.length) actions.push({ lv: 2, text: `${empty.length} sub-inisiatif belum menghantar butiran`, href: "#/pantau", list: empty.slice(0, 8).map((n) => n.id) });
    const overdue = msAll.filter((x) => p.adminOf(x.node_id) && x.status !== "Selesai" && x.due && x.due < todayStr);
    if (overdue.length) actions.push({ lv: 2, text: `${overdue.length} milestone melepasi tarikh sasaran`, href: "#/s/" + overdue[0].node_id, list: [...new Set(overdue.map((x) => x.node_id))].slice(0, 8) });
  }
  actions.sort((a, b) => b.lv - a.lv);

  // Ringkasan eksekutif: angka utama, perubahan berbanding bulan lepas, dan sub-inisiatif paling ketinggalan atau cemerlang.
  const ranked = subs.map((n) => ({ id: n.id, name: n.name, state: n.state, ...M.get(n.id) })).filter((x) => x.pct != null);
  const lite = (x) => ({ id: x.id, name: x.name, state: x.state, pct: x.pct, expected: x.expected, status: x.status, kpi: x.kpi && x.kpi.name, late: x.late.lv });
  const gap = (x) => Math.min(x.pct, 150) - x.expected;
  const avgOf = (k) => { const v = teras.map((t) => t.trend.find((x) => x.m === k)).filter((x) => x && x.pct != null); return v.length ? Math.round(v.reduce((a, x) => a + x.pct, 0) / v.length) : null; };
  const [fp] = await Promise.all([db.prepare(`SELECT p.node_id, p.status, (SELECT COUNT(*) FROM participations x WHERE x.program_id = p.id AND x.status <> 'tarik diri') AS n, p.budget_rm, p.target_firms FROM programs p`).all()]);
  const progs = fp.results.filter((x) => ids.has(x.node_id));
  const statusCount = {};
  for (const m of M.values()) statusCount[m.status[0]] = (statusCount[m.status[0]] || 0) + 1;
  { const mp = progs.filter((x) => p.editor(x.node_id)); mineStat.progs = mp.length; mineStat.firms = mp.reduce((a, x) => a + x.n, 0); mineStat.firmsTarget = mp.reduce((a, x) => a + (x.target_firms || 0), 0); }
  const exec = {
    // Capaian semasa = purata capaian KPI utama setiap sub-inisiatif (sama seperti di halaman sub-inisiatif dan kad teras).
    pct: ranked.length ? Math.round(ranked.reduce((a, x) => a + Math.min(x.pct, 150), 0) / ranked.length) : null, pctPrev: avgOf(nDue - 1), expected: Math.round((nDue / 12) * 100), expectedPrev: Math.round(((nDue - 1) / 12) * 100),
    trend: dueMonthsNow.map((m) => ({ m, pct: avgOf(m), expected: Math.round((m / 12) * 100) })),
    onTrack: statusCount["Ikut jadual"] || 0, total: subs.length, status: statusCount,
    va35: teras.reduce((a, t) => a + t.va35, 0), sv35: teras.reduce((a, t) => a + t.sv35, 0),
    programs: progs.length, activePrograms: progs.filter((x) => x.status === "aktif").length, firms: progs.reduce((a, x) => a + x.n, 0), firmsTarget: progs.reduce((a, x) => a + (x.target_firms || 0), 0), budget: progs.reduce((a, x) => a + (x.budget_rm || 0), 0),
    bottom: ranked.filter((x) => gap(x) < 0).sort((a, b) => gap(a) - gap(b)).slice(0, 10).map(lite),
    top: ranked.filter((x) => gap(x) >= 0).sort((a, b) => gap(b) - gap(a)).slice(0, 10).map(lite),
  };
  // Titik terakhir trend = kedudukan semasa (termasuk laporan bulan semasa yang sudah dihantar), sama dengan angka utama.
  if (exec.pct != null) { const cur = { m: Math.min(12, nDue + 1), pct: exec.pct, expected: exec.expected }; if (exec.trend.length && exec.trend[exec.trend.length - 1].m === cur.m) exec.trend[exec.trend.length - 1] = cur; else exec.trend.push(cur); }
  return { today: todayStr, period: per, teras, updates, actions: actions.slice(0, 20), milestones: msAll, count: subs.length, exec, mine: mineStat };
}

// ---------- jadual laluan ----------
const ID = "([0-9]+(?:\\.[0-9A-Z]+){0,2})";
const R = (s) => new RegExp("^" + s.replace(/:id/g, ID).replace(/:n/g, "([0-9]+)") + "$");
const ROUTES = [
  ["GET", R("/me"), me],
  ["GET", R("/admin/nasional"), nasionalStatus], ["POST", R("/admin/nasional"), nasionalHantar],
  ["GET", R("/tree"), tree],
  ["GET", R("/home"), homeData], ["GET", R("/mgmt"), mgmtData], ["POST", R("/mgmt/digest"), digestMe], ["GET", R("/audit"), auditLog], ["GET", R("/notifs"), notifs], ["POST", R("/notifs/seen"), notifsSeen],
  ["GET", R("/node/:id"), nodeDetail],
  ["GET", R("/node/:id/mpb"), nodeMpb],
  ["PUT", R("/node/:id/details"), putDetails],
  ["POST", R("/node/:id/kpis"), addKpi],
  ["PUT", R("/kpi/:n"), putKpi],
  ["DELETE", R("/kpi/:n"), delKpi],
  ["PUT", R("/kpi/:n/targets"), putTargets],
  ["PUT", R("/kpi/:n/monthly"), putMonthly], ["PUT", R("/node/:id/monthly"), putMonthlyAll],
  ["POST", R("/node/:id/milestones"), addMilestone],
  ["PUT", R("/milestone/:n"), putMilestone],
  ["DELETE", R("/milestone/:n"), delMilestone],
  ["POST", R("/node/:id/comments"), addComment],
  ["POST", R("/node/:id/viewers"), addViewer],
  ["DELETE", R("/node/:id/viewers/:n"), delViewer],
  ["GET", R("/admin/appointments"), listAppointments],
  ["PUT", R("/admin/appointments/:id"), putAppointment],
  ["GET", R("/admin/users"), listUsers],
  ["POST", R("/admin/users"), addUser],
  ["PUT", R("/admin/users/:n"), putUser],
  ["GET", R("/admin/reminders"), previewReminders],
  ["POST", R("/admin/reminders"), sendReminders], ["GET", R("/admin/outbox"), outboxList],
  ["GET", R("/export.csv"), exportCsv],
  ["GET", R("/ref"), refData],
  ["POST", R("/node/:id/programs"), addProgram],
  ["GET", R("/program/:n"), programDetail],
  ["PUT", R("/program/:n"), putProgram],
  ["DELETE", R("/program/:n"), delProgram],
  ["POST", R("/program/:n/participants"), addParticipant],
  ["PUT", R("/participant/:n"), putParticipant],
  ["DELETE", R("/participant/:n"), delParticipant],
  ["GET", R("/programs"), listPrograms], ["GET", R("/map/([A-Z]{3})"), mapData], ["GET", R("/area/([A-Z]{3})"), areaData], ["GET", R("/area/([A-Z]{3})/([^/]+)"), areaData], ["POST", R("/program/:n/kpis"), addPkpi], ["PUT", R("/pkpi/:n"), putPkpi], ["DELETE", R("/pkpi/:n"), delPkpi],
  ["GET", R("/firms/incomplete"), incompleteFirms],
  ["GET", R("/firms"), listFirms],
  ["POST", R("/firms"), addFirm],
  ["GET", R("/firm/:n"), firmDetail],
  ["GET", R("/program/:n/events"), listEvents], ["POST", R("/program/:n/events"), addEvent], ["PUT", R("/event/:n"), putEvent], ["DELETE", R("/event/:n"), delEvent],
  ["PUT", R("/firm/:n"), putFirm],
];
