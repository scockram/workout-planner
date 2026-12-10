import { programs } from './programs/index.ts'
import { parse } from './parse.ts'
import { liftKey, plan } from './plan.ts'
import { compactLayout, lengthsCombine, programLength, resolveLayout } from './layout.ts'
import { board, cancelDragging, chipId } from './board.ts'
import type { Chip } from './board.ts'
import { DEFAULT_STRATEGY, STEP, strategies } from './rounding.ts'
import { loadSettings, saveSettings } from './settings.ts'
import { openWorkout, type WorkoutLine } from './workout.ts'
import { repRuns, setReps } from './sets.ts'
import { blockTable, scheme } from './export.ts'
import { fromLink, toLink } from './share.ts'
import type { Setup } from './share.ts'
import { CUSTOM, formatCustom, parseCustom, withCustom } from './custom.ts'
import type { CustomExercise } from './custom.ts'
import { canBeNone, displayNames, liftName, liftRows, maxLabels, maxesByLabel, noneLabels, resolveChoice, withoutLifts } from './lifts.ts'
import type { Choice, CustomDay, Layout, PlannedBlock, PlannedDay, PlannedWeek, Program, Results, SelectedProgram, Strategy, Theme } from './types.ts'

// querySelector that throws instead of returning null: the markup is ours, so a miss is a bug.
function query<T extends Element>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error(`missing element ${selector}`)
  return found
}

// Every program, parsed once. A program with a syntax error keeps its error, shows its slug, and has no length.
interface Entry {
  id: string
  name: string
  program?: Program
  length?: number
  error?: string
}
const catalog: Entry[] = Object.entries(programs).map(([id, { slug, text }]) => {
  try {
    const program = parse(text)
    return { id, name: program.name ?? slug, program, length: programLength(program) }
  } catch (error) {
    return { id, name: slug, error: error instanceof Error ? error.message : String(error) }
  }
})
// The program list order: by length (broken programs last), then by name. Selected programs keep this order.
const rank = (e: Entry) => e.length ?? Number.MAX_SAFE_INTEGER
catalog.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
const byId = new Map(catalog.map((e) => [e.id, e]))

// Programs can be combined if they share a length, and 1-week programs go with any. A broken program goes alone.
const combinable = (a: Entry, b: Entry) => a === b || (!a.error && !b.error && lengthsCombine([a.length!, b.length!]))

// Known ids only, each combinable with the ones kept before it (in the order given), in list order.
function cleanSelection(ids: string[]): string[] {
  const kept: Entry[] = []
  for (const e of ids.flatMap((id) => byId.get(id) ?? [])) {
    if (!kept.includes(e) && kept.every((k) => combinable(k, e))) kept.push(e)
  }
  return catalog.filter((e) => kept.includes(e)).map((e) => e.id)
}

// A first visit starts with the first program of this length, or the first program if there is none. For now.
const DEFAULT_LENGTH = 4
const firstVisit = (catalog.find((e) => e.length === DEFAULT_LENGTH) ?? catalog[0])?.id

interface State {
  trainee: boolean // trainee-mode shows only the initial maxes; trainer-mode is the default
  programs: string[]
  layouts: Record<string, Layout>
  maxes: Record<string, string>
  rounding: Strategy
  fullControl: boolean
  choices: Record<string, Record<string, Choice>>
  results: Record<string, Results>
  custom: Record<number, CustomDay> // by real day
  week: number
  showSettings: boolean
  theme?: Theme // undefined follows the system setting
}
const saved = loadSettings(localStorage)
const state: State = {
  trainee: saved.trainee ?? false,
  programs: saved.programs === undefined ? (firstVisit === undefined ? [] : [firstVisit]) : cleanSelection(saved.programs),
  layouts: saved.layouts ?? {},
  maxes: saved.maxes ?? {},
  rounding: saved.rounding ?? DEFAULT_STRATEGY,
  fullControl: saved.fullControl ?? false,
  choices: saved.choices ?? {},
  results: saved.results ?? {},
  custom: saved.custom ?? {},
  week: saved.week ?? 0,
  showSettings: saved.showSettings ?? true,
  theme: saved.theme,
}
const save = () => saveSettings(localStorage, state)

const selectedEntries = () => catalog.filter((e) => state.programs.includes(e.id))
const layoutOf = (e: Entry & { program: Program }) => resolveLayout(e.program, state.layouts[e.id])
const parsed = (e: Entry): e is Entry & { program: Program } => e.program !== undefined

const app = query<HTMLElement>(document, '#app')
// The configuration: the steps of setting up as an accordion (one open at a time, through the shared
// name), then the options that are not a step.
const step = (id: string, title: string, body: string) => `
  <details class="step" name="step">
    <summary><span class="step-title" id="${id}-name">${title}</span><span class="step-summary" id="${id}-summary"></span></summary>
    <div class="step-body">${body}</div>
  </details>`
app.innerHTML = `
  <div class="notice" id="notice" role="status" hidden></div>
  <div id="plan"></div>
  <div id="settings-bar">
  <details id="settings">
    <summary><span class="switch"></span>Plan</summary>
    <div id="settings-body">
    <div class="panel steps-panel">
      <div class="steps" id="steps">
        <div id="step-nav"></div>${step('programs', 'Program Shape', `
        <div class="picker" id="picker">
          <button type="button" class="picker-button" id="picker-button" aria-expanded="false" aria-controls="picker-list"
            aria-labelledby="programs-name picker-summary"><span id="picker-summary"></span></button>
          <div class="picker-panel" id="picker-list" hidden></div>
        </div>
        <div class="field week-layout" id="week-layout">
          <div id="board"></div>
          <button type="button" class="text-button" id="reset">Reset</button>
        </div>`)}${step('lifts', 'Lift Selection', `
        <label class="toggle" id="full-control-label" hidden>
          <input id="full-control" type="checkbox" role="switch" /><span class="switch"></span>Show all the options
        </label>
        <div class="lifts" id="lifts"></div>`)}${step('custom', 'Custom Exercises', `
        <div class="custom-days" id="custom-days"></div>`)}${step('maxes', 'Initial Maxes', `
        <div class="maxes" id="maxes"></div>`)}
      </div>
      <label id="rounding-label">Rounding (${STEP}kg) <select id="rounding"></select></label>
    </div>
    <div class="options" id="options">
      <div class="export">
        <div class="export-row">
          <button type="button" class="button" id="export">Share program with link</button>
          <label class="check"><input type="checkbox" id="share-trainee" />Share in trainee-mode</label>
          <span class="export-status" id="export-status" role="status"></span>
        </div>
        <input type="text" class="export-link" id="export-link" readonly aria-label="Link to this setup" hidden />
      </div>
    </div>
    <div class="options block-bar">
      <div class="block-actions">
        <button type="button" class="button" id="export-block">Export Block</button>
        <span class="export-status" id="block-status" role="status"></span>
        <button type="button" class="button" id="new-block">New Block</button>
      </div>
      <textarea class="export-table" id="export-table" readonly aria-label="The block as a table" hidden></textarea>
    </div>
    </div>
  </details>
  <label class="toggle" id="dark-label" title="Dark mode"><input id="dark" type="checkbox" role="switch" aria-label="Dark mode" /><span class="switch"></span></label>
  </div>
`

