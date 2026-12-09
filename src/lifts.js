// A program's front matter lifts: which are shown, and what the user chose for each.
// A choice is { option } (one of the lift's options) or { custom } (typed text).

export const defaultChoice = (lift) => ({ option: lift.options[0] })

// Keeps a valid saved choice, otherwise falls back to the default.
export function resolveChoice(lift, choice) {
  if (lift.custom && typeof choice?.custom === 'string') return { custom: choice.custom }
  if (lift.options.includes(choice?.option)) return { option: choice.option }
  return defaultChoice(lift)
}

// A blank custom entry falls back to the placeholder label.
export function liftName(lift, choice) {
  const resolved = resolveChoice(lift, choice)
  return resolved.custom === undefined ? resolved.option : resolved.custom.trim() || lift.label
}

export const shownLifts = (program, fullControl) =>
  program.lifts.filter((lift) => fullControl || lift.primary)

/** @returns {Map<string, string>} placeholder label -> name to display */
export function displayNames(program, choices) {
  return new Map(program.lifts.map((lift) => [lift.label, liftName(lift, choices[lift.label])]))
}

/** @returns {Set<string>} labels with at least one percentage block, in order of appearance */
export function maxLabels(program) {
  const labels = new Set()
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
export function liftRows(program, fullControl) {
  const needsMax = maxLabels(program)
  const declared = new Set(program.lifts.map((lift) => lift.label))
  const row = (lift) => ({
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
export function maxesByLabel(program, names, maxes) {
  const result = {}
  for (const label of maxLabels(program)) {
    const text = maxes[names.get(label) ?? label]
    const value = typeof text === 'string' && text.trim() !== '' ? Number(text) : NaN
    if (Number.isFinite(value)) result[label] = value
  }
  return result
}
