import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse } from '../src/parse.ts'
import { compactLayout, fits, programLength, resolveLayout } from '../src/layout.ts'

const lines = (...l: string[]) => l.join('\n')
const threeDays = parse(lines('Day 1: Week 1-4', 'A: 5', 'Day 3: Week 1', 'A: 5', 'Day 4: Week 2', 'A: 5'))

test('length is the highest week number, gaps included', () => {
  assert.equal(programLength(threeDays), 4)
  assert.equal(programLength(parse(lines('Day 1: Week 1/2/6', 'A: 5'))), 6)
})

test('the compact layout puts the nth day on real day n, by position', () => {
  assert.deepEqual(compactLayout(threeDays), { 1: 1, 3: 2, 4: 3 })
})

test('a layout fits when it places every day, and only those, on real days 1-7', () => {
  assert.equal(fits(threeDays, { 1: 7, 3: 1, 4: 1 }), true)
  assert.equal(fits(threeDays, { 1: 1, 3: 2 }), false) // a day missing
  assert.equal(fits(threeDays, { 1: 1, 3: 2, 4: 3, 5: 4 }), false) // a day the program does not have
  assert.equal(fits(threeDays, { 1: 1, 2: 2, 4: 3 }), false)
  assert.equal(fits(threeDays, { 1: 0, 3: 2, 4: 3 }), false)
  assert.equal(fits(threeDays, { 1: 8, 3: 2, 4: 3 }), false)
  assert.equal(fits(threeDays, { 1: 1.5, 3: 2, 4: 3 }), false)
})

test('a saved layout is kept if it fits, otherwise the compact one is used', () => {
  assert.deepEqual(resolveLayout(threeDays, { 1: 5, 3: 5, 4: 1 }), { 1: 5, 3: 5, 4: 1 })
  assert.deepEqual(resolveLayout(threeDays, { 1: 5 }), { 1: 1, 3: 2, 4: 3 })
  assert.deepEqual(resolveLayout(threeDays, undefined), { 1: 1, 3: 2, 4: 3 })
})
