import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from '../src/parse.ts'
import type { Program } from '../src/types.ts'

const lines = (...l: string[]) => l.join('\n')
const mainLift = (program: Program, day: number, week: number) => mainLiftBy(program, 'Main Lift', day, week)

test('bench_3x_basic.program', async (t) => {
  const text = readFileSync(
    new URL('../src/programs/001_bench_3x_basic.program', import.meta.url),
    'utf8',
  )
  const program = parse(text)

  await t.test('days and weeks', () => {
    assert.deepEqual(program.days.map((d) => d.day), [1, 2, 3])
    for (const d of program.days) {
      assert.deepEqual(d.weeks.map((w) => w.week), [1, 2, 3, 4])
    }
  })

  await t.test('day 1 splits weeks on "/" and blocks on ","', () => {
    assert.deepEqual(mainLift(program, 1, 1), [{ sets: 5, reps: 5, percent: 75 }])
    assert.deepEqual(mainLift(program, 1, 2), [
      { sets: 4, reps: 3, percent: 80 },
      { sets: 3, reps: 6, percent: 75 },
    ])
    assert.deepEqual(mainLift(program, 1, 4), [
      { sets: 3, reps: 2, percent: 80 },
      { sets: 3, reps: 5, percent: 75 },
    ])
  })

  await t.test('one entry is expanded to every week, without a percent', () => {
    for (const week of program.days[0].weeks) {
      const accessory = week.lines.find((l) => l.label === 'Accessory 1')
      assert.deepEqual(accessory!.blocks, [{ sets: 4, reps: 12 }])
    }
  })

  await t.test('day 2 continuation lines', () => {
    assert.equal(mainLift(program, 2, 1).length, 4)
    assert.equal(mainLift(program, 2, 2).length, 5)
    assert.deepEqual(mainLift(program, 2, 3).at(-1), { sets: 2, reps: 1, percent: 90 })
    assert.deepEqual(mainLift(program, 2, 4)[0], { sets: 1, reps: 5, percent: 50 })
  })

  await t.test('day 3 sections merge, with AMRAP', () => {
    assert.deepEqual(mainLift(program, 3, 1), [
      { sets: 1, reps: 9, percent: 80, amrap: true, onSuccess: 'increase-max' },
    ])
    assert.deepEqual(mainLift(program, 3, 4), [
      { sets: 1, reps: 5, note: 'OR-MAX', percent: 85, amrap: true, onSuccess: 'increase-max' },
    ])
  })

  await t.test('a broadcast entry is not shared between weeks', () => {
    const [w1, w2] = program.days[2].weeks
    assert.notEqual(w1.lines[0].blocks[0], w2.lines[0].blocks[0])
  })
})

test('comments are stripped', () => {
  const p = parse(lines('# top', 'Day 1: Week 1 # c', 'Lift: 5x5 75% # c'))
  assert.deepEqual(mainLiftBy(p, 'Lift', 1, 1), [{ sets: 5, reps: 5, percent: 75 }])
})

test('block shorthand', () => {
  const p = parse(lines('Day 1: Week 1/2/3/4', 'Main Lift: 5 50% / 5+ 50% / 12 / 3x5 77.5%'))
  assert.deepEqual(mainLift(p, 1, 1), [{ sets: 1, reps: 5, percent: 50 }])
  assert.deepEqual(mainLift(p, 1, 2), [{ sets: 1, reps: 5, percent: 50, amrap: true }])
  assert.deepEqual(mainLift(p, 1, 3), [{ sets: 1, reps: 12 }])
  assert.deepEqual(mainLift(p, 1, 4), [{ sets: 3, reps: 5, percent: 77.5 }])
})

test('rep ranges', () => {
  const p = parse(lines('Day 1: Week 1', 'Main Lift: 4x10-12, 8-10(slow), 15'))
  assert.deepEqual(mainLift(p, 1, 1), [
    { sets: 4, reps: 10, maxReps: 12 },
    { sets: 1, reps: 8, maxReps: 10, note: 'slow' },
    { sets: 1, reps: 15 },
  ])
})

