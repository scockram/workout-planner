import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from '../src/parse.ts'
import {
  defaultChoice, resolveChoice, liftName, shownLifts, displayNames, maxLabels, liftRows, maxesByLabel,
  canBeNone, noneLabels, withoutLifts,
} from '../src/lifts.ts'

const main = { label: 'Main Lift', options: ['Bench Press', 'OHP'], primary: true }
const curl = { label: 'Accessory 1', options: ['Barbell Curl'] }
const program = { lifts: [main, curl], days: [] }

test('the default choice is the first option', () => {
  assert.deepEqual(defaultChoice(main), { option: 'Bench Press' })
})

test('a valid choice is kept', () => {
  assert.deepEqual(resolveChoice(main, { option: 'OHP' }), { option: 'OHP' })
  assert.deepEqual(resolveChoice(main, { custom: 'Floor Press' }), { custom: 'Floor Press' })
})

test('a stale or missing choice falls back to the default', () => {
  assert.deepEqual(resolveChoice(main, { option: 'Squat' }), { option: 'Bench Press' })
  assert.deepEqual(resolveChoice(main, undefined), { option: 'Bench Press' })
})

test('every lift accepts a custom choice', () => {
  assert.deepEqual(resolveChoice(curl, { custom: 'x' }), { custom: 'x' })
})

test('lift names', () => {
  assert.equal(liftName(main, { option: 'OHP' }), 'OHP')
  assert.equal(liftName(main, { custom: '  Floor Press ' }), 'Floor Press')
  assert.equal(liftName(main, { custom: '   ' }), 'Main Lift')
})

test('only primary lifts are shown unless full control is on', () => {
  assert.deepEqual(shownLifts(program, false), [main])
  assert.deepEqual(shownLifts(program, true), [main, curl])
})

test('display names map each label to its chosen name', () => {
  const names = displayNames(program, { 'Main Lift': { option: 'OHP' } })
  assert.equal(names.get('Main Lift'), 'OHP')
  assert.equal(names.get('Accessory 1'), 'Barbell Curl')
})

const lines = (...l: string[]) => l.join('\n')
const withPercents = parse(lines(
  'Main Lift*: Bench Press, OHP',
  'Accessory 1: Curl',
  'Accessory 2: Dips',
  '---',
  'Day 1: Week 1',
  'Main Lift: 5x5 75%',
  'Accessory 1: 4x12',
  'Accessory 2: 3x10 50%',
  'Undeclared: 3x5 60%',
  'Plain: 3x5',
))

test('only lifts with percentages need a max', () => {
  assert.deepEqual([...maxLabels(withPercents)], ['Main Lift', 'Accessory 2', 'Undeclared'])
})

test('rows: primary lifts, then undeclared lifts that need a max, then the extra lifts', () => {
  const summary = (rows: ReturnType<typeof liftRows>) => rows.map((r) => [r.label, !!r.lift, r.needsMax, !!r.extra])
  assert.deepEqual(summary(liftRows(withPercents, false)), [
    ['Main Lift', true, true, false],
    ['Undeclared', false, true, false],
  ])
  assert.deepEqual(summary(liftRows(withPercents, true)), [
    ['Main Lift', true, true, false],
    ['Undeclared', false, true, false],
    ['Accessory 1', true, false, true],
    ['Accessory 2', true, true, true],
  ])
  assert.equal('extra' in liftRows(withPercents, true)[0], false)
})

test('maxes are looked up by chosen lift name, and passed on by label', () => {
  const names = displayNames(withPercents, { 'Main Lift': { option: 'OHP' } })
  const maxes = { 'Bench Press': '100', OHP: '60', Dips: '20', Undeclared: ' 80 ' }
  assert.deepEqual(maxesByLabel(withPercents, names, maxes), {
    'Main Lift': 60,
    'Accessory 2': 20,
    Undeclared: 80,
  })
})

test('blank or invalid maxes are left out', () => {
  const names = displayNames(withPercents, {})
  assert.deepEqual(maxesByLabel(withPercents, names, { 'Bench Press': '', Dips: 'abc', Undeclared: '0' }), {
    Undeclared: 0,
  })
})

test('none is a choice only for lifts without percentages', () => {
  const p = parse(lines('Main Lift*: Bench', 'Accessory 1: Curl', '---', 'Day 1: Week 1', 'Main Lift: 5x5 75%', 'Accessory 1: 3x10'))
  const [mainLift, accessory] = p.lifts
  assert.equal(canBeNone(p, mainLift), false)
  assert.equal(canBeNone(p, accessory), true)
  assert.deepEqual(resolveChoice(accessory, { none: true }, true), { none: true })
  assert.deepEqual(resolveChoice(accessory, { none: true }), { option: 'Curl' })
  assert.deepEqual(noneLabels(p, { 'Accessory 1': { none: true }, 'Main Lift': { none: true } }), new Set(['Accessory 1']))
})

test('leaving lifts out drops their lines, and the days and weeks left empty', () => {
  const line = (program: string, label: string) => ({ program, programDay: 1, label, blocks: [{ sets: 1, reps: 1 }] })
  const plan = {
    weeks: [
      { week: 1, days: [{ day: 1, lines: [line('a', 'Main'), line('a', 'Curl')] }, { day: 2, lines: [line('a', 'Curl')] }] },
      { week: 2, days: [{ day: 1, lines: [line('a', 'Curl')] }] },
    ],
  }
  const result = withoutLifts(plan, new Set(['a:Curl']), (program, label) => `${program}:${label}`)
  assert.deepEqual(result.weeks.map((w) => [w.week, w.days.map((d) => d.lines.map((l) => l.label))]), [[1, [['Main']]]])
})
