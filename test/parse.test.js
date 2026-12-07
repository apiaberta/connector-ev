import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseStaticXml, parseStatusXml, wattsToKw } from '../src/nap/parse.js'
import { readFixture } from './helpers.js'

test('wattsToKw converts DATEX socket watts', () => {
  assert.equal(wattsToKw('50000.0'), 50)
  assert.equal(wattsToKw('22000.0'), 22)
  assert.equal(wattsToKw('120000.0'), 120)
})

test('parseStaticXml streams three sites without a DOM', async () => {
  const sites = []
  const { publicationTime, siteCount } = await parseStaticXml(readFixture('static.xml'), {
    onSite: site => sites.push(site)
  })

  assert.equal(publicationTime, '2026-12-07T03:00:04.083Z')
  assert.equal(siteCount, 3)
  assert.equal(sites.length, 3)

  const fundao = sites.find(s => s.id === 'EDP-FND-00017')
  assert.ok(fundao)
  assert.equal(fundao.name, 'Fundão Parque')
  assert.equal(fundao.address.street, 'Rua da Estação')
  assert.equal(fundao.address.postal_code, '6230-292')
  assert.equal(fundao.address.city, 'Fundão')
  assert.equal(fundao.lat, 40.1375)
  assert.equal(fundao.lon, -7.5008)
  assert.equal(fundao.operator.name, 'EDP Comercial')
  assert.equal(fundao.operator.code, 'EDP')
  assert.equal(fundao.operator.url, 'https://www.edp.pt')
  assert.equal(fundao.operator.phone, '800100011')
  assert.equal(fundao.opening_hours, '24/7')
  assert.deepEqual(fundao.auth_methods.sort(), ['apps', 'rfid'])
  assert.equal(fundao.green_energy, true)
  assert.equal(fundao.points.length, 2)
  assert.equal(fundao.max_power_kw, 50)
  assert.ok(fundao.connector_types.includes('iec62196T2COMBO'))
  assert.ok(fundao.connector_types.includes('iec62196T2'))

  const dc = fundao.points[0].connectors[0]
  assert.equal(dc.type, 'iec62196T2COMBO')
  assert.equal(dc.current, 'DC')
  assert.equal(dc.format, 'cable')
  assert.equal(dc.power_kw, 50)
  assert.equal(dc.voltage, 500)
  assert.equal(dc.current_a, 125)

  const ac = fundao.points[1].connectors[0]
  assert.equal(ac.current, 'AC')
  assert.equal(ac.format, 'socket')
  assert.equal(ac.power_kw, 22)

  const amadora = sites.find(s => s.id === 'EZC-AMD-00051')
  assert.equal(amadora.opening_hours, 'Mo-Fr 07:30-21:00; Sa-Su off')
  assert.equal(amadora.operator.code, 'EZC3')
  assert.equal(amadora.green_energy, false)
})

test('parseStaticXml accepts async chunk iterables (streaming, no DOM)', async () => {
  const xml = readFixture('static.xml')
  async function * chunks () {
    const size = 80
    for (let i = 0; i < xml.length; i += size) yield xml.slice(i, i + size)
  }
  const sites = []
  const { siteCount } = await parseStaticXml(chunks(), { onSite: s => sites.push(s) })
  assert.equal(siteCount, 3)
  assert.equal(sites.map(s => s.id).sort().join(','), 'EDP-FND-00017,EZC-AMD-00051,SGM-GMR-00022')
})

test('parseStatusXml keys points by site and captures prices', async () => {
  const points = []
  const { publicationTime, pointCount } = await parseStatusXml(readFixture('status.xml'), {
    onPoint: p => points.push(p)
  })

  assert.equal(publicationTime, '2026-12-07T07:10:05.175Z')
  assert.equal(pointCount, 4)
  const dc = points.find(p => p.point_id === 'FND-00017-1')
  assert.equal(dc.site_id, 'EDP-FND-00017')
  assert.equal(dc.status, 'available')
  assert.equal(dc.price.currency, 'EUR')
  assert.equal(dc.price.price_per_kwh, 0.25)
  assert.equal(dc.price.flat_rate, 0.40)

  const ac = points.find(p => p.point_id === 'FND-00017-2')
  assert.equal(ac.status, 'charging')
  assert.equal(ac.price.price_per_minute, 0.05)

  const broken = points.find(p => p.point_id === 'AMD-00051-1')
  assert.equal(broken.status, 'outOfOrder')
  assert.equal(broken.price, null)
})
