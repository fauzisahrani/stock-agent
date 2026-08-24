import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { isBlocked } from '@pojie/shared'
import { CACHE_TTL_MS, RATE_LIMIT_MS } from '@pojie/shared'
import type { Market, TickerData } from '@pojie/shared'
import { MemoryCache } from '../cache'
import { scrapeKlse, scrapeSectorBenchmark, scrapePeerComparison } from '../scrapers/klsescreener'
import { scrapeForumPosts, scrapeAnalystConsensus, deriveFinancials } from '../scrapers/i3investor'
import { scrapeBursaAnnouncements, scrapeShortSelling, scrapeIndexMembership } from '../scrapers/bursa'
import { scrapeGoogleFinance, scrapeGoogleMacro, scrapeGoogleCommodities, scrapeGoogleFinanceUS, scrapeUSMacro } from '../scrapers/googlefinance'
import { scrapeFinviz, scrapeFinvizPeers, scrapeFinvizCom, scrapeStockAnalysis } from '../scrapers/finviz'
import { scrapeMarketWatchNews, scrapeMarketWatchFinancials } from '../scrapers/marketwatch'
import { scrapeStockTwits } from '../scrapers/stocktwits'
import { scrapeMusaffa } from '../scrapers/musaffa'
import { scrapeMacroCurrentRatio, scrapeMacroQuarterly, fetchDailyPrices } from '../scrapers/macrotrends'
import { streamAnalysis, parseVerdict } from '../services/gemini'

/**
 * Fetch US stock news from Google News RSS (no scraping/auth needed).
 */
