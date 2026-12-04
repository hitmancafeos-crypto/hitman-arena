
export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();

    const full_name = String(body.full_name || "").trim();
    const mobile_number = String(body.mobile_number || "").trim();
    const game_id = String(body.game_id || "").trim();
    const platform = "PS5";

    if (!full_name || !mobile_number || !game_id) {
      return Response.json(
        { success: false, message: "All fields are required." },
        { status: 400 }
      );
    }

    if (!/^[0-9]{10}$/.test(mobile_number)) {
      return Response.json(
        { success: false, message: "Enter a valid 10-digit mobile number." },
        { status: 400 }
      );
    }

    const result = await env.DB.prepare(`
      INSERT INTO player_registrations
      (full_name, mobile_number, game_id, platform)
      VALUES (?, ?, ?, ?)
    `).bind(full_name, mobile_number, game_id, platform).run();

    return Response.json({
      success: true,
      message: "Registration submitted successfully."
    });

  } catch (error) {
    if (error.message?.includes("UNIQUE")) {
      return Response.json(
        { success: false, message: "This mobile number is already registered." },
        { status: 409 }
      );
    }

    return Response.json(
      { success: false, message: "Registration failed. Please try again." },
      { status: 500 }
    );
  }
}
