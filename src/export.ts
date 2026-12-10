// The plan with what the user recorded, as a Markdown table. See "Exporting a block" in specs/PROGRAM.md.

import { liftKey } from './plan.ts'
import { repRuns, setReps } from './sets.ts'
import type { PlannedBlock, PlannedWeek, Results } from './types.ts'

/** A block as text: `5x5`, `4x10-12`, `1x9+`, `3x9?`. */
export const scheme = ({ sets, reps, maxReps, amrap, estimate }: PlannedBlock) =>
  `${sets}x${reps}${estimate ? '?' : ''}${maxReps === undefined ? '' : `-${maxReps}`}${amrap ? '+' : ''}`

const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ')

/**
 * One row per planned block: week, day (as the plan numbers it), exercise, the block, its weight, and what was
 * done. The weight is the planned one, or for a block with no percent the weight the user recorded. `done` is
 * the reps recorded for an AMRAP. Blanks where nothing was recorded. The initial maxes, by lift name as the user
 * typed them, come first as their own small table.
 */
export function blockTable(
  weeks: PlannedWeek[],
  names: Map<string, string>,
  dayNumbers: Map<number, number>,
  results: Record<string, Results>,
  maxes: [name: string, max: string][] = [],
): string {
  const start = maxes.length === 0 ? [] : [
    '| Lift | Initial max |',
    '| --- | --- |',
    ...maxes.map(([name, max]) => `| ${cell(name)} | ${Number.isFinite(Number(max.trim() || NaN)) ? `${max.trim()}kg` : ''} |`),
    '',
  ]
  const rows = ['| Week | Day | Exercise | Block | Weight | Done |', '| --- | --- | --- | --- | --- | --- |']
  for (const { week, days } of weeks) {
    for (const { day, lines } of days) {
      for (const { program, label, blocks } of lines) {
        const exercise = names.get(liftKey(program, label)) ?? label
        for (const block of blocks) {
          const recorded = block.key === undefined ? undefined : results[program]?.[block.key]
          const weight = block.amrap || block.percent !== undefined ? block.weight : recorded
          const done = block.amrap
            ? recorded === undefined ? '' : `${recorded}`
            : repRuns(setReps(block, results[program])).map((run) => `${run.sets}x${run.reps}`).join(' ')
          const text = scheme(block) + (block.note === undefined ? '' : ` (${block.note})`)
          rows.push(`| ${week} | ${dayNumbers.get(day)} | ${cell(exercise)} | ${cell(text)} | ${weight === undefined ? '' : `${weight}kg`} | ${done} |`)
        }
      }
    }
  }
  return [...start, ...rows].join('\n') + '\n'
}
