import { SaxesParser } from 'saxes'

export const POINT_STATUSES = new Set([
  'available',
  'charging',
  'outOfOrder',
  'inoperative',
  'blocked',
  'planned',
  'unknown',
  'removed',
  'other'
])

const OSM_DAY = {
  monday: 'Mo',
  tuesday: 'Tu',
  wednesday: 'We',
  thursday: 'Th',
  friday: 'Fr',
  saturday: 'Sa',
  sunday: 'Su'
}

export function localName (name) {
  if (!name) return ''
  const i = name.indexOf(':')
  return i >= 0 ? name.slice(i + 1) : name
}

export function attr (node, key) {
  const attrs = node?.attributes || {}
  if (attrs[key] != null) return attrs[key]
  const lower = key.toLowerCase()
  for (const [k, v] of Object.entries(attrs)) {
    if (k === key || k.endsWith(':' + key) || k.toLowerCase() === lower) return v
  }
  return undefined
}

export function wattsToKw (raw) {
  const n = Number.parseFloat(raw)
  if (!Number.isFinite(n) || n <= 0) return null
  return n >= 1000 ? Math.round((n / 1000) * 100) / 100 : Math.round(n * 100) / 100
}

export function currentKind (chargingMode) {
  if (!chargingMode) return null
  const m = chargingMode.toLowerCase()
  if (m.includes('dc') || m.startsWith('mode4')) return 'DC'
  return 'AC'
}

export function connectorFormat (raw) {
  if (!raw) return null
  const v = raw.toLowerCase()
  if (v.includes('socket')) return 'socket'
  if (v.includes('cable')) return 'cable'
  return raw
}

export function normalizeStatus (raw) {
  if (!raw) return 'unknown'
  return POINT_STATUSES.has(raw) ? raw : 'other'
}

export function normalizeCp7 (raw) {
  if (!raw) return null
  const digits = String(raw).replace(/\D/g, '')
  if (digits.length !== 7) return null
  return `${digits.slice(0, 4)}-${digits.slice(4)}`
}

function compactHours (days) {
  if (!days || !Object.keys(days).length) return null
  const order = Object.values(OSM_DAY)
  const spec = {}
  for (const d of order) {
    spec[d] = [...new Set(days[d] || [])].sort().join(',') || 'off'
  }
  if (Object.values(spec).every(v => v === '00:00-24:00')) return '24/7'
  const parts = []
  let i = 0
  while (i < 7) {
    let j = i
    while (j + 1 < 7 && spec[order[j + 1]] === spec[order[i]]) j++
    const label = i === j ? order[i] : `${order[i]}-${order[j]}`
    parts.push(`${label} ${spec[order[i]]}`)
    i = j + 1
  }
  return parts.join('; ')
}

function hhmm (t) {
  const s = (t || '').slice(0, 5)
  return s.length === 5 ? s : null
}

function emptySite (id) {
  return {
    id,
    name: null,
    last_updated: null,
    address: { street: null, postal_code: null, city: null },
    lat: null,
    lon: null,
    operator: { name: null, code: null, url: null, phone: null },
    opening_hours: null,
    auth_methods: [],
    green_energy: false,
    points: [],
    _hoursType: null,
    _hourDays: {},
    _periodStart: null,
    _periodEnd: null,
    _pendingRange: null,
    _addressLineType: null
  }
}

function emptyPoint (id) {
  return {
    id,
    external_id: null,
    green_energy: false,
    connectors: []
  }
}

function emptyConnector () {
  return {
    type: null,
    current: null,
    format: null,
    power_kw: null,
    voltage: null,
    current_a: null,
    charging_mode: null
  }
}

function finalizeSite (site) {
  const hours = site._hoursType?.endsWith('OpenAllHours')
    ? '24/7'
    : compactHours(site._hourDays)
  const points = (site.points || []).map(p => ({
    id: p.id,
    external_id: p.external_id || null,
    green_energy: Boolean(p.green_energy),
    connectors: (p.connectors || []).map(c => ({
      type: c.type,
      current: c.current || currentKind(c.charging_mode),
      format: c.format,
      power_kw: c.power_kw,
      voltage: c.voltage,
      current_a: c.current_a
    }))
  }))
  const powers = points.flatMap(p => p.connectors.map(c => c.power_kw).filter(n => n != null))
  const types = [...new Set(points.flatMap(p => p.connectors.map(c => c.type).filter(Boolean)))]
  return {
    id: site.id,
    name: site.name,
    last_updated: site.last_updated,
    address: {
      street: site.address.street,
      postal_code: normalizeCp7(site.address.postal_code) || site.address.postal_code,
      city: site.address.city
    },
    lat: site.lat,
    lon: site.lon,
    operator: { ...site.operator },
    opening_hours: hours,
    auth_methods: [...new Set(site.auth_methods.filter(Boolean))],
    green_energy: points.some(p => p.green_energy),
    points,
    max_power_kw: powers.length ? Math.max(...powers) : null,
    connector_types: types,
    total_count: points.length,
    available_count: 0
  }
}

