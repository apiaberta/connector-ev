import { MongoMemoryServer } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app.js'
import { assertSafeMongoUri, isLocalMongoUri } from '../src/config.js'
import { EvStation, PostalCache, SyncState } from '../src/db/models.js'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')

export function fixturePath (name) {
  return join(FIXTURES, name)
}

export function readFixture (name) {
  return readFileSync(fixturePath(name), 'utf8')
}

export function assertLocalMemoryUri (uri) {
  assert.ok(isLocalMongoUri(uri), `tests must use a local MongoDB, got ${uri}`)
  assert.notEqual(uri, process.env.MONGO_URI)
}

export function xmlResponse (xml, { status = 200, url } = {}) {
  const body = Buffer.from(xml)
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: { get: (k) => String(k).toLowerCase() === 'content-type' ? 'application/xml' : null },
    body,
    async text () { return xml },
    async arrayBuffer () { return body }
  }
}

export function jsonResponse (data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    async json () { return data }
  }
}

export const GEO_FIXTURES = {
  '6230-292': {
    codigoineMunicipio: '0504',
    codigoineDistrito: '05',
    Concelho: 'Fundão',
    Distrito: 'Castelo Branco'
  },
  '2650-114': {
    codigoineMunicipio: '1115',
    codigoineDistrito: '11',
    Concelho: 'Amadora',
    Distrito: 'Lisboa'
  },
  '4800-100': {
    codigoineMunicipio: '0308',
    codigoineDistrito: '03',
    Concelho: 'Guimarães',
    Distrito: 'Braga'
  }
}

export function mockNapFetch ({
  staticXml = readFixture('static.xml'),
  statusXml = readFixture('status.xml'),
  geo = GEO_FIXTURES,
  failHosts = []
} = {}) {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(url)
    const href = String(url)
    if (failHosts.some(h => href.includes(h))) {
      throw new Error(`mocked failure for ${href}`)
    }
    if (href.includes('evChargingInfra')) return xmlResponse(staticXml)
    if (href.includes('evActualStatus')) return xmlResponse(statusXml)
    const postal = href.match(/postal\/(\d{4}-\d{3})/)
    if (postal) {
      const payload = geo[postal[1]]
      if (!payload) return jsonResponse({ error: 'not found' }, 404)
      return jsonResponse(payload)
    }
    throw new Error(`Unexpected fetch in tests: ${href}`)
  }
  return { fetchImpl, calls }
}

export async function startTestMongo () {
  const mongod = await MongoMemoryServer.create()
  const uri = mongod.getUri()
  assertLocalMemoryUri(uri)
  assertSafeMongoUri(uri, 'test')
  await mongoose.connect(uri, { dbName: 'connector-ev-test' })
  await Promise.all([
    EvStation.syncIndexes(),
    PostalCache.syncIndexes(),
    SyncState.syncIndexes()
  ])
  return {
    uri,
    async stop () {
      await mongoose.disconnect()
      await mongod.stop()
    }
  }
}

export async function startTestApp () {
  const mongo = await startTestMongo()
  const app = await buildApp({ logger: false })
  return {
    app,
    uri: mongo.uri,
    async close () {
      await app.close()
      await mongo.stop()
    }
  }
}
