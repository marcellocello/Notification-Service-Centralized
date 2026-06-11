'use strict'

const fp = require('fastify-plugin')
const { pool } = require('../config/database')

const credentialCache = new Map()
const CACHE_TTL_MS = 5 * 60 * 1000

async function getAppByApiKey(apiKey) {
  const cached = credentialCache.get(apiKey)
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data
  }

  const { rows } = await pool.query(
    `SELECT app_id, app_name, fcm_enabled, smtp_enabled, wa_enabled, sms_enabled,
            fcm_credentials, fcm_project_id, smtp_credentials, wa_credentials, sms_credentials
     FROM app_credentials
     WHERE api_key = $1 AND is_active = true`,
    [apiKey]
  )

  const app = rows[0] || null
  credentialCache.set(apiKey, { data: app, ts: Date.now() })
  return app
}

async function authPlugin(fastify) {
  fastify.decorateRequest('app', null)

  fastify.addHook('preHandler', async (request, reply) => {
    // Skip health check
    const url = request.routeOptions?.url || request.routerPath || ''
    if (url === '/health') return
    if (request.url.startsWith('/admin/queues')) return

    const apiKey = request.headers['x-api-key']
    if (!apiKey) {
      return reply.code(401).send({ error: 'API key wajib disertakan via header X-Api-Key' })
    }

    const app = await getAppByApiKey(apiKey)
    if (!app) {
      return reply.code(401).send({ error: 'API key tidak valid atau tidak aktif' })
    }

    request.app = app
  })
}

module.exports = fp(authPlugin, { name: 'auth' })