// DSL text -> Program. The grammar and rules live in specs/PROGRAM.md.

import { actionNames, TRIGGERS } from './actions.ts'
import type { Block, Lift, Program, ProgramDay } from './types.ts'

const HEADER = /^day\s+(\d+)\s*:\s*week\s+(.+)$/i
const WEEK_HEADER = /^week\s+(\d[\d\s/-]*)$/i // shorthand for Day 1, no colon
const HINT = /^\(([^()]*)\)\s*:(.*)$/ // "(EMOM): explanation" in the front matter
const MAX_DAYS = 7 // a program fits in a week
const BLOCK = /^(?:(\d+)x)?(\d+)(?:-(\d+))?(?:\(([^()]*)\))?(\+)?(?:\(([^()]*)\))?(?:\s+(\d+(?:\.\d+)?)%)?(?:\s+([\w-]+):([\w-]+))?$/
const NAME = '[a-z]+(?:_[a-z]+)*' // a variable: snake_case, lowercase letters only
const BRACKET_BLOCK = /^(?:(\d+)x)?\[([^\]]*)\](?:\(([^()]*)\))?(?:\s+(\d+(?:\.\d+)?)%)?(?:\s+([\w-]+):([\w-]+))?$/
const ASSIGN = new RegExp(`^(\\d+)\\+\\s*=>\\s*(${NAME})$`) // 11+=>r
const READ = new RegExp(`^(${NAME})(?:\\s*([+-])\\s*(\\d+))?$`) // r, r+2, r-2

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

  const { name, hints, lifts } = parseFrontMatter(front)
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

  const result = toProgram(days)
  const usedNotes = new Set(result.days.flatMap((d) => d.weeks.flatMap((w) => w.lines.flatMap((l) => l.blocks.map((b) => b.note)))))
  for (const [note, { line }] of hints) {
    if (!usedNotes.has(note)) throw new ProgramSyntaxError(line, `hint for "(${note})" matches no note in the program`)
  }
  const hintText = Object.fromEntries([...hints].map(([note, { text }]) => [note, text]))
  return {
    ...(name && { name }),
    ...(hints.size > 0 && { hints: hintText }),
    lifts: lifts.map(({ lift }) => lift),
    ...result,
  }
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
function parseFrontMatter(entries: Entry[]): {
  name?: string
  hints: Map<string, { text: string; line: number }>
  lifts: { lift: Lift; line: number }[]
} {
  const found: { lift: Lift; line: number }[] = []
  const lists = new Map<string, { options: string[]; line: number }>() // lower-cased name -> raw options
  const hints = new Map<string, { text: string; line: number }>()
  let name: { text: string; line: number } | null = null
  for (const { no, text } of entries) {
    const hint = HINT.exec(text)
    if (hint) {
      const note = hint[1].trim()
      const explanation = hint[2].trim()
      if (!note) throw new ProgramSyntaxError(no, 'the note in brackets is empty')
      if (!explanation) throw new ProgramSyntaxError(no, `hint for "(${note})" is empty`)
      const earlier = hints.get(note)
      if (earlier) throw new ProgramSyntaxError(no, `hint for "(${note})" already defined at line ${earlier.line}`)
      hints.set(note, { text: explanation, line: no })
      continue
    }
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
  return { name: name?.text, hints, lifts: found }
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
  const blocks = entry.split(',').map((block) => parseBlock(no, block.trim()))
  // A variable is read only after it is assigned, left to right, and is assigned once.
  const assigned = new Set<string>()
  for (const { assign, reps } of blocks) {
    if (typeof reps === 'object' && !assigned.has(reps.variable)) {
      throw new ProgramSyntaxError(no, `"${reps.variable}" is read before it is assigned, assign it first with a block like "[11+=>${reps.variable}]"`)
    }
    if (assign === undefined) continue
    if (assigned.has(assign)) throw new ProgramSyntaxError(no, `"${assign}" is assigned twice in one line`)
    assigned.add(assign)
  }
  return blocks
}

// "[11+=>r]" and "[r-2]", with the sets before and the note, percent and action after.
function parseBracketBlock(no: number, block: string): Block {
  const match = BRACKET_BLOCK.exec(block)
  if (!match) {
    throw new ProgramSyntaxError(no, `cannot read "${block}" as [sets x] [reps] [(note)] [percent %] [success:action]`)
  }
  const [, setsText, inside, noteText, percentText, trigger, action] = match
  const sets = setsText === undefined ? 1 : Number(setsText)
  if (sets < 1) throw new ProgramSyntaxError(no, `"${block}": sets must be at least 1`)
  const note = noteText?.trim()
  if (note === '') throw new ProgramSyntaxError(no, `"${block}": the note in brackets is empty`)
  const percent = percentText === undefined ? undefined : Number(percentText)

  const result: Block = { sets, reps: 0 }
  const assign = ASSIGN.exec(inside.trim())
  const read = READ.exec(inside.trim())
  if (assign) {
    const target = Number(assign[1])
    if (target < 1) throw new ProgramSyntaxError(no, `"${block}": reps must be at least 1`)
    if (sets > 1) {
      const pct = percentText === undefined ? '' : ` ${percentText}%`
      throw new ProgramSyntaxError(no, `"${block}" is ambiguous, use "${sets - 1}x${target}${pct}, 1x[${target}+=>${assign[2]}]${pct}"`)
    }
    result.reps = target
    result.amrap = true
    result.assign = assign[2]
  } else if (read) {
    result.reps = { variable: read[1], offset: read[2] === undefined ? 0 : Number(`${read[2]}${read[3]}`) }
  } else if (inside.includes('=>')) {
    throw new ProgramSyntaxError(no, `"${block}": the left of "=>" is only a number and "+", like "[11+=>r]", and a variable is lowercase letters and "_"`)
  } else if (/^\d+\+?$/.test(inside.trim())) {
    throw new ProgramSyntaxError(no, `"${block}": brackets are only for variables, write "${inside.trim()}" without them`)
  } else {
    throw new ProgramSyntaxError(no, `"${block}": brackets hold "[11+=>name]" or "[name]", "[name+2]", "[name-2]", where a name is lowercase letters and "_"`)
  }

  if (trigger !== undefined) checkAction(no, block, trigger, action, result.amrap === true)
  if (note !== undefined) result.note = note
  if (percent !== undefined) result.percent = percent
  if (action !== undefined) result.onSuccess = action
  return result
}

function checkAction(no: number, block: string, trigger: string, action: string, amrap: boolean) {
  if (!TRIGGERS.includes(trigger)) {
    throw new ProgramSyntaxError(no, `"${block}": unknown trigger "${trigger}" (use ${TRIGGERS.join(', ')})`)
  }
  if (!actionNames.includes(action)) {
    throw new ProgramSyntaxError(no, `"${block}": unknown action "${action}" (use ${actionNames.join(', ')})`)
  }
  if (!amrap) throw new ProgramSyntaxError(no, `"${block}": ${trigger}:${action} needs an AMRAP block, add "+" after the reps`)
}

function parseBlock(no: number, block: string): Block {
  if (/^(?:\d+x)?\d+\*/.test(block)) {
    throw new ProgramSyntaxError(no, `"${block}": AMRAP is written with "+", like "${block.replace('*', '+')}"`)
  }
  if (/^(?:\d+x)?\[/.test(block)) return parseBracketBlock(no, block)
  const match = BLOCK.exec(block)
  if (!match) {
    throw new ProgramSyntaxError(no, `cannot read "${block}" as [sets x] reps [+] [percent %] [success:action]`)
  }

  const sets = match[1] === undefined ? 1 : Number(match[1])
  const reps = Number(match[2])
  const maxReps = match[3] === undefined ? undefined : Number(match[3])
  if (match[4] !== undefined && match[6] !== undefined) {
    throw new ProgramSyntaxError(no, `"${block}": a block has one note, before or after the "+"`)
  }
  const note = (match[4] ?? match[6])?.trim()
  const amrap = match[5] === '+'
  const percent = match[7] === undefined ? undefined : Number(match[7])

  if (note === '') throw new ProgramSyntaxError(no, `"${block}": the note in brackets is empty`)

  if (sets < 1) throw new ProgramSyntaxError(no, `"${block}": sets must be at least 1`)
  if (reps < 1) throw new ProgramSyntaxError(no, `"${block}": reps must be at least 1`)
  if (maxReps !== undefined) {
    if (maxReps <= reps) throw new ProgramSyntaxError(no, `"${block}": rep range must go up, like "${reps}-${reps + 2}"`)
    if (percent !== undefined) throw new ProgramSyntaxError(no, `"${block}": rep ranges are only for blocks without a percent`)
    if (amrap) throw new ProgramSyntaxError(no, `"${block}": an AMRAP needs one target, not a rep range`)
  }
  if (amrap && sets > 1) {
    const pct = percent === undefined ? '' : ` ${match[7]}%`
    throw new ProgramSyntaxError(
      no,
      `"${block}" is ambiguous, use "${sets - 1}x${reps}${pct}, 1x${reps}+${pct}"`,
    )
  }
  const [, , , , , , , , trigger, action] = match
  if (trigger !== undefined) checkAction(no, block, trigger, action, amrap)

  const result: Block = { sets, reps }
  if (maxReps !== undefined) result.maxReps = maxReps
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
