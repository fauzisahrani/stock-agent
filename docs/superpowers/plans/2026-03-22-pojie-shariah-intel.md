# Pojie's Shariah Intel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Shariah-compliant stock analysis tool that scrapes Bursa Malaysia data and uses Gemini 2.0 Flash for Buy/Wait decisions.

**Architecture:** Turborepo monorepo with Hono backend (scraping + AI pipeline) and Next.js 15 frontend. Shared types package for cross-app contracts.

**Tech Stack:** TypeScript, Hono, Playwright, yahoo-finance2, @google/generative-ai, Next.js 15, Tailwind CSS v4

**Spec:** `docs/superpowers/specs/2026-03-22-pojie-shariah-intel-design.md`

---

## File Map

### `packages/shared/`
| File | Responsibility |
|---|---|
| `src/types.ts` | `TickerData`, `Verdict`, `Settings`, `SSEEvent` types |
| `src/blocklist.ts` | Blocked terms array + `isBlocked()` matcher |
| `src/constants.ts` | Default settings values, ASB benchmark |
| `package.json` | Package config |
| `tsconfig.json` | TypeScript config |

### `apps/server/`
| File | Responsibility |
|---|---|
| `src/index.ts` | Hono app entry, CORS, routes |
| `src/config.ts` | Env var loading (`GEMINI_API_KEY`) |
| `src/cache.ts` | In-memory TTL cache |
| `src/scrapers/browser.ts` | Shared Playwright browser singleton with graceful shutdown |
| `src/scrapers/klsescreener.ts` | Playwright scraper for fundamentals + news |
| `src/scrapers/mplusonline.ts` | Fallback Playwright scraper |
| `src/services/technicals.ts` | yahoo-finance2 wrapper for RSI/volume |
| `src/services/gemini.ts` | Gemini streaming + system prompt builder |
| `src/services/settings.ts` | Read/write `settings.json` |
| `src/routes/search.ts` | `/api/search` — ticker autocomplete |
| `src/routes/analyze.ts` | `/api/analyze/:ticker` — full SSE pipeline |
| `src/routes/settings.ts` | `/api/settings` — GET/PUT settings |
| `settings.json` | Persisted user settings |
| `package.json` | Package config |
| `tsconfig.json` | TypeScript config |

### `apps/web/`
| File | Responsibility |
|---|---|
| `src/app/layout.tsx` | Root layout, dark theme, fonts |
| `src/app/page.tsx` | Single-page dashboard composition |
| `src/components/TickerSearch.tsx` | Search bar + debounced autocomplete |
| `src/components/ShariahBanner.tsx` | Green/red compliance banner |
| `src/components/DataGrid.tsx` | Price, RSI, DY grid |
| `src/components/AiVerdict.tsx` | Terminal-style streaming display |
| `src/components/AsbTracker.tsx` | Safe Zone vs Growth Zone bar |
| `src/components/NonCompliantOverlay.tsx` | Red blocking overlay |
| `src/hooks/useAnalysis.ts` | SSE connection hook with AbortController |
| `src/lib/api.ts` | Fetch helpers for search/settings |
| `tailwind.config.ts` | Slate/emerald theme config |
| `next.config.ts` | API proxy to Hono |
| `package.json` | Package config |
| `tsconfig.json` | TypeScript config |

### Root
| File | Responsibility |
|---|---|
| `turbo.json` | Turborepo pipeline config |
| `pnpm-workspace.yaml` | Workspace definitions |
| `package.json` | Root scripts |
| `.env` | `GEMINI_API_KEY` |
| `.gitignore` | Standard ignores |

---

## Task 1: Monorepo Scaffolding

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.gitignore`, `.env`
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`
- Create: `apps/server/package.json`, `apps/server/tsconfig.json`
- Create: `apps/web/package.json` (via create-next-app)

- [ ] **Step 1: Initialize root package.json**

```json
{
  "name": "pojie-shariah-intel",
  "private": true,
  "scripts": {
    "dev": "turbo dev",
    "build": "turbo build",
    "test": "turbo test"
  },
  "devDependencies": {
    "turbo": "^2",
    "typescript": "^5"
  },
  "packageManager": "pnpm@9.15.0"
}
```

- [ ] **Step 2: Create pnpm-workspace.yaml**

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

- [ ] **Step 3: Create turbo.json**

```json
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "dev": {
      "persistent": true,
      "cache": false
    },
    "build": {
      "dependsOn": ["^build"],
      "outputs": [".next/**", "dist/**"]
    },
    "test": {
      "dependsOn": ["^build"]
    }
  }
}
```

- [ ] **Step 4: Create .gitignore**

```
node_modules/
.next/
dist/
.env
.turbo/
```

- [ ] **Step 5: Create .env template**

```
GEMINI_API_KEY=your_key_here
```

- [ ] **Step 6: Scaffold shared package**

Create `packages/shared/package.json`:
```json
{
  "name": "@pojie/shared",
  "version": "0.0.0",
  "private": true,
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "scripts": {
    "test": "vitest run"
  },
  "devDependencies": {
    "vitest": "^3"
  }
}
```

Create `packages/shared/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "declaration": true,
    "outDir": "dist"
  },
  "include": ["src"]
}
```

- [ ] **Step 7: Scaffold server package**

Create `apps/server/package.json`:
```json
{
  "name": "@pojie/server",
  "version": "0.0.0",
  "private": true,
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "test": "vitest run"
  },
  "dependencies": {
    "@pojie/shared": "workspace:*",
    "hono": "^4",
    "@hono/node-server": "^1",
    "playwright": "^1",
    "yahoo-finance2": "^2",
    "@google/generative-ai": "^0.21",
    "dotenv": "^16"
  },
  "devDependencies": {
    "tsx": "^4",
    "vitest": "^3",
    "@types/node": "^22"
  }
}
```

Create `apps/server/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src"]
}
```

- [ ] **Step 8: Scaffold Next.js app**

Run: `cd apps && pnpm create next-app@latest web --typescript --tailwind --eslint --app --src-dir --no-import-alias --use-pnpm`

Then add to `apps/web/package.json` dependencies:
```json
"@pojie/shared": "workspace:*"
```

- [ ] **Step 9: Install all dependencies**

Run: `pnpm install`

- [ ] **Step 10: Verify monorepo**

Run: `pnpm turbo build --dry-run`
Expected: All 3 packages listed in task graph.

- [ ] **Step 11: Commit**

```
feat: scaffold monorepo with shared, server, and web packages
```

---

## Task 2: Shared Package — Types, Blocklist, Constants

