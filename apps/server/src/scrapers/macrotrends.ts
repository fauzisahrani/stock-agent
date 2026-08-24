import { getBrowser } from './browser'
import type { QuarterlyResult, DailyPrice } from '@pojie/shared'

/**
 * Scrape current ratio and current assets/liabilities from Macrotrends.
 * URL: https://www.macrotrends.net/stocks/charts/TICKER/COMPANY/current-ratio
 * Table structure: Date | Current Assets | Current Liabilities | Current Ratio
 */
export async function scrapeMacroCurrentRatio(ticker: string): Promise<{ currentRatio: number; currentAssets: number; currentLiabilities: number }> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    // Macrotrends URL requires company name slug — use search redirect
    await page.goto(
      `https://www.macrotrends.net/stocks/charts/${ticker}/${ticker.toLowerCase()}/current-ratio`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(3000)

    const rows = await page.locator('table tbody tr').all()
    if (rows.length === 0) return { currentRatio: 0, currentAssets: 0, currentLiabilities: 0 }

    // First row is most recent quarter
    const firstRow = rows[0]
    const cells = await firstRow.locator('td').all()
    if (cells.length < 4) return { currentRatio: 0, currentAssets: 0, currentLiabilities: 0 }

    const parseVal = (text: string) => parseFloat(text.replace(/[$,B]/g, '').trim()) || 0

    const currentAssets = parseVal((await cells[1].textContent())?.trim() || '0')
    const currentLiabilities = parseVal((await cells[2].textContent())?.trim() || '0')
    const currentRatio = parseFloat((await cells[3].textContent())?.trim() || '0') || 0

    console.log(`[Macrotrends] ${ticker} Current Ratio: ${currentRatio} (CA: $${currentAssets}B, CL: $${currentLiabilities}B)`)
    return { currentRatio, currentAssets: currentAssets * 1000, currentLiabilities: currentLiabilities * 1000 } // convert B to M
  } catch (error) {
    console.error(`Macrotrends current ratio failed for ${ticker}:`, error instanceof Error ? error.message : error)
    return { currentRatio: 0, currentAssets: 0, currentLiabilities: 0 }
  } finally {
    await page.close()
  }
}

/**
 * Scrape quarterly income statement from Macrotrends.
 * URL: https://www.macrotrends.net/stocks/charts/TICKER/COMPANY/revenue?freq=Q
 * Returns quarterly revenue with dates.
 */
