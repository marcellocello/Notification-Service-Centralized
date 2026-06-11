'use strict'

require('dotenv').config()
const { Pool } = require('pg')
const { encrypt } = require('../utils/encryption')

const pool = new Pool({ connectionString: process.env.DATABASE_URL_LOCAL || process.env.DATABASE_URL })
const MASTER_KEY = process.env.ENCRYPTION_MASTER_KEY

async function run() {
  const client = await pool.connect()

  try {
    const fakeFcmServiceAccount = {
      type: 'service_account',
      project_id: 'project-alpha-dev',
      private_key_id: 'key123',
      private_key: '-----BEGIN RSA PRIVATE KEY-----\nFAKE\n-----END RSA PRIVATE KEY-----',
      client_email: 'firebase-adminsdk@project-alpha-dev.iam.gserviceaccount.com',
      client_id: '123456789',
      auth_uri: 'https://accounts.google.com/o/oauth2/auth',
      token_uri: 'https://oauth2.googleapis.com/token',
    }

    const fakeSmtpConfig = {
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      user: 'noreply@project-alpha.com',
      pass: 'smtp-password-rahasia',
    }

    const encryptedFcm  = encrypt(fakeFcmServiceAccount, MASTER_KEY)
    const encryptedSmtp = encrypt(fakeSmtpConfig, MASTER_KEY)

    await client.query(`
      INSERT INTO app_credentials (
        app_id, app_name, api_key,
        fcm_enabled, fcm_credentials, fcm_project_id,
        smtp_enabled, smtp_credentials
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT (app_id) DO NOTHING
    `, [
      'project-alpha',
      'Project Alpha (Dev)',
      'dev-api-key-project-alpha-ganti-ini',
      true, encryptedFcm, 'project-alpha-dev',
      true, encryptedSmtp,
    ])

    console.log('  ✓ app_credentials seeded')

    const templates = [
      {
        app_id: 'project-alpha',
        name: 'otp_verification',
        channel: 'email',
        language: 'id',
        subject: 'Kode OTP Anda — {{otp_code}}',
        body_html: '<p>Halo <strong>{{name}}</strong>,</p><p>Kode OTP Anda: <strong>{{otp_code}}</strong></p><p>Berlaku selama {{expires_in}} menit.</p>',
        body_text: 'Halo {{name}}, Kode OTP Anda: {{otp_code}}. Berlaku selama {{expires_in}} menit.',
      },
      {
        app_id: 'project-alpha',
        name: 'otp_verification',
        channel: 'fcm',
        language: 'id',
        title: 'Kode OTP Anda',
        body: 'Kode OTP: {{otp_code}} — berlaku {{expires_in}} menit',
      },
      {
        app_id: 'project-alpha',
        name: 'order_confirmed',
        channel: 'email',
        language: 'id',
        subject: 'Pesanan #{{order_id}} Dikonfirmasi',
        body_html: '<p>Pesanan <strong>#{{order_id}}</strong> Anda telah dikonfirmasi.</p><p>Total: <strong>{{total}}</strong></p>',
        body_text: 'Pesanan #{{order_id}} Anda telah dikonfirmasi. Total: {{total}}',
      },
      {
        app_id: 'project-alpha',
        name: 'order_confirmed',
        channel: 'fcm',
        language: 'id',
        title: 'Pesanan Dikonfirmasi',
        body: 'Pesanan #{{order_id}} Anda sedang diproses.',
      },
    ]

    for (const t of templates) {
      await client.query(`
        INSERT INTO notification_templates
          (app_id, name, channel, language, subject, body_html, body_text, title, body)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (app_id, name, channel, language) DO NOTHING
      `, [
        t.app_id, t.name, t.channel, t.language,
        t.subject || null, t.body_html || null, t.body_text || null,
        t.title || null, t.body || null,
      ])
    }

    console.log(`  ✓ ${templates.length} templates seeded`)
    console.log('\nSeed selesai.')

  } finally {
    client.release()
    await pool.end()
  }
}

run().catch(err => {
  console.error('Seed failed:', err.message)
  process.exit(1)
})