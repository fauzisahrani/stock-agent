import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryCache } from '../cache'

describe('MemoryCache', () => {
  let cache: MemoryCache<string>

  beforeEach(() => {
    cache = new MemoryCache<string>(1000) // 1s TTL
  })

  it('returns undefined for missing keys', () => {
    expect(cache.get('missing')).toBeUndefined()
  })

  it('stores and retrieves values', () => {
    cache.set('key', 'value')
    expect(cache.get('key')).toBe('value')
  })

  it('expires entries after TTL', () => {
    vi.useFakeTimers()
    cache.set('key', 'value')
    vi.advanceTimersByTime(1001)
    expect(cache.get('key')).toBeUndefined()
    vi.useRealTimers()
  })
})
