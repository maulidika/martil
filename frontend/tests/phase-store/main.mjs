// Suite "frontend:phase-store":  node tests/phase-store/main.mjs   (from the frontend folder)
// Reuses the sync.sim build (REAL useSocket.js, gameStore.js, gamePhase.js, lanes.js with fake socket/react/router/zustand) and
// runs run.mjs of this folder instead of the sync.sim one.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { prepare } from '../sync.sim/main.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = prepare()
fs.copyFileSync(path.join(HERE, 'run.mjs'), path.join(OUT, 'run.mjs'))
const r = spawnSync(process.execPath, [path.join(OUT, 'run.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const show = (s) => s.split(/\r?\n/).filter((l) => l !== '' && !/warning/i.test(l)).forEach((l) => console.log(l))
show(r.stdout || ''); show(r.stderr || '')
if (!process.env.KEEP_TMP) fs.rmSync(OUT, { recursive: true, force: true })
process.exit(r.status ?? 1)
