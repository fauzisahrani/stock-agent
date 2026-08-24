import { getBrowser } from './browser'
import type { QuarterlyResult, AnnualResult, BalanceSheet, CashFlowData } from '@pojie/shared'

/**
 * Parse financial value strings like "1.28B", "369.76M", "12.76", "(1,234)", "-5.2"
 * Returns value in millions.
 */
function parseFinVal(text: string): number {
  const cleaned = text.trim().replace(/,/g, '')
  if (!cleaned || cleaned === '-' || cleaned === 'N/A' || cleaned === '--') return 0
  const isNeg = cleaned.startsWith('(') || cleaned.startsWith('-')
  const match = cleaned.match(/([\d.]+)\s*([BMKTbmkt])?/)
  if (!match) return 0
  let val = parseFloat(match[1]) || 0
  const suffix = (match[2] || '').toUpperCase()
  if (suffix === 'B') val *= 1000   // convert to millions
  else if (suffix === 'T') val *= 1000000
  else if (suffix === 'K') val /= 1000
  // M stays as-is (millions)
  return isNeg ? -val : val
}

/**
 * Parse a raw numeric string (no suffix conversion), just handle commas, parens, dashes.
 * Useful for EPS, plain numbers, etc.
 */
function parseNum(text: string): number {
  const cleaned = text.trim().replace(/,/g, '')
  if (!cleaned || cleaned === '-' || cleaned === 'N/A' || cleaned === '--') return 0
  const isNeg = cleaned.startsWith('(') || cleaned.startsWith('-')
  const match = cleaned.replace(/[()]/g, '').match(/([\d.]+)/)
  if (!match) return 0
  const val = parseFloat(match[1]) || 0
  return isNeg ? -val : val
}

const round2 = (v: number) => Math.round(v * 100) / 100

// ─────────────────────────────────────────────────────────────
// 1. NEWS SCRAPER
// ─────────────────────────────────────────────────────────────

/**
 * Scrape MarketWatch news page for a US stock ticker.
 * URL: https://www.marketwatch.com/investing/stock/TICKER
 * Returns up to 20 news items with headline, snippet, date.
 */
export async function scrapeMarketWatchNews(ticker: string): Promise<
  { headline: string; snippet: string; content: string; date: string; source: string }[]
> {
  const browser = await getBrowser()
  const page = await browser.newPage()
  const results: { headline: string; snippet: string; content: string; date: string; source: string }[] = []

  try {
    // Set a realistic user-agent to avoid blocks
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' })
    await page.goto(
      `https://www.marketwatch.com/investing/stock/${ticker.toLowerCase()}`,
      { waitUntil: 'domcontentloaded', timeout: 20000 }
    )
    await page.waitForTimeout(3000)

    // MarketWatch renders news articles in various article/story containers
    // Try multiple selector strategies
    const articleSelectors = [
      'div.article__content',
      'div.element--article',
      'div.article__headline a',
      'div[class*="story"] h3 a',
      'a[class*="headline"]',
      'div.collection__elements div.element',
      'mw-scrollable-news-v2 div[class*="article"]',
    ]

    // Strategy 1: structured article elements
    for (const sel of articleSelectors) {
      const elements = await page.locator(sel).all()
      if (elements.length === 0) continue

      for (const el of elements) {
        if (results.length >= 20) break
        try {
          // Try to get headline from nested h3/a or from the element itself
          let headline = ''
          const h3 = el.locator('h3, [class*="headline"]').first()
          if (await h3.count() > 0) {
            headline = (await h3.textContent({ timeout: 500 }))?.trim() || ''
          }
          if (!headline) {
            headline = (await el.textContent({ timeout: 500 }))?.trim() || ''
          }
          if (!headline || headline.length < 10) continue

          // Snippet / description
          let snippet = ''
          const desc = el.locator('p, [class*="summary"], [class*="description"]').first()
          if (await desc.count() > 0) {
            snippet = (await desc.textContent({ timeout: 500 }))?.trim() || ''
          }

          // Date
          let date = ''
          const timeEl = el.locator('time, [class*="timestamp"], span[class*="date"]').first()
          if (await timeEl.count() > 0) {
            date = (await timeEl.getAttribute('datetime'))
              || (await timeEl.textContent({ timeout: 500 }))?.trim()
              || ''
          }

          // Avoid duplicates
          if (results.some(r => r.headline === headline)) continue

          results.push({
            headline: headline.substring(0, 300),
            snippet: snippet.substring(0, 500),
            content: snippet.substring(0, 2000), // Use snippet as content (avoids opening each article)
            date,
            source: 'MarketWatch',
          })
        } catch { continue }
      }
      if (results.length > 0) break
    }

    // Strategy 2: fallback — parse body text for links that look like news headlines
    if (results.length === 0) {
      const allLinks = await page.locator('a[href*="/story/"], a[href*="/articles/"]').all()
      for (const link of allLinks) {
        if (results.length >= 20) break
        try {
          const text = (await link.textContent({ timeout: 500 }))?.trim() || ''
          if (text.length < 15 || text.length > 300) continue
          // Skip nav/footer links
          if (/sign in|subscribe|log in|barron|market\s*watch/i.test(text)) continue

          const parent = link.locator('..')
          let snippet = ''
          const pEl = parent.locator('p').first()
          if (await pEl.count() > 0) {
            snippet = (await pEl.textContent({ timeout: 500 }))?.trim() || ''
          }

          if (results.some(r => r.headline === text)) continue

          results.push({
            headline: text,
            snippet: snippet.substring(0, 500),
            content: snippet.substring(0, 2000),
            date: '',
            source: 'MarketWatch',
          })
        } catch { continue }
      }
    }

    if (results.length === 0) {
      const bodySnippet = ((await page.textContent('body'))?.trim() || '').substring(0, 300).replace(/\s+/g, ' ')
      console.log(`[MarketWatch News] No articles found for ${ticker}. Page start: ${bodySnippet}`)
    } else {
      console.log(`[MarketWatch News] Found ${results.length} articles for ${ticker}`)
    }
  } catch (error) {
    console.error(`MarketWatch news scrape failed for ${ticker}:`, error instanceof Error ? error.message : error)
  } finally {
    await page.close()
  }

  return results
}

