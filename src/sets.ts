// Reps recorded for the sets of a block with no percent. See "Workout mode" in specs/PROGRAM.md.

import type { PlannedBlock, Results } from './types.ts'

/** Where the reps of one set of a block (counted from 0) are kept, next to the block's own key. */
export const setKey = (key: string, set: number) => `${key}#${set}`

/** The reps recorded for a block's sets, in set order. Sets with nothing recorded are left out. */
export function setReps(block: PlannedBlock, results: Results | undefined): number[] {
  if (block.key === undefined || !results) return []
  const reps: number[] = []
  for (let set = 0; set < block.sets; set++) {
    const done = results[setKey(block.key, set)]
    if (done !== undefined) reps.push(done)
  }
  return reps
}

/** Runs of equal reps joined: 12, 12, 10 is two sets of 12, then one of 10. */
export function repRuns(reps: number[]): { sets: number; reps: number }[] {
  const runs: { sets: number; reps: number }[] = []
  for (const rep of reps) {
    const last = runs.at(-1)
    if (last?.reps === rep) last.sets++
    else runs.push({ sets: 1, reps: rep })
  }
  return runs
}
