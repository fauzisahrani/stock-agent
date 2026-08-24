import type { Settings, SearchResult, Favorite, Market } from '@pojie/shared'

export async function searchTickers(query: string, market: Market = 'bursa'): Promise<SearchResult[]> {
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&market=${market}`)
  if (!res.ok) return []
  return res.json()
}

export async function getSettings(): Promise<Settings> {
  const res = await fetch('/api/settings')
  return res.json()
}

export async function updateSettings(settings: Partial<Settings>): Promise<Settings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  })
  return res.json()
}

export async function getFavorites(): Promise<Favorite[]> {
  const res = await fetch('/api/favorites')
  if (!res.ok) return []
  return res.json()
}

export async function addFavorite(fav: Favorite): Promise<Favorite[]> {
  const res = await fetch('/api/favorites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fav),
  })
  return res.json()
}

export async function removeFavorite(ticker: string): Promise<Favorite[]> {
  const res = await fetch(`/api/favorites/${encodeURIComponent(ticker)}`, {
    method: 'DELETE',
  })
  return res.json()
}
