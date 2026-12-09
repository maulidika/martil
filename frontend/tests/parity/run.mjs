// Suite "frontend:parity":  node tests/parity/run.mjs   (from the frontend folder)
// Client values that must stay equal to their server twin or to another client copy. Real files on both sides.
//   - game_countdown default and the ending + score time vs backend constants.js
//   - the dealing/score numbers the client reads from the events vs what the backend builders send
//   - interimStandings vs the server's own set ranking (game/scorer.js calcSetRankings), over many random score sets
//   - prize labels vs the Result page's own list
//   - the events useSocket listens to for the phases vs the ones gameFlow emits
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { loadUtils, makeRunner, readSrc, BACKEND_CONSTANTS } from '../utils-build.mjs'

const require = createRequire(import.meta.url)
const C = require(BACKEND_CONSTANTS)
const outgoing = require('../../../backend/src/socket/outgoing.js')
const { calcSetRankings } = require('../../../backend/src/game/scorer.js')
const { gamePhase: G, prize: P, standings: S } = await loadUtils(['gamePhase', 'lanes', 'prize', 'standings'])
const { t, run } = makeRunner()

t('hitung mundur bawaan klien = COUNTDOWN_MS server; digit lenyap tepat saat meja kosong (DEALING_AT_MS − COUNTDOWN_MS = TABLE_EMPTY_MS) mulai', () => {
  assert.equal(G.COUNTDOWN_MS, C.COUNTDOWN_MS); assert.equal(C.DEALING_AT_MS - C.COUNTDOWN_MS, C.TABLE_EMPTY_MS)
  const s = G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', ...outgoing.gameCountdown(1), now: 0 })
  assert.equal(G.countdownDigit(s, C.COUNTDOWN_MS - 1), 1); assert.equal(G.countdownDigit(s, C.COUNTDOWN_MS), null)
  assert.equal(Math.ceil(C.COUNTDOWN_MS / 1000), 4, 'digit 4-3-2-1')
})
t('WIN + skor sementara di klien (ENDING_MS + SCORE_MS) = SCORE_GAP_MS server; tampilan akhir Set sama panjang', () => {
  assert.equal(G.ENDING_MS + G.SCORE_MS, C.SCORE_GAP_MS); assert.equal(G.FINAL_VIEW_MS, C.SCORE_GAP_MS)
})
t('kartu terakhir mendarat sebelum bagian mengurutkan; satu kartu terbang lebih singkat dari bagian terbang', () => {
  const plan = G.dealPlan({ playerIds: ['a', 'b', 'c', 'd'], startId: 'a', durationMs: C.DEALING_MS, sortMs: C.SORT_MS })
  assert.ok(plan.cards.at(-1).landAt <= C.DEALING_MS - C.SORT_MS - G.SHUFFLE_HOLD_MS + 1e-6, 'bagian terbang + diam acak 800 ms muat sebelum bagian urut')
  assert.equal(Math.round(plan.cards[1].launchAt), G.DEAL_STAGGER_MS, 'jarak 65 ms tidak dipersempit oleh durasi server')
  assert.ok(plan.sortAt >= plan.flyMs + G.SHUFFLE_HOLD_MS - 1e-6)
  assert.ok(G.CARD_FLIGHT_MS < C.DEALING_MS - C.SORT_MS)
  assert.equal(plan.total, 52); assert.equal(G.CARDS_PER_HAND * 4, 52)
})
t('payload server dibaca klien: game_countdown {gameNumber,durationMs}, game_dealing {gameNumber,durationMs,sortMs}', () => {
  assert.deepEqual(Object.keys(outgoing.gameCountdown(1)).sort(), ['durationMs', 'gameNumber'])
  assert.deepEqual(Object.keys(outgoing.gameDealing(1)).sort(), ['durationMs', 'gameNumber', 'sortMs'])
  const src = readSrc('hooks/useSocket.js')
  for (const f of ['d.gameNumber', 'd.durationMs', 'd.sortMs']) assert.ok(src.includes(f), `useSocket tidak membaca ${f}`)
  const s = G.phaseReducer(G.INITIAL_PHASE, { type: 'DEALING', ...outgoing.gameDealing(2), now: 0 })
  assert.deepEqual([s.durationMs, s.sortMs, s.gameNumber], [C.DEALING_MS, C.SORT_MS, 2])
  assert.equal(G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', ...outgoing.gameCountdown(1), now: 0 }).durationMs, C.COUNTDOWN_MS)
})
t('payload game_over server memuat yang dibaca klien (winnerId, scores, setScores)', () => {
  const room = { setScores: { a: 1 }, gameHistory: [] }
  const p = outgoing.gameOver(room, { winnerId: 'a', scores: [{ id: 'a', score: 1 }] })
  for (const k of ['winnerId', 'scores', 'setScores']) assert.ok(k in p, k)
  const src = readSrc('hooks/useSocket.js')
  for (const f of ['data.winnerId', 'data.scores', 'data.setScores']) assert.ok(src.includes(f), `useSocket tidak membaca ${f}`)
})
t('interimStandings = calcSetRankings server (urutan, peringkat, total) pada 500 set skor acak termasuk seri', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const ids = ['u1', 'u2', 'u3', 'u4']
  for (let n = 0; n < 500; n++) {
    const setScores = Object.fromEntries(ids.map((id) => [id, Math.floor(rnd() * 9) * 5 - 10]))   // few distinct values → many ties
    const mine = S.interimStandings({ setScores }, ids)
    const theirs = calcSetRankings(setScores)
    assert.deepEqual(mine.map((r) => [r.id, r.rank, r.total]), theirs.map((r) => [r.id, r.rank, r.totalScore]), JSON.stringify(setScores))
  }
})
t('label hadiah: PRIZE di ResultPage = PRIZE_LABELS', () => {
  const m = readSrc('pages/ResultPage.jsx').match(/const PRIZE = \[([^\]]*)\]/)
  assert.ok(m, 'PRIZE tidak ditemukan di ResultPage'); const list = m[1].split(',').map((x) => x.trim().replace(/^'|'$/g, ''))
  assert.deepEqual(list, [...P.PRIZE_LABELS])
})
t('event fase: tiap event fase yang dikirim gameFlow didengar useSocket', () => {
  const flow = readSrc('../../backend/src/socket/gameFlow.js'); const src = readSrc('hooks/useSocket.js')
  for (const ev of ['game_countdown', 'game_dealing', 'game_started', 'game_over']) {
    assert.ok(flow.includes(`'${ev}'`), `gameFlow tidak mengirim ${ev}`); assert.ok(src.includes(`s.on('${ev}'`), `useSocket tidak mendengar ${ev}`)
  }
})

await run()
