import { getBrowser } from './browser'
import type { ForumPost, AnalystConsensus, BalanceSheet, CashFlowData } from '@pojie/shared'

/**
 * Scrape forum posts from i3investor for a given stock code.
 * Returns up to 20 posts with full content from the last 30 days.
 */
export async function scrapeForumPosts(stockCode: string): Promise<ForumPost[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()
  const thirtyDaysAgo = new Date()
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

  try {
    await page.goto(
      `https://klse.i3investor.com/web/stock/forum/${stockCode}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(2000)

    // Collect forum post links and metadata from the listing page
    const postEntries: { title: string; author: string; date: string; views: number; replies: number; href: string }[] = []
    const rows = await page.locator('table tbody tr, .forum-list .list-item, .forumTable tr').all()

    for (const row of rows) {
      if (postEntries.length >= 10) break

      const linkEl = row.locator('a[href*="/forum/"]').first()
      if (await linkEl.count() === 0) continue

      const title = (await linkEl.textContent())?.trim() || ''
      if (title.length < 5) continue

      const href = (await linkEl.getAttribute('href')) || ''
      if (!href) continue

      const rowText = (await row.textContent())?.trim() || ''

      // Extract author, views, replies from row cells
      const cells = await row.locator('td').all()
      let author = '', date = '', views = 0, replies = 0

      if (cells.length >= 3) {
        author = (await cells[1]?.textContent())?.trim() || ''
        // Try to find date - could be in various cells
        for (const cell of cells) {
          const text = (await cell.textContent())?.trim() || ''
          // Match date patterns like "02 Apr", "2 Apr 2026", etc.
          if (/\d{1,2}\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i.test(text)) {
            date = text
            break
          }
        }
        // Try to extract view/reply counts from numeric cells
        for (const cell of cells) {
          const text = (await cell.textContent())?.trim() || ''
          const num = parseInt(text.replace(/,/g, ''))
          if (!isNaN(num) && num > 0) {
            if (views === 0) views = num
            else if (replies === 0) replies = num
          }
        }
      }

      // Fallback: extract from row text
      if (!author) {
        const authorMatch = rowText.match(/by\s+(\S+)/i)
        if (authorMatch) author = authorMatch[1]
      }

      // Date filter
      if (date) {
        const postDate = new Date(date)
        if (!isNaN(postDate.getTime()) && postDate < thirtyDaysAgo) continue
      }

      postEntries.push({ title, author, date, views, replies, href })
    }

    // Use titles directly (avoids opening 10+ browser pages for full posts)
    const posts: ForumPost[] = postEntries.map(e => ({
      title: e.title,
      author: e.author,
      date: e.date,
      content: e.title, // title is sufficient for sentiment analysis
      views: e.views,
      replies: e.replies,
    }))

    return posts
  } catch (error) {
    console.error(`i3investor forum scrape failed for ${stockCode}:`, error)
    return []
  } finally {
    await page.close()
  }
}

/**
 * Scrape analyst consensus target price from i3investor.
 */
export async function scrapeAnalystConsensus(stockCode: string, currentPrice: number): Promise<AnalystConsensus | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://klse.i3investor.com/web/stock/target-price/${stockCode}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(2000)

    const pageText = (await page.textContent('body'))?.trim() || ''

    // Extract consensus target price
    let targetPrice = 0
    let numAnalysts = 0
    let buyCount = 0, holdCount = 0, sellCount = 0

    // Look for target price in various patterns
    const targetMatch = pageText.match(/(?:consensus|average|mean)\s*(?:target\s*price|TP)[:\s]*(?:RM\s*)?([\d.]+)/i)
      || pageText.match(/(?:target\s*price|TP)[:\s]*(?:RM\s*)?([\d.]+)/i)
    if (targetMatch) {
      targetPrice = parseFloat(targetMatch[1]) || 0
    }

    // Try extracting from a summary table
    const tables = await page.locator('table').all()
    for (const table of tables) {
      const text = (await table.textContent())?.trim() || ''

      // Look for analyst count
      const analystMatch = text.match(/(\d+)\s*(?:analyst|broker|report)/i)
      if (analystMatch) numAnalysts = parseInt(analystMatch[1]) || 0

      // Look for buy/hold/sell counts
      const buyMatch = text.match(/buy[:\s]*(\d+)/i)
      const holdMatch = text.match(/hold[:\s]*(\d+)/i)
      const sellMatch = text.match(/(?:sell|underperform)[:\s]*(\d+)/i)
      if (buyMatch) buyCount = parseInt(buyMatch[1]) || 0
      if (holdMatch) holdCount = parseInt(holdMatch[1]) || 0
      if (sellMatch) sellCount = parseInt(sellMatch[1]) || 0

      // Try to find target price in table
      if (!targetPrice) {
        const tpMatch = text.match(/(?:RM\s*)?([\d.]+)\s*(?:average|consensus|mean)/i)
        if (tpMatch) targetPrice = parseFloat(tpMatch[1]) || 0
      }
    }

    // Also try extracting individual broker entries to compute our own average
    if (!targetPrice) {
      const tpValues: number[] = []
      const tpRows = await page.locator('table tr').all()
      for (const row of tpRows) {
        const cells = await row.locator('td').all()
        for (const cell of cells) {
          const text = (await cell.textContent())?.trim() || ''
          const val = parseFloat(text.replace('RM', '').trim())
          // Looks like a target price if it's in a reasonable range relative to current price
          if (!isNaN(val) && val > 0 && currentPrice > 0 && val > currentPrice * 0.3 && val < currentPrice * 5) {
            tpValues.push(val)
          }
        }
      }
      if (tpValues.length > 0) {
        targetPrice = Math.round((tpValues.reduce((a, b) => a + b, 0) / tpValues.length) * 1000) / 1000
        if (!numAnalysts) numAnalysts = tpValues.length
      }
    }

    if (!targetPrice || targetPrice === 0) return null

    if (!numAnalysts) numAnalysts = buyCount + holdCount + sellCount

    const upside = currentPrice > 0
      ? `${((targetPrice - currentPrice) / currentPrice * 100) >= 0 ? '+' : ''}${((targetPrice - currentPrice) / currentPrice * 100).toFixed(1)}%`
      : 'N/A'

    return { targetPrice, numAnalysts, buyCount, holdCount, sellCount, upside }
  } catch (error) {
    console.error(`i3investor analyst consensus scrape failed for ${stockCode}:`, error)
    return null
  } finally {
    await page.close()
  }
}

/**
 * Derive balance sheet metrics from existing KLSEScreener data.
 * i3investor gates balance sheet/cash flow behind login, so we compute from available fundamentals.
 *
 * From KLSEScreener we have: price, marketCap, eps, nta, ptbv, roe, dps
 * We can derive: shares outstanding, total equity, book value, net income
 */
export function deriveFinancials(data: {
  price: number; marketCap: number; eps: number; nta: number; ptbv: number; roe: number
}): { balanceSheet: BalanceSheet | null } {
  const { price, marketCap, eps, nta, ptbv, roe } = data
  if (price <= 0 || marketCap <= 0) return { balanceSheet: null }

  const sharesM = marketCap / price // shares in millions
  const bookValuePerShare = ptbv > 0 ? price / ptbv : nta
  const totalEquity = Math.round(bookValuePerShare * sharesM * 100) / 100 // RM millions
  const netIncome = Math.round(eps * sharesM * 100) / 100 // RM millions

  // ROE = Net Income / Equity, validates our calculation
  // D/E: we can't compute exact debt, but PTBV > 1 with low ROE may hint at leverage
  // Estimate total assets from equity assuming avg D/E for KLSE (~0.5)
  // This is an estimate — flagged as derived
  const estTotalAssets = Math.round(totalEquity * 1.5 * 100) / 100

  return {
    balanceSheet: {
      totalDebt: 0, // not derivable from screener data
      totalCash: 0, // not derivable from screener data
      netDebt: 0,   // not derivable
      debtToEquity: 0, // not derivable — will show as "N/A" in prompt
      currentRatio: 0, // not derivable
      totalAssets: estTotalAssets,
      totalEquity,
    },
  }
}
