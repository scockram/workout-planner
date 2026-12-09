// What a block can do when it succeeds, by name: `1x9+ 80% success:increase-max`. See specs/PROGRAM.md.
// An action acts only through the effects it is given, so the planner decides how they apply.

import { STEP } from './rounding.ts'

export interface Effects {
  /** Raises the lift's max for every later block, by `kg`. */
  raiseMax(kg: number): void
}

export type Action = (effects: Effects) => void

export const actions: Record<string, Action> = {
  'increase-max': ({ raiseMax }) => raiseMax(STEP),
}

export const actionNames = Object.keys(actions)

// The one trigger there is so far.
export const TRIGGERS = ['success']
