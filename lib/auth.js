// Sistem Pemantauan MPB: log masuk Microsoft (OpenID Connect, kod kebenaran + PKCE).
// Semua agensi guna Microsoft 365, jadi aplikasi ini multi-tenant ("organizations").
// Hanya e-mel yang telah dijemput (ada dalam jadual users) boleh masuk.
//
// Tetapan (Cloudflare Pages -> Settings -> Variables and Secrets):
//   AZURE_CLIENT_ID, AZURE_CLIENT_SECRET  pendaftaran aplikasi Microsoft Entra (multi-tenant)
//   SESSION_SECRET                        rentetan rawak, sekurang-kurangnya 32 aksara
//   ADMIN_EMAILS                          e-mel Sekretariat pertama, dipisah koma (dicipta automatik sebagai admin)
//   SESSION_HOURS                         pilihan, lalai 8

import { nowIso } from "./core.js";

const SESSION_COOKIE = "mpb_session";
const FLOW_COOKIE = "mpb_login";
const AUTHORITY = "https://login.microsoftonline.com/organizations";

export async function handleAuth(request, env) {
  const url = new URL(request.url);
  const db = env.DB;
  const secret = env.SESSION_SECRET || "";
  if (secret.length < 32) return page(shell("Setup diperlukan", `<p class="err">SESSION_SECRET belum ditetapkan (sekurang-kurangnya 32 aksara).</p>`), 503);
  switch (url.pathname) {
    case "/auth/login": return startLogin(url, env, secret);
    case "/auth/callback": return finishLogin(request, url, env, db, secret);
    case "/auth/logout": return logout(env);
    case "/auth/dev": return devLogin(url, env, db, secret);
    case "/auth/demo-code": return demoCode(request, env, secret);
    case "/auth/demo-accounts": return demoAccounts(request, env, db, secret);
    case "/auth/demo": return demoLogin(request, url, env, db, secret);
  }
  return new Response("Not found", { status: 404 });
}

export async function getSessionUser(request, env, db) {
  const s = await readSigned(getCookie(request, SESSION_COOKIE), env.SESSION_SECRET || "");
  if (!s || !s.uid) return null;
  const u = await db.prepare("SELECT * FROM users WHERE id = ? AND active = 1").bind(s.uid).first();
  return u || null;
}

async function startLogin(url, env, secret) {
  if (!env.AZURE_CLIENT_ID || !env.AZURE_CLIENT_SECRET) {
    return page(shell("Setup diperlukan", `<p class="err">AZURE_CLIENT_ID dan AZURE_CLIENT_SECRET belum ditetapkan.</p>`), 503);
  }
  const state = randomString(24), nonce = randomString(24), verifier = randomString(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", enc(verifier)));
  const flow = await sign({ s: state, n: nonce, v: verifier, r: safeReturn(url.searchParams.get("r")), exp: now() + 600 }, secret);
  const auth = new URL(AUTHORITY + "/oauth2/v2.0/authorize");
  auth.search = new URLSearchParams({
    client_id: env.AZURE_CLIENT_ID, response_type: "code", response_mode: "query",
    redirect_uri: url.origin + "/auth/callback", scope: "openid profile email",
    state, nonce, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account",
  }).toString();
  return new Response(null, { status: 302, headers: { Location: auth.toString(), "Set-Cookie": cookie(FLOW_COOKIE, flow, 600, "/auth"), "Cache-Control": "no-store" } });
}

async function finishLogin(request, url, env, db, secret) {
  const fail = (msg) => page(shell("Log masuk tidak berjaya", `<p class="err">${esc(msg)}</p>${loginButton()}`), 400, { "Set-Cookie": clearCookie(FLOW_COOKIE, "/auth") });
  const flow = await readSigned(getCookie(request, FLOW_COOKIE), secret);
  if (!flow) return fail("Cubaan log masuk telah tamat tempoh. Sila cuba lagi.");
  const p = url.searchParams;
  if (p.get("error")) return fail(p.get("error_description") || p.get("error"));
  if (!p.get("code") || p.get("state") !== flow.s) return fail("Respons log masuk tidak sah. Sila cuba lagi.");
  const res = await fetch(AUTHORITY + "/oauth2/v2.0/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.AZURE_CLIENT_ID, client_secret: env.AZURE_CLIENT_SECRET, grant_type: "authorization_code",
      code: p.get("code"), redirect_uri: url.origin + "/auth/callback", code_verifier: flow.v }),
  });
  const tokens = await res.json().catch(() => ({}));
  if (!res.ok || !tokens.id_token) return fail(tokens.error_description || "Microsoft tidak melengkapkan log masuk.");
  // Token diterima terus daripada Microsoft melalui HTTPS dengan rahsia klien; tuntutan penting tetap disemak.
  const c = decodeJwt(tokens.id_token);
  if (!c) return fail("Respons log masuk tidak dapat dibaca.");
  if (c.aud !== env.AZURE_CLIENT_ID) return fail("Log masuk dikeluarkan untuk aplikasi lain.");
  if (!c.tid || c.iss !== `https://login.microsoftonline.com/${c.tid}/v2.0`) return fail("Pengeluar token tidak sah.");
  if (c.nonce !== flow.n) return fail("Respons log masuk tidak sah. Sila cuba lagi.");
  if (!c.exp || c.exp < now() - 300) return fail("Respons log masuk telah tamat tempoh.");
  const emails = [c.preferred_username, c.email, c.upn].filter(Boolean).map((e) => String(e).toLowerCase());
  const user = await findOrBootstrap(db, env, emails, c.name);
  if (!user) return fail(`Akaun ${emails[0] || ""} belum dijemput ke sistem ini. Hubungi Sekretariat MPB.`);
  // Ikat akaun kepada identiti Microsoft pertama yang log masuk, supaya e-mel sama dari tenant lain ditolak.
  if (user.oid && (user.oid !== c.oid || user.tid !== c.tid)) return fail("Akaun ini telah dipautkan kepada identiti Microsoft lain. Hubungi Sekretariat MPB.");
  await db.prepare("UPDATE users SET tid = ?, oid = ?, last_login = ?, name = CASE WHEN name = '' THEN ? ELSE name END WHERE id = ?")
    .bind(c.tid, c.oid, nowIso(), c.name || "", user.id).run();
  return sessionRedirect(env, user.id, flow.r, secret, true);
}

