import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeDiff } from './diff.js'

test('identical text is all unchanged', () => {
  assert.deepEqual(computeDiff('a\nb', 'a\nb'), [
    { type: 'unchanged', value: 'a' },
    { type: 'unchanged', value: 'b' },
  ])
})

test('a new line is marked added', () => {
  assert.deepEqual(computeDiff('a', 'a\nb'), [
    { type: 'unchanged', value: 'a' },
    { type: 'added', value: 'b' },
  ])
})

test('a deleted line is marked removed', () => {
  assert.deepEqual(computeDiff('a\nb', 'a'), [
    { type: 'unchanged', value: 'a' },
    { type: 'removed', value: 'b' },
  ])
})

test('a changed line is removed then added', () => {
  assert.deepEqual(computeDiff('a\nb', 'a\nc'), [
    { type: 'unchanged', value: 'a' },
    { type: 'removed', value: 'b' },
    { type: 'added', value: 'c' },
  ])
})
