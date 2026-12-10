// Custom exercises: a few plain exercises the user adds to a real day, the same every week.
// See "Custom exercises" in specs/PROGRAM.md.

import { resultKey } from './plan.ts'
import type { Plan, PlannedDay } from './types.ts'

/** The program id custom lines carry in a plan. Program ids are numbers, so it is never one. */
export const CUSTOM = 'custom'

export interface CustomExercise {
  name: string
  sets: number
  reps: number
  /** The top of a rep range, as in a Block. */
  maxReps?: number
}

export interface CustomError {
  /** Counted from 1, blank lines included. */
  line: number
  message: string
}

const FORMAT = 'write it like "Face pull 3x15" or "Curl 3x8-12"'

/** One exercise per line: the name, then `[sets x] reps [- reps]`. Lines with errors are left out. */
export function parseCustom(text: string): { exercises: CustomExercise[]; errors: CustomError[] } {
  const exercises: CustomExercise[] = []
  const errors: CustomError[] = []
  text.split('\n').forEach((raw, i) => {
    const line = i + 1
    if (!raw.trim()) return
    // The shortest name that leaves a scheme, so "Curl 3 x 10" is Curl doing 3x10.
    const scheme = /^(.*?\S)\s+(?:(\d+)\s*x\s*)?(\d+)(?:\s*-\s*(\d+))?$/i.exec(raw.trim())
    if (!scheme) return void errors.push({ line, message: FORMAT })
    const sets = Number(scheme[2] ?? 1)
    const reps = Number(scheme[3])
    const maxReps = scheme[4] === undefined ? undefined : Number(scheme[4])
    if (sets < 1 || reps < 1 || (maxReps !== undefined && maxReps <= reps)) return void errors.push({ line, message: FORMAT })
    const name = scheme[1]
    if (exercises.some((x) => x.name === name)) return void errors.push({ line, message: `"${name}" is already on this day` })
    exercises.push({ name, sets, reps, ...(maxReps !== undefined && { maxReps }) })
  })
  return { exercises, errors }
}

/** Exercises as text that `parseCustom` reads back: one per line, `<name> <sets>x<reps>[-<max>]`. */
export function formatCustom(exercises: CustomExercise[]): string {
  return exercises.map(({ name, sets, reps, maxReps }) => `${name} ${sets}x${reps}${maxReps === undefined ? '' : `-${maxReps}`}`).join('\n')
}

/** Adds each real day's custom exercises to every week of the plan, after the programs' lines. */
export function withCustom(plan: Plan, exercises: Record<number, CustomExercise[]>): Plan {
  const byDay = Object.entries(exercises)
    .map(([day, list]) => [Number(day), list] as const)
    .filter(([, list]) => list.length > 0)
  return {
    weeks: plan.weeks.map((week) => {
      const days: PlannedDay[] = week.days.map((d) => ({ ...d, lines: [...d.lines] }))
      for (const [realDay, list] of byDay) {
        let day = days.find((d) => d.day === realDay)
        if (!day) days.push((day = { day: realDay, lines: [] }))
        day.lines.push(...list.map(({ name, ...block }) => ({ program: CUSTOM, programDay: 0, label: name, blocks: [{ ...block, key: resultKey(week.week, realDay, name, 0) }] })))
      }
      return { ...week, days: days.sort((a, b) => a.day - b.day) }
    }),
  }
}
