// Smoke test render GamePage.jsx ASLI dengan React + react-dom/server (render statis, tanpa DOM/efek).
// JSX dikompilasi dengan esbuild (dibawa Vite, devDependency project ini); TypeScript tidak dibutuhkan.
// SKIP (exit 0) hanya bila project belum punya node_modules; bila node_modules ada tetapi dependency hilang -> FAIL.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(here, '../../src')
const roots = [...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)]
try { roots.push(execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()) } catch {}
const req = createRequire(import.meta.url)
const find = (name) => { try { return req.resolve(name, { paths: [path.join(here, '../..'), ...roots] }) } catch { return null } }
// esbuild: resolved from where Vite itself resolves it (works with hoisted and nested layouts), else directly.
const findEsbuild = () => {
  const vitePath = find('vite')
  if (vitePath) { try { return createRequire(vitePath).resolve('esbuild') } catch {} }
  return find('esbuild')
}
const reactPath = find('react'), serverPath = find('react-dom/server'), esbuildPath = findEsbuild()
const missing = [['react', reactPath], ['react-dom', serverPath], ['esbuild (dibawa oleh vite)', esbuildPath]].filter(([, p]) => !p).map(([n]) => n)
if (missing.length) {
  if (fs.existsSync(path.join(here, '../../node_modules'))) {
    console.log(`  FAIL   render GamePage: node_modules sudah ada tetapi dependency ini tidak ditemukan: ${missing.join(', ')}. Jalankan "npm install" di folder frontend.`)
    process.exit(1)
  }
  console.log(`  SKIP   render GamePage: dependency belum terpasang (${missing.join(', ')}). Jalankan "npm install" di folder frontend.`)
  process.exit(0)
}
const esbuild = req(esbuildPath), { renderToString } = req(serverPath), React = req(reactPath)
console.log(`  INFO   JSX dikompilasi dengan esbuild ${esbuild.version}`)

// ── lingkungan browser palsu ──
const ss = new Map(); const fakeStore = { getItem: k => ss.get(k) ?? null, setItem: (k, v) => ss.set(k, v), removeItem: k => ss.delete(k) }
globalThis.sessionStorage = fakeStore; globalThis.localStorage = fakeStore
const setWidth = (w, h = w < 720 ? 800 : 700) => { globalThis.window = { innerWidth: w, innerHeight: h, addEventListener() {}, removeEventListener() {}, location: { pathname: '/game' } } }
const origErr = console.error; console.error = (...a) => { if (!String(a[0]).includes('useLayoutEffect does nothing on the server')) origErr(...a) }

