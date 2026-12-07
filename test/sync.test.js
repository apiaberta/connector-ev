import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { EvStation, PostalCache, SyncState } from '../src/db/models.js'
import { syncStatic, syncStatus } from '../src/nap/sync.js'
import { mockNapFetch, readFixture, startTestMongo } from './helpers.js'

let mongo

before(async () => {
  mongo = await startTestMongo()
})

after(async () => {
  await mongo.stop()
})

beforeEach(async () => {
  await Promise.all([
    EvStation.deleteMany({}),
    PostalCache.deleteMany({}),
    SyncState.deleteMany({})
  ])
})

test('static sync upserts stations, maps CP7 via mocked geo, and caches each CP7 once', async () => {
  const { fetchImpl, calls } = mockNapFetch()
  const result = await syncStatic({ fetchImpl })
  assert.equal(result.siteCount, 3)
  assert.equal(result.stations, 3)
  assert.equal(result.publicationTime, '2026-12-07T03:00:04.083Z')

  const fundao = await EvStation.findOne({ id: 'EDP-FND-00017' }).lean()
  assert.equal(fundao.municipality.code, '0504')
  assert.equal(fundao.municipality.name, 'Fundão')
  assert.equal(fundao.district.code, '05')
  assert.equal(fundao.district.name, 'Castelo Branco')
  assert.equal(fundao.location.type, 'Point')
  assert.deepEqual(fundao.location.coordinates, [-7.5008, 40.1375])
  assert.equal(fundao.removed, false)
  assert.equal(fundao.max_power_kw, 50)

  const cached = await PostalCache.find({}).lean()
  assert.equal(cached.length, 3)
  assert.ok(cached.every(c => c.municipality_code))

  const geoCalls = calls.filter(u => u.includes('/postal/'))
  assert.equal(geoCalls.length, 3)

  const again = mockNapFetch()
  await syncStatic({ fetchImpl: again.fetchImpl })
  assert.equal(again.calls.filter(u => u.includes('/postal/')).length, 0)
})

test('status sync merges live status and ad-hoc prices onto existing points', async () => {
  const { fetchImpl } = mockNapFetch()
  await syncStatic({ fetchImpl })
  const result = await syncStatus({ fetchImpl })
  assert.equal(result.points, 4)
  assert.equal(result.publicationTime, '2026-12-07T07:10:05.175Z')

  const fundao = await EvStation.findOne({ id: 'EDP-FND-00017' }).lean()
  assert.equal(fundao.available_count, 1)
  assert.equal(fundao.total_count, 2)
  const dc = fundao.points.find(p => p.id === 'FND-00017-1')
  assert.equal(dc.status, 'available')
  assert.equal(dc.price.price_per_kwh, 0.25)
  assert.equal(dc.price.flat_rate, 0.40)
  assert.ok(dc.status_updated_at)

  const amd = await EvStation.findOne({ id: 'EZC-AMD-00051' }).lean()
  assert.equal(amd.points[0].status, 'outOfOrder')
  assert.equal(amd.available_count, 0)
})

test('static sync marks sites missing from the feed as removed', async () => {
  const first = mockNapFetch()
  await syncStatic({ fetchImpl: first.fetchImpl })
  const second = mockNapFetch({ staticXml: readFixture('static-removed.xml') })
  const result = await syncStatic({ fetchImpl: second.fetchImpl })
  assert.equal(result.removed, 2)
  assert.equal(await EvStation.countDocuments({ removed: true }), 2)
  const kept = await EvStation.findOne({ id: 'EDP-FND-00017' }).lean()
  assert.equal(kept.removed, false)
})

test('fetch falls back to the second host after the first fails', async () => {
  const { fetchImpl, calls } = mockNapFetch({ failHosts: ['pgm.mobie.pt'] })
  const result = await syncStatic({ fetchImpl, retries: 1 })
  assert.equal(result.siteCount, 3)
  assert.ok(calls.some(u => u.includes('pgm.mobie.pt')))
  assert.ok(calls.some(u => u.includes('ev-nap.mobie.pt')))
  assert.ok(result.url.includes('ev-nap.mobie.pt'))
})
