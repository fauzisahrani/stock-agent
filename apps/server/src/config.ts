import { config as dotenvConfig } from 'dotenv'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dir = typeof import.meta.dirname === 'string'
  ? import.meta.dirname
  : dirname(fileURLToPath(import.meta.url))

const monorepoRoot = resolve(__dir, '../../..')

dotenvConfig({ path: resolve(monorepoRoot, '.env') })

// Resolve Google credentials path
const credentialsRaw = process.env.GOOGLE_APPLICATION_CREDENTIALS || ''
if (credentialsRaw) {
  process.env.GOOGLE_APPLICATION_CREDENTIALS = credentialsRaw.startsWith('/')
    ? credentialsRaw
    : resolve(monorepoRoot, credentialsRaw)
}

export const config = {
  googleProject: process.env.GOOGLE_CLOUD_PROJECT || '',
  googleLocation: process.env.GOOGLE_CLOUD_LOCATION || 'us-central1',
  port: parseInt(process.env.PORT || '3001', 10),
}
