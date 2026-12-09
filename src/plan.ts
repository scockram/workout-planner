import { actions } from './actions.ts'
import { roundBlock } from './rounding.ts'
import type { Block, Plan, PlannedBlock, PlannedDay, Program, Results, Strategy } from './types.ts'

// Program -> Plan: transposes day -> week into week -> day and adds weights.
// weight = max * percent / 100, then rounded with `rounding` if one is given. See specs/PROGRAM.md.
// `maxes` maps a line's label to that lift's max. A lift with no max gets no weights.
// `results` holds the reps recorded for AMRAPs. A success runs the block's action, which can change later weights.

/** Where the reps recorded for an AMRAP are kept: the block's place in the program. */
export const resultKey = (week: number, day: number, label: string, index: number) => `${week}.${day}.${label}.${index}`

export function plan(program: Program, maxes: Record<string, number>, rounding?: Strategy, results: Results = {}): Plan {
  const weeks = new Map<number, PlannedDay[]>()
  const maxBonus: Record<string, number> = {} // added to a lift's max by actions so far

  // Lines are planned in training order, so an action only affects what comes after it.
  const entries = program.days.flatMap(({ day, weeks: dayWeeks }) => dayWeeks.map(({ week, lines }) => ({ day, week, lines })))
  entries.sort((a, b) => a.week - b.week || a.day - b.day)

  for (const { day, week, lines } of entries) {
    if (!weeks.has(week)) weeks.set(week, [])
    weeks.get(week)!.push({
      day,
      lines: lines.map(({ label, blocks }) => ({
        label,
        blocks: blocks.flatMap((block, index) => {
          const max = maxes[label]
          const adjusted = typeof max === 'number' ? max + (maxBonus[label] ?? 0) : max
          const planned = withWeight(block, adjusted, rounding)
          if (!block.amrap) return planned

          const key = resultKey(week, day, label, index)
          const reps = results[key]
          if (block.onSuccess && reps !== undefined && reps >= block.reps) {
            actions[block.onSuccess]({ raiseMax: (kg) => (maxBonus[label] = (maxBonus[label] ?? 0) + kg) })
          }
          return planned.map((part) => ({ ...part, key }))
        }),
      })),
    })
  }

  return {
    weeks: [...weeks]
      .sort(([a], [b]) => a - b)
      .map(([week, days]) => ({ week, days: days.sort((a, b) => a.day - b.day) })),
  }
}

// A block becomes one block, or two when "smart" rounding splits its sets between two weights.
function withWeight(block: Block, max: number | undefined, rounding?: Strategy): PlannedBlock[] {
  if (block.percent === undefined || typeof max !== 'number') return [{ ...block }]
  const weight = (max * block.percent) / 100
  const parts = rounding ? roundBlock(weight, block.sets, rounding) : [{ sets: block.sets, weight }]
  return parts.map((part) => ({ ...block, ...part }))
}
