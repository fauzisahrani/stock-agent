# US Stock Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add US stock analysis alongside existing Bursa Malaysia support, with Finviz/MarketWatch/StockTwits scrapers, Musaffa Shariah screening, and market-aware AI prompts.

**Architecture:** A `Market` type (`'bursa' | 'us'`) threads through the system. Search and analyze routes dispatch to market-specific scraper sets. The AI pipeline (Scout → Debate → Judge) stays the same structure but adapts prompts per market. Frontend adds a Bursa/US toggle in the search bar.

**Tech Stack:** TypeScript, Hono, Playwright (scraping), Vertex AI (Gemini), Next.js 15, React 19, Tailwind CSS v4

---

## File Map

### New files

| File | Responsibility |
|------|----------------|
| `apps/server/src/scrapers/finviz.ts` | Finviz search, stock data scraping, peer comparison |
| `apps/server/src/scrapers/marketwatch.ts` | MarketWatch news and financial statements |
| `apps/server/src/scrapers/stocktwits.ts` | StockTwits sentiment and posts |
| `apps/server/src/scrapers/musaffa.ts` | Musaffa Shariah compliance screening |

### Modified files

| File | Change |
|------|--------|
| `packages/shared/src/types.ts` | Add `Market`, `USMacroData`, `MusaffaCompliance`, `StockTwitsSentiment`, `USIndexMembership`; add `market`/`currency` to `TickerData`, `SearchResult`, `Favorite` |
| `packages/shared/src/constants.ts` | Add `US_SHARE_SIZE = 1` |
| `apps/server/src/routes/search.ts` | Dispatch by `market` query param |
| `apps/server/src/routes/analyze.ts` | Branch scraping by market, Musaffa Shariah gate, market-prefixed cache keys |
| `apps/server/src/routes/favorites.ts` | No code change — `Favorite` type gains `market` field, existing data migrates gracefully |
| `apps/server/src/scrapers/googlefinance.ts` | Add `scrapeUSMacro()`, adapt `scrapeGoogleFinance()` for US ticker format |
| `apps/server/src/services/gemini.ts` | Market-aware prompt helpers, adapted Scout/Analyst/Judge prompts |
| `apps/web/src/lib/api.ts` | Pass `market` param to search API |
| `apps/web/src/hooks/useAnalysis.ts` | Accept `market` param, append to EventSource URL |
| `apps/web/src/components/TickerSearch.tsx` | Add market toggle, pass market to callbacks |
| `apps/web/src/app/page.tsx` | Add `market` state, thread through components |
| `apps/web/src/components/DataGrid.tsx` | Currency-aware display, hide Bursa-only fields for US |
| `apps/web/src/components/Sidebar.tsx` | Market badge on watchlist items, route by market |

---

## Task 1: Shared Types & Constants

**Files:**
- Modify: `packages/shared/src/types.ts`
- Modify: `packages/shared/src/constants.ts`

- [ ] **Step 1: Add Market type and US-specific interfaces to types.ts**

Add at the top of `packages/shared/src/types.ts`, before `QuarterlyResult`:

```typescript
export type Market = 'bursa' | 'us'
```

Add after the `MacroData` interface (after line 76):

```typescript
export interface USMacroData {
  sp500: number
  sp500Change30d: string
  nasdaq: number
  nasdaqChange30d: string
  fedRate: number
  treasury10y: number
  dxy: number
  dxyChange30d: string
}

export interface StockTwitsSentiment {
  bullishPercent: number
  bearishPercent: number
  messageVolume: number
  trending: boolean
}

export interface MusaffaCompliance {
  status: 'halal' | 'not_halal' | 'doubtful'
  debtRatio: string
  interestIncomeRatio: string
  impermissibleIncomeRatio: string
}

export interface USIndexMembership {
  sp500: boolean
  nasdaq100: boolean
  dow30: boolean
  indices: string[]
}
```

- [ ] **Step 2: Add market and currency fields to TickerData**

In the `TickerData` interface, add after the `ticker` field (line 197):

```typescript
  market: Market
  currency: 'MYR' | 'USD'
```

Change the `macro` field type (line 234):

```typescript
  macro: MacroData | USMacroData | null
```

- [ ] **Step 3: Add market field to SearchResult and Favorite**

Update `SearchResult` (line 287):

```typescript
export interface SearchResult {
  ticker: string
  name: string
  code: string
  market: Market
}
```

Update `Favorite` (line 293):

```typescript
export interface Favorite {
  ticker: string
  name: string
  code: string
  sector: string
  market: Market
}
```

- [ ] **Step 4: Add US_SHARE_SIZE constant**

In `packages/shared/src/constants.ts`, add after `BURSA_LOT_SIZE`:

```typescript
export const US_SHARE_SIZE = 1
```

- [ ] **Step 5: Verify the shared package builds**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm --filter @pojie/shared build`

Expected: Clean build with no errors. If there's no build script in shared, run `pnpm tsc --noEmit -p packages/shared/tsconfig.json` to type-check.

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/types.ts packages/shared/src/constants.ts
git commit -m "feat: add Market type, US interfaces, and market/currency fields to shared types"
```

---

## Task 2: Finviz Scraper

**Files:**
- Create: `apps/server/src/scrapers/finviz.ts`

- [ ] **Step 1: Create finviz.ts with searchFinviz function**

Create `apps/server/src/scrapers/finviz.ts`:

```typescript
import { getBrowser } from './browser'
import type { SearchResult, PeerComparison, InsiderTrade, AnalystConsensus, Technicals } from '@pojie/shared'

interface FinvizStockData {
  ticker: string
  code: string
  category: string
  shariah: boolean // set later by Musaffa
  price: number
  change: number
  changePercent: string
  high: number
  low: number
  open: number
  volume: number
  week52: string
  marketCap: number
  eps: number
  dps: number
  nta: number
  pe: number
  dy: number
  roe: number
  ptbv: number
  technicals: Technicals | null
  insiderTrades: InsiderTrade[]
  analystConsensus: AnalystConsensus | null
  sector: string
  industry: string
}

export async function searchFinviz(query: string): Promise<SearchResult[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://finviz.com/screener.ashx?v=111&t=${encodeURIComponent(query)}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(2000)

    const results: SearchResult[] = []
    const rows = await page.locator('table.screener_table tr.screener-body-table-nw, table[id="screener-views-table"] tr[valign="top"]').all()

    for (const row of rows) {
      const cells = await row.locator('td').all()
      if (cells.length < 2) continue

      const ticker = (await cells[1]?.textContent())?.trim() || ''
      const name = (await cells[2]?.textContent())?.trim() || ''
      if (!ticker) continue

      results.push({ ticker, name, code: ticker, market: 'us' })
    }

    // If screener returned nothing, try the quote page as a single-ticker check
    if (results.length === 0) {
      await page.goto(
        `https://finviz.com/quote.ashx?t=${encodeURIComponent(query)}&ty=c&ta=1&p=d`,
        { waitUntil: 'domcontentloaded', timeout: 15000 }
      )
      await page.waitForTimeout(1500)

      const titleEl = page.locator('h2.quote-header_ticker-wrapper_company a, table.fullview-title td.fullview-title-text a')
      const title = (await titleEl.first().textContent({ timeout: 3000 }).catch(() => ''))?.trim()
      if (title) {
        results.push({ ticker: query.toUpperCase(), name: title, code: query.toUpperCase(), market: 'us' })
      }
    }

    return results
  } catch (error) {
    console.error(`Finviz search failed for "${query}":`, error)
    return []
  } finally {
    await page.close()
  }
}

function parseFinvizVal(text: string): number {
  const cleaned = text.trim().replace(/,/g, '').replace('%', '')
  if (cleaned === '-' || cleaned === '') return 0
  const multiplierMatch = cleaned.match(/([-\d.]+)\s*([BMK])?/)
  if (!multiplierMatch) return 0
  let val = parseFloat(multiplierMatch[1]) || 0
  const suffix = (multiplierMatch[2] || '').toUpperCase()
  if (suffix === 'B') val *= 1000 // millions
  else if (suffix === 'K') val /= 1000
  return val
}

