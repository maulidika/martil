// Suite "frontend:game-phase":  node tests/game-phase/run.mjs   (from the frontend folder)
// Pure client logic of the game phases, with the REAL utils/gamePhase.js, prize.js, standings.js and lanes.js:
// the reducer, countdown digit, dealing timeline (order, counts, flight, sort), provisional standings, prize labels,
// the Pass marks, the lane of a seat and the stack size shown.
import assert from 'node:assert/strict'
import { loadUtils, makeRunner } from '../utils-build.mjs'

const { gamePhase: G, prize: P, standings: S, lanes: L } = await loadUtils(['gamePhase', 'prize', 'standings', 'lanes'])
const { t, run } = makeRunner()
const IDS = ['a', 'b', 'c', 'd']

// ── reducer ──
t('awal: playing, tanpa game, tanpa data akhir game', () => {
  assert.equal(G.INITIAL_PHASE.phase, 'playing'); assert.equal(G.INITIAL_PHASE.over, null); assert.equal(G.INITIAL_PHASE.final, false)
  assert.ok(Object.isFrozen(G.INITIAL_PHASE))
})
t('COUNTDOWN: fase countdown, durasi dari event; tanpa durasi → 4000 (bawaan, diukur dari video acuan)', () => {
  let s = G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', gameNumber: 2, durationMs: 3000, now: 100 })
  assert.deepEqual([s.phase, s.gameNumber, s.at, s.durationMs], ['countdown', 2, 100, 3000])
  s = G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', gameNumber: 1, now: 5 })
  assert.equal(s.durationMs, 4000); assert.equal(G.COUNTDOWN_MS, 4000)
  s = G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', durationMs: 4500, now: 5 })
  assert.equal(s.durationMs, 4500)
})
t('COUNTDOWN: durasi tidak sah (negatif, NaN, teks) → bawaan', () => {
  for (const d of [-1, NaN, 'x', null]) assert.equal(G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', durationMs: d, now: 0 }).durationMs, 4000)
})
t('DEALING: durasi dan sortMs dari event; sortMs tidak melebihi durasi', () => {
  let s = G.phaseReducer(G.INITIAL_PHASE, { type: 'DEALING', gameNumber: 1, durationMs: 5000, sortMs: 1000, now: 9 })
  assert.deepEqual([s.phase, s.at, s.durationMs, s.sortMs], ['dealing', 9, 5000, 1000])
  s = G.phaseReducer(G.INITIAL_PHASE, { type: 'DEALING', durationMs: 800, sortMs: 5000, now: 0 })
  assert.equal(s.sortMs, 800)
})
t('GAME_OVER: ending, menyimpan pemenang, skor game, total set; final belum', () => {
  const s = G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'b', scores: [{ id: 'b', score: -5 }], setScores: { b: -5 }, now: 50 })
  assert.deepEqual([s.phase, s.at, s.final], ['ending', 50, false])
  assert.deepEqual(s.over, { winnerId: 'b', scores: [{ id: 'b', score: -5 }], setScores: { b: -5 } })
})
t('SCORE: hanya dari ending; dari fase lain diabaikan (objek sama)', () => {
  const ending = G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'a', now: 1 })
  const score = G.phaseReducer(ending, { type: 'SCORE', now: 2600 })
  assert.deepEqual([score.phase, score.at], ['score', 2600]); assert.deepEqual(score.over, ending.over)
  for (const from of [G.INITIAL_PHASE, G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', now: 0 }), G.phaseReducer(G.INITIAL_PHASE, { type: 'DEALING', durationMs: 5, now: 0 }), score]) {
    assert.equal(G.phaseReducer(from, { type: 'SCORE', now: 9 }), from)
  }
})
t('SET_OVER: menandai final tanpa mengganti fase; berulang → objek sama', () => {
  const ending = G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'a', now: 1 })
  const fin = G.phaseReducer(ending, { type: 'SET_OVER' })
  assert.equal(fin.final, true); assert.equal(fin.phase, 'ending'); assert.equal(G.phaseReducer(fin, { type: 'SET_OVER' }), fin)
})
t('final dibawa ke fase score, dan dibersihkan oleh COUNTDOWN set berikutnya', () => {
  let s = G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'a', now: 1 })
  s = G.phaseReducer(G.phaseReducer(s, { type: 'SET_OVER' }), { type: 'SCORE', now: 2 })
  assert.deepEqual([s.phase, s.final], ['score', true])
  assert.equal(G.phaseReducer(s, { type: 'COUNTDOWN', gameNumber: 1, now: 3 }).final, false)
})
t('STARTED: kembali ke playing, bersih (tanpa over/final), nomor game dari event', () => {
  let s = G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'a', now: 1 })
  s = G.phaseReducer(s, { type: 'STARTED', gameNumber: 3, now: 70 })
  assert.deepEqual([s.phase, s.gameNumber, s.over, s.final, s.durationMs, s.at], ['playing', 3, null, false, 0, 70])
})
t('RESET: INITIAL_PHASE; aksi tak dikenal / tanpa aksi: state sama', () => {
  const s = G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', now: 1 })
  assert.equal(G.phaseReducer(s, { type: 'RESET' }), G.INITIAL_PHASE)
  assert.equal(G.phaseReducer(s, { type: 'NOPE' }), s); assert.equal(G.phaseReducer(s), s); assert.equal(G.phaseReducer(undefined, {}), G.INITIAL_PHASE)
})
t('reducer murni: tidak mengubah state lama', () => {
  const before = JSON.stringify(G.INITIAL_PHASE)
  G.phaseReducer(G.INITIAL_PHASE, { type: 'GAME_OVER', winnerId: 'a', now: 1 }); G.phaseReducer(G.INITIAL_PHASE, { type: 'DEALING', durationMs: 5, now: 1 })
  assert.equal(JSON.stringify(G.INITIAL_PHASE), before)
})
t('holdsGameState: tahan saat ending, score, countdown; tidak saat dealing dan playing', () => {
  for (const p of ['ending', 'score', 'countdown']) assert.equal(G.holdsGameState(p), true, p)
  for (const p of ['dealing', 'playing']) assert.equal(G.holdsGameState(p), false, p)
})

