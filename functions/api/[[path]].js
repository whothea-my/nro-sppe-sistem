import { handleApi } from "../../lib/api.js";
import { autoHantar } from "../../lib/nasional.js";
export const onRequest = async ({ request, env, waitUntil }) => {
  const res = await handleApi(request, env);
  if (res.status < 400 && !new URL(request.url).pathname.endsWith("/cron")) waitUntil(autoHantar(env, env.DB, request.method === "GET" ? 3600 : 60).catch(() => {}));
  return res;
};
