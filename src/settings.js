// The user's inputs, remembered between visits (maxes are keyed by lift name). The storage is passed in (localStorage in the app).
// Storage can be unavailable or hold junk, so neither function ever throws.

import { strategies } from './rounding.js'

const KEY = 'wo-planner' // index.html reads the theme from this key before first paint

// No saved theme means follow the system setting.
const themes = ['light', 'dark']

/**
 * @returns {{
 *   program?: string, fullControl?: boolean, rounding?: string, showSettings?: boolean, theme?: 'light' | 'dark', maxes?: Record<string, string>,
 *   choices?: Record<string, Record<string, { option: string } | { custom: string }>>
 * }}
 */
export function loadSettings(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY))
    const settings = {}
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

export function saveSettings(storage, settings) {
  try {
    storage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // Nothing to do: the app works without remembering.
  }
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

function cleanMaxes(maxes) {
  if (!isObject(maxes)) return undefined
  return Object.fromEntries(Object.entries(maxes).filter(([, value]) => typeof value === 'string'))
}

function cleanChoices(choices) {
  if (!isObject(choices)) return undefined
  const clean = {}
  for (const [program, labels] of Object.entries(choices)) {
    if (!isObject(labels)) continue
    clean[program] = {}
    for (const [label, choice] of Object.entries(labels)) {
      if (typeof choice?.custom === 'string') clean[program][label] = { custom: choice.custom }
      else if (typeof choice?.option === 'string') clean[program][label] = { option: choice.option }
    }
  }
  return clean
}
