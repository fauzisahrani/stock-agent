import { Hono } from 'hono'
import { getSettings, updateSettings } from '../services/settings'

const settings = new Hono()

settings.get('/settings', (c) => {
  return c.json(getSettings())
})

settings.put('/settings', async (c) => {
  const body = await c.req.json()
  const updated = updateSettings(body)
  return c.json(updated)
})

export { settings }
