import Fastify from 'fastify'
import swagger from '@fastify/swagger'
import swaggerUi from '@fastify/swagger-ui'
import { dataRoutes } from './routes/data.js'
import { metaRoutes } from './routes/meta.js'
import { stationRoutes } from './routes/stations.js'
import { SERVICE_NAME, SERVICE_VERSION } from './version.js'

export { SERVICE_NAME, SERVICE_VERSION }

export async function buildApp (opts = {}) {
  const app = Fastify({
    logger: opts.logger === false
      ? false
      : {
          transport: process.env.NODE_ENV !== 'production'
            ? { target: 'pino-pretty' }
            : undefined
        }
  })

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'API Aberta — EV Connector',
        description: 'Preços CEME/OMIE e postos de carregamento MOBI.E / NAP Portugal (IMT).',
        version: SERVICE_VERSION
      },
      tags: [
        { name: 'EV', description: 'Carregamento elétrico em Portugal' }
      ]
    }
  })
  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: { docExpansion: 'list' }
  })
  app.get('/swagger', async () => app.swagger())

  app.get('/health', async () => ({
    status: 'ok',
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    timestamp: new Date().toISOString()
  }))
  app.get('/ev/health', async () => ({
    status: 'ok',
    service: SERVICE_NAME,
    version: SERVICE_VERSION,
    timestamp: new Date().toISOString()
  }))

  await app.register(dataRoutes)
  await app.register(stationRoutes)
  await app.register(metaRoutes)
  return app
}
