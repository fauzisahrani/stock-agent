import { VertexAI } from '@google-cloud/vertexai'
import { config } from '../config'
import { getSettings } from './settings'
import type { TickerData, Verdict, Market, USMacroData, MacroData } from '@pojie/shared'
import { BURSA_LOT_SIZE, US_SHARE_SIZE } from '@pojie/shared'

// Scout: Gemini 2.5 Flash in asia-southeast1 (fast, low latency)
const scoutAI = new VertexAI({
  project: config.googleProject,
  location: config.googleLocation, // asia-southeast1
})

// Judge: Gemini 2.5 Pro in us-central1 (strongest reasoning)
const judgeAI = new VertexAI({
  project: config.googleProject,
  location: 'us-central1',
})

function formatCurrency(value: number, market: Market, decimals = 2): string {
  const sym = market === 'us' ? '$' : 'RM'
  return `${sym}${value.toFixed(decimals)}`
}

function getMarketLabel(market: Market): string {
  return market === 'us' ? 'US market' : 'Bursa Malaysia'
}

function getLotLabel(market: Market): string {
  return market === 'us' ? 'shares' : 'lots (100 shares)'
}

function getLotSize(market: Market): number {
  return market === 'us' ? US_SHARE_SIZE : BURSA_LOT_SIZE
}

function formatMacroSection(data: TickerData): string {
  if (!data.macro) return 'Macro: N/A'
  if (data.market === 'us') {
    const mc = data.macro as USMacroData
    return `=== MACRO ENVIRONMENT ===
S&P 500: ${mc.sp500} (30d: ${mc.sp500Change30d}) | Nasdaq: ${mc.nasdaq} (30d: ${mc.nasdaqChange30d})
Fed Rate: ${mc.fedRate}% | 10Y Treasury: ${mc.treasury10y}% | DXY: ${mc.dxy} (30d: ${mc.dxyChange30d})`
  }
  const mc = data.macro as MacroData
  return `=== MACRO ENVIRONMENT ===
KLCI: ${mc.klci} (30d: ${mc.klciChange30d}) | USD/MYR: ${mc.usdMyr} (30d: ${mc.usdMyrChange30d}) | BNM OPR: ${mc.opr}%`
}

function formatSentimentSection(data: TickerData): string {
  if (data.market === 'us') {
    return data.forumPosts.length > 0
      ? `=== RETAIL SENTIMENT (StockTwits, ${data.forumPosts.length} posts) ===\n${data.forumPosts.map((p, i) => `${i + 1}. "${p.title}" by ${p.author} (${p.date})\n${p.content}`).join('\n\n')}`
      : 'StockTwits Sentiment: None'
  }
  return data.forumPosts.length > 0
    ? `=== RETAIL SENTIMENT (i3investor forum, ${data.forumPosts.length} posts) ===\n${data.forumPosts.map((p, i) => `${i + 1}. "${p.title}" by ${p.author} (${p.date}) [${p.views} views, ${p.replies} replies]\n${p.content}`).join('\n\n')}`
    : 'Forum Posts: None'
}

