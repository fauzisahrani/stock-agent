'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import { TickerSearch } from '@/components/TickerSearch'
import { ShariahBanner } from '@/components/ShariahBanner'
import { DataGrid } from '@/components/DataGrid'
import { AiVerdict } from '@/components/AiVerdict'
import { Sidebar } from '@/components/Sidebar'
import { ThemeToggle } from '@/components/ThemeToggle'
import { useAnalysis } from '@/hooks/useAnalysis'
import { addFavorite, removeFavorite, getFavorites } from '@/lib/api'
import type { Market } from '@pojie/shared'

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])
  return isMobile
}

export default function Home() {
  const analysis = useAnalysis()
  const isMobile = useIsMobile()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [isFaved, setIsFaved] = useState(false)
  const [owned, setOwned] = useState(false)
  const [pendingTicker, setPendingTicker] = useState<string | null>(null)
  const [watchlistRefresh, setWatchlistRefresh] = useState(0)
  const [market, setMarket] = useState<Market>('bursa')
  const favsRef = useRef<Set<string>>(new Set())

  // Load favorites and keep in sync
  useEffect(() => {
    getFavorites().then(favs => {
      favsRef.current = new Set(favs.map(f => f.ticker))
    }).catch(() => {})
  }, [watchlistRefresh])

  // Open sidebar by default on desktop only
  useEffect(() => {
    if (!isMobile) setSidebarOpen(true)
  }, [isMobile])

  const startAnalysis = useCallback((ticker: string, isOwned: boolean) => {
    setPendingTicker(null)
    analysis.analyze(ticker, isOwned, market)
  }, [analysis, market])

  const handleSelect = useCallback((ticker: string, selectedMarket?: Market) => {
    setIsFaved(favsRef.current.has(ticker))
    setOwned(false)
    if (selectedMarket) setMarket(selectedMarket)
    setPendingTicker(ticker)
    analysis.reset()
    if (isMobile) setSidebarOpen(false)
  }, [analysis, isMobile])

  const handleMarketChange = useCallback((newMarket: Market) => {
    setMarket(newMarket)
    setPendingTicker(null)
    analysis.reset()
  }, [analysis])

  const handleBlocked = () => {}

  const handleFavorite = async () => {
    if (!analysis.metadata) return
    const d = analysis.metadata
    if (isFaved) {
      await removeFavorite(d.ticker)
      favsRef.current.delete(d.ticker)
      setIsFaved(false)
    } else {
      await addFavorite({ ticker: d.ticker, name: d.name || d.ticker, code: d.code, sector: d.category, market: d.market || market })
      favsRef.current.add(d.ticker)
      setIsFaved(true)
    }
    setWatchlistRefresh(prev => prev + 1)
  }

  const handleDashboard = useCallback(() => {
    analysis.reset()
    setPendingTicker(null)
    setIsFaved(false)
    setOwned(false)
  }, [analysis])

  const activeTicker = analysis.metadata?.ticker ?? null
  const activeCategory = analysis.metadata?.category?.split(',')[0] ?? null

  return (
    <div className="flex flex-col h-[100dvh] overflow-hidden bg-gray-50 dark:bg-slate-950">
      {/* Header */}
      <header className="h-[52px] flex items-center gap-2 sm:gap-3 px-3 sm:px-4 bg-white dark:bg-slate-900 shrink-0 z-20">
        {/* Left: logo + sidebar toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="w-7 h-7 bg-emerald-600 rounded-md flex items-center justify-center">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="white" className="w-4 h-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18L9 11.25l4.306 4.307a11.95 11.95 0 015.814-5.519l2.74-1.22m0 0l-5.94-2.28m5.94 2.28l-2.28 5.941" />
            </svg>
          </div>
          <span className="text-sm font-bold text-slate-800 dark:text-slate-100 tracking-wide hidden sm:block">Flux AI</span>
          <div className="w-px h-5 bg-gray-200 dark:bg-slate-700 mx-1 hidden sm:block" />
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-1 text-slate-400 hover:text-emerald-500 transition-colors rounded"
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4.5 h-4.5">
              {sidebarOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25H12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
              )}
            </svg>
          </button>
        </div>

        {/* Center: search bar */}
        <div className="flex-1 min-w-0">
          <div className="w-full max-w-lg mx-auto">
            <TickerSearch onSelect={handleSelect} onBlocked={handleBlocked} market={market} onMarketChange={handleMarketChange} />
          </div>
        </div>

        {/* Right: theme toggle */}
        <div className="shrink-0">
          <ThemeToggle />
        </div>
      </header>

      {/* Below header: sidebar + content */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Mobile overlay backdrop */}
        {isMobile && sidebarOpen && (
          <div
            className="absolute inset-0 bg-black/40 z-20 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <Sidebar
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onSelectTicker={(ticker, tickerMarket) => handleSelect(ticker, tickerMarket)}
          onDashboard={handleDashboard}
          activeTicker={activeTicker}
          watchlistRefresh={watchlistRefresh}
          isMobile={isMobile}
        />

        {/* Main content */}
        <main className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6">
          <div className="max-w-3xl mx-auto space-y-3">

            {/* Stock title bar */}
            {activeTicker && (
              <div className="flex items-center justify-between pt-1 sm:pt-2">
                <div>
                  {analysis.metadata?.name && analysis.metadata.name !== activeTicker && (
                    <h2 className="text-base sm:text-lg font-bold text-slate-800 dark:text-slate-100">{analysis.metadata.name}</h2>
                  )}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold">{activeTicker}</span>
                    {analysis.metadata?.code && analysis.metadata.code !== activeTicker && (
                      <span className="text-xs text-slate-400">({analysis.metadata.code})</span>
                    )}
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-slate-400 uppercase">{analysis.metadata?.market || market}</span>
                  </div>
                  {activeCategory && <p className="text-[10px] sm:text-xs text-slate-400 mt-0.5">{activeCategory}</p>}
                </div>
                <button
                  onClick={handleFavorite}
                  className={`text-2xl transition-colors ${isFaved ? 'text-yellow-400' : 'text-slate-300 dark:text-slate-600 hover:text-yellow-400'}`}
                >
                  {isFaved ? '\u2605' : '\u2606'}
                </button>
              </div>
            )}

            {/* Ownership toggle */}
            {pendingTicker && analysis.status === 'idle' && (
              <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-800 rounded-lg p-3 sm:p-4">
                <div className="text-sm text-slate-500 mb-3 text-center">
                  Analyzing{' '}
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">{pendingTicker}</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-slate-400 uppercase ml-2">{market}</span>
                </div>
                <div className="flex items-center justify-center gap-3 mb-3">
                  <span className={`text-xs ${!owned ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-400'}`}>Don&apos;t Own</span>
                  <button
                    onClick={() => setOwned(!owned)}
                    className={`relative w-11 h-6 rounded-full transition-colors ${owned ? 'bg-emerald-600' : 'bg-gray-300 dark:bg-slate-700'}`}
                  >
                    <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${owned ? 'translate-x-5' : 'translate-x-0.5'}`} />
                  </button>
                  <span className={`text-xs ${owned ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-400'}`}>I Own This</span>
                </div>
                <p className="text-center text-[10px] text-slate-400 mb-3">
                  {owned ? 'AI will advise: SELL, HOLD, or BUY MORE' : 'AI will advise: BUY or SKIP'}
                </p>
                <button
                  onClick={() => startAnalysis(pendingTicker, owned)}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white rounded-lg font-semibold text-sm transition-colors"
                >
                  Run Analysis
                </button>
              </div>
            )}

            <ShariahBanner shariah={analysis.metadata?.shariah ?? null} />
            <DataGrid data={analysis.metadata} />
            <AiVerdict status={analysis.status} streamedText={analysis.streamedText} error={analysis.error} verdict={analysis.verdict} ticker={activeTicker} />

            {/* Empty state */}
            {analysis.status === 'idle' && !pendingTicker && (
              <div className="flex flex-col items-center justify-center py-8 sm:py-12">
                <div className="w-14 h-14 sm:w-16 sm:h-16 mx-auto mb-4 bg-emerald-100 dark:bg-emerald-950/40 rounded-2xl flex items-center justify-center">
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-7 h-7 sm:w-8 sm:h-8 text-emerald-500">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 18L9 11.25l4.306 4.307a11.95 11.95 0 015.814-5.519l2.74-1.22m0 0l-5.94-2.28m5.94 2.28l-2.28 5.941" />
                  </svg>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-800 dark:text-slate-100 mb-2">Welcome to Flux AI</h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mb-6 text-center max-w-sm px-4">
                  AI-powered Shariah stock analysis for Bursa Malaysia and US markets
                </p>
                <div className="w-full max-w-xs space-y-3">
                  <Step n={1} title="Pick a market" desc="Toggle between Bursa and US in the search bar" />
                  <Step n={2} title="Search a company" desc="Type a ticker or company name" />
                  <Step n={3} title="Get AI verdict" desc="BUY, SKIP, SELL, HOLD, or BUY MORE with reasoning" />
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}

function Step({ n, title, desc }: { n: number; title: string; desc: string }) {
  return (
    <div className="flex items-start gap-3 text-left">
      <div className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-950/40 flex items-center justify-center shrink-0 mt-0.5">
        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{n}</span>
      </div>
      <div>
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{title}</p>
        <p className="text-xs text-slate-400">{desc}</p>
      </div>
    </div>
  )
}
