
import { isAdminRequest, json } from "./_auth.js";

const allowedStages = [
  "Round 1",
  "Round of 16",
  "Quarter Final",
  "Semi Final",
  "Final",
  "Completed"
];

function validUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol);
  } catch {
    return false;
  }
}

export async function onRequest({ request, env }) {
  if (!await isAdminRequest(request, env)) {
    return json({ success: false, message: "Unauthorized" }, 401);
  }

  // Backward-compatible schema upgrade: existing tournaments default to single elimination.
  try {
    await env.DB.prepare("ALTER TABLE tournaments ADD COLUMN format TEXT NOT NULL DEFAULT 'single_elimination'").run();
  } catch (error) {
    // The column already exists; continue without changing existing tournament data.
  }

  if (request.method === "GET") {
    try {
      const [players, tournaments, matches] = await Promise.all([
        env.DB.prepare("SELECT * FROM players ORDER BY id DESC").all(),
        env.DB.prepare("SELECT * FROM tournaments ORDER BY id DESC").all(),
        env.DB.prepare("SELECT * FROM matches ORDER BY id DESC").all()
      ]);

      return json({
        success: true,
        players: players.results || [],
        tournaments: tournaments.results || [],
        matches: matches.results || []
      });
    } catch (error) {
      console.error("Manage GET error:", error);
      return json({ success: false, message: "Unable to load data" }, 500);
    }
  }

  if (request.method !== "POST") {
    return json({ success: false, message: "Method not allowed" }, 405);
  }

  try {
    const data = await request.json();
    const action = data.action;

    // ADD PLAYER
    if (action === "add_player") {
      const name = String(data.display_name || "").trim();
      const mobile = String(data.mobile_number || "").replace(/\D/g, "");
      if (!name || name.length > 80) return json({ success: false, message: "Enter a valid player name" }, 400);
      if (!/^\d{10}$/.test(mobile)) return json({ success: false, message: "Enter a valid 10-digit mobile number" }, 400);

      const result = await env.DB.prepare(`
        INSERT INTO players (display_name, mobile_number, gamer_tag, avatar_url, instagram_url)
        VALUES (?, ?, NULL, NULL, NULL)
      `).bind(name, mobile).run();

      return json({ success: true, message: "Player added successfully", id: result.meta?.last_row_id });
    }

    // UPDATE PLAYER
    if (action === "update_player") {
      const playerId = Number(data.player_id);
      const name = String(data.display_name || "").trim();
      const mobile = String(data.mobile_number || "").replace(/\D/g, "");
      if (!Number.isInteger(playerId) || playerId < 1) return json({ success: false, message: "Invalid player" }, 400);
      if (!name || name.length > 80) return json({ success: false, message: "Enter a valid player name" }, 400);
      if (!/^\d{10}$/.test(mobile)) return json({ success: false, message: "Enter a valid 10-digit mobile number" }, 400);

      const player = await env.DB.prepare("SELECT id FROM players WHERE id = ?").bind(playerId).first();
      if (!player) return json({ success: false, message: "Player not found" }, 404);

      await env.DB.prepare(`
        UPDATE players
        SET display_name = ?, mobile_number = ?, gamer_tag = NULL, avatar_url = NULL, instagram_url = NULL
        WHERE id = ?
      `).bind(name, mobile, playerId).run();

      return json({ success: true, message: "Player updated successfully" });
    }

    // DELETE PLAYER
    if (action === "delete_player") {
      const playerId = Number(data.player_id);

      if (!Number.isInteger(playerId) || playerId < 1) {
        return json({ success: false, message: "Invalid player" }, 400);
      }

      const player = await env.DB.prepare(
        "SELECT id FROM players WHERE id = ?"
      ).bind(playerId).first();

      if (!player) {
        return json({ success: false, message: "Player not found" }, 404);
      }

      const linkedMatch = await env.DB.prepare(`
        SELECT id FROM matches
        WHERE player1_id = ?
           OR player2_id = ?
           OR winner_id = ?
        LIMIT 1
      `).bind(playerId, playerId, playerId).first();

      if (linkedMatch) {
        return json({
          success: false,
          message: "This player is linked to an existing match and cannot be deleted."
        }, 400);
      }

      await env.DB.prepare(
        "DELETE FROM tournament_players WHERE player_id = ?"
      ).bind(playerId).run();

      await env.DB.prepare(
        "DELETE FROM players WHERE id = ?"
      ).bind(playerId).run();

      return json({
        success: true,
        message: "Player deleted successfully"
      });
    }

    // CREATE TOURNAMENT
    if (action === "create_tournament") {
      const name = String(data.name || "").trim();
      const game = String(data.game || "").trim();
      const status = String(data.status || "upcoming");
      const stage = String(data.current_stage || "Round 1");
      const format = String(data.format || "single_elimination");
      const poster = String(data.poster_url || "").trim();

      if (!["single_elimination", "double_elimination", "round_robin", "swiss"].includes(format)) {
        return json({ success: false, message: "Select a valid tournament format" }, 400);
      }

      if (!name || !game || name.length > 100 || game.length > 60) {
        return json({ success: false, message: "Enter a valid tournament name and game" }, 400);
      }

      if (!["upcoming", "live", "completed"].includes(status)) {
        return json({ success: false, message: "Invalid tournament status" }, 400);
      }

      if (!allowedStages.includes(stage)) {
        return json({ success: false, message: "Invalid tournament stage" }, 400);
      }

      if (!validUrl(poster)) {
        return json({ success: false, message: "Enter a valid poster image URL" }, 400);
      }

      const result = await env.DB.prepare(`
        INSERT INTO tournaments (
          name, game, status, current_stage, poster_url, format
        )
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(
        name,
        game,
        status,
        stage,
        poster || null,
        format
      ).run();

      return json({
        success: true,
        message: "Tournament created successfully",
        id: result.meta?.last_row_id
      });
    }

    // UPDATE TOURNAMENT
    if (action === "update_tournament") {
      const tournamentId = Number(data.tournament_id);
      const name = String(data.name || "").trim();
      const game = String(data.game || "").trim();
      const status = String(data.status || "upcoming");
      const stage = String(data.current_stage || "Round 1");
      const format = String(data.format || "single_elimination");
      const poster = String(data.poster_url || "").trim();

      if (!["single_elimination", "double_elimination", "round_robin", "swiss"].includes(format)) {
        return json({ success: false, message: "Select a valid tournament format" }, 400);
      }
      if (!Number.isInteger(tournamentId) || tournamentId < 1) return json({ success: false, message: "Invalid tournament" }, 400);
      if (!name || !game || name.length > 100 || game.length > 60) return json({ success: false, message: "Enter a valid tournament name and game" }, 400);
      if (!["upcoming", "live", "completed"].includes(status)) return json({ success: false, message: "Invalid tournament status" }, 400);
      if (!allowedStages.includes(stage)) return json({ success: false, message: "Invalid tournament stage" }, 400);
      if (!validUrl(poster)) return json({ success: false, message: "Enter a valid poster image URL" }, 400);

      const existing = await env.DB.prepare("SELECT id FROM tournaments WHERE id = ?").bind(tournamentId).first();
      if (!existing) return json({ success: false, message: "Tournament not found" }, 404);

      const existingMatch = await env.DB.prepare("SELECT id FROM matches WHERE tournament_id = ? LIMIT 1").bind(tournamentId).first();
      const currentTournament = await env.DB.prepare("SELECT format FROM tournaments WHERE id = ?").bind(tournamentId).first();
      if (existingMatch && currentTournament?.format !== format) {
        return json({ success: false, message: "Tournament format cannot be changed after fixtures are created. Existing match history is protected." }, 400);
      }

      await env.DB.prepare(`
        UPDATE tournaments SET name = ?, game = ?, status = ?, current_stage = ?, poster_url = ?, format = ?
        WHERE id = ?
      `).bind(name, game, status, stage, poster || null, format, tournamentId).run();

      return json({ success: true, message: "Tournament updated successfully" });
    }

    // DELETE TOURNAMENT (only when no matches are linked)
    if (action === "delete_tournament") {
      const tournamentId = Number(data.tournament_id);
      if (!Number.isInteger(tournamentId) || tournamentId < 1) return json({ success: false, message: "Invalid tournament" }, 400);

      const existing = await env.DB.prepare("SELECT id FROM tournaments WHERE id = ?").bind(tournamentId).first();
      if (!existing) return json({ success: false, message: "Tournament not found" }, 404);

      const linkedMatch = await env.DB.prepare("SELECT id FROM matches WHERE tournament_id = ? LIMIT 1").bind(tournamentId).first();
      if (linkedMatch) return json({ success: false, message: "This tournament has matches linked to it and cannot be deleted. Keep its match history safe." }, 400);

      await env.DB.prepare("DELETE FROM tournament_players WHERE tournament_id = ?").bind(tournamentId).run();
      await env.DB.prepare("DELETE FROM tournaments WHERE id = ?").bind(tournamentId).run();
      return json({ success: true, message: "Tournament deleted successfully" });
    }

    // CREATE MATCH
    if (action === "create_match") {
      const tournamentId = Number(data.tournament_id);
      const matchNumber = Number(data.match_number);
      const player1Id = Number(data.player1_id);
      const player2Id = Number(data.player2_id);
      const roundName = String(data.round_name || "").trim();
      const matchDate = String(data.match_date || "").trim();

      if (
        !Number.isInteger(tournamentId) || tournamentId < 1 ||
        !Number.isInteger(matchNumber) || matchNumber < 1 ||
        !Number.isInteger(player1Id) || player1Id < 1 ||
        !Number.isInteger(player2Id) || player2Id < 1 ||
        player1Id === player2Id ||
        !roundName || roundName.length > 50
      ) {
        return json({ success: false, message: "Check the match details" }, 400);
      }

      const tournament = await env.DB.prepare(
        "SELECT id FROM tournaments WHERE id = ?"
      ).bind(tournamentId).first();

      if (!tournament) {
        return json({ success: false, message: "Tournament not found" }, 404);
      }

      const players = await env.DB.prepare(`
        SELECT id FROM players WHERE id IN (?, ?)
      `).bind(player1Id, player2Id).all();

      if ((players.results || []).length !== 2) {
        return json({ success: false, message: "One or both players not found" }, 404);
      }

      const result = await env.DB.prepare(`
        INSERT INTO matches (
          tournament_id, round_name, match_number,
          player1_id, player2_id, match_date
        )
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(
        tournamentId,
        roundName,
        matchNumber,
        player1Id,
        player2Id,
        matchDate || null
      ).run();

      await Promise.all([
        env.DB.prepare(`
          INSERT OR IGNORE INTO tournament_players (tournament_id, player_id)
          VALUES (?, ?)
        `).bind(tournamentId, player1Id).run(),

        env.DB.prepare(`
          INSERT OR IGNORE INTO tournament_players (tournament_id, player_id)
          VALUES (?, ?)
        `).bind(tournamentId, player2Id).run()
      ]);

      return json({
        success: true,
        message: "Match created successfully",
        id: result.meta?.last_row_id
      });
    }

    // UPDATE MATCH (upcoming fixtures only; preserve live/completed history)
    if (action === "update_match") {
      const matchId = Number(data.match_id);
      const tournamentId = Number(data.tournament_id);
      const matchNumber = Number(data.match_number);
      const player1Id = Number(data.player1_id);
      const player2Id = Number(data.player2_id);
      const roundName = String(data.round_name || "").trim();
      const matchDate = String(data.match_date || "").trim();

      if (!Number.isInteger(matchId) || matchId < 1 ||
          !Number.isInteger(tournamentId) || tournamentId < 1 ||
          !Number.isInteger(matchNumber) || matchNumber < 1 ||
          !Number.isInteger(player1Id) || player1Id < 1 ||
          !Number.isInteger(player2Id) || player2Id < 1 ||
          player1Id === player2Id || !/^(?:Round (?:[1-9]|[1-9][0-9]|100)|Winners Bracket - Round (?:[1-9]|[1-9][0-9]|100)|Losers Bracket - Round (?:[1-9]|[1-9][0-9]|100)|Grand Final)$/.test(roundName)) {
        return json({ success: false, message: "Check the match details" }, 400);
      }

      const match = await env.DB.prepare("SELECT * FROM matches WHERE id = ?").bind(matchId).first();
      if (!match) return json({ success: false, message: "Match not found" }, 404);
      if (!["upcoming", "completed"].includes(match.status)) return json({ success: false, message: "Live matches cannot be edited. End the match first." }, 400);
      if (match.status === "completed") {
        if (Number(match.tournament_id) !== tournamentId) return json({ success: false, message: "A completed match cannot be moved to another tournament." }, 400);
        if (![player1Id, player2Id].includes(Number(match.winner_id))) return json({ success: false, message: "The existing winner must remain one of the two players in a completed match." }, 400);
      }

      const tournament = await env.DB.prepare("SELECT id FROM tournaments WHERE id = ?").bind(tournamentId).first();
      if (!tournament) return json({ success: false, message: "Tournament not found" }, 404);
      const playerRows = await env.DB.prepare("SELECT id FROM players WHERE id IN (?, ?)").bind(player1Id, player2Id).all();
      if ((playerRows.results || []).length !== 2) return json({ success: false, message: "One or both players not found" }, 404);

      await env.DB.prepare(`
        UPDATE matches
        SET tournament_id = ?, round_name = ?, match_number = ?,
            player1_id = ?, player2_id = ?, match_date = ?
        WHERE id = ?
      `).bind(tournamentId, roundName, matchNumber, player1Id, player2Id, matchDate || null, matchId).run();

      await Promise.all([
        env.DB.prepare("INSERT OR IGNORE INTO tournament_players (tournament_id, player_id) VALUES (?, ?)").bind(tournamentId, player1Id).run(),
        env.DB.prepare("INSERT OR IGNORE INTO tournament_players (tournament_id, player_id) VALUES (?, ?)").bind(tournamentId, player2Id).run()
      ]);
      return json({ success: true, message: "Match updated successfully" });
    }

    // DELETE MATCH (upcoming fixtures only; protect bracket links/history)
    if (action === "delete_match") {
      const matchId = Number(data.match_id);
      if (!Number.isInteger(matchId) || matchId < 1) return json({ success: false, message: "Invalid match" }, 400);
      const match = await env.DB.prepare("SELECT * FROM matches WHERE id = ?").bind(matchId).first();
      if (!match) return json({ success: false, message: "Match not found" }, 404);
      if (match.status === "live") return json({ success: false, message: "Live matches cannot be deleted. End the match first." }, 400);
      const linked = await env.DB.prepare("SELECT id FROM matches WHERE next_match_id = ? LIMIT 1").bind(matchId).first();
      if (linked || match.next_match_id) return json({ success: false, message: "This match is connected to another fixture. Remove or correct the bracket link first; match history is protected." }, 400);
      await env.DB.prepare("DELETE FROM matches WHERE id = ?").bind(matchId).run();
      return json({ success: true, message: "Match deleted successfully" });
    }

    // START MATCH
    if (action === "start_match") {
      const matchId = Number(data.match_id);

      if (!Number.isInteger(matchId) || matchId < 1) {
        return json({ success: false, message: "Invalid match" }, 400);
      }

      const match = await env.DB.prepare(
        "SELECT * FROM matches WHERE id = ?"
      ).bind(matchId).first();

      if (!match) {
        return json({ success: false, message: "Match not found" }, 404);
      }

      if (!match.player1_id || !match.player2_id) {
        return json({ success: false, message: "Both players must be assigned first" }, 400);
      }

      if (match.status === "completed") {
        return json({ success: false, message: "This match is already completed" }, 400);
      }

      if (match.status === "live") {
        return json({ success: true, message: "Match is already live" });
      }

      await env.DB.prepare(`
        UPDATE matches SET status = 'live' WHERE id = ?
      `).bind(matchId).run();

      await env.DB.prepare(`
        UPDATE tournaments SET status = 'live' WHERE id = ?
      `).bind(match.tournament_id).run();

      return json({
        success: true,
        message: "Match started successfully"
      });
    }

    // DECLARE WINNER AND END MATCH
    if (action === "declare_winner") {
      const matchId = Number(data.match_id);
      const winnerId = Number(data.winner_id);

      if (
        !Number.isInteger(matchId) || matchId < 1 ||
        !Number.isInteger(winnerId) || winnerId < 1
      ) {
        return json({ success: false, message: "Select a valid winner" }, 400);
      }

      const match = await env.DB.prepare(
        "SELECT * FROM matches WHERE id = ?"
      ).bind(matchId).first();

      if (!match) {
        return json({ success: false, message: "Match not found" }, 404);
      }

      if (!match.player1_id || !match.player2_id) {
        return json({ success: false, message: "Both players must be assigned first" }, 400);
      }

      if (![Number(match.player1_id), Number(match.player2_id)].includes(winnerId)) {
        return json({ success: false, message: "Winner must be one of the match players" }, 400);
      }

      if (match.status === "completed") {
        return json({ success: false, message: "This match is already completed" }, 400);
      }

      await env.DB.prepare(`
        UPDATE matches
        SET winner_id = ?, status = 'completed'
        WHERE id = ?
      `).bind(winnerId, matchId).run();

      // Advance winner to the linked next match.
      if (match.next_match_id && [1, 2].includes(Number(match.next_slot))) {
        const nextMatch = await env.DB.prepare(`
          SELECT id FROM matches
          WHERE id = ? AND tournament_id = ?
        `).bind(match.next_match_id, match.tournament_id).first();

        if (nextMatch) {
          if (Number(match.next_slot) === 1) {
            await env.DB.prepare(`
              UPDATE matches SET player1_id = ? WHERE id = ?
            `).bind(winnerId, nextMatch.id).run();
          } else {
            await env.DB.prepare(`
              UPDATE matches SET player2_id = ? WHERE id = ?
            `).bind(winnerId, nextMatch.id).run();
          }
        }
      }

      return json({
        success: true,
        message: "Match ended and winner declared successfully",
        winner_id: winnerId
      });
    }

    return json({ success: false, message: "Unknown action" }, 400);

  } catch (error) {
    console.error("Manage API error:", error);
    return json({
      success: false,
      message: "Something went wrong. Please try again."
    }, 500);
  }
}
