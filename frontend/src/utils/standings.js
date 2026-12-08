// Provisional standings after a game of a Set, from the game_over payload. Same rule as the server's final ranking
// (backend game/scorer.js calcSetRankings): the LOWEST total is rank 1, and equal totals keep seat order. How ties should
// really be ranked is not decided yet, so nothing more than that rule is applied here.
import { prizeLabel } from './prize'

/**
 * @param {{scores?: {id:string, score:number}[], setScores?: Object<string, number>}} over  game_over payload (setScores already includes this game)
 * @param {string[]} [seatOrderIds]  Room seat order; players missing from setScores are left out, extra ids in setScores are kept after them
 * @returns {{id:string, rank:number, total:number, gameScore:number|null, prize:string}[]}
 */
export function interimStandings(over, seatOrderIds = []) {
  const totals = over?.setScores || {}
  const ids = [...seatOrderIds.filter((id) => id in totals), ...Object.keys(totals).filter((id) => !seatOrderIds.includes(id))]
  const gameScore = Object.fromEntries((over?.scores || []).map((s) => [s.id, s.score]))
  return ids
    .map((id, seat) => ({ id, seat, total: totals[id] }))
    .sort((a, b) => a.total - b.total || a.seat - b.seat)
    .map((r, i) => ({ id: r.id, rank: i + 1, total: r.total, gameScore: gameScore[r.id] ?? null, prize: prizeLabel(i + 1) }))
}