const picker = query<HTMLElement>(app, '#picker')
const pickerButton = query<HTMLButtonElement>(app, '#picker-button')
const pickerSummary = query<HTMLElement>(app, '#picker-summary')
const pickerList = query<HTMLElement>(app, '#picker-list')
const roundingLabel = query<HTMLElement>(app, '#rounding-label')
const roundingSelect = query<HTMLSelectElement>(app, '#rounding')
const weekLayout = query<HTMLElement>(app, '#week-layout')
const boardEl = query<HTMLElement>(app, '#board')
const resetButton = query<HTMLButtonElement>(app, '#reset')
const fullControlLabel = query<HTMLLabelElement>(app, '#full-control-label')
const fullControlBox = query<HTMLInputElement>(app, '#full-control')
const liftsEl = query<HTMLElement>(app, '#lifts')
const maxesEl = query<HTMLElement>(app, '#maxes')
const programsSummary = query<HTMLElement>(app, '#programs-summary')
const liftsSummary = query<HTMLElement>(app, '#lifts-summary')
const maxesSummary = query<HTMLElement>(app, '#maxes-summary')
const customSummary = query<HTMLElement>(app, '#custom-summary')
const customDaysEl = query<HTMLElement>(app, '#custom-days')
const output = query<HTMLElement>(app, '#plan')
const settingsEl = query<HTMLDetailsElement>(app, '#settings')
const darkBox = query<HTMLInputElement>(app, '#dark')
const exportButton = query<HTMLButtonElement>(app, '#export')
const optionsEl = query<HTMLElement>(app, '#options')
const shareTrainee = query<HTMLInputElement>(app, '#share-trainee')
const exportBlockButton = query<HTMLButtonElement>(app, '#export-block')
const newBlockButton = query<HTMLButtonElement>(app, '#new-block')
const blockStatus = query<HTMLElement>(app, '#block-status')
const exportTable = query<HTMLTextAreaElement>(app, '#export-table')
const exportLink = query<HTMLInputElement>(app, '#export-link')
const exportStatus = query<HTMLElement>(app, '#export-status')
const notice = query<HTMLElement>(app, '#notice')
const systemDark = matchMedia('(prefers-color-scheme: dark)')

// The CSS follows the system unless color-scheme is set on the root. A choice that matches the system is
// forgotten, so the page goes back to following the system.
function applyTheme() {
  document.documentElement.style.colorScheme = state.theme ?? ''
  darkBox.checked = (state.theme ?? (systemDark.matches ? 'dark' : 'light')) === 'dark'
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  attrs: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return Object.assign(node, attrs)
}

// Programs picker: a button showing the selected names, opening a list of checkboxes grouped by length.
// Ticking a program disables the programs it cannot be combined with.

const boxes = new Map<string, HTMLInputElement>()
for (const length of new Set(catalog.map((e) => e.length))) {
  const group = pickerList.appendChild(el('div', undefined, { role: 'group' }))
  const heading = group.appendChild(el('div', undefined, { className: 'group-name', id: `group-${length ?? 'broken'}` }))
  heading.textContent = length === undefined ? 'Cannot be read' : `${length} week${length === 1 ? '' : 's'}`
  group.setAttribute('aria-labelledby', heading.id)
  for (const e of catalog.filter((x) => x.length === length)) {
    const label = group.appendChild(el('label', undefined, { className: 'check' }))
    const box: HTMLInputElement = label.appendChild(document.createElement('input'))
    box.type = 'checkbox'
    boxes.set(e.id, box)
    label.append(el('span', e.name))
    if (e.program) {
      const days = e.program.days.length
      label.append(el('span', `${days} day${days === 1 ? '' : 's'}`, { className: 'meta' }))
    }
    box.addEventListener('change', () => {
      state.programs = cleanSelection(box.checked ? [...state.programs, e.id] : state.programs.filter((id) => id !== e.id))
      picked = null
      save()
      renderPicker()
      renderLayout()
      renderLifts()
      renderMaxes()
      renderPlan()
    })
  }
}

function renderPicker() {
  const chosen = selectedEntries()
  pickerSummary.textContent = chosen.map((e) => e.name).join(', ') || 'None'
  programsSummary.textContent = chosen.map((e) => e.name).join(', ')
  for (const [id, box] of boxes) {
    const e = byId.get(id)!
    box.checked = state.programs.includes(id)
    box.disabled = !chosen.every((c) => combinable(c, e))
  }
}

let pickerOpen = false

function openPicker(open: boolean) {
  pickerOpen = open
  pickerList.hidden = !open
  pickerButton.ariaExpanded = String(open)
  picker.classList.toggle('open', open)
  settingsEl.classList.toggle('picker-open', open) // lets the list overflow the configuration and its step
}

pickerButton.addEventListener('click', () => openPicker(!pickerOpen))
document.addEventListener('pointerdown', (event) => {
  if (pickerOpen && !picker.contains(event.target as Node)) openPicker(false)
})

// Week layout: a board of real days, see board.ts.

