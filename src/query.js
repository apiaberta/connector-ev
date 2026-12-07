import { DEFAULT_LIMIT, MAX_LIMIT } from './config.js'

export class QueryError extends Error {
  constructor (message, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

export function parsePageLimit (query = {}) {
  const parsedPage = Number.parseInt(query.page, 10)
  const parsedLimit = Number.parseInt(query.limit, 10)
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1
  let limit = Number.isFinite(parsedLimit) ? parsedLimit : DEFAULT_LIMIT
  if (limit < 1) limit = 1
  if (limit > MAX_LIMIT) limit = MAX_LIMIT
  return { page, limit, skip: (page - 1) * limit }
}

function csvCodes (raw, width) {
  if (raw == null || raw === '') return []
  return String(raw)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => width ? s.padStart(width, '0') : s)
}

function parseNumber (raw, name) {
  if (raw == null || raw === '') return null
  const n = Number.parseFloat(raw)
  if (!Number.isFinite(n)) throw new QueryError(`Invalid ${name}`)
  return n
}

export function parseBbox (raw) {
  if (raw == null || raw === '') return null
  const parts = String(raw).split(',').map(s => Number.parseFloat(s.trim()))
  if (parts.length !== 4 || parts.some(n => !Number.isFinite(n))) {
    throw new QueryError('bbox must be minLon,minLat,maxLon,maxLat')
  }
  const [minLon, minLat, maxLon, maxLat] = parts
  return { minLon, minLat, maxLon, maxLat }
}

export function bboxPolygon ({ minLon, minLat, maxLon, maxLat }) {
  return {
    type: 'Polygon',
    coordinates: [[
      [minLon, minLat],
      [maxLon, minLat],
      [maxLon, maxLat],
      [minLon, maxLat],
      [minLon, minLat]
    ]]
  }
}

export function parseGeoQuery (query = {}) {
  const lat = parseNumber(query.lat, 'lat')
  const lon = parseNumber(query.lon, 'lon')
  const radius = parseNumber(query.radius, 'radius')
  if ((lat != null || lon != null || radius != null) && (lat == null || lon == null || radius == null)) {
    throw new QueryError('lat, lon and radius are required together')
  }
  if (lat != null && (lat < -90 || lat > 90)) throw new QueryError('lat out of range')
  if (lon != null && (lon < -180 || lon > 180)) throw new QueryError('lon out of range')
  if (radius != null && radius <= 0) throw new QueryError('radius must be > 0')
  const bbox = parseBbox(query.bbox)
  if (lat != null && bbox) throw new QueryError('Use either lat/lon/radius or bbox, not both')
  return {
    near: lat != null ? { lat, lon, radiusKm: radius } : null,
    bbox
  }
}

export function buildStationFilter (query = {}) {
  const filter = { removed: { $ne: true } }

  const municipalities = csvCodes(query.municipality, 4)
  if (municipalities.length === 1) filter['municipality.code'] = municipalities[0]
  else if (municipalities.length > 1) filter['municipality.code'] = { $in: municipalities }

  const districts = csvCodes(query.district, 2)
  if (districts.length === 1) filter['district.code'] = districts[0]
  else if (districts.length > 1) filter['district.code'] = { $in: districts }

  if (query.operator) {
    const op = String(query.operator).trim()
    filter.$or = [
      { 'operator.code': new RegExp(`^${escapeRegex(op)}$`, 'i') },
      { 'operator.name': new RegExp(escapeRegex(op), 'i') }
    ]
  }

  const minPower = parseNumber(query.min_power, 'min_power')
  if (minPower != null) filter.max_power_kw = { $gte: minPower }

  if (query.connector) {
    filter.connector_types = query.connector
  }

  if (query.status === 'available') {
    filter.available_count = { $gt: 0 }
  }

  const geo = parseGeoQuery(query)
  if (geo.bbox) {
    filter.location = { $geoWithin: { $geometry: bboxPolygon(geo.bbox) } }
  }

  return { filter, geo }
}

function escapeRegex (value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function haversineKm (lat1, lon1, lat2, lon2) {
  const toRad = d => d * Math.PI / 180
  const R = 6371
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