// ── countdown digit ──
t('countdownDigit: 4, 3, 2, 1 berurutan tiap detik; lenyap setelah durasi habis (meja kosong), tidak bertahan di 1; null di luar countdown', () => {
  const s = G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', durationMs: 4000, now: 1000 })
  const at = (ms) => G.countdownDigit(s, 1000 + ms)
  assert.deepEqual([0, 999, 1000, 1999, 2000, 2999, 3000, 3999, 4000, 5100, 9000].map(at), [4, 4, 3, 3, 2, 2, 1, 1, null, null, null])
  assert.equal(G.countdownDigit(s, 0), 4, 'jam sebelum awal: tetap 4')
  assert.equal(G.countdownDigit(G.INITIAL_PHASE, 5), null)
  assert.equal(G.countdownDigit(G.phaseReducer(G.INITIAL_PHASE, { type: 'DEALING', durationMs: 5, now: 0 }), 1), null)
})
t('countdownDigit mengikuti durasi event (4 dtk → 4,3,2,1)', () => {
  const s = G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', durationMs: 4000, now: 0 })
  assert.deepEqual([0, 1000, 2000, 3000].map((ms) => G.countdownDigit(s, ms)), [4, 3, 2, 1])
})

// ── dealing ──
t('dealOrder: urutan kursi diputar mulai dari pemain tertentu; id tak dikenal / kosong aman', () => {
  assert.deepEqual(G.dealOrder(IDS, 'c'), ['c', 'd', 'a', 'b']); assert.deepEqual(G.dealOrder(IDS, 'a'), IDS)
  assert.deepEqual(G.dealOrder(IDS, 'zz'), IDS); assert.deepEqual(G.dealOrder(undefined, 'a'), [])
})
const plan = () => G.dealPlan({ playerIds: IDS, startId: 'b', cardsEach: 13, durationMs: 5000, sortMs: 1000 })
t('dealPlan: jarak peluncuran kartu 65 ms (diukur dari video) dan bagian terbang dari server (4700/200) cukup untuk 52 kartu', () => {
  const p = G.dealPlan({ playerIds: IDS, startId: 'a', durationMs: 4700, sortMs: 200 })
  assert.equal(G.DEAL_STAGGER_MS, 65); assert.equal(p.flyMs, 3700); assert.equal(p.sortAt, 4500)
  for (let i = 1; i < p.cards.length; i++) assert.ok(Math.abs(p.cards[i].launchAt - p.cards[i - 1].launchAt - 65) < 1e-6, `k=${i}`)
  assert.ok(Math.abs(p.cards.at(-1).landAt - (51 * 65 + G.CARD_FLIGHT_MS)) < 1e-6); assert.ok(p.cards.at(-1).landAt <= p.flyMs)
  const short = G.dealPlan({ playerIds: IDS, startId: 'a', durationMs: 1800, sortMs: 200, holdMs: 0 })   // too short for 65 ms: squeezed, still lands in time
  assert.ok(short.cards[1].launchAt < 65); assert.ok(short.cards.at(-1).landAt <= short.flyMs + 1e-6)
})
t('dealPlan: 52 kartu, bergilir satu-satu mulai dari startId; tiap pemain 13', () => {
  const p = plan()
  assert.equal(p.total, 52); assert.equal(p.cards.length, 52)
  assert.deepEqual(p.cards.slice(0, 5).map((c) => c.playerId), ['b', 'c', 'd', 'a', 'b'])
  for (const id of IDS) assert.equal(p.cards.filter((c) => c.playerId === id).length, 13)
  assert.deepEqual(p.cards.filter((c) => c.playerId === 'c').map((c) => c.index), [...Array(13).keys()])
})
t('dealPlan: kartu terakhir mendarat tepat saat bagian terbang selesai (durasi − sortMs − diam acak 800); peluncuran naik rata', () => {
  const p = plan()
  assert.equal(G.SHUFFLE_HOLD_MS, 800)
  assert.equal(p.flyMs, 3200); assert.equal(p.sortAt, 4000)
  assert.ok(Math.abs(p.cards.at(-1).landAt - 3200) < 1e-6); assert.equal(p.cards[0].launchAt, 0)
  for (const c of p.cards) assert.ok(Math.abs(c.landAt - c.launchAt - G.CARD_FLIGHT_MS) < 1e-6)
  for (let i = 1; i < p.cards.length; i++) assert.ok(p.cards[i].launchAt > p.cards[i - 1].launchAt)
})
t('dealtCounts: 0 di awal, naik bertahap dan merata antar-pemain, 13 semua di akhir bagian terbang', () => {
  const p = plan()
  assert.deepEqual(G.dealtCounts(p, 0), { a: 0, b: 0, c: 0, d: 0 })
  assert.deepEqual(G.dealtCounts(p, 3200), { a: 13, b: 13, c: 13, d: 13 })
  assert.deepEqual(G.dealtCounts(p, 99999), { a: 13, b: 13, c: 13, d: 13 })
  let prev = 0
  for (let ms = 0; ms <= 3200; ms += 100) {
    const c = G.dealtCounts(p, ms); const sum = Object.values(c).reduce((x, y) => x + y, 0)
    assert.ok(sum >= prev, `turun di ${ms}`); prev = sum
    assert.ok(Math.max(...Object.values(c)) - Math.min(...Object.values(c)) <= 1, `tidak merata di ${ms}`)
  }
  assert.ok(prev === 52)
})
t('cardsInFlight: kosong di awal-sebelum-peluncuran dan setelah selesai; progres 0..1; tak pernah melebihi jendela terbang', () => {
  const p = plan()
  assert.deepEqual(G.cardsInFlight(p, 3201), [])
  const first = G.cardsInFlight(p, 1)
  assert.equal(first[0].k, 0); assert.ok(first[0].progress > 0 && first[0].progress < 1)
  for (let ms = 0; ms <= 3200; ms += 37) for (const c of G.cardsInFlight(p, ms)) assert.ok(c.progress >= 0 && c.progress <= 1)
  const landed = (ms) => Object.values(G.dealtCounts(p, ms)).reduce((x, y) => x + y, 0)
  for (let ms = 0; ms < 3200; ms += 50) assert.equal(landed(ms) + G.cardsInFlight(p, ms).length >= 1, true)
})
t('dealPlan: bagian terbang = durasi − sortMs − diam acak; tanpa sortMs dan diam acak semua durasi terbang; durasi 0 tidak membagi nol', () => {
  assert.equal(G.dealPlan({ playerIds: IDS, startId: 'a', durationMs: 5000, holdMs: 0 }).flyMs, 5000)
  assert.equal(G.dealPlan({ playerIds: IDS, startId: 'a', durationMs: 5000 }).flyMs, 4200)
  const z = G.dealPlan({ playerIds: IDS, startId: 'a', durationMs: 0 })
  assert.equal(z.cards.every((c) => Number.isFinite(c.launchAt) && Number.isFinite(c.landAt)), true)
})
t('diam acak: setelah kartu terakhir mendarat tangan lengkap 13 tapi belum urut selama 800 ms, lalu urut sekaligus', () => {
  const p = plan()
  const s = G.phaseReducer(G.INITIAL_PHASE, { type: 'DEALING', durationMs: 5000, sortMs: 1000, now: 0 })
  assert.equal(p.sortAt - p.flyMs, G.SHUFFLE_HOLD_MS)
  for (const ms of [3200, 3500, 3999]) { assert.equal(G.dealtCounts(p, ms).b, 13, `t=${ms}`); assert.equal(G.handSorted(s, ms), false, `t=${ms}`) }
  assert.equal(G.handSorted(s, 4000), true)
})
t('handSorted: false saat dealing sebelum (durasi − sortMs), true sesudahnya; selalu true di fase lain', () => {
  const s = G.phaseReducer(G.INITIAL_PHASE, { type: 'DEALING', durationMs: 5000, sortMs: 1000, now: 1000 })
  assert.deepEqual([0, 3999, 4000, 4500, 6000].map((ms) => G.handSorted(s, 1000 + ms)), [false, false, true, true, true])
  assert.equal(G.handSorted(G.INITIAL_PHASE, 0), true); assert.equal(G.handSorted(G.phaseReducer(G.INITIAL_PHASE, { type: 'COUNTDOWN', now: 0 }), 0), true)
})
t('dealtHand: permutasi tetap (sama tiap panggilan, kartu sama, tangan asli tidak berubah); beda antar-game', () => {
  const hand = ['3D', '3C', '4H', '5D', '6C', '9S', 'JS', '2D', 'AS', 'KD', 'QC', '7H', '8S'].map((id) => ({ id }))
  const copy = JSON.stringify(hand)
  const a = G.dealtHand(hand, 1)
  assert.deepEqual(a, G.dealtHand(hand, 1)); assert.equal(JSON.stringify(hand), copy)
  assert.deepEqual(a.map((c) => c.id).sort(), hand.map((c) => c.id).sort())
  assert.notDeepEqual(a.map((c) => c.id), hand.map((c) => c.id), 'harus berbeda dari urutan terurut')
  assert.notDeepEqual(a.map((c) => c.id), G.dealtHand(hand, 2).map((c) => c.id))
})

