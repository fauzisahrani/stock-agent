import { getBrowser } from './browser'
import type { TickerData, QuarterlyResult, AnnualResult, InsiderTrade, Technicals, SectorBenchmark, ShareholderData, Shareholder, WarrantInfo, PeerComparison, DividendHistory, MacroData } from '@pojie/shared'

interface ScreenerRow {
  ticker: string
  name: string
  code: string
  category: string
  shariah: boolean
  price: number
  change: number
  changePercent: string
  week52: string
  volume: number
  eps: number
  dps: number
  nta: number
  pe: number
  dy: number
  roe: number
  ptbv: number
  marketCap: number
  detailPath: string
}

/**
 * Screener columns: 0:Name 1:Code 2:Category 3:Price 4:Change 5:Change%
 * 6:52week 7:Volume 8:EPS 9:DPS 10:NTA 11:PE 12:DY 13:ROE 14:PTBV 15:MCap
 */
async function scrapeScreenerRow(ticker: string): Promise<ScreenerRow | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://www.klsescreener.com/v2/screener/quote_results?list=${encodeURIComponent(ticker)}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForSelector('table tbody tr', { timeout: 10000 })

    const rows = await page.locator('table tbody tr').all()
    for (const row of rows) {
      const cells = await row.locator('td').all()
      if (cells.length < 16) continue

      const tickerCell = (await cells[0].textContent())?.trim() || ''
      const tickerName = tickerCell.replace(/\[s\]/g, '').replace(/\s+/g, ' ').trim()
      if (tickerName.toUpperCase() !== ticker.toUpperCase()) continue

      const txt = async (i: number) => (await cells[i].textContent())?.trim() || ''
      const link = await row.locator('a').first().getAttribute('href') || ''
      // Extract company name from URL slug: /v2/stocks/view/telekom-malaysia-bhd → Telekom Malaysia Bhd
      const nameSlug = link.split('/').pop() || ''
      const companyName = nameSlug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim()

      return {
        ticker: tickerName.toUpperCase(),
        name: companyName || tickerName.toUpperCase(),
        code: await txt(1),
        category: await txt(2),
        shariah: tickerCell.includes('[s]'),
        price: parseFloat(await txt(3)) || 0,
        change: parseFloat(await txt(4)) || 0,
        changePercent: await txt(5),
        week52: await txt(6),
        volume: parseFloat((await txt(7)).replace(/,/g, '')) || 0,
        eps: parseFloat(await txt(8)) || 0,
        dps: parseFloat(await txt(9)) || 0,
        nta: parseFloat(await txt(10)) || 0,
        pe: parseFloat(await txt(11)) || 0,
        dy: parseFloat(await txt(12)) || 0,
        roe: parseFloat(await txt(13)) || 0,
        ptbv: parseFloat(await txt(14)) || 0,
        marketCap: parseFloat((await txt(15)).replace(/,/g, '')) || 0,
        detailPath: link,
      }
    }
    return null
  } catch (error) {
    console.error(`klsescreener screener failed for ${ticker}:`, error)
    return null
  } finally {
    await page.close()
  }
}

/**
 * Scrape the stock detail page for technicals, quarterly, annual, and insider data.
 */
interface NewsItem {
  headline: string
  snippet: string
  content: string
  date: string
  source: string
}

