export const PORT = parseInt(process.env.PORT || '3004', 10)
export const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/apiaberta-ev'

export const SOURCE_NAME = 'MOBI.E / NAP Portugal (IMT)'
export const SOURCE_META_URLS = [
  'https://nap-portugal.imt-ip.pt/nap/multimodalsupplydetail/148',
  'https://nap-portugal.imt-ip.pt/nap/multimodalsupplydetail/149'
]

export const NAP_STATIC_PATH = '/integration/nap/evChargingInfra'
export const NAP_STATUS_PATH = '/integration/nap/evActualStatus'

export const NAP_HOSTS = splitList(
  process.env.NAP_HOSTS,
  ['https://pgm.mobie.pt', 'https://ev-nap.mobie.pt']
)

export const STATIC_CRON = process.env.STATIC_CRON || '0 4 * * *'
export const STATUS_CRON = process.env.STATUS_CRON || '*/7 * * * *'
export const CRON_TZ = process.env.CRON_TZ || 'Europe/Lisbon'

export const NAP_STATIC_TIMEOUT_MS = positiveInt(process.env.NAP_STATIC_TIMEOUT_MS, 10 * 60 * 1000)
export const NAP_STATUS_TIMEOUT_MS = positiveInt(process.env.NAP_STATUS_TIMEOUT_MS, 2 * 60 * 1000)
export const NAP_RETRIES = positiveInt(process.env.NAP_RETRIES, 2)
export const UPSERT_BATCH_SIZE = positiveInt(process.env.UPSERT_BATCH_SIZE, 50)

/** Public or internal geo connector base (no trailing slash). */
export const GEO_BASE_URL = (process.env.GEO_BASE_URL || 'https://api.apiaberta.pt/v1/geo').replace(/\/$/, '')
export const GEO_CONCURRENCY = positiveInt(process.env.GEO_CONCURRENCY, 2)
export const GEO_TIMEOUT_MS = positiveInt(process.env.GEO_TIMEOUT_MS, 8_000)

export const DEFAULT_LIMIT = 20
export const MAX_LIMIT = 100
export const QUERY_MAX_TIME_MS = positiveInt(process.env.QUERY_MAX_TIME_MS, 5_000)

export const USER_AGENT = process.env.USER_AGENT || 'apiaberta-connector-ev/1.1 (+https://api.apiaberta.pt)'

function positiveInt (value, fallback) {
  const n = parseInt(value, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function splitList (value, fallback) {
  if (!value) return fallback
  const parts = String(value).split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean)
  return parts.length ? parts : fallback
}

export function isLocalMongoUri (uri) {
  if (!uri) return true
  try {
    const parsed = new URL(uri)
    const host = parsed.hostname || ''
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === 'mongo'
  } catch {
    return /localhost|127\.0\.0\.1|::1/.test(uri)
  }
}

export function assertSafeMongoUri (uri = MONGO_URI, env = process.env.NODE_ENV) {
  if (env === 'production') return
  if (!isLocalMongoUri(uri)) {
    throw new Error(`Refusing non-local MONGO_URI in ${env || 'non-production'} (tests/dev never touch production DBs)`)
  }
}

export function napUrls (path) {
  return NAP_HOSTS.map(host => `${host}${path}`)
}
