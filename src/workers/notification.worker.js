'use strict'

require('dotenv').config()

const { Worker } = require('bullmq')
const { pool, redis, closeConnections } = require('../config/database')
const config = require('../config')
const { renderTemplate } = require('../services/template.service')
const { sendFcm } = require('../services/fcm.service')
const { sendEmail } = require('../services/email.service')

// ── Helper: update status di notification_logs ────────────────────────────────

const STATUS_QUERIES = {
  processing: (id, attempts) => pool.query(
    `UPDATE notification_logs
     SET status = 'processing', processed_at = NOW(), attempts = $2
     WHERE id = $1`,
    [id, attempts]
  ),

  sent: (id) => pool.query(
    `UPDATE notification_logs
     SET status = 'sent', sent_at = NOW(), processed_at = NOW()
     WHERE id = $1`,
    [id]
  ),

  failed: (id, errorMsg) => pool.query(
    `UPDATE notification_logs
     SET status = 'failed', failed_at = NOW(), last_error = $2
     WHERE id = $1`,
    [id, errorMsg?.slice(0, 500)]
  ),
}

// ── Helper: ambil credentials app dari DB ─────────────────────────────────────

async function getAppCredentials(appId) {
  const { rows } = await pool.query(
    `SELECT fcm_credentials, smtp_credentials, wa_credentials, sms_credentials,
            fcm_enabled, smtp_enabled, wa_enabled, sms_enabled
     FROM app_credentials WHERE app_id = $1 AND is_active = true`,
    [appId]
  )
  if (!rows.length) throw new Error(`App '${appId}' tidak ditemukan atau tidak aktif`)
  return rows[0]
}

// ── Processor FCM ─────────────────────────────────────────────────────────────

async function processFcm(job, app) {
  const {
    notification_id, app_id, recipient,
    template, language, data,
    title, body, image_url, click_action, fcm_data,
  } = job.data

  let finalTitle = title
  let finalBody  = body
  let finalImage = image_url
  let finalClick = click_action

  if (template) {
    const rendered = await renderTemplate(app_id, template, 'fcm', language, data || {})
    finalTitle = rendered.title
    finalBody  = rendered.body
    finalImage = rendered.image_url || image_url
    finalClick = rendered.click_action || click_action
  }

  if (!finalTitle || !finalBody) {
    throw new Error('title dan body wajib ada untuk FCM (dari template atau raw)')
  }

  const result = await sendFcm({
    appId:          app_id,
    encryptedCreds: app.fcm_credentials,
    token:          recipient,
    title:          finalTitle,
    body:           finalBody,
    imageUrl:       finalImage,
    clickAction:    finalClick,
    data:           fcm_data || data,
  })

  await STATUS_QUERIES.sent(notification_id)
  return result
}

// ── Processor Email ───────────────────────────────────────────────────────────

async function processEmail(job, app) {
  const {
    notification_id, app_id, recipient,
    template, language, data,
    subject, body,
  } = job.data

  let finalSubject = subject
  let finalHtml    = body
  let finalText    = null

  if (template) {
    const rendered = await renderTemplate(app_id, template, 'email', language, data || {})
    finalSubject = rendered.subject
    finalHtml    = rendered.body_html
    finalText    = rendered.body_text
  }

  if (!finalSubject || !finalHtml) {
    throw new Error('subject dan body wajib ada untuk email (dari template atau raw)')
  }

  const result = await sendEmail({
    appId:          app_id,
    encryptedCreds: app.smtp_credentials,
    to:             recipient,
    subject:        finalSubject,
    html:           finalHtml,
    text:           finalText,
  })

  await STATUS_QUERIES.sent(notification_id)
  return result
}

// ── Main processor ────────────────────────────────────────────────────────────

async function processJob(job) {
  const { notification_id, app_id, channel } = job.data

  await STATUS_QUERIES.processing(notification_id, job.attemptsMade + 1)

  const app = await getAppCredentials(app_id)

  switch (channel) {
    case 'fcm':
      return processFcm(job, app)

    case 'email':
      return processEmail(job, app)

    case 'sms':
    case 'wa':
      throw new Error(`Channel '${channel}' belum diimplementasi`)

    default:
      throw new Error(`Channel tidak dikenal: ${channel}`)
  }
}

// ── Worker instance ───────────────────────────────────────────────────────────

const worker = new Worker(config.queue.name, processJob, {
  connection:  redis,
  concurrency: config.queue.concurrency,
})

worker.on('completed', (job) => {
  console.log(`[worker] job ${job.id} selesai — ${job.data.channel} → ${job.data.recipient}`)
})

worker.on('failed', async (job, err) => {
  console.error(`[worker] job ${job.id} gagal (attempt ${job.attemptsMade}/${job.opts.attempts}): ${err.message}`)

  const isFinalAttempt = job.attemptsMade >= job.opts.attempts
  if (isFinalAttempt) {
    await STATUS_QUERIES.failed(job.data.notification_id, err.message).catch(() => {})
  }
})

worker.on('error', (err) => {
  console.error('[worker] error:', err.message)
})

// ── Graceful shutdown ─────────────────────────────────────────────────────────

async function shutdown(signal) {
  console.log(`[worker] ${signal} — shutting down...`)
  await worker.close()
  await closeConnections()
  process.exit(0)
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT',  () => shutdown('SIGINT'))

console.log(`[worker] Started — queue: ${config.queue.name}, concurrency: ${config.queue.concurrency}`)