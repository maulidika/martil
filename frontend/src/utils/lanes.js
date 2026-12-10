// What is shown NEAR each seat during play: the player's last combo of the current rally (the lane), their Pass mark, and how many
// cards of their stack are drawn. Pure helpers over the server's public game state and the event stream.

/** Events that put a Pass mark on a seat (a manual skip and the 30 s auto-skip). */
export const PASS_EVENTS = Object.freeze(['player_skipped', 'auto_skipped'])
/** Events that clear every Pass mark (the rally is over, or a new game began). */
export const CLEAR_PASS_EVENTS = Object.freeze(['rally_ended', 'game_started'])

/**
 * The next list of passed players after an event. Returns the SAME array when nothing changes (no duplicates, unknown events,
 * clearing an empty list), so a store can skip the update.
 */
export function nextPassed(passed, event) {
  const list = passed || []
  if (PASS_EVENTS.includes(event?.type)) return event.playerId == null || list.includes(event.playerId) ? list : [...list, event.playerId]
  if (CLEAR_PASS_EVENTS.includes(event?.type)) return list.length ? [] : list
  return list
}

/**
 * Lanes as they are right after a reconnect (no events seen): each player's last play in the current rally, except the player whose
 * turn it is (their lane is cleared when their turn starts, so it never shows while they are to play). { [playerId]: combo }
 */
export function lanesFromTable(table, currentTurn) {
  const out = {}
  for (const e of table || []) if (e?.playerId && e.combo) out[e.playerId] = e.combo
  if (currentTurn != null) delete out[currentTurn]
  return out
}

/** The combo `playerId` played last in the current rally (from the public table), or null. The table is emptied by the server when a rally ends. */
export function laneOf(table, playerId) {
  for (let i = (table?.length || 0) - 1; i >= 0; i--) if (table[i].playerId === playerId) return table[i].combo || null
  return null
}

/**
 * Cards of a player's stack to draw. During the countdown and the scoreboard nothing is on the table; while dealing only the
 * cards that have landed; otherwise the real count. The UI hides the stack at 0.
 * @param {{phase: string, cardCount: number, dealt?: number}} a
 */
export function shownCardCount({ phase, cardCount, dealt = 0 }) {
  if (phase === 'countdown' || phase === 'score') return 0
  if (phase === 'dealing') return Math.max(0, Math.min(dealt, cardCount ?? dealt))
  return Math.max(0, cardCount || 0)
}
