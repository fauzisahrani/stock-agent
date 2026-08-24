'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { searchTickers } from '@/lib/api'
import { isBlocked } from '@pojie/shared'
import type { SearchResult, Market } from '@pojie/shared'

interface TickerSearchProps {
  onSelect: (ticker: string, market: Market) => void
  onBlocked: (reason: string) => void
  market: Market
  onMarketChange: (market: Market) => void
}

export function TickerSearch({ onSelect, onBlocked, market, onMarketChange }: TickerSearchProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const timerRef = useRef<NodeJS.Timeout | null>(null)
  const selectedRef = useRef('')
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    setQuery('')
    setResults([])
    setIsOpen(false)
    selectedRef.current = ''
  }, [market])

  useEffect(() => {
    if (query === selectedRef.current) return
    if (query.length < 2) { setResults([]); setIsOpen(false); return }
    if (isBlocked(query)) { onBlocked(`"${query}" is a non-Shariah instrument`); setResults([]); setIsOpen(false); return }

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      setIsLoading(true)
      const data = await searchTickers(query, market)
      setResults(data)
      setIsOpen(data.length > 0)
      setIsLoading(false)
    }, 300)

    return () => { if (timerRef.current) clearTimeout(timerRef.current) }
  }, [query, market, onBlocked])

  const handleSelect = useCallback((result: SearchResult) => {
    selectedRef.current = result.ticker
    setQuery(result.ticker)
    setResults([])
    setIsOpen(false)
    onSelect(result.ticker, market)
  }, [onSelect, market])

  const handleChange = (value: string) => {
    const upper = value.toUpperCase()
    if (upper !== selectedRef.current) {
      selectedRef.current = ''
    }
    setQuery(upper)
  }

  return (
    <div className="relative w-full flex items-center gap-1.5 sm:gap-2" ref={containerRef}>
      {/* Market toggle */}
      <div className="flex bg-gray-100 dark:bg-slate-800 rounded-lg p-0.5 shrink-0">
        <button
          onClick={() => onMarketChange('bursa')}
          className={`px-2 sm:px-2.5 py-1.5 text-[10px] sm:text-[11px] font-semibold rounded-md transition-colors ${
            market === 'bursa'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          Bursa
        </button>
        <button
          onClick={() => onMarketChange('us')}
          className={`px-2 sm:px-2.5 py-1.5 text-[10px] sm:text-[11px] font-semibold rounded-md transition-colors ${
            market === 'us'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300'
          }`}
        >
          US
        </button>
      </div>

      {/* Search input */}
      <div className="relative flex-1 min-w-0">
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          type="text"
          value={query}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={market === 'us' ? 'Search US ticker...' : 'Search Bursa ticker...'}
          className="w-full pl-9 pr-4 py-2 bg-gray-100 dark:bg-slate-800 border border-transparent focus:border-emerald-500 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-colors"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
        {isLoading && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">
            <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          </div>
        )}
      </div>

      {/* Dropdown results — fixed on mobile for better touch targets */}
      {isOpen && results.length > 0 && (
        <ul className="absolute z-50 left-0 right-0 top-full mt-1 bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-lg overflow-hidden shadow-lg max-h-72 overflow-y-auto">
          {results.map((r) => (
            <li key={r.ticker}>
              <button
                onClick={() => handleSelect(r)}
                className="w-full px-3 py-3 sm:py-2.5 text-left hover:bg-gray-50 dark:hover:bg-slate-800 active:bg-gray-100 dark:active:bg-slate-700 flex justify-between items-center text-sm transition-colors"
              >
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">{r.ticker}</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-slate-400 uppercase">{r.market || market}</span>
                </div>
                <span className="text-xs text-slate-400 truncate ml-2 max-w-[150px]">{r.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
