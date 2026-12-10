import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useGameStore } from '../store/gameStore'
import { emitSocket } from '../hooks/useSocket'
import GameSyncWaiting from '../components/GameSyncWaiting'
import { detectCombo, canBeat, sortHand, comboLabel } from '../utils/comboDetector'
import { COMBO_TYPES, listAvailableCombos, activePickOf } from '../utils/comboPicker'
import { mainDeckIds, isGroupSelected, anchorAbove, canGroupSelection } from '../utils/groupChain'
import { INITIAL_UI, syncUi, reduceHandUi } from '../utils/handUi'
import { computeLayout, seatSides, orderOpponents, turnRingPct } from '../utils/gameLayout'
import { laneCardSize, laneCenter, stackSize, stackBox, avatarCenter, nameMaxWidth } from '../utils/tableLayout'
import { getProfile, playerName, betLabel } from '../utils/profile'
import { toastMsg } from '../utils/gameToast'
import { dealtHand } from '../utils/gamePhase'
import { deriveView, phaseStatusText } from '../utils/phaseView'
import {
  T, TableSurface, PlayerSeat, MyBadge, PlayingCard, DetectorPills, ClearButton, PlayButton, RoundButton, BetBadge, InfoPanel,
  PhaseStyles, CountdownDigit, DealingLayer, SeatLane, Scoreboard, CardStack,
} from '../components/game/ui'

/* ── palette (hanya untuk tombol GROUP/UNGROUP; tema meja ada di components/game/ui.jsx) ── */
const C = { deep:'#0f3460', accent:'#e94560', border:'#1a4a7a' }

