import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Strategy } from '../src/types.ts'
import { STEP, strategies, DEFAULT_STRATEGY, roundWeight, roundBlock } from '../src/rounding.ts'

test('the step is 2.5kg and there are four strategies', () => {
  assert.equal(STEP, 2.5)
  assert.deepEqual(strategies, ['smart', 'closest', 'floor', 'ceiling'])
})

test('floor, ceiling and closest', () => {
  assert.equal(roundWeight(146, 'floor'), 145)
  assert.equal(roundWeight(146, 'ceiling'), 147.5)
  assert.equal(roundWeight(146, 'closest'), 145)
  assert.equal(roundWeight(147, 'closest'), 147.5)
})

test('halfway rounds up for closest', () => {
  assert.equal(roundWeight(146.25, 'closest'), 147.5)
})

test('a weight already on the step is unchanged by every strategy', () => {
  for (const strategy of strategies) assert.equal(roundWeight(142.5, strategy), 142.5)
})

test('float noise does not push an exact weight to the wrong step', () => {
  const noisy = 144.99999999999997
  assert.equal(roundWeight(noisy, 'floor'), 145)
  assert.equal(roundWeight(145.00000000000003, 'ceiling'), 145)
})

test('zero stays zero', () => {
  for (const strategy of strategies) assert.equal(roundWeight(0, strategy), 0)
})

test('an unknown strategy is an error', () => {
  assert.throws(() => roundWeight(100, 'nearest' as Strategy), /strategy/)
})

test('floor, ceiling and closest keep every set at one weight', () => {
  assert.deepEqual(roundBlock(146, 5, 'floor'), [{ sets: 5, weight: 145 }])
  assert.deepEqual(roundBlock(146, 5, 'ceiling'), [{ sets: 5, weight: 147.5 }])
  assert.deepEqual(roundBlock(146, 5, 'closest'), [{ sets: 5, weight: 145 }])
})

test('smart: an exact weight is not split', () => {
  assert.deepEqual(roundBlock(145, 5, 'smart'), [{ sets: 5, weight: 145 }])
})

test('smart: splits sets between floor and ceiling, floor sets first', () => {
  // 72kg x 5 = 360kg of work. 1 x 70 + 4 x 72.5 is exactly 360.
  assert.deepEqual(roundBlock(72, 5, 'smart'), [
    { sets: 1, weight: 70 },
    { sets: 4, weight: 72.5 },
  ])
})

test('smart: a tie favours more floor sets than ceiling sets', () => {
  assert.deepEqual(roundBlock(146.25, 4, 'smart'), [
    { sets: 2, weight: 145 },
    { sets: 2, weight: 147.5 },
  ])
  assert.deepEqual(roundBlock(146.25, 3, 'smart'), [
    { sets: 2, weight: 145 },
    { sets: 1, weight: 147.5 },
  ])
  assert.deepEqual(roundBlock(146.25, 1, 'smart'), [{ sets: 1, weight: 145 }])
})

test('smart: a single set is never split', () => {
  assert.deepEqual(roundBlock(146, 1, 'smart'), [{ sets: 1, weight: 145 }])
  assert.deepEqual(roundBlock(146.5, 1, 'smart'), [{ sets: 1, weight: 147.5 }])
})

test('smart: lands as close to the exact work as any split can, ties to fewer ceiling sets', () => {
  for (let weight = 100; weight <= 200; weight += 0.7) {
    for (let sets = 1; sets <= 8; sets++) {
      const parts = roundBlock(weight, sets, 'smart')
      assert.equal(parts.reduce((n, p) => n + p.sets, 0), sets)
      assert.ok(parts.every((p) => p.sets > 0 && p.weight % STEP === 0))

      const total = parts.reduce((n, p) => n + p.sets * p.weight, 0)
      const floor = Math.floor(weight / STEP) * STEP
      const diff = (k: number) => Math.abs(sets * floor + k * STEP - sets * weight)
      let best = 0
      for (let k = 1; k <= sets; k++) if (diff(k) < diff(best) - 1e-9) best = k

      assert.ok(Math.abs(total - (sets * floor + best * STEP)) < 1e-9, `${sets}x${weight}`)
    }
  }
})

test('roundWeight with smart treats the weight as one set', () => {
  assert.equal(roundWeight(146, 'smart'), 145)
  assert.equal(roundWeight(146.5, 'smart'), 147.5)
})

test('the default strategy is closest, and is one of the strategies', () => {
  assert.equal(DEFAULT_STRATEGY, 'closest')
  assert.ok(strategies.includes(DEFAULT_STRATEGY))
})
