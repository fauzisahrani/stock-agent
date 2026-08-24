import { describe, it, expect } from 'vitest'
import { calculateRSI } from '../services/technicals'

describe('calculateRSI', () => {
  it('returns RSI between 0 and 100', () => {
    const closes = [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 109, 108, 107, 106]
    const rsi = calculateRSI(closes)
    expect(rsi).toBeGreaterThanOrEqual(0)
    expect(rsi).toBeLessThanOrEqual(100)
  })

  it('returns 100 for all gains', () => {
    const closes = Array.from({ length: 15 }, (_, i) => 100 + i)
    const rsi = calculateRSI(closes)
    expect(rsi).toBe(100)
  })

  it('returns 0 for all losses', () => {
    const closes = Array.from({ length: 15 }, (_, i) => 100 - i)
    const rsi = calculateRSI(closes)
    expect(rsi).toBe(0)
  })
})
