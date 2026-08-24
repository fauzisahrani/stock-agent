import { readFileSync, writeFileSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import type { Favorite } from '@pojie/shared'

const __dir = typeof import.meta.dirname === 'string'
  ? import.meta.dirname
  : dirname(fileURLToPath(import.meta.url))

const FAVORITES_PATH = join(__dir, '../../favorites.json')

export function getFavorites(): Favorite[] {
  try {
    if (!existsSync(FAVORITES_PATH)) return []
    const raw = readFileSync(FAVORITES_PATH, 'utf-8')
    return JSON.parse(raw)
  } catch {
    return []
  }
}

export function addFavorite(fav: Favorite): Favorite[] {
  const favorites = getFavorites()
  if (favorites.some(f => f.ticker === fav.ticker)) return favorites
  favorites.push(fav)
  writeFileSync(FAVORITES_PATH, JSON.stringify(favorites, null, 2))
  return favorites
}

export function removeFavorite(ticker: string): Favorite[] {
  let favorites = getFavorites()
  favorites = favorites.filter(f => f.ticker !== ticker)
  writeFileSync(FAVORITES_PATH, JSON.stringify(favorites, null, 2))
  return favorites
}
