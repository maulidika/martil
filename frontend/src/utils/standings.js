// Provisional standings after a game of a Set, from the game_over payload. Same rule as the server's final ranking
// (backend game/scorer.js calcSetRankings): the LOWEST total is rank 1, and equal totals keep seat order. How ties should
// really be ranked is not decided yet, so nothing more than that rule is applied here.
import { prizeLabel } from './prize'

/** The scoreboard counts the points up from the previous total: it waits this long after the scoreboard appears, then counts this long (reference video). */
export const SCORE_COUNT_DELAY_MS = 1100
export const SCORE_COUNT_MS = 2500

/**
 * @param {{scores?: {id:string, score:number}[], setScores?: Object<string, number>}} over  game_over payload (setScores already includes this game)
 * @param {string[]} [seatOrderIds]  Room seat order; players missing from setScores are left out, extra ids in setScores are kept after them
 * @returns {{id:string, rank:number, total:number, gameScore:number|null, from:number, prize:string}[]}  `from` is the total before this game
 */
export function interimStandings(over, seatOrderIds = []) {
  const totals = over?.setScores || {}
  const ids = [...seatOrderIds.filter((id) => id in totals), ...Object.keys(totals).filter((id) => !seatOrderIds.includes(id))]
  const gameScore = Object.fromEntries((over?.scores || []).map((s) => [s.id, s.score]))
  return ids
    .map((id, seat) => ({ id, seat, total: totals[id] }))
    .sort((a, b) => a.total - b.total || a.seat - b.seat)
    .map((r, i) => {
      const g = gameScore[r.id] ?? null
      return { id: r.id, rank: i + 1, total: r.total, gameScore: g, from: g == null ? r.total : r.total - g, prize: prizeLabel(i + 1) }
    })
}

/** The number to show for a row `elapsedMs` after the scoreboard appeared: `from` until the delay, then counting to `total` (ease-out), whole numbers. */
export function countedTotal(row, elapsedMs) {
  const t = Math.min(1, Math.max(0, (elapsedMs - SCORE_COUNT_DELAY_MS) / SCORE_COUNT_MS))
  return Math.round(row.from + (row.total - row.from) * (1 - Math.pow(1 - t, 3)))
}