function finalizePrice (policies) {
  if (!policies?.length) return null
  const price = { currency: 'EUR' }
  for (const p of policies) {
    if (p.currency) price.currency = p.currency
    const fee = Number.parseFloat(p.fee)
    if (!Number.isFinite(fee)) continue
    if (p.policy === 'pricePerDeliveryUnit') price.price_per_kwh = fee
    else if (p.policy === 'pricePerChargingTime') price.price_per_minute = fee
    else if (p.policy === 'flatRate') price.flat_rate = fee
  }
  if (price.price_per_kwh == null && price.price_per_minute == null && price.flat_rate == null) return null
  return price
}

async function feedParser (source, onSetup) {
  const parser = new SaxesParser({ xmlns: false, fragment: false })
  const done = new Promise((resolve, reject) => {
    parser.on('error', reject)
    parser.on('end', resolve)
    onSetup(parser, resolve, reject)
  })

  if (typeof source === 'string' || Buffer.isBuffer(source)) {
    parser.write(source.toString())
    parser.close()
  } else {
    for await (const chunk of source) {
      parser.write(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString())
    }
    parser.close()
  }
  await done
}

/**
 * Stream-parse EnergyInfrastructureTablePublication.
 * Calls onSite(site) for each site and never builds a DOM.
 */
export async function parseStaticXml (source, { onSite, onPublicationTime } = {}) {
  const stack = []
  let text = ''
  let publicationTime = null
  let site = null
  let point = null
  let connector = null
  let siteCount = 0

  const inPath = (name) => stack.includes(name)
  const parent = () => stack[stack.length - 2]
  const current = () => stack[stack.length - 1]

  await feedParser(source, (parser) => {
    parser.on('opentag', (node) => {
      const name = localName(node.name)
      stack.push(name)
      text = ''
      if (name === 'energyInfrastructureSite') {
        site = emptySite(attr(node, 'id'))
        const hoursType = attr(node, 'type')
        if (hoursType) site._hoursType = localName(hoursType)
      } else if (name === 'operatingHours' && site && !point) {
        const t = attr(node, 'type')
        if (t) site._hoursType = localName(t)
      } else if (name === 'refillPoint' && site) {
        point = emptyPoint(attr(node, 'id'))
      } else if (name === 'connector' && point) {
        connector = emptyConnector()
      }
    })

    parser.on('text', (chunk) => { text += chunk })

    parser.on('closetag', () => {
      const name = current()
      const value = text.replace(/\s+/g, ' ').trim()
      const pathParent = parent()

      if (name === 'publicationTime' && !site && value) {
        publicationTime = value
        onPublicationTime?.(value)
      }

      if (site && !point) {
        if (name === 'value' && pathParent === 'values') {
          if (inPath('operator') && !site.operator.name) site.operator.name = value
          else if (inPath('city') && !site.address.city) site.address.city = value
          else if (inPath('addressLine') && site._addressLineType === 'street' && !site.address.street) {
            site.address.street = value
          } else if (inPath('name') && !inPath('operator') && !inPath('areaName') && !site.name) {
            site.name = value
          }
        } else if (name === 'lastUpdated' && !inPath('operator')) {
          site.last_updated = value || null
        } else if (name === 'postcode') {
          site.address.postal_code = value || null
        } else if (name === 'latitude') {
          const n = Number.parseFloat(value)
          if (Number.isFinite(n)) site.lat = n
        } else if (name === 'longitude') {
          const n = Number.parseFloat(value)
          if (Number.isFinite(n)) site.lon = n
        } else if (name === 'nationalOrganisationNumber') {
          site.operator.code = value || null
        } else if (name === 'linkToGeneralInformation') {
          site.operator.url = value || null
        } else if (name === 'telephoneNumber') {
          site.operator.phone = value || null
        } else if (name === 'type' && inPath('addressLine')) {
          site._addressLineType = value
        } else if (name === 'authenticationAndIdentificationMethods' && value) {
          site.auth_methods.push(value)
        } else if (name === 'startTimeOfPeriod') {
          site._periodStart = hhmm(value)
        } else if (name === 'endTimeOfPeriod') {
          site._periodEnd = hhmm(value)
          if (site._periodStart && site._periodEnd) {
            let end = site._periodEnd
            if (end === '00:00' || end === '23:59') end = '24:00'
            site._pendingRange = `${site._periodStart}-${end}`
          }
        } else if (name === 'applicableDay' && value && OSM_DAY[value] && site._pendingRange) {
          const d = OSM_DAY[value]
          site._hourDays[d] = site._hourDays[d] || []
          site._hourDays[d].push(site._pendingRange)
        } else if (name === 'validPeriod') {
          site._periodStart = null
          site._periodEnd = null
          site._pendingRange = null
        }
      }

      if (point) {
        if (name === 'externalIdentifier' && !connector) point.external_id = value || null
        else if (name === 'isGreenEnergy') point.green_energy = value === 'true'
        else if (connector) {
          if (name === 'connectorType') connector.type = value || null
          else if (name === 'otherConnector' && (!connector.type || connector.type === 'other' || connector.type === 'otherCable')) {
            if (/\bmcs\b|megawatt/i.test(value || '')) connector.type = 'mcs'
          } else if (name === 'chargingMode') {
            connector.charging_mode = value || null
            connector.current = currentKind(value)
          } else if (name === 'connectorFormat') connector.format = connectorFormat(value)
          else if (name === 'maxPowerAtSocket') connector.power_kw = wattsToKw(value)
          else if (name === 'voltage') {
            const n = Number.parseFloat(value)
            connector.voltage = Number.isFinite(n) ? n : null
          } else if (name === 'maximumCurrent') {
            const n = Number.parseFloat(value)
            connector.current_a = Number.isFinite(n) ? n : null
          }
        }
      }

      if (name === 'connector' && connector && point) {
        point.connectors.push(connector)
        connector = null
      } else if (name === 'refillPoint' && point && site) {
        if (point.id && !String(point.id).includes('/')) site.points.push(point)
        point = null
      } else if (name === 'energyInfrastructureSite' && site) {
        siteCount++
        onSite?.(finalizeSite(site))
        site = null
        point = null
        connector = null
      }

      stack.pop()
      text = ''
    })
  })

  return { publicationTime, siteCount }
}

