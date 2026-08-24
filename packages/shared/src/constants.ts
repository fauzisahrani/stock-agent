import type { Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  capital: 20000,
  capitalUSD: 5000,
  investmentRules: [],
}

export const CACHE_TTL_MS = 5 * 60 * 1000
export const RATE_LIMIT_MS = 10 * 1000
export const BURSA_LOT_SIZE = 100
export const US_SHARE_SIZE = 1