test('headers are case-insensitive', () => {
  const p = parse(lines('day 1: week 1-2', 'Lift: 1x1', 'DAY 2: WEEK 1', 'Lift: 2x2'))
  assert.deepEqual(p.days.map((d) => d.day), [1, 2])
  assert.deepEqual(p.days[0].weeks.map((w) => w.week), [1, 2])
})

test('a label that merely starts with "Day" is a label, not a header', () => {
  const p = parse(lines('Day 1: Week 1', 'Daylight Press: 5x5'))
  assert.equal(p.days[0].weeks[0].lines[0].label, 'Daylight Press')
})

test('week lists', () => {
  const p = parse(lines('Day 1: Week 1-2/4', 'Lift: 5x5'))
  assert.deepEqual(p.days[0].weeks.map((w) => w.week), [1, 2, 4])
})

test('week lists match entries in header order', () => {
  const p = parse(lines('Day 1: Week 1-2/4', 'Main Lift: 1x1 / 2x2 / 3x3'))
  assert.deepEqual(mainLift(p, 1, 1), [{ sets: 1, reps: 1 }])
  assert.deepEqual(mainLift(p, 1, 2), [{ sets: 2, reps: 2 }])
  assert.deepEqual(mainLift(p, 1, 4), [{ sets: 3, reps: 3 }])
})

test('continuation survives a comment after the slash', () => {
  const p = parse(lines('Day 1: Week 1-2', 'Lift: 1x1 / # next', '  2x2'))
  assert.deepEqual(mainLiftBy(p, 'Lift', 1, 2), [{ sets: 2, reps: 2 }])
})

function mainLiftBy(program: Program, label: string, day: number, week: number) {
  return program.days
    .find((d) => d.day === day)!
    .weeks.find((w) => w.week === week)!
    .lines.find((l) => l.label === label)!.blocks
}

test('output is sorted numerically, whatever the file order', () => {
  const p = parse(lines(
    'Day 10: Week 1', 'Lift: 1x1',
    'Day 2: Week 10', 'Lift: 1x1',
    'Day 2: Week 2', 'Lift: 1x1',
  ))
  assert.deepEqual(p.days.map((d) => d.day), [2, 10])
  assert.deepEqual(p.days[0].weeks.map((w) => w.week), [2, 10])
})

test('sections merge, and a day may have gaps', () => {
  const p = parse(lines(
    'Day 1: Week 1', 'Lift: 1x1',
    'Day 1: Week 3', 'Lift: 2x2',
  ))
  assert.deepEqual(p.days[0].weeks.map((w) => w.week), [1, 3])
})

test('different labels in the same day and week are kept in file order', () => {
  const p = parse(lines('Day 1: Week 1', 'B: 1x1', 'A: 2x2'))
  assert.deepEqual(p.days[0].weeks[0].lines.map((l) => l.label), ['B', 'A'])
})

