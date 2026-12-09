// The user's inputs, remembered between visits (maxes are keyed by lift name). The storage is passed in (localStorage in the app).
// Storage can be unavailable or hold junk, so neither function ever throws.

import { strategies } from './rounding.ts'
import type { Choice, Strategy, Theme } from './types.ts'

const KEY = 'wo-planner' // index.html reads the theme from this key before first paint

// No saved theme means follow the system setting.
const themes: Theme[] = ['light', 'dark']

export interface Settings {
  program?: string
  fullControl?: boolean
  rounding?: Strategy
  showSettings?: boolean
  theme?: Theme
  maxes?: Record<string, string>
  choices?: Record<string, Record<string, Choice>>
}

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>

export function loadSettings(storage: SettingsStorage): Settings {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? 'null')
    const settings: Settings = {}
    if (typeof saved?.program === 'string') settings.program = saved.program
    if (strategies.includes(saved?.rounding)) settings.rounding = saved.rounding
    if (typeof saved?.showSettings === 'boolean') settings.showSettings = saved.showSettings
    if (themes.includes(saved?.theme)) settings.theme = saved.theme
    if (typeof saved?.fullControl === 'boolean') settings.fullControl = saved.fullControl
    const maxes = cleanMaxes(saved?.maxes)
    if (maxes) settings.maxes = maxes
    const choices = cleanChoices(saved?.choices)
    if (choices) settings.choices = choices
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
      else if (typeof choice.option === 'string') cleanLabels[label] = { option: choice.option }
    }
  }
  return clean
}