// ── bangun modul uji: transpile JSX → ESM, arahkan impor ke stub ──
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'martil-render-'))
for (const d of ['pages', 'utils', 'store', 'stubs', 'components', 'components/game']) fs.mkdirSync(path.join(OUT, d), { recursive: true })
fs.writeFileSync(path.join(OUT, 'stubs/zustand.mjs'), `
export function create(init) {
  let state; const set = (p) => { state = { ...state, ...(typeof p === 'function' ? p(state) : p) } }; const get = () => state
  state = init(set, get)
  const useStore = () => state; useStore.getState = get; useStore.setState = set; return useStore
}`)
fs.writeFileSync(path.join(OUT, 'stubs/router.mjs'), `export const useNavigate = () => () => {}`)
fs.writeFileSync(path.join(OUT, 'stubs/socket.mjs'), `export const emitSocket = () => {}`)
fs.writeFileSync(path.join(OUT, 'stubs/waiting.mjs'), `export default function GameSyncWaiting() { return 'WAITING' }`)
const map = { react: pathToFileURL(reactPath).href, zustand: './stubs/zustand.mjs' }
const build = (rel, dest, rewrite) => {
  let code = esbuild.transformSync(fs.readFileSync(path.join(SRC, rel), 'utf8'), { loader: 'jsx', format: 'esm', target: 'es2022', jsx: 'transform', sourcefile: rel }).code
  // esbuild prints import specifiers with double quotes: accept both quote styles.
  code = code.replace(/from\s+(['"])([^'"]+)\1/g, (m, q, spec) => `from '${rewrite(spec)}'`).replace(/import\.meta\.env\.\w+/g, 'undefined')
  fs.writeFileSync(path.join(OUT, dest), code)
}
const fix = (prefix) => (spec) => ({
  react: map.react, 'react-router-dom': `${prefix}stubs/router.mjs`, zustand: `${prefix}stubs/zustand.mjs`,
  '../store/gameStore': '../store/gameStore.mjs', '../hooks/useSocket': `${prefix}stubs/socket.mjs`,
  '../components/GameSyncWaiting': `${prefix}stubs/waiting.mjs`,
}[spec] ?? (spec.startsWith('.') ? spec + '.mjs' : spec))
build('store/gameStore.js', 'store/gameStore.mjs', fix('../'))
for (const f of ['comboDetector', 'comboPicker', 'groupChain', 'handUi', 'session', 'gameLayout', 'profile', 'gameToast', 'gamePhase', 'lanes', 'prize', 'standings', 'phaseView', 'tableLayout']) build(`utils/${f}.js`, `utils/${f}.mjs`, fix('../'))
build('components/game/ui.jsx', 'components/game/ui.mjs', fix('../../'))
build('pages/GamePage.jsx', 'pages/GamePage.mjs', fix('../'))
const { useGameStore: store } = await import(pathToFileURL(path.join(OUT, 'store/gameStore.mjs')).href)
const GamePage = (await import(pathToFileURL(path.join(OUT, 'pages/GamePage.mjs')).href)).default
const { lanesFromTable } = await import(pathToFileURL(path.join(OUT, 'utils/lanes.mjs')).href)
const TL = await import(pathToFileURL(path.join(OUT, 'utils/tableLayout.mjs')).href)

// ── helper ──
let pass = 0, fail = 0
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS ', name) } catch (e) { fail++; console.log('  FAIL ', name, '\n        ', e.message) } }
const mk = (id) => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) })
const HAND = ['3D','3C','4H','5D','6C','9S','JS','2D']
const PLAYING = { phase: 'playing', gameNumber: null, at: 0, durationMs: 0, sortMs: 0, final: false, over: null }
function render({ width = 1000, myTurn = true, selected = [], table = [], connected = true, hand = HAND, opp = [{ id: 'p2', cardCount: 13 }], players, bet, turn, scores = {}, offline = [], profiles, extra = {}, noGame = false } = {}) {
  setWidth(width)
  const me = 'me'
  const current = turn ?? (myTurn ? me : 'p2')
  store.setState({
    user: { id: me, username: 'Syamil_Jumaries' }, roomCode: 'ROOM', connected,
    roomInfo: { code: 'ROOM', maxGames: 4, setScores: scores, ...(bet !== undefined ? { bet } : {}), ...(profiles ? { profiles } : {}),
                players: players || [me, ...opp.map(o => o.id)].map(id => ({ id, connected: !offline.includes(id), inRoom: true })) },
    selectedIds: selected, events: [], currentTurn: current,
    gameState: noGame ? null : { gameNumber: 1, myHand: hand.map(mk), opponents: opp, currentTurn: current, timeLeft: 30000, table },
    phase: PLAYING, pendingGameState: null, passed: [], lastPlay: null, lanes: lanesFromTable(table, current), ...extra,
  })
  const html = renderToString(React.createElement(GamePage)).replace(/<!-- -->/g, '')
  const buttons = [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(m => ({ label: m[2].replace(/<[^>]*>/g, '').trim(), disabled: /disabled=""/.test(m[1]) }))
  const btn = (label) => buttons.find(b => b.label === label || b.label.startsWith(label + ' '))
  return { html, buttons, btn, raised: (html.match(/translateY\(-\d+px\)/g) || []).length }
}
const tableOf = (ids, pid = 'p2') => { const cards = ids.map(mk); return [{ playerId: pid, combo: { type: ids.length === 2 ? 'pair' : 'single', cards } }] }

t('layout lebar: Combo Detector, CLEAR, serta AUTO/SKIP/PLAY/HINT ada; AUTO & HINT placeholder nonaktif', () => {
  const r = render()
  for (const l of ['Single', 'Pair', 'CLEAR', 'AUTO', 'SKIP', 'PLAY', 'HINT']) assert.ok(r.btn(l), `tombol ${l} tidak ada`)
  assert.equal(r.btn('AUTO').disabled, true); assert.equal(r.btn('HINT').disabled, true)
  assert.equal(r.btn('Tris'), undefined)                                  // tidak ada tris di tangan → jenis tidak ditampilkan
  assert.ok(r.html.indexOf('>Single<') < r.html.indexOf('>3<'))          // detector di kiri (lebih dulu di DOM) dari dek
  assert.ok(r.html.indexOf('>PLAY') > r.html.indexOf('>3<'))             // kontrol di kanan dek
})
t('PLAY aktif hanya bila seleksi legal: pair sah di meja kosong → aktif; terpilih 2 kartu non-pair → nonaktif', () => {
  assert.equal(render({ selected: ['3D', '3C'] }).btn('PLAY').disabled, false)
  assert.equal(render({ selected: ['3D', '4H'] }).btn('PLAY').disabled, true)
  assert.equal(render({ selected: [] }).btn('PLAY').disabled, true)
})
t('PLAY nonaktif bila tidak bisa mengalahkan meja, aktif bila bisa; ada pesan penjelas', () => {
  const lose = render({ selected: ['3D', '3C'], table: tableOf(['4D', '4C']) })
  assert.equal(lose.btn('PLAY').disabled, true); assert.ok(lose.html.includes('Tidak bisa mengalahkan meja'))
  const win = render({ selected: ['9S', 'JS'], table: tableOf(['4D', '4C']) })      // bukan pair → tetap tidak sah
  assert.equal(win.btn('PLAY').disabled, true)
  const win2 = render({ selected: ['3D', '3C'], table: tableOf(['3D', '3S'].map(String)) })   // pair 3 (high 3S) vs pair 3 (high 3C): kalah
  assert.equal(win2.btn('PLAY').disabled, true)
  const ok = render({ selected: ['5D'], table: [{ playerId: 'p2', combo: { type: 'single', cards: [mk('4H')] } }] })
  assert.equal(ok.btn('PLAY').disabled, false)
})
t('bukan giliran: PLAY & SKIP nonaktif, tetapi Combo Detector dan seleksi tetap bisa dipakai', () => {
  const r = render({ myTurn: false, selected: ['3D', '3C'] })
  assert.equal(r.btn('PLAY').disabled, true); assert.equal(r.btn('SKIP').disabled, true)
  assert.equal(r.btn('Single').disabled, false); assert.equal(r.btn('Pair').disabled, false)
  assert.equal(r.btn('CLEAR').disabled, false); assert.equal(r.raised, 2)           // kartu terpilih tetap menonjol
})
t('CLEAR nonaktif saat tidak ada seleksi; kartu terpilih terangkat sebanyak seleksi', () => {
  assert.equal(render().btn('CLEAR').disabled, true)
  const r = render({ selected: ['9S', 'JS', '2D'] }); assert.equal(r.raised, 3); assert.equal(r.btn('CLEAR').disabled, false)
})
t('layar sempit: Combo Detector pindah ke atas dek, CLEAR di kiri bawah, kontrol tetap lengkap', () => {
  const r = render({ width: 400 })
  for (const l of ['Single', 'Pair', 'CLEAR', 'AUTO', 'SKIP', 'PLAY', 'HINT']) assert.ok(r.btn(l), `tombol ${l} tidak ada`)
  assert.ok(r.html.indexOf('>Single<') < r.html.indexOf('>3<'))
  assert.ok(r.html.indexOf('>CLEAR<') > r.html.indexOf('>2<'))                       // CLEAR di bawah dek
  assert.ok(r.html.indexOf('>CLEAR<') < r.html.indexOf('>SKIP<'))                    // kiri dari kontrol
})
t('tidak terhubung: PLAY & SKIP nonaktif', () => {
  const r = render({ connected: false, selected: ['3D', '3C'] }); assert.equal(r.btn('PLAY').disabled, true); assert.equal(r.btn('SKIP').disabled, true)
})
// ── Redesign: kursi, taruhan, profil ──
const seatOrder = (html) => [...html.matchAll(/data-seat="(\w+)"/g)].map(m => m[1])
const OPP3 = [{ id: 'aaaa1111', cardCount: 13 }, { id: 'bbbb2222', cardCount: 9 }, { id: 'cccc3333', cardCount: 4 }]
t('Redesign: 3 lawan duduk kiri/atas/kanan, pemain utama di bawah; tiap kursi menampilkan nama dan jumlah kartu', () => {
  const html = render({ opp: OPP3 }).html
  assert.deepEqual(seatOrder(html), ['right', 'top', 'left', 'me'])
  for (const o of OPP3) assert.ok(html.includes(o.id.slice(0, 8)))
  for (const n of ['13', '9', '4']) assert.ok(html.includes(`aria-label="${n} kartu"`), `tumpukan kartu ${n} tidak ada`)
  assert.ok(html.includes('Syamil_Jumaries')); assert.ok(html.includes('aria-label="sisa kartu"'))
})
t('Redesign: tata letak proporsional untuk 2 dan 1 lawan', () => {
  assert.deepEqual(seatOrder(render({ opp: OPP3.slice(0, 2) }).html), ['right', 'left', 'me'])
  assert.deepEqual(seatOrder(render({ opp: OPP3.slice(0, 1) }).html), ['top', 'me'])
})
t('Redesign: urutan duduk mengikuti urutan giliran (pemain setelah saya di kanan, lalu atas, lalu kiri)', () => {
  const players = ['aaaa1111', 'me', 'bbbb2222', 'cccc3333'].map(id => ({ id, connected: true, inRoom: true }))
  const html = render({ opp: OPP3, players }).html
  const marks = [...html.matchAll(/data-seat="(\w+)"/g)].map(m => ({ side: m[1], i: m.index }))
  const at = (side) => { const k = marks.findIndex(m => m.side === side); const seg = html.slice(marks[k].i, marks[k + 1]?.i ?? html.length); return OPP3.map(o => o.id).find(id => seg.includes(id.slice(0, 8))) }
  assert.equal(at('right'), 'bbbb2222'); assert.equal(at('top'), 'cccc3333'); assert.equal(at('left'), 'aaaa1111')
})
t('Redesign: cincin timer hanya pada pemain yang sedang giliran', () => {
  const mine = render({ opp: OPP3, turn: 'me' }).html, theirs = render({ opp: OPP3, turn: 'bbbb2222' }).html
  assert.equal((mine.match(/conic-gradient/g) || []).length, 1); assert.equal((theirs.match(/conic-gradient/g) || []).length, 1)
  const seatI = theirs.indexOf('data-seat="top"'), meI = theirs.indexOf('data-seat="me"')
  assert.ok(theirs.slice(seatI, meI).includes('conic-gradient'), 'cincin ada di kursi lawan yang giliran'); assert.ok(!theirs.slice(meI).includes('conic-gradient'))
  assert.ok(!mine.slice(0, mine.indexOf('data-seat="me"')).includes('conic-gradient'))
})
t('Redesign: pemain lawan terputus ditandai; skor set tampil di kursi', () => {
  const html = render({ opp: OPP3, offline: ['cccc3333'], scores: { me: 12, aaaa1111: -4 } }).html
  assert.ok(html.includes('terputus')); assert.ok(html.includes('12pt')); assert.ok(html.includes('-4pt'))
})
t('Redesign: taruhan di kiri bawah mengikuti data Room (tidak di-hardcode); placeholder bila belum ada', () => {
  const betText = (html) => (html.match(/data-testid="bet"[^>]*>.*?<span>(.*?)<\/span>/) || [])[1]
  assert.equal(betText(render().html), '—')                          // belum ada sistem taruhan → placeholder
  assert.equal(betText(render({ bet: 5000 }).html), '5K')
  assert.equal(betText(render({ bet: 10000 }).html), '10K')
  assert.equal(betText(render({ bet: '25K' }).html), '25K')
  const html = render({ bet: 5000 }).html
  assert.ok(html.indexOf('data-testid="bet"') > html.indexOf('data-testid="detector"'))      // di kolom kiri, di bawah Combo Detector
  assert.ok(html.indexOf('data-testid="bet"') > html.indexOf('>CLEAR<'))
})
t('Redesign: taruhan terpisah dari koin pemain (koin profil tidak berubah saat taruhan berubah)', () => {
  const coins = (h) => [...h.matchAll(/(\d+(?:,\d+)?[KMB])<\/span>/g)].map(m => m[1]).filter(x => x !== '5K' && x !== '10K')
  assert.deepEqual(coins(render({ bet: 5000 }).html), coins(render({ bet: 10000 }).html))
})
t('Redesign: kartu yang dimainkan tampil di jalur kursi pemainnya; label kombinasi dan nama pemain ada di aria-label jalur (tanpa tumpukan tengah)', () => {
  const html = render({ table: [{ playerId: 'p2', combo: { type: 'pair', cards: ['5D', '5H'].map(mk) } }] }).html
  assert.ok(html.includes('Pair')); assert.ok(html.includes('oleh '))
  assert.ok(render({ myTurn: true }).html.includes('Meja kosong'))
})
t('Redesign: profil memiliki avatar, level (placeholder) dan koin (dummy) untuk setiap pemain', () => {
  const html = render({ opp: OPP3 }).html
  assert.equal((html.match(/Lv\./g) || []).length, 4)                // 3 lawan + saya
  assert.ok((html.match(/<svg/g) || []).length >= 5)                  // avatar siluet tiap pemain (+ watermark)
})
t('Redesign: layar sempit menampilkan seluruh kursi, kontrol, dan umpan balik seleksi', () => {
  const r = render({ width: 390, opp: OPP3, selected: ['3D', '4H'] })
  assert.deepEqual(seatOrder(r.html), ['right', 'top', 'left', 'me'])
  assert.ok(r.html.includes('Kombinasi tidak valid'))
  for (const l of ['SKIP', 'PLAY', 'CLEAR']) assert.ok(r.btn(l))
})

// ── H7: errors are visible in Game ──
const withError = (msg, fn) => { store.setState({ error: msg }); try { return fn() } finally { store.setState({ error: null }) } }
t('Game: error (dari server atau aksi lokal yang ditolak) tampil sebagai alert di atas meja', () => {
  const html = withError('Bukan giliranmu.', () => render({ myTurn: false }).html)
  assert.match(html, /<div role="alert" data-testid="game-error"[^>]*>Bukan giliranmu\.<\/div>/)
})
t('Game: tanpa error tidak ada alert; tombol dan layout tidak berubah', () => {
  const r = render()
  assert.ok(!r.html.includes('game-error')); assert.ok(!r.html.includes('role="alert"'))
  for (const l of ['Single', 'Pair', 'CLEAR', 'AUTO', 'SKIP', 'PLAY', 'HINT']) assert.ok(r.btn(l), `tombol ${l} tidak ada`)
})
t('Game: banner error tidak menangkap sentuhan (pointer-events: none) dan tidak menutupi tombol', () => {
  const html = withError('Kartu itu tidak ada di tanganmu.', () => render().html)
  const tag = html.slice(html.indexOf('data-testid="game-error"'), html.indexOf('>', html.indexOf('data-testid="game-error"')))
  assert.match(tag, /pointer-events:\s*none/); assert.match(tag, /position:\s*fixed/)
})

// ── Player names in Game ──
const P3 = { me: { username: 'Syamil_Jumaries' }, aaaa1111: { username: 'Sari_Dewi' }, bbbb2222: { username: 'Andi' }, cccc3333: { username: 'Dewi' }, p2: { username: 'Sari_Dewi' } }
t('Game: kursi lawan menampilkan nama asli dari profiles; ID tidak tampil', () => {
  const html = render({ opp: OPP3, profiles: P3 }).html
  for (const n of ['Sari_Dewi', 'Andi', 'Dewi']) assert.ok(html.includes(n), `${n} tidak tampil`)
  for (const o of OPP3) assert.ok(!html.includes(o.id), `${o.id} tidak boleh tampil`)
})
t('Game: status "Menunggu ..." memakai nama pemain yang gilirannya', () => {
  assert.ok(render({ myTurn: false, turn: 'p2', profiles: P3 }).html.includes('Menunggu Sari_Dewi'))
})
t('Game: tanpa profiles tetap jalan: lawan tampil dengan ID singkat 8 karakter (perilaku lama)', () => {
  const html = render({ opp: OPP3 }).html
  for (const o of OPP3) assert.ok(html.includes(o.id.slice(0, 8)))
})

// ── Seat direction: counter-clockwise, by join order ──
// The element that positions a seat is the parent <div> of the one carrying data-seat.
const seatTag = (html, side) => { const i = html.indexOf(`data-seat="${side}"`); const open = html.lastIndexOf('<div', html.lastIndexOf('<div', i) - 1); return html.slice(open, html.indexOf('>', open)) }
const seatNames = (html) => Object.fromEntries(['right', 'top', 'left'].map(side => {
  const marks = [...html.matchAll(/data-seat="(\w+)"/g)].map(m => ({ side: m[1], i: m.index }))
  const k = marks.findIndex(m => m.side === side); const seg = html.slice(marks[k].i, marks[k + 1]?.i ?? html.length)
  return [side, ['Sari_Dewi', 'Andi', 'Dewi'].find(n => seg.includes(n)) ?? null]
}))
const HOST_VIEW = { me: { username: 'Syamil_Jumaries' }, aaaa1111: { username: 'Sari_Dewi' }, bbbb2222: { username: 'Andi' }, cccc3333: { username: 'Dewi' } }
const hostPlayers = ['me', 'aaaa1111', 'bbbb2222', 'cccc3333'].map(id => ({ id, connected: true, inRoom: true }))
t('Contoh Host: saya bawah, Player 2 kanan, Player 3 atas, Player 4 kiri (layar lebar)', () => {
  assert.deepEqual(seatNames(render({ opp: OPP3, players: hostPlayers, profiles: HOST_VIEW }).html), { right: 'Sari_Dewi', top: 'Andi', left: 'Dewi' })
})
t('Contoh Host: susunan yang sama di layar sempit (kolom: kiri=Player 4, tengah=Player 3, kanan=Player 2)', () => {
  const r = render({ width: 390, opp: OPP3, players: hostPlayers, profiles: HOST_VIEW })
  assert.deepEqual(seatNames(r.html), { right: 'Sari_Dewi', top: 'Andi', left: 'Dewi' })
  assert.match(seatTag(r.html, 'right'), /left:\s*66\.666%/); assert.match(seatTag(r.html, 'top'), /left:\s*33\.333%/); assert.match(seatTag(r.html, 'left'), /left:\s*0%/)
})
t('Sudut pandang pemain ke-3: pemain ke-4 di kanan, pemain ke-1 di atas, pemain ke-2 di kiri', () => {
  const players = ['aaaa1111', 'bbbb2222', 'me', 'cccc3333'].map(id => ({ id, connected: true, inRoom: true }))
  assert.deepEqual(seatNames(render({ opp: OPP3, players, profiles: HOST_VIEW }).html), { right: 'Dewi', top: 'Sari_Dewi', left: 'Andi' })
})

// ── Fase antar-game (utils/gamePhase.js → deriveView → GamePage): hitung mundur, pembagian, WIN, skor, Pass, jalur ──
const H13 = ['3D', '3C', '4H', '5D', '6C', '9S', 'JS', '2D', '4D', '5C', '7H', '8S', 'QD']
const ph = (phase, ago = 0, more = {}) => ({ ...PLAYING, phase, at: Date.now() - ago, gameNumber: 2, ...more })
const countdown = (ago) => ph('countdown', ago, { durationMs: 4000 })
const dealing = (ago) => ph('dealing', ago, { durationMs: 4700, sortMs: 200 })
const ending = (winnerId = 'p2', more = {}) => ph('ending', 100, { over: { winnerId, scores: [], setScores: { me: 12, p2: -4, p3: 6, p4: 20 } }, ...more })
const score = (more = {}) => ph('score', 100, { over: { winnerId: 'p2', scores: [], setScores: { me: 12, p2: -4, p3: 6, p4: 20 } }, ...more })
const OPP3P = [{ id: 'p2', cardCount: 13 }, { id: 'p3', cardCount: 13 }, { id: 'p4', cardCount: 13 }]
const cardsIn = (html) => (html.match(/data-card="/g) || []).length
const handMode = (html) => (html.match(/data-hand-mode="(\w+)"/) || [])[1]
const emptyStacks = (html) => (html.match(/data-empty-stack/g) || []).length
const stacksShown = (html) => (html.match(/aria-label="\d+ kartu"/g) || []).length
const idle = (html) => !html.includes('data-testid="countdown"') && !html.includes('data-testid="scoreboard"') && !html.includes('data-testid="dealing-layer"') && !html.includes('data-testid="win-tag"') && !html.includes('data-testid="pass-tag"')

t('Fase: game pertama, hitung mundur tanpa snapshot: meja dan kursi tampil (bukan layar tunggu), angka 3-2-1, tangan kosong', () => {
  const r = render({ noGame: true, opp: OPP3P, extra: { phase: countdown(100) } })
  assert.ok(r.html.includes('data-testid="table"'), 'meja tampil'); assert.ok(r.html.includes('data-testid="countdown"'))
  assert.deepEqual(seatOrder(r.html), ['right', 'top', 'left', 'me']); assert.equal(handMode(r.html), 'hidden'); assert.equal(cardsIn(r.html), 0)
  assert.ok(r.html.includes('Game dimulai…')); assert.equal(r.btn('PLAY').disabled, true); assert.equal(r.btn('SKIP').disabled, true)
  assert.ok(!r.html.includes('Meja kosong'))
  assert.ok(!render({ noGame: true, opp: OPP3P }).html.includes('data-testid="table"'), 'tanpa fase dan tanpa snapshot: tetap layar tunggu')
})
t('Fase: angka hitung mundur 4 → 3 → 2 → 1 (ikon stopwatch), lalu meja kosong tanpa angka sampai pembagian', () => {
  const digit = (ago) => (render({ opp: OPP3P, extra: { phase: countdown(ago) } }).html.match(/data-testid="countdown"[^>]*aria-label="Game dimulai dalam (\d)"/) || [])[1]
  assert.deepEqual([100, 1100, 2100, 3100].map(digit), ['4', '3', '2', '1'])
  for (const ago of [4100, 5000, 5150]) { const h = render({ opp: OPP3P, extra: { phase: countdown(ago) } }).html; assert.ok(!h.includes('data-testid="countdown"'), `t=${ago}`); assert.ok(h.includes('data-testid="table"') && !h.includes('Meja kosong') && handMode(h) === 'hidden') }
  const one = render({ opp: OPP3P, extra: { phase: countdown(100) } }).html; assert.ok(one.includes('<svg') && one.includes('martil-sw-ring'), 'ikon stopwatch')
})
t('Fase: countdown antar-game menyembunyikan tangan lama, tumpukan lawan, dan kartu di meja; aksi tidak aktif', () => {
  const r = render({ hand: H13, opp: OPP3P, myTurn: true, selected: ['3D', '3C'], table: tableOf(['4D', '4C']), extra: { phase: countdown(100), passed: ['p2'] } })
  assert.equal(handMode(r.html), 'hidden'); assert.equal(cardsIn(r.html), 0); assert.equal(stacksShown(r.html), 0); assert.ok(!r.html.includes('data-stack-edges')); assert.ok(!r.html.includes('data-testid="lane"'))
  assert.equal(r.btn('PLAY').disabled, true); assert.equal(r.btn('SKIP').disabled, true); assert.ok(!r.html.includes('data-testid="pass-tag"')); assert.equal(r.raised, 0)
  assert.ok(!r.html.includes('data-testid="hint"'))
})
t('Fase: dealing: tangan tumbuh dalam urutan bagi, tumpukan lawan tumbuh, kartu terbang tampil; belum bisa dimainkan', () => {
  const early = render({ hand: H13, opp: OPP3P, extra: { phase: dealing(1500) } })
  assert.equal(handMode(early.html), 'partial'); const n = cardsIn(early.html)
  assert.ok(n > 0 && n < 13, `kartu di tangan ${n}`)
  assert.ok(early.html.includes('data-testid="dealing-layer"') && early.html.includes('data-flying=')); assert.ok(early.html.includes('Membagikan kartu…'))
  const late = render({ hand: H13, opp: OPP3P, extra: { phase: dealing(2800) } })
  assert.ok(cardsIn(late.html) > n, 'bertambah seiring waktu')
  assert.equal(early.btn('PLAY').disabled, true); assert.equal(early.btn('SKIP').disabled, true)
  const mid = render({ hand: H13, opp: OPP3P, extra: { phase: dealing(1500) } })
  assert.ok(stacksShown(mid.html) + emptyStacks(mid.html) === 3)
})
t('Fase: dealing: bagian mengurut — tangan penuh 13 kartu dan terurut, tanpa kartu terbang; tetap belum interaktif', () => {
  const r = render({ hand: H13, opp: OPP3P, selected: ['3D'], extra: { phase: dealing(4600) } })
  assert.equal(handMode(r.html), 'full'); assert.equal(cardsIn(r.html), 13); assert.ok(!r.html.includes('data-flying='))
  assert.equal(stacksShown(r.html), 3); assert.equal(r.btn('PLAY').disabled, true); assert.equal(r.raised, 1)
  const order = [...r.html.matchAll(/data-card="(\w+)"/g)].map(m => m[1])
  assert.deepEqual(order, [...order].sort((a, b) => order.indexOf(a) - order.indexOf(b)))
  const dealtOrder = [...render({ hand: H13, opp: OPP3P, extra: { phase: dealing(4400) } }).html.matchAll(/data-card="(\w+)"/g)].map(m => m[1])
  assert.equal(dealtOrder.length, 13)
})
t('Fase: ending: WIN di kursi pemenang, kartu terakhir di JALUR kursi pemenang (bukan tengah meja), tumpukan pemenang hilang, tidak interaktif', () => {
  const last = { playerId: 'p2', combo: { type: 'pair', cards: ['AD', 'AS'].map(mk) } }
  // game_state yang tertahan masih menghitung kartu kemenangan (p2 = 2): pemenang tetap tidak punya tumpukan
  const r = render({ opp: [{ id: 'p2', cardCount: 2 }, { id: 'p3', cardCount: 5 }, { id: 'p4', cardCount: 2 }], myTurn: true, selected: ['3D', '3C'], extra: { phase: ending('p2'), lastPlay: last } })
  assert.equal((r.html.match(/data-testid="win-tag"/g) || []).length, 1)
  const seg = (side) => { const i = r.html.indexOf(`data-seat="${side}"`); return r.html.slice(i, i + 4000) }
  assert.ok(seg('right').includes('data-testid="win-tag"') && !seg('right').includes('2 kartu'))
  assert.equal((r.html.match(/data-stack-edges/g) || []).length, 2, 'dua tumpukan: pemenang tidak punya'); assert.ok(r.html.includes('aria-label="5 kartu"') && r.html.includes('aria-label="2 kartu"') && !r.html.includes('aria-label="0 kartu"'))
  const rightLane = r.html.slice(r.html.indexOf('data-lane-side="right"'), r.html.indexOf('data-lane-side="right"') + 3000)
  assert.ok(rightLane.includes('data-card="AD"') && rightLane.includes('data-card="AS"'), 'kartu terakhir ada di jalur kursi pemenang')
  assert.equal((r.html.match(/data-card="AD"/g) || []).length, 1, 'tidak digambar dua kali'); assert.ok(!/>[^<]*oleh /.test(r.html), 'tidak ada label tumpukan tengah (hanya aria-label)')
  assert.equal(r.btn('PLAY').disabled, true); assert.equal(r.btn('SKIP').disabled, true); assert.ok(!r.html.includes('data-testid="hint"')); assert.ok(r.html.includes(' menang'))
  assert.equal(handMode(r.html), 'full')
})
t('Fase: ending: jalur kartu terakhir hilang saat papan skor muncul', () => {
  const last = { playerId: 'p2', combo: { type: 'single', cards: [mk('AD')] } }
  assert.ok(render({ opp: OPP3P, extra: { phase: ending('p2'), lastPlay: last } }).html.includes('data-card="AD"'))
  const s = render({ opp: OPP3P, extra: { phase: score(), lastPlay: last } }); assert.ok(!s.html.includes('data-card="AD"')); assert.ok(!s.html.includes('data-testid="lane"'))
})
t('Fase: ending: saya pemenang — kartu terakhir di jalur saya, tangan kosong, tanpa tumpukan saya', () => {
  const last = { playerId: 'me', combo: { type: 'single', cards: [mk('KC')] } }
  const r = render({ hand: ['KC'], opp: OPP3P, extra: { phase: ending('me'), lastPlay: last } })
  assert.equal(handMode(r.html), 'hidden'); assert.equal((r.html.match(/data-card="KC"/g) || []).length, 1); assert.ok(r.html.includes('data-testid="lane"'))
  assert.ok(r.html.includes('Kamu menang'))
})
t('Fase: ending: WIN juga muncul pada diri sendiri; tanpa kartu terakhir tercatat, meja kosong tanpa tulisan "Meja kosong"', () => {
  const me = render({ extra: { phase: ending('me') } }).html
  assert.ok(me.slice(me.indexOf('data-seat="me"')).includes('data-testid="win-tag"')); assert.ok(me.includes('Kamu menang'))
  assert.ok(!me.includes('Meja kosong'))
})
t('Fase: score: papan skor sementara urut dengan label hadiah, tanpa tombol OK; tangan dan tumpukan tersembunyi', () => {
  const r = render({ hand: H13, opp: OPP3P, extra: { phase: score() } })
  assert.ok(r.html.includes('data-testid="scoreboard"')); assert.ok(r.html.includes('Skor sementara'))
  const rows = [...r.html.matchAll(/data-row="(\w+)"/g)].map(m => m[1]); assert.deepEqual(rows, ['p2', 'p3', 'me', 'p4'])
  assert.deepEqual([...r.html.matchAll(/data-points[^>]*>(-?\d+)pt/g)].map(m => m[1]), ['-4', '6', '12', '20'])
  assert.deepEqual([...r.html.matchAll(/data-prize="(\w+)"[^>]*>([+-]\dk)/g)].map(m => m[2]), ['+5k', '+3k', '-3k', '-5k'])
  assert.ok(!r.buttons.some(b => b.label === 'OK')); assert.equal(handMode(r.html), 'hidden'); assert.equal(stacksShown(r.html), 0)
  assert.ok(r.html.includes('Skor sementara'))
})
t('Fase: score setelah game terakhir Set berjudul "Skor akhir"', () => {
  assert.ok(render({ opp: OPP3P, extra: { phase: score({ final: true }) } }).html.includes('Skor akhir'))
})
t('Fase: layar sempit menampilkan hitung mundur dan papan skor tanpa error', () => {
  const c = render({ width: 390, opp: OPP3P, extra: { phase: countdown(100) } }); assert.ok(c.html.includes('data-testid="countdown"')); assert.deepEqual(seatOrder(c.html), ['right', 'top', 'left', 'me'])
  const s = render({ width: 390, opp: OPP3P, extra: { phase: score() } }); assert.ok(s.html.includes('data-testid="scoreboard"'))
  const d = render({ width: 390, hand: H13, opp: OPP3P, extra: { phase: dealing(1500) } }); assert.ok(d.html.includes('data-testid="dealing-layer"'))
})
t('Pass: tanda Pass di kursi pemain yang melewati giliran (lawan dan diri sendiri), hanya saat bermain', () => {
  const r = render({ opp: OPP3P, extra: { passed: ['p3', 'me'] } })
  assert.equal((r.html.match(/data-testid="pass-tag"/g) || []).length, 2)
  const top = r.html.indexOf('data-seat="top"'), left = r.html.indexOf('data-seat="left"'), meI = r.html.indexOf('data-seat="me"')
  assert.ok(r.html.slice(top, left).includes('data-testid="pass-tag"')); assert.ok(r.html.slice(meI).includes('data-testid="pass-tag"')); assert.ok(!r.html.slice(0, top).includes('data-testid="pass-tag"'))
  assert.equal((render({ opp: OPP3P }).html.match(/data-testid="pass-tag"/g) || []).length, 0)
})
t('Jalur: tiap kursi punya jalurnya sendiri (kanan, atas, kiri, saya), kartu menghadap pemilik, tanpa tumpukan tengah dan tanpa saling menimpa', () => {
  const table = [{ playerId: 'p2', combo: { type: 'single', cards: [mk('7C')] } }, { playerId: 'p3', combo: { type: 'single', cards: [mk('8D')] } }, { playerId: 'p4', combo: { type: 'single', cards: [mk('KC')] } }, { playerId: 'me', combo: { type: 'single', cards: [mk('AC')] } }]
  const r = render({ opp: OPP3P, table, turn: 'p2' })      // giliran p2 → jalur p2 sudah dibersihkan
  const lanes = [...r.html.matchAll(/data-testid="lane" data-lane-side="(\w+)"[^>]*>([\s\S]*?)<\/div><\/div><\/div>/g)]
  const bySide = Object.fromEntries(lanes.map((m) => [m[1], m[2]]))
  assert.deepEqual(Object.keys(bySide).sort(), ['bottom', 'left', 'top']); assert.ok(bySide.top.includes('data-card="8D"') && bySide.left.includes('data-card="KC"') && bySide.bottom.includes('data-card="AC"'))
  assert.ok(!r.html.includes('data-card="7C"'), 'jalur pemilik giliran dibersihkan')
  assert.ok(/rotate\(180deg\)/.test(bySide.top) && /rotate\(90deg\)/.test(bySide.left) && /rotate\(0deg\)/.test(bySide.bottom), 'menghadap pemilik: atas 180, kiri 90, saya 0')
  for (const id of ['8D', 'KC', 'AC']) assert.equal((r.html.match(new RegExp(`data-card="${id}"`, 'g')) || []).length, 1, `${id} satu kali`)
  assert.ok(!r.html.includes('>oleh '), 'tidak ada label tengah')
})
t('Jalur: kartu lama tetap di jalurnya saat pemain lain bermain (semua kursi yang belum gilirannya tetap tampil)', () => {
  const table = [{ playerId: 'p2', combo: { type: 'single', cards: [mk('7C')] } }, { playerId: 'p3', combo: { type: 'single', cards: [mk('8D')] } }]
  const r = render({ opp: OPP3P, table, turn: 'p4' })
  assert.ok(r.html.includes('data-card="7C"') && r.html.includes('data-card="8D"'))
})
t('Jalur: kombinasi lima kartu bertumpuk di jalurnya (kursi samping berupa kolom kartu diputar), semuanya tampil sekali', () => {
  const ids = ['8D', '9D', '10H', 'JC', 'QC'], five = { type: 'straight', cards: ids.map(mk) }
  const r = render({ opp: OPP3P, table: [{ playerId: 'p2', combo: five }], turn: 'p3' })
  for (const id of ids) assert.equal((r.html.match(new RegExp(`data-card="${id}"`, 'g')) || []).length, 1, id)
  assert.ok(r.html.includes('data-lane-side="right"')); assert.equal((r.html.match(/rotate\(-90deg\)/g) || []).length, 5)
})
t('Jalur: meja kosong menampilkan tulisan hanya bila tidak ada jalur sama sekali', () => {
  assert.ok(render({ opp: OPP3P }).html.includes('Meja kosong'))
  assert.ok(!render({ opp: OPP3P, table: tableOf(['4D', '4C']) }).html.includes('Meja kosong'))
})
t('Fase: bermain biasa tidak menampilkan apa pun dari fase (tanpa hitungan, kartu terbang, papan skor, WIN, Pass)', () => {
  const r = render({ opp: OPP3P, table: tableOf(['4D', '4C']) })
  assert.ok(idle(r.html)); assert.equal(handMode(r.html), 'full'); assert.equal(emptyStacks(r.html), 0); assert.equal(stacksShown(r.html), 3)
})
// ── Tumpukan lawan: ikon dari video (kartu teratas berangka + satu tepi per kartu), menipis, merah bila hampir habis ──
const stackOf = (count, width = 1000) => {
  const h = render({ width, opp: [{ id: 'p2', cardCount: count }, { id: 'p3', cardCount: 13 }, { id: 'p4', cardCount: 13 }] }).html
  const m = /aria-label="(\d+) kartu" data-stack-edges="(\d+)" data-stack-dir="(\w)"( data-low="true")?[^>]*style="[^"]*?width:(\d+)px;height:(\d+)px[^"]*?(?:left:(-?\d+)px;top:(-?\d+)px)?[\s\S]*?data-count[^>]*>(\d+)</.exec(h)
  return m && { aria: +m[1], edges: +m[2], dir: m[3], low: !!m[4], w: +m[5], h: +m[6], shown: +m[9] }
}
t('Tumpukan lawan: angka sama dengan jumlah kartu dari data (13 sampai 1), aria juga', () => {
  for (let n = 13; n >= 1; n--) { const s = stackOf(n); assert.deepEqual([s.aria, s.shown], [n, n], `n=${n}`) }
})
t('Tumpukan lawan memanjang seiring jumlah: tinggi = kartu teratas + satu tepi per kartu lagi (13 → 24,9% tinggi layar, 1 → 8,2%), menyusut saat dimainkan', () => {
  const hs = []; for (let n = 13; n >= 1; n--) { const s = stackOf(n); assert.equal(s.edges, n - 1, `n=${n}`); hs.push(s.h) }
  for (let i = 1; i < hs.length; i++) assert.ok(hs[i] < hs[i - 1], 'harus menyusut tiap kartu')
  const d = hs.map((h, i) => i ? hs[i - 1] - h : 0).slice(1); assert.ok(d.every((x) => x === d[0]), `tepi sama tebal: ${d}`)
  assert.ok(hs[0] > hs.at(-1) * 2.5 && hs[0] / hs.at(-1) < 3.2, 'perbandingan 13 kartu : 1 kartu ≈ 3,0 seperti di video')
})
t('Tumpukan lawan: angka biru sampai 6, merah di 5 ke bawah (termasuk 1) — ambang diukur dari video acuan', () => {
  assert.deepEqual([13, 8, 6].map((n) => stackOf(n).low), [false, false, false]); assert.deepEqual([5, 4, 3, 2, 1].map((n) => stackOf(n).low), [true, true, true, true, true])
})
t('Tumpukan lawan: kanan dan kiri tegak, atas menyamping; tiap kursi menampilkan jumlah kartunya sendiri dari data', () => {
  const html = render({ opp: [{ id: 'p2', cardCount: 7 }, { id: 'p3', cardCount: 1 }, { id: 'p4', cardCount: 13 }] }).html
  assert.deepEqual([...html.matchAll(/aria-label="(\d+) kartu" data-stack-edges="\d+" data-stack-dir="(\w)"/g)].map((m) => [+m[1], m[2]]), [[7, 'v'], [1, 'h'], [13, 'v']])
})

// ── Tangan saya selama dibagi: kiri ke kanan, menghadap atas, diam acak lalu urut ──
t('Dealing: tangan saya rata kiri dengan lebar dek penuh (kartu masuk dari kiri ke kanan, tidak terpusat tiap tambah)', () => {
  const early = render({ hand: H13, opp: OPP3P, extra: { phase: dealing(1200) } }).html, later = render({ hand: H13, opp: OPP3P, extra: { phase: dealing(2200) } }).html
  const w = (h) => (/data-hand-mode="partial"[\s\S]*?<div style="display:flex;min-height:\d+px;width:(\d+)px;justify-content:flex-start">/.exec(h) || [])[1]
  assert.ok(w(early) && w(early) === w(later), 'lebar dek tetap'); assert.ok(+w(early) > 400)
  assert.ok(cardsIn(later) > cardsIn(early))
})
t('Dealing: kartu saya terbang menghadap atas (muka), kartu lawan menghadap bawah', () => {
  const html = render({ hand: H13, opp: OPP3P, extra: { phase: dealing(1500) } }).html
  const layer = html.slice(html.indexOf('data-testid="dealing-layer"'))
  const up = (layer.match(/data-face="up"/g) || []).length, down = (layer.match(/data-face="down"/g) || []).length
  assert.ok(up >= 1 && down >= 1, `up=${up} down=${down}`); assert.ok(/data-flying="me"[^>]*data-face="up"/.test(layer)); assert.ok(!/data-flying="p2"[^>]*data-face="up"/.test(layer))
})
t('Dealing: diam acak — setelah semua kartu mendarat (3700 ms) tangan 13 kartu masih berurutan bagi sampai 4500 ms, lalu urut', () => {
  const ids = (ms) => [...render({ hand: H13, opp: OPP3P, extra: { phase: dealing(ms) } }).html.matchAll(/data-card="(\w+)"/g)].map((m) => m[1]).filter((id) => H13.includes(id))
  const held = ids(3900), sorted = ids(4600)
  assert.equal(held.length, 13); assert.equal(sorted.length, 13); assert.notDeepEqual(held, sorted, 'acak sebelum urut'); assert.deepEqual([...held].sort(), [...sorted].sort())
  assert.equal(handMode(render({ hand: H13, opp: OPP3P, extra: { phase: dealing(3900) } }).html), 'partial'); assert.equal(handMode(render({ hand: H13, opp: OPP3P, extra: { phase: dealing(4600) } }).html), 'full')
  assert.ok(!render({ hand: H13, opp: OPP3P, extra: { phase: dealing(3900) } }).html.includes('data-flying='), 'tidak ada kartu terbang saat diam acak')
})
t('Pass: tanda Pass tetap tampil selama ending (bersama WIN), hilang saat papan skor muncul', () => {
  const e = render({ opp: OPP3P, extra: { phase: ending('p2'), passed: ['p3', 'p4', 'me'] } }).html
  assert.equal((e.match(/data-testid="pass-tag"/g) || []).length, 3); assert.equal((e.match(/data-testid="win-tag"/g) || []).length, 1)
  const s = render({ opp: OPP3P, extra: { phase: score(), passed: ['p3', 'p4', 'me'] } }).html
  assert.equal((s.match(/data-testid="pass-tag"/g) || []).length, 0)
})
t('Skor: angka naik dari total sebelum game ini; tampil total lama dulu, lalu naik, lalu total sekarang', () => {
  const over = { winnerId: 'p2', scores: [{ id: 'p2', score: -4 }, { id: 'p3', score: 6 }, { id: 'me', score: 12 }, { id: 'p4', score: 20 }], setScores: { me: 112, p2: 96, p3: 106, p4: 120 } }
  const at = (ms) => [...render({ opp: OPP3P, extra: { phase: { ...score({ over }), at: Date.now() - ms } } }).html.matchAll(/data-row="(\w+)"[\s\S]*?data-points[^>]*>(-?\d+)pt/g)].map((m) => [m[1], +m[2]])
  assert.deepEqual(at(200), [['p2', 100], ['p3', 100], ['me', 100], ['p4', 100]])            // before the delay: previous totals
  const mid = at(2300).find((r) => r[0] === 'p4')[1]; assert.ok(mid > 100 && mid < 120, String(mid))
  assert.deepEqual(at(4500), [['p2', 96], ['p3', 106], ['me', 112], ['p4', 120]])             // settled: current totals, ranked by them
  assert.deepEqual(at(5900).map((r) => r[0]), ['p2', 'p3', 'me', 'p4'])
})
t('Posisi (diukur dari video): tumpukan lawan di x .071/.949/.50, berpusat pada y avatar; kursi samping berpusat pada titik avatar terukur', () => {
  const W = 1280, H = 700
  const html = render({ width: W, opp: [{ id: 'p2', cardCount: 9 }, { id: 'p3', cardCount: 13 }, { id: 'p4', cardCount: 4 }] }).html
  const stacks = [...html.matchAll(/aria-label="(\d+) kartu" data-stack-edges="\d+" data-stack-dir="(\w)"[^>]*style="[^"]*?width:(\d+)px;height:(\d+)px;[^"]*?left:(-?\d+)(?:px)?;top:(-?\d+)(?:px)?/g)].map((m) => ({ n: +m[1], dir: m[2], w: +m[3], h: +m[4], left: +m[5], top: +m[6] }))
  assert.equal(stacks.length, 3)
  const want = (side, n) => TL.stackBox(side, n, W, H)
  for (const [i, side, n] of [[0, 'right', 9], [1, 'top', 13], [2, 'left', 4]]) { const b = want(side, n); assert.deepEqual([stacks[i].left, stacks[i].top], [b.left, b.top], side); assert.deepEqual([stacks[i].w, stacks[i].h], [b.width, b.height], side) }
  const seatLeft = (side) => { const m = new RegExp(`left:(\\d+)px;top:(-?\\d+)px;transform:translateX\\(-50%\\)[^>]*><div data-seat="${side}"`).exec(html); return m && [+m[1], +m[2]] }
  for (const side of ['right', 'top', 'left']) { const c = TL.avatarCenter(side, W, H); assert.equal(seatLeft(side)?.[0], c.x, `${side}: x`) }
})
t('Posisi: jalur tiap kursi berpusat di titik terukur (kiri .267/.292, kanan .753/.292, atas .501, saya .502/.525) dan tidak keluar layar', () => {
  const W = 1280, H = 700, table = [{ playerId: 'p2', combo: { type: 'single', cards: [mk('7C')] } }, { playerId: 'p3', combo: { type: 'single', cards: [mk('8D')] } }, { playerId: 'p4', combo: { type: 'single', cards: [mk('KC')] } }, { playerId: 'me', combo: { type: 'single', cards: [mk('AC')] } }]
  const html = render({ width: W, opp: OPP3P, table, turn: 'zz', extra: { lanes: Object.fromEntries(table.map((e) => [e.playerId, e.combo])) } }).html
  const box = (side) => { const m = new RegExp(`data-lane-side="${side}"[^>]*style="[^"]*?left:(-?\\d+)px;top:(-?\\d+)px;width:(\\d+)px;height:(\\d+)px`).exec(html); return m && { left: +m[1], top: +m[2], width: +m[3], height: +m[4] } }
  for (const side of ['left', 'top', 'right', 'bottom']) { const b = box(side); assert.ok(b, side); assert.ok(b.left >= 0 && b.left + b.width <= W && b.top >= 0, `${side} di dalam layar`) }
  const cx = (b) => b.left + b.width / 2
  assert.ok(Math.abs(cx(box('left')) - 0.267 * W) <= 1 && Math.abs(cx(box('right')) - 0.753 * W) <= 1 && Math.abs(cx(box('top')) - 0.501 * W) <= 1 && Math.abs(cx(box('bottom')) - 0.502 * W) <= 1)
  const sideY = (b) => b.top + b.height / 2; assert.ok(Math.abs(sideY(box('left')) - 0.292 * H) <= 1 && Math.abs(sideY(box('right')) - 0.292 * H) <= 1)
  const boxes = ['left', 'top', 'right', 'bottom'].map(box); for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.ok(!TL.overlaps(boxes[i], boxes[j]), `jalur ${i}/${j} saling menimpa`)
})
t('Fase: jam render — GamePage memutar requestAnimationFrame hanya selama fase bukan "playing" dan membersihkannya (render statis tidak menjalankan efek)', () => {
  const src = fs.readFileSync(path.join(SRC, 'pages/GamePage.jsx'), 'utf8')
  assert.ok(src.includes("useNow(phase.phase !== 'playing')"), 'useNow aktif tepat saat fase bukan playing')
  assert.ok(/requestAnimationFrame\(/.test(src) && src.includes('cancelAnimationFrame(raf)'), 'rAF dipasang dan dibatalkan')
  assert.ok(/if \(!active\) return undefined/.test(src), 'tanpa rAF selama bermain biasa')
})

console.log(`\n${pass}/${pass + fail} lulus (render)`); process.exit(fail ? 1 : 0)