test('errors name the line and the rule', () => {
  const cases = [
    ['3x5+ is ambiguous', lines('Day 1: Week 1', 'Lift: 3x5+ 80%'), /line 2: .*"3x5\+ 80%".*"2x5 80%, 1x5\+ 80%"/],
    ['star for AMRAP', lines('Day 1: Week 1', 'Lift: 1x5* 80%'), /line 2: .*"1x5\+ 80%"/],
    ['action without AMRAP', lines('Day 1: Week 1', 'Lift: 1x5 80% success:increase-max'), /line 2: .*needs an AMRAP/],
    ['unknown action', lines('Day 1: Week 1', 'Lift: 1x5+ success:explode'), /line 2: .*unknown action "explode".*increase-max/],
    ['unknown trigger', lines('Day 1: Week 1', 'Lift: 1x5+ failure:increase-max'), /line 2: .*unknown trigger "failure".*success/],
    ['range with percent', lines('Day 1: Week 1', 'Lift: 4x10-12 70%'), /line 2: .*range.*percent/i],
    ['range with AMRAP', lines('Day 1: Week 1', 'Lift: 1x10-12+'), /line 2: .*AMRAP.*range/i],
    ['range going down', lines('Day 1: Week 1', 'Lift: 4x12-10'), /line 2: .*range must go up/i],
    ['empty range', lines('Day 1: Week 1', 'Lift: 4x10-10'), /line 2: .*range must go up/i],
    ['wrong entry count', lines('Day 1: Week 1-4', 'Lift: 1x1 / 2x2 / 3x3'), /line 2: .*3 entries.*expected 1 or 4/],
    ['duplicate label', lines('Day 3: Week 1-3', 'Lift: 1x1', 'Day 3: Week 3', 'Lift: 2x2'), /line 4: .*already defined at line 2/],
    ['non-numeric day', lines('Day Heavy: Week 1', 'Lift: 1x1'), /line 1: .*Day/],
    ['line before any header', 'Lift: 1x1', /line 1: .*Day/],
    ['trailing slash at end of file', lines('Day 1: Week 1', 'Lift: 1x1 /'), /line 2: .*continu/i],
    ['zero sets', lines('Day 1: Week 1', 'Lift: 0x5'), /line 2: .*sets/],
    ['bad block', lines('Day 1: Week 1', 'Lift: five'), /line 2: .*"five"/],
    ['empty entry', lines('Day 1: Week 1-2', 'Lift: 1x1 / , 2x2'), /line 2: /],
    ['repeated week in header', lines('Day 1: Week 1/1', 'Lift: 1x1'), /line 1: .*week 1/i],
    ['backwards week range', lines('Day 1: Week 4-1', 'Lift: 1x1'), /line 1: /],
    ['missing label', lines('Day 1: Week 1', ': 1x1'), /line 2: .*label/i],
  ]
  for (const [name, text, pattern] of cases as [string, string, RegExp][]) {
    assert.throws(() => parse(text), pattern, name)
  }
})

test('errors report the line a continued line started on', () => {
  assert.throws(
    () => parse(lines('Day 1: Week 1-2', 'Lift: 1x1 /', '  3x5+')),
    /line 2:/,
  )
})

test('front matter declares lift options', () => {
  const p = parse(lines(
    '# options',
    'Main Lift*: Bench Press, OHP # shown by default',
    'Accessory 1: Barbell Curl',
    '---',
    '',
    'Day 1: Week 1',
    'Main Lift: 5x5 75%',
    'Accessory 1: 4x12',
  ))
  assert.deepEqual(p.lifts, [
    { label: 'Main Lift', options: ['Bench Press', 'OHP'], primary: true },
    { label: 'Accessory 1', options: ['Barbell Curl'] },
  ])
  assert.deepEqual(p.days.map((d) => d.day), [1])
})

test('lists are expanded in place, are never lifts, and can be declared after use', () => {
  const p = parse(lines(
    'Main*: Squat, Lifts[], Deadlift',
    'Lifts[]: Bench Press, More[] # not a lift, needs no body line',
    'more[]: OHP',
    'Aux: lifts[]',
    '---',
    'Day 1: Week 1',
    'Main: 5',
    'Aux: 5',
  ))
  assert.deepEqual(p.lifts, [
    { label: 'Main', options: ['Squat', 'Bench Press', 'OHP', 'Deadlift'], primary: true },
    { label: 'Aux', options: ['Bench Press', 'OHP'] },
  ])
})

test('bench_3x_advanced.program name and lifts', () => {
  const p = parse(
    readFileSync(new URL('../src/programs/002_bench_3x_advanced.program', import.meta.url), 'utf8'),
  )
  assert.equal(p.name, 'Bench 3x Advanced')
  const all = ['Bench Press', 'OHP', 'Incline DB Press']
  assert.deepEqual(p.lifts, [
    { label: 'Main Lift', options: all, primary: true },
    { label: 'Aux Lift', options: all, primary: true },
    { label: 'Accessory 1', options: ['Barbell Curl'] },
  ])
})

