# Pojie's Shariah Intel — Design Spec

**Date:** 2026-03-22 (Updated: 2026-04-02)
**Status:** Approved
**Author:** Pojie + Claude

## Overview

A single-user personal tool that takes a Bursa Malaysia ticker, scrapes real-time metrics from multiple sources, runs a multi-stage AI analysis pipeline (Scout → Analyst Debate → Judge), and produces a Shariah-compliant investment verdict.

## Key Decisions

- **Single-user tool** — no auth, API key via server env var only
- **Multi-source data** — 18 data sources fetched in parallel for comprehensive analysis
- **AI pipeline:** Scout (Gemini Flash) → 3-way Analyst Debate (Gemini Flash) → Judge (Gemini Pro)
- **Analyst Debate:** Bull, Bear, and Value analysts argue opposing perspectives, moderated synthesis identifies consensus/disagreements
- **Personal investment rules** — user-defined criteria evaluated in every analysis
- **Position sizing:** AI considers capital from settings and recommends lot count

## Architecture

Turborepo monorepo with pnpm workspaces:

```
pojie-shariah-intel/
├── apps/
│   ├── server/    → Hono on Node.js (scrapers + AI pipeline + API)
│   └── web/       → Next.js 15 frontend
├── packages/
│   └── shared/    → Types, blocklist, constants
└── turbo.json
```

## Tech Stack

| Layer | Tech |
|---|---|
| Monorepo | Turborepo + pnpm workspaces |
| Server | Hono on Node.js 20+ |
| Scraping | Playwright (Chromium) |
| Financial Data | `yahoo-finance2` |
| AI | Google Vertex AI (Gemini 2.5 Flash + Gemini 2.5 Pro) |
| Frontend | Next.js 15 (App Router) |
| Styling | Tailwind CSS v4 |
| Language | TypeScript throughout |

---

## Backend: Data Pipeline

### 18 Data Sources (all fetched in parallel)

| # | Source | Scraper/Module | Data |
|---|--------|---------------|------|
| 1 | KLSEScreener | `klsescreener.ts` | Price, fundamentals, technicals (RSI, Stoch, volume) |
| 2 | KLSEScreener | `klsescreener.ts` | 20 news articles with full content (last 30 days) |
| 3 | KLSEScreener | `klsescreener.ts` | Sector benchmark (avg PE/DY/ROE from peers) |
| 4 | KLSEScreener | `klsescreener.ts` | 20 insider trades (last 6 months) |
| 5 | KLSEScreener | `klsescreener.ts` | Shareholder structure (top 20, institutional vs retail %) |
| 6 | KLSEScreener | `klsescreener.ts` | Warrant detection (exercise price, expiry, premium) |
| 7 | KLSEScreener | `klsescreener.ts` | Peer deep comparison (side-by-side top 5 peers) |
| 8 | Yahoo Finance | `technicals.ts` | 90-day OHLCV price history + SMA(20)/SMA(50) + volume trend |
| 9 | Yahoo Finance | `technicals.ts` | Macro indicators (KLCI index, USD/MYR, BNM OPR) |
| 10 | Yahoo Finance | `technicals.ts` | Balance sheet (debt, cash, D/E ratio, current ratio) |
| 11 | Yahoo Finance | `technicals.ts` | Cash flow (OCF, FCF, capex, 4-year trend, FCF yield) |
| 12 | Yahoo Finance | `technicals.ts` | Dividend history (5-year records, growth rate, payout ratio) |
| 13 | Yahoo Finance | `technicals.ts` | Commodity prices (CPO, Brent, gold — sector-relevant only) |
| 14 | i3investor | `i3investor.ts` | 20 forum posts with full content (last 30 days) |
| 15 | i3investor | `i3investor.ts` | Analyst consensus target price + buy/hold/sell split |
| 16 | Bursa Malaysia | `bursa.ts` | Company announcements (dividends, filings, corporate exercises) |
| 17 | Bursa Malaysia | `bursa.ts` | Short selling data (RSS volume, % of daily volume) |
| 18 | Bursa Malaysia | `bursa.ts` | Index membership (FBM KLCI, FBM100, FBM Shariah) |

### Search