**Files:**
- Create: `packages/shared/src/types.ts`
- Create: `packages/shared/src/blocklist.ts`
- Create: `packages/shared/src/constants.ts`
- Create: `packages/shared/src/index.ts`
- Create: `packages/shared/src/__tests__/blocklist.test.ts`

- [ ] **Step 1: Write failing test for blocklist**

Create `packages/shared/src/__tests__/blocklist.test.ts`:
```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/shared && pnpm vitest run`
Expected: FAIL — `isBlocked` not found

- [ ] **Step 3: Create types.ts**

```ts
export interface TickerData {
  ticker: string
  shariah: boolean
  price: number
  dy: number
  eps: number
  pe: number
  rsi: number
  volume: number
  news: { headline: string; source: string }[]
  scrapedAt: string
}

export interface Verdict {
  decision: 'BUY' | 'WAIT'
  lots: number | null
  totalCost: number | null
  rationale: string
  sentiment: 'Positive' | 'Neutral' | 'Negative'
  rsiSignal: 'Potential Entry' | 'Neutral' | 'High Risk/Overbought'
}

export interface Settings {
  asbBalance: number
  stockCapital: number
  asbBenchmark: number
}

export type SSEEvent =
  | { type: 'metadata'; data: TickerData }
  | { type: 'chunk'; text: string }
  | { type: 'verdict'; data: Verdict }
  | { type: 'blocked'; reason: string }
  | { type: 'error'; message: string }

export interface SearchResult {
  ticker: string
  name: string
  code: string
}
```

- [ ] **Step 4: Create constants.ts**

```ts
import type { Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  asbBalance: 30600,
  stockCapital: 13400,
  asbBenchmark: 5.5,
}

export const CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes
export const RATE_LIMIT_MS = 60 * 1000     // 1 minute per ticker
export const BURSA_LOT_SIZE = 100
```

- [ ] **Step 5: Create blocklist.ts**

```ts
const WORD_TERMS = [
  'forex', 'fx', 'currency pair', 'pip',
  'option', 'call option', 'put option', 'strike price',
  'warrant',
]

const SUFFIX_TERMS = [
  '-wa', '-wb', '-wc', '-wd', '-we', '-wf',
  '-c', '-h',
]

export function isBlocked(input: string): boolean {
  const lower = input.toLowerCase()

  for (const suffix of SUFFIX_TERMS) {
    // Match suffix followed by optional digits (e.g., -C1, -H2)
    const regex = new RegExp(`${suffix.replace('-', '\\-')}\\d*$`, 'i')
    if (regex.test(lower)) return true
  }

  for (const term of WORD_TERMS) {
    const regex = new RegExp(`\\b${term}\\b`, 'i')
    if (regex.test(lower)) return true
  }

  return false
}
```

- [ ] **Step 6: Create index.ts barrel export**

```ts
export * from './types'
export * from './blocklist'
export * from './constants'
```

- [ ] **Step 7: Run tests to verify they pass**

Run: `cd packages/shared && pnpm vitest run`
Expected: All tests PASS

- [ ] **Step 8: Commit**

```
feat: add shared types, blocklist with matching, and constants
```

---

## Task 3: Server — Config, Cache, and Settings Service

**Files:**
- Create: `apps/server/src/config.ts`
- Create: `apps/server/src/cache.ts`
- Create: `apps/server/src/services/settings.ts`
- Create: `apps/server/settings.json`
- Create: `apps/server/src/__tests__/cache.test.ts`

- [ ] **Step 1: Write failing test for cache**

Create `apps/server/src/__tests__/cache.test.ts`:
```ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/server && pnpm vitest run`
Expected: FAIL — `MemoryCache` not found

- [ ] **Step 3: Create config.ts**

```ts
import { config as dotenvConfig } from 'dotenv'
import { resolve } from 'path'

// Load .env from monorepo root
dotenvConfig({ path: resolve(import.meta.dirname, '../../../.env') })

export const config = {
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  port: parseInt(process.env.PORT || '3001', 10),
}
```

- [ ] **Step 4: Create cache.ts**

```ts
interface CacheEntry<T> {
  value: T
  expiresAt: number
}

export class MemoryCache<T> {
  private store = new Map<string, CacheEntry<T>>()

  constructor(private ttlMs: number) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key)
    if (!entry) return undefined
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key)
      return undefined
    }
    return entry.value
  }

  set(key: string, value: T): void {
    this.store.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs,
    })
  }

  has(key: string): boolean {
    return this.get(key) !== undefined
  }
}
```

- [ ] **Step 5: Create settings service**

Create `apps/server/settings.json`:
```json
{
  "asbBalance": 30600,
  "stockCapital": 13400,
  "asbBenchmark": 5.5
}
```

Create `apps/server/src/services/settings.ts`:
```ts
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Settings } from '@pojie/shared'
import { DEFAULT_SETTINGS } from '@pojie/shared'

const SETTINGS_PATH = join(import.meta.dirname, '../../settings.json')

export function getSettings(): Settings {
  try {
    const raw = readFileSync(SETTINGS_PATH, 'utf-8')
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function updateSettings(partial: Partial<Settings>): Settings {
  const current = getSettings()
  const updated = { ...current, ...partial }
  writeFileSync(SETTINGS_PATH, JSON.stringify(updated, null, 2))
  return updated
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `cd apps/server && pnpm vitest run`
Expected: All tests PASS

- [ ] **Step 7: Commit**

```
feat: add config, in-memory cache, and settings service
```

---

## Task 4: Install Playwright & Create Shared Browser Module

**Files:**
- Create: `apps/server/src/scrapers/browser.ts`

- [ ] **Step 1: Install Playwright Chromium**

Run: `cd apps/server && npx playwright install chromium`

- [ ] **Step 2: Create shared browser singleton**

Create `apps/server/src/scrapers/browser.ts`:
```ts
import { chromium, type Browser } from 'playwright'

let browser: Browser | null = null

export async function getBrowser(): Promise<Browser> {
  if (!browser) {
    browser = await chromium.launch({ headless: true })
  }
  return browser
}

export async function closeBrowser(): Promise<void> {
  if (browser) {
    await browser.close()
    browser = null
  }
}
```

- [ ] **Step 3: Commit**

```
feat: add shared Playwright browser singleton
```

---

## Task 5: Server — klsescreener Scraper

**Files:**
- Create: `apps/server/src/scrapers/klsescreener.ts`

- [ ] **Step 1: Create klsescreener scraper**

```ts
import { getBrowser } from './browser'

