import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadSettings, saveSettings } from '../src/settings.ts'

const fakeStorage = (initial: Record<string, string> = {}) => {
  const data: Record<string, string> = { ...initial }
  return {
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: unknown) => { data[key] = String(value) },
  }
}

test('settings round-trip', () => {
  const storage = fakeStorage()
  saveSettings(storage, { maxes: { 'Bench Press': '102.5' }, programs: ['stupid'] })
  assert.deepEqual(loadSettings(storage), { maxes: { 'Bench Press': '102.5' }, programs: ['stupid'] })
})

test('nothing saved gives empty settings', () => {
  assert.deepEqual(loadSettings(fakeStorage()), {})
})

test('corrupt saved data gives empty settings', () => {
  assert.deepEqual(loadSettings(fakeStorage({ 'wo-planner': '{not json' })), {})
  assert.deepEqual(loadSettings(fakeStorage({ 'wo-planner': '42' })), {})
})

test('unexpected field types are dropped', () => {
  const storage = fakeStorage({ 'wo-planner': JSON.stringify({ maxes: 5, programs: ['a', 3], extra: 1 }) })
  assert.deepEqual(loadSettings(storage), { programs: ['a'] })
})

test('unavailable storage never throws', () => {
  const broken = {
    getItem: () => { throw new Error('denied') },
    setItem: () => { throw new Error('denied') },
  }
  assert.deepEqual(loadSettings(broken), {})
  assert.doesNotThrow(() => saveSettings(broken, { programs: ['a'] }))
})

test('full control and lift choices round-trip', () => {
  const storage = fakeStorage()
  const settings = {
    maxes: { OHP: '60' },
    programs: ['bench_3x_basic'],
    fullControl: true,
    choices: { bench_3x_basic: { 'Main Lift': { option: 'OHP' }, 'Accessory 1': { custom: 'Dips' } } },
  }
  saveSettings(storage, settings)
  assert.deepEqual(loadSettings(storage), settings)
})

test('malformed choices are dropped', () => {
  const storage = fakeStorage({
    'wo-planner': JSON.stringify({
      fullControl: 'yes',
      choices: { a: { Lift: { option: 5 }, Other: { option: 'X' } }, b: 'nope' },
    }),
  })
  assert.deepEqual(loadSettings(storage), { choices: { a: { Other: { option: 'X' } } } })
})

test('malformed maxes are dropped', () => {
  const storage = fakeStorage({
    'wo-planner': JSON.stringify({ maxes: { OHP: '60', Squat: 100, Dips: null } }),
  })
  assert.deepEqual(loadSettings(storage), { maxes: { OHP: '60' } })
})

test('rounding round-trips, and an unknown strategy is dropped', () => {
  const storage = fakeStorage()
  saveSettings(storage, { rounding: 'floor' })
  assert.deepEqual(loadSettings(storage), { rounding: 'floor' })
  assert.deepEqual(
    loadSettings(fakeStorage({ 'wo-planner': JSON.stringify({ rounding: 'nearest' }) })),
    {},
  )
})

test('theme round-trips, and an unknown theme is dropped', () => {
  const storage = fakeStorage()
  saveSettings(storage, { theme: 'dark' })
  assert.deepEqual(loadSettings(storage), { theme: 'dark' })
  assert.deepEqual(loadSettings(fakeStorage({ 'wo-planner': JSON.stringify({ theme: 'sepia' }) })), {})
})

test('whether settings are shown round-trips, and a non-boolean is dropped', () => {
  const storage = fakeStorage()
  saveSettings(storage, { showSettings: false })
  assert.deepEqual(loadSettings(storage), { showSettings: false })
  assert.deepEqual(loadSettings(fakeStorage({ 'wo-planner': JSON.stringify({ showSettings: 'no' }) })), {})
})

test('the mode is kept, and junk is dropped', () => {
  const storage = fakeStorage()
  saveSettings(storage, { trainee: true })
  assert.deepEqual(loadSettings(storage), { trainee: true })
  assert.deepEqual(loadSettings(fakeStorage({ 'wo-planner': JSON.stringify({ trainee: 'yes' }) })), {})
})

test('results round-trip, and junk values are dropped', () => {
  const storage = fakeStorage()
  saveSettings(storage, { results: { stupid: { '1.1.Main Lift.0': 8 } } })
  assert.deepEqual(loadSettings(storage), { results: { stupid: { '1.1.Main Lift.0': 8 } } })
  const junk = fakeStorage({ 'wo-planner': JSON.stringify({ results: { a: { x: 'many', y: -1, z: 1.5, w: 3 }, b: 7 } }) })
  assert.deepEqual(loadSettings(junk), { results: { a: { z: 1.5, w: 3 } } })
})

test('the selected week round-trips, and junk is dropped', () => {
  const storage = fakeStorage()
  saveSettings(storage, { week: 2 })
  assert.deepEqual(loadSettings(storage), { week: 2 })
  for (const week of [-1, 'two', 1.5]) {
    assert.deepEqual(loadSettings(fakeStorage({ 'wo-planner': JSON.stringify({ week }) })), {})
  }
})

test('layouts round-trip, and placements off the week are dropped', () => {
  const storage = fakeStorage()
  saveSettings(storage, { layouts: { bench: { 1: 1, 2: 3, 3: 5 } } })
  assert.deepEqual(loadSettings(storage), { layouts: { bench: { 1: 1, 2: 3, 3: 5 } } })
  const junk = fakeStorage({ 'wo-planner': JSON.stringify({ layouts: { a: { 1: 8, 2: 0, 3: 'x', x: 1, 4: 7 }, b: 5 } }) })
  assert.deepEqual(loadSettings(junk), { layouts: { a: { 4: 7 } } })
})

test('settings saved in an older shape are dropped, not migrated', () => {
  const old = fakeStorage({ 'wo-planner': JSON.stringify({ program: 'bench', weeks: { bench: 2 } }) })
  assert.deepEqual(loadSettings(old), {})
})

test('custom days are kept by real day, junk dropped', () => {
  const custom = { 1: { on: true, text: 'Curl 3x10' }, 8: { on: true, text: '' }, x: { on: true, text: '' }, 2: { on: 'yes', text: '' }, 3: { on: false, text: 'Dips 3x8' } }
  const storage = fakeStorage({ 'wo-planner': JSON.stringify({ custom }) })
  assert.deepEqual(loadSettings(storage), { custom: { 1: { on: true, text: 'Curl 3x10' }, 3: { on: false, text: 'Dips 3x8' } } })
  assert.deepEqual(loadSettings(fakeStorage({ 'wo-planner': JSON.stringify({ custom: [] }) })), {})
})
