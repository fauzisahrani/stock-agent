import { getBrowser } from './browser'
import type { PriceHistory, DailyPrice, MacroData, USMacroData, CommodityData, BalanceSheet, CashFlowData } from '@pojie/shared'

function calculateSMA(values: number[], period: number): number | null {
  if (values.length < period) return null
  const slice = values.slice(-period)
  return Math.round((slice.reduce((a, b) => a + b, 0) / period) * 1000) / 1000
}

function calculateVolumeTrend(volumes: number[]): string {
  if (volumes.length < 20) return 'Stable'
  const recent10 = volumes.slice(-10).reduce((a, b) => a + b, 0) / 10
  const prior10 = volumes.slice(-20, -10).reduce((a, b) => a + b, 0) / 10
  if (prior10 === 0) return 'Stable'
  const change = (recent10 - prior10) / prior10
  if (change > 0.2) return 'Increasing'
  if (change < -0.2) return 'Decreasing'
  return 'Stable'
}

// Parse values like "1.28B", "369.76M", "12.76", "(1,234)"
function parseGoogleVal(text: string): number {
  const cleaned = text.trim().replace(/,/g, '')
  const isNeg = cleaned.startsWith('-') || cleaned.startsWith('(')
  const multiplierMatch = cleaned.match(/([\d.]+)\s*([BMKTbmkt])?/)
  if (!multiplierMatch) return 0
  let val = parseFloat(multiplierMatch[1]) || 0
  const suffix = (multiplierMatch[2] || '').toUpperCase()
  if (suffix === 'B') val *= 1000  // convert to millions
  else if (suffix === 'T') val *= 1000000
  else if (suffix === 'K') val /= 1000
  // M stays as-is (millions)
  return isNeg ? -val : val
}

/**
 * Scrape ALL financial data from Google Finance for a Malaysian stock.
 * Google Finance URL: https://www.google.com/finance/quote/TICKER:KLSE
 * Contains: price chart, Income Statement, Balance Sheet, Cash Flow — all below the fold.
 */
