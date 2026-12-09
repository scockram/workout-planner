import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from '../src/parse.ts'
import { compactLayout } from '../src/layout.ts'
import { liftKey, plan, resultKey } from '../src/plan.ts'
import type { Layout, Plan, Program, Strategy } from '../src/types.ts'

const lines = (...l: string[]) => l.join('\n')
const file = (id: string) => parse(readFileSync(new URL(`../src/programs/${id}.program`, import.meta.url), 'utf8'))

// One program, id "p", in its compact layout.
const solo = (program: Program, layout: Layout = compactLayout(program)) => [{ id: 'p', program, layout }]
const firstBlocks = (p: Plan) => p.weeks[0].days[0].lines[0].blocks

test('weight is max * percent / 100, unrounded', () => {
  const p = plan(solo(parse(lines('Day 1: Week 1', 'Lift: 5x5 72.5%'))), { 'p:Lift': 201 })
  assert.equal(firstBlocks(p)[0].weight, (201 * 72.5) / 100)
})

test('blocks without a percent get no weight', () => {
  const p = plan(solo(parse(lines('Day 1: Week 1', 'Lift: 4x12'))), {})
  assert.deepEqual(firstBlocks(p), [{ sets: 4, reps: 12 }])
})

test('amrap is kept alongside the weight', () => {
  const p = plan(solo(parse(lines('Day 1: Week 1', 'Lift: 1x9+ 80%'))), { 'p:Lift': 200 })
  assert.deepEqual(firstBlocks(p), [{ sets: 1, reps: 9, percent: 80, weight: 160, amrap: true, key: '1.1.Lift.0' }])
})

test('each lift uses its own max', () => {
  const program = parse(lines('Day 1: Week 1', 'Bench: 5x5 80%', 'Squat: 5x5 80%'))
  const [bench, squat] = plan(solo(program), { 'p:Bench': 100, 'p:Squat': 200 }).weeks[0].days[0].lines
  assert.equal(bench.blocks[0].weight, 80)
  assert.equal(squat.blocks[0].weight, 160)
})

test('a percent block whose lift has no max gets no weight', () => {
  const program = parse(lines('Day 1: Week 1', 'Bench: 5x5 80%', 'Squat: 5x5 80%'))
  const [bench, squat] = plan(solo(program), { 'p:Bench': 100 }).weeks[0].days[0].lines
  assert.deepEqual(bench.blocks, [{ sets: 5, reps: 5, percent: 80, weight: 80 }])
  assert.deepEqual(squat.blocks, [{ sets: 5, reps: 5, percent: 80 }])
})

test('lines say which program and program day they come from', () => {
  const p = plan(solo(parse(lines('Day 2: Week 1', 'Lift: 1x1'))), {})
  const { program, programDay, label } = p.weeks[0].days[0].lines[0]
  assert.deepEqual({ program, programDay, label }, { program: 'p', programDay: 2, label: 'Lift' })
})

test('transposes to week -> real day, sorted numerically, with gaps left out', () => {
  const program = parse(lines(
    'Day 2: Week 1/10', 'Lift: 1x1',
    'Day 1: Week 2', 'Lift: 1x1',
    'Day 7: Week 2', 'Lift: 1x1',
  ))
  // Program days 1, 2, 7 go on real days 6, 3, 1.
  const p = plan(solo(program, { 1: 6, 2: 3, 7: 1 }), {})
  assert.deepEqual(
    p.weeks.map((w) => [w.week, w.days.map((d) => [d.day, d.lines.map((l) => l.programDay)])]),
    [[1, [[3, [2]]]], [2, [[1, [7]], [6, [1]]]], [10, [[3, [2]]]]],
  )
})

test('does not mutate the program', () => {
  const program = parse(lines('Day 1: Week 1', 'Lift: 5x5 75%'))
  const before = structuredClone(program)
  plan(solo(program), { 'p:Lift': 200 })
  assert.deepEqual(program, before)
})

