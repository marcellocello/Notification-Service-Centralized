'use strict'

const { Pool } = require('pg')
const Redis = require('ioredis')
const config = require('./index')

// ── PostgreSQL ────────────────────────────────────────────────────────────────

const pool = new Pool({
  connectionString:         config.db.url,
  min:                      config.db.poolMin,
  max:                      config.db.poolMax,
  idleTimeoutMillis:        config.db.idleTimeoutMs,
  connectionTimeoutMillis:  config.db.connectTimeoutMs,
})

pool.on('error', (err) => {
  console.error('[pg] Unexpected error on idle client:', err.message)
})

// ── Redis ─────────────────────────────────────────────────────────────────────

const redis = new Redis(config.redis.url, {
  maxRetriesPerRequest: null, // wajib untuk BullMQ
  enableReadyCheck: false,
  lazyConnect: true,
})

redis.on('error', (err) => {
  console.error('[redis] Connection error:', err.message)
})

// ── Health check helpers ──────────────────────────────────────────────────────

async function checkPostgres() {
  const client = await pool.connect()
  try {
    await client.query('SELECT 1')
    return true
  } finally {
    client.release()
  }
}

async function checkRedis() {
  await redis.ping()
  return true
}

// ── Graceful shutdown ─────────────────────────────────────────────────────────

async function closeConnections() {
  await Promise.all([
    pool.end(),
    redis.quit(),
  ])
}

module.exports = { pool, redis, checkPostgres, checkRedis, closeConnections }