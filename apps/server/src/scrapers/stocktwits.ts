import { getBrowser } from './browser'
import type { ForumPost, StockTwitsSentiment } from '@pojie/shared'

interface StockTwitsResult {
  sentiment: StockTwitsSentiment | null
  posts: ForumPost[]
}

/**
 * Scrape StockTwits symbol page for sentiment data and recent messages.
 * URL: https://stocktwits.com/symbol/TICKER
 */
export async function scrapeStockTwits(ticker: string): Promise<StockTwitsResult> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(
      `https://stocktwits.com/symbol/${ticker.toUpperCase()}`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await page.waitForTimeout(3000)

    const pageText = (await page.textContent('body'))?.trim() || ''

    // --- Extract sentiment gauge ---
    let sentiment: StockTwitsSentiment | null = null

    let bullishPercent = 0
    let bearishPercent = 0
    let messageVolume = 0
    let trending = false

    // Bullish/bearish percentages — various patterns on StockTwits
    const bullishMatch = pageText.match(/(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:bullish|Bullish)/i)
      || pageText.match(/(?:bullish|Bullish)\s*[:\s]*(\d{1,3}(?:\.\d+)?)\s*%/i)
    const bearishMatch = pageText.match(/(\d{1,3}(?:\.\d+)?)\s*%?\s*(?:bearish|Bearish)/i)
      || pageText.match(/(?:bearish|Bearish)\s*[:\s]*(\d{1,3}(?:\.\d+)?)\s*%/i)

    if (bullishMatch) bullishPercent = parseFloat(bullishMatch[1]) || 0
    if (bearishMatch) bearishPercent = parseFloat(bearishMatch[1]) || 0

    // If only one is found, derive the other
    if (bullishPercent > 0 && bearishPercent === 0) bearishPercent = 100 - bullishPercent
    if (bearishPercent > 0 && bullishPercent === 0) bullishPercent = 100 - bearishPercent

    // Try extracting from sentiment bar/gauge elements
    if (bullishPercent === 0 && bearishPercent === 0) {
      const sentimentEls = await page.locator('[class*="sentiment"], [class*="Sentiment"], [data-testid*="sentiment"]').all()
      for (const el of sentimentEls) {
        const text = (await el.textContent())?.trim() || ''
        const bMatch = text.match(/(\d{1,3}(?:\.\d+)?)\s*%/)
        if (bMatch) {
          const val = parseFloat(bMatch[1])
          if (val > 0) {
            if (bullishPercent === 0) {
              bullishPercent = val
            } else if (bearishPercent === 0) {
              bearishPercent = val
            }
          }
        }
      }
    }

    // Also try extracting from aria-label or style width on progress bars
    if (bullishPercent === 0 && bearishPercent === 0) {
      const bars = await page.locator('[class*="gauge"] [style*="width"], [class*="bar"] [style*="width"]').all()
      for (const bar of bars) {
        const style = (await bar.getAttribute('style')) || ''
        const widthMatch = style.match(/width:\s*([\d.]+)%/)
        if (widthMatch) {
          const val = parseFloat(widthMatch[1])
          if (val > 0 && bullishPercent === 0) {
            bullishPercent = val
            bearishPercent = 100 - val
          }
        }
      }
    }

    // Message volume — look for message count or volume indicator
    const volumeMatch = pageText.match(/(?:message\s*volume|msg\s*volume|messages?)[:\s]*(\d[\d,]*)/i)
      || pageText.match(/(\d[\d,]*)\s*(?:messages?|posts?)\s*(?:today|this week|24h)/i)
    if (volumeMatch) {
      messageVolume = parseInt(volumeMatch[1].replace(/,/g, '')) || 0
    }

    // Trending status
    trending = /trending/i.test(pageText)
      || (await page.locator('[class*="trending"], [class*="Trending"], [data-testid*="trending"]').count()) > 0

    if (bullishPercent > 0 || bearishPercent > 0 || messageVolume > 0) {
      sentiment = { bullishPercent, bearishPercent, messageVolume, trending }
    }

    // --- Extract recent posts/messages ---
    const posts: ForumPost[] = []

    // StockTwits messages are typically in stream/feed containers
    const messageSelectors = [
      '[class*="message"] [class*="body"], [class*="Message"] [class*="body"]',
      '[class*="stream"] article, [class*="Stream"] article',
      '[data-testid*="message"], [data-testid*="post"]',
      '[class*="twit"], [class*="Twit"]',
      '.st_a9KRb, .st_message',
      'article',
    ]

    let messageEls: any[] = []
    for (const selector of messageSelectors) {
      messageEls = await page.locator(selector).all()
      if (messageEls.length > 0) break
    }

    // If specific selectors didn't work, try a broader approach on the page content
    if (messageEls.length === 0) {
      // Try getting the main content area and parsing it
      messageEls = await page.locator('[class*="feed"] > div, [class*="Feed"] > div, [class*="stream"] > div').all()
    }

    for (const el of messageEls) {
      if (posts.length >= 20) break

      const text = (await el.textContent())?.trim() || ''
      if (text.length < 10) continue

      // Extract author — look for username patterns
      let author = ''
      const authorEl = el.locator('[class*="user"], [class*="User"], [class*="author"], a[href^="/"]').first()
      if (await authorEl.count() > 0) {
        author = (await authorEl.textContent())?.trim() || ''
        // Clean up author — take first word if it contains extra text
        author = author.split(/\s/)[0].replace(/^@/, '')
      }

      // Extract timestamp
      let date = ''
      const timeEl = el.locator('time, [class*="time"], [class*="Time"], [class*="date"], [class*="Date"], [datetime]').first()
      if (await timeEl.count() > 0) {
        date = (await timeEl.getAttribute('datetime'))
          || (await timeEl.textContent())?.trim()
          || ''
      }

      // Extract the message content
      let content = ''
      const bodyEl = el.locator('[class*="body"], [class*="Body"], [class*="content"], [class*="Content"], p').first()
      if (await bodyEl.count() > 0) {
        content = (await bodyEl.textContent())?.trim() || ''
      }
      if (!content) content = text

      // Limit content to 2000 chars
      content = content.slice(0, 2000)

      // Title = first 100 chars of content
      const title = content.slice(0, 100)

      // Skip if content is too short or looks like nav/header text
      if (content.length < 15) continue
      if (/^(home|trending|about|sign\s*in|log\s*in|settings)/i.test(content)) continue

      posts.push({
        title,
        author,
        date,
        content,
        views: 0,
        replies: 0,
      })
    }

    return { sentiment, posts }
  } catch (error) {
    console.error(`StockTwits scrape failed for ${ticker}:`, error)
    return { sentiment: null, posts: [] }
  } finally {
    await page.close()
  }
}
