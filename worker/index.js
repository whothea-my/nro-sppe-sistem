// Sistem Pemantauan MPB sebagai satu Cloudflare Worker: laman (public/), /api/*, /auth/* dan peringatan berjadual.
// Dibina oleh:  node worker/build.mjs  → worker/dist/index.js
import { handleApi } from "../lib/api.js";
import { handleAuth } from "../lib/auth.js";
import { autoHantar } from "../lib/nasional.js";
import html from "../public/index.html";
import css from "../public/app.css";
import js from "./dist/app.js.txt";
import og from "../public/og.png";
import favSvg from "../public/favicon.svg";
import fav32 from "../public/favicon-32.png";
import touch from "../public/apple-touch-icon.png";
import logo from "../public/mpc-logo.png";

const STATIC = {
  "/": [html, "text/html; charset=utf-8"],
  "/index.html": [html, "text/html; charset=utf-8"],
  "/app.css": [css, "text/css; charset=utf-8"],
  "/app.js": [js, "text/javascript; charset=utf-8"],
  "/og.png": [og, "image/png", "public, max-age=86400"],
  "/favicon.svg": [favSvg, "image/svg+xml", "public, max-age=86400"],
  "/favicon-32.png": [fav32, "image/png", "public, max-age=86400"],
  "/favicon.ico": [fav32, "image/png", "public, max-age=86400"],
  "/apple-touch-icon.png": [touch, "image/png", "public, max-age=86400"],
  "/mpc-logo.png": [logo, "image/png", "public, max-age=86400"],
};
const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY" };

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/api/")) {
      const res = await handleApi(request, env);
      // Ringkasan ke Halatuju 2035 secara automatik (latar belakang, tidak melambatkan pengguna):
      // selepas data berubah – paling kerap sekali seminit; selainnya sekali sejam semasa sistem digunakan.
      if (ctx && res.status < 400 && path !== "/api/cron") ctx.waitUntil(autoHantar(env, env.DB, request.method === "GET" ? 3600 : 60).catch((e) => console.error("nasional", e)));
      return res;
    }
    if (path.startsWith("/auth/")) return handleAuth(request, env);
    const f = STATIC[path];
    if (f) return new Response(f[0], { headers: { "Content-Type": f[1], "Cache-Control": f[2] || "no-cache", ...SEC } });
    return new Response("Tidak dijumpai", { status: 404 });
  },
  // Setiap hari 9:00 pagi waktu Malaysia: hantar peringatan laporan tertunggak.
  async scheduled(_e, env) {
    const base = (env.APP_URL || "https://localhost").replace(/\/$/, "");
    await handleApi(new Request(base + "/api/cron", { method: "POST", headers: { "X-Cron-Key": env.CRON_KEY } }), env);
  },
};
