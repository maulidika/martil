import assert from 'node:assert/strict'
// ── fake browser and clock (same as sync.sim; Date.now follows the fake clock so phase times are exact) ──
const ss = new Map([['martil_token', JSON.stringify('tok')], ['martil_user', JSON.stringify({ id: 'u1' })]])
globalThis.sessionStorage = { getItem: (k) => ss.get(k) ?? null, setItem: (k, v) => ss.set(k, v), removeItem: (k) => ss.delete(k) }
globalThis.window = { location: { pathname: '/game' } }
let now = 1_000_000, q = [], idc = 0
Date.now = () => now
globalThis.setTimeout = (fn, ms) => { const id = ++idc; q.push({ id, at: now + ms, fn }); return id }
globalThis.clearTimeout = (id) => { q = q.filter((t) => t.id !== id) }
const tick = (ms) => { const end = now + ms; for (;;) { q.sort((a, b) => a.at - b.at); const n = q[0]; if (!n || n.at > end) break; q.shift(); now = n.at; n.fn() } now = end }
console.info = () => {}

const { sockets } = await import('./stubs/sio.mjs')
const { navCalls } = await import('./stubs/router.mjs')
const { useGameStore: store } = await import('./store/gameStore.mjs')
const { useSocket } = await import('./hooks/useSocket.mjs')
const G = await import('./utils/gamePhase.mjs')

