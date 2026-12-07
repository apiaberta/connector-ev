# API Aberta — EV Connector

Microservice for electric-vehicle charging **tariffs** (CEME), **OMIE** spot prices, and **MOBI.E / NAP Portugal (IMT)** charging-station locations with live status.

Public gateway: `https://api.apiaberta.pt/v1/ev` (proxied `/v1/ev/{*}` → this service).

## Features

- CEME tariffs and OMIE Iberian spot prices (unchanged)
- Charging station locations from NAP Portugal DATEX II 3.3 (MOBI.E)
- Live EVSE status and ad-hoc EUR prices (~every 5–10 min)
- Streaming XML parse (`saxes`) — the ~184 MB static feed is never loaded as a DOM
- INE municipality/district derived from CP7 via the geo connector (cached in Mongo)
- Geo queries: radius (`lat`/`lon`/`radius` km) and `bbox`

## Endpoints

Connector paths are listed as the public `/v1/ev/...` URLs. Health is also on the process itself at `GET /health` (`{ "status": "ok" }`).

| Method | Path | Description |
|--------|------|-------------|
| GET | `/v1/ev/stations` | List stations (filters + pagination) |
| GET | `/v1/ev/stations/:id` | Station detail (points, connectors, status, price) |
| GET | `/v1/ev/operators` | Operators with station counts |
| GET | `/v1/ev/tariffs` | CEME charging tariffs |
| GET | `/v1/ev/tariffs/cheapest` | Rank cheapest CEME tariffs for a given kWh |
| GET | `/v1/ev/omie/current` | Current OMIE spot price |
| GET | `/v1/ev/omie/today` | OMIE prices for today |
| GET | `/v1/ev/meta` | Connector metadata, sync times, counts |
| GET | `/health` | Health (`status: ok`) |
| GET | `/docs` | Swagger UI |
| GET | `/swagger` | OpenAPI JSON |

Station responses include `attribution: { source: "MOBI.E / NAP Portugal (IMT)", publication_time }`.

### Station filters (`GET /v1/ev/stations`)

- `municipality` — INE concelho code (4 digits, comma-separated)
- `district` — INE distrito code (2 digits, comma-separated)
- `operator` — operator code or name
- `min_power` — minimum station max power (kW)
- `connector` — connector type (e.g. `iec62196T2`, `iec62196T2COMBO`)
- `status=available` — at least one free point
- `lat` + `lon` + `radius` — km, sorted by distance, includes `distance_km`
- `bbox` — `minLon,minLat,maxLon,maxLat` (not combined with radius)
- `page`, `limit` — page ≥ 1, limit 1–100 (default 20)

### Example requests

```bash
# Health (gateway status check)
curl https://api.apiaberta.pt/v1/ev/health
curl http://localhost:3004/health

# Stations in Fundão (INE 0504)
curl 'https://api.apiaberta.pt/v1/ev/stations?municipality=0504&limit=20'

# Nearby, 10 km, only stations with a free point
curl 'https://api.apiaberta.pt/v1/ev/stations?lat=38.72&lon=-9.14&radius=10&status=available'

# CCS (Combo) ≥ 50 kW
curl 'https://api.apiaberta.pt/v1/ev/stations?connector=iec62196T2COMBO&min_power=50'

# Detail
curl https://api.apiaberta.pt/v1/ev/stations/EDP-FND-00017

# Operators
curl https://api.apiaberta.pt/v1/ev/operators

# Meta (sync times + counts)
curl https://api.apiaberta.pt/v1/ev/meta
```

## Data source

Open access, no auth. [NAP Portugal (IMT)](https://nap-portugal.imt-ip.pt/nap/multimodalsupplydetail/148) — MOBI.E DATEX II 3.3 XML.

- Static infra: `https://pgm.mobie.pt/integration/nap/evChargingInfra` (~184 MB; fallback `https://ev-nap.mobie.pt/...`)
- Live status: `https://pgm.mobie.pt/integration/nap/evActualStatus` (~38 MB, ~every 5 min)

CP7 → INE uses `GET {GEO_BASE_URL}/postal/6230-292` (default public base `https://api.apiaberta.pt/v1/geo`).

## Sync

| Job | Default cron (`Europe/Lisbon`) |
|-----|--------------------------------|
| Static infrastructure | `0 4 * * *` (04:00) |
| Live status | `*/7 * * * *` (~every 7 min) |
| OMIE spot | `30 13 * * *` |

On startup: listen first, then CEME tariffs / OMIE if empty, then a full static+status ingest if there are no stations (otherwise a status refresh if stale > 20 min). Hosts are tried in order with timeouts and retries. Sites missing from a static run are marked `removed`.

## Setup

```bash
npm install
cp .env.example .env
# Tests/dev: local MongoDB only (default mongodb://localhost:27017/apiaberta-ev)
npm test
npm start
```

Tests use `mongodb-memory-server` and HTTP fixtures. They never call NAP, geo, or a production database (`NODE_ENV=test` refuses non-local `MONGO_URI`; `globalThis.fetch` is stubbed to throw).

## Environment variables

See `.env.example`. Notable:

| Variable | Default | Purpose |
|----------|---------|---------|
| `MONGO_URI` | `mongodb://localhost:27017/apiaberta-ev` | MongoDB |
| `GEO_BASE_URL` | `https://api.apiaberta.pt/v1/geo` | Geo connector base (no trailing slash). On the VPS use `http://localhost:3009/geo` |
| `GEO_CONCURRENCY` | `2` | Parallel CP7 lookups |
| `NAP_HOSTS` | `https://pgm.mobie.pt,https://ev-nap.mobie.pt` | DATEX hosts |
| `STATIC_CRON` / `STATUS_CRON` | `0 4 * * *` / `*/7 * * * *` | In-process cron |
| `NAP_STATIC_TIMEOUT_MS` | `600000` (10 min) | Static download timeout |
| `NAP_STATUS_TIMEOUT_MS` | `120000` | Status download timeout |

## License

MIT
