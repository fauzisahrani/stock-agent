# US Stock Support — Design Spec

**Date:** 2026-04-09
**Status:** Approved

## Overview

Add US stock analysis alongside existing Bursa Malaysia support. Users select a market via a toggle, and the system dispatches to market-specific scrapers while sharing the same AI pipeline structure, SSE protocol, and frontend components.

## Decisions

| Decision | Choice |
|----------|--------|
| Shariah screening for US | Yes — via Musaffa scraper |
| Market selection UX | Toggle/tab in search bar (Bursa \| US) |
| US data sources | Finviz + MarketWatch + StockTwits (web scraping) |
| Shariah source | Musaffa (scrape compliance status) |
| AI pipeline | Same 3-stage (Scout → Debate → Judge) with adapted prompts |
| Capital model | Single pool — system calculates shares (US, lot=1) or lots (Bursa, lot=100) |
| Architecture | Market abstraction layer — shared pipeline, market-specific scrapers |

---

## Section 1: Market Type & Shared Types

A `Market` type (`'bursa' | 'us'`) threads through the entire system.

### Changes to `packages/shared/src/types.ts`

- Add `market: Market` field to `TickerData`, `SearchResult`, `Favorite`
- Add `currency: 'MYR' | 'USD'` to `TickerData` for display formatting
- Add `USMacroData` interface:
  - `sp500: number`, `sp500Change30d: string`
  - `nasdaq: number`, `nasdaqChange30d: string`
  - `fedRate: number` (Fed funds rate)
  - `treasury10y: number` (10-year Treasury yield)
  - `dxy: number`, `dxyChange30d: string` (USD index)
- Union macro field: `macro: MacroData | USMacroData | null`
- Add `StockTwitsSentiment` interface:
  - `bullishPercent: number`, `bearishPercent: number`
  - `messageVolume: number`, `trending: boolean`
- Add `MusaffaCompliance` interface:
  - `status: 'halal' | 'not_halal' | 'doubtful'`
  - `debtRatio: string`, `interestIncomeRatio: string`, `impermissibleIncomeRatio: string`
- Add `USIndexMembership` interface:
  - `sp500: boolean`, `nasdaq100: boolean`, `dow30: boolean`
  - `indices: string[]`
- Existing Bursa-specific types (`BursaAnnouncement`, `ShortSellingData`, `IndexMembership`) stay unchanged — not populated for US tickers

### Lot size handling

- Export `US_SHARE_SIZE = 1` alongside existing `BURSA_LOT_SIZE = 100`
- `Verdict.lots` field repurposed: represents shares for US (lot=1), lots for Bursa (lot=100)
- Judge prompt adapts the label ("shares" vs "lots") based on market

---

## Section 2: Search & Market Selection

### Frontend — Market Toggle

- Segmented toggle `Bursa | US` in search bar area, left of search input
- Default: Bursa
- Market selection flows: `TickerSearch` → `useAnalysis` → API calls as `?market=bursa|us`
- Search results show small market badge

### Backend — Search Route

- `GET /api/search?q=AAPL&market=us` → `searchFinviz(query)`
- `GET /api/search?q=MAYBANK&market=bursa` → `searchKlse(query)` (existing)
- `GET /api/search?q=MAYBANK` (no market param) → defaults to `bursa` for backward compatibility
- `search.ts` dispatches by `market` query param

### New: `scrapers/finviz.ts` — `searchFinviz(query)`

- Scrapes Finviz screener for ticker/company name matches
- Returns `SearchResult[]` with `market: 'us'`

### Blocklist

- `isBlocked()` stays the same — warrants/forex/options blocked regardless of market

---

## Section 3: US Data Scrapers

Four new scraper modules:

### `scrapers/finviz.ts` (primary data + search)

