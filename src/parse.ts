// DSL text -> Program. The grammar and rules live in specs/PROGRAM.md.

import { actionNames, TRIGGERS } from './actions.ts'
import type { Block, Lift, Program, ProgramDay } from './types.ts'

const HEADER = /^day\s+(\d+)\s*:\s*week\s+(.+)$/i
const WEEK_HEADER = /^week\s+(\d[\d\s/-]*)$/i // shorthand for Day 1, no colon
const MAX_DAYS = 7 // a program fits in a week
const BLOCK = /^(?:(\d+)x)?(\d+)(?:\(([^()]*)\))?(\+)?(?:\s+(\d+(?:\.\d+)?)%)?(?:\s+([\w-]+):([\w-]+))?$/

class ProgramSyntaxError extends Error {
  line: number

  constructor(line: number, message: string) {
    super(`line ${line}: ${message}`)
    this.name = 'ProgramSyntaxError'
    this.line = line
  }
}

export function parse(text: string): Program {
  const stripped = stripComments(text)
  const divider = stripped.findIndex((line) => line.text === '---')
  const front = divider === -1 ? [] : stripped.slice(0, divider)
  const body = divider === -1 ? stripped : stripped.slice(divider + 1)

  const { name, lifts } = parseFrontMatter(front)
  const days: Days = new Map()
  const usedLabels = new Set<string>()
  let section: Section | null = null
  let shorthand: number | null = null // line of the first "Week …" header
  const firstHeader = new Map<number, number>() // day -> line of its first header

  for (const { no, text: content } of joinContinuations(body)) {
    const short = WEEK_HEADER.exec(content)
    if (short) {
      shorthand ??= no
      section = { day: 1, weeks: parseWeekList(no, short[1]) }
      if (!firstHeader.has(1)) firstHeader.set(1, no)
      continue
    }
    if (/^day\b/i.test(content)) {
      section = parseHeader(no, content)
      if (!firstHeader.has(section.day)) firstHeader.set(section.day, no)
      continue
    }
    if (!section) {
      throw new ProgramSyntaxError(no, `expected a "Day <n>: Week <weeks>" header before "${content}"`)
    }
    usedLabels.add(addLine(days, section, no, content))
  }

  if (shorthand !== null) {
    const other = [...days.keys()].find((day) => day !== 1)
    if (other !== undefined) {
      throw new ProgramSyntaxError(shorthand, `"Week" without a day means Day 1, but the program also has Day ${other}`)
    }
  }

  const dayNumbers = [...days.keys()].sort((a, b) => a - b)
  if (dayNumbers.length > MAX_DAYS) {
    const eighth = dayNumbers[MAX_DAYS]
    throw new ProgramSyntaxError(firstHeader.get(eighth)!, `Day ${eighth} is one too many: a program has at most ${MAX_DAYS} days, to fit in a week`)
  }

  for (const { lift, line } of lifts) {
    if (!usedLabels.has(lift.label)) {
      throw new ProgramSyntaxError(line, `front matter lift "${lift.label}" matches no line in the program`)
    }
  }

  return { ...(name && { name }), lifts: lifts.map(({ lift }) => lift), ...toProgram(days) }
}

interface Entry {
  no: number
  text: string
}
type Section = { day: number; weeks: number[] }
type Days = Map<number, Map<number, Map<string, { line: number; blocks: Block[] }>>> // day -> week -> label