export default function GamePage() {
  const navigate = useNavigate()
  const { user, roomCode, gameState, currentTurn, selectedIds,
          setSelection, events, roomInfo, connected, setError, error, clearError, phase, passed, lastPlay, lanes } = useGameStore()

  const currentRoomCode = roomCode || roomInfo?.code
  // Display name of another player (real username from the server profiles; 'kamu' for yourself).
  const nameOf = (id) => id === user?.id ? 'kamu' : playerName(id, { profiles: roomInfo?.profiles })
  // Phase between and during games (countdown, dealing, ending, score): `now` advances every frame only while a phase other than
  // playing is on screen, so the countdown digit, the flying cards and the hand sort move; the view model is pure (utils/phaseView.js).
  const now = useNow(phase.phase !== 'playing')
  const seatOrderIds = (roomInfo?.players || []).map(p => p.id)
  // The first game has no snapshot yet during its countdown: seats come from the room members until game_state arrives.
  const viewState = gameState ?? (seatOrderIds.length ? { myHand: [], opponents: seatOrderIds.filter(id => id !== user?.id).map(id => ({ id, cardCount: 0 })), table: [] } : null)
  const view = deriveView({ phase, now, gameState: viewState, myId: user?.id, seatOrderIds, passed, lastPlay, lanes, currentTurn })
  const interactive = view.interactive && !!gameState        // plays, skips and card taps only while playing
  const myTurn   = interactive && currentTurn === user?.id
  const myHand   = gameState?.myHand ? sortHand(gameState.myHand) : []
  const handIds  = myHand.map(c => c.id)
  const handKey  = handIds.join(',')
  const selIds   = handIds.filter(id => selectedIds.includes(id))
  const selected = myHand.filter(c => selIds.includes(c.id))
  const combo    = detectCombo(selected)
  const tableTop = gameState?.table?.at(-1)
  // Legalitas di sisi klien = aturan engine: kombinasi valid dan (bila meja terisi) mengalahkan kartu teratas.
  // Server tetap memvalidasi ulang.
  const tableCombo = tableTop ? detectCombo(tableTop.combo?.cards) : null
  const beatsTable = !!combo && (!tableTop || (!!tableCombo && canBeat(combo, tableCombo)))
  const canPlay    = connected && myTurn && beatsTable   // myTurn already means: playing phase and my turn

  /* ── layout responsif ─────────────────────────────────── */
  const vp = useViewport()
  const L = computeLayout(vp.w, vp.h)
  const compact = L.compact

  /* ── interaksi tangan: seleksi, Combo Detector, Group Chain (logika murni di utils/handUi.js) ── */
  const groupKey = `${currentRoomCode}:${gameState?.gameNumber}`
  const [rawUi, setRawUi] = useState(INITIAL_UI)
  const ui = useMemo(() => syncUi(rawUi, groupKey, handIds), [rawUi, groupKey, handKey])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ui !== rawUi) setRawUi(ui) }, [ui, rawUi])
  const act = (action) => {
    const r = reduceHandUi(ui, selIds, handIds, action)
    setRawUi(r.ui); setSelection(r.selIds)
  }
  const resetSel = () => act({ type: 'clear' })

  const available = useMemo(() => listAvailableCombos(myHand), [handKey])   // eslint-disable-line react-hooks/exhaustive-deps
  const activePick = activePickOf(ui.lastPick, available, selIds)
  const groups = ui.groups
  const deckIds   = mainDeckIds(handIds, groups)
  const cardById  = Object.fromEntries(myHand.map(c => [c.id, c]))
  const canGroup  = canGroupSelection(selIds, groups)   // GROUP hanya untuk ≥2 kartu dek utama

  /* ── posisi tombol GROUP / UNGROUP (diukur dari DOM) ─────── */
  const wrapRef = useRef(null)
  const cardEls = useRef(new Map())
  const setCardEl = (id) => (el) => { if (el) cardEls.current.set(id, el); else cardEls.current.delete(id) }
  const [anchors, setAnchors] = useState({ group: null, ungroup: [] })
  const selKey = selIds.join(','), groupsKey = groups.map(g => g.join('.')).join('|')
  useLayoutEffect(() => {
    const wrap = wrapRef.current
    const rectOf = (id) => {
      const el = cardEls.current.get(id)
      return el && wrap ? { ...offsetWithin(el, wrap), width: el.offsetWidth } : null
    }
    const group = wrap && canGroup ? anchorAbove(selIds.map(rectOf).filter(Boolean)) : null
    const ungroup = wrap ? groups.map((g, index) => {
      if (!isGroupSelected(g, selIds)) return null
      const a = anchorAbove(g.map(rectOf).filter(Boolean))
      return a && { index, ...a }
    }).filter(Boolean) : []
    const next = { group, ungroup }
    setAnchors(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next)
  }, [selKey, groupsKey, handKey, compact, L.card])   // eslint-disable-line react-hooks/exhaustive-deps

  /* ── timer ──────────────────────────────────────────────── */
  const [timeLeft, setTimeLeft] = useState(30)
  useEffect(() => {
    if (gameState?.timeLeft == null) return
    const startMs = Date.now()
    const initial = Math.round(gameState.timeLeft / 1000)
    setTimeLeft(initial)
    const iv = setInterval(() => {
      setTimeLeft(Math.max(0, initial - Math.round((Date.now() - startMs) / 1000)))
    }, 500)
    return () => clearInterval(iv)
  }, [gameState?.timeLeft, currentTurn, phase.phase])

  /* ── toast ──────────────────────────────────────────────── */
  const [toast, setToast] = useState(null)
  const toastRef = useRef(null)
  useEffect(() => {
    const latest = events[0]
    if (!latest) return
    const msg = toastMsg(latest, user?.id, nameOf)
    if (!msg) return
    setToast(msg)
    clearTimeout(toastRef.current)
    toastRef.current = setTimeout(() => setToast(null), 2800)
  }, [events[0]?._id])

  // Errors disappear on their own after a few seconds (a new error restarts the timer).
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(clearError, 4000)
    return () => clearTimeout(timer)
  }, [error])

  /* ── actions ─────────────────────────────────────────────── */
  // Fungsi biasa (bukan useCallback): selalu memakai ui/seleksi terbaru dari render ini.
  const handlePlay = () => {
    if (!currentRoomCode) return setError('Room code tidak tersedia')
    if (!myTurn) return setError('Bukan giliranmu')
    if (!combo) return setError('Kombinasi tidak valid')
    if (!beatsTable) return setError('Kombinasi tidak bisa mengalahkan meja')
    if (!connected) return setError('Belum terkoneksi ke server')

    emitSocket('play_cards', { roomCode: currentRoomCode, cardIds: selIds })
    resetSel()   // grup yang kartunya dimainkan bubar otomatis saat tangan diperbarui server (syncUi)
  }

  const handleSkip = () => {
    if (!currentRoomCode) return setError('Room code tidak tersedia')
    if (!myTurn) return setError('Bukan giliranmu')
    if (!connected) return setError('Belum terkoneksi ke server')

    emitSocket('skip_turn', { roomCode: currentRoomCode })
    resetSel()
  }

  // Until the first snapshot only the waiting screen is shown, except during a game's start sequence (the table is shown from the countdown on).
  if (!gameState && phase.phase === 'playing') return <GameSyncWaiting />

  const setScores  = roomInfo?.setScores || {}
  const gameNumber = gameState?.gameNumber ?? phase.gameNumber
  const connectedOf = Object.fromEntries((roomInfo?.players || []).map(p => [p.id, p.connected !== false]))

  // Susunan kursi: lawan diurutkan menurut urutan giliran setelah pemain utama (kanan → atas → kiri, berlawanan arah jarum jam).
  const opponents = orderOpponents(viewState?.opponents || [], (roomInfo?.players || []).map(p => p.id), user?.id)
  const sides     = seatSides(opponents.length)
  const ringPct   = turnRingPct(timeLeft)
  const me        = getProfile(user?.id, user, roomInfo?.profiles)
  const font      = L.seatFont
  const bet       = betLabel(roomInfo)
  const detectorTypes = COMBO_TYPES.filter(t => available[t.key]?.length)
  const onPick    = (kind) => act({ type: 'detector', available, kind })
  const topSeatH  = L.seatH                                    // tinggi kursi atas; area meja berada di bawahnya
  const status    = phaseStatusText(view, { myId: user?.id, nameOf })
  // Wide layouts: each avatar is centered on its measured point (utils/tableLayout.js); the block is centered on the avatar.
  const ringOf    = Math.max(4, Math.round(L.avatar * 0.08))
  const avatarBox = L.avatar + ringOf * 2
  const seatPos   = (side) => { const c = avatarCenter(side, vp.w, vp.h); return { left: c.x, top: Math.round(c.y - avatarBox / 2), transform: 'translateX(-50%)' } }
  // Layar sempit: tiga kursi berjajar rata di bawah baris info (tidak saling bertumpuk)
  const seatCol   = (side) => ({ left: 1, top: 2, right: 3 }[side] || 2)
  const compactTop = Math.round(font * 3.4)

  // Umpan balik seleksi (sebelumnya di bawah meja): kombinasi terbaca, tidak valid, atau tidak bisa mengalahkan meja
  const hints = []
  if (interactive && combo) hints.push({ text: `${beatsTable ? '✓ ' : ''}${combo.label}`, color: beatsTable ? T.green : T.muted })
  if (interactive && combo && tableTop && !beatsTable) hints.push({ text: 'Tidak bisa mengalahkan meja', color: T.gold })
  if (interactive && selected.length > 0 && !combo) hints.push({ text: 'Kombinasi tidak valid', color: T.accent })

  // Table geometry measured from the reference video: lanes (the combo each seat last played), opponent stacks, and where dealt cards fly to.
  const tableH    = Math.max(120, vp.h - L.bottomH)
  const topSeatBottom = avatarCenter('top', vp.w, vp.h).y + Math.round(avatarBox / 2 + font * 3.6)   // top seat: avatar, name, score
  const handTop   = tableH + L.lift + 40                          // y of the top of my cards (the hand zone pads lift + 40 above them)
  const stackSz   = stackSize(vp.w, vp.h)
  const laneCard  = compact ? { w: Math.max(32, Math.round(L.card * 0.62)), h: Math.round(Math.max(32, Math.round(L.card * 0.62)) * 1.4) } : laneCardSize(vp.w, vp.h, handTop - topSeatBottom)
  const compactStack = { w: Math.round(L.avatar * 0.6), faceH: Math.round(L.avatar * 0.44), edge: Math.max(2, Math.round(L.avatar * 0.065)) }
  const laneAt    = (side, col) => compact
    ? { x: Math.round(side === 'bottom' ? vp.w / 2 : (col - 0.5) * vp.w / 3), y: Math.round(side === 'bottom' ? handTop - laneCard.h / 2 - 4 : compactTop + 6 + L.seatH + laneCard.h / 2 + 4) }
    : laneCenter(side, vp.w, vp.h, laneCard, handTop, topSeatBottom)
  const dealAt    = (side) => { const b = stackBox(side, 13, vp.w, vp.h); return { x: ((b.left + b.width / 2) / vp.w) * 100, y: 0, dy: Math.round(b.top + b.height / 2) } }
  const dealTargets = { [user?.id]: { x:50, y:104 }, ...Object.fromEntries(opponents.map((op, i) => [op.id, dealAt(sides[i] || 'top')])) }
  // My own cards fly face up into their slot of the hand (left to right); the slot is where the sorted-width row will hold it.
  const dealtMine = view.dealing ? dealtHand(myHand, gameNumber) : []
  const handW = L.card + Math.max(0, myHand.length - 1) * Math.round(L.card * L.step)
  const flights = (view.dealing?.inFlight || []).map(c => c.playerId !== user?.id || !dealtMine[c.index] ? c : {
    ...c, card: dealtMine[c.index], cardW: L.card,
    to: { x: 50, y: 100, dx: Math.round(-handW / 2 + L.card / 2 + c.index * L.card * L.step), dy: Math.round(L.bottomH * 0.5) },
  })
  const laneLabel = (id, combo) => `${comboLabel(combo)} oleh ${nameOf(id)}`
  const myLane = view.seats[user?.id]?.lane || null

  const detector = <DetectorPills types={detectorTypes} activePick={activePick} available={available} onPick={onPick} compact={compact} font={font + 1} maxHeight={compact ? undefined : L.detectorMaxH} />
  const clear    = <ClearButton onClick={resetSel} disabled={selIds.length === 0} font={font + 1} />
  const skipBtn  = <RoundButton label="SKIP" onClick={handleSkip} disabled={!connected || !myTurn} width={compact ? 64 : Math.min(L.play, 104)} height={compact ? 40 : 44} font={font + 1} />
  const playBtn  = <PlayButton onClick={handlePlay} disabled={!canPlay} size={compact ? 76 : L.play} count={selIds.length} />
  const hintBtn  = <RoundButton label="HINT" disabled placeholder width={compact ? 56 : Math.min(L.play, 88)} height={compact ? 34 : 38} font={font} />
  const autoBtn  = <RoundButton label="AUTO" disabled placeholder width={64} height={34} font={font} />

  return (
    <div style={{ position:'relative', height:'100dvh', background:'#0b2f5c', display:'flex', flexDirection:'column', userSelect:'none', overflow:'hidden', fontFamily:T.font }}>
      <TableSurface logoSize={Math.round(Math.min(vp.w * 0.3, vp.h * 0.36))} />
      <PhaseStyles />

      {/* Toast */}
      {toast && (
        <div style={{
          position:'fixed', top:12, left:'50%', transform:'translateX(-50%)',
          background:'rgba(4,16,36,0.9)', color:'#fff', fontSize:13, fontWeight:600,
          padding:'8px 18px', borderRadius:24, zIndex:999, whiteSpace:'nowrap',
          pointerEvents:'none', border:`1px solid ${T.glassBorder}`,
        }}>{toast}</div>
      )}

      {/* Error from the server or from a rejected local action (e.g. "Bukan giliranmu") */}
      {error && (
        <div role="alert" data-testid="game-error" style={{
          position:'fixed', top:(toast ? 52 : 12), left:'50%', transform:'translateX(-50%)',
          background:'rgba(120,20,40,0.94)', color:'#fff', fontSize:13, fontWeight:600,
          padding:'8px 18px', borderRadius:24, zIndex:998, maxWidth:'92vw', textAlign:'center',
          pointerEvents:'none', border:'1px solid rgba(255,120,140,0.6)',
        }}>{error}</div>
      )}

      {/* Area meja: info, AUTO, kursi lawan, kartu di meja */}
      <div style={{ position:'relative', flex:1, minHeight:0 }}>
        <div style={{ position:'absolute', left:12, top:10 }}>
          <InfoPanel gameNumber={gameNumber} maxGames={roomInfo?.maxGames} status={status} myTurn={myTurn} font={font} compact={compact} />
        </div>
        <div style={{ position:'absolute', right:12, top:10 }}>{autoBtn}</div>

        {opponents.map((op, i) => {
          const profile = getProfile(op.id, undefined, roomInfo?.profiles)
          const side = sides[i]
          const seat = view.seats[op.id] || {}
          return (
            <div key={op.id} style={compact
              ? { position:'absolute', zIndex:2, top:compactTop + 6, left:`${(seatCol(side) - 1) * 33.333}%`, width:'33.333%', display:'flex', justifyContent:'center' }
              : { position:'absolute', zIndex:2, ...seatPos(side) }}>
              <PlayerSeat
                side={side} profile={profile} cardCount={seat.shownCards ?? op.cardCount} score={setScores[op.id]}
                active={view.turn === op.id} ringPct={ringPct} timeLeft={timeLeft} passed={seat.passed} winner={seat.isWinner}
                connected={connectedOf[op.id] !== false} size={compact ? Math.round(L.avatar * 0.9) : L.avatar} font={font} compact={compact}
                stackSize={compact ? compactStack : undefined} nameMax={compact ? undefined : nameMaxWidth(side, vp.w, vp.h, L.avatar, laneCard)}
              />
            </div>
          )
        })}

        {/* Opponent stacks (wide layouts) at their measured spots; the narrow layout keeps them inside the seat */}
        {!compact && opponents.map((op, i) => {
          const seat = view.seats[op.id] || {}, side = sides[i], box = stackBox(side, seat.shownCards, vp.w, vp.h)
          return box && <CardStack key={`stack-${op.id}`} count={seat.shownCards} size={stackSz} horizontal={side === 'top'} thickness={box.height}
            style={{ position:'absolute', left:box.left, top:box.top, zIndex:1 }} />
        })}

        {/* One lane per seat: the combo that player last played, near their seat (cleared when their turn starts) */}
        {opponents.map((op, i) => {
          const lane = view.seats[op.id]?.lane
          return lane && <SeatLane key={`lane-${op.id}`} combo={lane} side={sides[i] || 'top'} card={laneCard} center={laneAt(sides[i] || 'top', seatCol(sides[i] || 'top'))} upright={compact} label={laneLabel(op.id, lane)} />
        })}
        {myLane && <SeatLane combo={myLane} side="bottom" card={laneCard} center={laneAt('bottom')} label={laneLabel(user?.id, myLane)} />}

        {/* Umpan balik seleksi di dasar area meja, tepat di atas tangan */}
        {hints.length > 0 && (
          <div data-testid="hint" style={{ position:'absolute', left:0, right:0, bottom:4, display:'flex', justifyContent:'center', gap:8, zIndex:3 }}>
            {hints.map(h => <span key={h.text} style={{ fontSize:font, fontWeight:700, color:h.color, background:T.glass, border:`1px solid ${T.glassBorder}`, borderRadius:999, padding:'2px 12px' }}>{h.text}</span>)}
          </div>
        )}

        {/* Kartu yang sedang di meja */}
        <div data-testid="table" style={{
          position:'absolute', left: compact ? 4 : '20%', right: compact ? 4 : '20%', bottom:Math.round(font * 2.4), top: (compact ? compactTop + 6 : sides.includes('top') ? 10 : 24) + (compact || sides.includes('top') ? topSeatH : 0),
          display:'flex', alignItems:'center', justifyContent:'center', flexDirection:'column', gap:Math.round(font * 0.6),
        }}>
          {view.countdownDigit != null ? (
            <CountdownDigit digit={view.countdownDigit} size={Math.round(Math.min(vp.h * 0.2, 96))} />
          ) : view.phase === 'playing' && !view.anyLane ? (
            <div style={{ color:'rgba(210,232,255,0.8)', fontSize:Math.round(font * 1.2), fontWeight:600, textShadow:'0 1px 6px rgba(0,0,0,0.5)' }}>
              {myTurn ? 'Meja kosong — main bebas' : 'Meja kosong'}
            </div>
          ) : null}
        </div>

        {/* Kartu terbang saat dibagi */}
        {view.dealing && <DealingLayer inFlight={flights} targets={dealTargets} cardW={Math.max(26, Math.round(L.card * 0.5))} />}

        {/* Papan skor sementara (tanpa tombol OK; berganti sendiri ke hitung mundur) */}
        {view.scoreboard && (
          <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', zIndex:5, pointerEvents:'none' }}>
            <Scoreboard rows={view.scoreboard} nameOf={nameOf} myId={user?.id} winnerId={view.winnerId} final={view.final} font={font} />
          </div>
        )}

      </div>

      {/* Zona tangan: [Combo Detector + CLEAR + taruhan] [dek utama | grup] [SKIP, PLAY, HINT] + profil pemain utama */}
      <div style={{ position:'relative', flexShrink:0, padding: compact ? '0 6px 8px' : '0 12px 10px' }}>
        {compact && <div>{detector}</div>}

        <div style={{ display:'flex', alignItems:'flex-end', gap:8 }}>
          {!compact && (
            // Kolom kiri menempel di dasar dan boleh tumbuh ke atas tanpa mendorong tinggi zona tangan.
            <div style={{ width:L.side, flexShrink:0, alignSelf:'stretch', position:'relative' }}>
              <div style={{ position:'absolute', left:0, right:0, bottom:4, display:'flex', flexDirection:'column', gap:10 }}>
                {detector}
                <div>{clear}</div>
                <BetBadge label={bet} font={font} />
              </div>
            </div>
          )}

          <div style={{ flex:1, minWidth:0, overflowX:'auto', display:'flex' }}>
            <div ref={wrapRef} data-testid="hand" data-hand-mode={view.myHand.mode} style={{ position:'relative', display:'flex', alignItems:'flex-end', gap:Math.round(L.card * 0.3), margin:'0 auto', padding:`${L.lift + 40}px 10px 6px` }}>
              {/* Dek utama (selama dibagi: kartu yang sudah mendarat, urutan bagi; sesudah itu mengurut sendiri) */}
              <div style={{ display:'flex', minHeight:L.cardH, ...(view.myHand.mode === 'partial' ? { width:handW, justifyContent:'flex-start' } : {}) }}>
                {view.myHand.mode === 'hidden' ? null : view.myHand.mode === 'partial' ? (
                  dealtHand(myHand, gameNumber).slice(0, view.myHand.visibleCount).map((card, i) => (
                    <PlayingCard key={card.id} card={card} w={L.card} step={L.step} overlap={i > 0} />
                  ))
                ) : deckIds.map((id, i) => (
                  <PlayingCard
                    key={id} card={cardById[id]} w={L.card} step={L.step} lift={L.lift} overlap={i > 0}
                    innerRef={setCardEl(id)}
                    selected={selIds.includes(id)}
                    onTap={interactive ? () => act({ type: 'tapCard', id }) : undefined}
                  />
                ))}
              </div>

              {/* Group Chain (kanan dek utama, kartu lebih kecil dan agak abu-abu) */}
              {view.myHand.mode === 'full' && groups.length > 0 && (
                <div style={{ display:'flex', alignItems:'flex-end', gap:8, paddingLeft:Math.round(L.card * 0.2), borderLeft:'1px dashed rgba(160,205,255,0.4)' }}>
                  {groups.map((g, gi) => (
                    <div key={g.join('.')} data-group={gi} style={{
                      display:'flex', padding:'3px 5px', borderRadius:10,
                      border:`1px solid ${isGroupSelected(g, selIds) ? '#ffc933' : 'rgba(160,205,255,0.35)'}`,
                      background:'rgba(255,255,255,0.08)',
                    }}>
                      {g.map((id, i) => (
                        <PlayingCard
                          key={id} card={cardById[id]} w={Math.round(L.card * 0.7)} step={0.74} lift={Math.round(L.lift * 0.8)} grouped overlap={i > 0}
                          innerRef={setCardEl(id)}
                          selected={selIds.includes(id)}
                          onTap={interactive ? () => act({ type: 'tapGroup', index: gi }) : undefined}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* Tombol GROUP / UNGROUP di atas kartu terkait */}
              {(() => {
                const overlap = anchors.group && anchors.ungroup.some(u => Math.abs(u.x - anchors.group.x) < 84)
                return (
                  <>
                    {interactive && anchors.group && (
                      <FloatBtn x={anchors.group.x + (overlap ? -44 : 0)} y={anchors.group.y} lift={L.lift} onClick={() => act({ type: 'group' })} bg={C.accent}>GROUP</FloatBtn>
                    )}
                    {interactive && anchors.ungroup.map(u => (
                      <FloatBtn key={u.index} x={u.x + (overlap ? 44 : 0)} y={u.y} lift={Math.round(L.lift * 0.8)} onClick={() => act({ type: 'ungroup', index: u.index })} bg={C.deep}>UNGROUP</FloatBtn>
                    ))}
                  </>
                )
              })()}
            </div>
          </div>

          {!compact && (
            <div style={{ width:L.side, flexShrink:0, alignSelf:'stretch', position:'relative' }}>
              <div style={{ position:'absolute', left:0, right:0, bottom:4, display:'flex', flexDirection:'column', alignItems:'center', gap:10 }}>
                {skipBtn}{playBtn}{hintBtn}
              </div>
            </div>
          )}
        </div>

        {compact && (
          <div style={{ display:'flex', alignItems:'center', gap:8, marginTop:4 }}>
            <div style={{ display:'flex', flexDirection:'column', gap:6, alignItems:'flex-start' }}>{clear}<BetBadge label={bet} font={font} /></div>
            <div style={{ flex:1 }} />
            <div style={{ display:'flex', gap:8, alignItems:'center' }}>{skipBtn}{playBtn}{hintBtn}</div>
          </div>
        )}

        <div style={{ display:'flex', justifyContent:'center', marginTop: compact ? 6 : 2 }}>
          <MyBadge profile={me} cardCount={view.seats[user?.id]?.shownCards ?? myHand.length} score={setScores[user?.id]} active={view.turn === user?.id} ringPct={ringPct} timeLeft={timeLeft} passed={view.seats[user?.id]?.passed} winner={view.seats[user?.id]?.isWinner} size={compact ? 38 : Math.round(L.avatar * 0.62)} font={font} />
        </div>
      </div>
    </div>
  )
}

/* ── Sub-components ───────────────────────────────────────── */

// Tombol melayang di atas kartu (GROUP / UNGROUP). Kartu terpilih terangkat `lift` px; tombol setinggi 26px + jarak 4px.
function FloatBtn({ x, y, lift, onClick, bg, children }) {
  return (
    <button onClick={onClick}
      style={{
        position:'absolute', left:Math.max(x, 40), top:y - (lift + 30), transform:'translateX(-50%)', zIndex:30,
        height:26, padding:'0 12px', fontSize:11, fontWeight:800, borderRadius:999, border:'1px solid rgba(255,255,255,0.45)',
        background:bg, color:'#fff', cursor:'pointer', whiteSpace:'nowrap', boxShadow:'0 2px 10px rgba(0,0,0,0.5)', fontFamily:T.font,
      }}>{children}</button>
  )
}

/* ── Helpers ──────────────────────────────────────────────── */

// Posisi elemen relatif terhadap wadah (offsetLeft/Top mengabaikan transform, jadi tidak terganggu animasi angkat kartu).
function offsetWithin(el, wrap) {
  let left = 0, top = 0, n = el
  while (n && n !== wrap) { left += n.offsetLeft; top += n.offsetTop; n = n.offsetParent }
  return { left, top }
}

// Waktu sekarang untuk tampilan fase: render ulang tiap frame (requestAnimationFrame) selama `active`, diam selama bermain biasa.
function useNow(active) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!active) return undefined
    let raf = requestAnimationFrame(function loop() { tick(n => (n + 1) % 1e9); raf = requestAnimationFrame(loop) })
    return () => cancelAnimationFrame(raf)
  }, [active])
  return Date.now()
}

// Ukuran viewport saat ini (memicu render ulang saat jendela diubah ukurannya).
function useViewport() {
  const get = () => ({ w: typeof window !== 'undefined' ? window.innerWidth : 1280, h: typeof window !== 'undefined' ? window.innerHeight : 720 })
  const [vp, setVp] = useState(get)
  useEffect(() => {
    const on = () => setVp(prev => { const n = get(); return n.w === prev.w && n.h === prev.h ? prev : n })
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  return vp
}

