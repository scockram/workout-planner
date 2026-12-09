import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from '../src/parse.ts'
import { plan } from '../src/plan.ts'
import type { Strategy } from '../src/types.ts'

const lines = (...l: string[]) => l.join('\n')

test('weight is max * percent / 100, unrounded', () => {
  const p = plan(parse(lines('Day 1: Week 1', 'Lift: 5x5 72.5%')), { Lift: 201 })
  assert.equal(p.weeks[0].days[0].lines[0].blocks[0].weight, (201 * 72.5) / 100)
})

test('blocks without a percent get no weight', () => {
  const p = plan(parse(lines('Day 1: Week 1', 'Lift: 4x12')), {})
  assert.deepEqual(p.weeks[0].days[0].lines[0].blocks, [{ sets: 4, reps: 12 }])
})

test('amrap is kept alongside the weight', () => {
  const p = plan(parse(lines('Day 1: Week 1', 'Lift: 1x9* 80%')), { Lift: 200 })
  assert.deepEqual(p.weeks[0].days[0].lines[0].blocks, [
    { sets: 1, reps: 9, percent: 80, weight: 160, amrap: true },
  ])
})

test('each lift uses its own max', () => {
  const program = parse(lines('Day 1: Week 1', 'Bench: 5x5 80%', 'Squat: 5x5 80%'))
  const [bench, squat] = plan(program, { Bench: 100, Squat: 200 }).weeks[0].days[0].lines
  assert.equal(bench.blocks[0].weight, 80)
  assert.equal(squat.blocks[0].weight, 160)
})

test('a percent block whose lift has no max gets no weight', () => {
  const program = parse(lines('Day 1: Week 1', 'Bench: 5x5 80%', 'Squat: 5x5 80%'))
  const [bench, squat] = plan(program, { Bench: 100 }).weeks[0].days[0].lines
  assert.deepEqual(bench.blocks, [{ sets: 5, reps: 5, percent: 80, weight: 80 }])
  assert.deepEqual(squat.blocks, [{ sets: 5, reps: 5, percent: 80 }])
})

test('transposes to week -> day, sorted numerically, with gaps left out', () => {
  const p = plan(
    parse(lines(
      'Day 2: Week 1/10', 'Lift: 1x1',
      'Day 1: Week 2', 'Lift: 1x1',
      'Day 10: Week 2', 'Lift: 1x1',
    )),
    {},
  )
  assert.deepEqual(
    p.weeks.map((w) => [w.week, w.days.map((d) => d.day)]),
    [[1, [2]], [2, [1, 10]], [10, [2]]],
  )
})

test('does not mutate the program', () => {
  const program = parse(lines('Day 1: Week 1', 'Lift: 5x5 75%'))
  const before = structuredClone(program)
  plan(program, { Lift: 200 })
  assert.deepEqual(program, before)
})

test('bench_3x_basic with a main lift max of 200', () => {
  const program = parse(
    readFileSync(new URL('../src/programs/bench_3x_basic.program', import.meta.url), 'utf8'),
  )
  const { weeks } = plan(program, { 'Main Lift': 200 })
  assert.deepEqual(weeks.map((w) => w.week), [1, 2, 3, 4])
  assert.deepEqual(weeks[0].days.map((d) => d.day), [1, 2, 3])

  const day1 = weeks[0].days[0].lines
  assert.deepEqual(day1[0].blocks, [{ sets: 5, reps: 5, percent: 75, weight: 150 }])
  assert.deepEqual(day1[1].blocks, [{ sets: 4, reps: 12 }])

  const day3Week4 = weeks[3].days[2].lines[0].blocks
  assert.deepEqual(day3Week4, [{ sets: 1, reps: 5, percent: 85, weight: 170, amrap: true }])
})

test('weights are rounded with the given strategy', () => {
  const program = parse(lines('Day 1: Week 1', 'Lift: 1x1 72.5%'))
  const weightWith = (rounding?: Strategy) =>
    plan(program, { Lift: 201 }, rounding).weeks[0].days[0].lines[0].blocks[0].weight
  assert.equal(weightWith(undefined), 145.725)
  assert.equal(weightWith('floor'), 145)
  assert.equal(weightWith('ceiling'), 147.5)
  assert.equal(weightWith('closest'), 145)
})

test('smart rounding can split a block in two, keeping its other fields', () => {
  const program = parse(lines('Day 1: Week 1', 'Lift: 5x5 72.5%'))
  const { blocks } = plan(program, { Lift: 201 }, 'smart').weeks[0].days[0].lines[0]
  assert.deepEqual(blocks, [
    { sets: 4, reps: 5, percent: 72.5, weight: 145 },
    { sets: 1, reps: 5, percent: 72.5, weight: 147.5 },
  ])
})

test('smart rounding keeps AMRAP on its single set', () => {
  const program = parse(lines('Day 1: Week 1', 'Lift: 1x9* 80%'))
  const { blocks } = plan(program, { Lift: 201 }, 'smart').weeks[0].days[0].lines[0]
  assert.deepEqual(blocks, [{ sets: 1, reps: 9, percent: 80, weight: 160, amrap: true }])
})
