import {
  GEO_BASE_URL,
  GEO_CONCURRENCY,
  NAP_RETRIES,
  NAP_STATIC_PATH,
  NAP_STATUS_PATH,
  NAP_STATIC_TIMEOUT_MS,
  NAP_STATUS_TIMEOUT_MS,
  UPSERT_BATCH_SIZE,
  napUrls
} from '../config.js'
import { EvStation, SyncState, SYNC_STATE_ID } from '../db/models.js'
import { attachGeo, resolvePostalCodes } from '../geo.js'
import { fetchWithFallback } from '../http.js'
import { parseStaticXml, parseStatusXml } from './parse.js'

function generationId (date = new Date()) {
  return date.toISOString()
}

function locationOf (site) {
  if (site.lat == null || site.lon == null) return undefined
  if (!Number.isFinite(site.lat) || !Number.isFinite(site.lon)) return undefined
  return { type: 'Point', coordinates: [site.lon, site.lat] }
}

function mergePointStatus (incoming, previous = []) {
  const prev = new Map((previous || []).map(p => [p.id, p]))
  return incoming.map(p => {
    const old = prev.get(p.id)
    if (!old) return p
    return {
      ...p,
      status: old.status ?? p.status,
      price: old.price ?? p.price,
      status_updated_at: old.status_updated_at ?? p.status_updated_at
    }
  })
}

function stationDoc (site, generation, syncedAt) {
  const loc = locationOf(site)
  return {
    id: site.id,
    name: site.name,
    address: site.address,
    ...(loc ? { location: loc } : { location: undefined }),
    operator: site.operator,
    opening_hours: site.opening_hours,
    auth_methods: site.auth_methods,
    green_energy: site.green_energy,
    last_updated: site.last_updated ? new Date(site.last_updated) : null,
    municipality: site.municipality,
    district: site.district,
    points: site.points,
    max_power_kw: site.max_power_kw,
    connector_types: site.connector_types,
    total_count: site.total_count,
    available_count: site.points.filter(p => p.status === 'available').length,
    removed: false,
    static_generation: generation,
    static_synced_at: syncedAt,
    updated_at: syncedAt
  }
}

async function flushSites (batch, { generation, syncedAt, fetchImpl, logger, EvStationModel }) {
  if (!batch.length) return
  const postalMap = await resolvePostalCodes(
    batch.map(s => s.address?.postal_code),
    { fetchImpl, logger }
  )
  const existing = await EvStationModel.find({ id: { $in: batch.map(s => s.id) } })
    .select('id points')
    .lean()
  const prev = new Map(existing.map(d => [d.id, d.points]))

  const ops = batch.map(raw => {
    const withGeo = attachGeo(raw, postalMap)
    withGeo.points = mergePointStatus(withGeo.points, prev.get(withGeo.id))
    withGeo.total_count = withGeo.points.length
    const doc = stationDoc(withGeo, generation, syncedAt)
    const $set = { ...doc }
    if (!$set.location) delete $set.location
    return {
      updateOne: {
        filter: { id: doc.id },
        update: { $set },
        upsert: true
      }
    }
  })
  await EvStationModel.bulkWrite(ops, { ordered: false })
}

export async function streamBody (res) {
  if (!res?.body) {
    if (typeof res?.text === 'function') return res.text()
    throw new Error('Response has no body')
  }
  return res.body
}

export async function syncStatic ({
  fetchImpl = globalThis.fetch,
  urls = napUrls(NAP_STATIC_PATH),
  timeoutMs = NAP_STATIC_TIMEOUT_MS,
  retries = NAP_RETRIES,
  logger,
  EvStationModel = EvStation,
  SyncStateModel = SyncState
} = {}) {
  const started = new Date()
  const generation = generationId(started)
  await SyncStateModel.updateOne(
    { _id: SYNC_STATE_ID },
    { $set: { last_static_attempt: started } },
    { upsert: true }
  )

  try {
    const { res, url } = await fetchWithFallback(urls, { timeoutMs, retries, fetchImpl, logger })
    let publicationTime = null
    let siteCount = 0
    let batch = []
    let chain = Promise.resolve()

    const parsed = await parseStaticXml(await streamBody(res), {
      onPublicationTime (t) { publicationTime = t },
      onSite (site) {
        if (!site.id) return
        siteCount++
        batch.push(site)
        if (batch.length >= UPSERT_BATCH_SIZE) {
          const slice = batch
          batch = []
          chain = chain.then(() => flushSites(slice, {
            generation, syncedAt: started, fetchImpl, logger, EvStationModel
          }))
        }
      }
    })
    publicationTime = publicationTime || parsed.publicationTime
    if (batch.length) {
      const slice = batch
      batch = []
      chain = chain.then(() => flushSites(slice, {
        generation, syncedAt: started, fetchImpl, logger, EvStationModel
      }))
    }
    await chain

    const marked = await EvStationModel.updateMany(
      { static_generation: { $ne: generation }, removed: { $ne: true } },
      { $set: { removed: true, updated_at: started } }
    )

    const [stations, operators, pointsAgg] = await Promise.all([
      EvStationModel.countDocuments({ removed: { $ne: true } }),
      EvStationModel.distinct('operator.code', { removed: { $ne: true }, 'operator.code': { $nin: [null, ''] } }),
      EvStationModel.aggregate([
        { $match: { removed: { $ne: true } } },
        { $group: { _id: null, n: { $sum: { $size: { $ifNull: ['$points', []] } } } } }
      ])
    ])

    await SyncStateModel.updateOne(
      { _id: SYNC_STATE_ID },
      {
        $set: {
          last_static_success: started,
          last_static_error: null,
          static_publication_time: publicationTime,
          static_host: url,
          stations,
          operators: operators.length,
          points: pointsAgg[0]?.n || 0
        }
      },
      { upsert: true }
    )

    logger?.info?.({ siteCount, stations, removed: marked.modifiedCount, publicationTime, url }, 'EV static sync complete')
    return {
      kind: 'static',
      siteCount,
      stations,
      removed: marked.modifiedCount,
      publicationTime,
      url
    }
  } catch (err) {
    await SyncStateModel.updateOne(
      { _id: SYNC_STATE_ID },
      { $set: { last_static_error: String(err.message || err).slice(0, 2000) } },
      { upsert: true }
    )
    throw err
  }
}

