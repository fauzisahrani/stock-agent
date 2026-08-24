import yahooFinance from 'yahoo-finance2'
import type { PriceHistory, DailyPrice } from '@pojie/shared'

// Global Yahoo Finance rate limiter — only 1 call now (price history)
yahooFinance.suppressNotices(['ripHistorical', 'yahooSurvey'])

export function calculateRSI(closes: number[], period: number = 14): number {
  if (closes.length < period + 1) return 50

  const changes = closes.slice(1).map((c, i) => c - closes[i])
  const gains = changes.map(c => (c > 0 ? c : 0))
  const losses = changes.map(c => (c < 0 ? Math.abs(c) : 0))

  let avgGain = gains.slice(0, period).reduce((a, b) => a + b, 0) / period
  let avgLoss = losses.slice(0, period).reduce((a, b) => a + b, 0) / period

  for (let i = period; i < changes.length; i++) {
    avgGain = (avgGain * (period - 1) + gains[i]) / period
    avgLoss = (avgLoss * (period - 1) + losses[i]) / period
  }

  if (avgLoss === 0) return 100
  const rs = avgGain / avgLoss
  return Math.round((100 - 100 / (1 + rs)) * 100) / 100
}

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

/**
 * Fetch 90-day price history from Yahoo Finance.
 * This is the ONLY Yahoo Finance call in the entire pipeline.
 */
export async function getPriceHistory(stockCode: string): Promise<PriceHistory | null> {
  const yahooTicker = `${stockCode}.KL`

  try {
    const endDate = new Date()
    const startDate = new Date()
    startDate.setDate(startDate.getDate() - 120)

    const result = await yahooFinance.chart(yahooTicker, {
      period1: startDate,
      period2: endDate,
    })

    const quotes = result.quotes
    if (!quotes || quotes.length < 5) return null

    const daily: DailyPrice[] = quotes
      .filter(q => q.close != null && q.open != null)
      .map(q => ({
        date: new Date(q.date).toISOString().split('T')[0],
        open: Math.round((q.open ?? 0) * 1000) / 1000,
        high: Math.round((q.high ?? 0) * 1000) / 1000,
        low: Math.round((q.low ?? 0) * 1000) / 1000,
        close: Math.round((q.close ?? 0) * 1000) / 1000,
        volume: q.volume ?? 0,
      }))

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

    const ninetyDaysAgo = new Date()
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90)
    const daily90 = daily.filter(d => new Date(d.date) >= ninetyDaysAgo)

    return {
      daily: daily90,
      sma20: calculateSMA(closes, 20),
      sma50: calculateSMA(closes, 50),
      volumeAvg20: volumes.length >= 20
        ? Math.round(volumes.slice(-20).reduce((a, b) => a + b, 0) / 20)
        : null,
      volumeTrend: calculateVolumeTrend(volumes),
      priceChange30d: pctChange(close30dAgo, last),
      priceChange90d: pctChange(close90dAgo, last),
    }
  } catch (error) {
    console.error(`yahoo-finance2 failed for ${yahooTicker}:`, error instanceof Error ? error.message : error)
    return null
  }
}

