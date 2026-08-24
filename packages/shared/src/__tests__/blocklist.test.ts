import { describe, it, expect } from 'vitest'
import { isBlocked } from '../blocklist'

describe('isBlocked', () => {
  it('blocks forex terms', () => {
    expect(isBlocked('forex')).toBe(true)
    expect(isBlocked('FOREX')).toBe(true)
  })

  it('blocks warrant suffixes', () => {
    expect(isBlocked('GENM-WA')).toBe(true)
    expect(isBlocked('TOPGLOV-WB')).toBe(true)
    expect(isBlocked('ABC-WF')).toBe(true)
  })

  it('does not block valid tickers with similar substrings', () => {
    expect(isBlocked('WASEONG')).toBe(false)
    expect(isBlocked('OPTIONAL')).toBe(false)
  })

  it('blocks structured warrants', () => {
    expect(isBlocked('CIMB-C1')).toBe(true)
    expect(isBlocked('GENM-H2')).toBe(true)
  })

  it('allows valid tickers', () => {
    expect(isBlocked('PETDAG')).toBe(false)
    expect(isBlocked('MAYBANK')).toBe(false)
  })
})
