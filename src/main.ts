import { programs } from './programs/index.ts'
import { parse } from './parse.ts'
import { plan } from './plan.ts'
import { DEFAULT_STRATEGY, STEP, strategies } from './rounding.ts'
import { loadSettings, saveSettings } from './settings.ts'
import { displayNames, liftName, liftRows, maxesByLabel, resolveChoice } from './lifts.ts'
import type { Choice, PlannedBlock, PlannedWeek, Program, Results, Strategy, Theme } from './types.ts'
import type { Settings } from './settings.ts'

// querySelector that throws instead of returning null: the markup is ours, so a miss is a bug.
function query<T extends Element>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector)
  if (!found) throw new Error(`missing element ${selector}`)
  return found
}

// The dropdown shows each program's name, falling back to its id (a broken program shows its id until fixed).
const programName = (id: string): string => {
  try {
    return parse(programs[id]).name ?? id
  } catch {
    return id
  }
}
const programNames = new Map(Object.keys(programs).map((id) => [id, programName(id)]))
const ids = [...programNames.keys()].sort((a, b) => programNames.get(a)!.localeCompare(programNames.get(b)!))
const saved = loadSettings(localStorage)
const state: Required<Omit<Settings, 'theme'>> & { theme?: Theme } = {
  program: saved.program !== undefined && ids.includes(saved.program) ? saved.program : ids[0],
  maxes: saved.maxes ?? {},
  rounding: saved.rounding ?? DEFAULT_STRATEGY,
  fullControl: saved.fullControl ?? false,
  choices: saved.choices ?? {},
  results: saved.results ?? {},
  weeks: saved.weeks ?? {},
  showSettings: saved.showSettings ?? true,
  theme: saved.theme, // undefined follows the system setting
}
const save = () => saveSettings(localStorage, state)

const app = query<HTMLElement>(document, '#app')
app.innerHTML = `
  <div id="plan"></div>
  <details id="settings">
    <summary><span class="switch"></span>Show configuration</summary>
    <div class="panel">
      <div class="controls">
        <label>Program <select id="program"></select></label>
        <label>Rounding (${STEP}kg) <select id="rounding"></select></label>
      </div>
      <div class="lifts" id="lifts"></div>
      <label class="toggle" id="full-control-label" hidden>
        <input id="full-control" type="checkbox" role="switch" /><span class="switch"></span>Show all the options
      </label>
      <div class="lifts" id="extra-lifts"></div>
      <label class="toggle"><input id="dark" type="checkbox" role="switch" /><span class="switch"></span>Dark mode</label>
    </div>
  </details>
`

const programSelect = query<HTMLSelectElement>(app, '#program')
const roundingSelect = query<HTMLSelectElement>(app, '#rounding')
const fullControlLabel = query<HTMLLabelElement>(app, '#full-control-label')
const fullControlBox = query<HTMLInputElement>(app, '#full-control')
const liftsEl = query<HTMLElement>(app, '#lifts')
const extraLiftsEl = query<HTMLElement>(app, '#extra-lifts')
const output = query<HTMLElement>(app, '#plan')
const settingsEl = query<HTMLDetailsElement>(app, '#settings')
const darkBox = query<HTMLInputElement>(app, '#dark')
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

const noteText = ({ note }: PlannedBlock) => (note === undefined ? '' : ` (${note})`)
const weightText = ({ weight }: PlannedBlock) => (weight === undefined ? '' : ` ${weight}kg`)
const scheme = ({ sets, reps, amrap }: PlannedBlock) => `${sets}x${reps}${amrap ? '+' : ''}`

let editing: string | null = null // the key of the AMRAP whose reps are being typed, if any

