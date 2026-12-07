import { SOURCE_NAME } from './config.js'

export function attribution (publicationTime) {
  return {
    source: SOURCE_NAME,
    publication_time: publicationTime || null
  }
}

function coords (doc) {
  const c = doc.location?.coordinates
  if (!Array.isArray(c) || c.length < 2) return null
  return { lat: c[1], lon: c[0] }
}

export function formatPoint (p) {
  return {
    id: p.id,
    external_id: p.external_id || null,
    green_energy: Boolean(p.green_energy),
    status: p.status || null,
    status_updated_at: p.status_updated_at || null,
    price: p.price
      ? {
          currency: p.price.currency || 'EUR',
          price_per_kwh: p.price.price_per_kwh ?? null,
          price_per_minute: p.price.price_per_minute ?? null,
          flat_rate: p.price.flat_rate ?? null
        }
      : null,
    connectors: (p.connectors || []).map(c => ({
      type: c.type || null,
      current: c.current || null,
      format: c.format || null,
      power_kw: c.power_kw ?? null,
      voltage: c.voltage ?? null,
      current_a: c.current_a ?? null
    }))
  }
}

export function formatStation (doc, { distanceKm, detailed = true } = {}) {
  const loc = coords(doc)
  const out = {
    id: doc.id,
    name: doc.name || null,
    address: {
      street: doc.address?.street || null,
      postal_code: doc.address?.postal_code || null,
      city: doc.address?.city || null
    },
    location: loc,
    operator: {
      name: doc.operator?.name || null,
      code: doc.operator?.code || null,
      url: doc.operator?.url || null,
      phone: doc.operator?.phone || null
    },
    opening_hours: doc.opening_hours || null,
    auth_methods: doc.auth_methods || [],
    green_energy: Boolean(doc.green_energy),
    last_updated: doc.last_updated || null,
    municipality: {
      code: doc.municipality?.code || null,
      name: doc.municipality?.name || null
    },
    district: {
      code: doc.district?.code || null,
      name: doc.district?.name || null
    },
    max_power_kw: doc.max_power_kw ?? null,
    connector_types: doc.connector_types || [],
    available_count: doc.available_count ?? 0,
    total_count: doc.total_count ?? (doc.points || []).length
  }
  if (distanceKm != null) out.distance_km = Math.round(distanceKm * 1000) / 1000
  if (detailed) out.points = (doc.points || []).map(formatPoint)
  return out
}

export function formatOperator (row) {
  return {
    code: row._id || row.code || null,
    name: row.name || null,
    url: row.url || null,
    phone: row.phone || null,
    stations: row.stations || 0
  }
}