// ── prize ──
 // ── hitung naik di papan skor ──
t('countedTotal: tetap di total lama sampai jeda 1100 ms, naik 2500 ms (melambat), lalu total baru; bilangan bulat', () => {
  const row = { from: 100, total: 160 }
  assert.deepEqual([0, 1100].map((ms) => S.countedTotal(row, ms)), [100, 100])
  assert.equal(S.countedTotal(row, 3600), 160); assert.equal(S.countedTotal(row, 9999), 160)
  let prev = 100
  for (let ms = 1100; ms <= 3600; ms += 50) { const v = S.countedTotal(row, ms); assert.ok(Number.isInteger(v) && v >= prev && v <= 160, `ms=${ms}`); prev = v }
  assert.ok(S.countedTotal(row, 1100 + 1250) > 130, 'ease-out: lewat setengah jalan di tengah waktu')
  assert.equal(S.SCORE_COUNT_DELAY_MS, 1100); assert.equal(S.SCORE_COUNT_MS, 2500)
})
t('countedTotal: turun (skor negatif) dan tanpa skor game (from = total)', () => {
  assert.equal(S.countedTotal({ from: 40, total: 10 }, 9999), 10); assert.ok(S.countedTotal({ from: 40, total: 10 }, 2500) < 40)
  assert.equal(S.countedTotal({ from: 7, total: 7 }, 2000), 7)
})
t('interimStandings: from = total sebelum game ini (total − skor game); tanpa skor game = total', () => {
  const rows = S.interimStandings(over, IDS)
  assert.deepEqual(rows.map((r) => [r.id, r.from]), [['b', 0], ['d', 0], ['a', 8], ['c', 0]])
  assert.deepEqual(S.interimStandings({ setScores: { a: 5, b: 9 } }, ['a', 'b']).map((r) => r.from), [5, 9])
})
t('prizeLabel: +5k, +3k, -3k, -5k untuk peringkat 1-4; di luar itu kosong', () => {
  assert.deepEqual([1, 2, 3, 4].map(P.prizeLabel), ['+5k', '+3k', '-3k', '-5k'])
  for (const r of [0, 5, -1, 1.5, NaN, null, undefined, '1']) assert.equal(P.prizeLabel(r), '', String(r))
  assert.ok(Object.isFrozen(P.PRIZE_LABELS))
})
t('prizeTone: gain untuk +, loss untuk -, null lainnya', () => {
  assert.deepEqual(['+5k', '+3k', '-3k', '-5k', '', 'x', null].map(P.prizeTone), ['gain', 'gain', 'loss', 'loss', null, null, null])
})

