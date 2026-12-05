
import { sessionCookie, json } from "./_auth.js";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;

  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);

  for (let i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }

  return diff === 0;
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin");
  const url = new URL(request.url);

  if (origin && origin !== url.origin) {
    return json({ success: false, message: "Invalid request origin." }, 403);
  }

  if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET) {
    return json({ success: false, message: "Admin security is not configured." }, 500);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "Invalid request." }, 400);
  }

  if (!safeEqual(body.password, env.ADMIN_PASSWORD)) {
    return json({ success: false, message: "Incorrect admin password." }, 401);
  }

  const cookie = await sessionCookie(env.ADMIN_SESSION_SECRET);

  return json(
    { success: true, message: "Login successful." },
    200,
    { "Set-Cookie": cookie }
  );
}
