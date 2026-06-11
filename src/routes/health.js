'use strict'

const { checkPostgres, checkRedis } = require('../config/database')

async function healthRoutes(fastify) {
  fastify.get('/health', async (request, reply) => {
    const checks = await Promise.allSettled([
      checkPostgres(),
      checkRedis(),
    ])

    const postgres = checks[0].status === 'fulfilled'
    const redis    = checks[1].status === 'fulfilled'
    const healthy  = postgres && redis

    return reply.code(healthy ? 200 : 503).send({
      status:    healthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      checks: {
        postgres: postgres ? 'ok' : checks[0].reason?.message,
        redis:    redis    ? 'ok' : checks[1].reason?.message,
      },
    })
  })
}

module.exports = healthRoutes