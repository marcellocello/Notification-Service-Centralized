'use strict'

require('dotenv').config()
const fs = require('fs')
const path = require('path')
const { Pool } = require('pg')

const pool = new Pool({ connectionString: process.env.DATABASE_URL })

const MIGRATIONS_DIR = path.join(__dirname, 'migrations')

async function run() {
  const client = await pool.connect()

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename    VARCHAR(255) PRIMARY KEY,
        executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)

    const { rows } = await client.query('SELECT filename FROM schema_migrations')
    const executed = new Set(rows.map(r => r.filename))

    const files = fs.readdirSync(MIGRATIONS_DIR)
      .filter(f => f.endsWith('.sql'))
      .sort()

    let ranCount = 0

    for (const file of files) {
      if (executed.has(file)) {
        console.log(`  skip  ${file}`)
        continue
      }

      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8')

      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          'INSERT INTO schema_migrations (filename) VALUES ($1)',
          [file]
        )
        await client.query('COMMIT')
        console.log(`  ✓ ran  ${file}`)
        ranCount++
      } catch (err) {
        await client.query('ROLLBACK')
        console.error(`  ✗ fail ${file}: ${err.message}`)
        throw err
      }
    }

    if (ranCount === 0) {
      console.log('  Nothing to migrate.')
    } else {
      console.log(`\n${ranCount} migration(s) applied.`)
    }

  } finally {
    client.release()
    await pool.end()
  }
}

console.log('Running migrations...\n')
run().catch(err => {
  console.error('\nMigration failed:', err.message)
  process.exit(1)
})