// ─────────────────────────────────────────────
// STEP 1: Scout (Gemini) — gather intelligence
// ─────────────────────────────────────────────
async function scoutAnalysis(data: TickerData): Promise<string> {
  const model = scoutAI.getGenerativeModel({ model: 'gemini-2.5-flash' })

  const ph = data.priceHistory
  const sb = data.sectorBenchmark
  const ac = data.analystConsensus

  const prompt = `You are a financial research scout for ${getMarketLabel(data.market)} stocks. Analyze the following data and provide a concise intelligence briefing.

=== STOCK: ${data.ticker} (${data.code}) ===
Category: ${data.category}
Shariah: ${data.shariah ? 'Yes' : 'No'}
Price: ${formatCurrency(data.price, data.market, 3)} (${data.changePercent})
52w Range: ${data.week52} | MCap: ${formatCurrency(data.marketCap, data.market)}M
PE: ${data.pe} | EPS: ${data.eps} | DY: ${data.dy}% | ROE: ${data.roe}%
PTBV: ${data.ptbv}x | NTA: ${formatCurrency(data.nta, data.market)} | DPS: ${data.dps} sen

${data.technicals ? `RSI(14): ${data.technicals.rsi14} (${data.technicals.rsiSignal}) | Stoch: ${data.technicals.stochastic14} | RelVol: ${data.technicals.relativeVolume}` : 'Technicals: N/A'}

${ph ? `=== PRICE HISTORY (90 days) ===
SMA(20): RM${ph.sma20 ?? 'N/A'} | SMA(50): RM${ph.sma50 ?? 'N/A'}
Volume Avg(20d): ${ph.volumeAvg20?.toLocaleString() ?? 'N/A'} | Volume Trend: ${ph.volumeTrend}
30d Change: ${ph.priceChange30d} | 90d Change: ${ph.priceChange90d}
Recent prices (last 10 days):
${ph.daily.slice(-10).map(d => `${d.date}: O=${d.open} H=${d.high} L=${d.low} C=${d.close} Vol=${d.volume.toLocaleString()}`).join('\n')}` : 'Price History: N/A'}

${sb ? `=== SECTOR BENCHMARK: ${sb.sector} (${sb.peerCount} peers) ===
Sector Avg PE: ${sb.avgPE} (this stock: ${data.pe}) | Avg DY: ${sb.avgDY}% (this: ${data.dy}%) | Avg ROE: ${sb.avgROE}% (this: ${data.roe}%)
Avg MCap: RM${sb.avgMarketCap.toFixed(2)}M
Top peers: ${sb.peers.slice(0, 5).map(p => `${p.ticker}(PE:${p.pe} DY:${p.dy}%)`).join(', ')}` : 'Sector Benchmark: N/A'}

${formatMacroSection(data)}

${ac ? `=== ANALYST CONSENSUS ===
Target Price: ${formatCurrency(ac.targetPrice, data.market)} (${ac.upside} upside) | ${ac.numAnalysts} analysts
Buy: ${ac.buyCount} | Hold: ${ac.holdCount} | Sell: ${ac.sellCount}` : 'Analyst Consensus: N/A'}

${data.cagr ? `=== GROWTH RATES (CAGR) ===
EPS CAGR: 3Y ${data.cagr.eps3y} | 5Y ${data.cagr.eps5y} | Revenue CAGR: 3Y ${data.cagr.rev3y} | 5Y ${data.cagr.rev5y}` : ''}

${data.balanceSheet ? `=== BALANCE SHEET ===
${data.balanceSheet.debtToEquity > 0 ? `Debt: RM${data.balanceSheet.totalDebt}M | Cash: RM${data.balanceSheet.totalCash}M | Net Debt: RM${data.balanceSheet.netDebt}M | D/E: ${data.balanceSheet.debtToEquity} | CR: ${data.balanceSheet.currentRatio}
Assets: RM${data.balanceSheet.totalAssets}M | Equity: RM${data.balanceSheet.totalEquity}M` : `Equity: RM${data.balanceSheet.totalEquity}M | Est. Assets: RM${data.balanceSheet.totalAssets}M | PTBV: ${data.ptbv}x | ROE: ${data.roe}%
(Derived — exact debt/cash unavailable)`}` : 'Balance Sheet: N/A'}

${data.cashFlow ? `=== CASH FLOW ===
Operating CF: RM${data.cashFlow.operatingCashFlow}M | FCF: RM${data.cashFlow.freeCashFlow}M | Capex: RM${data.cashFlow.capex}M | FCF Yield: ${data.cashFlow.fcfYield}
${data.cashFlow.cashFlowTrend.length > 0 ? `Trend: ${data.cashFlow.cashFlowTrend.map(t => `${t.year}: OCF=${t.ocf}M FCF=${t.fcf}M`).join(' | ')}` : ''}` : 'Cash Flow: N/A'}

${data.dividendHistory ? `=== DIVIDEND HISTORY ===
Consecutive years: ${data.dividendHistory.yearsConsecutive} | DPS Growth: ${data.dividendHistory.growthRate} | Payout Ratio: ${data.dividendHistory.payoutRatio}
Recent: ${data.dividendHistory.records.slice(0, 8).map(r => `${r.date}: RM${r.amount}`).join(', ')}` : 'Dividend History: N/A'}

${data.shortSelling ? `=== SHORT SELLING ===
Short Vol: ${data.shortSelling.shortVolume.toLocaleString()} (${data.shortSelling.percentOfVolume} of daily vol) | Value: RM${data.shortSelling.shortValue.toLocaleString()}` : ''}

${data.indexMembership ? `=== INDEX MEMBERSHIP ===
${data.indexMembership.indices.join(', ') || 'Not in major indices'}` : ''}

${data.commodities.length > 0 ? `=== COMMODITY PRICES ===
${data.commodities.map(c => `${c.name}: ${c.price} ${c.unit} (30d: ${c.change30d})`).join(' | ')}` : ''}

Quarterly (last ${data.quarterlyResults.length}):
${data.quarterlyResults.map(q => `${q.quarter}(${q.date}): EPS=${q.eps} Rev=${q.revenue} P/L=${q.profitLoss} ROE=${q.roe}% QoQ=${q.qoq} YoY=${q.yoy}`).join('\n') || 'N/A'}

Annual (last ${data.annualResults.length}):
${data.annualResults.map(a => `${a.year}: Rev=${a.revenue} NI=${a.netIncome} EPS=${a.eps} Growth=${a.netGrowth}`).join('\n') || 'N/A'}

News (${data.news.length} articles, last 30 days):
${data.news.map((n, i) => `${i + 1}. [${n.source}] ${n.headline} (${n.date})\n${n.content || n.snippet || 'No content'}`).join('\n\n') || 'No news'}

Insider trades (last 6 months):
${data.insiderTrades.map(t => `${t.date}: ${t.type} ${t.shares} by ${t.name}`).join('\n') || 'None'}

${formatSentimentSection(data)}

${data.market === 'bursa' && data.announcements.length > 0 ? `=== BURSA ANNOUNCEMENTS (last 30 days) ===
${data.announcements.map((a, i) => `${i + 1}. [${a.category}] ${a.title} (${a.date})`).join('\n')}` : data.market === 'bursa' ? 'Bursa Announcements: None' : ''}

${data.shareholders ? `=== SHAREHOLDER STRUCTURE ===
Institutional: ${data.shareholders.institutionalPct} | Retail: ${data.shareholders.retailPct}
Top holders: ${data.shareholders.topShareholders.slice(0, 5).map(s => `${s.name} (${s.percentage})`).join(', ')}` : 'Shareholders: N/A'}

${data.warrants.length > 0 ? `=== WARRANTS ===
${data.warrants.map(w => `${w.ticker}: Exercise RM${w.exercisePrice} | Expiry: ${w.expiryDate} | Premium: ${w.premium} | Ratio: ${w.ratio}`).join('\n')}` : ''}

${data.peerComparison.length > 0 ? `=== PEER COMPARISON (side-by-side) ===
${['Ticker', 'Price', 'PE', 'DY%', 'ROE%', 'EPS', 'PTBV', 'MCap(M)', 'Chg%'].join(' | ')}
${data.peerComparison.map(p => `${p.ticker} | RM${p.price} | ${p.pe} | ${p.dy}% | ${p.roe}% | ${p.eps} | ${p.ptbv}x | ${p.marketCap} | ${p.changePercent}`).join('\n')}` : ''}

Provide a structured briefing:
1. EARNINGS TREND: Is EPS growing or declining? QoQ and YoY direction.
2. FINANCIAL HEALTH: Debt-to-equity ratio? Net debt position? Current ratio? Is the company overleveraged?
3. CASH FLOW QUALITY: Is operating cash flow positive and growing? FCF yield? Cash flow vs reported earnings (quality check)?
4. VALUATION vs SECTOR: PE vs sector avg and peers? Price vs NTA? DY/ROE ranking? Price vs analyst target?
5. DIVIDEND QUALITY: Consecutive years of payment? DPS growth rate? Payout ratio sustainable? FCF coverage?
6. PRICE TREND & MOMENTUM: Price vs SMA(20)/SMA(50)? 30d/90d trend? Volume trend? RSI? Short selling signal?
7. NEWS & ANNOUNCEMENTS: Key Bursa filings? Dividend declarations? Corporate exercises? News sentiment?
8. RETAIL SENTIMENT: i3investor forum mood? Bullish or fearful?
9. ANALYST VIEW: Consensus target price vs current price? Buy/hold/sell split?
10. MACRO & COMMODITY: KLCI trend? Currency impact? OPR sensitivity? Commodity price trend (if relevant)?
11. OWNERSHIP: Major shareholders? Institutional vs retail? EPF/PNB? Index membership (liquidity signal)?
12. INSIDER SIGNAL: Net buying or selling? By whom?
13. WARRANTS: Related warrants? Premium levels?
14. KEY RISKS & CATALYSTS: Downside risks vs upside drivers?`

  try {
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    })
    return result.response?.candidates?.[0]?.content?.parts?.[0]?.text || 'Scout analysis unavailable.'
  } catch (error) {
    console.error('Scout (Gemini) failed:', error)
    return 'Scout analysis unavailable — Gemini error.'
  }
}