test('no front matter means no lifts and no name', () => {
  const p = parse(lines('Day 1: Week 1', 'Lift: 1x1'))
  assert.deepEqual(p.lifts, [])
  assert.equal('name' in p, false)
})

test('front matter names the program, and Name is never a lift', () => {
  const body = ['---', 'Day 1: Week 1', 'Lift: 1x1']
  assert.equal(parse(lines('Name:  Bench: 3x Basic  # comment', ...body)).name, 'Bench: 3x Basic')
  const p = parse(lines('Lift: A', 'name: Later Is Fine', ...body))
  assert.equal(p.name, 'Later Is Fine')
  assert.deepEqual(p.lifts, [{ label: 'Lift', options: ['A'] }])
  assert.equal('name' in parse(lines('Lift: A', ...body)), false)
})

test('body errors keep their file line numbers after front matter', () => {
  assert.throws(
    () => parse(lines('Lift: A, B', '---', 'Day 1: Week 1', 'Lift: 3x5+')),
    /line 4: /,
  )
})

test('front matter errors name the line and the rule', () => {
  const body = ['---', 'Day 1: Week 1', 'Lift: 1x1']
  const cases = [
    ['unknown special word', lines('Lift: A, *other', ...body), /line 1: .*\*other/],
    ['old *custom word', lines('Lift: A, *custom', ...body), /line 1: .*\*custom/],
    ['no options', lines('Lift: ', ...body), /line 1: .*empty/i],
    ['undefined list', lines('Lift: Nope[]', ...body), /line 1: .*"Nope\[\]".*not defined/],
    ['duplicate list', lines('L[]: A', 'l[]: B', 'Lift: L[]', ...body), /line 2: .*already defined at line 1/],
    ['unnamed list', lines('[]: A', 'Lift: A', ...body), /line 1: .*name/],
    ['primary list', lines('L*[]: A', 'Lift: L[]', ...body), /line 1: .*primary/],
    ['self-referencing list', lines('L[]: A, L[]', 'Lift: L[]', ...body), /line 1: .*refers to itself/],
    ['list cycle', lines('A[]: B[]', 'B[]: A[]', 'Lift: A[]', ...body), /refers to itself.*a\[\] -> b\[\] -> a\[\]/],
    ['cycle in an unused list', lines('A[]: B[]', 'B[]: A[]', 'Lift: X', ...body), /refers to itself/],
    ['empty option', lines('Lift: A,, B', ...body), /line 1: .*empty/i],
    ['missing label', lines(': A', ...body), /line 1: .*label/i],
    ['duplicate label', lines('Lift: A', 'Lift*: B', ...body), /line 2: .*already defined at line 1/],
    ['label unused by the body', lines('Main: A', ...body), /line 1: .*"Main".*no line/],
    ['empty name', lines('Name:', ...body), /line 1: .*name.*empty/i],
    ['name twice', lines('Name: A', 'Lift: B', 'NAME: C', ...body), /line 3: .*name already given at line 1/i],
    ['primary name', lines('Name*: A', ...body), /line 1: .*reserved/i],
  ]
  for (const [name, text, pattern] of cases as [string, string, RegExp][]) {
    assert.throws(() => parse(text), pattern, name)
  }
})

test('bench_3x_basic.program name and lifts', () => {
  const p = parse(
    readFileSync(new URL('../src/programs/001_bench_3x_basic.program', import.meta.url), 'utf8'),
  )
  assert.equal(p.name, 'Bench 3x Basic')
  assert.deepEqual(p.lifts, [
    {
      label: 'Main Lift',
      options: ['Bench Press', 'OHP', 'Incline DB Press'],
      primary: true,
    },
    { label: 'Accessory 1', options: ['Barbell Curl'] },
  ])
})

