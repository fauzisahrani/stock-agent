'use client'

import { useState, useEffect } from 'react'
import { AsbTracker } from '@/components/AsbTracker'
import { getFavorites, removeFavorite } from '@/lib/api'
import type { Favorite, Market } from '@pojie/shared'

interface SidebarProps {
  isOpen: boolean
  onClose: () => void
  onSelectTicker: (ticker: string, market?: Market) => void
  onDashboard: () => void
  activeTicker: string | null
  watchlistRefresh: number
  isMobile?: boolean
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

function FavItem({ fav, activeTicker, onSelect, onRemove }: { fav: Favorite; activeTicker: string | null; onSelect: (t: string, m?: Market) => void; onRemove: (t: string, e: React.MouseEvent) => void }) {
  return (
    <div
      onClick={() => onSelect(fav.ticker, fav.market)}
      role="button"
      className={`px-4 py-2.5 flex items-center justify-between cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-slate-800 active:bg-gray-100 dark:active:bg-slate-700 ${
        activeTicker === fav.ticker ? 'bg-emerald-50 dark:bg-emerald-950/30 border-l-2 border-emerald-500' : ''
      }`}
    >
      <div>
        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[130px]">{fav.name !== fav.ticker ? fav.name : fav.ticker}</div>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span className="text-[10px] text-slate-400">{fav.ticker}</span>
        </div>
      </div>
      <button
        onClick={(e) => onRemove(fav.ticker, e)}
        className="text-slate-300 dark:text-slate-700 hover:text-red-400 dark:hover:text-red-400 text-sm p-1"
        title="Remove"
      >
        &times;
      </button>
    </div>
  )
}

export function Sidebar({ isOpen, onClose, onSelectTicker, onDashboard, activeTicker, watchlistRefresh, isMobile }: SidebarProps) {
  const [favorites, setFavorites] = useState<Favorite[]>([])

  useEffect(() => {
    getFavorites().then(setFavorites).catch(() => {})
  }, [watchlistRefresh])

  const handleRemove = async (ticker: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const updated = await removeFavorite(ticker)
    setFavorites(updated)
  }

  const handleSelect = (ticker: string, market?: Market) => {
    onSelectTicker(ticker, market)
  }

  // Split by market first, then group by sector within each
  const bursaFavs = favorites.filter(f => !f.market || f.market === 'bursa')
  const usFavs = favorites.filter(f => f.market === 'us')

  const groupBySector = (favs: Favorite[]) => {
    const grouped = favs.reduce<Record<string, Favorite[]>>((acc, fav) => {
      const sector = parseSector(fav.sector)
      if (!acc[sector]) acc[sector] = []
      acc[sector].push(fav)
      return acc
    }, {})
    return Object.keys(grouped).sort().map(sector => ({ sector, items: grouped[sector] }))
  }

  const bursaGroups = groupBySector(bursaFavs)
  const usGroups = groupBySector(usFavs)

  // Mobile: slide-over drawer with fixed position
  // Desktop: inline sidebar
  const mobileClasses = isMobile
    ? `fixed inset-y-0 left-0 z-30 transform transition-transform duration-200 ease-in-out ${isOpen ? 'translate-x-0' : '-translate-x-full'}`
    : `transition-all duration-200 overflow-hidden ${isOpen ? 'w-60' : 'w-0'}`

  return (
    <aside className={`h-full flex flex-col shrink-0 bg-white dark:bg-slate-900 border-r border-gray-100 dark:border-slate-800/50 ${mobileClasses}`}>
      <div className="w-60 h-full flex flex-col">
        {/* Mobile close button */}
        {isMobile && (
          <div className="flex items-center justify-between px-3 pt-3 pb-1 shrink-0">
            <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Flux AI</span>
            <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Capital card */}
        {!isMobile && <div className="h-2 shrink-0" />}
        <div className="px-3 pb-3 shrink-0">
          <div className="bg-emerald-600 rounded-lg p-3">
            <AsbTracker />
          </div>
        </div>

        {/* Dashboard nav */}
        <div className="px-3 pb-2 shrink-0">
          <button
            onClick={() => onDashboard()}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors ${
              !activeTicker
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30'
                : 'text-slate-500 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-800'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
            </svg>
            Dashboard
          </button>
        </div>

        {/* Watchlist */}
        <div className="flex-1 flex flex-col min-h-0">
          <div className="px-4 py-1.5 shrink-0">
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest">Watchlist</span>
          </div>

          <div className="flex-1 overflow-y-auto">
            {favorites.length === 0 ? (
              <div className="px-4 py-6 text-center">
                <p className="text-[11px] text-slate-400">No favorites yet</p>
                <p className="text-[10px] text-slate-300 dark:text-slate-600 mt-1">Star a stock to save it here</p>
              </div>
            ) : (
              <>
                {bursaGroups.length > 0 && (
                  <>
                    <div className="px-4 py-1.5 bg-emerald-50 dark:bg-emerald-950/20 text-[9px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest sticky top-0 z-10">Bursa</div>
                    {bursaGroups.map(({ sector, items }) => (
                      <div key={`bursa-${sector}`}>
                        <div className="px-4 py-1 bg-gray-50 dark:bg-slate-950/50 text-[9px] font-semibold text-slate-400 uppercase tracking-widest">{sector}</div>
                        {items.map(fav => <FavItem key={fav.ticker} fav={fav} activeTicker={activeTicker} onSelect={handleSelect} onRemove={handleRemove} />)}
                      </div>
                    ))}
                  </>
                )}
                {usGroups.length > 0 && (
                  <>
                    <div className="px-4 py-1.5 bg-blue-50 dark:bg-blue-950/20 text-[9px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-widest sticky top-0 z-10">US Market</div>
                    {usGroups.map(({ sector, items }) => (
                      <div key={`us-${sector}`}>
                        <div className="px-4 py-1 bg-gray-50 dark:bg-slate-950/50 text-[9px] font-semibold text-slate-400 uppercase tracking-widest">{sector}</div>
                        {items.map(fav => <FavItem key={fav.ticker} fav={fav} activeTicker={activeTicker} onSelect={handleSelect} onRemove={handleRemove} />)}
                      </div>
                    ))}
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 shrink-0">
          <p className="text-[10px] text-slate-300 dark:text-slate-700 text-center">Flux AI v1.0</p>
        </div>
      </div>
    </aside>
  )
}
