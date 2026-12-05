
import { isAdminRequest, json } from "./_auth.js";

export async function onRequest(context) {
  const { request, env } = context;

  if (!(await isAdminRequest(request, env))) {
    return json({ success: false, message: "Unauthorized. Please login again." }, 401);
  }

  if (!env.DB) {
    return json({ success: false, message: "Database binding DB is missing." }, 500);
  }

  try {
    // LOAD DASHBOARD DATA
    if (request.method === "GET") {
      const [players, tournaments, matches] = await Promise.all([
        env.DB.prepare(`
          SELECT id, display_name, gamer_tag, avatar_url, created_at
          FROM players ORDER BY id DESC
        `).all(),

        env.DB.prepare(`
          SELECT id, name, game, status, current_stage, created_at
          FROM tournaments ORDER BY id DESC
        `).all(),

        env.DB.prepare(`
          SELECT
            id, tournament_id, round_name, match_number,
            player1_id, player2_id, score1, score2,
            winner_id, status, next_match_id, next_slot, match_date
          FROM matches ORDER BY id DESC
        `).all()
      ]);

      return json({
        success: true,
        players: players.results || [],
        tournaments: tournaments.results || [],
        matches: matches.results || []
      });
    }

    if (request.method !== "POST") {
      return json({ success: false, message: "Method not allowed." }, 405);
    }

    const body = await request.json();
    const action = body.action;

    // ADD PLAYER
    if (action === "add_player") {
      const display_name = String(body.display_name || "").trim();
      const gamer_tag = String(body.gamer_tag || "").trim();
      const avatar_url = String(body.avatar_url || "").trim();

      if (!display_name || display_name.length > 80) {
        return json({ success: false, message: "Enter a valid player name (maximum 80 characters)." }, 400);
      }

      if (gamer_tag.length > 80 || avatar_url.length > 500) {
        return json({ success: false, message: "Player details are too long." }, 400);
      }

      if (avatar_url) {
        try {
          const url = new URL(avatar_url);
          if (url.protocol !== "https:" && url.protocol !== "http:") {
            throw new Error("Invalid URL");
          }
        } catch {
          return json({ success: false, message: "Enter a valid profile photo URL." }, 400);
        }
      }

      const result = await env.DB.prepare(`
        INSERT INTO players (display_name, gamer_tag, avatar_url)
        VALUES (?, ?, ?)
      `).bind(display_name, gamer_tag || null, avatar_url || null).run();

      return json({
        success: true,
        message: "Player added successfully.",
        player_id: result.meta.last_row_id
      });
    }

    // CREATE TOURNAMENT
    if (action === "create_tournament") {
      const name = String(body.name || "").trim();
      const game = String(body.game || "").trim();
      const status = String(body.status || "upcoming");
      const current_stage = String(body.current_stage || "Round 1");

      const allowedStatuses = ["upcoming", "live", "completed"];
      const allowedStages = [
        "Round 1",
        "Round of 16",
        "Quarter Final",
        "Semi Final",
        "Final",
        "Completed"
      ];

      if (!name || !game || name.length > 100 || game.length > 60) {
        return json({ success: false, message: "Enter a valid tournament name and game." }, 400);
      }

      if (!allowedStatuses.includes(status) || !allowedStages.includes(current_stage)) {
        return json({ success: false, message: "Invalid tournament status or stage." }, 400);
      }

      const result = await env.DB.prepare(`
        INSERT INTO tournaments (name, game, status, current_stage)
        VALUES (?, ?, ?, ?)
      `).bind(name, game, status, current_stage).run();

      return json({
        success: true,
        message: "Tournament created successfully.",
        tournament_id: result.meta.last_row_id
      });
    }

    // CREATE MATCH
    if (action === "create_match") {
      const tournament_id = Number(body.tournament_id);
      const match_number = Number(body.match_number);
      const player1_id = Number(body.player1_id);
      const player2_id = Number(body.player2_id);
      const round_name = String(body.round_name || "").trim();
      const match_date = body.match_date ? String(body.match_date) : null;

      const allowedRounds = [
        "Round 1",
        "Round of 16",
        "Quarter Final",
        "Semi Final",
        "Final"
      ];

      if (
        !Number.isInteger(tournament_id) || tournament_id < 1 ||
        !Number.isInteger(match_number) || match_number < 1 ||
        !Number.isInteger(player1_id) || player1_id < 1 ||
        !Number.isInteger(player2_id) || player2_id < 1 ||
        player1_id === player2_id ||
        !allowedRounds.includes(round_name)
      ) {
        return json({ success: false, message: "Check tournament, round, match number and both players." }, 400);
      }

      const tournament = await env.DB.prepare(
        "SELECT id FROM tournaments WHERE id = ?"
      ).bind(tournament_id).first();

      if (!tournament) {
        return json({ success: false, message: "Tournament not found." }, 404);
      }

      const [p1, p2] = await Promise.all([
        env.DB.prepare("SELECT id FROM players WHERE id = ?").bind(player1_id).first(),
        env.DB.prepare("SELECT id FROM players WHERE id = ?").bind(player2_id).first()
      ]);

      if (!p1 || !p2) {
        return json({ success: false, message: "One or both players were not found." }, 404);
      }

      const result = await env.DB.prepare(`
        INSERT INTO matches (
          tournament_id, round_name, match_number,
          player1_id, player2_id, match_date, status
        )
        VALUES (?, ?, ?, ?, ?, ?, 'upcoming')
      `).bind(
        tournament_id,
        round_name,
        match_number,
        player1_id,
        player2_id,
        match_date
      ).run();

      await env.DB.batch([
        env.DB.prepare(`
          INSERT OR IGNORE INTO tournament_players (tournament_id, player_id)
          VALUES (?, ?)
        `).bind(tournament_id, player1_id),

        env.DB.prepare(`
          INSERT OR IGNORE INTO tournament_players (tournament_id, player_id)
          VALUES (?, ?)
        `).bind(tournament_id, player2_id)
      ]);

      return json({
        success: true,
        message: "Match created successfully.",
        match_id: result.meta.last_row_id
      });
    }

    // SAVE RESULT
    if (action === "save_result") {
      const match_id = Number(body.match_id);
      const score1 = Number(body.score1);
      const score2 = Number(body.score2);

      if (
        !Number.isInteger(match_id) || match_id < 1 ||
        !Number.isInteger(score1) || score1 < 0 ||
        !Number.isInteger(score2) || score2 < 0 ||
        score1 === score2
      ) {
        return json({ success: false, message: "Enter valid scores. A match cannot end in a tie." }, 400);
      }

      const match = await env.DB.prepare(`
        SELECT id, tournament_id, player1_id, player2_id,
               next_match_id, next_slot
        FROM matches WHERE id = ?
      `).bind(match_id).first();

      if (!match) {
        return json({ success: false, message: "Match not found." }, 404);
      }

      if (!match.player1_id || !match.player2_id) {
        return json({ success: false, message: "Both match players must be assigned first." }, 400);
      }

      const winner_id = score1 > score2
        ? match.player1_id
        : match.player2_id;

      await env.DB.prepare(`
        UPDATE matches
        SET score1 = ?, score2 = ?, winner_id = ?, status = 'completed'
        WHERE id = ?
      `).bind(score1, score2, winner_id, match_id).run();

      // Advance winner if this match is linked to a next-round match.
      if (match.next_match_id && [1, 2].includes(Number(match.next_slot))) {
        const nextMatch = await env.DB.prepare(`
          SELECT id FROM matches WHERE id = ? AND tournament_id = ?
        `).bind(match.next_match_id, match.tournament_id).first();

        if (nextMatch) {
          if (Number(match.next_slot) === 1) {
            await env.DB.prepare(`
              UPDATE matches SET player1_id = ? WHERE id = ?
            `).bind(winner_id, match.next_match_id).run();
          } else {
            await env.DB.prepare(`
              UPDATE matches SET player2_id = ? WHERE id = ?
            `).bind(winner_id, match.next_match_id).run();
          }
        }
      }

      return json({
        success: true,
        message: "Result saved successfully.",
        winner_id
      });
    }

    return json({ success: false, message: "Unknown action." }, 400);

  } catch (error) {
    console.error("HITMAN ARENA manage API error:", error);
    return json({
      success: false,
      message: "Server error while processing the request."
    }, 500);
  }
}
