// Rounding for weights, in kg. See specs/PROGRAM.md.

import type { RoundedPart, Strategy } from './types.ts'

export const STEP = 2.5

// In dropdown order. The default comes first.
export const strategies: Strategy[] = ['smart', 'closest', 'floor', 'ceiling']

export const DEFAULT_STRATEGY: Strategy = 'closest'

const toStep: Record<Exclude<Strategy, 'smart'>, (value: number) => number> = {
  closest: Math.round, // halfway rounds up
  floor: Math.floor,
  ceiling: Math.ceil,
}

// Trims float noise (144.99999999999997 / 2.5) so an exact step never lands on the wrong side.
const trim = (value: number) => Math.round(value * 1e9) / 1e9

/** One set's weight. "smart" only differs from the others across several sets, so here it is one set. */
export function roundWeight(weight: number, strategy: Strategy): number {
  return roundBlock(weight, 1, strategy)[0].weight
}

/**
 * Rounds a block of `sets` equal sets at `weight`.
 * Returns one part, or two for "smart", lightest first.
 */
export function roundBlock(weight: number, sets: number, strategy: Strategy): RoundedPart[] {
  if (strategy === 'smart') return smart(weight, sets)

  const round = toStep[strategy]
  if (!round) throw new Error(`unknown rounding strategy "${strategy}"`)
  return [{ sets, weight: round(trim(weight / STEP)) * STEP }]
}

// Splits the sets between the floor and the ceiling weight so the total work is as close to
// sets * weight as possible. A tie goes to fewer ceiling sets.
function smart(weight: number, sets: number): RoundedPart[] {
  const steps = trim(weight / STEP)
  const floorSteps = Math.floor(steps)
  const fraction = trim(steps - floorSteps)
  if (fraction === 0) return [{ sets, weight: floorSteps * STEP }]

  const ceilingSets = Math.max(0, Math.ceil(trim(sets * fraction) - 0.5))
  return [
    { sets: sets - ceilingSets, weight: floorSteps * STEP },
    { sets: ceilingSets, weight: (floorSteps + 1) * STEP },
  ].filter((part) => part.sets > 0)
}