test('bench_3x_basic with a main lift max of 200', () => {
  const { weeks } = plan(solo(file('001_bench_3x_basic')), { 'p:Main Lift': 200 })
  assert.deepEqual(weeks.map((w) => w.week), [1, 2, 3, 4])
  assert.deepEqual(weeks[0].days.map((d) => d.day), [1, 2, 3])

  const day1 = weeks[0].days[0].lines
  assert.deepEqual(day1[0].blocks, [{ sets: 5, reps: 5, percent: 75, weight: 150 }])
  assert.deepEqual(day1[1].blocks, [{ sets: 4, reps: 12 }])

  const day3Week4 = weeks[3].days[2].lines[0].blocks
  assert.deepEqual(day3Week4, [{ sets: 1, reps: 5, percent: 85, weight: 170, amrap: true, onSuccess: 'increase-max', key: '4.3.Main Lift.0' }])
})

test('weights are rounded with the given strategy', () => {
  const program = parse(lines('Day 1: Week 1', 'Lift: 1x1 72.5%'))
  const weightWith = (rounding?: Strategy) => firstBlocks(plan(solo(program), { 'p:Lift': 201 }, rounding))[0].weight
  assert.equal(weightWith(undefined), 145.725)
  assert.equal(weightWith('floor'), 145)
  assert.equal(weightWith('ceiling'), 147.5)
  assert.equal(weightWith('closest'), 145)
})

test('smart rounding can split a block in two, keeping its other fields', () => {
  const program = parse(lines('Day 1: Week 1', 'Lift: 5x5 72.5%'))
  assert.deepEqual(firstBlocks(plan(solo(program), { 'p:Lift': 201 }, 'smart')), [
    { sets: 4, reps: 5, percent: 72.5, weight: 145 },
    { sets: 1, reps: 5, percent: 72.5, weight: 147.5 },
  ])
})

test('smart rounding keeps AMRAP on its single set', () => {
  const program = parse(lines('Day 1: Week 1', 'Lift: 1x9+ 80%'))
  assert.deepEqual(firstBlocks(plan(solo(program), { 'p:Lift': 201 }, 'smart')), [
    { sets: 1, reps: 9, percent: 80, weight: 160, amrap: true, key: '1.1.Lift.0' },
  ])
})

const progression = parse(lines(
  'Day 1: Week 1-3',
  'Lift: 1x5+ 80% success:increase-max',
  'Day 2: Week 1-3',
  'Lift: 1x5 80%',
))
const weights = (p: Plan) => p.weeks.map((w) => w.days.map((d) => d.lines[0].blocks[0].weight))
const progress = (results: Record<string, number>, layout?: Layout, rounding?: Strategy) =>
  plan(solo(progression, layout), { 'p:Lift': 100 }, rounding, { p: results })

test('without results nothing changes', () => {
  assert.deepEqual(weights(progress({})), [[80, 80], [80, 80], [80, 80]])
})

test('a success raises the max for later days and weeks, not the AMRAP itself', () => {
  assert.deepEqual(weights(progress({ [resultKey(1, 1, 'Lift', 0)]: 5 })), [[80, 82], [82, 82], [82, 82]])
})

test('successes stack', () => {
  const results = { [resultKey(1, 1, 'Lift', 0)]: 8, [resultKey(2, 1, 'Lift', 0)]: 5 }
  assert.deepEqual(weights(progress(results)), [[80, 82], [82, 84], [84, 84]])
})

test('fewer reps than the target is not a success', () => {
  assert.deepEqual(weights(progress({ [resultKey(1, 1, 'Lift', 0)]: 4 })), [[80, 80], [80, 80], [80, 80]])
})

test('an AMRAP without an action records reps and changes nothing', () => {
  const program = parse(lines('Day 1: Week 1-2', 'Lift: 1x5+ 80%'))
  const p = plan(solo(program), { 'p:Lift': 100 }, undefined, { p: { [resultKey(1, 1, 'Lift', 0)]: 12 } })
  assert.deepEqual(weights(p), [[80], [80]])
})

