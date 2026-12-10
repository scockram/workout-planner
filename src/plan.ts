import { actions } from './actions.ts'
import { fits, lengthsCombine, programLength } from './layout.ts'
import { roundBlock } from './rounding.ts'
import type { Plan, PlannedBlock, PlannedLine, PlannedWeek, ProgramLine, Results, SelectedProgram, Strategy } from './types.ts'

// Selected programs -> Plan: lays each program's days on real days, transposes day -> week into
// week -> real day, and adds weights. See "Combining programs" and "Plan model" in specs/PROGRAM.md.
// weight = max * percent / 100, then rounded with `rounding` if one is given.
// `maxes` maps a lift (liftKey) to its max. A lift with no max gets no weights.
// `results` holds the reps recorded for AMRAPs, by program id. A success runs the block's action, which can
// change later weights of that lift.

/** Where the reps recorded for an AMRAP are kept within its program: the block's place in the program. */
export const resultKey = (week: number, day: number, label: string, index: number) => `${week}.${day}.${label}.${index}`

/** A lift belongs to its program: `id:label`. */
export const liftKey = (id: string, label: string) => `${id}:${label}`

export function plan(
  selected: SelectedProgram[],
  maxes: Record<string, number>,
  rounding?: Strategy,
  results: Record<string, Results> = {},
): Plan {
  const lengths = selected.map(({ program }) => programLength(program))
  if (!lengthsCombine(lengths)) throw new Error(`programs of different lengths cannot be combined (${[...new Set(lengths)].join(', ')} weeks)`)
  const total = Math.max(0, ...lengths)
  for (const { id, program, layout } of selected) {
    if (!fits(program, layout)) throw new Error(`the layout for ${id} must put every day on a real day from 1 to 7`)
  }

  // Lines are planned in training order, so an action only affects what comes after it.
  const entries = selected.flatMap(({ id, program, layout }, order) =>
    program.days.flatMap(({ day, weeks }) =>
      // A 1-week program is the same every week of the plan.
      weeks.flatMap(({ week, lines }) =>
        (programLength(program) === 1 ? Array.from({ length: total }, (_, i) => i + 1) : [week]).map((week) => ({
          id, order, programDay: day, realDay: layout[day], week, lines,
        })),
      ),
    ),
  )
  entries.sort((a, b) => a.week - b.week || a.realDay - b.realDay || a.order - b.order || a.programDay - b.programDay)

  const maxBonus: Record<string, number> = {} // added to a lift's max by actions so far
  const weeks: PlannedWeek[] = []
  for (const { id, programDay, realDay, week, lines } of entries) {
    let plannedWeek = weeks.at(-1)
    if (plannedWeek?.week !== week) weeks.push((plannedWeek = { week, days: [] }))
    let plannedDay = plannedWeek.days.at(-1)
    if (plannedDay?.day !== realDay) plannedWeek.days.push((plannedDay = { day: realDay, lines: [] }))

    const planLine = ({ label, blocks }: ProgramLine): PlannedLine => {
      const lift = liftKey(id, label)
      // Variables live for this line only: the reps recorded for an AMRAP, and its target as the stand-in until then.
      const variables = new Map<string, { value: number; recorded: boolean }>()
      return {
        program: id,
        programDay,
        label,
        blocks: blocks.flatMap((block, index) => {
          const max = maxes[lift]
          const adjusted = typeof max === 'number' ? max + (maxBonus[lift] ?? 0) : max
          const { assign, reps: scheme, ...rest } = block
          let reps: number
          let estimate = false
          if (typeof scheme === 'number') reps = scheme
          else {
            // The parser guarantees the variable was assigned earlier in this line.
            const from = variables.get(scheme.variable)!
            reps = Math.max(1, from.value + scheme.offset)
            estimate = !from.recorded
          }
          const planned = withWeight({ ...rest, reps, ...(estimate && { estimate: true as const }) }, adjusted, rounding)
          // A block with no percent has no weight to work out: it carries a key so the user can record the weight used.
          if (!block.amrap) return block.percent === undefined ? planned.map((part) => ({ ...part, key: resultKey(week, programDay, label, index) })) : planned

          const key = resultKey(week, programDay, label, index)
          const done = results[id]?.[key]
          if (assign !== undefined) variables.set(assign, { value: done ?? reps, recorded: done !== undefined })
          if (block.onSuccess && done !== undefined && done >= reps) {
            actions[block.onSuccess]({ raiseMax: (kg) => (maxBonus[lift] = (maxBonus[lift] ?? 0) + kg) })
          }
          return planned.map((part) => ({ ...part, key }))
        }),
      }
    }
    plannedDay.lines.push(...lines.map(planLine))
  }
  return { weeks }
}

// A block becomes one block, or two when "smart" rounding splits its sets between two weights.
function withWeight(block: Omit<PlannedBlock, 'weight' | 'key'>, max: number | undefined, rounding?: Strategy): PlannedBlock[] {
  if (block.percent === undefined || typeof max !== 'number') return [{ ...block }]
  const weight = (max * block.percent) / 100
  const parts = rounding ? roundBlock(weight, block.sets, rounding) : [{ sets: block.sets, weight }]
  return parts.map((part) => ({ ...block, ...part }))
}