export interface KlseScraperResult {
  ticker: string
  price: number
  dy: number
  eps: number
  pe: number
  shariah: boolean
  news: { headline: string; source: string }[]
}

export async function scrapeKlse(ticker: string): Promise<KlseScraperResult | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(`https://www.klsescreener.com/v2/stocks/view/${ticker}`, {
      waitUntil: 'networkidle',
      timeout: 15000,
    })

    // Check if page has valid stock data
    const notFound = await page.locator('text=Stock not found').count()
    if (notFound > 0) return null

    // Extract fundamentals from the stock info table
    const price = await extractNumber(page, 'Last Price', 'Price')
    const dy = await extractNumber(page, 'DY')
    const eps = await extractNumber(page, 'EPS')
    const pe = await extractNumber(page, 'PE')

    // Check for Shariah compliance symbol
    const pageText = await page.textContent('body') || ''
    const shariah = pageText.includes('○') || pageText.toLowerCase().includes('shariah')

    // Extract news headlines
    const newsElements = await page.locator('.news-item, .article-title, [class*="news"]').all()
    const news: { headline: string; source: string }[] = []
    for (const el of newsElements.slice(0, 3)) {
      const headline = (await el.textContent())?.trim()
      if (headline) {
        news.push({ headline, source: 'klsescreener' })
      }
    }

    return {
      ticker: ticker.toUpperCase(),
      price: price ?? 0,
      dy: dy ?? 0,
      eps: eps ?? 0,
      pe: pe ?? 0,
      shariah,
      news,
    }
  } catch (error) {
    console.error(`klsescreener scrape failed for ${ticker}:`, error)
    return null
  } finally {
    await page.close()
  }
}

async function extractNumber(page: any, ...labels: string[]): Promise<number | null> {
  for (const label of labels) {
    try {
      // Try to find a table cell or element with the label, then get the adjacent value
      const el = await page.locator(`text=${label}`).first()
      if (await el.count() === 0) continue

      // Get parent row or sibling with the numeric value
      const parent = el.locator('..')
      const text = await parent.textContent() || ''
      const match = text.match(/[\d]+\.[\d]+|[\d]+/)
      if (match) return parseFloat(match[0])
    } catch {
      continue
    }
  }
  return null
}

export async function searchKlse(query: string): Promise<{ ticker: string; name: string; code: string }[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(`https://www.klsescreener.com/v2/stocks?search=${encodeURIComponent(query)}`, {
      waitUntil: 'networkidle',
      timeout: 10000,
    })

    const results: { ticker: string; name: string; code: string }[] = []
    const rows = await page.locator('table tbody tr').all()

    for (const row of rows.slice(0, 10)) {
      const cells = await row.locator('td').all()
      if (cells.length >= 2) {
        const ticker = (await cells[0].textContent())?.trim() || ''
        const name = (await cells[1].textContent())?.trim() || ''
        // Extract stock code from the link href if available
        const link = await row.locator('a').first().getAttribute('href') || ''
        const codeMatch = link.match(/\/(\d+)$/) || ticker.match(/\((\d+)\)/)
        const code = codeMatch ? codeMatch[1] : ''

        if (ticker) {
          results.push({ ticker, name, code })
        }
      }
    }

    return results
  } catch (error) {
    console.error('klsescreener search failed:', error)
    return []
  } finally {
    await page.close()
  }
}
```

- [ ] **Step 2: Manual smoke test**

Run: `cd apps/server && npx tsx -e "import { searchKlse } from './src/scrapers/klsescreener'; searchKlse('PETDAG').then(r => console.log(JSON.stringify(r, null, 2))).catch(console.error)"`

Inspect output — verify it returns ticker results. The DOM selectors may need adjustment based on actual klsescreener HTML structure. Refine selectors as needed.

- [ ] **Step 3: Commit**

```
feat: add klsescreener Playwright scraper for fundamentals and search
```

---

## Task 6: Server — mplusonline Fallback Scraper

**Files:**
- Create: `apps/server/src/scrapers/mplusonline.ts`

- [ ] **Step 1: Create mplusonline fallback scraper**

```ts
import { getBrowser } from './browser'

export interface MplusScraperResult {
  ticker: string
  price: number
  dy: number
  eps: number
  pe: number
  shariah: boolean
  news: { headline: string; source: string }[]
}

export async function scrapeMplus(ticker: string): Promise<MplusScraperResult | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(`https://www.mplusonline.com/Quote/${ticker}`, {
      waitUntil: 'networkidle',
      timeout: 15000,
    })

    // Extract data — selectors will need refinement based on actual DOM
    const bodyText = await page.textContent('body') || ''

    const priceMatch = bodyText.match(/Last\s*(?:Price)?[:\s]*([\d.]+)/)
    const dyMatch = bodyText.match(/DY[:\s]*([\d.]+)/)
    const epsMatch = bodyText.match(/EPS[:\s]*([\d.]+)/)
    const peMatch = bodyText.match(/PE[:\s]*([\d.]+)/)
    const shariah = bodyText.includes('○') || bodyText.toLowerCase().includes('shariah compliant')

    return {
      ticker: ticker.toUpperCase(),
      price: priceMatch ? parseFloat(priceMatch[1]) : 0,
      dy: dyMatch ? parseFloat(dyMatch[1]) : 0,
      eps: epsMatch ? parseFloat(epsMatch[1]) : 0,
      pe: peMatch ? parseFloat(peMatch[1]) : 0,
      shariah,
      news: [], // mplus doesn't have ticker-specific news easily
    }
  } catch (error) {
    console.error(`mplusonline scrape failed for ${ticker}:`, error)
    return null
  } finally {
    await page.close()
  }
}
```

- [ ] **Step 2: Commit**

```
feat: add mplusonline fallback scraper
```

---

## Task 7: Server — Technicals Service (yahoo-finance2)

**Files:**
- Create: `apps/server/src/services/technicals.ts`
- Create: `apps/server/src/__tests__/technicals.test.ts`

- [ ] **Step 1: Write failing test**

Create `apps/server/src/__tests__/technicals.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { calculateRSI } from '../services/technicals'

