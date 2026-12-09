import { test } from 'node:test'
import assert from 'node:assert/strict'
import { programFiles } from '../src/programFiles.ts'

test('a program file is keyed by its number, with its slug and text', () => {
  assert.deepEqual(programFiles({ './001_bench_3x_basic.program': 'a', './012_squat.program': 'b' }), {
    '001': { slug: 'bench_3x_basic', text: 'a' },
    '012': { slug: 'squat', text: 'b' },
  })
})

test('a file name without a three-digit number is an error', () => {
  for (const path of ['./bench.program', './01_bench.program', './0001_bench.program', './001bench.program', './001_.program']) {
    assert.throws(() => programFiles({ [path]: '' }), /three-digit number/, path)
  }
})

test('two files with the same number are an error', () => {
  assert.throws(() => programFiles({ './001_a.program': '', './001_b.program': '' }), /001.*twice|both/)
})