test('an increase only affects its own lift', () => {
  const program = parse(lines('Day 1: Week 1-2', 'A: 1x5+ 80% success:increase-max', 'B: 1x5 80%'))
  const p = plan(solo(program), { 'p:A': 100, 'p:B': 100 }, undefined, { p: { [resultKey(1, 1, 'A', 0)]: 5 } })
  assert.deepEqual(p.weeks[1].days[0].lines.map((l) => l.blocks[0].weight), [82, 80])
})

test('the increase is applied before rounding', () => {
  const p = progress({ [resultKey(1, 1, 'Lift', 0)]: 5 }, undefined, 'closest')
  assert.equal(p.weeks[1].days[0].lines[0].blocks[0].weight, 82.5)
})

test('training order follows real days: a program day moved before the AMRAP is not raised', () => {
  // Day 2 on real day 1, Day 1 (the AMRAP) on real day 2: in week 1, Day 2 now comes first.
  const p = progress({ [resultKey(1, 1, 'Lift', 0)]: 5 }, { 1: 2, 2: 1 })
  assert.deepEqual(weights(p), [[80, 80], [82, 82], [82, 82]])
})

// Combining programs

const bench = file('001_bench_3x_basic')
const deadlift = file('003_deadlift_1x_basic')
const both = (benchLayout = compactLayout(bench), deadliftLayout = compactLayout(deadlift)) => [
  { id: 'bench', program: bench, layout: benchLayout },
  { id: 'deadlift', program: deadlift, layout: deadliftLayout },
]
const summary = (p: Plan, week = 0) =>
  p.weeks[week].days.map((d) => [d.day, d.lines.map((l) => `${l.program} ${l.programDay} ${l.label}`)])

test('two programs in their compact layouts share real day 1', () => {
  assert.deepEqual(summary(plan(both(), {})), [
    [1, ['bench 1 Main Lift', 'bench 1 Accessory 1', 'deadlift 1 Deadlift', 'deadlift 1 Accessory']],
    [2, ['bench 2 Main Lift']],
    [3, ['bench 3 Main Lift']],
  ])
})

test('within a real day, lines go in program order, then program day', () => {
  const p = plan(both({ 1: 4, 2: 4, 3: 2 }, { 1: 4 }), {})
  assert.deepEqual(summary(p), [
    [2, ['bench 3 Main Lift']],
    [4, ['bench 1 Main Lift', 'bench 1 Accessory 1', 'bench 2 Main Lift', 'deadlift 1 Deadlift', 'deadlift 1 Accessory']],
  ])
})

test('maxes and results belong to a program\'s own lift', () => {
  const a = parse(lines('Day 1: Week 1-2', 'Lift: 1x5+ 80% success:increase-max'))
  const b = parse(lines('Day 1: Week 1-2', 'Lift: 1x5 80%'))
  const selected = [{ id: 'a', program: a, layout: { 1: 1 } }, { id: 'b', program: b, layout: { 1: 1 } }]
  const p = plan(selected, { [liftKey('a', 'Lift')]: 100, [liftKey('b', 'Lift')]: 200 }, undefined, {
    a: { [resultKey(1, 1, 'Lift', 0)]: 5 },
  })
  // a's success raises a's Lift only, and b's results (none) are its own.
  assert.deepEqual(p.weeks.map((w) => w.days[0].lines.map((l) => l.blocks[0].weight)), [[80, 160], [82, 160]])
  assert.equal(liftKey('a', 'Lift'), 'a:Lift')
})

test('programs of different lengths cannot be combined', () => {
  const short = parse(lines('Day 1: Week 1', 'Lift: 5'))
  assert.throws(() => plan([...both(), { id: 's', program: short, layout: { 1: 1 } }], {}), /length/)
})

test('a layout that misses a day or leaves the week is refused', () => {
  assert.throws(() => plan(solo(bench, { 1: 1, 2: 2 }), {}), /layout/)
  assert.throws(() => plan(solo(bench, { 1: 1, 2: 2, 3: 8 }), {}), /layout/)
})

test('nothing selected plans nothing', () => {
  assert.deepEqual(plan([], {}), { weeks: [] })
})