async function scrapeDetailPage(path: string): Promise<{
  high: number; low: number; open: number; volume: number
  technicals: Technicals | null
  quarterlyResults: QuarterlyResult[]
  annualResults: AnnualResult[]
  insiderTrades: InsiderTrade[]
  news: NewsItem[]
  shareholders: ShareholderData | null
  dividendHistory: DividendHistory | null
  warrants: WarrantInfo[]
  cagr: { eps3y: string; eps5y: string; rev3y: string; rev5y: string } | null
}> {
  const browser = await getBrowser()
  const page = await browser.newPage()
  const defaults = { high: 0, low: 0, open: 0, volume: 0, technicals: null, quarterlyResults: [], annualResults: [], insiderTrades: [], news: [], shareholders: null, dividendHistory: null, warrants: [], cagr: null }

  try {
    const url = `https://www.klsescreener.com${path}`
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 })
    await page.waitForTimeout(2000) // wait for JS rendering

    const tables = await page.locator('table').all()

    // Table 0: Price details (High, Low, Open, Volume)
    let high = 0, low = 0, open = 0, vol = 0
    if (tables.length > 0) {
      const rows = await tables[0].locator('tr').all()
      for (const row of rows) {
        const text = (await row.textContent())?.trim() || ''
        if (text.startsWith('High')) high = parseFloat(text.replace('High', '').trim()) || 0
        if (text.startsWith('Low')) low = parseFloat(text.replace('Low', '').trim()) || 0
        if (text.startsWith('Open')) open = parseFloat(text.replace('Open', '').trim()) || 0
        if (text.startsWith('Volume') && !text.includes('B/S')) vol = parseFloat(text.replace('Volume', '').replace(/,/g, '').trim()) || 0
      }
    }

    // Table 3: Technicals (RSI, Stochastic, etc.)
    let technicals: Technicals | null = null
    if (tables.length > 3) {
      const techRows = await tables[3].locator('tr').all()
      const techData: Record<string, { signal: string; value: number }> = {}
      for (const row of techRows) {
        const text = (await row.textContent())?.trim() || ''
        const match = text.match(/^(RSI\(14\)|Stochastic\(14\)|Stochastic RSI\(14\)|Average Volume \(3M\)|Relative Volume)\s+(Neutral|Overbought|Oversold|Buy|Sell)?\s*([\d,.]+)/)
        if (match) {
          techData[match[1]] = { signal: match[2] || '', value: parseFloat(match[3].replace(/,/g, '')) || 0 }
        }
      }
      if (techData['RSI(14)']) {
        technicals = {
          rsi14: techData['RSI(14)']?.value ?? 0,
          rsiSignal: techData['RSI(14)']?.signal ?? '',
          stochastic14: techData['Stochastic(14)']?.value ?? 0,
          stochasticSignal: techData['Stochastic(14)']?.signal ?? '',
          stochasticRsi14: techData['Stochastic RSI(14)']?.value ?? 0,
          stochasticRsiSignal: techData['Stochastic RSI(14)']?.signal ?? '',
          avgVolume3m: techData['Average Volume (3M)']?.value ?? 0,
          relativeVolume: techData['Relative Volume']?.value ?? 0,
        }
      }
    }

    // Table 4: Quarterly results (take last 8)
    const quarterlyResults: QuarterlyResult[] = []
    if (tables.length > 4) {
      const qRows = await tables[4].locator('tr').all()
      for (const row of qRows.slice(1)) { // skip header
        if (quarterlyResults.length >= 8) break
        const cells = await row.locator('td').all()
        if (cells.length < 12) continue
        const txt = async (i: number) => (await cells[i].textContent())?.trim() || ''
        const epsVal = parseFloat(await txt(0))
        if (isNaN(epsVal)) continue // skip year-header rows
        quarterlyResults.push({
          eps: epsVal,
          dps: parseFloat(await txt(1)) || 0,
          nta: parseFloat(await txt(2)) || 0,
          revenue: await txt(3),
          profitLoss: await txt(4),
          quarter: `Q${await txt(5)}`,
          date: await txt(6),
          roe: parseFloat(await txt(9)) || 0,
          qoq: await txt(10),
          yoy: await txt(11),
        })
      }
    }

    // Table 5: Annual results (take last 5)
    const annualResults: AnnualResult[] = []
    if (tables.length > 5) {
      const aRows = await tables[5].locator('tr').all()
      for (const row of aRows.slice(1)) { // skip header
        if (annualResults.length >= 5) break
        const cells = await row.locator('td').all()
        if (cells.length < 6) continue
        const txt = async (i: number) => (await cells[i].textContent())?.trim() || ''
        const year = await txt(0)
        if (!year.includes('Jul') && !year.includes('Dec') && !year.includes('Mar') && !year.includes('Jun') && !year.includes('Sep') && !year.includes('Jan') && !year.includes('Apr')) continue
        annualResults.push({
          year,
          revenue: await txt(1),
          netIncome: await txt(2),
          eps: parseFloat(await txt(3)) || 0,
          dividendPayout: await txt(4),
          netGrowth: await txt(5),
        })
      }
    }

    // Table 9 (last table): Insider trades (last 20, within 6 months)
    const insiderTrades: InsiderTrade[] = []
    const sixMonthsAgo = new Date()
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6)
    if (tables.length > 9) {
      const iRows = await tables[9].locator('tr').all()
      for (const row of iRows.slice(1)) { // skip header
        if (insiderTrades.length >= 20) break
        const cells = await row.locator('td').all()
        if (cells.length < 4) continue
        const txt = async (i: number) => (await cells[i].textContent())?.trim() || ''
        const dateText = await txt(1)
        const type = await txt(2)
        if (type !== 'Acquired' && type !== 'Disposed') continue
        // Filter to last 6 months
        const tradeDate = new Date(dateText || await txt(0))
        if (!isNaN(tradeDate.getTime()) && tradeDate < sixMonthsAgo) continue
        insiderTrades.push({
          date: dateText || await txt(0),
          type: type as 'Acquired' | 'Disposed',
          shares: await txt(3),
          name: await txt(4),
        })
      }
    }

    // News: collect up to 20 articles within last 30 days, with full content
    const news: NewsItem[] = []
    const newsLinks = await page.locator('a[href^="/v2/news/"]').all()
    const newsEntries: { headline: string; snippet: string; date: string; source: string; href: string }[] = []
    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

    for (const link of newsLinks) {
      if (newsEntries.length >= 10) break
      const headline = (await link.textContent())?.trim() || ''
      if (headline === 'View More' || headline.length < 5) continue

      const href = (await link.getAttribute('href')) || ''
      const parent = link.locator('xpath=ancestor::div[1]/..')
      let snippet = ''
      let date = ''
      let source = ''

      try {
        const justifyEl = parent.locator('.text-justify').first()
        if (await justifyEl.count() > 0) snippet = ((await justifyEl.textContent())?.trim() || '').substring(0, 300)

        const timeEl = parent.locator('time').first()
        if (await timeEl.count() > 0) date = (await timeEl.getAttribute('datetime')) || (await timeEl.textContent())?.trim() || ''

        const sourceEl = parent.locator('.pull-right').first()
        if (await sourceEl.count() > 0) source = (await sourceEl.textContent())?.trim() || ''
      } catch {
        // partial extraction is fine
      }

      // Filter to last 30 days
      if (date) {
        const newsDate = new Date(date)
        if (!isNaN(newsDate.getTime()) && newsDate < thirtyDaysAgo) continue
      }

      newsEntries.push({ headline, snippet, date, source, href })
    }

    // Use headlines + snippets directly (avoids opening 10+ browser pages for full articles)
    for (const entry of newsEntries) {
      news.push({
        headline: entry.headline,
        snippet: entry.snippet,
        content: entry.snippet, // snippet from listing page is sufficient for sentiment analysis
        date: entry.date,
        source: entry.source,
      })
    }

    // Shareholders: scan unmapped tables for shareholder-like data
    let shareholders: ShareholderData | null = null
    try {
      for (const table of tables) {
        const headerEl = table.locator('th, thead').first()
        if (await headerEl.count() === 0) continue
        const headerText = (await headerEl.textContent({ timeout: 2000 }))?.trim() || ''
        if (!/shareholder|share\s*holder|substantial/i.test(headerText)) continue

        const shRows = await table.locator('tr').all()
        const holders: Shareholder[] = []
        let totalInst = 0, totalPct = 0

        for (const row of shRows.slice(1)) {
          if (holders.length >= 20) break
          const cells = await row.locator('td').all()
          if (cells.length < 2) continue
          const txt = async (i: number) => (await cells[i]?.textContent())?.trim() || ''

          const name = await txt(0)
          if (!name || name.length < 2) continue

          let shares = '', percentage = ''
          for (let i = 1; i < cells.length; i++) {
            const val = await txt(i)
            if (val.includes('%')) percentage = val
            else if (/[\d,]+/.test(val) && !shares) shares = val
          }

          const pctNum = parseFloat(percentage) || 0
          totalPct += pctNum
          const isInstitution = /(bhd|sdn|fund|epf|kwap|pnb|amanah|capital|bank|insurance)/i.test(name)
          if (isInstitution) totalInst += pctNum

          holders.push({ name, shares, percentage, type: isInstitution ? 'Institution' : 'Individual' })
        }

        if (holders.length > 0) {
          shareholders = {
            topShareholders: holders,
            institutionalPct: `${totalInst.toFixed(1)}%`,
            retailPct: `${(totalPct - totalInst).toFixed(1)}%`,
          }
        }
        break
      }
    } catch {
      // shareholder extraction is best-effort
    }

    // Table 2: CAGR data (EPS/Revenue growth rates)
    let cagr: { eps3y: string; eps5y: string; rev3y: string; rev5y: string } | null = null
    if (tables.length > 2) {
      try {
        const cagrText = (await tables[2].textContent({ timeout: 2000 }))?.trim() || ''
        // Pattern: "CAGR 3Y 9.6% TTM 10.2% 5Y -0.5% TTM 23.3%"
        // First row is EPS CAGR, second seems to be Revenue
        const nums = cagrText.match(/([-\d.]+)%/g)?.map(s => s) || []
        if (nums.length >= 4) {
          cagr = { eps3y: nums[0], eps5y: nums[2], rev3y: nums[1], rev5y: nums[3] }
        }
      } catch { /* best effort */ }
    }

    // Table 6: Dividend history (Announced, FY, Subject, EX Date, Payment Date, Amount, Indicator)
    let dividendHistory: DividendHistory | null = null
    if (tables.length > 6) {
      try {
        const divRows = await tables[6].locator('tr').all()
        const records: { date: string; amount: number }[] = []
        for (const row of divRows.slice(1)) {
          const cells = await row.locator('td').all()
          if (cells.length < 6) continue
          const txt = async (i: number) => (await cells[i].textContent({ timeout: 1000 }))?.trim() || ''
          const exDate = await txt(3) // EX Date column
          const amountStr = await txt(5) // Amount column
          const amount = parseFloat(amountStr) || 0
          if (amount > 0 && exDate) {
            records.push({ date: exDate, amount })
          }
        }

        if (records.length > 0) {
          // Calculate consecutive years
          const years = new Set(records.map(r => {
            const d = new Date(r.date)
            return isNaN(d.getTime()) ? 0 : d.getFullYear()
          }).filter(y => y > 0))
          let consecutive = 0
          const currentYear = new Date().getFullYear()
          for (let y = currentYear; y >= currentYear - 10; y--) {
            if (years.has(y) || years.has(y - 1)) consecutive++
            else break
          }

          // DPS growth
          const yearlyDPS: Record<number, number> = {}
          for (const r of records) {
            const y = new Date(r.date).getFullYear()
            if (y > 0) yearlyDPS[y] = (yearlyDPS[y] || 0) + r.amount
          }
          const sortedYears = Object.keys(yearlyDPS).map(Number).sort()
          let growthRate = 'N/A'
          if (sortedYears.length >= 2) {
            const first = yearlyDPS[sortedYears[0]]
            const last = yearlyDPS[sortedYears[sortedYears.length - 1]]
            if (first > 0) {
              const g = (Math.pow(last / first, 1 / (sortedYears.length - 1)) - 1) * 100
              growthRate = `${g >= 0 ? '+' : ''}${g.toFixed(1)}%`
            }
          }

          dividendHistory = {
            records: records.slice(0, 20).map(r => ({ date: r.date, amount: r.amount })),
            yearsConsecutive: consecutive,
            growthRate,
            payoutRatio: 'N/A', // not available from this table
          }
        }
      } catch { /* best effort */ }
    }

    // Table 8: Warrants (Name, Price, Change, Volume, Gearing, Premium, Premium%, Maturity)
    const warrants: WarrantInfo[] = []
    if (tables.length > 8) {
      try {
        const wRows = await tables[8].locator('tr').all()
        for (const row of wRows.slice(1)) {
          if (warrants.length >= 5) break
          const cells = await row.locator('td').all()
          if (cells.length < 8) continue
          const txt = async (i: number) => (await cells[i].textContent({ timeout: 1000 }))?.trim() || ''
          const name = await txt(0)
          if (!name) continue
          const premium = await txt(6) // Premium % column
          const maturity = await txt(7) // Maturity column
          const price = parseFloat(await txt(1)) || 0
          // Exercise price = mother share price - warrant price + premium (approximate)
          warrants.push({
            ticker: name,
            exercisePrice: price,
            expiryDate: maturity,
            premium: premium || 'N/A',
            ratio: '1:1', // default, not always shown
          })
        }
      } catch { /* best effort */ }
    }

    return { high, low, open, volume: vol || 0, technicals, quarterlyResults, annualResults, insiderTrades, news, shareholders, dividendHistory, warrants, cagr }
  } catch (error) {
    console.error('klsescreener detail page scrape failed:', error)
    return defaults
  } finally {
    await page.close()
  }
}

