import mongoose from 'mongoose'

const tariffSchema = new mongoose.Schema({
  ceme: { type: String, required: true },
  tariff_type: { type: String, enum: ['fixed', 'indexed'], required: true },
  period_type: { type: String, enum: ['simples', 'vazio', 'fora_vazio'] },
  price_vazio: Number,
  price_normal: Number,
  activation_fee: Number,
  notes: String,
  source_url: String,
  updated_at: { type: Date, default: Date.now }
})
tariffSchema.index({ ceme: 1 })

const omieSchema = new mongoose.Schema({
  date: { type: String, required: true },
  hour: { type: Number, required: true, min: 1, max: 24 },
  quarter: { type: Number, required: true, min: 1, max: 4 },
  price_mwh: { type: Number, required: true },
  price_kwh: { type: Number, required: true },
  country: { type: String, default: 'PT' },
  updated_at: { type: Date, default: Date.now }
})
omieSchema.index({ date: 1, hour: 1, quarter: 1 }, { unique: true })
omieSchema.index({ date: 1 })

const connectorSchema = new mongoose.Schema({
  type: String,
  current: String,
  format: String,
  power_kw: Number,
  voltage: Number,
  current_a: Number
}, { _id: false })

const priceSchema = new mongoose.Schema({
  currency: { type: String, default: 'EUR' },
  price_per_kwh: Number,
  price_per_minute: Number,
  flat_rate: Number
}, { _id: false })

const pointSchema = new mongoose.Schema({
  id: { type: String, required: true },
  external_id: String,
  green_energy: Boolean,
  connectors: { type: [connectorSchema], default: [] },
  status: String,
  price: priceSchema,
  status_updated_at: Date
}, { _id: false })

const stationSchema = new mongoose.Schema({
  id: { type: String, required: true },
  name: String,
  address: {
    street: String,
    postal_code: String,
    city: String
  },
  location: {
    type: { type: String, enum: ['Point'] },
    coordinates: { type: [Number] }
  },
  operator: {
    name: String,
    code: String,
    url: String,
    phone: String
  },
  opening_hours: String,
  auth_methods: { type: [String], default: [] },
  green_energy: Boolean,
  last_updated: Date,
  municipality: {
    code: String,
    name: String
  },
  district: {
    code: String,
    name: String
  },
  points: { type: [pointSchema], default: [] },
  max_power_kw: Number,
  connector_types: { type: [String], default: [] },
  available_count: { type: Number, default: 0 },
  total_count: { type: Number, default: 0 },
  removed: { type: Boolean, default: false },
  static_generation: String,
  static_synced_at: Date,
  status_synced_at: Date,
  updated_at: { type: Date, default: Date.now }
})
stationSchema.index({ id: 1 }, { unique: true })
stationSchema.index({ location: '2dsphere' })
stationSchema.index({ 'municipality.code': 1, removed: 1 })
stationSchema.index({ 'district.code': 1, removed: 1 })
stationSchema.index({ 'operator.code': 1, removed: 1 })
stationSchema.index({ removed: 1, available_count: 1 })
stationSchema.index({ max_power_kw: 1 })
stationSchema.index({ connector_types: 1 })
stationSchema.index({ static_generation: 1 })

const postalCacheSchema = new mongoose.Schema({
  cp7: { type: String, required: true },
  municipality_code: String,
  municipality_name: String,
  district_code: String,
  district_name: String,
  resolved_at: { type: Date, default: Date.now },
  missing: { type: Boolean, default: false }
})
postalCacheSchema.index({ cp7: 1 }, { unique: true })

const syncStateSchema = new mongoose.Schema({
  _id: { type: String },
  last_static_attempt: Date,
  last_static_success: Date,
  last_static_error: String,
  last_status_attempt: Date,
  last_status_success: Date,
  last_status_error: String,
  static_publication_time: String,
  status_publication_time: String,
  static_host: String,
  status_host: String,
  stations: Number,
  operators: Number,
  points: Number
})

export const Tariff = mongoose.model('Tariff', tariffSchema)
export const OMIE = mongoose.model('OMIE', omieSchema)
export const EvStation = mongoose.model('EvStation', stationSchema)
export const PostalCache = mongoose.model('PostalCache', postalCacheSchema)
export const SyncState = mongoose.model('SyncState', syncStateSchema)

export const SYNC_STATE_ID = 'ev'