let pass = 0, fail = 0
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS ', name) } catch (e) { fail++; console.log('  FAIL ', name, '\n        ', String(e.message).split('\n').slice(0, 6).join('\n         ')) } }
const st = () => store.getState()
const hand = (n, p = 'c') => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}` }))
const game = (over = {}) => ({ currentTurn: 'u2', myHand: hand(13), opponents: [{ id: 'u2', cardCount: 13 }], table: [], timeLeft: 30000, ...over })
const snap = (g, extra = {}) => ({ code: 'ABC123', status: 'playing', hostId: 'u1', players: [], game: g, setResult: null, setScores: {}, gameHistory: [], ...extra })
const lastNav = () => navCalls.at(-1)?.[0]

useSocket()
const s = sockets[0]
s.open()
s.fire('session_restored', snap(game({ myHand: hand(3, 'old') })))
const OLD = st().gameState

t('listener fase terdaftar tepat sekali', () => {
  for (const ev of ['game_countdown', 'game_dealing', 'game_started', 'game_over', 'set_over', 'cards_played', 'player_skipped', 'auto_skipped', 'rally_ended', 'game_state'])
    assert.equal(s.listeners[ev].length, 1, ev)
})
t('awal: fase playing, tanpa game_state tertahan, tanpa Pass, tanpa kartu terakhir', () => {
  assert.equal(st().phase.phase, 'playing'); assert.equal(st().pendingGameState, null); assert.deepEqual(st().passed, []); assert.equal(st().lastPlay, null)
})
t('cards_played menyimpan kartu terakhir (pemain + kombinasi)', () => {
  const combo = { type: 'pair', cards: [{ id: '9D' }, { id: '9S' }] }
  s.fire('cards_played', { playerId: 'u2', combo }); assert.deepEqual(st().lastPlay, { playerId: 'u2', combo })
  const combo2 = { type: 'single', cards: [{ id: 'AS' }] }
  s.fire('cards_played', { playerId: 'u1', combo: combo2 }); assert.deepEqual(st().lastPlay, { playerId: 'u1', combo: combo2 })
})
t('Pass: player_skipped dan auto_skipped menambah tanpa duplikat; rally_ended mengosongkan', () => {
  s.fire('player_skipped', { playerId: 'u2' }); s.fire('auto_skipped', { playerId: 'u3' }); s.fire('player_skipped', { playerId: 'u2' }); s.fire('auto_skipped', { playerId: 'u3' })
  assert.deepEqual(st().passed, ['u2', 'u3'])
  s.fire('rally_ended', { nextPlayer: 'u1' }); assert.deepEqual(st().passed, [])
})
t('Pass tanpa perubahan tidak membuat objek state baru (daftar sama)', () => {
  s.fire('player_skipped', { playerId: 'u2' }); const a = st().passed
  s.fire('player_skipped', { playerId: 'u2' }); assert.equal(st().passed, a)
  s.fire('rally_ended', {}); const b = st().passed; s.fire('rally_ended', {}); assert.equal(st().passed, b)
})
t('game_state saat playing diterapkan langsung', () => {
  s.fire('game_state', snap(game({ myHand: hand(5, 'p') }))); assert.equal(st().gameState.myHand[0].id, 'p0'); assert.equal(st().pendingGameState, null)
})

// ── game over → ending → score ──
const over = { winnerId: 'u2', scores: [{ id: 'u2', score: -5 }, { id: 'u1', score: 5 }], setScores: { u1: 5, u2: -5 }, gameHistory: [] }
t('game_over: fase ending dengan pemenang, skor game dan total set; kartu terakhir tetap tersimpan', () => {
  s.fire('game_over', over)
  assert.equal(st().phase.phase, 'ending'); assert.deepEqual(st().phase.over, { winnerId: 'u2', scores: over.scores, setScores: over.setScores })
  assert.equal(st().phase.at, now); assert.notEqual(st().lastPlay, null)
})
t('game_state tertahan saat ending (gameState lama tetap, versi baru di pendingGameState)', () => {
  const before = st().gameState
  s.fire('game_state', snap(game({ myHand: hand(13, 'n1') })))
  assert.equal(st().gameState, before); assert.equal(st().pendingGameState.game.myHand[0].id, 'n10')
})
t('2,5 dtk setelah game_over → fase score (belum sebelum itu); game_state tetap tertahan', () => {
  tick(2499); assert.equal(st().phase.phase, 'ending')
  tick(1); assert.equal(st().phase.phase, 'score'); assert.equal(st().phase.at, now)
  s.fire('game_state', snap(game({ myHand: hand(13, 'n2') }))); assert.equal(st().pendingGameState.game.myHand[0].id, 'n20'); assert.equal(st().gameState.myHand[0].id, 'p0')
})
t('game_countdown: fase countdown, durasi dari event, navigasi ke /game; game_state masih tertahan', () => {
  navCalls.length = 0
  s.fire('game_countdown', { gameNumber: 2, durationMs: 3000 })
  assert.deepEqual([st().phase.phase, st().phase.gameNumber, st().phase.durationMs, st().phase.at], ['countdown', 2, 3000, now])
  assert.equal(lastNav(), '/game'); assert.equal(st().gameState.myHand[0].id, 'p0'); assert.notEqual(st().pendingGameState, null)
})
t('timer skor lama tidak menarik countdown kembali ke score', () => {
  tick(10_000); assert.equal(st().phase.phase, 'countdown')
})
t('game_dealing: fase dealing, durasi dan sortMs dari event, game_state tertahan langsung diterapkan', () => {
  s.fire('game_dealing', { gameNumber: 2, durationMs: 5000, sortMs: 1000 })
  assert.deepEqual([st().phase.phase, st().phase.durationMs, st().phase.sortMs], ['dealing', 5000, 1000])
  assert.equal(st().pendingGameState, null); assert.equal(st().gameState.myHand[0].id, 'n20'); assert.equal(st().currentTurn, 'u2')
  assert.equal(st().roomInfo.game.myHand[0].id, 'n20')
})
t('game_state saat dealing tidak ditahan', () => {
  s.fire('game_state', snap(game({ myHand: hand(13, 'n3') }))); assert.equal(st().gameState.myHand[0].id, 'n30'); assert.equal(st().pendingGameState, null)
})
t('game_started: fase playing bersih, giliran dari event, Pass dan kartu terakhir dibersihkan, navigasi /game', () => {
  s.fire('player_skipped', { playerId: 'u2' }); navCalls.length = 0
  s.fire('game_started', { gameNumber: 2, currentTurn: 'u1' })
  assert.deepEqual([st().phase.phase, st().phase.gameNumber, st().phase.over, st().phase.final], ['playing', 2, null, false])
  assert.deepEqual(st().passed, []); assert.equal(st().lastPlay, null); assert.equal(st().currentTurn, 'u1'); assert.equal(lastNav(), '/game')
})
t('game_state pertama game baru tidak pernah tertahan setelah playing', () => {
  s.fire('game_state', snap(game({ myHand: hand(13, 'n4') }))); assert.equal(st().gameState.myHand[0].id, 'n40')
})
t('game_started membatalkan timer skor yang masih menunggu (game_over lalu game_started cepat)', () => {
  s.fire('game_over', over); s.fire('game_started', { gameNumber: 3, currentTurn: 'u1' }); tick(10_000)
  assert.equal(st().phase.phase, 'playing')
})
t('game_countdown tanpa durationMs → 4 dtk bawaan', () => {
  s.fire('game_countdown', { gameNumber: 3 }); assert.equal(st().phase.durationMs, 4000)
  s.fire('game_dealing', { gameNumber: 3, durationMs: 5000, sortMs: 1000 }); s.fire('game_started', { gameNumber: 3, currentTurn: 'u1' })
})
t('game_countdown pertama (dari lobi, gameState kosong): fase countdown dan navigasi ke /game', () => {
  store.setState({ gameState: null, phase: G.INITIAL_PHASE }); navCalls.length = 0
  s.fire('game_countdown', { gameNumber: 1, durationMs: 3000 })
  assert.equal(st().phase.phase, 'countdown'); assert.equal(lastNav(), '/game')
  s.fire('game_state', snap(game())); assert.equal(st().gameState, null, 'ditahan sampai dealing')
  s.fire('game_dealing', { gameNumber: 1, durationMs: 5000, sortMs: 1000 }); assert.notEqual(st().gameState, null)
  s.fire('game_started', { gameNumber: 1, currentTurn: 'u1' })
})
t('dispatchPhase tanpa perubahan (SCORE saat playing) tidak mengganti objek fase', () => {
  const p = st().phase; st().dispatchPhase({ type: 'SCORE' }); assert.equal(st().phase, p)
})

// ── set over ──
t('set_over: final ditandai; navigasi ke /result baru setelah 8,5 dtk (2,5 ending + 6 skor; dulu 2 dtk), ending dan skor tampil dulu', () => {
  s.fire('game_over', over); navCalls.length = 0
  s.fire('set_over', { rankings: [], setScores: over.setScores, gameHistory: [], profiles: {} })
  assert.equal(st().phase.final, true); assert.equal(st().phase.phase, 'ending')
  tick(2500); assert.equal(st().phase.phase, 'score'); assert.equal(st().phase.final, true)
  tick(5999); assert.notEqual(lastNav(), '/result')
  tick(1); assert.equal(lastNav(), '/result')
})
t('set_over: tidak menimpa navigasi bila pemain sudah meninggalkan room (setResult berganti)', () => {
  s.fire('game_over', over); s.fire('set_over', { rankings: [], setScores: {}, gameHistory: [], profiles: {} }); navCalls.length = 0
  store.setState({ setResult: null }); tick(9000); assert.notEqual(lastNav(), '/result')
})
t('COUNTDOWN set baru membersihkan final', () => {
  s.fire('game_countdown', { gameNumber: 1, durationMs: 3000 }); assert.equal(st().phase.final, false)
})

// ── lanes (the combo each player last played, near their seat) ──
t('lanes: cards_played memasang jalur pemainnya; kartu lama pemain lain tetap', () => {
  s.fire('session_restored', snap(game())); const c1 = { type: 'single', cards: [{ id: '5D' }] }, c2 = { type: 'single', cards: [{ id: '6C' }] }
  s.fire('cards_played', { playerId: 'u2', combo: c1 }); s.fire('cards_played', { playerId: 'u3', combo: c2 })
  assert.deepEqual(st().lanes, { u2: c1, u3: c2 })
})
t('lanes: turn_changed membersihkan jalur pemilik giliran seketika (jalur lain tetap); giliran tanpa jalur tidak mengubah state', () => {
  const before = st().lanes; s.fire('turn_changed', { currentTurn: 'u3' })
  assert.deepEqual(Object.keys(st().lanes), ['u2']); assert.equal(st().currentTurn, 'u3')
  const now2 = st().lanes; s.fire('turn_changed', { currentTurn: 'u4' }); assert.equal(st().lanes, now2, 'objek sama')
  assert.notEqual(before, st().lanes)
})
t('lanes: pemain yang main lagi mengganti jalurnya; pemain yang pass tidak memunculkan jalur lamanya lagi', () => {
  const c3 = { type: 'single', cards: [{ id: '9S' }] }; s.fire('cards_played', { playerId: 'u2', combo: c3 }); assert.deepEqual(st().lanes.u2, c3)
  s.fire('turn_changed', { currentTurn: 'u2' }); s.fire('player_skipped', { playerId: 'u2' }); s.fire('turn_changed', { currentTurn: 'u3' })
  assert.equal(st().lanes.u2, undefined)
})
t('lanes: rally_ended dan game_started mengosongkan semua jalur', () => {
  s.fire('cards_played', { playerId: 'u4', combo: { type: 'single', cards: [{ id: '2S' }] } }); s.fire('rally_ended', {}); assert.deepEqual(st().lanes, {})
  s.fire('cards_played', { playerId: 'u4', combo: { type: 'single', cards: [{ id: '2S' }] } }); s.fire('game_started', { gameNumber: 9, currentTurn: 'u1' }); assert.deepEqual(st().lanes, {})
})
t('lanes: session_restored membangun jalur dari meja server (kecuali pemilik giliran); reset ruang mengosongkannya', () => {
  const table = [{ playerId: 'u2', combo: { type: 'single', cards: [{ id: '5D' }] } }, { playerId: 'u3', combo: { type: 'single', cards: [{ id: '7C' }] } }]
  s.fire('session_restored', snap(game({ table, currentTurn: 'u3' }))); assert.deepEqual(Object.keys(st().lanes), ['u2'])
  st().clearRoomState(); assert.deepEqual(st().lanes, {})
})

// ── resets ──
const dirty = () => { s.fire('game_over', over); s.fire('game_state', snap(game())); s.fire('player_skipped', { playerId: 'u2' }); s.fire('cards_played', { playerId: 'u2', combo: { cards: [] } }) }
const clean = () => { assert.equal(st().phase, G.INITIAL_PHASE); assert.equal(st().pendingGameState, null); assert.deepEqual(st().passed, []); assert.equal(st().lastPlay, null) }
t('session_restored mengembalikan fase, game_state tertahan, Pass, kartu terakhir ke awal', () => { dirty(); s.fire('session_restored', snap(game())); clean() })
t('keluar room (clearRoomState) dan logout mengembalikan semuanya ke awal', () => {
  dirty(); st().clearRoomState(); clean()
  dirty(); st().logout(); clean()
})
t('timer skor yang tersisa tidak mengubah fase setelah reset', () => {
  s.fire('session_restored', snap(game())); s.fire('game_over', over); st().clearRoomState(); tick(10_000); clean()
})

console.log(`\n${pass}/${pass + fail} lulus`); process.exit(fail ? 1 : 0)
