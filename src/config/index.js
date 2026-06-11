'use strict'

require('dotenv').config()

function required(key) {
  const val = process.env[key]
  if (!val) throw new Error(`Environment variable ${key} wajib diisi`)
  return val
}

function optional(key, defaultVal) {
  return process.env[key] || defaultVal
}

const config = {
  app: {
    port:     parseInt(optional('PORT', '3000'), 10),
    env:      optional('NODE_ENV', 'development'),
    logLevel: optional('LOG_LEVEL', 'info'),
  },

  db: {
    url:            required('DATABASE_URL'),
    poolMin:        parseInt(optional('DB_POOL_MIN', '2'), 10),
    poolMax:        parseInt(optional('DB_POOL_MAX', '10'), 10),
    idleTimeoutMs:  parseInt(optional('DB_IDLE_TIMEOUT_MS', '30000'), 10),
    connectTimeoutMs: parseInt(optional('DB_CONNECT_TIMEOUT_MS', '5000'), 10),
  },

  redis: {
    url: required('REDIS_URL'),
  },

  encryption: {
    masterKey: required('ENCRYPTION_MASTER_KEY'),
  },

  queue: {
    name:           optional('QUEUE_NAME', 'notifications'),
    concurrency:    parseInt(optional('WORKER_CONCURRENCY', '10'), 10),
    maxAttempts:    parseInt(optional('JOB_MAX_ATTEMPTS', '3'), 10),
    backoffDelay:   parseInt(optional('JOB_BACKOFF_DELAY_MS', '5000'), 10),
  },

  rateLimit: {
    max:        parseInt(optional('RATE_LIMIT_MAX', '100'), 10),
    timeWindow: optional('RATE_LIMIT_WINDOW', '1 minute'),
  },
}

if (config.encryption.masterKey.length < 16) {
  throw new Error('ENCRYPTION_MASTER_KEY minimal 16 karakter')
}

module.exports = config