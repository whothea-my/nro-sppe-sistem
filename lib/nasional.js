// Hantar ringkasan wilayah ke sistem nasional (Halatuju 2035).
// ---------------------------------------------------------------------------------------------
// Apa yang dihantar: satu ringkasan bagi setiap inisiatif negeri (nod tahap 3 yang ada kod negeri,
// contoh 1.1.PNG01) — capaian KPI utama, status, laporan lewat, milestone dan bilangan program/firma.
// Tiada nama atau e-mel pegawai, tiada data firma individu.
//
// Bila (automatik, tiada butang): sebaik sahaja data berubah (maksimum sekali seminit), sekurang-kurangnya
// sekali sejam semasa sistem digunakan, dan setiap hari selepas cron 9:00 pagi.
// Keselamatan: badan JSON ditandatangani HMAC-SHA256 dengan rahsia NASIONAL_KEY (sama di kedua-dua
// sistem). Halatuju menolak tandatangan salah, masa lebih 10 minit, dan nombor siri yang sudah diterima.
//
// Tetapan (Cloudflare → Worker → Settings):
//   NASIONAL_URL  pemboleh ubah biasa, contoh https://halatuju-2035.pages.dev/api/wilayah/terima
//   NASIONAL_KEY  rahsia (wrangler secret put NASIONAL_KEY) — nilai sama dengan WILAYAH_KEY_NRO di Halatuju
//   WILAYAH       pilihan, lalai "NRO"
// Jika NASIONAL_URL atau NASIONAL_KEY tiada, penghantaran dilangkau (tiada ralat).

import { nowIso, myToday, dstr, loadAll, metrics } from "./core.js";

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function hmacHex(key, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}

// Ringkasan semua inisiatif negeri dalam pangkalan data ini.
export async function buildRingkasan(env, db, DL) {
  const today = myToday();
  const data = await loadAll(db, today.y);
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const [ms, pr] = await Promise.all([
    db.prepare("SELECT node_id, status, due FROM milestones").all(),
    db.prepare("SELECT p.node_id, p.status, COUNT(x.id) AS firms FROM programs p LEFT JOIN participations x ON x.program_id = p.id AND x.status <> 'tarik diri' GROUP BY p.id").all(),
  ]);
  const t = dstr(today);
  const items = [];
  for (const n of data.nodes) {
    if (n.level !== 3 || !n.state) continue;
    const m = metrics(data, n.id, today, DL);
    const ag = byId.get(n.parent), te = ag ? byId.get(ag.parent) : null;
    const mm = ms.results.filter((x) => x.node_id === n.id);
    const pp = pr.results.filter((x) => x.node_id === n.id);
    items.push({
      id: n.id, nama: n.name, negeri: n.state, agenda: n.parent, teras: te ? te.id : (n.parent || "").split(".")[0], peneraju: n.lead_agency || "",
      kpi: m.kpi ? { nama: m.kpi.name, unit: m.kpi.unit, jenis: m.kpi.type, arah: m.kpi.direction } : null,
      capaian: m.ytd, sasaran: m.target, peratus: m.pct, jangkaan: m.expected,
      status: m.status[0], ton: m.status[1], lewat: m.late.lv, lewatHari: m.late.days, kemasKini: m.lastAt,
      milestone: { jumlah: mm.length, selesai: mm.filter((x) => x.status === "Selesai").length, lewat: mm.filter((x) => x.status !== "Selesai" && x.due && x.due < t).length },
      program: { jumlah: pp.length, aktif: pp.filter((x) => x.status === "aktif").length, firma: pp.reduce((a, x) => a + (x.firms || 0), 0) },
    });
  }
  return { wilayah: env.WILAYAH || "NRO", tarikh: t, demo: env.DEMO_LOGIN === "1", items };
}

// Hantar ke Halatuju. Kembali { ok, skipped?, status, diterima, error? }.
export async function hantarNasional(env, db, DL, { oleh = null, cara = "cron" } = {}) {
  if (!env.NASIONAL_URL || !env.NASIONAL_KEY) return { ok: false, skipped: true, error: "NASIONAL_URL / NASIONAL_KEY belum ditetapkan." };
  const r = await buildRingkasan(env, db, DL);
  const body = JSON.stringify({ ...r, siri: Date.now(), dihantar: nowIso() });
  const masa = String(Math.floor(Date.now() / 1000));
  const sig = await hmacHex(env.NASIONAL_KEY, masa + "." + body);
  let res, out = {};
  try {
    res = await fetch(env.NASIONAL_URL, { method: "POST", headers: { "Content-Type": "application/json", "X-Wilayah": r.wilayah, "X-Wilayah-Masa": masa, "X-Wilayah-Tandatangan": sig }, body });
    out = await res.json().catch(() => ({}));
  } catch (e) { out = { error: "Gagal sambung: " + (e.message || e) }; }
  const ok = !!(res && res.ok);
  await db.prepare("INSERT INTO audit(at, user_id, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(nowIso(), oleh, cara + " nasional", "nasional", r.wilayah, JSON.stringify({ ok, status: res ? res.status : 0, items: r.items.length, error: out.error || null })).run();
  return { ok, status: res ? res.status : 0, items: r.items.length, diterima: out.diterima ?? null, error: ok ? null : out.error || "Ditolak oleh sistem nasional." };
}

// Status penghantaran terakhir (untuk paparan Sekretariat).
export async function statusNasional(env, db) {
  const last = await db.prepare("SELECT at, action, detail FROM audit WHERE entity = 'nasional' ORDER BY id DESC LIMIT 5").all();
  return { ready: !!(env.NASIONAL_URL && env.NASIONAL_KEY), url: env.NASIONAL_URL || null, wilayah: env.WILAYAH || "NRO",
    log: last.results.map((x) => ({ at: x.at, oleh: x.action.replace(" nasional", ""), ...JSON.parse(x.detail || "{}") })) };
}

// Hantar automatik dengan had kekerapan: tidak lebih kerap daripada `jarakSaat`. Rekod masa cubaan dalam settings
// (nasional_cuba) DAHULU supaya permintaan serentak tidak menghantar berganda.
export async function autoHantar(env, db, jarakSaat, cara = "auto") {
  if (!env.NASIONAL_URL || !env.NASIONAL_KEY || !db) return null;
  const r = await db.prepare("SELECT value FROM settings WHERE key = 'nasional_cuba'").first();
  if (r && Date.now() - Date.parse(r.value) < jarakSaat * 1000) return null;
  await db.prepare("INSERT INTO settings(key, value) VALUES ('nasional_cuba', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(nowIso()).run();
  const dl = await db.prepare("SELECT value FROM settings WHERE key = 'deadline_day'").first();
  return hantarNasional(env, db, Math.min(28, Math.max(1, Number(dl && dl.value) || 5)), { cara });
}
