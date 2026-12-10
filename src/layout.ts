// Where each program day goes in the week. See "Layout" in specs/PROGRAM.md.
// A layout maps a program's day numbers to real days, 1 to 7.

import type { Layout, Program } from './types.ts'

export const REAL_DAYS = 7

/** A program's highest week number. */
export const programLength = (program: Program): number =>
  Math.max(0, ...program.days.flatMap(({ weeks }) => weeks.map(({ week }) => week)))

/** Whether programs of these lengths can be combined: all the same, except that 1-week programs go with any. */
export const lengthsCombine = (lengths: number[]): boolean => new Set(lengths.filter((n) => n !== 1)).size <= 1

/** The nth day of the program (by position, not number) on real day n. */
export const compactLayout = (program: Program): Layout =>
  Object.fromEntries(program.days.map(({ day }, i) => [day, Math.min(i + 1, REAL_DAYS)]))

const isRealDay = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= REAL_DAYS

/** Whether the layout places every day of the program, and nothing else, on a real day. */
export function fits(program: Program, layout: Layout): boolean {
  const days = program.days.map(({ day }) => String(day))
  const placed = Object.keys(layout)
  return placed.length === days.length && days.every((day) => isRealDay(layout[Number(day)]))
}

/** The saved layout if it fits the program, otherwise the compact one. */
export const resolveLayout = (program: Program, saved?: Layout): Layout =>
  saved && fits(program, saved) ? { ...saved } : compactLayout(program)
