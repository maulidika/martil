'use strict';
/**
 * Start sequence of every game: game_countdown → game_dealing → game_started (real socketHandler.js, gameFlow.js, roomManager.js
 * and engine.js; fake Socket.IO). The countdown, dealing, score-gap and 30 s timers are captured here, so the test decides when
 * each one fires and checks the REAL constants (not the sped-up values helpers/sim.js uses for the other suites).
 *   npm run test:phases      (from the backend folder)
 *
 *   - the numbers: 3 s countdown, 5 s dealing (the last 1 s sorts), 8 s before the first game, 13.5 s between games
 *   - first game: held (GAME_STARTING) from start_game until game_started; the turn timer starts only at game_started
 *   - following games: game_over → 5.5 s → countdown → dealing → game_started (13.5 s in total); none after the last game
 *   - every client sees the events in order, and the dealt hand reaches only its owner
 *   - a stale step (game released elsewhere, another game number) sends nothing; a resume does not release the hold
 */
const path = require('path');
const { assert, rm, setup, newRoom, runTests } = require('./helpers/sim');
const C = require('../src/constants');
const flow = require('../src/socket/gameFlow');
const outgoing = require('../src/socket/outgoing');

// Installed AFTER the helper, so this layer sees the real delays first and nothing fires until the test says so.
const WATCHED = [C.DEALING_AT_MS, C.DEALING_MS, C.SCORE_GAP_MS, C.TURN_TIMEOUT_MS];
let timers = [];
const prevSetTimeout = global.setTimeout;
const prevClearTimeout = global.clearTimeout;
global.setTimeout = (fn, ms, ...a) => {
  if (!WATCHED.includes(ms)) return prevSetTimeout(fn, ms, ...a);
  const t = { fn, ms, cleared: false, fired: false, fake: true };
  timers.push(t);
  return t;
};
global.clearTimeout = (h) => { if (h && h.fake) { h.cleared = true; return; } return prevClearTimeout(h); };
const pending = () => timers.filter((t) => !t.cleared && !t.fired);
const pendingSequence = () => pending().filter((t) => t.ms !== C.TURN_TIMEOUT_MS).map((t) => t.ms);
const pendingTurnTimers = () => pending().filter((t) => t.ms === C.TURN_TIMEOUT_MS);
const fire = (ms) => {
  const t = pending().find((x) => x.ms === ms);
  assert.ok(t, `tidak ada timer ${ms} ms yang menunggu (menunggu: ${JSON.stringify(pending().map((x) => x.ms))})`);
  t.fired = true; t.fn();
};
const scheduledSince = (mark) => timers.slice(mark).filter((t) => t.ms !== C.TURN_TIMEOUT_MS).reduce((n, t) => n + t.ms, 0);

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

function fresh({ start = true } = {}) {
  timers = [];
  const env = setup();
  const room = newRoom(env.io, 4, { start });
  const game = () => rm.getRoom(room.code).currentGame;
  const clientOf = (id) => room.clients[room.users.indexOf(id)];
  /** End the current game now: the player on turn is left with one card and plays it. */
  const finishGame = () => {
    const turn = game().currentTurn;
    game().hands[turn] = [game().hands[turn][0]];
    clientOf(turn).emit('play_cards', { roomCode: room.code, cardIds: [game().hands[turn][0].id] });
  };
  /** Every client, with the player on turn first: plays and skips from all of them must be refused while the game is held. */
  const assertHeld = () => {
    const turn = game().currentTurn;
    for (const c of room.clients) {
      c.clear();
      c.emit('skip_turn', { roomCode: room.code });
      c.emit('play_cards', { roomCode: room.code, cardIds: [game().hands[c.userId]?.[0]?.id ?? 'x'] });
      assert.deepEqual(c.all('error').map((e) => e.code), ['GAME_STARTING', 'GAME_STARTING'], `pemain ${c.userId}`);
      assert.equal(c.all('turn_changed').length + c.all('cards_played').length + c.all('player_skipped').length, 0);
    }
    assert.equal(game().currentTurn, turn, 'giliran tidak boleh berubah selama game ditahan');
  };
  return { ...env, ...room, game, clientOf, finishGame, assertHeld };
}
const names = (c) => c.socket.inbox.map((m) => m.ev);

