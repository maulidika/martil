// Phase of the game screen between and during games, as a pure reducer plus pure helpers (no React, no store, no timers).
// The server (socket/gameFlow.js beginGame) sends game_countdown → game_dealing → game_started; after a game it sends game_over
// (and set_over after the last one). This module turns those events into one `phase` value and answers "what is on screen at
// time `now`" for the countdown digit, the dealing animation and the hand sort. Every helper takes the time as an argument.
//
//   playing    normal play (also the state before any game)
//   countdown  4-3-2-1 before a game, then the empty table until dealing starts (the digit is gone, the phase goes on)
//   dealing    cards fly to the seats, the hand stays in dealing order for SHUFFLE_HOLD_MS, then it sorts (the last `sortMs`)
//   ending     a game just ended: WIN mark and the last cards stay on the table
//   score      provisional scoreboard (points so far); the next game's countdown follows
//
// Durations in the server events are used as they arrive. The defaults below are only for a missing value; the ones with a
// server twin (COUNTDOWN_MS, ENDING_MS + SCORE_MS = SCORE_GAP_MS) are kept equal by tests/parity. The numbers come from the
// reference video (frames at 10 fps): countdown digits 4-3-2-1 for 4 s, then the table stays empty 1.2 s before the first card.

export const PHASES = Object.freeze(['playing', 'countdown', 'dealing', 'ending', 'score'])

/** Default length of the countdown digits when game_countdown carries no durationMs (server: COUNTDOWN_MS). */
export const COUNTDOWN_MS = 4000
/** How long the WIN mark and the last cards stay before the scoreboard (ENDING_MS + SCORE_MS = server SCORE_GAP_MS). */
export const ENDING_MS = 2500
/** How long the provisional scoreboard shows before the next countdown (the points count up during its first part, see utils/standings.js). */
export const SCORE_MS = 6000
/** After the last game of a Set: how long the table stays before the Result page (the whole ending + score time). */
export const FINAL_VIEW_MS = ENDING_MS + SCORE_MS
/** Time one dealt card needs to fly from the middle to a seat. */
export const CARD_FLIGHT_MS = 380
/** Gap between two dealt cards leaving the middle (reference video: about 65 ms; shorter only if the phase is too short for it). */
export const DEAL_STAGGER_MS = 65
/** After the last card lands the dealt hand stays in dealing order this long, then sorts at once (reference video: about 0.8 s). */
export const SHUFFLE_HOLD_MS = 800
/** Cards per player (a hand); only a default when the game state does not say. */
export const CARDS_PER_HAND = 13

export const INITIAL_PHASE = Object.freeze({
  phase: 'playing',
  gameNumber: null,
  at: 0,            // when the phase began (client clock, ms)
  durationMs: 0,    // countdown or dealing length (0 for the other phases)
  sortMs: 0,        // dealing only: the hand sorts during the last sortMs
  final: false,     // the game that is ending was the last of the Set (set_over arrived)
  over: null,       // data of the game that ended: { winnerId, scores, setScores }
})

const num = (v, fallback) => (Number.isFinite(v) && v >= 0 ? v : fallback)

/**
 * @param {typeof INITIAL_PHASE} state
 * @param {{type: string, now?: number}} action
 *   COUNTDOWN { gameNumber, durationMs? }   DEALING { gameNumber, durationMs, sortMs }
 *   GAME_OVER { winnerId, scores, setScores }   SCORE   SET_OVER   STARTED { gameNumber }   RESET
 * Returns the same object when nothing changes (so a store can skip the update).
 */
export function phaseReducer(state = INITIAL_PHASE, action = {}) {
  const now = num(action.now, 0)
  switch (action.type) {
    case 'COUNTDOWN':
      return { ...state, phase: 'countdown', gameNumber: action.gameNumber ?? state.gameNumber, at: now,
        durationMs: num(action.durationMs, COUNTDOWN_MS), sortMs: 0, final: false }
    case 'DEALING': {
      const durationMs = num(action.durationMs, 0)
      return { ...state, phase: 'dealing', gameNumber: action.gameNumber ?? state.gameNumber, at: now,
        durationMs, sortMs: Math.min(num(action.sortMs, 0), durationMs), final: false }
    }
    case 'GAME_OVER':
      return { ...state, phase: 'ending', at: now, durationMs: 0, sortMs: 0, final: false,
        over: { winnerId: action.winnerId ?? null, scores: action.scores ?? [], setScores: action.setScores ?? {} } }
    case 'SCORE':
      // Only the ending → score step exists; a late timer from an older game must not pull a newer phase back.
      return state.phase === 'ending' ? { ...state, phase: 'score', at: now } : state
    case 'SET_OVER':
      return state.final ? state : { ...state, final: true }
    case 'STARTED':
      return { ...INITIAL_PHASE, gameNumber: action.gameNumber ?? state.gameNumber, at: now }
    case 'RESET':
      return INITIAL_PHASE
    default:
      return state
  }
}

