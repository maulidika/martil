'use strict';

/**
 * Game and Room constants: ONE definition for the whole backend.
 * The frontend still repeats a few of them as literals (the player count, the games-per-set choices, the code length,
 * the 30 s turn timer); tests/constants.sim.js fails when the two sides disagree.
 * The error code NEED_4_PLAYERS keeps its name: it is part of the client protocol (PLAYERS_PER_ROOM is its value).
 */
// Start sequence of a game: game_countdown → game_dealing → game_started. Between two games the clients first show the winner
// and a provisional scoreboard (SCORE_GAP_MS), then the same sequence runs, so the whole gap is SCORE_GAP_MS + FIRST_GAME_DELAY_MS.
const COUNTDOWN_MS = 3000;
const DEALING_MS = 5000;   // the whole dealing phase: cards fly to the seats, then the hands sort during the last SORT_MS
const SORT_MS = 1000;
const SCORE_GAP_MS = 5500; // game_over → game_countdown (winner mark + scoreboard on the clients)

module.exports = Object.freeze({
  /** A Room holds exactly this many players; a game starts only with all of them. */
  PLAYERS_PER_ROOM: 4,
  /** Length of a Room code (upper-case letters and digits). */
  ROOM_CODE_LENGTH: 6,
  /** Games per set a Room can be created with. */
  ALLOWED_MAX_GAMES: Object.freeze([3, 4, 5]),
  DEFAULT_MAX_GAMES: 4,
  /** Time a player has for one turn before the server skips them. */
  TURN_TIMEOUT_MS: 30_000,
  /** game_countdown → game_dealing. */
  COUNTDOWN_MS,
  /** game_dealing → game_started (cards are dealt; the turn timer starts only at game_started). */
  DEALING_MS,
  /** Part of DEALING_MS (its end) in which the clients sort the dealt hands. */
  SORT_MS,
  /** game_over → game_countdown of the next game. */
  SCORE_GAP_MS,
  /** Delay between start_game and game_started for the first game of a Set. */
  FIRST_GAME_DELAY_MS: COUNTDOWN_MS + DEALING_MS,
  /** Delay between game_over and game_started for every following game of a Set. */
  GAME_GAP_MS: SCORE_GAP_MS + COUNTDOWN_MS + DEALING_MS,
});
