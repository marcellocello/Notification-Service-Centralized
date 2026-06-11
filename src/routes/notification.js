'use strict'

const { notificationQueue } = require('../jobs/notification.queue')
const { pool } = require('../config/database')
const config = require('../config')

const sendSchema = {
  body: {
    type: 'object',
    required: ['channel', 'recipient'],
    properties: {
      channel: {
        type: 'string',
        enum: ['email', 'fcm', 'sms', 'wa'],
      },
      recipient: {
        type: 'string',
        minLength: 1,
      },
      // Pakai template
      template: { type: 'string' },
      language: { type: 'string', default: 'id' },
      data:     { type: 'object' },

      // Atau raw (tanpa template)
      subject:  { type: 'string' },
      title:    { type: 'string' },
      body:     { type: 'string' },

      // Idempotency
      request_id: { type: 'string' },

      // FCM extras
      image_url:    { type: 'string' },
      click_action: { type: 'string' },
      fcm_data:     { type: 'object' },
    },
    // Harus ada salah satu: template atau body
    anyOf: [
      { required: ['template'] },
      { required: ['body'] },
    ],
  },
}

async function notificationRoutes(fastify) {
  fastify.post('/send', { schema: sendSchema }, async (request, reply) => {
    const { app } = request
    const {
      channel, recipient, template, language = 'id',
      data, subject, title, body,
      request_id, image_url, click_action, fcm_data,
    } = request.body

    const channelEnabledMap = {
      email: app.smtp_enabled,
      fcm:   app.fcm_enabled,
      sms:   app.sms_enabled,
      wa:    app.wa_enabled,
    }
    if (!channelEnabledMap[channel]) {
      return reply.code(422).send({
        error: `Channel '${channel}' tidak aktif untuk app '${app.app_id}'`,
      })
    }

    if (request_id) {
      const { rows } = await pool.query(
        'SELECT id, status FROM notification_logs WHERE request_id = $1 AND app_id = $2',
        [request_id, app.app_id]
      )
      if (rows.length > 0) {
        return reply.code(200).send({
          message:         'Duplikat request — notifikasi sudah diproses sebelumnya',
          notification_id: rows[0].id,
          status:          rows[0].status,
        })
      }
    }

    const { rows } = await pool.query(
      `INSERT INTO notification_logs
        (app_id, channel, template_name, recipient, subject, title, body, data, request_id, job_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id`,
      [
        app.app_id, channel, template || null, recipient,
        subject || null, title || null, body || null,
        data ? JSON.stringify(data) : null,
        request_id || null, null,
      ]
    )

    const notificationId = rows[0].id

    const job = await notificationQueue.add(
      'send',
      {
        notification_id: notificationId,
        app_id:          app.app_id,
        channel,
        recipient,
        template,
        language,
        data,
        subject,
        title,
        body,
        image_url,
        click_action,
        fcm_data,
      },
      {
        attempts:  config.queue.maxAttempts,
        backoff: {
          type:  'exponential',
          delay: config.queue.backoffDelay,
        },
        removeOnComplete: { count: 1000 },
        removeOnFail:     { count: 500 },
      }
    )

    await pool.query(
      'UPDATE notification_logs SET job_id = $1 WHERE id = $2',
      [job.id, notificationId]
    )

    return reply.code(202).send({
      message:         'Notifikasi berhasil di-queue',
      notification_id: notificationId,
      job_id:          job.id,
    })
  })

  fastify.get('/status/:id', async (request, reply) => {
    const { id } = request.params
    const { rows } = await pool.query(
      `SELECT id, channel, recipient, template_name, status,
              attempts, last_error, queued_at, sent_at, failed_at
       FROM notification_logs
       WHERE id = $1 AND app_id = $2`,
      [id, request.app.app_id]
    )

    if (!rows.length) {
      return reply.code(404).send({ error: 'Notification tidak ditemukan' })
    }

    return rows[0]
  })
}

module.exports = notificationRoutes