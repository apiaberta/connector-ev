import { USER_AGENT } from './config.js'

export class HttpError extends Error {
  constructor (message, { status, url } = {}) {
    super(message)
    this.status = status
    this.url = url
  }
}

function sleep (ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * GET with timeout, retries and host fallback. Returns the first successful
 * Response (body not consumed) so callers can stream it.
 */
export async function fetchWithFallback (urls, {
  timeoutMs = 30_000,
  retries = 2,
  fetchImpl = globalThis.fetch,
  headers = {},
  logger
} = {}) {
  const list = Array.isArray(urls) ? urls : [urls]
  let lastError

  for (const url of list) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const res = await fetchImpl(url, {
          method: 'GET',
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml,text/xml,*/*', ...headers },
          signal: AbortSignal.timeout(timeoutMs)
        })
        if (!res.ok) {
          throw new HttpError(`HTTP ${res.status} fetching ${url}`, { status: res.status, url })
        }
        return { res, url, attempt }
      } catch (err) {
        lastError = err
        logger?.warn?.({ err, url, attempt }, 'NAP fetch attempt failed')
        if (attempt < retries) await sleep(Math.min(1000 * 2 ** (attempt - 1), 8_000))
      }
    }
  }

  throw lastError || new Error('All NAP hosts failed')
}

export async function fetchJson (url, {
  timeoutMs = 8_000,
  fetchImpl = globalThis.fetch,
  headers = {}
} = {}) {
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!res.ok) {
    throw new HttpError(`HTTP ${res.status} fetching ${url}`, { status: res.status, url })
  }
  return res.json()
}