/**
 * Full scrape: screener table + detail page combined.
 */
export async function scrapeKlse(ticker: string): Promise<Omit<TickerData, 'scrapedAt' | 'priceHistory' | 'sectorBenchmark' | 'macro' | 'forumPosts' | 'analystConsensus' | 'announcements' | 'peerComparison' | 'balanceSheet' | 'cashFlow' | 'shortSelling' | 'indexMembership' | 'commodities'> | null> {
  // Note: dividendHistory, warrants, cagr come from scrapeDetailPage
  const row = await scrapeScreenerRow(ticker)
  if (!row) return null

  // Scrape detail page for rich data
  const detail = row.detailPath
    ? await scrapeDetailPage(row.detailPath)
    : { high: 0, low: 0, open: 0, volume: 0, technicals: null, quarterlyResults: [], annualResults: [], insiderTrades: [], news: [], shareholders: null, dividendHistory: null, warrants: [], cagr: null }

  return {
    ticker: row.ticker,
    name: row.name,
    code: row.code,
    market: 'bursa',
    currency: 'MYR',
    shariah: row.shariah,
    category: row.category,
    price: row.price,
    change: row.change,
    changePercent: row.changePercent,
    high: detail.high || row.price,
    low: detail.low || row.price,
    open: detail.open || row.price,
    volume: detail.volume || row.volume,
    week52: row.week52,
    marketCap: row.marketCap,
    eps: row.eps,
    dps: row.dps,
    nta: row.nta,
    pe: row.pe,
    dy: row.dy,
    roe: row.roe,
    ptbv: row.ptbv,
    technicals: detail.technicals,
    quarterlyResults: detail.quarterlyResults,
    annualResults: detail.annualResults,
    insiderTrades: detail.insiderTrades,
    news: detail.news,
    shareholders: detail.shareholders,
    dividendHistory: detail.dividendHistory,
    warrants: detail.warrants,
    cagr: detail.cagr,
  }
}