let picked: Chip | null = null // the chip picked up by a tap, waiting for a real day

function renderLayout() {
  const chosen = selectedEntries().filter(parsed)
  weekLayout.hidden = chosen.length === 0
  const focused = document.activeElement?.id
  boardEl.replaceChildren(board({
    chipsOn: (realDay) => chosen.flatMap((e) => {
      const layout = layoutOf(e)
      return e.program.days.filter(({ day }) => layout[day] === realDay).map(({ day }) => ({ id: e.id, name: e.name, day }))
    }),
    picked,
    onPick: (chip) => {
      picked = chip
      renderLayout()
    },
    onPlace: (chip, realDay) => {
      const e = byId.get(chip.id)
      if (!e || !parsed(e)) return
      state.layouts[chip.id] = { ...layoutOf(e), [chip.day]: realDay }
      picked = null
      save()
      renderLayout()
      renderPlan()
      document.getElementById(chipId(chip))?.focus()
    },
  }))
  if (focused && boardEl.querySelector(`#${CSS.escape(focused)}`)) document.getElementById(focused)?.focus()
}

resetButton.addEventListener('click', () => {
  for (const e of selectedEntries().filter(parsed)) state.layouts[e.id] = compactLayout(e.program)
  picked = null
  save()
  renderLayout()
  renderPlan()
})

const noteText = ({ note }: PlannedBlock) => (note === undefined ? '' : ` (${note})`)
const weightText = ({ weight }: PlannedBlock) => (weight === undefined ? '' : ` ${weight}kg`)

let hintCount = 0

// A note in brackets. With a hint it is a button that opens a small box with the explanation: a click or a tap
// works the same, which hover would not on a touch screen. The box is a popover, so Escape and a click
// elsewhere close it. It is placed by hand under the note, and closes on scroll since it would not follow.
function noteElement(note: string, hint: string | undefined): Node {
  const text = ` (${note})`
  if (hint === undefined) return document.createTextNode(text)
  const id = `hint-${++hintCount}`
  const button = el('button', `(${note})`, { type: 'button', className: 'note' })
  button.setAttribute('popovertarget', id)
  const box = el('div', hint, { id, className: 'hint' })
  box.popover = 'auto'
  // Hidden until it is open and measured, so it never shows in the wrong place.
  box.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState === 'open') box.style.visibility = 'hidden'
  })
  box.addEventListener('toggle', (event) => {
    if ((event as ToggleEvent).newState !== 'open') return
    const margin = 8
    const rect = button.getBoundingClientRect()
    const { width, height } = box.getBoundingClientRect()
    const above = rect.bottom + 8 + height > innerHeight - margin && rect.top - 8 - height >= margin
    const left = Math.max(margin, Math.min(rect.left + rect.width / 2 - width / 2, innerWidth - width - margin))
    box.classList.toggle('above', above)
    box.style.left = `${left}px`
    box.style.top = `${above ? rect.top - 8 - height : rect.bottom + 8}px`
    box.style.setProperty('--arrow-x', `${rect.left + rect.width / 2 - left}px`)
    box.style.visibility = ''
    addEventListener('scroll', () => box.matches(':popover-open') && box.hidePopover(), { once: true, passive: true })
  })
  const wrap = el('span')
  wrap.append(' ', button, box)
  return wrap
}

const hintOf = (program: string, note: string) => byId.get(program)?.program?.hints?.[note]

let editing: string | null = null // the program and key of the AMRAP whose reps are being typed, if any

// An AMRAP shows as text. Clicking it swaps its reps for a box to type the reps done; Enter or leaving the box
// records them, Escape drops the change, and an empty box forgets the result. A recorded result is bold and
// coloured: green when it reached the target, the accent colour when it did not.
function amrapBlock(block: PlannedBlock, program: string, key: string, description: string): HTMLElement {
  const done = state.results[program]?.[key]
  const rest = `${block.amrap ? '+' : ''}${weightText(block)}`
  const note = () => (block.note === undefined ? [] : [noteElement(block.note, hintOf(program, block.note))])
  const editKey = `${program}\n${key}`

  if (editing === editKey) {
    const input = el('input', undefined, {
      type: 'number', min: '0', step: '1', className: 'reps', value: String(done ?? ''),
    })
    input.ariaLabel = description
    let finished = false
    const finish = (record: boolean) => {
      if (finished) return
      finished = true
      if (record) {
        const byKey = (state.results[program] ??= {})
        const reps = Number(input.value)
        if (input.value === '' || !Number.isInteger(reps) || reps < 0) delete byKey[key]
        else byKey[key] = reps
        save()
      }
      editing = null
      renderPlan()
    }
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finish(true)
      else if (event.key === 'Escape') finish(false)
    })
    input.addEventListener('blur', () => finish(true))
    const line = el('div')
    line.append(`${block.sets}x`, input, rest, ...note())
    queueMicrotask(() => {
      input.focus()
      input.select()
    })
    return line
  }

  const button = el('button', undefined, { type: 'button', className: 'record' })
  button.title = 'Record the reps you did'
  if (done === undefined) button.classList.add('pending')
  button.ariaLabel = `${description}: ${scheme(block)}${weightText(block)}${noteText(block)}${done === undefined ? '' : `, ${done} reps done`}`
  const reps = el('span', String(done ?? block.reps))
  if (done !== undefined) {
    reps.className = done >= block.reps ? 'done success' : 'done'
  }
  button.append(`${block.sets}x`, reps, rest)
  button.addEventListener('click', () => {
    editing = editKey
    renderPlan()
  })
  const line = el('div')
  line.append(button, ...note())
  return line
}

// A block with no percent has no weight of its own. After its reps comes a "kg" the user can click to record
// the weight they used: the same box and keys as an AMRAP, but never required and never a success or a failure.
// A block with no percent: its scheme, or the sets with reps recorded (see Workout mode), runs of equal reps joined.
function recordedScheme(block: PlannedBlock, program: string): (Node | string)[] {
  const runs = repRuns(setReps(block, state.results[program]))
  if (runs.length === 0) return [`${scheme(block)} `]
  return runs.flatMap((run) => [el('span', `${run.sets}x${run.reps}`, { className: run.reps >= block.reps ? 'done success' : 'done' }), ' '])
}

