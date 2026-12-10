import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from '../src/parse.ts'
import { fromLink, toLink } from '../src/share.ts'
import type { Setup } from '../src/share.ts'

const file = (name: string) => parse(readFileSync(new URL(`../src/programs/${name}.program`, import.meta.url), 'utf8'))
const lines = (...l: string[]) => l.join('\n')
// 001: Main Lift (Bench Press, OHP, Incline DB Press), Accessory 1 (Barbell Curl); 3 days, 4 weeks.
// 003: Accessory (Dumbbell row, Barbell row); 1 day, 4 weeks. 004: 1 week.
const programs = {
  '001': file('001_bench_3x_basic'),
  '003': file('003_deadlift_1x_basic'),
  '004': file('004_squat_basic'),
}

const example: Setup = {
  programs: ['001', '003'],
  layouts: { '001': { 1: 1, 2: 3, 3: 5 }, '003': { 1: 6 } },
  choices: {
    '001': { 'Main Lift': { option: 'OHP' }, 'Accessory 1': { custom: 'Hammer curl' } },
    '003': { Accessory: { option: 'Barbell row' } },
  },
  exercises: { 1: [{ name: 'Face pull', sets: 3, reps: 15 }, { name: 'Curl', sets: 3, reps: 8, maxReps: 12 }] },
  rounding: 'floor',
}

test('the example from the spec', () => {
  assert.equal(toLink(example, programs), 's=1f.001-135-1_.003-6-1&c=Hammer+curl&e1=Face+pull+3x15%0ACurl+3x8-12')
})

test('defaults are left out: closest rounding, first options, trailing zeros', () => {
  const setup: Setup = {
    programs: ['001'],
    layouts: { '001': { 1: 1, 2: 2, 3: 3 } },
    choices: { '001': { 'Main Lift': { option: 'Bench Press' } } },
    exercises: { 2: [] },
    rounding: 'closest',
  }
  assert.equal(toLink(setup, programs), 's=1.001-123')
  assert.equal(toLink({ ...setup, choices: { '001': { 'Accessory 1': { custom: '' } } } }, programs), 's=1.001-123-0_&c=')
})

test('trainee-mode is a flag in the link, left out when off', () => {
  assert.equal(toLink({ ...example, trainee: true }, programs), 's=1f.001-135-1_.003-6-1&t=1&c=Hammer+curl&e1=Face+pull+3x15%0ACurl+3x8-12')
  assert.deepEqual(fromLink(toLink({ ...example, trainee: true }, programs), programs), { ...example, trainee: true })
  assert.equal('trainee' in (fromLink(toLink(example, programs), programs) as object), false)
})

test('nothing selected is still a link', () => {
  assert.equal(toLink({ programs: [], layouts: {}, choices: {}, exercises: {}, rounding: 'smart' }, programs), 's=1s')
})

test('a link reads back as the setup it was made from', () => {
  assert.deepEqual(fromLink(toLink(example, programs), programs), example)
  // Every declared lift's choice is spelled out, defaults included.
  assert.deepEqual(fromLink('?s=1.001-123', programs), {
    programs: ['001'],
    layouts: { '001': { 1: 1, 2: 2, 3: 3 } },
    choices: { '001': { 'Main Lift': { option: 'Bench Press' }, 'Accessory 1': { option: 'Barbell Curl' } } },
    exercises: {},
    rounding: 'closest',
  })
})

test('custom names keep any text', () => {
  const setup: Setup = { ...example, choices: { '001': { 'Main Lift': { custom: 'Pin press & more?/=' } } } }
  const link = toLink(setup, programs)
  const read = fromLink(link, programs)
  assert.ok(!('error' in read))
  assert.deepEqual(read.choices['001']['Main Lift'], { custom: 'Pin press & more?/=' })
})

test('a choice index the lift does not have falls back to its first option', () => {
  const read = fromLink('s=1.003-6-9', programs)
  assert.ok(!('error' in read))
  assert.deepEqual(read.choices['003'], { Accessory: { option: 'Dumbbell row' } })
})