function applyPointStatus (points, updates, statusAt) {
  for (const p of points) {
    const u = updates.get(p.id)
    if (!u) continue
    p.status = u.status
    if (u.price) p.price = u.price
    p.status_updated_at = statusAt
  }
}

function pointsPlain (points) {
  return (points || []).map(p => (typeof p.toObject === 'function' ? p.toObject() : { ...p }))
}

export async function syncStatus ({
  fetchImpl = globalThis.fetch,
  urls = napUrls(NAP_STATUS_PATH),
  timeoutMs = NAP_STATUS_TIMEOUT_MS,
  retries = NAP_RETRIES,
  logger,
  EvStationModel = EvStation,
  SyncStateModel = SyncState
} = {}) {
  const started = new Date()
  await SyncStateModel.updateOne(
    { _id: SYNC_STATE_ID },
    { $set: { last_status_attempt: started } },
    { upsert: true }
  )

  try {
    const { res, url } = await fetchWithFallback(urls, { timeoutMs, retries, fetchImpl, logger })
    let publicationTime = null
    const bySite = new Map()

    const parsed = await parseStatusXml(await streamBody(res), {
      onPublicationTime (t) { publicationTime = t },
      onPoint (row) {
        let map = bySite.get(row.site_id)
        if (!map) {
          map = new Map()
          bySite.set(row.site_id, map)
        }
        map.set(row.point_id, row)
      }
    })
    publicationTime = publicationTime || parsed.publicationTime

    const ids = [...bySite.keys()]
    let updated = 0
    for (let i = 0; i < ids.length; i += UPSERT_BATCH_SIZE) {
      const slice = ids.slice(i, i + UPSERT_BATCH_SIZE)
      const docs = await EvStationModel.find({ id: { $in: slice } }).lean()
      const ops = []
      for (const doc of docs) {
        const updates = bySite.get(doc.id)
        if (!updates) continue
        const points = pointsPlain(doc.points)
        applyPointStatus(points, updates, started)
        ops.push({
          updateOne: {
            filter: { _id: doc._id },
            update: {
              $set: {
                points,
                available_count: points.filter(p => p.status === 'available').length,
                total_count: points.length,
                status_synced_at: started,
                updated_at: started
              }
            }
          }
        })
      }
      if (ops.length) {
        await EvStationModel.bulkWrite(ops, { ordered: false })
        updated += ops.length
      }
    }

    await SyncStateModel.updateOne(
      { _id: SYNC_STATE_ID },
      {
        $set: {
          last_status_success: started,
          last_status_error: null,
          status_publication_time: publicationTime,
          status_host: url
        }
      },
      { upsert: true }
    )

    logger?.info?.({ sites: bySite.size, updated, publicationTime, url }, 'EV status sync complete')
    return {
      kind: 'status',
      sites: bySite.size,
      points: parsed.pointCount,
      updated,
      publicationTime,
      url
    }
  } catch (err) {
    await SyncStateModel.updateOne(
      { _id: SYNC_STATE_ID },
      { $set: { last_status_error: String(err.message || err).slice(0, 2000) } },
      { upsert: true }
    )
    throw err
  }
}

export async function shouldRunStaticOnStartup (EvStationModel = EvStation) {
  const count = await EvStationModel.estimatedDocumentCount()
  return count === 0
}

export { GEO_BASE_URL, GEO_CONCURRENCY }
