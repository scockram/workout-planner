// DSL text -> Program. The grammar and rules live in specs/PROGRAM.md.

const HEADER = /^day\s+(\d+)\s*:\s*week\s+(.+)$/i
const BLOCK = /^(?:(\d+)x)?(\d+)(\*)?(?:\s+(\d+(?:\.\d+)?)%)?$/

class ProgramSyntaxError extends Error {
  constructor(line, message) {
    super(`line ${line}: ${message}`)
    this.name = 'ProgramSyntaxError'
    this.line = line
  }
}

/** @returns {{ name?: string, lifts: object[], days: object[] }} */
export function parse(text) {
  const stripped = stripComments(text)
  const divider = stripped.findIndex((line) => line.text === '---')
  const front = divider === -1 ? [] : stripped.slice(0, divider)
  const body = divider === -1 ? stripped : stripped.slice(divider + 1)

  const { name, lifts } = parseFrontMatter(front)
  const days = new Map() // day -> week -> label -> { line, blocks }
  const usedLabels = new Set()
  let section = null // { day, weeks }

  for (const { no, text: content } of joinContinuations(body)) {
    if (/^day\b/i.test(content)) {
      section = parseHeader(no, content)
      continue
    }
    if (!section) {
      throw new ProgramSyntaxError(no, `expected a "Day <n>: Week <weeks>" header before "${content}"`)
    }
    usedLabels.add(addLine(days, section, no, content))
  }

  for (const { lift, line } of lifts) {
    if (!usedLabels.has(lift.label)) {
      throw new ProgramSyntaxError(line, `front matter lift "${lift.label}" matches no line in the program`)
    }
  }

  return { ...(name && { name }), lifts: lifts.map(({ lift }) => lift), ...toProgram(days) }
}

// Drops comments and blank lines. Each line keeps its number in the file.
function stripComments(text) {
  return text
    .split(/\r?\n/)
    .map((line, i) => ({ no: i + 1, text: line.replace(/#.*$/, '').trim() }))
    .filter((line) => line.text !== '')
}

// Joins lines that end in "/". Each logical line keeps the number of the line it started on.
function joinContinuations(raw) {
  const joined = []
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

// "Name: Text" and "Label[*]: Option, Option, *custom" lines -> { name, lifts: [{ lift, line }] }
function parseFrontMatter(entries) {
  const found = []
  let name = null // { text, line }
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
    const earlier = found.find((f) => f.lift.label === label)
    if (earlier) {
      throw new ProgramSyntaxError(no, `lift "${label}" already defined at line ${earlier.line}`)
    }

    const lift = { label, options: [] }
    for (const part of text.slice(colon + 1).split(',')) {
      const option = part.trim()
      if (option === '*custom') lift.custom = true
      else if (option.startsWith('*')) {
        throw new ProgramSyntaxError(no, `unknown special word "${option}" (only "*custom" exists)`)
      } else if (option === '') {
        throw new ProgramSyntaxError(no, `"${label}" has an empty option`)
      } else lift.options.push(option)
    }
    if (lift.options.length === 0) {
      throw new ProgramSyntaxError(no, `"${label}" needs at least one option besides *custom`)
    }
    if (primary) lift.primary = true
    found.push({ lift, line: no })
  }
  return { name: name?.text, lifts: found }
}

function parseHeader(no, content) {
  const match = HEADER.exec(content)
  if (!match) {
    throw new ProgramSyntaxError(no, `expected "Day <n>: Week <weeks>", got "${content}" (Day must be a number)`)
  }
  return { day: Number(match[1]), weeks: parseWeekList(no, match[2]) }
}

function parseWeekList(no, list) {
  const weeks = []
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

function addLine(days, section, no, content) {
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

  if (!days.has(day)) days.set(day, new Map())
  const dayWeeks = days.get(day)
  weeks.forEach((week, i) => {
    if (!dayWeeks.has(week)) dayWeeks.set(week, new Map())
    const lines = dayWeeks.get(week)
    if (lines.has(label)) {
      throw new ProgramSyntaxError(
        no,
        `Day ${day} week ${week} "${label}" already defined at line ${lines.get(label).line}`,
      )
    }
    const entry = entries.length === 1 ? entries[0] : entries[i]
    lines.set(label, { line: no, blocks: entry.map((block) => ({ ...block })) })
  })
  return label
}

function parseEntry(no, entry) {
  return entry.split(',').map((block) => parseBlock(no, block.trim()))
}

function parseBlock(no, block) {
  if (/^(?:\d+x)?\d+\s*-\s*\d+/.test(block)) {
    throw new ProgramSyntaxError(no, `"${block}": rep ranges are not supported, write one number`)
  }
  const match = BLOCK.exec(block)
  if (!match) throw new ProgramSyntaxError(no, `cannot read "${block}" as [sets x] reps [*] [percent %]`)

  const sets = match[1] === undefined ? 1 : Number(match[1])
  const reps = Number(match[2])
  const amrap = match[3] === '*'
  const percent = match[4] === undefined ? undefined : Number(match[4])

  if (sets < 1) throw new ProgramSyntaxError(no, `"${block}": sets must be at least 1`)
  if (reps < 1) throw new ProgramSyntaxError(no, `"${block}": reps must be at least 1`)
  if (amrap && sets > 1) {
    const pct = percent === undefined ? '' : ` ${match[4]}%`
    throw new ProgramSyntaxError(
      no,
      `"${block}" is ambiguous, use "${sets - 1}x${reps}${pct}, 1x${reps}*${pct}"`,
    )
  }

  const result = { sets, reps }
  if (percent !== undefined) result.percent = percent
  if (amrap) result.amrap = true
  return result
}

const byNumber = ([a], [b]) => a - b

function toProgram(days) {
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
