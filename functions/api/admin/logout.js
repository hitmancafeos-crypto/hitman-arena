
import { clearSessionCookie, json } from "./_auth.js";

export async function onRequestPost({ request }) {
  const origin = request.headers.get("Origin");
  const url = new URL(request.url);

  if (origin && origin !== url.origin) {
    return json({ success: false, message: "Invalid request origin." }, 403);
  }

  return json(
    { success: true, message: "Logged out successfully." },
    200,
    { "Set-Cookie": clearSessionCookie() }
  );
}