export async function scrapeMacroQuarterly(ticker: string): Promise<QuarterlyResult[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://www.macrotrends.net/stocks/charts/${ticker}/${ticker.toLowerCase()}/eps-earnings-per-share-diluted?freq=Q`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(3000)

    const rows = await page.locator('table tbody tr').all()
    const results: QuarterlyResult[] = []

    for (const row of rows.slice(0, 8)) { // last 8 quarters
      const cells = await row.locator('td').all()
      if (cells.length < 2) continue

      const dateText = (await cells[0].textContent())?.trim() || ''
      const epsText = (await cells[1].textContent())?.trim() || ''
      if (!dateText || !epsText) continue

      const eps = parseFloat(epsText.replace(/[$,]/g, '')) || 0
      const date = dateText // "2026-01-31" format

      // Determine quarter label from date
      const month = parseInt(date.split('-')[1] || '0')
      const year = date.split('-')[0] || ''
      const qNum = month <= 3 ? 'Q1' : month <= 6 ? 'Q2' : month <= 9 ? 'Q3' : 'Q4'

      results.push({
        quarter: `${qNum} ${year}`,
        date,
        eps,
        dps: 0,
        nta: 0,
        revenue: 'N/A', // Will be enriched below
        profitLoss: 'N/A',
        roe: 0,
        qoq: 'N/A',
        yoy: 'N/A',
      })
    }

    // Now get quarterly revenue
    await page.goto(
      `https://www.macrotrends.net/stocks/charts/${ticker}/${ticker.toLowerCase()}/revenue?freq=Q`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(3000)

    const revRows = await page.locator('table tbody tr').all()
    const revenueByDate: Record<string, string> = {}

    for (const row of revRows.slice(0, 16)) {
      const cells = await row.locator('td').all()
      if (cells.length < 2) continue
      const date = (await cells[0].textContent())?.trim() || ''
      const rev = (await cells[1].textContent())?.trim() || ''
      if (date && rev) revenueByDate[date] = rev
    }

    // Get quarterly net income
    await page.goto(
      `https://www.macrotrends.net/stocks/charts/${ticker}/${ticker.toLowerCase()}/net-income?freq=Q`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(3000)

    const niRows = await page.locator('table tbody tr').all()
    const netIncomeByDate: Record<string, string> = {}

    for (const row of niRows.slice(0, 16)) {
      const cells = await row.locator('td').all()
      if (cells.length < 2) continue
      const date = (await cells[0].textContent())?.trim() || ''
      const ni = (await cells[1].textContent())?.trim() || ''
      if (date && ni) netIncomeByDate[date] = ni
    }

    // Enrich results with revenue and compute QoQ/YoY
    for (let i = 0; i < results.length; i++) {
      const r = results[i]
      r.revenue = revenueByDate[r.date] || 'N/A'
      r.profitLoss = netIncomeByDate[r.date] || 'N/A'

      // QoQ: compare with previous quarter (i+1 in the array since sorted newest first)
      if (i + 1 < results.length && results[i + 1].eps > 0) {
        const qoq = ((r.eps - results[i + 1].eps) / Math.abs(results[i + 1].eps) * 100).toFixed(1)
        r.qoq = `${parseFloat(qoq) >= 0 ? '+' : ''}${qoq}%`
      }

      // YoY: compare with same quarter last year (i+4)
      if (i + 4 < results.length && results[i + 4].eps > 0) {
        const yoy = ((r.eps - results[i + 4].eps) / Math.abs(results[i + 4].eps) * 100).toFixed(1)
        r.yoy = `${parseFloat(yoy) >= 0 ? '+' : ''}${yoy}%`
      }
    }

    if (results.length > 0) {
      console.log(`[Macrotrends] ${ticker} Quarterly: ${results.length} quarters, latest EPS=${results[0].eps}, Rev=${results[0].revenue}`)
    }

    return results
  } catch (error) {
    console.error(`Macrotrends quarterly failed for ${ticker}:`, error instanceof Error ? error.message : error)
    return []
  } finally {
    await page.close()
  }
}

/**
 * Fetch daily OHLCV prices from Yahoo Finance chart API (3 months).
 * This endpoint is NOT rate-limited like quoteSummary.
 * Used for RSI calculation and price history.
 */
export async function fetchDailyPrices(ticker: string): Promise<DailyPrice[]> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=3mo&interval=1d`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return []

    const data = await res.json() as {
      chart: { result: Array<{
        timestamp: number[]
        indicators: { quote: Array<{ open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] }> }
      }> }
    }

    const result = data.chart?.result?.[0]
    if (!result?.timestamp || !result.indicators?.quote?.[0]) return []

    const ts = result.timestamp
    const q = result.indicators.quote[0]
    const prices: DailyPrice[] = []

    for (let i = 0; i < ts.length; i++) {
      const close = q.close[i]
      if (close == null || isNaN(close)) continue
      prices.push({
        date: new Date(ts[i] * 1000).toISOString().split('T')[0],
        open: Math.round((q.open[i] || 0) * 100) / 100,
        high: Math.round((q.high[i] || 0) * 100) / 100,
        low: Math.round((q.low[i] || 0) * 100) / 100,
        close: Math.round(close * 100) / 100,
        volume: q.volume[i] || 0,
      })
    }

    console.log(`[Yahoo Chart] ${ticker} Daily prices: ${prices.length} days`)
    return prices
  } catch (error) {
    console.error(`Yahoo chart API failed for ${ticker}:`, error instanceof Error ? error.message : error)
    return []
  }
}
