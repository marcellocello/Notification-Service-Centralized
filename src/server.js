'use strict'

const { buildApp } = require('./app')
const { closeConnections } = require('./config/database')
const config = require('./config')

async function start() {
  const app = await buildApp()

  try {
    await app.listen({ port: config.app.port, host: '0.0.0.0' })
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }

  async function shutdown(signal) {
    app.log.info(`${signal} received — shutting down gracefully...`)

    try {
      await app.close()
      await closeConnections()
      app.log.info('Shutdown complete.')
      process.exit(0)
    } catch (err) {
      app.log.error('Error during shutdown:', err.message)
      process.exit(1)
    }
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT',  () => shutdown('SIGINT'))
}

start()