async function fetchUSNews(ticker: string): Promise<{ headline: string; snippet: string; content: string; date: string; source: string }[]> {
  try {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(ticker)}+stock&hl=en-US&gl=US&ceid=US:en`
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (!res.ok) return []
    const xml = await res.text()

    const items: { headline: string; snippet: string; content: string; date: string; source: string }[] = []
    const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g)
    for (const match of itemMatches) {
      if (items.length >= 15) break
      const item = match[1]
      const title = item.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() || ''
      const pubDate = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim() || ''
      const source = item.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() || 'Google News'
      const desc = item.match(/<description>([\s\S]*?)<\/description>/)?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim() || ''

      if (title) {
        items.push({
          headline: title,
          snippet: desc.substring(0, 300),
          content: desc.substring(0, 2000),
          date: pubDate ? new Date(pubDate).toISOString().split('T')[0] : '',
          source,
        })
      }
    }
    return items
  } catch {
    return []
  }
}

const analyze = new Hono()
const dataCache = new MemoryCache<TickerData>(CACHE_TTL_MS)
const rateLimit = new MemoryCache<boolean>(RATE_LIMIT_MS)

// ─────────────────────────────────────────────────────────────
// Bursa Malaysia Pipeline (existing logic)
// ─────────────────────────────────────────────────────────────

async function scrapeBursaPipeline(ticker: string): Promise<TickerData | null> {
  console.log(`[Pipeline] Scraping ${ticker} (bursa)...`)
  const scraped = await scrapeKlse(ticker)

  if (!scraped) return null

  // All enrichment in parallel
  const [
    sectorBenchmark, forumPosts, analystConsensus, announcements,
    peerComparison, shortSelling, indexMembership,
    googleData, macro, commodities,
  ] = await Promise.all([
    // KLSEScreener
    scrapeSectorBenchmark(scraped.category, scraped.ticker),
    // i3investor
    scrapeForumPosts(scraped.code),
    scrapeAnalystConsensus(scraped.code, scraped.price),
    // Bursa Malaysia
    scrapeBursaAnnouncements(scraped.code),
    scrapePeerComparison(scraped.category, scraped.ticker),
    scrapeShortSelling(scraped.code, scraped.volume),
    scrapeIndexMembership(scraped.code, scraped.shariah),
    // Google Finance (price history + balance sheet + cash flow)
    scrapeGoogleFinance(scraped.ticker, scraped.code, scraped.marketCap),
    scrapeGoogleMacro(),
    scrapeGoogleCommodities(scraped.category),
  ])

  // Use Google Finance balance sheet, fallback to derived from screener data
  const balanceSheet = googleData.balanceSheet ?? deriveFinancials({
    price: scraped.price, marketCap: scraped.marketCap,
    eps: scraped.eps, nta: scraped.nta, ptbv: scraped.ptbv, roe: scraped.roe,
  }).balanceSheet

  console.log(`[Pipeline] Enrichment done. Building tickerData (bursa)...`)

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

// ─────────────────────────────────────────────────────────────
// US Stock Pipeline (new)
// ─────────────────────────────────────────────────────────────

/**
 * Parse Finviz market cap string like "146.31B" to a number in millions.
 */
function parseMarketCapToMillions(raw: string): number {
  if (!raw || raw === '-') return 0
  const cleaned = raw.replace(/[$,]/g, '').trim()
  const multipliers: Record<string, number> = { B: 1000, M: 1, T: 1000000, K: 0.001 }
  // Match a number followed by optional B/M/T/K suffix anywhere — tolerates "2.58T USD" or "$2.58 T"
  const match = cleaned.match(/([\d.]+)\s*([BMTK])?/i)
  if (!match) return 0
  const num = parseFloat(match[1]) || 0
  const suffix = (match[2] || '').toUpperCase()
  return num * (multipliers[suffix] || 1)
}

async function scrapeUSPipeline(ticker: string): Promise<TickerData | null> {
  console.log(`[Pipeline] Scraping ${ticker} (us)...`)
  const scraped = await scrapeFinviz(ticker)

  if (!scraped) return null

  const marketCapNum = parseMarketCapToMillions(scraped.marketCap)

  // All enrichment in parallel
  const [
    peerComparison, news, financials,
    stockTwitsData, musaffaData,
    googleUSData, usMacro, commodities,
    macroCurrentRatio, macroQuarterly, macroDailyPrices,
    stockAnalysisSnap,
  ] = await Promise.all([
    scrapeFinvizPeers(scraped.sector, scraped.industry, scraped.ticker),
    fetchUSNews(scraped.ticker),
    scrapeMarketWatchFinancials(scraped.ticker, marketCapNum),
    scrapeStockTwits(scraped.ticker),
    scrapeMusaffa(scraped.ticker),
    scrapeGoogleFinanceUS(scraped.ticker, 'NASDAQ'),
    scrapeUSMacro(),
    scrapeGoogleCommodities(scraped.sector),
    scrapeMacroCurrentRatio(scraped.ticker),
    scrapeMacroQuarterly(scraped.ticker),
    fetchDailyPrices(scraped.ticker),
    scrapeStockAnalysis(scraped.ticker),
  ])
  // Finviz.com is heavily bot-protected; StockAnalysis is the working primary source.
  const finvizSnap = stockAnalysisSnap
  console.log(`[Pipeline] StockAnalysis: ${finvizSnap ? `mcap=${finvizSnap.marketCap}M pe=${finvizSnap.pe} eps=${finvizSnap.eps} dy=${finvizSnap.dy}% roe=${finvizSnap.roe}% sector=${finvizSnap.sector}` : 'unavailable'}`)

  console.log(`[Pipeline] Enrichment done. Building tickerData (us)...`)
  console.log(`[Pipeline] Musaffa: ${musaffaData?.status ?? 'unavailable'}`)

  // Calculate RSI from Macrotrends daily prices (or Google Finance if available)
  let rsi14 = 0
  let rsiSignal = 'N/A'
  const dailyPrices = macroDailyPrices.length >= 15
    ? macroDailyPrices
    : googleUSData.priceHistory?.daily ?? []
  if (dailyPrices.length >= 15) {
    const closes = dailyPrices.map(d => d.close)
    const period = 14
    let gains = 0, losses = 0
    for (let i = closes.length - period; i < closes.length; i++) {
      const diff = closes[i] - closes[i - 1]
      if (diff > 0) gains += diff
      else losses += Math.abs(diff)
    }
    const avgGain = gains / period
    const avgLoss = losses / period
    if (avgLoss > 0) {
      const rs = avgGain / avgLoss
      rsi14 = Math.round((100 - (100 / (1 + rs))) * 100) / 100
    } else {
      rsi14 = 100
    }
    rsiSignal = rsi14 >= 70 ? 'Overbought' : rsi14 <= 30 ? 'Oversold' : rsi14 >= 60 ? 'Approaching Overbought' : rsi14 <= 40 ? 'Approaching Oversold' : 'Neutral'
  }

  // Derive ROE from Google Finance income data + equity
  // ROE = Net Income / Equity
  let roe = scraped.roe
  if (roe === 0 && googleUSData.incomeData?.netIncome && googleUSData.equity > 0) {
    const netIncomeVal = parseMarketCapToMillions(googleUSData.incomeData.netIncome)
    if (netIncomeVal > 0) {
      roe = Math.round((netIncomeVal / googleUSData.equity) * 10000) / 100  // as percentage
    }
  }

  // Build quarterly results: prefer Macrotrends (detailed), fallback to Google Finance (single quarter)
  const quarterlyResults = macroQuarterly.length > 0
    ? macroQuarterly
    : financials.quarterlyResults.length > 0
      ? financials.quarterlyResults
      : googleUSData.incomeData?.revenue
        ? [{
            quarter: 'Latest Q',
            date: new Date().toISOString().split('T')[0],
            eps: scraped.eps,
            dps: 0,
            nta: scraped.nta,
            revenue: googleUSData.incomeData.revenue,
            profitLoss: googleUSData.incomeData.netIncome || 'N/A',
            roe,
            qoq: 'N/A',
            yoy: googleUSData.incomeData.revenueYoY || 'N/A',
          }]
        : []

  // Build price history from Macrotrends daily data if Google Finance didn't provide it
  let priceHistory = googleUSData.priceHistory
  if (!priceHistory && dailyPrices.length >= 5) {
    const closes = dailyPrices.map(d => d.close)
    const volumes = dailyPrices.map(d => d.volume)
    const last = closes[closes.length - 1]
    const close30d = closes.length >= 22 ? closes[closes.length - 22] : closes[0]
    const close90d = closes[0]
    const pctChg = (from: number, to: number) => {
      if (from === 0) return '0.0%'
      const p = ((to - from) / from) * 100
      return `${p >= 0 ? '+' : ''}${p.toFixed(1)}%`
    }
    const calcSMA = (vals: number[], period: number) => vals.length >= period
      ? Math.round((vals.slice(-period).reduce((a, b) => a + b, 0) / period) * 1000) / 1000
      : null

    priceHistory = {
      daily: dailyPrices,
      sma20: calcSMA(closes, 20),
      sma50: calcSMA(closes, 50),
      volumeAvg20: volumes.length >= 20 ? Math.round(volumes.slice(-20).reduce((a, b) => a + b, 0) / 20) : null,
      volumeTrend: 'Stable',
      priceChange30d: pctChg(close30d, last),
      priceChange90d: pctChg(close90d, last),
    }
  }

  // Map StockTwits posts to forumPosts
  const forumPosts = stockTwitsData.posts

  // Clean news HTML entities
  const cleanNews = news.map(n => ({
    ...n,
    headline: n.headline.replace(/&lt;[^&]*&gt;/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
    snippet: n.snippet.replace(/<[^>]+>/g, '').replace(/&lt;[^&]*&gt;/g, '').replace(/&amp;/g, '&'),
    content: n.content.replace(/<[^>]+>/g, '').replace(/&lt;[^&]*&gt;/g, '').replace(/&amp;/g, '&'),
  }))

  return {
    ticker: scraped.ticker,
    name: finvizSnap?.name || scraped.name,
    market: 'us',
    currency: 'USD',
    code: scraped.ticker,
    shariah: musaffaData?.status === 'not_halal' ? false : true, // Only block if explicitly not_halal; halal/doubtful/unavailable = allow
    category: finvizSnap?.sector || scraped.sector || scraped.industry || 'Technology',
    // Price action — prefer Finviz.com (reliable HTML), fall back to scraped Google Finance
    price: finvizSnap?.price || scraped.price,
    change: finvizSnap?.change ?? scraped.change,
    changePercent: finvizSnap?.changePercent || scraped.changePercent,
    high: finvizSnap?.high || scraped.high,
    low: finvizSnap?.low || scraped.low,
    open: finvizSnap?.open || scraped.open,
    volume: finvizSnap?.volume || scraped.volume,
    week52: finvizSnap && finvizSnap.high52
      ? `${finvizSnap.low52.toFixed(2)} - ${finvizSnap.high52.toFixed(2)}`
      : scraped.week52,
    marketCap: finvizSnap?.marketCap || marketCapNum,
    // Fundamentals — prefer Finviz.com
    eps: finvizSnap?.eps || scraped.eps,
    dps: finvizSnap?.dps || scraped.dps,
    nta: finvizSnap?.bookValue || scraped.nta,
    pe: finvizSnap?.pe || scraped.pe,
    dy: finvizSnap?.dy || scraped.dy,
    roe: finvizSnap?.roe || roe,
    ptbv: finvizSnap?.ptbv || scraped.ptbv,
    // Technicals — enrich with calculated RSI
    technicals: scraped.technicals ? {
      ...scraped.technicals,
      rsi14: rsi14 || scraped.technicals.rsi14,
      rsiSignal: rsi14 > 0 ? rsiSignal : scraped.technicals.rsiSignal,
    } : null,
    // Results
    quarterlyResults,
    annualResults: financials.annualResults,
    // Insider trades from Finviz
    insiderTrades: scraped.insiderTrades,
    // News from Google News RSS
    news: cleanNews,
    // Price history from Google Finance or Macrotrends
    priceHistory,
    // No sector benchmark for US (Bursa-only)
    sectorBenchmark: null,
    // US macro data
    macro: usMacro,
    // Forum posts from StockTwits
    forumPosts,
    // Analyst consensus from Finviz
    analystConsensus: scraped.analystConsensus,
    // Bursa-only fields: empty
    announcements: [],
    warrants: [],
    // Peers from Finviz
    peerComparison,
    // Balance sheet — prefer Google Finance, enrich with Macrotrends current ratio
    balanceSheet: googleUSData.balanceSheet
      ? {
          ...googleUSData.balanceSheet,
          currentRatio: macroCurrentRatio.currentRatio || googleUSData.balanceSheet.currentRatio,
        }
      : financials.balanceSheet,
    cashFlow: googleUSData.cashFlow ?? financials.cashFlow,
    // Not available for US pipeline
    shareholders: null,
    dividendHistory: null,
    cagr: null,
    shortSelling: null,
    indexMembership: null,
    // Commodities
    commodities,
    // Metadata
    scrapedAt: new Date().toISOString(),
  }
}

// ─────────────────────────────────────────────────────────────
// Route Handler
// ─────────────────────────────────────────────────────────────

analyze.get('/analyze/:ticker', async (c) => {
  const ticker = c.req.param('ticker').toUpperCase()
  const market = (c.req.query('market') || 'bursa') as Market

  if (isBlocked(ticker)) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: JSON.stringify({ type: 'blocked', reason: `"${ticker}" is blocked (non-Shariah instrument)` }) })
    })
  }

  const cacheKey = `${market}:${ticker}`

  if (rateLimit.has(cacheKey)) {
    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: JSON.stringify({ type: 'error', message: 'Rate limited. Please wait 60 seconds.' }) })
    })
  }

  return streamSSE(c, async (stream) => {
    try {
      let tickerData = dataCache.get(cacheKey)

      if (!tickerData) {
        const result = market === 'us'
          ? await scrapeUSPipeline(ticker)
          : await scrapeBursaPipeline(ticker)

        if (!result) {
          await stream.writeSSE({ data: JSON.stringify({ type: 'error', message: 'Ticker not found or data temporarily unavailable' }) })
          return
        }

        tickerData = result
        dataCache.set(cacheKey, tickerData)
      }

      const metadataPayload = JSON.stringify({ type: 'metadata', data: tickerData })
      console.log(`[Pipeline] Sending metadata SSE (${Math.round(metadataPayload.length / 1024)}KB)...`)
      await stream.writeSSE({ data: metadataPayload })
      console.log(`[Pipeline] Metadata sent. Starting AI analysis...`)

      rateLimit.set(cacheKey, true)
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

export { analyze }
