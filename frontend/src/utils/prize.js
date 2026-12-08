// Prize label per set rank, as shown next to a player on the scoreboards: 1st +5k, 2nd +3k, 3rd -3k, 4th -5k.
// (The Result page keeps its own copy of this list; tests/game-phase fails when the two differ. The real wallet is a later roadmap item.)

export const PRIZE_LABELS = Object.freeze(['+5k', '+3k', '-3k', '-5k'])

/** Label for a 1-based rank; '' for a rank outside 1..4 or not a whole number. */
export function prizeLabel(rank) {
  return Number.isInteger(rank) && rank >= 1 && rank <= PRIZE_LABELS.length ? PRIZE_LABELS[rank - 1] : ''
}

/** 'gain' for a + label, 'loss' for a - label, null for no label: lets the UI colour it without parsing text. */
export function prizeTone(label) {
  if (typeof label !== 'string') return null
  return label.startsWith('+') ? 'gain' : label.startsWith('-') ? 'loss' : null
}