- `searchFinviz(query)` — ticker search with name matching
- `scrapeFinviz(ticker)` — main stock page:
  - Price, fundamentals: PE, EPS, ROE, P/B, market cap, 52w range, volume, sector, industry
  - Technicals: RSI, SMA20/50/200, relative volume, short float
  - Insider trades (recent buys/sells)
  - Analyst target price and consensus (buy/hold/sell counts)
- `scrapeFinvizPeers(sector, industry)` — peer comparison within same industry

### `scrapers/marketwatch.ts` (news + financials)

- `scrapeMarketWatchNews(ticker)` — recent news: headlines, snippets, dates, source
- `scrapeMarketWatchFinancials(ticker)` — quarterly/annual results, balance sheet, cash flow

### `scrapers/stocktwits.ts` (sentiment)

- `scrapeStockTwits(ticker)` — bullish/bearish ratio, message volume, trending status
- Recent posts mapped to `ForumPost[]` (replaces i3investor forum for US)

### `scrapers/musaffa.ts` (Shariah compliance)

- `scrapeMusaffa(ticker)` — Shariah compliance status (halal/not_halal/doubtful)
- Compliance report: debt ratio, interest income ratio, impermissible income ratio
- Returns `MusaffaCompliance` interface

### Existing scrapers adapted

- **Yahoo Finance (`services/technicals.ts`):** For US tickers, query without `.KL` suffix (e.g. `AAPL` instead of `1155.KL`). Provides price history, SMA, balance sheet, cash flow in USD.
- **Google Finance (`scrapers/googlefinance.ts`):** Handle US ticker format (e.g. `AAPL:NASDAQ`). New `scrapeUSMacro()` for S&P 500, Nasdaq, Fed rate, Treasury yield. `scrapeGoogleCommodities()` already generic.

---

## Section 4: Analyze Pipeline

### Route: `GET /api/analyze/:ticker?market=us&owned=false`

The route reads `market` query param and branches scraping:

### Bursa flow (unchanged)

`scrapeKlse` → parallel enrichment (KLSEScreener, i3investor, Bursa Malaysia, Google Finance) → merge to `TickerData`

### US flow (new)

1. `scrapeFinviz(ticker)` as primary data source
2. Parallel enrichment:
   - `scrapeFinvizPeers(sector, industry)` — peer comparison
   - `scrapeMarketWatchNews(ticker)` — news
   - `scrapeMarketWatchFinancials(ticker)` — quarterly/annual/balance sheet/cash flow
   - `scrapeStockTwits(ticker)` — sentiment
   - `scrapeMusaffa(ticker)` — Shariah compliance
   - `scrapeGoogleFinance(ticker)` for US — price history (via Yahoo Finance)
   - `scrapeUSMacro()` — S&P 500, Nasdaq, Fed rate, Treasury yield
   - `scrapeGoogleCommodities(sector)` — if relevant
3. Merge into same `TickerData` shape
   - Bursa-only fields (`announcements`, `warrants`) → empty arrays for US
   - US-specific fields populated where applicable

### Shariah gate for US

- After `scrapeMusaffa()`, check compliance status
- If `not_halal` → send `blocked` SSE event (same as Bursa non-Shariah)
- If Musaffa scrape fails → allow analysis, set `shariah: false`, note in metadata

### No structural changes

Cache, rate limiter, SSE protocol are already market-agnostic (keyed by ticker string). Add market prefix to cache key to avoid collisions: `us:AAPL` vs `bursa:AAPL`.

---

## Section 5: AI Prompts Adaptation

Same 3-stage pipeline (Scout → Debate → Judge). Prompts adapt based on `data.market`.

### Scout prompt (US)

- "financial research scout for US stocks"
- Currency: `$` instead of `RM`
- Macro: S&P 500, Nasdaq, Fed funds rate, 10Y Treasury (replaces KLCI, USD/MYR, BNM OPR)
- Sentiment: "StockTwits sentiment" (replaces "i3investor forum")
- Announcements: omitted (no Bursa filings)
- Shariah: "Musaffa Shariah screening" with compliance ratios