export async function scrapeGoogleFinance(ticker: string, stockCode: string, marketCap: number): Promise<{
  priceHistory: PriceHistory | null
  balanceSheet: BalanceSheet | null
  cashFlow: CashFlowData | null
}> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  let priceHistory: PriceHistory | null = null
  let balanceSheet: BalanceSheet | null = null
  let cashFlow: CashFlowData | null = null

  try {
    // Google Finance uses ticker name, not code: MRDIY:KLSE not 5296:KLSE
    await page.goto(
      `https://www.google.com/finance/quote/${ticker}:KLSE`,
      { waitUntil: 'domcontentloaded', timeout: 20000 }
    )
    await page.waitForTimeout(2000)

    // Scroll down to load all sections (Income Statement, Balance Sheet, Cash Flow)
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, 800)
      await page.waitForTimeout(500)
    }
    await page.waitForTimeout(1000)

    const bodyText = (await page.textContent('body'))?.trim() || ''

    // ─── PRICE HISTORY from chart data ───
    // Try to extract from script tags or structured data
    const daily: DailyPrice[] = []
    const scripts = await page.locator('script').all()
    for (const script of scripts) {
      try {
        const content = (await script.textContent({ timeout: 500 })) || ''
        // Google embeds chart data as arrays in scripts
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

    // ─── FINANCIAL DATA from tables ───
    // Google Finance renders financial data as labeled rows with values
    // Sections: "Income Statement", "Balance Sheet", "Cash Flow"

    // Helper: find all rows that look like financial data (label + value pairs)
    const extractFinancialSection = async (sectionName: string): Promise<Record<string, number>> => {
      const data: Record<string, number> = {}

      // Try to find the section by heading, then get subsequent table/list data
      const sectionLocator = page.locator(`text="${sectionName}"`)
      if (await sectionLocator.count() === 0) return data

      // Get the parent container
      const section = sectionLocator.first().locator('xpath=ancestor::div[contains(@class, "card") or contains(@class, "section")][1]//..')

      // Look for table rows or div rows after the section header
      // Google Finance uses a flat layout with label-value pairs
      const allRows = await page.locator('table tr, [class*="row"], [data-row]').all()

      let inSection = false
      for (const row of allRows) {
        const text = (await row.textContent({ timeout: 300 }))?.trim() || ''

        if (text.includes(sectionName)) { inSection = true; continue }
        if (inSection && /^(Income Statement|Balance Sheet|Cash Flow|Financials)$/i.test(text.trim())) break

        if (inSection) {
          // Try to match "Label 123.45M ↑ 5.2%"  or "Label 123.45M"
          const match = text.match(/^(.+?)\s+([\d,.]+[BMK]?)\s*/)
          if (match) {
            const label = match[1].trim().toLowerCase()
            const val = parseGoogleVal(match[2])
            if (val !== 0) data[label] = val
          }
        }
      }

      return data
    }

    // Google Finance renders sections: Income Statement, Balance Sheet, Cash Flow
    // Each has data rows: LabelDescriptionText225.21M-36.48%
    // Extract section-specific text to avoid cross-section matching

    const extractSection = (start: string, end?: string): string => {
      const startIdx = bodyText.lastIndexOf(start) // use LAST occurrence (data section, not chart header)
      if (startIdx === -1) return ''
      const endIdx = end ? bodyText.indexOf(end, startIdx + start.length) : bodyText.length
      return bodyText.substring(startIdx, endIdx > startIdx ? endIdx : bodyText.length)
    }

    const extractVal = (sectionText: string, label: string): number => {
      // Match label + description (any text) + value with B/M/K suffix
      const regex = new RegExp(label + '.*?(\\d[\\d,.]*[BMK])', 'i')
      const match = sectionText.match(regex)
      return match ? parseGoogleVal(match[1]) : 0
    }

    // Get section texts
    const bsText = extractSection('Balance Sheet', 'Cash Flow')
    const cfText = extractSection('Cash Flow', 'About')

    // ─── BALANCE SHEET ───
    const totalAssets = extractVal(bsText, 'Total assets(?:The)')
    const totalLiabilities = extractVal(bsText, 'Total liabilities')
    const totalEquity = extractVal(bsText, 'Total equity') || extractVal(bsText, "Shareholders")
    const totalDebt = extractVal(bsText, 'Total non-current liabilities') || extractVal(bsText, 'Long-term debt') || extractVal(bsText, 'Total debt')
    const totalCash = extractVal(bsText, 'Cash and short-term')
    const currentAssets = extractVal(bsText, 'Total current assets')
    const currentLiabilities = extractVal(bsText, 'Total current liabilities')

    if (totalAssets > 0 || totalEquity > 0 || totalLiabilities > 0) {
      const equity = totalEquity || (totalAssets - totalLiabilities)
      // Derive debt: explicit debt row → total liabilities → (assets - equity)
      const debt = totalDebt || totalLiabilities || (totalAssets > 0 && equity > 0 ? totalAssets - equity : 0)
      const debtToEquity = equity > 0 && debt > 0 ? Math.round((debt / equity) * 100) / 100 : 0
      const currentRatio = currentLiabilities > 0 && currentAssets > 0 ? Math.round((currentAssets / currentLiabilities) * 100) / 100 : 0
      balanceSheet = {
        totalDebt: Math.round(debt * 100) / 100,
        totalCash: Math.round(totalCash * 100) / 100,
        netDebt: Math.round((debt - totalCash) * 100) / 100,
        debtToEquity,
        currentRatio,
        totalAssets: Math.round(totalAssets * 100) / 100,
        totalEquity: Math.round(equity * 100) / 100,
      }
    }

    // ─── CASH FLOW ───
    const ocf = extractVal(cfText, 'Cash from operations')
    // "Cash from investing" is the closest proxy for capex (includes property purchases, asset acquisitions)
    const cashFromInvesting = extractVal(cfText, 'Cash from investing')
    // Use absolute value of investing cash flow as capex approximation
    const capex = Math.abs(cashFromInvesting)

    console.log(`[Google Finance CF] OCF=${ocf} Investing=${cashFromInvesting} Capex=${capex}`)

    if (ocf !== 0) {
      const fcf = Math.round((ocf - capex) * 100) / 100
      cashFlow = {
        operatingCashFlow: Math.round(ocf * 100) / 100,
        freeCashFlow: fcf,
        capex: Math.round(capex * 100) / 100,
        fcfYield: marketCap > 0 ? `${((fcf / marketCap) * 100).toFixed(1)}%` : 'N/A',
        cashFlowTrend: [],
      }
    }

    // Debug: dump sections found on the page
    const sections = bodyText.match(/(Income Statement|Balance Sheet|Cash Flow|Financials|About|Revenue|Net income|Total assets|Total debt|Cash from|Operating expense|EBITDA|Shareholders)/gi)
    console.log(`[Google Finance] ${ticker}: BS=${!!balanceSheet}(assets=${balanceSheet?.totalAssets} equity=${balanceSheet?.totalEquity} debt=${balanceSheet?.totalDebt} D/E=${balanceSheet?.debtToEquity} cash=${balanceSheet?.totalCash}), CF=${!!cashFlow}(ocf=${cashFlow?.operatingCashFlow} fcf=${cashFlow?.freeCashFlow})`)
    console.log(`[Google Finance] Sections found: ${[...new Set(sections || [])].join(', ') || 'NONE'}`)

    // If no financial data found, dump a sample of text around "Balance Sheet" or "Financials"
    if (!balanceSheet && !cashFlow) {
      const bsIdx = bodyText.indexOf('Balance Sheet')
      if (bsIdx > -1) {
        console.log(`[Google Finance] Text near "Balance Sheet": ${bodyText.substring(bsIdx, bsIdx + 500).replace(/\s+/g, ' ')}`)
      }
      const finIdx = bodyText.indexOf('Financials')
      if (finIdx > -1) {
        console.log(`[Google Finance] Text near "Financials": ${bodyText.substring(finIdx, finIdx + 500).replace(/\s+/g, ' ')}`)
      }
    }

  } catch (error) {
    console.error(`Google Finance failed for ${ticker}:`, error instanceof Error ? error.message : error)
  } finally {
    await page.close()
  }

  return { priceHistory, balanceSheet, cashFlow }
}

