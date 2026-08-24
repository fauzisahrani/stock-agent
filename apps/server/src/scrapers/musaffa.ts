import { getBrowser } from './browser'
import type { MusaffaCompliance } from '@pojie/shared'

/**
 * Scrape Shariah compliance data from Musaffa.
 * URL: https://musaffa.com/stocks/TICKER
 * Extracts compliance status and screening ratios.
 */
export async function scrapeMusaffa(ticker: string): Promise<MusaffaCompliance | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(`https://musaffa.com/stocks/${ticker.toUpperCase()}`, {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    })
    await page.waitForTimeout(3000)

    const bodyText = (await page.textContent('body'))?.trim() || ''

    if (!bodyText || /not found|no results|404/i.test(bodyText.substring(0, 500))) {
      console.log(`[Musaffa] No data found for ${ticker}`)
      return null
    }

    // Determine compliance status
    let status: MusaffaCompliance['status'] = 'doubtful'
    const lowerText = bodyText.toLowerCase()

    if (/halal\b/i.test(bodyText) && !/not\s+halal|non[\s-]?halal/i.test(bodyText)) {
      // Check for a clear "Halal" status (not preceded by "not" or "non")
      // Look for explicit halal compliance indicators
      if (/shariah[\s-]?compliant|halal\s+status|compliance.*halal/i.test(bodyText)) {
        status = 'halal'
      }
    }
    if (/not[\s-]?halal|non[\s-]?halal|haram|not[\s-]?shariah[\s-]?compliant|fail/i.test(bodyText)) {
      status = 'not_halal'
    }
    if (/doubtful|questionable|uncertain/i.test(bodyText)) {
      status = 'doubtful'
    }

    // More targeted status detection from structured page elements
    try {
      const statusEl = await page.locator('[class*="compliance"], [class*="status"], [class*="halal"]').first()
      if (statusEl) {
        const statusText = ((await statusEl.textContent({ timeout: 2000 })) || '').toLowerCase()
        if (statusText.includes('halal') && !statusText.includes('not')) {
          status = 'halal'
        } else if (statusText.includes('not halal') || statusText.includes('non-halal') || statusText.includes('fail')) {
          status = 'not_halal'
        } else if (statusText.includes('doubtful') || statusText.includes('questionable')) {
          status = 'doubtful'
        }
      }
    } catch {
      // Element not found, rely on body text detection above
    }

    // Extract screening ratios via regex from body text
    const debtRatio = extractRatio(bodyText, /debt\s*(?:ratio|%|to\s*(?:asset|total))[:\s]*([0-9]+\.?[0-9]*\s*%?)/i)
      || extractRatio(bodyText, /(?:interest[\s-]?bearing\s*)?debt[:\s]*([0-9]+\.?[0-9]*\s*%)/i)
      || 'N/A'

    const interestIncomeRatio = extractRatio(bodyText, /interest\s*(?:income\s*)?(?:ratio|%)[:\s]*([0-9]+\.?[0-9]*\s*%?)/i)
      || extractRatio(bodyText, /interest\s*income[:\s]*([0-9]+\.?[0-9]*\s*%)/i)
      || 'N/A'

    const impermissibleIncomeRatio = extractRatio(bodyText, /(?:impermissible|non[\s-]?permissible|haram)\s*(?:income\s*)?(?:ratio|%|income)[:\s]*([0-9]+\.?[0-9]*\s*%?)/i)
      || extractRatio(bodyText, /(?:impermissible|non[\s-]?compliant)\s*(?:revenue|income)[:\s]*([0-9]+\.?[0-9]*\s*%)/i)
      || 'N/A'

    return {
      status,
      debtRatio: normalizePercent(debtRatio),
      interestIncomeRatio: normalizePercent(interestIncomeRatio),
      impermissibleIncomeRatio: normalizePercent(impermissibleIncomeRatio),
    }
  } catch (error) {
    console.error(`Musaffa scrape failed for ${ticker}:`, error instanceof Error ? error.message : error)
    return null
  } finally {
    await page.close()
  }
}

/** Extract a ratio value from text using a regex with a capture group. */
function extractRatio(text: string, pattern: RegExp): string | null {
  const match = text.match(pattern)
  if (match?.[1]) {
    return match[1].trim()
  }
  return null
}

/** Ensure the ratio string ends with '%' if it's a bare number. */
function normalizePercent(value: string): string {
  if (value === 'N/A') return value
  if (!value.includes('%')) return `${value}%`
  return value
}
