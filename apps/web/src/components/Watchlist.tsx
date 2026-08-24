'use client'

import { useState, useEffect } from 'react'
import { getFavorites, removeFavorite } from '@/lib/api'
import type { Favorite } from '@pojie/shared'

interface WatchlistProps {
  onSelect: (ticker: string) => void
  activeTicker: string | null
  refreshKey?: number
  onClose?: () => void
}

function parseSector(category: string): string {
  const cleaned = category.replace(/,\s*(Main|ACE|Leap)\s*Market/i, '').trim()
  const map: Record<string, string> = {
    construction: 'Construction', technology: 'Technology', software: 'Technology',
    telecommunications: 'Telco', banking: 'Finance', finance: 'Finance',
    food: 'Consumer', consumer: 'Consumer', healthcare: 'Healthcare',
    plantation: 'Plantation', property: 'Property', energy: 'Energy',
    industrial: 'Industrial', transportation: 'Transport', utilities: 'Utilities', reit: 'REITs',
  }
  const lower = cleaned.toLowerCase()
  for (const [key, label] of Object.entries(map)) {
    if (lower.includes(key)) return label
  }
  return cleaned.split(' ')[0] || 'Others'
}

export function Watchlist({ onSelect, activeTicker, refreshKey, onClose }: WatchlistProps) {
  const [favorites, setFavorites] = useState<Favorite[]>([])

  useEffect(() => {
    getFavorites().then(setFavorites).catch(() => {})
  }, [refreshKey])

  const handleRemove = async (ticker: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const updated = await removeFavorite(ticker)
    setFavorites(updated)
  }

  const grouped = favorites.reduce<Record<string, Favorite[]>>((acc, fav) => {
    const sector = parseSector(fav.sector)
    if (!acc[sector]) acc[sector] = []
    acc[sector].push(fav)
    return acc
  }, {})

  const sectors = Object.keys(grouped).sort()

  return (
    <div className="h-full flex flex-col">
      <div className="h-[49px] px-4 flex items-center justify-between border-b border-gray-200 dark:border-slate-800 shrink-0">
        <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">Watchlist</span>
        {onClose && (
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300">&times;</button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {favorites.length === 0 ? (
          <div className="p-4 text-center">
            <p className="text-xs text-slate-400">No favorites yet</p>
            <p className="text-[10px] text-slate-400 mt-1">Star a stock to add it here</p>
          </div>
        ) : (
          sectors.map(sector => (
            <div key={sector}>
              <div className="px-4 py-1.5 bg-gray-50 dark:bg-slate-950 text-[10px] font-semibold text-slate-400 uppercase tracking-widest sticky top-0">
                {sector}
              </div>
              {grouped[sector].map(fav => (
                <div
                  key={fav.ticker}
                  onClick={() => onSelect(fav.ticker)}
                  role="button"
                  className={`px-4 py-2.5 flex items-center justify-between cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-slate-800 ${
                    activeTicker === fav.ticker ? 'bg-gray-50 dark:bg-slate-800 border-l-2 border-emerald-500' : ''
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{fav.ticker}</div>
                    <div className="text-[10px] text-slate-400 truncate max-w-[130px]">{fav.name}</div>
                  </div>
                  <button
                    onClick={(e) => handleRemove(fav.ticker, e)}
                    className="text-slate-300 dark:text-slate-700 hover:text-red-400 dark:hover:text-red-400 text-sm p-0.5"
                    title="Remove"
                  >
                    &times;
                  </button>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