/**
 * Scrape macro data (KLCI, USD/MYR) from Google Finance.
 */
export async function scrapeGoogleMacro(): Promise<MacroData | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      'https://www.google.com/finance/quote/FBMKLCI:KLSE',
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(1500)

    const bodyText = (await page.textContent('body'))?.trim() || ''

    let klci = 0, klciChange30d = 'N/A'
    const klciMatch = bodyText.match(/([\d,]+\.\d+)/)
    if (klciMatch) klci = parseFloat(klciMatch[1].replace(/,/g, '')) || 0

    const changeMatch = bodyText.match(/([-+]?\d+\.?\d*)\s*%/)
    if (changeMatch) klciChange30d = `${changeMatch[1]}%`

    // Get USD/MYR
    await page.goto('https://www.google.com/finance/quote/USD-MYR', { waitUntil: 'domcontentloaded', timeout: 10000 })
    await page.waitForTimeout(1000)

    const fxText = (await page.textContent('body'))?.trim() || ''
    let usdMyr = 0, usdMyrChange30d = 'N/A'
    const fxMatch = fxText.match(/([\d]+\.[\d]{2,4})/)
    if (fxMatch) usdMyr = parseFloat(fxMatch[1]) || 0

    const fxChgMatch = fxText.match(/([-+]?\d+\.?\d*)\s*%/)
    if (fxChgMatch) usdMyrChange30d = `${fxChgMatch[1]}%`

    if (klci === 0 && usdMyr === 0) return null
    return { klci, klciChange30d, usdMyr, usdMyrChange30d, opr: 3.00 }
  } catch {
    return null
  } finally {
    await page.close()
  }
}

