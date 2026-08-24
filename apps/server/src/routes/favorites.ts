import { Hono } from 'hono'
import { getFavorites, addFavorite, removeFavorite } from '../services/favorites'

const favorites = new Hono()

favorites.get('/favorites', (c) => {
  return c.json(getFavorites())
})

favorites.post('/favorites', async (c) => {
  const body = await c.req.json()
  const updated = addFavorite(body)
  return c.json(updated)
})

favorites.delete('/favorites/:ticker', (c) => {
  const ticker = c.req.param('ticker')
  const updated = removeFavorite(ticker)
  return c.json(updated)
})

export { favorites }