### Analyst personas (US)

- Same 3 analysts (Bull, Bear, Value)
- System prompts: "US stocks" instead of "Bursa Malaysia stocks"
- Logic and structure identical

### Moderator synthesis (US)

- "analyst debate about {ticker} on US market"

### Judge system prompt (US)

- Still "Shariah-compliant stock analysis platform" (Shariah applies to both)
- Framework adapted:
  - MACRO: S&P 500 trend, Fed rate sensitivity, Treasury yield
  - OWNERSHIP: Institutional %, index membership (S&P 500, Nasdaq 100, Dow 30)
  - POSITION SIZING: shares (lot size = 1), currency in USD
  - Warrants: removed for US

### Implementation

Helper functions to keep prompts DRY:
- `formatCurrency(value, market)` — `RM` or `$`
- `formatMacroSection(data)` — market-aware macro string
- `getMarketLabel(market)` — "Bursa Malaysia" or "US market"
- `getLotLabel(market)` — "lots (100 shares)" or "shares"

---

## Section 6: Frontend Changes

### Market Toggle (`TickerSearch.tsx`)

- Segmented control `Bursa | US` left of search input
- Stores `market` state, passes up via `onSelect(ticker, market)`
- Search API includes `?market=` param

### `page.tsx` state

- New `market` state, default `'bursa'`
- Passed to `useAnalysis.analyze(ticker, owned, market)`
- Passed to `Sidebar`, `DataGrid` for display context

### `useAnalysis.ts`

- `analyze(ticker, owned, market)` → appends `&market=us` to EventSource URL
- No other changes — SSE protocol identical

### `DataGrid.tsx`

- Currency display: `RM` vs `$` based on `data.market`
- Hide Bursa-only fields for US (warrants, Bursa announcements)
- Show StockTwits sentiment where i3investor forum appears for Bursa

### `ShariahBanner.tsx`

- Works as-is — reads `data.shariah` boolean
- Same green/red banner for both markets

### `Sidebar.tsx` (Watchlist)

- `Favorite` type gets `market` field
- Watchlist items route to correct market on click
- Small market badge on each item

### Empty state

- "AI-powered Shariah stock analysis for Bursa Malaysia and US markets"
- Step 1: "Search a Bursa or US ticker"

---

## Files Changed (Summary)

### New files
| File | Purpose |
|------|---------|
| `apps/server/src/scrapers/finviz.ts` | Finviz search + stock data + peers |
| `apps/server/src/scrapers/marketwatch.ts` | MarketWatch news + financials |
| `apps/server/src/scrapers/stocktwits.ts` | StockTwits sentiment |
| `apps/server/src/scrapers/musaffa.ts` | Musaffa Shariah compliance |

### Modified files
| File | Change |
|------|--------|
| `packages/shared/src/types.ts` | Add Market type, USMacroData, MusaffaCompliance, StockTwitsSentiment, currency field |
| `apps/server/src/routes/search.ts` | Dispatch by market param |
| `apps/server/src/routes/analyze.ts` | Branch scraping by market, Musaffa Shariah gate |
| `apps/server/src/services/gemini.ts` | Market-aware prompt helpers, adapted prompts |
| `apps/server/src/scrapers/googlefinance.ts` | Handle US ticker format, add scrapeUSMacro() |
| `apps/server/src/services/technicals.ts` | Handle US tickers (no .KL suffix) |
| `apps/web/src/components/TickerSearch.tsx` | Market toggle, pass market to callbacks |
| `apps/web/src/app/page.tsx` | Market state, pass to hooks/components |
| `apps/web/src/hooks/useAnalysis.ts` | Accept market param, append to URL |
| `apps/web/src/components/DataGrid.tsx` | Currency formatting, hide Bursa-only fields |
| `apps/web/src/components/Sidebar.tsx` | Market badge, route by market |
| `packages/shared/src/blocklist.ts` | No changes needed |
