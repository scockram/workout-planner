import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CUSTOM, formatCustom, parseCustom, withCustom } from '../src/custom.ts'
import type { Plan } from '../src/types.ts'

const FORMAT = 'write it like "Face pull 3x15" or "Curl 3x8-12"'

test('one exercise per line: the name, then sets and reps', () => {
  assert.deepEqual(parseCustom('Face pull 3x15\nCurl 3X8-12\nPlank 30'), {
    exercises: [
      { name: 'Face pull', sets: 3, reps: 15 },
      { name: 'Curl', sets: 3, reps: 8, maxReps: 12 },
      { name: 'Plank', sets: 1, reps: 30 },
    ],
    errors: [],
  })
})

test('sets and reps may have spaces in them', () => {
  assert.deepEqual(parseCustom('Curl 3 x 8 - 12\nSquat 2 10').exercises, [
    { name: 'Curl', sets: 3, reps: 8, maxReps: 12 },
    { name: 'Squat 2', sets: 1, reps: 10 },
  ])
})

test('the name is trimmed and kept as written', () => {
  assert.deepEqual(parseCustom('   Hanging   leg raise  3x10  ').exercises, [{ name: 'Hanging   leg raise', sets: 3, reps: 10 }])
})

test('blank lines are skipped, but counted for errors', () => {
  assert.deepEqual(parseCustom('\n  \nDips\nDips 4x10'), {
    exercises: [{ name: 'Dips', sets: 4, reps: 10 }],
    errors: [{ line: 3, message: FORMAT }],
  })
})

test('lines that are not a name and sets and reps are errors, and left out', () => {
  for (const line of ['3x10', 'Curl', 'Curl 0x10', 'Curl 3x0', 'Curl 3x12-8', 'Curl 3x10-10', 'Curl 3x10+', 'Curl 3x10 20kg']) {
    assert.deepEqual(parseCustom(line), { exercises: [], errors: [{ line: 1, message: FORMAT }] }, line)
  }
})

test('a name twice on one day is an error on the second', () => {
  assert.deepEqual(parseCustom('Curl 3x10\nCurl 2x8'), {
    exercises: [{ name: 'Curl', sets: 3, reps: 10 }],
    errors: [{ line: 2, message: '"Curl" is already on this day' }],
  })
})

const twoWeeks: Plan = {
  weeks: [1, 2].map((week) => ({
    week,
    days: [{ day: 3, lines: [{ program: '001', programDay: 1, label: 'Main Lift', blocks: [{ sets: 5, reps: 5 }] }] }],
  })),
}

test('custom exercises go after the programs lines, in every week', () => {
  const p = withCustom(twoWeeks, { 3: [{ name: 'Curl', sets: 3, reps: 8, maxReps: 12 }, { name: 'Plank', sets: 1, reps: 30 }] })
  for (const week of p.weeks) {
    assert.deepEqual(week.days[0].lines.slice(1), [
      { program: CUSTOM, programDay: 0, label: 'Curl', blocks: [{ sets: 3, reps: 8, maxReps: 12, key: `${week.week}.3.Curl.0` }] },
      { program: CUSTOM, programDay: 0, label: 'Plank', blocks: [{ sets: 1, reps: 30, key: `${week.week}.3.Plank.0` }] },
    ])
  }
})

test('custom exercises can make a training day, in order', () => {
  const p = withCustom(twoWeeks, { 1: [{ name: 'Plank', sets: 1, reps: 30 }], 5: [] })
  assert.deepEqual(p.weeks[0].days.map((d) => d.day), [1, 3])
  assert.deepEqual(p.weeks[0].days[0].lines, [{ program: CUSTOM, programDay: 0, label: 'Plank', blocks: [{ sets: 1, reps: 30, key: '1.1.Plank.0' }] }])
})

test('a plan with no weeks gets none, and the plan given is unchanged', () => {
  assert.deepEqual(withCustom({ weeks: [] }, { 1: [{ name: 'Plank', sets: 1, reps: 30 }] }), { weeks: [] })
  withCustom(twoWeeks, { 3: [{ name: 'Plank', sets: 1, reps: 30 }] })
  assert.equal(twoWeeks.weeks[0].days[0].lines.length, 1)
})

test('formatted exercises read back as they were', () => {
  const exercises = [{ name: 'Curl', sets: 3, reps: 8, maxReps: 12 }, { name: 'Squat 2', sets: 1, reps: 10 }]
  assert.equal(formatCustom(exercises), 'Curl 3x8-12\nSquat 2 1x10')
  assert.deepEqual(parseCustom(formatCustom(exercises)), { exercises, errors: [] })
})