describe('calculateRSI', () => {
  it('returns RSI between 0 and 100', () => {
    // 14 price changes: 10 gains of 1, 4 losses of 1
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/server && pnpm vitest run`
Expected: FAIL — `calculateRSI` not found

- [ ] **Step 3: Create technicals service**

```ts
import yahooFinance from 'yahoo-finance2'

export interface TechnicalData {
  rsi: number
  volume: number
}

export function calculateRSI(closes: number[], period: number = 14): number {
  if (closes.length < period + 1) return 50 // default neutral

  const changes = closes.slice(1).map((c, i) => c - closes[i])
  const gains = changes.map(c => (c > 0 ? c : 0))
  const losses = changes.map(c => (c < 0 ? Math.abs(c) : 0))

  let avgGain = gains.slice(0, period).reduce((a, b) => a + b, 0) / period
  let avgLoss = losses.slice(0, period).reduce((a, b) => a + b, 0) / period

  for (let i = period; i < changes.length; i++) {
    avgGain = (avgGain * (period - 1) + gains[i]) / period
    avgLoss = (avgLoss * (period - 1) + losses[i]) / period
  }

  if (avgLoss === 0) return 100
  const rs = avgGain / avgLoss
  return Math.round((100 - 100 / (1 + rs)) * 100) / 100
}

export async function getTechnicals(yahooTicker: string): Promise<TechnicalData | null> {
  try {
    const endDate = new Date()
    const startDate = new Date()
    startDate.setDate(startDate.getDate() - 30) // 30 days for RSI calculation

    const result = await yahooFinance.historical(yahooTicker, {
      period1: startDate,
      period2: endDate,
    })

    if (!result || result.length < 15) return null

    const closes = result.map(r => r.close)
    const rsi = calculateRSI(closes)
    const volume = result[result.length - 1].volume

    return { rsi, volume }
  } catch (error) {
    console.error(`yahoo-finance2 failed for ${yahooTicker}:`, error)
    return null
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd apps/server && pnpm vitest run`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```
feat: add technicals service with RSI calculation and yahoo-finance2
```

---

## Task 8: Server — Gemini Streaming Service

**Files:**
- Create: `apps/server/src/services/gemini.ts`
- Create: `apps/server/src/__tests__/gemini.test.ts`

- [ ] **Step 1: Write failing test for parseVerdict**

Create `apps/server/src/__tests__/gemini.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { parseVerdict } from '../services/gemini'

describe('parseVerdict', () => {
  it('parses valid BUY verdict from markdown JSON block', () => {
    const text = `> Analysis complete
\`\`\`json
{"decision":"BUY","lots":54,"totalCost":13230,"rationale":"DY beats ASB","sentiment":"Positive","rsiSignal":"Potential Entry"}
\`\`\``
    const result = parseVerdict(text)
    expect(result).toEqual({
      decision: 'BUY',
      lots: 54,
      totalCost: 13230,
      rationale: 'DY beats ASB',
      sentiment: 'Positive',
      rsiSignal: 'Potential Entry',
    })
  })

  it('returns null for text without JSON block', () => {
    expect(parseVerdict('just some text')).toBeNull()
  })

  it('defaults missing fields', () => {
    const text = '```json\n{"decision":"WAIT"}\n```'
    const result = parseVerdict(text)
    expect(result?.decision).toBe('WAIT')
    expect(result?.lots).toBeNull()
    expect(result?.sentiment).toBe('Neutral')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd apps/server && pnpm vitest run`
Expected: FAIL — `parseVerdict` not found

- [ ] **Step 3: Create Gemini service**

```ts
import { GoogleGenerativeAI } from '@google/generative-ai'
import { config } from '../config'
import { getSettings } from './settings'
import type { TickerData, Verdict } from '@pojie/shared'
import { BURSA_LOT_SIZE } from '@pojie/shared'

const genAI = new GoogleGenerativeAI(config.geminiApiKey)

function buildSystemPrompt(): string {
  const settings = getSettings()
  return `You are a Shariah Investment Engine. You provide analysis for Bursa Malaysia stocks.

Rules:
1. If Shariah is False, block the analysis immediately and state the stock is non-compliant.
2. Compare Dividend Yield (DY) against the ${settings.asbBenchmark}% ASB benchmark. State whether DY beats or underperforms ASB.
3. Check RSI: If <40, flag as "Potential Entry". If 40-70, flag as "Neutral". If >70, flag as "High Risk/Overbought".
4. Summarize news sentiment as Positive, Neutral, or Negative based on headlines provided.
5. Calculate position sizing: The user has RM${settings.stockCapital.toLocaleString()} capital. Bursa lot size is ${BURSA_LOT_SIZE} shares. Calculate max lots affordable and total cost.
6. Output a final Decision: BUY (with lot count and total cost) or WAIT (with reason).

Format your response as a terminal-style readout with > prefix on each line. End with a structured JSON block wrapped in \`\`\`json tags containing: { "decision", "lots", "totalCost", "rationale", "sentiment", "rsiSignal" }`
}

export async function* streamAnalysis(data: TickerData): AsyncGenerator<string> {
  const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' })

  const prompt = `Analyze this Bursa Malaysia stock:

Ticker: ${data.ticker}
Shariah Compliant: ${data.shariah}
Price: RM${data.price}
Dividend Yield: ${data.dy}%
EPS: ${data.eps}
PE Ratio: ${data.pe}
RSI (14-day): ${data.rsi}
Volume: ${data.volume.toLocaleString()}
Latest News:
${data.news.map((n, i) => `${i + 1}. ${n.headline}`).join('\n')}
`

  const result = await model.generateContentStream({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    systemInstruction: buildSystemPrompt(),
  })

  for await (const chunk of result.stream) {
    const text = chunk.text()
    if (text) yield text
  }
}

export function parseVerdict(fullText: string): Verdict | null {
  try {
    const jsonMatch = fullText.match(/```json\s*([\s\S]*?)\s*```/)
    if (!jsonMatch) return null
    const parsed = JSON.parse(jsonMatch[1])
    return {
      decision: parsed.decision === 'BUY' ? 'BUY' : 'WAIT',
      lots: parsed.lots ?? null,
      totalCost: parsed.totalCost ?? null,
      rationale: parsed.rationale ?? '',
      sentiment: parsed.sentiment ?? 'Neutral',
      rsiSignal: parsed.rsiSignal ?? 'Neutral',
    }
  } catch {
    return null
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd apps/server && pnpm vitest run`
Expected: All tests PASS (parseVerdict tests)

- [ ] **Step 5: Commit**

```
feat: add Gemini streaming service with dynamic system prompt
```

---

## Task 9: Server — API Routes (Search, Settings, Analyze SSE)

**Files:**
- Create: `apps/server/src/routes/search.ts`
- Create: `apps/server/src/routes/settings.ts`
- Create: `apps/server/src/routes/analyze.ts`
- Create: `apps/server/src/index.ts`

- [ ] **Step 1: Create search route**

```ts
import { Hono } from 'hono'
import { searchKlse } from '../scrapers/klsescreener'

const search = new Hono()

search.get('/search', async (c) => {
  const query = c.req.query('q') || ''
  if (query.length < 2) return c.json([])

  const results = await searchKlse(query)
  return c.json(results)
})

export { search }
```

- [ ] **Step 2: Create settings route**

```ts
import { Hono } from 'hono'
import { getSettings, updateSettings } from '../services/settings'

const settings = new Hono()

settings.get('/settings', (c) => {
  return c.json(getSettings())
})

settings.put('/settings', async (c) => {
  const body = await c.req.json()
  const updated = updateSettings(body)
  return c.json(updated)
})

export { settings }
```

- [ ] **Step 3: Create analyze route with SSE**

```ts
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { isBlocked } from '@pojie/shared'
import { CACHE_TTL_MS, RATE_LIMIT_MS } from '@pojie/shared'
import { MemoryCache } from '../cache'
import { scrapeKlse, searchKlse } from '../scrapers/klsescreener'
import { scrapeMplus } from '../scrapers/mplusonline'
import { getTechnicals } from '../services/technicals'
import { streamAnalysis, parseVerdict } from '../services/gemini'
import type { TickerData, SSEEvent } from '@pojie/shared'

const analyze = new Hono()
const dataCache = new MemoryCache<TickerData>(CACHE_TTL_MS)
const rateLimit = new MemoryCache<boolean>(RATE_LIMIT_MS)
// Cache ticker-to-Yahoo-code mapping: { "PETDAG": "5681" }
const codeCache = new MemoryCache<string>(30 * 60 * 1000) // 30 min TTL

async function resolveYahooTicker(ticker: string): Promise<string> {
  const cached = codeCache.get(ticker)
  if (cached) return `${cached}.KL`

  // Search klsescreener to get the stock code
  const results = await searchKlse(ticker)
  const match = results.find(r => r.ticker.toUpperCase() === ticker.toUpperCase())
  if (match?.code) {
    codeCache.set(ticker, match.code)
    return `${match.code}.KL`
  }

  // Fallback: try ticker directly (some Yahoo tickers work with name)
  return `${ticker}.KL`
}

analyze.get('/analyze/:ticker', async (c) => {
  const ticker = c.req.param('ticker').toUpperCase()

  // Blocklist check
  if (isBlocked(ticker)) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: JSON.stringify({ type: 'blocked', reason: `"${ticker}" is blocked (non-Shariah instrument)` }) })
    })
  }

  // Rate limit check
  if (rateLimit.has(ticker)) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: JSON.stringify({ type: 'error', message: 'Rate limited. Please wait 60 seconds.' }) })
    })
  }

  return streamSSE(c, async (stream) => {
    try {
      let tickerData = dataCache.get(ticker)

      if (!tickerData) {
        // Run fundamentals scraping and Yahoo code resolution in parallel
        const [scraped, yahooTicker] = await Promise.all([
          scrapeKlse(ticker).then(r => r ?? scrapeMplus(ticker)),
          resolveYahooTicker(ticker),
        ])

        if (!scraped) {
          await stream.writeSSE({ data: JSON.stringify({ type: 'error', message: 'Ticker not found or data temporarily unavailable' }) })
          return
        }

        // Get technicals using resolved Yahoo ticker
        const technicals = await getTechnicals(yahooTicker)

        tickerData = {
          ticker: scraped.ticker,
          shariah: scraped.shariah,
          price: scraped.price,
          dy: scraped.dy,
          eps: scraped.eps,
          pe: scraped.pe,
          rsi: technicals?.rsi ?? 0,
          volume: technicals?.volume ?? 0,
          news: scraped.news,
          scrapedAt: new Date().toISOString(),
        }

        dataCache.set(ticker, tickerData)
      }

      // Send metadata
      await stream.writeSSE({ data: JSON.stringify({ type: 'metadata', data: tickerData }) })

      // Shariah gate
      if (!tickerData.shariah) {
        await stream.writeSSE({ data: JSON.stringify({ type: 'blocked', reason: 'Non-Shariah Compliant' }) })
        return
      }

      // Stream Gemini analysis
      rateLimit.set(ticker, true)
      let fullText = ''

      for await (const chunk of streamAnalysis(tickerData)) {
        fullText += chunk
        await stream.writeSSE({ data: JSON.stringify({ type: 'chunk', text: chunk }) })
      }

      // Parse and send verdict
      const verdict = parseVerdict(fullText)
      if (verdict) {
        await stream.writeSSE({ data: JSON.stringify({ type: 'verdict', data: verdict }) })
      }
    } catch (error) {
      console.error('Analysis pipeline error:', error)
      await stream.writeSSE({ data: JSON.stringify({ type: 'error', message: 'Analysis failed. Please try again.' }) })
    }
  })
})

export { analyze }
```

- [ ] **Step 4: Create main Hono entry**

```ts
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { config } from './config'
import { search } from './routes/search'
import { settings } from './routes/settings'
import { analyze } from './routes/analyze'
import { closeBrowser } from './scrapers/browser'

const app = new Hono()

app.use('*', cors({ origin: 'http://localhost:3000' }))

app.route('/api', search)
app.route('/api', settings)
app.route('/api', analyze)

app.get('/health', (c) => c.json({ status: 'ok' }))

serve({ fetch: app.fetch, port: config.port }, () => {
  console.log(`Server running on http://localhost:${config.port}`)
})

// Graceful shutdown — close Playwright browser
process.on('SIGINT', async () => {
  await closeBrowser()
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await closeBrowser()
  process.exit(0)
})
```

- [ ] **Step 5: Verify server starts**

Run: `cd apps/server && pnpm dev`
Expected: "Server running on http://localhost:3001"

Test: `curl http://localhost:3001/health`
Expected: `{"status":"ok"}`

- [ ] **Step 6: Commit**

```
feat: add API routes for search, settings, and analyze with SSE streaming
```

---

## Task 10: Frontend — Layout, Theme, and Next.js Config

**Files:**
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/globals.css` (Tailwind v4 CSS-first config)
- Modify: `apps/web/next.config.ts` (or `.mjs` — check what `create-next-app` generated)

- [ ] **Step 1: Configure Next.js API proxy**

Update `apps/web/next.config.ts` (or `next.config.mjs` if that's what was generated — rename to `.ts` if needed):
```ts
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: 'http://localhost:3001/api/:path*',
      },
    ]
  },
}

