import { test } from 'node:test'
import assert from 'node:assert/strict'
import { repRuns, setKey, setReps } from '../src/sets.ts'

test('equal reps in a row are joined', () => {
  assert.deepEqual(repRuns([12, 12, 10]), [{ sets: 2, reps: 12 }, { sets: 1, reps: 10 }])
  assert.deepEqual(repRuns([12, 10, 12]), [{ sets: 1, reps: 12 }, { sets: 1, reps: 10 }, { sets: 1, reps: 12 }])
  assert.deepEqual(repRuns([]), [])
})

test('only the sets with reps recorded count', () => {
  const block = { sets: 4, reps: 12, key: '1.1.Curl.0' }
  const results = { [setKey('1.1.Curl.0', 0)]: 12, [setKey('1.1.Curl.0', 2)]: 12, '1.1.Curl.0': 15, [setKey('1.1.Curl.0', 9)]: 5 }
  assert.deepEqual(setReps(block, results), [12, 12])
  assert.deepEqual(setReps({ sets: 3, reps: 5 }, results), [])
  assert.deepEqual(setReps(block, undefined), [])
})

test('a set key cannot be mistaken for a block key', () => {
  assert.equal(setKey('1.1.A.0', 2), '1.1.A.0#2')
})
