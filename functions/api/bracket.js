
export async function onRequest({ request, env }) {
  if (request.method !== "GET") {
    return Response.json(
      { success: false, message: "Method not allowed" },
      { status: 405 }
    );
  }

  try {
    // Keep the public bracket compatible with older D1 databases.
    try {
      await env.DB.prepare("ALTER TABLE tournaments ADD COLUMN format TEXT NOT NULL DEFAULT 'single_elimination'").run();
    } catch (error) {
      // Column already exists.
    }

    const url = new URL(request.url);
    const requestedId = Number(url.searchParams.get("tournament_id"));

    const tournamentRows = await env.DB.prepare(
      "SELECT id, name, game, status, current_stage, format FROM tournaments ORDER BY id DESC"
    ).all();
    const tournaments = tournamentRows.results || [];

    let tournament;

    if (Number.isInteger(requestedId) && requestedId > 0) {
      tournament = await env.DB.prepare(`
        SELECT id, name, game, status, current_stage, format
        FROM tournaments
        WHERE id = ?
      `).bind(requestedId).first();
    } else {
      tournament = await env.DB.prepare(`
        SELECT id, name, game, status, current_stage, format
        FROM tournaments
        ORDER BY id DESC
        LIMIT 1
      `).first();
    }

    if (!tournament) {
      return Response.json({
        success: true,
        tournament: null,
        tournaments,
        matches: []
      });
    }

    const result = await env.DB.prepare(`
      SELECT
        m.id,
        m.round_name,
        m.match_number,
        m.status,
        m.match_date,
        m.player1_id,
        m.player2_id,
        m.winner_id,
        m.next_match_id,
        m.next_slot,

        p1.display_name AS player1_name,
        CASE WHEN length(p1.mobile_number) = 10 THEN 'XXXXXX' || substr(p1.mobile_number, -4) ELSE NULL END AS player1_mobile,

        p2.display_name AS player2_name,
        CASE WHEN length(p2.mobile_number) = 10 THEN 'XXXXXX' || substr(p2.mobile_number, -4) ELSE NULL END AS player2_mobile,

        w.display_name AS winner_name

      FROM matches m

      LEFT JOIN players p1 ON p1.id = m.player1_id
      LEFT JOIN players p2 ON p2.id = m.player2_id
      LEFT JOIN players w ON w.id = m.winner_id

      WHERE m.tournament_id = ?

      ORDER BY
        CASE
          WHEN m.round_name GLOB 'Round [0-9]*' THEN 0
          WHEN m.round_name = 'Quarter Final' THEN 1
          WHEN m.round_name = 'Semi Final' THEN 2
          WHEN m.round_name = 'Final' THEN 3
          ELSE 4
        END,
        CASE WHEN m.round_name GLOB 'Round [0-9]*' THEN CAST(substr(m.round_name, 7) AS INTEGER) ELSE 0 END ASC,
        m.match_number ASC
    `).bind(tournament.id).all();

    return Response.json({
      success: true,
      tournament,
      tournaments,
      matches: result.results || []
    });

  } catch (error) {
    console.error("Public bracket API error:", error);

    return Response.json(
      {
        success: false,
        message: "Unable to load tournament bracket"
      },
      { status: 500 }
    );
  }
}
