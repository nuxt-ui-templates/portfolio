import { describe, expect, it } from 'vitest'
import { formatOpensAt } from '../../app/utils/marketOpening'

describe('formatOpensAt：開放時間固定顯示台北時間', () => {
  it('UTC 12:00 = 台北 20:00', () => {
    expect(formatOpensAt('2026-12-20T12:00:00.000Z')).toBe('12/20 20:00')
  })

  it('跨日：UTC 17:30 = 台北隔天 01:30', () => {
    expect(formatOpensAt('2026-12-20T17:30:00.000Z')).toBe('12/21 01:30')
  })

  it('午夜是 00:00，不是 24:00', () => {
    expect(formatOpensAt('2026-12-20T16:00:00.000Z')).toBe('12/21 00:00')
  })
})
