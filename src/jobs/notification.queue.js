'use strict'

const { Queue } = require('bullmq')
const { redis } = require('../config/database')
const config = require('../config')

const notificationQueue = new Queue(config.queue.name, {
  connection: redis,
  defaultJobOptions: {
    attempts:  config.queue.maxAttempts,
    backoff: {
      type:  'exponential',
      delay: config.queue.backoffDelay,
    },
  },
})

module.exports = { notificationQueue }