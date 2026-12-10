import { create } from 'zustand'
import { INITIAL_PHASE, phaseReducer, holdsGameState } from '../utils/gamePhase'
import { nextPassed, lanesFromTable } from '../utils/lanes'

// Auth harus disimpan per-tab. localStorage dibagi oleh semua tab pada
// origin yang sama, sehingga login akun A di tab lain bisa menimpa akun ini.
// sessionStorage terisolasi per tab dan tetap bertahan saat tab di-refresh.
try {
  localStorage.removeItem('martil_user')
  localStorage.removeItem('martil_token')
} catch {}

const stored = (key, fallback = null) => {
  try { return JSON.parse(sessionStorage.getItem(key)) ?? fallback }
  catch { return fallback }
}

// What the game screen keeps besides the server snapshot (phase between games, a held game_state, Pass marks, the last cards played).
// Every action that clears the room or the game puts these back too.
const FRESH_PHASE_STATE = { phase: INITIAL_PHASE, pendingGameState: null, passed: [], lastPlay: null, lanes: {} }

export const useGameStore = create((set, get) => ({
  // ── Auth ────────────────────────────────────────────────────────
  user:  stored('martil_user'),
  token: stored('martil_token'),

  setAuth(user, token) {
    sessionStorage.setItem('martil_user',  JSON.stringify(user))
    sessionStorage.setItem('martil_token', JSON.stringify(token))
    set({ user, token, sync: 'ok', syncMessage: null })
  },
  logout() {
    sessionStorage.removeItem('martil_user')
    sessionStorage.removeItem('martil_token')
    set({
      user: null, token: null, roomCode: null, roomInfo: null, gameState: null,
      currentTurn: null, selectedIds: [], setResult: null, events: [],
      ...FRESH_PHASE_STATE,
      connected: false, sync: 'ok', syncMessage: null, notice: null,
      restricted: false, restrictedModalOpen: false,
    })
  },

  // ── Connection ──────────────────────────────────────────────────
  connected: false,
  setConnected: (v) => set({ connected: v }),

  // Status sinkronisasi dengan server (dipakai ConnectionOverlay):
  //   'ok' | 'connecting' | 'reconnecting' | 'resuming' | 'failed' | 'auth_failed' | 'replaced'
  // Saat halaman dimuat dengan token tersimpan (refresh), mulai dari 'connecting'
  // supaya pemain langsung melihat "Menghubungkan kembali..." sampai sesi dipulihkan.
  sync: stored('martil_token') ? 'connecting' : 'ok',
  syncMessage: null,
  setSync: (sync, syncMessage = null) => set({ sync, syncMessage }),

  // Pesan singkat (mis. "dikeluarkan dari room") yang ditampilkan ConnectionOverlay.
  notice: null,
  setNotice: (notice) => set({ notice }),

  // ── Room ────────────────────────────────────────────────────────
  // Di-Kick oleh Host saat berada di Result: tetap di Result, tidak boleh Back to Room sebelum kembali ke Homepage.
  // Sumber kebenaran ada di server (dipulihkan lewat session_restored.restricted); ini hanya cerminan untuk UI.
  restricted: false,
  setRestricted: (v) => set({ restricted: !!v }),
  // Modal "Akses Room Dibatasi": hanya dibuka oleh tindakan pemain (menekan Back to Room), tidak pernah otomatis.
  restrictedModalOpen: false,
  openRestrictedModal:  () => set({ restrictedModalOpen: true }),
  closeRestrictedModal: () => set({ restrictedModalOpen: false }),
  roomCode: null,
  roomInfo: null,
  setRoomCode: (code) => set({ roomCode: code }),
  setRoomInfo:  (info) => set({ roomInfo: info }),
  // Terapkan snapshot lengkap dari server (session_restored): menimpa seluruh state
  // room/game sekaligus, jadi tidak ada sisa state lama (kartu terpilih, giliran lama, dll).
  applyRestoredSession: (state) => set({
    roomCode: state.code,
    roomInfo: state,
    gameState: state.game ?? null,
    currentTurn: state.game?.currentTurn ?? null,
    selectedIds: [],
    ...FRESH_PHASE_STATE,
    lanes: lanesFromTable(state.game?.table, state.game?.currentTurn),
    setResult: (state.view === 'result' || state.status === 'done') ? (state.setResult ?? null) : null,
    restricted: !!state.restricted,
    restrictedModalOpen: false,
    error: null,
  }),
  // Back to Room: tetap di room yang sama, tetapi semua sisa state game/set sebelumnya dibuang
  // supaya tidak ada redirect basi ke /game maupun Scoreboard lama.
  enterRoomView: (state) => set({
    roomCode: state.code,
    roomInfo: state,
    gameState: null,
    currentTurn: null,
    selectedIds: [],
    setResult: null,
    events: [],
    ...FRESH_PHASE_STATE,
    restricted: false,
    restrictedModalOpen: false,
    error: null,
  }),
  clearRoomState: () => set({
    roomCode: null,
    roomInfo: null,
    gameState: null,
    currentTurn: null,
    selectedIds: [],
    setResult: null,
    events: [],
    ...FRESH_PHASE_STATE,
    restricted: false,
    restrictedModalOpen: false,
    error: null,
  }),

  // ── Game ────────────────────────────────────────────────────────
  // `currentTurn` (level atas) adalah yang dibaca UI; `gameState.currentTurn` adalah salinan dari snapshot server.
  // Keduanya tidak boleh berbeda: setGameState menyalin dari snapshot, setCurrentTurn (event turn_changed / game_started)
  // ikut memperbarui salinan di dalam gameState bila gameState sudah ada. Bila gameState belum ada (game_started tiba
  // sebelum game_state), nilainya disimpan di level atas dan snapshot yang datang kemudian menimpanya.
  // `roomInfo.game` hanyalah snapshot room terakhir; hanya keberadaannya yang dibaca (LobbyPage), jangan baca isinya.
  gameState:    null,
  currentTurn:  null,
  setGameState: (g) => set({ gameState: g, currentTurn: g?.currentTurn ?? null }),
  setCurrentTurn: (id) => set((s) => ({
    currentTurn: id,
    gameState: s.gameState ? { ...s.gameState, currentTurn: id } : s.gameState,
  })),

  // ── Game phase (countdown / dealing / ending / score; see utils/gamePhase.js) ──────────────
  phase: INITIAL_PHASE,
  // game_state that arrived while the screen still shows the end of the old game or the countdown. The newest one is applied as
  // soon as the phase no longer holds it (dealing or playing); until then the table keeps showing the old game.
  pendingGameState: null,
  passed: [],        // players with a Pass mark (player_skipped / auto_skipped), cleared by rally_ended and game_started
  lastPlay: null,    // { playerId, combo } from the latest cards_played: the winning cards stay on the table when a game ends
  dispatchPhase: (action) => set((s) => {
    const phase = phaseReducer(s.phase, { now: Date.now(), ...action })
    if (phase === s.phase) return {}
    const held = s.pendingGameState
    if (!held || holdsGameState(phase.phase)) return { phase }
    return { phase, pendingGameState: null, roomInfo: held, gameState: held.game ?? s.gameState, currentTurn: held.game?.currentTurn ?? s.currentTurn }
  }),
  /** A game_state from the server: applied at once, or held while the phase holds it. */
  receiveGameState: (state) => set((s) => {
    if (holdsGameState(s.phase.phase)) return { pendingGameState: state }
    return { roomInfo: state, ...(state.game ? { gameState: state.game, currentTurn: state.game.currentTurn ?? null } : {}) }
  }),
  /** Update the Pass marks for an event ({ type, playerId }); no state change when the list stays the same. */
  markPass: (ev) => set((s) => {
    const passed = nextPassed(s.passed, ev)
    return passed === s.passed ? {} : { passed }
  }),
  setLastPlay: (lastPlay) => set({ lastPlay }),
  // Lanes: the combo each player last played near their seat. cards_played sets one, the start of that player's turn clears it (instantly,
  // like the reference), a rally end or a new game clears all. Rebuilt from the table after a reconnect (applyRestoredSession).
  lanes: {},
  setLane: (id, combo) => set((s) => (id == null || !combo ? {} : { lanes: { ...s.lanes, [id]: combo } })),
  clearLane: (id) => set((s) => (id != null && id in s.lanes ? { lanes: Object.fromEntries(Object.entries(s.lanes).filter(([k]) => k !== id)) } : {})),
  clearLanes: () => set((s) => (Object.keys(s.lanes).length ? { lanes: {} } : {})),

  // ── Card selection ──────────────────────────────────────────────
  selectedIds: [],
  toggleCard(id) {
    const cur = get().selectedIds
    set({ selectedIds: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] })
  },
  setSelection: (ids) => set({ selectedIds: ids }),
  clearSelection: () => set({ selectedIds: [] }),

  // ── Events (toasts / animations) ────────────────────────────────
  events: [],
  pushEvent(ev) {
    set({ events: [{ ...ev, _id: Date.now() + Math.random() }, ...get().events].slice(0, 30) })
  },

  // ── Set result ──────────────────────────────────────────────────
  setResult: null,
  setSetResult: (r) => set({ setResult: r }),

  // ── Error ────────────────────────────────────────────────────────
  error: null,
  setError:   (e) => set({ error: e }),
  clearError: ()  => set({ error: null }),
}))
