// Loads REAL files of frontend/src/utils as ES modules from a temp folder, so tests run with plain Node (no Vite, no node_modules).
// Only the `from './name'` imports between utils are rewritten to `./name.mjs` (the same rewrite the sync.sim harness does).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src')

/** @param {string[]} names util names without extension, e.g. ['gamePhase', 'lanes'] (every util they import must be listed too) */
export async function loadUtils(names) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'martil-utils-'))
  try {
    for (const n of names) {
      const text = fs.readFileSync(path.join(SRC, 'utils', `${n}.js`), 'utf8').replace(/from '\.\/(\w+)'/g, "from './$1.mjs'")
      fs.writeFileSync(path.join(out, `${n}.mjs`), text)
    }
    const mods = {}
    for (const n of names) mods[n] = await import(pathToFileURL(path.join(out, `${n}.mjs`)).href)
    return mods
  } finally { fs.rmSync(out, { recursive: true, force: true }) }
}
export const readSrc = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8').replace(/\r\n/g, '\n')
export const BACKEND_CONSTANTS = path.join(SRC, '../../backend/src/constants.js')

/** Tiny runner shared by these suites: prints PASS/FAIL lines and "N/M lulus", exits 1 on failure. */
export function makeRunner() {
  const tests = []
  const t = (name, fn) => tests.push({ name, fn })
  const run = async () => {
    let pass = 0, fail = 0
    for (const { name, fn } of tests) {
      try { await fn(); pass++; console.log('  PASS ', name) }
      catch (e) { fail++; console.log('  FAIL ', name, '\n        ', String(e.message).split('\n').slice(0, 8).join('\n         ')) }
    }
    console.log(`\n${pass}/${pass + fail} lulus`)
    process.exit(fail ? 1 : 0)
  }
  return { t, run }
}