// An AMRAP shows as text. Clicking it swaps its reps for a box to type the reps done; Enter or leaving the box
// records them, Escape drops the change, and an empty box forgets the result. A recorded result is bold, and
// green when it reached the target.
function amrapBlock(block: PlannedBlock, key: string, description: string): HTMLElement {
  const done = state.results[state.program]?.[key]
  const rest = `${block.amrap ? '+' : ''}${noteText(block)}${weightText(block)}`

  if (editing === key) {
    const input = el('input', undefined, {
      type: 'number', min: '0', step: '1', className: 'reps', value: String(done ?? ''),
    })
    input.ariaLabel = description
    let finished = false
    const finish = (record: boolean) => {
      if (finished) return
      finished = true
      if (record) {
        const byKey = (state.results[state.program] ??= {})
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
    line.append(`${block.sets}x`, input, rest)
    queueMicrotask(() => {
      input.focus()
      input.select()
    })
    return line
  }

  const button = el('button', undefined, { type: 'button', className: 'amrap' })
  button.title = 'Record the reps you did'
  if (done === undefined) button.classList.add('pending')
  button.ariaLabel = `${description}: ${scheme(block)}${noteText(block)}${weightText(block)}${done === undefined ? '' : `, ${done} reps done`}`
  const reps = el('span', String(done ?? block.reps))
  if (done !== undefined) {
    reps.className = done >= block.reps ? 'done success' : 'done'
  }
  button.append(`${block.sets}x`, reps, rest)
  button.addEventListener('click', () => {
    editing = key
    renderPlan()
  })
  const line = el('div')
  line.append(button)
  return line
}

// One table: Lift down the left, a column per week. Each day opens with a full-width heading row,
// then a row per lift. A cell holds that lift's blocks for that week.
function planTable(weeks: PlannedWeek[], names: Map<string, string>, header = true): HTMLTableElement {
  const dayNumbers = [...new Set(weeks.flatMap((w) => w.days.map((d) => d.day)))].sort((a, b) => a - b)

  const table = el('table', undefined, { className: 'plan' })
  if (header) {
    const head = table.appendChild(el('thead')).appendChild(el('tr'))
    head.append(el('th', 'Lift'), ...weeks.map(({ week }) => el('th', `Week ${week}`)))
  }

  const body = table.appendChild(el('tbody'))
  for (const day of dayNumbers) {
    const dayByWeek = weeks.map(({ days }) => days.find((d) => d.day === day))
    const labels = [...new Set(dayByWeek.flatMap((d) => d?.lines.map((l) => l.label) ?? []))]

    const heading = body.appendChild(el('tr', undefined, { className: 'day' }))
      .appendChild(el('th', undefined, { colSpan: weeks.length + 1, scope: 'colgroup' }))
    heading.append(el('span', `Day ${day}`))

    for (const label of labels) {
      const row = body.appendChild(el('tr'))
      row.append(el('th', names.get(label) ?? label, { scope: 'row' }))
      for (const d of dayByWeek) {
        const line = d?.lines.find((l) => l.label === label)
        const cell = row.appendChild(el('td'))
        for (const block of line?.blocks ?? []) {
          if (block.key === undefined) {
            cell.append(el('div', scheme(block) + noteText(block) + weightText(block)))
            continue
          }
          const week = weeks[dayByWeek.indexOf(d)].week
          cell.append(amrapBlock(block, block.key, `Reps done, week ${week} day ${day}`))
        }
      }
    }
  }
  return table
}

let program: Program | null = null // the parsed selected program, or null if it has a syntax error
let programError: string | null = null

function loadProgram() {
  try {
    program = parse(programs[state.program])
    programError = null
  } catch (error) {
    program = null
    programError = error instanceof Error ? error.message : String(error)
  }
}

// One row per lift: a dropdown for declared lifts, and a max input for lifts that use percentages.
// A max belongs to the chosen lift's name, so switching lifts shows that lift's own max.
// Extra lifts, shown only with "Show all the options", go below that switch.
function renderLifts() {
  liftsEl.replaceChildren()
  extraLiftsEl.replaceChildren()
  fullControlLabel.hidden = true // TEMPORARY: every lift is shown, the switch is hidden
  fullControlBox.checked = state.fullControl
  if (!program) return

  const choices: Record<string, Choice> = (state.choices[state.program] ??= {})
  for (const { label, lift, needsMax, extra } of liftRows(program, true)) {
    const nameNow = () => (lift ? liftName(lift, choices[label]) : label)
    const row = (extra ? extraLiftsEl : liftsEl).appendChild(el('div', undefined, { className: 'lift' }))
    let maxBox: HTMLInputElement | null = null

    if (!lift) row.append(el('span', label, { className: 'lift-name' }))
    else {
      const choice = resolveChoice(lift, choices[label])
      const customIndex = lift.options.length

      const select = row.appendChild(el('label', label)).appendChild(el('select'))
      lift.options.forEach((name, i) => select.add(new Option(name, String(i))))
      select.add(new Option('Custom…', String(customIndex)))
      select.selectedIndex = choice.custom === undefined ? lift.options.indexOf(choice.option) : customIndex

      select.addEventListener('change', () => {
        const i = select.selectedIndex
        choices[label] = i === customIndex ? { custom: '' } : { option: lift.options[i] }
        save()
        renderLifts()
        renderPlan()
      })

      if (choice.custom !== undefined) {
        const input = row.appendChild(el('input', undefined, { type: 'text', placeholder: label, value: choice.custom }))
        input.addEventListener('input', () => {
          choices[label] = { custom: input.value }
          if (maxBox) maxBox.value = state.maxes[nameNow()] ?? ''
          save()
          renderPlan()
        })
      }
    }

    if (needsMax) {
      const maxLabel = row.appendChild(el('label', 'Max (kg)'))
      const box = (maxBox = maxLabel.appendChild(
        el('input', undefined, { type: 'number', min: '0', step: 'any', value: state.maxes[nameNow()] ?? '' }),
      ))
      box.addEventListener('input', () => {
        state.maxes[nameNow()] = box.value
        save()
        renderPlan()
      })
    }
  }
}

function renderPlan() {
  output.replaceChildren()
  if (programError) {
    output.append(el('p', programError, { className: 'error' }))
    return
  }
  if (!program) return
  const names = displayNames(program, state.choices[state.program] ?? {})
  const { weeks } = plan(program, maxesByLabel(program, names, state.maxes), state.rounding, state.results[state.program])

  // On a phone one week shows at a time, with buttons to move between weeks. Elsewhere, every week.
  if (!phone.matches || weeks.length === 0) {
    output.append(planTable(weeks, names))
    return
  }
  const selected = Math.max(0, Math.min(state.weeks[state.program] ?? 0, weeks.length - 1))
  output.append(weekNav(weeks, selected), planTable([weeks[selected]], names, false))
}

const phone = matchMedia('(max-width: 40rem)') // keep in step with the phone rule in style.css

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

function weekNav(weeks: PlannedWeek[], selected: number): HTMLElement {
  const nav = el('div', undefined, { className: 'week-nav' })
  const go = (by: number) => {
    state.weeks[state.program] = selected + by
    save()
    renderPlan()
  }
  const previous = el('button', undefined, { type: 'button', disabled: selected === 0 })
  previous.append(chevron(true))
  previous.ariaLabel = 'Previous week'
  previous.addEventListener('click', () => go(-1))
  const next = el('button', undefined, { type: 'button', disabled: selected === weeks.length - 1 })
  next.append(chevron(false))
  next.ariaLabel = 'Next week'
  next.addEventListener('click', () => go(1))
  const title = el('span', `Week ${weeks[selected].week}`)
  title.setAttribute('aria-live', 'polite')
  nav.append(previous, title, next)
  return nav
}

for (const id of ids) programSelect.add(new Option(programNames.get(id), id))
programSelect.value = state.program
for (const strategy of strategies) roundingSelect.add(new Option(strategy[0].toUpperCase() + strategy.slice(1), strategy))
roundingSelect.value = state.rounding

programSelect.addEventListener('change', () => {
  state.program = programSelect.value
  save()
  loadProgram()
  renderLifts()
  renderPlan()
})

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
settingsEl.addEventListener('toggle', () => {
  state.showSettings = settingsEl.open
  save()
})

darkBox.addEventListener('change', () => {
  const chosen = darkBox.checked ? 'dark' : 'light'
  state.theme = chosen === (systemDark.matches ? 'dark' : 'light') ? undefined : chosen
  save()
  applyTheme()
})
systemDark.addEventListener('change', applyTheme)
phone.addEventListener('change', renderPlan)

applyTheme()

loadProgram()
renderLifts()
renderPlan()
