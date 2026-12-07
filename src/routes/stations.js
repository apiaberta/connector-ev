import { QUERY_MAX_TIME_MS, SOURCE_NAME } from '../config.js'
import { EvStation, SyncState, SYNC_STATE_ID } from '../db/models.js'
import { attribution, formatOperator, formatStation } from '../format.js'
import {
  QueryError,
  buildStationFilter,
  parsePageLimit
} from '../query.js'

function timed (query) {
  return typeof query.maxTimeMS === 'function' ? query.maxTimeMS(QUERY_MAX_TIME_MS) : query
}

async function publicationTimes () {
  const state = await SyncState.findById(SYNC_STATE_ID).lean()
  return {
    static_publication_time: state?.static_publication_time || null,
    status_publication_time: state?.status_publication_time || null
  }
}

function envelope (data, { page, limit, total, publicationTime, extraMeta } = {}) {
  return {
    meta: {
      page,
      limit,
      total,
      pages: Math.ceil((total || 0) / (limit || 1)),
      ...extraMeta
    },
    data,
    attribution: attribution(publicationTime)
  }
}

export async function stationRoutes (app) {
  app.get('/ev/stations', {
    schema: {
      description: 'Postos de carregamento MOBI.E / NAP Portugal, com estado ao vivo',
      tags: ['EV'],
      querystring: {
        type: 'object',
        properties: {
          municipality: { type: 'string', description: 'Código INE do concelho (4 dígitos, vários separados por vírgula)' },
          district: { type: 'string', description: 'Código INE do distrito (2 dígitos, vários separados por vírgula)' },
          operator: { type: 'string', description: 'Código ou nome do operador' },
          min_power: { type: 'number', description: 'Potência máxima mínima do posto (kW)' },
          connector: { type: 'string', description: 'Tipo de conector (ex. iec62196T2, iec62196T2COMBO)' },
          status: { type: 'string', enum: ['available'], description: 'available = pelo menos um ponto livre' },
          lat: { type: 'number' },
          lon: { type: 'number' },
          radius: { type: 'number', description: 'Raio em km (com lat e lon)' },
          bbox: { type: 'string', description: 'minLon,minLat,maxLon,maxLat' },
          page: { type: 'integer', default: 1, minimum: 1 },
          limit: { type: 'integer', default: 20, minimum: 1, maximum: 100 }
        }
      }
    }
  }, async (req, reply) => {
    try {
      const { page, limit, skip } = parsePageLimit(req.query)
      const { filter, geo } = buildStationFilter(req.query)
      const pub = await publicationTimes()
      const publicationTime = pub.status_publication_time || pub.static_publication_time

      if (geo.near) {
        const maxDistance = geo.near.radiusKm * 1000
        const pipeline = [
          {
            $geoNear: {
              near: { type: 'Point', coordinates: [geo.near.lon, geo.near.lat] },
              distanceField: 'distance_m',
              maxDistance,
              spherical: true,
              query: filter,
              key: 'location'
            }
          },
          { $skip: skip },
          { $limit: limit }
        ]
        const [rows, countRows] = await Promise.all([
          EvStation.aggregate(pipeline),
          EvStation.aggregate([
            {
              $geoNear: {
                near: { type: 'Point', coordinates: [geo.near.lon, geo.near.lat] },
                distanceField: 'distance_m',
                maxDistance,
                spherical: true,
                query: filter,
                key: 'location'
              }
            },
            { $count: 'n' }
          ])
        ])
        const total = countRows[0]?.n || 0
        return envelope(
          rows.map(d => formatStation(d, { distanceKm: d.distance_m / 1000, detailed: false })),
          { page, limit, total, publicationTime }
        )
      }

      const [rows, total] = await Promise.all([
        timed(EvStation.find(filter).sort({ id: 1 }).skip(skip).limit(limit)).lean(),
        timed(EvStation.countDocuments(filter))
      ])
      return envelope(
        rows.map(d => formatStation(d, { detailed: false })),
        { page, limit, total, publicationTime }
      )
    } catch (err) {
      if (err instanceof QueryError) {
        return reply.code(err.statusCode).send({ error: err.message, attribution: attribution(null) })
      }
      throw err
    }
  })

  app.get('/ev/stations/:id', {
    schema: {
      description: 'Detalhe de um posto (pontos, conectores e estado)',
      tags: ['EV']
    }
  }, async (req, reply) => {
    const doc = await timed(EvStation.findOne({ id: req.params.id })).lean()
    const pub = await publicationTimes()
    const publicationTime = pub.status_publication_time || pub.static_publication_time
    if (!doc) {
      return reply.code(404).send({
        error: 'Station not found',
        id: req.params.id,
        attribution: attribution(publicationTime)
      })
    }
    return {
      data: formatStation(doc, { detailed: true }),
      attribution: attribution(publicationTime)
    }
  })

  app.get('/ev/operators', {
    schema: {
      description: 'Operadores OPC com contagem de postos',
      tags: ['EV']
    }
  }, async () => {
    const pub = await publicationTimes()
    const rows = await EvStation.aggregate([
      { $match: { removed: { $ne: true }, 'operator.code': { $nin: [null, ''] } } },
      {
        $group: {
          _id: '$operator.code',
          name: { $first: '$operator.name' },
          url: { $first: '$operator.url' },
          phone: { $first: '$operator.phone' },
          stations: { $sum: 1 }
        }
      },
      { $sort: { stations: -1, name: 1 } }
    ])
    return {
      data: rows.map(formatOperator),
      meta: { total: rows.length },
      attribution: attribution(pub.status_publication_time || pub.static_publication_time)
    }
  })
}

export { SOURCE_NAME }
