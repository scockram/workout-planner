// The Program and Plan shapes. specs/PROGRAM.md is the source of truth.

export type Strategy = 'smart' | 'closest' | 'floor' | 'ceiling'
export type Theme = 'light' | 'dark'

/** One "sets x reps" entry, as written in the program. */
export interface Block {
  sets: number
  reps: number
  percent?: number
  amrap?: true
}

/** A Block in a Plan: weight is set when the block has a percent and the lift has a max. */
export interface PlannedBlock extends Block {
  weight?: number
}

export interface Lift {
  label: string
  options: string[]
  custom?: boolean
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

export interface PlannedLine {
  label: string
  blocks: PlannedBlock[]
}
export interface PlannedDay {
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
