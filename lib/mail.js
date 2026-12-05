// Sistem Pemantauan MPB: e-mel melalui Microsoft Graph (peti mel Sekretariat).
// Setiap e-mel direkod dalam jadual outbox. Jika Graph belum disetup, e-mel direkod
// dengan status "belum disetup" supaya Sekretariat boleh nampak apa yang patut dihantar.
//
// Tetapan: GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET (kebenaran aplikasi Mail.Send),
//          MAIL_FROM (contoh sekretariat-mpb@mpc.gov.my), APP_URL (alamat sistem).

import { nowIso } from "./core.js";

let cached = null;

async function graphToken(env) {
  if (cached && cached.exp > Date.now() + 60e3) return cached.token;
  const r = await fetch(`https://login.microsoftonline.com/${env.GRAPH_TENANT_ID}/oauth2/v2.0/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GRAPH_CLIENT_ID, client_secret: env.GRAPH_CLIENT_SECRET, grant_type: "client_credentials", scope: "https://graph.microsoft.com/.default" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error_description || "Token Graph gagal");
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3000) * 1000 };
  return cached.token;
}

export const mailReady = (env) => !!(env.GRAPH_TENANT_ID && env.GRAPH_CLIENT_ID && env.GRAPH_CLIENT_SECRET && env.MAIL_FROM);

export async function sendMail(env, db, to, subject, body) {
  const list = [...new Set((Array.isArray(to) ? to : [to]).filter(Boolean).map((e) => e.toLowerCase()))];
  if (!list.length) return { sent: 0 };
  let status = "belum disetup", error = null;
  if (mailReady(env)) {
    try {
      const token = await graphToken(env);
      const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(env.MAIL_FROM)}/sendMail`, {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ message: { subject, body: { contentType: "Text", content: body }, toRecipients: list.map((a) => ({ emailAddress: { address: a } })) }, saveToSentItems: true }),
      });
      if (r.ok) status = "dihantar";
      else { status = "gagal"; error = (await r.text()).slice(0, 500); }
    } catch (e) { status = "gagal"; error = String(e.message || e).slice(0, 500); }
  }
  await db.prepare("INSERT INTO outbox(to_addr, subject, body, status, error, at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(list.join(", "), subject, body, status, error, nowIso()).run();
  return { sent: status === "dihantar" ? 1 : 0, status };
}

export const sign_off = "\n\nTerima kasih,\nSekretariat MPC, Perbadanan Produktiviti Malaysia\n\n(E-mel automatik daripada Sistem Pemantauan MPC.)";