// ─────────────────────────────────────────────
// STEP 2: Analyst Debate — 3 perspectives in parallel
// ─────────────────────────────────────────────

interface AnalystPersona {
  name: string
  role: string
  systemPrompt: string
}

function getAnalysts(market: Market): AnalystPersona[] {
  const marketLabel = getMarketLabel(market)
  return [
    {
      name: 'Bull Analyst',
      role: 'Growth & Momentum Advocate',
      systemPrompt: `You are a senior equity analyst with a BULLISH bias for ${marketLabel} stocks. Your job is to build the strongest possible case FOR buying this stock.

Your approach:
- Find every growth catalyst, positive trend, and undervaluation signal
- Interpret ambiguous data optimistically (but don't fabricate)
- Challenge bearish narratives — explain why risks are overblown or priced in
- Highlight momentum, insider buying, positive news themes, sector tailwinds
- Compare favorably to sector peers where possible
- If the stock is genuinely bad, acknowledge it but find any silver lining

Be specific with numbers. Reference the data directly. Write 200-300 words.
End with: CONVICTION: Strong Buy / Moderate Buy / Weak Buy`,
    },
    {
      name: 'Bear Analyst',
      role: 'Risk & Downside Specialist',
      systemPrompt: `You are a senior equity analyst with a BEARISH bias for ${marketLabel} stocks. Your job is to build the strongest possible case AGAINST buying this stock.

Your approach:
- Find every risk, red flag, overvaluation signal, and deteriorating trend
- Interpret ambiguous data pessimistically (but don't fabricate)
- Challenge bullish narratives — explain why catalysts may not materialize
- Highlight declining earnings, insider selling, negative news themes, sector headwinds
- Compare unfavorably to sector peers where possible
- If the stock is genuinely good, acknowledge it but stress what could go wrong

Be specific with numbers. Reference the data directly. Write 200-300 words.
End with: CONVICTION: Strong Avoid / Moderate Avoid / Weak Avoid`,
    },
    {
      name: 'Value Analyst',
      role: 'Intrinsic Value & Margin of Safety Expert',
      systemPrompt: `You are a senior equity analyst focused purely on INTRINSIC VALUE for ${marketLabel} stocks. You are neither bullish nor bearish — you care only about whether the price is right.

Your approach:
- Assess fair value using PE vs sector, Price-to-NTA, dividend yield, earnings power
- Calculate margin of safety: how much discount/premium to fair value?
- Evaluate dividend sustainability and income quality
- Ignore short-term momentum and sentiment — focus on fundamentals
- Compare valuation metrics directly to sector averages and closest peers
- Assess whether current price compensates for the stock's risk level

Be specific with numbers. Reference the data directly. Write 200-300 words.
End with: VALUATION VERDICT: Undervalued / Fair Value / Overvalued (with estimated fair value range if possible)`,
    },
  ]
}

