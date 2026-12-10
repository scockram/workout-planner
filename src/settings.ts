// The user's inputs, remembered between visits (maxes are keyed by lift name). The storage is passed in (localStorage in the app).
// Storage can be unavailable or hold junk, so neither function ever throws. Saved settings are never migrated:
// a field whose shape changed is dropped like any other junk.

import { strategies } from './rounding.ts'
import { REAL_DAYS } from './layout.ts'
import type { Choice, CustomDay, Layout, Results, Strategy, Theme } from './types.ts'

const KEY = 'wo-planner' // index.html reads the theme from this key before first paint

// No saved theme means follow the system setting.
const themes: Theme[] = ['light', 'dark']

export interface Settings {
  trainee?: boolean // trainee-mode; trainer-mode when absent
  programs?: string[] // the selected program ids
  fullControl?: boolean
  rounding?: Strategy
  showSettings?: boolean
  theme?: Theme
  maxes?: Record<string, string>
  choices?: Record<string, Record<string, Choice>>
  layouts?: Record<string, Layout> // by program id
  week?: number // the week shown on a phone, as a position in the plan
  results?: Record<string, Results> // AMRAP reps and recorded weights by program id, then by key
  custom?: Record<number, CustomDay> // by real day
}

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>

export function loadSettings(storage: SettingsStorage): Settings {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? 'null')
    const settings: Settings = {}
    if (Array.isArray(saved?.programs)) settings.programs = saved.programs.filter((id: unknown) => typeof id === 'string')
    if (strategies.includes(saved?.rounding)) settings.rounding = saved.rounding
    if (typeof saved?.showSettings === 'boolean') settings.showSettings = saved.showSettings
    if (themes.includes(saved?.theme)) settings.theme = saved.theme
    if (typeof saved?.trainee === 'boolean') settings.trainee = saved.trainee
    if (typeof saved?.fullControl === 'boolean') settings.fullControl = saved.fullControl
    const maxes = cleanMaxes(saved?.maxes)
    if (maxes) settings.maxes = maxes
    const choices = cleanChoices(saved?.choices)
    if (choices) settings.choices = choices
    if (Number.isInteger(saved?.week) && saved.week >= 0) settings.week = saved.week
    const layouts = cleanLayouts(saved?.layouts)
    if (layouts) settings.layouts = layouts
    const results = cleanResults(saved?.results)
    if (results) settings.results = results
    const custom = cleanCustom(saved?.custom)
    if (custom) settings.custom = custom
    return settings
  } catch {
    return {}
  }
}

export function saveSettings(storage: SettingsStorage, settings: Settings): void {
  try {
    storage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Nothing to do: the app works without remembering.
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function cleanMaxes(maxes: unknown): Record<string, string> | undefined {
  if (!isObject(maxes)) return undefined
  const strings = Object.entries(maxes).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  return Object.fromEntries(strings)
}

function cleanChoices(choices: unknown): Record<string, Record<string, Choice>> | undefined {
  if (!isObject(choices)) return undefined
  const clean: Record<string, Record<string, Choice>> = {}
  for (const [program, labels] of Object.entries(choices)) {
    if (!isObject(labels)) continue
    const cleanLabels: Record<string, Choice> = (clean[program] = {})
    for (const [label, choice] of Object.entries(labels)) {
      if (!isObject(choice)) continue
      if (typeof choice.custom === 'string') cleanLabels[label] = { custom: choice.custom }
      else if (choice.none === true) cleanLabels[label] = { none: true }
      else if (typeof choice.option === 'string') cleanLabels[label] = { option: choice.option }
    }
  }
  return clean
}

function cleanResults(results: unknown): Record<string, Results> | undefined {
  if (!isObject(results)) return undefined
  const clean: Record<string, Results> = {}
  for (const [program, byKey] of Object.entries(results)) {
    if (!isObject(byKey)) continue
    const reps = Object.entries(byKey).filter((entry): entry is [string, number] => Number.isFinite(entry[1]) && (entry[1] as number) >= 0)
    clean[program] = Object.fromEntries(reps)
  }
  return clean
}

// Keeps the placements that are on a real day. Whether a layout still fits its program is checked on use.
function cleanLayouts(layouts: unknown): Record<string, Layout> | undefined {
  if (!isObject(layouts)) return undefined
  const clean: Record<string, Layout> = {}
  for (const [program, layout] of Object.entries(layouts)) {
    if (!isObject(layout)) continue
    const placed = Object.entries(layout).filter(
      (entry): entry is [string, number] =>
        /^\d+$/.test(entry[0]) && Number.isInteger(entry[1]) && (entry[1] as number) >= 1 && (entry[1] as number) <= REAL_DAYS,
    )
    clean[program] = Object.fromEntries(placed.map(([day, real]) => [Number(day), real]))
  }
  return clean
}

// Keeps the real days 1-7 whose entry has both fields.
function cleanCustom(custom: unknown): Record<number, CustomDay> | undefined {
  if (!isObject(custom)) return undefined
  const clean: Record<number, CustomDay> = {}
  for (const [day, entry] of Object.entries(custom)) {
    const realDay = Number(day)
    if (!/^\d+$/.test(day) || realDay < 1 || realDay > REAL_DAYS) continue
    if (isObject(entry) && typeof entry.on === 'boolean' && typeof entry.text === 'string') clean[realDay] = { on: entry.on, text: entry.text }
  }
  return clean
}