function weightBlock(block: PlannedBlock, program: string, key: string, description: string): HTMLElement {
  const done = state.results[program]?.[key]
  const note = () => (block.note === undefined ? [] : [noteElement(block.note, hintOf(program, block.note))])
  const editKey = `${program}\n${key}`
  const line = el('div')

  if (editing === editKey) {
    const input = el('input', undefined, {
      type: 'number', min: '0', step: 'any', className: 'weight', value: String(done ?? ''),
    })
    input.ariaLabel = description
    let finished = false
    const finish = (record: boolean) => {
      if (finished) return
      finished = true
      if (record) {
        const byKey = (state.results[program] ??= {})
        const kg = Number(input.value)
        if (input.value === '' || !Number.isFinite(kg) || kg < 0) delete byKey[key]
        else byKey[key] = kg
        save()
      }
      editing = null
      renderPlan()
    }
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finish(true)
      else if (event.key === 'Escape') finish(false)
    })
    input.addEventListener('blur', () => finish(true))
    line.append(...recordedScheme(block, program), input, 'kg', ...note())
    queueMicrotask(() => {
      input.focus()
      input.select()
    })
    return line
  }

  const button = el('button', undefined, { type: 'button', className: 'record' })
  button.title = 'Record the weight you used'
  button.ariaLabel = `${description}: ${scheme(block)}${noteText(block)}${done === undefined ? '' : `, ${done}kg used`}`
  if (done === undefined) {
    button.classList.add('pending')
    button.append('??kg')
  } else {
    button.append(el('span', String(done), { className: 'done' }), 'kg')
  }
  button.addEventListener('click', () => {
    editing = editKey
    renderPlan()
  })
  line.append(...recordedScheme(block, program), button, ...note())
  return line
}

// A real day's rows in training order: program order, then program day, then first appearance across the weeks.
function dayRows(dayByWeek: (PlannedDay | undefined)[]) {
  const rows: { program: string; programDay: number; label: string; order: number; seen: number }[] = []
  for (const d of dayByWeek) {
    for (const { program, programDay, label } of d?.lines ?? []) {
      if (rows.some((r) => r.program === program && r.programDay === programDay && r.label === label)) continue
      const order = program === CUSTOM ? state.programs.length : state.programs.indexOf(program) // custom exercises last
      rows.push({ program, programDay, label, order, seen: rows.length })
    }
  }
  return rows.sort((a, b) => a.order - b.order || a.programDay - b.programDay || a.seen - b.seen)
}

// The lines of a real day in one week of the plan as last drawn, in the order of the plan table.
function workoutLines(realDay: number, week: number): WorkoutLine[] {
  if (!drawn) return []
  const days = drawn.weeks.map((w) => w.days.find((d) => d.day === realDay))
  const day = drawn.weeks.find((w) => w.week === week)?.days.find((d) => d.day === realDay)
  return dayRows(days).flatMap(({ program, programDay, label }) => {
    const line = day?.lines.find((l) => l.program === program && l.programDay === programDay && l.label === label)
    return line ? [{ program, name: drawn?.names.get(liftKey(program, label)) ?? label, blocks: line.blocks }] : []
  })
}

// Workout mode for a day in a week.
const ticks = new Map<string, boolean>() // sets ticked in workout mode; kept while the page is open, never saved
function startWorkout(realDay: number, dayNumber: number, week: number) {
  if (!drawn) return
  openWorkout({
    dayNumber,
    week,
    lines: (week) => workoutLines(realDay, week),
    results: (program) => state.results[program],
    record: (program, key, value) => {
      const byKey = (state.results[program] ??= {})
      if (value === undefined) delete byKey[key]
      else byKey[key] = value
      save()
      renderPlan()
    },
    ticks,
  })
}

// One table: lifts down the left, a column per week. Each real day opens with a full-width heading row,
// then a row per line: one program day's lift. A cell holds that line's blocks for that week.
// `dayNumbers` gives the training days of the whole plan their shown numbers.
function planTable(weeks: PlannedWeek[], names: Map<string, string>, dayNumbers: Map<number, number>, header = true): HTMLTableElement {
  const realDays = [...new Set(weeks.flatMap((w) => w.days.map((d) => d.day)))].sort((a, b) => a - b)

  const table = el('table', undefined, { className: 'plan' })
  if (header) {
    const head = table.appendChild(el('thead')).appendChild(el('tr'))
    head.append(el('th'), ...weeks.map(({ week }) => el('th', `Week ${week}`)))
  }

  const body = table.appendChild(el('tbody'))
  for (const realDay of realDays) {
    const dayByWeek = weeks.map(({ days }) => days.find((d) => d.day === realDay))

    const rows = dayRows(dayByWeek)

    const dayNumber = dayNumbers.get(realDay)!
    const headingRow = body.appendChild(el('tr', undefined, { className: 'day' }))
    const track = (week: number) => el('button', 'Track', {
      type: 'button', className: 'button track', ariaLabel: `Track day ${dayNumber}, week ${week}`, onclick: () => startWorkout(realDay, dayNumber, week),
    })
    if (!settingsEl.open && weeks.length > 1) {
      // Not planning: a Track button in each week's column, where that week has the day.
      headingRow.append(el('th', undefined, { scope: 'col' }))
      headingRow.lastElementChild!.append(el('span', `Day ${dayNumber}`))
      weeks.forEach(({ week }, i) => {
        const cell = headingRow.appendChild(el('th', undefined, { scope: 'col' }))
        if (dayByWeek[i]) cell.append(track(week))
      })
    } else {
      const heading = headingRow.appendChild(el('th', undefined, { colSpan: weeks.length + 1, scope: 'colgroup' }))
      heading.append(el('span', `Day ${dayNumber}`))
      if (settingsEl.open && !state.trainee) heading.append(customSwitch(realDay, dayNumber))
      // One week showing (a phone): its Track button ends the heading.
      if (!settingsEl.open && dayByWeek[0]) heading.append(track(weeks[0].week))
    }

    for (const { program, programDay, label } of rows) {
      const row = body.appendChild(el('tr'))
      row.append(el('th', names.get(liftKey(program, label)) ?? label, { scope: 'row' }))
      dayByWeek.forEach((d, i) => {
        const line = d?.lines.find((l) => l.program === program && l.programDay === programDay && l.label === label)
        const cell = row.appendChild(el('td'))
        for (const block of line?.blocks ?? []) {
          if (block.key !== undefined && !block.amrap) {
            cell.append(weightBlock(block, program, block.key, `Weight used, week ${weeks[i].week} day ${dayNumbers.get(realDay)}`))
            continue
          }
          if (block.key === undefined) {
            const line = cell.appendChild(el('div', scheme(block) + weightText(block)))
            if (block.note !== undefined) line.append(noteElement(block.note, hintOf(program, block.note)))
            continue
          }
          cell.append(amrapBlock(block, program, block.key, `Reps done, week ${weeks[i].week} day ${dayNumbers.get(realDay)}`))
        }
      })
    }
  }
  return table
}

