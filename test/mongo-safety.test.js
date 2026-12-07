import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assertSafeMongoUri, isLocalMongoUri } from '../src/config.js'

test('isLocalMongoUri accepts localhost and memory-server hosts', () => {
  assert.equal(isLocalMongoUri('mongodb://127.0.0.1:27017/t'), true)
  assert.equal(isLocalMongoUri('mongodb://localhost:27017/t'), true)
  assert.equal(isLocalMongoUri('mongodb://mongo:27017/t'), true)
})

test('assertSafeMongoUri refuses Atlas/production in tests', () => {
  assert.throws(
    () => assertSafeMongoUri('mongodb+srv://user:pass@cluster.mongodb.net/prod', 'test'),
    /Refusing non-local MONGO_URI/
  )
  assert.doesNotThrow(() => assertSafeMongoUri('mongodb://127.0.0.1:27017/t', 'test'))
  assert.doesNotThrow(() => assertSafeMongoUri('mongodb+srv://user:pass@cluster.mongodb.net/prod', 'production'))
})
