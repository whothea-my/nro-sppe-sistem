import { handleAuth } from "../../lib/auth.js";
export const onRequest = ({ request, env }) => handleAuth(request, env);
