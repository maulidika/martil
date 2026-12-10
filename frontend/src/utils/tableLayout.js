// Where things sit on the game table, as pure functions of the viewport. Every number was measured from frames of the reference
// video (10 fps contact sheets and full-resolution pixel boxes, game 1; x is a fraction of the content width, y of the height):
//
//   avatar centers   left (.146, .29)  right (.851, .29)  top (.50, .12)  me (.50, .86)
//   opponent stack   side: x .071 / .949, centered on the avatar's y; 5.61% of the width wide; the top card is 8.24% of the height
//                    tall and every further card adds a 1.39% edge below it (13 cards = 24.9% tall, 1 card = 8.2%); the top seat's
//                    stack is the same shape turned sideways, centered on x .50 and cut by the top edge of the screen
//   lane (the combo a player last played, drawn near that seat; there is NO single pile in the middle)
//                    card 5.4% x 15.5% (portrait); centers left (.267, .292), right (.753, .292), top (.501, .312), me (.502, .525);
//                    the cards face their owner: left turned 90 degrees, right -90, top 180, me upright
// A lane disappears the moment its owner's turn starts again, and a new one flies in about 0.3 s (frames at 30 fps).

export const AVATAR_CENTER = Object.freeze({ left: { x: 0.146, y: 0.29 }, right: { x: 0.851, y: 0.29 }, top: { x: 0.5, y: 0.12 } })
export const LANE_CENTER = Object.freeze({ left: { x: 0.267, y: 0.292 }, right: { x: 0.753, y: 0.292 }, top: { x: 0.501, y: 0.312 }, bottom: { x: 0.502, y: 0.525 } })
export const LANE_ROTATION = Object.freeze({ left: 90, right: -90, top: 180, bottom: 0 })
export const STACK_RATIO = Object.freeze({ w: 0.0561, faceH: 0.0824, edge: 0.0139, leftX: 0.071, rightX: 0.949, topVisibleH: 0.085 })
/** Portrait card: 5.4% of the width, 15.5% of the height (the card keeps its 1.4 ratio, so the smaller of the two wins). */
export const LANE_CARD = Object.freeze({ w: 0.054, h: 0.155 })
/** Cards of a multi-card combo overlap: the next one is shifted by this fraction of the card width (frames at 01:20: about 0.46). */
export const LANE_STEP = 0.46

const CARD_RATIO = 1.4

/**
 * Size of a lane card in px for a viewport: { w, h } of the portrait card. `room` is the vertical space between the top seat's bottom and
 * my hand's top: the top lane and the lane above my hand must both fit in it, so on a short screen the cards shrink to fit.
 */
export function laneCardSize(vpW, vpH, room = Infinity) {
  const w = Math.max(24, Math.floor(Math.min(vpW * LANE_CARD.w * 1.08, (vpH * LANE_CARD.h) / CARD_RATIO, (room - 14) / 2 / CARD_RATIO)))
  return { w, h: Math.round(w * CARD_RATIO) }
}

/** Box (px, centered on `x`,`y`) a lane of `n` cards occupies: rows for top/me, columns of turned cards for the sides. */
export function laneExtent(side, n, card) {
  const k = Math.max(1, n)
  const run = card.w + (k - 1) * Math.round(card.w * LANE_STEP)
  return side === 'left' || side === 'right' ? { w: card.h, h: run } : { w: run, h: card.h }
}

/**
 * Center of a lane in px. The one above my hand is held clear of the top of my cards (`handTop` = y of the hand's top edge), and the
 * top lane clear of the top seat's name and score (`topSeatBottom` = y of their bottom edge): this seat block is taller than the video's.
 */
export function laneCenter(side, vpW, vpH, card, handTop = vpH, topSeatBottom = 0) {
  const c = LANE_CENTER[side]
  const topY = Math.max(LANE_CENTER.top.y * vpH, topSeatBottom + card.h / 2 + 4)
  const y = side === 'bottom' ? Math.min(handTop - card.h / 2 - 4, Math.max(c.y * vpH, topY + card.h + 6))   // below the top lane, above my cards
    : side === 'top' ? topY : c.y * vpH
  return { x: Math.round(c.x * vpW), y: Math.round(y) }
}

/** Opponent stack dimensions in px: width, height of the top card, and the edge each further card adds. */
export function stackSize(vpW, vpH) {
  return { w: Math.max(30, Math.round(vpW * STACK_RATIO.w)), faceH: Math.max(22, Math.round(vpH * STACK_RATIO.faceH)), edge: Math.max(3, Math.round(vpH * STACK_RATIO.edge)) }
}

/** Total length of a stack of `count` cards (down for the sides, across for the top seat). */
export const stackLength = (count, s) => (count > 0 ? s.faceH + (count - 1) * s.edge : 0)

/** Box a stack occupies in px (left/top/width/height), or null for 0 cards. Side stacks are centered on their avatar's y. */
export function stackBox(side, count, vpW, vpH) {
  if (!(count > 0)) return null
  const s = stackSize(vpW, vpH), len = stackLength(count, s)
  if (side === 'top') { const thick = Math.min(s.w, Math.round(vpH * STACK_RATIO.topVisibleH)); return { left: Math.round(vpW * AVATAR_CENTER.top.x - len / 2), top: 0, width: len, height: thick } }
  const cx = (side === 'left' ? STACK_RATIO.leftX : STACK_RATIO.rightX) * vpW
  return { left: Math.round(cx - s.w / 2), top: Math.round(AVATAR_CENTER[side].y * vpH - len / 2), width: s.w, height: len }
}

/** Avatar center in px for a seat (wide layouts only). */
export const avatarCenter = (side, vpW, vpH) => ({ x: Math.round(AVATAR_CENTER[side].x * vpW), y: Math.round(AVATAR_CENTER[side].y * vpH) })

/** Widest name pill (px) a side seat may use so it stays clear of its own stack (outside the avatar) and of its lane (inside). */
export function nameMaxWidth(side, vpW, vpH, avatarSize, laneCard = laneCardSize(vpW, vpH)) {
  const base = Math.round(avatarSize * 1.9)
  if (side === 'top') return base
  const s = stackSize(vpW, vpH), cx = avatarCenter(side, vpW, vpH).x
  const stackEdge = side === 'left' ? STACK_RATIO.leftX * vpW + s.w / 2 : STACK_RATIO.rightX * vpW - s.w / 2
  const laneEdge = LANE_CENTER[side].x * vpW + (side === 'left' ? -1 : 1) * (laneCard.h / 2)      // the lane's edge nearest the avatar
  return Math.max(40, Math.min(base, Math.round(2 * Math.abs(cx - stackEdge) - 8), Math.round(2 * Math.abs(laneEdge - cx) - 6)))
}

/** Do two boxes {left, top, width, height} overlap (touching edges do not count)? */
export const overlaps = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

/** The box of a lane of `n` cards for `side`, in px. */
export function laneBox(side, n, vpW, vpH, handTop = vpH, topSeatBottom = 0, card = laneCardSize(vpW, vpH, handTop - topSeatBottom)) {
  const e = laneExtent(side, n, card), c = laneCenter(side, vpW, vpH, card, handTop, topSeatBottom)
  return { left: Math.round(c.x - e.w / 2), top: Math.round(c.y - e.h / 2), width: e.w, height: e.h }
}
