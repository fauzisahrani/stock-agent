import { Hono } from 'hono'
import type { Market } from '@pojie/shared'
import { searchKlse } from '../scrapers/klsescreener'
import { searchFinviz } from '../scrapers/finviz'

const search = new Hono()

search.get('/search', async (c) => {
  const query = c.req.query('q') || ''
  const market = (c.req.query('market') || 'bursa') as Market

  if (query.length < 2) return c.json([])

  if (market === 'us') {
    const results = await searchFinviz(query)
    return c.json(results)
  }

  const results = await searchKlse(query)
  return c.json(results)
})

export { search }