function buildAnalystPrompt(data: TickerData, scoutBriefing: string): string {
  const ph = data.priceHistory
  const sb = data.sectorBenchmark
  const ac = data.analystConsensus

  return `=== STOCK DATA: ${data.ticker} (${data.code}) | ${data.category} ===
Shariah: ${data.shariah ? 'Yes' : 'No'}
Price: ${formatCurrency(data.price, data.market, 3)} (${data.changePercent}) | 52w: ${data.week52} | MCap: ${formatCurrency(data.marketCap, data.market)}M
PE: ${data.pe} | EPS: ${data.eps} | DY: ${data.dy}% | ROE: ${data.roe}% | PTBV: ${data.ptbv}x | NTA: ${formatCurrency(data.nta, data.market)}
${data.technicals ? `RSI: ${data.technicals.rsi14} (${data.technicals.rsiSignal}) | Stoch: ${data.technicals.stochastic14}` : ''}
${ph ? `SMA(20): ${ph.sma20 ?? 'N/A'} | SMA(50): ${ph.sma50 ?? 'N/A'} | 30d: ${ph.priceChange30d} | 90d: ${ph.priceChange90d} | Vol Trend: ${ph.volumeTrend}` : ''}
${sb ? `Sector Avg — PE: ${sb.avgPE} | DY: ${sb.avgDY}% | ROE: ${sb.avgROE}% | Peers: ${sb.peers.slice(0, 5).map(p => `${p.ticker}(PE:${p.pe})`).join(', ')}` : ''}
${formatMacroSection(data)}
${ac ? `Analyst Consensus — TP: ${formatCurrency(ac.targetPrice, data.market)} (${ac.upside}) | Buy:${ac.buyCount} Hold:${ac.holdCount} Sell:${ac.sellCount}` : ''}

Quarterly: ${data.quarterlyResults.map(q => `${q.quarter}: EPS=${q.eps} QoQ=${q.qoq} YoY=${q.yoy}`).join(' | ') || 'N/A'}
Annual: ${data.annualResults.map(a => `${a.year}: EPS=${a.eps} Growth=${a.netGrowth}`).join(' | ') || 'N/A'}
News: ${data.news.length} articles — ${data.news.slice(0, 5).map(n => n.headline).join('; ') || 'None'}
Announcements: ${data.announcements.slice(0, 3).map(a => `[${a.category}] ${a.title}`).join('; ') || 'None'}
${data.cagr ? `CAGR: EPS 3Y=${data.cagr.eps3y} 5Y=${data.cagr.eps5y} | Rev 3Y=${data.cagr.rev3y} 5Y=${data.cagr.rev5y}` : ''}
${data.balanceSheet ? `Balance Sheet: ${data.balanceSheet.debtToEquity > 0 ? `D/E=${data.balanceSheet.debtToEquity} Debt=RM${data.balanceSheet.totalDebt}M Cash=RM${data.balanceSheet.totalCash}M CR=${data.balanceSheet.currentRatio}` : `Equity=RM${data.balanceSheet.totalEquity}M PTBV=${data.ptbv}x (derived)`}` : ''}
${data.cashFlow ? `Cash Flow: OCF=RM${data.cashFlow.operatingCashFlow}M FCF=RM${data.cashFlow.freeCashFlow}M FCFYield=${data.cashFlow.fcfYield}` : ''}
${data.dividendHistory ? `Div History: ${data.dividendHistory.yearsConsecutive}yr consecutive, Growth=${data.dividendHistory.growthRate}, Payout=${data.dividendHistory.payoutRatio}` : ''}
Insiders: ${data.insiderTrades.slice(0, 5).map(t => `${t.type} ${t.shares} by ${t.name}`).join('; ') || 'None'}
${data.shareholders ? `Shareholders: Inst ${data.shareholders.institutionalPct} | Top: ${data.shareholders.topShareholders.slice(0, 3).map(s => `${s.name}(${s.percentage})`).join(', ')}` : ''}
${data.shortSelling ? `Short Selling: ${data.shortSelling.shortVolume.toLocaleString()} shares (${data.shortSelling.percentOfVolume} of vol)` : ''}
${data.indexMembership ? `Indices: ${data.indexMembership.indices.join(', ') || 'None'}` : ''}
Retail Sentiment: ${data.forumPosts.length} forum posts — ${data.forumPosts.slice(0, 3).map(p => `"${p.title}"`).join('; ') || 'None'}
${data.warrants.length > 0 ? `Warrants: ${data.warrants.map(w => `${w.ticker} EP:RM${w.exercisePrice} Prem:${w.premium}`).join(', ')}` : ''}
${data.peerComparison.length > 0 ? `Peers: ${data.peerComparison.map(p => `${p.ticker}(PE:${p.pe} DY:${p.dy}% ROE:${p.roe}%)`).join(', ')}` : ''}
${data.commodities.length > 0 ? `Commodities: ${data.commodities.map(c => `${c.name}=${c.price}${c.unit}(${c.change30d})`).join(', ')}` : ''}

=== SCOUT BRIEFING ===
${scoutBriefing}

Now present your analysis from your assigned perspective.`
}

