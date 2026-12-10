// Suite "frontend:table-layout":  node tests/table-layout/run.mjs   (from the frontend folder)
// utils/tableLayout.js (REAL, pure): the numbers measured from the reference video, and that on many screen sizes no lane overlaps another
// lane, an opponent stack, a seat (avatar + name) or the top of my hand: "each seat has its own lane, nothing lies on top of anything".
import assert from 'node:assert/strict'
import { loadUtils, makeRunner } from '../utils-build.mjs'

const { tableLayout: T, gameLayout: G } = await loadUtils(['tableLayout', 'gameLayout'])
const { t, run } = makeRunner()
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`)

t('angka terukur dari video: avatar, jalur, tumpukan (x lebar konten, y tinggi)', () => {
  assert.deepEqual({ ...T.AVATAR_CENTER.left }, { x: 0.146, y: 0.29 }); assert.deepEqual({ ...T.AVATAR_CENTER.right }, { x: 0.851, y: 0.29 }); assert.deepEqual({ ...T.AVATAR_CENTER.top }, { x: 0.5, y: 0.12 })
  assert.deepEqual({ ...T.LANE_CENTER.left }, { x: 0.267, y: 0.292 }); assert.deepEqual({ ...T.LANE_CENTER.right }, { x: 0.753, y: 0.292 })
  assert.deepEqual({ ...T.LANE_CENTER.top }, { x: 0.501, y: 0.312 }); assert.deepEqual({ ...T.LANE_CENTER.bottom }, { x: 0.502, y: 0.525 })
  assert.deepEqual({ ...T.LANE_ROTATION }, { left: 90, right: -90, top: 180, bottom: 0 }); assert.equal(T.LANE_STEP, 0.46)
  assert.deepEqual({ ...T.STACK_RATIO }, { w: 0.0561, faceH: 0.0824, edge: 0.0139, leftX: 0.071, rightX: 0.949, topVisibleH: 0.085 })
})
t('tumpukan: 13 kartu ≈ 24,9% tinggi, 1 kartu ≈ 8,2%, bertambah satu tepi per kartu; 0 kartu tidak ada', () => {
  const s = T.stackSize(2244, 1080)
  near(T.stackLength(13, s) / 1080, 0.249, 0.006, '13 kartu'); near(T.stackLength(1, s) / 1080, 0.0824, 0.002, '1 kartu'); near(T.stackLength(5, s) / 1080, 0.138, 0.004, '5 kartu')
  for (let n = 2; n <= 13; n++) assert.equal(T.stackLength(n, s) - T.stackLength(n - 1, s), s.edge)
  assert.equal(T.stackLength(0, s), 0); assert.equal(T.stackBox('left', 0, 1600, 750), null)
})
t('tumpukan: kiri dan kanan di x .071/.949 berpusat pada y avatar; atas di tengah (.50) menempel tepi atas layar', () => {
  const W = 1600, H = 750
  for (const [side, x] of [['left', 0.071], ['right', 0.949]]) { const b = T.stackBox(side, 13, W, H); near(b.left + b.width / 2, x * W, 1, side); near(b.top + b.height / 2, 0.29 * H, 1, side) }
  const top = T.stackBox('top', 13, W, H); near(top.left + top.width / 2, 0.5 * W, 1, 'atas'); assert.equal(top.top, 0); assert.ok(top.height <= 0.085 * H + 1)
  const a = T.stackBox('left', 13, W, H), b = T.stackBox('left', 5, W, H); near(a.top + a.height / 2, b.top + b.height / 2, 1, 'menyusut ke pusat yang sama')
})
t('kartu jalur: 5,4% × 15,5% (rasio kartu 1,4 dijaga); sisi diputar jadi lebar 7,6% × tinggi 11,3% di layar video', () => {
  const c = T.laneCardSize(2244, 1080); assert.equal(c.h, Math.round(c.w * 1.4)); near(c.w / 2244, 0.054, 0.006, 'lebar'); near(c.h / 1080, 0.155, 0.01, 'tinggi')
  const side = T.laneExtent('left', 1, c); near(side.w / 2244, 0.076, 0.008, 'samping lebar'); near(side.h / 1080, 0.113, 0.01, 'samping tinggi')
})
t('kombinasi 5 kartu: baris (atas, saya) atau kolom kartu diputar (samping); tiap kartu geser 0,46 lebar kartu', () => {
  const c = { w: 100, h: 140 }
  assert.deepEqual(T.laneExtent('bottom', 5, c), { w: 100 + 4 * 46, h: 140 }); assert.deepEqual(T.laneExtent('top', 1, c), { w: 100, h: 140 })
  assert.deepEqual(T.laneExtent('right', 5, c), { w: 140, h: 100 + 4 * 46 }); assert.deepEqual(T.laneExtent('left', 2, c), { w: 140, h: 146 })
})
t('pusat jalur di titik terukur; jalur di atas tangan tidak masuk ke kartu tangan', () => {
  const W = 1600, H = 750, c = T.laneCardSize(W, H)
  assert.deepEqual(T.laneCenter('left', W, H, c), { x: 427, y: 219 }); assert.deepEqual(T.laneCenter('right', W, H, c), { x: 1205, y: 219 }); assert.deepEqual(T.laneCenter('top', W, H, c), { x: 802, y: 234 })
  assert.equal(T.laneCenter('top', W, H, c, 531, 200).y, 200 + c.h / 2 + 4, 'jalur atas turun di bawah nama dan skor kursi atas')
  assert.deepEqual(T.laneCenter('bottom', W, H, c, 531), { x: 803, y: 394 })               // normal: .525
  const tight = T.laneCenter('bottom', W, H, c, 300); assert.ok(tight.y + c.h / 2 <= 300 - 4 + 1, 'ditahan di atas tangan')
})

const SIZES = [[2340, 1080], [1600, 750], [1366, 768], [1280, 720], [1024, 600], [915, 412], [844, 390], [740, 360]]
const seatBox = (side, w, h) => {                       // avatar + name pill + score of an opponent seat (the name pill is capped by nameMaxWidth)
  const L = G.computeLayout(w, h), ring = Math.max(4, Math.round(L.avatar * 0.08)), outer = L.avatar + 2 * ring, c = T.avatarCenter(side, w, h)
  const nw = T.nameMaxWidth(side, w, h, L.avatar, T.laneCardSize(w, h, handTopOf(w, h) - topSeatBottomApprox(w, h))), width = Math.max(outer, nw)
  return { left: Math.round(c.x - width / 2), top: Math.round(c.y - outer / 2), width, height: Math.round(outer + L.seatFont * 3.6) }
}
const topSeatBottomOf = (w, h) => { const b = seatBox('top', w, h); return b.top + b.height }
function topSeatBottomApprox(w, h) { const L = G.computeLayout(w, h), ring = Math.max(4, Math.round(L.avatar * 0.08)); return T.avatarCenter('top', w, h).y + Math.round((L.avatar + 2 * ring) / 2 + L.seatFont * 3.6) }
const handTopOf = (w, h) => { const L = G.computeLayout(w, h); return h - L.bottomH + L.lift + 40 }
for (const [w, h] of SIZES) {
  t(`${w}×${h}: jalur 1-5 kartu di tiap kursi tidak saling menimpa, tidak menimpa tumpukan 13 kartu, kursi, atau atas tangan saya`, () => {
    const ht = handTopOf(w, h)
    for (let n = 1; n <= 5; n++) {
      const lanes = ['left', 'top', 'right', 'bottom'].map((s) => [s, T.laneBox(s, n, w, h, ht, topSeatBottomOf(w, h))])
      for (let i = 0; i < lanes.length; i++) for (let j = i + 1; j < lanes.length; j++) assert.ok(!T.overlaps(lanes[i][1], lanes[j][1]), `n=${n}: jalur ${lanes[i][0]} dan ${lanes[j][0]} saling menimpa`)
      for (const [s, b] of lanes) {
        assert.ok(b.left >= 0 && b.left + b.width <= w && b.top >= 0, `${s} n=${n} keluar layar`)
        for (const seat of ['left', 'right', 'top']) assert.ok(!T.overlaps(b, seatBox(seat, w, h)), `n=${n}: jalur ${s} menimpa kursi ${seat}`)
        for (const seat of ['left', 'right', 'top']) assert.ok(!T.overlaps(b, T.stackBox(seat, 13, w, h)), `n=${n}: jalur ${s} menimpa tumpukan ${seat}`)
      }
      assert.ok(lanes.find((l) => l[0] === 'bottom')[1].top + lanes.find((l) => l[0] === 'bottom')[1].height <= ht, `n=${n}: jalur saya masuk ke kartu tangan`)
    }
  })
  t(`${w}×${h}: tumpukan lawan 13 kartu di dalam layar dan tidak menimpa kursinya (nama dibatasi nameMaxWidth)`, () => {
    for (const side of ['left', 'right']) { const b = T.stackBox(side, 13, w, h); assert.ok(b.left >= 0 && b.left + b.width <= w && b.top >= 0 && b.top + b.height <= h, side); assert.ok(!T.overlaps(b, seatBox(side, w, h)), `tumpukan ${side} menimpa kursinya`) }
  })
}
await run()
