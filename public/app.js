// Sistem Pemantauan MPB: antara muka pengguna (tanpa kerangka, laluan hash).
// #/            ringkasan dan daftar teras > agenda > sub-inisiatif
// #/s/<id>      halaman sub-inisiatif (butiran, KPI, sasaran, laporan bulanan, pencapaian, ulasan, viewer)
// #/p/<id>      program: firma peserta dan perubahan produktiviti     #/firma  daftar firma
// #/peringatan  #/admin/lantik   (Sekretariat nasional dan wilayah)    #/admin/pengguna   (Sekretariat nasional)
// Struktur teras, agenda dan sub-inisiatif ditetapkan semasa persediaan dan tidak diubah di laman ini.

const READY = window.__MPB_READY;
if (READY) await READY;
const LOCAL = !!READY;
const DEMO = !!window.__MPB_DEMO;

const view = document.getElementById("view");
const navEl = document.getElementById("nav");
let ME = null;
let ACT = {}, INPUT = {};
const S = { filter: "all", q: "", open: new Set(), my: null, editAppt: null, aq: "", alv: "3", afill: "all", scope: null };

// ---------- pembantu ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n, d = 0) => (n == null || n === "" || !isFinite(n) ? "–" : Number(n).toLocaleString("en-MY", { maximumFractionDigits: d }));
const rmFmt = (n) => (!n ? "–" : n >= 1e9 ? "RM " + (n / 1e9).toFixed(2) + " bilion" : n >= 1e6 ? "RM " + (n / 1e6).toFixed(1) + " juta" : "RM " + fmt(n));
const mon = (y, m) => ME.months[m - 1] + " " + y;
const dmy = (iso) => (iso ? new Date(iso).toLocaleDateString("ms-MY", { day: "numeric", month: "short", year: "numeric" }) : "–");
const dmyt = (iso) => (iso ? new Date(iso).toLocaleString("ms-MY", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–");
const dueTxt = (d) => `${d.d} ${ME.months[d.m - 1]} ${d.y}`;
const groupBy = (a, k) => { const m = new Map(); for (const x of a) { const v = x[k]; if (!m.has(v)) m.set(v, []); m.get(v).push(x); } return m; };
const isMpc = (email) => { const e = String(email || "").toLowerCase(), d = ME.settings.mpc_domain; return e.endsWith("@" + d) || e.endsWith("@demo." + d); };
const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
const YNOW = () => Number(ME.today.slice(0, 4));
const MNOW = () => Number(ME.today.slice(5, 7));
const MS_ICON = `<svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>`;
const PCT_FIELDS = ["k30", "k35", "pe30", "pe35", "atr", "dd"];
const MS_STATUS = ["Belum mula", "Dalam pelaksanaan", "Selesai", "Tertangguh"];
const stateTag = (c) => (c ? `<span class="org">${esc(c)}</span>` : "");

// Notifikasi kecil di bawah skrin: ✓ untuk berjaya, ! untuk ralat, dengan butang "Buat asal" jika ada.
function toast(msg, bad, opt = {}) {
  const t = document.getElementById("toast");
  const d = document.createElement("div");
  const ms = bad ? 7000 : opt.undo ? 6000 : 3500;
  d.className = "tst" + (bad ? " bad" : "");
  d.style.setProperty("--ms", ms + "ms");
  d.innerHTML = `<i aria-hidden="true">${bad ? "!" : "✓"}</i><span></span>${opt.undo ? `<button type="button">Buat asal</button>` : ""}<u aria-hidden="true"></u>`;
  d.querySelector("span").textContent = msg;
  const close = () => { d.classList.add("out"); setTimeout(() => d.remove(), 200); };
  if (opt.undo) d.querySelector("button").onclick = () => { close(); opt.undo(); };
  t.appendChild(d);
  setTimeout(close, ms);
}

// Simpan tanpa "muat semula": selepas data disimpan dan halaman dilukis semula, kekalkan kedudukan skrol,
// bahagian yang sedang terbuka dan fokus, kemudian tandakan baris yang baru disimpan dengan kilatan hijau.
function keyOf(el) {
  const f = el.closest("form[data-form]") || el.closest("[data-chg],[data-act]") || el;
  const attrs = Object.entries(f.dataset).filter(([k]) => !["v", "armed"].includes(k)).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}="${CSS.escape(v)}"]`).join("");
  return attrs ? f.tagName.toLowerCase() + attrs : null;
}
function detKey(dt) { return (dt.querySelector(":scope > summary")?.textContent || "").trim().slice(0, 80); }
function snapView(el) {
  const open = new Set([...view.querySelectorAll("details[open]")].map(detKey));
  return { el, key: el ? keyOf(el) : null, hash: location.hash, y: window.scrollY, open, focus: document.activeElement && view.contains(document.activeElement) ? keyOf(document.activeElement) : null };
}
function restoreView(sn) {
  if (!sn || location.hash !== sn.hash || (sn.el && sn.el.isConnected)) return null; // halaman lain, atau tiada lukis semula
  for (const dt of view.querySelectorAll("details")) if (sn.open.has(detKey(dt))) dt.open = true;
  window.scrollTo(0, sn.y);
  const n = sn.key && view.querySelector(sn.key);
  if (n) {
    // Buka semula panel tab yang mengandungi elemen ini jika tersembunyi.
    const tp = n.closest(".tpanel[hidden]"); if (tp) showTab(tp.dataset.tkey, tp.dataset.tab);
    const row = n.closest("tr, .kc, .mcard, li, .card, .rolebox, form") || n;
    row.classList.remove("saved"); void row.offsetWidth; row.classList.add("saved");
    setTimeout(() => row.classList.remove("saved"), 1800);
    const b = n.matches("form") ? n.querySelector("button[type=submit]") : null;
    if (b) { const t = b.innerHTML; b.classList.add("done"); b.innerHTML = "✓ Disimpan"; setTimeout(() => { if (b.isConnected) { b.classList.remove("done"); b.innerHTML = t; } }, 1600); }
    if (sn.focus === sn.key && n.focus) n.focus({ preventScroll: true });
  }
  return n;
}

class LoginNeeded extends Error {}
// Halaman lama yang masih memuatkan data selepas pengguna menukar halaman: dibatalkan senyap (tidak menimpa halaman baharu).
class Stale extends LoginNeeded {}
let RN = 0;
async function api(method, path, body) {
  if (method !== "GET") { MINE = null; SRCH = null; NOTIF = null; }
  const headers = { "X-Requested-With": "mpb" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const rn = RN;
  const r = await fetch("/api" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin" });
  if (method === "GET" && rn !== RN) throw new Stale("stale");
  if (r.status === 401) { showLogin(); throw new LoginNeeded("login"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Ralat " + r.status);
  return j;
}

// Pengesahan dua klik (tanpa confirm(), yang disekat dalam sesetengah bingkai).
function sure(btn, msg) {
  if (btn.dataset.armed) return true;
  const label = btn.textContent;
  btn.dataset.armed = "1";
  btn.textContent = "Klik lagi: " + msg;
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = label; } }, 4000);
  return false;
}
// Selepas tukar sesi: muat semula data tanpa memuat semula halaman.
function restart() { ME = null; NOTIF = null; MINE = null; SRCH = null; if (location.hash !== "#/") location.hash = "#/"; else route(); }

async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  const sn = btn ? snapView(btn) : null;
  try { await fn(); restoreView(sn); } catch (e) { if (!(e instanceof LoginNeeded)) toast(e.message, true); } finally { if (btn && btn.isConnected) btn.disabled = false; }
}

// Senarai maklumat berlabel di bawah tajuk halaman: [[label, html], ...]
function metaList(rows) {
  rows = rows.filter((r) => r && r[1]);
  return rows.length ? `<dl class="meta">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>` : "";
}
function person(p) {
  if (!p) return `<span class="st bad">belum dilantik</span>`;
  return `${esc(p.name || p.email)} <span class="org ${isMpc(p.email) ? "mpc" : ""}">${esc(p.org || p.email.split("@")[1])}</span>`;
}
function who(label, p) {
  if (!p) return `<span class="who"><b>${label}</b> <span class="st bad">belum dilantik</span></span>`;
  return `<span class="who"><b>${label}</b> ${esc(p.name || p.email)} <span class="org ${isMpc(p.email) ? "mpc" : ""}">${esc(p.org || p.email.split("@")[1])}</span></span>`;
}
function bar(pct, expected, tone) {
  if (pct == null) return `<span class="pg"><span class="bar">${expected != null ? `<u style="left:${Math.min(100, expected)}%"></u>` : ""}</span><span class="pct">–</span></span>`;
  return `<span class="pg${tone ? " " + tone : ""}"><span class="bar"><i style="width:${Math.min(100, Math.max(0, pct))}%"></i>${expected != null ? `<u style="left:${Math.min(100, expected)}%" title="Jangkaan ${expected}%"></u>` : ""}</span><span class="pct">${pct}%</span></span>`;
}
const lateFlag = (l) => (l && l.lv ? `<span class="flag l${l.lv}">Lewat ${l.missing.length} bln</span>` : "");

// ---------- tindakan global ----------
const GLOBAL = {
  logout: async () => { await fetch("/auth/logout"); restart(); },
  dev: (b) => busy(b, async () => {
    const email = b.dataset.email || document.getElementById("devEmail").value.trim();
    const r = await fetch("/auth/dev?email=" + encodeURIComponent(email));
    if (r.status >= 400) throw new Error(await r.text());
    restart();
  }),
  csv: (b) => busy(b, async () => {
    const r = await fetch("/api/export.csv", { credentials: "same-origin" });
    if (!r.ok) throw new Error("Eksport gagal");
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url; a.download = `pemantauan-mpb-${ME.today}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }),
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const fn = ACT[b.dataset.act] || GLOBAL[b.dataset.act];
  if (fn) { e.preventDefault(); fn(b, e); }
});
// Elemen bukan butang (contoh daerah dalam peta) boleh ditekan dengan Enter atau Space.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const b = e.target.closest('[role="button"][data-act]');
  if (!b || b.tagName === "BUTTON") return;
  const fn = ACT[b.dataset.act] || GLOBAL[b.dataset.act];
  if (fn) { e.preventDefault(); fn(b, e); }
});
document.addEventListener("submit", (e) => {
  const f = e.target.closest("form[data-form]");
  if (!f) return;
  e.preventDefault();
  const fn = ACT[f.dataset.form] || GLOBAL[f.dataset.form];
  if (fn) fn(f, e.submitter || f.querySelector("button[type=submit]"));
});
// Pilihan yang disimpan terus apabila ditukar (contoh status program atau milestone dalam jadual).
document.addEventListener("change", (e) => {
  const el = e.target.closest("[data-chg]");
  if (el && GLOBAL[el.dataset.chg]) GLOBAL[el.dataset.chg](el, e);
});
document.addEventListener("input", (e) => {
  const f = e.target.closest("[data-input]");
  if (f && INPUT[f.dataset.input]) INPUT[f.dataset.input](f, e);
});
document.addEventListener("toggle", (e) => {
  const d = e.target;
  if (d.tagName === "DETAILS" && d.dataset.key) { if (d.open) S.open.add(d.dataset.key); else S.open.delete(d.dataset.key); }
}, true);
const formObj = (f) => Object.fromEntries(new FormData(f).entries());

// ---------- log masuk ----------
async function showLogin() {
  navEl.innerHTML = "";
  let dev = "";
  if (LOCAL) {
    const acc = await window.__MPB_LOCAL.accounts();
    const DESC = { "pengurusan@demo.mpc.gov.my": "Pengurusan atasan: ringkasan eksekutif, lihat sahaja", "sekretariat@mpc.gov.my": "Sekretariat MPC: nampak semua, lantik pengurus, peringatan", "nro@mpc.gov.my": "Sekretariat NRO: inisiatif Pulau Pinang, Kedah dan Pelaka",
      "pm.jhr@mpc.gov.my": "PM 2.4.JHR01 (Johor): isi butiran dan update bulanan", "pm.teras1@mpc.gov.my": "Pengurus Teras 1: lihat semua di bawah teras 1, beri ulasan",
      "pm1@mpc.gov.my": "PM 1.1.1: isi butiran, KPI, sasaran, laporan bulanan", "pm2@mpc.gov.my": "PM 1.1.2: sudah melapor hingga Okt", "pm3@smecorp.gov.my": "PM 1.1.3 (SME Corp): lewat 2 bulan",
      "viewer@ekonomi.gov.my": "Viewer 1.1.1: lihat sahaja" };
    // Akaun perintis (data demo): Sekretariat NRO dan PM inisiatif negeri.
    for (const a of acc) if (a.admin_region || /PM [0-9.]+(PNG|KDH|PLS)\d+/.test(a.roles || "")) DESC[a.email] = `${a.name}: ${a.admin_region ? "Sekretariat wilayah " + a.admin_region : (a.roles || "").split(", ").filter((r) => /PNG|KDH|PLS/.test(r)).join(", ")}`;
    const picks = (DEMO ? acc.filter((a) => DESC[a.email]).sort((a, b) => Object.keys(DESC).indexOf(a.email) - Object.keys(DESC).indexOf(b.email)) : acc.filter((a) => a.is_admin || DESC[a.email])).slice(0, 30);
    dev = DEMO
      ? `<div class="dev"><h3>Cuba sebagai</h3><p class="note">Demo dengan data contoh. Perubahan anda disimpan dalam browser ini sahaja.</p>
          ${picks.map((a) => `<button class="btn" style="width:100%;justify-content:flex-start;text-align:left" data-act="dev" data-email="${esc(a.email)}"><span><b>${esc(a.email)}</b><br><span class="note">${esc(DESC[a.email])}</span></span></button>`).join("")}
          <div class="tools"><button class="btn sm del" data-act="reset">Set semula data demo</button></div></div>`
      : `<div class="dev"><h3>Ujian tempatan</h3><p class="note">Hanya di komputer ini. Log masuk sebagai:</p>
      ${picks.map((a) => `<button class="btn sm" data-act="dev" data-email="${esc(a.email)}">${esc(a.email)}${a.is_admin ? " (Sekretariat)" : ""}</button>`).join("")}
      <div class="tools"><input id="devEmail" placeholder="e-mel lain" value="sekretariat@mpc.gov.my" style="max-width:300px"><button class="btn sm" data-act="dev">Masuk</button>
      <button class="btn sm" data-act="demo">Isi data contoh</button><button class="btn sm del" data-act="reset">Set semula pangkalan data</button></div></div>`;
    ACT.demo = (b) => busy(b, async () => { await window.__MPB_LOCAL.demo(); toast("Data contoh dimasukkan."); showLogin(); });
    ACT.reset = (b) => busy(b, async () => { if (!sure(b, "padam semua data")) return; await window.__MPB_LOCAL.reset(); toast("Data diset semula."); showLogin(); });
  }
  // Mod demo dalam talian: senarai akaun demo (data rekaan) daripada pelayan.
  if (!LOCAL) {
    const r = await fetch("/auth/demo-accounts", { credentials: "same-origin" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r && r.needCode) {
      dev = `<div class="dev"><h3>Versi demo</h3><p class="note">Masukkan kod demo yang diberi oleh Sekretariat untuk mencuba sistem dengan data contoh.</p>
        <form class="fm" data-form="demoCode" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap"><div style="flex:1;min-width:200px"><label for="dcode">Kod demo</label><input id="dcode" name="code" required autocomplete="off" autocapitalize="characters"></div><button class="btn pri" type="submit">Masuk</button></form></div>`;
      ACT.demoCode = (f, btn) => busy(btn, async () => {
        const x = await fetch("/auth/demo-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: f.elements.code.value }), credentials: "same-origin" });
        if (!x.ok) throw new Error((await x.json().catch(() => ({}))).error || "Kod demo tidak betul.");
        showLogin();
      });
    }
    if (r && r.accounts && r.accounts.length) {
      const groups = groupBy(r.accounts, "group");
      dev = `<div class="dev"><h3>Cuba sebagai</h3><p class="note">Versi demo: semua pegawai, firma dan angka ialah data contoh untuk menguji sistem.</p>
        ${[...groups].map(([g, list]) => `<h4 style="margin:16px 0 6px">${esc(g)}</h4>${list.map((a) => `<a class="btn" style="width:100%;justify-content:flex-start;text-align:left;margin-bottom:6px" href="/auth/demo?email=${encodeURIComponent(a.email)}"><span><b>${esc(a.name)}</b> <span class="org">${esc(a.org)}</span><br><span class="note">${esc(a.label)}</span></span></a>`).join("")}`).join("")}</div>`;
    }
  }
  view.innerHTML = `<div class="login"><h1>Sistem Pemantauan NRO</h1><p class="nro-sub">Kajian Kerangka dan Pelan Hala Tuju Nasional 2035 · Pulau Pinang · Kedah · Perlis</p>
    <p class="lead">Pemantauan kemajuan teras, agenda dan sub-inisiatif oleh PM dan APM, Pejabat Wilayah Utara (NRO), MPC.</p>
    ${DEMO ? `<p class="note">Dalam sistem sebenar, pegawai log masuk dengan akaun Microsoft 365 agensi masing-masing.</p>`
      : `<a class="btn pri" href="/auth/login">${MS_ICON}<span>Log masuk dengan akaun Microsoft agensi anda</span></a>
    <p class="note">Hanya pegawai yang telah dijemput oleh Sekretariat MPC boleh log masuk. Guna e-mel rasmi agensi anda (Microsoft 365).</p>`}${dev}</div>`;
}

// ---------- navigasi & laluan ----------
// Navigasi: Utama | Inisiatif | Program ▾ | Milestone | Kemas Kini (PM/APM) | Pentadbiran ▾ ; kanan: Cari, loceng, akaun.
const myNodeIds = () => new Set(ME.roles.filter((r) => r.level === 3).map((r) => r.node_id));
const canFirms = () => ME.user.is_admin || ME.roles.length > 0;
// Ikon garis untuk navigasi (warna ikut teks).
const NI = {
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  clip: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 11h6M9 15h4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>',
  msg: '<path d="M4 5h16v11H9l-5 4V5z"/><path d="M8 9h8M8 12h5"/>',
  building: '<path d="M4 21V7l8-4 8 4v14"/><path d="M9 21v-5h6v5M8 10h.01M12 10h.01M16 10h.01M8 13h.01M12 13h.01M16 13h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 2h6l1-2h5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
};
// Keadaan kosong: ikon dalam bulatan lembut, satu ayat utama dan penerangan ringkas.
const empty = (ic, title, sub = "") => `<div class="empty"><span class="eic">${nic(ic)}</span><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</div>`;
// Ikon seragam pada tajuk bahagian (ikut perkataan pertama tajuk).
const HICON = [["Sub-inisiatif", "target"], ["Tugasan", "check"], ["Aktiviti", "clock"], ["Milestone", "flag"], ["Pencapaian utama", "flag"], ["Kemajuan", "chart"], ["Kalendar", "cal"],
  ["Butiran", "doc"], ["Ubah", "doc"], ["KPI", "chart"], ["Laporan", "chart"], ["Ulasan", "msg"], ["Viewer", "eye"], ["Sejarah", "clock"], ["Program", "layers"], ["Firma", "building"], ["Struktur", "list"], ["Rujukan", "doc"], ["Ringkasan", "chart"]];
function decorate(root) {
  for (const h of root.querySelectorAll(".sec > h2, .hbox > h2, .sec > details > summary > h2")) {
    if (h.querySelector(".hi")) continue;
    const t = h.textContent.trim(), m = HICON.find(([k]) => t.startsWith(k));
    if (m) h.insertAdjacentHTML("afterbegin", `<span class="hi">${nic(m[1])}</span>`);
  }
}
const nic = (k) => `<svg class="ni" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NI[k]}</svg>`;
function renderNav(h) {
  const u = ME.user, cur = (p) => (h === p || (p !== "/" && h.startsWith(p + "/")) ? ' aria-current="page"' : "");
  const dd = (label, items, id) => items.length ? `<details class="dd"${id ? ` id="${id}"` : ""}><summary${items.some(([p]) => cur(p)) ? ' aria-current="page"' : ""}>${label}<span class="car" aria-hidden="true">${nic("chev")}</span></summary><div>${items.map(([p, t]) => `<a href="#${p}"${cur(p)}>${t}</a>`).join("")}</div></details>` : "";
  const adm = [];
  if (u.is_admin) adm.push(["/admin/lantik", "Pelantikan & pengguna"], ["/peringatan", "Peringatan"]);
  if (u.is_admin) adm.push(["/admin/nasional", "Hantar ke Nasional"]);
  else if (u.canRemind) adm.push(["/peringatan", "Peringatan e-mel"]);
  if (u.national) adm.push(["/admin/audit", "Log audit"]);
  const mine = myNodeIds().size > 0;
  const role = u.national ? "Sekretariat nasional" : u.regionAdmin ? "Sekretariat " + u.admin_region : u.exec ? u.exec
    : ME.roles.length ? [...new Set(ME.roles.map((r) => r.level === 1 ? "Pengurus teras" : r.level === 2 ? "Pengurus agenda" : r.role))].join(", ") : ME.viewerOf.length ? "Pemerhati" : "";
  const out = LOCAL ? `<button class="lnk" data-act="logout">${DEMO ? "Tukar peranan (demo)" : "Log keluar"}</button>` : `<a href="/auth/logout">Log keluar</a>`;
  // Navigasi "pulau terapung": satu baris berbentuk pil di tengah atas halaman.
  const L = (t) => `<span class="lb">${t}</span>`;
  navEl.className = "pn";
  navEl.innerHTML = `<div class="pill"><a class="brand" href="#/" title="Sistem Pemantauan NRO"><b>NRO</b><small>Sistem Pemantauan</small></a><span class="sep" aria-hidden="true"></span>
    <div class="links"><a href="#/"${cur("/")} title="Utama">${nic("home")}${L("Utama")}</a><a href="#/pantau"${cur("/pantau") || (h.startsWith("/s/") ? ' aria-current="page"' : "")} title="Inisiatif">${nic("target")}${L("Inisiatif")}</a>
    <a href="#/peta"${/^\/(program|firma|peta|kawasan|p\/)/.test(h) ? ' aria-current="page"' : ""} title="Program">${nic("layers")}${L("Program")}</a><a href="#/milestone"${cur("/milestone")} title="Milestone">${nic("flag")}${L("Milestone")}</a>
    ${mine ? `<a href="#/saya"${cur("/saya")} title="Kemas Kini">${nic("clip")}${L("Kemas Kini")}<span class="cnt kk" id="mineN" hidden></span></a>` : ""}
    ${dd(nic("gear") + L("Pentadbiran"), adm)}</div><span class="sep" aria-hidden="true"></span>
    <details class="dd srch" id="srch"><summary aria-label="Cari"><span class="si" aria-hidden="true"></span><span class="sl">Cari</span><kbd>Ctrl K</kbd></summary>
      <div><input id="srchQ" type="search" placeholder="Cari sub-inisiatif, program atau firma" aria-label="Cari sub-inisiatif, program atau firma" autocomplete="off"><div id="srchR" class="sres"></div></div></details>
    <details class="dd bell" id="bell"><summary aria-label="Notifikasi">${nic("bell")}<span class="cnt" id="bellN" hidden></span></summary><div id="bellBox"><p class="note">Memuatkan…</p></div></details>
    <details class="dd user"><summary class="me" aria-label="Akaun saya: ${esc(u.name || u.email)}" title="${esc(u.name || u.email)}${role ? " · " + esc(role) : ""}"><span class="av" aria-hidden="true">${esc((u.name || u.email || "?").trim()[0].toUpperCase())}</span></summary>
      <div><p class="acct"><b>${esc(u.name || "")}</b><span>${esc(u.email || "")}</span><span>${esc(role)}</span></p>${out}</div></details></div>`;
  bellInit(); srchInit(); if (mine) mineBadge();
  // Telefon: bar menu bawah berlabel (ikon + nama), mudah dicapai dengan ibu jari.
  let bn = document.getElementById("bnav");
  if (!bn) { bn = document.createElement("nav"); bn.id = "bnav"; bn.setAttribute("aria-label", "Menu utama"); document.body.appendChild(bn); }
  const bi = (href, ic, t, on, extra = "") => `<a href="${href}"${on ? ' aria-current="page"' : ""}>${nic(ic)}<span>${t}</span>${extra}</a>`;
  bn.innerHTML = bi("#/", "home", "Utama", h === "/") + bi("#/pantau", "target", "Inisiatif", h === "/pantau" || h.startsWith("/s/"))
    + bi("#/peta", "layers", "Program", /^\/(program|firma|peta|kawasan|p\/)/.test(h)) + bi("#/milestone", "flag", "Milestone", h === "/milestone")
    + (mine ? bi("#/saya", "clip", "Kemas Kini", h === "/saya", `<i class="cnt kk" id="mineN2" hidden></i>`) : "")
    + (adm.length ? `<details class="bmore"><summary${adm.some(([p]) => cur(p)) ? ' aria-current="page"' : ""}>${nic("gear")}<span>Lagi</span></summary><div>${adm.map(([p, t]) => `<a href="#${p}"${cur(p)}>${t}</a>`).join("")}</div></details>` : "");
  bn.querySelectorAll(".bmore a").forEach((a) => a.addEventListener("click", () => (a.closest("details").open = false)));
}
document.addEventListener("click", (e) => { for (const d of document.querySelectorAll("nav details.dd[open], details.more[open]")) if (!d.contains(e.target)) d.open = false; });
// Pada telefon, menu dibuka tepat di bawah navigasi (lihat --navb dalam app.css).
document.addEventListener("toggle", (e) => {
  if (e.target.matches?.("nav details.dd") && e.target.open) document.documentElement.style.setProperty("--navb", Math.round(navEl.getBoundingClientRect().bottom) + "px");
}, true);

// Peralihan halaman: rangka kelabu (skeleton) jika data lambat, kemudian kandungan muncul perlahan.
let LASTH = null;
const SKEL = `<div class="skel" aria-busy="true" aria-label="Memuatkan"><div class="sk-h"><i class="sk w40"></i><i class="sk w60 t"></i></div>
  <div class="sk-f">${"<i class='sk'></i>".repeat(4)}</div><div class="sk-t"><i class="sk"></i><i class="sk"></i><i class="sk"></i></div>
  <div class="sk-b">${"<div class='sk-c'><i class='sk w40'></i><i class='sk'></i><i class='sk w80'></i><i class='sk w60'></i></div>".repeat(3)}</div></div>`;
function enter(el) { if (!el) return; el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter"); }
async function route() {
  const [h0, qs = ""] = (location.hash.replace(/^#/, "") || "/").split("?");
  const h = h0 || "/"; QS = new URLSearchParams(qs);
  if (QS.get("tab")) TABS.um = QS.get("tab");
  const rn = ++RN;
  const nav = h !== LASTH; LASTH = h;
  const v0 = view.firstElementChild;
  const skT = nav ? setTimeout(() => { if (rn === RN && view.firstElementChild === v0) view.innerHTML = SKEL; }, 140) : null;
  ACT = { goto: (b) => goTo(b.dataset.to) }; INPUT = {};
  { const dw = document.getElementById("drw"); if (dw) dw.className = "drw"; }
  DCACHE.clear();
  try {
    if (!ME) ME = await api("GET", "/me");
    renderNav(h);
    let m;
    if (h === "/") await utama();
    else if (h === "/pantau") await home();
    else if ((m = h.match(/^\/s\/([\dA-Z.]+)$/))) { await sub(m[1]); if (S.jump) { goTo(S.jump); S.jump = null; } }
    else if ((m = h.match(/^\/p\/(\d+)$/))) await programPage(Number(m[1]));
    else if (h === "/program") await programsPage();
    else if (h === "/peta") await mapPage();
    else if ((m = h.match(/^\/kawasan\/([A-Z]{3})(?:\/([^/]+))?(?:\/(ringkas|program|firma|sertai))?$/))) await areaPage(m[1], m[2] ? decodeURIComponent(m[2]) : null, m[3]);
    else if (h === "/milestone") await milestonePage();
    else if (h === "/saya") await myPage();
    else if (h === "/aktiviti") await activityPage();
    else if (h === "/admin/audit") await auditPage();
    else if (h === "/firma") await firmsPage();
    else if (h === "/peringatan") await reminders();
    else if (h === "/admin/nasional") await nasional();
    else if (h === "/admin/lantik") await appointments();
    else if (h === "/admin/pengguna") await users();
    else view.innerHTML = `<h1>Halaman tidak dijumpai</h1><p><a href="#/">Kembali ke halaman utama</a></p>`;
    clearTimeout(skT);
    if (rn === RN) { unitize(view); fitAll(); if (nav) enter(view); }
  } catch (e) {
    clearTimeout(skT);
    if (!(e instanceof LoginNeeded)) view.innerHTML = `<div class="err">${esc(e.message)}</div><p><a href="#/">Kembali ke halaman utama</a></p>`;
  }
}

// ---------- susun atur satu skrin: jalur atas halaman, tab dan kotak jadual ----------
// Jalur atas (tajuk + 4 angka utama + tab) melekat di bawah navigasi. Kandungan panjang dipecah kepada tab,
// dan jadual panjang diletakkan dalam kotak yang tingginya dihadkan kepada ruang skrin (skrol di dalam kotak).
const TABS = {};
let QS = new URLSearchParams();
// Angka besar dengan unit kecil: "RM 7.05 bilion" -> RM dan bilion dikecilkan, digit kekal menonjol.
const unitize2 = (v) => String(v).replace(/^RM\s/, '<small class="u">RM</small>').replace(/\s(juta|bilion|ribu)$/, '<small class="u">$1</small>').replace(/(\d)%$/, '$1<small class="u">%</small>').replace(/^(\d[\d,.]*)\s\/\s(\d[\d,.]*)$/, '$1<small class="u sl">/ $2</small>');
function pstrip({ crumb = "", code = "", title, sub = "", figs = [], tabs = "" }) {
  return `<div class="pstrip">${crumb ? `<div class="crumb">${crumb}</div>` : ""}
    <div class="psrow"><div class="pst">${code ? `<span class="pcode">${code}</span>` : ""}<h1>${title}</h1>${sub ? `<p class="note">${sub}</p>` : ""}</div>
      ${figs.length ? `<div class="psf">${figs.map(([v, l, tone, vz, go]) => { vz = vz || autoRing(v, tone); const inner = `${vz && "ring" in vz ? ringSvg(vz.ring, tone, vz.mid) : ""}<div class="pft"><b>${unitize2(v)}</b><span>${l}</span>${vz && vz.spark ? sparkMini(vz.spark) : ""}${go ? `<i class="pfgo">${go.label || "Lihat butiran"} →</i>` : ""}</div>`, c = `pf ${tone || ""}${vz ? " hasviz" : ""}${go ? " pfl" : ""}`;
        return go && go.tab ? `<button type="button" class="${c}" data-act="ptab" data-key="${go.key}" data-k="${go.tab}">${inner}</button>` : go && go.href ? `<a class="${c}" href="${go.href}">${inner}</a>` : `<div class="${c}">${inner}</div>`; }).join("")}</div>` : ""}</div>
    ${tabs}</div>`;
}

// Setiap panel angka ada cincin: nisbah "a / b" atau peratus diisi mengikut nilai; nilai RM bertanda "RM";
// kiraan biasa dan status teks dipaparkan sebagai cincin penuh berwarna mengikut nada panel.
function autoRing(v, tone) {
  const t = String(v ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ");
  const r = t.match(/([\d][\d,.]*)\s*\/\s*([\d][\d,.]*)/);
  if (r) { const a = Number(r[1].replace(/,/g, "")), b = Number(r[2].replace(/,/g, "")); if (b) return { ring: Math.round((a / b) * 100) }; }
  const pc = t.match(/(-?[\d.]+)\s*%/); if (pc) return { ring: Number(pc[1]) };
  if (/RM/.test(t)) return { ring: 100, mid: "RM" };
  if (!/\d/.test(t)) return { ring: 100, mid: tone === "ok" ? "✓" : tone === "bad" || tone === "warn" ? "!" : "•" };
  return { ring: 100, mid: "" };
}
// Visual kecil dalam angka jalur atas: cincin progres (%) dan sparkline trend bulanan (capaian vs jangkaan).
function ringSvg(pct, tone, mid) {
  const v = Math.max(0, Math.min(100, Number(pct) || 0)), C = 2 * Math.PI * 17;
  const t = mid != null ? mid : pct == null ? "" : Math.round(pct) + "";
  return `<svg class="ring ${tone || ""}" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="17" class="rt"/>${pct == null ? "" : `<circle cx="22" cy="22" r="17" class="rv" style="--c:${C.toFixed(1)};--o:${(C * (1 - v / 100)).toFixed(1)}"/>`}${t ? `<text x="22" y="22" class="rtx" transform="rotate(90 22 22)">${t}</text>` : ""}</svg>`;
}
const ratio = (a, b) => (b ? Math.round((a / b) * 100) : null);
function sparkMini(trend) {
  const pts = trend.filter((x) => x.pct != null);
  if (pts.length < 2) return "";
  const W = 120, H = 26, P = 3, max = Math.max(100, ...trend.map((x) => Math.max(x.pct || 0, x.expected || 0)));
  const ms = trend.map((x) => x.m), m0 = Math.min(...ms), m1 = Math.max(...ms);
  const X = (m) => P + ((m - m0) / Math.max(1, m1 - m0)) * (W - 2 * P), Yv = (v) => H - P - (Math.min(v, max) / max) * (H - 2 * P);
  const line = (k) => trend.filter((x) => x[k] != null).map((x, i) => `${i ? "L" : "M"}${X(x.m).toFixed(1)},${Yv(x[k]).toFixed(1)}`).join("");
  const last = pts[pts.length - 1], gap = last.expected == null ? null : last.pct - last.expected, up = gap == null || gap >= 0;
  return `<svg class="smini ${last.pct >= (last.expected ?? 0) ? "ok" : "bad"}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend: ${pts.map((x) => ME.months[x.m - 1] + " " + x.pct + "%").join(", ")}">
    <path d="${line("expected")}" class="exp"/><path d="${line("pct")}" class="act" pathLength="1"/><circle cx="${X(last.m).toFixed(1)}" cy="${Yv(last.pct).toFixed(1)}" r="2.6" class="dot"/></svg>
    ${gap == null ? "" : `<em class="trd ${up ? "u" : "d"}">${up ? "▲" : "▼"} ${Math.abs(gap)} mata ${up ? "atas" : "bawah"} jangkaan</em>`}`;
}
function tabBar(key, list) {
  const cur = list.some(([k]) => k === TABS[key]) ? TABS[key] : list[0][0];
  TABS[key] = cur;
  return { cur, html: `<div class="ptab" role="tablist">${list.map(([k, t, badge]) => `<button role="tab" type="button" data-act="ptab" data-key="${key}" data-k="${k}" aria-selected="${k === cur}">${t}${badge ? (Array.isArray(badge) ? `<span class="cnt ${badge[1]}">${badge[0]}</span>` : `<span class="cnt">${badge}</span>`) : ""}</button>`).join("")}</div>` };
}
const tpanel = (key, k, cur, html) => `<div class="tpanel" data-tkey="${key}" data-tab="${k}"${k === cur ? "" : " hidden"}>${html}</div>`;
function showTab(key, k) {
  TABS[key] = k;
  document.querySelectorAll(`[data-act=ptab][data-key="${key}"]`).forEach((x) => x.setAttribute("aria-selected", String(x.dataset.k === k)));
  document.querySelectorAll(`.tpanel[data-tkey="${key}"]`).forEach((p) => { p.hidden = p.dataset.tab !== k; if (!p.hidden) enter(p); });
  window.scrollTo(0, 0); fitAll();
}
GLOBAL.ptab = (b) => showTab(b.dataset.key, b.dataset.k);
// Kotak .fitbox: tinggi maksimum = ruang dari atas kotak hingga bawah skrin.
function fitBoxes() {
  const narrow = window.innerWidth < 760;
  document.querySelectorAll(".fitbox").forEach((b) => {
    if (!b.offsetParent) return;
    if (narrow) { b.style.maxHeight = "none"; return; }
    const top = b.getBoundingClientRect().top + window.scrollY;
    const below = Number(b.dataset.below || 0);
    b.style.maxHeight = Math.max(Number(b.dataset.min || 260), window.innerHeight - top - 16 - below) + "px";
  });
}
// Navigasi pintar: padat bila skrol, sembunyi bila skrol ke bawah, muncul semula bila skrol ke atas.
(() => {
  let last = scrollY, tick = false;
  const upd = () => {
    tick = false; const y = scrollY, d = y - last;
    if (y > 24) navEl.classList.add("sc"); else if (y < 4) navEl.classList.remove("sc");
    const busyNav = navEl.querySelector("details.dd[open]") || navEl.contains(document.activeElement);
    if (y < 160 || busyNav || d < -4) navEl.classList.remove("hid");
    else if (d > 6) navEl.classList.add("hid");
    if (Math.abs(d) > 4) last = y;
    document.documentElement.classList.toggle("navhid", navEl.classList.contains("hid"));
  };
  addEventListener("scroll", () => { if (!tick) { tick = true; requestAnimationFrame(upd); } }, { passive: true });
})();
function navH() {
  const h = Math.round(navEl.getBoundingClientRect().height);
  document.documentElement.style.setProperty("--navh", h + "px");
  // Ruang tetap untuk navigasi (diukur dalam keadaan penuh), supaya kandungan tidak bergerak bila navigasi mengecil.
  if (!navEl.classList.contains("sc")) document.documentElement.style.setProperty("--navsp", h + "px");
}
function fitAll() { decorate(view); cardify(view); pageTables(view); navH(); fitBoxes(); if (typeof fitMap === "function") fitMap(); }
// Telefon: setiap sel jadual diberi label lajurnya supaya jadual boleh dipaparkan sebagai kad (lihat .cardt dalam app.css).
function cardify(root) {
  root.querySelectorAll("table.tbl").forEach(labelRows);
}
function labelRows(t) {
  const hs = t.tHead && t.tHead.rows[0] ? [...t.tHead.rows[0].cells].flatMap((c) => Array(c.colSpan || 1).fill(c.textContent.replace(/\s+/g, " ").trim())) : [];
  if (!hs.length || !t.tBodies[0]) return;
  t.classList.add("cardt");
  for (const tr of t.tBodies[0].rows) { if (tr.dataset.lb || tr.cells.length < 2) continue; tr.dataset.lb = 1; let i = 0; for (const td of tr.cells) { if (!td.hasAttribute("data-label")) td.dataset.label = hs[i] || ""; i += td.colSpan || 1; } }
}
// Paging: jadual panjang hanya tunjuk N baris dahulu (10 di telefon, 50 di desktop), dengan butang "Tunjuk lagi".
function pageTables(root) { root.querySelectorAll("table.tbl").forEach((t) => paginate(t)); }
function paginate(t, reset) {
  const tb = t.tBodies[0]; if (!tb) return;
  // Baris yang ditambah kemudian (muat lagi, sunting) turut dilabel dan dipaging.
  if (!t.__pgo) { t.__pgo = new MutationObserver(() => { if (t.__pgb) return; t.__pgb = 1; requestAnimationFrame(() => { t.__pgb = 0; labelRows(t); paginate(t); }); }); t.__pgo.observe(tb, { childList: true }); }
  const step = Number(t.dataset.step) || (innerWidth < 760 ? 10 : 50);
  if (reset || !t.dataset.lim) t.dataset.lim = step;
  const lim = Number(t.dataset.lim);
  const main = [...tb.rows].filter((r) => r.cells.length > 1);
  main.forEach((r) => r.classList.remove("pgh"));
  const vis = main.filter((r) => !r.hidden);
  vis.forEach((r, i) => { if (i >= lim) r.classList.add("pgh"); });
  const host = t.closest(".fitbox") || t;
  let more = host.nextElementSibling && host.nextElementSibling.classList.contains("pgmore") ? host.nextElementSibling : null;
  const rest = vis.length - lim;
  if (rest <= 0 || vis.length <= step + 5) { vis.forEach((r) => r.classList.remove("pgh")); if (more) more.remove(); return; }
  if (!more) { more = document.createElement("div"); more.className = "pgmore"; host.after(more); }
  more.innerHTML = `<span>${fmt(lim)} daripada ${fmt(vis.length)} dipaparkan</span><button type="button" class="btn sm">Tunjuk ${fmt(Math.min(step, rest))} lagi</button><button type="button" class="lnk">Tunjuk semua</button>`;
  const [b1, b2] = more.querySelectorAll("button");
  b1.onclick = () => { t.dataset.lim = lim + step; paginate(t); };
  b2.onclick = () => { t.dataset.lim = 1e9; paginate(t); };
}
window.addEventListener("resize", () => { clearTimeout(window.__fa); window.__fa = setTimeout(fitAll, 120); });
// Muat semula ukuran kotak setiap kali kandungan halaman diganti (contoh selepas simpan atau tapis).
new MutationObserver(() => { cancelAnimationFrame(window.__fr); window.__fr = requestAnimationFrame(fitAll); }).observe(view, { childList: true });
// Panel tugasan PM/APM di halaman sub-inisiatif: empat perkara yang perlu dikemas kini, setiap satu terus ke borangnya.
function picPanel(d) {
  const m = d.metrics, P = ME.period, ms = d.milestones || [], ps = d.programs || [];
  const left = daysTo(`${P.due.y}-${String(P.due.m).padStart(2, "0")}-${String(P.due.d).padStart(2, "0")}`);
  const today = new Date().toISOString().slice(0, 10);
  const over = ms.filter((x) => x.status !== "Selesai" && x.due && x.due < today).length;
  const T = [
    ["1", "Laporan kemajuan bulanan", m.curRep ? `Update ${mon(P.y, P.m)} sudah dihantar` : `Update ${mon(P.y, P.m)} belum dihantar · ${leftTxt(left)}`,
      m.curRep ? "ok" : left < 0 ? "bad" : "warn", m.curRep ? "Lihat / ubah" : "Isi update sekarang", "monthly"],
    ["2", "Status milestone", ms.length ? `${ms.filter((x) => x.status === "Selesai").length}/${ms.length} selesai${over ? ` · ${over} lewat` : ""}` : "Belum ada milestone",
      over ? "bad" : ms.length ? "ok" : "warn", "Kemas kini status", "milestones"],
    ["3", "Program dan firma", ps.length ? `${ps.length} program` : "Belum ada program", ps.length ? "ok" : "warn", "+ Tambah program", "progAdd"],
    ["4", "Butiran dan KPI", m.submitted ? "Butiran lengkap" : "Butiran belum dihantar", m.submitted ? "ok" : "bad", m.submitted ? "Lihat / ubah" : "Isi butiran", "details"],
  ];
  return `<section class="todo" aria-label="Tugasan anda"><div class="todo-h"><h2>Tugasan anda sebagai ${esc(d.can.role)}</h2><p>Tekan butang untuk terus ke borang.</p></div>
    <div class="todo-g">${T.map(([n, t, st, tone, btn, to]) => `<div class="td ${tone}"><span class="tn">${n}</span><div><b>${t}</b><span class="ts">${st}</span></div>
      <button class="btn ${tone === "ok" ? "" : "pri"} sm" data-act="goto" data-to="${to}">${btn}</button></div>`).join("")}</div></section>`;
}
// Lompat ke bahagian halaman; <details> (contoh borang tambah program) dibuka sekali.
function goTo(id) {
  const el = document.getElementById(id); if (!el) return;
  const pn = el.closest(".tpanel");
  if (pn && pn.hidden) showTab(pn.dataset.tkey, pn.dataset.tab);
  if (el.tagName === "DETAILS") el.open = true;
  const inner = el.querySelector(":scope > details.dform"); if (inner) inner.open = true;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}
// Angka RM dalam kotak angka: "RM" dan unit (juta/bilion) dikecilkan supaya nombor menonjol.
function unitize(root) {
  root.querySelectorAll(".fg>b").forEach((b) => {
    if (b.children.length) return;
    const m = /^(RM\s?)?(-?[\d.,]+)\s(juta|bilion|ribu|bil)$/.exec(b.textContent.trim());
    if (m) b.innerHTML = `${m[1] ? "<small>RM</small>" : ""}${m[2]}<small>${m[3]}</small>`;
  });
}
async function reload() { ME = await api("GET", "/me"); await route(); }
window.addEventListener("hashchange", () => { window.scrollTo(0, 0); route(); });


// ---------- loceng notifikasi ----------
let NOTIF = null, NOTIF_AT = 0;
const NK = { ulasan: "Ulasan", balas: "Balasan", update: "Update", milestone: "Milestone", lantik: "Pelantikan", tarikh: "Tarikh akhir", ringkasan: "Ringkasan", lancar: "Dilancarkan", tangguh: "Ditangguh" };
async function bellInit() {
  const n = document.getElementById("bellN"), bell = document.getElementById("bell");
  if (!n || !bell) return;
  try { if (!NOTIF || Date.now() - NOTIF_AT > 60000) { NOTIF = await api("GET", "/notifs"); NOTIF_AT = Date.now(); } } catch { return; }
  const sticky = NOTIF.items.filter((x) => x.sticky && x.kind !== "ringkasan").length;
  const c = NOTIF.unread + sticky;
  n.hidden = !c; n.textContent = c > 99 ? "99+" : c;
  bell.addEventListener("toggle", async () => {
    if (!bell.open) return;
    document.getElementById("bellBox").innerHTML = `<h3 style="margin:4px 0 8px">Notifikasi</h3>${NOTIF.items.length ? `<ul class="feed nl">${NOTIF.items.map((x) =>
      `<li class="${x.unread || x.sticky ? "un" : ""}"><a href="${x.href}"><span class="k">${NK[x.kind] || ""}</span> ${esc(x.text)}</a><div class="note">${x.sticky ? "perlu tindakan" : agoTxt(x.at)}</div></li>`).join("")}</ul>` : `${empty("bell", "Tiada notifikasi dalam 30 hari lalu")}`}<p style="margin:10px 0 2px"><a href="#/aktiviti" onclick="this.closest('details').open=false">Lihat semua aktiviti →</a></p>`;
    if (NOTIF.unread) { NOTIF.unread = 0; NOTIF.items.forEach((x) => (x.unread = false)); n.hidden = !sticky; n.textContent = sticky; try { await api("POST", "/notifs/seen", {}); } catch {} }
  });
}

// ---------- carian (Ctrl+K) ----------
let SRCH = null;
async function srchData() {
  if (!SRCH) { const [t, p] = await Promise.all([api("GET", "/tree"), api("GET", "/programs").catch(() => ({ programs: [] }))]); SRCH = { nodes: t.nodes, programs: p.programs }; }
  return SRCH;
}
function srchInit() {
  const d = document.getElementById("srch"), inp = document.getElementById("srchQ"), out = document.getElementById("srchR");
  if (!d) return;
  const hint = `<p class="note">Taip sekurang-kurangnya 2 aksara: kod (cth. 2.4.PNG01), nama sub-inisiatif, kod program atau nama firma.</p>`;
  out.innerHTML = hint;
  d.addEventListener("toggle", () => { if (d.open) { setTimeout(() => inp.focus(), 0); srchData().catch(() => {}); } });
  let tm;
  const run = async () => {
    const raw = inp.value.trim(), q = raw.toLowerCase();
    if (q.length < 2) { out.innerHTML = hint; return; }
    const D = await srchData();
    const nodes = D.nodes.filter((n) => (n.id + " " + n.name).toLowerCase().includes(q)).sort((a, b) => a.level - b.level).slice(0, 8);
    const progs = D.programs.filter((p) => [p.code, p.name, p.agency_short, p.node_id].join(" ").toLowerCase().includes(q)).slice(0, 6);
    let firms = [];
    if (canFirms()) try { firms = (await api("GET", "/firms?q=" + encodeURIComponent(raw))).firms.slice(0, 6); } catch {}
    if (inp.value.trim().toLowerCase() !== q) return;
    const grp = (t, items) => (items.length ? `<h4>${t}</h4>${items.join("")}` : "");
    const html = grp("Teras, agenda dan sub-inisiatif", nodes.map((n) => `<a href="#/${n.level === 3 ? "s/" + n.id : "pantau"}" data-open="${n.level < 3 ? n.id : ""}"><b>${n.level === 1 ? "T" + n.id : esc(n.id)}</b> ${esc(n.name)}</a>`))
      + grp("Program", progs.map((p) => `<a href="#/p/${p.id}"><b>${esc(p.code)}</b> ${esc(p.name)}</a>`))
      + grp("Firma", firms.map((f) => `<a href="#/firma" data-fq="${esc(f.name)}"><b>${esc(f.name)}</b> <span class="note">SSM ${esc(f.ssm_no || "")}</span></a>`));
    out.innerHTML = html || `<p class="note">Tiada padanan untuk "${esc(raw)}".</p>`;
  };
  inp.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(run, 180); });
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { const a = out.querySelector("a"); if (a) { e.preventDefault(); a.click(); } }
    if (e.key === "Escape") d.open = false;
  });
  out.addEventListener("click", (e) => {
    const a = e.target.closest("a"); if (!a) return;
    if (a.dataset.open) { const parts = a.dataset.open.split("."); for (let i = 1; i <= parts.length; i++) S.open.add(parts.slice(0, i).join(".")); }
    if (a.dataset.fq) { S.fq = a.dataset.fq; if (location.hash === "#/firma") { e.preventDefault(); route(); } }
    if (a.dataset.open && location.hash === "#/pantau") { e.preventDefault(); route(); }
    d.open = false;
  });
}
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { const d = document.getElementById("srch"); if (d) { e.preventDefault(); d.open = true; } }
});

// ---------- kemas kini saya (PM/APM) ----------
let MINE = null, MINE_AT = 0;
async function mineData() {
  if (!MINE || Date.now() - MINE_AT > 60000) { const t = await api("GET", "/tree"), ids = myNodeIds(); MINE = t.nodes.filter((n) => ids.has(n.id) && n.m); MINE_AT = Date.now(); }
  return MINE;
}
const needsAct = (n) => !n.m.submitted || !n.m.curRep || n.m.late.lv > 0;
async function mineBadge() {
  if (!document.getElementById("mineN")) return;
  try { const c = (await mineData()).filter(needsAct).length; for (const el of [document.getElementById("mineN"), document.getElementById("mineN2")]) if (el) { el.hidden = !c; el.textContent = c; el.title = c + " sub-inisiatif perlu tindakan"; } } catch {}
}

// ---------- halaman utama: tindakan seterusnya, kemas kini terkini, kemajuan teras, milestone ----------
const DAY = 864e5;
const dnum = (iso) => Date.parse(String(iso).slice(0, 10) + "T00:00:00Z");
const daysTo = (iso) => Math.round((dnum(iso) - dnum(ME.today)) / DAY);
const agoTxt = (iso) => { const n = -daysTo(iso); return n <= 0 ? "hari ini" : n === 1 ? "semalam" : n + " hari lalu"; };
const leftTxt = (n) => (n === 0 ? "hari ini" : n > 0 ? `${n} hari lagi` : `lewat ${-n} hari`);
const EV_LABEL = { update: "Update", ulasan: "Ulasan", balas: "Balasan", milestone: "Milestone", program: "Program", firma: "Firma", lantik: "Pelantikan" };

function spark(trend) {
  const W = 220, H = 56, P = 4, pts = trend.filter((x) => x.pct != null);
  if (pts.length < 2) return "";
  const max = Math.max(110, ...pts.map((x) => x.pct));
  const X = (m) => P + ((m - 1) / 11) * (W - 2 * P), Yv = (v) => H - P - (v / max) * (H - 2 * P);
  const line = (k) => trend.filter((x) => x[k] != null).map((x, i) => `${i ? "L" : "M"}${X(x.m).toFixed(1)},${Yv(x[k]).toFixed(1)}`).join("");
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend capaian bulanan: ${pts.map((x) => ME.months[x.m - 1] + " " + x.pct + "%").join(", ")}">
    <path d="${line("expected")}" class="exp"/><path d="${line("pct")}" class="act"/>
    <circle cx="${X(last.m)}" cy="${Yv(last.pct)}" r="3.5" class="act"/></svg>`;
}

// Ringkasan eksekutif di atas Laman Utama: 4 angka dalam satu baris, kemudian 5 paling ketinggalan dan 5 paling cemerlang.
function execBlock(x, mode) {
  if (!x || !x.total) return "";
  const d = x.pct != null && x.pctPrev != null ? x.pct - x.pctPrev : null, de = x.expected - x.expectedPrev;
  const st = (p, e) => (p == null ? "none" : p >= e ? "ok" : p >= e - 15 ? "warn" : "bad");
  const ST = { ok: "Ikut jadual", warn: "Perlu perhatian", bad: "Ketinggalan sasaran", none: "Tiada data" };
  const s0 = st(x.pct, x.expected), S5 = mode ? 99 : 5;
  const row = (n, i) => `<li${i >= S5 ? " hidden" : ""}><a href="#/s/${n.id}" title="${esc(n.name)}"><b>${esc(n.id)}</b><span>${esc(n.name)}</span></a>
    <span class="xb" aria-hidden="true"><i class="${st(n.pct, n.expected)}" style="width:${Math.min(100, n.pct || 0)}%"></i><u style="left:${Math.min(100, n.expected)}%"></u></span>
    <span class="xp st ${st(n.pct, n.expected)}">${n.pct}%</span></li>`;
  const list = (arr, id, emptyTxt) => arr.length ? `<ol class="xr" id="${id}">${arr.map(row).join("")}</ol>${arr.length > S5 ? `<button class="btn sm more" data-act="more5" data-id="${id}" aria-expanded="false">Lihat lagi (${arr.length - S5})</button>` : ""}` : empty(...emptyTxt);
  const stat = [["Ikut jadual", "ok"], ["Perlu perhatian", "warn"], ["Ketinggalan sasaran", "bad"], ["Butiran belum diisi", "none"]];
  if (mode === "bot") return list(x.bottom, "x-bot", ["check", "Tiada yang ketinggalan", "Semua sub-inisiatif ikut atau melepasi jangkaan."]);
  if (mode === "top") return list(x.top, "x-top", ["chart", "Belum ada yang mendahului", "Tiada sub-inisiatif yang melepasi jangkaan setakat ini."]);
  if (mode === "figs") return [[x.pct == null ? "–" : x.pct + "%", `capaian KPI utama ${YNOW()} · jangkaan ${x.expected}%`, s0 === "none" ? "" : s0, x.trend ? { spark: x.trend } : null],
    [`${x.onTrack} / ${x.total}`, "sub-inisiatif ikut jadual", "", { ring: ratio(x.onTrack, x.total) }], [rmFmt(x.va35), "unjuran nilai ditambah 2035", "key"], [fmt(x.firms), `firma peserta · ${x.programs} program`]];
  return `<section class="exec" aria-label="Ringkasan eksekutif">
    <h2>Ringkasan eksekutif <span>Tempoh laporan ${mon(ME.period.y, ME.period.m)}</span></h2>
    <div class="xrow">
      <div><span class="xl">Capaian KPI utama ${YNOW()}</span><b class="xn">${x.pct == null ? "–" : x.pct + "%"}</b> <span class="chip ${s0}">${ST[s0]}</span>
        <span class="xs">Jangkaan ${x.expected}%${d != null ? ` · <span class="st ${d >= de ? "ok" : "bad"}"><i class="ar ${d >= 0 ? "u" : "d"}" aria-hidden="true"></i>${d >= 0 ? "naik" : "turun"} ${Math.abs(d)} mata</span>` : ""}</span></div>
      <div><span class="xl">Sub-inisiatif ikut jadual</span><b class="xn">${x.onTrack}<small> / ${x.total}</small></b>
        <span class="stk" title="${stat.map(([k]) => k + ": " + (x.status[k] || 0)).join(", ")}">${stat.map(([k, c]) => x.status[k] ? `<i class="${c}" style="flex:${x.status[k]}"></i>` : "").join("")}</span></div>
      <div><span class="xl">Unjuran nilai ditambah 2035</span><b class="xn">${rmFmt(x.va35)}</b><span class="xs">${x.sv35 ? "Penjimatan " + rmFmt(x.sv35) : "&nbsp;"}</span></div>
      <div><span class="xl">Firma peserta</span><b class="xn">${fmt(x.firms)}</b><span class="xs">${x.programs} program, ${x.activePrograms} aktif</span></div>
    </div>
    <div class="xlists">
      <div><h3>Perlu perhatian segera</h3>${list(x.bottom, "x-bot", ["check", "Tiada yang ketinggalan", "Semua sub-inisiatif ikut atau melepasi jangkaan."])}</div>
      <div><h3>Mendahului jangkaan</h3>${list(x.top, "x-top", ["chart", "Belum ada yang mendahului", "Tiada sub-inisiatif yang melepasi jangkaan setakat ini."])}</div>
    </div>
    <p class="note xlg">Bar: capaian KPI utama. Garis tegak: jangkaan setakat ini.</p></section>`;
}

// ---------- 4 angka atas Laman Utama, ikut peranan ----------
// Sekretariat: pematuhan laporan & pentadbiran. Pengurus teras/agenda: prestasi PM/APM & program di bawahnya.
// Pengurusan atasan & pemerhati: gambaran strategik. PM/APM: sub-inisiatif sendiri sahaja.
function userKind() {
  if (ME.user.is_admin) return "sek";
  if (ME.roles.some((r) => r.level < 3)) return "mgr";
  if (ME.user.exec) return "exec";
  if (ME.roles.some((r) => r.level === 3)) return "pm";
  return "view";
}
function roleFigs(h, mg) {
  const ex = h.exec && h.exec.total ? h.exec : null, k = userKind(), s = mg && mg.summary;
  const tone = (p, e) => (p == null ? "" : p >= e ? "ok" : p >= e - 15 ? "warn" : "bad");
  const kpi = (x, href, lbl) => [x.pct == null ? "–" : x.pct + "%", `${lbl} · jangkaan ${x.expected}%`, tone(x.pct, x.expected), { ring: x.pct }, { href, label: "Lihat inisiatif" }];
  const track = (href) => [`${ex.onTrack} / ${ex.total}`, "sub-inisiatif ikut jadual", "", { ring: ratio(ex.onTrack, ex.total) }, { href, label: "Lihat senarai" }];
  if ((k === "sek" || k === "mgr") && s && ex) {
    const rep = [`${s.reported} / ${s.subs}`, `lapor ikut jadual · <b>${s.late}</b> lewat${s.late2 ? `, ${s.late2} ≥2 bulan` : ""}`, s.late2 ? "bad" : s.late ? "warn" : "ok", { ring: ratio(s.reported, s.subs) },
      ME.user.canRemind ? { href: "#/peringatan", label: "Hantar peringatan" } : { tab: "um", key: "pm", label: "Prestasi PM/APM" }];
    if (k === "sek") return [rep, kpi(ex, "#/pantau", `capaian KPI ${YNOW()}`), track("#/pantau"),
      [`${s.subs - s.noPm} / ${s.subs}`, `lengkap PM/APM · ${s.openComments} ulasan belum dibalas`, s.noPm ? "warn" : "ok", { ring: ratio(s.subs - s.noPm, s.subs) }, { href: "#/admin/lantik", label: "Pelantikan" }]];
    return [kpi(ex, "#/pantau", `capaian KPI skop saya`), rep,
      [`${s.pOk} / ${s.progs}`, `program atas landasan · ${s.pWarn + s.pBad} perlu perhatian`, s.pBad ? "warn" : "", { ring: ratio(s.pOk, s.progs) }, { tab: "um", key: "prog", label: "Lihat program" }],
      [`${s.msDone} / ${s.msTotal}`, `milestone siap · <b>${s.msLate}</b> lewat`, s.msLate ? "bad" : "ok", { ring: ratio(s.msDone, s.msTotal) }, { href: "#/milestone", label: "Lihat milestone" }]];
  }
  if (k === "pm" && h.mine && h.mine.subs) {
    const m = h.mine, MS = msStats(h), lateMs = MS.overdue.filter((x) => x.can).length, myMs = MS.ms.filter((x) => x.can), myDone = myMs.filter((x) => x.status === "Selesai").length, due = m.subs - m.sent - m.late - m.draft;
    return [[m.pct == null ? "–" : m.pct + "%", `capaian KPI sub-inisiatif saya · jangkaan ${m.expected}%`, tone(m.pct, m.expected), { ring: m.pct }, { href: "#/saya", label: "Kemas kini" }],
      [`${m.sent} / ${m.subs}`, `update ${mon(h.period.y, h.period.m)} dihantar${m.late ? ` · <b>${m.late}</b> tertunggak` : due ? ` · ${due} belum` : ""}`, m.late ? "bad" : due ? "warn" : "ok", { ring: ratio(m.sent, m.subs) }, { href: "#/saya", label: "Hantar update" }],
      [`${myDone} / ${myMs.length}`, `milestone siap · ${lateMs ? `<b>${lateMs}</b> lewat · ` : ""}${MS.next.filter((x) => x.can).length} akan datang`, lateMs ? "bad" : "ok", { ring: ratio(myDone, myMs.length) }, { href: "#/milestone", label: "Lihat milestone" }],
      [fmt(m.firms || 0), `firma peserta${m.firmsTarget ? ` · sasaran ${fmt(m.firmsTarget)}` : ""} · ${m.progs || 0} program saya`, "key", { ring: m.firmsTarget ? ratio(m.firms, m.firmsTarget) : null, mid: m.firmsTarget ? null : "F" }, { href: canFirms() ? "#/firma" : "#/program", label: "Lihat firma" }]];
  }
  if (!ex) return [];
  return [kpi(ex, "#/pantau", `capaian KPI utama ${YNOW()}`), track("#/pantau"),
    [rmFmt(ex.va35), "unjuran nilai ditambah 2035", "key", { ring: null, mid: "RM" }, { href: "#/pantau", label: "Lihat teras" }],
    [fmt(ex.firms), `firma peserta${ex.firmsTarget ? ` · sasaran ${fmt(ex.firmsTarget)}` : ""} · ${ex.programs} program`, "", { ring: ex.firmsTarget ? ratio(ex.firms, ex.firmsTarget) : null, mid: ex.firmsTarget ? null : "F" }, { href: canFirms() ? "#/firma" : "#/program", label: canFirms() ? "Lihat firma" : "Lihat program" }]];
}

// ---------- Dashboard pengurusan (Sekretariat, Pengurusan atasan, Pengurus teras/agenda) ----------
// Satu halaman bertab. Tab dan tapisan disimpan dalam URL (#/?tab=pm&f=late) supaya boleh dikongsi dan butang Back berfungsi.
const MST = { ok: ["✓", "Ikut jadual"], warn: ["!", "Perlu perhatian"], bad: ["✕", "Ketinggalan"], none: ["–", "Tiada data"] };
const kcls = (p, e) => (p == null ? "none" : p >= e ? "ok" : p >= e - 15 ? "warn" : "bad");
const stIcon = (c, t) => `<span class="sti ${c}"><i aria-hidden="true">${MST[c] ? MST[c][0] : ""}</i>${t}</span>`;
function mbar(p, e, d) {
  const c = kcls(p, e);
  return `<span class="mbar ${c}" title="Capaian ${p ?? "–"}% · jangkaan ${e}%"><i style="width:${Math.min(100, p || 0)}%"></i><u style="left:${Math.min(100, e)}%"></u></span><b class="mpct ${c}">${p == null ? "–" : p + "%"}</b>${d ? `<span class="dlt ${d > 0 ? "u" : "d"}" title="Berbanding bulan lepas">${d > 0 ? "▲" : "▼"}${Math.abs(d)}</span>` : ""}`;
}
// Garis trend capaian 12 bulan (garis putus: jangkaan).
function trendSvg(tr) {
  const W = 360, H = 120, P = 24, n = 12, X = (m) => P + ((m - 1) / (n - 1)) * (W - 2 * P), mx = Math.max(100, ...tr.map((x) => x.pct || 0)), Y = (v) => H - 18 - (Math.min(v, mx) / mx) * (H - 34);
  const pts = tr.filter((x) => x.pct != null);
  const ln = pts.map((x, i) => `${i ? "L" : "M"}${X(x.m).toFixed(1)},${Y(x.pct).toFixed(1)}`).join("");
  return `<svg class="trd12" viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend capaian: ${pts.map((x) => ME.months[x.m - 1] + " " + x.pct + "%").join(", ")}">
    <path d="M${X(1)},${Y(100 / 12)}L${X(12)},${Y(100)}" class="exp"/>${ln ? `<path d="${ln}" class="act"/>` : ""}
    ${pts.map((x) => `<circle cx="${X(x.m).toFixed(1)}" cy="${Y(x.pct).toFixed(1)}" r="3" class="dot"/>`).join("")}
    ${ME.months.map((m, i) => (i % 2 === 0 ? `<text x="${X(i + 1)}" y="${H - 3}">${m}</text>` : "")).join("")}</svg>`;
}
function mgmtBlock(mg, extra = [], ups = "") {
  const s = mg.summary, R = mg.rows;
  const tB = tabBar("um", [["pm", "Prestasi PM/APM", s.late ? [s.late, s.late2 ? "" : "mute"] : ""], ["prog", "Program", s.pWarn + s.pBad ? [s.pWarn + s.pBad, s.pBad ? "" : "mute"] : ""],
    ...extra.map(([k, t, n]) => [k, t, n]), ["feed", "Laporan & aktiviti", s.openComments ? [s.openComments, "mute"] : ""]]);
  const sev = (r) => (r.late.lv ? 10 + r.late.lv : 0) + ({ bad: 3, warn: 2, none: 1, ok: 0 }[r.status[1]] || 0);
  const rows = R.slice().sort((a, b) => sev(b) - sev(a) || a.id.localeCompare(b.id));
  const exp = rows.length ? rows[0].expected : 0;
  const rep = (r) => !r.submitted ? stIcon("none", "Butiran belum diisi") : r.late.lv ? `<span class="sti ${r.late.lv >= 2 ? "bad" : "warn"}" title="Tertunggak: ${esc(r.late.missing.join(", "))}"><i aria-hidden="true">${r.late.lv >= 2 ? "✕" : "!"}</i>Lewat ${r.late.missing.length} bulan</span>` : stIcon("ok", "Ikut jadual");
  const who = (x) => (x ? `<span title="${esc(x.org || "")}">${esc(x.name)}</span>` : `<span class="sti bad"><i aria-hidden="true">✕</i>belum dilantik</span>`);
  const recent = (r) => r.reminded && Date.parse(mg.today) - Date.parse(r.reminded) < 7 * 864e5;
  const tags = (r) => ["all", r.late.lv ? "late" : "", r.status[1] === "bad" ? "bad" : "", r.pct != null && r.pct >= r.expected ? "top" : ""].join(" ");
  const nTop = rows.filter((r) => r.pct != null && r.pct >= r.expected).length;
  const fl = [["all", "Semua", rows.length], ["late", "Lewat lapor", s.late], ["bad", "Ketinggalan", s.bad], ["top", "Mendahului", nTop]];
  const issues = (r) => [r.ms.late ? `<span class="iss bad" title="${r.ms.late} milestone lewat daripada ${r.ms.total}">${r.ms.late} milestone lewat</span>` : "", r.progs.off ? `<span class="iss warn" title="${r.progs.off} daripada ${r.progs.n} program perlu perhatian">${r.progs.off} program terjejas</span>` : ""].join("") || `<span class="note">Tiada isu</span>`;
  const canBulk = mg.canRemind;
  const th = (k, t, cls = "") => `<th class="${cls}"><button type="button" class="srt" data-act="mSort" data-k="${k}">${t}<i aria-hidden="true"></i></button></th>`;
  const pmT = `<div class="mtools">
      <div class="mfl" role="group" aria-label="Tapis">${fl.map(([k, t, n]) => `<button type="button" class="mfb" data-act="mFilt" data-f="${k}" aria-pressed="false">${t} <b>${n}</b></button>`).join("")}</div>
      <input type="search" id="mQ" class="mq" placeholder="Cari ID, sub-inisiatif atau nama PM/APM" aria-label="Cari sub-inisiatif atau PM/APM">
    </div>
    ${canBulk ? `<div class="mbulk" id="mBulk"><span id="mSel">Tiada dipilih</span><button type="button" class="btn sm" data-act="mRemSel" disabled>Ingatkan yang dipilih</button><button type="button" class="btn sm" data-act="mRemAll">Ingatkan semua yang lewat lapor (${R.filter((r) => r.canRemind && r.late.lv && !recent(r)).length})</button></div>` : ""}
    <table class="tbl mgt" id="mgtPm"><thead><tr>${canBulk ? `<th class="ck"><input type="checkbox" id="mAll" aria-label="Pilih semua yang lewat"></th>` : ""}${th("id", "Sub-inisiatif")}<th>PM / APM</th>${th("late", "Laporan")}${th("pct", `Capaian KPI <span class="note">(jangkaan ${exp}%)</span>`)}<th>Isu</th><th class="ac"><span class="sr">Tindakan</span></th></tr></thead><tbody>
    ${rows.map((r) => `<tr data-id="${r.id}" data-t="${tags(r)}" data-q="${esc((r.id + " " + r.name + " " + (r.pm ? r.pm.name : "") + " " + (r.apm ? r.apm.name : "")).toLowerCase())}" data-pct="${r.pct ?? -1}" data-late="${r.late.lv * 100 + r.late.missing.length}" tabindex="0">
      ${canBulk ? `<td class="ck">${r.canRemind && r.late.lv ? `<input type="checkbox" class="mck" value="${r.id}" aria-label="Pilih ${r.id}">` : ""}</td>` : ""}
      <td data-label="Sub-inisiatif"><a href="#/s/${r.id}"><b>${r.id}</b></a><span class="sn" title="${esc(r.name)}">${esc(r.name)}</span></td>
      <td class="pmw" data-label="PM / APM">${who(r.pm)}<br>${who(r.apm)}</td>
      <td class="nw" data-label="Laporan">${rep(r)}<div class="note">${r.last ? "kemas kini " + agoTxt(r.last) : "belum kemas kini"}</div></td>
      <td class="nw" data-label="Capaian KPI">${mbar(r.pct, r.expected, r.delta)}</td>
      <td data-label="Isu">${issues(r)}</td>
      <td class="nw act">${r.canRemind && r.late.lv ? (recent(r) ? `<span class="note" title="Peringatan terakhir ${dmyt(r.reminded)}">Diingatkan ${agoTxt(r.reminded)}</span>` : `<button class="btn sm" data-act="mRemind" data-id="${r.id}">Ingatkan</button>`) : ""}<button type="button" class="ulas" data-act="mOpen" data-id="${r.id}" title="Lihat butiran & beri ulasan" aria-label="Butiran dan ulasan ${r.id}">${nic("msg")}</button></td></tr>`).join("")}
    </tbody></table><p class="note mnone" id="mNone" hidden>Tiada sub-inisiatif yang sepadan.</p>`;
  const P = mg.programs.slice().sort((a, b) => ({ bad: 0, warn: 1, none: 2, ok: 3 }[a.cls] - { bad: 0, warn: 1, none: 2, ok: 3 }[b.cls]) || a.code.localeCompare(b.code));
  const prT = P.length ? `<table class="tbl mgt" id="mgtPg"><thead><tr><th>Program</th><th>Sub-inisiatif</th><th>Tempoh</th><th>KPI program berbanding masa</th><th>Kedudukan</th><th class="n">Firma</th></tr></thead><tbody>
    ${P.map((x) => `<tr><td data-label="Program"><a href="#/p/${x.id}"><b>${esc(x.code)}</b></a><span class="sn">${esc(x.name)}</span></td><td data-label="Sub-inisiatif"><a href="#/s/${x.node_id}">${x.node_id}</a></td>
      <td class="nw" data-label="Tempoh">${x.start ? dmy(x.start) : "–"} – ${x.end ? dmy(x.end) : "–"}</td>
      <td class="nw" data-label="KPI vs masa">${mbar(x.pct, x.time ?? 0)}<span class="note"> masa ${x.time ?? "–"}%</span></td>
      <td data-label="Kedudukan">${stIcon(x.cls, esc(x.track))}</td>
      <td class="n nw" data-label="Firma">${x.firms}${x.target_firms ? `<span class="note"> / ${x.target_firms}</span>` : ""}${x.incomplete ? `<div class="note">${x.incomplete} data belum lengkap</div>` : ""}</td></tr>`).join("")}
    </tbody></table><p class="note">Bar: capaian KPI program. Garis tegak: peratus tempoh program yang telah berlalu.</p>` : empty("chart", "Tiada program dalam skop");
  const fd = `<div class="mfeed c3"><div><h3>Catatan &amp; balasan PM/APM</h3>${mg.feed.length ? `<ul class="feed">${mg.feed.map((f) => `<li><span class="when">${agoTxt(f.at)}</span>
      <span class="k">${f.kind === "catatan" ? "Catatan " + esc(f.period) : "Balasan"}</span> <a href="#/s/${f.node}"><b>${f.node}</b></a> <span class="note">${esc(f.who || "")}</span><div class="ftx">${esc(f.text)}</div></li>`).join("")}</ul>` : empty("clock", "Belum ada catatan", "Catatan yang PM/APM tulis semasa update bulanan akan muncul di sini.")}</div>
    <div><h3>Ulasan pengurusan belum dibalas (${mg.open.length})</h3>${mg.open.length ? `<ul class="feed">${mg.open.map((c) => `<li><span class="when">${agoTxt(c.at)}</span> <a href="#/s/${c.node}" data-act="mOpen" data-id="${c.node}"><b>${c.node}</b></a> <span class="note">${esc(c.who)}${c.role ? " · " + esc(c.role) : ""}</span><div class="ftx">${esc(c.text)}</div></li>`).join("")}</ul>` : empty("check", "Semua ulasan sudah dibalas")}</div>
    ${ups ? `<div><h3>Kemas kini terkini</h3>${ups}<p class="note"><a href="#/aktiviti">Semua aktiviti 30 hari →</a></p></div>` : ""}</div>`;
  const defs = `<details class="mdef"><summary aria-label="Definisi istilah"><span aria-hidden="true">ⓘ</span> Definisi</summary><div>
      <p>${stIcon("ok", "Ikut jadual")}: capaian KPI utama sama atau melebihi jangkaan setakat ini.</p>
      <p>${stIcon("warn", "Perlu perhatian")}: kurang daripada 15 mata di bawah jangkaan.</p>
      <p>${stIcon("bad", "Ketinggalan")}: lebih 15 mata di bawah jangkaan.</p>
      <p><b>Jangkaan</b>: peratus sasaran tahunan yang sepatutnya dicapai setakat bulan ini (${exp}%).</p>
      <p><b>Lewat lapor</b>: laporan bulanan belum dihantar selepas hari ke-${ME.deadline_day || 5} bulan berikutnya. Lewat 2 bulan atau lebih dimaklumkan juga kepada pengurus teras/agenda.</p>
      <p><b>▲▼</b>: perubahan capaian berbanding bulan lepas (mata peratus).</p>
      <p><b>Program atas landasan</b>: capaian KPI program tidak kurang 10 mata daripada peratus tempoh program yang telah berlalu.</p></div></details>`;
  return `<section class="hbox mgmt" aria-label="Dashboard pengurusan">
    <div class="mbar0"><span class="note">Data setakat ${dmyt(mg.at)}</span>${defs}
      <span class="msp"></span><button type="button" class="btn sm" data-act="mCsv">Muat turun Excel</button><button type="button" class="btn sm" data-act="mPrint">Cetak / PDF</button><button type="button" class="btn sm" data-act="mDigest" title="Ringkasan mingguan juga dihantar automatik setiap Isnin">E-mel ringkasan kepada saya</button></div>
    ${tB.html}${tpanel("um", "pm", tB.cur, pmT)}${tpanel("um", "prog", tB.cur, prT)}${extra.map(([k, , , html]) => tpanel("um", k, tB.cur, html)).join("")}${tpanel("um", "feed", tB.cur, fd)}</section>`;
}
// Tapisan awal ikut peranan: Sekretariat dan pengurus terus nampak yang lewat lapor; pengurusan atasan nampak yang ketinggalan.
const mDefFilter = () => (ME.user.exec && !ME.user.is_admin && !ME.roles.some((r) => r.level < 3) ? "bad" : "late");
function mgmtWire(mg) {
  const tb = document.getElementById("mgtPm");
  if (!tb) return;
  const st = { f: QS.get("f") || TABS.mf || mDefFilter(), q: QS.get("q") || "", k: null, d: 1 };
  const url = () => { const p = new URLSearchParams(); p.set("tab", TABS.um || "pm"); if (st.f !== "all") p.set("f", st.f); if (st.q) p.set("q", st.q); history.replaceState(null, "", "#/?" + p.toString()); };
  const apply = () => {
    TABS.mf = st.f;
    view.querySelectorAll(".mfb").forEach((x) => { const on = x.dataset.f === st.f; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); });
    let n = 0; const q = st.q.trim().toLowerCase();
    tb.querySelectorAll("tbody tr").forEach((tr) => { const ok = tr.dataset.t.split(" ").includes(st.f) && (!q || tr.dataset.q.includes(q)); tr.hidden = !ok; if (ok) n++; if (!ok) { const c = tr.querySelector(".mck"); if (c) c.checked = false; } });
    document.getElementById("mNone").hidden = n > 0; paginate(tb, true); selUpd(); url();
  };
  const selUpd = () => { const n = tb.querySelectorAll(".mck:checked").length, b = view.querySelector('[data-act="mRemSel"]'); if (b) { b.disabled = !n; b.textContent = n ? `Ingatkan yang dipilih (${n})` : "Ingatkan yang dipilih"; } const l = document.getElementById("mSel"); if (l) l.textContent = n ? `${n} dipilih` : "Pilih baris untuk peringatan pukal"; };
  const q = document.getElementById("mQ"); q.value = st.q;
  q.addEventListener("input", () => { st.q = q.value; apply(); });
  const all = document.getElementById("mAll");
  if (all) all.addEventListener("change", () => { tb.querySelectorAll("tbody tr:not([hidden]) .mck").forEach((c) => (c.checked = all.checked)); selUpd(); });
  tb.addEventListener("change", (e) => { if (e.target.classList.contains("mck")) selUpd(); });
  // Klik baris (bukan pautan/butang/kotak pilih) membuka panel butiran.
  tb.addEventListener("click", (e) => { if (e.target.closest("a,button,input")) return; const tr = e.target.closest("tbody tr"); if (tr) mOpen(tr.dataset.id, mg); });
  tb.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("tbody tr")) mOpen(e.target.dataset.id, mg); });
  ACT.mFilt = (b) => { st.f = b.dataset.f; apply(); };
  ACT.mSort = (b) => {
    const k = b.dataset.k; st.d = st.k === k ? -st.d : 1; st.k = k;
    const val = (tr) => (k === "id" ? tr.dataset.id : k === "pct" && tr.dataset.pct === "-1" ? (st.d > 0 ? 1e9 : -1e9) : Number(tr.dataset[k]));
    const dir = k === "pct" ? st.d : k === "late" ? -st.d : st.d;
    [...tb.tBodies[0].rows].sort((a, c) => { const x = val(a), y = val(c); return (x < y ? -1 : x > y ? 1 : 0) * dir; }).forEach((tr) => tb.tBodies[0].appendChild(tr));
    view.querySelectorAll(".srt").forEach((x) => x.setAttribute("aria-sort", x === b ? (st.d > 0 ? "ascending" : "descending") : "none"));
    paginate(tb, true);
  };
  ACT.mOpen = (b) => mOpen(b.dataset.id, mg);
  const sendIds = async (ids, btn) => busy(btn, async () => {
    if (!ids.length) { toast("Tiada sub-inisiatif dipilih.", true); return; }
    const res = await api("POST", "/admin/reminders", { ids });
    toast(`${res.sent} peringatan dihantar/direkod kepada PM/APM.`); await rerender();
  });
  ACT.mRemSel = (btn) => sendIds([...tb.querySelectorAll(".mck:checked")].map((c) => c.value), btn);
  ACT.mRemAll = (btn) => { const ids = mg.rows.filter((r) => r.canRemind && r.late.lv && !(r.reminded && Date.parse(mg.today) - Date.parse(r.reminded) < 7 * 864e5)).map((r) => r.id); if (!confirm(`Hantar peringatan kepada PM/APM bagi ${ids.length} sub-inisiatif yang lewat lapor?`)) return; sendIds(ids, btn); };
  ACT.mRemind = (b) => sendIds([b.dataset.id], b);
  ACT.mCsv = () => mCsv(mg, tb);
  ACT.mPrint = () => window.print();
  ACT.mDigest = (b) => busy(b, async () => { const r = await api("POST", "/mgmt/digest", {}); toast(r.mailReady ? `Ringkasan dihantar ke ${r.to}.` : `Ringkasan direkod dalam peti keluar (e-mel belum disetup).`); });
  view.querySelectorAll('[data-act="ptab"][data-key="um"]').forEach((b) => b.addEventListener("click", () => setTimeout(url, 0)));
  apply();
}
function mCsv(mg, tb) {
  const tab = TABS.um || "pm", cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  let head, lines;
  if (tab === "prog") {
    head = ["Kod program", "Program", "Sub-inisiatif", "Mula", "Tamat", "Capaian KPI program %", "Masa berlalu %", "Kedudukan", "Firma", "Sasaran firma"];
    lines = mg.programs.map((x) => [x.code, x.name, x.node_id, x.start, x.end, x.pct, x.time, x.track, x.firms, x.target_firms]);
  } else {
    const vis = new Set([...tb.querySelectorAll("tbody tr:not([hidden])")].map((tr) => tr.dataset.id));
    head = ["ID", "Sub-inisiatif", "PM", "APM", "Status laporan", "Bulan tertunggak", "Kemas kini terakhir", "Capaian KPI %", "Jangkaan %", "Perubahan vs bulan lepas", "Status", "Milestone siap", "Milestone jumlah", "Milestone lewat", "Program", "Program perlu perhatian"];
    lines = mg.rows.filter((r) => vis.has(r.id)).map((r) => [r.id, r.name, r.pm && r.pm.name, r.apm && r.apm.name, !r.submitted ? "Butiran belum diisi" : r.late.lv ? `Lewat ${r.late.missing.length} bulan` : "Ikut jadual", r.late.missing.join("; "), r.last ? r.last.slice(0, 10) : "", r.pct, r.expected, r.delta, r.status[0], r.ms.done, r.ms.total, r.ms.late, r.progs.n, r.progs.off]);
  }
  const csv = "﻿" + [head, ...lines].map((l) => l.map(cell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `dashboard-${tab === "prog" ? "program" : "prestasi-pm-apm"}-${mg.today}.csv`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
// Panel sisi: butiran ringkas sub-inisiatif tanpa meninggalkan dashboard.
async function mOpen(id, mg) {
  const r = mg.rows.find((x) => x.id === id);
  const { el, close } = sidePanel("Butiran " + id, `<p class="note">Memuatkan ${esc(id)}…</p>`);
  let d;
  try { d = await api("GET", "/node/" + id); } catch (e) { el.innerHTML += `<p class="err">${esc(e.message)}</p>`; return; }
  const m = d.metrics, T = mg.today, c = kcls(m.pct, m.expected);
  const pmL = (k, x) => `<div><span>${k}</span><b>${x ? esc(x.name) : "belum dilantik"}</b>${x ? `<a class="note" href="mailto:${esc(x.email)}">${esc(x.email)}</a><span class="note">${esc(x.org || "")}</span>` : ""}</div>`;
  const ms = d.milestones.slice().sort((a, b) => (a.due || "").localeCompare(b.due || ""));
  const msRow = (x) => { const late = x.status !== "Selesai" && x.due && x.due < T; return `<li class="${x.status === "Selesai" ? "ok" : late || x.status === "Tertangguh" ? "bad" : "warn"}"><b>${esc(x.name)}</b><span class="note">${x.due ? dmy(x.due) : "tiada tarikh"} · ${esc(x.status)}${late ? " · lewat" : ""}</span></li>`; };
  const cms = d.comments.slice().sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 5);
  const canCm = d.can.manager || d.can.admin || d.can.adminOf;
  el.innerHTML = `<button class="drw-x" type="button" data-act="drwX" aria-label="Tutup">×</button>
    <p class="drw-tr note">${d.path.map((x) => esc(x.id)).join(" › ")}</p><h2>${esc(id)} · ${esc(d.node.name)}</h2>
    <div class="dsum">${stIcon(c, MST[c][1])} ${m.late.lv ? `<span class="sti ${m.late.lv >= 2 ? "bad" : "warn"}"><i aria-hidden="true">!</i>Lewat lapor: ${m.late.missing.map((x) => mon(x.y, x.m)).join(", ")}</span>` : stIcon("ok", "Laporan ikut jadual")}</div>
    <div class="drw-k">${pmL("PM", d.pm)}${pmL("APM", d.apm)}<div><span>Capaian KPI utama</span><b class="mpct ${c}">${m.pct == null ? "–" : m.pct + "%"}</b><span class="note">jangkaan ${m.expected}%${r && r.delta ? ` · ${r.delta > 0 ? "▲" : "▼"} ${Math.abs(r.delta)} mata berbanding bulan lepas` : ""}</span></div>
      <div><span>Kemas kini terakhir</span><b>${m.lastAt ? dmy(m.lastAt) : "–"}</b>${r && r.reminded ? `<span class="note">Peringatan terakhir ${dmyt(r.reminded)}</span>` : ""}</div></div>
    ${m.kpi ? `<h3>Trend capaian ${YNOW()}</h3><p class="note">${esc(m.kpi.name)}: ${fmt(m.ytd, 2)} / ${fmt(m.target, 2)} ${esc(m.kpi.unit || "")}</p>${r ? trendSvg(r.trend) : ""}<p class="note lg"><i class="lgA"></i> capaian <i class="lgE"></i> jangkaan</p>` : `<p class="note">KPI utama belum ditetapkan.</p>`}
    <h3>Milestone (${ms.filter((x) => x.status === "Selesai").length}/${ms.length} siap)</h3>${ms.length ? `<ul class="dms">${ms.map(msRow).join("")}</ul>` : `<p class="note">Tiada milestone.</p>`}
    <h3>Program (${d.programs.length})</h3>${d.programs.length ? `<ul class="dms">${d.programs.map((p) => `<li><a href="#/p/${p.id}" data-act="drwGo"><b>${esc(p.code)}</b></a> <span class="note">${esc(p.name)} · ${esc(p.status)} · ${p.firms ?? 0} firma</span></li>`).join("")}</ul>` : `<p class="note">Tiada program.</p>`}
    <h3>Ulasan terkini</h3>${cms.length ? `<ul class="dcm">${cms.map((x) => `<li><span class="note">${agoTxt(x.at)} · ${esc(x.name)}${x.role_label ? " · " + esc(x.role_label) : ""}</span><div>${esc(x.body)}</div></li>`).join("")}</ul>` : `<p class="note">Belum ada ulasan.</p>`}
    ${canCm ? `<form class="fm" data-form="mCm"><label for="mCmB">Ulasan kepada PM/APM</label><textarea id="mCmB" name="body" rows="3" required placeholder="Contoh: Mohon jadual pemulihan sebelum mesyuarat bulan depan."></textarea><div class="tools"><button class="btn pri" type="submit">Hantar ulasan</button></div></form>` : ""}
    <div class="tools drw-ft">${r && r.canRemind && r.late.lv ? `<button class="btn" type="button" data-act="mRemind" data-id="${id}">Ingatkan PM/APM</button>` : ""}<a class="btn" href="#/s/${id}">Buka halaman penuh →</a></div>`;
  ACT.mCm = (frm, btn) => busy(btn, async () => { await api("POST", `/node/${id}/comments`, { body: frm.elements.body.value }); toast("Ulasan dihantar dan PM/APM dimaklumkan melalui e-mel."); close(); await rerender(); });
  el.querySelectorAll("a[href^='#/']").forEach((a) => a.addEventListener("click", () => close()));
}

async function utama() {
  const [h, mg] = await Promise.all([api("GET", "/home"), ME.user.mgmt ? api("GET", "/mgmt").catch(() => null) : null]);
  const p = h.period, left = daysTo(`${p.due.y}-${String(p.due.m).padStart(2, "0")}-${String(p.due.d).padStart(2, "0")}`);
  const first = (ME.user.name || ME.user.email).split(" ")[0];
  const roleTxt = ME.user.national ? "Sekretariat MPC" : ME.user.regionAdmin ? "Sekretariat " + esc(ME.user.admin_region)
    : ME.roles.length ? [...new Set(ME.roles.map((r) => r.level === 1 ? "Pengurus teras" : r.level === 2 ? "Pengurus agenda" : r.role))].join(", ") : ME.viewerOf.length ? "Viewer" : "";

  // 1. Tindakan seterusnya
  const lvCls = { 3: "bad", 2: "warn", 1: "ok" };
  const SHOW = 99;
  const more = (n, id) => (n > SHOW ? `<button class="btn sm more" data-act="more" data-id="${id}" aria-expanded="false">Lihat lagi (${n - SHOW})</button>` : "");
  const acts = h.actions.length ? `<ol class="acts" id="l-acts">${h.actions.map((a, i) => `<li class="${lvCls[a.lv]}"${i >= SHOW ? " hidden" : ""}><a href="${a.href}">${esc(a.text)}</a>${a.list ? `<span class="ids">${a.list.map((id) => `<a href="#/s/${id}">${id}</a>`).join(" ")}</span>` : ""}</li>`).join("")}</ol>${more(h.actions.length, "l-acts")}`
    : `${empty("check", "Tiada tindakan tertunggak", "Semua dalam jadual.")}`;

  // 2. Kemas kini terkini
  const ups = h.updates.length ? `<ul class="feed" id="l-ups">${h.updates.map((e, i) => `<li${i >= SHOW ? " hidden" : ""}><span class="when">${agoTxt(e.at)}${e.fresh ? ` <span class="new">baharu</span>` : ""}</span>
      <span class="k">${EV_LABEL[e.kind] || ""}</span> <a href="${e.href}"><b>${esc(e.node)}</b> ${esc(e.text)}</a></li>`).join("")}</ul>${more(h.updates.length, "l-ups")}`
    : `${empty("clock", "Tiada kemas kini dalam 30 hari lalu")}`;

  // 3. Kemajuan mengikut teras
  const order = [["Ikut jadual", "ok"], ["Perlu perhatian", "warn"], ["Ketinggalan sasaran", "bad"], ["Butiran belum diisi", "none"]];
  const teras = h.teras.map((t) => {
    const other = t.total - order.reduce((a, [k]) => a + (t.status[k] || 0), 0);
    return `<article class="tcard" data-t="${t.id}">
      <h3><span class="ti" aria-hidden="true"></span><a href="#/pantau" data-act="openT" data-id="${t.id}">Teras ${t.id}</a></h3><p class="tn">${esc(t.name)}</p>
      <div class="tbig"><b>${t.pct == null ? "–" : t.pct + "%"}</b><span>purata capaian KPI utama<br>jangkaan ${t.expected}% setakat ini</span></div>
      <div class="tbar" title="Capaian ${t.pct ?? "–"}%, jangkaan ${t.expected}%"><i style="width:${Math.min(100, t.pct || 0)}%"></i><u style="left:${Math.min(100, t.expected)}%"></u></div>
      <ul class="sc">${order.map(([k, c]) => `<li class="st ${c}"><b>${t.status[k] || 0}</b> ${k}</li>`).join("")}${other ? `<li class="st none"><b>${other}</b> lain-lain</li>` : ""}</ul>
      ${spark(t.trend)}
      <p class="note">${t.total} sub-inisiatif · ${t.late} lewat update${t.va35 ? " · VA 2035 " + rmFmt(t.va35) : ""}${t.sv35 ? " · jimat " + rmFmt(t.sv35) : ""}</p>
    </article>`;
  }).join("");

  // 4. Milestone: satu baris ringkas; butiran penuh di halaman Milestone
  const T = h.today, MS = msStats(h);
  const ex = h.exec && h.exec.total ? h.exec : null;
  const tA = tabBar("u1", [["bot", `Perlu perhatian${ex ? " (" + ex.bottom.length + ")" : ""}`], ["top", `Mendahului${ex ? " (" + ex.top.length + ")" : ""}`]]);
  // Milestone: format sama seperti panel lain (tab + senarai bertanda warna)
  if (!TABS.u3) TABS.u3 = MS.overdue.length ? "late" : "next";
  const tC = tabBar("u3", [["late", `Lewat (${MS.overdue.length})`], ["next", `Akan datang (${MS.next.length})`], ["held", `Tertangguh (${MS.held.length})`]]);
  const msList = (arr, ic, t1, t2) => arr.length ? `<ol class="acts">${arr.slice().sort((x, y) => (x.due || "").localeCompare(y.due || "")).slice(0, 30).map((x) => { const d = x.due ? daysTo(x.due) : null;
    return `<li class="${x.status === "Tertangguh" || (d != null && d < 0) ? "bad" : d != null && d <= 14 ? "warn" : "ok"}"><a href="#/s/${x.node_id}">${esc(x.name)}</a>
      <span class="ids"><a href="#/s/${x.node_id}">${x.node_id}</a><span>${x.due ? dmy(x.due) + " · " + leftTxt(d) : "tiada tarikh"}</span>${x.can && x.status !== "Selesai" ? `<button class="lnk2 msdone" data-act="qMsDone" data-id="${x.id}">✓ Tandakan selesai</button>` : ""}</span></li>`; }).join("")}</ol>` : empty(ic, t1, t2);
  const tB = tabBar("u2", ME.user.exec ? [["ups", "Kemas kini terkini"]] : [["acts", `Tindakan seterusnya (${h.actions.length})`], ["ups", "Kemas kini terkini"]]);
  // Pengurusan: semua kandungan Laman Utama dalam satu dashboard bertab (seluruh halaman).
  const col = (...xs) => `<div class="mcols c${xs.length}">${xs.map(([t, html]) => `<div><h3>${t}</h3>${html}</div>`).join("")}</div>`;
  const mgExtra = () => [
    ["teras", "Kemajuan teras", "", `<div class="tgrid">${teras || empty("target", "Tiada sub-inisiatif dalam skop anda")}</div>`],
    ["ms", "Milestone", MS.overdue.length, col([`Lewat (${MS.overdue.length})`, msList(MS.overdue, "check", "Tiada milestone lewat", "Semua milestone yang sepatutnya siap sudah selesai.")], [`Akan datang (${MS.next.length})`, msList(MS.next, "flag", "Tiada milestone akan datang")], [`Tertangguh (${MS.held.length})`, msList(MS.held, "check", "Tiada milestone tertangguh")])
      + `<p class="note">${MS.pctDue == null ? "" : `<b>${MS.pctDue}%</b> siap ikut jadual · `}<a href="#/milestone">Halaman Milestone →</a></p>`],
  ];
  view.innerHTML = `${pstrip({ crumb: `${dmy(T)}${roleTxt ? " · " + roleTxt : ""}`, title: `Selamat datang, ${esc(first)}`,
      sub: (ME.user.exec ? `Kedudukan pelaksanaan setakat ${dmy(T)}: ${h.count} sub-inisiatif.` : `Update <b>${mon(p.y, p.m)}</b> sebelum <b>${dueTxt(p.due)}</b> (${leftTxt(left)}) · ${h.count} sub-inisiatif.`)
        + (myNodeIds().size ? ` <a class="btn sm pri" href="#/saya">Pergi ke Kemas Kini →</a>` : ""),
      figs: roleFigs(h, mg) })}
    ${mg ? mgmtBlock(mg, mgExtra(), ups) : `<div class="dash">
      <section class="hbox dcol"><h2>Sub-inisiatif</h2>${tA.html}<div class="dbody">${ex ? tpanel("u1", "bot", tA.cur, execBlock(ex, "bot")) + tpanel("u1", "top", tA.cur, execBlock(ex, "top")) : `${empty("chart", "Tiada data")}`}</div>
        <p class="note dfoot">Bar: capaian KPI utama. Garis tegak: jangkaan setakat ini.</p></section>
      <section class="hbox dcol">${ME.user.exec ? "<h2>Aktiviti</h2>" : "<h2>Tugasan &amp; aktiviti</h2>"}${tB.html}<div class="dbody">${ME.user.exec ? "" : tpanel("u2", "acts", tB.cur, acts)}${tpanel("u2", "ups", tB.cur, ups)}</div>
        <p class="dfoot"><a href="#/aktiviti">Semua aktiviti 30 hari →</a></p></section>
      <section class="hbox dcol"><h2>Milestone</h2>${tC.html}<div class="dbody">${tpanel("u3", "late", tC.cur, msList(MS.overdue, "check", "Tiada milestone lewat", "Semua milestone yang sepatutnya siap sudah selesai."))}${tpanel("u3", "next", tC.cur, msList(MS.next, "flag", "Tiada milestone akan datang"))}${tpanel("u3", "held", tC.cur, msList(MS.held, "check", "Tiada milestone tertangguh"))}</div>
        <p class="dfoot"><span class="note">${MS.pctDue == null ? "" : `<b>${MS.pctDue}%</b> siap ikut jadual · `}</span><a href="#/milestone">Halaman Milestone →</a></p></section>
    </div>
    <section class="sec tsec"><h2>Kemajuan mengikut teras <a class="note" href="#/pantau">Buka struktur inisiatif →</a></h2>
      <div class="tgrid">${teras || `${empty("target", "Tiada sub-inisiatif dalam skop anda")}`}</div>
    </section>`}`;
  ACT.more = (b) => {
    const open = b.getAttribute("aria-expanded") !== "true", items = [...document.getElementById(b.dataset.id).children];
    items.forEach((li, i) => { li.hidden = !open && i >= SHOW; });
    b.setAttribute("aria-expanded", String(open));
    b.textContent = open ? "Tunjuk 5 sahaja" : `Lihat lagi (${items.length - SHOW})`;
  };
  ACT.more5 = ACT.more;
  ACT.openT = (b) => { S.open.add(b.dataset.id); location.hash = "#/pantau"; };
  view.querySelectorAll("[data-ulas]").forEach((a) => a.addEventListener("click", () => { TABS.sub = "ulas"; }));
  if (mg) mgmtWire(mg);
}

// ---------- kemas kini pantas: status program, status milestone, nilai KPI bulan ini, daerah firma ----------
// Dipaparkan di mana-mana halaman yang menyenaraikan item tersebut, hanya kepada pengguna yang boleh mengemas kininya.
// Selepas disimpan, halaman semasa dimuat semula pada kedudukan skrol yang sama.
async function rerender() { const y = window.scrollY; MINE = null; MCACHE.clear(); await route(); window.scrollTo(0, y); }
async function quickSave(el, fn, msg) {
  el.disabled = true;
  const sn = snapView(el), prev = el.dataset.v, chg = el.dataset.chg;
  try {
    await fn(); await rerender(); restoreView(sn);
    // Status yang ditukar boleh dibatalkan terus dari notifikasi.
    const undo = prev != null && chg && el.tagName === "SELECT" && prev !== el.value
      ? () => { const n = sn.key && view.querySelector(sn.key); if (n) { n.value = prev; GLOBAL[chg](n); } } : null;
    toast(msg, false, { undo });
  }
  catch (e) { toast(e.message, true); if (el.dataset.v != null) el.value = el.dataset.v; el.disabled = false; }
}
const qProgStatus = (p) => `<select class="qsel ${PSTAT[p.status] || ""}" data-chg="qProgSt" data-p="${p.id}" data-v="${esc(p.status)}" aria-label="Status program ${esc(p.code)}" title="Tukar status program (disimpan terus)">${opts(Object.keys(PSTAT), p.status)}</select>`;
const MS_CLS = { "Belum mula": "none", "Dalam pelaksanaan": "warn", Selesai: "ok", Tertangguh: "bad" };
const qMsStatus = (x) => `<select class="qsel ${MS_CLS[x.status] || ""}" data-chg="qMsSt" data-id="${x.id}" data-v="${esc(x.status)}" aria-label="Status milestone ${esc(x.name)}" title="Tukar status milestone (disimpan terus)">${opts(MS_STATUS, x.status)}</select>`;
const msCell = (x) => (x.can ? qMsStatus(x) : `<span class="st ${MS_CLS[x.status] || ""}">${esc(x.status)}</span>`);
const progCell = (p) => (p.can ? qProgStatus(p) : `<span class="st ${PSTAT[p.status]}">${esc(p.status)}</span>`);
// Nilai KPI utama bagi tempoh laporan semasa (satu nombor). Laporan penuh semua KPI kekal di halaman sub-inisiatif.
// Semakan silang: jumlah capaian KPI program yang dipautkan kepada KPI sub-inisiatif ini.
function linkHint(k, prog, ytdV) {
  if (!prog || !prog.n) return `<span class="lhint none">Tiada KPI program dipautkan kepada KPI ini.</span>`;
  const a = prog.actual ?? 0, diff = ytdV != null && a ? Math.abs(ytdV - a) / Math.max(ytdV, a) : 0;
  return `<span class="lhint ${diff > 0.25 ? "warn" : ""}" title="Jumlah capaian semasa ${prog.n} KPI program (${prog.progs} program) yang dipautkan kepada KPI ini">Program terpaut: <b>${fmt(a, 2)}</b>${prog.target ? ` / ${fmt(prog.target, 2)}` : ""} ${esc(k.unit || "")} (${prog.progs} program)${ytdV != null ? ` · laporan setakat ini <b>${fmt(ytdV, 2)}</b>` : ""}${diff > 0.25 ? " · <b>berbeza ketara, semak</b>" : ""}</span>`;
}
function qKpiMonth(nodeId, m, prog) {
  if (!m.kpi) return `<p class="note">KPI utama belum ditetapkan. <a href="#/s/${nodeId}" data-jump="kpis">Tetapkan KPI</a></p>`;
  if (!m.submitted) return `<p class="note">Hantar butiran sub-inisiatif dahulu sebelum melapor nilai bulanan.</p>`;
  const P = m.cp || ME.period;
  return `<form class="fm inl qkm" data-form="qKpiM" data-k="${m.kpi.id}" data-y="${P.y}" data-m="${P.m}">
    <label for="qk-${m.kpi.id}">${esc(m.kpi.name)} · ${mon(P.y, P.m)}<small>${m.kpi.type === "kadar" ? "kadar terkini" : "jumlah bagi bulan ini sahaja"}${m.kpi.unit ? " (" + esc(m.kpi.unit) + ")" : ""}${m.curRep ? " · sudah dilapor" : ""}</small></label>
    <input id="qk-${m.kpi.id}" name="value" type="number" step="any" min="0" value="${m.curVal ?? ""}" placeholder="nilai">
    <button class="btn sm pri" type="submit">${m.curRep ? "Kemas kini" : "Hantar"}</button>${prog !== undefined ? linkHint(m.kpi, prog, m.ytd) : ""}</form>`;
}
// Senarai firma yang belum ada daerah, dengan pilihan daerah mengikut negeri firma.
function noDistrictBox(rows, opt = {}) {
  const by = new Map();
  for (const x of rows) if (x.gaps.includes("daerah") && (x.can || ME.user.national || ME.user.regionAdmin) && (!opt.state || x.state === opt.state)) {
    const f = by.get(x.firm_id) || { id: x.firm_id, name: x.firm_name, ssm: x.ssm_no, state: x.state, progs: [] };
    f.progs.push(x.code); by.set(x.firm_id, f);
  }
  const list = [...by.values()];
  if (!list.length) return opt.empty || "";
  const dl = (st) => (REFD ? REFD.districts.filter((d) => d.state === st).map((d) => d.name) : []);
  const stName = (c) => (REFD ? (REFD.states.find((x) => x.code === c) || {}).name || c : c);
  return `<p class="note">${list.length} firma belum ada daerah, jadi tidak dikira dalam peta daerah. Pilih daerah dan tekan Simpan.</p>
    <div class="scroll"><table class="tbl nodist"><thead><tr><th>Firma</th><th>Program</th><th>Negeri</th><th>Daerah</th></tr></thead><tbody>
    ${list.map((f) => { const ds = dl(f.state); return `<tr><td><b>${esc(f.name)}</b><div class="note">SSM ${esc(f.ssm || "–")}</div></td><td>${esc([...new Set(f.progs)].join(", "))}</td><td>${esc(stName(f.state) || "–")}</td>
      <td>${ds.length ? `<form class="fm inl" data-form="qDist" data-f="${f.id}"><select name="district" required aria-label="Daerah ${esc(f.name)}">${opts(ds, "", (x) => x, (x) => x, "— pilih daerah —")}</select><button class="btn sm pri" type="submit">Simpan</button></form>`
        : `<span class="note">${f.state ? "Senarai daerah negeri ini belum ada." : "Negeri firma belum diisi."} <a href="#/firma">Ubah firma</a></span>`}</td></tr>`; }).join("")}
    </tbody></table></div>`;
}
// Butang "Kemas kini KPI" dalam jadual program: buka baris di bawahnya dengan capaian setiap KPI program.
function qProgBtn(p, cols) { return p.can ? `<button class="btn sm" data-act="qProgOpen" data-p="${p.id}" data-cols="${cols}" aria-expanded="false">KPI</button>` : ""; }
Object.assign(GLOBAL, {
  qProgSt: (el) => quickSave(el, () => api("PUT", `/program/${el.dataset.p}`, { only_status: 1, status: el.value }), "Status program disimpan."),
  qMsSt: (el) => quickSave(el, () => api("PUT", `/milestone/${el.dataset.id}`, { only_status: 1, status: el.value }), "Status milestone disimpan."),
  qMsDone: (b) => quickSave(b, () => api("PUT", `/milestone/${b.dataset.id}`, { only_status: 1, status: "Selesai" }), "Milestone ditanda selesai."),
  qKpiM: (f, btn) => quickSave(btn, () => api("PUT", `/kpi/${f.dataset.k}/monthly`, { year: Number(f.dataset.y), month: Number(f.dataset.m), value: f.elements.value.value === "" ? null : Number(f.elements.value.value) }), "Nilai bulan ini disimpan."),
  qDist: (f, btn) => quickSave(btn, () => api("PUT", `/firm/${f.dataset.f}`, { only_district: 1, district: f.elements.district.value }), "Daerah firma disimpan."),
  qPkpi: (f, btn) => quickSave(btn, () => api("PUT", `/pkpi/${f.dataset.k}`, { only_actual: 1, actual: f.elements.actual.value }), "Capaian KPI program disimpan."),
  qProgOpen: async (b) => {
    const tr = b.closest("tr"), nx = tr.nextElementSibling;
    if (nx && nx.classList.contains("qprow")) { nx.remove(); b.setAttribute("aria-expanded", "false"); return; }
    const row = document.createElement("tr"); row.className = "qprow";
    row.innerHTML = `<td colspan="${b.dataset.cols}"><p class="note">Memuatkan…</p></td>`; tr.after(row); b.setAttribute("aria-expanded", "true");
    try {
      const d = await api("GET", "/program/" + b.dataset.p);
      row.firstElementChild.innerHTML = `<div class="qpbox"><h4>Capaian KPI · ${esc(d.program.code)}</h4>${d.kpis.length ? d.kpis.map((k) => `<form class="fm inl mpf" data-form="qPkpi" data-k="${k.id}"><label>${esc(k.name)}<small>sasaran ${fmt(k.target, 2)} ${esc(k.unit || "")} · ${dmy(k.due)}</small></label>
        <input name="actual" type="number" step="any" value="${k.actual ?? ""}" placeholder="capaian" aria-label="Capaian ${esc(k.name)}"><button class="btn sm pri" type="submit">Simpan</button></form>`).join("")
        : `<p class="note"><span class="st bad">Belum ada KPI.</span> <a href="#/p/${d.program.id}">Tambah KPI di halaman program</a></p>`}
        <p class="note"><a href="#/p/${d.program.id}">Firma peserta dan butiran penuh di halaman program →</a></p></div>`;
    } catch (e) { row.firstElementChild.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  },
});


// ---------- kemas kini saya: sub-inisiatif dan program milik PM/APM ----------
// Jumlahkan KPI program (daripada senarai program) yang dipautkan kepada satu KPI sub-inisiatif.
function progLink(progs, kpiId) {
  const ls = progs.flatMap((p) => (p.links || []).filter((l) => l.kpi === kpiId).map((l) => ({ ...l, pid: p.id })));
  if (!ls.length) return null;
  return { n: ls.length, progs: new Set(ls.map((l) => l.pid)).size, actual: ls.reduce((a, l) => a + (l.actual || 0), 0), target: ls.reduce((a, l) => a + (l.target || 0), 0) };
}
async function myPage() {
  MINE = null;
  const [nodes, pr, inc] = await Promise.all([mineData(), api("GET", "/programs").catch(() => ({ programs: [] })), api("GET", "/firms/incomplete").catch(() => ({ rows: [] })), ref()]);
  const ids = myNodeIds(), p = ME.period, left = daysTo(`${p.due.y}-${String(p.due.m).padStart(2, "0")}-${String(p.due.d).padStart(2, "0")}`);
  const progs = pr.programs.filter((x) => ids.has(x.node_id));
  const roleOf = (id) => [...new Set(ME.roles.filter((r) => r.node_id === id).map((r) => r.role))].join(" & ");
  const done = nodes.filter((n) => n.m.curRep).length, act = nodes.filter(needsAct).length;
  const card = (n) => {
    const m = n.m, rows = [];
    rows.push(m.submitted ? ["Butiran sub-inisiatif", `<span class="st ok">Lengkap</span>`] : ["Butiran sub-inisiatif", `<span class="st bad">Belum dihantar</span>`]);
    rows.push([`Update ${mon(p.y, p.m)}`, m.curRep ? `<span class="st ok">Sudah dihantar</span>` : `<span class="st ${left < 0 ? "bad" : "warn"}">Belum · ${leftTxt(left)}</span>`]);
    if (m.late.lv) rows.push(["Tertunggak", `<span class="st bad">${m.late.missing.map((x) => mon(x.y, x.m)).join(", ")}</span>`]);
    rows.push(["Capaian KPI utama", m.pct == null ? "–" : `${m.pct}% <span class="note">(jangkaan ${m.expected}%)</span>`]);
    const go = !m.submitted ? ["Isi butiran", "details"] : !m.curRep || m.late.lv ? [`Isi update ${mon(p.y, p.m)}`, "monthly"] : ["Buka", ""];
    return `<article class="mycard${needsAct(n) ? " need" : ""}"><div class="mh"><a href="#/s/${n.id}"><b>${esc(n.id)}</b> ${esc(n.name)}</a><span class="chip none">${esc(roleOf(n.id))}</span></div>
      <dl>${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>
      <div class="myq">${qKpiMonth(n.id, m, m.kpi ? progLink(progs, m.kpi.id) : undefined)}</div>
      <div class="mya"><a class="btn ${needsAct(n) ? "pri" : ""}" href="#/s/${n.id}" data-jump="${go[1]}">${go[0] === "Buka" ? "Buka sub-inisiatif" : go[0]}</a>
        ${go[1] === "monthly" ? "" : `<a class="btn sm" href="#/s/${n.id}" data-jump="monthly">Update bulanan</a>`}<a class="btn sm" href="#/s/${n.id}" data-jump="milestones">Status milestone</a><a class="btn sm" href="#/s/${n.id}" data-jump="progAdd">+ Tambah program</a></div></article>`;
  };
  const noDist = noDistrictBox(inc.rows.filter((x) => ids.has(x.node_id)));
  const ndCount = new Set(inc.rows.filter((x) => ids.has(x.node_id) && x.gaps.includes("daerah")).map((x) => x.firm_id)).size;
  const tk = tabBar("kk", [["prog", `Program saya (${progs.length})`], ["nd", "Firma tanpa daerah", ndCount || ""]]);
  view.innerHTML = `${pstrip({ title: "Kemas Kini", sub: `Tempoh laporan <b>${mon(p.y, p.m)}</b>, tarikh akhir <b>${dueTxt(p.due)}</b> (${leftTxt(left)}). Nilai KPI bulan ini, status program, capaian KPI program dan daerah firma.`,
      figs: [[nodes.length, "sub-inisiatif saya"], [`${done} / ${nodes.length}`, `sudah hantar update ${mon(p.y, p.m)}`, done === nodes.length ? "ok" : "warn", { ring: ratio(done, nodes.length) }],
        [act, "perlu tindakan", act ? "bad" : "ok"], [progs.length, "program saya"]] })}
    <div class="kk2">
      <section class="sec kcol"><h2>Sub-inisiatif saya</h2><div class="kbody">${nodes.length ? `<div class="mygrid">${nodes.sort((a, b) => needsAct(b) - needsAct(a)).map(card).join("")}</div>` : `<p class="note">Anda belum dilantik sebagai PM atau APM.</p>`}</div></section>
      <section class="sec kcol" id="tanpa-daerah">${tk.html}
        ${tpanel("kk", "prog", tk.cur, `${progs.length ? `<div class="tfull"><table class="tbl"><thead><tr><th>Program</th><th>Sub-inisiatif</th><th>Status</th><th class="n">Firma / sasaran</th><th>KPI program</th><th class="n">Data belum lengkap</th><th></th></tr></thead><tbody>
      ${progs.map((x) => `<tr><td><a href="#/p/${x.id}"><b>${esc(x.code)}</b></a><div>${esc(x.name)}</div></td><td><a href="#/s/${x.node_id}">${esc(x.node_id)}</a></td><td>${progCell(x)}</td>
        <td class="n">${fmt(x.firms)}${x.target_firms ? " / " + fmt(x.target_firms) : ""}</td><td>${x.kpis ? x.kpis + " KPI" + (x.kpi_pct != null ? " · " + Math.round(x.kpi_pct) + "%" : "") : `<span class="st bad">Tiada KPI</span>`}</td><td class="n ${x.incomplete ? "st bad" : ""}">${fmt(x.incomplete)}</td><td>${qProgBtn(x, 7)}</td></tr>`).join("")}
    </tbody></table></div><p class="note">Tukar status terus dalam jadual (disimpan serta-merta). Tekan <b>KPI</b> untuk mengisi capaian KPI program.</p>` : `${empty("layers", "Belum ada program", "Tambah program dari halaman sub-inisiatif.")}`}`)}
        ${tpanel("kk", "nd", tk.cur, noDist || `<p class="note"><span class="st ok">Lengkap.</span> Semua firma dalam program anda sudah ada daerah.</p>`)}</section>
    </div>`;
  view.querySelectorAll("[data-jump]").forEach((a) => a.addEventListener("click", () => { S.jump = a.dataset.jump || null; }));
}

// ---------- aktiviti: semua kemas kini 30 hari lalu ----------
async function activityPage() {
  const h = await api("GET", "/home");
  const kinds = [...new Set(h.updates.map((e) => e.kind))], k = kinds.includes(S.akind) ? S.akind : "";
  const list = h.updates.filter((e) => !k || e.kind === k);
  view.innerHTML = `<h1>Aktiviti terkini</h1>
    <p class="lead">Kemas kini dalam skop anda sepanjang 30 hari lalu: update bulanan, ulasan, milestone, program, firma dan pelantikan.</p>
    <div class="seg" role="group" aria-label="Jenis aktiviti" style="margin:16px 0 24px;display:inline-flex"><button data-act="ak" data-k="" aria-pressed="${!k}">Semua (${h.updates.length})</button>${kinds.map((x) => `<button data-act="ak" data-k="${x}" aria-pressed="${k === x}">${EV_LABEL[x] || x} (${h.updates.filter((e) => e.kind === x).length})</button>`).join("")}</div>
    <section class="sec" style="margin-top:0">${list.length ? `<ul class="feed">${list.map((e) => `<li><span class="when">${dmy(e.at)} · ${agoTxt(e.at)}${e.fresh ? ` <span class="new">baharu</span>` : ""}</span>
      <span class="k">${EV_LABEL[e.kind] || ""}</span> <a href="${e.href}"><b>${esc(e.node)}</b> ${esc(e.text)}</a></li>`).join("")}</ul>` : `${empty("clock", "Tiada aktiviti")}`}</section>`;
  ACT.ak = (b) => { S.akind = b.dataset.k; activityPage(); };
}

// ---------- milestone: kemajuan semasa, senarai lewat, seterusnya dan kalendar ----------
function msStats(h) {
  const ms = h.milestones, T = h.today;
  const dueNow = ms.filter((x) => x.due && x.due <= T), doneNow = dueNow.filter((x) => x.status === "Selesai").length;
  return { ms, dueNow, doneNow, pctDue: dueNow.length ? Math.round((doneNow / dueNow.length) * 100) : null,
    overdue: ms.filter((x) => x.status !== "Selesai" && x.due && x.due < T), held: ms.filter((x) => x.status === "Tertangguh"),
    doneAll: ms.filter((x) => x.status === "Selesai").length, next: ms.filter((x) => x.status !== "Selesai" && x.due && x.due >= T) };
}
async function milestonePage() {
  const h = await api("GET", "/home");
  const ms = h.milestones, T = h.today;
  const dueNow = ms.filter((x) => x.due && x.due <= T);
  const doneNow = dueNow.filter((x) => x.status === "Selesai").length;
  const overdue = ms.filter((x) => x.status !== "Selesai" && x.due && x.due < T);
  const held = ms.filter((x) => x.status === "Tertangguh");
  const doneAll = ms.filter((x) => x.status === "Selesai").length;
  const next = ms.filter((x) => x.status !== "Selesai" && x.due && x.due >= T).slice(0, 20);
  const pctDue = dueNow.length ? Math.round((doneNow / dueNow.length) * 100) : null;
  const [ty, tm] = [Number(T.slice(0, 4)), Number(T.slice(5, 7))];
  const months = [];
  for (let i = -3; i <= 6; i++) { const d = new Date(Date.UTC(ty, tm - 1 + i, 1)); months.push({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }); }
  const key = (y, m) => `${y}-${String(m).padStart(2, "0")}`;
  const cal = months.map(({ y, m }) => {
    const k = key(y, m), cur = y === ty && m === tm;
    const items = ms.filter((x) => x.due && x.due.startsWith(k));
    const rd = new Date(Date.UTC(y, m, Number(ME.settings.deadline_day) || 5)).toISOString().slice(0, 10);
    return `<div class="mo${cur ? " cur" : ""}${k < key(ty, tm) ? " past" : ""}"><b>${ME.months[m - 1]} ${String(y).slice(2)}</b>
      ${cur ? `<span class="today">hari ini ${Number(T.slice(8))} hb</span>` : ""}
      <span class="rep" title="Tarikh akhir update ${ME.months[m - 1]}">Update ${ME.months[m - 1].slice(0, 3)} → ${dmy(rd)}</span>
      ${items.map((x) => `<div class="msw"><a href="#/s/${x.node_id}" class="ms ${x.status === "Selesai" ? "ok" : x.due < T ? "bad" : x.status === "Tertangguh" ? "warn" : ""}" title="${esc(x.node_id + " " + x.name + " (" + x.status + ")")}"><span>${Number(x.due.slice(8))}</span> ${esc(x.node_id)}</a>${x.can && x.status !== "Selesai" ? `<button class="msok" data-act="qMsDone" data-id="${x.id}" title="Tandakan selesai: ${esc(x.name)}" aria-label="Tandakan selesai: ${esc(x.node_id + " " + x.name)}">✓</button>` : ""}</div>`).join("")}
    </div>`;
  }).join("");

  const tm2 = tabBar("ms", [["next", `Seterusnya (${next.length})`], ["late", "Lewat", overdue.length || ""]]);
  view.innerHTML = `${pstrip({ title: "Milestone", sub: `Pencapaian utama sub-inisiatif dalam skop anda.${ms.some((x) => x.can) ? " Tukar status milestone anda terus di sini." : ""}`,
      figs: [[pctDue == null ? "–" : pctDue + "%", `sepatutnya siap, sudah selesai (${doneNow}/${dueNow.length})`, "key", { ring: pctDue }], [overdue.length, "melepasi tarikh sasaran", overdue.length ? "bad" : "ok"],
        [held.length, "tertangguh", held.length ? "warn" : ""], [`${doneAll} / ${ms.length}`, "selesai keseluruhan", "", { ring: ratio(doneAll, ms.length) }]] })}
    <div class="ms2">
      <section class="sec mcol">${tm2.html}
        ${tpanel("ms", "next", tm2.cur, `
      ${next.length ? `<div class="fitbox" data-min="240"><table class="tbl"><thead><tr><th>Tarikh</th><th>Baki</th><th>Sub-inisiatif</th><th>Milestone</th><th>Status</th></tr></thead><tbody>
        ${next.map((x) => `<tr><td>${dmy(x.due)}</td><td class="${daysTo(x.due) <= 14 ? "st warn" : ""}">${leftTxt(daysTo(x.due))}</td><td><a href="#/s/${x.node_id}">${x.node_id}</a></td><td>${esc(x.name)}</td><td>${msCell(x)}</td></tr>`).join("")}
      </tbody></table></div>` : `${empty("flag", "Tiada milestone akan datang")}`}
`)}
        ${tpanel("ms", "late", tm2.cur, overdue.length ? `<div class="fitbox" data-min="240"><ul class="feed">${overdue.map((x) => `<li><span class="when st bad">${leftTxt(daysTo(x.due))}</span> <a href="#/s/${x.node_id}"><b>${x.node_id}</b> ${esc(x.name)}</a> ${msCell(x)}</li>`).join("")}</ul></div>` : `<p class="note"><span class="st ok">Tiada milestone lewat.</span></p>`)}</section>
      <section class="sec mcol"><h2>Kalendar</h2>
      <p class="note">Tiga bulan lalu hingga enam bulan akan datang. Setiap petak: milestone mengikut hari (hijau selesai, merah lewat, oren tertangguh) dan tarikh akhir update bulanan.${ms.some((x) => x.can) ? " Tekan ✓ untuk menandakan milestone sub-inisiatif anda sebagai selesai." : ""}</p>
      <div class="cal fitbox" data-min="240">${cal}</div></section>
    </div>`;
}

// ---------- papan pemantauan ----------
// Atas: angka utama dan kemajuan mengikut teras. Bawah: daftar teras > agenda > sub-inisiatif;
// tekan untuk buka, dan tekan sub-inisiatif untuk lihat PM, APM, butiran, milestone dan komen.
const DCACHE = new Map();
async function home() {
  const t = await api("GET", "/tree");
  const nodes = t.nodes;
  const kids = groupBy(nodes, "parent");
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const stName = (c) => (t.states.find((x) => x.code === c) || {}).name || c;
  const scoped = new Set(nodes.filter((n) => n.state).map((n) => n.state));
  if (!S.scope || (S.scope.startsWith("S:") && !scoped.has(S.scope.slice(2)))) S.scope = "ALL";
  const inScope = (n) => S.scope === "ALL" ? true : S.scope === "NAT" ? !n.state : n.state === S.scope.slice(2);
  const subs = nodes.filter((n) => n.level === 3 && n.m && inScope(n));
  const myIds = new Set(ME.roles.filter((r) => r.level === 3).map((r) => r.node_id));
  const mine = subs.filter((n) => myIds.has(n.id));
  const p = ME.period;
  const under = (id) => subs.filter((s) => s.id.startsWith(id + "."));
  const prog = (list) => avg(list.filter((s) => s.m.pct != null).map((s) => s.m.pct));
  const sum = (list, k) => list.reduce((a, n) => a + (n.m[k] || 0), 0);

  const match = (n) => {
    const f = S.filter;
    if (f && f.startsWith("st:") && n.m.status[1] !== f.slice(3)) return false;
    if (f === "empty" && n.m.submitted) return false;
    if (f === "va" && !n.m.va35) return false;
    if (f === "late" && !n.m.late.lv) return false;
    if (f === "mine" && !myIds.has(n.id)) return false;
    if (S.q) {
      const hay = [n.id, n.name, n.state, n.lead, n.pm && n.pm.name, n.pm && n.pm.email, n.apm && n.apm.name, n.apm && n.apm.email].join(" ").toLowerCase();
      if (!hay.includes(S.q.toLowerCase())) return false;
    }
    return true;
  };
  const filtering = S.filter !== "all" || !!S.q;

  const tasks = mine.map((n) => {
    let what;
    if (!n.m.submitted) what = `<span class="st bad">Isi butiran, KPI dan sasaran</span>`;
    else if (n.m.late.lv) what = `<span class="st bad">Update tertunggak: ${n.m.late.missing.map((x) => mon(x.y, x.m)).join(", ")}</span>`;
    else if (n.m.target == null) what = `<span class="st warn">Isi sasaran ${t.year}</span>`;
    else what = `<span class="st ok">Update ${mon(p.y, p.m)} sebelum ${dueTxt(p.due)}</span>`;
    return `<a href="#/s/${n.id}" data-act="seeMine" data-id="${n.id}"><b>${n.id}</b></a> ${what}`;
  }).join(" · ");
  // PM/APM: kali pertama, buka terus laluan ke sub-inisiatif sendiri.
  if (!S.autoMine && mine.length) { S.autoMine = 1; for (const n of mine) { const q = n.id.split("."); S.open.add(q[0]); S.open.add(q[0] + "." + q[1]); } }
  const tone = (pc, ex) => (pc == null || ex == null ? "" : pc >= ex ? "ok" : pc >= ex - 15 ? "warn" : "bad");
  const expOf = (list) => avg(list.filter((s) => s.m.pct != null && s.m.target != null).map((s) => s.m.expected));

  const tops = nodes.filter((n) => n.level === 1 && under(n.id).length);
  const chart = tops.map((tr) => {
    const ag = (kids.get(tr.id) || []).filter((a) => under(a.id).length);
    const I = under(tr.id), pc = prog(I), va = sum(I, "va35");
    return `<button class="tr" type="button" data-act="goT" data-id="${tr.id}" data-t="${tr.id}"><span class="hd"><span class="tl"><span class="ti" aria-hidden="true"></span><span>T${tr.id} ${esc(tr.name)}</span></span><span class="tag">${va ? rmFmt(va) : ""}</span></span>
      <span class="big"><i style="width:${pc || 0}%"></i></span>
      <span class="strips">${ag.map((a) => `<span title="${a.id} ${esc(a.name)}"><i style="width:${prog(under(a.id)) || 0}%"></i></span>`).join("")}</span>
      <span class="meta">${pc == null ? "belum ada update" : pc + "% purata kemajuan"} · ${I.filter((s) => s.m.submitted).length}/${I.length} butiran lengkap${I.filter((s) => s.m.late.lv).length ? ` · ${I.filter((s) => s.m.late.lv).length} lewat update` : ""}</span></button>`;
  }).join("");

  const person = (x) => (x ? `${esc(x.name || x.email)} (${esc(x.org || x.email.split("@")[1])})` : "belum dilantik");
  const chip = (t, cls = "", tip = "") => `<span class="chp ${cls}"${tip ? ` title="${esc(tip)}"` : ""}>${t}</span>`;
  const meta = (n) => {
    const I = under(n.id), va = sum(I, "va35"), lt = I.filter((s) => s.m.late.lv).length, nm = (x) => (x ? esc(x.name || x.email) : "belum dilantik");
    return `${chip(I.length + " sub-inisiatif", "n")}${chip(I.filter((s) => s.m.submitted).length + "/" + I.length + " butiran lengkap", I.every((s) => s.m.submitted) ? "" : "warn")}${lt ? chip(lt + " lewat update", "bad") : ""}${va ? chip("RM " + rmFmt(va).replace(/^RM\s/, "") + " · 2035", "", "Unjuran nilai ditambah setahun 2035") : ""}${chip("PM " + nm(n.pm), n.pm ? "p" : "warn", "PM " + person(n.pm))}${n.apm ? chip("APM " + nm(n.apm), "p", "APM " + person(n.apm)) : ""}`;
  };
  const tbar = (I) => { const pc = prog(I), ex = expOf(I); return bar(pc, ex, tone(pc, ex)); };
  const subRow = (n) => {
    const io = S.open.has(n.id);
    const m = n.m;
    const va = m.va35 || m.sv35;
    return `<div class="node${io ? " open" : ""}${myIds.has(n.id) ? " mine" : ""}" id="nd-${n.id.replace(/\./g, "_")}"><button class="row" type="button" data-act="tg" data-id="${n.id}" aria-expanded="${io}"><span class="code"><span class="chev">›</span> ${n.id}</span>
      <span><div class="nm">${esc(n.name)}</div><div class="sub"><span class="st ${m.status[1]}">${m.status[0]}</span>${m.late.lv ? ` · ${lateFlag(m.late)}` : ""}${n.state ? " · " + esc(stName(n.state)) : ""} · PM ${esc(n.pm ? n.pm.name || n.pm.email : "belum dilantik")}${va ? ` · ${m.va35 ? "nilai ditambah" : "penjimatan"} 2035 ${rmFmt(va)}` : ""}</div></span>
      ${bar(m.pct, m.target != null ? m.expected : null, m.status[1] === "none" ? "" : m.status[1])}</button>${io ? `<div id="det-${n.id.replace(/\./g, "_")}">${DCACHE.has(n.id) ? det(DCACHE.get(n.id)) : `<div class="det"><p class="note">Memuatkan…</p></div>`}</div>` : ""}</div>`;
  };
  const reg = tops.map((tr) => {
    const as = (kids.get(tr.id) || []).filter((a) => under(a.id).some(match));
    if (!as.length) return "";
    const to = filtering || S.open.has(tr.id);
    return `<div class="node lvl1${to ? " open" : ""}" data-t="${tr.id}"><button class="row" type="button" data-act="tg" data-id="${tr.id}" aria-expanded="${to}"><span class="code"><span class="chev">›</span> T${tr.id}</span>
      <span><div class="nm">${esc(tr.name)}</div><div class="sub chips">${meta(tr)}</div></span>${tbar(under(tr.id))}</button>
      ${to ? `<div class="kids">${as.map((a) => {
        const ao = filtering || S.open.has(a.id);
        return `<div class="node${ao ? " open" : ""}"><button class="row" type="button" data-act="tg" data-id="${a.id}" aria-expanded="${ao}"><span class="code"><span class="chev">›</span> ${a.id}</span>
          <span><div class="nm">${esc(a.name)}</div><div class="sub chips">${meta(a)}</div></span>${tbar(under(a.id))}</button>
          ${ao ? `<div class="kids">${under(a.id).filter(match).map(subRow).join("")}</div>` : ""}</div>`;
      }).join("")}</div>` : ""}</div>`;
  }).join("");

  const late = subs.filter((n) => n.m.late.lv).length;
  const states = [...scoped].sort();
  // ringkasan status (boleh ditekan untuk menapis)
  const stc = (k) => subs.filter((n) => n.m.status[1] === k).length;
  const sChips = [["all", "Semua", subs.length, ""], ["st:ok", "Ikut jadual", stc("ok"), "ok"], ["st:warn", "Perlu perhatian", stc("warn"), "warn"], ["st:bad", "Ketinggalan", stc("bad"), "bad"], ["st:none", "Belum diisi", stc("none"), "none"], ["late", "Lewat update", late, "bad"]]
    .concat(mine.length ? [["mine", "Sub-inisiatif saya", mine.length, "mine"]] : []);
  const view2 = S.iview === "table" ? "table" : "tree";
  // paparan jadual: senarai rata yang boleh disusun
  const SK = S.isort || { k: "gap", d: 1 };
  const gapOf = (n) => (n.m.pct == null || n.m.target == null ? null : n.m.pct - n.m.expected);
  const keyF = { id: (n) => n.id, name: (n) => n.name, st: (n) => n.state || "", pct: (n) => n.m.pct, gap: gapOf, pm: (n) => (n.pm ? n.pm.name || n.pm.email : "~") };
  const flat = subs.filter(match).sort((x, y) => { const a = keyF[SK.k](x), b = keyF[SK.k](y); if (a == null && b == null) return 0; if (a == null) return 1; if (b == null) return -1; return (a < b ? -1 : a > b ? 1 : 0) * (SK.k === "gap" ? SK.d : -SK.d) * (SK.k === "gap" || SK.k === "pct" ? 1 : -1); });
  const th = (k, t, cls = "") => `<th class="${cls}"><button type="button" class="srt${SK.k === k ? " on" : ""}" data-act="isort" data-k="${k}">${t}${SK.k === k ? (SK.d > 0 ? " ↑" : " ↓") : ""}</button></th>`;
  const table = `<div class="tbox fitbox" data-min="320"><table class="tbl itbl"><thead><tr>${th("id", "Kod")}${th("name", "Sub-inisiatif")}${th("st", "Negeri")}<th>Status</th>${th("pct", "Capaian")}${th("gap", "Jurang", "n")}${th("pm", "PM")}</tr></thead><tbody>
    ${flat.map((n) => { const g = gapOf(n); return `<tr class="${myIds.has(n.id) ? "mine" : ""}"><td><a href="#/s/${n.id}"><b>${n.id}</b></a></td><td class="nmc">${esc(n.name)}</td><td>${n.state ? esc(stName(n.state)) : "Nasional"}</td><td><span class="st ${n.m.status[1]}">${n.m.status[0]}</span>${n.m.late.lv ? " " + lateFlag(n.m.late) : ""}</td><td class="pgc">${bar(n.m.pct, n.m.target != null ? n.m.expected : null, n.m.status[1] === "none" ? "" : n.m.status[1])}</td><td class="n ${g == null ? "" : g >= 0 ? "ok" : g >= -15 ? "warn" : "bad"}">${g == null ? "–" : (g > 0 ? "+" : "") + g}</td><td>${esc(n.pm ? n.pm.name || n.pm.email : "belum dilantik")}</td></tr>`; }).join("") || `<tr><td colspan="7">${empty("search", "Tiada sub-inisiatif yang sepadan")}</td></tr>`}</tbody></table></div>`;
  view.innerHTML = `${pstrip({ title: "Inisiatif", sub: `Update ${mon(p.y, p.m)} sebelum <b>${dueTxt(p.due)}</b> · hari ini ${dmy(ME.today)}`,
      figs: [[rmFmt(sum(subs, "va30")), "nilai ditambah setahun 2030"], [rmFmt(sum(subs, "va35")), "nilai ditambah setahun 2035"],
        [subs.filter((n) => n.m.submitted).length + " / " + subs.length, "butiran sub-inisiatif lengkap", subs.every((n) => n.m.submitted) ? "ok" : "warn"], [String(late), "lewat update bulanan", late ? "bad" : "ok"]] })}
    <section class="regsec isec" id="struktur">
      ${tasks ? `<p class="myline"><span class="ml">Sub-inisiatif saya</span> ${tasks}</p>` : ""}
      <div class="itools">
        <input type="search" id="q" placeholder="Cari kod, nama sub-inisiatif atau pengurus" value="${esc(S.q)}" data-input="q" aria-label="Cari">
        ${states.length ? `<select data-input="scope" aria-label="Skop">
          <option value="ALL" ${S.scope === "ALL" ? "selected" : ""}>Nasional dan negeri</option><option value="NAT" ${S.scope === "NAT" ? "selected" : ""}>Nasional sahaja</option>
          ${states.map((c) => `<option value="S:${c}" ${S.scope === "S:" + c ? "selected" : ""}>${esc(stName(c))}</option>`).join("")}</select>` : ""}
        <div class="seg" role="group" aria-label="Paparan"><button type="button" data-act="iview" data-v="tree" aria-pressed="${view2 === "tree"}">Pokok</button><button type="button" data-act="iview" data-v="table" aria-pressed="${view2 === "table"}">Jadual</button></div>
        <details class="more"><summary aria-label="Lagi tindakan">⋯</summary><div>${view2 === "tree" ? `<button type="button" data-act="openAll">Buka semua</button><button type="button" data-act="closeAll">Tutup semua</button>` : ""}<button type="button" data-act="fva">${S.filter === "va" ? "✓ " : ""}Ada unjuran nilai ditambah</button>${DEMO ? "" : `<button type="button" data-act="csv">Muat turun CSV</button>`}</div></details>
      </div>
      <div class="schips" role="group" aria-label="Tapis ikut status">${sChips.map(([k, t, c, cls]) => `<button type="button" class="sc ${cls}" data-act="flt" data-f="${k}" aria-pressed="${(S.filter || "all") === k}">${t}<b>${c}</b></button>`).join("")}</div>
      ${view2 === "table" ? table : `<div id="tree">${reg || empty("search", "Tiada sub-inisiatif yang sepadan", "Cuba ubah carian atau penapis status.")}</div>`}
      <p class="note fnote">Angka RM ialah unjuran setahun yang dikira daripada butiran PM/APM: unit × RM asas × kadar peningkatan × penerimaan efektif × atribusi × elak pertindihan.</p></section>`;

  // muat butiran sub-inisiatif yang sedang dibuka
  for (const id of S.open) {
    const n = byId.get(id);
    if (!n || n.level !== 3 || DCACHE.has(id) || !document.getElementById("det-" + id.replace(/\./g, "_"))) continue;
    api("GET", "/node/" + id).then((d) => { DCACHE.set(id, d); const box = document.getElementById("det-" + id.replace(/\./g, "_")); if (box) box.innerHTML = det(d); }).catch((e) => toast(e.message, true));
  }

  ACT.tg = (b) => { const id = b.dataset.id; if (S.open.has(id)) S.open.delete(id); else S.open.add(id); home(); };
  ACT.goT = (b) => { S.open.add(b.dataset.id); home().then(() => document.getElementById("struktur").scrollIntoView({ behavior: "smooth" })); };
  ACT.openAll = () => { for (const n of nodes) if (n.level < 3) S.open.add(n.id); home(); };
  ACT.closeAll = () => { S.open.clear(); home(); };
  ACT.qc = (f, btn) => busy(btn, async () => {
    await api("POST", `/node/${f.dataset.id}/comments`, { body: f.elements.body.value });
    DCACHE.delete(f.dataset.id);
    toast("Komen dihantar dan PM/APM dimaklumkan melalui e-mel.");
    await home();
  });
  ACT.flt = (b) => { S.filter = b.dataset.f; home(); };
  ACT.fva = () => { S.filter = S.filter === "va" ? "all" : "va"; home(); };
  ACT.iview = (b) => { S.iview = b.dataset.v; home(); };
  ACT.isort = (b) => { const k = b.dataset.k; S.isort = SK.k === k ? { k, d: -SK.d } : { k, d: 1 }; home(); };
  ACT.seeMine = (b, e) => { const el = document.getElementById("nd-" + b.dataset.id.replace(/\./g, "_")); if (el && view2 === "tree") { e && e.preventDefault(); el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); } else location.hash = "#/s/" + b.dataset.id; };
  INPUT.scope = (sel) => { S.scope = sel.value; home(); };
  let tm;
  INPUT.q = (inp) => { clearTimeout(tm); tm = setTimeout(async () => { S.q = inp.value.trim(); await home(); const q = document.getElementById("q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
}

// Butiran ringkas sub-inisiatif dalam daftar (kemas kini penuh di halaman sub-inisiatif).
function det(d) {
  const m = d.metrics, D = d.details, c = d.can;
  const id = d.node.id;
  let h = `<div class="det"><div class="dg"><div><h4>Pengurus sub-inisiatif</h4>${who("PM", d.pm)}<br>${who("APM", d.apm)}${d.node.lead_agency ? `<div class="note">Agensi peneraju: ${esc(d.node.lead_agency)}</div>` : ""}</div>
    <div><h4>Status ${YNOW()}</h4><span class="st ${m.status[1]}">${m.status[0]}</span>${m.pct != null ? ` <span class="note">progress ${m.pct}% daripada sasaran, dijangka ${m.expected}% setakat ini</span>` : ""}
      <br><span class="note">${m.kpi ? `${esc(m.kpi.name)}: ${fmt(m.ytd, 2)} / ${fmt(m.target, 2)} ${esc(m.kpi.unit || "")}` : "KPI utama belum ditetapkan"}</span>
      <br>${m.late.lv ? `${lateFlag(m.late)} <span class="note">${m.late.missing.map((x) => mon(x.y, x.m)).join(", ")}</span>` : `<span class="note">Update terakhir ${m.lastAt ? dmy(m.lastAt) : "belum ada"}</span>`}</div></div>`;
  if (c.editor) h += `<h4>Kemas kini pantas</h4><div class="myq">${qKpiMonth(id, m)}</div>`;
  h += "<h4>Butiran sub-inisiatif</h4>";
  if (D && D.submitted_at) {
    h += `<div class="kv"><div><b>KPI SMART</b>${esc(D.kpi_text)}</div><div><b>Hasil yang dijangka</b>${esc(D.hasil || "–")}</div>
      <div><b>Kelas</b>${esc(ME.kelas[D.kelas] || "–")}</div><div><b>Unjuran setahun</b>${D.kelas === "va" ? `nilai ditambah 2030 ${rmFmt(m.va30)} · 2035 ${rmFmt(m.va35)}` : D.kelas === "sv" ? `penjimatan sumber 2030 ${rmFmt(m.sv30)} · 2035 ${rmFmt(m.sv35)}` : "tidak diwangkan"}</div></div>`;
  } else h += `<div class="empty-f">Butiran belum diisi oleh PM atau APM. Sistem menghantar peringatan selepas tarikh akhir.</div>`;
  const ms = d.milestones || [];
  if (ms.length) {
    const today = new Date().toISOString().slice(0, 10), done = ms.filter((x) => x.status === "Selesai").length;
    h += `<h4>Milestone <span class="msn">${done}/${ms.length} selesai</span></h4><ul class="msx">${ms.map((x) => {
      const ok = x.status === "Selesai", late = !ok && x.due && x.due < today;
      return `<li class="${ok ? "ok" : late ? "late" : ""}"><i aria-hidden="true">${ok ? "✓" : ""}</i><span class="mn">${esc(x.name)}${late ? ` <b class="lw">Lewat</b>` : ""}</span><time>${x.due ? dmy(x.due) : "–"}</time><span class="mst">${c.editor ? qMsStatus(x) : `<span class="st ${MS_CLS[x.status] || ""}">${esc(x.status)}</span>`}</span></li>`;
    }).join("")}</ul>`;
  }
  if (d.viewers) h += `<h4>Viewer (${d.viewers.length})</h4><div>${d.viewers.length ? d.viewers.map((v) => `<span class="who">${esc(v.name || v.email)}</span>`).join("") : `<span class="note">Belum ada viewer.</span>`}</div>`;
  if (d.comments) {
    const roots = d.comments.filter((x) => !x.parent_id);
    h += `<h4>Komen (${d.comments.length})</h4>` + (roots.length ? roots.map((r) => `<div class="cmx">${esc(r.body)}<small>${esc(r.name || r.email)} · ${esc(r.role_label || "")} · ${dmy(r.at)}${d.comments.filter((x) => x.parent_id === r.id).length ? ` · ${d.comments.filter((x) => x.parent_id === r.id).length} balasan` : ""}</small></div>`).join("") : empty("msg", "Tiada komen"));
    if (c.manager) h += `<form class="tools" data-form="qc" data-id="${id}" style="margin:8px 0 0"><input name="body" required placeholder="Tulis komen untuk PM dan APM" aria-label="Komen" style="flex:1 1 260px;width:auto"><button class="btn" type="submit">Hantar komen</button></form>`;
  }
  h += `<div class="tools" style="margin-bottom:0"><a class="btn ${c.editor ? "pri" : ""}" href="#/s/${id}">${c.editor ? "Kemas kini butiran, sasaran dan update bulanan" : "Buka halaman penuh"}</a></div>`;
  return h + "</div>";
}

// ---------- halaman sub-inisiatif ----------
async function sub(id) {
  const d = await api("GET", "/node/" + id);
  if (d.node.level < 3) { S.open.add(id); location.hash = "#/pantau"; return; }
  const c = d.can, m = d.metrics, ed = c.editor;
  const D = d.details || {};
  const Y = YNOW();
  if (!S.my || S.my > Y) S.my = Y;
  const crumbs = d.path.slice(0, -1).map((n) => `<a href="#/pantau" data-act="crumb" data-id="${n.id}">${n.id} ${esc(n.name)}</a>`).join(" › ");
  const roleTxt = ed ? `Anda ialah <b>${c.role}</b> sub-inisiatif ini dan boleh mengemas kini butiran, KPI, sasaran dan laporan bulanan. Anda boleh membalas ulasan.`
    : c.manager ? `Anda ialah <b>${c.role}</b>. Anda boleh melihat dan memberi ulasan kepada PM/APM.`
    : c.adminOf ? `Anda melihat sebagai <b>${esc(c.role)}</b>. Kemas kini dibuat oleh PM/APM.`
    : `Anda dijemput sebagai <b>viewer</b> (lihat sahaja).`;

  if (TABS.subId !== id) { TABS.sub = null; TABS.subId = id; }
  const msOver = (d.milestones || []).filter((x) => x.status !== "Selesai" && x.due && x.due < ME.today).length;
  const tb = tabBar("sub", [["ring", "Ringkasan"], ["kpi", "KPI & laporan bulanan", m.late.lv ? "!" : ""], ["ms", "Milestone", msOver || ""],
    ["prog", `Program (${(d.programs || []).length})`], ["ulas", `Ulasan${d.comments ? " (" + d.comments.length + ")" : ""}`]]);
  view.innerHTML = `${pstrip({ crumb: `<a href="#/pantau">Inisiatif</a> › ${crumbs}`, code: id, title: esc(d.node.name),
      figs: [[m.status[0], "status " + Y, m.status[1]], [m.pct == null ? "–" : m.pct + "%", `capaian KPI utama · jangkaan ${m.expected}%`, "key", m.pct == null ? null : { ring: m.pct }],
        [`${fmt(m.ytd, 2)} / ${fmt(m.target, 2)}`, m.kpi ? esc(m.kpi.unit || m.kpi.name) + " / sasaran " + Y : "KPI utama belum ditetapkan", "", { spark: kpiTrend(d) }],
        [m.kelas === "va" ? rmFmt(m.va30) : m.kelas === "sv" ? rmFmt(m.sv30) : "–", m.kelas === "sv" ? "unjuran penjimatan 2030" : "unjuran nilai ditambah 2030"]],
      tabs: tb.html })}
    ${m.late.lv ? `<div class="err"><b>Laporan bulanan tertunggak:</b> ${m.late.missing.map((x) => mon(x.y, x.m)).join(", ")} (${m.late.days} hari selepas tarikh akhir).</div>` : ""}
    ${tpanel("sub", "ring", tb.cur, `<div class="ring2"><div>${metaList([
      ["Skop", d.node.state ? "Inisiatif negeri " + esc(d.node.state) : "Inisiatif nasional"],
      ...agencyMeta(d.agencies, d.node.lead_agency),
      ["PM", person(d.pm)], ["APM", person(d.apm)],
    ])}${ed ? picPanel(d) : `<div class="rolebox">${roleTxt}</div>`}</div>
      <div>${secDetails(d)}<section class="sec"><details id="refbox"><summary><h2 style="display:inline">Rujukan dokumen pelan</h2> <span class="note">(nilai asal daripada dokumen pelan, untuk panduan)</span></summary><div id="ref"><p class="note">Memuatkan…</p></div></details></section></div></div>`)}
    ${tpanel("sub", "kpi", tb.cur, secMonthly(d))}
    ${tpanel("sub", "ms", tb.cur, secMilestones(d))}
    ${tpanel("sub", "prog", tb.cur, secPrograms(d))}
    ${tpanel("sub", "ulas", tb.cur, (d.comments ? secComments(d) : `${empty("msg", "Tiada ulasan")}`) + (d.viewers ? secViewers(d) : "") + (d.history ? secHistory(d) : ""))}`;

  let REF = null;
  api("GET", `/node/${id}/mpb`).then((r) => {
    REF = r.data;
    const box = document.getElementById("ref");
    if (!box) return;
    if (!REF) { box.innerHTML = `${empty("doc", "Tiada rujukan")}`; return; }
    const L = { kpi: "KPI", hasil: "Hasil", kelas: "Kelas", unit: "Unit", u30: "Unit 2030", u35: "Unit 2035", rm: "RM asas seunit", k30: "Kadar peningkatan 2030", k35: "Kadar peningkatan 2035", pe30: "Penerimaan efektif 2030", pe35: "Penerimaan efektif 2035", atr: "Atribusi", dd: "Elak pertindihan", just: "Justifikasi", nota: "Nota" };
    box.innerHTML = `<div class="kv" style="margin-top:12px">${Object.entries(REF).map(([k, v]) => `<div><b>${esc(L[k] || k)}</b>${esc(k === "kelas" ? ME.kelas[v] || v : PCT_FIELDS.includes(k) ? fmt(v * 100, 1) + "%" : typeof v === "number" ? fmt(v, 2) : v)}</div>`).join("")}</div>
      ${ed ? `<div class="tools"><button class="btn" data-act="useRef">Salin nilai rujukan ke borang butiran</button><span class="note">Anda boleh ubah selepas disalin. Tiada yang disimpan sehingga anda tekan Simpan.</span></div>` : ""}`;
  }).catch(() => {});

  ACT.crumb = (b) => { S.open.add(b.dataset.id); S.open.add(b.dataset.id.split(".")[0]); location.hash = "#/pantau"; };
  const again = () => sub(id);

  // butiran
  const recalc = (f) => {
    const g = (k) => { const v = f.elements[k] ? f.elements[k].value : ""; if (v === "") return null; const n = Number(v); return PCT_FIELDS.includes(k) ? n / 100 : n; };
    const kelas = f.elements.kelas.value;
    const box = document.getElementById("calcbox");
    if (!kelas || kelas === "na") { box.innerHTML = kelas === "na" ? "Unjuran RM tidak dikira bagi kelas ini." : "Pilih kelas impak untuk melihat unjuran RM."; return; }
    const one = (yy) => { const v = [g("u" + yy), g("rm"), g("k" + yy), g("pe" + yy), g("atr"), g("dd")]; return v.some((x) => x == null || !isFinite(x)) ? null : v.reduce((a, b) => a * b, 1); };
    const a = one("30"), b = one("35");
    box.innerHTML = `Unjuran ${ME.kelas[kelas].toLowerCase()} setahun: <b>2030 ${a == null ? "belum lengkap" : rmFmt(a)}</b> · <b>2035 ${b == null ? "belum lengkap" : rmFmt(b)}</b><br><span class="note">= unit × RM asas × kadar peningkatan × penerimaan efektif × atribusi × elak pertindihan</span>`;
  };
  if (ed) {
    const f = document.querySelector("form[data-form=details]");
    recalc(f);
    INPUT.details = (frm) => recalc(frm);
    ACT.details = (frm, btn) => busy(btn, async () => {
      const o = formObj(frm);
      for (const k of PCT_FIELDS) if (o[k] !== "") o[k] = Number(o[k]) / 100;
      o.submit = btn && btn.value === "submit";
      await api("PUT", `/node/${id}/details`, o);
      toast(o.submit ? "Butiran dihantar. Anda kini boleh melapor kemajuan bulanan." : "Disimpan.");
      await again();
    });
    ACT.useRef = () => {
      if (!REF) return;
      const map = { kpi: "kpi_text" };
      for (const [k, v] of Object.entries(REF)) {
        const el = f.elements[map[k] || k];
        if (!el || v == null) continue;
        el.value = PCT_FIELDS.includes(k) ? +(v * 100).toFixed(4) : v;
      }
      recalc(f);
      const dd = f.closest("details"); if (dd) dd.open = true;
      f.scrollIntoView({ behavior: "smooth" });
      toast("Nilai rujukan disalin. Semak dan tekan Simpan.");
    };
    // KPI
    ACT.addKpi = (frm, btn) => busy(btn, async () => { const o = formObj(frm); o.is_primary = !!o.is_primary; await api("POST", `/node/${id}/kpis`, o); toast("KPI ditambah."); await again(); });
    ACT.putKpi = (frm, btn) => busy(btn, async () => { const o = formObj(frm); o.is_primary = !!o.is_primary; await api("PUT", `/kpi/${frm.dataset.kpi}`, o); toast("KPI dikemas kini."); await again(); });
    ACT.delKpi = (b) => busy(b, async () => { if (!sure(b, "padam KPI")) return; await api("DELETE", `/kpi/${b.dataset.kpi}`); toast("KPI dipadam."); await again(); });
    ACT.targets = (frm, btn) => busy(btn, async () => { await api("PUT", `/kpi/${frm.dataset.kpi}/targets`, { targets: formObj(frm) }); toast("Sasaran disimpan."); await again(); });
    ACT.saveAll = (frm, btn) => busy(btn, async () => {
      const month = Number(frm.elements.month.value);
      const items = [...frm.querySelectorAll("input[data-kpi]")].map((i) => { const n = frm.querySelector(`[data-note="${i.dataset.kpi}"]`);
        return { kpi_id: Number(i.dataset.kpi), value: i.value === "" ? null : Number(i.value), note: n ? n.value : "", changed: i.value !== i.dataset.orig || (n && n.value !== n.dataset.orig) }; }).filter((x) => x.changed);
      if (!items.length) { toast("Tiada perubahan."); return; }
      await api("PUT", `/node/${id}/monthly`, { year: S.my, month, items });
      toast(`Update ${ME.months[month - 1]} disimpan bagi ${items.length} KPI.`); await again();
    });
    ACT.saveMonthly = (b) => busy(b, async () => {
      const row = b.closest("tr");
      const changed = [...row.querySelectorAll("input[data-m]")].filter((i) => i.value !== i.dataset.orig);
      if (!changed.length) { toast("Tiada perubahan."); return; }
      for (const i of changed) await api("PUT", `/kpi/${b.dataset.kpi}/monthly`, { year: S.my, month: Number(i.dataset.m), value: i.value === "" ? null : Number(i.value) });
      toast(`${changed.length} bulan disimpan.`);
      await again();
    });
    // pencapaian
    ACT.addMs = (frm, btn) => busy(btn, async () => { await api("POST", `/node/${id}/milestones`, formObj(frm)); await again(); });
    ACT.putMs = (frm, btn) => busy(btn, async () => { await api("PUT", `/milestone/${frm.dataset.ms}`, formObj(frm)); toast("Disimpan."); await again(); });
    ACT.delMs = (b) => busy(b, async () => { if (!sure(b, "padam")) return; await api("DELETE", `/milestone/${b.dataset.ms}`); await again(); });
  }
  if (ed || c.adminOf) {
    ACT.addProg = (frm, btn) => busy(btn, async () => { const r = await api("POST", `/node/${id}/programs`, formObj(frm)); toast("Program ditambah."); location.hash = "#/p/" + r.id; });
  }
  ACT.year = (b) => { S.my = Number(b.dataset.y); S.mm = null; again(); };
  ACT.mtab = (b) => { S.mtab = b.dataset.t; again().then(() => document.getElementById("monthly")?.scrollIntoView()); };
  INPUT.mm = (sel) => { S.mm = { y: S.my, m: Number(sel.value) }; again().then(() => document.getElementById("monthly")?.scrollIntoView()); };
  ACT.comment = (frm, btn) => busy(btn, async () => { await api("POST", `/node/${id}/comments`, formObj(frm)); toast("Ulasan dihantar dan PM/APM dimaklumkan melalui e-mel."); await again(); });
  ACT.addViewer = (frm, btn) => busy(btn, async () => { await api("POST", `/node/${id}/viewers`, formObj(frm)); toast("Viewer dijemput melalui e-mel."); await again(); });
  ACT.delViewer = (b) => busy(b, async () => { if (!sure(b, "buang")) return; await api("DELETE", `/node/${id}/viewers/${b.dataset.uid}`); await again(); });
}

function secDetails(d) {
  const D = d.details || {}, ed = d.can.editor;
  const sub = !!D.submitted_at;
  const head = `<section class="sec" id="details"><h2>Butiran sub-inisiatif</h2>
    <p class="note">${sub ? `Dihantar ${dmy(D.submitted_at)}. Dikemas kini ${dmyt(D.updated_at)}.` : D.updated_at ? `Draf disimpan ${dmyt(D.updated_at)}. Belum dihantar.` : "Belum diisi."}</p>`;
  if (!ed) {
    if (!d.details) return head + `<p>PM/APM belum mengisi butiran.</p></section>`;
    const L = [["kpi_text", "KPI SMART"], ["hasil", "Hasil yang dijangka"], ["kelas", "Kelas impak"], ["unit", "Unit"], ["u30", "Unit 2030"], ["u35", "Unit 2035"], ["rm", "RM asas seunit"], ["k30", "Kadar peningkatan 2030"], ["k35", "Kadar peningkatan 2035"], ["pe30", "Penerimaan efektif 2030"], ["pe35", "Penerimaan efektif 2035"], ["atr", "Atribusi"], ["dd", "Elak pertindihan"], ["just", "Justifikasi"], ["nota", "Nota"]];
    return head + `<div class="kv">${L.map(([k, l]) => `<div><b>${l}</b>${D[k] == null || D[k] === "" ? "–" : k === "kelas" ? esc(ME.kelas[D[k]]) : PCT_FIELDS.includes(k) ? fmt(D[k] * 100, 1) + "%" : typeof D[k] === "number" ? fmt(D[k], 2) : esc(D[k])}</div>`).join("")}</div></section>`;
  }
  const v = (k) => (D[k] == null ? "" : PCT_FIELDS.includes(k) ? +(D[k] * 100).toFixed(4) : esc(D[k]));
  const num = (k, l, hint = "") => `<div><label for="f_${k}">${l} ${hint ? `<small>${hint}</small>` : ""}</label><input id="f_${k}" name="${k}" type="number" step="any" min="0" ${PCT_FIELDS.includes(k) && k !== "k30" && k !== "k35" ? 'max="100"' : ""} value="${v(k)}"></div>`;
  const wrapOpen = sub ? `<details class="rolebox dform"><summary><b>Ubah butiran</b> <span class="note">KPI SMART, kelas impak dan unjuran</span></summary>` : "";
  const sumKv = sub ? `<div class="kv"><div><b>KPI SMART</b>${esc(D.kpi_text || "–")}</div><div><b>Hasil yang dijangka</b>${esc(D.hasil || "–")}</div><div><b>Kelas</b>${esc(ME.kelas[D.kelas] || "–")}</div><div><b>Unit</b>${esc(D.unit || "–")}</div></div>` : "";
  return head + sumKv + wrapOpen + `<form class="fm" data-form="details" data-input="details">
    <label for="f_kpi">Pernyataan KPI SMART <small>khusus, boleh diukur, boleh dicapai, relevan, ada tempoh</small></label>
    <textarea id="f_kpi" name="kpi_text" required>${esc(D.kpi_text || "")}</textarea>
    <label for="f_hasil">Hasil yang dijangka</label><textarea id="f_hasil" name="hasil">${esc(D.hasil || "")}</textarea>
    <div class="g2"><div><label for="f_kelas">Kelas impak</label><select id="f_kelas" name="kelas"><option value="">Pilih</option>
      ${Object.entries(ME.kelas).map(([k, l]) => `<option value="${k}" ${D.kelas === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div><label for="f_unit">Unit penerima <small>contoh: firma, pekerja</small></label><input id="f_unit" name="unit" value="${esc(D.unit || "")}"></div></div>
    <div class="g4">${num("u30", "Bil. unit 2030")}${num("u35", "Bil. unit 2035")}${num("rm", "RM asas seunit", "setahun")}${num("k30", "Kadar peningkatan 2030", "%")}${num("k35", "Kadar peningkatan 2035", "%")}${num("pe30", "Penerimaan efektif 2030", "%")}${num("pe35", "Penerimaan efektif 2035", "%")}${num("atr", "Atribusi kepada program", "%")}${num("dd", "Elak pertindihan", "%")}</div>
    <div class="calc" id="calcbox"></div>
    <label for="f_just">Justifikasi andaian</label><textarea id="f_just" name="just">${esc(D.just || "")}</textarea>
    <label for="f_nota">Nota</label><textarea id="f_nota" name="nota">${esc(D.nota || "")}</textarea>
    <div class="tools">${sub ? `<button class="btn pri" type="submit" value="save">Simpan perubahan</button>`
      : `<button class="btn" type="submit" value="draft">Simpan draf</button><button class="btn pri" type="submit" value="submit">Hantar butiran</button>
         <span class="note">Hantar memerlukan KPI SMART, hasil, kelas, semua nilai unjuran (bagi kelas RM) dan sekurang-kurangnya satu KPI di bawah.</span>`}</div>
  </form>${sub ? "</details>" : ""}</section>`;
}

function kpiForm(k, form, extra) {
  k = k || {};
  return `<form class="fm" data-form="${form}" ${extra || ""}><div class="g2">
    <div><label>Nama KPI</label><input name="name" required value="${esc(k.name || "")}" placeholder="contoh: Bilangan firma melaksanakan lean"></div>
    <div><label>Unit ukuran</label><input name="unit" value="${esc(k.unit || "")}" placeholder="firma, orang, %, RM juta"></div>
    <div><label>Cara kiraan pencapaian tahunan</label><select name="type">
      <option value="kiraan" ${k.type !== "kadar" ? "selected" : ""}>Kiraan: jumlah semua bulan</option>
      <option value="kadar" ${k.type === "kadar" ? "selected" : ""}>Kadar/tahap: ambil nilai bulan terkini</option></select></div>
    <div><label>Jenis KPI</label><select name="kind">
      <option value="output" ${k.kind !== "outcome" ? "selected" : ""}>Output (apa yang dihasilkan program)</option>
      <option value="outcome" ${k.kind === "outcome" ? "selected" : ""}>Outcome (perubahan pada firma/pekerja/negeri)</option></select></div>
    <div><label>Arah sasaran</label><select name="direction">
      <option value="naik" ${k.direction !== "turun" ? "selected" : ""}>Lebih tinggi lebih baik</option>
      <option value="turun" ${k.direction === "turun" ? "selected" : ""}>Lebih rendah lebih baik (contoh: hari, kos)</option></select></div>
    <div><label>Sumber data</label><input name="source" value="${esc(k.source || "")}" placeholder="contoh: sistem pendaftaran program"></div>
    <div><label>Nilai asas</label><input name="baseline" type="number" step="any" value="${k.baseline ?? ""}"></div>
    <div><label>Tahun asas</label><input name="baseline_year" type="number" min="2000" max="2035" value="${k.baseline_year ?? ""}"></div></div>
    <label><input type="checkbox" name="is_primary" value="1" ${k.is_primary ? "checked" : ""}> KPI utama (digunakan untuk status dan % pencapaian)</label>
    <div class="tools"><button class="btn pri" type="submit">${k.id ? "Simpan KPI" : "Tambah KPI"}</button></div></form>`;
}

function secKpis(d, inner) {
  const ed = d.can.editor, ks = d.kpis || [];
  const yrs = ME.years;
  const rows = ks.map((k) => `<tr><td><b>${esc(k.name)}</b>${k.is_primary ? '<span class="pill">utama</span>' : ""}<div class="note">${k.kind === "outcome" ? "outcome" : "output"} · ${k.type === "kadar" ? "kadar: nilai bulan terkini" : "kiraan: jumlah bulanan"}${k.source ? " · sumber: " + esc(k.source) : ""}</div></td>
    <td>${esc(k.unit)}</td><td class="n">${fmt(k.baseline, 2)}${k.baseline_year ? ` (${k.baseline_year})` : ""}</td>
    ${yrs.map((y) => `<td class="n">${fmt(k.targets[y], 2)}</td>`).join("")}</tr>`).join("");
  let edit = "";
  if (ed) {
    edit = ks.map((k) => `<details class="rolebox"><summary><b>Ubah KPI / sasaran:</b> ${esc(k.name)}</summary>
      ${kpiForm(k, "putKpi", `data-kpi="${k.id}"`)}
      <form class="fm" data-form="targets" data-kpi="${k.id}"><h3>Sasaran tahunan (${esc(k.unit || "unit")})</h3><div class="g4">
        ${yrs.map((y) => `<div><label>${y}</label><input name="${y}" type="number" step="any" min="0" value="${k.targets[y] ?? ""}"></div>`).join("")}</div>
        <div class="tools"><button class="btn pri" type="submit">Simpan sasaran</button><span class="note">Kosongkan untuk buang sasaran tahun itu.</span></div></form>
<div class="tools"><button class="btn del sm" data-act="delKpi" data-kpi="${k.id}">Padam KPI</button><span class="note">KPI yang sudah ada laporan bulanan tidak boleh dipadam.</span></div></details>`).join("");
    if (ks.length < 5) edit += `<details class="rolebox" ${ks.length ? "" : "open"}><summary><b>+ Tambah KPI</b> (${ks.length}/5)</summary>${kpiForm(null, "addKpi")}</details>`;
  }
  if (inner) return `<p class="note">1 hingga 5 KPI bagi setiap sub-inisiatif. KPI utama menentukan status.</p>
    ${ks.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>KPI</th><th>Unit</th><th class="n">Asas</th>${yrs.map((y) => `<th class="n">${y}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>` : `<p>Belum ada KPI.</p>`}${edit}`;
  return `<section class="sec"><h2>KPI dan sasaran</h2><p class="note">1 hingga 5 KPI bagi setiap sub-inisiatif. KPI utama menentukan status.</p>
    ${ks.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>KPI</th><th>Unit</th><th class="n">Asas</th>${yrs.map((y) => `<th class="n">${y}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>` : `<p>Belum ada KPI.</p>`}
    ${edit}</section>`;
}

// Laporan bulanan: tab "Update bulan ini" (semua KPI dalam satu borang), satu tab bagi setiap KPI, dan jadual tahunan.
const kpiPct = (k, v, tg) => (tg && v != null ? (k.direction === "turun" ? (v > 0 ? Math.round((tg / v) * 100) : 100) : Math.round((v / tg) * 100)) : null);
const ytdOf = (k, rows) => (!rows.length ? null : k.type === "kadar" ? rows.slice().sort((a, b) => a.month - b.month)[rows.length - 1].value : rows.reduce((a, r) => a + r.value, 0));
function kindPill(k) { return `<span class="pill ${k.kind === "outcome" ? "oc" : ""}">${k.kind === "outcome" ? "Outcome" : "Output"}</span>`; }
// Trend capaian KPI utama tahun semasa: % kumulatif setiap bulan berbanding jangkaan linear.
function kpiTrend(d) {
  const ks = d.kpis || [], k = ks.find((x) => x.is_primary) || ks[0], Y = YNOW();
  if (!k || !k.targets || !k.targets[Y]) return [];
  const rows = k.monthly.filter((r) => r.year === Y), last = Math.max(0, ...rows.map((r) => r.month));
  const out = [];
  for (let m = 1; m <= last; m++) out.push({ m, pct: rows.some((r) => r.month <= m) ? kpiPct(k, ytdOf(k, rows.filter((r) => r.month <= m)), k.targets[Y]) : null, expected: Math.min(Math.round((m / 12) * 100), d.metrics.expected) });
  return out;
}
function secMonthly(d) {
  const ed = d.can.editor, ks = d.kpis || [], Y = S.my, yNow = YNOW(), mNow = MNOW();
  const submitted = d.details && d.details.submitted_at;
  const open = ed && submitted;
  const missing = new Set(d.metrics.late.missing.map((x) => x.y + "-" + x.m));
  const years = ME.years.filter((y) => y <= yNow);
  const per = ME.period, expected = d.metrics.expected;
  const tab = S.mtab && (S.mtab === "all" || S.mtab === "year" || S.mtab === "def" || ks.some((k) => String(k.id) === S.mtab)) ? S.mtab : !ks.length ? "def" : open ? "all" : "year";
  const yr = (k) => k.monthly.filter((r) => r.year === Y);
  const tabs = [["all", open ? `Update ${mon(per.y, per.m)}` : "Ringkasan"], ...ks.map((k, i) => [String(k.id), `KPI ${i + 1}${k.is_primary ? " (utama)" : ""}`]), ["year", `Jadual ${Y}`], ["def", `KPI & sasaran${ed ? " (ubah)" : ""}`]];
  const head = `<div class="tabs" role="tablist">${tabs.map(([id, t]) => `<button role="tab" data-act="mtab" data-t="${id}" aria-selected="${tab === id}">${esc(t)}</button>`).join("")}</div>`;

  let body = "";
  if (tab === "def") body = secKpis(d, true);
  else if (tab === "all") {
    // satu borang untuk semua KPI bagi bulan yang dipilih
    const M = S.mm && S.mm.y === Y ? S.mm.m : Y === per.y ? per.m : 12;
    const mOpts = ME.months.map((x, i) => i + 1).filter((m) => Y < yNow || m <= mNow);
    body = `<form class="fm" data-form="saveAll"><div class="tools" style="margin-top:0"><label style="margin:0">Bulan laporan</label>
        <select name="month" data-input="mm" style="width:auto">${mOpts.map((m) => `<option value="${m}" ${m === M ? "selected" : ""}>${ME.months[m - 1]} ${Y}${missing.has(Y + "-" + m) ? " (tertunggak)" : ""}</option>`).join("")}</select>
        ${Y === per.y && M === per.m ? `<span class="note">Tarikh akhir ${dueTxt(per.due)}</span>` : ""}</div>
      <div class="kgrid">${ks.map((k) => {
        const rows = yr(k), r = rows.find((x) => x.month === M), prev = rows.find((x) => x.month === M - 1);
        const v = ytdOf(k, rows.filter((x) => x.month <= M)), tg = k.targets[Y], pc = kpiPct(k, v, tg);
        return `<div class="kc"><div class="kh"><b>${esc(k.name)}</b> ${kindPill(k)}${k.is_primary ? '<span class="pill">utama</span>' : ""}</div>
          <div class="km"><span>Sasaran ${Y}<b>${fmt(tg, 2)} ${esc(k.unit || "")}</b></span><span>Setakat ${ME.months[M - 1]}<b>${fmt(v, 2)}</b></span><span>Capaian<b class="st ${pc == null ? "none" : pc >= expected ? "ok" : pc >= expected - 15 ? "warn" : "bad"}">${pc == null ? "–" : pc + "%"}</b></span></div>
          ${bar(pc == null ? null : Math.min(pc, 100), expected)}
          <p class="lrow">${linkHint(k, k.prog, Y === YNOW() ? ytdOf(k, rows) : null)}</p>
          ${open ? `<div class="g2"><div><label>Nilai ${ME.months[M - 1]} <small>${k.type === "kadar" ? "kadar semasa" : "jumlah bulan ini sahaja"}${prev ? ` · bulan lepas ${fmt(prev.value, 2)}` : ""}</small></label>
            <input type="number" step="any" min="0" data-kpi="${k.id}" data-orig="${r ? r.value : ""}" value="${r ? r.value : ""}"></div>
            <div><label>Catatan <small>pilihan</small></label><input data-note="${k.id}" data-orig="${esc(r && r.note || "")}" value="${esc(r && r.note || "")}" placeholder="contoh: 12 firma kohort 3"></div></div>`
            : `<p class="note">${ME.months[M - 1]}: ${r ? fmt(r.value, 2) : "belum dilapor"}</p>`}</div>`;
      }).join("")}</div>
      ${open ? `<div class="tools"><button class="btn pri" type="submit">Hantar update ${ME.months[M - 1]} ${Y}</button><span class="note">Semua KPI dihantar sekali gus. Anda juga boleh kemas kini satu KPI melalui tab KPI.</span></div>` : ""}</form>`;
  } else if (tab === "year") {
    body = `<div class="scroll"><table class="tbl mg"><thead><tr><th>KPI ${Y}</th>${ME.months.map((x) => `<th class="n">${x}</th>`).join("")}<th class="n">Setakat ini</th><th class="n">Sasaran</th><th class="n">%</th></tr></thead><tbody>
      ${ks.map((k) => { const mo = new Map(yr(k).map((r) => [r.month, r])), v = ytdOf(k, yr(k)), tg = k.targets[Y], pc = kpiPct(k, v, tg);
        return `<tr><td><b>${esc(k.name)}</b> ${kindPill(k)}</td>${ME.months.map((_, i) => { const r = mo.get(i + 1), fut = Y > yNow || (Y === yNow && i + 1 > mNow);
          return `<td class="n ${k.is_primary && missing.has(Y + "-" + (i + 1)) ? "miss" : ""}">${r ? fmt(r.value, 2) : fut ? "" : "–"}</td>`; }).join("")}
          <td class="n"><b>${fmt(v, 2)}</b></td><td class="n">${fmt(tg, 2)}</td><td class="n">${pc == null ? "–" : pc + "%"}</td></tr>`; }).join("")}</tbody></table></div>`;
  } else {
    // satu KPI: metrik jelas, carta bulanan dan input 12 bulan
    const k = ks.find((x) => String(x.id) === tab), rows = yr(k), mo = new Map(rows.map((r) => [r.month, r]));
    const v = ytdOf(k, rows), tg = k.targets[Y], pc = kpiPct(k, v, tg);
    const later = Object.entries(k.targets).filter(([y]) => Number(y) > Y).sort();
    const maxV = Math.max(1, ...rows.map((r) => r.value));
    const cum = []; let c = 0; for (let m = 1; m <= 12; m++) { const r = mo.get(m); if (r) c = k.type === "kadar" ? r.value : c + r.value; cum.push(r ? c : null); }
    body = `<div class="kone"><h3>${esc(k.name)} ${kindPill(k)}</h3>
      <p class="note">${k.kind === "outcome" ? "Outcome: kesan kepada firma atau ekonomi." : "Output: hasil langsung pelaksanaan."} Unit: ${esc(k.unit || "–")} · ${k.type === "kadar" ? "Kadar (nilai terkini)" : "Kiraan (dijumlahkan setiap bulan)"} · ${k.direction === "turun" ? "lebih rendah lebih baik" : "lebih tinggi lebih baik"}${k.baseline != null ? ` · nilai asas ${fmt(k.baseline, 2)}${k.baseline_year ? " (" + k.baseline_year + ")" : ""}` : ""}${k.source ? " · sumber: " + esc(k.source) : ""}</p>
      <div class="figs">
        <div class="fg" data-i="target"><b>${fmt(tg, 2)}</b><span>sasaran ${Y} (${esc(k.unit || "")})</span></div>
        <div class="fg" data-i="trend"><b>${fmt(v, 2)}</b><span>capaian setakat ini</span></div>
        <div class="fg key" data-i="percent"><b>${pc == null ? "–" : pc + "%"}</b><span>capaian berbanding sasaran · jangkaan ${expected}%</span></div>
        <div class="fg" data-i="flag"><b>${later.length ? later.map(([y, t]) => `${fmt(t, 0)}`).slice(-1)[0] : "–"}</b><span>${later.length ? "sasaran " + later.slice(-1)[0][0] : "sasaran akan datang"}</span></div>
      </div>
      <div class="mchart" role="img" aria-label="Nilai bulanan ${Y}">${ME.months.map((x, i) => { const r = mo.get(i + 1), lastM = Math.max(0, ...mo.keys());
        return `<div class="${i + 1 === lastM ? "cur" : ""}">${i + 1 === lastM && r ? `<em>${fmt(r.value, 2)}</em>` : ""}<span class="b" style="height:${r ? Math.max(2, (r.value / maxV) * 100) : 0}%" title="${x}: ${r ? fmt(r.value, 2) : "–"}"></span><small>${x.slice(0, 3)}</small></div>`; }).join("")}</div>
      ${k.type !== "kadar" && tg ? `<p class="note">Kumulatif: ${cum.filter((x) => x != null).length ? fmt(cum.filter((x) => x != null).slice(-1)[0], 2) : "–"} daripada ${fmt(tg, 2)}</p>` : ""}
      <div class="scroll"><table class="tbl mg"><thead><tr>${ME.months.map((x) => `<th class="n">${x}</th>`).join("")}${open ? "<th></th>" : ""}</tr></thead><tbody><tr>
      ${ME.months.map((_, i) => { const mm = i + 1, r = mo.get(mm), fut = Y > yNow || (Y === yNow && mm > mNow), cls = k.is_primary && missing.has(Y + "-" + mm) ? "miss" : "";
        return open ? `<td class="${cls}"><input type="number" step="any" min="0" data-m="${mm}" data-orig="${r ? r.value : ""}" value="${r ? r.value : ""}" ${fut ? "disabled" : ""} aria-label="${ME.months[i]} ${Y}" title="${r ? "Dikemas kini " + dmyt(r.at) + (r.by_name ? " oleh " + esc(r.by_name) : "") : ""}"></td>`
          : `<td class="n ${cls}">${r ? fmt(r.value, 2) : fut ? "" : "–"}</td>`; }).join("")}
      ${open ? `<td><button class="btn pri sm" data-act="saveMonthly" data-kpi="${k.id}">Simpan</button></td>` : ""}</tr></tbody></table></div></div>`;
  }
  return `<section class="sec" id="monthly"><h2>Laporan kemajuan bulanan</h2>
    <p class="note">Hantar sebelum hari ke-${ME.settings.deadline_day} bulan berikutnya. Kotak oren = bulan tertunggak.</p>
    ${years.length > 1 ? `<div class="seg" style="display:inline-flex;margin-bottom:12px">${years.map((y) => `<button data-act="year" data-y="${y}" aria-pressed="${y === Y}">${y}</button>`).join("")}</div>` : ""}
    ${!submitted ? `<p class="${ed ? "err" : "note"}">${ed ? "Hantar butiran sub-inisiatif dahulu. Laporan bulanan dibuka selepas itu." : "Butiran belum dihantar oleh PM/APM."}</p>` : ""}
    ${head + body}
  </section>`;
}

function secMilestones(d) {
  const ed = d.can.editor, ms = d.milestones || [];
  const sel = (v) => `<select name="status">${MS_STATUS.map((s) => `<option ${s === v ? "selected" : ""}>${s}</option>`).join("")}</select>`;
  const rows = ms.map((x) => ed
    ? `<tr><td colspan="4"><form class="g4" data-form="putMs" data-ms="${x.id}" style="align-items:end"><input name="name" value="${esc(x.name)}" aria-label="Nama"><input name="due" type="date" value="${esc(x.due || "")}" aria-label="Tarikh sasaran">${sel(x.status)}
        <span class="tools" style="margin:0"><button class="btn sm pri" type="submit">Simpan</button><button class="btn sm del" type="button" data-act="delMs" data-ms="${x.id}">Padam</button></span></form></td></tr>`
    : `<tr><td>${esc(x.name)}</td><td>${x.due ? dmy(x.due) : "–"}</td><td class="st ${x.status === "Selesai" ? "ok" : x.status === "Tertangguh" ? "bad" : "none"}">${esc(x.status)}</td><td>${x.done_at ? dmy(x.done_at) : ""}</td></tr>`).join("");
  return `<section class="sec" id="milestones"><h2>Pencapaian utama (milestone)</h2>
    ${ms.length ? `<table class="tbl">${ed ? "" : "<thead><tr><th>Pencapaian</th><th>Tarikh sasaran</th><th>Status</th><th>Selesai</th></tr></thead>"}<tbody>${rows}</tbody></table>` : `${empty("list", "Tiada pencapaian direkod")}`}
    ${ed ? `<form class="fm g4" data-form="addMs" style="align-items:end"><div><label>Pencapaian baharu</label><input name="name" required></div><div><label>Tarikh sasaran</label><input name="due" type="date"></div><div><label>Status</label>${sel("Belum mula")}</div><div><button class="btn" type="submit">Tambah</button></div></form>` : ""}</section>`;
}

function secComments(d) {
  const c = d.can, all = d.comments;
  const roots = all.filter((x) => !x.parent_id);
  const one = (x) => `<div class="cm"><div class="hd"><b>${esc(x.name || x.email)}</b> · ${esc(x.role_label || "")} · ${dmyt(x.at)}</div><div class="bd">${esc(x.body)}</div></div>`;
  const canReply = c.editor || c.manager;
  const threads = roots.map((r) => `<div class="thread">${one(r)}<div class="reply">${all.filter((x) => x.parent_id === r.id).map(one).join("")}
    ${canReply ? `<details><summary class="note">Balas</summary><form class="fm" data-form="comment"><input type="hidden" name="parent_id" value="${r.id}"><textarea name="body" required></textarea><div class="tools"><button class="btn sm pri" type="submit">Hantar balasan</button></div></form></details>` : ""}</div></div>`).join("");
  return `<section class="sec"><h2>Ulasan</h2>
    <p class="note">Pengurus teras/agenda memberi ulasan; PM/APM membalas. Setiap ulasan dimaklumkan melalui e-mel.</p>
    ${threads || `${empty("msg", "Tiada ulasan")}`}
    ${c.manager ? `<form class="fm" data-form="comment"><label for="cbody">Ulasan baharu kepada PM/APM</label><textarea id="cbody" name="body" required></textarea><div class="tools"><button class="btn pri" type="submit">Hantar ulasan</button></div></form>` : ""}</section>`;
}

function secViewers(d) {
  const can = d.can.editor || d.can.admin; // sama seperti pelayan (addViewer): Sekretariat nasional atau PM/APM
  return `<section class="sec"><h2>Viewer (lihat sahaja)</h2>
    <p class="note">Pegawai lain yang boleh melihat sub-inisiatif ini tanpa mengemas kini. Mereka log masuk dengan akaun Microsoft agensi sendiri.</p>
    ${d.viewers.length ? `<table class="tbl"><tbody>${d.viewers.map((v) => `<tr><td>${esc(v.name || "")}</td><td>${esc(v.email)}</td><td>${esc(v.org || "")}</td><td class="note">${dmy(v.at)}</td>${can ? `<td><button class="btn sm del" data-act="delViewer" data-uid="${v.user_id}">Buang</button></td>` : ""}</tr>`).join("")}</tbody></table>` : `${empty("eye", "Tiada viewer")}`}
    ${can ? `<form class="fm g4" data-form="addViewer" style="align-items:end"><div><label>E-mel</label><input name="email" type="email" required></div><div><label>Nama</label><input name="name"></div><div><label>Agensi</label><input name="org"></div><div><button class="btn" type="submit">Jemput viewer</button></div></form>` : ""}</section>`;
}

function secHistory(d) {
  return `<section class="sec"><h2>Sejarah pelantikan</h2><table class="tbl"><thead><tr><th>Peranan</th><th>Nama</th><th>E-mel</th><th>Mula</th><th>Tamat</th></tr></thead><tbody>
    ${d.history.map((h) => `<tr><td>${h.role}</td><td>${esc(h.name)}</td><td>${esc(h.email)}</td><td>${dmy(h.start_at)}</td><td>${h.end_at ? dmy(h.end_at) : "<b>semasa</b>"}</td></tr>`).join("") || `<tr><td colspan="5" class="note">Belum dilantik.</td></tr>`}</tbody></table></section>`;
}

// ---------- agensi, program dan firma ----------
let REFD = null;
const ref = async () => (REFD ||= await api("GET", "/ref"));
const opts = (list, cur, label = (x) => x, val = (x) => x, blank) =>
  (blank != null ? `<option value="">${esc(blank)}</option>` : "") + list.map((x) => `<option value="${esc(val(x))}" ${String(val(x)) === String(cur ?? "") ? "selected" : ""}>${esc(label(x))}</option>`).join("");
const SIZE = { mikro: "Mikro", kecil: "Kecil", sederhana: "Sederhana", besar: "Besar" };
const PSTAT = { dirancang: "none", aktif: "info", selesai: "ok", ditangguh: "bad" };
const chg = (v) => (v == null ? "–" : `<span class="st ${v > 0 ? "ok" : v < 0 ? "bad" : "none"}">${v > 0 ? "+" : ""}${fmt(v, 1)}%</span>`);

function agencyMeta(ag, leadTxt) {
  const one = (a) => `<span class="org" title="${esc(a.name)}">${esc(a.short || a.code)}</span>`;
  if (!ag || !ag.length) return leadTxt ? [["Agensi peneraju", esc(leadTxt)]] : [];
  const lead = ag.filter((a) => a.role === "peneraju"), par = ag.filter((a) => a.role === "rakan");
  const unconfirmed = ag.some((a) => !a.confirmed) ? ` <span class="note">(cadangan, menunggu pengesahan Sekretariat)</span>` : "";
  return [["Agensi peneraju", lead.map(one).join(" ") + (par.length ? "" : unconfirmed)], ...(par.length ? [["Rakan pelaksana", par.map(one).join(" ") + unconfirmed]] : [])];
}

function progForm(p, R, node, form, extra) {
  p = p || {};
  return `<form class="fm" data-form="${form}" ${extra || ""}><div class="g2">
    <div><label>Kod program</label><input name="code" required value="${esc(p.code || "")}" placeholder="contoh: PHC-PNG-2026" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,39}"></div>
    <div><label>Nama program</label><input name="name" required value="${esc(p.name || "")}" placeholder="contoh: Productivity Health Check Pulau Pinang 2026"></div>
    <div><label>Agensi pelaksana</label><select name="agency_code">${opts(R.agencies, p.agency_code, (a) => `${a.short || a.code} · ${a.name}`, (a) => a.code, "—")}</select></div>
    <div><label>Negeri</label><select name="state" ${node.state ? "disabled" : ""}>${opts(R.states, p.state || node.state, (x) => x.name, (x) => x.code, "Nasional / pelbagai negeri")}</select></div>
    <div><label>Kaedah pelaksanaan</label><select name="delivery">${opts(R.delivery, p.delivery || "khidmat nasihat")}</select></div>
    <div><label>Status</label><select name="status">${opts(R.programStatus, p.status || "dirancang")}</select></div>
    <div><label>Tarikh mula</label><input name="start_date" type="date" value="${esc(p.start_date || "")}"></div>
    <div><label>Tarikh tamat</label><input name="end_date" type="date" value="${esc(p.end_date || "")}"></div>
    <div><label>Bajet (RM)</label><input name="budget_rm" type="number" min="0" step="any" value="${p.budget_rm ?? ""}"></div>
    <div><label>Sasaran bilangan firma</label><input name="target_firms" type="number" min="0" step="1" value="${p.target_firms ?? ""}"></div></div>
    <label>Penerangan</label><textarea name="description">${esc(p.description || "")}</textarea>
    <div class="tools"><button class="btn pri" type="submit">${p.id ? "Simpan program" : "Tambah program"}</button></div></form>`;
}

function secPrograms(d) {
  const can = d.can.editor || d.can.adminOf, ps = d.programs || [];
  const rows = ps.map((p) => (p = { ...p, can }, `<tr><td><a href="#/p/${p.id}"><b>${esc(p.code)}</b></a> ${esc(p.name)}<div class="note">${esc(p.delivery)}${p.agency_short ? " · " + esc(p.agency_short) : ""}${p.state ? " · " + esc(p.state) : ""}</div></td>
    <td>${progCell(p)}${can ? " " + qProgBtn(p, 5) : ""}</td><td>${p.start_date ? dmy(p.start_date) : "–"} – ${p.end_date ? dmy(p.end_date) : "–"}</td>
    <td class="n">${fmt(p.firms)}${p.target_firms ? " / " + fmt(p.target_firms) : ""}</td><td class="n">${rmFmt(p.budget_rm)}</td></tr>`)).join("");
  const tf = ps.reduce((a, p) => a + (p.firms || 0), 0);
  return `<section class="sec" id="programs"><h2>Program dan firma peserta</h2>
    <p class="note">Program yang melaksanakan sub-inisiatif ini, dan firma yang menyertainya. Perubahan produktiviti (nilai ditambah seorang pekerja) diukur sebelum dan selepas program.</p>
    ${ps.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Program</th><th>Status</th><th>Tempoh</th><th class="n">Firma / sasaran</th><th class="n">Bajet</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><th>${ps.length} program</th><th></th><th></th><th class="n">${fmt(tf)}</th><th class="n">${rmFmt(ps.reduce((a, p) => a + (p.budget_rm || 0), 0))}</th></tr></tfoot></table></div>` : `${empty("layers", "Belum ada program")}`}
    ${can ? `<details class="rolebox" id="progAdd"><summary><b>+ Tambah program</b></summary><div id="progAddBox"><p class="note">Memuatkan…</p></div></details>` : ""}</section>`;
}
document.addEventListener("toggle", async (e) => {
  if (e.target.id !== "progAdd" || !e.target.open) return;
  const box = document.getElementById("progAddBox");
  if (box.dataset.done) return;
  const id = location.hash.split("/").pop();
  const [R, d] = await Promise.all([ref(), api("GET", "/node/" + id)]);
  box.innerHTML = progForm(null, R, d.node, "addProg"); box.dataset.done = "1";
}, true);

function partForm(x, form, extra) {
  x = x || {};
  const yr = YNOW();
  const blk = (k, title, defY) => `<fieldset class="g4"><legend>${title}</legend>
    <div><label>Tahun</label><input name="${k}_year" type="number" min="2015" max="2035" value="${x[k + "_year"] ?? defY}"></div>
    <div><label>Jualan (RM)</label><input name="${k}_sales_rm" type="number" min="0" step="any" value="${x[k + "_sales_rm"] ?? ""}"></div>
    <div><label>Nilai ditambah (RM)</label><input name="${k}_value_added_rm" type="number" min="0" step="any" value="${x[k + "_value_added_rm"] ?? ""}"></div>
    <div><label>Pekerja</label><input name="${k}_employees" type="number" min="0" step="1" value="${x[k + "_employees"] ?? ""}"></div></fieldset>`;
  return `<form class="fm" data-form="${form}" ${extra || ""}>
    <div class="g4"><div><label>Tarikh sertai</label><input name="joined_on" type="date" value="${esc(x.joined_on || "")}"></div>
    <div><label>Status</label><select name="status">${opts(REFD.partStatus, x.status || "berdaftar")}</select></div></div>
    ${blk("base", "Sebelum program (garis dasar)", yr - 1)}${blk("post", "Selepas program", "")}
    <p class="note">Nilai ditambah = jualan − kos input (bahan, utiliti, perkhidmatan dibeli). Produktiviti = nilai ditambah ÷ pekerja.</p>
    <label>Nota</label><input name="note" value="${esc(x.note || "")}">
    <div class="tools"><button class="btn pri" type="submit">Simpan</button></div></form>`;
}

async function programPage(pid) {
  const [d, R] = await Promise.all([api("GET", "/program/" + pid), ref()]);
  const p = d.program, s = d.summary, can = d.can;
  const node = (await api("GET", "/node/" + p.node_id)).node;
  const sizes = Object.entries(s.bySize).map(([k, v]) => `${SIZE[k] || k} ${v}`).join(" · ");
  const incomplete = d.participants.filter((x) => x.gaps.length).length;
  if (TABS.progId !== pid) { TABS.prog = null; TABS.progId = pid; }
  const tb = tabBar("prog", [["ring", "Ringkasan & KPI"], ["agenda", "Objektif & Agenda"], ["firma", `Firma peserta (${d.participants.length})`, incomplete || ""], ["butir", "Butiran"]]);
  view.innerHTML = `${pstrip({ crumb: `<a href="#/program">Program</a> › <a href="#/s/${p.node_id}">${p.node_id} ${esc(node.name)}</a>`, code: esc(p.code), title: esc(p.name),
      sub: `<span class="st ${PSTAT[p.status]}">${esc(p.status)}</span> · ${esc(p.delivery)}${p.agency_name ? " · " + esc(p.agency_name) : ""} · ${p.start_date ? dmy(p.start_date) : "–"} hingga ${p.end_date ? dmy(p.end_date) : "–"}`,
      figs: [[`${fmt(s.firms)}${p.target_firms ? " / " + fmt(p.target_firms) : ""}`, "firma peserta" + (p.target_firms ? " / sasaran" : ""), "", p.target_firms ? { ring: ratio(s.firms, p.target_firms) } : null],
        [s.avg_prod_change == null ? "–" : (s.avg_prod_change > 0 ? "+" : "") + fmt(s.avg_prod_change, 1) + "%", `purata perubahan produktiviti (${s.measured} diukur)`, "key"],
        [`${fmt(s.improved)} / ${fmt(s.measured)}`, "firma produktiviti meningkat", "", s.measured ? { ring: ratio(s.improved, s.measured) } : null],
        [rmFmt(p.budget_rm), "bajet" + (p.budget_rm && s.firms ? " · " + rmFmt(p.budget_rm / s.firms) + "/firma" : "")]],
      tabs: tb.html })}
    ${tpanel("prog", "ring", tb.cur, `${p.description ? `<p>${esc(p.description)}</p>` : ""}${sizes ? `<div class="psz">${sizeBar(Object.fromEntries(SZK.map((k) => [k, s.bySize[k === "tiada" ? "—" : k] || 0])), { act: "pSz", title: "Profil saiz firma peserta" })}<p class="note">Bumiputera ${fmt(s.bumiputera)} firma.</p></div>` : ""}${secPkpi(d, can)}`)}
    ${tpanel("prog", "agenda", tb.cur, `<div id="evBox"><p class="note">Memuatkan…</p></div>`)}
    ${tpanel("prog", "firma", tb.cur, `
    <section class="sec"><h2>Firma peserta</h2>
    ${can ? `<details class="rolebox" ${d.participants.length ? "" : "open"}><summary><b>+ Tambah firma peserta</b></summary>
      <form class="fm" data-form="findFirm" style="display:flex;gap:8px;align-items:end"><div style="flex:1"><label>Cari firma berdaftar (nama atau nombor SSM)</label><input name="q" required minlength="2"></div><button class="btn" type="submit">Cari</button></form>
      <div id="found"></div>
      <p class="note">Tiada dalam senarai? <a href="#/firma">Daftar firma baharu</a> dahulu, kemudian kembali ke sini.</p></details>` : ""}
    ${d.participants.some((x) => x.gaps.length) ? `<p class="note"><span class="st bad">${d.participants.filter((x) => x.gaps.length).length} firma</span> datanya belum lengkap. Perubahan produktiviti hanya boleh dikira bila data asas dan data selepas program lengkap.</p>` : ""}
    ${d.participants.length ? `<div class="fitbox" data-min="300"><table class="tbl"><thead><tr><th>Firma</th><th>Saiz</th><th>Status</th><th class="n">Produktiviti sebelum (RM/pekerja)</th><th class="n">Selepas</th><th class="n">Perubahan</th>${can ? "<th></th>" : ""}</tr></thead><tbody>
      ${d.participants.map((x) => { const a = x.base_employees ? x.base_value_added_rm / x.base_employees : null, b = x.post_employees ? x.post_value_added_rm / x.post_employees : null;
        return `<tr data-sz="${x.size || "tiada"}"><td><button type="button" class="lnk fbtn" data-act="firmDrw" data-f="${x.firm_id}" title="Buka profil firma"><b>${esc(x.firm_name)}</b></button><div class="note">SSM ${esc(x.ssm_no)} · ${esc(x.firm_state || "")}${x.district ? " " + esc(x.district) : ""}${x.msic_section ? " · MSIC " + esc(x.msic_section) : ""}</div>${x.gaps.length ? `<div class="gap">Belum lengkap: ${esc(x.gaps.join(", "))}</div>` : ""}</td>
        <td>${esc(SIZE[x.size] || "–")}</td><td>${esc(x.status)}</td><td class="n">${a == null || x.base_value_added_rm == null ? "–" : fmt(a)}${x.base_year ? ` <span class="note">(${x.base_year})</span>` : ""}</td>
        <td class="n">${b == null || x.post_value_added_rm == null ? "–" : fmt(b)}${x.post_year ? ` <span class="note">(${x.post_year})</span>` : ""}</td><td class="n">${chg(x.prod_change)}</td>
        ${can ? `<td><button class="btn sm" data-act="editPart" data-x="${x.id}">Ubah</button></td>` : ""}</tr>
`; }).join("")}
      </tbody></table></div>` : `${empty("building", "Belum ada firma peserta")}`}
</section>
`)}
    ${tpanel("prog", "butir", tb.cur, `${metaList([
      ["Status", `<span class="st ${PSTAT[p.status]}">${esc(p.status)}</span>`],
      ["Kaedah", esc(p.delivery)], ["Agensi", p.agency_name ? esc(p.agency_name) : ""], ["Negeri", p.state ? esc(p.state) : ""],
      ["Tempoh", `${p.start_date ? dmy(p.start_date) : "–"} hingga ${p.end_date ? dmy(p.end_date) : "–"}`],
    ])}
    ${can ? `<section class="sec"><h2>Ubah butiran program</h2><div>${progForm(p, R, node, "putProg")}
      <div class="tools"><button class="btn del sm" data-act="delProg">Padam program</button><span class="note">Hanya program tanpa firma peserta boleh dipadam. KPI dan agenda program ini turut dipadam.</span></div></div></section>` : ""}`)}`;
  const again = () => programPage(pid);
  if (!can) return;
  ACT.putProg = (frm, btn) => busy(btn, async () => { const o = formObj(frm); if (node.state) o.state = node.state; await api("PUT", `/program/${pid}`, o); toast("Program disimpan."); await again(); });
  ACT.delProg = (b) => busy(b, async () => { if (!sure(b, "padam program")) return; await api("DELETE", `/program/${pid}`); toast("Program dipadam."); location.hash = "#/s/" + p.node_id; });
  // Ubah data firma peserta dalam panel sisi (borang penuh, tidak tersepit dalam kotak jadual).
  ACT.editPart = (b) => {
    const x = d.participants.find((y) => String(y.id) === b.dataset.x);
    const { el } = sidePanel("Ubah data firma peserta", `<p class="drw-tr note">${esc(p.code)} · firma peserta</p><h2>${esc(x.firm_name)}</h2>
      <p class="note">SSM ${esc(x.ssm_no)} · ${esc(SIZE[x.size] || "saiz belum diketahui")}</p>
      <div class="pprev" id="pPrev"></div>
      ${partForm(x, "putPart", `data-x="${x.id}"`)}
      <div class="tools"><button class="btn sm del" data-act="delPart" data-x="${x.id}">Keluarkan firma daripada program</button></div>`);
    // Pratonton produktiviti semasa menaip: sebelum, selepas dan perubahan.
    const frm = el.querySelector("form"), num = (n) => { const v = frm.elements[n].value; return v === "" ? null : Number(v); };
    const prev = () => { const a = num("base_value_added_rm"), ae = num("base_employees"), c = num("post_value_added_rm"), ce = num("post_employees");
      const pa = a != null && ae > 0 ? a / ae : null, pc = c != null && ce > 0 ? c / ce : null, ch = pa && pc ? ((pc - pa) / pa) * 100 : null;
      el.querySelector("#pPrev").innerHTML = `<div><span>Produktiviti sebelum</span><b>${pa == null ? "–" : rmFmt(Math.round(pa))}</b></div><div><span>Selepas</span><b>${pc == null ? "–" : rmFmt(Math.round(pc))}</b></div>
        <div><span>Perubahan</span><b class="${ch == null ? "" : ch >= 0 ? "up" : "dn"}">${ch == null ? "data belum lengkap" : (ch >= 0 ? "+" : "") + ch.toFixed(1) + "%"}</b></div>`; };
    frm.addEventListener("input", prev); prev();
  };
  ACT.firmDrw = (b) => firmDrawer(Number(b.dataset.f), `<a href="#/program">Program</a> › <a href="#/p/${p.id}">${esc(p.code)}</a>`);
  loadEvents(p);
  // Tekan saiz dalam carta: buka tab firma dan tunjuk firma bersaiz itu sahaja.
  ACT.pSz = (b) => { showTab("prog", "firma"); view.querySelectorAll("tr[data-sz]").forEach((tr) => { tr.hidden = tr.dataset.sz !== b.dataset.v; });
    toast(`Menunjukkan firma ${SZL[b.dataset.v].toLowerCase()} sahaja. Tekan tab sekali lagi untuk semua.`); };
  ACT.addPkpi = (frm, btn) => busy(btn, async () => { await api("POST", `/program/${pid}/kpis`, formObj(frm)); toast("KPI program ditambah."); await again(); });
  ACT.putPkpi = (frm, btn) => busy(btn, async () => { await api("PUT", `/pkpi/${frm.dataset.k}`, formObj(frm)); toast("KPI disimpan."); await again(); });
  ACT.actPkpi = (frm, btn) => busy(btn, async () => { await api("PUT", `/pkpi/${frm.dataset.k}`, { ...formObj(frm), only_actual: 1 }); toast("Capaian dikemas kini."); await again(); });
  ACT.delPkpi = (b) => busy(b, async () => { if (!sure(b, "padam KPI")) return; await api("DELETE", `/pkpi/${b.dataset.k}`); await again(); });
  ACT.editPkpi = (b) => { const r = document.getElementById("pk" + b.dataset.k); r.hidden = !r.hidden; };
  ACT.putPart = (frm, btn) => busy(btn, async () => { await api("PUT", `/participant/${frm.dataset.x}`, formObj(frm)); GLOBAL.drwX && GLOBAL.drwX(); toast("Data firma peserta disimpan."); await again(); });
  ACT.delPart = (b) => busy(b, async () => { if (!sure(b, "keluarkan")) return; await api("DELETE", `/participant/${b.dataset.x}`); GLOBAL.drwX && GLOBAL.drwX(); toast("Firma dikeluarkan daripada program."); await again(); });
  const inProg = new Set(d.participants.map((x) => x.firm_id));
  ACT.findFirm = (frm, btn) => busy(btn, async () => {
    S.ffq = { pid, q: frm.elements.q.value.trim() };
    const r = await api("GET", "/firms?q=" + encodeURIComponent(S.ffq.q));
    const list = r.firms.filter((f) => !inProg.has(f.id));
    document.getElementById("found").innerHTML = list.length ? `<table class="tbl"><tbody>${list.map((f) => `<tr><td><b>${esc(f.name)}</b><div class="note">SSM ${esc(f.ssm_no)} · ${esc(f.state || "")} · ${esc(SIZE[f.size] || "saiz belum diketahui")}</div></td>
      <td><details><summary class="btn sm pri">Pilih</summary>${partForm({ status: "berdaftar", base_employees: f.employees, base_sales_rm: f.annual_sales_rm }, "addPart", `data-firm="${f.id}"`)}</details></td></tr>`).join("")}</tbody></table>`
      : `<p class="note">Tiada firma sepadan${r.firms.length ? " (atau sudah dalam program)" : ""}.</p>`;
  });
  ACT.addPart = (frm, btn) => busy(btn, async () => { await api("POST", `/program/${pid}/participants`, { ...formObj(frm), firm_id: Number(frm.dataset.firm) }); toast("Firma ditambah. Pilih firma seterusnya."); await again(); });
  // Selepas menambah firma, carian terakhir dipaparkan semula supaya firma seterusnya boleh dipilih terus.
  const ff = document.querySelector("form[data-form=findFirm]");
  if (ff && S.ffq && S.ffq.pid === pid && S.ffq.q) { ff.elements.q.value = S.ffq.q; ff.closest("details").open = true; ACT.findFirm(ff, null); }
}

// ---------- KPI SMART program ----------
// Rantaian: KPI program → KPI sub-inisiatif → sub-inisiatif → agenda → teras (objektif pelan).
function pkpiForm(k, d, form, extra) {
  k = k || {};
  return `<form class="fm" data-form="${form}" ${extra || ""}>
    <p class="note smart"><b>S</b>pesifik: apa tepat yang diukur · <b>M</b>boleh diukur: unit, nilai asas dan sasaran · <b>A</b>boleh dicapai: sasaran realistik dengan bajet · <b>R</b>berkaitan: pautkan kepada KPI sub-inisiatif · <b>T</b>bertempoh: tarikh sasaran</p>
    <div class="g2">
    <div><label>KPI (spesifik) <small>contoh: Firma peserta mencapai kenaikan nilai ditambah seorang pekerja ≥10%</small></label><input name="name" required value="${esc(k.name || "")}"></div>
    <div><label>Unit</label><input name="unit" value="${esc(k.unit || "")}" placeholder="firma, %, RM juta, hari"></div>
    <div><label>Jenis</label><select name="kind">${opts([["output", "Output (hasil langsung program)"], ["outcome", "Outcome (kesan kepada firma)"]], k.kind || "output", (x) => x[1], (x) => x[0])}</select></div>
    <div><label>Arah</label><select name="direction">${opts([["naik", "Lebih tinggi lebih baik"], ["turun", "Lebih rendah lebih baik"]], k.direction || "naik", (x) => x[1], (x) => x[0])}</select></div>
    <div><label>Nilai asas</label><input name="baseline" type="number" step="any" value="${k.baseline ?? ""}"></div>
    <div><label>Sasaran</label><input name="target" type="number" step="any" required value="${k.target ?? ""}"></div>
    <div><label>Tarikh sasaran</label><input name="due" type="date" required value="${esc(k.due || "")}"></div>
    <div><label>Menyumbang kepada KPI sub-inisiatif</label><select name="link_kpi_id">${opts(d.subKpis, k.link_kpi_id, (x) => `${x.name} (${x.unit || "-"})`, (x) => x.id, "— pilih —")}</select></div></div>
    <label>Cara ukur dan sumber data</label><input name="measure" value="${esc(k.measure || "")}" placeholder="contoh: laporan diagnostik sebelum dan selepas, disahkan perunding">
    <div class="tools"><button class="btn pri" type="submit">${k.id ? "Simpan KPI" : "Tambah KPI"}</button></div></form>`;
}
function secPkpi(d, can) {
  const ks = d.kpis, teras = d.path[0], agenda = d.path[1], node = d.path[d.path.length - 1];
  const chain = `<p class="chain" title="Setiap KPI program dipautkan kepada KPI sub-inisiatif supaya sumbangan program kepada objektif pelan dapat dijejak."><span>Program</span> → <span>KPI ${esc(node.id)}</span> → <span title="${esc(agenda ? agenda.name : "")}">Agenda ${esc(agenda ? agenda.id : "")}</span> → <span title="${esc(teras ? teras.name : "")}">Teras ${esc(teras ? teras.id : "")}</span></p>`;
  const rows = ks.map((k) => {
    const left = daysTo(k.due);
    return `<tr><td><b>${esc(k.name)}</b><div class="note"><span class="pill">${k.kind === "outcome" ? "Outcome" : "Output"}</span>${k.measure ? " " + esc(k.measure) : ""}</div>
        ${k.link_name ? `<div class="note">↳ menyumbang kepada: ${esc(k.link_name)}</div>` : `<div class="gap">Belum dipautkan kepada KPI sub-inisiatif</div>`}</td>
      <td class="n">${fmt(k.baseline, 2)}</td><td class="n">${fmt(k.target, 2)} ${esc(k.unit || "")}</td>
      <td class="n">${k.actual == null ? "–" : fmt(k.actual, 2)}${k.actual_at ? `<div class="note">${dmy(k.actual_at)}</div>` : ""}</td>
      <td style="min-width:120px">${bar(k.pct == null ? null : Math.min(k.pct, 100), null)}</td>
      <td>${dmy(k.due)}<div class="note ${left < 0 && (k.pct ?? 0) < 100 ? "st bad" : left <= 30 ? "st warn" : ""}">${leftTxt(left)}</div></td>
      ${can ? `<td><form class="fm inl" data-form="actPkpi" data-k="${k.id}"><input name="actual" type="number" step="any" value="${k.actual ?? ""}" aria-label="Capaian terkini" placeholder="capaian"><button class="btn sm pri" type="submit">Simpan</button></form>
        <button class="btn sm" data-act="editPkpi" data-k="${k.id}">Ubah</button></td>` : ""}</tr>
      ${can ? `<tr class="edit" id="pk${k.id}" hidden><td colspan="7">${pkpiForm(k, d, "putPkpi", `data-k="${k.id}"`)}<div class="tools"><button class="btn sm del" data-act="delPkpi" data-k="${k.id}">Padam KPI</button></div></td></tr>` : ""}`;
  }).join("");
  return `<section class="sec"><h2>KPI program (SMART)</h2>
    ${chain}
    ${ks.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>KPI</th><th class="n">Asas</th><th class="n">Sasaran</th><th class="n">Capaian</th><th>%</th><th>Tarikh sasaran</th>${can ? "<th>Kemas kini</th>" : ""}</tr></thead><tbody>${rows}</tbody></table></div>`
      : `<p class="note"><span class="st bad">Belum ada KPI.</span> Program tanpa KPI tidak dapat membuktikan sumbangannya.</p>`}
    ${can ? `<details class="rolebox"${ks.length ? "" : " open"}><summary><b>+ Tambah KPI SMART</b></summary>${pkpiForm(null, d, "addPkpi")}</details>` : ""}</section>`;
}

// ---------- halaman Program: semua program dalam skop pengguna ----------
// Tab bahagian Program: Senarai · Firma · Peta (ganti menu lungsur di navigasi).
function progTabs(cur) {
  const t = [["/peta", "Peta daerah"], ["/program", "Senarai program"]].concat(canFirms() ? [["/firma", "Firma peserta"]] : []);
  return `<div class="ptab" role="tablist">${t.map(([h, l]) => `<a role="tab" href="#${h}" aria-selected="${h === cur}">${l}</a>`).join("")}</div>`;
}
// Bar tempoh program dengan penanda hari ini.
function tline(p) {
  const d = (x) => (x ? new Date(x + "T00:00:00").getTime() : null), s0 = d(p.start_date), e0 = d(p.end_date), now = d(ME.today);
  const txt = `${p.start_date ? dmy(p.start_date) : "–"} – ${p.end_date ? dmy(p.end_date) : "–"}`;
  if (s0 == null || e0 == null || e0 <= s0) return `<span class="note">${txt}</span>`;
  const pc = Math.max(0, Math.min(100, ((now - s0) / (e0 - s0)) * 100)), done = String(p.status || "").toLowerCase() === "selesai";
  const late = !done && now > e0, soon = now < s0, days = Math.round(Math.abs((soon ? s0 : e0) - now) / 864e5);
  const tag = done ? `<em class="ok">selesai</em>` : late ? `<em class="bad">lewat ${days} hari</em>` : soon ? `<em>mula dalam ${days} hari</em>` : `<em>${days} hari lagi</em>`;
  return `<span class="tline${late ? " late" : ""}${done ? " done" : ""}" title="${txt}"><span class="tb"><i style="width:${done ? 100 : pc}%"></i>${!done && !soon && !late ? `<u style="left:${pc}%"></u>` : ""}</span><small>${txt} · ${tag}</small></span>`;
}
async function programsPage(cached) {
  const [r, R] = cached || await Promise.all([api("GET", "/programs"), ref()]);
  const F = (S.pf ||= { teras: "", state: "", status: "", q: "", gap: "" });
  const list = r.programs.filter((p) => (!F.teras || p.teras === F.teras) && (!F.state || (F.state === "NAS" ? !p.state : p.state === F.state)) && (!F.status || p.status === F.status)
    && (!F.gap || (F.gap === "kpi" ? !p.kpis : F.gap === "data" ? p.incomplete > 0 : true))
    && (!F.q || [p.code, p.name, p.node_id, p.node_name, p.agency_short, p.agency_name].join(" ").toLowerCase().includes(F.q.toLowerCase())));
  const sum = (k) => list.reduce((a, p) => a + (p[k] || 0), 0);
  const kv = list.filter((p) => p.kpi_pct != null);
  const states = [...new Set(r.programs.map((p) => p.state).filter(Boolean))];
  const canAdd = r.canAdd.length > 0;
  view.innerHTML = `${pstrip({ title: "Program", sub: "Program yang melaksanakan sub-inisiatif dalam skop anda.",
      figs: [[fmt(list.length), "program dipaparkan"], [fmt(sum("firms")), "firma peserta"],
        [kv.length ? Math.round(kv.reduce((a, p) => a + p.kpi_pct, 0) / kv.length) + "%" : "–", "purata capaian KPI program", "key", kv.length ? { ring: Math.round(kv.reduce((a, p) => a + p.kpi_pct, 0) / kv.length) } : null],
        [fmt(sum("incomplete")), "firma data belum lengkap", sum("incomplete") ? "bad" : "ok"]], tabs: progTabs("/program") })}
    <form class="itools filt2" data-input="pfilt" onsubmit="return false">
      <input type="search" name="q" value="${esc(F.q)}" placeholder="Cari kod, nama, agensi atau sub-inisiatif" aria-label="Cari program">
      <select name="teras" aria-label="Teras">${opts(r.teras, F.teras, (t) => "Teras " + t.id, (t) => t.id, "Semua teras")}</select>
      <select name="state" aria-label="Negeri">${opts([{ code: "NAS", name: "Nasional / pelbagai" }, ...R.states.filter((x) => states.includes(x.code))], F.state, (x) => x.name, (x) => x.code, "Semua negeri")}</select>
      <select name="status" aria-label="Status">${opts(R.programStatus, F.status, (x) => x, (x) => x, "Semua status")}</select>
      <select name="gap" aria-label="Perlu perhatian">${opts([["kpi", "Tiada KPI"], ["data", "Data firma belum lengkap"]], F.gap, (x) => x[1], (x) => x[0], "Perlu perhatian")}</select>
      ${canAdd ? `<button type="button" class="btn pri addbtn" data-act="newProgT" aria-expanded="${!!S.pnodeOpen}">+ Tambah program</button>` : ""}
    </form>
    ${canAdd ? `<div class="newbox" id="newProg"${S.pnodeOpen ? "" : " hidden"}><form class="fm" data-input="pickNode"><label>Sub-inisiatif yang dilaksanakan oleh program ini</label>
      <select name="node">${opts(r.canAdd, S.pnode, (n) => `${n.id} ${n.name}`, (n) => n.id, "— pilih —")}</select></form><div id="newProgForm"></div></div>` : ""}
    <p class="fitcount">${fmt(list.length)} program · bajet ${rmFmt(sum("budget_rm"))}</p>
    ${list.length ? `<div class="fitbox"><table class="tbl ptbl"><thead><tr><th>Program</th><th>Sub-inisiatif</th><th>Status</th><th>Tempoh</th><th class="n">Firma</th><th>KPI program</th><th class="n">Data</th><th class="n">Bajet</th></tr></thead><tbody>
      ${list.map((p) => `<tr><td class="pnm"><a href="#/p/${p.id}"><b>${esc(p.code)}</b></a><div class="t1" title="${esc(p.name)}">${esc(p.name)}</div><div class="note t1">${esc(p.delivery)}${p.agency_short ? " · " + esc(p.agency_short) : ""}${p.state ? " · " + esc(p.state) : ""}</div></td>
        <td><a href="#/s/${p.node_id}" title="${esc(p.node_name || "")}">${esc(p.node_id)}</a></td>
        <td>${progCell(p)}</td><td>${tline(p)}</td>
        <td class="n"><b>${fmt(p.firms)}</b>${p.target_firms ? `<small class="mute"> / ${fmt(p.target_firms)}</small>` : ""}</td>
        <td class="kpc">${p.kpis ? (p.can ? `<button type="button" class="kbtn" data-act="qProgOpen" data-p="${p.id}" data-cols="8" aria-expanded="false" title="Tekan untuk isi capaian KPI">` : `<span class="kbtn">`)
          + `<span class="kline">${kbar(p.kpi_pct)}</span><small>${p.kpis} KPI${p.can ? " · kemas kini" : ""}</small>` + (p.can ? "</button>" : "</span>") : `<span class="st bad">Tiada KPI</span>`}</td>
        <td class="n">${p.incomplete ? `<span class="bdg bad" title="${p.incomplete} firma data belum lengkap">${fmt(p.incomplete)} firma</span>` : ""}</td><td class="n">${rmFmt(p.budget_rm)}</td></tr>`).join("")}
    </tbody></table></div>` : `${empty("layers", "Tiada program sepadan dengan tapisan")}`}`;
  ACT.newProgT = (b) => { S.pnodeOpen = !S.pnodeOpen; const box = document.getElementById("newProg"); box.hidden = !S.pnodeOpen; b.setAttribute("aria-expanded", String(S.pnodeOpen)); if (S.pnodeOpen) box.querySelector("select").focus(); fitAll(); };
  INPUT.pfilt = (f) => { Object.assign(F, formObj(f)); const pos = f.elements.q === document.activeElement; programsPage([r, R]).then(() => { if (pos) { const q = document.querySelector('.filt2 [name="q"]'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }); };
  const showForm = async () => {
    const box = document.getElementById("newProgForm"); if (!box) return;
    if (!S.pnode) { box.innerHTML = ""; return; }
    const n = r.canAdd.find((x) => x.id === S.pnode);
    box.innerHTML = progForm(null, R, { id: n.id, state: n.state }, "addProg2");
  };
  INPUT.pickNode = (f) => { S.pnode = f.elements.node.value; showForm(); };
  ACT.addProg2 = (frm, btn) => busy(btn, async () => { const o = formObj(frm); const n = r.canAdd.find((x) => x.id === S.pnode); if (n.state) o.state = n.state;
    const x = await api("POST", `/node/${S.pnode}/programs`, o); toast("Program ditambah. Seterusnya tambah KPI SMART."); location.hash = "#/p/" + x.id; });
  if (S.pnode && S.pnodeOpen) showForm();
}

// Ringkasan eksekutif di atas peta: apa yang perlu diberi perhatian sekarang (dikira daripada senarai program).
function execSum(r) {
  const today = ME.today, d30 = new Date(new Date(today + "T00:00:00Z").getTime() + 30 * 864e5).toISOString().slice(0, 10);
  const P = r.programs, done = (p) => String(p.status || "").toLowerCase() === "selesai", run = P.filter((p) => !done(p));
  const active = run.filter((p) => (!p.start_date || p.start_date <= today) && (!p.end_date || p.end_date >= today));
  const groups = [
    ["bad", "Lewat tarikh tamat", "program belum ditanda selesai", run.filter((p) => p.end_date && p.end_date < today), (p) => `tamat ${dmy(p.end_date)}`, null],
    ["bad", "Tiada KPI", "program belum ada KPI SMART", P.filter((p) => !p.kpis), () => "tambah KPI", "kpi"],
    ["warn", "KPI di bawah 50%", "capaian KPI program rendah", run.filter((p) => p.kpi_pct != null && p.kpi_pct < 50), (p) => `${p.kpi_pct}%`, null],
    ["warn", "Data firma belum lengkap", "perlu isi data sebelum/selepas", P.filter((p) => p.incomplete > 0), (p) => `${p.incomplete} firma`, "data"],
    ["", "Bermula dalam 30 hari", "sediakan agenda dan peserta", run.filter((p) => p.start_date && p.start_date > today && p.start_date <= d30), (p) => dmy(p.start_date), null],
  ];
  const need = new Set(groups.slice(0, 4).flatMap((g) => g[3].map((p) => p.id))).size;
  const firms = P.reduce((a, p) => a + (p.firms || 0), 0), tf = P.reduce((a, p) => a + (p.target_firms || 0), 0);
  const sorted = (l) => l.slice().sort((a, b) => (b.can ? 1 : 0) - (a.can ? 1 : 0) || String(a.end_date || a.start_date || "").localeCompare(String(b.end_date || b.start_date || "")));
  return `<section class="xsum" aria-label="Ringkasan tindakan program">
    <div class="xhead"><div><h2>Ringkasan tindakan</h2><p>${need ? `<b>${fmt(need)}</b> daripada ${fmt(P.length)} program perlu tindakan.` : `Tiada program perlu tindakan segera.`} ${fmt(active.length)} sedang berjalan · ${fmt(firms)}${tf ? ` / ${fmt(tf)}` : ""} firma peserta.</p></div>
      <a class="btn sm" href="#/program">Senarai penuh →</a></div>
    <div class="xgrid">${groups.map(([cls, t, sub, l, info, gap]) => `<div class="xcard ${l.length ? cls : "zero"}"><div class="xn"><b>${fmt(l.length)}</b><span>${t}<small>${sub}</small></span></div>
      ${l.length ? `<ul>${sorted(l).slice(0, 3).map((p) => `<li><a href="#/p/${p.id}" title="${esc(p.name)}"><b>${esc(p.code)}</b> ${esc(p.name)}</a><small>${info(p)}</small></li>`).join("")}</ul>
        ${l.length > 3 ? (gap ? `<a class="xmore" href="#/program" data-act="xgap" data-g="${gap}">+${l.length - 3} lagi →</a>` : `<span class="xmore">+${l.length - 3} lagi</span>`) : ""}` : `<p class="note">Tiada.</p>`}</div>`).join("")}</div></section>`;
}
GLOBAL.xgap = (a) => { S.pf = { teras: "", state: "", status: "", q: "", gap: a.dataset.g }; location.hash = "#/program"; };

async function mapPage() {
  const [r] = await Promise.all([api("GET", "/programs"), ref()]);
  const avail = Object.keys(MAP_ST).filter((x) => r.programs.some((p) => p.state === x));
  MAPX.canAdd = r.canAdd || [];
  const canAny = r.programs.some((p) => p.can);
  view.innerHTML = `${pstrip({ title: "Program", sub: `Apa yang perlu diberi perhatian, dan liputan program mengikut daerah. Tekan daerah untuk melihat program di situ${canAny ? " dan kemas kini terus dari peta" : ""}.`, tabs: progTabs("/peta") })}
    ${execSum(r)}
    ${avail.length ? `<section class="mapsec"><div id="mapBox"><p class="note">Memuatkan peta…</p></div></section>`
      : `<p class="rolebox">Peta tersedia untuk Pulau Pinang, Kedah dan Perlis. Tiada program di negeri tersebut dalam skop anda.</p>`}`;
  if (avail.length) loadMap(avail);
}

// ---------- objektif dan agenda acara program ----------
// Draf dijana oleh pelayan (templat ikut jenis program); PM/APM mengisi aktiviti terus dalam jadual, kemudian simpan,
// muktamadkan dan cetak (A4, format agenda MPC).
const HARI_N = ["PERTAMA", "KEDUA", "KETIGA", "KEEMPAT", "KELIMA", "KEENAM", "KETUJUH"];
const HARI_W = ["AHAD", "ISNIN", "SELASA", "RABU", "KHAMIS", "JUMAAT", "SABTU"];
const BULAN_U = ["JANUARI", "FEBRUARI", "MAC", "APRIL", "MEI", "JUN", "JULAI", "OGOS", "SEPTEMBER", "OKTOBER", "NOVEMBER", "DISEMBER"];
const dayHead = (i, d) => { if (!d) return `HARI ${HARI_N[i] || i + 1}`; const t = new Date(d + "T00:00:00Z"); return `HARI ${HARI_N[i] || i + 1}: ${t.getUTCDate()} ${BULAN_U[t.getUTCMonth()]} ${t.getUTCFullYear()} (${HARI_W[t.getUTCDay()]})`; };
function evRange(e) {
  if (!e.date_from) return "";
  const a = new Date(e.date_from + "T00:00:00Z"), b = new Date((e.date_to || e.date_from) + "T00:00:00Z");
  const W = (x) => HARI_W[x.getUTCDay()].charAt(0) + HARI_W[x.getUTCDay()].slice(1).toLowerCase();
  if (+a === +b) return `${a.getUTCDate()} ${BULAN_U[a.getUTCMonth()]} ${a.getUTCFullYear()} (${W(a).toUpperCase()})`;
  const same = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  return `${a.getUTCDate()}${same ? "" : " " + BULAN_U[a.getUTCMonth()]}–${b.getUTCDate()} ${BULAN_U[b.getUTCMonth()]} ${b.getUTCFullYear()} (${W(a).toUpperCase()}–${W(b).toUpperCase()})`;
}
const EVX = { cur: null };
async function loadEvents(p) {
  const box = document.getElementById("evBox"); if (!box) return;
  let r; try { r = await api("GET", `/program/${p.id}/events`); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  const ev = r.events, cur = ev.find((x) => x.id === EVX.cur) || ev[0];
  const ce = !!cur && r.can && cur.status === "draf";
  const ed = (cls, v, ph) => (ce ? `<div class="ai ${cls}" contenteditable="true" data-ph="${ph}">${esc(v || "")}</div>` : v ? `<div class="ai ${cls}">${esc(v)}</div>` : "");
  const row = (x, di, ri) => `<tr class="arow k-${x.kind}" data-kind="${x.kind}"><td class="am">${ce ? `<input class="atime" value="${esc(x.time)}" aria-label="Masa">` : esc(x.time)}</td>
    <td>${x.kind === "sesi" ? ed("t", x.title, "Tajuk sesi / aktiviti") + ed("w", x.who, "Penceramah / pengerusi") + ed("dsc", x.desc, "Huraian ringkas (pilihan)") : ed("t", x.title, "")}</td>
    ${ce ? `<td class="ax"><button class="btn sm" type="button" data-act="evMv" data-d="-1" title="Naik">↑</button><button class="btn sm" type="button" data-act="evMv" data-d="1" title="Turun">↓</button><button class="btn sm del" type="button" data-act="evRm" title="Buang">×</button></td>` : ""}</tr>`;
  const daysHtml = (e) => e.days.map((d, di) => `<tbody class="aday" data-date="${d.date || ""}"><tr class="ah"><td colspan="${ce ? 3 : 2}">${ce ? `<span>${dayHead(di, d.date)}</span> <input type="date" class="adate" value="${d.date || ""}" aria-label="Tarikh hari">` : dayHead(di, d.date)}</td></tr>
    ${d.rows.map((x, ri) => row(x, di, ri)).join("")}
    ${ce ? `<tr class="aadd"><td colspan="3"><button class="btn sm" type="button" data-act="evAdd" data-k="sesi">+ Sesi</button> <button class="btn sm" type="button" data-act="evAdd" data-k="rehat">+ Rehat</button>${e.days.length > 1 ? ` <button class="btn sm del" type="button" data-act="evRmDay">Buang hari ini</button>` : ""}</td></tr>` : ""}</tbody>`).join("");
  box.innerHTML = `<section class="sec agen">
    <div class="agh"><div><h2>Objektif & Agenda</h2><p class="note">Draf dijana daripada maklumat program: tajuk, tarikh, lokasi, bilangan firma, KPI SMART dan sub-inisiatif. Slot masa disediakan; isi aktiviti setiap sesi.</p></div>
      ${r.can ? `<div class="agb"><select id="evTpl" aria-label="Templat">${r.templates.map((t) => `<option value="${t.key}"${t.key === r.suggested ? " selected" : ""}>${esc(t.label)}</option>`).join("")}</select><button class="btn" type="button" data-act="evNew">+ Jana agenda acara baharu</button></div>` : ""}</div>
    ${ev.length > 1 ? `<div class="seg evtabs" role="group" aria-label="Acara">${ev.map((x) => `<button type="button" data-act="evPick" data-e="${x.id}" aria-pressed="${x === cur}">${esc(evRange(x) || "Tanpa tarikh")} <small>${x.status}</small></button>`).join("")}</div>` : ""}
    ${!cur ? empty("calendar", "Belum ada agenda", r.can ? "Pilih templat dan tekan \"Jana agenda acara baharu\"." : "PM/APM program belum menyediakan agenda.")
    : `<div class="evbar"><span class="st ${cur.status === "muktamad" ? "ok" : "warn"}">${cur.status === "muktamad" ? "Muktamad" : "Draf"}</span>
        ${cur.updated_at ? `<span class="note">Dikemas kini ${dmyt(cur.updated_at)}</span>` : ""}<span style="flex:1"></span>
        <button class="btn" type="button" data-act="evPrint">🖨 Cetak / PDF</button>
        ${r.can ? (cur.status === "draf" ? `<button class="btn" type="button" data-act="evRegen">↻ Jana semula</button><button class="btn" type="button" data-act="evSave">Simpan draf</button><button class="btn pri" type="button" data-act="evFinal">Simpan & muktamadkan</button>`
          : `<button class="btn" type="button" data-act="evReopen">Buka semula untuk ubah</button>`) : ""}</div>
      <div class="evdoc" id="evDoc">
        <div class="evhead"><img src="/mpc-logo.png" alt="Perbadanan Produktiviti Malaysia" class="evlogo">
          <div class="evt">AGENDA</div>${ed("evtitle", cur.title, "Tajuk acara") || `<div class="ai evtitle">${esc(cur.title)}</div>`}${ed("evsub", cur.subtitle, "Subjudul")}
          <div class="evt">${ce ? `<input type="date" id="evFrom" value="${cur.date_from || ""}" aria-label="Tarikh mula"> hingga <input type="date" id="evTo" value="${cur.date_to || ""}" aria-label="Tarikh tamat">` : esc(evRange(cur))}</div>
          ${ed("evvenue", cur.venue, "Lokasi")}</div>
        <p>Objektif program adalah untuk:</p>
        <ol type="i" class="agobj" id="evObj">${cur.objectives.map((o) => `<li>${ce ? `<div class="ai" contenteditable="true">${esc(o)}</div><button class="btn sm del" type="button" data-act="evObjRm" title="Buang">×</button>` : esc(o)}</li>`).join("")}</ol>
        ${ce ? `<button class="btn sm" type="button" data-act="evObjAdd">+ Tambah objektif</button>` : ""}
        <table class="tbl atbl" id="evTbl"><thead><tr><th style="width:150px">MASA</th><th>AKTIVITI</th>${ce ? `<th style="width:118px"></th>` : ""}</tr></thead>${daysHtml(cur)}</table>
        ${ce ? `<button class="btn sm" type="button" data-act="evAddDay">+ Tambah hari</button>` : ""}
      </div>
      ${r.can ? `<p style="margin-top:18px"><button class="btn sm del" type="button" data-act="evDel">Padam agenda ini</button></p>` : ""}`}</section>`;
  if (!cur) { ACT.evNew = (b) => busy(b, async () => { const x = await api("POST", `/program/${p.id}/events`, { template: document.getElementById("evTpl").value }); EVX.cur = x.id; toast("Draf agenda dijana. Isi aktiviti setiap sesi."); await loadEvents(p); }); return; }
  EVX.cur = cur.id;
  // Kumpul semua yang dipaparkan (termasuk perubahan) menjadi objek agenda.
  const collect = () => {
    const tx = (el) => (el ? el.innerText.trim() : "");
    const doc = document.getElementById("evDoc");
    return { title: tx(doc.querySelector(".evtitle")), subtitle: tx(doc.querySelector(".evsub")), venue: tx(doc.querySelector(".evvenue")),
      date_from: (document.getElementById("evFrom") || {}).value || cur.date_from, date_to: (document.getElementById("evTo") || {}).value || cur.date_to,
      objectives: [...doc.querySelectorAll("#evObj .ai")].map(tx).filter(Boolean),
      days: [...doc.querySelectorAll("tbody.aday")].map((tb) => ({ date: (tb.querySelector(".adate") || {}).value || tb.dataset.date || null,
        rows: [...tb.querySelectorAll("tr.arow")].map((tr) => ({ kind: tr.dataset.kind, time: (tr.querySelector(".atime") || {}).value ?? tr.querySelector(".am").innerText.trim(),
          title: tx(tr.querySelector(".ai.t")), who: tx(tr.querySelector(".ai.w")), desc: tx(tr.querySelector(".ai.dsc")) })) })) };
  };
  const save = async (status) => { await api("PUT", "/event/" + cur.id, { ...collect(), status }); };
  ACT.evPick = (b) => { if (ce) save("draf").catch(() => {}); EVX.cur = Number(b.dataset.e); loadEvents(p); };
  ACT.evNew = (b) => busy(b, async () => { if (ce) await save("draf"); const x = await api("POST", `/program/${p.id}/events`, { template: document.getElementById("evTpl").value }); EVX.cur = x.id; toast("Draf agenda baharu dijana."); await loadEvents(p); });
  ACT.evSave = (b) => busy(b, async () => { await save("draf"); toast("Draf agenda disimpan."); await loadEvents(p); });
  ACT.evFinal = (b) => busy(b, async () => { const c = collect(); const kosong = c.days.flatMap((d) => d.rows).filter((x) => x.kind === "sesi" && !x.title).length;
    if (kosong && !confirm(`${kosong} sesi masih kosong. Muktamadkan juga?`)) return; await save("muktamad"); toast("Agenda dimuktamadkan."); await loadEvents(p); });
  ACT.evReopen = (b) => busy(b, async () => { await api("PUT", "/event/" + cur.id, { only_status: 1, status: "draf" }); toast("Agenda dibuka semula."); await loadEvents(p); });
  ACT.evRegen = (b) => busy(b, async () => { if (!confirm("Jana semula akan menggantikan semua isi agenda ini dengan draf baharu. Teruskan?")) return; await api("PUT", "/event/" + cur.id, { regen: 1, template: document.getElementById("evTpl").value }); toast("Draf dijana semula."); await loadEvents(p); });
  ACT.evDel = (b) => busy(b, async () => { if (!sure(b, "padam agenda")) return; await api("DELETE", "/event/" + cur.id); EVX.cur = null; toast("Agenda dipadam."); await loadEvents(p); });
  ACT.evPrint = () => printEvent(ce ? { ...cur, ...collect() } : cur, p);
  // Suntingan jadual dibuat terus pada DOM; disimpan bila tekan Simpan.
  const blank = (kind) => { const t = document.createElement("tbody"); t.innerHTML = row({ time: "", title: kind === "rehat" ? "Rehat" : "", who: "", desc: "", kind }, 0, 0); return t.firstElementChild; };
  ACT.evAdd = (b) => { const tb = b.closest("tbody"); tb.insertBefore(blank(b.dataset.k), tb.querySelector("tr.aadd")); };
  ACT.evRm = (b) => b.closest("tr").remove();
  ACT.evMv = (b) => { const tr = b.closest("tr"), d = Number(b.dataset.d); const o = d < 0 ? tr.previousElementSibling : tr.nextElementSibling; if (!o || !o.classList.contains("arow")) return; d < 0 ? o.before(tr) : o.after(tr); };
  ACT.evObjAdd = () => { const li = document.createElement("li"); li.innerHTML = `<div class="ai" contenteditable="true"></div><button class="btn sm del" type="button" data-act="evObjRm" title="Buang">×</button>`; document.getElementById("evObj").appendChild(li); li.firstChild.focus(); };
  ACT.evObjRm = (b) => b.closest("li").remove();
  ACT.evRmDay = (b) => { b.closest("tbody").remove(); };
  ACT.evAddDay = async () => { const c = collect(); const last = c.days[c.days.length - 1]; const nd = last && last.date ? new Date(Date.parse(last.date + "T00:00:00Z") + 864e5).toISOString().slice(0, 10) : null;
    c.days.push({ date: nd, rows: [{ kind: "sesi", time: "9.00 pagi", title: "", who: "", desc: "" }, { kind: "rehat", time: "10.30 pagi", title: "Rehat", who: "", desc: "" }, { kind: "sesi", time: "10.45 pagi", title: "", who: "", desc: "" }, { kind: "tamat", time: "1.00 petang", title: "Sesi Tamat", who: "", desc: "" }] });
    if (nd) c.date_to = nd; await api("PUT", "/event/" + cur.id, { ...c, status: "draf" }); await loadEvents(p); };
}
// Cetak: tetingkap baharu dalam format agenda MPC (A4), terus boleh "Simpan sebagai PDF".
function printEvent(e, p) {
  const h = (v) => esc(v || "");
  const body = `<div class="a4"><img src="${location.origin}/mpc-logo.png" class="logo" alt="Perbadanan Produktiviti Malaysia">
    <h1>AGENDA<br>${h(e.title)}${e.subtitle ? "<br>" + h(e.subtitle) : ""}${e.date_from ? "<br>" + h(evRange(e)) : ""}${e.venue ? "<br>" + h(e.venue) : ""}</h1>
    ${e.objectives.length ? `<p>Objektif program adalah untuk:</p><ol type="i">${e.objectives.map((o) => `<li>${h(o)}</li>`).join("")}</ol>` : ""}
    ${e.days.map((d, i) => `<table><tr><th>MASA</th><th>AKTIVITI</th></tr><tr class="d"><td colspan="2">${h(dayHead(i, d.date))}</td></tr>
      ${d.rows.map((x) => `<tr><td class="m">${h(x.time)}</td><td>${x.kind === "tamat" ? `<b class="end">${h(x.title)}</b>` : `<b class="t">${h(x.title) || "&nbsp;"}</b>${x.who ? `<div class="w">${h(x.who)}</div>` : ""}${x.desc ? `<div>${h(x.desc)}</div>` : ""}`}</td></tr>`).join("")}</table>`).join("")}
    <div class="foot">${h(p.code)} · Sistem Pemantauan NRO</div></div>`;
  const w = window.open("", "_blank"); if (!w) { toast("Benarkan tetingkap timbul untuk mencetak.", true); return; }
  w.document.write(`<!doctype html><html lang="ms"><head><meta charset="utf-8"><title>Agenda ${h(p.code)}</title><style>${PRINT_CSS}</style></head><body>${body}<script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
  w.document.close();
}
const PRINT_CSS = `@page{size:A4;margin:16mm 18mm}body{font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#111;margin:0}
.a4{max-width:180mm;margin:0 auto}.logo{display:block;width:170px;margin:0 auto 10px}h1{text-align:center;font-size:12pt;line-height:1.45;margin:0 0 14px}
ol{margin:4px 0 14px;padding-left:26px}li{margin:2px 0;text-align:justify}table{width:100%;border-collapse:collapse;margin:0 0 12px;page-break-inside:auto}tr{page-break-inside:avoid}
th,td{border:1px solid #444;padding:6px 9px;vertical-align:top}th{background:#e4e1ef}td.m{width:28mm;text-align:center;font-weight:700;vertical-align:middle}
.d td{background:#e4e1ef;text-align:center;font-weight:700}b.t{display:block}.w{font-weight:700}.end{color:#1f3a8a}.foot{font-size:8pt;color:#777;text-align:right}
@media screen{body{background:#e9ecf1;padding:20px}.a4{background:#fff;padding:16mm 18mm;box-shadow:0 2px 12px rgba(0,0,0,.15)}}`;

// ---------- profil saiz firma (carta bar bertindan) ----------
const SZK = ["mikro", "kecil", "sederhana", "besar", "tiada"];
const SZL = { mikro: "Mikro", kecil: "Kecil", sederhana: "Sederhana", besar: "Besar", tiada: "Tiada maklumat" };
// sz = { mikro: n, kecil: n, ... }. act = nama tindakan bila saiz ditekan (contoh tapis senarai firma), atau kosong.
function sizeBar(sz, { act = "", title = "Profil saiz firma", compact = false } = {}) {
  const tot = SZK.reduce((a, k) => a + (sz[k] || 0), 0);
  if (!tot) return compact ? "" : `<p class="note">Tiada firma.</p>`;
  const pc = (k) => Math.round(((sz[k] || 0) / tot) * 1000) / 10;
  const bar = `<div class="szbar${compact ? " sm" : ""}" role="img" aria-label="${SZK.filter((k) => sz[k]).map((k) => `${SZL[k]} ${sz[k]}`).join(", ")}">${SZK.filter((k) => sz[k]).map((k) => `<i class="s-${k}" style="width:${pc(k)}%" title="${SZL[k]}: ${fmt(sz[k])} (${pc(k)}%)"></i>`).join("")}</div>`;
  if (compact) return bar;
  return `<div class="szb">${title ? `<div class="szh"><b>${title}</b><span class="note">${fmt(tot)} firma</span></div>` : ""}${bar}
    <div class="szleg">${SZK.filter((k) => sz[k] || k !== "tiada").map((k) => { const inner = `<i class="s-${k}"></i>${SZL[k]} <b>${fmt(sz[k] || 0)}</b> <small>${pc(k)}%</small>`;
      return act && sz[k] ? `<button type="button" class="szk" data-act="${act}" data-v="${k}" title="Lihat firma ${SZL[k].toLowerCase()}">${inner}</button>` : `<span class="szk">${inner}</span>`; }).join("")}</div>
    ${sz.tiada ? `<p class="note">${fmt(sz.tiada)} firma belum ada maklumat saiz (jualan atau pekerja belum diisi).</p>` : ""}</div>`;
}
const chgTxt = (v) => (v == null ? `<span class="mute">–</span>` : `<b class="${v >= 0 ? "up" : "dn"}">${v > 0 ? "+" : ""}${fmt(v, 1)}%</b>`);

// ---------- butiran kawasan: satu negeri atau satu daerah (dari peta) ----------
// Jejak: Peta › Negeri › Daerah › (program / firma / penyertaan) › profil firma.
const AREA = { sz: "", q: "", prog: "" };
let AREA_SZ_NEXT = null;
async function areaPage(st, dist, tab) {
  const r = await api("GET", "/area/" + st + (dist ? "/" + encodeURIComponent(dist) : ""));
  const base = "#/kawasan/" + st + (dist ? "/" + encodeURIComponent(dist) : "");
  if (TABS.areaId !== base) { TABS.area = null; TABS.areaId = base; AREA.sz = ""; AREA.q = ""; AREA.prog = ""; }
  if (tab) TABS.area = tab;
  if (AREA_SZ_NEXT != null) { AREA.sz = AREA_SZ_NEXT; AREA_SZ_NEXT = null; }
  const s = r.summary, key = "area";
  const tb = tabBar(key, [["ringkas", "Ringkasan"], ["program", `Program (${fmt(s.programs)})`], ["firma", `Firma (${fmt(s.firms)})`], ["sertai", `Penyertaan (${fmt(s.participations)})`]]);
  const stLink = `<a href="#/kawasan/${st}">${esc(r.state_name)}</a>`;
  const trail = `<a href="#/peta" data-act="mapAt" data-s="${st}" data-d="">Peta</a> › ${dist ? `${stLink} › <a href="${base}">${esc(dist)}</a>` : stLink}`;
  const pct = (v) => (v == null ? "–" : v + "%");
  // Ringkasan negeri: satu baris bagi setiap daerah, dikira daripada senarai firma dan penyertaan.
  const byD = !dist ? r.districts.map((d) => { const fs = r.firms.filter((f) => f.district === d), ps = r.participations.filter((x) => x.district === d);
    const sz = Object.fromEntries(SZK.map((k) => [k, 0])); fs.forEach((f) => sz[f.size || "tiada"]++);
    return { name: d, firms: fs.length, parts: ps.length, progs: new Set(ps.map((x) => x.program_id)).size, sz }; }).sort((a, b) => b.firms - a.firms) : [];
  view.innerHTML = `${pstrip({ crumb: trail, code: dist ? "DAERAH" : "NEGERI", title: dist ? `${esc(dist)}, ${esc(r.state_name)}` : `${esc(r.state_name)} (semua daerah)`,
      sub: `Program, firma dan penyertaan di ${dist ? "daerah" : "negeri"} ini. Tekan angka atau tab untuk butiran.`,
      figs: [[fmt(s.firms), "firma peserta", "key", null, { key, tab: "firma", label: "Senarai firma" }],
        [fmt(s.participations), "penyertaan program (satu firma boleh sertai lebih satu program)", "", null, { key, tab: "sertai", label: "Siapa sertai apa" }],
        [fmt(s.programs), `program · capaian KPI ${pct(s.avg_kpi)}`, "", s.avg_kpi != null ? { ring: Math.min(100, s.avg_kpi) } : null, { key, tab: "program", label: "Senarai program" }],
        [s.avg_prod_change == null ? "–" : (s.avg_prod_change > 0 ? "+" : "") + fmt(s.avg_prod_change, 1) + "%", `purata perubahan produktiviti · ${fmt(s.improved)} / ${fmt(s.measured)} firma meningkat`, s.avg_prod_change == null ? "" : s.avg_prod_change >= 0 ? "ok" : "bad"]],
      tabs: tb.html })}
    ${tpanel(key, "ringkas", tb.cur, `<div class="agrid"><section class="sec">${sizeBar(s.sizes, { act: "aszGo" })}
        <p class="note">Bumiputera: ${fmt(s.bumiputera)} firma. Tekan saiz untuk melihat senarai firma.</p></section>
      <section class="sec">${dist ? `<h2>Program utama di ${esc(dist)}</h2>
          ${r.programs.length ? `<ul class="feed">${r.programs.slice(0, 6).map((p) => `<li><a href="#/p/${p.id}"><b>${esc(p.code)}</b> ${esc(p.name)}</a><div class="note">${fmt(p.firms)} firma di sini · <span class="st ${PSTAT[p.status] || "none"}">${esc(p.status)}</span>${p.kpi_pct != null ? ` · KPI ${p.kpi_pct}%` : ""}</div></li>`).join("")}</ul>
            ${r.programs.length > 6 ? `<button class="lnk2" data-act="ptab" data-key="area" data-k="program">Semua ${r.programs.length} program →</button>` : ""}` : empty("layers", "Belum ada program di daerah ini")}
          <p><button class="btn sm" data-act="mapAt" data-s="${st}" data-d="${esc(dist)}">Lihat di peta</button></p>`
        : `<h2>Mengikut daerah</h2><div class="fitbox" data-min="260"><table class="tbl"><thead><tr><th>Daerah</th><th class="n">Firma</th><th class="n">Penyertaan</th><th class="n">Program</th><th>Saiz firma</th></tr></thead><tbody>
          ${byD.map((d) => `<tr><td><a href="#/kawasan/${st}/${encodeURIComponent(d.name)}"><b>${esc(d.name)}</b></a></td><td class="n">${d.firms ? `<a href="#/kawasan/${st}/${encodeURIComponent(d.name)}/firma">${fmt(d.firms)}</a>` : "0"}</td>
            <td class="n">${d.parts ? `<a href="#/kawasan/${st}/${encodeURIComponent(d.name)}/sertai">${fmt(d.parts)}</a>` : "0"}</td><td class="n">${d.progs ? `<a href="#/kawasan/${st}/${encodeURIComponent(d.name)}/program">${d.progs}</a>` : `<span class="st bad">0</span>`}</td><td style="min-width:140px">${sizeBar(d.sz, { compact: true })}</td></tr>`).join("")}</tbody></table></div>`}</section></div>`)}
    ${tpanel(key, "program", tb.cur, r.programs.length ? `<div class="fitbox"><table class="tbl"><thead><tr><th>Program</th><th>Status</th><th class="n">Firma di sini</th><th class="n">Capaian KPI</th><th>Saiz firma</th><th></th></tr></thead><tbody>
        ${r.programs.map((p) => `<tr><td><a href="#/p/${p.id}"><b>${esc(p.code)}</b> ${esc(p.name)}</a><div class="note">Sub-inisiatif <a href="#/s/${p.node_id}">${p.node_id}</a></div></td><td><span class="st ${PSTAT[p.status] || "none"}">${esc(p.status)}</span></td>
          <td class="n"><button class="lnk2" data-act="aProg" data-p="${p.id}" title="Lihat firma dalam program ini">${fmt(p.firms)}</button></td><td class="n">${pct(p.kpi_pct)}</td><td style="min-width:140px">${sizeBar(p.sizes, { compact: true })}</td>
          <td><button class="btn sm" data-act="aProg" data-p="${p.id}">Firma →</button></td></tr>`).join("")}</tbody></table></div>` : empty("layers", "Belum ada program"))}
    ${tpanel(key, "firma", tb.cur, `<form class="itools" data-input="aFilt" onsubmit="return false"><input type="search" name="q" value="${esc(AREA.q)}" placeholder="Cari nama firma atau SSM" aria-label="Cari firma">
        <div class="seg" role="group" aria-label="Saiz">${["", ...SZK].map((k) => `<button type="button" data-act="aSz" data-v="${k}" aria-pressed="${AREA.sz === k}">${k ? SZL[k] : "Semua saiz"}${k ? ` <small>${fmt(s.sizes[k] || 0)}</small>` : ""}</button>`).join("")}</div></form>
      <p class="fitcount" id="aFcount"></p><div class="fitbox" id="aFirm"></div>`)}
    ${tpanel(key, "sertai", tb.cur, `<form class="itools" data-input="aPf" onsubmit="return false"><select name="prog" aria-label="Program"><option value="">Semua program</option>${r.programs.map((p) => `<option value="${p.id}"${String(AREA.prog) === String(p.id) ? " selected" : ""}>${esc(p.code)} ${esc(p.name)}</option>`).join("")}</select></form>
      <p class="fitcount" id="aPcount"></p><div class="fitbox" id="aPart"></div>`)}`;
  const firmRows = () => {
    const q = AREA.q.toLowerCase(), list = r.firms.filter((f) => (!AREA.sz || (f.size || "tiada") === AREA.sz) && (!q || f.name.toLowerCase().includes(q) || f.ssm_no.includes(q)));
    document.getElementById("aFcount").textContent = `${fmt(list.length)} firma${AREA.sz ? " " + SZL[AREA.sz].toLowerCase() : ""}${q ? ` sepadan "${AREA.q}"` : ""}. Tekan nama firma untuk profil penuh.`;
    document.getElementById("aFirm").innerHTML = list.length ? `<table class="tbl"><thead><tr><th>Firma</th><th>Saiz</th>${dist ? "" : "<th>Daerah</th>"}<th>Program disertai</th><th class="n">Perubahan produktiviti</th></tr></thead><tbody>
      ${list.map((f) => `<tr><td><button type="button" class="lnk fbtn" data-act="aFirmDrw" data-f="${f.id}"><b>${esc(f.name)}</b></button>${f.bumiputera ? '<span class="pill">Bumiputera</span>' : ""}<div class="note">SSM ${esc(f.ssm_no)}${f.msic_section ? " · MSIC " + esc(f.msic_section) : ""}</div></td>
        <td class="nw">${esc(SZL[f.size || "tiada"])}</td>${dist ? "" : `<td class="nw">${f.district ? `<a href="#/kawasan/${st}/${encodeURIComponent(f.district)}">${esc(f.district)}</a>` : "–"}</td>`}
        <td><div class="pcodes">${f.programs.map((x) => `<a class="chp" href="#/p/${x.id}">${esc(x.code)}</a>`).join("")}</div></td><td class="n">${chgTxt(f.prod_change)}</td></tr>`).join("")}</tbody></table>` : empty("building", "Tiada firma sepadan");
    fitAll();
  };
  const partRows = () => {
    const list = r.participations.filter((x) => !AREA.prog || String(x.program_id) === String(AREA.prog));
    document.getElementById("aPcount").textContent = `${fmt(list.length)} penyertaan oleh ${fmt(new Set(list.map((x) => x.firm_id)).size)} firma.`;
    document.getElementById("aPart").innerHTML = list.length ? `<table class="tbl"><thead><tr><th>Firma</th><th>Saiz</th>${dist ? "" : "<th>Daerah</th>"}<th>Program</th><th>Status</th><th>Sertai</th><th class="n">Perubahan produktiviti</th></tr></thead><tbody>
      ${list.map((x) => `<tr><td><button type="button" class="lnk fbtn" data-act="aFirmDrw" data-f="${x.firm_id}"><b>${esc(x.firm_name)}</b></button></td><td class="nw">${esc(SZL[x.size || "tiada"])}</td>${dist ? "" : `<td class="nw">${esc(x.district || "–")}</td>`}
        <td><a href="#/p/${x.program_id}"><b>${esc(x.code)}</b></a> <span class="note">${esc(x.program_name)}</span></td><td>${esc(x.status)}</td><td class="nw">${x.joined_on ? dmy(x.joined_on) : "–"}</td><td class="n">${chgTxt(x.prod_change)}</td></tr>`).join("")}</tbody></table>` : empty("layers", "Tiada penyertaan");
    fitAll();
  };
  firmRows(); partRows();
  ACT.aFirmDrw = (b) => firmDrawer(Number(b.dataset.f), trail);
  ACT.aSz = (b) => { AREA.sz = b.dataset.v; view.querySelectorAll("[data-act=aSz]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === AREA.sz))); firmRows(); };
  ACT.aszGo = (b) => { AREA.sz = b.dataset.v; view.querySelectorAll("[data-act=aSz]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === AREA.sz))); firmRows(); showTab(key, "firma"); };
  ACT.aProg = (b) => { AREA.prog = b.dataset.p; const sel = view.querySelector("[data-input=aPf] select"); if (sel) sel.value = AREA.prog; partRows(); showTab(key, "sertai"); };
  let tm; INPUT.aFilt = (f) => { clearTimeout(tm); tm = setTimeout(() => { AREA.q = f.elements.q.value.trim(); firmRows(); }, 200); };
  INPUT.aPf = (f) => { AREA.prog = f.elements.prog.value; partRows(); };
}
GLOBAL.mapAt = (b) => { S.mst = b.dataset.s; S.mdist = b.dataset.d || null; if (location.hash === "#/peta") route(); else location.hash = "#/peta"; };

// ---------- peta liputan daerah (satu negeri satu peta) ----------
const MAP_ST = { PNG: "Pulau Pinang", KDH: "Kedah", PLS: "Perlis" };
const MAP_M = { kpi: ["Capaian KPI program", (d) => d.avg_kpi, (v) => (v == null ? "–" : v + "%")], firms: ["Firma peserta", (d) => d.firms, (v) => fmt(v)], programs: ["Program", (d) => d.programs.length, (v) => fmt(v)], prod: ["Purata perubahan produktiviti", (d) => d.avg_prod_change, (v) => (v == null ? "–" : (v > 0 ? "+" : "") + fmt(v, 1) + "%")] };
const MCACHE = new Map();
// Jalur capaian KPI yang sama untuk peta, legend, jadual dan kad: 2 tahap lemah (oren), 2 hampir sasaran (kelabu-biru cerah),
// 2 baik (biru). Jalur 70–79% dipecah dua kerana kebanyakan daerah berada di situ.
// Biru ↔ oren dipilih supaya mesra buta warna; tahap lemah turut ditanda "!" (bukan warna sahaja).
const KBANDS = [["< 50%", 50], ["50–69%", 70], ["70–74%", 75], ["75–79%", 80], ["80–99%", 100], ["≥ 100%", Infinity]];
const kband = (v) => (v == null ? -1 : KBANDS.findIndex(([, hi]) => v < hi));
const kmark = (v) => (v != null && kband(v) <= 1 ? `<span class="kwarn" title="Capaian KPI rendah" aria-label="rendah">!</span>` : "");
const kbar = (v) => (v == null ? `<span class="note">–</span>` : `<span class="kbar k${kband(v)}" title="${v}% daripada sasaran"><i style="width:${Math.min(v, 120) / 1.2}%"></i><u style="left:${100 / 1.2}%"></u></span><b class="kpct k${kband(v)}">${v}%</b>${kmark(v)}`);
// Peta negeri sentiasa muat dalam skrin tanpa skrol: ketinggian dihadkan kepada ruang dari atas peta hingga bawah skrin.
function fitMap() {
  const svg = document.querySelector("svg.map"); if (!svg) return;
  const top = svg.getBoundingClientRect().top + window.scrollY;
  // Halaman peta (ada senarai di bawah): peta memenuhi kotak di sebelah kiri panel, setinggi panel kanan (minimum 380px),
  // berskala sama (tiada herotan) dan tidak melepasi lajurnya. Halaman lain: muat dalam skrin seperti biasa.
  const side = svg.closest(".mapsec") && document.querySelector(".mapsec .dlist") && document.querySelector(".mapsec .mside");
  if (side) { svg.style.maxHeight = "none"; svg.style.height = Math.max(380, Math.min(side.getBoundingClientRect().height, window.innerHeight * 0.7)) + "px"; }
  else svg.style.maxHeight = Math.max(312, window.innerHeight - top - 16) + "px";
  // Label daerah kekal saiz boleh dibaca (lebih kurang 13px di skrin) walaupun peta dikecilkan.
  const vb = svg.viewBox.baseVal, box = svg.getBoundingClientRect();
  const k = Math.max(vb.width / box.width, vb.height / box.height);
  if (isFinite(k) && k > 0) svg.querySelectorAll("text").forEach((t) => t.setAttribute("font-size", ((box.width < 500 ? 10 : 13) * k).toFixed(2)));
}
let fitT; window.addEventListener("resize", () => { clearTimeout(fitT); fitT = setTimeout(fitMap, 120); });
async function loadMap(avail) {
  const box = document.getElementById("mapBox"); if (!box) return;
  const st = avail.includes(S.mst) ? S.mst : avail[0], metric = MAP_M[S.mmet] ? S.mmet : "kpi";
  let r = MCACHE.get(st);
  if (!r) { try { r = await api("GET", "/map/" + st); MCACHE.set(st, r); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; } }
  if (!document.getElementById("mapBox")) return;
  const [label, get, show] = MAP_M[metric];
  const vals = r.districts.map(get).filter((v) => v != null), max = Math.max(1, ...vals), min = Math.min(0, ...vals);
  // Kelas kuantil: daerah disusun dan dibahagi kepada 5 kumpulan, supaya perbezaan antara daerah kecil tetap kelihatan.
  const sorted = vals.filter((v) => metric === "prod" || v > 0).sort((p, q) => p - q);
  // Capaian KPI: warna prestasi tetap (merah < 50%, oren < 80%, hijau muda < 100%, hijau ≥ 100%). Metrik lain: 5 kumpulan ikut kedudukan.
  const isK = metric === "kpi", KB = KBANDS;
  const level = (v) => (isK ? (v == null ? -1 : KB.findIndex(([, hi]) => v < hi))
    : v == null || (metric !== "prod" && v <= 0) ? -1 : Math.min(4, Math.floor((sorted.indexOf(v) / Math.max(1, sorted.length)) * 5)));
  const cls = (lv) => (isK ? (lv < 0 ? "kx" : "k" + lv) : "l" + lv), dark = (lv) => (isK ? lv === 0 || lv === 5 : lv >= 3);
  const D = new Map(r.districts.map((d) => [d.name, d]));
  const wavg = (k) => { const xs = r.districts.filter((d) => d[k] != null && d.firms); const w = xs.reduce((a, d) => a + d.firms, 0); return w ? Math.round((xs.reduce((a, d) => a + d[k] * d.firms, 0) / w) * 10) / 10 : null; };
  const stK = wavg("avg_kpi"), stP = wavg("avg_prod_change");
  const cmp = (v, avg, u) => (v == null || avg == null ? "" : `<em class="cmp ${v >= avg ? "up" : "dn"}">${v >= avg ? "▲" : "▼"} purata ${MAP_ST[st]} ${fmt(Math.round(avg), 0)}${u === "%" ? "%" : "%"}</em>`);
  const sel = S.mdist && D.has(S.mdist) ? D.get(S.mdist) : null;
  const dh = sel ? `#/kawasan/${st}/${encodeURIComponent(sel.name)}` : "";
  const tot = r.districts.reduce((a, d) => a + d.firms, 0);
  const vb = r.geo.viewBox.split(" ").map(Number), fs = vb[2] / 48;
  const withP = r.districts.filter((d) => d.programs.length), noP = r.districts.filter((d) => !d.programs.length);
  const shared = (d) => { const ids = new Set(d.programs.map((p) => p.id)); const o = withP.filter((x) => x !== d && x.programs.some((p) => ids.has(p.id))).map((x) => x.name); return o.length ? o : null; };
  box.innerHTML = `<div class="tools" style="margin-top:0">
      <div class="tabs" role="tablist" style="margin:0">${avail.map((x) => `<button role="tab" data-act="mst" data-s="${x}" aria-selected="${x === st}">${MAP_ST[x]}</button>`).join("")}</div>
      <div class="seg mseg" role="group" aria-label="Tunjuk" style="margin-left:auto">${Object.entries(MAP_M).map(([k, x]) => `<button type="button" data-act="mmet" data-v="${k}" aria-pressed="${k === metric}">${{ kpi: "Capaian KPI", firms: "Firma", programs: "Program", prod: "Produktiviti" }[k]}</button>`).join("")}</div></div>
    ${r.totals ? `<div class="mtot"><b>${MAP_ST[st]}</b>
      <a href="#/kawasan/${st}/firma"><b>${fmt(r.totals.firms)}</b> firma peserta</a><a href="#/kawasan/${st}/sertai"><b>${fmt(r.totals.participations)}</b> penyertaan</a><a href="#/kawasan/${st}/program"><b>${fmt(r.totals.programs)}</b> program</a>
      <a class="btn sm pri" href="#/kawasan/${st}">Baca lanjut: ${MAP_ST[st]} →</a></div>` : ""}
    <div class="mapw"><div class="mapl">
      <svg class="map" viewBox="${r.geo.viewBox}" role="img" aria-label="Peta daerah ${MAP_ST[st]}: ${label} mengikut daerah">
        ${r.geo.districts.map((g) => { const d = D.get(g.name), lv = level(get(d));
          return `<path d="${g.d}" class="dz ${cls(lv)}${sel && sel.name === g.name ? " on" : ""}" data-act="mdist" data-d="${esc(g.name)}" tabindex="0" role="button" aria-label="${esc(g.name)}: ${show(get(d))}"><title>${esc(g.name)}: ${show(get(d))}</title></path>`; }).join("")}
        ${(() => { const g = sel && r.geo.districts.find((x) => x.name === sel.name); return g ? `<path d="${g.d}" class="dzsel halo" aria-hidden="true"/><path d="${g.d}" class="dzsel" aria-hidden="true"/>` : ""; })()}
        ${r.geo.districts.map((g) => { const d = D.get(g.name), lv = level(get(d));
          return `<text x="${g.cx}" y="${g.cy}" class="${dark(lv) ? "inv" : ""}" font-size="${fs}" text-anchor="middle"><tspan x="${g.cx}">${esc(g.name)}</tspan>${d && d.programs.length && get(d) != null ? `<tspan x="${g.cx}" dy="1.15em" class="v">${show(get(d))}${isK && lv >= 0 && lv <= 1 ? " !" : ""}</tspan>` : ""}</text>`; }).join("")}
      </svg><div class="mtip" id="mtip" hidden></div>
      ${sel && MAPX.cur && sel.programs.some((p) => p.id === MAPX.cur && p.can) ? `<section class="mapedit" id="mapEdit" aria-live="polite"><p class="note">Memuatkan…</p></section>` : ""}</div>
      <aside class="mside">${sel ? `<div class="mselh"><h3>${esc(sel.name)}</h3><a class="btn sm" href="${dh}">Baca lanjut →</a></div>
          <div class="figs mfigs" style="margin:8px 0"><a class="fg" href="${dh}/firma"><b>${fmt(sel.firms)}</b><span>firma peserta →</span></a><a class="fg" href="${dh}/sertai"><b>${fmt(sel.participations)}</b><span>penyertaan →</span></a>
          <a class="fg" href="${dh}/program"><b>${sel.programs.length}</b><span>program →</span></a><div class="fg fkey"><b>${MAP_M.kpi[2](sel.avg_kpi)}${kmark(sel.avg_kpi)}</b><span>capaian KPI program${cmp(sel.avg_kpi, stK, "%")}</span></div>
          <div class="fg"><b>${MAP_M.prod[2](sel.avg_prod_change)}</b><span>purata perubahan produktiviti (${sel.measured} diukur)${cmp(sel.avg_prod_change, stP, " mata")}</span></div></div>
          ${sel.programs.length ? ""
            : `<p class="note"><span class="st bad">Belum ada program di daerah ini.</span> Pertimbangkan untuk perancangan program seterusnya.</p>
              ${MAPX.canAdd.length ? `<p><a class="btn sm" href="#/program">+ Tambah program</a> <span class="note">Selepas itu, tambah firma dari ${esc(sel.name)} sebagai peserta.</span></p>` : ""}`}
          <button class="btn sm" data-act="mdist" data-d="">Tutup</button>`
        : `<p class="note">Tekan daerah untuk melihat program dan firma.</p>
          ${isK ? `<div class="leg kleg"><span>${label}</span>${KB.map(([t], i) => { const n = r.districts.filter((d) => level(get(d)) === i).length; return `<span class="lgi"><i class="k${i}"></i><small>${t} <b>· ${n}</b></small></span>`; }).join("")}<span class="lgi"><i class="kx"></i><small>tiada data <b>· ${r.districts.filter((d) => level(get(d)) < 0).length}</b></small></span></div>`
            : `<div class="leg"><span>${label}</span>${[0, 1, 2, 3, 4].map((i) => `<i class="l${i}"></i>`).join("")}<small>rendah → tinggi (5 kumpulan ikut kedudukan)</small></div>`}
`}
        <p class="note">${fmt(tot)} firma peserta di ${MAP_ST[st]}${r.unknown ? ` · <a href="#mapNoDist" data-act="ndGo">${r.unknown} penyertaan tanpa daerah</a>` : ""}. Sempadan: ${esc(r.geo.attribution)}.</p></aside>
    </div>
    <div class="mprof">${sel ? (sel.sizes ? sizeBar(sel.sizes, { act: "mSz", title: `Profil saiz firma, ${esc(sel.name)}` }) : "") : r.totals ? sizeBar(r.totals.sizes, { act: "mSzSt", title: `Profil saiz firma, ${MAP_ST[st]}` }) : ""}</div>
    ${sel ? (sel.programs.length ? `<section class="dlist" aria-label="Program di ${esc(sel.name)}"><div class="dlh"><h3>Program di ${esc(sel.name)} <span class="note">(${sel.programs.length})</span></h3>
        <button type="button" class="btn sm" data-act="mdist" data-d="">← Semua daerah</button></div>
      <div class="dscroll"><table class="tbl dptbl"><thead><tr><th>Program</th><th class="n">Firma di sini</th><th>Status</th><th>Capaian KPI</th><th></th></tr></thead><tbody>${sel.programs.map((x) => `<tr${MAPX.cur === x.id ? ' class="on"' : ""}><td><a href="#/p/${x.id}"><b>${esc(x.code)}</b></a><div class="t1 note" title="${esc(x.name)}">${esc(x.name)}</div></td>
          <td class="n">${fmt(x.n)}</td><td><span class="st ${PSTAT[x.status] || "none"}">${esc(x.status || "–")}</span></td>
          <td class="kcell">${kbar(x.kpi_pct)}</td>
          <td class="n act">${x.can ? `<button class="mpbtn" data-act="mpOpen" data-p="${x.id}" aria-pressed="${MAPX.cur === x.id}">${MAPX.cur === x.id ? "Sedang dikemas kini" : "Kemas kini"}</button>` : ""}<a class="btn sm" href="#/p/${x.id}">Buka →</a></td></tr>`).join("")}</tbody></table></div></section>` : "") : (() => {
      const lv = S.mlist === "p" ? "p" : "d", PM = new Map();
      for (const d of withP) for (const x of d.programs) { const o = PM.get(x.id) || { ...x, dists: [], n: 0 }; o.dists.push(d.name); o.n += x.n || 0; PM.set(x.id, o); }
      const progs = [...PM.values()].sort((a, b) => (b.kpi_pct ?? -1) - (a.kpi_pct ?? -1));
      const kc = (v) => (v == null ? "" : v < 50 ? "c0" : v < 80 ? "c1" : "c2");
      return `<section class="dlist" aria-label="Senarai di bawah peta"><div class="dlh"><div class="seg" role="group" aria-label="Paparan senarai"><button type="button" data-act="mlist" data-v="d" aria-pressed="${lv === "d"}">Ikut daerah (${withP.length})</button><button type="button" data-act="mlist" data-v="p" aria-pressed="${lv === "p"}">Ikut program (${progs.length})</button></div>
        <span class="note">${lv === "d" ? `Disusun ikut ${label.toLowerCase()} · tekan daerah untuk lihat program dan firma` : `Semua program di ${MAP_ST[st]} · tekan untuk buka program`}</span></div>
      <div class="dscroll">${lv === "p" ? `<table class="tbl dptbl"><thead><tr><th>Program</th><th>Daerah</th><th class="n">Firma</th><th>Status</th><th>Capaian KPI</th></tr></thead><tbody>${progs.map((x) => `<tr><td><a href="#/p/${x.id}"><b>${esc(x.code)}</b></a><div class="t1 note" title="${esc(x.name)}">${esc(x.name)}</div></td>
          <td class="dd" title="${esc(x.dists.join(", "))}">${x.dists.length > 2 ? `${esc(x.dists.slice(0, 2).join(", "))} <span class="note">+${x.dists.length - 2}</span>` : esc(x.dists.join(", "))}</td><td class="n">${fmt(x.n)}</td>
          <td><span class="st ${PSTAT[x.status] || "none"}">${esc(x.status || "–")}</span></td><td class="kcell">${kbar(x.kpi_pct)}</td></tr>`).join("")}</tbody></table>` : `
      <ul class="dgrid">${withP.sort((a, b) => (get(b) ?? -1e9) - (get(a) ?? -1e9)).map((d, i) => `<li class="${isK ? "kb" + level(get(d)) : ""}"><button class="dtile" data-act="mdist" data-d="${esc(d.name)}"><span class="dr">${i + 1}</span><span class="dn"><b>${esc(d.name)}</b><small>${d.programs.length} program · ${fmt(d.firms)} firma${shared(d) ? ` · <span title="Program yang sama turut meliputi: ${esc(shared(d).join(", "))}">dikongsi dengan ${shared(d).length} daerah</span>` : ""}</small></span><span class="dval">${isK ? kbar(get(d)) : show(get(d))}</span></button></li>`).join("")}</ul>
      ${noP.length ? `<details class="nodist"><summary>${noP.length} daerah tiada program</summary><p>${noP.map((d) => `<button class="lnk2" data-act="mdist" data-d="${esc(d.name)}">${esc(d.name)}</button>`).join(" · ")}</p></details>` : ""}
      ${isK && withP.some((d) => shared(d)) ? `<p class="note mshare">Satu program boleh meliputi beberapa daerah. Capaian KPI program dikira bagi program, jadi daerah yang berkongsi program yang sama menunjukkan nilai yang sama.</p>` : ""}`}</div></section>`;
    })()}
    ${r.unknown ? `<details class="ndd" id="mapNoDist"${S.ndOpen ? " open" : ""}><summary><b>${r.unknown} penyertaan tanpa daerah di ${MAP_ST[st]}</b> <span class="note">tidak dikira dalam peta. Tekan untuk tetapkan daerah.</span></summary><div id="ndBox"><p class="note">Memuatkan…</p></div></details>` : ""}`;
  fitMap();
  mapTip(D);
  const nd = document.getElementById("mapNoDist");
  const ndLoad = async () => {
    const b = document.getElementById("ndBox"); if (!b || b.dataset.done) return; b.dataset.done = "1";
    try { const [inc] = await Promise.all([api("GET", "/firms/incomplete"), ref()]);
      b.innerHTML = noDistrictBox(inc.rows, { state: st, empty: `${empty("building", "Tiada firma tanpa daerah yang boleh anda kemas kini", "Hubungi PM/APM program atau Sekretariat.")}` }); }
    catch (e) { b.innerHTML = `<p class="note">${esc(e.message)}</p>`; }
  };
  if (nd) { nd.addEventListener("toggle", () => { S.ndOpen = nd.open; if (nd.open) ndLoad(); }); if (nd.open) ndLoad(); }
  ACT.ndGo = () => { const d = document.getElementById("mapNoDist"); if (d) { d.open = true; d.scrollIntoView({ behavior: "smooth", block: "start" }); } };
  ACT.mst = (b) => { S.mst = b.dataset.s; S.mdist = null; MAPX.cur = null; loadMap(avail); };
  ACT.mlist = (b) => { S.mlist = b.dataset.v; loadMap(avail); };
  ACT.mdist = (b) => { const d = b.dataset.d || null; if (d !== S.mdist) MAPX.cur = null; S.mdist = d; loadMap(avail); };
  ACT.mmet = (b) => { S.mmet = b.dataset.v; loadMap(avail); };
  ACT.mSz = (b) => { TABS.areaId = null; location.hash = `#/kawasan/${st}/${encodeURIComponent(S.mdist)}/firma`; AREA_SZ_NEXT = b.dataset.v; };
  ACT.mSzSt = (b) => { TABS.areaId = null; location.hash = `#/kawasan/${st}/firma`; AREA_SZ_NEXT = b.dataset.v; };

  // Kemas kini dari peta: guna API yang sama dengan halaman program, jadi kebenaran disemak di pelayan.
  if (!sel) return;
  const refresh = async () => { MCACHE.delete(st); await loadMap(avail); };
  const el = document.getElementById("mapEdit");
  if (el) {
    try { const d = await api("GET", "/program/" + MAPX.cur); MAPX.data.set(MAPX.cur, d); if (el.isConnected) el.innerHTML = mapProgBox(d, sel.name); }
    catch (e) { el.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  ACT.mpOpen = async (b) => { const pid = Number(b.dataset.p); MAPX.cur = MAPX.cur === pid ? null : pid; await loadMap(avail);
    const e = document.getElementById("mapEdit"); if (e) e.scrollIntoView({ behavior: "smooth", block: "start" }); };
  ACT.mpClose = () => { MAPX.cur = null; loadMap(avail); };
  ACT.mpStatus = (f, btn) => busy(btn, async () => { await api("PUT", `/program/${f.dataset.p}`, { only_status: 1, status: f.elements.status.value }); toast("Status program disimpan."); await refresh(); });
  ACT.mpKpi = (f, btn) => busy(btn, async () => { await api("PUT", `/pkpi/${f.dataset.k}`, { only_actual: 1, actual: f.elements.actual.value }); toast("Capaian KPI disimpan."); await refresh(); });
  ACT.mpPart = (f, btn) => busy(btn, async () => { await api("PUT", `/participant/${f.dataset.x}`, formObj(f)); toast("Data firma disimpan."); await refresh(); });
  ACT.mpEditPart = (b) => {
    const row = document.getElementById("mpe" + b.dataset.x); if (!row) return;
    if (!row.dataset.done) { const d = MAPX.data.get(Number(b.dataset.p)); const x = d && d.participants.find((y) => y.id === Number(b.dataset.x)); if (!x) return; row.innerHTML = partForm(x, "mpPart", `data-x="${x.id}"`); row.dataset.done = "1"; }
    row.hidden = !row.hidden; b.textContent = row.hidden ? "Ubah" : "Tutup";
  };
}
const MAPX = { cur: null, data: new Map(), canAdd: [] };
// Kad ringkas ketika tetikus di atas daerah: capaian KPI, firma, program dan produktiviti.
function mapTip(D) {
  const svg = document.querySelector("svg.map"), tip = document.getElementById("mtip"); if (!svg || !tip) return;
  const wrap = svg.parentElement;
  svg.addEventListener("pointermove", (e) => {
    const g = e.target.closest?.(".dz"); if (!g || e.pointerType === "touch") { tip.hidden = true; return; }
    const d = D.get(g.dataset.d); if (!d) { tip.hidden = true; return; }
    if (tip.dataset.d !== d.name) {
      tip.dataset.d = d.name;
      tip.innerHTML = `<b>${esc(d.name)}</b><dl><dt>Capaian KPI program</dt><dd><span class="tipk k${kband(d.avg_kpi)}"></span>${MAP_M.kpi[2](d.avg_kpi)}${d.avg_kpi != null ? ` <small>(${(KBANDS[kband(d.avg_kpi)] || [""])[0]})</small>` : ""}${kmark(d.avg_kpi)}</dd><dt>Firma peserta</dt><dd>${fmt(d.firms)}</dd><dt>Penyertaan</dt><dd>${fmt(d.participations)}</dd>
        <dt>Program</dt><dd>${d.programs.length}</dd><dt>Perubahan produktiviti</dt><dd>${MAP_M.prod[2](d.avg_prod_change)}</dd></dl><small>Tekan untuk butiran</small>`;
    }
    const r = wrap.getBoundingClientRect(); tip.hidden = false;
    const x = e.clientX - r.left + 16, y = e.clientY - r.top + 16;
    tip.style.left = Math.min(x, r.width - tip.offsetWidth - 8) + "px"; tip.style.top = Math.min(y, r.height - tip.offsetHeight - 8) + "px";
  });
  svg.addEventListener("pointerleave", () => { tip.hidden = true; tip.dataset.d = ""; });
}
// Kotak kemas kini satu program bagi daerah yang dipilih: status, capaian KPI program, dan firma di daerah itu.
function mapProgBox(d, dist) {
  const p = d.program;
  const here = d.participants.filter((x) => x.district === dist && x.status !== "tarik diri").sort((a, b) => b.gaps.length - a.gaps.length || a.firm_name.localeCompare(b.firm_name));
  const gaps = here.filter((x) => x.gaps.length).length;
  return `<div class="meh"><div><span class="note">Kemas kini program · ${esc(dist)}</span><h3><b>${esc(p.code)}</b> ${esc(p.name)}</h3></div><button class="btn sm" data-act="mpClose">Tutup</button></div>
    <div class="mecols"><div><h4>Status program</h4>
    <form class="fm inl mpf" data-form="mpStatus" data-p="${p.id}"><select name="status" aria-label="Status program">${opts(REFD.programStatus, p.status)}</select><button class="btn sm pri" type="submit">Simpan</button></form>
    <p class="note">Tempoh ${p.start_date ? dmy(p.start_date) : "–"} hingga ${p.end_date ? dmy(p.end_date) : "–"} · ${fmt(d.summary.firms)} firma keseluruhan</p></div>
    <div><h4>Capaian KPI program</h4>
    ${d.kpis.length ? d.kpis.map((k) => `<form class="fm inl mpf" data-form="mpKpi" data-k="${k.id}"><label>${esc(k.name)}<small>sasaran ${fmt(k.target, 2)} ${esc(k.unit || "")} · ${dmy(k.due)}</small></label>
        <input name="actual" type="number" step="any" value="${k.actual ?? ""}" placeholder="capaian" aria-label="Capaian ${esc(k.name)}"><button class="btn sm pri" type="submit">Simpan</button></form>`).join("")
      : `<p class="note"><span class="st bad">Belum ada KPI.</span> <a href="#/p/${p.id}">Tambah KPI di halaman program</a></p>`}</div></div>
    <h4>Firma di ${esc(dist)} (${here.length})${gaps ? ` · <span class="st bad">${gaps} data belum lengkap</span>` : ""}</h4>
    <ul class="mfirm">${here.map((x) => `<li><div class="mfh"><div><b>${esc(x.firm_name)}</b><div class="note">${esc(x.status)} · produktiviti ${chg(x.prod_change)}</div>
        ${x.gaps.length ? `<div class="gap">Belum lengkap: ${esc(x.gaps.join(", "))}</div>` : ""}</div>
        <button class="btn sm" data-act="mpEditPart" data-p="${p.id}" data-x="${x.id}">Ubah</button></div><div id="mpe${x.id}" class="mpe" hidden></div></li>`).join("")}</ul>
    <p class="note"><a href="#/p/${p.id}">Tambah firma peserta atau ubah butiran penuh di halaman program →</a></p>`;
}

// Tab di atas halaman Pelantikan dan Pengguna (satu menu: "Pelantikan & pengguna")
function admTabs(cur) {
  const t = [["/admin/lantik", "Pelantikan PM dan APM"], ...(ME.user.national ? [["/admin/pengguna", "Pengguna"]] : [])];
  return t.length > 1 ? `<nav class="ptabs" aria-label="Pelantikan dan pengguna">${t.map(([p, x]) => `<a href="#${p}"${p === cur ? ' aria-current="page"' : ""}>${x}</a>`).join("")}</nav>` : "";
}

// ---------- log audit ----------
async function auditPage() {
  const A = (S.au ||= { q: "", action: "", from: "", to: "", page: 0 });
  const qs = new URLSearchParams(Object.entries(A).filter(([, v]) => v !== "" && v != null));
  const r = await api("GET", "/audit?" + qs);
  // Butiran audit: nilai lama (dipotong) → nilai baharu bagi setiap medan yang berubah.
  const AL = { firm: "firma", kpi: "KPI", program: "program", name: "nama", unit: "unit", type: "jenis", kind: "kategori", direction: "arah", baseline: "nilai asas", baseline_year: "tahun asas", source: "sumber", due: "tarikh", status: "status", code: "kod",
    agency_code: "agensi", state: "negeri", delivery: "kaedah", description: "penerangan", start_date: "tarikh mula", end_date: "tarikh tamat", budget_rm: "bajet (RM)", target_firms: "sasaran firma",
    joined_on: "tarikh sertai", base_year: "tahun asas", base_sales_rm: "jualan asas (RM)", base_value_added_rm: "nilai ditambah asas (RM)", base_employees: "pekerja asas", post_year: "tahun selepas",
    post_sales_rm: "jualan selepas (RM)", post_value_added_rm: "nilai ditambah selepas (RM)", post_employees: "pekerja selepas", note: "nota", target: "sasaran", measure: "cara ukur", link_kpi_id: "KPI dipautkan",
    ssm_no: "SSM", district: "daerah", msic_section: "seksyen MSIC", msic_code: "kod MSIC", sector_group: "sektor", size: "saiz", employees: "pekerja", annual_sales_rm: "jualan tahunan (RM)", bumiputera: "bumiputera" };
  const av = (v) => (v == null || v === "" ? "–" : typeof v === "number" ? fmt(v, 2) : esc(String(v).length > 60 ? String(v).slice(0, 57) + "…" : String(v)));
  const ft = (a, b) => `<s class="aold">${av(a)}</s> → <b>${av(b)}</b>`;
  const det = (x) => {
    if (!x.detail) return "";
    let d; try { d = JSON.parse(x.detail); } catch { return esc(x.detail); }
    if (!d || typeof d !== "object") return esc(String(d));
    if (d.y && d.m) return `${ME.months[d.m - 1]} ${d.y}: ${d.from != null ? ft(d.from, d.v ?? "dipadam") : `<b>${av(d.v)}</b>`}`;
    const { chg, from, to, pid, ...rest } = d;
    const out = Object.entries(rest).filter(([, v]) => v != null && v !== "").map(([k, v]) => `${esc(AL[k] || k)}: ${typeof v === "object" ? esc(JSON.stringify(v)) : esc(String(v))}`);
    if (from !== undefined || to !== undefined) out.push(ft(from, to));
    if (chg) out.push(...Object.entries(chg).map(([k, [a, b]]) => `${esc(AL[k] || k)}: ${ft(a, b)}`));
    return out.join("<br>");
  };
  const target = (x) => x.kpi ? `<a href="#/s/${x.kpi.node_id}">${esc(x.kpi.node_id)}</a> · ${esc(x.kpi.name)}` : x.entity === "node" ? `<a href="#/s/${esc(x.entity_id)}">${esc(x.entity_id)}</a>` : `${esc(x.entity || "")} ${esc(x.entity_id || "")}`;
  const pages = Math.ceil(r.total / r.size);
  view.innerHTML = `<h1>Log audit</h1>
    <p class="lead">Rekod setiap perubahan dalam sistem: siapa, apa dan bila. Rekod tidak boleh diubah atau dipadam.</p>
    <form class="fm filt" data-form="auq">
      <div style="flex:2"><label>Cari</label><input name="q" value="${esc(A.q)}" placeholder="nama, e-mel, kod sub-inisiatif atau program"></div>
      <div><label>Tindakan</label><select name="action">${opts(r.actions, A.action, (a) => `${a.action} (${a.n})`, (a) => a.action, "Semua")}</select></div>
      <div><label>Dari</label><input type="date" name="from" value="${esc(A.from)}"></div>
      <div><label>Hingga</label><input type="date" name="to" value="${esc(A.to)}"></div>
      <div style="flex:0"><button class="btn pri" type="submit">Tapis</button></div></form>
    <p class="note">${fmt(r.total)} rekod${pages > 1 ? ` · halaman ${r.page + 1} daripada ${pages}` : ""}</p>
    ${r.rows.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Masa</th><th>Pengguna</th><th>Tindakan</th><th>Item</th><th>Butiran</th></tr></thead><tbody>
      ${r.rows.map((x) => `<tr><td style="white-space:nowrap">${dmyt(x.at)}</td><td>${esc(x.name || "Sistem")}<div class="note">${esc(x.email || "")}</div></td><td><b>${esc(x.action)}</b></td><td>${target(x)}</td><td class="note">${det(x)}</td></tr>`).join("")}
    </tbody></table></div>` : `${empty("list", "Tiada rekod")}`}
    ${pages > 1 ? `<div class="tools">${r.page > 0 ? `<button class="btn sm" data-act="aupg" data-p="${r.page - 1}">‹ Sebelum</button>` : ""}${r.page + 1 < pages ? `<button class="btn sm" data-act="aupg" data-p="${r.page + 1}">Seterusnya ›</button>` : ""}</div>` : ""}`;
  ACT.auq = (f) => { Object.assign(A, formObj(f), { page: 0 }); auditPage(); };
  ACT.aupg = (b) => { A.page = Number(b.dataset.p); auditPage().then(() => window.scrollTo(0, 0)); };
}

function firmForm(f, R, form, extra, admin) {
  f = f || {};
  const dist = R.districts.filter((x) => x.state === (f.state || "PNG"));
  return `<form class="fm" data-form="${form}" data-input="firmState" ${extra || ""}><div class="g2">
    <div><label>Nombor SSM (12 digit)</label><input name="ssm_no" required pattern="[0-9]{12}" inputmode="numeric" value="${esc(f.ssm_no || "")}" placeholder="201901012345"></div>
    <div><label>Nama berdaftar</label><input name="name" required value="${esc(f.name || "")}"></div>
    <div><label>Negeri</label><select name="state">${opts(R.states, f.state || "PNG", (x) => x.name, (x) => x.code)}</select></div>
    <div><label>Daerah</label>${dist.length ? `<select name="district">${opts(dist.map((x) => x.name), f.district, undefined, undefined, "—")}</select>` : `<input name="district" value="${esc(f.district || "")}">`}</div>
    <div><label>Sektor (untuk definisi PKS)</label><select name="sector_group">${opts([["perkhidmatan", "Perkhidmatan dan lain-lain"], ["pembuatan", "Pembuatan"]], f.sector_group, (x) => x[1], (x) => x[0])}</select></div>
    <div><label>Seksyen MSIC 2008</label><select name="msic_section">${opts(R.msic, f.msic_section, (x) => x.code + " · " + x.name, (x) => x.code, "—")}</select></div>
    <div><label>Kod MSIC (5 digit)</label><input name="msic_code" pattern="[0-9]{5}" value="${esc(f.msic_code || "")}"></div>
    <div><label>Pekerja sepenuh masa</label><input name="employees" type="number" min="0" step="1" value="${f.employees ?? ""}"></div>
    <div><label>Jualan tahunan (RM)</label><input name="annual_sales_rm" type="number" min="0" step="any" value="${f.annual_sales_rm ?? ""}"></div>
    ${admin ? `<div><label>Nama pegawai hubungan</label><input name="contact_name" value="${esc(f.contact_name || "")}"></div>
    <div><label>E-mel hubungan</label><input name="contact_email" type="email" value="${esc(f.contact_email || "")}"></div>` : ""}</div>
    <label><input type="checkbox" name="bumiputera" value="1" ${f.bumiputera ? "checked" : ""}> Syarikat Bumiputera</label>
    <p class="note">Saiz (mikro, kecil, sederhana, besar) dikira automatik ikut definisi PKS SME Corp: jualan atau pekerja, yang mana lebih kecil.${admin ? "" : " Butiran hubungan direkod oleh Sekretariat sahaja (PDPA)."}</p>
    <div class="tools"><button class="btn pri" type="submit">${f.id ? "Simpan firma" : "Daftar firma"}</button></div></form>`;
}

// Panel sisi generik (borang ubah dll.): guna bekas yang sama dengan profil firma.
function sidePanel(label, html) {
  let d = document.getElementById("drw");
  if (!d) { d = document.createElement("div"); d.id = "drw"; document.body.appendChild(d); }
  d.className = "drw on wide"; d.innerHTML = `<div class="drw-bg" data-act="drwX"></div><aside class="drw-p" role="dialog" aria-modal="true" aria-label="${esc(label)}"><button class="drw-x" type="button" data-act="drwX" aria-label="Tutup">×</button>${html}</aside>`;
  const close = () => { d.className = "drw"; document.removeEventListener("keydown", esc1); };
  const esc1 = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc1);
  GLOBAL.drwX = close;
  setTimeout(() => d.querySelector(".drw-p input:not([type=hidden]), .drw-p select")?.focus(), 300);
  return { el: d.querySelector(".drw-p"), close };
}

// Panel profil firma di sisi: maklumat firma, semua program disertai, data sebelum/selepas.
async function firmDrawer(id, trail = "") {
  let d = document.getElementById("drw");
  if (!d) { d = document.createElement("div"); d.id = "drw"; document.body.appendChild(d); }
  d.className = "drw on"; d.innerHTML = `<div class="drw-bg" data-act="drwX"></div><aside class="drw-p" role="dialog" aria-modal="true" aria-label="Profil firma"><button class="drw-x" type="button" data-act="drwX" aria-label="Tutup">×</button><p class="note">Memuatkan…</p></aside>`;
  const close = () => { d.className = "drw"; document.removeEventListener("keydown", esc1); };
  const esc1 = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc1);
  GLOBAL.drwX = close;
  try {
    const x = await api("GET", "/firm/" + id), f = x.firm, P = x.participations;
    const rm = (v) => (v == null ? "–" : rmFmt(v)), vpe = (va, e) => (va != null && e > 0 ? rmFmt(Math.round(va / e)) : "–");
    const pc = P.filter((p) => p.prod_change != null);
    d.querySelector(".drw-p").innerHTML = `<button class="drw-x" type="button" data-act="drwX" aria-label="Tutup">×</button>
      ${trail ? `<div class="crumb drw-tr">${trail.replace(/<a /g, '<a data-act="drwGo" ')} › ${esc(f.name)}</div>` : ""}
      <p class="pcode">SSM ${esc(f.ssm_no)}</p><h2>${esc(f.name)}</h2>${f.bumiputera ? '<span class="pill">Bumiputera</span>' : ""}
      <div class="drw-k"><div><span>Lokasi</span><b>${esc([f.district, f.state].filter(Boolean).join(", ") || "–")}</b></div><div><span>MSIC</span><b>${esc(f.msic_section || "–")}${f.msic_code ? " " + esc(f.msic_code) : ""}</b></div>
        <div><span>Saiz</span><b>${esc(SIZE[f.size] || "–")}</b></div><div><span>Pekerja</span><b>${fmt(f.employees)}</b></div><div><span>Jualan tahunan</span><b>${rm(f.annual_sales_rm)}</b></div>
        <div><span>Perubahan produktiviti</span><b class="${pc.length ? (pc[0].prod_change >= 0 ? "up" : "dn") : ""}">${pc.length ? pc.map((p) => (p.prod_change > 0 ? "+" : "") + fmt(p.prod_change, 1) + "%").join(" · ") : "belum diukur"}</b></div></div>
      <h3>Program disertai (${P.length})</h3>
      ${P.length ? P.map((p) => `<div class="drw-pg"><div class="h"><a href="#/p/${p.program_id}" data-act="drwGo"><b>${esc(p.code)}</b></a> <span class="note">${esc(p.program_name || "")}</span></div>
        <div class="note">Sertai ${p.joined_on ? dmy(p.joined_on) : "–"}</div>
        <table class="tbl mini"><thead><tr><th></th><th class="n">Sebelum</th><th class="n">Selepas</th></tr></thead><tbody>
          <tr><td>Jualan</td><td class="n">${rm(p.base_sales_rm)}</td><td class="n">${rm(p.post_sales_rm)}</td></tr>
          <tr><td>Nilai ditambah</td><td class="n">${rm(p.base_value_added_rm)}</td><td class="n">${rm(p.post_value_added_rm)}</td></tr>
          <tr><td>Pekerja</td><td class="n">${fmt(p.base_employees)}</td><td class="n">${fmt(p.post_employees)}</td></tr>
          <tr><td>Nilai ditambah / pekerja</td><td class="n">${vpe(p.base_value_added_rm, p.base_employees)}</td><td class="n">${vpe(p.post_value_added_rm, p.post_employees)}</td></tr></tbody></table>
        ${p.prod_change != null ? `<p class="chg ${p.prod_change >= 0 ? "up" : "dn"}">${p.prod_change > 0 ? "▲ +" : "▼ "}${fmt(p.prod_change, 1)}% produktiviti buruh</p>` : `<p class="note">Data selepas program belum diisi.</p>`}</div>`).join("") : empty("layers", "Belum menyertai program")}`;
    GLOBAL.drwGo = (a) => { close(); if (a.dataset.s) GLOBAL.mapAt(a); else location.hash = a.getAttribute("href"); };
  } catch (e) { d.querySelector(".drw-p").innerHTML = `<button class="drw-x" type="button" data-act="drwX" aria-label="Tutup">×</button><div class="err">${esc(e.message)}</div>`; }
}
async function firmsPage() {
  const R = await ref();
  const admin = ME.user.is_admin;
  const qs = new URLSearchParams(); if (S.fq) qs.set("q", S.fq); if (S.fst) qs.set("state", S.fst); if (S.fsz) qs.set("size", S.fsz);
  const [r, inc] = await Promise.all([api("GET", "/firms?" + qs), api("GET", "/firms/incomplete")]);
  const ft = ["senarai", "inc"].includes(TABS.firma) ? TABS.firma : "senarai"; TABS.firma = ft;
  const pcs = r.firms.filter((f) => f.prod_change != null), pavg = pcs.length ? Math.round((pcs.reduce((a, f) => a + f.prod_change, 0) / pcs.length) * 10) / 10 : null;
  const frow = (f) => `<tr><td class="fnm"><button type="button" class="lnk fbtn" data-act="firmDrw" data-f="${f.id}" title="Buka profil firma"><b>${esc(f.name)}</b></button>${f.bumiputera ? '<span class="pill">Bumiputera</span>' : ""}<div class="note">SSM ${esc(f.ssm_no)}</div></td>
        <td class="nw">${esc(f.state || "")} ${esc(f.district || "")}</td><td class="nw">${esc(f.msic_section || "–")}${f.msic_code ? " " + esc(f.msic_code) : ""}</td><td class="nw">${esc(SIZE[f.size] || "–")}</td>
        <td class="n">${fmt(f.employees)}</td><td class="n nw">${rmFmt(f.annual_sales_rm)}</td>
        <td class="n">${f.prod_change == null ? `<span class="mute">–</span>` : `<b class="${f.prod_change >= 0 ? "up" : "dn"}">${f.prod_change > 0 ? "+" : ""}${fmt(f.prod_change, 1)}%</b>`}</td>
        <td><div class="pcodes">${(f.prog_codes || []).map((x) => `<a class="chp" href="#/p/${x.id}">${esc(x.code)}</a>`).join("")}${(f.programs || 0) > (f.prog_codes || []).length ? `<span class="chp" title="Program di luar skop anda">${(f.prog_codes || []).length ? "+" : ""}${f.programs - (f.prog_codes || []).length} ${(f.prog_codes || []).length ? "lain" : "program lain"}</span>` : (f.prog_codes || []).length ? "" : `<span class="mute">–</span>`}</div></td>
        <td>${admin || f.created_by === ME.user.id ? `<button class="btn sm" data-act="editFirm" data-f="${f.id}">Ubah</button>` : ""}</td></tr>
        <tr class="edit" id="fe${f.id}" hidden><td colspan="9"></td></tr>`;
  view.innerHTML = `${pstrip({ title: "Firma peserta", sub: "Firma penerima manfaat program. Satu firma satu nombor SSM.",
      figs: [[fmt(r.total), "firma berdaftar", "key"], [fmt(inc.total), "penyertaan data belum lengkap", inc.total ? "bad" : "ok"],
        [fmt(r.bumi ?? 0), "firma Bumiputera berdaftar"], [pavg == null ? "–" : (pavg > 0 ? "+" : "") + fmt(pavg, 1) + "%", `purata perubahan produktiviti · ${fmt(pcs.length)} firma diukur`, pavg == null ? "" : pavg >= 0 ? "ok" : "bad"]],
      tabs: progTabs("/firma") })}
    <form class="itools" data-input="fsearch" onsubmit="return false">
      <div class="seg" role="group" aria-label="Paparan"><button type="button" data-act="ftab" data-v="senarai" aria-pressed="${ft === "senarai"}">Senarai</button><button type="button" data-act="ftab" data-v="inc" aria-pressed="${ft === "inc"}">Data belum lengkap${inc.total ? ` <span class="cnt">${inc.total}</span>` : ""}</button></div>
      ${ft === "senarai" ? `<input type="search" name="q" value="${esc(S.fq || "")}" placeholder="Cari nama firma atau nombor SSM" aria-label="Cari nama atau SSM">
      <select name="state" aria-label="Negeri">${opts(R.states, S.fst, (x) => x.name, (x) => x.code, "Semua negeri")}</select>
      <select name="size" aria-label="Saiz firma"><option value="">Semua saiz</option>${SZK.map((k) => `<option value="${k}"${S.fsz === k ? " selected" : ""}>${SZL[k]}</option>`).join("")}</select>` : `<span style="flex:1"></span>`}
      <button type="button" class="btn pri addbtn" data-act="newFirmT" aria-expanded="${!!S.fnew}">+ Daftar firma baharu</button></form>
    <div class="newbox" id="newFirm"${S.fnew ? "" : " hidden"}>${firmForm(null, R, "addFirm", "", admin)}</div>
    ${ft === "senarai" ? `<p class="fitcount" id="fcount">${fmt(r.firms.length)} firma dipaparkan${(r.matched ?? r.total) > r.firms.length ? ` daripada ${fmt(r.matched ?? r.total)} · skrol untuk muat lagi` : ""}</p>
    ${r.firms.length ? `<div class="fitbox" id="fbox"><table class="tbl ftbl"><thead><tr><th>Firma</th><th>Lokasi</th><th>MSIC</th><th>Saiz</th><th class="n">Pekerja</th><th class="n">Jualan</th><th class="n">Produktiviti</th><th>Program</th><th></th></tr></thead><tbody id="fbody">
      ${r.firms.map(frow).join("")}</tbody></table>${(r.matched ?? r.total) > r.firms.length ? `<p class="note more-s" id="fmore">Memuatkan lagi…</p>` : ""}</div>` : `${empty("building", "Tiada firma sepadan", "Cuba nama lain, atau daftar firma baharu.")}`}`
    : inc.total ? `<p class="note">Perubahan produktiviti tidak dapat dikira tanpa data ini. Tekan kod program untuk melengkapkan data.</p>
      <div class="fitbox"><table class="tbl"><thead><tr><th>Program</th><th>Firma</th><th>Belum lengkap</th><th>Status</th></tr></thead><tbody>
      ${inc.rows.map((x) => `<tr><td><a href="#/p/${x.program_id}">${esc(x.code)}</a></td><td><b>${esc(x.firm_name)}</b><div class="note">SSM ${esc(x.ssm_no)}</div></td><td class="st bad">${esc(x.gaps.join(", "))}</td><td>${esc(x.status)}</td></tr>`).join("")}
      </tbody></table></div>` : `<p class="okbox">Semua data firma peserta lengkap.</p>`}`;
  ACT.ftab = (b) => { TABS.firma = b.dataset.v; firmsPage(); };
  ACT.newFirmT = (b) => { S.fnew = !S.fnew; document.getElementById("newFirm").hidden = !S.fnew; b.setAttribute("aria-expanded", String(S.fnew)); fitAll(); };
  let ftm;
  INPUT.fsearch = (f, e) => { if (!f.elements.q) return; clearTimeout(ftm); ftm = setTimeout(async () => { S.fq = f.elements.q.value.trim(); S.fst = f.elements.state.value; S.fsz = f.elements.size.value; const foc = e && e.target && e.target.name === "q"; await firmsPage(); if (foc) { const q = document.querySelector('.itools [name="q"]'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, e && e.target && e.target.name === "q" ? 300 : 0); };
  // Muat lagi bila skrol hampir ke bawah kotak jadual.
  const more = document.getElementById("fmore");
  if (more) {
    let loaded = r.firms.length, busyL = false;
    const io = new IntersectionObserver(async (en) => {
      if (!en[0].isIntersecting || busyL) return; busyL = true;
      const q2 = new URLSearchParams(qs); q2.set("off", loaded);
      const x = await api("GET", "/firms?" + q2).catch(() => null); busyL = false;
      if (!x || !document.body.contains(more)) return;
      for (const f of x.firms) byId.set(f.id, f);
      document.getElementById("fbody").insertAdjacentHTML("beforeend", x.firms.map(frow).join("")); loaded += x.firms.length;
      document.getElementById("fcount").textContent = `${fmt(loaded)} firma dipaparkan${(x.matched ?? x.total) > loaded ? ` daripada ${fmt(x.matched ?? x.total)}` : ""}`;
      if (!x.firms.length || loaded >= (x.matched ?? x.total)) { io.disconnect(); more.remove(); }
    }, { root: document.getElementById("fbox"), rootMargin: "200px" });
    io.observe(more);
  }
  ACT.firmDrw = (b) => firmDrawer(Number(b.dataset.f));
  var byId = new Map(r.firms.map((f) => [f.id, f]));
  ACT.editFirm = (b) => { const row = document.getElementById("fe" + b.dataset.f); if (row.hidden && !row.dataset.done) { row.firstElementChild.innerHTML = firmForm(byId.get(Number(b.dataset.f)), R, "putFirm", `data-f="${b.dataset.f}"`, admin); row.dataset.done = 1; } row.hidden = !row.hidden; };
  const body = (frm) => { const o = formObj(frm); o.bumiputera = !!o.bumiputera; return o; };
  ACT.addFirm = (frm, btn) => busy(btn, async () => { const x = await api("POST", "/firms", body(frm)); toast(x.existing ? "Firma ini sudah berdaftar." : `Firma didaftarkan (saiz: ${SIZE[x.size] || "belum diketahui"}).`); S.fq = frm.elements.ssm_no.value; S.fnew = false; TABS.firma = "senarai"; await firmsPage(); });
  ACT.putFirm = (frm, btn) => busy(btn, async () => { const x = await api("PUT", `/firm/${frm.dataset.f}`, body(frm)); toast(`Disimpan (saiz: ${SIZE[x.size] || "belum diketahui"}).`); await firmsPage(); });
  // Tukar negeri: kemas kini senarai daerah.
  INPUT.firmState = (frm, e) => {
    if (e.target.name !== "state") return;
    const dist = R.districts.filter((x) => x.state === e.target.value).map((x) => x.name);
    const cur = frm.elements.district;
    const el = document.createElement(dist.length ? "select" : "input");
    el.name = "district";
    if (dist.length) el.innerHTML = opts(dist, "", undefined, undefined, "—");
    cur.replaceWith(el);
  };
}

// ---------- Sekretariat: pelantikan ----------
async function appointments() {
  const [a, u] = await Promise.all([api("GET", "/admin/appointments"), api("GET", "/admin/users")]);
  const users = u.users.filter((x) => x.active);
  const nodes = a.nodes;
  const lv = (n) => (n.level === 1 ? "Teras" : n.level === 2 ? "Agenda" : "Sub-inisiatif");
  const draw = () => {
    const q = S.aq.toLowerCase();
    const list = nodes.filter((n) => (S.alv === "all" || String(n.level) === S.alv) &&
      (S.afill === "all" || (S.afill === "empty" ? !n.pm || !n.apm : n.pm && n.apm)) &&
      (!q || [n.id, n.name, n.pm && n.pm.email, n.pm && n.pm.name, n.apm && n.apm.email, n.apm && n.apm.name].join(" ").toLowerCase().includes(q)));
    const person = (p) => (p ? `${esc(p.name || "")}<div class="note">${esc(p.email)} <span class="org ${isMpc(p.email) ? "mpc" : ""}">${esc(p.org || "")}</span>${p.last_login ? "" : " · belum log masuk"}</div>` : `<span class="st bad">belum dilantik</span>`);
    const field = (r, p) => `<div><label>${r} e-mel</label><input name="${r}_email" type="email" list="ulist" required value="${esc(p ? p.email : "")}" data-input="pick" data-r="${r}"></div>
      <div><label>${r} nama</label><input name="${r}_name" value="${esc(p ? p.name : "")}"></div><div><label>${r} agensi</label><input name="${r}_org" value="${esc(p ? p.org : "")}"></div>`;
    document.getElementById("alist").innerHTML = `<p class="note">${list.length} item</p><div class="scroll"><table class="tbl"><thead><tr><th>Kod</th><th>Nama</th><th>PM</th><th>APM</th><th></th></tr></thead><tbody>
      ${list.slice(0, 300).map((n) => `<tr><td><b>${n.id}</b><div class="note">${lv(n)}</div></td><td>${esc(n.name)}</td><td>${person(n.pm)}</td><td>${person(n.apm)}</td>
        <td>${n.can ? `<button class="btn sm" data-act="editAppt" data-id="${n.id}">${n.pm || n.apm ? "Tukar" : "Lantik"}</button>` : ""}</td></tr>
        ${S.editAppt === n.id ? `<tr class="edit"><td colspan="5"><form class="fm" data-form="saveAppt" data-id="${n.id}"><div class="g2" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">${field("PM", n.pm)}${field("APM", n.apm)}</div>
          <p class="note">PM dan APM wajib, dua orang berbeza, dan sekurang-kurangnya seorang pegawai MPC (@${esc(a.mpc_domain)}). Pegawai baharu dijemput melalui e-mel; pegawai lama ditamatkan pelantikan dan direkod dalam sejarah.</p>
          <div class="tools"><button class="btn pri" type="submit">Simpan pelantikan</button><button class="btn" type="button" data-act="editAppt" data-id="">Batal</button></div></form></td></tr>` : ""}`).join("")}
      </tbody></table></div>`;
  };
  view.innerHTML = `${admTabs("/admin/lantik")}<h1>Pelantikan PM dan APM</h1>
    <p class="lead">${a.national ? "" : "Anda boleh melantik PM/APM bagi inisiatif negeri di bawah pejabat wilayah anda sahaja. "}Lantik PM dan APM bagi setiap teras, agenda dan sub-inisiatif. PM/APM teras dan agenda menjadi pengurus yang boleh melihat dan memberi ulasan kepada semua sub-inisiatif di bawahnya.</p>
    <div class="tools"><div class="seg">${[["1", "Teras"], ["2", "Agenda"], ["3", "Sub-inisiatif"], ["all", "Semua"]].map(([k, l]) => `<button data-act="alv" data-v="${k}" aria-pressed="${S.alv === k}">${l}</button>`).join("")}</div>
      <div class="seg">${[["all", "Semua"], ["empty", "Belum lengkap"], ["full", "Lengkap"]].map(([k, l]) => `<button data-act="afill" data-v="${k}" aria-pressed="${S.afill === k}">${l}</button>`).join("")}</div>
      <input type="search" placeholder="Cari kod, nama atau e-mel" value="${esc(S.aq)}" data-input="aq" style="max-width:320px"></div>
    <datalist id="ulist">${users.map((x) => `<option value="${esc(x.email)}">${esc(x.name)} · ${esc(x.org)}</option>`).join("")}</datalist>
    <div id="alist"></div>`;
  draw();
  ACT.alv = (b) => { S.alv = b.dataset.v; appointments(); };
  ACT.afill = (b) => { S.afill = b.dataset.v; appointments(); };
  let tm;
  INPUT.aq = (i) => { clearTimeout(tm); tm = setTimeout(() => { S.aq = i.value.trim(); draw(); }, 200); };
  INPUT.pick = (i) => {
    const x = users.find((u2) => u2.email.toLowerCase() === i.value.trim().toLowerCase());
    if (!x) return;
    const f = i.form, r = i.dataset.r;
    if (!f.elements[r + "_name"].value) f.elements[r + "_name"].value = x.name;
    if (!f.elements[r + "_org"].value) f.elements[r + "_org"].value = x.org;
  };
  ACT.editAppt = (b) => { S.editAppt = b.dataset.id || null; draw(); };
  ACT.saveAppt = (f, btn) => busy(btn, async () => {
    const o = formObj(f);
    const r = await api("PUT", `/admin/appointments/${f.dataset.id}`, { pm: { email: o.PM_email, name: o.PM_name, org: o.PM_org }, apm: { email: o.APM_email, name: o.APM_name, org: o.APM_org } });
    toast(r.changed.length ? `Disimpan. ${r.changed.length} pelantikan baharu, e-mel jemputan direkod.` : "Tiada perubahan.");
    S.editAppt = null;
    await appointments();
  });
}

// ---------- Sekretariat: hantar ringkasan ke sistem nasional (Halatuju 2035) ----------
async function nasional() {
  const r = await api("GET", "/admin/nasional"), p = r.pratonton, it = p.items;
  const ton = (t) => (t === "ok" ? "ok" : t === "bad" ? "bad" : t === "warn" ? "warn" : "none");
  view.innerHTML = `<h1>Hantar ke Nasional</h1>
    <p class="lead">Ringkasan inisiatif negeri ${esc(p.wilayah)} dihantar ke sistem nasional <b>Halatuju 2035</b> setiap hari selepas 9:00 pagi, dan bila anda tekan butang di bawah. Ia dipaparkan di Halatuju dalam <b>Struktur › Negeri</b> bagi setiap negeri.
    Yang dihantar: capaian KPI utama, status, laporan lewat, milestone dan bilangan program/firma. <b>Tiada</b> nama atau e-mel pegawai dan tiada data firma individu.</p>
    ${r.ready ? "" : `<div class="err">Belum disetup. Tetapkan <code>NASIONAL_URL</code> dan rahsia <code>NASIONAL_KEY</code> pada Worker (lihat PANDUAN-NRO.md › Sambungan nasional).</div>`}
    ${p.demo ? `<div class="err" style="background:#fff7e6;border-color:#f0c36d;color:#7a5200">Mod demo: data rekaan. Halatuju akan menandakan ringkasan ini sebagai <b>DEMO</b>.</div>` : ""}
    <div class="tools"><button class="btn pri" data-act="hantarNas" ${r.ready ? "" : "disabled"}>Hantar sekarang (${it.length} inisiatif)</button></div>
    <h2 style="margin-top:24px">Penghantaran terakhir</h2>
    ${r.log.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Masa</th><th>Cara</th><th>Keputusan</th><th>Inisiatif</th></tr></thead><tbody>${r.log.map((x) => `<tr><td class="nw note">${dmyt(x.at)}</td><td>${x.oleh}</td><td><span class="st ${x.ok ? "ok" : "bad"}">${x.ok ? "Diterima" : esc(x.error || "Gagal")}</span></td><td>${x.items ?? "–"}</td></tr>`).join("")}</tbody></table></div>` : `<p class="note">Belum pernah dihantar.</p>`}
    <h2 style="margin-top:24px">Pratonton (${dmy(p.tarikh)})</h2>
    <div class="scroll"><table class="tbl"><thead><tr><th>Inisiatif</th><th>Negeri</th><th>KPI utama</th><th>Capaian</th><th>Status</th><th>Milestone</th><th>Program / firma</th></tr></thead><tbody>
    ${it.map((x) => `<tr><td><a href="#/s/${x.id}"><b>${x.id}</b></a> ${esc(x.nama)}</td><td>${x.negeri}</td><td class="note">${x.kpi ? esc(x.kpi.nama) : "–"}</td>
      <td class="nw">${x.peratus == null ? "–" : x.peratus + "%"}<div class="note">jangkaan ${x.jangkaan}%</div></td><td><span class="st ${ton(x.ton)}">${esc(x.status)}</span>${x.lewat ? `<div class="note">lewat ${x.lewatHari} hari</div>` : ""}</td>
      <td class="nw">${x.milestone.selesai}/${x.milestone.jumlah}${x.milestone.lewat ? ` <span class="st bad">${x.milestone.lewat} lewat</span>` : ""}</td><td class="nw">${x.program.jumlah} / ${x.program.firma}</td></tr>`).join("")}
    </tbody></table></div>`;
  ACT.hantarNas = (btn) => busy(btn, async () => {
    const o = await api("POST", "/admin/nasional", {});
    toast(o.ok ? `Dihantar: ${o.items} inisiatif diterima oleh Halatuju 2035.` : "Gagal: " + (o.error || "ralat"), !o.ok);
    await nasional();
  });
}

// ---------- Sekretariat: peringatan ----------
async function reminders() {
  const r = await api("GET", "/admin/reminders");
  view.innerHTML = `<h1>Peringatan</h1><h2>Laporan bulanan lewat</h2>
    <p class="lead">Sistem menghantar peringatan automatik setiap hari selepas tarikh akhir (hari ke-${r.deadline_day}), sekali bagi setiap bulan tertunggak. Lewat 1 bulan: PM dan APM. Lewat 2 bulan atau lebih: turut kepada pengurus teras/agenda.</p>
    ${r.mailReady ? "" : `<div class="err">E-mel belum disetup (GRAPH_*). Peringatan akan direkod dalam outbox sahaja dan tidak dihantar.</div>`}
    ${r.items.length ? `<form data-form="send"><div class="scroll"><table class="tbl"><thead><tr><th><input type="checkbox" id="allchk" aria-label="Pilih semua"></th><th>Sub-inisiatif</th><th>Tertunggak</th><th>Kepada</th><th>Salinan</th><th>Auto terakhir</th></tr></thead><tbody>
      ${r.items.map((x) => `<tr><td><input type="checkbox" name="ids" value="${x.id}"></td><td><a href="#/s/${x.id}"><b>${x.id}</b></a> ${esc(x.name)}</td>
        <td><span class="flag l${x.lv}">${x.missing.join(", ")}</span><div class="note">${x.days} hari lewat</div></td><td>${x.to.map(esc).join("<br>") || `<span class="st bad">tiada PM/APM</span>`}</td><td>${x.cc.map(esc).join("<br>") || "–"}</td><td class="note">${x.sentBefore ? dmyt(x.sentBefore) : "belum"}</td></tr>`).join("")}
      </tbody></table></div><div class="tools"><button class="btn pri" type="submit">Hantar peringatan sekarang kepada yang dipilih</button></div></form>`
      : `<div class="okbox">Tiada sub-inisiatif yang lewat melapor hari ini (${dmy(r.today)}).</div>`}
    <h2 style="margin-top:28px">Peringatan milestone</h2>
    <p class="lead">Dihantar automatik setiap hari, sekali bagi setiap milestone: <b>${r.ms_before_days} hari sebelum</b> tarikh sasaran dan <b>bila lewat</b> (kepada PM dan APM). Lewat lebih 30 hari: turut kepada pengurus teras/agenda.</p>
    ${(r.ms || []).length ? `<form data-form="sendMs"><div class="fitbox" data-min="260"><table class="tbl"><thead><tr><th><input type="checkbox" id="allms" aria-label="Pilih semua"></th><th>Milestone</th><th>Sasaran</th><th>Jenis</th><th>Kepada</th><th>Salinan</th><th>Auto terakhir</th></tr></thead><tbody>
      ${r.ms.map((x) => `<tr><td><input type="checkbox" name="ms" value="${x.id}"></td><td><a href="#/s/${x.node_id}"><b>${x.node_id}</b></a> ${esc(x.name)}<div class="note">${esc(x.status)}</div></td>
        <td class="nw">${dmy(x.due)}<div class="note">${x.days < 0 ? `${-x.days} hari lewat` : x.days === 0 ? "hari ini" : `dalam ${x.days} hari`}</div></td>
        <td><span class="flag ${x.kind === "ms_tiba" ? "l0" : x.kind === "ms_lewat" ? "l1" : "l2"}">${esc(x.label)}</span></td>
        <td>${x.to.map(esc).join("<br>") || `<span class="st bad">tiada PM/APM</span>`}</td><td>${x.cc.map(esc).join("<br>") || "–"}</td><td class="note">${x.sentBefore ? dmyt(x.sentBefore) : "belum"}</td></tr>`).join("")}
      </tbody></table></div><div class="tools"><button class="btn pri" type="submit">Hantar peringatan milestone sekarang</button></div></form>`
      : `<div class="okbox">Tiada milestone yang hampir tiba atau lewat.</div>`}
    ${ME.user.is_admin && !ME.user.admin_region ? `<h2 style="margin-top:28px">Peti keluar</h2><p class="lead">50 e-mel terkini daripada sistem (peringatan, pelantikan, status program).${r.mailReady ? "" : " E-mel belum disetup, jadi semuanya direkod di sini sahaja dan belum dihantar."}</p><div id="obox"><p class="note">Memuatkan…</p></div>` : ""}`;
  const all = document.getElementById("allchk");
  if (all) all.addEventListener("change", () => view.querySelectorAll("input[name=ids]").forEach((i) => (i.checked = all.checked)));
  const ob = document.getElementById("obox");
  if (ob) api("GET", "/admin/outbox").then((o) => { ob.innerHTML = o.items.length ? `<div class="fitbox" data-min="260"><table class="tbl"><thead><tr><th>Masa</th><th>Subjek</th><th>Kepada</th><th>Status</th></tr></thead><tbody>
    ${o.items.map((x) => `<tr><td class="nw note">${dmyt(x.at)}</td><td><details><summary><b>${esc(x.subject)}</b></summary><pre class="mailb">${esc(x.body)}</pre></details></td><td class="note">${esc(x.to_addr).replace(/, /g, "<br>")}</td><td><span class="st ${x.status === "dihantar" ? "ok" : "none"}">${esc(x.status)}</span></td></tr>`).join("")}</tbody></table></div>` : empty("bell", "Tiada e-mel lagi"); fitAll(); }).catch((e) => { ob.innerHTML = `<p class="note">${esc(e.message)}</p>`; });
  const allm = document.getElementById("allms");
  if (allm) allm.addEventListener("change", () => view.querySelectorAll("input[name=ms]").forEach((i) => (i.checked = allm.checked)));
  ACT.sendMs = (f, btn) => busy(btn, async () => {
    const ms = [...f.querySelectorAll("input[name=ms]:checked")].map((i) => i.value);
    if (!ms.length) { toast("Pilih sekurang-kurangnya satu.", true); return; }
    const res = await api("POST", "/admin/reminders", { ms });
    toast(`${res.sent} peringatan milestone dihantar/direkod.`);
    await reminders();
  });
  ACT.send = (f, btn) => busy(btn, async () => {
    const ids = [...f.querySelectorAll("input[name=ids]:checked")].map((i) => i.value);
    if (!ids.length) { toast("Pilih sekurang-kurangnya satu.", true); return; }
    const res = await api("POST", "/admin/reminders", { ids });
    toast(`${res.sent} peringatan dihantar/direkod.`);
    await reminders();
  });
}

// ---------- Sekretariat: pengguna ----------
async function users() {
  const r = await api("GET", "/admin/users");
  view.innerHTML = `${admTabs("/admin/pengguna")}<h1>Pengguna</h1>
    <p class="lead">Semua pegawai yang boleh log masuk. PM/APM dan viewer dijemput secara automatik semasa pelantikan atau jemputan; tambah di sini hanya untuk Sekretariat.</p>
    <form class="fm g4" data-form="addUser" style="align-items:end"><div><label>E-mel</label><input name="email" type="email" required></div><div><label>Nama</label><input name="name"></div><div><label>Agensi</label><input name="org" value="MPC"></div>
      <div><label>Akses</label><select name="admin_region"><option value="">Sekretariat nasional</option>${r.regions.map((g) => `<option value="${g.code}">Sekretariat ${esc(g.code)}</option>`).join("")}</select></div>
      <div><label><input type="checkbox" name="is_admin" value="1" checked> Sekretariat</label><button class="btn pri" type="submit">Tambah</button></div></form>
    <div class="scroll"><table class="tbl" style="margin-top:20px"><thead><tr><th>Nama</th><th>E-mel</th><th>Agensi</th><th class="n">Pelantikan</th><th class="n">Viewer</th><th>Log masuk terakhir</th><th>Akses</th></tr></thead><tbody>
    ${r.users.map((u) => `<tr${u.active ? "" : ' style="opacity:.55"'}><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.org)}</td><td class="n">${u.appts}</td><td class="n">${u.views}</td><td class="note">${u.last_login ? dmyt(u.last_login) : "belum"}</td>
      <td><button class="btn sm" data-act="toggleAdmin" data-id="${u.id}" data-v="${u.is_admin ? 0 : 1}">${u.is_admin ? "Sekretariat ✓" : "Jadikan Sekretariat"}</button>
          ${u.is_admin ? `<select data-input="ureg" data-id="${u.id}" aria-label="Skop Sekretariat" style="width:auto;min-height:34px;padding:4px"><option value="">Nasional</option>${r.regions.map((g) => `<option value="${g.code}" ${u.admin_region === g.code ? "selected" : ""}>${esc(g.code)}</option>`).join("")}</select>` : ""}
          <button class="btn sm ${u.active ? "del" : ""}" data-act="toggleActive" data-id="${u.id}" data-v="${u.active ? 0 : 1}">${u.active ? "Nyahaktif" : "Aktifkan"}</button></td></tr>`).join("")}
    </tbody></table></div>`;
  ACT.addUser = (f, btn) => busy(btn, async () => { const o = formObj(f); o.is_admin = !!o.is_admin; await api("POST", "/admin/users", o); toast("Pengguna ditambah."); await users(); });
  INPUT.ureg = (sel) => busy(null, async () => { await api("PUT", `/admin/users/${sel.dataset.id}`, { admin_region: sel.value }); toast("Skop Sekretariat disimpan."); await users(); });
  ACT.toggleAdmin = (b) => busy(b, async () => { await api("PUT", `/admin/users/${b.dataset.id}`, { is_admin: b.dataset.v === "1" }); await users(); });
  ACT.toggleActive = (b) => busy(b, async () => { if (b.dataset.v === "0" && !sure(b, "nyahaktif")) return; await api("PUT", `/admin/users/${b.dataset.id}`, { active: b.dataset.v === "1" }); await users(); });
}


route();
