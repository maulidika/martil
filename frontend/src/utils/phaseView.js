// One pure function that says what the game table shows right now: GamePage only draws the returned view model.
// Input is the phase (utils/gamePhase.js), the clock, the public game state and what the event stream left behind
// (Pass marks, the last cards played). Nothing here reads a store, a timer or the DOM.
import { countdownDigit, dealPlan, dealtCounts, cardsInFlight, handSorted, CARDS_PER_HAND } from './gamePhase'
import { interimStandings, countedTotal } from './standings'
import { laneOf, shownCardCount } from './lanes'

/**
 * @param {object} a
 * @param {object} a.phase          phase state (phaseReducer)
 * @param {number} a.now            current time in ms (same clock as phase.at)
 * @param {object|null} a.gameState public game state (myHand, opponents, table, currentTurn, ...)
 * @param {string} a.myId
 * @param {string[]} a.seatOrderIds Room seat order
 * @param {string[]} a.passed       players with a Pass mark
 * @param {{playerId:string, combo:object}|null} a.lastPlay  last cards_played of the game that just ended
 * @param {Object<string, object>|null} a.lanes  each player's lane: the combo they last played near their seat (the store keeps it from the events;
 *   when absent it is read from the game state's table). A lane is cleared when its owner's turn starts.
 * @param {string|null} a.currentTurn
 */
export function deriveView({ phase, now, gameState, myId, seatOrderIds = [], passed = [], lastPlay = null, lanes = null, currentTurn = null }) {
  const name = phase?.phase || 'playing'
  const elapsed = Math.max(0, (now ?? 0) - (phase?.at ?? 0))
  const hand = gameState?.myHand || []
  const opponents = gameState?.opponents || []
  const everyone = [myId, ...opponents.map((o) => o.id)]
  const seatIds = seatOrderIds.length ? seatOrderIds : everyone
  const cardsEach = hand.length || opponents[0]?.cardCount || CARDS_PER_HAND

  const dealing = name === 'dealing'
  const plan = dealing ? dealPlan({ playerIds: seatIds, startId: myId, cardsEach, durationMs: phase.durationMs, sortMs: phase.sortMs }) : null
  const dealt = plan ? dealtCounts(plan, elapsed) : null
  const sorted = handSorted(phase, now)

  // The server sends no game_state after the winning play, so the held state still counts the winning cards as unplayed: the
  // winner has no cards left and neither a stack nor a hand is drawn for them. Their last cards lie in their lane until the scoreboard.
  const winnerId = name === 'ending' || name === 'score' ? phase.over?.winnerId ?? null : null

  // My own hand: hidden while nothing is dealt yet or the scoreboard shows, growing while dealing, whole otherwise.
  const myHand = name === 'countdown' || name === 'score' || (name === 'ending' && winnerId === myId) ? { mode: 'hidden', visibleCount: 0, sorted: true }
    : dealing ? { mode: sorted ? 'full' : 'partial', visibleCount: sorted ? hand.length : Math.min(dealt[myId] ?? 0, hand.length), sorted }
    : { mode: 'full', visibleCount: hand.length, sorted: true }

  const seats = {}
  for (const id of everyone) {
    const cardCount = id === winnerId ? 0 : id === myId ? hand.length : opponents.find((o) => o.id === id)?.cardCount ?? 0
    seats[id] = {
      shownCards: shownCardCount({ phase: name, cardCount, dealt: dealt?.[id] ?? 0 }),
      passed: (name === 'playing' || name === 'ending') && passed.includes(id),      // marks stay until the scoreboard
      lane: name === 'playing' ? (id === currentTurn ? null : lanes ? lanes[id] || null : laneOf(gameState?.table, id))
        : name === 'ending' ? (lanes?.[id] || (lastPlay?.playerId === id ? lastPlay.combo || null : lanes ? null : laneOf(gameState?.table, id))) : null,
      isWinner: winnerId === id,
    }
  }

  const playing = name === 'playing'
  // There is no single pile in the middle: every combo lies in the lane of the seat that played it (seats[id].lane). `anyLane` tells
  // the page that the table is bare (a new rally), when it may say so.
  const anyLane = Object.values(seats).some((s) => s.lane)

  return {
    phase: name,
    interactive: playing && !!gameState,          // plays, skips and card selection are allowed only while playing
    showTimer: playing && !!gameState,
    countdownDigit: countdownDigit(phase, now),
    winnerId,
    final: !!phase?.final,
    scoreboard: name === 'score' ? interimStandings(phase.over, seatIds).map((r) => ({ ...r, shown: countedTotal(r, elapsed) })) : null,
    anyLane,
    myHand,
    dealing: plan ? { order: plan.order, dealt, inFlight: cardsInFlight(plan, elapsed), sorted, flyMs: plan.flyMs } : null,
    seats,
    turn: playing ? currentTurn : null,
  }
}

/**
 * The one-line status for the info panel. `nameOf(id)` gives a player's display name ('kamu' for yourself).
 * @param {ReturnType<typeof deriveView>} view
 */
export function phaseStatusText(view, { myId, nameOf = (id) => id } = {}) {
  switch (view.phase) {
    case 'countdown': return 'Game dimulai…'
    case 'dealing':   return 'Membagikan kartu…'
    case 'ending':    return view.winnerId ? `${view.winnerId === myId ? 'Kamu' : nameOf(view.winnerId)} menang` : 'Game selesai'
    case 'score':     return view.final ? 'Skor akhir' : 'Skor sementara'
    default:
      if (view.turn && view.turn === myId) return 'Giliran kamu'
      return view.turn ? `Menunggu ${nameOf(view.turn)}` : 'Menunggu…'
  }
}
