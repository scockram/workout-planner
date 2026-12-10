// Workout mode: a full-screen log of one day in one week, opened by the day's Track button. See "Workout mode"
// in specs/PROGRAM.md. It records through the host and keeps nothing itself, except the ticks the host gives it.

import { setKey } from './sets.ts'
import type { PlannedBlock, Results } from './types.ts'

export interface WorkoutLine {
  program: string
  name: string
  blocks: PlannedBlock[]
}

export interface Workout {
  dayNumber: number
  week: number
  /** The day's lines in a week, as the plan is now: recording can change later weights and reps. */
  lines: (week: number) => WorkoutLine[]
  results: (program: string) => Results | undefined
  record: (program: string, key: string, value: number | undefined) => void
  /** Sets ticked, by an id made here. The host keeps them between openings. */
  ticks: Map<string, boolean>
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string, ...kids: (Node | string)[]) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  node.append(...kids)
  return node
}

interface Recordable {
  el: HTMLElement
  edit: () => void
  record: (value: number) => void
  recorded: () => boolean
}

// A number like the reps and weights in the plan table: text to click, swapped for a box. Enter or leaving the
// box records it, Escape drops the change, an empty box forgets the value.
function recordable(
  get: () => number | undefined,
  set: (value: number | undefined) => void,
  text: (value: number | undefined) => [string, string], // the number as shown, then what follows it
  opts: { target?: number; step?: string; integer?: boolean; onRecord?: () => void },
): Recordable {
  const holder = h('span')
  const show = () => {
    const value = get()
    const [number, rest] = text(value)
    const button = h('button', value === undefined ? 'record pending' : 'record')
    button.type = 'button'
    button.append(value === undefined ? number : h('span', value >= (opts.target ?? Infinity) ? 'done success' : 'done', number), rest)
    button.onclick = edit
    holder.replaceChildren(button)
  }
  function edit() {
    const input = h('input', opts.integer ? 'reps' : 'weight')
    input.type = 'number'
    input.min = '0'
    input.step = opts.step ?? '1'
    input.value = get() === undefined ? '' : String(get())
    let finished = false
    const finish = (record: boolean) => {
      if (finished) return
      finished = true
      if (record) {
        const n = Number(input.value)
        if (input.value === '' || !Number.isFinite(n) || n < 0 || (opts.integer && !Number.isInteger(n))) set(undefined)
        else {
          set(n)
          opts.onRecord?.()
        }
      }
      show()
    }
    input.onkeydown = (e) => (e.key === 'Enter' ? finish(true) : e.key === 'Escape' ? finish(false) : undefined)
    input.onblur = () => finish(true)
    holder.replaceChildren(input)
    input.focus()
    input.select()
  }
  show()
  return { el: holder, edit, record: (value) => (set(value), show()), recorded: () => get() !== undefined }
}

export function openWorkout(w: Workout): void {
  const painters: (() => void)[] = []
  const planned = (li: number, bi: number) => w.lines(w.week)[li]?.blocks[bi]
  const list = h('div', 'workout-list')

  w.lines(w.week).forEach((line, li) => {
    const log = h('section', 'workout-log', undefined, h('h2', '', line.name))
    line.blocks.forEach((block, bi) => {
      const key = block.key
      const results = () => w.results(line.program)
      const recordAt = (at: string) => (value: number | undefined) => {
        w.record(line.program, at, value)
        paint() // later weights and reps can have moved
      }
      const getAt = (at: string) => () => results()?.[at]
      const amrap = block.amrap === true
      const noPercent = key !== undefined && !amrap

      if (noPercent) {
        const weight = recordable(getAt(key), recordAt(key), (v) => [v === undefined ? '??' : String(v), 'kg'], { step: 'any' })
        log.append(h('div', 'workout-set', undefined, h('span', 'workout-name', 'Weight'), weight.el))
      }
      for (let set = 0; set < block.sets; set++) {
        const last = set === block.sets - 1
        const repsKey = amrap && last && key !== undefined ? key : noPercent ? setKey(key, set) : undefined
        const tickId = `${w.week}|${w.dayNumber}|${li}|${bi}|${set}`
        const row = h('label', 'workout-set', undefined, h('span', 'workout-name', `Set ${set + 1}`))
        const box = h('input')
        box.type = 'checkbox'
        box.checked = w.ticks.get(tickId) ?? (repsKey !== undefined && getAt(repsKey)() !== undefined)
        // Recording reps means the set was done.
        const onRecord = () => {
          box.checked = true
          w.ticks.set(tickId, true)
        }
        const reps = repsKey === undefined ? undefined : recordable(
          getAt(repsKey),
          recordAt(repsKey),
          (v) => (amrap ? [String(v ?? block.reps), '+'] : [String(v ?? (block.maxReps ? `${block.reps}-${block.maxReps}` : block.reps)), '']),
          { target: block.reps, integer: true, onRecord },
        )
        // Only the text after the reps is rewritten when the plan moves, so nothing the user may be clicking is replaced.
        const after = document.createTextNode('')
        const detail = h('span', '', undefined, ...(reps ? [reps.el] : []), after)
        painters.push(() => {
          const b = planned(li, bi) ?? block
          const kg = b.weight === undefined ? '' : ` × ${b.weight}kg`
          after.data = reps ? ` reps${kg}` : `${b.maxReps ? `${b.reps}-${b.maxReps}` : b.reps} reps${kg}`
        })
        box.onchange = () => {
          w.ticks.set(tickId, box.checked)
          if (!box.checked || !reps || reps.recorded()) return
          // Ticking an AMRAP's set with no reps recorded asks for them; any other set takes the planned reps.
          if (amrap) reps.edit()
          else reps.record(block.reps)
        }
        row.append(detail, box)
        log.append(row)
      }
    })
    list.append(log)
  })
  const paint = () => painters.forEach((p) => p())
  paint()

  const finish = h('button', 'button')
  finish.type = 'button'
  finish.textContent = 'Finish'
  const screen = h('div', 'workout', undefined,
    h('div', 'workout-top', undefined, h('strong', '', `Day ${w.dayNumber}`), h('span', 'workout-week', `Week ${w.week}`)),
    list,
    h('div', 'workout-finish', undefined, finish))
  const close = () => {
    screen.remove()
    document.body.style.overflow = ''
    removeEventListener('keydown', onKey)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) close()
  }
  finish.onclick = close
  addEventListener('keydown', onKey)
  document.body.append(screen)
  document.body.style.overflow = 'hidden'
}
