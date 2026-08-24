import { getBrowser } from './browser'
import type { BalanceSheet, CashFlowData } from '@pojie/shared'

/**
 * Scrape balance sheet and cash flow from WSJ (Wall Street Journal).
 * WSJ has free Malaysian stock data at:
 * - https://www.wsj.com/market-data/quotes/MY/XKLS/{code}/financials/annual/balance-sheet
 * - https://www.wsj.com/market-data/quotes/MY/XKLS/{code}/financials/annual/cash-flow
 */
export async function scrapeWsjFinancials(stockCode: string, marketCap: number): Promise<{
  balanceSheet: BalanceSheet | null
  cashFlow: CashFlowData | null
}> {
  const browser = await getBrowser()
  let balanceSheet: BalanceSheet | null = null
  let cashFlow: CashFlowData | null = null

  const parseVal = (text: string): number => {
    const cleaned = text.replace(/[,\s]/g, '').replace(/[()]/g, m => m === '(' ? '-' : '')
    const val = parseFloat(cleaned) || 0
    return val
  }

  const toM = (v: number) => Math.round(v * 100) / 100 // WSJ usually shows in millions already

  // Scrape balance sheet
  const bsPage = await browser.newPage()
  try {
    await bsPage.goto(
      `https://www.wsj.com/market-data/quotes/MY/XKLS/${stockCode}/financials/annual/balance-sheet`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await bsPage.waitForTimeout(2000)

    const tables = await bsPage.locator('table').all()
    let totalDebt = 0, totalCash = 0, totalAssets = 0, totalEquity = 0
    let currentAssets = 0, currentLiabilities = 0

    for (const table of tables) {
      const rows = await table.locator('tr').all()
      for (const row of rows) {
        try {
          const cells = await row.locator('td').all()
          if (cells.length < 2) continue
          const label = ((await cells[0].textContent({ timeout: 500 }))?.trim() || '').toLowerCase()
          // Get the most recent column (usually second cell)
          const valText = (await cells[1].textContent({ timeout: 500 }))?.trim() || ''
          const val = parseVal(valText)
          if (val === 0 && !valText.includes('0')) continue

          if (/total\s*debt|total\s*borrowing|long.term\s*debt/i.test(label)) totalDebt = val
          else if (/^cash\s*(and|&)|cash\s*equiv/i.test(label)) totalCash = val
          else if (/^total\s*asset/i.test(label)) totalAssets = val
          else if (/total.*equity|shareholder.*equity|stockholder.*equity/i.test(label)) totalEquity = val
          else if (/^total\s*current\s*asset/i.test(label)) currentAssets = val
          else if (/^total\s*current\s*liabilit/i.test(label)) currentLiabilities = val
          else if (/short.term\s*(borrowing|debt)/i.test(label)) totalDebt += val
        } catch { continue }
      }
    }

    if (totalAssets > 0 || totalEquity > 0) {
      const debtToEquity = totalEquity > 0 ? Math.round((totalDebt / totalEquity) * 100) / 100 : 0
      const currentRatio = currentLiabilities > 0 ? Math.round((currentAssets / currentLiabilities) * 100) / 100 : 0
      balanceSheet = {
        totalDebt: toM(totalDebt),
        totalCash: toM(totalCash),
        netDebt: toM(totalDebt - totalCash),
        debtToEquity,
        currentRatio,
        totalAssets: toM(totalAssets),
        totalEquity: toM(totalEquity),
      }
    } else {
      // Debug: log what we see
      const text = (await bsPage.textContent('body'))?.trim() || ''
      console.log(`[WSJ BS] No data found. Page start: ${text.substring(0, 200).replace(/\s+/g, ' ')}`)
    }
  } catch (error) {
    console.error(`WSJ balance sheet failed for ${stockCode}:`, error instanceof Error ? error.message : error)
  } finally {
    await bsPage.close()
  }

  // Scrape cash flow
  const cfPage = await browser.newPage()
  try {
    await cfPage.goto(
      `https://www.wsj.com/market-data/quotes/MY/XKLS/${stockCode}/financials/annual/cash-flow`,
      { waitUntil: 'domcontentloaded', timeout: 15000 }
    )
    await cfPage.waitForTimeout(2000)

    const tables = await cfPage.locator('table').all()
    let ocf = 0, capex = 0
    const cfTrend: { year: string; ocf: number; fcf: number }[] = []

    for (const table of tables) {
      const rows = await table.locator('tr').all()

      // Try to get header years for trend data
      const headerCells = await rows[0]?.locator('th, td').all() || []
      const years: string[] = []
      for (const cell of headerCells) {
        const text = (await cell.textContent({ timeout: 500 }))?.trim() || ''
        if (/20\d{2}/.test(text)) years.push(text.match(/20\d{2}/)?.[0] || '')
      }

      for (const row of rows) {
        try {
          const cells = await row.locator('td').all()
          if (cells.length < 2) continue
          const label = ((await cells[0].textContent({ timeout: 500 }))?.trim() || '').toLowerCase()

          if (/(net\s*)?cash\s*(from|provided|generated).*operat|operating\s*(cash\s*flow|activit)/i.test(label)) {
            // Get most recent value
            const valText = (await cells[1].textContent({ timeout: 500 }))?.trim() || ''
            ocf = parseVal(valText)

            // Get trend values from all columns
            for (let i = 1; i < cells.length && i <= years.length; i++) {
              const v = parseVal((await cells[i].textContent({ timeout: 500 }))?.trim() || '')
              if (years[i - 1]) cfTrend.push({ year: years[i - 1], ocf: toM(v), fcf: 0 })
            }
          } else if (/(capital\s*expenditure|purchase.*property|capex)/i.test(label)) {
            const valText = (await cells[1].textContent({ timeout: 500 }))?.trim() || ''
            capex = Math.abs(parseVal(valText))

            // Update trend with capex
            for (let i = 1; i < cells.length && i - 1 < cfTrend.length; i++) {
              const v = Math.abs(parseVal((await cells[i].textContent({ timeout: 500 }))?.trim() || ''))
              if (cfTrend[i - 1]) cfTrend[i - 1].fcf = Math.round((cfTrend[i - 1].ocf - toM(v)) * 100) / 100
            }
          }
        } catch { continue }
      }
    }

    if (ocf !== 0) {
      const fcf = ocf - capex
      cashFlow = {
        operatingCashFlow: toM(ocf),
        freeCashFlow: toM(fcf),
        capex: toM(capex),
        fcfYield: marketCap > 0 ? `${((fcf / marketCap) * 100).toFixed(1)}%` : 'N/A',
        cashFlowTrend: cfTrend.slice(0, 4),
      }
    } else {
      const text = (await cfPage.textContent('body'))?.trim() || ''
      console.log(`[WSJ CF] No data found. Page start: ${text.substring(0, 200).replace(/\s+/g, ' ')}`)
    }
  } catch (error) {
    console.error(`WSJ cash flow failed for ${stockCode}:`, error instanceof Error ? error.message : error)
  } finally {
    await cfPage.close()
  }

  return { balanceSheet, cashFlow }
}