// ── standings ──
const over = { scores: [{ id: 'a', score: 12 }, { id: 'b', score: -5 }, { id: 'c', score: 30 }, { id: 'd', score: 7 }], setScores: { a: 20, b: -5, c: 30, d: 7 } }
t('interimStandings: skor terendah peringkat 1; poin sementara, skor game, label hadiah per peringkat', () => {
  const rows = S.interimStandings(over, IDS)
  assert.deepEqual(rows.map((r) => r.id), ['b', 'd', 'a', 'c'])
  assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4])
  assert.deepEqual(rows.map((r) => r.total), [-5, 7, 20, 30])
  assert.deepEqual(rows.map((r) => r.gameScore), [-5, 7, 12, 30])
  assert.deepEqual(rows.map((r) => r.prize), ['+5k', '+3k', '-3k', '-5k'])
})
t('interimStandings: seri → urutan kursi (aturan server), peringkat tetap berurutan', () => {
  const rows = S.interimStandings({ setScores: { a: 5, b: 5, c: 5, d: 5 } }, ['c', 'a', 'd', 'b'])
  assert.deepEqual(rows.map((r) => r.id), ['c', 'a', 'd', 'b']); assert.deepEqual(rows.map((r) => r.rank), [1, 2, 3, 4])
})
t('interimStandings: tanpa data / tanpa urutan kursi / id di luar kursi / skor game hilang', () => {
  assert.deepEqual(S.interimStandings(null, IDS), []); assert.deepEqual(S.interimStandings({}, IDS), [])
  assert.deepEqual(S.interimStandings(over).map((r) => r.id), ['b', 'd', 'a', 'c'])
  const odd = S.interimStandings({ setScores: { a: 1, z: 0 } }, ['a', 'b'])
  assert.deepEqual(odd.map((r) => r.id), ['z', 'a']); assert.equal(odd[0].gameScore, null)
})
t('interimStandings: tidak mengubah masukan', () => {
  const copy = JSON.stringify(over); S.interimStandings(over, IDS); assert.equal(JSON.stringify(over), copy)
})

