// Cloudflare Worker berjadual: memanggil /api/cron Sistem Pemantauan MPB setiap hari.
// Tetapan Worker:  APP_URL (contoh https://pemantauan-mpb.pages.dev), CRON_KEY (sama seperti dalam projek Pages).
// Jadual (Triggers -> Cron): 0 1 * * *   (01:00 UTC = 9:00 pagi waktu Malaysia)
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env));
  },
  async fetch() {
    return new Response("Worker peringatan MPB. Berjalan mengikut jadual sahaja.", { status: 200 });
  },
};

async function run(env) {
  const r = await fetch(env.APP_URL.replace(/\/$/, "") + "/api/cron", { method: "POST", headers: { "X-Cron-Key": env.CRON_KEY } });
  const body = await r.text();
  if (!r.ok) throw new Error("Cron MPB gagal: " + r.status + " " + body);
  console.log("Cron MPB:", body);
}
