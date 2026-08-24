import { getBrowser } from './browser'
import type { SearchResult, PeerComparison, InsiderTrade, AnalystConsensus, Technicals } from '@pojie/shared'

export interface FinvizStockData {
  ticker: string
  name: string
  price: number
  pe: number
  eps: number
  roe: number
  ptbv: number
  marketCap: string
  week52: string
  volume: number
  sector: string
  industry: string
  technicals: Technicals | null
  insiderTrades: InsiderTrade[]
  analystConsensus: AnalystConsensus | null
  change: number
  changePercent: string
  high: number
  low: number
  open: number
  dps: number
  nta: number
  dy: number
}

/**
 * Search for US stocks using Yahoo Finance search API (lightweight HTTP, no auth needed).
 */
export async function searchFinviz(query: string): Promise<SearchResult[]> {
  try {
    const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=10&newsCount=0&listsCount=0&enableFuzzyQuery=false&quotesQueryId=tss_match_phrase_query`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
    })
    if (!res.ok) return []

    const data = await res.json()
    const quotes = (data.quotes || []) as Array<{ symbol?: string; shortname?: string; longname?: string; quoteType?: string }>

    return quotes
      .filter(q => q.quoteType === 'EQUITY' && q.symbol && !q.symbol.includes('.'))
      .slice(0, 10)
      .map(q => ({
        ticker: q.symbol!,
        name: q.longname || q.shortname || q.symbol!,
        code: q.symbol!,
        market: 'us' as const,
      }))
  } catch (error) {
    console.error('Yahoo Finance search failed:', error)
    return []
  }
}

/**
 * Helper: parse Google Finance values like "1.28B", "369.76M", "12.76"
 */
function parseGVal(text: string): number {
  const cleaned = text.trim().replace(/,/g, '')
  const isNeg = cleaned.startsWith('-') || cleaned.startsWith('(')
  const match = cleaned.match(/([\d.]+)\s*([BMKT])?/i)
  if (!match) return 0
  let val = parseFloat(match[1]) || 0
  const suffix = (match[2] || '').toUpperCase()
  if (suffix === 'B') val *= 1000  // millions
  else if (suffix === 'T') val *= 1000000
  else if (suffix === 'K') val /= 1000
  return isNeg ? -val : val
}

/**
 * Scrape US stock data from Google Finance.
 * URL: https://www.google.com/finance/quote/TICKER:EXCHANGE
 * Google Finance is not Cloudflare-protected and works reliably.
 */
export async function scrapeFinviz(ticker: string): Promise<FinvizStockData | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    // Try NASDAQ first, then NYSE
    let found = false
    for (const exchange of ['NASDAQ', 'NYSE', 'NYSEARCA', 'NYSEAMERICAN', 'AMEX', 'BATS', 'OTCMKTS']) {
      await page.goto(
        `https://www.google.com/finance/quote/${ticker}:${exchange}`,
        { waitUntil: 'domcontentloaded', timeout: 15000 }
      )
      await page.waitForTimeout(2000)

      const title = await page.title()
      // Google Finance shows "Stock not found" or redirects if invalid
      if (!title.includes('Not Found') && !title.includes('Error')) {
        const bodyText = (await page.textContent('body'))?.trim() || ''
        if (bodyText.includes(ticker) || bodyText.includes('Previous close')) {
          found = true
          break
        }
      }
    }

    if (!found) return null

    // Scroll down to load financials section (Income Statement, Balance Sheet, etc.)
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, 800)
      await page.waitForTimeout(400)
    }
    await page.waitForTimeout(1000)

    const bodyText = (await page.textContent('body'))?.trim() || ''

    // --- Extract price ---
    // Google Finance shows the price prominently
    let price = 0, change = 0, changePercent = ''
    // Try to find price from the data attributes or prominent display
    const priceEl = page.locator('[data-last-price]')
    const priceAttr = await priceEl.first().getAttribute('data-last-price').catch(() => null)
    if (priceAttr) {
      price = parseFloat(priceAttr) || 0
    }

    // Fallback: extract from body text — first large number
    if (price === 0) {
      const priceMatch = bodyText.match(/\$\s*([\d,]+\.?\d*)/);
      if (priceMatch) price = parseFloat(priceMatch[1].replace(/,/g, '')) || 0
    }

    if (price === 0) {
      // Try another pattern — Google Finance shows price as a large number
      const bigNumMatch = bodyText.match(/([\d,]+\.\d{2})\s*(?:USD|\$)/)
      if (bigNumMatch) price = parseFloat(bigNumMatch[1].replace(/,/g, '')) || 0
    }

    // Change will be calculated from price - prevClose below

    // --- Extract key-value pairs via DOM ---
    // Use Playwright's text= matcher to find each stat label, then walk up to find the value.
    const kvData: Record<string, string> = {}
    const kvErrors: string[] = []
    const labels = ['Previous close', 'Day range', 'Year range', 'Market cap', 'Avg Volume', 'P/E ratio', 'Dividend yield']
    for (const label of labels) {
      try {
        const labelLocator = page.getByText(label, { exact: true }).first()
        const count = await labelLocator.count()
        if (!count) { kvErrors.push(`${label}: not found`); continue }
        // Walk up parents until we find one whose text contains BOTH the label AND a numeric value other than the label itself.
        for (let depth = 1; depth <= 4; depth++) {
          const parent = labelLocator.locator('xpath=' + Array(depth).fill('..').join('/'))
          const rowText = (await parent.textContent({ timeout: 500 }).catch(() => null))?.trim() || ''
          if (!rowText) continue
          // Strip the label text and any trailing description; the residual should contain the value.
          const after = rowText.split(label).slice(1).join(label)
          // Range patterns: "$X.XX - $Y.YY"
          if (label === 'Day range' || label === 'Year range') {
            const rm = after.match(/\$?([\d,.]+)\s*[-–]\s*\$?([\d,.]+)/)
            if (rm) {
              kvData[label.toLowerCase()] = `${rm[1]} - ${rm[2]}`
              break
            }
            continue
          }
          // Single-value: the LAST numeric token (skips digits inside descriptive text)
          const tokens = [...after.matchAll(/(\$?[\d,]+\.\d+\s*[TBMK]?\s*(?:%|USD)?|\d+\.\d+\s*%|[\d,]+\.\d+[TBMK]\s*USD)/g)]
            .map(m => m[1].trim())
          if (tokens.length > 0) {
            kvData[label.toLowerCase()] = tokens[tokens.length - 1]
            break
          }
        }
      } catch (e) {
        kvErrors.push(`${label}: ${e instanceof Error ? e.message : 'error'}`)
        continue
      }
    }
    console.log(`[Google Finance US KV] ${ticker}:`, Object.keys(kvData).length, 'rows ->', JSON.stringify(kvData))
    if (kvErrors.length > 0) console.log(`[Google Finance US KV] ${ticker} errors:`, kvErrors.join(' | '))

    // Google Finance structure: "LabelDescriptionVALUENextLabel..."
    // The value is the last number-like token before the next known label.
    // Structure: "Previous closeThe last closing price$178.10Day range..."
    // So the value sits between the description and the next section label.
    const extractValue = (label: string): string => {
      const idx = bodyText.indexOf(label)
      if (idx === -1) return ''
      const after = bodyText.substring(idx + label.length, idx + label.length + 400)
      // Find all number-like tokens including $, suffixes like T/B/M/K/%
      const numbers = [...after.matchAll(/\$?([\d,]+\.?\d*)\s*([TBMK%]?)\s*(?:USD)?/g)]
      // Return the last number before the next known section label
      const nextLabels = ['Day range', 'Year range', 'Market cap', 'P/E ratio', 'Dividend yield', 'Avg Volume', 'Primary exchange', 'CEO', 'Founded', 'Employees', 'Headquarters', 'About', 'Financials']
      let boundary = after.length
      for (const nl of nextLabels) {
        const nlIdx = after.indexOf(nl)
        if (nlIdx > 0 && nlIdx < boundary) boundary = nlIdx
      }
      const region = after.substring(0, boundary)
      const regionNums = [...region.matchAll(/\$?([\d,]+\.?\d*)\s*([TBMK%]?)\s*(?:USD)?/g)]
      // Take the last number in the region (it's the actual value, not part of description)
      const last = regionNums.length > 0 ? regionNums[regionNums.length - 1] : null
      if (!last) return ''
      return last[1].replace(/,/g, '') + (last[2] || '')
    }

    // Pull values from kvData (DOM-based, reliable), falling back to regex on bodyText.
    const kv = (key: string): string => {
      const k = key.toLowerCase()
      // Exact match first, then substring match
      if (kvData[k]) return kvData[k]
      const found = Object.keys(kvData).find(x => x.includes(k))
      return found ? kvData[found] : ''
    }

    // Previous close: "Previous closeThe last closing price$178.10Day range..."
    const prevCloseRaw = kv('previous close')
    const prevCloseMatch = prevCloseRaw.match(/([\d,.]+)/) ?? bodyText.match(/Previous close[^$]*?\$([\d,.]+)/)
    const prevClose = prevCloseMatch ? parseFloat(prevCloseMatch[1].replace(/,/g, '')) : 0
    if (price === 0 && prevClose > 0) price = prevClose

    // Use ONLY DOM-based extraction. Text-regex is too unreliable (returns corrupt values).
    const marketCapRaw = kv('market cap')
    const peRaw = kv('p/e ratio')
    const dyRaw = kv('dividend yield')
    const avgVolRaw = kv('avg volume')

    // Day range: "$180.30 - $185.26" — try kvData first
    const dayRangeKv = kv('day range')
    const dayRangeMatch = dayRangeKv.match(/\$?([\d,.]+)\s*[-–]\s*\$?([\d,.]+)/)
      ?? bodyText.match(/Day range[^$]*?\$([\d,.]+)\s*[-–]\s*\$([\d,.]+)/)
    // Year range: "$95.04 - $212.19"
    const yrRangeKv = kv('year range')
    const yrRangeMatch = yrRangeKv.match(/\$?([\d,.]+)\s*[-–]\s*\$?([\d,.]+)/)
      ?? bodyText.match(/Year range[^$]*?\$([\d,.]+)\s*[-–]\s*\$([\d,.]+)/)

    const high52Raw = yrRangeMatch ? yrRangeMatch[2] : ''
    const low52Raw = yrRangeMatch ? yrRangeMatch[1] : ''
    const highRaw = dayRangeMatch ? dayRangeMatch[2] : ''
    const lowRaw = dayRangeMatch ? dayRangeMatch[1] : ''
    const openRaw = '' // Not shown on Google Finance — use prevClose as proxy

    const pe = parseFloat(peRaw.replace(/[,%]/g, '')) || 0
    // EPS not directly shown — derive from price/PE
    const eps = pe > 0 ? Math.round((price / pe) * 100) / 100 : 0
    const dy = parseFloat(dyRaw.replace(/%/g, '')) || 0
    const avgVolume3m = parseGVal(avgVolRaw)
    const volume = avgVolume3m  // Use avg volume as proxy (current day volume not separately shown)

    const w52High = parseFloat(high52Raw.replace(/,/g, '')) || 0
    const w52Low = parseFloat(low52Raw.replace(/,/g, '')) || 0
    const week52 = w52Low && w52High ? `${w52Low.toFixed(2)} - ${w52High.toFixed(2)}` : ''

    const openPrice = parseFloat(openRaw.replace(/,/g, '')) || price
    const highPrice = parseFloat(highRaw.replace(/,/g, '')) || price
    const lowPrice = parseFloat(lowRaw.replace(/,/g, '')) || price

    if (prevClose > 0 && price > 0) {
      change = Math.round((price - prevClose) * 100) / 100
      const pct = ((price - prevClose) / prevClose * 100).toFixed(2)
      changePercent = `${parseFloat(pct) >= 0 ? '+' : ''}${pct}%`
    }

    // Extract company name from page title — "NVDA $183.94 (▲1.02%) NVIDIA Corp | Google Finance"
    let companyName = ''
    const pageTitle = await page.title()
    const titleNameMatch = pageTitle.match(/[%)] (.+?)\s*\|/)
    if (titleNameMatch) companyName = titleNameMatch[1].trim()
    // Fallback: try the About section
    if (!companyName) {
      const aboutNameMatch = bodyText.match(/About\s*([A-Z][a-zA-Z &.,']+?)(?:\s+is\s+|\s+was\s+|\s+provides\s+)/i)
      if (aboutNameMatch) companyName = aboutNameMatch[1].trim()
    }

    // Try to get sector/industry from the "About" section
    let sector = '', industry = ''
    const aboutText = bodyText.match(/About[\s\S]*?(?:Sector|Industry)/i)
    if (aboutText) {
      const sectorMatch = bodyText.match(/Sector\s*([A-Za-z &]+?)(?:\s*Industry|\s*CEO|\s*Headquarters)/i)
      if (sectorMatch) sector = sectorMatch[1].trim()
      const industryMatch = bodyText.match(/Industry\s*([A-Za-z &]+?)(?:\s*CEO|\s*Headquarters|\s*Founded)/i)
      if (industryMatch) industry = industryMatch[1].trim()
    }

    // Try to extract ROE and book value from financials section
    // Google Finance shows "Return on equity" in the Key metrics or Financial Highlights section
    let roe = 0, nta = 0
    const roeMatch = bodyText.match(/Return on equity[^%\d]*?([\d.]+)%/i)
    if (roeMatch) roe = parseFloat(roeMatch[1]) || 0
    // Book value / shareholders equity — try to find from balance sheet
    const equityMatch = bodyText.match(/Total (?:shareholders'? )?equity[^$\d]*?\$?([\d,.]+[BMK]?)/i)
    if (equityMatch) {
      const equity = parseGVal(equityMatch[1])
      // NTA = equity / shares outstanding (approximate from marketCap / price)
      const sharesOut = price > 0 ? (parseGVal(marketCapRaw) / price) : 0
      nta = sharesOut > 0 ? Math.round((equity / sharesOut) * 100) / 100 : 0
    }

    const technicals: Technicals = {
      rsi14: 0,
      rsiSignal: 'N/A',
      stochastic14: 0,
      stochasticSignal: '-',
      stochasticRsi14: 0,
      stochasticRsiSignal: '-',
      avgVolume3m,
      relativeVolume: avgVolume3m > 0 && volume > 0 ? Math.round((volume / avgVolume3m) * 100) / 100 : 0,
    }

    console.log(`[Google Finance US] ${ticker}: price=${price} prevClose=${prevClose} change=${change} pe=${pe} eps=${eps} mcap=${marketCapRaw} vol=${volume} sector=${sector}`)

    return {
      ticker: ticker.toUpperCase(),
      name: companyName || ticker.toUpperCase(),
      price,
      pe,
      eps,
      roe,
      ptbv: nta > 0 ? Math.round((price / nta) * 100) / 100 : 0,
      marketCap: marketCapRaw,
      week52,
      volume,
      sector,
      industry,
      technicals,
      insiderTrades: [],
      analystConsensus: null,
      change,
      changePercent: changePercent || '+0.00%',
      high: highPrice,
      low: lowPrice,
      open: openPrice,
      dps: 0,
      nta,
      dy,
    }
  } catch (error) {
    console.error(`Google Finance US scrape failed for ${ticker}:`, error)
    return null
  } finally {
    await page.close()
  }
}

/**
 * Scrape real Finviz.com snapshot table for US fundamentals.
 * URL: https://finviz.com/quote.ashx?t=TICKER
 * Returns market cap (millions), P/E, EPS, DY, DPS, ROE, P/B, volume, beta, RSI, etc.
 */
export interface FinvizSnapshot {
  marketCap: number  // in millions
  pe: number
  eps: number
  dy: number  // percent
  dps: number
  roe: number  // percent
  ptbv: number
  bookValue: number
  volume: number
  avgVolume: number
  rsi14: number
  beta: number
  high52: number
  low52: number
  high: number
  low: number
  open: number
  prevClose: number
  price: number
  change: number
  changePercent: string
  sector: string
  industry: string
  name: string
  insiderOwn: number
  instOwn: number
}

function fParseNum(raw: string): number {
  if (!raw || raw === '-') return 0
  const cleaned = raw.replace(/[,$%]/g, '').trim()
  const m = cleaned.match(/(-?[\d.]+)\s*([BMTK])?/i)
  if (!m) return 0
  let n = parseFloat(m[1]) || 0
  const suf = (m[2] || '').toUpperCase()
  if (suf === 'B') n *= 1_000_000_000
  else if (suf === 'M') n *= 1_000_000
  else if (suf === 'K') n *= 1_000
  else if (suf === 'T') n *= 1_000_000_000_000
  return n
}

/**
 * Scrape stockanalysis.com — fast HTTP fetch, no bot protection, clean HTML tables.
 * Returns the same shape as FinvizSnapshot for drop-in replacement.
 */
export async function scrapeStockAnalysis(ticker: string): Promise<FinvizSnapshot | null> {
  const t = ticker.toLowerCase()
  console.log(`[StockAnalysis] Starting scrape for ${ticker}`)
  try {
    const res = await fetch(`https://stockanalysis.com/stocks/${t}/`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' },
      signal: AbortSignal.timeout(10000),
    })
    console.log(`[StockAnalysis] HTTP ${res.status} for ${ticker}`)
    if (!res.ok) return null
    const html = await res.text()

    // Extract all <td>...</td> cells; strip HTML comments and nested tags from each.
    const rawCells = [...html.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1])
    const clean = (s: string) =>
      s.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
    const cells = rawCells.map(clean)
    const stats: Record<string, string> = {}
    for (let i = 0; i + 1 < cells.length; i += 2) {
      const label = cells[i]
      const value = cells[i + 1]
      if (label && value && label.length < 50) stats[label] = value
    }
    console.log(`[StockAnalysis] ${ticker}: ${Object.keys(stats).length} stats`)
    if (Object.keys(stats).length === 0) return null

    // Helpers to look up by label fragment
    const get = (frag: string): string => {
      const k = Object.keys(stats).find(x => x.toLowerCase().includes(frag.toLowerCase()))
      return k ? stats[k] : ''
    }

    // Parse a value that may have a suffix like "3.19T", "305.45B", "30,436,186"
    const num = (s: string): number => {
      if (!s) return 0
      const cleaned = s.replace(/[$,]/g, '').trim()
      const m = cleaned.match(/(-?[\d.]+)\s*([BMTK])?/i)
      if (!m) return 0
      let n = parseFloat(m[1]) || 0
      const suf = (m[2] || '').toUpperCase()
      if (suf === 'B') n *= 1_000_000_000
      else if (suf === 'M') n *= 1_000_000
      else if (suf === 'K') n *= 1_000
      else if (suf === 'T') n *= 1_000_000_000_000
      return n
    }

    // "$3.64 (0.85%)" -> dps=3.64, dy=0.85
    const dividendStr = get('Dividend')
    const dps = parseFloat(dividendStr.replace(/[$,]/g, '').match(/[\d.]+/)?.[0] || '0') || 0
    const dy = parseFloat(dividendStr.match(/\(([\d.]+)%\)/)?.[1] || '0') || 0

    // Range like "421.90 - 429.92"
    const parseRange = (s: string): [number, number] => {
      const m = s.match(/([\d,.]+)\s*-\s*([\d,.]+)/)
      return m ? [parseFloat(m[1].replace(/,/g, '')), parseFloat(m[2].replace(/,/g, ''))] : [0, 0]
    }
    const [low, high] = parseRange(get("Day's Range"))
    const [low52, high52] = parseRange(get('52-Week Range'))

    // Title-based name + sector come from the page header (or fallback to ticker)
    const nameMatch = html.match(/<h1[^>]*>([^<]+?)\s*\(([A-Z.]+)\)\s*<\/h1>/)
                  ?? html.match(/<title>([^<]+?)\s*\([A-Z.]+\)/)
    const name = nameMatch ? nameMatch[1].trim() : ticker.toUpperCase()
    const sectorMatch = html.match(/Sector[^<]*<[^>]*>[^<]*<a[^>]*>([^<]+)<\/a>/)
                    ?? html.match(/"sector":"([^"]+)"/)
    const sector = sectorMatch ? sectorMatch[1].trim() : ''
    const industryMatch = html.match(/Industry[^<]*<[^>]*>[^<]*<a[^>]*>([^<]+)<\/a>/)
                      ?? html.match(/"industry":"([^"]+)"/)
    const industry = industryMatch ? industryMatch[1].trim() : ''

    const price = parseFloat(get('Previous Close').replace(/,/g, '')) || 0
    const prevClose = price
    const pe = parseFloat(get('PE Ratio')) || 0
    const eps = num(get('EPS').split(' ')[0])
    const marketCapDollars = num(get('Market Cap').split(' ')[0])
    const volume = num(get('Volume').split(' ')[0])
    const beta = parseFloat(get('Beta')) || 0
    const open = parseFloat(get('Open').replace(/,/g, '')) || 0

    // ROE/Book are on the /statistics/ page; fetch separately.
    let roe = 0, bookValue = 0, ptbv = 0
    try {
      const statsRes = await fetch(`https://stockanalysis.com/stocks/${t}/statistics/`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' },
        signal: AbortSignal.timeout(10000),
      })
      if (statsRes.ok) {
        const sHtml = await statsRes.text()
        const sCells = [...sHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => clean(m[1]))
        const sStats: Record<string, string> = {}
        for (let i = 0; i + 1 < sCells.length; i += 2) {
          if (sCells[i] && sCells[i + 1] && sCells[i].length < 60) sStats[sCells[i]] = sCells[i + 1]
        }
        const sGet = (frag: string): string => {
          const k = Object.keys(sStats).find(x => x.toLowerCase().includes(frag.toLowerCase()))
          return k ? sStats[k] : ''
        }
        roe = parseFloat((sGet('Return on Equity') || sGet('ROE')).replace(/%/g, '')) || 0
        bookValue = parseFloat(sGet('Book Value Per Share').replace(/[$,]/g, '')) || 0
        ptbv = parseFloat(sGet('PB Ratio') || sGet('Price to Book')) || 0
        console.log(`[StockAnalysis] ${ticker} stats: roe=${roe}% book=${bookValue} pb=${ptbv}`)
      }
    } catch (e) {
      console.error(`[StockAnalysis] stats page failed:`, e instanceof Error ? e.message : e)
    }

    return {
      marketCap: marketCapDollars / 1_000_000,  // millions
      pe,
      eps,
      dy,
      dps,
      roe,
      ptbv,
      bookValue,
      volume,
      avgVolume: volume,  // not separately given on overview
      rsi14: 0,  // not on overview
      beta,
      high52,
      low52,
      high,
      low,
      open,
      prevClose,
      price,
      change: 0,
      changePercent: '',
      sector,
      industry,
      name,
      insiderOwn: 0,
      instOwn: 0,
    }
  } catch (error) {
    console.error(`[StockAnalysis] failed for ${ticker}:`, error instanceof Error ? error.message : error)
    return null
  }
}

