import { readFileSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import type { Settings } from '@pojie/shared'
import { DEFAULT_SETTINGS } from '@pojie/shared'

const __dir = typeof import.meta.dirname === 'string'
  ? import.meta.dirname
  : dirname(fileURLToPath(import.meta.url))

const SETTINGS_PATH = join(__dir, '../../settings.json')

export function getSettings(): Settings {
  try {
    const raw = readFileSync(SETTINGS_PATH, 'utf-8')
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function updateSettings(partial: Partial<Settings>): Settings {
  const current = getSettings()
  const updated = { ...current, ...partial }
  writeFileSync(SETTINGS_PATH, JSON.stringify(updated, null, 2))
  return updated
}