export default nextConfig
```

- [ ] **Step 2: Configure Tailwind v4 theme**

Tailwind CSS v4 uses CSS-first configuration. Delete `tailwind.config.ts` if it exists. Update `apps/web/src/app/globals.css`:
```css
@import "tailwindcss";

@theme {
  --font-mono: 'JetBrains Mono', 'Fira Code', monospace;
  --color-slate-950: #020617;
  --color-slate-900: #0f172a;
}

body {
  background-color: var(--color-slate-950);
  color: var(--color-slate-100, #f1f5f9);
}
```

Note: Tailwind v4 auto-detects content sources — no `content` array needed.

- [ ] **Step 3: Update root layout**

```tsx
import type { Metadata, Viewport } from 'next'
import { Inter, JetBrains_Mono } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const jetbrains = JetBrains_Mono({ subsets: ['latin'], variable: '--font-mono' })

export const metadata: Metadata = {
  title: "Pojie's Shariah Intel",
  description: 'Shariah-compliant stock analysis for Bursa Malaysia',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#020617',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.variable} ${jetbrains.variable} font-sans bg-slate-950 text-slate-100 min-h-screen`}>
        {children}
      </body>
    </html>
  )
}
```

- [ ] **Step 4: Verify frontend starts**

Run: `pnpm dev` (from root)
Expected: Next.js on port 3000, Hono on port 3001

- [ ] **Step 6: Commit**

```
feat: configure Next.js layout with dark slate/emerald theme and API proxy
```

---

## Task 11: Frontend — useAnalysis Hook

**Files:**
- Create: `apps/web/src/hooks/useAnalysis.ts`
- Create: `apps/web/src/lib/api.ts`

- [ ] **Step 1: Create API helpers**

```ts
import type { Settings, SearchResult } from '@pojie/shared'

