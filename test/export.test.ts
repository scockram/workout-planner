import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blockTable } from '../src/export.ts'
import type { PlannedWeek } from '../src/types.ts'

const weeks: PlannedWeek[] = [{
  week: 1,
  days: [{
    day: 3,
    lines: [
      { program: 'p', programDay: 1, label: 'Main', blocks: [
        { sets: 5, reps: 5, percent: 75, weight: 150 },
        { sets: 1, reps: 9, percent: 80, weight: 160, amrap: true, note: 'MAX', key: '1.1.Main.1' },
      ] },
      { program: 'custom', programDay: 0, label: 'Curl | bar', blocks: [{ sets: 3, reps: 8, maxReps: 12, key: '1.3.Curl.0' }] },
      { program: 'p', programDay: 1, label: 'Acc', blocks: [{ sets: 4, reps: 12, key: '1.1.Acc.0' }] },
    ],
  }],
}]
const names = new Map([['p:Main', 'Bench Press']])

test('one row per block, with recorded reps and weights', () => {
  const results = { p: { '1.1.Main.1': 11, '1.1.Acc.0': 22.5, '1.1.Acc.0#0': 12, '1.1.Acc.0#1': 12, '1.1.Acc.0#2': 10 }, custom: { '1.3.Curl.0': 15 } }
  assert.equal(blockTable(weeks, names, new Map([[3, 1]]), results), [
    '| Week | Day | Exercise | Block | Weight | Done |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 1 | 1 | Bench Press | 5x5 | 150kg |  |',
    '| 1 | 1 | Bench Press | 1x9+ (MAX) | 160kg | 11 |',
    '| 1 | 1 | Curl \\| bar | 3x8-12 | 15kg |  |',
    '| 1 | 1 | Acc | 4x12 | 22.5kg | 2x12 1x10 |',
    '',
  ].join('\n'))
})

test('the initial maxes come first, blank when not set', () => {
  const table = blockTable(weeks, names, new Map([[3, 1]]), {}, [['Bench Press', '112.5'], ['Squat', ' ']])
  assert.ok(table.startsWith('| Lift | Initial max |\n| --- | --- |\n| Bench Press | 112.5kg |\n| Squat |  |\n\n| Week |'))
})

test('nothing recorded leaves the weight and done blank', () => {
  const table = blockTable(weeks, names, new Map([[3, 1]]), {})
  assert.match(table, /\| 1x9\+ \(MAX\) \| 160kg \|  \|/)
  assert.match(table, /\| 4x12 \|  \|  \|/)
})
