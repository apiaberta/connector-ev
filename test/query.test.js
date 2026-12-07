import { test } from 'node:test'
import assert from 'node:assert/strict'
import { QueryError, buildStationFilter, parsePageLimit } from '../src/query.js'

test('parsePageLimit clamps to 1–100', () => {
  assert.deepEqual(parsePageLimit({}), { page: 1, limit: 20, skip: 0 })
  assert.equal(parsePageLimit({ page: '2', limit: '50' }).skip, 50)
  assert.equal(parsePageLimit({ limit: '0' }).limit, 1)
  assert.equal(parsePageLimit({ limit: '500' }).limit, 100)
})

test('buildStationFilter requires lat, lon and radius together', () => {
  assert.throws(() => buildStationFilter({ lat: '40' }), QueryError)
  assert.throws(() => buildStationFilter({ lat: '40', lon: '-7', bbox: '-8,40,-7,41' }), QueryError)
})

test('buildStationFilter encodes INE codes and geo', () => {
  const { filter, geo } = buildStationFilter({
    municipality: '504,1115',
    district: '11',
    min_power: '22',
    status: 'available',
    connector: 'iec62196T2'
  })
  assert.deepEqual(filter['municipality.code'].$in, ['0504', '1115'])
  assert.equal(filter['district.code'], '11')
  assert.deepEqual(filter.max_power_kw, { $gte: 22 })
  assert.deepEqual(filter.available_count, { $gt: 0 })
  assert.equal(filter.connector_types, 'iec62196T2')
  assert.equal(geo.near, null)
})