const message = (text: string) => el('p', text, { className: 'empty' })

// Lift rows, one group per program: a dropdown for each declared lift, primary lifts first, then the extra
// lifts shown only with "Show all the options".
function renderLifts() {
  liftsEl.replaceChildren()
  fullControlLabel.hidden = true // TEMPORARY: every lift is shown, the switch is hidden
  fullControlBox.checked = state.fullControl

  const chosen = selectedEntries().filter(parsed)
  for (const e of chosen) {
    const choices: Record<string, Choice> = (state.choices[e.id] ??= {})
    const rows = liftRows(e.program, true).filter((row) => row.lift)
    if (rows.length === 0) continue
    const group = liftsEl.appendChild(el('div', undefined, { className: 'lift-group' }))
    if (chosen.length > 1) group.append(el('div', e.name, { className: 'lift-group-name' }))

    for (const { label, lift } of rows) {
      if (!lift) continue
      const row = group.appendChild(el('div', undefined, { className: 'lift' }))
      const optional = canBeNone(e.program, lift)
      const choice = resolveChoice(lift, choices[label], optional)
      const customIndex = lift.options.length
      const noneIndex = customIndex + 1

      const select = row.appendChild(el('label', label)).appendChild(el('select'))
      lift.options.forEach((name, i) => select.add(new Option(name, String(i))))
      select.add(new Option('Custom…', String(customIndex)))
      if (optional) select.add(new Option('None', String(noneIndex)))
      select.selectedIndex = choice.none ? noneIndex : choice.custom === undefined ? lift.options.indexOf(choice.option) : customIndex

      select.addEventListener('change', () => {
        const i = select.selectedIndex
        choices[label] = i === noneIndex ? { none: true } : i === customIndex ? { custom: '' } : { option: lift.options[i] }
        save()
        renderLifts()
        renderMaxes()
        renderPlan()
      })

      if (choice.custom !== undefined) {
        const input = row.appendChild(el('input', undefined, { type: 'text', placeholder: label, value: choice.custom }))
        input.ariaLabel = `${label}, custom name`
        input.addEventListener('input', () => {
          choices[label] = { custom: input.value }
          save()
          summarizeLifts()
          renderMaxes()
          renderPlan()
        })
      }
    }
  }
  if (!liftsEl.hasChildNodes()) liftsEl.append(message('Nothing to choose.'))
  summarizeLifts()
}

function summarizeLifts() {
  const names = selectedEntries().filter(parsed).flatMap((e) =>
    e.program.lifts
      .filter((lift) => lift.primary && !noneLabels(e.program, state.choices[e.id] ?? {}).has(lift.label))
      .map((lift) => liftName(lift, state.choices[e.id]?.[lift.label])))
  liftsSummary.textContent = [...new Set(names)].join(', ')
}

// The lift names that need a max, across the selected programs: program order, then order of appearance.
function maxNames(): string[] {
  const names = new Set<string>()
  for (const e of selectedEntries().filter(parsed)) {
    const shown = displayNames(e.program, state.choices[e.id] ?? {})
    for (const label of maxLabels(e.program)) names.add(shown.get(label) ?? label)
  }
  return [...names]
}

// One max per lift name, stored by name, so programs sharing a lift share its max.
function renderMaxes() {
  const names = maxNames()
  maxesEl.replaceChildren(...names.map((name) => {
    const row = el('label', undefined, { className: 'max' })
    row.append(el('span', name, { className: 'max-name' }))
    const box = row.appendChild(el('input', undefined, { type: 'number', min: '0', step: 'any', value: state.maxes[name] ?? '' }))
    row.append(el('span', 'kg', { className: 'unit' }))
    box.addEventListener('input', () => {
      state.maxes[name] = box.value
      save()
      summarizeMaxes()
      renderPlan()
    })
    return row
  }))
  if (names.length === 0) maxesEl.append(message('No lift needs a max.'))
  summarizeMaxes()
}

const missingMaxes = () => maxNames().filter((name) => !Number.isFinite(Number(state.maxes[name]?.trim() || NaN))).length

function summarizeMaxes() {
  const missing = missingMaxes()
  maxesSummary.textContent = missing ? `${missing} not set` : ''
}

// The plan, then the Custom Exercises step, which follows the plan's training days.
function renderPlan() {
  drawPlan()
  renderCustom()
}