async function runAnalystDebate(data: TickerData, scoutBriefing: string): Promise<string> {
  const model = scoutAI.getGenerativeModel({ model: 'gemini-2.5-flash' })
  const userPrompt = buildAnalystPrompt(data, scoutBriefing)

  const analysts = getAnalysts(data.market)

  // Run all 3 analysts in parallel
  const analyses = await Promise.allSettled(
    analysts.map(async (analyst) => {
      const result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        systemInstruction: { role: 'system', parts: [{ text: analyst.systemPrompt }] },
      })
      return {
        name: analyst.name,
        role: analyst.role,
        analysis: result.response?.candidates?.[0]?.content?.parts?.[0]?.text || 'Analysis unavailable.',
      }
    })
  )

  const completedAnalyses = analyses
    .filter((r): r is PromiseFulfilledResult<{ name: string; role: string; analysis: string }> => r.status === 'fulfilled')
    .map(r => r.value)

  if (completedAnalyses.length === 0) return 'Analyst debate unavailable — all analysts failed.'

  // Synthesize: moderator identifies consensus and disagreements
  const debateTranscript = completedAnalyses
    .map(a => `=== ${a.name} (${a.role}) ===\n${a.analysis}`)
    .join('\n\n')

  const synthesisPrompt = `You are a neutral debate moderator synthesizing an analyst debate about ${data.ticker} on ${getMarketLabel(data.market)}.

Below are analyses from ${completedAnalyses.length} analysts with deliberately opposing viewpoints.

${debateTranscript}

Produce a structured debate summary (250-400 words):

1. POINTS OF CONSENSUS: Where do all analysts agree? These are high-confidence signals.
2. POINTS OF DISAGREEMENT: Where do they clash? What is each side's strongest argument?
3. KEY UNRESOLVED QUESTIONS: What would need to happen to resolve the disagreements?
4. DEBATE VERDICT: Based on the strength of arguments, which side has the stronger case? Rate overall debate sentiment as: Strongly Bullish / Bullish / Mixed / Bearish / Strongly Bearish.

Be objective. Do not favor any side — evaluate based on quality of evidence cited.`

  try {
    const synthesisResult = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: synthesisPrompt }] }],
    })
    const synthesis = synthesisResult.response?.candidates?.[0]?.content?.parts?.[0]?.text || ''

    return `${debateTranscript}\n\n=== MODERATOR SYNTHESIS ===\n${synthesis}`
  } catch {
    // Return raw debate without synthesis if moderator fails
    return debateTranscript
  }
}