// ── Pass marks ──
t('nextPassed: player_skipped dan auto_skipped menambah; pemain sama tidak ganda (array sama)', () => {
  let p = L.nextPassed([], { type: 'player_skipped', playerId: 'a' })
  p = L.nextPassed(p, { type: 'auto_skipped', playerId: 'b' })
  assert.deepEqual(p, ['a', 'b'])
  assert.equal(L.nextPassed(p, { type: 'player_skipped', playerId: 'a' }), p); assert.equal(L.nextPassed(p, { type: 'auto_skipped', playerId: 'b' }), p)
})
t('nextPassed: rally_ended dan game_started mengosongkan; sudah kosong → array sama; event lain diabaikan', () => {
  const p = ['a', 'b']
  assert.deepEqual(L.nextPassed(p, { type: 'rally_ended' }), []); assert.deepEqual(L.nextPassed(p, { type: 'game_started' }), [])
  const empty = []; assert.equal(L.nextPassed(empty, { type: 'rally_ended' }), empty)
  for (const ev of [{ type: 'cards_played', playerId: 'a' }, { type: 'game_over' }, {}, null, undefined]) assert.equal(L.nextPassed(p, ev), p)
  assert.deepEqual(L.nextPassed(undefined, { type: 'player_skipped', playerId: 'a' }), ['a'])
  assert.equal(L.nextPassed(p, { type: 'player_skipped' }), p, 'tanpa playerId: diabaikan')
})
t('nextPassed murni: tidak mengubah array lama', () => {
  const p = ['a']; L.nextPassed(p, { type: 'player_skipped', playerId: 'b' }); L.nextPassed(p, { type: 'rally_ended' }); assert.deepEqual(p, ['a'])
})

