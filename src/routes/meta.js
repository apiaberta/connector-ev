import { SOURCE_NAME, SOURCE_META_URLS, STATIC_CRON, STATUS_CRON } from '../config.js'
import { Tariff, OMIE, EvStation, SyncState, SYNC_STATE_ID } from '../db/models.js'
import { attribution } from '../format.js'
import { SERVICE_NAME, SERVICE_VERSION } from '../version.js'

export async function metaRoutes (app) {
  app.get('/meta', async () => {
    const lastOMIE = await OMIE.findOne().sort({ updated_at: -1 })
    const tariffCount = await Tariff.countDocuments()
    const omieRecords = await OMIE.countDocuments()
    const stations = await EvStation.countDocuments({ removed: { $ne: true } })
    const state = await SyncState.findById(SYNC_STATE_ID).lean()

    return {
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      sources: {
        omie: 'https://www.omie.es (OMIE Iberian spot market)',
        cemes: 'Manual entry from CEME websites and reports',
        stations: SOURCE_NAME
      },
      description: 'EV charging prices and MOBI.E station locations/status in Portugal',
      last_updated: state?.last_status_success || lastOMIE?.updated_at || null,
      record_count: {
        tariffs: tariffCount,
        omie_prices: omieRecords,
        stations
      },
      update_frequency: `OMIE: daily at 13:30 PT; stations: static ${STATIC_CRON} ${'Europe/Lisbon'}, status ${STATUS_CRON}`,
      attribution: attribution(state?.status_publication_time || state?.static_publication_time)
    }
  })

  app.get('/ev/meta', {
    schema: {
      description: 'Metadata and stats for the EV connector',
      tags: ['EV']
    }
  }, async () => {
    const [tariffCount, omieCount, lastOmie, stations, operators, pointsAgg, state] = await Promise.all([
      Tariff.countDocuments(),
      OMIE.countDocuments(),
      OMIE.findOne().sort({ updated_at: -1 }).select('updated_at date').lean(),
      EvStation.countDocuments({ removed: { $ne: true } }),
      EvStation.distinct('operator.code', { removed: { $ne: true }, 'operator.code': { $nin: [null, ''] } }),
      EvStation.aggregate([
        { $match: { removed: { $ne: true } } },
        { $group: { _id: null, n: { $sum: { $size: { $ifNull: ['$points', []] } } } } }
      ]),
      SyncState.findById(SYNC_STATE_ID).lean()
    ])

    return {
      connector: SERVICE_NAME,
      version: SERVICE_VERSION,
      description: 'EV charging tariffs (CEME), OMIE spot prices, and MOBI.E charging stations for Portugal',
      source: SOURCE_NAME,
      sources: [
        'https://www.erse.pt (CEME tariffs)',
        'https://www.omie.es (spot prices)',
        SOURCE_NAME,
        ...SOURCE_META_URLS
      ],
      update_freq: `Spot prices: daily 13:30 Europe/Lisbon; stations: static ${STATIC_CRON} Europe/Lisbon; status ${STATUS_CRON}`,
      endpoints: [
        { path: '/v1/ev/tariffs', description: 'CEME charging tariffs' },
        { path: '/v1/ev/tariffs/cheapest', description: 'Rank cheapest CEME tariffs for a given kWh' },
        { path: '/v1/ev/omie/current', description: 'Current OMIE spot price' },
        { path: '/v1/ev/omie/today', description: 'OMIE electricity spot prices (hourly/quarter)' },
        { path: '/v1/ev/stations', description: 'Charging stations with live status and filters' },
        { path: '/v1/ev/stations/:id', description: 'Station detail (points, connectors, status, price)' },
        { path: '/v1/ev/operators', description: 'Operators with station counts' },
        { path: '/v1/ev/meta', description: 'Connector metadata' }
      ],
      stats: {
        tariffs: tariffCount,
        spot_records: omieCount,
        last_spot_sync: lastOmie?.updated_at ?? null,
        last_spot_date: lastOmie?.date ?? null,
        stations,
        operators: operators.length,
        points: pointsAgg[0]?.n || 0,
        last_static_sync: state?.last_static_success ?? null,
        last_status_sync: state?.last_status_success ?? null,
        static_publication_time: state?.static_publication_time ?? null,
        status_publication_time: state?.status_publication_time ?? null
      },
      attribution: attribution(state?.status_publication_time || state?.static_publication_time)
    }
  })
}