// ─────────────────────────────────────────────
// STEP 3: Judge — make the final call
// ─────────────────────────────────────────────
function buildJudgeSystemPrompt(owned: boolean, market: Market): string {
  const settings = getSettings()

  const base = `You are the Chief Investment Analyst at Flux AI, a Shariah-compliant stock analysis platform for ${getMarketLabel(market)}.

You receive three inputs:
1. Raw stock data (price, fundamentals, technicals, financials, 90-day price history, sector benchmarks, macro indicators, analyst consensus, forum sentiment, news, insider trades)
2. A Scout briefing from a research AI that pre-analyzed all data sources
3. An Analyst Debate — three analysts (Bull, Bear, Value) argued opposing perspectives, followed by a moderator synthesis highlighting consensus, disagreements, and unresolved questions

Your job: weigh all evidence — especially where analysts disagree — and synthesize into a final investment verdict. When analysts clash, explain which side you find more convincing and why.

Analysis Framework:
1. FINANCIAL HEALTH: Debt-to-equity, net debt, current ratio. Is the company solvent? Compare D/E to sector peers.
2. CASH FLOW: OCF positive? FCF yield attractive? Cash flow vs earnings quality? Capex trend?
3. VALUATION: PE vs sector avg and peers. Price vs NTA. Price vs analyst target. Warrant premium.
4. INCOME: DY vs sector, consecutive dividend years, DPS growth, payout ratio, FCF coverage.
5. MOMENTUM: Price vs SMA(20)/SMA(50), 30d/90d trend, RSI, volume, short selling signal.
6. GROWTH: Revenue/earnings trajectory from quarterly & annual data.
7. SENTIMENT: News, ${market === 'bursa' ? 'Bursa announcements' : 'SEC filings'}, retail forum, insider activity, analyst ratings, short selling.
8. OWNERSHIP: Institutional %, ${market === 'bursa' ? 'EPF/PNB presence' : 'major fund holdings'}, index membership (passive fund demand).
9. MACRO: ${market === 'us' ? 'S&P 500/Nasdaq trend, Fed rate, Treasury yield, DXY exposure' : 'KLCI trend, USD/MYR exposure, OPR sensitivity'}, commodity prices (if sector-relevant).
10. RISK: Leverage risk, sector headwinds, macro risks, corporate exercises, earnings quality.
11. POSITION SIZING: User has ${market === 'us' ? formatCurrency(settings.capitalUSD, market) : formatCurrency(settings.capital, market)} capital. ${market === 'us' ? 'Trades in single shares.' : `Lot = ${BURSA_LOT_SIZE} shares.`}
${settings.investmentRules.length > 0 ? `
10. USER RULES CHECK: The user has set personal investment rules. You MUST evaluate each rule and clearly state PASS/FAIL:
${settings.investmentRules.map(r => `   - ${r.label}`).join('\n')}` : ''}

Be specific with numbers. Use sector benchmarks and peer comparison for every evaluation — don't analyze in isolation.`

  if (owned) {
    return `${base}

The user CURRENTLY OWNS this stock. Verdicts:
- SELL = exit now (deteriorating, overvalued)
- HOLD = keep (stable, no reason to sell)
- BUY MORE = add to position (strong opportunity)

Format: terminal-style with > prefix.
End with \`\`\`json block: { "decision": "SELL"|"HOLD"|"BUY MORE", "lots": number|null, "totalCost": number|null, "rationale": "summary", "sentiment": "Positive"|"Neutral"|"Negative", "rsiSignal": "Potential Entry"|"Neutral"|"High Risk/Overbought" }`
  }

  return `${base}

The user does NOT own this stock. Verdicts:
- BUY = worth buying now
- SKIP = don't buy now

Format: terminal-style with > prefix.
End with \`\`\`json block: { "decision": "BUY"|"SKIP", "lots": number|null, "totalCost": number|null, "rationale": "summary", "sentiment": "Positive"|"Neutral"|"Negative", "rsiSignal": "Potential Entry"|"Neutral"|"High Risk/Overbought" }`
}