export async function searchTickers(query: string): Promise<SearchResult[]> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`)
  if (!res.ok) return []
  return res.json()
}

export async function getSettings(): Promise<Settings> {
  const res = await fetch('/api/settings')
  return res.json()
}

export async function updateSettings(settings: Partial<Settings>): Promise<Settings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  })
  return res.json()
}
```

- [ ] **Step 2: Create useAnalysis SSE hook**

```ts
'use client'

import { useState, useCallback, useRef } from 'react'
import type { TickerData, Verdict, SSEEvent } from '@pojie/shared'

interface AnalysisState {
  status: 'idle' | 'loading' | 'streaming' | 'done' | 'blocked' | 'error'
  metadata: TickerData | null
  streamedText: string
  verdict: Verdict | null
  error: string | null
  blockedReason: string | null
}

const initialState: AnalysisState = {
  status: 'idle',
  metadata: null,
  streamedText: '',
  verdict: null,
  error: null,
  blockedReason: null,
}

export function useAnalysis() {
  const [state, setState] = useState<AnalysisState>(initialState)
  const abortRef = useRef<AbortController | null>(null)

  const analyze = useCallback((ticker: string) => {
    // Abort previous connection
    if (abortRef.current) {
      abortRef.current.abort()
    }

    const controller = new AbortController()
    abortRef.current = controller

    setState({ ...initialState, status: 'loading' })

    const eventSource = new EventSource(`/api/analyze/${encodeURIComponent(ticker)}`)

    eventSource.onmessage = (event) => {
      if (controller.signal.aborted) {
        eventSource.close()
        return
      }

      try {
        const parsed: SSEEvent = JSON.parse(event.data)

        switch (parsed.type) {
          case 'metadata':
            setState(prev => ({ ...prev, status: 'streaming', metadata: parsed.data }))
            break
          case 'chunk':
            setState(prev => ({ ...prev, streamedText: prev.streamedText + parsed.text }))
            break
          case 'verdict':
            setState(prev => ({ ...prev, status: 'done', verdict: parsed.data }))
            eventSource.close()
            break
          case 'blocked':
            setState(prev => ({ ...prev, status: 'blocked', blockedReason: parsed.reason }))
            eventSource.close()
            break
          case 'error':
            setState(prev => ({ ...prev, status: 'error', error: parsed.message }))
            eventSource.close()
            break
        }
      } catch {
        // ignore parse errors
      }
    }

    eventSource.onerror = () => {
      if (!controller.signal.aborted) {
        setState(prev => ({ ...prev, status: 'error', error: 'Connection lost' }))
      }
      eventSource.close()
    }

    // Allow aborting
    controller.signal.addEventListener('abort', () => {
      eventSource.close()
    })
  }, [])

  const reset = useCallback(() => {
    if (abortRef.current) abortRef.current.abort()
    setState(initialState)
  }, [])

  return { ...state, analyze, reset }
}
```

- [ ] **Step 3: Commit**

```
feat: add useAnalysis SSE hook and API helpers
```

---

## Task 12: Frontend — TickerSearch Component

**Files:**
- Create: `apps/web/src/components/TickerSearch.tsx`

- [ ] **Step 1: Create TickerSearch**

```tsx
'use client'

import { useState, useEffect, useRef } from 'react'
import { searchTickers } from '@/lib/api'
import { isBlocked } from '@pojie/shared'
import type { SearchResult } from '@pojie/shared'

interface TickerSearchProps {
  onSelect: (ticker: string) => void
  onBlocked: (reason: string) => void
}

export function TickerSearch({ onSelect, onBlocked }: TickerSearchProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (query.length < 2) {
      setResults([])
      setIsOpen(false)
      return
    }

    // Check blocklist before searching
    if (isBlocked(query)) {
      onBlocked(`"${query}" is a non-Shariah instrument`)
      setResults([])
      setIsOpen(false)
      return
    }

    // Debounce 300ms
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      setIsLoading(true)
      const data = await searchTickers(query)
      setResults(data)
      setIsOpen(data.length > 0)
      setIsLoading(false)
    }, 300)

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [query, onBlocked])

  const handleSelect = (result: SearchResult) => {
    setQuery(result.ticker)
    setIsOpen(false)
    onSelect(result.ticker)
  }

  return (
    <div className="relative w-full">
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value.toUpperCase())}
        placeholder="Search Bursa ticker..."
        className="w-full px-4 py-3 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-lg"
      />
      {isLoading && (
        <div className="absolute right-3 top-1/2 -translate-y-1/2">
          <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}
      {isOpen && results.length > 0 && (
        <ul className="absolute z-50 w-full mt-1 bg-slate-900 border border-slate-700 rounded-lg overflow-hidden shadow-xl max-h-64 overflow-y-auto">
          {results.map((r) => (
            <li key={r.ticker}>
              <button
                onClick={() => handleSelect(r)}
                className="w-full px-4 py-3 text-left hover:bg-slate-800 flex justify-between items-center"
              >
                <span className="font-semibold text-emerald-400">{r.ticker}</span>
                <span className="text-sm text-slate-400 truncate ml-2">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```
