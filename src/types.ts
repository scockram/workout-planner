// The Program and Plan shapes. specs/PROGRAM.md is the source of truth.

export type Strategy = 'smart' | 'closest' | 'floor' | 'ceiling'
export type Theme = 'light' | 'dark'

/** One "sets x reps" entry, as written in the program. */
export interface Block {
  sets: number
  reps: number
  /** Free text shown next to the block, written in brackets after the reps. */
  note?: string
  percent?: number
  amrap?: true
  /** The name of an action (see actions.ts) to run when the AMRAP succeeds. */
  onSuccess?: string
}

/** A Block in a Plan: weight is set when the block has a percent and the lift has a max. */
export interface PlannedBlock extends Block {
  weight?: number
  /** Set on AMRAP blocks: where the user's recorded reps are looked up. */
  key?: string
}

/** Reps the user recorded for AMRAPs, by key. */
export type Results = Record<string, number>

export interface Lift {
  label: string
  options: string[]
  primary?: boolean
}

export type Choice = { option: string; custom?: undefined } | { custom: string; option?: undefined }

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
  lifts: Lift[]
  days: ProgramDay[]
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
