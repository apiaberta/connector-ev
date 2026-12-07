# Deployment Instructions

## VPS Deployment

### Prerequisites

- MongoDB on localhost
- PM2
- Gateway already routing `/v1/ev/{*}` to this process (port 3004)
- `connector-geo` on port 3009 (for CP7 → INE). Optional: leave `GEO_BASE_URL` at the public API if geo is not local.

### New / changed env vars

Set in `ecosystem.config.cjs` or the process environment:

| Variable | Suggested production value |
|----------|----------------------------|
| `MONGO_URI` | `mongodb://localhost:27017/apiaberta-ev` |
| `GEO_BASE_URL` | `http://localhost:3009/geo` |
| `GEO_CONCURRENCY` | `2` (be gentle with geo) |
| `NAP_HOSTS` | `https://pgm.mobie.pt,https://ev-nap.mobie.pt` |
| `NODE_OPTIONS` | `--max-old-space-size=768` |
| `PORT` | `3004` |

No API keys. NAP feeds are open access.

### Memory

Static feed is ~184 MB on the wire, parsed with `saxes` (streaming). Status is ~38 MB. Do **not** raise Node memory to hold a DOM. PM2 `max_memory_restart: 1024M` and `--max-old-space-size=768` are enough for stream + Mongo batch upserts (50 sites).

First static sync on an empty DB can take several minutes (download + ~9k CP7 lookups, concurrency 2, each CP7 cached forever in `postalcaches`).

### MongoDB

Database: `apiaberta-ev`

Collections:

- `tariffs` — CEME tariffs
- `omies` — OMIE spot prices
- `evstations` — charging sites (unique `id`, `location` **2dsphere**, municipality/district/operator/status indexes). Mongoose creates these on connect.
- `postalcaches` — unique `cp7`
- `syncstates` — `_id: "ev"` last static/status times and publicationTime

Indexes are declared on the schemas (`id` unique, `location: 2dsphere`, municipality, district, operator, `connector_types`, `max_power_kw`, `removed` + `available_count`). No extra `createIndex` job is required after a normal start.

### Cron (in-process `node-cron`, timezone `Europe/Lisbon`)

No system crontab is required.

- **OMIE:** daily 13:30
- **Static stations:** `0 4 * * *` (04:00)
- **Live status:** `*/7 * * * *`

Startup: HTTP listen **before** ingest. Empty `evstations` triggers static + status; otherwise status is refreshed if older than 20 minutes.

### Deploy steps

```bash
cd connector-ev
git pull
npm ci --omit=dev
pm2 startOrReload ecosystem.config.cjs
pm2 save
pm2 logs apiaberta-ev --lines 50
```

### Verify

```bash
curl -s http://localhost:3004/health
# {"status":"ok", ...}  — gateway treats this as up

curl -s http://localhost:3004/ev/meta | jq .stats
curl -s 'http://localhost:3004/ev/stations?limit=1'
curl -s http://localhost:3004/ev/stations/EDP-FND-00017
curl -s http://localhost:3004/ev/operators
curl -s http://localhost:3004/ev/tariffs
curl -s http://localhost:3004/ev/omie/current

# Via gateway
curl -s http://localhost:4000/v1/ev/stations?municipality=0504
```

### Troubleshooting

**Health not `ok`:** process not listening; gateway check is `GET {target}/health` and expects `status: ok`. `/tariffs` and `/omie` are unchanged.

**Stations empty after boot:** first static sync still running (large XML + CP7). Watch `pm2 logs apiaberta-ev`. Confirm NAP hosts are reachable from the VPS.

**Municipality/district null:** geo connector down. Check `GEO_BASE_URL` (`http://localhost:3009/geo/postal/6230-292` should 200). Cached CP7s live in `postalcaches`.

**GeoNear errors:** confirm the `2dsphere` index on `evstations.location` (`db.evstations.getIndexes()`).
