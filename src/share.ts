// A setup as a link's query string, and back. See "Sharing a setup" in specs/PROGRAM.md.
// A setup is the selected programs, their layouts and lift choices, and the rounding. Maxes and results stay
// with whoever opens the link.

import { fits, lengthsCombine, programLength } from './layout.ts'
import { canBeNone, resolveChoice } from './lifts.ts'
import { DEFAULT_STRATEGY } from './rounding.ts'
import type { Choice, Layout, Program, Strategy } from './types.ts'

export interface Setup {
  programs: string[]
  layouts: Record<string, Layout>
  choices: Record<string, Record<string, Choice>>
  rounding: Strategy
}

/** Why a link can't be opened: made by another version of the app, or anything else wrong with it. */
export type LinkError = { error: 'version' | 'unreadable' }

const VERSION = '1'
const ROUNDING: Record<Strategy, string> = { smart: 's', closest: 'c', floor: 'f', ceiling: 'u' }
const CUSTOM = '_'
const NONE = '*'
const MAX_OPTIONS = 36 // an option index is one base 36 digit

const LINK = new RegExp(`^(\\d)([${Object.values(ROUNDING).join('')}])?((?:\\.\\d{3}-[1-7]+(?:-[0-9a-z_*]+)?)*)$`)

/** The query string for a setup, without the `?`. Every selected program must be in `programs`. */
export function toLink(setup: Setup, programs: Record<string, Program>): string {
  let s = VERSION + (setup.rounding === DEFAULT_STRATEGY ? '' : ROUNDING[setup.rounding])
  const custom: string[] = []
  for (const id of setup.programs) {
    const program = programs[id]
    const layout = setup.layouts[id]
    s += `.${id}-${program.days.map(({ day }) => layout[day]).join('')}`
    const choices = program.lifts.map((lift) => {
      const choice = resolveChoice(lift, setup.choices[id]?.[lift.label], canBeNone(program, lift))
      if (choice.none) return NONE
      if (choice.custom !== undefined) {
        custom.push(choice.custom)
        return CUSTOM
      }
      const index = lift.options.indexOf(choice.option)
      return index < MAX_OPTIONS ? index.toString(36) : '0'
    })
    const written = choices.join('').replace(/0+$/, '')
    if (written) s += `-${written}`
  }
  const params = new URLSearchParams({ s })
  for (const name of custom) params.append('c', name)
  return params.toString() // leaves . - _ as they are
}

/** The setup in a query string (with or without its `?`), or why it can't be opened. */
export function fromLink(search: string, programs: Record<string, Program>): Setup | LinkError {
  const params = new URLSearchParams(search)
  const s = params.get('s') ?? ''
  if (/^\d/.test(s) && s[0] !== VERSION) return { error: 'version' }
  const match = LINK.exec(s)
  if (!match) return { error: 'unreadable' }

  const rounding = (Object.keys(ROUNDING) as Strategy[]).find((k) => ROUNDING[k] === match[2]) ?? DEFAULT_STRATEGY
  const setup: Setup = { programs: [], layouts: {}, choices: {}, rounding }
  const custom = params.getAll('c')
  const lengths: number[] = []

  for (const part of match[3].split('.').slice(1)) {
    const [id, days, choices = ''] = part.split('-')
    const program = programs[id]
    if (!program || setup.programs.includes(id) || days.length !== program.days.length) return { error: 'unreadable' }
    const layout: Layout = Object.fromEntries(program.days.map(({ day }, i) => [day, Number(days[i])]))
    if (!fits(program, layout)) return { error: 'unreadable' }

    const chosen: Record<string, Choice> = {}
    for (const [i, lift] of program.lifts.entries()) {
      const c = choices[i] ?? '0'
      if (c === CUSTOM) {
        const name = custom.shift()
        if (name === undefined) return { error: 'unreadable' }
        chosen[lift.label] = { custom: name }
      } else {
        chosen[lift.label] = c === NONE && canBeNone(program, lift)
          ? { none: true }
          : resolveChoice(lift, { option: lift.options[parseInt(c, 36)] })
      }
    }
    setup.programs.push(id)
    setup.layouts[id] = layout
    setup.choices[id] = chosen
    lengths.push(programLength(program))
  }
  if (!lengthsCombine(lengths)) return { error: 'unreadable' }
  return setup
}
