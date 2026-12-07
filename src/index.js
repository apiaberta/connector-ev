import mongoose from 'mongoose'
import cron from 'node-cron'
import { buildApp } from './app.js'
import {
  CRON_TZ,
  MONGO_URI,
  PORT,
  STATIC_CRON,
  STATUS_CRON,
  assertSafeMongoUri
} from './config.js'
import { fetchAndStore, initializeTariffs } from './connector.js'
import { OMIE, Tariff, EvStation } from './db/models.js'
import { shouldRunStaticOnStartup, syncStatic, syncStatus } from './nap/sync.js'

assertSafeMongoUri()

const app = await buildApp()

await mongoose.connect(MONGO_URI)
app.log.info('Connected to MongoDB')

await app.listen({ port: PORT, host: '0.0.0.0' })
app.log.info(`connector-ev listening on port ${PORT}`)

cron.schedule('30 13 * * *', async () => {
  app.log.info('Starting OMIE data fetch (day-ahead prices)...')
  try {
    const result = await fetchAndStore()
    app.log.info({ result }, 'OMIE data fetch complete')
  } catch (err) {
    app.log.error({ err }, 'OMIE data fetch failed')
  }
}, { timezone: CRON_TZ })

cron.schedule(STATIC_CRON, async () => {
  app.log.info('Starting MOBI.E static infrastructure sync...')
  try {
    const result = await syncStatic({ logger: app.log })
    app.log.info({ result }, 'MOBI.E static sync complete')
  } catch (err) {
    app.log.error({ err }, 'MOBI.E static sync failed')
  }
}, { timezone: CRON_TZ })

cron.schedule(STATUS_CRON, async () => {
  app.log.info('Starting MOBI.E live status sync...')
  try {
    const result = await syncStatus({ logger: app.log })
    app.log.info({ result }, 'MOBI.E status sync complete')
  } catch (err) {
    app.log.error({ err }, 'MOBI.E status sync failed')
  }
}, { timezone: CRON_TZ })

setImmediate(async () => {
  try {
    const tariffCount = await Tariff.countDocuments()
    if (tariffCount === 0) {
      app.log.info('No tariffs found — initializing CEME tariff database...')
      const result = await initializeTariffs()
      app.log.info({ result }, 'CEME tariffs initialized')
    }

    const today = new Date().toISOString().split('T')[0]
    const hasOMIE = await OMIE.findOne({ date: today })
    if (!hasOMIE) {
      app.log.info('No OMIE data for today — running initial fetch...')
      fetchAndStore()
        .then(r => app.log.info({ result: r }, 'Initial OMIE fetch complete'))
        .catch(err => app.log.error({ err }, 'Initial OMIE fetch failed'))
    }

    if (await shouldRunStaticOnStartup()) {
      app.log.info('No EV stations — running initial MOBI.E static + status sync')
      syncStatic({ logger: app.log })
        .then(() => syncStatus({ logger: app.log }))
        .then(r => app.log.info({ result: r }, 'Initial MOBI.E sync complete'))
        .catch(err => app.log.error({ err }, 'Initial MOBI.E sync failed'))
    } else {
      const staleStatus = await EvStation.findOne({
        removed: { $ne: true },
        $or: [{ status_synced_at: null }, { status_synced_at: { $lt: new Date(Date.now() - 20 * 60 * 1000) } }]
      }).select('_id').lean()
      if (staleStatus) {
        app.log.info('EV status older than 20 min — refreshing')
        syncStatus({ logger: app.log })
          .then(r => app.log.info({ result: r }, 'Startup status sync complete'))
          .catch(err => app.log.error({ err }, 'Startup status sync failed'))
      }
    }
  } catch (err) {
    app.log.error({ err }, 'Startup jobs failed')
  }
})