// ── the numbers ──────────────────────────────────────────────────────────────────────────────────────
test('angka (diukur dari video acuan): hitung mundur 4 dtk, meja kosong 1,2 dtk, pembagian 4,7 dtk (200 ms terakhir urut), 9,9 dtk di game pertama, 18,4 dtk antar-game', () => {
  assert.equal(C.COUNTDOWN_MS, 4000);
  assert.equal(C.TABLE_EMPTY_MS, 1200);
  assert.equal(C.DEALING_AT_MS, 5200);
  assert.equal(C.DEALING_MS, 4700);
  assert.equal(C.SORT_MS, 200);
  assert.equal(C.SCORE_GAP_MS, 8500);
  assert.equal(C.FIRST_GAME_DELAY_MS, 9900);
  assert.equal(C.GAME_GAP_MS, 18_400);
  assert.equal(C.DEALING_AT_MS, C.COUNTDOWN_MS + C.TABLE_EMPTY_MS);
  assert.equal(C.FIRST_GAME_DELAY_MS, C.COUNTDOWN_MS + C.TABLE_EMPTY_MS + C.DEALING_MS);
  assert.equal(C.GAME_GAP_MS, C.SCORE_GAP_MS + C.FIRST_GAME_DELAY_MS);
  assert.ok(C.SORT_MS < C.DEALING_MS, 'pengurutan harus muat di dalam pembagian');
  assert.equal(flow.INTERMISSION_MS, C.GAME_GAP_MS);
});

test('builder: game_countdown dan game_dealing membawa durasi dari konstanta', () => {
  assert.deepEqual(outgoing.gameCountdown(3), { gameNumber: 3, durationMs: 4000 });
  assert.deepEqual(outgoing.gameDealing(3), { gameNumber: 3, durationMs: 4700, sortMs: 200 });
});

// ── first game ───────────────────────────────────────────────────────────────────────────────────────
test('game pertama: start_game hanya mengirim game_countdown; game ditahan, tanpa kartu, tanpa timer giliran', () => {
  const g = fresh();
  for (const c of g.clients) {
    assert.deepEqual(c.all('game_countdown'), [{ gameNumber: 1, durationMs: 4000 }]);
    for (const ev of ['game_dealing', 'game_started', 'game_state', 'turn_changed']) assert.equal(c.all(ev).length, 0, ev);
  }
  assert.equal(rm.getRoom(g.code).status, 'playing');
  assert.equal(rm.getRoom(g.code).intermission, true);
  assert.deepEqual(pendingSequence(), [C.DEALING_AT_MS]);
  assert.equal(pendingTurnTimers().length, 0, 'timer giliran belum boleh jalan');
  g.assertHeld();
});

test('game pertama: setelah hitung mundur, game_dealing lalu game_state (13 kartu milik sendiri); masih ditahan', () => {
  const g = fresh();
  fire(C.DEALING_AT_MS);
  const hands = g.clients.map((c) => c.last('game_state').game.myHand.map((x) => x.id));
  for (const [i, c] of g.clients.entries()) {
    assert.deepEqual(c.all('game_dealing'), [{ gameNumber: 1, durationMs: 4700, sortMs: 200 }]);
    assert.equal(c.all('game_state').length, 1);
    assert.equal(hands[i].length, 13);
    assert.ok(c.last('game_state').game.opponents.every((o) => o.cardCount === 13));
    assert.ok(names(c).indexOf('game_dealing') < names(c).indexOf('game_state'), 'game_dealing lebih dulu dari game_state');
    assert.equal(c.all('game_started').length, 0);
  }
  assert.equal(new Set(hands.flat()).size, 52, 'tiap pemain hanya menerima kartunya sendiri (52 kartu berbeda)');
  assert.deepEqual(pendingSequence(), [C.DEALING_MS]);
  assert.equal(pendingTurnTimers().length, 0);
  g.assertHeld();
});

test('game pertama: setelah pembagian, game_started, jam giliran segar, timer 30 dtk baru terpasang, aksi sah diterima', () => {
  const g = fresh();
  fire(C.DEALING_AT_MS); fire(C.DEALING_MS);
  const turn = g.game().currentTurn;
  for (const c of g.clients) {
    assert.deepEqual(c.last('game_started'), { gameNumber: 1, currentTurn: turn });
    assert.deepEqual(names(c).filter((e) => ['game_countdown', 'game_dealing', 'game_state', 'game_started'].includes(e)),
      ['game_countdown', 'game_dealing', 'game_state', 'game_state', 'game_started'], 'urutan event per klien');
    assert.equal(c.socket.inbox.at(-1).ev, 'game_started', 'game_started adalah yang terakhir');
  }
  assert.equal(rm.getRoom(g.code).intermission, false);
  assert.equal(pendingTurnTimers().length, 1, 'timer giliran terpasang tepat satu, hanya setelah game_started');
  assert.deepEqual(pendingSequence(), []);
  const me = g.clientOf(turn); me.clear();
  me.emit('play_cards', { roomCode: g.code, cardIds: [g.game().hands[turn][0].id] });
  assert.equal(me.last('error'), undefined);
  assert.equal(me.all('cards_played').length, 1);
});