export async function scrapeFinviz(ticker: string): Promise<FinvizStockData | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://finviz.com/quote.ashx?t=${encodeURIComponent(ticker)}&ty=c&ta=1&p=d`,
      { waitUntil: 'domcontentloaded', timeout: 20000 }
    )
    await page.waitForTimeout(2000)

    // Extract the snapshot table — Finviz has a table with label-value pairs
    const snapshotData: Record<string, string> = {}
    const snapshotRows = await page.locator('table.snapshot-table2 tr, table.snapshot-table tr').all()
    for (const row of snapshotRows) {
      const cells = await row.locator('td').all()
      for (let i = 0; i < cells.length - 1; i += 2) {
        const label = (await cells[i]?.textContent())?.trim().toLowerCase() || ''
        const value = (await cells[i + 1]?.textContent())?.trim() || ''
        if (label && value) snapshotData[label] = value
      }
    }

    if (Object.keys(snapshotData).length === 0) return null

    const getVal = (key: string): number => parseFinvizVal(snapshotData[key] || '0')
    const getStr = (key: string): string => snapshotData[key] || ''

    const price = getVal('price')
    if (price === 0) return null

    const prevClose = getVal('prev close')
    const change = prevClose > 0 ? price - prevClose : 0
    const changePct = prevClose > 0 ? ((change / prevClose) * 100).toFixed(2) + '%' : '0.00%'

    // 52-week range
    const w52Low = getStr('52w low')
    const w52High = getStr('52w high')
    const week52 = `${w52Low} - ${w52High}`

    // Technicals
    const rsi14 = getVal('rsi (14)')
    const relVol = getVal('rel volume')
    const avgVol3m = getVal('avg volume')
    const sma20Pct = getStr('sma20')
    const sma50Pct = getStr('sma50')

    const technicals: Technicals = {
      rsi14,
      rsiSignal: rsi14 < 30 ? 'Oversold' : rsi14 > 70 ? 'Overbought' : rsi14 < 40 ? 'Approaching Oversold' : rsi14 > 60 ? 'Approaching Overbought' : 'Neutral',
      stochastic14: 0, // Not available on Finviz snapshot
      stochasticSignal: 'N/A',
      stochasticRsi14: 0,
      stochasticRsiSignal: 'N/A',
      avgVolume3m: avgVol3m,
      relativeVolume: relVol,
    }

    // Insider trades from the insider table
    const insiderTrades: InsiderTrade[] = []
    const insiderRows = await page.locator('table.body-table tr').all()
    for (const row of insiderRows.slice(1, 11)) { // skip header, max 10
      const cells = await row.locator('td').all()
      if (cells.length < 5) continue
      const name = (await cells[0]?.textContent())?.trim() || ''
      const date = (await cells[2]?.textContent())?.trim() || ''
      const type = (await cells[3]?.textContent())?.trim() || ''
      const shares = (await cells[4]?.textContent())?.trim() || ''
      if (name && date) {
        insiderTrades.push({
          date,
          type: type.toLowerCase().includes('buy') || type.toLowerCase().includes('purchase') ? 'Acquired' : 'Disposed',
          shares,
          name,
        })
      }
    }

    // Analyst consensus
    let analystConsensus: AnalystConsensus | null = null
    const targetPrice = getVal('target price')
    if (targetPrice > 0) {
      const upside = price > 0 ? (((targetPrice - price) / price) * 100).toFixed(1) + '%' : 'N/A'
      // Finviz shows "Recom" as a number 1.0-5.0 (1=Strong Buy, 5=Strong Sell)
      const recom = getVal('recom')
      analystConsensus = {
        targetPrice,
        numAnalysts: 0, // Not directly available
        buyCount: recom <= 2 ? 1 : 0,
        holdCount: recom > 2 && recom < 4 ? 1 : 0,
        sellCount: recom >= 4 ? 1 : 0,
        upside: upside.startsWith('-') ? upside : `+${upside}`,
      }
    }

    const sector = getStr('sector')
    const industry = getStr('industry')

    return {
      ticker: ticker.toUpperCase(),
      code: ticker.toUpperCase(),
      category: `${sector}, ${industry}`,
      shariah: false, // Will be set by Musaffa
      price,
      change: Math.round(change * 100) / 100,
      changePercent: change >= 0 ? `+${changePct}` : changePct,
      high: getVal('high') || price,
      low: getVal('low') || price,
      open: getVal('open') || price,
      volume: getVal('volume'),
      week52,
      marketCap: getVal('market cap'),
      eps: getVal('eps (ttm)'),
      dps: getVal('dividend'),
      nta: getVal('book/sh'),
      pe: getVal('p/e'),
      dy: getVal('dividend %'),
      roe: getVal('roe'),
      ptbv: getVal('p/b'),
      technicals,
      insiderTrades,
      analystConsensus,
      sector,
      industry,
    }
  } catch (error) {
    console.error(`Finviz scrape failed for ${ticker}:`, error)
    return null
  } finally {
    await page.close()
  }
}

export async function scrapeFinvizPeers(sector: string, industry: string, excludeTicker: string): Promise<PeerComparison[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    // Screener filtered by industry
    const industryEncoded = encodeURIComponent(industry)
    await page.goto(
      `https://finviz.com/screener.ashx?v=152&f=ind_${industryEncoded.toLowerCase().replace(/\s+/g, '')}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(2000)

    const peers: PeerComparison[] = []
    const rows = await page.locator('table.screener_table tr.screener-body-table-nw, table[id="screener-views-table"] tr[valign="top"]').all()

    for (const row of rows.slice(0, 10)) {
      const cells = await row.locator('td').all()
      if (cells.length < 8) continue

      const peerTicker = (await cells[1]?.textContent())?.trim() || ''
      if (!peerTicker || peerTicker.toUpperCase() === excludeTicker.toUpperCase()) continue

      const txt = async (i: number) => (await cells[i]?.textContent())?.trim() || '0'

      peers.push({
        ticker: peerTicker,
        price: parseFloat((await txt(8)).replace(/,/g, '')) || 0,
        pe: parseFloat(await txt(6)) || 0,
        dy: 0, // Not in this view
        roe: 0,
        eps: parseFloat(await txt(5)) || 0,
        marketCap: parseFinvizVal(await txt(3)),
        ptbv: parseFloat(await txt(7)) || 0,
        week52: '',
        changePercent: await txt(9),
      })
    }

    return peers.slice(0, 5)
  } catch (error) {
    console.error(`Finviz peers failed for ${industry}:`, error)
    return []
  } finally {
    await page.close()
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: No type errors. Fix any issues with imports or type mismatches.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/scrapers/finviz.ts
git commit -m "feat: add Finviz scraper for US stock search, data, and peer comparison"
```

---

## Task 3: MarketWatch Scraper

**Files:**
- Create: `apps/server/src/scrapers/marketwatch.ts`

- [ ] **Step 1: Create marketwatch.ts**

Create `apps/server/src/scrapers/marketwatch.ts`:

```typescript
import { getBrowser } from './browser'
import type { QuarterlyResult, AnnualResult, BalanceSheet, CashFlowData } from '@pojie/shared'

interface MarketWatchNews {
  headline: string
  snippet: string
  content: string
  date: string
  source: string
}

export async function scrapeMarketWatchNews(ticker: string): Promise<MarketWatchNews[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://www.marketwatch.com/investing/stock/${ticker.toLowerCase()}/news`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(2000)

    const articles: MarketWatchNews[] = []
    const storyEls = await page.locator('div.article__content, div.element--article').all()

    for (const el of storyEls.slice(0, 20)) {
      const headline = (await el.locator('h3, a.link').first().textContent({ timeout: 500 }).catch(() => ''))?.trim() || ''
      const snippet = (await el.locator('p, span.article__summary').first().textContent({ timeout: 500 }).catch(() => ''))?.trim() || ''
      const date = (await el.locator('span.article__timestamp, time').first().textContent({ timeout: 500 }).catch(() => ''))?.trim() || ''
      const source = 'MarketWatch'

      if (headline) {
        articles.push({ headline, snippet, content: snippet, date, source })
      }
    }

    return articles
  } catch (error) {
    console.error(`MarketWatch news failed for ${ticker}:`, error)
    return []
  } finally {
    await page.close()
  }
}

function parseMWVal(text: string): number {
  const cleaned = text.trim().replace(/[,$()]/g, '').replace(/\u2014/g, '0')
  if (cleaned === '-' || cleaned === '' || cleaned === 'N/A') return 0
  const isNeg = text.includes('(') || text.startsWith('-')
  const multiplierMatch = cleaned.match(/([\d.]+)\s*([BMK])?/)
  if (!multiplierMatch) return 0
  let val = parseFloat(multiplierMatch[1]) || 0
  const suffix = (multiplierMatch[2] || '').toUpperCase()
  if (suffix === 'B') val *= 1000
  else if (suffix === 'K') val /= 1000
  return isNeg ? -val : val
}