/**
 * Scrape sector peers from the screener table for benchmarking.
 * Finds stocks in the same category and computes sector averages.
 */
export async function scrapeSectorBenchmark(category: string, excludeTicker: string): Promise<SectorBenchmark | null> {
  if (!category) return null
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      'https://www.klsescreener.com/v2/screener/quote_results',
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForSelector('table tbody tr', { timeout: 10000 })

    const peers: SectorBenchmark['peers'] = []
    const rows = await page.locator('table tbody tr').all()

    for (const row of rows) {
      if (peers.length >= 20) break
      const cells = await row.locator('td').all()
      if (cells.length < 16) continue

      const txt = async (i: number) => (await cells[i].textContent())?.trim() || ''
      const rowCategory = await txt(2)
      if (rowCategory.toUpperCase() !== category.toUpperCase()) continue

      const tickerRaw = (await cells[0].textContent())?.trim() || ''
      const ticker = tickerRaw.replace(/\[s\]/g, '').replace(/\s+/g, ' ').trim().toUpperCase()
      if (ticker === excludeTicker.toUpperCase()) continue

      const pe = parseFloat(await txt(11)) || 0
      const dy = parseFloat(await txt(12)) || 0
      const roe = parseFloat(await txt(13)) || 0
      const marketCap = parseFloat((await txt(15)).replace(/,/g, '')) || 0

      if (pe > 0) peers.push({ ticker, pe, dy, roe, marketCap })
    }

    if (peers.length === 0) return null

    const avg = (arr: number[]) => Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100

    return {
      sector: category,
      avgPE: avg(peers.map(p => p.pe)),
      avgDY: avg(peers.map(p => p.dy)),
      avgROE: avg(peers.map(p => p.roe)),
      avgMarketCap: avg(peers.map(p => p.marketCap)),
      peerCount: peers.length,
      peers: peers.slice(0, 10), // top 10 peers for reference
    }
  } catch (error) {
    console.error('klsescreener sector benchmark failed:', error)
    return null
  } finally {
    await page.close()
  }
}