test('another version is refused with its own message', () => {
  assert.deepEqual(fromLink('s=2.001-123', programs), { error: 'version' })
})

test('links that cannot be opened', () => {
  for (const search of [
    '', 'x=1', 's=', 's=1x.001-123', 's=1.001', 's=1.01-123', 's=1.001-12', 's=1.001-1234', 's=1.001-128',
    's=1.009-123', // no such program
    's=1.001-123.001-123', // twice
    's=1.001-123-_', // a custom name missing
    's=1.001-123-1!',
  ]) {
    assert.deepEqual(fromLink(search, programs), { error: 'unreadable' }, search)
  }
})

test('lifts with more than ten options use letters', () => {
  const options = Array.from({ length: 12 }, (_, i) => `L${i}`)
  const many = { '005': parse(lines(`Lift*: ${options.join(', ')}`, '---', 'Day 1: Week 1', 'Lift: 5')) }
  const setup: Setup = { programs: ['005'], layouts: { '005': { 1: 2 } }, choices: { '005': { Lift: { option: 'L11' } } }, exercises: {}, rounding: 'closest' }
  assert.equal(toLink(setup, many), 's=1.005-2-b')
  assert.deepEqual(fromLink('s=1.005-2-b', many), setup)
})

test('1-week programs combine with any length, other lengths do not', () => {
  const three = parse(lines('Day 1: Week 1-3', 'Lift: 5'))
  const mixed = { ...programs, '005': three }
  assert.deepEqual(fromLink('s=1.001-123.004-1', mixed), {
    programs: ['001', '004'],
    layouts: { '001': { 1: 1, 2: 2, 3: 3 }, '004': { 1: 1 } },
    choices: {
      '001': { 'Main Lift': { option: 'Bench Press' }, 'Accessory 1': { option: 'Barbell Curl' } },
      '004': {},
    },
    exercises: {},
    rounding: 'closest',
  })
  assert.deepEqual(fromLink('s=1.001-123.005-1', mixed), { error: 'unreadable' })
})

test('none is written as * and read back, only where a lift can be none', () => {
  const setup: Setup = { ...example, choices: { '001': { 'Accessory 1': { none: true } }, '003': {} }, exercises: {} }
  const link = toLink(setup, programs)
  assert.equal(link, 's=1f.001-135-0*.003-6')
  const back = fromLink(link, programs)
  assert.ok(!('error' in back))
  assert.deepEqual(back.choices['001']['Accessory 1'], { none: true })
  // The main lift has percentages, so it cannot be none.
  const refused = fromLink('s=1.001-123-*', programs)
  assert.ok(!('error' in refused))
  assert.deepEqual(refused.choices['001']['Main Lift'], { option: 'Bench Press' })
})

test('custom exercises are written tidily, by real day, and read back', () => {
  const setup: Setup = {
    ...example,
    exercises: { 6: [{ name: 'Dips & more?/=', sets: 1, reps: 20 }], 3: [{ name: 'Curl', sets: 2, reps: 10 }] },
  }
  const link = toLink(setup, programs)
  assert.match(link, /&e3=Curl\+2x10&e6=Dips\+%26\+more%3F%2F%3D\+1x20$/)
  assert.deepEqual(fromLink(link, programs), setup)
})

test('custom exercises with errors make a link unreadable; empty or unknown days are skipped', () => {
  assert.deepEqual(fromLink('s=1.001-123&e1=Curl', programs), { error: 'unreadable' })
  assert.deepEqual(fromLink('s=1.001-123&e1=Curl+3x10%0ACurl+2x5', programs), { error: 'unreadable' })
  const read = fromLink('s=1.001-123&e2=&e8=Curl+3x10&e0=Curl+3x10', programs)
  assert.ok(!('error' in read))
  assert.deepEqual(read.exercises, {})
})
