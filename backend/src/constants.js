'use strict';

/**
 * Game and Room constants: ONE definition for the whole backend.
 * The frontend still repeats a few of them as literals (the player count, the games-per-set choices, the code length,
 * the 30 s turn timer); tests/constants.sim.js fails when the two sides disagree.
 * The error code NEED_4_PLAYERS keeps its name: it is part of the client protocol (PLAYERS_PER_ROOM is its value).
 */
// Start sequence of a game: game_countdown → (empty table) → game_dealing → game_started. Between two games the clients first show the
// winner and a scoreboard (SCORE_GAP_MS), then the same sequence runs, so the whole gap is SCORE_GAP_MS + FIRST_GAME_DELAY_MS.
// Numbers measured from the reference video (frames, 10 fps): countdown 4 s (digits 4-3-2-1), empty table 1.2 s, dealing about 4.7 s
// (cards fly about 3.7 s, the dealt hand stays unsorted 0.8 s, then it sorts), winner + scoreboard about 8.5 s.
const COUNTDOWN_MS = 4000;
const TABLE_EMPTY_MS = 1200; // after the countdown digit vanishes, before the first card is dealt
const DEALING_AT_MS = COUNTDOWN_MS + TABLE_EMPTY_MS;   // game_countdown → game_dealing
const DEALING_MS = 4700;   // the whole dealing phase: cards fly to the seats, the hand stays unsorted, then it sorts during the last SORT_MS
const SORT_MS = 200;
const SCORE_GAP_MS = 8500; // game_over → game_countdown (winner mark about 2.5 s, then the scoreboard about 6 s on the clients)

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
  /** Length of the countdown digits on the clients (game_countdown.durationMs). */
  COUNTDOWN_MS,
  /** Empty table between the end of the countdown digits and game_dealing. */
  TABLE_EMPTY_MS,
  /** game_countdown → game_dealing (countdown + empty table). */
  DEALING_AT_MS,
  /** game_dealing → game_started (cards are dealt; the turn timer starts only at game_started). */
  DEALING_MS,
  /** Part of DEALING_MS (its end) in which the clients sort the dealt hands. */
  SORT_MS,
  /** game_over → game_countdown of the next game. */
  SCORE_GAP_MS,
  /** Delay between start_game and game_started for the first game of a Set. */
  FIRST_GAME_DELAY_MS: DEALING_AT_MS + DEALING_MS,
  /** Delay between game_over and game_started for every following game of a Set. */
  GAME_GAP_MS: SCORE_GAP_MS + DEALING_AT_MS + DEALING_MS,
});
