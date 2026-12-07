import { GEO_BASE_URL, GEO_CONCURRENCY, GEO_TIMEOUT_MS } from './config.js'
import { PostalCache } from './db/models.js'
import { fetchJson } from './http.js'
import { normalizeCp7 } from './nap/parse.js'

function mapGeoPayload (data) {
  if (!data || typeof data !== 'object') return null
  const municipality_code = data.codigoineMunicipio || data.municipality_code || null
  const district_code = data.codigoineDistrito || data.district_code || null
  const municipality_name = data.Concelho || data.concelho || data.municipality_name || null
  const district_name = data.Distrito || data.distrito || data.district_name || null
  if (!municipality_code && !district_code && !municipality_name) return null
  return {
    municipality_code: municipality_code ? String(municipality_code).padStart(4, '0') : null,
    municipality_name: municipality_name || null,
    district_code: district_code ? String(district_code).padStart(2, '0') : (municipality_code ? String(municipality_code).slice(0, 2) : null),
    district_name: district_name || null
  }
}

export function postalUrl (cp7, base = GEO_BASE_URL) {
  return `${base.replace(/\/$/, '')}/postal/${encodeURIComponent(cp7)}`
}

async function lookupRemote (cp7, { fetchImpl, baseUrl, timeoutMs, logger }) {
  try {
    const data = await fetchJson(postalUrl(cp7, baseUrl), { fetchImpl, timeoutMs })
    return mapGeoPayload(data)
  } catch (err) {
    logger?.warn?.({ err, cp7 }, 'CP7 geo lookup failed')
    return null
  }
}

/**
 * Resolve unique CP7 codes to INE municipality/district, caching each code once.
 */
export async function resolvePostalCodes (codes, {
  fetchImpl = globalThis.fetch,
  baseUrl = GEO_BASE_URL,
  concurrency = GEO_CONCURRENCY,
  timeoutMs = GEO_TIMEOUT_MS,
  logger,
  PostalCacheModel = PostalCache
} = {}) {
  const unique = [...new Set((codes || []).map(normalizeCp7).filter(Boolean))]
  const map = new Map()
  if (!unique.length) return map

  const cached = await PostalCacheModel.find({ cp7: { $in: unique } }).lean()
  for (const row of cached) {
    map.set(row.cp7, row.missing
      ? null
      : {
          municipality_code: row.municipality_code,
          municipality_name: row.municipality_name,
          district_code: row.district_code,
          district_name: row.district_name
        })
  }

  const missing = unique.filter(c => !map.has(c))
  let i = 0
  async function worker () {
    while (i < missing.length) {
      const cp7 = missing[i++]
      const geo = await lookupRemote(cp7, { fetchImpl, baseUrl, timeoutMs, logger })
      map.set(cp7, geo)
      await PostalCacheModel.updateOne(
        { cp7 },
        {
          $set: {
            cp7,
            municipality_code: geo?.municipality_code || null,
            municipality_name: geo?.municipality_name || null,
            district_code: geo?.district_code || null,
            district_name: geo?.district_name || null,
            resolved_at: new Date(),
            missing: !geo
          }
        },
        { upsert: true }
      )
    }
  }

  const n = Math.max(1, Math.min(concurrency, missing.length))
  await Promise.all(Array.from({ length: n }, () => worker()))
  return map
}

export function attachGeo (site, postalMap) {
  const cp7 = normalizeCp7(site.address?.postal_code)
  const geo = cp7 ? postalMap.get(cp7) : null
  return {
    ...site,
    municipality: {
      code: geo?.municipality_code || null,
      name: geo?.municipality_name || site.address?.city || null
    },
    district: {
      code: geo?.district_code || null,
      name: geo?.district_name || null
    }
  }
}