function drawPlan() {
  planDayNumbers = new Map()
  drawn = undefined
  output.replaceChildren()
  const chosen = selectedEntries()
  if (chosen.length === 0) {
    output.append(message('No program selected.'))
    return
  }
  const broken = chosen.find((e) => e.error)
  if (broken) {
    output.append(el('p', broken.error, { className: 'error' }))
    return
  }

  const selected: SelectedProgram[] = chosen.filter(parsed).map((e) => ({ id: e.id, program: e.program, layout: layoutOf(e) }))
  const names = new Map<string, string>() // liftKey -> name to show
  const hidden = new Set<string>() // liftKeys the user chose none for
  const maxes: Record<string, number> = {}
  for (const { id, program } of selected) {
    for (const label of noneLabels(program, state.choices[id] ?? {})) hidden.add(liftKey(id, label))
    const programNames = displayNames(program, state.choices[id] ?? {})
    for (const [label, name] of programNames) names.set(liftKey(id, label), name)
    for (const [label, max] of Object.entries(maxesByLabel(program, programNames, state.maxes))) maxes[liftKey(id, label)] = max
  }
  const { weeks } = withCustom(withoutLifts(plan(selected, maxes, state.rounding, state.results), hidden, liftKey), customExercises())

  // Training days are numbered 1, 2, 3… in order, across the whole plan, so rest days leave no gaps.
  const used = [...new Set(weeks.flatMap((w) => w.days.map((d) => d.day)))].sort((a, b) => a - b)
  const dayNumbers = (planDayNumbers = new Map(used.map((realDay, i) => [realDay, i + 1])))
  drawn = { weeks, names, dayNumbers }

  // On a phone one week shows at a time, with buttons to move between weeks. Elsewhere, every week.
  if (!phone.matches || weeks.length === 0) {
    output.append(planTable(weeks, names, dayNumbers))
    return
  }
  const shown = Math.max(0, Math.min(state.week, weeks.length - 1))
  output.append(weekNav(weeks, shown), planTable([weeks[shown]], names, dayNumbers, false))
}

const phone = matchMedia('(max-width: 40rem)') // keep in step with the phone rule in style.css

// Custom exercises: see "Custom exercises" in specs/PROGRAM.md.

let drawn: { weeks: PlannedWeek[]; names: Map<string, string>; dayNumbers: Map<number, number> } | undefined // the plan as last drawn
let planDayNumbers = new Map<number, number>() // real day -> the number the plan shows, for the training days

/** The exercises of each custom day that the plan should have. Lines with errors are left out. */
function customExercises(): Record<number, CustomExercise[]> {
  return Object.fromEntries(Object.entries(state.custom)
    .filter(([, { on }]) => on)
    .map(([day, { text }]) => [day, parseCustom(text).exercises]))
}

function setCustom(realDay: number, day: CustomDay) {
  if (day.on || day.text) state.custom[realDay] = day
  else delete state.custom[realDay]
  save()
}

// The "Custom?" switch on a day heading of the plan, shown while the configuration is.
function customSwitch(realDay: number, shownDay: number): HTMLElement {
  const label = el('label', undefined, { className: 'toggle custom-switch' })
  const box = label.appendChild(el('input', undefined, { type: 'checkbox', id: `custom-${realDay}`, checked: state.custom[realDay]?.on ?? false }))
  box.setAttribute('role', 'switch')
  box.ariaLabel = `Custom exercises on Day ${shownDay}`
  label.append(el('span', undefined, { className: 'switch' }), 'Custom?')
  box.addEventListener('change', () => {
    setCustom(realDay, { on: box.checked, text: state.custom[realDay]?.text ?? '' })
    renderPlan()
    document.getElementById(box.id)?.focus()
    if (box.checked) openCustomBox(realDay)
  })
  return label
}

// Opens the Custom Exercises step and puts the cursor in this day's box. An opening step's content can't take
// the focus until it shows, a few frames in.
function openCustomBox(realDay: number) {
  settingsEl.open = true
  if (phone.matches) {
    shownStep = Math.max(0, steps().indexOf(customStep))
    renderSteps()
  } else customStep.open = true
  const focus = (tries: number) => {
    const box = document.getElementById(`custom-text-${realDay}`)
    if (!box) return
    if (!box.checkVisibility()) return void (tries > 0 && requestAnimationFrame(() => focus(tries - 1)))
    box.focus({ preventScroll: true })
    box.scrollIntoView({ block: 'nearest' })
  }
  focus(30)
}

// What the programs put on a real day, to tell the boxes apart.
function programDaysOn(realDay: number): string {
  const names = selectedEntries().filter(parsed).flatMap((e) => {
    const layout = layoutOf(e)
    return e.program.days.filter(({ day }) => layout[day] === realDay).map(({ day }) => `${e.name} Day ${day}`)
  })
  return names.join(', ') || 'Only custom exercises'
}

let customDrawn = '' // the boxes last drawn, so typing in one does not redraw it

// A box per custom day in the plan. The step shows only when there is one.
function renderCustom() {
  const days = Object.entries(state.custom)
    .flatMap(([day, { on }]) => (on && planDayNumbers.has(Number(day)) ? [Number(day)] : []))
    .sort((a, b) => a - b)
  const names = days.flatMap((day) => parseCustom(state.custom[day].text).exercises.map((x) => x.name))
  customSummary.textContent = [...new Set(names)].join(', ')

  const hidden = days.length === 0
  if (customStep.hidden !== (hidden || state.trainee)) {
    customStep.hidden = hidden || state.trainee
    if (customStep.hidden) customStep.open = false
    renderSteps()
  }

  const drawn = JSON.stringify(days.map((day) => [day, planDayNumbers.get(day), programDaysOn(day)]))
  if (drawn === customDrawn) return
  customDrawn = drawn
  customDaysEl.replaceChildren(...days.map(customBox))
}

function customBox(realDay: number): HTMLElement {
  const id = `custom-text-${realDay}`
  const day = el('div', undefined, { className: 'custom-day' })
  const name = day.appendChild(el('label', undefined, { className: 'custom-day-name', htmlFor: id }))
  name.append(el('span', `Day ${planDayNumbers.get(realDay)}`), el('span', programDaysOn(realDay), { className: 'meta' }))
  const text = state.custom[realDay].text
  const box = day.appendChild(el('textarea', undefined, {
    id, value: text, rows: Math.max(3, text.split('\n').length + 1), placeholder: 'Face pull 3x15\nPlank 3x30',
  }))
  const errors = day.appendChild(el('div', undefined, { className: 'custom-errors' }))
  errors.setAttribute('aria-live', 'polite')
  const showErrors = () => errors.replaceChildren(
    ...parseCustom(box.value).errors.map(({ line, message }) => el('div', `Line ${line}: ${message}`)))
  showErrors()
  box.addEventListener('input', () => {
    setCustom(realDay, { on: true, text: box.value })
    showErrors()
    renderPlan()
  })
  return day
}

