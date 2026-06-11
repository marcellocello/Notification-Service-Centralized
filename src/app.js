'use strict'

const fastify = require('fastify')
const helmet  = require('@fastify/helmet')
const config  = require('./config')

async function buildApp() {
  const app = fastify({
    logger: {
      level: config.app.logLevel,
      ...(config.app.env === 'development' && {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:standard' },
        },
      }),
    },
    trustProxy: true,
  })

  await app.register(helmet, { contentSecurityPolicy: false })
  await app.register(require('./plugins/auth'))
  await app.register(require('./plugins/rate-limit'))
  await app.register(require('./plugins/bull-board'))
  await app.register(require('./routes/health'))
  await app.register(require('./routes/notification'), { prefix: '/notification' })

  app.setErrorHandler((error, request, reply) => {
    if (error.validation) {
      return reply.code(400).send({
        error:   'Validation error',
        details: error.validation,
      })
    }

    request.log.error(error)
    reply.code(error.statusCode || 500).send({
      error: config.app.env === 'production'
        ? 'Internal server error'
        : error.message,
    })
  })

  return app
}

module.exports = { buildApp }