import { expect, test } from 'bun:test'

import { normalizeStudyCustomBoard } from '../../../app/features/study/public/url.ts'

test('Study custom board accepts complete flop, turn, and river codes and normalizes case and spaces', () => {
  expect(normalizeStudyCustomBoard('  aS\tKh\n2D  ')).toBe('AsKh2d')
  expect(normalizeStudyCustomBoard('As Kh 2d TC')).toBe('AsKh2dTc')
  expect(normalizeStudyCustomBoard('2C 7d jH Ks qC')).toBe('2c7dJhKsQc')
})

test('Study custom board rejects duplicate, incomplete, invalid, and extra cards', () => {
  for (const invalid of ['', 'AsAs', 'AsAhAdAs', 'aS Ah AS', 'AsKd Q', 'AsKh2dJx', 'AsKh2dJc9s7d']) {
    expect(normalizeStudyCustomBoard(invalid)).toBeUndefined()
  }
})
