
import { isAdminRequest, json } from "./_auth.js";

export async function onRequestGet({ request, env }) {
  if (!(await isAdminRequest(request, env))) {
    return json({
      success: false,
      message: "Unauthorized. Please login again."
    }, 401);
  }

  try {
    const result = await env.DB.prepare(`
      SELECT
        id,
        full_name,
        mobile_number,
        game_id,
        platform,
        tournament_slug,
        status,
        datetime(created_at, '+5 hours', '+30 minutes') AS created_at_ist
      FROM player_registrations
      ORDER BY id DESC
    `).all();

    return json({
      success: true,
      registrations: result.results || []
    });

  } catch (error) {
    return json({
      success: false,
      message: "Unable to load registrations."
    }, 500);
  }
}
