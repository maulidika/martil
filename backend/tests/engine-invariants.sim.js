'use strict';
/**
 * R5 ("cabang !next" of the engine): processPlay has a branch for "nobody else is still active" (`!next`), and processSkip computes
 * `next` for the following turn. Both would be wrong (a null turn) if every other player could be in `passedPlayers` at once. The
 * engine is a protected area, so this file does not touch it: it PROVES the invariant by playing many seeded random games through
 * the real GameEngine and checking, after every single step, that the state stays sane and that the `!next` branch is never taken.
 *   npm run test:engine      (from the backend folder)
 *
 * Checked after every step: currentTurn is a seated player who has not passed; a next active player always exists; at most
 * n-2 players have passed; only the mover's hand changes (by exactly the played cards); events agree with the state
 * (rally_ended -> empty table and nextPlayer = currentTurn; player_skipped -> nextTurn = currentTurn); a game ends with an empty winner hand
 * and 4 scores. The defensive `!next` branch itself is pinned with a hand-built state (it is never reached in real play).
 */
const assert = require('node:assert/strict');
const { GameEngine } = require('../src/game/engine');

const IDS = ['A', 'B', 'C', 'D'];
const GAMES = 300;
const MAX_STEPS = 1000;

function seeded(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }
function withSeed(seed, fn) { const real = Math.random; Math.random = seeded(seed); try { return fn(); } finally { Math.random = real; } }
const pickSome = (arr, n, rnd) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };

/** One legal-ish random action: try some random card subsets, else skip (if there is a table), else lead a single card. */
function act(state, rnd) {
  const me = state.currentTurn; const ids = state.hands[me].map((c) => c.id);
  for (let t = 0; t < 40; t++) {
    const cards = pickSome(ids, 1 + Math.floor(rnd() * 5), rnd);
    const res = GameEngine.processPlay(state, me, cards);
    if (res.ok) return { kind: 'play', me, cards, res };
  }
  if (state.table.length > 0) { const res = GameEngine.processSkip(state, me); if (res.ok) return { kind: 'skip', me, cards: [], res }; }
  const res = GameEngine.processPlay(state, me, [ids[0]]);
  assert.ok(res.ok, `memimpin dengan satu kartu harus selalu sah, error: ${res.error}`);
  return { kind: 'play', me, cards: [ids[0]], res };
}

function checkStep(before, a, tag) {
  const { state: s, event: e } = a.res;
  assert.deepEqual(s.playerIds, IDS, tag);
  for (const id of IDS) {
    const expected = id === a.me ? before.hands[id].length - a.cards.length : before.hands[id].length;
    assert.equal(s.hands[id].length, expected, `${tag}: tangan ${id}`);
  }
  if (s.phase === 'game_over') {
    assert.equal(e.type, 'game_over', tag); assert.equal(s.hands[e.winnerId].length, 0, `${tag}: pemenang masih punya kartu`); assert.equal(e.scores.length, IDS.length, tag);
    return;
  }
  const passed = new Set(s.passedPlayers || []);
  assert.ok(IDS.includes(s.currentTurn), `${tag}: currentTurn=${s.currentTurn}`);
  assert.ok(!passed.has(s.currentTurn), `${tag}: giliran jatuh ke pemain yang sudah pass`);
  assert.ok(passed.size <= IDS.length - 2, `${tag}: ${passed.size} pemain pass sekaligus`);
  assert.notEqual(GameEngine._nextActive(IDS, s.currentTurn, passed), null, `${tag}: tidak ada pemain aktif berikutnya`);
  if (e.type === 'rally_ended') { assert.equal(s.table.length, 0, tag); assert.equal(passed.size, 0, tag); assert.equal(e.nextPlayer, s.currentTurn, tag); }
  if (e.type === 'player_skipped') { assert.equal(e.nextTurn, s.currentTurn, tag); assert.ok(passed.has(a.me), tag); }
  if (e.type === 'cards_played') assert.ok(s.table.length >= 1, `${tag}: cards_played dengan meja kosong = cabang !next terambil`);
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const tally = { games: 0, steps: 0, plays: 0, skips: 0, rallyEnded: 0, finished: 0 };

test(`invarian terjaga di setiap langkah dari ${GAMES} game acak (cabang !next tak pernah terambil)`, () => {
  for (let g = 0; g < GAMES; g++) {
    withSeed(1000 + g, () => {
      const rnd = seeded(5000 + g);
      let state = GameEngine.initGame(IDS, 1, null);
      tally.games++;
      for (let step = 0; step < MAX_STEPS; step++) {
        const a = act(state, rnd);
        checkStep(state, a, `game ${g} langkah ${step}`);
        tally.steps++; tally[a.kind === 'play' ? 'plays' : 'skips']++;
        if (a.res.event.type === 'rally_ended') tally.rallyEnded++;
        state = a.res.state;
        if (state.phase === 'game_over') { tally.finished++; return; }
      }
      assert.fail(`game ${g} tidak selesai dalam ${MAX_STEPS} langkah`);
    });
  }
});

test('cakupan: simulasi benar-benar memainkan dan men-skip, mengakhiri rally, dan menamatkan game', () => {
  assert.equal(tally.finished, GAMES);
  assert.ok(tally.plays > GAMES * 5 && tally.skips > GAMES * 5, JSON.stringify(tally));
  assert.ok(tally.rallyEnded > GAMES, `rally_ended hanya ${tally.rallyEnded}x`);
});

test('simulasi deterministik: seed yang sama memberi jalannya game yang sama', () => {
  const run = () => withSeed(777, () => { const rnd = seeded(888); let s = GameEngine.initGame(IDS, 1, null); const log = []; for (let i = 0; i < 40 && s.phase === 'playing'; i++) { const a = act(s, rnd); log.push([a.kind, a.me, a.cards.join(',')]); s = a.res.state; } return JSON.stringify(log); });
  assert.equal(run(), run());
});

test('cabang !next (dibangun tangan, tak pernah terjadi di game nyata): pemain yang semua lawannya sudah pass memimpin lagi, meja kosong, giliran tetap padanya', () => {
  withSeed(42, () => {
    const base = GameEngine.initGame(IDS, 1, 'A');
    const state = { ...base, table: [], passedPlayers: ['B', 'C', 'D'], currentTurn: 'A' };
    const card = base.hands.A[0].id;
    const res = GameEngine.processPlay(state, 'A', [card]);
    assert.ok(res.ok); assert.equal(res.event.type, 'cards_played');
    assert.deepEqual(res.state.table, []); assert.deepEqual(res.state.passedPlayers, []);
    assert.equal(res.state.currentTurn, 'A'); assert.equal(res.state.lastPlayerId, 'A');
    assert.equal(res.state.hands.A.length, base.hands.A.length - 1);
  });
});

let failed = 0;
for (const t of tests) {
  try { t.fn(); console.log(`  PASS  ${t.name}`); } catch (e) { failed += 1; console.log(`  FAIL  ${t.name}\n        ${String(e.stack || e.message).split('\n').slice(0, 7).join('\n        ')}`); }
}
console.log(`\n${tests.length - failed}/${tests.length} lulus  (game ${tally.games}, langkah ${tally.steps}, rally_ended ${tally.rallyEnded})`);
process.exit(failed ? 1 : 0);
