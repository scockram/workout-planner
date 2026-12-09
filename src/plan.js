import { roundBlock } from './rounding.js'

// Program -> Plan: transposes day -> week into week -> day and adds weights.
// weight = max * percent / 100, then rounded with `rounding` if one is given. See specs/PROGRAM.md.
// `maxes` maps a line's label to that lift's max. A lift with no max gets no weights.

export function plan(program, maxes, rounding) {
  const weeks = new Map() // week -> PlannedDay[]

  for (const { day, weeks: dayWeeks } of program.days) {
    for (const { week, lines } of dayWeeks) {
      if (!weeks.has(week)) weeks.set(week, [])
      weeks.get(week).push({
        day,
        lines: lines.map(({ label, blocks }) => ({
          label,
          blocks: blocks.flatMap((block) => withWeight(block, maxes[label], rounding)),
        })),
      })
    }
  }

  return {
    weeks: [...weeks]
      .sort(([a], [b]) => a - b)
      .map(([week, days]) => ({ week, days: days.sort((a, b) => a.day - b.day) })),
  }
}

// A block becomes one block, or two when "smart" rounding splits its sets between two weights.
function withWeight(block, max, rounding) {
  if (block.percent === undefined || typeof max !== 'number') return [{ ...block }]
  const weight = (max * block.percent) / 100
  const parts = rounding ? roundBlock(weight, block.sets, rounding) : [{ sets: block.sets, weight }]
  return parts.map((part) => ({ ...block, ...part }))
}