/**
 * Stream-parse EnergyInfrastructureStatusPublication.
 * Point ids are unique only within a site — key is (site_id, point_id).
 */
export async function parseStatusXml (source, { onPoint, onPublicationTime } = {}) {
  const stack = []
  let text = ''
  let publicationTime = null
  let siteId = null
  let pointId = null
  let status = null
  let policy = null
  let policies = []
  let pointCount = 0
  let awaitingSiteRef = false

  const current = () => stack[stack.length - 1]
  const parent = () => stack[stack.length - 2]
  const inPath = (name) => stack.includes(name)

  await feedParser(source, (parser) => {
    parser.on('opentag', (node) => {
      const name = localName(node.name)
      stack.push(name)
      text = ''
      if (name === 'energyInfrastructureSiteStatus') {
        siteId = null
        awaitingSiteRef = true
      } else if (name === 'refillPointStatus') {
        pointId = null
        status = null
        policies = []
        policy = null
      } else if (name === 'energyPricingPolicy') {
        policy = { policy: null, fee: null, currency: null }
      } else if (name === 'reference') {
        const id = attr(node, 'id')
        if (awaitingSiteRef && parent() === 'energyInfrastructureSiteStatus') {
          siteId = id
          awaitingSiteRef = false
        } else if (inPath('refillPointStatus') && !pointId) {
          pointId = id
        }
      }
    })

    parser.on('text', (chunk) => { text += chunk })

    parser.on('closetag', () => {
      const name = current()
      const value = text.replace(/\s+/g, ' ').trim()

      if (name === 'publicationTime' && !inPath('energyInfrastructureSiteStatus') && value) {
        publicationTime = value
        onPublicationTime?.(value)
      } else if (name === 'status' && inPath('refillPointStatus')) {
        status = normalizeStatus(value)
      } else if (policy) {
        if (name === 'pricingPolicy') policy.policy = value || null
        else if (name === 'minimumDeliveryFee') policy.fee = value || null
        else if (name === 'applicableCurrency') policy.currency = value || null
      }

      if (name === 'energyPricingPolicy' && policy) {
        policies.push(policy)
        policy = null
      } else if (name === 'applicableCurrency' && policies.length && !policies[policies.length - 1].currency && value) {
        for (const p of policies) if (!p.currency) p.currency = value
      } else if (name === 'refillPointStatus') {
        if (siteId && pointId && !String(pointId).includes('/')) {
          pointCount++
          onPoint?.({
            site_id: siteId,
            point_id: pointId,
            status: status || 'unknown',
            price: finalizePrice(policies)
          })
        }
        pointId = null
        status = null
        policies = []
        policy = null
      } else if (name === 'energyInfrastructureSiteStatus') {
        siteId = null
        awaitingSiteRef = false
      }

      stack.pop()
      text = ''
    })
  })

  return { publicationTime, pointCount }
}
