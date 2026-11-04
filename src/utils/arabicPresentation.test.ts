import { describe, expect, it } from 'vitest'
import {
  formatLocalDateTime,
  formatNumber,
  getRequestStatusLabel,
  getRoleLabel,
} from './arabicPresentation'

describe('Arabic presentation helpers', () => {
  it('maps stored role and status values to Arabic labels', () => {
    expect(getRoleLabel('Administrator')).toBe('مدير النظام')
    expect(getRequestStatusLabel('pending')).toBe('قيد الانتظار')
  })

  it('formats counts and timestamps with Arabic locale conventions', () => {
    expect(formatNumber(1234)).toContain('١')
    expect(formatLocalDateTime('2026-10-01T11:00:00.000Z')).toMatch(
      /[٠-٩]/,
    )
  })
})
