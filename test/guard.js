process.env.NODE_ENV = process.env.NODE_ENV || 'test'

globalThis.fetch = async (url) => {
  throw new Error(`live network forbidden in tests: ${url}`)
}