- Matches against ticker symbol, stock code, AND full company name (from URL slug)
- Score-based ranking: exact ticker (100) > starts-with (80) > contains (60) > name match (70)
- e.g. searching "speedmart" finds "99SMART" via the slug "99-speed-mart-retail-holdings-bhd"

### AI Analysis Pipeline

```
┌─────────────────────────────────────────────────────────────┐
│                    DATA COLLECTION (parallel)                 │
│   KLSEScreener + Yahoo Finance + i3investor + Bursa Malaysia │
│              (18 sources, all fetched in parallel)            │
└──────────────────────────┬──────────────────────────────────┘
                           │
                    ┌──────▼──────┐
                    │  TickerData  │  all 18 sources merged
                    └──────┬──────┘
                           │
              ┌────────────▼────────────┐
              │  STEP 1: Scout          │  Gemini 2.5 Flash
              │  Intelligence briefing  │  14 analysis points
              └────────────┬────────────┘
                           │
              ┌────────────▼────────────┐
              │  STEP 2: Analyst Debate │  3x Gemini 2.5 Flash (parallel)
              │  ├─ Bull Analyst        │  Growth & momentum advocate
              │  ├─ Bear Analyst        │  Risk & downside specialist
              │  ├─ Value Analyst       │  Intrinsic value expert
              │  └─ Moderator           │  Gemini 2.5 Flash (synthesis)
              └────────────┬────────────┘
                           │
              ┌────────────▼────────────┐
              │  STEP 3: Judge          │  Gemini 2.5 Pro (streamed)
              │  Final verdict          │  11 analysis framework items
              │  + User rules check     │  + personal investment rules
              └─────────────────────────┘
```

**Scout (14 briefing points):**
1. Earnings trend (QoQ/YoY)
2. Financial health (debt, cash, ratios)
3. Cash flow quality (OCF, FCF, earnings quality)
4. Valuation vs sector and peers
5. Dividend quality (history, growth, payout, FCF coverage)
6. Price trend & momentum (SMA, RSI, short selling)
7. News & Bursa announcements
8. Retail sentiment (i3investor forum)
9. Analyst consensus view
10. Macro & commodity context
11. Ownership structure & index membership
12. Insider signal
13. Warrants
14. Key risks & catalysts

**Analyst Debate:**
- 3 analysts run in parallel on Gemini Flash, each with opposing bias
- Bull: builds strongest case FOR buying
- Bear: builds strongest case AGAINST
- Value: purely intrinsic value assessment, ignores sentiment
- Moderator synthesizes: consensus points, disagreements, unresolved questions, overall verdict

**Judge (11 analysis framework items):**
1. Financial health (D/E, net debt, current ratio vs peers)
2. Cash flow (OCF, FCF yield, earnings quality)
3. Valuation (PE vs peers, price vs NTA, price vs analyst target, warrant premium)
4. Income (DY vs sector, dividend history, payout sustainability)
5. Momentum (SMA, RSI, volume, short selling)
6. Growth (quarterly & annual trajectory)
7. Sentiment (news, announcements, forum, insiders, analyst ratings)
8. Ownership (institutional %, EPF/PNB, index membership)
9. Macro (KLCI, USD/MYR, OPR, commodity prices)
10. Risk (leverage, sector headwinds, macro, corporate exercises)
11. Position sizing (capital, lot size)
+ User investment rules check (PASS/FAIL per rule)

### Data Shape