// Drawn, not typed: the ‹ › characters sit off-centre in a button.
function chevron(left: boolean): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', left ? 'M15 5 8 12l7 7' : 'm9 5 7 7-7 7')
  svg.append(path)
  return svg
}

// Previous and next buttons around a title, for showing one of several things at a time on a phone.
function pager(title: string, thing: string, shown: number, count: number, go: (to: number) => void): HTMLElement {
  const nav = el('div', undefined, { className: 'pager' })
  const previous = el('button', undefined, { type: 'button', disabled: shown === 0 })
  previous.append(chevron(true))
  previous.ariaLabel = `Previous ${thing}`
  previous.addEventListener('click', () => go(shown - 1))
  const next = el('button', undefined, { type: 'button', disabled: shown === count - 1 })
  next.append(chevron(false))
  next.ariaLabel = `Next ${thing}`
  next.addEventListener('click', () => go(shown + 1))
  const heading = el('span', title)
  heading.setAttribute('aria-live', 'polite')
  nav.append(previous, heading, next)
  return nav
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

// A short fade and nudge from the side the user is heading to, so a changed page is noticed.
function slideIn(target: Element | null, direction: 1 | -1) {
  if (!target || reducedMotion.matches) return
  target.animate(
    [{ opacity: 0, transform: `translateX(${direction * 0.75}rem)` }, { opacity: 1, transform: 'none' }],
    { duration: 200, easing: 'ease-out' },
  )
}

function weekNav(weeks: PlannedWeek[], shown: number): HTMLElement {
  return pager(`Week ${weeks[shown].week}`, 'week', shown, weeks.length, (to) => {
    const direction = to > shown ? 1 : -1
    state.week = to
    save()
    renderPlan()
    slideIn(output.lastElementChild, direction)
  })
}

// The setup steps are an accordion on a wide screen. On a phone they page like the weeks: one step at a time,
// with previous and next buttons, starting at the first. Which step is shown is not remembered.
// Custom Exercises is hidden while the plan has no custom day, so the steps shown can change.
const allSteps = [...app.querySelectorAll<HTMLDetailsElement>('.step')]
const steps = () => allSteps.filter((s) => !s.hidden)
const maxesStep = query<HTMLDetailsElement>(app, '#maxes-name').closest('details')!
const customStep = query<HTMLDetailsElement>(app, '#custom-name').closest('details')!
const stepNav = query<HTMLElement>(app, '#step-nav')
let shownStep = 0

function renderSteps() {
  if (!phone.matches) {
    stepNav.replaceChildren()
    return
  }
  const shown = steps()
  shownStep = Math.min(shownStep, shown.length - 1)
  shown[shownStep].open = true // the shared name closes the others
  if (shown.length === 1) {
    stepNav.replaceChildren()
    return
  }
  const title = query<HTMLElement>(shown[shownStep], '.step-title').textContent ?? ''
  stepNav.replaceChildren(pager(title, 'step', shownStep, shown.length, (to) => {
    const direction = to > shownStep ? 1 : -1
    shownStep = to
    renderSteps()
    slideIn(query(shown[shownStep], '.step-body'), direction)
  }))
}

phone.addEventListener('change', () => {
  if (phone.matches) shownStep = Math.max(0, steps().findIndex((s) => s.open))
  renderSteps()
})

for (const strategy of strategies) roundingSelect.add(new Option(strategy[0].toUpperCase() + strategy.slice(1), strategy))
roundingSelect.value = state.rounding

roundingSelect.addEventListener('change', () => {
  state.rounding = roundingSelect.value as Strategy
  save()
  renderPlan()
})

fullControlBox.addEventListener('change', () => {
  state.fullControl = fullControlBox.checked
  save()
  renderLifts()
})

settingsEl.open = state.showSettings

// The configuration opens like a slit widening into a box, and closes the same way back. <details> flips
// open at once, so the toggle is handled here to keep it open while the closing animation plays.
const settingsBody = query<HTMLElement>(settingsEl, '#settings-body')
let settingsMotion: Animation | undefined
query(settingsEl, 'summary').addEventListener('click', (event) => {
  if (reducedMotion.matches) return
  event.preventDefault()
  settingsMotion?.finish()
  const opening = !settingsEl.open
  if (opening) settingsEl.open = true
  const height = `${settingsBody.scrollHeight}px`
  const shut = { height: '0px', opacity: 0, clipPath: 'inset(50% 0 50% 0)' }
  const wide = { height, opacity: 1, clipPath: 'inset(0% 0 0% 0)' }
  settingsBody.style.overflow = 'hidden'
  const motion = (settingsMotion = settingsBody.animate(opening ? [shut, wide] : [wide, shut], {
    duration: 280,
    easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
  }))
  motion.addEventListener('finish', () => {
    settingsBody.style.overflow = ''
    if (!opening) settingsEl.open = false
  })
})
settingsEl.addEventListener('toggle', () => {
  state.showSettings = settingsEl.open
  save()
  renderPlan() // the Custom? switches show only while the configuration does
})

// Trainee-mode shows the planning section's Initial Maxes step only. Switching is a secret: toggling the dark
// mode switch eight times (dark, light, four times over) within five seconds.
// In trainee-mode the Initial Maxes step stays open: its header does nothing when clicked.
maxesStep.querySelector('summary')!.addEventListener('click', (event) => {
  if (state.trainee) event.preventDefault()
})

function renderMode() {
  for (const s of allSteps) if (s !== customStep) s.hidden = state.trainee && s !== maxesStep
  optionsEl.hidden = state.trainee
  roundingLabel.hidden = state.trainee
  app.classList.toggle('trainee', state.trainee)
  if (state.trainee) {
    for (const s of allSteps) if (s !== maxesStep) s.open = false
    maxesStep.open = true
  }
  renderSteps()
  renderPlan()
}

const toggleTimes: number[] = []
function countToggle() {
  toggleTimes.push(performance.now())
  if (toggleTimes.length > 8) toggleTimes.shift()
  if (toggleTimes.length < 8 || toggleTimes[7] - toggleTimes[0] > 5000) return
  toggleTimes.length = 0
  state.trainee = !state.trainee
  save()
  renderMode()
}

darkBox.addEventListener('change', () => {
  countToggle()
  const chosen = darkBox.checked ? 'dark' : 'light'
  state.theme = chosen === (systemDark.matches ? 'dark' : 'light') ? undefined : chosen
  save()
  applyTheme()
})
systemDark.addEventListener('change', applyTheme)
phone.addEventListener('change', renderPlan)

// Escape drops a dragged chip back, then puts down a picked-up chip, then closes the programs list.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || cancelDragging()) return
  if (picked) {
    const chip = picked
    picked = null
    renderLayout()
    document.getElementById(chipId(chip))?.focus()
  } else if (pickerOpen) {
    openPicker(false)
    pickerButton.focus()
  }
})

