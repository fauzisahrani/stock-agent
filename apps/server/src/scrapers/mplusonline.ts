import { getBrowser } from './browser'

export interface MplusScraperResult {
  ticker: string
  price: number
  dy: number
  eps: number
  pe: number
  shariah: boolean
  news: { headline: string; source: string }[]
}

export async function scrapeMplus(ticker: string): Promise<MplusScraperResult | null> {
  const browser = await getBrowser()
  const page = await browser.newPage()

  try {
    await page.goto(`https://www.mplusonline.com/Quote/${ticker}`, {
      waitUntil: 'networkidle',
      timeout: 15000,
    })

    const bodyText = await page.textContent('body') || ''

    const priceMatch = bodyText.match(/Last\s*(?:Price)?[:\s]*([\d.]+)/)
    const dyMatch = bodyText.match(/DY[:\s]*([\d.]+)/)
    const epsMatch = bodyText.match(/EPS[:\s]*([\d.]+)/)
    const peMatch = bodyText.match(/PE[:\s]*([\d.]+)/)
    const shariah = bodyText.includes('○') || bodyText.toLowerCase().includes('shariah compliant')

    return {
      ticker: ticker.toUpperCase(),
      price: priceMatch ? parseFloat(priceMatch[1]) : 0,
      dy: dyMatch ? parseFloat(dyMatch[1]) : 0,
      eps: epsMatch ? parseFloat(epsMatch[1]) : 0,
      pe: peMatch ? parseFloat(peMatch[1]) : 0,
      shariah,
      news: [],
    }
  } catch (error) {
    console.error(`mplusonline scrape failed for ${ticker}:`, error)
    return null
  } finally {
    await page.close()
  }
}