```ts
interface TickerData {
  // Core identifiers
  ticker: string; code: string; shariah: boolean; category: string
  // Price action
  price: number; change: number; changePercent: string
  high: number; low: number; open: number; volume: number
  week52: string; marketCap: number
  // Fundamentals
  eps: number; dps: number; nta: number; pe: number
  dy: number; roe: number; ptbv: number
  // Technicals (from KLSEScreener)
  technicals: Technicals | null
  // Historical data
  quarterlyResults: QuarterlyResult[]   // last 8 quarters
  annualResults: AnnualResult[]         // last 5 years
  insiderTrades: InsiderTrade[]         // last 20, within 6 months
  // News (20 articles, full content, last 30 days)
  news: { headline: string; snippet: string; content: string; date: string; source: string }[]
  // Yahoo Finance enrichment
  priceHistory: PriceHistory | null     // 90 days OHLCV + SMA + volume trend
  macro: MacroData | null               // KLCI, USD/MYR, OPR
  balanceSheet: BalanceSheet | null      // debt, cash, D/E, current ratio
  cashFlow: CashFlowData | null         // OCF, FCF, capex, trend
  dividendHistory: DividendHistory | null // 5yr records, growth, payout
  commodities: CommodityData[]          // sector-relevant commodity prices
  // KLSEScreener enrichment
  sectorBenchmark: SectorBenchmark | null // sector PE/DY/ROE averages
  shareholders: ShareholderData | null    // top 20 holders, inst/retail split
  warrants: WarrantInfo[]                // related warrants
  peerComparison: PeerComparison[]       // top 5 peers side-by-side
  // i3investor enrichment
  forumPosts: ForumPost[]               // 20 forum posts, full content
  analystConsensus: AnalystConsensus | null // target price, buy/hold/sell
  // Bursa Malaysia enrichment
  announcements: BursaAnnouncement[]     // last 30 days
  shortSelling: ShortSellingData | null  // RSS volume
  indexMembership: IndexMembership | null // FBM KLCI, FBM100, Shariah
  // Metadata
  scrapedAt: string
}
```

### API Routes

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/analyze/:ticker` | GET | Full pipeline: scrape → enrich → Scout → Debate → Judge (SSE stream) |
| `/api/search?q=` | GET | Ticker autocomplete — matches ticker, code, and company name |
| `/api/settings` | GET/PUT | Read/update settings (capital + investment rules) |

### Settings Schema (`settings.json`)

```ts
interface Settings {
  capital: number              // default 20000 — investment capital in RM
  investmentRules: InvestmentRule[]  // user-defined criteria, evaluated as PASS/FAIL
}

interface InvestmentRule {
  field: string       // "pe", "dy", "roe", etc.
  operator: 'lt' | 'gt' | 'eq' | 'gte' | 'lte'
  value: number
  label: string       // "PE must be < 20"
}
```

### SSE Event Protocol

| Event | Payload | When |
|---|---|---|
| `data` | `{ type: "metadata", data: TickerData }` | After data collection |
| `data` | `{ type: "chunk", text: string }` | Each streamed token from Judge |
| `data` | `{ type: "verdict", data: Verdict }` | Final structured result |
| `data` | `{ type: "blocked", reason: string }` | Non-Shariah or blocklist hit |
| `data` | `{ type: "error", message: string }` | Any pipeline error |

```ts
interface Verdict {
  decision: 'BUY' | 'SKIP' | 'SELL' | 'HOLD' | 'BUY MORE'
  lots: number | null
  totalCost: number | null
  rationale: string
  sentiment: 'Positive' | 'Neutral' | 'Negative'
  rsiSignal: 'Potential Entry' | 'Neutral' | 'High Risk/Overbought'
}
```

---

## Frontend: Engineer Dashboard

### Layout (Mobile-first, iPhone 15/16 Pro — 393x852)

```
┌─────────────────────────┐
│  Search Bar              │  sticky top, autocomplete (ticker + company name)
├─────────────────────────┤
│  SHARIAH STATUS BANNER   │  green checkmark or red X overlay
├────────┬────────┬───────┤
│ Price  │  RSI   │  DY   │  high-contrast data grid
│ RM2.45 │  38.2  │ 6.1%  │
├────────┴────────┴───────┤
│ ┌─────────────────────┐ │
│ │ > [Scout] Gathering  │ │  terminal-style AI verdict
│ │ > [Debate] Bull/Bear │ │  streams 3-stage pipeline
│ │ > [Judge] Verdict... │ │  monospace, emerald on slate
│ │ > BUY — 54 lots @... │ │
│ └─────────────────────┘ │
├─────────────────────────┤
│  Investment Capital      │  bottom bar, tappable to edit
│  RM20,000                │
└─────────────────────────┘
```

### Theme: Dark Slate/Emerald

- Background: `slate-950` / `slate-900`
- Primary accent: `emerald-400` / `emerald-500`
- Danger: `red-500`
- Terminal text: `emerald-400` on `slate-950`, monospace

---

## Shariah Guardrails

### Blocklist (`packages/shared/src/blocklist.ts`)

Blocks forex, options, warrants (`-WA` through `-WF`), structured warrants (`-C`, `-H`).

**Enforced at two layers:**
1. **Frontend** — `TickerSearch` checks input before API call
2. **Backend** — `/api/analyze/:ticker` server-side guard

### Non-Shariah Flow

If `shariah === false`: returns `{ blocked: true }`, AI pipeline never called.

---

## Data Flow

```
User types ticker (e.g., "speedmart")
       |
