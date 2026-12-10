// The Program and Plan shapes. specs/PROGRAM.md is the source of truth.

export type Strategy = 'smart' | 'closest' | 'floor' | 'ceiling'
export type Theme = 'light' | 'dark'

/** Reps worked out from a variable: `[r-2]` is { variable: 'r', offset: -2 }. */
export interface RepsFrom {
  variable: string
  offset: number
}

/** One "sets x reps" entry, as written in the program. */
export interface Block {
  sets: number
  /** For an AMRAP, the target. */
  reps: number | RepsFrom
  /** The top of a rep range: `4x10-12` is reps 10, maxReps 12. Never with a percent or AMRAP. */
  maxReps?: number
  /** Free text shown next to the block, written in brackets after the reps. */
  note?: string
  percent?: number
  amrap?: true
  /** The variable an AMRAP's recorded reps go into: `[11+=>r]`. */
  assign?: string
  /** The name of an action (see actions.ts) to run when the AMRAP succeeds. */
  onSuccess?: string
}

/** A Block in a Plan: weight is set when the block has a percent and the lift has a max. */
export interface PlannedBlock extends Omit<Block, 'reps' | 'assign'> {
  reps: number
  /** Reps worked out from a variable whose AMRAP is not recorded yet, so its target stood in. */
  estimate?: true
  weight?: number
  /** Set on AMRAP blocks and on blocks with no percent: where the user's recorded reps or weight are looked up. */
  key?: string
}

/** Reps the user recorded for AMRAPs, and weights for blocks with no percent, by key. */
export type Results = Record<string, number>

export interface Lift {
  label: string
  options: string[]
  primary?: boolean
}

/** What the user picked for a lift: one of its options, a name typed in, or none (leave the lift out). */
export type Choice =
  | { option: string; custom?: undefined; none?: undefined }
  | { custom: string; option?: undefined; none?: undefined }
  | { none: true; option?: undefined; custom?: undefined }

export interface ProgramLine {
  label: string
  blocks: Block[]
}
export interface ProgramWeek {
  week: number
  lines: ProgramLine[]
}
export interface ProgramDay {
  day: number
  weeks: ProgramWeek[]
}
export interface Program {
  name?: string
  /** Explanations of notes, by note text. */
  hints?: Record<string, string>
  lifts: Lift[]
  days: ProgramDay[]
}

/** A real day's custom exercises as the user typed them, and whether they go in the plan. See Custom exercises. */
export interface CustomDay {
  on: boolean
  text: string
}

/** Program day -> real day (1-7). See Layout in specs/PROGRAM.md. */
export type Layout = Record<number, number>

/** A program chosen by the user, with where its days go in the week. */
export interface SelectedProgram {
  id: string
  program: Program
  layout: Layout
}

export interface PlannedLine {
  /** The id of the program the line comes from. */
  program: string
  /** The day of that program the line comes from. */
  programDay: number
  label: string
  blocks: PlannedBlock[]
}
export interface PlannedDay {
  /** The real day, 1-7. */
  day: number
  lines: PlannedLine[]
}
export interface PlannedWeek {
  week: number
  days: PlannedDay[]
}
export interface Plan {
  weeks: PlannedWeek[]
}

/** A part of a rounded block: how many sets use this weight. */
export interface RoundedPart {
  sets: number
  weight: number
}
