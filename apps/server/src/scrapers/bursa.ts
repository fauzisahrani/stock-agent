import { getBrowser } from './browser'
import type { BursaAnnouncement, ShortSellingData, IndexMembership } from '@pojie/shared'

/**
 * Scrape company announcements from Bursa Malaysia.
 * Returns up to 20 announcements from the last 30 days.
 */
export async function scrapeBursaAnnouncements(stockCode: string): Promise<BursaAnnouncement[]> {
  const browser = await getBrowser()
  const page = await browser.newPage()
  const thirtyDaysAgo = new Date()
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

  try {
    await page.goto(
      `https://www.bursamalaysia.com/market_information/announcements/company_announcement?company=${stockCode}`,
      { waitUntil: 'domcontentloaded', timeout: 20000 }
    )
    await page.waitForTimeout(3000) // Bursa site is JS-heavy

    const announcements: BursaAnnouncement[] = []

    // Try table rows or list items for announcements
    const rows = await page.locator('table tbody tr, .announcement-list .item, .dataTables_wrapper tbody tr').all()

    for (const row of rows) {
      if (announcements.length >= 20) break

      const cells = await row.locator('td').all()
      let title = '', date = '', category = '', description = ''

      if (cells.length >= 2) {
        // Bursa typically has: Date | Company | Title/Description | Category
        for (const cell of cells) {
          const text = (await cell.textContent())?.trim() || ''

          // Detect date (DD Mon YYYY or DD/MM/YYYY pattern)
          if (!date && /\d{1,2}[\s/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|\d{2})[\s/]\d{2,4}/i.test(text)) {
            date = text
          }
          // Detect category keywords
          else if (!category && /(Financial Results|Dividend|Changes in Shareholding|Annual Report|AGM|Rights Issue|Bonus Issue|Private Placement|Corporate Exercise)/i.test(text)) {
            category = text.trim()
          }
          // Longest text is likely the title/description
          else if (text.length > title.length) {
            title = text
          }
        }

        // Try to get more detail from links
        const linkEl = row.locator('a').first()
        if (await linkEl.count() > 0) {
          const linkText = (await linkEl.textContent())?.trim() || ''
          if (linkText.length > title.length) title = linkText
        }
      } else {
        // Fallback: single-cell or div-based layout
        const text = (await row.textContent())?.trim() || ''
        if (text.length < 10) continue

        const dateMatch = text.match(/(\d{1,2}[\s/](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[\s/]\d{2,4})/i)
        if (dateMatch) date = dateMatch[1]

        title = text.substring(0, 500)
      }

      if (!title || title.length < 5) continue

      // Date filter
      if (date) {
        const annDate = new Date(date)
        if (!isNaN(annDate.getTime()) && annDate < thirtyDaysAgo) continue
      }

      // Classify category from title if not already set
      if (!category) {
        if (/dividend/i.test(title)) category = 'Dividend'
        else if (/financial result|quarterly|Q[1-4]/i.test(title)) category = 'Financial Results'
        else if (/share|shareholding/i.test(title)) category = 'Changes in Shareholding'
        else if (/AGM|annual general/i.test(title)) category = 'AGM'
        else if (/rights issue|bonus issue|placement/i.test(title)) category = 'Corporate Exercise'
        else category = 'General'
      }

      announcements.push({
        title: title.substring(0, 500),
        date,
        category,
        description: title.substring(0, 2000),
      })
    }

    return announcements
  } catch (error) {
    console.error(`Bursa announcements scrape failed for ${stockCode}:`, error)
    return []
  } finally {
    await page.close()
  }
}

/**
 * Scrape regulated short selling (RSS) data from Bursa Malaysia.
 */
export async function scrapeShortSelling(stockCode: string, dailyVolume: number): Promise<ShortSellingData | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://www.bursamalaysia.com/market_information/equities_prices?legend[]=[S]&sort_by=short_selling&sort_dir=desc&page=1`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(2000)

    const rows = await page.locator('table tbody tr').all()
    for (const row of rows) {
      const cells = await row.locator('td').all()
      if (cells.length < 4) continue

      const txt = async (i: number) => (await cells[i].textContent())?.trim() || ''
      const code = await txt(1)

      if (code !== stockCode) continue

      const shortVolStr = await txt(2)
      const shortValStr = await txt(3)
      const shortVolume = parseInt(shortVolStr.replace(/,/g, '')) || 0
      const shortValue = parseFloat(shortValStr.replace(/,/g, '')) || 0

      if (shortVolume === 0) return null

      const percentOfVolume = dailyVolume > 0
        ? `${((shortVolume / dailyVolume) * 100).toFixed(1)}%`
        : 'N/A'

      return {
        shortVolume,
        shortValue,
        date: new Date().toISOString().split('T')[0],
        percentOfVolume,
      }
    }

    return null
  } catch {
    return null
  } finally {
    await page.close()
  }
}

/**
 * Check index membership from Bursa Malaysia index composition pages.
 */
export async function scrapeIndexMembership(stockCode: string, shariah: boolean): Promise<IndexMembership> {
  const result: IndexMembership = {
    fbmKlci: false,
    fbm100: false,
    fbmShariah: shariah, // if stock is Shariah-compliant, it's eligible for FBM Shariah indices
    fbmSmall: false,
    indices: [],
  }

  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    // Check FBM KLCI membership (top 30 stocks)
    await page.goto(
      'https://www.klsescreener.com/v2/screener/quote_results?board=FBM%20KLCI',
      { waitUntil: 'domcontentloaded', timeout: 10000 }
    )
    await page.waitForTimeout(1000)

    const bodyText = (await page.textContent('body')) || ''
    if (bodyText.includes(stockCode)) {
      result.fbmKlci = true
      result.indices.push('FBM KLCI')
    }
  } catch {
    // index check is best-effort
  }

  try {
    // Check FBM 100
    await page.goto(
      'https://www.klsescreener.com/v2/screener/quote_results?board=FBM%20100',
      { waitUntil: 'domcontentloaded', timeout: 10000 }
    )
    await page.waitForTimeout(1000)

    const bodyText = (await page.textContent('body')) || ''
    if (bodyText.includes(stockCode)) {
      result.fbm100 = true
      result.indices.push('FBM 100')
    }
  } catch {
    // best-effort
  }

  if (shariah) result.indices.push('FBM Hijrah Shariah')

  await page.close()
  return result
}