TickerSearch → GET /api/search?q=speedmart → finds "99SMART" via company name matching
       |
User selects 99SMART
       |
Frontend → GET /api/analyze/99SMART (SSE connection opens)
       |
Server: blocklist check → pass
       |
Server: KLSEScreener scrape → core data + news + insiders + shareholders
       | (all in parallel)
Server: Yahoo Finance → price history + balance sheet + cash flow + dividends + macro + commodities
Server: i3investor → forum posts + analyst consensus
Server: Bursa Malaysia → announcements + short selling + index membership
Server: KLSEScreener → sector benchmark + peer comparison + warrants
       |
Server: merge into TickerData (18 sources)
       |
Server: shariah === false? → return blocked response, close SSE
       |
Server: shariah === true → AI Pipeline begins
       |
Step 1: Scout (Gemini Flash) → intelligence briefing
Step 2: Analyst Debate (3x Gemini Flash parallel) → Bull/Bear/Value → Moderator synthesis
Step 3: Judge (Gemini Pro, streamed) → final verdict with user rules check
       |
SSE chunks → AiVerdict renders line by line
       |
Final SSE event: structured verdict { decision, lots, rationale }
```

---

## Error Handling

| Scenario | Behavior |
|---|---|
| KLSEScreener down | "Ticker not found or data temporarily unavailable" |
| Yahoo Finance fails | Partial data, AI notes missing fields |
| i3investor fails | Empty forum/analyst data, AI proceeds without |
| Bursa Malaysia fails | No announcements/short data, AI proceeds |
| Gemini API error | SSE error event, frontend shows error |
| Ticker not found | "Ticker not found" error response |
| Rate limiting | In-memory cooldown: 1 analysis per ticker per 60 seconds |

## Caching

- In-memory, 5-minute TTL per ticker
- No persistent cache — fresh data on restart

---

## Project Structure

```
pojie-shariah-intel/
├── apps/
│   ├── server/
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── routes/
│   │   │   │   ├── analyze.ts         # Full pipeline orchestration
│   │   │   │   ├── search.ts          # Ticker search (name + code + ticker)
│   │   │   │   └── settings.ts        # Settings CRUD
│   │   │   ├── scrapers/
│   │   │   │   ├── browser.ts         # Shared Playwright browser instance
│   │   │   │   ├── klsescreener.ts    # KLSEScreener: data, news, sector, peers, warrants, shareholders
│   │   │   │   ├── i3investor.ts      # i3investor: forum posts, analyst consensus
│   │   │   │   ├── bursa.ts           # Bursa: announcements, short selling, index membership
│   │   │   │   └── mplusonline.ts     # Fallback scraper (minimal)
│   │   │   ├── services/
│   │   │   │   ├── technicals.ts      # Yahoo Finance: price history, macro, financials, commodities
│   │   │   │   ├── gemini.ts          # AI pipeline: Scout → Debate → Judge
│   │   │   │   └── settings.ts        # File-based settings service
│   │   │   ├── cache.ts
│   │   │   └── config.ts
│   │   ├── settings.json
│   │   ├── package.json
│   │   └── tsconfig.json
│   └── web/
│       ├── src/
│       │   ├── app/
│       │   │   ├── layout.tsx
│       │   │   └── page.tsx
│       │   ├── components/
│       │   │   ├── TickerSearch.tsx
│       │   │   ├── ShariahBanner.tsx
│       │   │   ├── DataGrid.tsx
│       │   │   ├── AiVerdict.tsx
│       │   │   ├── AsbTracker.tsx
│       │   │   └── NonCompliantOverlay.tsx
│       │   ├── hooks/
│       │   │   └── useAnalysis.ts
│       │   └── lib/
│       │       └── api.ts
│       ├── package.json
│       └── tsconfig.json
├── packages/
│   └── shared/
│       └── src/
│           ├── types.ts               # All interfaces (18+ data types)
│           ├── blocklist.ts
│           ├── constants.ts
│           └── index.ts
├── turbo.json
├── pnpm-workspace.yaml
└── package.json
```