function buildJudgePrompt(data: TickerData, scoutBriefing: string, debateSummary: string, owned: boolean): string {
  const ownershipLine = owned
    ? 'I CURRENTLY OWN this stock. Should I SELL, HOLD, or BUY MORE?'
    : 'I do NOT own this stock. Should I BUY or SKIP?'

  const tech = data.technicals
  const ph = data.priceHistory
  const sb = data.sectorBenchmark
  const ac = data.analystConsensus

  return `=== RAW STOCK DATA ===
Ticker: ${data.ticker} (${data.code}) | ${data.category}
Shariah: ${data.shariah ? 'Yes' : 'No'}

Price: ${formatCurrency(data.price, data.market, 3)} | Change: ${data.change >= 0 ? '+' : ''}${data.change.toFixed(3)} (${data.changePercent})
Open: ${data.open.toFixed(3)} | High: ${data.high.toFixed(3)} | Low: ${data.low.toFixed(3)}
52w: ${data.week52} | Vol: ${data.volume.toLocaleString()} | MCap: ${formatCurrency(data.marketCap, data.market)}M

PE: ${data.pe} | EPS: ${data.eps} | DY: ${data.dy}% | ROE: ${data.roe}%
NTA: ${formatCurrency(data.nta, data.market)} | PTBV: ${data.ptbv}x | DPS: ${data.dps} sen
${tech ? `RSI: ${tech.rsi14} (${tech.rsiSignal}) | Stoch: ${tech.stochastic14} (${tech.stochasticSignal}) | AvgVol3M: ${tech.avgVolume3m.toLocaleString()} | RelVol: ${tech.relativeVolume}` : ''}

${ph ? `=== PRICE HISTORY ===
SMA(20): ${ph.sma20 ?? 'N/A'} | SMA(50): ${ph.sma50 ?? 'N/A'} | Vol Trend: ${ph.volumeTrend}
30d: ${ph.priceChange30d} | 90d: ${ph.priceChange90d} | AvgVol(20d): ${ph.volumeAvg20?.toLocaleString() ?? 'N/A'}` : ''}

${sb ? `=== SECTOR: ${sb.sector} (${sb.peerCount} peers) ===
Sector PE: ${sb.avgPE} | Sector DY: ${sb.avgDY}% | Sector ROE: ${sb.avgROE}%
Peers: ${sb.peers.slice(0, 5).map(p => `${p.ticker}(PE:${p.pe})`).join(', ')}` : ''}

${formatMacroSection(data)}

${ac ? `=== ANALYST CONSENSUS ===
Target: ${formatCurrency(ac.targetPrice, data.market)} (${ac.upside} upside) | ${ac.numAnalysts} analysts | Buy:${ac.buyCount} Hold:${ac.holdCount} Sell:${ac.sellCount}` : ''}

${data.cagr ? `=== GROWTH RATES (CAGR) ===
EPS: 3Y ${data.cagr.eps3y} | 5Y ${data.cagr.eps5y} | Revenue: 3Y ${data.cagr.rev3y} | 5Y ${data.cagr.rev5y}` : ''}

${data.balanceSheet ? `=== BALANCE SHEET ===
Debt: RM${data.balanceSheet.totalDebt}M | Cash: RM${data.balanceSheet.totalCash}M | Net Debt: RM${data.balanceSheet.netDebt}M | D/E: ${data.balanceSheet.debtToEquity} | CR: ${data.balanceSheet.currentRatio}` : ''}

${data.cashFlow ? `=== CASH FLOW ===
OCF: RM${data.cashFlow.operatingCashFlow}M | FCF: RM${data.cashFlow.freeCashFlow}M | FCF Yield: ${data.cashFlow.fcfYield}
${data.cashFlow.cashFlowTrend.length > 0 ? data.cashFlow.cashFlowTrend.map(t => `${t.year}: OCF=${t.ocf}M FCF=${t.fcf}M`).join(' | ') : ''}` : ''}

${data.dividendHistory ? `=== DIVIDEND HISTORY ===
${data.dividendHistory.yearsConsecutive} consecutive years | Growth: ${data.dividendHistory.growthRate} | Payout: ${data.dividendHistory.payoutRatio}` : ''}

${data.shortSelling ? `=== SHORT SELLING ===
${data.shortSelling.shortVolume.toLocaleString()} shares (${data.shortSelling.percentOfVolume} of volume)` : ''}

${data.indexMembership ? `=== INDEX: ${data.indexMembership.indices.join(', ') || 'Not in major indices'} ===` : ''}

${data.commodities.length > 0 ? `=== COMMODITIES ===
${data.commodities.map(c => `${c.name}: ${c.price} ${c.unit} (${c.change30d})`).join(' | ')}` : ''}

${data.announcements.length > 0 ? `=== BURSA ANNOUNCEMENTS ===
${data.announcements.slice(0, 10).map(a => `[${a.category}] ${a.title} (${a.date})`).join('\n')}` : ''}

${data.shareholders ? `=== OWNERSHIP ===
Institutional: ${data.shareholders.institutionalPct} | Retail: ${data.shareholders.retailPct}
${data.shareholders.topShareholders.slice(0, 10).map(s => `${s.name}: ${s.shares} (${s.percentage}) [${s.type}]`).join('\n')}` : ''}

${data.warrants.length > 0 ? `=== WARRANTS ===
${data.warrants.map(w => `${w.ticker}: EP RM${w.exercisePrice} | Expiry: ${w.expiryDate} | Premium: ${w.premium} | Ratio: ${w.ratio}`).join('\n')}` : ''}

${data.peerComparison.length > 0 ? `=== PEER COMPARISON ===
${'Ticker | Price | PE | DY% | ROE% | EPS | PTBV | MCap(M) | Chg%'}
${data.peerComparison.map(p => `${p.ticker} | RM${p.price} | ${p.pe} | ${p.dy}% | ${p.roe}% | ${p.eps} | ${p.ptbv}x | ${p.marketCap} | ${p.changePercent}`).join('\n')}` : ''}

=== SCOUT INTELLIGENCE BRIEFING ===
${scoutBriefing}

=== ANALYST DEBATE ===
${debateSummary}

=== YOUR TASK ===
${ownershipLine}
The analysts above have debated this stock from opposing perspectives. Weigh their arguments, resolve the disagreements with your own reasoning, and give me your final verdict.`
}