export async function scrapeFinvizCom(ticker: string): Promise<FinvizSnapshot | null> {
  console.log(`[Finviz.com] Starting scrape for ${ticker}`)
  const browser = await getBrowser()
  const page = await browser.newPage({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  })
  try {
    const url = `https://finviz.com/quote.ashx?t=${ticker.toUpperCase()}`
    console.log(`[Finviz.com] GET ${url}`)
    const response = await page.goto(url, {
      waitUntil: 'networkidle',
      timeout: 20000,
    })
    console.log(`[Finviz.com] Response status: ${response?.status()} url: ${response?.url()}`)
    // Wait for the snapshot table to actually render
    const tableFound = await page.waitForSelector('td.snapshot-td2-cp', { timeout: 10000 })
      .then(() => true)
      .catch((err) => { console.error(`[Finviz.com] waitForSelector failed: ${err.message}`); return false })
    console.log(`[Finviz.com] Snapshot table selector found: ${tableFound}`)
    await page.waitForTimeout(500)

    // Extract stats directly via DOM (more robust than HTML regex)
    const stats: Record<string, string> = await page.evaluate(() => {
      const result: Record<string, string> = {}
      // Try the standard class selector first
      let cells = Array.from(document.querySelectorAll('td.snapshot-td2-cp, td.snapshot-td2'))
      // Fallback: look for cells matching the pattern (label-cell followed by value-cell)
      if (cells.length === 0) {
        // Try any table with two-column rows where one column has bold label text
        cells = Array.from(document.querySelectorAll('table.snapshot-table2 td, table.js-snapshot-table td'))
      }
      for (let i = 0; i < cells.length - 1; i++) {
        const c = cells[i] as HTMLElement
        const next = cells[i + 1] as HTMLElement
        if (c.classList.contains('snapshot-td2-cp') && next.classList.contains('snapshot-td2')) {
          const label = (c.textContent || '').trim()
          const value = (next.textContent || '').trim()
          if (label) result[label] = value
        }
      }
      // Final fallback: scan all table cells, treat alternating cells as label/value
      if (Object.keys(result).length === 0) {
        const allRows = Array.from(document.querySelectorAll('table tr'))
        for (const row of allRows) {
          const tds = Array.from(row.querySelectorAll('td'))
          // Finviz row pattern: label, value, label, value, ...
          for (let i = 0; i + 1 < tds.length; i += 2) {
            const label = (tds[i].textContent || '').trim()
            const value = (tds[i + 1].textContent || '').trim()
            // Only accept rows that look like a stat: label is a known finance term
            if (label && /^(Index|Market Cap|Income|Sales|Book\/sh|Cash\/sh|Dividend|P\/E|Forward P\/E|PEG|P\/S|P\/B|P\/C|P\/FCF|EPS|EPS \(ttm\)|Quick Ratio|Current Ratio|Debt\/Eq|LT Debt\/Eq|SMA20|SMA50|SMA200|RSI \(14\)|Volatility|Beta|ATR|Sales Q\/Q|EPS Q\/Q|EPS Y\/Y|EPS this Y|EPS next Y|EPS next 5Y|EPS past 5Y|Sales past 5Y|ROA|ROE|ROI|Gross Margin|Oper. Margin|Profit Margin|Payout|Insider Own|Insider Trans|Inst Own|Inst Trans|Short Float|Short Ratio|Target Price|52W Range|52W High|52W Low|Avg Volume|Rel Volume|Perf Week|Perf Month|Perf Quarter|Perf Half Y|Perf Year|Perf YTD|Volume|Price|Change|Prev Close|Open|Range|Shs Outstand|Shs Float|Recom|Earnings|Optionable|Shortable|Employees)$/i.test(label)) {
              result[label] = value
            }
          }
        }
      }
      return result
    })
    console.log(`[Finviz.com DOM] ${ticker}: ${Object.keys(stats).length} stats`)
    if (Object.keys(stats).length === 0) {
      const title = await page.title()
      const bodyPreview = (await page.textContent('body').catch(() => ''))?.substring(0, 200) || ''
      console.error(`[Finviz.com] No stats. Title="${title}" body="${bodyPreview}"`)
      return null
    }

    const html = await page.content()

    // Company name and sector from the header
    const nameMatch = html.match(/<h2[^>]*class="[^"]*quote_header[^"]*"[^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>/)
                  ?? html.match(/<h1[^>]*>([^<]+)<\/h1>/)
    const name = nameMatch ? nameMatch[1].trim() : ticker.toUpperCase()
    const sectorMatch = html.match(/screener\.ashx\?v=111&f=sec_[^"]*"[^>]*>([^<]+)</)
    const industryMatch = html.match(/screener\.ashx\?v=111&f=ind_[^"]*"[^>]*>([^<]+)</)
    const sector = sectorMatch ? sectorMatch[1].trim() : ''
    const industry = industryMatch ? industryMatch[1].trim() : ''

    // Day range / 52w range / volume parsing
    const range = (key: string): [number, number] => {
      const v = stats[key] || ''
      const m = v.match(/([\d.]+)\s*-\s*([\d.]+)/)
      return m ? [parseFloat(m[1]), parseFloat(m[2])] : [0, 0]
    }
    const [low52, high52] = range('52W Range')
    const [low, high] = range('Range')

    const price = fParseNum(stats['Price'] || '')
    const prevClose = fParseNum(stats['Prev Close'] || '')
    const change = price && prevClose ? Math.round((price - prevClose) * 100) / 100 : 0
    const changePctRaw = (stats['Change'] || '').replace(/[+%\s]/g, '')
    const changePct = parseFloat(changePctRaw) || 0
    const changePercent = `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%`

    const marketCapDollars = fParseNum(stats['Market Cap'] || '')
    return {
      marketCap: marketCapDollars / 1_000_000,  // millions
      pe: fParseNum(stats['P/E'] || ''),
      eps: fParseNum(stats['EPS (ttm)'] || ''),
      dy: fParseNum((stats['Dividend Est.'] || stats['Dividend TTM'] || stats['Dividend Yield'] || '').replace(/.*?\(([^)]+)\).*/, '$1')) ||
          fParseNum(stats['Dividend %'] || ''),
      dps: fParseNum((stats['Dividend Est.'] || stats['Dividend TTM'] || stats['Dividend'] || '').split('(')[0]),
      roe: fParseNum(stats['ROE'] || ''),
      ptbv: fParseNum(stats['P/B'] || ''),
      bookValue: fParseNum(stats['Book/sh'] || ''),
      volume: fParseNum(stats['Volume'] || ''),
      avgVolume: fParseNum(stats['Avg Volume'] || ''),
      rsi14: fParseNum(stats['RSI (14)'] || ''),
      beta: fParseNum(stats['Beta'] || ''),
      high52,
      low52,
      high,
      low,
      open: fParseNum(stats['Open'] || ''),
      prevClose,
      price,
      change,
      changePercent,
      sector,
      industry,
      name,
      insiderOwn: fParseNum(stats['Insider Own'] || ''),
      instOwn: fParseNum(stats['Inst Own'] || ''),
    }
  } catch (error) {
    console.error(`[Finviz.com] failed for ${ticker}:`, error instanceof Error ? error.message : error)
    return null
  } finally {
    await page.close().catch(() => {})
  }
}

/**
 * Peer comparison — not available without Finviz.
 * Returns empty for now.
 */
export async function scrapeFinvizPeers(
  sector: string,
  industry: string,
  excludeTicker: string
): Promise<PeerComparison[]> {
  return []
}