// Drops comments and blank lines. Each line keeps its number in the file.
function stripComments(text: string): Entry[] {
  return text
    .split(/\r?\n/)
    .map((line, i) => ({ no: i + 1, text: line.replace(/#.*$/, '').trim() }))
    .filter((line) => line.text !== '')
}

// Joins lines that end in "/". Each logical line keeps the number of the line it started on.
function joinContinuations(raw: Entry[]): Entry[] {
  const joined: Entry[] = []
  for (let i = 0; i < raw.length; i++) {
    let { no, text: content } = raw[i]
    while (content.endsWith('/')) {
      const next = raw[++i]
      if (!next) throw new ProgramSyntaxError(no, 'line ends with "/" but nothing continues it')
      content = `${content} ${next.text}`
    }
    joined.push({ no, text: content })
  }
  return joined
}

// "Name: Text", "Label[*]: Option, Option" and "List[]: Option, Option" lines -> { name, lifts: [{ lift, line }] }
// A list ("Lifts[]") is never returned: references to it are expanded in place.
function parseFrontMatter(entries: Entry[]): { name?: string; lifts: { lift: Lift; line: number }[] } {
  const found: { lift: Lift; line: number }[] = []
  const lists = new Map<string, { options: string[]; line: number }>() // lower-cased name -> raw options
  let name: { text: string; line: number } | null = null
  for (const { no, text } of entries) {
    const colon = text.indexOf(':')
    const rawLabel = colon === -1 ? '' : text.slice(0, colon).trim()
    const primary = rawLabel.endsWith('*')
    const label = primary ? rawLabel.slice(0, -1).trim() : rawLabel

    if (label.toLowerCase() === 'name') {
      if (primary) throw new ProgramSyntaxError(no, `"${label}" is reserved for the program name and cannot be a lift`)
      if (name) throw new ProgramSyntaxError(no, `program name already given at line ${name.line}`)
      const value = text.slice(colon + 1).trim()
      if (!value) throw new ProgramSyntaxError(no, 'program name is empty')
      name = { text: value, line: no }
      continue
    }

    if (!label) {
      throw new ProgramSyntaxError(no, `expected "<label>[*]: <option>, …", got "${text}" (missing label)`)
    }
    const options = parseOptions(no, label, text.slice(colon + 1))

    if (label.endsWith('[]')) {
      const listName = label.slice(0, -2).trim()
      if (primary || listName.endsWith('*')) throw new ProgramSyntaxError(no, `list "${label}" cannot be primary, lists are never shown`)
      if (!listName) throw new ProgramSyntaxError(no, 'a list needs a name before "[]"')
      const earlier = lists.get(listName.toLowerCase())
      if (earlier) throw new ProgramSyntaxError(no, `list "${listName}[]" already defined at line ${earlier.line}`)
      lists.set(listName.toLowerCase(), { options, line: no })
      continue
    }

    const earlier = found.find((f) => f.lift.label === label)
    if (earlier) {
      throw new ProgramSyntaxError(no, `lift "${label}" already defined at line ${earlier.line}`)
    }
    const lift: Lift = { label, options }
    if (primary) lift.primary = true
    found.push({ lift, line: no })
  }

  for (const { lift, line } of found) {
    lift.options = expandOptions(line, lift.options, lists, [])
    if (lift.options.length === 0) {
      throw new ProgramSyntaxError(line, `"${lift.label}" needs at least one option`)
    }
  }
  for (const [listName, { options, line }] of lists) {
    if (expandOptions(line, options, lists, [listName]).length === 0) {
      throw new ProgramSyntaxError(line, `list "${listName}[]" needs at least one option`)
    }
  }
  return { name: name?.text, lifts: found }
}

// "A, B, Lifts[]" -> ["A", "B", "Lifts[]"]. References stay as written until expandOptions.
function parseOptions(no: number, label: string, text: string): string[] {
  return text.split(',').map((part) => {
    const option = part.trim()
    if (option === '*custom') {
      throw new ProgramSyntaxError(no, '"*custom" is gone: every lift lets the user type their own name')
    }
    if (option.startsWith('*')) throw new ProgramSyntaxError(no, `unknown special word "${option}"`)
    if (option === '') throw new ProgramSyntaxError(no, `"${label}" has an empty option`)
    return option
  })
}

// Replaces each "Name[]" with that list's options, in place. `path` is the lists being expanded, to catch cycles.
function expandOptions(
  no: number,
  options: string[],
  lists: Map<string, { options: string[]; line: number }>,
  path: string[],
): string[] {
  return options.flatMap((option) => {
    if (!option.endsWith('[]')) return [option]
    const key = option.slice(0, -2).trim().toLowerCase()
    const list = lists.get(key)
    if (!list) throw new ProgramSyntaxError(no, `list "${option}" is not defined in the front matter`)
    if (path.includes(key)) {
      throw new ProgramSyntaxError(no, `list "${option}" refers to itself (${[...path, key].map((k) => `${k}[]`).join(' -> ')})`)
    }
    return expandOptions(list.line, list.options, lists, [...path, key])
  })
}

function parseHeader(no: number, content: string): Section {
  const match = HEADER.exec(content)
  if (!match) {
    throw new ProgramSyntaxError(no, `expected "Day <n>: Week <weeks>", got "${content}" (Day must be a number)`)
  }
  return { day: Number(match[1]), weeks: parseWeekList(no, match[2]) }
}

function parseWeekList(no: number, list: string): number[] {
  const weeks: number[] = []
  for (const part of list.split('/')) {
    const item = part.trim()
    const range = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(item)
    if (!range) throw new ProgramSyntaxError(no, `bad week list "${list}"`)
    const from = Number(range[1])
    const to = range[2] === undefined ? from : Number(range[2])
    if (from > to) throw new ProgramSyntaxError(no, `week range "${item}" goes backwards`)
    for (let week = from; week <= to; week++) {
      if (weeks.includes(week)) throw new ProgramSyntaxError(no, `week ${week} is listed twice`)
      weeks.push(week)
    }
  }
  return weeks
}

function addLine(days: Days, section: Section, no: number, content: string): string {
  const colon = content.indexOf(':')
  const label = colon === -1 ? '' : content.slice(0, colon).trim()
  if (!label) throw new ProgramSyntaxError(no, `expected "<label>: <sets>", got "${content}" (missing label)`)

  const entries = content
    .slice(colon + 1)
    .split('/')
    .map((entry) => parseEntry(no, entry))

  const { day, weeks } = section
  if (entries.length !== 1 && entries.length !== weeks.length) {
    throw new ProgramSyntaxError(
      no,
      `Day ${day} "${label}" has ${entries.length} entries, expected 1 or ${weeks.length}`,
    )
  }

  const dayWeeks = days.get(day) ?? new Map()
  days.set(day, dayWeeks)
  weeks.forEach((week, i) => {
    const lines = dayWeeks.get(week) ?? new Map()
    dayWeeks.set(week, lines)
    if (lines.has(label)) {
      throw new ProgramSyntaxError(
        no,
        `Day ${day} week ${week} "${label}" already defined at line ${lines.get(label)!.line}`,
      )
    }
    const entry = entries.length === 1 ? entries[0] : entries[i]
    lines.set(label, { line: no, blocks: entry!.map((block) => ({ ...block })) })
  })
  return label
}

function parseEntry(no: number, entry: string): Block[] {
  return entry.split(',').map((block) => parseBlock(no, block.trim()))
}

function parseBlock(no: number, block: string): Block {
  if (/^(?:\d+x)?\d+\s*-\s*\d+/.test(block)) {
    throw new ProgramSyntaxError(no, `"${block}": rep ranges are not supported, write one number`)
  }
  if (/^(?:\d+x)?\d+\*/.test(block)) {
    throw new ProgramSyntaxError(no, `"${block}": AMRAP is written with "+", like "${block.replace('*', '+')}"`)
  }
  const match = BLOCK.exec(block)
  if (!match) {
    throw new ProgramSyntaxError(no, `cannot read "${block}" as [sets x] reps [+] [percent %] [success:action]`)
  }

  const sets = match[1] === undefined ? 1 : Number(match[1])
  const reps = Number(match[2])
  const note = match[3]?.trim()
  const amrap = match[4] === '+'
  const percent = match[5] === undefined ? undefined : Number(match[5])

  if (note === '') throw new ProgramSyntaxError(no, `"${block}": the note in brackets is empty`)

  if (sets < 1) throw new ProgramSyntaxError(no, `"${block}": sets must be at least 1`)
  if (reps < 1) throw new ProgramSyntaxError(no, `"${block}": reps must be at least 1`)
  if (amrap && sets > 1) {
    const pct = percent === undefined ? '' : ` ${match[5]}%`
    throw new ProgramSyntaxError(
      no,
      `"${block}" is ambiguous, use "${sets - 1}x${reps}${pct}, 1x${reps}+${pct}"`,
    )
  }
  const [, , , , , , trigger, action] = match
  if (trigger !== undefined) {
    if (!TRIGGERS.includes(trigger)) {
      throw new ProgramSyntaxError(no, `"${block}": unknown trigger "${trigger}" (use ${TRIGGERS.join(', ')})`)
    }
    if (!actionNames.includes(action)) {
      throw new ProgramSyntaxError(no, `"${block}": unknown action "${action}" (use ${actionNames.join(', ')})`)
    }
    if (!amrap) throw new ProgramSyntaxError(no, `"${block}": ${trigger}:${action} needs an AMRAP block, add "+" after the reps`)
  }

  const result: Block = { sets, reps }
  if (note !== undefined) result.note = note
  if (percent !== undefined) result.percent = percent
  if (amrap) result.amrap = true
  if (action !== undefined) result.onSuccess = action
  return result
}

const byNumber = ([a]: [number, unknown], [b]: [number, unknown]) => a - b

function toProgram(days: Days): { days: ProgramDay[] } {
  return {
    days: [...days].sort(byNumber).map(([day, weeks]) => ({
      day,
      weeks: [...weeks].sort(byNumber).map(([week, lines]) => ({
        week,
        lines: [...lines].map(([label, { blocks }]) => ({ label, blocks })),
      })),
    })),
  }
}
