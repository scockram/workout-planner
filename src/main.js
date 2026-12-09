import { programs } from './programs/index.js'
import { parse } from './parse.js'
import { plan } from './plan.js'
import { DEFAULT_STRATEGY, STEP, strategies } from './rounding.js'
import { loadSettings, saveSettings } from './settings.js'
import { displayNames, liftName, liftRows, maxesByLabel, resolveChoice } from './lifts.js'

// The dropdown shows each program's name, falling back to its id (a broken program shows its id until fixed).
const programName = (id) => {
  try {
    return parse(programs[id]).name ?? id
  } catch {
    return id
  }
}
const programNames = new Map(Object.keys(programs).map((id) => [id, programName(id)]))
const ids = [...programNames.keys()].sort((a, b) => programNames.get(a).localeCompare(programNames.get(b)))
const saved = loadSettings(localStorage)
const state = {
  program: ids.includes(saved.program) ? saved.program : ids[0],
  maxes: saved.maxes ?? {},
  rounding: saved.rounding ?? DEFAULT_STRATEGY,
  fullControl: saved.fullControl ?? false,
  choices: saved.choices ?? {},
  showSettings: saved.showSettings ?? true,
  theme: saved.theme, // undefined follows the system setting
}
const save = () => saveSettings(localStorage, state)

const app = document.querySelector('#app')
app.innerHTML = `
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
    </div>
  </details>
  <div id="plan"></div>
  <footer>
    <label class="toggle"><input id="dark" type="checkbox" role="switch" /><span class="switch"></span>Dark mode</label>
  </footer>
`

const programSelect = app.querySelector('#program')
const roundingSelect = app.querySelector('#rounding')
const fullControlLabel = app.querySelector('#full-control-label')
const fullControlBox = app.querySelector('#full-control')
const liftsEl = app.querySelector('#lifts')
const extraLiftsEl = app.querySelector('#extra-lifts')
const output = app.querySelector('#plan')
const settingsEl = app.querySelector('#settings')
const darkBox = app.querySelector('#dark')
const systemDark = matchMedia('(prefers-color-scheme: dark)')

// The CSS follows the system unless color-scheme is set on the root. A choice that matches the system is
// forgotten, so the page goes back to following the system.
function applyTheme() {
  document.documentElement.style.colorScheme = state.theme ?? ''
  darkBox.checked = (state.theme ?? (systemDark.matches ? 'dark' : 'light')) === 'dark'
}

function el(tag, text, attrs = {}) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return Object.assign(node, attrs)
}

const scheme = ({ sets, reps, amrap }) => `${sets}x${reps}${amrap ? '*' : ''}`
const formatBlock = (block) =>
  block.weight === undefined ? scheme(block) : `${scheme(block)} ${block.weight}kg`

// One table: Lift down the left, a column per week. Each day opens with a full-width heading row,
// then a row per lift. A cell holds that lift's blocks for that week.
function planTable({ weeks }, names) {
  const dayNumbers = [...new Set(weeks.flatMap((w) => w.days.map((d) => d.day)))].sort((a, b) => a - b)

  const table = el('table', undefined, { className: 'plan' })
  const head = table.appendChild(el('thead')).appendChild(el('tr'))
  head.append(el('th', 'Lift'), ...weeks.map(({ week }) => el('th', `Week ${week}`)))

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
        for (const block of line?.blocks ?? []) cell.append(el('div', formatBlock(block)))
      }
    }
  }
  return table
}

let program = null // the parsed selected program, or null if it has a syntax error
let programError = null

function loadProgram() {
  try {
    program = parse(programs[state.program])
    programError = null
  } catch (error) {
    program = null
    programError = error.message
  }
}

// One row per lift: a dropdown for declared lifts, and a max input for lifts that use percentages.
// A max belongs to the chosen lift's name, so switching lifts shows that lift's own max.
// Extra lifts, shown only with "Show all the options", go below that switch.
function renderLifts() {
  liftsEl.replaceChildren()
  extraLiftsEl.replaceChildren()
  fullControlLabel.hidden = !program || program.lifts.every((lift) => lift.primary)
  fullControlBox.checked = state.fullControl
  if (!program) return

  const choices = (state.choices[state.program] ??= {})
  for (const { label, lift, needsMax, extra } of liftRows(program, state.fullControl)) {
    const nameNow = () => (lift ? liftName(lift, choices[label]) : label)
    const row = (extra ? extraLiftsEl : liftsEl).appendChild(el('div', undefined, { className: 'lift' }))
    let maxBox = null

    if (!lift) row.append(el('span', label, { className: 'lift-name' }))
    else {
      const choice = resolveChoice(lift, choices[label])
      const customIndex = lift.options.length

      const select = row.appendChild(el('label', label)).appendChild(el('select'))
      lift.options.forEach((name, i) => select.add(new Option(name, i)))
      if (lift.custom) select.add(new Option('Custom…', customIndex))
      select.selectedIndex = choice.custom === undefined ? lift.options.indexOf(choice.option) : customIndex

      select.addEventListener('change', () => {
        const i = select.selectedIndex
        choices[label] = lift.custom && i === customIndex ? { custom: '' } : { option: lift.options[i] }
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
      maxBox = maxLabel.appendChild(el('input', undefined, { type: 'number', min: 0, step: 'any', value: state.maxes[nameNow()] ?? '' }))
      maxBox.addEventListener('input', () => {
        state.maxes[nameNow()] = maxBox.value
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
  const names = displayNames(program, state.choices[state.program] ?? {})
  output.append(planTable(plan(program, maxesByLabel(program, names, state.maxes), state.rounding), names))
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
  state.rounding = roundingSelect.value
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

applyTheme()

loadProgram()
renderLifts()
renderPlan()
