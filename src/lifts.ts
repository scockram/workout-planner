// A program's front matter lifts: which are shown, and what the user chose for each.
// A choice is { option } (one of the lift's options), { custom } (typed text), or { none } (leave the lift
// out of the plan, only for lifts with no percentages).

import type { Choice, Lift, Plan, Program } from './types.ts'

export const defaultChoice = (lift: Lift): Choice => ({ option: lift.options[0] })

// Keeps a valid saved choice, otherwise falls back to the default.
export function resolveChoice(lift: Lift, choice?: Choice, canBeNone = false): Choice {
  if (canBeNone && choice?.none === true) return { none: true }
  if (typeof choice?.custom === 'string') return { custom: choice.custom }
  if (choice?.option !== undefined && lift.options.includes(choice.option)) return { option: choice.option }
  return defaultChoice(lift)
}

// A blank custom entry falls back to the placeholder label.
export function liftName(lift: Lift, choice?: Choice): string {
  const resolved = resolveChoice(lift, choice)
  return resolved.custom === undefined ? resolved.option ?? lift.label : resolved.custom.trim() || lift.label
}

/** A lift can be left out only if none of its lines has a percentage, since those need its max. */
export const canBeNone = (program: Program, lift: Lift): boolean => !maxLabels(program).has(lift.label)

/** The labels the user chose none for. */
export function noneLabels(program: Program, choices: Record<string, Choice>): Set<string> {
  return new Set(
    program.lifts
      .filter((lift) => resolveChoice(lift, choices[lift.label], canBeNone(program, lift)).none)
      .map((lift) => lift.label),
  )
}

/** The plan without the lines of the given lifts (`id:label`), and without days and weeks that leave empty. */
export function withoutLifts(plan: Plan, hidden: Set<string>, keyOf: (program: string, label: string) => string): Plan {
  const weeks = plan.weeks
    .map((week) => ({
      ...week,
      days: week.days
        .map((day) => ({ ...day, lines: day.lines.filter((line) => !hidden.has(keyOf(line.program, line.label))) }))
        .filter((day) => day.lines.length > 0),
    }))
    .filter((week) => week.days.length > 0)
  return { weeks }
}

export const shownLifts = (program: Program, fullControl: boolean): Lift[] =>
  program.lifts.filter((lift) => fullControl || lift.primary)

/** Placeholder label -> name to display. */
export function displayNames(program: Program, choices: Record<string, Choice>): Map<string, string> {
  return new Map(program.lifts.map((lift) => [lift.label, liftName(lift, choices[lift.label])]))
}

/** Labels with at least one percentage block, in order of appearance. */
export function maxLabels(program: Program): Set<string> {
  const labels = new Set<string>()
  for (const { weeks } of program.days) {
    for (const { lines } of weeks) {
      for (const { label, blocks } of lines) {
        if (blocks.some((block) => block.percent !== undefined)) labels.add(label)
      }
    }
  }
  return labels
}

// What to show per lift: primary lifts (with a dropdown), then undeclared labels that need a max
// (just the max input), then, in full control, the other lifts, marked `extra`.
// `needsMax` is true when the lift has percentages.
export interface LiftRow {
  label: string
  lift?: Lift
  needsMax: boolean
  extra?: true
}

export function liftRows(program: Program, fullControl: boolean): LiftRow[] {
  const needsMax = maxLabels(program)
  const declared = new Set(program.lifts.map((lift) => lift.label))
  const row = (lift: Lift): LiftRow => ({
    label: lift.label,
    lift,
    needsMax: needsMax.has(lift.label),
    ...(!lift.primary && { extra: true }),
  })
  const shown = shownLifts(program, fullControl)
  return [
    ...shown.filter((lift) => lift.primary).map(row),
    ...[...needsMax].filter((label) => !declared.has(label)).map((label) => ({ label, needsMax: true })),
    ...shown.filter((lift) => !lift.primary).map(row),
  ]
}

// Maxes are stored by the chosen lift's name, as the input's text. The plan wants them by label, as numbers.
export function maxesByLabel(
  program: Program,
  names: Map<string, string>,
  maxes: Record<string, string>,
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const label of maxLabels(program)) {
    const text = maxes[names.get(label) ?? label]
    const value = typeof text === 'string' && text.trim() !== '' ? Number(text) : NaN
    if (Number.isFinite(value)) result[label] = value
  }
  return result
}
