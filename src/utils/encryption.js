'use strict'

const crypto = require('crypto')

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 16
const AUTH_TAG_LENGTH = 16
const KEY_LENGTH = 32 // 256 bit

/**
 * Derive a 32-byte key dari ENCRYPTION_MASTER_KEY di .env
 * Pakai SHA-256 supaya key length selalu pas meski input sembarang panjang
 */
function deriveKey(masterKey) {
  if (!masterKey) throw new Error('ENCRYPTION_MASTER_KEY tidak ditemukan di environment')
  return crypto.createHash('sha256').update(masterKey).digest()
}

/**
 * Encrypt string / object → format: iv:authTag:ciphertext (semua hex)
 * Object otomatis di-JSON.stringify sebelum encrypt
 */
function encrypt(data, masterKey) {
  const key = deriveKey(masterKey)
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH })

  const plaintext = typeof data === 'object' ? JSON.stringify(data) : String(data)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()

  return [iv.toString('hex'), authTag.toString('hex'), encrypted.toString('hex')].join(':')
}

/**
 * Decrypt hasil encrypt() → kembalikan string asli
 * Kalau hasil aslinya object (JSON), parse otomatis
 */
function decrypt(encryptedData, masterKey) {
  const key = deriveKey(masterKey)
  const parts = encryptedData.split(':')

  if (parts.length !== 3) throw new Error('Format encrypted data tidak valid')

  const iv = Buffer.from(parts[0], 'hex')
  const authTag = Buffer.from(parts[1], 'hex')
  const ciphertext = Buffer.from(parts[2], 'hex')

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH })
  decipher.setAuthTag(authTag)

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')

  try {
    return JSON.parse(decrypted)
  } catch {
    return decrypted
  }
}

/**
 * Khusus untuk FCM Service Account JSON
 * Terima object langsung, simpan ter-encrypt
 */
function encryptServiceAccount(serviceAccountJson, masterKey) {
  if (typeof serviceAccountJson !== 'object') {
    throw new Error('Service account harus berupa object/JSON')
  }
  return encrypt(serviceAccountJson, masterKey)
}

/**
 * Decrypt FCM Service Account → langsung return object siap pakai firebase-admin
 */
function decryptServiceAccount(encryptedData, masterKey) {
  const result = decrypt(encryptedData, masterKey)
  if (typeof result !== 'object') {
    throw new Error('Hasil decrypt bukan valid service account JSON')
  }
  return result
}

module.exports = {
  encrypt,
  decrypt,
  encryptServiceAccount,
  decryptServiceAccount,
}