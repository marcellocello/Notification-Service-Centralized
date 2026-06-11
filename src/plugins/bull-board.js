'use strict'

const fp = require('fastify-plugin')
const { createBullBoard } = require('@bull-board/api')
const { BullMQAdapter } = require('@bull-board/api/bullMQAdapter')
const { FastifyAdapter } = require('@bull-board/fastify')
const { notificationQueue } = require('../jobs/notification.queue')
const config = require('../config')

async function bullBoardPlugin(fastify) {
  const enabled =
    config.app.env !== 'production' ||
    process.env.BULLBOARD_ENABLED === 'true'

  if (!enabled) {
    fastify.log.info('[bullboard] Disabled di production. Set BULLBOARD_ENABLED=true untuk aktifkan.')
    return
  }

  const serverAdapter = new FastifyAdapter()
  serverAdapter.setBasePath('/admin/queues')

  createBullBoard({
    queues: [new BullMQAdapter(notificationQueue)],
    serverAdapter,
  })

  const boardUser = process.env.BULLBOARD_USER
  const boardPass = process.env.BULLBOARD_PASS

  if (boardUser && boardPass) {
    fastify.addHook('onRequest', async (request, reply) => {
      if (!request.url.startsWith('/admin/queues')) return

      const authHeader = request.headers['authorization']
      if (!authHeader?.startsWith('Basic ')) {
        reply.header('WWW-Authenticate', 'Basic realm="Bull Board"')
        return reply.code(401).send('Unauthorized')
      }

      const encoded = authHeader.slice(6)
      const decoded = Buffer.from(encoded, 'base64').toString('utf8')
      const [user, pass] = decoded.split(':')

      if (user !== boardUser || pass !== boardPass) {
        reply.header('WWW-Authenticate', 'Basic realm="Bull Board"')
        return reply.code(401).send('Unauthorized')
      }
    })
  } else {
    fastify.log.warn('[bullboard] BULLBOARD_USER / BULLBOARD_PASS tidak di-set — halaman admin tidak diproteksi!')
  }

  await fastify.register(serverAdapter.registerPlugin(), {
    prefix: '/admin/queues',
    basePath: '/admin/queues',
  })

  fastify.log.info(`[bullboard] UI tersedia di /admin/queues`)
}

module.exports = fp(bullBoardPlugin, { name: 'bull-board' })