/** game_state is held back (not applied) while the screen shows the old game's end or the countdown; dealing and playing apply it at once. */
export const holdsGameState = (phase) => phase === 'ending' || phase === 'score' || phase === 'countdown'

const elapsedOf = (state, now) => Math.max(0, num(now, 0) - num(state.at, 0))

/** The digit to show during the countdown: 4, 3, 2, 1 (one per second of durationMs). null once the digits are done (the empty table
 *  that follows) and outside the countdown. */
export function countdownDigit(state, now) {
  if (state.phase !== 'countdown') return null
  const elapsed = elapsedOf(state, now)
  if (elapsed >= state.durationMs) return null
  return Math.max(1, Math.ceil((state.durationMs - elapsed) / 1000))
}

/** Seats in dealing order: `playerIds` (seat order) rotated to begin at `startId`. An unknown startId keeps the seat order. */
export function dealOrder(playerIds, startId) {
  const ids = [...(playerIds || [])]
  const i = ids.indexOf(startId)
  return i <= 0 ? ids : [...ids.slice(i), ...ids.slice(0, i)]
}

/**
 * Timeline of the dealing: card k (0-based) goes to order[k % players]. The phase is flight, then SHUFFLE_HOLD_MS with the dealt
 * hand unsorted, then the last `sortMs` with it sorted. Cards leave DEAL_STAGGER_MS apart (less only when the flying part
 * durationMs - sortMs - holdMs is too short for that) and each takes CARD_FLIGHT_MS.
 */
export function dealPlan({ playerIds, startId, cardsEach = CARDS_PER_HAND, durationMs, sortMs = 0, holdMs = SHUFFLE_HOLD_MS }) {
  const order = dealOrder(playerIds, startId)
  const total = order.length * cardsEach
  const flyMs = Math.max(0, durationMs - sortMs - holdMs)
  const flight = Math.min(CARD_FLIGHT_MS, flyMs)
  const stagger = total > 1 ? Math.min(DEAL_STAGGER_MS, Math.max(0, flyMs - flight) / (total - 1)) : 0
  const cards = Array.from({ length: total }, (_, k) => {
    const launchAt = k * stagger
    return { k, playerId: order[k % order.length], index: Math.floor(k / order.length), launchAt, landAt: launchAt + flight }
  })
  return { order, total, cardsEach, flyMs, sortAt: Math.max(flyMs, durationMs - sortMs), cards }
}

/** Cards that have landed per player after `elapsedMs` of dealing: { [playerId]: n }. */
export function dealtCounts(plan, elapsedMs) {
  const out = Object.fromEntries(plan.order.map((id) => [id, 0]))
  for (const c of plan.cards) if (c.landAt <= elapsedMs) out[c.playerId] += 1
  return out
}

/** Cards in the air at `elapsedMs`: [{ k, playerId, index, progress }] with progress 0..1 (flight completed). */
export function cardsInFlight(plan, elapsedMs) {
  const flight = plan.cards.length ? plan.cards[0].landAt - plan.cards[0].launchAt : 0
  return plan.cards
    .filter((c) => c.launchAt <= elapsedMs && elapsedMs < c.landAt)
    .map((c) => ({ k: c.k, playerId: c.playerId, index: c.index, progress: flight > 0 ? (elapsedMs - c.launchAt) / flight : 1 }))
}

/** True once the dealt hands are shown sorted: the last `sortMs` of the dealing and everything after it. */
export function handSorted(state, now) {
  if (state.phase !== 'dealing') return true
  return elapsedOf(state, now) >= state.durationMs - state.sortMs
}

/** The hand in the order it is dealt (a fixed, repeatable mix of the sorted hand, different per game), before it sorts. */
export function dealtHand(sortedHand, seed = 0) {
  const key = (c, i) => { let h = (2166136261 ^ (seed + 1)) >>> 0; for (const ch of `${c.id ?? c}:${i}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
  return sortedHand.map((c, i) => ({ c, h: key(c, i) })).sort((a, b) => a.h - b.h || 0).map((x) => x.c)
}