/**
 * Search for warrants related to a stock ticker.
 * Warrants on KLSE follow the pattern: TICKER-WA, TICKER-WB, etc.
 */
export async function scrapeWarrants(ticker: string, currentPrice: number): Promise<WarrantInfo[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()
  const warrants: WarrantInfo[] = []

  try {
    await page.goto(
      `https://www.klsescreener.com/v2/screener/quote_results?list=${encodeURIComponent(ticker)}-W`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForSelector('table tbody tr', { timeout: 5000 }).catch(() => null)

    const rows = await page.locator('table tbody tr').all()
    for (const row of rows) {
      if (warrants.length >= 5) break
      const cells = await row.locator('td').all()
      if (cells.length < 6) continue

      const txt = async (i: number) => (await cells[i].textContent())?.trim() || ''
      const wTicker = (await txt(0)).replace(/\[s\]/g, '').replace(/\s+/g, ' ').trim()
      if (!wTicker.toUpperCase().startsWith(ticker.toUpperCase() + '-W')) continue

      const wPrice = parseFloat(await txt(3)) || 0
      // Try to get exercise price and expiry from detail page
      const link = await row.locator('a').first().getAttribute('href') || ''

      let exercisePrice = 0, expiryDate = '', ratio = '1:1'
      if (link) {
        const wPage = await browser.newPage()
        try {
          await wPage.goto(`https://www.klsescreener.com${link}`, { waitUntil: 'domcontentloaded', timeout: 10000 })
          await wPage.waitForTimeout(1000)
          const bodyText = (await wPage.textContent('body'))?.trim() || ''

          const exMatch = bodyText.match(/exercise\s*(?:price)?[:\s]*(?:RM\s*)?([\d.]+)/i)
          if (exMatch) exercisePrice = parseFloat(exMatch[1]) || 0

          const expMatch = bodyText.match(/expiry[:\s]*([\d]{1,2}[\s/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[\s/][\d]{2,4})/i)
          if (expMatch) expiryDate = expMatch[1]

          const ratioMatch = bodyText.match(/ratio[:\s]*([\d]+\s*:\s*[\d]+)/i)
          if (ratioMatch) ratio = ratioMatch[1].replace(/\s/g, '')
        } catch {
          // partial extraction is fine
        } finally {
          await wPage.close()
        }
      }

      const premium = exercisePrice > 0 && currentPrice > 0
        ? `${(((wPrice + exercisePrice - currentPrice) / currentPrice) * 100).toFixed(1)}%`
        : 'N/A'

      warrants.push({ ticker: wTicker, exercisePrice, expiryDate, premium, ratio })
    }

    return warrants
  } catch {
    return []
  } finally {
    await page.close()
  }
}

/**
 * Detailed peer comparison — full metrics for top 5 stocks in the same sector.
 */
export async function scrapePeerComparison(category: string, excludeTicker: string): Promise<PeerComparison[]> {
  if (!category) return []
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      'https://www.klsescreener.com/v2/screener/quote_results',
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForSelector('table tbody tr', { timeout: 10000 })

    const peers: PeerComparison[] = []
    const rows = await page.locator('table tbody tr').all()

    for (const row of rows) {
      if (peers.length >= 5) break
      const cells = await row.locator('td').all()
      if (cells.length < 16) continue

      const txt = async (i: number) => (await cells[i].textContent())?.trim() || ''
      const rowCategory = await txt(2)
      if (rowCategory.toUpperCase() !== category.toUpperCase()) continue

      const tickerRaw = (await cells[0].textContent())?.trim() || ''
      const ticker = tickerRaw.replace(/\[s\]/g, '').replace(/\s+/g, ' ').trim().toUpperCase()
      if (ticker === excludeTicker.toUpperCase()) continue

      peers.push({
        ticker,
        price: parseFloat(await txt(3)) || 0,
        pe: parseFloat(await txt(11)) || 0,
        dy: parseFloat(await txt(12)) || 0,
        roe: parseFloat(await txt(13)) || 0,
        eps: parseFloat(await txt(8)) || 0,
        marketCap: parseFloat((await txt(15)).replace(/,/g, '')) || 0,
        ptbv: parseFloat(await txt(14)) || 0,
        week52: await txt(6),
        changePercent: await txt(5),
      })
    }

    return peers
  } catch {
    return []
  } finally {
    await page.close()
  }
}

/**
 * Scrape KLCI index value and USD/MYR from KLSEScreener homepage.
 * BNM OPR is hardcoded (changes ~2x/year).
 */
export async function scrapeMacroData(): Promise<MacroData | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto('https://www.klsescreener.com/v2/', { waitUntil: 'domcontentloaded', timeout: 15000 })
    await page.waitForTimeout(1500)

    const bodyText = (await page.textContent('body'))?.trim() || ''

    // Extract KLCI value — typically displayed prominently
    let klci = 0, klciChange30d = 'N/A'
    const klciMatch = bodyText.match(/(?:FBMKLCI|FBM\s*KLCI|KLCI)[:\s]*([\d,.]+)/i)
    if (klciMatch) klci = parseFloat(klciMatch[1].replace(/,/g, '')) || 0

    // Try to find change percentage
    const klciChgMatch = bodyText.match(/(?:FBMKLCI|KLCI)[\s\S]*?([-+]?\d+\.?\d*)\s*%/i)
    if (klciChgMatch) klciChange30d = `${klciChgMatch[1]}%`

    // Extract USD/MYR — may be on the page
    let usdMyr = 0, usdMyrChange30d = 'N/A'
    const fxMatch = bodyText.match(/(?:USD\s*\/?\s*MYR|MYR)[:\s]*([\d.]+)/i)
    if (fxMatch) usdMyr = parseFloat(fxMatch[1]) || 0

    if (klci === 0) return null

    return { klci, klciChange30d, usdMyr, usdMyrChange30d, opr: 3.00 }
  } catch {
    return null
  } finally {
    await page.close()
  }
}

