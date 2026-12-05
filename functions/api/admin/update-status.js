
import { isAdminRequest, json } from "./_auth.js";

export async function onRequestPost({ request, env }) {
  if (!(await isAdminRequest(request, env))) {
    return json({
      success: false,
      message: "Unauthorized. Please login again."
    }, 401);
  }

  const origin = request.headers.get("Origin");
  const url = new URL(request.url);

  if (origin && origin !== url.origin) {
    return json({ success: false, message: "Invalid request origin." }, 403);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: "Invalid request." }, 400);
  }

  const id = Number(body.id);
  const status = body.status;

  if (!Number.isSafeInteger(id) || id < 1) {
    return json({ success: false, message: "Invalid registration ID." }, 400);
  }

  if (!["pending", "approved", "rejected"].includes(status)) {
    return json({ success: false, message: "Invalid status." }, 400);
  }

  try {
    const result = await env.DB.prepare(`
      UPDATE player_registrations
      SET status = ?
      WHERE id = ?
    `).bind(status, id).run();

    if (!result.meta || result.meta.changes === 0) {
      return json({
        success: false,
        message: "Registration not found."
      }, 404);
    }

    return json({
      success: true,
      message: "Registration status updated.",
      id,
      status
    });

  } catch (error) {
    return json({
      success: false,
      message: "Unable to update registration."
    }, 500);
  }
}