test('game pertama: jarak antara start_game dan game_started persis 9,9 dtk (4 + 1,2 + 4,7)', () => {
  const g = fresh({ start: false });
  const mark = timers.length;
  g.clients[0].emit('start_game', { roomCode: g.code });
  assert.equal(scheduledSince(mark), C.DEALING_AT_MS);
  fire(C.DEALING_AT_MS);
  assert.equal(scheduledSince(mark), C.DEALING_AT_MS + C.DEALING_MS);
  assert.equal(scheduledSince(mark), C.FIRST_GAME_DELAY_MS);
  fire(C.DEALING_MS);
  assert.equal(scheduledSince(mark), 9900, 'tidak ada jeda tambahan setelah game_started');
});

// ── following games ──────────────────────────────────────────────────────────────────────────────────
test('antar-game: game_over, lalu 8,5 dtk, hitung mundur, meja kosong, pembagian, game_started (18,4 dtk), timer giliran hanya setelahnya', () => {
  const g = fresh();
  fire(C.DEALING_AT_MS); fire(C.DEALING_MS);
  const mark = timers.length;
  g.clients.forEach((c) => c.clear());
  g.finishGame();
  for (const c of g.clients) {
    assert.equal(c.all('game_over').length, 1);
    for (const ev of ['game_countdown', 'game_dealing', 'game_started']) assert.equal(c.all(ev).length, 0, `${ev} belum boleh keluar`);
  }
  assert.deepEqual(pendingSequence(), [C.SCORE_GAP_MS]);
  assert.equal(pendingTurnTimers().length, 0, 'timer giliran lama dibatalkan saat game berakhir');
  g.assertHeld();

  fire(C.SCORE_GAP_MS);
  for (const c of g.clients) assert.deepEqual(c.all('game_countdown'), [{ gameNumber: 2, durationMs: 4000 }]);
  assert.deepEqual(pendingSequence(), [C.DEALING_AT_MS]);
  g.assertHeld();

  fire(C.DEALING_AT_MS);
  for (const c of g.clients) {
    assert.deepEqual(c.all('game_dealing'), [{ gameNumber: 2, durationMs: 4700, sortMs: 200 }]);
    assert.equal(c.last('game_state').game.myHand.length, 13);
    assert.equal(c.all('game_started').length, 0);
  }
  assert.equal(pendingTurnTimers().length, 0);
  g.assertHeld();

  fire(C.DEALING_MS);
  const turn = g.game().currentTurn;
  for (const c of g.clients) assert.deepEqual(c.last('game_started'), { gameNumber: 2, currentTurn: turn });
  assert.equal(pendingTurnTimers().length, 1);
  assert.equal(scheduledSince(mark), C.GAME_GAP_MS, 'game_over sampai game_started = 18,4 dtk');
  assert.equal(scheduledSince(mark), 18_400);
});

test('antar-game: pemenang game sebelumnya memimpin, dan game_started membawa giliran itu', () => {
  const g = fresh();
  fire(C.DEALING_AT_MS); fire(C.DEALING_MS);
  const loser = g.game().currentTurn;
  g.finishGame();                                           // `loser` here is simply whoever was on turn: they win this game
  const winner = g.clients[0].last('game_over').winnerId;
  assert.equal(winner, loser);
  fire(C.SCORE_GAP_MS); fire(C.DEALING_AT_MS); fire(C.DEALING_MS);
  assert.equal(g.clients[1].last('game_started').currentTurn, winner);
});

test('game terakhir Set: tidak ada hitung mundur, pembagian, maupun timer; game_countdown sebanyak jumlah game (4)', () => {
  const g = fresh();
  fire(C.DEALING_AT_MS); fire(C.DEALING_MS);
  for (let i = 1; i <= 3; i++) { g.finishGame(); fire(C.SCORE_GAP_MS); fire(C.DEALING_AT_MS); fire(C.DEALING_MS); }
  for (const c of g.clients) assert.deepEqual(c.all('game_countdown').map((e) => e.gameNumber), [1, 2, 3, 4]);
  g.clients.forEach((c) => c.clear());
  g.finishGame();
  for (const c of g.clients) {
    assert.equal(c.all('game_over').length, 1);
    assert.equal(c.all('set_over').length, 1);
    for (const ev of ['game_countdown', 'game_dealing', 'game_started']) assert.equal(c.all(ev).length, 0, ev);
  }
  assert.equal(rm.getRoom(g.code).status, 'done');
  assert.deepEqual(pendingSequence(), []);
  assert.equal(pendingTurnTimers().length, 0);
});