// ── lanes ──
const mk = (...ids) => ({ type: ids.length === 1 ? 'single' : 'pair', cards: ids.map((id) => ({ id })) })
t('lanesFromTable: kombinasi terakhir tiap pemain di rally; pemilik giliran tidak punya jalur; meja kosong atau tanpa data → {}', () => {
  const table = [{ playerId: 'a', combo: mk('3D') }, { playerId: 'b', combo: mk('4D') }, { playerId: 'a', combo: mk('5D') }]
  assert.deepEqual(L.lanesFromTable(table, 'c'), { a: mk('5D'), b: mk('4D') })
  assert.deepEqual(L.lanesFromTable(table, 'a'), { b: mk('4D') })
  assert.deepEqual(L.lanesFromTable([], 'a'), {}); assert.deepEqual(L.lanesFromTable(undefined, null), {})
  assert.deepEqual(L.lanesFromTable([{ playerId: 'a' }, { combo: mk('3D') }], null), {}, 'entri tanpa pemain atau kombinasi diabaikan')
})
t('laneOf: kombinasi TERAKHIR pemain itu di rally ini; null bila belum main / meja kosong / tanpa meja', () => {
  const table = [{ playerId: 'a', combo: mk('3D') }, { playerId: 'b', combo: mk('4D') }, { playerId: 'a', combo: mk('5D') }]
  assert.deepEqual(L.laneOf(table, 'a'), mk('5D')); assert.deepEqual(L.laneOf(table, 'b'), mk('4D'))
  assert.equal(L.laneOf(table, 'c'), null); assert.equal(L.laneOf([], 'a'), null); assert.equal(L.laneOf(undefined, 'a'), null)
})
t('shownCardCount: countdown dan score → 0; dealing → yang sudah mendarat (maks jumlah kartu); playing dan ending → jumlah asli', () => {
  assert.equal(L.shownCardCount({ phase: 'countdown', cardCount: 13 }), 0); assert.equal(L.shownCardCount({ phase: 'score', cardCount: 5 }), 0)
  assert.equal(L.shownCardCount({ phase: 'dealing', cardCount: 13, dealt: 6 }), 6); assert.equal(L.shownCardCount({ phase: 'dealing', cardCount: 13, dealt: 20 }), 13)
  assert.equal(L.shownCardCount({ phase: 'dealing', cardCount: 13 }), 0)
  assert.equal(L.shownCardCount({ phase: 'playing', cardCount: 8, dealt: 2 }), 8); assert.equal(L.shownCardCount({ phase: 'ending', cardCount: 0 }), 0)
  assert.equal(L.shownCardCount({ phase: 'playing', cardCount: -3 }), 0)
})

await run()