// Commodity mappings
const SECTOR_COMMODITIES: Record<string, { name: string; gfTicker: string; unit: string }[]> = {
  'plantation': [{ name: 'Crude Palm Oil', gfTicker: 'CPO:MYX', unit: 'RM/tonne' }],
  'energy': [{ name: 'Brent Crude', gfTicker: 'BZW00:NMX', unit: 'USD/barrel' }],
  'oil': [{ name: 'Brent Crude', gfTicker: 'BZW00:NMX', unit: 'USD/barrel' }],
  'mining': [{ name: 'Gold', gfTicker: 'GC=F:CMX', unit: 'USD/oz' }],
}

/**
 * Scrape commodity prices from Google Finance.
 */
export async function scrapeGoogleCommodities(category: string): Promise<CommodityData[]> {
  const lowerCat = category.toLowerCase()
  const relevant = Object.entries(SECTOR_COMMODITIES)
    .filter(([key]) => lowerCat.includes(key))
    .flatMap(([, commodities]) => commodities)

  if (relevant.length === 0) return []

  const browser = await getBrowser()
  const results: CommodityData[] = []

  for (const commodity of relevant) {
    const page = await browser.newPage()
    try {
      await page.goto(`https://www.google.com/finance/quote/${commodity.gfTicker}`, { waitUntil: 'domcontentloaded', timeout: 10000 })
      await page.waitForTimeout(1000)

      const bodyText = (await page.textContent('body'))?.trim() || ''
      const priceMatch = bodyText.match(/([\d,]+\.?\d*)/)
      const changeMatch = bodyText.match(/([-+]?\d+\.?\d*)\s*%/)

      if (priceMatch) {
        results.push({
          name: commodity.name,
          price: parseFloat(priceMatch[1].replace(/,/g, '')) || 0,
          unit: commodity.unit,
          change30d: changeMatch ? `${changeMatch[1]}%` : 'N/A',
        })
      }
    } catch { /* skip */ }
    finally { await page.close() }
  }

  return results
}

/**
 * Scrape US macro data (S&P 500, Nasdaq, DXY) from Google Finance.
 * Uses data-last-price attribute for reliable price extraction.
 */
export async function scrapeUSMacro(): Promise<USMacroData | null> {
  const browser = await getBrowser()

  // Helper: extract price and change from a Google Finance page
  async function scrapeIndex(url: string): Promise<{ price: number; change: string }> {
    const page = await browser.newPage()
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 })
      await page.waitForTimeout(2000)

      // Use data-last-price attribute — most reliable
      let price = 0
      const priceAttr = await page.locator('[data-last-price]').first().getAttribute('data-last-price').catch(() => null)
      if (priceAttr) price = parseFloat(priceAttr) || 0

      // Extract % change — look specifically near the price display, not random % on page
      let change = 'N/A'
      // Try data-change-percent attribute first
      const chgAttr = await page.locator('[data-currency-code]').first()
        .evaluate(el => el.closest('[class]')?.textContent || '').catch(() => '')
      const chgMatch = chgAttr.match(/([-+]?\d+\.?\d*)\s*%/)
      if (chgMatch && parseFloat(chgMatch[1]) < 50) { // sanity check — daily change won't be >50%
        change = `${chgMatch[1]}%`
      }

      return { price, change }
    } catch {
      return { price: 0, change: 'N/A' }
    } finally {
      await page.close()
    }
  }

  try {
    const [sp500Data, nasdaqData, dxyData] = await Promise.all([
      scrapeIndex('https://www.google.com/finance/quote/.INX:INDEXSP'),
      scrapeIndex('https://www.google.com/finance/quote/.IXIC:INDEXNASDAQ'),
      scrapeIndex('https://www.google.com/finance/quote/DX-Y.NYB:NYBOT'),
    ])

    if (sp500Data.price === 0 && nasdaqData.price === 0) return null

    console.log(`[US Macro] S&P500: ${sp500Data.price} | Nasdaq: ${nasdaqData.price} | DXY: ${dxyData.price}`)

    return {
      sp500: sp500Data.price,
      sp500Change30d: sp500Data.change,
      nasdaq: nasdaqData.price,
      nasdaqChange30d: nasdaqData.change,
      fedRate: 4.50,
      treasury10y: 0,
      dxy: dxyData.price,
      dxyChange30d: dxyData.change,
    }
  } catch {
    return null
  }
}