/**
 * Search for tickers from screener table.
 * Matches against ticker symbol, stock code, AND full company name (from URL slug).
 * e.g. searching "speedmart" will find "99SMART" because the slug is "99-speed-mart-retail-holdings-bhd"
 */
export async function searchKlse(query: string): Promise<{ ticker: string; name: string; code: string; market: 'bursa' }[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      'https://www.klsescreener.com/v2/screener/quote_results',
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForSelector('table tbody tr', { timeout: 10000 })

    const results: { ticker: string; name: string; code: string; score: number }[] = []
    const rows = await page.locator('table tbody tr').all()
    const q = query.toUpperCase()
    const qWords = q.split(/\s+/).filter(w => w.length > 0)

    for (const row of rows) {
      const cells = await row.locator('td').all()
      if (cells.length < 3) continue

      const tickerRaw = (await cells[0].textContent())?.trim() || ''
      const ticker = tickerRaw.replace(/\[s\]/g, '').replace(/\s+/g, ' ').trim()
      const code = (await cells[1].textContent())?.trim() || ''

      const link = await row.locator('a').first().getAttribute('href') || ''
      const nameSlug = link.split('/').pop() || ''
      const name = nameSlug.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()).trim()
      const nameUpper = name.toUpperCase()

      // Score-based matching: higher score = better match
      let score = 0

      // Exact ticker match
      if (ticker.toUpperCase() === q) score += 100
      // Ticker starts with query
      else if (ticker.toUpperCase().startsWith(q)) score += 80
      // Ticker contains query
      else if (ticker.toUpperCase().includes(q)) score += 60
      // Code matches
      if (code.includes(q)) score += 50

      // Company name matching — match each query word against the full name
      // e.g. "99 speedmart" matches "99 Speed Mart Retail Holdings Bhd"
      if (qWords.length > 0) {
        const matchedWords = qWords.filter(w => nameUpper.includes(w))
        if (matchedWords.length === qWords.length) score += 70  // all words match
        else if (matchedWords.length > 0) score += 30 * matchedWords.length  // partial word match
      }

      if (score > 0 && ticker && code) {
        results.push({ ticker, name, code, score })
      }
    }

    // Sort by score descending, return top 10
    return results
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map(({ ticker, name, code }) => ({ ticker, name, code, market: 'bursa' as const }))
  } catch (error) {
    console.error('klsescreener search failed:', error)
    return []
  } finally {
    await page.close()
  }
}
