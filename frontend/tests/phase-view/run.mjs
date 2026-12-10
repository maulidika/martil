// Suite "frontend:phase-view":  node tests/phase-view/run.mjs   (from the frontend folder)
// deriveView and phaseStatusText (utils/phaseView.js, REAL, with the real gamePhase/lanes/standings/prize): what the table shows in
// every phase, at chosen times, for a fixed 4-player game state.
import assert from 'node:assert/strict'
import { loadUtils, makeRunner } from '../utils-build.mjs'

const { gamePhase: G, phaseView: V } = await loadUtils(['gamePhase', 'lanes', 'prize', 'standings', 'phaseView'])
const { t, run } = makeRunner()
const IDS = ['me', 'r', 't', 'l']                         // seat order; r = right, t = top, l = left
const card = (id) => ({ id })
const hand = (n) => Array.from({ length: n }, (_, i) => card(`c${i}`))
const combo = (...ids) => ({ type: ids.length === 1 ? 'single' : 'pair', cards: ids.map(card) })
const state = (over = {}) => ({
  myHand: hand(13), opponents: [{ id: 'r', cardCount: 13 }, { id: 't', cardCount: 13 }, { id: 'l', cardCount: 13 }],
  table: [], currentTurn: 'me', ...over,
})
const phaseOf = (action, now = 1000) => G.phaseReducer(G.INITIAL_PHASE, { now, ...action })
const view = (phase, now, extra = {}) => V.deriveView({ phase, now, gameState: state(), myId: 'me', seatOrderIds: IDS, passed: [], lastPlay: null, currentTurn: 'me', ...extra })
const stacks = (v) => IDS.map((id) => v.seats[id].shownCards)