feat: add TickerSearch component with debounced autocomplete and blocklist
```

---

## Task 13: Frontend — DataGrid, ShariahBanner, NonCompliantOverlay

**Files:**
- Create: `apps/web/src/components/ShariahBanner.tsx`
- Create: `apps/web/src/components/DataGrid.tsx`
- Create: `apps/web/src/components/NonCompliantOverlay.tsx`

- [ ] **Step 1: Create ShariahBanner**

```tsx
interface ShariahBannerProps {
  shariah: boolean | null
}

export function ShariahBanner({ shariah }: ShariahBannerProps) {
  if (shariah === null) return null

  return (
    <div className={`w-full py-2 px-4 text-center font-semibold text-sm ${
      shariah
        ? 'bg-emerald-900/50 text-emerald-400 border border-emerald-800'
        : 'bg-red-900/50 text-red-400 border border-red-800'
    } rounded-lg`}>
      {shariah ? 'SHARIAH COMPLIANT' : 'NON-SHARIAH COMPLIANT'}
    </div>
  )
}
```

- [ ] **Step 2: Create DataGrid**

```tsx
interface DataGridProps {
  price: number | null
  rsi: number | null
  dy: number | null
}

function getRsiColor(rsi: number): string {
  if (rsi < 40) return 'text-emerald-400'
  if (rsi > 70) return 'text-red-400'
  return 'text-yellow-400'
}

function getRsiLabel(rsi: number): string {
  if (rsi < 40) return 'Entry'
  if (rsi > 70) return 'Overbought'
  return 'Neutral'
}

export function DataGrid({ price, rsi, dy }: DataGridProps) {
  if (price === null) return null

  return (
    <div className="grid grid-cols-3 gap-3">
      <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 text-center">
        <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Price</div>
        <div className="text-2xl font-bold text-slate-100">RM{price.toFixed(2)}</div>
      </div>
      <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 text-center">
        <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">RSI (14)</div>
        <div className={`text-2xl font-bold ${rsi !== null ? getRsiColor(rsi) : 'text-slate-500'}`}>
          {rsi !== null ? rsi.toFixed(1) : 'N/A'}
        </div>
        {rsi !== null && (
          <div className={`text-xs mt-1 ${getRsiColor(rsi)}`}>{getRsiLabel(rsi)}</div>
        )}
      </div>
      <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 text-center">
        <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">DY</div>
        <div className={`text-2xl font-bold ${(dy ?? 0) >= 5.5 ? 'text-emerald-400' : 'text-yellow-400'}`}>
          {dy !== null ? `${dy.toFixed(1)}%` : 'N/A'}
        </div>
      </div>
    </div>
  )
}
```

- [ ] **Step 3: Create NonCompliantOverlay**

```tsx
interface NonCompliantOverlayProps {
  reason: string
  onDismiss: () => void
}

