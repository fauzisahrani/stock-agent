export type Market = 'bursa' | 'us'

export interface QuarterlyResult {
  quarter: string       // "Q2 2026"
  date: string          // "2026-01-31"
  eps: number
  dps: number
  nta: number
  revenue: string       // "4.3b"
  profitLoss: string    // "229.5m"
  roe: number
  qoq: string           // "6.7%"
  yoy: string           // "4.9%"
}

export interface AnnualResult {
  year: string           // "31 Jul, 2025"
  revenue: string        // "15,970,199"
  netIncome: string      // "1,003,223"
  eps: number
  dividendPayout: string // "0.47"
  netGrowth: string      // "10.0%"
}

export interface InsiderTrade {
  date: string
  type: 'Acquired' | 'Disposed'
  shares: string
  name: string
}

export interface Technicals {
  rsi14: number
  rsiSignal: string      // "Neutral", "Overbought", etc.
  stochastic14: number
  stochasticSignal: string
  stochasticRsi14: number
  stochasticRsiSignal: string
  avgVolume3m: number
  relativeVolume: number
}

export interface DailyPrice {
  date: string            // "2026-03-15"
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export interface PriceHistory {
  daily: DailyPrice[]     // Last 90 days OHLCV
  sma20: number | null    // 20-day simple moving average
  sma50: number | null    // 50-day simple moving average
  volumeAvg20: number | null  // 20-day average volume
  volumeTrend: string     // "Increasing" | "Decreasing" | "Stable"
  priceChange30d: string  // "12.5%" — 30-day price change
  priceChange90d: string  // "-3.2%" — 90-day price change
}

export interface SectorBenchmark {
  sector: string
  avgPE: number
  avgDY: number
  avgROE: number
  avgMarketCap: number
  peerCount: number       // how many peers sampled
  peers: { ticker: string; pe: number; dy: number; roe: number; marketCap: number }[]
}

export interface MacroData {
  klci: number              // KLCI index value
  klciChange30d: string     // "+2.3%"
  usdMyr: number            // USD/MYR rate
  usdMyrChange30d: string   // "-0.5%"
  opr: number               // BNM overnight policy rate
}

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

export interface ForumPost {
  title: string
  author: string
  date: string
  content: string           // full post body (up to 2000 chars)
  views: number
  replies: number
}

export interface AnalystConsensus {
  targetPrice: number       // consensus target price in RM
  numAnalysts: number
  buyCount: number
  holdCount: number
  sellCount: number
  upside: string            // "+15.2%" vs current price
}

export interface BursaAnnouncement {
  title: string
  date: string
  category: string          // "Financial Results", "Dividend", "Changes in Shareholding", etc.
  description: string       // full announcement text (up to 2000 chars)
}

export interface Shareholder {
  name: string
  shares: string            // "1,234,567,890"
  percentage: string        // "12.34%"
  type: string              // "Institution", "Individual", "Government"
}

export interface ShareholderData {
  topShareholders: Shareholder[]
  institutionalPct: string  // "65.2%"
  retailPct: string         // "34.8%"
}

export interface WarrantInfo {
  ticker: string            // "MAYBANK-WA"
  exercisePrice: number
  expiryDate: string
  premium: string           // "+15.2%"
  ratio: string             // "1:1"
}

export interface PeerComparison {
  ticker: string
  price: number
  pe: number
  dy: number
  roe: number
  eps: number
  marketCap: number
  ptbv: number
  week52: string
  changePercent: string
}

export interface InvestmentRule {
  field: string             // "pe", "dy", "roe", "consecutiveGrowthQ", etc.
  operator: 'lt' | 'gt' | 'eq' | 'gte' | 'lte'
  value: number
  label: string             // "PE must be < 20"
}

export interface BalanceSheet {
  totalDebt: number         // in millions
  totalCash: number         // in millions
  netDebt: number           // totalDebt - totalCash
  debtToEquity: number      // ratio
  currentRatio: number      // current assets / current liabilities
  totalAssets: number       // in millions
  totalEquity: number       // in millions
}

export interface CashFlowData {
  operatingCashFlow: number // in millions (latest annual)
  freeCashFlow: number      // in millions
  capex: number             // in millions
  fcfYield: string          // FCF / market cap as "%"
  cashFlowTrend: { year: string; ocf: number; fcf: number }[] // last 3-4 years
}

export interface DividendRecord {
  date: string              // ex-date
  amount: number            // RM per share
}

export interface DividendHistory {
  records: DividendRecord[] // last 5 years of payments
  yearsConsecutive: number  // consecutive years of payment
  growthRate: string        // "5.2%" avg annual DPS growth
  payoutRatio: string       // "45.2%" of earnings
}

export interface ShortSellingData {
  shortVolume: number       // shares sold short
  shortValue: number        // RM value
  date: string              // latest data date
  percentOfVolume: string   // "3.2%" — short volume as % of daily volume
}

export interface IndexMembership {
  fbmKlci: boolean          // FBM KLCI (top 30)
  fbm100: boolean           // FBM 100
  fbmShariah: boolean       // FBM Hijrah Shariah
  fbmSmall: boolean         // FBM Small Cap
  indices: string[]         // list of index names
}

export interface CommodityData {
  name: string              // "Crude Palm Oil", "Brent Crude", "Gold"
  price: number
  unit: string              // "RM/tonne", "USD/barrel", "USD/oz"
  change30d: string         // "+5.2%"
}

export interface TickerData {
  ticker: string
  name: string
  market: Market
  currency: 'MYR' | 'USD'
  code: string
  shariah: boolean
  category: string
  // Price action
  price: number
  change: number
  changePercent: string
  high: number
  low: number
  open: number
  volume: number
  week52: string
  marketCap: number
  // Fundamentals from screener
  eps: number
  dps: number
  nta: number
  pe: number
  dy: number
  roe: number
  ptbv: number
  // Technicals from detail page
  technicals: Technicals | null
  // Quarterly results (last 8 quarters)
  quarterlyResults: QuarterlyResult[]
  // Annual results (last 5 years)
  annualResults: AnnualResult[]
  // Recent insider trades (last 10)
  insiderTrades: InsiderTrade[]
  // News (last 20 articles with full content, filtered to last 30 days)
  news: { headline: string; snippet: string; content: string; date: string; source: string }[]
  // Historical price data (last 90 days from Yahoo Finance)
  priceHistory: PriceHistory | null
  // Sector comparison benchmarks
  sectorBenchmark: SectorBenchmark | null
  // Macro economic indicators
  macro: MacroData | USMacroData | null
  // Social sentiment from i3investor forum
  forumPosts: ForumPost[]
  // Analyst consensus target price
  analystConsensus: AnalystConsensus | null
  // Bursa Malaysia announcements (last 30 days)
  announcements: BursaAnnouncement[]
  // Shareholder structure (top 20)
  shareholders: ShareholderData | null
  // Related warrants
  warrants: WarrantInfo[]
  // Detailed peer comparison (top 5 in sector)
  peerComparison: PeerComparison[]
  // Balance sheet / financial health
  balanceSheet: BalanceSheet | null
  // Cash flow data
  cashFlow: CashFlowData | null
  // Dividend payment history (last 5 years)
  dividendHistory: DividendHistory | null
  // CAGR growth rates from KLSEScreener
  cagr: { eps3y: string; eps5y: string; rev3y: string; rev5y: string } | null
  // Short selling data
  shortSelling: ShortSellingData | null
  // Index membership (FBM KLCI, FBM100, etc.)
  indexMembership: IndexMembership | null
  // Commodity prices (only for commodity-linked sectors)
  commodities: CommodityData[]
  // Metadata
  scrapedAt: string
}

export interface Verdict {
  decision: 'BUY' | 'SKIP' | 'SELL' | 'HOLD' | 'BUY MORE'
  lots: number | null
  totalCost: number | null
  rationale: string
  sentiment: 'Positive' | 'Neutral' | 'Negative'
  rsiSignal: 'Potential Entry' | 'Neutral' | 'High Risk/Overbought'
}

export interface Settings {
  capital: number       // MYR for Bursa
  capitalUSD: number    // USD for US market
  investmentRules: InvestmentRule[]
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
  market: Market
}

export interface Favorite {
  ticker: string
  name: string
  code: string
  sector: string
  market: Market
}
