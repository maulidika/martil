// Logout while in a Room (suite "frontend:logout-room"):  node tests/logout-room/run.mjs   (from the frontend folder)
//
//  1. behaviour: the REAL utils/logout.js (compiled with esbuild, shipped with Vite) frees the seat with leave_room, only when
//     there is a Room, and reports whether the message could be sent;
//  2. contract: LobbyPage.doLogout calls it with the current Room code and the real emitSocket, BEFORE logout() drops the token
//     (after logout() the socket is gone, and a server that only saw a disconnect keeps the seat until the sweeper expires it).
// Skipped (exit 0) only when the project has no node_modules yet; once installed, a missing dependency is a FAIL.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(here, '../../src')
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8')
let pass = 0, fail = 0
const t = (name, fn) => { try { fn(); pass++; console.log('  PASS ', name) } catch (e) { fail++; console.log('  FAIL ', name, '\n        ', String(e.message).split('\n').slice(0, 6).join('\n         ')) } }

// ── 2. contract (needs no dependency) ───────────────────────────────────────────────────────────────
const lobby = read('pages/LobbyPage.jsx')
const doLogoutBody = (src) => { const m = /function doLogout\(\) \{([\s\S]*?)\n  \}/.exec(src); assert.ok(m, 'function doLogout tidak ditemukan'); return m[1] }
t('pemeriksa: isi doLogout terbaca, termasuk urutan pemanggilan', () => {
  const b = doLogoutBody('function doLogout() {\n    a()\n    b()\n  }\n  other')
  assert.ok(b.indexOf('a()') < b.indexOf('b()'))
})
t('LobbyPage.doLogout melepas kursi (kode Room saat ini, emitSocket asli) SEBELUM logout() dan tetap menuju /login', () => {
  const b = doLogoutBody(lobby)
  const leave = b.indexOf("leaveRoomBeforeLogout(myRoom ? myRoom.code : null, emitSocket)")
  const out = b.indexOf('logout()')
  assert.ok(leave >= 0, 'doLogout harus memanggil leaveRoomBeforeLogout(myRoom ? myRoom.code : null, emitSocket)')
  assert.ok(out > leave, 'leaveRoomBeforeLogout harus dipanggil sebelum logout()')
  assert.ok(b.includes("navigate('/login')"))
  assert.match(lobby, /import \{ leaveRoomBeforeLogout \} from '\.\.\/utils\/logout'/)
})

// ── 1. behaviour (needs esbuild) ────────────────────────────────────────────────────────────────────
const roots = [...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)]
try { roots.push(execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()) } catch {}
const req = createRequire(import.meta.url)
const find = (name) => { try { return req.resolve(name, { paths: [path.join(here, '../..'), ...roots] }) } catch { return null } }
const vitePath = find('vite'); let esbuildPath = null
if (vitePath) { try { esbuildPath = createRequire(vitePath).resolve('esbuild') } catch {} }
esbuildPath ||= find('esbuild')
if (!esbuildPath) {
  if (fs.existsSync(path.join(here, '../../node_modules'))) { console.log('  FAIL   utils/logout.js: node_modules sudah ada tetapi esbuild (dibawa oleh vite) tidak ditemukan. Jalankan "npm install" di folder frontend.'); fail++ }
  else console.log('  SKIP   utils/logout.js: dependency belum terpasang (esbuild).')
  console.log(`\n${pass}/${pass + fail} lulus`); process.exit(fail ? 1 : 0)
}
const esbuild = req(esbuildPath)
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'martil-logout-'))
let leaveRoomBeforeLogout
try {
  const code = esbuild.transformSync(read('utils/logout.js'), { loader: 'js', format: 'esm', target: 'es2022' }).code
  fs.writeFileSync(path.join(OUT, 'logout.mjs'), code)
  ;({ leaveRoomBeforeLogout } = await import(pathToFileURL(path.join(OUT, 'logout.mjs')).href))
} finally { fs.rmSync(OUT, { recursive: true, force: true }) }

const spy = (ret) => { const f = (...a) => { f.calls.push(a); return ret }; f.calls = []; return f }
t('di dalam Room: mengirim leave_room dengan kode Room dan melaporkan terkirim', () => {
  const emit = spy(true)
  assert.equal(leaveRoomBeforeLogout('ABC123', emit), true)
  assert.deepEqual(emit.calls, [['leave_room', { roomCode: 'ABC123' }]])
})
t('tanpa Room (null, undefined, string kosong): tidak mengirim apa pun', () => {
  for (const code of [null, undefined, '']) { const emit = spy(true); assert.equal(leaveRoomBeforeLogout(code, emit), false); assert.equal(emit.calls.length, 0) }
})
t('socket tidak tersambung (emit mengembalikan false/undefined): melaporkan tidak terkirim, tanpa error', () => {
  assert.equal(leaveRoomBeforeLogout('ABC123', spy(false)), false)
  assert.equal(leaveRoomBeforeLogout('ABC123', spy(undefined)), false)
})
t('hanya satu pesan per pemanggilan', () => {
  const emit = spy(true); leaveRoomBeforeLogout('ABC123', emit); assert.equal(emit.calls.length, 1)
})

console.log(`\n${pass}/${pass + fail} lulus`); process.exit(fail ? 1 : 0)
