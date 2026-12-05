
export async function onRequest({ request, env }) {
  if (request.method !== "GET") {
    return Response.json(
      { success: false, message: "Method not allowed" },
      { status: 405 }
    );
  }

  try {
    const url = new URL(request.url);
    const requestedId = Number(url.searchParams.get("tournament_id"));

    let tournament;

    if (Number.isInteger(requestedId) && requestedId > 0) {
      tournament = await env.DB.prepare(`
        SELECT id, name, game, status, current_stage
        FROM tournaments
        WHERE id = ?
      `).bind(requestedId).first();
    } else {
      tournament = await env.DB.prepare(`
        SELECT id, name, game, status, current_stage
        FROM tournaments
        ORDER BY id DESC
        LIMIT 1
      `).first();
    }

    if (!tournament) {
      return Response.json({
        success: true,
        tournament: null,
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
        p1.avatar_url AS player1_avatar,

        p2.display_name AS player2_name,
        p2.avatar_url AS player2_avatar,

        w.display_name AS winner_name

      FROM matches m

      LEFT JOIN players p1 ON p1.id = m.player1_id
      LEFT JOIN players p2 ON p2.id = m.player2_id
      LEFT JOIN players w ON w.id = m.winner_id

      WHERE m.tournament_id = ?

      ORDER BY
        CASE m.round_name
          WHEN 'Round of 16' THEN 1
          WHEN 'Round 1' THEN 2
          WHEN 'Quarter Final' THEN 3
          WHEN 'Semi Final' THEN 4
          WHEN 'Final' THEN 5
          ELSE 6
        END,
        m.match_number ASC
    `).bind(tournament.id).all();

    return Response.json({
      success: true,
      tournament,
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
