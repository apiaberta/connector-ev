import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { PostalCache } from '../src/db/models.js'
import { postalUrl, resolvePostalCodes } from '../src/geo.js'
import { GEO_FIXTURES, jsonResponse, startTestMongo } from './helpers.js'

let mongo

before(async () => {
  mongo = await startTestMongo()
})

after(async () => {
  await mongo.stop()
})

beforeEach(async () => {
  await PostalCache.deleteMany({})
})

test('postalUrl uses the configured geo base', () => {
  assert.equal(
    postalUrl('6230-292', 'http://localhost:3009/geo'),
    'http://localhost:3009/geo/postal/6230-292'
  )
  assert.equal(
    postalUrl('6230-292', 'https://api.apiaberta.pt/v1/geo'),
    'https://api.apiaberta.pt/v1/geo/postal/6230-292'
  )
})

test('resolvePostalCodes caches INE codes and does not re-fetch', async () => {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(url)
    const code = String(url).split('/').pop()
    return jsonResponse(GEO_FIXTURES[code])
  }

  const first = await resolvePostalCodes(['6230-292', '6230-292', '2650-114'], { fetchImpl, concurrency: 2 })
  assert.equal(first.get('6230-292').municipality_code, '0504')
  assert.equal(first.get('2650-114').district_code, '11')
  assert.equal(calls.length, 2)

  const second = await resolvePostalCodes(['6230-292'], { fetchImpl })
  assert.equal(second.get('6230-292').municipality_name, 'Fundão')
  assert.equal(calls.length, 2)
})
