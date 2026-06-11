'use strict'

const fp = require('fastify-plugin')
const rateLimit = require('@fastify/rate-limit')
const { redis } = require('../config/database')
const config = require('../config')

async function rateLimitPlugin(fastify) {
  await fastify.register(rateLimit, {
    redis,
    max:        config.rateLimit.max,
    timeWindow: config.rateLimit.timeWindow,

    keyGenerator: (request) => {
      if (request.app?.app_id) return `rl:${request.app.app_id}`
      return `rl:ip:${request.ip}`
    },

    skip: (request) => {
      const url = request.routeOptions?.url || request.routerPath || ''
      return url === '/health'
    },

    errorResponseBuilder: (request, context) => ({
      error:      'Rate limit tercapai',
      app_id:     request.app?.app_id || request.ip,
      limit:      context.max,
      timeWindow: config.rateLimit.timeWindow,
      retryAfter: context.after,
    }),

    addHeaders: {
      'x-ratelimit-limit':     true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset':     true,
      'retry-after':           true,
    },
  })
}

module.exports = fp(rateLimitPlugin, { name: 'rate-limit' })