import { programs } from './programs/index.js'
import { parse } from './parse.js'
import { plan } from './plan.js'
import { DEFAULT_STRATEGY, STEP, strategies } from './rounding.js'
import { loadSettings, saveSettings } from './settings.js'
import { displayNames, liftName, liftRows, maxesByLabel, resolveChoice } from './lifts.js'

const ids = Object.keys(programs).sort()
const saved = loadSettings(localStorage)
const state = {
  program: ids.includes(saved.program) ? saved.program : ids[0],
  maxes: saved.maxes ?? {},
  rounding: saved.rounding ?? DEFAULT_STRATEGY,
  fullControl: saved.fullControl ?? false,
  choices: saved.choices ?? {},
}
const save = () => saveSettings(localStorage, state)

const app = document.querySelector('#app')
app.innerHTML = `
  <label>Program <select id="program"></select></label>
  <label>Rounding (${STEP}kg) <select id="rounding"></select></label>
  <label id="full-control-label" hidden><input id="full-control" type="checkbox" /> Full control</label>
  <div id="lifts"></div>
  <div id="plan"></div>
`

const programSelect = app.querySelector('#program')
const roundingSelect = app.querySelector('#rounding')
const fullControlLabel = app.querySelector('#full-control-label')
const fullControlBox = app.querySelector('#full-control')
const liftsEl = app.querySelector('#lifts')
const output = app.querySelector('#plan')

function el(tag, text, attrs = {}) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return Object.assign(node, attrs)
}

const scheme = ({ sets, reps, amrap }) => `${sets}x${reps}${amrap ? '*' : ''}`
const formatBlock = (block) =>
  block.weight === undefined ? scheme(block) : `${scheme(block)} ${block.weight}kg`

// One table: Day and Lift down the left, a column per week. A cell holds that lift's blocks for that week.
function planTable({ weeks }, names) {
  const dayNumbers = [...new Set(weeks.flatMap((w) => w.days.map((d) => d.day)))].sort((a, b) => a - b)

  const table = el('table')
  const head = table.appendChild(el('thead')).appendChild(el('tr'))
  head.append(el('th', 'Day'), el('th', 'Lift'), ...weeks.map(({ week }) => el('th', `Week ${week}`)))

  const body = table.appendChild(el('tbody'))
  for (const day of dayNumbers) {
    const dayByWeek = weeks.map(({ days }) => days.find((d) => d.day === day))
    const labels = [...new Set(dayByWeek.flatMap((d) => d?.lines.map((l) => l.label) ?? []))]

    labels.forEach((label, i) => {
      const row = body.appendChild(el('tr'))
      if (i === 0) row.append(el('th', day, { rowSpan: labels.length }))
      row.append(el('th', names.get(label) ?? label))
      for (const d of dayByWeek) {
        const line = d?.lines.find((l) => l.label === label)
        const cell = row.appendChild(el('td'))
        for (const block of line?.blocks ?? []) cell.append(el('div', formatBlock(block)))
      }
    })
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
function renderLifts() {
  liftsEl.replaceChildren()
  fullControlLabel.hidden = !program || program.lifts.every((lift) => lift.primary)
  fullControlBox.checked = state.fullControl
  if (!program) return

  const choices = (state.choices[state.program] ??= {})
  for (const { label, lift, needsMax } of liftRows(program, state.fullControl)) {
    const nameNow = () => (lift ? liftName(lift, choices[label]) : label)
    const row = liftsEl.appendChild(el('div'))
    let maxBox = null

    if (!lift) row.append(el('span', `${label} `))
    else {
      const choice = resolveChoice(lift, choices[label])
      const customIndex = lift.options.length

      const select = row.appendChild(el('label', `${label} `)).appendChild(el('select'))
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
      const maxLabel = row.appendChild(el('label', ' Max (kg) '))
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
    output.textContent = programError
    return
  }
  const names = displayNames(program, state.choices[state.program] ?? {})
  output.append(planTable(plan(program, maxesByLabel(program, names, state.maxes), state.rounding), names))
}

for (const id of ids) programSelect.add(new Option(id, id))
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

loadProgram()
renderLifts()
renderPlan()