test('an AMRAP takes an action, with or without a percent', () => {
  const p = parse(lines('Day 1: Week 1', 'Lift: 1x5+ success:increase-max, 1x9+ 80%'))
  assert.deepEqual(p.days[0].weeks[0].lines[0].blocks, [
    { sets: 1, reps: 5, amrap: true, onSuccess: 'increase-max' },
    { sets: 1, reps: 9, percent: 80, amrap: true },
  ])
})

test('a note in brackets follows the reps and is kept', () => {
  const p = parse(lines('Day 1: Week 1', 'Lift: 6x3(EMOM) 60%, 1x1( MAX )+ success:increase-max, 5'))
  assert.deepEqual(p.days[0].weeks[0].lines[0].blocks, [
    { sets: 6, reps: 3, note: 'EMOM', percent: 60 },
    { sets: 1, reps: 1, note: 'MAX', amrap: true, onSuccess: 'increase-max' },
    { sets: 1, reps: 5 },
  ])
  assert.deepEqual(parse(lines('Day 1: Week 1', 'Lift: 1x5+(OR-MAX) 85%, 1x5(A-B)+')).days[0].weeks[0].lines[0].blocks, [
    { sets: 1, reps: 5, note: 'OR-MAX', percent: 85, amrap: true },
    { sets: 1, reps: 5, note: 'A-B', amrap: true },
  ])
  assert.throws(() => parse(lines('Day 1: Week 1', 'Lift: 1x5(a)+(b)')), /line 2: .*one note/)
  assert.throws(() => parse(lines('Day 1: Week 1', 'Lift: 5()')), /line 2: .*empty/)
  assert.throws(() => parse(lines('Day 1: Week 1', 'Lift: 5(a, b)')), /line 2: /)
})

test('Week alone means Day 1, and only in a one-day program', () => {
  const p = parse(lines('Week 1-2', 'Lift: 5', 'Day 1: Week 3', 'Lift: 3', 'week 4', 'Lift: 1'))
  assert.deepEqual(p.days.map((d) => [d.day, d.weeks.map((w) => w.week)]), [[1, [1, 2, 3, 4]]])
  assert.throws(
    () => parse(lines('Day 2: Week 1', 'Lift: 5', 'Week 2', 'Lift: 5')),
    /line 3: .*Day 2/,
  )
  assert.throws(() => parse(lines('Week 1/1', 'Lift: 5')), /line 1: .*twice/)
})

test('deadlift_1x_basic.program parses', () => {
  const p = parse(readFileSync(new URL('../src/programs/003_deadlift_1x_basic.program', import.meta.url), 'utf8'))
  assert.deepEqual(p.days.map((d) => d.weeks.length), [4])
  assert.deepEqual(p.days[0].weeks[3].lines[0].blocks, [{ sets: 1, reps: 1, note: 'MAX', percent: 105 }])
})

test('a program has at most 7 days, and an eighth is an error on its first header', () => {
  const days = (numbers: number[]) => lines(...numbers.flatMap((n) => [`Day ${n}: Week 1`, 'Lift: 5']))
  assert.equal(parse(days([1, 2, 3, 4, 5, 6, 7])).days.length, 7)
  assert.throws(() => parse(days([1, 2, 3, 4, 5, 6, 7, 8])), /line 15: .*7 days/)
  // The eighth day by number, wherever its header is in the file.
  assert.throws(() => parse(days([9, 1, 2, 3, 4, 5, 6, 7])), /line 1: .*Day 9/)
})

test('hints explain notes, in the front matter', () => {
  const p = parse(lines('(EMOM): Every minute, on the minute.', '---', 'Day 1: Week 1', 'Lift: 6x3(EMOM) 60%'))
  assert.deepEqual(p.hints, { EMOM: 'Every minute, on the minute.' })
  assert.deepEqual(p.lifts, [])
  assert.equal(parse(lines('Day 1: Week 1', 'Lift: 6x3(EMOM) 60%')).hints, undefined)
})