async function devLogin(url, env, db, secret) {
  // Hanya untuk ujian tempatan. Tidak berfungsi kecuali DEV_LOGIN=1 DAN hos ialah localhost.
  if (env.DEV_LOGIN !== "1" || url.hostname !== "localhost") return new Response("Not found", { status: 404 });
  const email = (url.searchParams.get("email") || "").toLowerCase();
  const user = await findOrBootstrap(db, env, [email], "");
  if (!user) return new Response("Akaun belum dijemput: " + email, { status: 403 });
  await db.prepare("UPDATE users SET last_login = ? WHERE id = ?").bind(nowIso(), user.id).run();
  return sessionRedirect(env, user.id, "/", secret, false);
}

// Mod demo (DEMO_LOGIN=1): pilih akaun demo tanpa kata laluan. Hanya akaun @demo.* (data rekaan) dibenarkan;
// akaun sebenar tetap perlu log masuk Microsoft.
const isDemoEmail = (e) => /@demo\.[a-z0-9.-]+$/i.test(e || "");
const DEMO_COOKIE = "mpb_demo";
// Kod demo (DEMO_CODE, rahsia): hanya mereka yang diberi kod boleh melihat senarai akaun demo.
const demoOn = (env) => env.DEMO_LOGIN === "1" && String(env.DEMO_CODE || "").length >= 6;
async function demoPassed(request, env, secret) {
  const c = await readSigned(getCookie(request, DEMO_COOKIE), secret);
  return !!(c && c.demo === 1);
}
async function demoCode(request, env, secret) {
  if (!demoOn(env)) return new Response("Not found", { status: 404 });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  let code = "";
  try { code = String((await request.json()).code || ""); } catch {}
  const want = String(env.DEMO_CODE);
  const a = enc(code.trim().toUpperCase()), b = enc(want.toUpperCase());
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  if (diff) { await new Promise((r) => setTimeout(r, 600)); return new Response(JSON.stringify({ error: "Kod demo tidak betul." }), { status: 403, headers: { "Content-Type": "application/json" } }); }
  const v = await sign({ demo: 1, exp: now() + 12 * 3600 }, secret);
  return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Set-Cookie": cookie(DEMO_COOKIE, v, 12 * 3600, "/") } });
}
async function demoAccounts(request, env, db, secret) {
  if (!demoOn(env)) return new Response("Not found", { status: 404 });
  if (!(await demoPassed(request, env, secret))) return new Response(JSON.stringify({ needCode: true }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const r = await db.prepare(`SELECT u.email, u.name, u.org, u.is_admin, u.admin_region,
      (SELECT group_concat(a.role || ' ' || a.node_id, ', ') FROM appointments a WHERE a.user_id = u.id AND a.end_at IS NULL) AS roles,
      (SELECT MIN(n.name) FROM appointments a JOIN nodes n ON n.id = a.node_id WHERE a.user_id = u.id AND a.end_at IS NULL) AS node_name,
      (SELECT MAX(n.state) FROM appointments a JOIN nodes n ON n.id = a.node_id WHERE a.user_id = u.id AND a.end_at IS NULL) AS state,
      (SELECT MIN(n.level) FROM appointments a JOIN nodes n ON n.id = a.node_id WHERE a.user_id = u.id AND a.end_at IS NULL AND a.role = 'PM') AS pm_level,
      (SELECT MIN(a.node_id) FROM appointments a WHERE a.user_id = u.id AND a.end_at IS NULL AND a.role = 'PM') AS pm_node,
      (SELECT MIN(a.node_id) FROM appointments a WHERE a.user_id = u.id AND a.end_at IS NULL AND a.role = 'APM') AS apm_node,
      (SELECT title FROM exec_viewers e WHERE e.user_id = u.id) AS exec_title
    FROM users u WHERE u.active = 1 AND u.email LIKE '%@demo.%'`).all();
  const all = r.results;
  const pick = [
    ...all.filter((u) => u.exec_title).map((u) => ({ ...u, group: "Pengurusan atasan", label: u.exec_title + ": ringkasan eksekutif, lihat sahaja" })),
    ...all.filter((u) => u.is_admin && !u.admin_region).map((u) => ({ ...u, group: "Sekretariat", label: "Sekretariat nasional: nampak semua, lantik pegawai, peringatan" })),
    ...all.filter((u) => u.is_admin && u.admin_region).map((u) => ({ ...u, group: "Sekretariat", label: "Sekretariat wilayah " + u.admin_region + ": inisiatif Pulau Pinang, Kedah dan Perlis" })),
    ...all.filter((u) => u.pm_level === 1).sort((a, b) => a.pm_node.localeCompare(b.pm_node)).map((u) => ({ ...u, group: "Pengurus teras", label: "Pengurus Teras " + u.pm_node + ": lihat dan beri ulasan" })),
    ...all.filter((u) => u.state && u.pm_level === 3).sort((a, b) => a.pm_node.localeCompare(b.pm_node)).map((u) => ({ ...u, group: "PM perintis Wilayah Utara", label: "PM " + u.pm_node + ": " + u.node_name })),
    ...all.filter((u) => u.state && !u.pm_node && ["1.1.JHR01", "2.4.JHR01", "1.2.JHR01"].includes(u.apm_node)).sort((a, b) => a.apm_node.localeCompare(b.apm_node)).map((u) => ({ ...u, group: "APM perintis Wilayah Utara", label: "APM " + u.apm_node + ": " + u.node_name })),
    ...all.filter((u) => !u.state && u.pm_level === 3 && ["1.1.1", "1.1.2", "1.2.1", "2.1.1", "3.1.17"].includes(u.pm_node)).sort((a, b) => a.pm_node.localeCompare(b.pm_node)).map((u) => ({ ...u, group: "PM nasional", label: "PM " + u.pm_node + ": " + u.node_name })),
  ].map(({ email, name, org, group, label }) => ({ email, name, org, group, label }));
  return new Response(JSON.stringify({ accounts: pick }), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
async function demoLogin(request, url, env, db, secret) {
  const email = (url.searchParams.get("email") || "").toLowerCase();
  if (!demoOn(env) || !isDemoEmail(email)) return new Response("Not found", { status: 404 });
  if (!(await demoPassed(request, env, secret))) return new Response(null, { status: 302, headers: { Location: "/" } });
  const user = await db.prepare("SELECT * FROM users WHERE email = ? AND active = 1").bind(email).first();
  if (!user) return new Response("Akaun demo tidak wujud", { status: 404 });
  await db.prepare("UPDATE users SET last_login = ? WHERE id = ?").bind(nowIso(), user.id).run();
  return sessionRedirect(env, user.id, "/", secret, false);
}

async function findOrBootstrap(db, env, emails, name) {
  for (const e of emails) {
    const u = await db.prepare("SELECT * FROM users WHERE email = ? AND active = 1").bind(e).first();
    if (u) return u;
  }
  const admins = String(env.ADMIN_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  const e = emails.find((x) => admins.includes(x));
  if (!e) return null;
  await db.prepare("INSERT INTO users(email, name, org, is_admin, created_at) VALUES (?, ?, 'MPC', 1, ?)").bind(e, name || "", nowIso()).run();
  return db.prepare("SELECT * FROM users WHERE email = ?").bind(e).first();
}

async function sessionRedirect(env, uid, to, secret, clearFlow) {
  const hours = Number(env.SESSION_HOURS) > 0 ? Number(env.SESSION_HOURS) : 8;
  const value = await sign({ uid, exp: now() + hours * 3600 }, secret);
  const h = new Headers({ Location: to, "Cache-Control": "no-store" });
  h.append("Set-Cookie", cookie(SESSION_COOKIE, value, hours * 3600, "/"));
  if (clearFlow) h.append("Set-Cookie", clearCookie(FLOW_COOKIE, "/auth"));
  if (env.LOCAL_HARNESS === "1") h.set("X-Local-Session", SESSION_COOKIE + "=" + value);
  return new Response(null, { status: 302, headers: h });
}

function logout(env) {
  if (demoOn(env) && env.LOCAL_HARNESS !== "1") return new Response(null, { status: 302, headers: { Location: "/", "Cache-Control": "no-store", "Set-Cookie": clearCookie(SESSION_COOKIE, "/") } });
  const h = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Set-Cookie": clearCookie(SESSION_COOKIE, "/") });
  if (env.LOCAL_HARNESS === "1") h.set("X-Local-Session", "");
  return new Response(shell("Log keluar", `<p>Anda telah log keluar.</p>${loginButton()}`), { status: 200, headers: h });
}

// ---------- pembantu ----------
const enc = (s) => new TextEncoder().encode(s);
const now = () => Math.floor(Date.now() / 1000);
function b64url(buf) { const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function fromB64url(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
const randomString = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const hmacKey = (secret) => crypto.subtle.importKey("raw", enc(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
async function sign(obj, secret) { const body = b64url(enc(JSON.stringify(obj))); return body + "." + b64url(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc(body))); }
async function readSigned(v, secret) {
  if (!v || !v.includes(".") || secret.length < 32) return null;
  const [body, sig] = v.split(".");
  try {
    if (!(await crypto.subtle.verify("HMAC", await hmacKey(secret), fromB64url(sig), enc(body)))) return null;
    const o = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    return o.exp && o.exp > now() ? o : null;
  } catch { return null; }
}
function decodeJwt(j) { try { return JSON.parse(new TextDecoder().decode(fromB64url(j.split(".")[1]))); } catch { return null; } }
const safeReturn = (r) => (r && r.startsWith("/") && !r.startsWith("//") && !r.startsWith("/auth/") ? r : "/");
export function getCookie(request, name) {
  for (const part of (request.headers.get("Cookie") || "").split(";")) { const [k, ...v] = part.trim().split("="); if (k === name) return v.join("="); }
  return null;
}
const cookie = (n, v, age, path) => `${n}=${v}; Path=${path}; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
const clearCookie = (n, path = "/") => `${n}=; Path=${path}; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const page = (html, status, extra = {}) => new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...extra } });
const MS_ICON = `<svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>`;
export const loginButton = () => `<a class="btn" href="/auth/login">${MS_ICON}<span>Log masuk dengan akaun Microsoft agensi anda</span></a>`;
function shell(title, inner) {
  return `<!doctype html><html lang="ms"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Pemantauan MPB</title><style>
:root{--ink:#101418;--mute:#5b6672;--line:#e3e6ea;--bg:#f5f6f8;--card:#fff;--red:#c8102e}
@media (prefers-color-scheme:dark){:root{--ink:#eef0f2;--mute:#9aa4ae;--line:#28303a;--bg:#101418;--card:#161c23;--red:#ff6b7f}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,"Segoe UI",sans-serif}
.card{width:100%;max-width:440px;background:var(--card);border:1px solid var(--line);border-top:4px solid var(--red);padding:32px 28px;text-align:center}
h1{font-size:22px;margin:0 0 16px}p{color:var(--mute)}.btn{display:flex;align-items:center;justify-content:center;gap:10px;padding:12px 16px;background:var(--ink);color:var(--card);text-decoration:none;font-weight:700}
.err{border:1px solid var(--red);padding:12px;color:var(--ink);text-align:left}</style></head>
<body><main class="card"><h1>Sistem Pemantauan MPB</h1>${inner}</main></body></html>`;
}