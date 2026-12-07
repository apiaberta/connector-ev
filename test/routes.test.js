import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { Tariff, EvStation } from '../src/db/models.js'
import { initializeTariffs } from '../src/connector.js'
import { syncStatic, syncStatus } from '../src/nap/sync.js'
import { mockNapFetch, startTestApp } from './helpers.js'

let ctx

before(async () => {
  ctx = await startTestApp()
})

after(async () => {
  await ctx.close()
})

beforeEach(async () => {
  await EvStation.deleteMany({})
  const { fetchImpl } = mockNapFetch()
  await syncStatic({ fetchImpl })
  await syncStatus({ fetchImpl })
})

test('GET /health stays up independently of station data', async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/health' })
  assert.equal(res.statusCode, 200)
  const body = res.json()
  assert.equal(body.status, 'ok')
  assert.equal(body.service, 'connector-ev')
})

test('GET /ev/stations paginates and includes MOBI.E attribution', async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/ev/stations?page=1&limit=2' })
  assert.equal(res.statusCode, 200)
  const body = res.json()
  assert.equal(body.meta.total, 3)
  assert.equal(body.meta.page, 1)
  assert.equal(body.meta.limit, 2)
  assert.equal(body.meta.pages, 2)
  assert.equal(body.data.length, 2)
  assert.equal(body.attribution.source, 'MOBI.E / NAP Portugal (IMT)')
  assert.equal(body.attribution.publication_time, '2026-12-07T07:10:05.175Z')
})

test('filters: municipality, district, operator, min_power, connector, status', async () => {
  const byMuni = await ctx.app.inject({ method: 'GET', url: '/ev/stations?municipality=0504' })
  assert.equal(byMuni.json().data.length, 1)
  assert.equal(byMuni.json().data[0].id, 'EDP-FND-00017')

  const multi = await ctx.app.inject({ method: 'GET', url: '/ev/stations?municipality=0504,1115' })
  assert.equal(multi.json().meta.total, 2)

  const dist = await ctx.app.inject({ method: 'GET', url: '/ev/stations?district=11' })
  assert.equal(dist.json().data[0].id, 'EZC-AMD-00051')

  const op = await ctx.app.inject({ method: 'GET', url: '/ev/stations?operator=EDP' })
  assert.equal(op.json().data[0].operator.code, 'EDP')

  const power = await ctx.app.inject({ method: 'GET', url: '/ev/stations?min_power=100' })
  assert.equal(power.json().data[0].id, 'SGM-GMR-00022')

  const conn = await ctx.app.inject({ method: 'GET', url: '/ev/stations?connector=iec62196T2COMBO' })
  assert.ok(conn.json().data.every(s => s.connector_types.includes('iec62196T2COMBO')))

  const avail = await ctx.app.inject({ method: 'GET', url: '/ev/stations?status=available' })
  assert.ok(avail.json().data.every(s => s.available_count > 0))
  assert.ok(avail.json().data.find(s => s.id === 'EDP-FND-00017'))
  assert.ok(!avail.json().data.find(s => s.id === 'EZC-AMD-00051'))
})

test('lat+lon+radius sorts by distance and returns distance_km', async () => {
  const res = await ctx.app.inject({
    method: 'GET',
    url: '/ev/stations?lat=40.1375&lon=-7.5008&radius=20'
  })
  assert.equal(res.statusCode, 200)
  const body = res.json()
  assert.equal(body.data.length, 1)
  assert.equal(body.data[0].id, 'EDP-FND-00017')
  assert.ok(body.data[0].distance_km < 0.05)
})

test('bbox filters stations inside the box', async () => {
  const res = await ctx.app.inject({
    method: 'GET',
    url: '/ev/stations?bbox=-8,40,-7,41'
  })
  assert.equal(res.json().data[0].id, 'EDP-FND-00017')
})

test('GET /ev/stations/:id returns points, connectors and status', async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/ev/stations/EDP-FND-00017' })
  assert.equal(res.statusCode, 200)
  const { data, attribution } = res.json()
  assert.equal(data.id, 'EDP-FND-00017')
  assert.equal(data.points.length, 2)
  assert.equal(data.points[0].status, 'available')
  assert.equal(data.points[0].connectors[0].current, 'DC')
  assert.equal(data.points[0].price.price_per_kwh, 0.25)
  assert.equal(attribution.source, 'MOBI.E / NAP Portugal (IMT)')
})

test('GET /ev/stations/:id 404', async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/ev/stations/NOPE' })
  assert.equal(res.statusCode, 404)
  assert.ok(res.json().attribution)
})

test('GET /ev/operators lists station counts', async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/ev/operators' })
  const body = res.json()
  assert.ok(body.data.find(o => o.code === 'EDP' && o.stations === 1))
  assert.equal(body.meta.total, 3)
  assert.equal(body.attribution.source, 'MOBI.E / NAP Portugal (IMT)')
})

test('GET /ev/meta includes new endpoints and sync times', async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/ev/meta' })
  const body = res.json()
  assert.equal(body.source, 'MOBI.E / NAP Portugal (IMT)')
  assert.ok(body.endpoints.some(e => e.path === '/v1/ev/stations'))
  assert.ok(body.endpoints.some(e => e.path === '/v1/ev/operators'))
  assert.equal(body.stats.stations, 3)
  assert.ok(body.stats.last_static_sync)
  assert.ok(body.stats.last_status_sync)
  assert.equal(body.attribution.source, 'MOBI.E / NAP Portugal (IMT)')
})

test('GET /ev/tariffs and /ev/omie still work', async () => {
  await initializeTariffs()
  await Tariff.countDocuments()
  const tariffs = await ctx.app.inject({ method: 'GET', url: '/ev/tariffs' })
  assert.equal(tariffs.statusCode, 200)
  assert.ok(tariffs.json().data.length >= 1)

  const omie = await ctx.app.inject({ method: 'GET', url: '/ev/omie/current' })
  assert.equal(omie.statusCode, 200)
})

test('GET /ev/stations returns 400 for incomplete geo query', async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/ev/stations?lat=40.1' })
  assert.equal(res.statusCode, 400)
  assert.ok(res.json().attribution)
})

test('GET /swagger exposes OpenAPI paths', async () => {
  const res = await ctx.app.inject({ method: 'GET', url: '/swagger' })
  assert.equal(res.statusCode, 200)
  const spec = res.json()
  assert.ok(spec.paths['/ev/stations'])
  assert.ok(spec.paths['/ev/stations/{id}'])
  assert.ok(spec.paths['/ev/operators'])
})