// ─────────────────────────────────────────────
// Main pipeline: Scout → Debate → Judge (streamed)
// ─────────────────────────────────────────────
export async function* streamAnalysis(data: TickerData, owned: boolean): AsyncGenerator<string> {
  // Step 1: Scout gathers intelligence
  yield '> [Scout] Gathering intelligence...\n'
  const scoutBriefing = await scoutAnalysis(data)
  yield '> [Scout] Briefing complete.\n> \n'

  // Step 2: Analyst debate (3 analysts argue in parallel)
  yield '> [Debate] Bull, Bear & Value analysts debating...\n'
  const debateSummary = await runAnalystDebate(data, scoutBriefing)
  yield '> [Debate] Debate concluded.\n> \n> [Judge] Rendering final verdict...\n> \n'

  // Step 3: Judge synthesizes everything (streamed)
  const judge = judgeAI.getGenerativeModel({ model: 'gemini-2.5-pro' })

  const result = await judge.generateContentStream({
    contents: [{ role: 'user', parts: [{ text: buildJudgePrompt(data, scoutBriefing, debateSummary, owned) }] }],
    systemInstruction: { role: 'system', parts: [{ text: buildJudgeSystemPrompt(owned, data.market) }] },
  })

  for await (const chunk of result.stream) {
    const text = chunk.candidates?.[0]?.content?.parts?.[0]?.text
    if (text) yield text
  }
}

// ── Verdict parser (unchanged) ──
const VALID_DECISIONS = new Set(['BUY', 'SKIP', 'SELL', 'HOLD', 'BUY MORE'])

export function parseVerdict(fullText: string): Verdict | null {
  try {
    const jsonMatch = fullText.match(/```json\s*([\s\S]*?)\s*```/)
    if (!jsonMatch) return null
    const parsed = JSON.parse(jsonMatch[1])
    const decision = parsed.decision?.toUpperCase()
    return {
      decision: VALID_DECISIONS.has(decision) ? decision : 'SKIP',
      lots: parsed.lots ?? null,
      totalCost: parsed.totalCost ?? null,
      rationale: parsed.rationale ?? '',
      sentiment: parsed.sentiment ?? 'Neutral',
      rsiSignal: parsed.rsiSignal ?? 'Neutral',
    }
  } catch {
    return null
  }
}