// Sharing a setup as a link: see "Sharing a setup" in specs/PROGRAM.md.

const parsedPrograms = Object.fromEntries(catalog.filter(parsed).map((e) => [e.id, e.program]))

let statusTimer: ReturnType<typeof setTimeout> | undefined
let blockTimer: ReturnType<typeof setTimeout> | undefined

exportButton.addEventListener('click', async () => {
  const chosen = selectedEntries().filter(parsed)
  const setup: Setup = {
    programs: chosen.map((e) => e.id),
    layouts: Object.fromEntries(chosen.map((e) => [e.id, layoutOf(e)])),
    choices: state.choices,
    // The custom exercises in the plan: those of custom days that are training days.
    exercises: Object.fromEntries(Object.entries(customExercises()).filter(([day]) => planDayNumbers.has(Number(day)))),
    rounding: state.rounding,
    ...(shareTrainee.checked && { trainee: true as const }),
  }
  const url = `${location.origin}${location.pathname}?${toLink(setup, parsedPrograms)}`
  if (phone.matches && navigator.share) {
    try {
      await navigator.share({ url })
      return
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return // the user closed the share sheet
    }
  }
  try {
    await navigator.clipboard.writeText(url) // missing outside https, so this throws there
    exportLink.hidden = true
    exportStatus.textContent = 'Link copied'
    clearTimeout(statusTimer)
    statusTimer = setTimeout(() => (exportStatus.textContent = ''), 2000)
  } catch {
    exportLink.value = url
    exportLink.hidden = false
    exportLink.select()
  }
})

// Export Block: the plan with what was recorded, as a Markdown table, copied (or shown to copy by hand).
exportBlockButton.addEventListener('click', async () => {
  if (!drawn) return
  const table = blockTable(drawn.weeks, drawn.names, drawn.dayNumbers, state.results, maxNames().map((name) => [name, state.maxes[name] ?? ''] as [string, string]))
  try {
    await navigator.clipboard.writeText(table)
    exportTable.hidden = true
    blockStatus.textContent = 'Table copied'
    clearTimeout(blockTimer)
    blockTimer = setTimeout(() => (blockStatus.textContent = ''), 2000)
  } catch {
    exportTable.value = table
    exportTable.hidden = false
    exportTable.select()
  }
})

// New Block: after confirming, forgets everything recorded (and the week shown on a phone), keeps the maxes and
// the setup, and opens Initial Maxes for the user to set the new ones.
newBlockButton.addEventListener('click', () => {
  showNotice('Start a new block? This deletes the reps and weights you recorded. Your setup and maxes stay.', [
    ['Start new block', startNewBlock, true],
    ['Cancel', () => {}],
  ])
  notice.scrollIntoView({ block: 'nearest' })
})

function startNewBlock() {
  state.results = {}
  ticks.clear()
  state.week = 0
  editing = null
  save()
  renderPlan()
  showMaxes()
}

function showMaxes() {
  settingsEl.open = true
  const index = steps().indexOf(maxesStep)
  if (phone.matches) {
    shownStep = index
    renderSteps()
  } else maxesStep.open = true
  maxesStep.scrollIntoView({ block: 'nearest' })
}

function showNotice(text: string, buttons: [label: string, action: () => void, accept?: true][]) {
  notice.replaceChildren(el('p', text))
  const row = notice.appendChild(el('div', undefined, { className: 'notice-buttons' }))
  for (const [label, action, accept] of buttons) {
    const button = row.appendChild(el('button', label, { type: 'button', className: accept ? 'button accept' : 'button' }))
    button.addEventListener('click', () => {
      notice.hidden = true
      action()
    })
  }
  notice.hidden = false
}

function useSetup(setup: Setup) {
  state.programs = cleanSelection(setup.programs)
  Object.assign(state.layouts, setup.layouts)
  Object.assign(state.choices, setup.choices)
  // The link's custom days become the only ones.
  state.custom = Object.fromEntries(Object.entries(setup.exercises).map(([day, list]) => [day, { on: true, text: formatCustom(list) }]))
  customDrawn = '' // the boxes' text changed under them
  state.rounding = setup.rounding
  roundingSelect.value = state.rounding
  if (setup.trainee) state.trainee = true // a link never takes someone out of trainee-mode
  picked = null
  save()
  renderMode()
  renderPicker()
  renderLayout()
  renderLifts()
  renderMaxes()
  renderPlan()
  if (missingMaxes() === 0) return
  showMaxes() // where the missing maxes go
}

function openLink() {
  const params = new URLSearchParams(location.search)
  if (!params.has('s')) return
  history.replaceState(null, '', location.pathname + location.hash) // a reload does not ask again
  const setup = fromLink(params.toString(), parsedPrograms)
  if ('error' in setup) {
    const why = setup.error === 'version' ? 'This link is from another version of the app, and can\'t be opened.' : 'This link can\'t be opened.'
    showNotice(why, [['OK', () => {}]])
  } else if (saved.programs === undefined) {
    useSetup(setup) // a first visit: nothing to replace
  } else {
    const names = setup.programs.map((id) => byId.get(id)?.name).join(', ') || 'no programs'
    showNotice(`This link has a setup for ${names}. Using it replaces your programs, their layout and lift choices, custom exercises, and the rounding.`, [
      ['Use new program', () => useSetup(setup), true],
      ['Keep current', () => {}],
    ])
  }
}

applyTheme()
renderPicker()
renderLayout()
renderLifts()
renderMaxes()
renderMode()
openLink()