export function NonCompliantOverlay({ reason, onDismiss }: NonCompliantOverlayProps) {
  return (
    <div className="fixed inset-0 z-50 bg-red-950/90 flex items-center justify-center p-6">
      <div className="bg-slate-900 border-2 border-red-600 rounded-2xl p-8 max-w-sm w-full text-center">
        <div className="text-6xl mb-4">&#x26D4;</div>
        <h2 className="text-xl font-bold text-red-400 mb-2">Non-Compliant</h2>
        <p className="text-slate-400 mb-6">{reason}</p>
        <button
          onClick={onDismiss}
          className="px-6 py-2 bg-slate-800 text-slate-300 rounded-lg hover:bg-slate-700 transition-colors"
        >
          Dismiss
        </button>
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Commit**

```
feat: add ShariahBanner, DataGrid, and NonCompliantOverlay components
```

---

## Task 14: Frontend — AiVerdict Terminal Component

**Files:**
- Create: `apps/web/src/components/AiVerdict.tsx`

- [ ] **Step 1: Create AiVerdict**

```tsx
'use client'

import { useEffect, useRef } from 'react'

interface AiVerdictProps {
  status: 'idle' | 'loading' | 'streaming' | 'done' | 'blocked' | 'error'
  streamedText: string
  error: string | null
}

export function AiVerdict({ status, streamedText, error }: AiVerdictProps) {
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [streamedText])

  if (status === 'idle') return null

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-lg overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2 bg-slate-900 border-b border-slate-800">
        <div className={`w-2 h-2 rounded-full ${
          status === 'streaming' ? 'bg-emerald-400 animate-pulse' :
          status === 'done' ? 'bg-emerald-400' :
          status === 'error' ? 'bg-red-400' :
          'bg-yellow-400 animate-pulse'
        }`} />
        <span className="text-xs text-slate-500 font-mono">
          {status === 'loading' ? 'Fetching data...' :
           status === 'streaming' ? 'Analyzing...' :
           status === 'done' ? 'Analysis complete' :
           status === 'error' ? 'Error' : ''}
        </span>
      </div>
      <div
        ref={scrollRef}
        className="p-4 font-mono text-sm text-emerald-400 max-h-64 overflow-y-auto whitespace-pre-wrap leading-relaxed"
      >
        {status === 'loading' && (
          <span className="text-slate-500">{'> Initializing analysis pipeline...\n> '}<span className="animate-pulse">_</span></span>
        )}
        {streamedText && streamedText}
        {status === 'streaming' && <span className="animate-pulse">_</span>}
        {error && <span className="text-red-400">{`> ERROR: ${error}`}</span>}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```
feat: add AiVerdict terminal-style streaming component
```

---

## Task 15: Frontend — AsbTracker Component

**Files:**
- Create: `apps/web/src/components/AsbTracker.tsx`

- [ ] **Step 1: Create AsbTracker**

```tsx
'use client'

import { useState, useEffect } from 'react'
import { getSettings, updateSettings } from '@/lib/api'
import type { Settings } from '@pojie/shared'
import { DEFAULT_SETTINGS } from '@pojie/shared'

export function AsbTracker() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [isEditing, setIsEditing] = useState(false)
  const [editAsb, setEditAsb] = useState('')
  const [editCapital, setEditCapital] = useState('')

  useEffect(() => {
    getSettings().then(setSettings).catch(() => {})
  }, [])

  const total = settings.asbBalance + settings.stockCapital
  const safePercent = total > 0 ? Math.round((settings.asbBalance / total) * 100) : 0

  const handleSave = async () => {
    const updated = await updateSettings({
      asbBalance: parseFloat(editAsb) || settings.asbBalance,
      stockCapital: parseFloat(editCapital) || settings.stockCapital,
    })
    setSettings(updated)
    setIsEditing(false)
  }

  const handleEdit = () => {
    setEditAsb(settings.asbBalance.toString())
    setEditCapital(settings.stockCapital.toString())
    setIsEditing(true)
  }

  if (isEditing) {
    return (
      <div className="fixed inset-x-0 bottom-0 z-40 bg-slate-900 border-t border-slate-800 p-4 rounded-t-2xl shadow-2xl">
        <h3 className="text-sm font-semibold text-slate-400 mb-3">Edit Allocation</h3>
        <div className="space-y-3">
          <div>
            <label className="text-xs text-slate-500">ASB Safe Zone (RM)</label>
            <input
              type="number"
              value={editAsb}
              onChange={(e) => setEditAsb(e.target.value)}
              className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="text-xs text-slate-500">Stock Growth Zone (RM)</label>
            <input
              type="number"
              value={editCapital}
              onChange={(e) => setEditCapital(e.target.value)}
              className="w-full mt-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>
        <div className="flex gap-3 mt-4">
          <button onClick={() => setIsEditing(false)} className="flex-1 py-2 bg-slate-800 text-slate-400 rounded-lg">Cancel</button>
          <button onClick={handleSave} className="flex-1 py-2 bg-emerald-600 text-white rounded-lg font-semibold">Save</button>
        </div>
      </div>
    )
  }

  return (
    <button onClick={handleEdit} className="w-full bg-slate-900 border border-slate-800 rounded-lg p-4">
      <div className="flex justify-between text-sm mb-2">
        <span className="text-slate-400">ASB Safe Zone</span>
        <span className="text-emerald-400 font-semibold">RM{settings.asbBalance.toLocaleString()}</span>
      </div>
      <div className="flex justify-between text-sm mb-3">
        <span className="text-slate-400">Stock Growth</span>
        <span className="text-yellow-400 font-semibold">RM{settings.stockCapital.toLocaleString()}</span>
      </div>
      <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-emerald-500 rounded-full transition-all duration-500"
          style={{ width: `${safePercent}%` }}
        />
      </div>
      <div className="text-xs text-slate-500 mt-1 text-right">{safePercent}% safe</div>
    </button>
  )
}
```

- [ ] **Step 2: Commit**

```
feat: add AsbTracker component with editable balance sheet
```

---

## Task 16: Frontend — Main Dashboard Page

**Files:**
- Modify: `apps/web/src/app/page.tsx`

- [ ] **Step 1: Compose the dashboard**

```tsx
'use client'

import { useState } from 'react'
import { TickerSearch } from '@/components/TickerSearch'
import { ShariahBanner } from '@/components/ShariahBanner'
import { DataGrid } from '@/components/DataGrid'
import { AiVerdict } from '@/components/AiVerdict'
import { AsbTracker } from '@/components/AsbTracker'
import { NonCompliantOverlay } from '@/components/NonCompliantOverlay'
import { useAnalysis } from '@/hooks/useAnalysis'

export default function Home() {
  const analysis = useAnalysis()
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null)

  const handleSelect = (ticker: string) => {
    setBlockedMessage(null)
    analysis.analyze(ticker)
  }

  const handleBlocked = (reason: string) => {
    setBlockedMessage(reason)
    analysis.reset()
  }

  const showOverlay = blockedMessage || analysis.blockedReason

  return (
    <main className="min-h-screen flex flex-col max-w-md mx-auto px-4 py-6 gap-4">
      {/* Header */}
      <h1 className="text-lg font-bold text-emerald-400 font-mono tracking-wider text-center">
        POJIE&apos;S SHARIAH INTEL
      </h1>

      {/* Search */}
      <TickerSearch onSelect={handleSelect} onBlocked={handleBlocked} />

      {/* Shariah Banner */}
      <ShariahBanner shariah={analysis.metadata?.shariah ?? null} />

      {/* Data Grid */}
      <DataGrid
        price={analysis.metadata?.price ?? null}
        rsi={analysis.metadata?.rsi ?? null}
        dy={analysis.metadata?.dy ?? null}
      />

      {/* AI Verdict */}
      <AiVerdict
        status={analysis.status}
        streamedText={analysis.streamedText}
        error={analysis.error}
      />

      {/* ASB Tracker */}
      <AsbTracker />

      {/* Non-Compliant Overlay */}
      {showOverlay && (
        <NonCompliantOverlay
          reason={showOverlay}
          onDismiss={() => {
            setBlockedMessage(null)
            analysis.reset()
          }}
        />
      )}
    </main>
  )
}
```

- [ ] **Step 2: Verify full flow**

Run: `pnpm dev`

1. Open `http://localhost:3000` on mobile viewport (393x852)
2. Type a ticker in the search bar — verify autocomplete appears
3. Select a ticker — verify data grid populates and AI streams
4. Try a blocked term (e.g., "GENM-WA") — verify red overlay appears
5. Tap ASB tracker — verify bottom sheet opens for editing

- [ ] **Step 3: Commit**

```
feat: compose full dashboard page with all components
```

---

## Task 17: End-to-End Smoke Test

**Files:** None

- [ ] **Step 1: Start both servers**

Run: `pnpm dev`

- [ ] **Step 2: Test search endpoint**

Run: `curl "http://localhost:3001/api/search?q=PETDAG"`
Expected: JSON array with ticker results

- [ ] **Step 3: Test settings endpoint**

Run: `curl http://localhost:3001/api/settings`
Expected: `{"asbBalance":30600,"stockCapital":13400,"asbBenchmark":5.5}`

- [ ] **Step 4: Test analyze endpoint**

Run: `curl -N "http://localhost:3001/api/analyze/PETDAG"`
Expected: SSE events streaming — metadata, chunks, verdict

- [ ] **Step 5: Test frontend on mobile viewport**

Open Chrome DevTools → Device toolbar → iPhone 15 Pro (393x852)
Navigate to `http://localhost:3000`
Full flow: search → select → data grid → AI streaming → verdict

- [ ] **Step 6: Test blocklist**

Search for "GENM-WA" in the frontend
Expected: Red overlay appears immediately without making API call

- [ ] **Step 7: Fix any issues found**

Address selectors, styling, or data flow issues discovered during smoke testing.

- [ ] **Step 8: Commit**

```
fix: address issues from end-to-end smoke test
```