test('Set baru setelah Back to Room: game pertama ditahan lagi (countdown), bukan langsung bermain', () => {
  const g = fresh();
  fire(C.DEALING_AT_MS); fire(C.DEALING_MS);
  for (let i = 1; i <= 3; i++) { g.finishGame(); fire(C.SCORE_GAP_MS); fire(C.DEALING_AT_MS); fire(C.DEALING_MS); }
  g.finishGame();
  for (const c of g.clients) c.emit('return_to_room', { roomCode: g.code });
  assert.equal(rm.getRoom(g.code).intermission, false);
  g.clients.forEach((c) => c.clear());
  g.clients[0].emit('start_game', { roomCode: g.code });
  for (const c of g.clients) assert.deepEqual(c.all('game_countdown'), [{ gameNumber: 1, durationMs: 4000 }]);
  assert.equal(rm.getRoom(g.code).intermission, true);
  g.assertHeld();
  fire(C.DEALING_AT_MS); fire(C.DEALING_MS);
  assert.equal(g.clients[2].last('game_started').gameNumber, 1);
});

// ── safety ───────────────────────────────────────────────────────────────────────────────────────────
test('langkah basi tidak mengirim apa pun: game sudah dilepas di tempat lain, atau nomor game berbeda', () => {
  const g = fresh();
  rm.getRoom(g.code).intermission = false;                  // released by something else
  fire(C.DEALING_AT_MS);
  for (const c of g.clients) assert.equal(c.all('game_dealing').length + c.all('game_state').length, 0);

  const h = fresh();
  fire(C.DEALING_AT_MS);
  rm.getRoom(h.code).intermission = false;
  fire(C.DEALING_MS);
  for (const c of h.clients) assert.equal(c.all('game_started').length, 0);
  assert.equal(pendingTurnTimers().length, 0, 'tidak ada timer giliran dari langkah basi');

  const k = fresh();
  rm.getRoom(k.code).currentGame.gameNumber = 7;            // a different game is being held now
  fire(C.DEALING_AT_MS);
  for (const c of k.clients) assert.equal(c.all('game_dealing').length, 0);
});

test('Room hilang di tengah urutan: langkah berikutnya diam (tanpa error)', () => {
  const g = fresh();
  rm.getRoom(g.code).status = 'closed';
  const room = rm.getRoom(g.code);
  room.currentGame = null;
  fire(C.DEALING_AT_MS);
  for (const c of g.clients) assert.equal(c.all('game_dealing').length, 0);
  assert.deepEqual(pendingSequence(), []);
});

test('resume saat game ditahan: sesi pulih, game tidak dilepas, aksi tetap GAME_STARTING; urutan jalan terus sampai game_started', () => {
  const g = fresh();
  fire(C.DEALING_AT_MS);
  const idx = 2;
  g.clients[idx].disconnect();
  const back = g.io.connect(g.users[idx]);
  back.emit('resume_session');
  assert.equal(back.last('session_restored').status, 'playing');
  assert.equal(back.all('game_started').length, 0, 'resume tidak boleh mengumumkan game');
  assert.deepEqual(pendingSequence(), [C.DEALING_MS]);
  back.clear();
  back.emit('skip_turn', { roomCode: g.code });
  assert.equal(back.last('error')?.code, 'GAME_STARTING');
  fire(C.DEALING_MS);
  assert.equal(back.last('game_started').gameNumber, 1);
  assert.equal(pendingTurnTimers().length, 1);
});

test('ditolak tidak mengganggu: start_game ganda saat ditahan tidak menggandakan urutan', () => {
  const g = fresh();
  g.clients[0].clear();
  g.clients[0].emit('start_game', { roomCode: g.code });
  assert.equal(g.clients[0].last('error')?.code, 'ALREADY_STARTED');
  assert.equal(g.clients[0].all('game_countdown').length, 0);
  assert.deepEqual(pendingSequence(), [C.DEALING_AT_MS], 'tetap satu timer hitung mundur');
});

runTests(tests);