// ─────────────────────────────────────────────────────────────
// 2. FINANCIALS SCRAPER (Income, Balance Sheet, Cash Flow)
// ─────────────────────────────────────────────────────────────

/**
 * Scrape MarketWatch financials for a US stock:
 *   - Income statement → annual results (revenue, net income, EPS) for last 5 years
 *   - Balance sheet → total assets, liabilities, equity, debt, cash, current ratio
 *   - Cash flow → operating cash flow, capex, FCF, FCF yield
 *
 * URLs:
 *   https://www.marketwatch.com/investing/stock/TICKER/financials
 *   https://www.marketwatch.com/investing/stock/TICKER/financials/balance-sheet
 *   https://www.marketwatch.com/investing/stock/TICKER/financials/cash-flow
 */
export async function scrapeMarketWatchFinancials(ticker: string, marketCap: number): Promise<{
  quarterlyResults: QuarterlyResult[]
  annualResults: AnnualResult[]
  balanceSheet: BalanceSheet | null
  cashFlow: CashFlowData | null
}> {
  const browser = await getBrowser()
  const lowerTicker = ticker.toLowerCase()
  const annualResults: AnnualResult[] = []
  const quarterlyResults: QuarterlyResult[] = [] // MarketWatch doesn't easily provide quarterly; leave empty
  let balanceSheet: BalanceSheet | null = null
  let cashFlow: CashFlowData | null = null

  // ─── Helper to extract a row's values from a MarketWatch financials table ───
  // MarketWatch tables have rows like: "Revenue | 394.33B | 365.82B | ..."
  // The label is in the first cell and values in subsequent cells.
  const extractRowValues = async (
    page: import('playwright').Page,
    labelPattern: RegExp
  ): Promise<string[]> => {
    const rows = await page.locator('table tbody tr, div.financials table tr, tr[class*="row"]').all()
    for (const row of rows) {
      try {
        const cells = await row.locator('td').all()
        if (cells.length < 2) continue
        const label = ((await cells[0].textContent({ timeout: 500 }))?.trim() || '').toLowerCase()
        if (!labelPattern.test(label)) continue
        const values: string[] = []
        for (let i = 1; i < cells.length; i++) {
          values.push((await cells[i].textContent({ timeout: 500 }))?.trim() || '')
        }
        return values
      } catch { continue }
    }
    return []
  }

  // ─── Helper to get column years from table header ───
  const extractHeaderYears = async (page: import('playwright').Page): Promise<string[]> => {
    const years: string[] = []
    const headers = await page.locator('table thead th, table tr:first-child th').all()
    for (const th of headers) {
      const text = (await th.textContent({ timeout: 500 }))?.trim() || ''
      const yearMatch = text.match(/20\d{2}/)
      if (yearMatch) years.push(yearMatch[0])
    }
    // Fallback: try aria-label or data attributes on header cells
    if (years.length === 0) {
      const allTh = await page.locator('th').all()
      for (const th of allTh) {
        const text = (await th.textContent({ timeout: 500 }))?.trim() || ''
        if (/20\d{2}/.test(text)) years.push(text.match(/20\d{2}/)?.[0] || '')
      }
    }
    return years
  }

  // ──────────────────────────────────────────
  // A. Income Statement (annual results)
  // ──────────────────────────────────────────
  const incPage = await browser.newPage()
  try {
    await incPage.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' })
    await incPage.goto(
      `https://www.marketwatch.com/investing/stock/${lowerTicker}/financials`,
      { waitUntil: 'domcontentloaded', timeout: 20000 }
    )
    await incPage.waitForTimeout(3000)

    // Expand all collapsed rows if there's an "Expand All" button
    const expandBtn = incPage.locator('button:has-text("Expand"), [class*="expand"]').first()
    if (await expandBtn.count() > 0) {
      try { await expandBtn.click({ timeout: 2000 }) } catch { /* ignore */ }
      await incPage.waitForTimeout(1000)
    }

    const years = await extractHeaderYears(incPage)

    // Extract key rows
    const revenueVals = await extractRowValues(incPage, /^(sales|revenue|total\s*revenue|net\s*sales)/i)
    const netIncomeVals = await extractRowValues(incPage, /^(net\s*income|net\s*profit|net\s*earnings)/i)
    const epsVals = await extractRowValues(incPage, /^(eps|earning.*per\s*share|diluted\s*eps|eps\s*\(diluted\))/i)

    // Build annual results for up to 5 years
    const count = Math.min(years.length, 5, revenueVals.length)
    for (let i = 0; i < count; i++) {
      const revenue = revenueVals[i] || ''
      const netIncome = netIncomeVals[i] || ''
      const eps = epsVals[i] ? parseNum(epsVals[i]) : 0

      // Compute net growth YoY (vs previous year column, which is the next index since newest is first)
      let netGrowth = 'N/A'
      if (i < count - 1 && netIncomeVals[i + 1]) {
        const curr = parseFinVal(netIncome)
        const prev = parseFinVal(netIncomeVals[i + 1])
        if (prev !== 0) {
          const pct = ((curr - prev) / Math.abs(prev)) * 100
          netGrowth = `${pct >= 0 ? '' : ''}${pct.toFixed(1)}%`
        }
      }

      annualResults.push({
        year: years[i],
        revenue: revenue || 'N/A',
        netIncome: netIncome || 'N/A',
        eps,
        dividendPayout: 'N/A', // Not reliably available on income statement page
        netGrowth,
      })
    }

    // If structured approach yielded nothing, try text-based fallback
    if (annualResults.length === 0) {
      const bodyText = (await incPage.textContent('body'))?.trim() || ''
      console.log(`[MarketWatch Inc] No income data for ${ticker}. Page start: ${bodyText.substring(0, 300).replace(/\s+/g, ' ')}`)

      // Attempt: look for table rows via broader selectors
      const allRows = await incPage.locator('tr').all()
      const headerRow = allRows[0]
      if (headerRow) {
        const headerCells = await headerRow.locator('th, td').all()
        const fallbackYears: string[] = []
        for (const cell of headerCells) {
          const t = (await cell.textContent({ timeout: 500 }))?.trim() || ''
          if (/20\d{2}/.test(t)) fallbackYears.push(t.match(/20\d{2}/)?.[0] || '')
        }

        for (const row of allRows) {
          const cells = await row.locator('td').all()
          if (cells.length < 2) continue
          const label = ((await cells[0].textContent({ timeout: 500 }))?.trim() || '').toLowerCase()
          if (/revenue|sales/i.test(label)) {
            for (let i = 1; i < cells.length && annualResults.length < 5; i++) {
              const rev = (await cells[i].textContent({ timeout: 500 }))?.trim() || ''
              annualResults.push({
                year: fallbackYears[i - 1] || `Col ${i}`,
                revenue: rev,
                netIncome: 'N/A',
                eps: 0,
                dividendPayout: 'N/A',
                netGrowth: 'N/A',
              })
            }
            break
          }
        }
      }
    }

    console.log(`[MarketWatch Inc] Found ${annualResults.length} annual results for ${ticker}`)
  } catch (error) {
    console.error(`MarketWatch income statement failed for ${ticker}:`, error instanceof Error ? error.message : error)
  } finally {
    await incPage.close()
  }

  // ──────────────────────────────────────────
  // B. Balance Sheet
  // ──────────────────────────────────────────
  const bsPage = await browser.newPage()
  try {
    await bsPage.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' })
    await bsPage.goto(
      `https://www.marketwatch.com/investing/stock/${lowerTicker}/financials/balance-sheet`,
      { waitUntil: 'domcontentloaded', timeout: 20000 }
    )
    await bsPage.waitForTimeout(3000)

    // Expand collapsed rows
    const expandBtn = bsPage.locator('button:has-text("Expand"), [class*="expand"]').first()
    if (await expandBtn.count() > 0) {
      try { await expandBtn.click({ timeout: 2000 }) } catch { /* ignore */ }
      await bsPage.waitForTimeout(1000)
    }

    let totalDebt = 0, totalCash = 0, totalAssets = 0, totalEquity = 0
    let currentAssets = 0, currentLiabilities = 0, totalLiabilities = 0

    const rows = await bsPage.locator('table tbody tr, tr').all()
    for (const row of rows) {
      try {
        const cells = await row.locator('td').all()
        if (cells.length < 2) continue
        const label = ((await cells[0].textContent({ timeout: 500 }))?.trim() || '').toLowerCase()
        // Most recent year is typically the last value column (rightmost) on MarketWatch
        // But sometimes it's the first data column. We'll take cells[1] first (most recent).
        const valText = (await cells[cells.length > 2 ? cells.length - 1 : 1].textContent({ timeout: 500 }))?.trim() || ''
        const val = parseFinVal(valText)

        if (/^total\s*assets/i.test(label)) totalAssets = val
        else if (/total\s*current\s*assets/i.test(label)) currentAssets = val
        else if (/total\s*current\s*liabilit/i.test(label)) currentLiabilities = val
        else if (/total\s*liabilit/i.test(label)) totalLiabilities = val
        else if (/total.*equity|shareholder.*equity|stockholder.*equity/i.test(label)) totalEquity = val
        else if (/total\s*debt|long.term\s*debt|total\s*borrowing/i.test(label)) totalDebt = val
        else if (/short.term\s*(borrowing|debt)/i.test(label) && totalDebt === 0) totalDebt += val
        else if (/^cash\s*(and|&)|cash\s*equiv|cash.*short.term\s*invest/i.test(label)) totalCash = val
      } catch { continue }
    }

    // Fallback: if we got totalAssets but missed specific fields
    if (totalDebt === 0 && totalLiabilities > 0) totalDebt = totalLiabilities
    if (totalEquity === 0 && totalAssets > 0 && totalLiabilities > 0) totalEquity = totalAssets - totalLiabilities

    if (totalAssets > 0 || totalEquity > 0) {
      const debtToEquity = totalEquity > 0 ? round2(totalDebt / totalEquity) : 0
      const currentRatio = currentLiabilities > 0 ? round2(currentAssets / currentLiabilities) : 0
      balanceSheet = {
        totalDebt: round2(totalDebt),
        totalCash: round2(totalCash),
        netDebt: round2(totalDebt - totalCash),
        debtToEquity,
        currentRatio,
        totalAssets: round2(totalAssets),
        totalEquity: round2(totalEquity),
      }
      console.log(`[MarketWatch BS] ${ticker}: assets=${totalAssets} equity=${totalEquity} debt=${totalDebt} D/E=${debtToEquity} cash=${totalCash} CR=${currentRatio}`)
    } else {
      const bodySnippet = ((await bsPage.textContent('body'))?.trim() || '').substring(0, 300).replace(/\s+/g, ' ')
      console.log(`[MarketWatch BS] No balance sheet data for ${ticker}. Page start: ${bodySnippet}`)
    }
  } catch (error) {
    console.error(`MarketWatch balance sheet failed for ${ticker}:`, error instanceof Error ? error.message : error)
  } finally {
    await bsPage.close()
  }

  // ──────────────────────────────────────────
  // C. Cash Flow
  // ──────────────────────────────────────────
  const cfPage = await browser.newPage()
  try {
    await cfPage.setExtraHTTPHeaders({ 'Accept-Language': 'en-US,en;q=0.9' })
    await cfPage.goto(
      `https://www.marketwatch.com/investing/stock/${lowerTicker}/financials/cash-flow`,
      { waitUntil: 'domcontentloaded', timeout: 20000 }
    )
    await cfPage.waitForTimeout(3000)

    // Expand collapsed rows
    const expandBtn = cfPage.locator('button:has-text("Expand"), [class*="expand"]').first()
    if (await expandBtn.count() > 0) {
      try { await expandBtn.click({ timeout: 2000 }) } catch { /* ignore */ }
      await cfPage.waitForTimeout(1000)
    }

    const cfYears = await extractHeaderYears(cfPage)
    let ocf = 0, capex = 0
    const cfTrend: { year: string; ocf: number; fcf: number }[] = []

    // Track per-year OCF and capex for trend
    const ocfByYear: number[] = []
    const capexByYear: number[] = []

    const rows = await cfPage.locator('table tbody tr, tr').all()
    for (const row of rows) {
      try {
        const cells = await row.locator('td').all()
        if (cells.length < 2) continue
        const label = ((await cells[0].textContent({ timeout: 500 }))?.trim() || '').toLowerCase()

        if (/(net\s*)?cash\s*(from|provided|generated).*operat|operating\s*(cash\s*flow|activit)|^net\s*operating\s*cash/i.test(label)) {
          // Most recent value (last data column or first data column depending on layout)
          // Collect all columns for trend
          for (let i = 1; i < cells.length; i++) {
            const v = parseFinVal((await cells[i].textContent({ timeout: 500 }))?.trim() || '')
            ocfByYear.push(v)
          }
          // Most recent = last data column on MarketWatch (rightmost is most recent for annual view)
          ocf = ocfByYear.length > 0 ? ocfByYear[ocfByYear.length - 1] : 0
        } else if (/(capital\s*expenditure|purchase.*property|capex|acquisition.*property)/i.test(label)) {
          for (let i = 1; i < cells.length; i++) {
            const v = Math.abs(parseFinVal((await cells[i].textContent({ timeout: 500 }))?.trim() || ''))
            capexByYear.push(v)
          }
          capex = capexByYear.length > 0 ? capexByYear[capexByYear.length - 1] : 0
        }
      } catch { continue }
    }

    // Build trend (up to 4 years)
    const trendCount = Math.min(cfYears.length, ocfByYear.length, 4)
    for (let i = 0; i < trendCount; i++) {
      const yearOcf = round2(ocfByYear[i] || 0)
      const yearCapex = round2(capexByYear[i] || 0)
      cfTrend.push({
        year: cfYears[i] || `Y${i + 1}`,
        ocf: yearOcf,
        fcf: round2(yearOcf - yearCapex),
      })
    }

    if (ocf !== 0) {
      const fcf = round2(ocf - capex)
      cashFlow = {
        operatingCashFlow: round2(ocf),
        freeCashFlow: fcf,
        capex: round2(capex),
        fcfYield: marketCap > 0 ? `${((fcf / marketCap) * 100).toFixed(1)}%` : 'N/A',
        cashFlowTrend: cfTrend,
      }
      console.log(`[MarketWatch CF] ${ticker}: OCF=${ocf} capex=${capex} FCF=${fcf} yield=${cashFlow.fcfYield}`)
    } else {
      const bodySnippet = ((await cfPage.textContent('body'))?.trim() || '').substring(0, 300).replace(/\s+/g, ' ')
      console.log(`[MarketWatch CF] No cash flow data for ${ticker}. Page start: ${bodySnippet}`)
    }
  } catch (error) {
    console.error(`MarketWatch cash flow failed for ${ticker}:`, error instanceof Error ? error.message : error)
  } finally {
    await cfPage.close()
  }

  return { quarterlyResults, annualResults, balanceSheet, cashFlow }
}