/**
 * Scrape price history for a US stock from Google Finance.
 * URL: https://www.google.com/finance/quote/TICKER:EXCHANGE (e.g., AAPL:NASDAQ)
 */
export async function scrapeGoogleFinanceUS(ticker: string, exchange: string): Promise<{
  priceHistory: PriceHistory | null
  balanceSheet: BalanceSheet | null
  cashFlow: CashFlowData | null
  incomeData: { revenue: string | null; revenueYoY: string | null; netIncome: string | null; netIncomeYoY: string | null } | null
  equity: number
}> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  let priceHistory: PriceHistory | null = null
  let balanceSheet: BalanceSheet | null = null
  let cashFlow: CashFlowData | null = null
  let totalEquity = 0
  let incomeData: { revenue: string | null; revenueYoY: string | null; netIncome: string | null; netIncomeYoY: string | null } | null = null

  try {
    // Try caller-supplied exchange first, then common US exchanges
    let loaded = false
    for (const ex of [exchange, 'NYSE', 'NASDAQ', 'NYSEARCA', 'NYSEAMERICAN', 'AMEX', 'BATS', 'OTCMKTS']) {
      await page.goto(
        `https://www.google.com/finance/quote/${ticker}:${ex}`,
        { waitUntil: 'domcontentloaded', timeout: 20000 }
      )
      await page.waitForTimeout(2000)
      const body = (await page.textContent('body'))?.trim() || ''
      if (body.includes('Previous close') || body.includes(ticker)) {
        loaded = true
        break
      }
    }
    if (!loaded) return { priceHistory, balanceSheet, cashFlow, incomeData: null, equity: 0 }

    // Scroll down to load financials
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, 800)
      await page.waitForTimeout(500)
    }
    await page.waitForTimeout(1000)

    const bodyText = (await page.textContent('body'))?.trim() || ''

    // ─── PRICE HISTORY from chart data ───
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

    // ─── FINANCIAL DATA (same approach as Bursa version) ───
    const extractSection = (start: string, end?: string): string => {
      const startIdx = bodyText.lastIndexOf(start)
      if (startIdx === -1) return ''
      const endIdx = end ? bodyText.indexOf(end, startIdx + start.length) : bodyText.length
      return bodyText.substring(startIdx, endIdx > startIdx ? endIdx : bodyText.length)
    }

    const extractVal = (sectionText: string, label: string): number => {
      const regex = new RegExp(label + '.*?(\\d[\\d,.]*[BMK])', 'i')
      const match = sectionText.match(regex)
      return match ? parseGoogleVal(match[1]) : 0
    }

    const bsText = extractSection('Balance Sheet', 'Cash Flow')
    const cfText = extractSection('Cash Flow', 'About')

    // ─── BALANCE SHEET ───
    const totalAssets = extractVal(bsText, 'Total assets(?:The)')
    const totalLiabilities = extractVal(bsText, 'Total liabilities')
    totalEquity = extractVal(bsText, 'Total equity') || extractVal(bsText, "Shareholders")
    const totalDebt = extractVal(bsText, 'Total non-current liabilities') || extractVal(bsText, 'Long-term debt') || extractVal(bsText, 'Total debt')
    const totalCash = extractVal(bsText, 'Cash and short-term')
    const currentAssets = extractVal(bsText, 'Total current assets')
    const currentLiabilities = extractVal(bsText, 'Total current liabilities')

    if (totalAssets > 0 || totalEquity > 0 || totalLiabilities > 0) {
      const equity = totalEquity || (totalAssets - totalLiabilities)
      // For US: if totalDebt is 0 but we have liabilities, use total liabilities minus equity difference
      const debt = totalDebt || (totalLiabilities > 0 ? totalLiabilities : (totalAssets > 0 && equity > 0 ? totalAssets - equity : 0))
      const debtToEquity = equity > 0 && debt > 0 ? Math.round((debt / equity) * 100) / 100 : 0
      const currentRatio = currentLiabilities > 0 && currentAssets > 0 ? Math.round((currentAssets / currentLiabilities) * 100) / 100 : 0
      balanceSheet = {
        totalDebt: Math.round(debt * 100) / 100,
        totalCash: Math.round(totalCash * 100) / 100,
        netDebt: Math.round((debt - totalCash) * 100) / 100,
        debtToEquity,
        currentRatio,
        totalAssets: Math.round(totalAssets * 100) / 100,
        totalEquity: Math.round(equity * 100) / 100,
      }
      console.log(`[Google Finance US BS] ${ticker}: Assets=${totalAssets}M Equity=${equity}M Debt=${debt}M D/E=${debtToEquity} CR=${currentRatio}`)
    }

    // ─── INCOME STATEMENT (extract revenue, net income for quarterly data) ───
    const incText = extractSection('Income Statement', 'Balance Sheet')
    // Pattern: "Revenue...68.13B73.21%...Net income...42.96B94.47%"
    const revenueMatch = incText.match(/Revenue.*?(\d+\.?\d*[BMK])\s*([\d.]+%)/i)
    const netIncomeMatch = incText.match(/Net income.*?(\d+\.?\d*[BMK])\s*([\d.]+%)/i)
    // Store quarterly data on the page object for the caller to pick up
    ;(page as any).__quarterly = {
      revenue: revenueMatch ? revenueMatch[1] : null,
      revenueYoY: revenueMatch ? revenueMatch[2] : null,
      netIncome: netIncomeMatch ? netIncomeMatch[1] : null,
      netIncomeYoY: netIncomeMatch ? netIncomeMatch[2] : null,
      equity: totalEquity,
    }
    // Assign to outer variable
    incomeData = {
      revenue: revenueMatch ? revenueMatch[1] : null,
      revenueYoY: revenueMatch ? revenueMatch[2] : null,
      netIncome: netIncomeMatch ? netIncomeMatch[1] : null,
      netIncomeYoY: netIncomeMatch ? netIncomeMatch[2] : null,
    }
    // totalEquity already set from balance sheet extraction above
    if (incomeData.revenue) {
      console.log(`[Google Finance US Inc] ${ticker}: Rev=${incomeData.revenue} (${incomeData.revenueYoY}) NI=${incomeData.netIncome} (${incomeData.netIncomeYoY})`)
    }

    // ─── CASH FLOW ───
    const ocf = extractVal(cfText, 'Cash from operations')
    const cashFromInvesting = extractVal(cfText, 'Cash from investing')
    const capex = Math.abs(cashFromInvesting)

    if (ocf !== 0) {
      const fcf = Math.round((ocf - capex) * 100) / 100
      const marketCapMatch = bodyText.match(/Market cap.*?([\d.]+[TBMK])/i)
      const marketCapVal = marketCapMatch ? parseGoogleVal(marketCapMatch[1]) : 0
      cashFlow = {
        operatingCashFlow: Math.round(ocf * 100) / 100,
        freeCashFlow: fcf,
        capex: Math.round(capex * 100) / 100,
        fcfYield: marketCapVal > 0 ? `${((fcf / marketCapVal) * 100).toFixed(1)}%` : 'N/A',
        cashFlowTrend: [],
      }
      console.log(`[Google Finance US CF] ${ticker}: OCF=${ocf}M FCF=${fcf}M Capex=${capex}M`)
    }

  } catch (error) {
    console.error(`Google Finance US failed for ${ticker}:${exchange}:`, error instanceof Error ? error.message : error)
  } finally {
    await page.close()
  }

  return { priceHistory, balanceSheet, cashFlow, incomeData, equity: totalEquity }
}