t('playing: interaktif, timer jalan, tumpukan sesuai jumlah kartu, giliran dari parameter', () => {
  const v = view(G.INITIAL_PHASE, 5, { gameState: state({ myHand: hand(9), opponents: [{ id: 'r', cardCount: 4 }, { id: 't', cardCount: 13 }, { id: 'l', cardCount: 1 }] }), currentTurn: 'r' })
  assert.deepEqual([v.phase, v.interactive, v.showTimer, v.turn, v.countdownDigit, v.dealing, v.scoreboard, v.winnerId], ['playing', true, true, 'r', null, null, null, null])
  assert.deepEqual(stacks(v), [9, 4, 13, 1]); assert.deepEqual(v.myHand, { mode: 'full', visibleCount: 9, sorted: true })
})
t('playing: meja menampilkan kartu teratas; lane tiap kursi dari meja; tanda Pass hanya saat playing', () => {
  const table = [{ playerId: 'r', combo: combo('3D') }, { playerId: 't', combo: combo('4D') }, { playerId: 'r', combo: combo('5D') }]
  const v = view(G.INITIAL_PHASE, 5, { gameState: state({ table }), passed: ['l', 'me'] })
  assert.equal(v.anyLane, true)
  assert.deepEqual(v.seats.r.lane, combo('5D')); assert.deepEqual(v.seats.t.lane, combo('4D')); assert.equal(v.seats.l.lane, null)
  assert.deepEqual(IDS.map((id) => v.seats[id].passed), [true, false, false, true])
  assert.equal(view(G.INITIAL_PHASE, 5).anyLane, false)
})
t('playing tanpa game state (belum ada snapshot): tidak interaktif, tanpa timer, tidak error', () => {
  const v = V.deriveView({ phase: G.INITIAL_PHASE, now: 0, gameState: null, myId: 'me', seatOrderIds: IDS })
  assert.deepEqual([v.interactive, v.showTimer, v.anyLane, v.myHand.visibleCount], [false, false, false, 0])
})
t('countdown: angka 3-2-1, meja kosong, tangan dan tumpukan tersembunyi, tidak interaktif, tanpa timer, tanpa tanda Pass', () => {
  const p = phaseOf({ type: 'COUNTDOWN', gameNumber: 2, durationMs: 3000 })
  const v = view(p, 1000, { passed: ['r'], lastPlay: { playerId: 'r', combo: combo('3D') } })
  assert.deepEqual([v.phase, v.countdownDigit, v.interactive, v.showTimer, v.anyLane, v.turn], ['countdown', 3, false, false, false, null])
  assert.deepEqual(v.myHand, { mode: 'hidden', visibleCount: 0, sorted: true }); assert.deepEqual(stacks(v), [0, 0, 0, 0])
  assert.equal(IDS.some((id) => v.seats[id].passed || v.seats[id].lane), false)
  assert.deepEqual([0, 1000, 2000, 2999].map((ms) => view(p, 1000 + ms).countdownDigit), [3, 2, 1, 1])
})
t('dealing: tangan tumbuh sesuai kartu yang mendarat, tumpukan lawan tumbuh bersama, urutan bagi mulai dari saya', () => {
  const p = phaseOf({ type: 'DEALING', gameNumber: 1, durationMs: 5000, sortMs: 1000 })
  const v0 = view(p, 1000)
  assert.deepEqual([v0.phase, v0.interactive, v0.showTimer, v0.myHand.mode, v0.myHand.visibleCount, v0.dealing.sorted], ['dealing', false, false, 'partial', 0, false])
  assert.deepEqual(v0.dealing.order, ['me', 'r', 't', 'l']); assert.deepEqual(stacks(v0), [0, 0, 0, 0])
  const mid = view(p, 3000)                                   // 2000 ms into the 4000 ms flight
  assert.ok(mid.myHand.visibleCount > 3 && mid.myHand.visibleCount < 10, String(mid.myHand.visibleCount))
  assert.equal(mid.seats.me.shownCards, mid.myHand.visibleCount)
  for (const id of ['r', 't', 'l']) assert.ok(Math.abs(mid.seats[id].shownCards - mid.seats.me.shownCards) <= 1)
  assert.ok(mid.dealing.inFlight.length >= 1)
  assert.deepEqual(view(p, 4999 - 1).myHand.mode, 'partial'); assert.equal(view(p, 4999 - 1).myHand.visibleCount, 13)
})
t('dealing: urutan bagi mengikuti kursi mulai dari saya walau saya bukan kursi pertama', () => {
  const p = phaseOf({ type: 'DEALING', durationMs: 5000, sortMs: 1000 })
  const v = V.deriveView({ phase: p, now: 1000, gameState: state(), myId: 'r', seatOrderIds: IDS })
  assert.deepEqual(v.dealing.order, ['r', 't', 'l', 'me'])
})
t('dealing: setelah (durasi − sortMs) tangan terurut dan penuh; kartu tidak lagi terbang', () => {
  const p = phaseOf({ type: 'DEALING', durationMs: 5000, sortMs: 1000 })
  for (const ms of [4000, 4500, 5000]) {
    const v = view(p, 1000 + ms)
    assert.deepEqual(v.myHand, { mode: 'full', visibleCount: 13, sorted: true }, `t=${ms}`); assert.deepEqual(stacks(v), [13, 13, 13, 13]); assert.deepEqual(v.dealing.inFlight, [])
  }
})
t('dealing tanpa game state (game_state belum tiba): tidak error, 13 kartu bawaan dibagi', () => {
  const p = phaseOf({ type: 'DEALING', durationMs: 5000, sortMs: 1000 })
  const v = V.deriveView({ phase: p, now: 3000, gameState: null, myId: 'me', seatOrderIds: IDS })
  assert.equal(v.dealing.order.length, 4); assert.equal(v.myHand.visibleCount, 0)
})
const ended = G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'r', scores: [], setScores: { me: 10, r: -3, t: 4, l: 8 }, now: 1000 })
t('ending: WIN di pemenang, kartu terakhir di jalur kursi pemenang (bukan di tengah meja), lane lain apa adanya, tidak interaktif, tanpa Pass', () => {
  const last = { playerId: 'r', combo: combo('AS') }
  const gs = state({ opponents: [{ id: 'r', cardCount: 0 }, { id: 't', cardCount: 5 }, { id: 'l', cardCount: 2 }], myHand: hand(7), table: [{ playerId: 't', combo: combo('9D') }] })
  const v = view(ended, 1500, { gameState: gs, lastPlay: last, passed: ['t'] })
  assert.deepEqual([v.phase, v.winnerId, v.interactive, v.showTimer, v.turn], ['ending', 'r', false, false, null])
  assert.deepEqual(v.seats.r.lane, combo('AS'))
  assert.deepEqual(IDS.map((id) => v.seats[id].isWinner), [false, true, false, false]); assert.deepEqual(stacks(v), [7, 0, 5, 2])
  assert.deepEqual(v.seats.t.lane, combo('9D')); assert.equal(v.seats.t.passed, true, 'tanda Pass tetap tampil selama ending')
  assert.deepEqual(v.myHand, { mode: 'full', visibleCount: 7, sorted: true }); assert.equal(v.scoreboard, null)
})
t('Pass: tanda tampil saat playing dan ending, hilang di score, countdown, dan dealing', () => {
  const on = (p) => IDS.map((id) => view(p, 1500, { passed: ['r', 'l'] }).seats[id].passed)
  assert.deepEqual(on(G.INITIAL_PHASE), [false, true, false, true]); assert.deepEqual(on(ended), [false, true, false, true])
  for (const p of [G.phaseReducer(ended, { type: 'SCORE', now: 2 }), phaseOf({ type: 'COUNTDOWN' }), phaseOf({ type: 'DEALING', durationMs: 4700, sortMs: 200 })]) assert.deepEqual(on(p), [false, false, false, false], p.phase)
})
t('countdown: angka 4-3-2-1 lalu meja kosong 1,2 dtk tanpa angka (fase tetap countdown, tangan dan tumpukan tersembunyi)', () => {
  const p = phaseOf({ type: 'COUNTDOWN', durationMs: 4000 })
  assert.deepEqual([0, 1000, 2000, 3000, 3999].map((ms) => view(p, 1000 + ms).countdownDigit), [4, 3, 2, 1, 1])
  for (const ms of [4000, 4600, 5199]) { const v = view(p, 1000 + ms); assert.deepEqual([v.phase, v.countdownDigit, v.anyLane, v.myHand.mode], ['countdown', null, false, 'hidden'], `t=${ms}`); assert.deepEqual(stacks(v), [0, 0, 0, 0]) }
})
t('score: angka papan skor naik dari total sebelum game ini ke total sekarang (shown), peringkat tetap menurut total akhir', () => {
  const o = G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'r', scores: [{ id: 'r', score: -3 }, { id: 'me', score: 10 }, { id: 't', score: 4 }, { id: 'l', score: 8 }], setScores: { me: 12, r: -3, t: 4, l: 8 }, now: 1000 })
  const s = G.phaseReducer(o, { type: 'SCORE', now: 5000 })
  const rows = (ms) => view(s, 5000 + ms).scoreboard
  assert.deepEqual(rows(0).map((r) => [r.id, r.shown]), [['r', 0], ['t', 0], ['l', 0], ['me', 2]])           // before: total − this game's score
  assert.deepEqual(rows(1100).map((r) => r.shown), [0, 0, 0, 2]); assert.deepEqual(rows(4000).map((r) => [r.id, r.shown, r.total]), [['r', -3, -3], ['t', 4, 4], ['l', 8, 8], ['me', 12, 12]])
  const mid = rows(2000).find((r) => r.id === 'me').shown; assert.ok(mid > 2 && mid < 12, String(mid))
  assert.deepEqual(rows(0).map((r) => r.rank), [1, 2, 3, 4])
})
t('Jalur: dari peta lanes (event) — jalur pemilik giliran kosong, jalur lain tetap; tanpa peta dibaca dari meja server', () => {
  const lanes = { r: combo('5D'), t: combo('9S'), me: combo('AC') }
  const v = view(G.INITIAL_PHASE, 5, { lanes, currentTurn: 't' })
  assert.deepEqual(IDS.map((id) => v.seats[id].lane), [combo('AC'), combo('5D'), null, null]); assert.equal(v.anyLane, true)
  const table = [{ playerId: 'r', combo: combo('3D') }, { playerId: 'l', combo: combo('4D') }]
  const fromTable = view(G.INITIAL_PHASE, 5, { gameState: state({ table }), currentTurn: 'me' })
  assert.deepEqual(IDS.map((id) => fromTable.seats[id].lane), [null, combo('3D'), null, combo('4D')])
  assert.equal(view(G.INITIAL_PHASE, 5, { lanes: {}, gameState: state({ table }), currentTurn: 'me' }).anyLane, false, 'peta kosong menang atas meja')
})
t('Jalur: saat ending jalur pemenang dari peta atau dari kartu terakhir; saat score tidak ada jalur', () => {
  assert.deepEqual(view(ended, 1500, { lanes: { r: combo('AS'), t: combo('9D') } }).seats.r.lane, combo('AS'))
  assert.deepEqual(view(ended, 1500, { lanes: { t: combo('9D') }, lastPlay: { playerId: 'r', combo: combo('KS') } }).seats.r.lane, combo('KS'))
  assert.equal(view(G.phaseReducer(ended, { type: 'SCORE', now: 3500 }), 4000, { lanes: { r: combo('AS') } }).seats.r.lane, null)
})
t('ending tanpa kartu terakhir tercatat: meja kosong dan tanpa jalur pemenang, tidak error', () => { const v = view(ended, 1500); assert.equal(v.anyLane, false); assert.equal(v.seats.r.lane, null) })
t('ending: jalur kartu terakhir hanya sampai papan skor muncul (fase score tanpa jalur)', () => {
  const last = { playerId: 'r', combo: combo('AS') }
  assert.deepEqual(view(ended, 1500, { lastPlay: last }).seats.r.lane, combo('AS'))
  assert.equal(view(G.phaseReducer(ended, { type: 'SCORE', now: 3500 }), 4000, { lastPlay: last }).seats.r.lane, null)
})
t('ending: data basi dikoreksi — game_state tertahan masih menghitung kartu kemenangan, tapi pemenang tidak punya kartu (lawan maupun saya)', () => {
  const stale = state({ opponents: [{ id: 'r', cardCount: 2 }, { id: 't', cardCount: 5 }, { id: 'l', cardCount: 2 }], myHand: hand(4) })
  const opp = view(ended, 1500, { gameState: stale })                    // r won
  assert.deepEqual(IDS.map((id) => opp.seats[id].shownCards), [4, 0, 5, 2]); assert.equal(opp.myHand.mode, 'full')
  const mine = view(G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'me', now: 1000 }), 1500, { gameState: stale })
  assert.deepEqual(IDS.map((id) => mine.seats[id].shownCards), [0, 2, 5, 2]); assert.deepEqual(mine.myHand, { mode: 'hidden', visibleCount: 0, sorted: true })
})
t('dealing: setelah kartu terakhir mendarat tangan lengkap tapi tetap acak sampai (durasi − sortMs); lalu urut', () => {
  const p = phaseOf({ type: 'DEALING', durationMs: 5000, sortMs: 1000 })
  for (const ms of [3300, 3900]) { const v = view(p, 1000 + ms); assert.deepEqual([v.myHand.mode, v.myHand.visibleCount, v.dealing.sorted, v.dealing.inFlight.length], ['partial', 13, false, 0], `t=${ms}`) }
  assert.deepEqual(view(p, 1000 + 4000).myHand, { mode: 'full', visibleCount: 13, sorted: true })
})
t('score: papan skor sementara terurut dengan label hadiah; tangan dan tumpukan hilang; pemenang tetap bertanda; final dibawa', () => {
  const s = G.phaseReducer(G.phaseReducer(ended, { type: 'SCORE', now: 3500 }), { type: 'SET_OVER' })
  const v = view(s, 4000)
  assert.deepEqual(v.scoreboard.map((r) => [r.id, r.rank, r.total, r.prize]), [['r', 1, -3, '+5k'], ['t', 2, 4, '+3k'], ['l', 3, 8, '-3k'], ['me', 4, 10, '-5k']])
  assert.deepEqual([v.phase, v.final, v.winnerId, v.interactive, v.anyLane], ['score', true, 'r', false, false])
  assert.deepEqual(v.myHand, { mode: 'hidden', visibleCount: 0, sorted: true }); assert.deepEqual(stacks(v), [0, 0, 0, 0])
  assert.equal(view(G.phaseReducer(ended, { type: 'SCORE', now: 3500 }), 4000).final, false)
})
t('papan skor hanya di fase score', () => {
  for (const p of [G.INITIAL_PHASE, phaseOf({ type: 'COUNTDOWN' }), phaseOf({ type: 'DEALING', durationMs: 5000, sortMs: 1000 }), ended]) assert.equal(view(p, 1500).scoreboard, null, p.phase)
})
t('setelah STARTED lagi: kembali normal (interaktif, timer, tanpa data akhir)', () => {
  const v = view(G.phaseReducer(ended, { type: 'STARTED', gameNumber: 2, now: 9000 }), 9100)
  assert.deepEqual([v.phase, v.interactive, v.showTimer, v.winnerId, v.scoreboard, v.final], ['playing', true, true, null, null, false])
})
t('deriveView tidak mengubah masukan dan aman untuk semua fase dengan data kosong', () => {
  const gs = state({ table: [{ playerId: 'r', combo: combo('3D') }] }); const copy = JSON.stringify(gs)
  for (const p of [G.INITIAL_PHASE, phaseOf({ type: 'COUNTDOWN' }), phaseOf({ type: 'DEALING', durationMs: 5000, sortMs: 1000 }), ended, G.phaseReducer(ended, { type: 'SCORE', now: 2 })]) {
    V.deriveView({ phase: p, now: 2000, gameState: gs, myId: 'me', seatOrderIds: IDS, passed: ['r'], lastPlay: null })
    assert.doesNotThrow(() => V.deriveView({ phase: p, now: 2000, gameState: null, myId: 'me' }))
  }
  assert.equal(JSON.stringify(gs), copy)
})
t('phaseStatusText: teks tiap fase', () => {
  const nameOf = (id) => ({ me: 'kamu', r: 'Rina', t: 'Toni', l: 'Lia' })[id]
  const txt = (v) => V.phaseStatusText(v, { myId: 'me', nameOf })
  assert.equal(txt(view(G.INITIAL_PHASE, 1)), 'Giliran kamu')
  assert.equal(txt(view(G.INITIAL_PHASE, 1, { currentTurn: 'r' })), 'Menunggu Rina')
  assert.equal(txt(view(G.INITIAL_PHASE, 1, { currentTurn: null })), 'Menunggu…')
  assert.equal(txt(view(phaseOf({ type: 'COUNTDOWN' }), 1000)), 'Game dimulai…')
  assert.equal(txt(view(phaseOf({ type: 'DEALING', durationMs: 5000, sortMs: 1000 }), 1000)), 'Membagikan kartu…')
  assert.equal(txt(view(ended, 1500)), 'Rina menang')
  assert.equal(txt(view(G.phaseReducer({ ...ended, over: { ...ended.over, winnerId: 'me' } }, { type: 'NOPE' }), 1500)), 'Kamu menang')
  assert.equal(txt(view(G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', now: 1 }), 2)), 'Game selesai')
  const score = G.phaseReducer(ended, { type: 'SCORE', now: 3500 })
  assert.equal(txt(view(score, 4000)), 'Skor sementara'); assert.equal(txt(view(G.phaseReducer(score, { type: 'SET_OVER' }), 4000)), 'Skor akhir')
})

await run()
