'use strict'

const { pool } = require('../config/database')

/**
 * Render template string — support dua format variabel:
 *   - {{variable}}  → format baru (recommended)
 *   - [VARIABLE]    → format lama (backward compatible)
 *
 * Lookup key case-insensitive untuk format [VARIABLE]:
 * [NAME] dan [name] keduanya akan match key 'name' atau 'NAME' di data object
 *
 * Contoh:
 *   renderString('Halo {{name}}, selamat datang [CLIENT_NAME]', { name: 'Budi', CLIENT_NAME: 'Caliana' })
 *   → 'Halo Budi, selamat datang Caliana'
 */
function renderString(template, data = {}) {
  if (!template) return template

  // Format baru: {{variable}}
  let result = template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return data[key] !== undefined ? String(data[key]) : match
  })

  // Format lama: [VARIABLE] — case-insensitive key lookup
  result = result.replace(/\[([A-Z0-9_]+)\]/gi, (match, key) => {
    // Coba exact match dulu
    if (data[key] !== undefined) return String(data[key])
    // Coba uppercase
    if (data[key.toUpperCase()] !== undefined) return String(data[key.toUpperCase()])
    // Coba lowercase
    if (data[key.toLowerCase()] !== undefined) return String(data[key.toLowerCase()])
    // Tidak ditemukan — biarkan apa adanya (jangan hapus)
    return match
  })

  return result
}

/**
 * Ambil template dari DB dan render dengan data yang diberikan
 * Return object siap pakai per channel
 */
async function renderTemplate(appId, templateName, channel, language = 'id', data = {}) {
  const { rows } = await pool.query(
    `SELECT subject, body_html, body_text, title, body, image_url, click_action
     FROM notification_templates
     WHERE app_id = $1 AND name = $2 AND channel = $3 AND language = $4 AND is_active = true`,
    [appId, templateName, channel, language]
  )

  if (!rows.length) {
    // Fallback ke bahasa 'id' kalau language tidak ditemukan
    if (language !== 'id') {
      return renderTemplate(appId, templateName, channel, 'id', data)
    }
    throw new Error(`Template '${templateName}' untuk channel '${channel}' tidak ditemukan di app '${appId}'`)
  }

  const t = rows[0]

  return {
    subject:      renderString(t.subject, data),
    body_html:    renderString(t.body_html, data),
    body_text:    renderString(t.body_text, data),
    title:        renderString(t.title, data),
    body:         renderString(t.body, data),
    image_url:    t.image_url,
    click_action: t.click_action,
  }
}

module.exports = { renderTemplate, renderString }