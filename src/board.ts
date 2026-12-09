// The week layout board: a slot per real day, holding a chip per program day placed on it. A chip moves by
// dragging it, or by tapping it and then a slot. See the week layout in specs/PROGRAM.md.
// The board only draws and reports: the caller owns the layout, and redraws after a change.

import { REAL_DAYS } from './layout.ts'

export interface Chip {
  id: string // program id
  name: string // program name
  day: number // program day
}

export interface BoardOptions {
  /** The chips on a real day, in training order. */
  chipsOn(realDay: number): Chip[]
  /** The chip picked up by a tap, waiting for a slot. */
  picked: Chip | null
  onPick(chip: Chip | null): void
  onPlace(chip: Chip, realDay: number): void
}

const same = (a: Chip | null, b: Chip) => a?.id === b.id && a.day === b.day
export const chipId = ({ id, day }: Chip) => `chip-${id}-${day}`

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

export function board({ chipsOn, picked, onPick, onPlace }: BoardOptions): HTMLElement {
  const root = el('div', undefined, picked ? 'board placing' : 'board')
  for (let realDay = 1; realDay <= REAL_DAYS; realDay++) {
    const slot = root.appendChild(el('div', undefined, 'slot'))
    slot.dataset.realDay = String(realDay)
    slot.addEventListener('click', (event) => {
      if (picked && !(event.target as Element).closest('.chip')) onPlace(picked, realDay)
    })
    // The slots have no visible names. This unseen button lets a keyboard put a picked chip here, and is only
    // reachable while one is picked; the slot shows its focus.
    const target = slot.appendChild(el('button', undefined, 'slot-target'))
    target.type = 'button'
    target.id = `slot-${realDay}`
    target.ariaLabel = `Day ${realDay} of the week`
    target.tabIndex = picked ? 0 : -1

    const chips = slot.appendChild(el('div', undefined, 'chips'))
    for (const chip of chipsOn(realDay)) {
      const button = chips.appendChild(el('button', undefined, 'chip'))
      button.type = 'button'
      button.id = chipId(chip)
      button.ariaPressed = String(same(picked, chip))
      button.append(el('span', chip.name), el('span', `Day ${chip.day}`, 'chip-day'))
      button.addEventListener('click', () => {
        if (swallowClick) swallowClick = false
        else onPick(same(picked, chip) ? null : chip)
      })
      draggable(button, (realDay) => onPlace(chip, realDay))
    }
  }
  return root
}

// Dragging uses pointer events, so a mouse, a finger and a pen all work (HTML drag and drop does not work on
// touch screens). A press that moves less than a few pixels is a tap, left to the click handler.

let swallowClick = false // a drag ends in a click on the chip, which is not a tap
let cancelDrag: (() => void) | null = null

/** Drops the chip being dragged back where it was. Returns whether there was one. */
export function cancelDragging(): boolean {
  if (!cancelDrag) return false
  cancelDrag()
  return true
}

function draggable(chip: HTMLElement, drop: (realDay: number) => void) {
  chip.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return
    swallowClick = false
    const start = { x: down.clientX, y: down.clientY }
    let at = start
    let offset = start
    let ghost: HTMLElement | null = null
    let over: HTMLElement | null = null
    let frame = 0
    chip.setPointerCapture(down.pointerId)

    const updateOver = () => {
      const slot = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-real-day]') ?? null
      if (slot === over) return
      over?.classList.remove('over')
      over = slot
      over?.classList.add('over')
    }
    // Near the top or bottom of the screen the page scrolls, faster the closer the pointer is to the edge.
    const autoScroll = () => {
      const edge = 64
      const dy = at.y < edge ? -(edge - at.y) / 4 : at.y > innerHeight - edge ? (at.y - (innerHeight - edge)) / 4 : 0
      if (dy) {
        scrollBy(0, dy)
        updateOver()
      }
      frame = requestAnimationFrame(autoScroll)
    }
    const move = (event: PointerEvent) => {
      at = { x: event.clientX, y: event.clientY }
      if (!ghost) {
        if (Math.hypot(at.x - start.x, at.y - start.y) < 6) return
        const rect = chip.getBoundingClientRect()
        offset = { x: start.x - rect.left, y: start.y - rect.top }
        ghost = chip.cloneNode(true) as HTMLElement
        ghost.removeAttribute('id')
        ghost.classList.add('ghost')
        ghost.style.width = `${rect.width}px`
        document.body.append(ghost)
        chip.classList.add('dragging')
        document.body.classList.add('is-dragging')
        frame = requestAnimationFrame(autoScroll)
      }
      ghost.style.translate = `${at.x - offset.x}px ${at.y - offset.y}px`
      updateOver()
    }
    const finish = (commit: boolean) => {
      chip.removeEventListener('pointermove', move)
      chip.removeEventListener('pointerup', up)
      chip.removeEventListener('pointercancel', cancel)
      cancelAnimationFrame(frame)
      cancelDrag = null
      if (!ghost) return
      swallowClick = true
      ghost.remove()
      chip.classList.remove('dragging')
      document.body.classList.remove('is-dragging')
      over?.classList.remove('over')
      if (commit && over) drop(Number(over.dataset.realDay))
    }
    const up = () => finish(true)
    const cancel = () => finish(false)
    cancelDrag = cancel
    chip.addEventListener('pointermove', move)
    chip.addEventListener('pointerup', up)
    chip.addEventListener('pointercancel', cancel)
  })
}
