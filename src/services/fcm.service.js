'use strict'

const admin = require('firebase-admin')
const { decryptServiceAccount } = require('../utils/encryption')
const config = require('../config')

const firebaseApps = new Map()

function getFirebaseApp(appId, encryptedCredentials) {
  if (firebaseApps.has(appId)) {
    return firebaseApps.get(appId)
  }

  if (!encryptedCredentials) {
    throw new Error(`FCM credentials belum dikonfigurasi untuk app '${appId}'`)
  }

  const serviceAccount = decryptServiceAccount(encryptedCredentials, config.encryption.masterKey)

  const firebaseApp = admin.initializeApp(
    { credential: admin.credential.cert(serviceAccount) },
    appId
  )

  firebaseApps.set(appId, firebaseApp)
  return firebaseApp
}

/**
 * Kirim push notification ke satu device token
 *
 * @param {object} params
 * @param {string} params.appId          - app_id dari app_credentials
 * @param {string} params.encryptedCreds - fcm_credentials ter-encrypt dari DB
 * @param {string} params.token          - FCM device token
 * @param {string} params.title          - judul notifikasi
 * @param {string} params.body           - isi notifikasi
 * @param {string} [params.imageUrl]     - URL gambar (opsional)
 * @param {string} [params.clickAction]  - action saat notifikasi diklik
 * @param {object} [params.data]         - custom data payload
 */
async function sendFcm({ appId, encryptedCreds, token, title, body, imageUrl, clickAction, data }) {
  const firebaseApp = getFirebaseApp(appId, encryptedCreds)

  const message = {
    token,
    notification: {
      title,
      body,
      ...(imageUrl && { imageUrl }),
    },
    ...(data && { data: flattenToStrings(data) }),
    android: {
      priority: 'high',
      notification: {
        ...(clickAction && { clickAction }),
        sound: 'default',
      },
    },
    apns: {
      payload: {
        aps: {
          sound: 'default',
          badge: 1,
        },
      },
    },
  }

  const response = await admin.messaging(firebaseApp).send(message)
  return { messageId: response }
}

async function sendFcmMulticast({ appId, encryptedCreds, tokens, title, body, imageUrl, data }) {
  if (!tokens?.length) throw new Error('tokens tidak boleh kosong')
  if (tokens.length > 500) throw new Error('Maksimal 500 token per batch')

  const firebaseApp = getFirebaseApp(appId, encryptedCreds)

  const message = {
    tokens,
    notification: { title, body, ...(imageUrl && { imageUrl }) },
    ...(data && { data: flattenToStrings(data) }),
    android: { priority: 'high' },
  }

  const response = await admin.messaging(firebaseApp).sendEachForMulticast(message)
  return {
    successCount: response.successCount,
    failureCount: response.failureCount,
    responses:    response.responses.map((r, i) => ({
      token:     tokens[i],
      success:   r.success,
      messageId: r.messageId,
      error:     r.error?.message,
    })),
  }
}

function flattenToStrings(obj, prefix = '') {
  return Object.entries(obj).reduce((acc, [key, val]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      Object.assign(acc, flattenToStrings(val, fullKey))
    } else {
      acc[fullKey] = String(val)
    }
    return acc
  }, {})
}

module.exports = { sendFcm, sendFcmMulticast }