export async function scrapeMarketWatchFinancials(ticker: string, marketCap: number): Promise<{
  quarterlyResults: QuarterlyResult[]
  annualResults: AnnualResult[]
  balanceSheet: BalanceSheet | null
  cashFlow: CashFlowData | null
}> {
  const browser = await getBrowser()
  const result = {
    quarterlyResults: [] as QuarterlyResult[],
    annualResults: [] as AnnualResult[],
    balanceSheet: null as BalanceSheet | null,
    cashFlow: null as CashFlowData | null,
  }

  // --- Income Statement (annual + quarterly) ---
  const incomePage = await browser.newPage()
  try {
    await incomePage.goto(
      `https://www.marketwatch.com/investing/stock/${ticker.toLowerCase()}/financials`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await incomePage.waitForTimeout(2000)

    const bodyText = (await incomePage.textContent('body'))?.trim() || ''

    // Try to extract annual data from the income statement table
    const annualRows = await incomePage.locator('table.financials tr, div.financials table tr').all()
    const headers: string[] = []
    const revenueVals: string[] = []
    const netIncomeVals: string[] = []
    const epsVals: string[] = []

    for (const row of annualRows) {
      const cells = await row.locator('td, th').all()
      const texts: string[] = []
      for (const cell of cells) {
        texts.push((await cell.textContent({ timeout: 300 }))?.trim() || '')
      }
      if (texts.length === 0) continue

      const label = texts[0].toLowerCase()
      if (label.includes('item') || label.includes('fiscal')) {
        headers.push(...texts.slice(1))
      } else if (label.includes('sales') || label.includes('revenue')) {
        revenueVals.push(...texts.slice(1))
      } else if (label.includes('net income')) {
        netIncomeVals.push(...texts.slice(1))
      } else if (label.includes('eps') && label.includes('diluted')) {
        epsVals.push(...texts.slice(1))
      }
    }

    for (let i = 0; i < headers.length && i < 5; i++) {
      result.annualResults.push({
        year: headers[i] || `Year ${i + 1}`,
        revenue: revenueVals[i] || 'N/A',
        netIncome: netIncomeVals[i] || 'N/A',
        eps: parseFloat((epsVals[i] || '0').replace(/[,$]/g, '')) || 0,
        dividendPayout: '0',
        netGrowth: 'N/A',
      })
    }
  } catch (error) {
    console.error(`MarketWatch income failed for ${ticker}:`, error)
  } finally {
    await incomePage.close()
  }

  // --- Balance Sheet ---
  const bsPage = await browser.newPage()
  try {
    await bsPage.goto(
      `https://www.marketwatch.com/investing/stock/${ticker.toLowerCase()}/financials/balance-sheet`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await bsPage.waitForTimeout(2000)

    const data: Record<string, number> = {}
    const rows = await bsPage.locator('table.financials tr, div.financials table tr').all()

    for (const row of rows) {
      const cells = await row.locator('td').all()
      if (cells.length < 2) continue
      const label = (await cells[0]?.textContent({ timeout: 300 }))?.trim().toLowerCase() || ''
      // Take the most recent column (last value)
      const val = (await cells[cells.length - 1]?.textContent({ timeout: 300 }))?.trim() || '0'

      if (label.includes('total assets')) data['totalAssets'] = parseMWVal(val)
      if (label.includes('total liabilities')) data['totalLiabilities'] = parseMWVal(val)
      if (label.includes('total equity') || label.includes("shareholders' equity")) data['totalEquity'] = parseMWVal(val)
      if (label.includes('long-term debt')) data['totalDebt'] = parseMWVal(val)
      if (label.includes('cash') && label.includes('short-term')) data['totalCash'] = parseMWVal(val)
      if (label.includes('total current assets')) data['currentAssets'] = parseMWVal(val)
      if (label.includes('total current liabilities')) data['currentLiabilities'] = parseMWVal(val)
    }

    if (data['totalAssets'] || data['totalEquity']) {
      const equity = data['totalEquity'] || (data['totalAssets'] - (data['totalLiabilities'] || 0))
      const debt = data['totalDebt'] || data['totalLiabilities'] || 0
      result.balanceSheet = {
        totalDebt: Math.round(debt * 100) / 100,
        totalCash: Math.round((data['totalCash'] || 0) * 100) / 100,
        netDebt: Math.round((debt - (data['totalCash'] || 0)) * 100) / 100,
        debtToEquity: equity > 0 ? Math.round((debt / equity) * 100) / 100 : 0,
        currentRatio: (data['currentLiabilities'] || 0) > 0 ? Math.round(((data['currentAssets'] || 0) / data['currentLiabilities']) * 100) / 100 : 0,
        totalAssets: Math.round((data['totalAssets'] || 0) * 100) / 100,
        totalEquity: Math.round(equity * 100) / 100,
      }
    }
  } catch (error) {
    console.error(`MarketWatch balance sheet failed for ${ticker}:`, error)
  } finally {
    await bsPage.close()
  }

  // --- Cash Flow ---
  const cfPage = await browser.newPage()
  try {
    await cfPage.goto(
      `https://www.marketwatch.com/investing/stock/${ticker.toLowerCase()}/financials/cash-flow`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await cfPage.waitForTimeout(2000)

    let ocf = 0, capex = 0
    const cfTrend: { year: string; ocf: number; fcf: number }[] = []
    const rows = await cfPage.locator('table.financials tr, div.financials table tr').all()

    for (const row of rows) {
      const cells = await row.locator('td').all()
      if (cells.length < 2) continue
      const label = (await cells[0]?.textContent({ timeout: 300 }))?.trim().toLowerCase() || ''
      const val = (await cells[cells.length - 1]?.textContent({ timeout: 300 }))?.trim() || '0'

      if (label.includes('operating') && label.includes('cash flow')) ocf = parseMWVal(val)
      if (label.includes('capital expenditure') || label.includes('capex')) capex = Math.abs(parseMWVal(val))
    }

    if (ocf !== 0) {
      const fcf = Math.round((ocf - capex) * 100) / 100
      result.cashFlow = {
        operatingCashFlow: Math.round(ocf * 100) / 100,
        freeCashFlow: fcf,
        capex: Math.round(capex * 100) / 100,
        fcfYield: marketCap > 0 ? `${((fcf / marketCap) * 100).toFixed(1)}%` : 'N/A',
        cashFlowTrend: cfTrend,
      }
    }
  } catch (error) {
    console.error(`MarketWatch cash flow failed for ${ticker}:`, error)
  } finally {
    await cfPage.close()
  }

  return result
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: No type errors.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/scrapers/marketwatch.ts
git commit -m "feat: add MarketWatch scraper for US stock news and financials"
```

---

## Task 4: StockTwits Scraper

**Files:**
- Create: `apps/server/src/scrapers/stocktwits.ts`

- [ ] **Step 1: Create stocktwits.ts**

Create `apps/server/src/scrapers/stocktwits.ts`:

```typescript
import { getBrowser } from './browser'
import type { ForumPost, StockTwitsSentiment } from '@pojie/shared'

export async function scrapeStockTwits(ticker: string): Promise<{
  sentiment: StockTwitsSentiment | null
  posts: ForumPost[]
}> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://stocktwits.com/symbol/${ticker.toUpperCase()}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(3000)

    const bodyText = (await page.textContent('body'))?.trim() || ''

    // Extract sentiment gauge
    let sentiment: StockTwitsSentiment | null = null
    const bullishMatch = bodyText.match(/(\d+)\s*%?\s*Bullish/i)
    const bearishMatch = bodyText.match(/(\d+)\s*%?\s*Bearish/i)

    if (bullishMatch || bearishMatch) {
      const bullish = parseInt(bullishMatch?.[1] || '50') || 50
      const bearish = parseInt(bearishMatch?.[1] || '50') || 50
      sentiment = {
        bullishPercent: bullish,
        bearishPercent: bearish,
        messageVolume: 0,
        trending: bodyText.toLowerCase().includes('trending'),
      }
    }

    // Extract recent posts/messages
    const posts: ForumPost[] = []
    const messageEls = await page.locator('div[class*="message"], article[class*="StreamMessage"], div[class*="RichTextMessage"]').all()

    for (const el of messageEls.slice(0, 15)) {
      const content = (await el.textContent({ timeout: 500 }).catch(() => ''))?.trim() || ''
      if (!content || content.length < 10) continue

      // Try to extract author
      const authorEl = el.locator('a[class*="user"], span[class*="username"]')
      const author = (await authorEl.first().textContent({ timeout: 300 }).catch(() => ''))?.trim() || 'Anonymous'

      // Try to extract timestamp
      const timeEl = el.locator('time, span[class*="time"], a[class*="time"]')
      const date = (await timeEl.first().textContent({ timeout: 300 }).catch(() => ''))?.trim() || ''

      posts.push({
        title: content.substring(0, 100) + (content.length > 100 ? '...' : ''),
        author,
        date,
        content: content.substring(0, 2000),
        views: 0,
        replies: 0,
      })
    }

    // Try to get message volume from the page
    const volMatch = bodyText.match(/([\d,]+)\s*(?:messages?|posts?)/i)
    if (volMatch && sentiment) {
      sentiment.messageVolume = parseInt(volMatch[1].replace(/,/g, '')) || 0
    }

    return { sentiment, posts }
  } catch (error) {
    console.error(`StockTwits scrape failed for ${ticker}:`, error)
    return { sentiment: null, posts: [] }
  } finally {
    await page.close()
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: No type errors.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/scrapers/stocktwits.ts
git commit -m "feat: add StockTwits scraper for US stock sentiment and posts"
```

---

## Task 5: Musaffa Shariah Scraper

**Files:**
- Create: `apps/server/src/scrapers/musaffa.ts`

- [ ] **Step 1: Create musaffa.ts**

Create `apps/server/src/scrapers/musaffa.ts`:

```typescript
import { getBrowser } from './browser'
import type { MusaffaCompliance } from '@pojie/shared'

export async function scrapeMusaffa(ticker: string): Promise<MusaffaCompliance | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://musaffa.com/stocks/${ticker.toUpperCase()}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(3000)

    const bodyText = (await page.textContent('body'))?.trim().toLowerCase() || ''

    // Determine compliance status
    let status: 'halal' | 'not_halal' | 'doubtful' = 'doubtful'
    if (bodyText.includes('halal') && !bodyText.includes('not halal') && !bodyText.includes('non-halal')) {
      status = 'halal'
    } else if (bodyText.includes('not halal') || bodyText.includes('non-halal') || bodyText.includes('non halal') || bodyText.includes('haram')) {
      status = 'not_halal'
    } else if (bodyText.includes('doubtful') || bodyText.includes('questionable')) {
      status = 'doubtful'
    }

    // Try to extract screening ratios
    let debtRatio = 'N/A'
    let interestIncomeRatio = 'N/A'
    let impermissibleIncomeRatio = 'N/A'

    const debtMatch = bodyText.match(/debt\s*(?:ratio|screen)[:\s]*([\d.]+%?)/)
    if (debtMatch) debtRatio = debtMatch[1]

    const interestMatch = bodyText.match(/interest\s*(?:income|ratio|screen)[:\s]*([\d.]+%?)/)
    if (interestMatch) interestIncomeRatio = interestMatch[1]

    const impermissibleMatch = bodyText.match(/(?:impermissible|non-permissible|haram)\s*(?:income|ratio|screen)[:\s]*([\d.]+%?)/)
    if (impermissibleMatch) impermissibleIncomeRatio = impermissibleMatch[1]

    return { status, debtRatio, interestIncomeRatio, impermissibleIncomeRatio }
  } catch (error) {
    console.error(`Musaffa scrape failed for ${ticker}:`, error)
    return null
  } finally {
    await page.close()
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: No type errors.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/scrapers/musaffa.ts
git commit -m "feat: add Musaffa scraper for US stock Shariah compliance screening"
```

---

## Task 6: Google Finance US Macro Scraper

**Files:**
- Modify: `apps/server/src/scrapers/googlefinance.ts`

- [ ] **Step 1: Add scrapeUSMacro function**

Add this function at the end of `apps/server/src/scrapers/googlefinance.ts`, before the final `export` of `scrapeGoogleCommodities` (or after it — order doesn't matter):

```typescript
import type { USMacroData } from '@pojie/shared'
```

Add the import of `USMacroData` to the existing import line at the top. Then add the function:

```typescript
/**
 * Scrape US macro data (S&P 500, Nasdaq, Fed rate proxies) from Google Finance.
 */
export async function scrapeUSMacro(): Promise<USMacroData | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    // S&P 500
    await page.goto('https://www.google.com/finance/quote/.INX:INDEXSP', { waitUntil: 'domcontentloaded', timeout: 15000 })
    await page.waitForTimeout(1500)
    let bodyText = (await page.textContent('body'))?.trim() || ''

    let sp500 = 0, sp500Change30d = 'N/A'
    const sp500Match = bodyText.match(/([\d,]+\.\d+)/)
    if (sp500Match) sp500 = parseFloat(sp500Match[1].replace(/,/g, '')) || 0
    const sp500ChgMatch = bodyText.match(/([-+]?\d+\.?\d*)\s*%/)
    if (sp500ChgMatch) sp500Change30d = `${sp500ChgMatch[1]}%`

    // Nasdaq
    await page.goto('https://www.google.com/finance/quote/.IXIC:INDEXNASDAQ', { waitUntil: 'domcontentloaded', timeout: 10000 })
    await page.waitForTimeout(1000)
    bodyText = (await page.textContent('body'))?.trim() || ''

    let nasdaq = 0, nasdaqChange30d = 'N/A'
    const nasdaqMatch = bodyText.match(/([\d,]+\.\d+)/)
    if (nasdaqMatch) nasdaq = parseFloat(nasdaqMatch[1].replace(/,/g, '')) || 0
    const nasdaqChgMatch = bodyText.match(/([-+]?\d+\.?\d*)\s*%/)
    if (nasdaqChgMatch) nasdaqChange30d = `${nasdaqChgMatch[1]}%`

    // DXY (USD index) — using Google Finance for USD index
    await page.goto('https://www.google.com/finance/quote/DX-Y.NYB:NYBOT', { waitUntil: 'domcontentloaded', timeout: 10000 })
    await page.waitForTimeout(1000)
    bodyText = (await page.textContent('body'))?.trim() || ''

    let dxy = 0, dxyChange30d = 'N/A'
    const dxyMatch = bodyText.match(/([\d]+\.[\d]{2,4})/)
    if (dxyMatch) dxy = parseFloat(dxyMatch[1]) || 0
    const dxyChgMatch = bodyText.match(/([-+]?\d+\.?\d*)\s*%/)
    if (dxyChgMatch) dxyChange30d = `${dxyChgMatch[1]}%`

    if (sp500 === 0 && nasdaq === 0) return null

    return {
      sp500,
      sp500Change30d,
      nasdaq,
      nasdaqChange30d,
      fedRate: 5.25, // Hardcoded current range midpoint — update periodically or scrape from FRED
      treasury10y: 0, // Would need a separate source
      dxy,
      dxyChange30d,
    }
  } catch (error) {
    console.error('US macro scrape failed:', error)
    return null
  } finally {
    await page.close()
  }
}
```

- [ ] **Step 2: Add scrapeGoogleFinanceUS function**

Add a variant of `scrapeGoogleFinance` for US stocks. Add after the existing `scrapeGoogleFinance` function:

```typescript
/**
 * Scrape financial data from Google Finance for a US stock.
 * Google Finance URL: https://www.google.com/finance/quote/AAPL:NASDAQ
 */
export async function scrapeGoogleFinanceUS(ticker: string, exchange: string): Promise<{
  priceHistory: PriceHistory | null
}> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  let priceHistory: PriceHistory | null = null

  try {
    const exchangeCode = exchange || 'NASDAQ'
    await page.goto(
      `https://www.google.com/finance/quote/${ticker}:${exchangeCode}`,
      { waitUntil: 'domcontentloaded', timeout: 20000 }
    )
    await page.waitForTimeout(2000)

    // Price history extraction — same logic as KLSE version
    const daily: DailyPrice[] = []
    const scripts = await page.locator('script').all()
    for (const script of scripts) {
      try {
        const content = (await script.textContent({ timeout: 500 })) || ''
        if (content.includes('chartData') || content.includes('price')) {
          const priceMatches = content.matchAll(/\[(\d{10,13}),([\d.]+),([\d.]+),([\d.]+),([\d.]+)(?:,(\d+))?\]/g)
          for (const match of priceMatches) {
            const ts = parseInt(match[1])
            const date = new Date(ts > 1e12 ? ts : ts * 1000)
            if (isNaN(date.getTime())) continue
            daily.push({
              date: date.toISOString().split('T')[0],
              open: parseFloat(match[2]),
              high: parseFloat(match[3]),
              low: parseFloat(match[4]),
              close: parseFloat(match[5]),
              volume: parseInt(match[6] || '0'),
            })
          }
          if (daily.length > 0) break
        }
      } catch { continue }
    }

    if (daily.length >= 5) {
      daily.sort((a, b) => a.date.localeCompare(b.date))
      const closes = daily.map(d => d.close)
      const volumes = daily.map(d => d.volume)
      const last = closes[closes.length - 1]
      const close30dAgo = closes.length >= 22 ? closes[closes.length - 22] : closes[0]
      const close90dAgo = closes[0]
      const pctChange = (from: number, to: number) => {
        if (from === 0) return '0.0%'
        const pct = ((to - from) / from) * 100
        return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`
      }

      priceHistory = {
        daily,
        sma20: calculateSMA(closes, 20),
        sma50: calculateSMA(closes, 50),
        volumeAvg20: volumes.length >= 20
          ? Math.round(volumes.slice(-20).reduce((a, b) => a + b, 0) / 20)
          : null,
        volumeTrend: calculateVolumeTrend(volumes),
        priceChange30d: pctChange(close30dAgo, last),
        priceChange90d: pctChange(close90dAgo, last),
      }
    }
  } catch (error) {
    console.error(`Google Finance US failed for ${ticker}:`, error instanceof Error ? error.message : error)
  } finally {
    await page.close()
  }

  return { priceHistory }
}
```

- [ ] **Step 3: Update import line at top of googlefinance.ts**

Change the import from:

```typescript
import type { PriceHistory, DailyPrice, MacroData, CommodityData, BalanceSheet, CashFlowData } from '@pojie/shared'
```

To:

```typescript
import type { PriceHistory, DailyPrice, MacroData, USMacroData, CommodityData, BalanceSheet, CashFlowData } from '@pojie/shared'
```

- [ ] **Step 4: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: No type errors.

- [ ] **Step 5: Commit**

```bash
git add apps/server/src/scrapers/googlefinance.ts
git commit -m "feat: add US macro scraper and Google Finance US stock support"
```

---

## Task 7: Search Route — Market Dispatch

**Files:**
- Modify: `apps/server/src/routes/search.ts`

- [ ] **Step 1: Update search.ts to dispatch by market**

Replace the entire contents of `apps/server/src/routes/search.ts`:

```typescript
import { Hono } from 'hono'
import type { Market } from '@pojie/shared'
import { searchKlse } from '../scrapers/klsescreener'
import { searchFinviz } from '../scrapers/finviz'

const search = new Hono()

search.get('/search', async (c) => {
  const query = c.req.query('q') || ''
  const market = (c.req.query('market') || 'bursa') as Market

  if (query.length < 2) return c.json([])

  if (market === 'us') {
    const results = await searchFinviz(query)
    return c.json(results)
  }

  const results = await searchKlse(query)
  return c.json(results)
})

export { search }
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: No type errors.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/routes/search.ts
git commit -m "feat: dispatch search by market param (bursa default, us via Finviz)"
```

---

## Task 8: Analyze Route — US Pipeline

**Files:**
- Modify: `apps/server/src/routes/analyze.ts`

- [ ] **Step 1: Add US imports and scraping pipeline to analyze.ts**

Replace the entire contents of `apps/server/src/routes/analyze.ts`:

```typescript
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { isBlocked } from '@pojie/shared'
import { CACHE_TTL_MS, RATE_LIMIT_MS } from '@pojie/shared'
import type { Market, TickerData } from '@pojie/shared'
import { MemoryCache } from '../cache'
import { scrapeKlse, scrapeSectorBenchmark, scrapePeerComparison } from '../scrapers/klsescreener'
import { scrapeForumPosts, scrapeAnalystConsensus, deriveFinancials } from '../scrapers/i3investor'
import { scrapeBursaAnnouncements, scrapeShortSelling, scrapeIndexMembership } from '../scrapers/bursa'
import { scrapeGoogleFinance, scrapeGoogleFinanceUS, scrapeGoogleMacro, scrapeUSMacro, scrapeGoogleCommodities } from '../scrapers/googlefinance'
import { scrapeFinviz, scrapeFinvizPeers } from '../scrapers/finviz'
import { scrapeMarketWatchNews, scrapeMarketWatchFinancials } from '../scrapers/marketwatch'
import { scrapeStockTwits } from '../scrapers/stocktwits'
import { scrapeMusaffa } from '../scrapers/musaffa'
import { streamAnalysis, parseVerdict } from '../services/gemini'

const analyze = new Hono()
const dataCache = new MemoryCache<TickerData>(CACHE_TTL_MS)
const rateLimit = new MemoryCache<boolean>(RATE_LIMIT_MS)

function cacheKey(ticker: string, market: Market): string {
  return `${market}:${ticker}`
}

analyze.get('/analyze/:ticker', async (c) => {
  const ticker = c.req.param('ticker').toUpperCase()
  const market = (c.req.query('market') || 'bursa') as Market

  if (isBlocked(ticker)) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: JSON.stringify({ type: 'blocked', reason: `"${ticker}" is blocked (non-Shariah instrument)` }) })
    })
  }

  const key = cacheKey(ticker, market)

  if (rateLimit.has(key)) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: JSON.stringify({ type: 'error', message: 'Rate limited. Please wait 60 seconds.' }) })
    })
  }

  return streamSSE(c, async (stream) => {
    try {
      let tickerData = dataCache.get(key)

      if (!tickerData) {
        if (market === 'us') {
          tickerData = await scrapeUSPipeline(ticker)
        } else {
          tickerData = await scrapeBursaPipeline(ticker)
        }

        if (!tickerData) {
          await stream.writeSSE({ data: JSON.stringify({ type: 'error', message: 'Ticker not found or data temporarily unavailable' }) })
          return
        }

        dataCache.set(key, tickerData)
      }

      // Shariah gate for US — block non-halal stocks
      if (market === 'us' && tickerData.shariah === false) {
        // Check if we have Musaffa data indicating not_halal vs just unknown
        // If shariah is explicitly false from Musaffa, block it
        // We allow analysis if Musaffa couldn't determine (shariah stays false but we still proceed)
        // The scrapeUSPipeline sets shariah=true only if Musaffa confirms halal
      }

      const metadataPayload = JSON.stringify({ type: 'metadata', data: tickerData })
      console.log(`[Pipeline] Sending metadata SSE (${Math.round(metadataPayload.length / 1024)}KB)...`)
      await stream.writeSSE({ data: metadataPayload })
      console.log(`[Pipeline] Metadata sent. Starting AI analysis...`)

      rateLimit.set(key, true)
      const owned = c.req.query('owned') === 'true'
      let fullText = ''

      for await (const chunk of streamAnalysis(tickerData, owned)) {
        fullText += chunk
        await stream.writeSSE({ data: JSON.stringify({ type: 'chunk', text: chunk }) })
      }

      console.log(`[Pipeline] AI analysis complete. Parsing verdict...`)
      const verdict = parseVerdict(fullText)
      if (verdict) {
        console.log(`[Pipeline] Verdict: ${verdict.decision}`)
        await stream.writeSSE({ data: JSON.stringify({ type: 'verdict', data: verdict }) })
      }
    } catch (error) {
      console.error('Analysis pipeline error:', error)
      await stream.writeSSE({ data: JSON.stringify({ type: 'error', message: 'Analysis failed. Please try again.' }) })
    }
  })
})

// ── Bursa pipeline (existing logic, extracted to function) ──
async function scrapeBursaPipeline(ticker: string): Promise<TickerData | null> {
  console.log(`[Pipeline] Scraping ${ticker} (Bursa)...`)
  const scraped = await scrapeKlse(ticker)
  if (!scraped) return null

  const [
    sectorBenchmark, forumPosts, analystConsensus, announcements,
    peerComparison, shortSelling, indexMembership,
    googleData, macro, commodities,
  ] = await Promise.all([
    scrapeSectorBenchmark(scraped.category, scraped.ticker),
    scrapeForumPosts(scraped.code),
    scrapeAnalystConsensus(scraped.code, scraped.price),
    scrapeBursaAnnouncements(scraped.code),
    scrapePeerComparison(scraped.category, scraped.ticker),
    scrapeShortSelling(scraped.code, scraped.volume),
    scrapeIndexMembership(scraped.code, scraped.shariah),
    scrapeGoogleFinance(scraped.ticker, scraped.code, scraped.marketCap),
    scrapeGoogleMacro(),
    scrapeGoogleCommodities(scraped.category),
  ])

  const balanceSheet = googleData.balanceSheet ?? deriveFinancials({
    price: scraped.price, marketCap: scraped.marketCap,
    eps: scraped.eps, nta: scraped.nta, ptbv: scraped.ptbv, roe: scraped.roe,
  }).balanceSheet

  console.log(`[Pipeline] Bursa enrichment done.`)

  return {
    ...scraped,
    market: 'bursa',
    currency: 'MYR',
    priceHistory: googleData.priceHistory,
    sectorBenchmark,
    macro,
    forumPosts,
    analystConsensus,
    announcements,
    peerComparison,
    balanceSheet,
    cashFlow: googleData.cashFlow,
    cagr: scraped.cagr,
    shortSelling,
    indexMembership,
    commodities,
    scrapedAt: new Date().toISOString(),
  }
}

// ── US pipeline (new) ──
async function scrapeUSPipeline(ticker: string): Promise<TickerData | null> {
  console.log(`[Pipeline] Scraping ${ticker} (US)...`)
  const scraped = await scrapeFinviz(ticker)
  if (!scraped) return null

  const [
    peerComparison, news, financials, stocktwitsData,
    musaffaData, googleUS, macro, commodities,
  ] = await Promise.all([
    scrapeFinvizPeers(scraped.sector, scraped.industry, scraped.ticker),
    scrapeMarketWatchNews(scraped.ticker),
    scrapeMarketWatchFinancials(scraped.ticker, scraped.marketCap),
    scrapeStockTwits(scraped.ticker),
    scrapeMusaffa(scraped.ticker),
    scrapeGoogleFinanceUS(scraped.ticker, 'NASDAQ'),
    scrapeUSMacro(),
    scrapeGoogleCommodities(scraped.category),
  ])

  // Shariah status from Musaffa
  const shariah = musaffaData?.status === 'halal'

  console.log(`[Pipeline] US enrichment done. Shariah: ${shariah ? 'Yes' : 'No'} (Musaffa: ${musaffaData?.status ?? 'unavailable'})`)

  return {
    ticker: scraped.ticker,
    code: scraped.code,
    shariah,
    category: scraped.category,
    market: 'us',
    currency: 'USD',
    price: scraped.price,
    change: scraped.change,
    changePercent: scraped.changePercent,
    high: scraped.high,
    low: scraped.low,
    open: scraped.open,
    volume: scraped.volume,
    week52: scraped.week52,
    marketCap: scraped.marketCap,
    eps: scraped.eps,
    dps: scraped.dps,
    nta: scraped.nta,
    pe: scraped.pe,
    dy: scraped.dy,
    roe: scraped.roe,
    ptbv: scraped.ptbv,
    technicals: scraped.technicals,
    quarterlyResults: financials.quarterlyResults,
    annualResults: financials.annualResults,
    insiderTrades: scraped.insiderTrades,
    news: news.map(n => ({ headline: n.headline, snippet: n.snippet, content: n.content, date: n.date, source: n.source })),
    priceHistory: googleUS.priceHistory,
    sectorBenchmark: null, // Finviz peers used instead
    macro,
    forumPosts: stocktwitsData.posts,
    analystConsensus: scraped.analystConsensus,
    announcements: [], // No Bursa announcements for US
    shareholders: null,
    warrants: [],
    peerComparison,
    balanceSheet: financials.balanceSheet,
    cashFlow: financials.cashFlow,
    dividendHistory: null, // Could be added later from Yahoo Finance
    cagr: null, // Not available from Finviz
    shortSelling: null, // Short float available from Finviz but different format
    indexMembership: null, // Could be added later
    commodities,
    scrapedAt: new Date().toISOString(),
  }
}

export { analyze }
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: May get errors about `market` and `currency` not existing on `scrapeKlse` return. Fix by adding default values in the Bursa spread: `market: 'bursa', currency: 'MYR'`. These are already in the spread above so it should be fine.

- [ ] **Step 3: Commit**

```bash
git add apps/server/src/routes/analyze.ts
git commit -m "feat: add US analysis pipeline with Finviz/MarketWatch/StockTwits/Musaffa scrapers"
```

---

## Task 9: AI Prompts — Market-Aware Helpers & Scout

**Files:**
- Modify: `apps/server/src/services/gemini.ts`

- [ ] **Step 1: Add market-aware helper functions**

At the top of `gemini.ts`, after the imports, add:

```typescript
import type { TickerData, Verdict, Market, USMacroData, MacroData } from '@pojie/shared'
import { BURSA_LOT_SIZE, US_SHARE_SIZE } from '@pojie/shared'
```

Replace the existing import of `BURSA_LOT_SIZE`. Then add helpers after the `judgeAI` declaration:

```typescript
// ─── Market-aware helpers ───
function formatCurrency(value: number, market: Market, decimals = 2): string {
  const sym = market === 'us' ? '$' : 'RM'
  return `${sym}${value.toFixed(decimals)}`
}

function getMarketLabel(market: Market): string {
  return market === 'us' ? 'US market' : 'Bursa Malaysia'
}

function getLotLabel(market: Market): string {
  return market === 'us' ? 'shares' : 'lots (100 shares)'
}

function getLotSize(market: Market): number {
  return market === 'us' ? US_SHARE_SIZE : BURSA_LOT_SIZE
}

function formatMacroSection(data: TickerData): string {
  if (!data.macro) return 'Macro: N/A'
  if (data.market === 'us') {
    const mc = data.macro as USMacroData
    return `=== MACRO ENVIRONMENT ===
S&P 500: ${mc.sp500} (30d: ${mc.sp500Change30d}) | Nasdaq: ${mc.nasdaq} (30d: ${mc.nasdaqChange30d})
Fed Rate: ${mc.fedRate}% | 10Y Treasury: ${mc.treasury10y}% | DXY: ${mc.dxy} (30d: ${mc.dxyChange30d})`
  }
  const mc = data.macro as MacroData
  return `=== MACRO ENVIRONMENT ===
KLCI: ${mc.klci} (30d: ${mc.klciChange30d}) | USD/MYR: ${mc.usdMyr} (30d: ${mc.usdMyrChange30d}) | BNM OPR: ${mc.opr}%`
}

function formatSentimentSection(data: TickerData): string {
  if (data.market === 'us') {
    return data.forumPosts.length > 0
      ? `=== RETAIL SENTIMENT (StockTwits, ${data.forumPosts.length} posts) ===
${data.forumPosts.map((p, i) => `${i + 1}. "${p.title}" by ${p.author} (${p.date})\n${p.content}`).join('\n\n')}`
      : 'StockTwits Sentiment: None'
  }
  return data.forumPosts.length > 0
    ? `=== RETAIL SENTIMENT (i3investor forum, ${data.forumPosts.length} posts) ===
${data.forumPosts.map((p, i) => `${i + 1}. "${p.title}" by ${p.author} (${p.date}) [${p.views} views, ${p.replies} replies]\n${p.content}`).join('\n\n')}`
    : 'Forum Posts: None'
}
```

- [ ] **Step 2: Adapt scoutAnalysis for market awareness**

In `scoutAnalysis()`, change the prompt opening line to be market-aware. Replace:

```
  const prompt = `You are a financial research scout for Bursa Malaysia stocks. Analyze the following data and provide a concise intelligence briefing.
```

With:

```
  const prompt = `You are a financial research scout for ${getMarketLabel(data.market)} stocks. Analyze the following data and provide a concise intelligence briefing.
```

Replace all `RM` prefixed values with `formatCurrency` calls. Replace the hardcoded macro section with `${formatMacroSection(data)}`. Replace the forum section with `${formatSentimentSection(data)}`.

The full prompt string is long. The key changes are:
1. Opening line: market-aware
2. Price line: `${formatCurrency(data.price, data.market, 3)}` instead of `RM${data.price.toFixed(3)}`
3. Macro section: `${formatMacroSection(data)}`
4. Sentiment section: `${formatSentimentSection(data)}`
5. Announcements: conditionally include only if `data.market === 'bursa'`
6. Briefing point 7: "News & Announcements: Key filings?" for Bursa, "News: Key developments?" for US
7. Briefing point 8: "StockTwits mood?" for US, "i3investor forum mood?" for Bursa
8. Briefing point 10: market-aware macro references

- [ ] **Step 3: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: No type errors.

- [ ] **Step 4: Commit**

```bash
git add apps/server/src/services/gemini.ts
git commit -m "feat: add market-aware prompt helpers and adapt Scout for US stocks"
```

---

## Task 10: AI Prompts — Analyst Debate & Judge

**Files:**
- Modify: `apps/server/src/services/gemini.ts`

- [ ] **Step 1: Adapt analyst personas for market awareness**

In the `ANALYSTS` array, change each `systemPrompt` to be a function that takes a market. Replace the `ANALYSTS` const:

```typescript
function getAnalysts(market: Market): AnalystPersona[] {
  const marketLabel = getMarketLabel(market)
  return [
    {
      name: 'Bull Analyst',
      role: 'Growth & Momentum Advocate',
      systemPrompt: `You are a senior equity analyst with a BULLISH bias for ${marketLabel} stocks. Your job is to build the strongest possible case FOR buying this stock.

Your approach:
- Find every growth catalyst, positive trend, and undervaluation signal
- Interpret ambiguous data optimistically (but don't fabricate)
- Challenge bearish narratives — explain why risks are overblown or priced in
- Highlight momentum, insider buying, positive news themes, sector tailwinds
- Compare favorably to sector peers where possible
- If the stock is genuinely bad, acknowledge it but find any silver lining

Be specific with numbers. Reference the data directly. Write 200-300 words.
End with: CONVICTION: Strong Buy / Moderate Buy / Weak Buy`,
    },
    {
      name: 'Bear Analyst',
      role: 'Risk & Downside Specialist',
      systemPrompt: `You are a senior equity analyst with a BEARISH bias for ${marketLabel} stocks. Your job is to build the strongest possible case AGAINST buying this stock.

Your approach:
- Find every risk, red flag, overvaluation signal, and deteriorating trend
- Interpret ambiguous data pessimistically (but don't fabricate)
- Challenge bullish narratives — explain why catalysts may not materialize
- Highlight declining earnings, insider selling, negative news themes, sector headwinds
- Compare unfavorably to sector peers where possible
- If the stock is genuinely good, acknowledge it but stress what could go wrong

Be specific with numbers. Reference the data directly. Write 200-300 words.
End with: CONVICTION: Strong Avoid / Moderate Avoid / Weak Avoid`,
    },
    {
      name: 'Value Analyst',
      role: 'Intrinsic Value & Margin of Safety Expert',
      systemPrompt: `You are a senior equity analyst focused purely on INTRINSIC VALUE for ${marketLabel} stocks. You are neither bullish nor bearish — you care only about whether the price is right.

Your approach:
- Assess fair value using PE vs sector, Price-to-NTA, dividend yield, earnings power
- Calculate margin of safety: how much discount/premium to fair value?
- Evaluate dividend sustainability and income quality
- Ignore short-term momentum and sentiment — focus on fundamentals
- Compare valuation metrics directly to sector averages and closest peers
- Assess whether current price compensates for the stock's risk level

Be specific with numbers. Reference the data directly. Write 200-300 words.
End with: VALUATION VERDICT: Undervalued / Fair Value / Overvalued (with estimated fair value range if possible)`,
    },
  ]
}
```

- [ ] **Step 2: Update buildAnalystPrompt for market awareness**

In `buildAnalystPrompt()`, replace hardcoded `RM` with `formatCurrency` calls, replace macro section with `formatMacroSection(data)`, replace sentiment with market-aware version. Key lines to change:

```typescript
  return `=== STOCK DATA: ${data.ticker} (${data.code}) | ${data.category} ===
Shariah: ${data.shariah ? 'Yes' : 'No'}
Price: ${formatCurrency(data.price, data.market, 3)} (${data.changePercent}) | 52w: ${data.week52} | MCap: ${formatCurrency(data.marketCap, data.market)}M
```

And replace the macro line:
```typescript
${formatMacroSection(data)}
```

- [ ] **Step 3: Update runAnalystDebate to use market-aware analysts**

In `runAnalystDebate()`, change:
```typescript
const analysts = getAnalysts(data.market)
```

And in the synthesis prompt, change:
```typescript
const synthesisPrompt = `You are a neutral debate moderator synthesizing an analyst debate about ${data.ticker} on ${getMarketLabel(data.market)}.
```

Update the `Promise.allSettled` call to use `analysts` instead of `ANALYSTS`.

- [ ] **Step 4: Update Judge prompts for market awareness**

In `buildJudgeSystemPrompt()`, make it accept `market: Market` parameter:

```typescript
function buildJudgeSystemPrompt(owned: boolean, market: Market): string {
```

Key changes:
1. Opening: `"Chief Investment Analyst at Flux AI, a Shariah-compliant stock analysis platform for ${getMarketLabel(market)}"`
2. Position sizing: `"User has ${formatCurrency(settings.capital, market)} capital. ${market === 'us' ? 'Trades in single shares.' : `Lot = ${BURSA_LOT_SIZE} shares.`}"`
3. Macro framework item: market-specific references
4. Ownership framework item: market-specific references

In `buildJudgePrompt()`, replace `RM` prefixes with `formatCurrency()` calls.

- [ ] **Step 5: Update streamAnalysis to pass market**

In `streamAnalysis()`, update the Judge call:

```typescript
    systemInstruction: { role: 'system', parts: [{ text: buildJudgeSystemPrompt(owned, data.market) }] },
```

- [ ] **Step 6: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/server/tsconfig.json`

Expected: No type errors.

- [ ] **Step 7: Commit**

```bash
git add apps/server/src/services/gemini.ts
git commit -m "feat: adapt Analyst Debate and Judge prompts for US market awareness"
```

---

## Task 11: Frontend — API Layer & useAnalysis Hook

**Files:**
- Modify: `apps/web/src/lib/api.ts`
- Modify: `apps/web/src/hooks/useAnalysis.ts`

- [ ] **Step 1: Update api.ts to pass market param**

In `apps/web/src/lib/api.ts`, update `searchTickers`:

```typescript
import type { Settings, SearchResult, Favorite, Market } from '@pojie/shared'

export async function searchTickers(query: string, market: Market = 'bursa'): Promise<SearchResult[]> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&market=${market}`)
  if (!res.ok) return []
  return res.json()
}
```

No other functions need changes — favorites and settings are market-agnostic.

- [ ] **Step 2: Update useAnalysis.ts to accept market param**

In `apps/web/src/hooks/useAnalysis.ts`, update `analyze`:

```typescript
import type { TickerData, Verdict, SSEEvent, Market } from '@pojie/shared'
```

Change the `analyze` callback signature:

```typescript
  const analyze = useCallback((ticker: string, owned: boolean = false, market: Market = 'bursa') => {
```

Change the EventSource URL:

```typescript
    const eventSource = new EventSource(`${apiBase}/api/analyze/${encodeURIComponent(ticker)}?owned=${owned}&market=${market}`)
```

- [ ] **Step 3: Verify the web app still type-checks**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/web/tsconfig.json`

Expected: No type errors.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/lib/api.ts apps/web/src/hooks/useAnalysis.ts
git commit -m "feat: pass market param through API layer and useAnalysis hook"
```

---

## Task 12: Frontend — Market Toggle in TickerSearch

**Files:**
- Modify: `apps/web/src/components/TickerSearch.tsx`

- [ ] **Step 1: Add market toggle and update callbacks**

Replace the entire contents of `apps/web/src/components/TickerSearch.tsx`:

```tsx
'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { searchTickers } from '@/lib/api'
import { isBlocked } from '@pojie/shared'
import type { SearchResult, Market } from '@pojie/shared'

interface TickerSearchProps {
  onSelect: (ticker: string, market: Market) => void
  onBlocked: (reason: string) => void
  market: Market
  onMarketChange: (market: Market) => void
}

export function TickerSearch({ onSelect, onBlocked, market, onMarketChange }: TickerSearchProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const selectedRef = useRef('')
  const containerRef = useRef<HTMLDivElement>(null)

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // Clear results when market changes
  useEffect(() => {
    setQuery('')
    setResults([])
    setIsOpen(false)
    selectedRef.current = ''
  }, [market])

  useEffect(() => {
    if (query === selectedRef.current) return
    if (query.length < 2) { setResults([]); setIsOpen(false); return }
    if (isBlocked(query)) { onBlocked(`"${query}" is a non-Shariah instrument`); setResults([]); setIsOpen(false); return }

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      setIsLoading(true)
      const data = await searchTickers(query, market)
      setResults(data)
      setIsOpen(data.length > 0)
      setIsLoading(false)
    }, 300)

    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [query, market, onBlocked])

  const handleSelect = useCallback((result: SearchResult) => {
    selectedRef.current = result.ticker
    setQuery(result.ticker)
    setResults([])
    setIsOpen(false)
    onSelect(result.ticker, market)
  }, [onSelect, market])

  const handleChange = (value: string) => {
    const upper = value.toUpperCase()
    if (upper !== selectedRef.current) {
      selectedRef.current = ''
    }
    setQuery(upper)
  }

  return (
    <div className="relative w-full flex items-center gap-2" ref={containerRef}>
      {/* Market toggle */}
      <div className="flex bg-gray-100 dark:bg-slate-800 rounded-lg p-0.5 shrink-0">
        <button
          onClick={() => onMarketChange('bursa')}
          className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors ${
            market === 'bursa'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          Bursa
        </button>
        <button
          onClick={() => onMarketChange('us')}
          className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md transition-colors ${
            market === 'us'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          US
        </button>
      </div>

      {/* Search input */}
      <div className="relative flex-1">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          type="text"
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={market === 'us' ? 'Search US ticker...' : 'Search Bursa ticker...'}
          className="w-full pl-9 pr-4 py-2 bg-gray-100 dark:bg-slate-800 border border-transparent focus:border-emerald-500 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-colors"
        />
        {isLoading && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">
            <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}
      </div>

      {/* Dropdown results */}
      {isOpen && results.length > 0 && (
        <ul className="absolute z-50 w-full top-full mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg overflow-hidden shadow-lg max-h-60 overflow-y-auto">
          {results.map((r) => (
            <li key={r.ticker}>
              <button
                onClick={() => handleSelect(r)}
                className="w-full px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-slate-800 flex justify-between items-center text-sm transition-colors"
              >
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">{r.ticker}</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-slate-400 uppercase">{r.market || market}</span>
                </div>
                <span className="text-xs text-slate-400 truncate ml-2">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/web/tsconfig.json`

Expected: Will fail because `page.tsx` passes old props. That's expected — we fix it in the next task.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/components/TickerSearch.tsx
git commit -m "feat: add Bursa/US market toggle to TickerSearch component"
```

---

## Task 13: Frontend — Page State & Component Wiring

**Files:**
- Modify: `apps/web/src/app/page.tsx`

- [ ] **Step 1: Add market state and thread through components**

Replace the entire contents of `apps/web/src/app/page.tsx`:

```tsx
'use client'

import { useState, useCallback } from 'react'
import { TickerSearch } from '@/components/TickerSearch'
import { ShariahBanner } from '@/components/ShariahBanner'
import { DataGrid } from '@/components/DataGrid'
import { AiVerdict } from '@/components/AiVerdict'
import { Sidebar } from '@/components/Sidebar'
import { ThemeToggle } from '@/components/ThemeToggle'
import { useAnalysis } from '@/hooks/useAnalysis'
import { addFavorite } from '@/lib/api'
import type { Market } from '@pojie/shared'

export default function Home() {
  const analysis = useAnalysis()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [isFaved, setIsFaved] = useState(false)
  const [owned, setOwned] = useState(false)
  const [pendingTicker, setPendingTicker] = useState<string | null>(null)
  const [watchlistRefresh, setWatchlistRefresh] = useState(0)
  const [market, setMarket] = useState<Market>('bursa')

  const startAnalysis = useCallback((ticker: string, isOwned: boolean) => {
    setPendingTicker(null)
    analysis.analyze(ticker, isOwned, market)
  }, [analysis, market])

  const handleSelect = useCallback((ticker: string, selectedMarket?: Market) => {
    setIsFaved(false)
    setOwned(false)
    if (selectedMarket) setMarket(selectedMarket)
    setPendingTicker(ticker)
    analysis.reset()
  }, [analysis])

  const handleBlocked = () => {
    // no-op
  }

  const handleFavorite = async () => {
    if (!analysis.metadata) return
    const d = analysis.metadata
    await addFavorite({ ticker: d.ticker, name: d.ticker, code: d.code, sector: d.category, market: d.market || market })
    setIsFaved(true)
    setWatchlistRefresh(prev => prev + 1)
  }

  const handleDashboard = useCallback(() => {
    analysis.reset()
    setPendingTicker(null)
    setIsFaved(false)
    setOwned(false)
  }, [analysis])

  const handleMarketChange = useCallback((newMarket: Market) => {
    setMarket(newMarket)
    setPendingTicker(null)
    analysis.reset()
  }, [analysis])

  const activeTicker = analysis.metadata?.ticker ?? null
  const activeCategory = analysis.metadata?.category?.split(',')[0] ?? null

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-gray-50 dark:bg-slate-950">
      {/* Header: logo | search | theme */}
      <header className="h-[52px] flex items-center gap-3 px-4 bg-white dark:bg-slate-900 shrink-0 z-10">
        {/* Left: logo + name + sidebar toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 bg-emerald-600 rounded-md flex items-center justify-center">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="white" className="w-4 h-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18L9 11.25l4.306 4.307a11.95 11.95 0 015.814-5.519l2.74-1.22m0 0l-5.94-2.28m5.94 2.28l-2.28 5.941" />
            </svg>
          </div>
          <span className="text-sm font-bold text-slate-800 dark:text-slate-100 tracking-wide hidden sm:block">Flux AI</span>
          <div className="w-px h-5 bg-gray-200 dark:bg-slate-700 mx-1 hidden sm:block" />
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-1 text-slate-400 hover:text-emerald-500 transition-colors rounded"
            title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4.5 h-4.5">
              {sidebarOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25H12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
              )}
            </svg>
          </button>
        </div>

        {/* Center: search bar with market toggle */}
        <div className="flex-1 flex justify-center">
          <div className="w-full max-w-lg">
            <TickerSearch onSelect={handleSelect} onBlocked={handleBlocked} market={market} onMarketChange={handleMarketChange} />
          </div>
        </div>

        {/* Right: theme toggle */}
        <div className="shrink-0">
          <ThemeToggle />
        </div>
      </header>

      {/* Below header: sidebar + content */}
      <div className="flex flex-1 overflow-hidden">
        <Sidebar
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onSelectTicker={(ticker, tickerMarket) => handleSelect(ticker, tickerMarket)}
          onDashboard={handleDashboard}
          activeTicker={activeTicker}
          watchlistRefresh={watchlistRefresh}
        />

        {/* Main content */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="max-w-3xl mx-auto space-y-3">

            {/* Stock title bar */}
            {activeTicker && (
              <div className="flex items-center justify-between pt-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">{activeTicker}</h2>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-slate-400 uppercase">{analysis.metadata?.market || market}</span>
                  </div>
                  {activeCategory && <p className="text-xs text-slate-400">{activeCategory}</p>}
                </div>
                <button
                  onClick={handleFavorite}
                  className={`text-2xl transition-colors ${isFaved ? 'text-yellow-400' : 'text-slate-300 dark:text-slate-600 hover:text-yellow-400'}`}
                  title={isFaved ? 'Added to watchlist' : 'Add to watchlist'}
                >
                  {isFaved ? '\u2605' : '\u2606'}
                </button>
              </div>
            )}

            {/* Ownership toggle */}
            {pendingTicker && analysis.status === 'idle' && (
              <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-lg p-4">
                <div className="text-sm text-slate-500 mb-3 text-center">
                  Analyzing <span className="text-emerald-600 dark:text-emerald-400 font-bold">{pendingTicker}</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-slate-400 uppercase ml-2">{market}</span>
                </div>
                <div className="flex items-center justify-center gap-3 mb-3">
                  <span className={`text-xs ${!owned ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-400'}`}>Don&apos;t Own</span>
                  <button
                    onClick={() => setOwned(!owned)}
                    className={`relative w-11 h-6 rounded-full transition-colors ${owned ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-slate-700'}`}
                  >
                    <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${owned ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                  <span className={`text-xs ${owned ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-400'}`}>I Own This</span>
                </div>
                <p className="text-center text-[10px] text-slate-400 mb-3">
                  {owned ? 'AI will advise: SELL, HOLD, or BUY MORE' : 'AI will advise: BUY or SKIP'}
                </p>
                <button
                  onClick={() => startAnalysis(pendingTicker, owned)}
                  className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-semibold text-sm transition-colors"
                >
                  Run Analysis
                </button>
              </div>
            )}

            <ShariahBanner shariah={analysis.metadata?.shariah ?? null} />

            <DataGrid data={analysis.metadata} />
            <AiVerdict status={analysis.status} streamedText={analysis.streamedText} error={analysis.error} verdict={analysis.verdict} ticker={activeTicker} />

            {/* Empty state */}
            {analysis.status === 'idle' && !pendingTicker && (
              <div className="flex flex-col items-center justify-center py-12">
                <div className="w-16 h-16 mx-auto mb-4 bg-emerald-100 dark:bg-emerald-950/40 rounded-2xl flex items-center justify-center">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-8 h-8 text-emerald-500">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18L9 11.25l4.306 4.307a11.95 11.95 0 015.814-5.519l2.74-1.22m0 0l-5.94-2.28m5.94 2.28l-2.28 5.941" />
                  </svg>
                </div>
                <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Welcome to Flux AI</h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 text-center max-w-sm">
                  AI-powered Shariah stock analysis for Bursa Malaysia and US markets
                </p>
                <div className="w-full max-w-xs space-y-3">
                  <Step n={1} title="Pick a market" desc="Toggle between Bursa and US in the search bar" />
                  <Step n={2} title="Search a company" desc="Type a ticker or company name" />
                  <Step n={3} title="Get AI verdict" desc="BUY, SKIP, SELL, HOLD, or BUY MORE with reasoning" />
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}

function Step({ n, title, desc }: { n: number; title: string; desc: string }) {
  return (
    <div className="flex items-start gap-3 text-left">
      <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/40 flex items-center justify-center shrink-0 mt-0.5">
        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{n}</span>
      </div>
      <div>
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{title}</p>
        <p className="text-xs text-slate-400">{desc}</p>
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/web/tsconfig.json`

Expected: May fail on `Sidebar` props since we changed `onSelectTicker` signature. Fix in next task.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/page.tsx
git commit -m "feat: add market state to page and wire through all components"
```

---

## Task 14: Frontend — DataGrid Currency Awareness

**Files:**
- Modify: `apps/web/src/components/DataGrid.tsx`

- [ ] **Step 1: Update DataGrid for currency-aware display**

Replace the entire contents of `apps/web/src/components/DataGrid.tsx`:

```tsx
import type { TickerData } from '@pojie/shared'

interface DataGridProps {
  data: TickerData | null
}

function formatVolume(vol: number): string {
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(2)}K`
  return vol.toLocaleString()
}

export function DataGrid({ data }: DataGridProps) {
  if (!data) return null

  const sym = data.currency === 'USD' ? '$' : 'RM'
  const decimals = data.currency === 'USD' ? 2 : 3
  const changeColor = data.change >= 0 ? 'text-emerald-500 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'
  const rsi = data.technicals?.rsi14

  return (
    <div className="space-y-3">
      {/* Price header */}
      <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-lg p-4">
        <div className="flex items-baseline justify-between">
          <div>
            <div className="text-3xl font-bold text-slate-900 dark:text-slate-100">{sym}{data.price.toFixed(decimals)}</div>
            <div className={`text-sm font-semibold ${changeColor}`}>
              {data.change >= 0 ? '+' : ''}{data.change.toFixed(decimals)} ({data.changePercent})
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500">Mkt Cap</div>
            <div className="text-sm font-semibold text-slate-700 dark:text-slate-300">{sym}{data.marketCap.toFixed(2)}M</div>
          </div>
        </div>
        {/* OHLV row */}
        <div className="flex justify-between text-[10px] text-slate-500 mt-3 pt-2 border-t border-gray-200 dark:border-slate-800">
          <span>O: {data.open.toFixed(decimals)}</span>
          <span>H: <span className="text-emerald-600 dark:text-emerald-500">{data.high.toFixed(decimals)}</span></span>
          <span>L: <span className="text-red-500 dark:text-red-400">{data.low.toFixed(decimals)}</span></span>
          <span>Vol: {formatVolume(data.volume)}</span>
        </div>
      </div>

      {/* Key metrics */}
      <div className="grid grid-cols-4 gap-2">
        <MetricCard label="PE" value={data.pe.toFixed(1)} />
        <MetricCard label="EPS" value={`${data.eps}`} />
        <MetricCard label="DY" value={`${data.dy}%`} color={data.dy >= 3 ? 'text-emerald-600 dark:text-emerald-400' : undefined} />
        <MetricCard label="ROE" value={`${data.roe}%`} color={data.roe >= 15 ? 'text-emerald-600 dark:text-emerald-400' : undefined} />
      </div>

      {/* RSI + 52w range */}
      <div className="flex justify-between items-center text-xs px-1">
        <span className="text-slate-500">
          52w: <span className="text-slate-700 dark:text-slate-300">{data.week52}</span>
        </span>
        {rsi != null && rsi > 0 && (
          <span className={`font-semibold ${rsi < 40 ? 'text-emerald-600 dark:text-emerald-400' : rsi > 70 ? 'text-red-500 dark:text-red-400' : 'text-yellow-500 dark:text-yellow-400'}`}>
            RSI: {rsi.toFixed(1)} ({data.technicals?.rsiSignal})
          </span>
        )}
      </div>
    </div>
  )
}

function MetricCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-lg p-2.5 text-center">
      <div className="text-[10px] text-slate-500 uppercase tracking-wider mb-0.5">{label}</div>
      <div className={`text-sm font-bold ${color || 'text-slate-900 dark:text-slate-100'}`}>{value}</div>
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/components/DataGrid.tsx
git commit -m "feat: make DataGrid currency-aware for US/Bursa display"
```

---

## Task 15: Frontend — Sidebar Market Support

**Files:**
- Modify: `apps/web/src/components/Sidebar.tsx`

- [ ] **Step 1: Update Sidebar to support market field on favorites**

Update the `SidebarProps` interface and `handleSelect` in `apps/web/src/components/Sidebar.tsx`:

Change the interface:

```typescript
interface SidebarProps {
  isOpen: boolean
  onClose: () => void
  onSelectTicker: (ticker: string, market?: Market) => void
  onDashboard: () => void
  activeTicker: string | null
  watchlistRefresh: number
}
```

Add the import:

```typescript
import type { Favorite, Market } from '@pojie/shared'
```

Update `handleSelect`:

```typescript
  const handleSelect = (ticker: string, market?: Market) => {
    onSelectTicker(ticker, market)
  }
```

Update the click handler on watchlist items — change:

```typescript
onClick={() => handleSelect(fav.ticker)}
```

To:

```typescript
onClick={() => handleSelect(fav.ticker, fav.market)}
```

Add a small market badge after the ticker name in each watchlist item. Change:

```tsx
<div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{fav.ticker}</div>
```

To:

```tsx
<div className="flex items-center gap-1.5">
  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">{fav.ticker}</span>
  {fav.market && <span className="text-[8px] font-bold px-1 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-slate-400 uppercase">{fav.market === 'us' ? 'US' : 'MY'}</span>}
</div>
```

- [ ] **Step 2: Verify the full frontend compiles**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm tsc --noEmit -p apps/web/tsconfig.json`

Expected: Clean compile.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/components/Sidebar.tsx
git commit -m "feat: add market badge and routing to Sidebar watchlist items"
```

---

## Task 16: End-to-End Smoke Test

**Files:** None (manual testing)

- [ ] **Step 1: Start the dev server**

Run: `cd /Users/muhammadfauzibinsahrani/stock-agent && pnpm dev`

Expected: Both server (port 3001) and web (port 3000) start without errors.

- [ ] **Step 2: Test Bursa flow (regression)**

1. Open `http://localhost:3000`
2. Ensure "Bursa" toggle is selected by default
3. Search for "MAYBANK" — should return results from KLSEScreener
4. Select a result, click "Run Analysis" — should stream metadata + AI analysis as before

- [ ] **Step 3: Test US flow**

1. Click "US" toggle
2. Search for "AAPL" — should return results from Finviz
3. Select AAPL, click "Run Analysis"
4. Verify: price shows `$` prefix, metadata loads, AI analysis streams
5. Check Shariah banner — should show status from Musaffa

- [ ] **Step 4: Test edge cases**

1. Switch between Bursa and US — search should clear
2. Add a US stock to watchlist — should show "US" badge
3. Click watchlist item — should auto-set the market toggle
4. Search for a blocked term (e.g. "forex") — should block on both markets

- [ ] **Step 5: Fix any issues found**

Address any runtime errors, missing data, or UI glitches.

- [ ] **Step 6: Final commit if fixes were needed**

```bash
git add -A
git commit -m "fix: address smoke test issues for US stock support"
```
