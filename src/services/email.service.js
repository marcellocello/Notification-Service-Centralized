'use strict'

const nodemailer = require('nodemailer')
const { decrypt } = require('../utils/encryption')
const config = require('../config')

const transporters = new Map()

function getTransporter(appId, encryptedSmtpCredentials) {
  if (transporters.has(appId)) {
    return transporters.get(appId)
  }

  if (!encryptedSmtpCredentials) {
    throw new Error(`SMTP credentials belum dikonfigurasi untuk app '${appId}'`)
  }

  const smtpConfig = decrypt(encryptedSmtpCredentials, config.encryption.masterKey)
  // smtpConfig: { host, port, secure, user, pass }

  const transporter = nodemailer.createTransport({
    host:   smtpConfig.host,
    port:   smtpConfig.port,
    secure: smtpConfig.secure ?? false, // true untuk port 465
    auth: {
      user: smtpConfig.user,
      pass: smtpConfig.pass,
    },
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
    rateDelta: 1000,      // 1 detik
    rateLimit: 10,        // max 10 email per detik per transporter
  })

  transporters.set(appId, transporter)
  return transporter
}

function invalidateTransporter(appId) {
  const transporter = transporters.get(appId)
  if (transporter) {
    transporter.close()
    transporters.delete(appId)
  }
}

/**
 * Kirim email
 *
 * @param {object} params
 * @param {string} params.appId           - app_id
 * @param {string} params.encryptedCreds  - smtp_credentials ter-encrypt dari DB
 * @param {string} params.from            - sender address (default dari smtpConfig.user)
 * @param {string} params.to              - recipient email
 * @param {string} params.subject         - subject email
 * @param {string} params.html            - HTML body
 * @param {string} [params.text]          - plain text fallback
 * @param {Array}  [params.attachments]   - nodemailer attachment format
 */
async function sendEmail({ appId, encryptedCreds, from, to, subject, html, text, attachments }) {
  const transporter = getTransporter(appId, encryptedCreds)

  if (!transporter._verified) {
    await transporter.verify()
    transporter._verified = true
  }

  const smtpConfig = decrypt(encryptedCreds, config.encryption.masterKey)

  const info = await transporter.sendMail({
    from:    from || smtpConfig.user,
    to,
    subject,
    html,
    text:    text || stripHtml(html),
    ...(attachments?.length && { attachments }),
  })

  return {
    messageId:  info.messageId,
    accepted:   info.accepted,
    rejected:   info.rejected,
    response:   info.response,
  }
}

function stripHtml(html) {
  if (!html) return ''
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

module.exports = { sendEmail, invalidateTransporter }