test('hint errors name the line and the rule', () => {
  const body = ['---', 'Day 1: Week 1', 'Lift: 6x3(EMOM) 60%']
  assert.throws(() => parse(lines('(EMOM):  ', ...body)), /line 1: .*empty/)
  assert.throws(() => parse(lines('(): text', ...body)), /line 1: .*empty/)
  assert.throws(() => parse(lines('(EMOM): a', '(EMOM): b', ...body)), /line 2: .*already defined at line 1/)
  assert.throws(() => parse(lines('(EROM): a', ...body)), /line 1: .*"\(EROM\)".*no note/)
})

test('an AMRAP bracket assigns a variable, and a later block reads it', () => {
  const program = parse(lines('Week 1', 'Squat: 1x[11+=>r](OR-MAX) 75% success:increase-max, 3x[r-2] 75%, 2x[r] 60%, 1x[r+1]'))
  assert.deepEqual(program.days[0].weeks[0].lines[0].blocks, [
    { sets: 1, reps: 11, note: 'OR-MAX', percent: 75, amrap: true, assign: 'r', onSuccess: 'increase-max' },
    { sets: 3, reps: { variable: 'r', offset: -2 }, percent: 75 },
    { sets: 2, reps: { variable: 'r', offset: 0 }, percent: 60 },
    { sets: 1, reps: { variable: 'r', offset: 1 } },
  ])
})

test('variable names are lowercase snake_case', () => {
  const ok = parse(lines('Week 1', 'Squat: 1x[11+=>top_set], 3x[top_set-2]'))
  assert.equal(ok.days[0].weeks[0].lines[0].blocks[0].assign, 'top_set')
  for (const bad of ['R', 'r2', '_r', 'r_', 'two__words']) {
    assert.throws(() => parse(lines('Week 1', `Squat: 1x[11+=>${bad}], 3x[${bad}]`)), /line 2/, bad)
  }
})

test('brackets are only for variables', () => {
  const bad = (block: string) => parse(lines('Week 1', `Squat: ${block}`))
  assert.throws(() => bad('1x[11+]'), /only for variables/)
  assert.throws(() => bad('1x[5]'), /only for variables/)
  assert.throws(() => bad('1x[11-2]'), /brackets hold/)
  assert.throws(() => bad('1x[11+1+=>r]'), /left of "=>"/)
  assert.throws(() => bad('1x[11+=>r], 3x[r-2-1]'), /brackets hold/)
  assert.throws(() => bad('1x[11+=>r], 3x[r-s]'), /brackets hold/)
  assert.throws(() => bad('1x[11+=>r], 3x[r]-5'), /cannot read/)
  assert.throws(() => bad('1x[11+=>r], 3x[r+]'), /brackets hold/)
})

test('an AMRAP bracket is one set and the action needs an AMRAP', () => {
  const bad = (block: string) => parse(lines('Week 1', `Squat: ${block}`))
  assert.throws(() => bad('3x[11+=>r]'), /ambiguous, use "2x11, 1x\[11\+=>r\]"/)
  assert.throws(() => bad('1x[11+=>r], 3x[r-2] success:increase-max'), /needs an AMRAP/)
})

test('a variable is assigned once, before it is read, and only in its own line', () => {
  const bad = (...block: string[]) => parse(lines('Week 1', ...block))
  assert.throws(() => bad('Squat: 3x[r-2], 1x[11+=>r]'), /"r" is read before it is assigned/)
  assert.throws(() => bad('Squat: 1x[11+=>r], 1x[11+=>r]'), /"r" is assigned twice/)
  assert.throws(() => bad('Squat: 1x[11+=>r]', 'Bench: 3x[r-2]'), /line 3: "r" is read before/)
  // Another week's entry does not see it either.
  assert.throws(() => parse(lines('Day 1: Week 1/2', 'Squat: 1x[11+=>r] / 3x[r-2]')), /"r" is read before/)
})
