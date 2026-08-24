import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { config } from './config'
import { search } from './routes/search'
import { settings } from './routes/settings'
import { analyze } from './routes/analyze'
import { favorites } from './routes/favorites'
import { closeBrowser } from './scrapers/browser'

const app = new Hono()

app.use('*', cors({ origin: '*' }))

app.route('/api', search)
app.route('/api', settings)
app.route('/api', analyze)
app.route('/api', favorites)

app.get('/health', (c) => c.json({ status: 'ok' }))

serve({ fetch: app.fetch, hostname: '0.0.0.0', port: config.port }, () => {
  console.log(`Server running on http://0.0.0.0:${config.port}`)
})

process.on('SIGINT', async () => {
  await closeBrowser()
  process.exit(0)
})
process.on('SIGTERM', async () => {
  await closeBrowser()
  process.exit(0)
})
